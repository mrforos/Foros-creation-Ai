import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  attachTerminalWebSocket,
  ensureUserSandbox,
  extractBearerFromRequest,
  getRuntimeBackendInfo,
  listSandboxDirectory,
  resolveSandboxPath,
  runSandboxedCommand,
  stopActiveProcess,
  verifyGoogleBearerToken,
  type VerifiedUser,
} from './server/terminalRuntime.ts';
import {
  AI_TERMINAL_TOOL_DECLARATIONS,
  executeServerToolCall,
  type DriveActionRequest,
  type ExecutedToolLog,
  type PendingConfirmationItem,
} from './server/aiTerminalTools.ts';
import {
  createGitHubRepo,
  downloadAndroidReleaseArtifact,
  downloadExtractedBinaryFromArtifact,
  getGitHubStatus,
  listAndroidReleaseRuns,
  listGitHubRepos,
  pushFileToGitHubRepo,
  triggerAndroidReleaseWorkflow,
} from './server/githubApi.ts';
import {
  createAndroidProjectZipBuffer,
  createLocalReleaseAllZip,
  inspectAndroidReleaseEnvironment,
  readVerifiedLocalBinary,
  runLocalGradleReleaseBuild,
} from './server/androidArchive.ts';
import { defaultPhotoQueue } from './server/qwenPhotoQueue.ts';
import {
  buildConversationInput,
  type IncomingAttachment,
  type IncomingMessage,
} from './server/chatInput.ts';
import { normalizeReleaseTarget } from './src/utils/androidReleaseLogic.ts';
import { analyzePhotoEditInstruction } from './src/utils/qwenPhotoEditorLogic.ts';

dotenv.config();

// Self-initializing internal session secret (in-memory only if not supplied by env).
const EPHEMERAL_INTERNAL_SECRET =
  (process.env.EXECUTION_BACKEND_TOKEN ?? '').trim() || crypto.randomBytes(32).toString('base64url');
const INTERNAL_SECRET_MODE = (process.env.EXECUTION_BACKEND_TOKEN ?? '').trim()
  ? 'configured-secret'
  : 'ephemeral-in-memory';

function getVerifiedDeploymentInfo() {
  const spaceId = (process.env.SPACE_ID ?? '').trim() || null;
  const spaceHost = (process.env.SPACE_HOST ?? '').trim() || null;
  const isHuggingFaceSpace = Boolean(spaceId || spaceHost || process.env.HF_SPACE === '1');
  const explicitUrl = (process.env.PUBLIC_BASE_URL ?? process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
  const isValidUrl = (val: string) => /^https?:\/\/[^/\s]+/i.test(val);
  const publicBaseUrl =
    (explicitUrl && isValidUrl(explicitUrl) ? explicitUrl : null) ||
    (spaceHost ? `https://${spaceHost}` : null);
  return {
    environment: isHuggingFaceSpace
      ? 'huggingface-space'
      : process.env.NODE_ENV === 'production'
        ? 'production'
        : 'development',
    isHuggingFaceSpace,
    spaceId,
    publicBaseUrl,
    sameOriginMode: !(process.env.EXECUTION_BACKEND_URL ?? '').trim(),
    internalAuthInitialized: Boolean(EPHEMERAL_INTERNAL_SECRET),
    internalSecretMode: INTERNAL_SECRET_MODE,
  };
}

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL_NAME = 'gemini-3.6-flash';
const TEXT_MODEL_CANDIDATES = [MODEL_NAME, FALLBACK_MODEL_NAME] as const;

// Tracks temporarily exhausted / rate-limited models so subsequent requests skip straight to a healthy model.
const modelCooldownUntil = new Map<string, number>();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Audio transcription and TTS require v1beta on @google/genai.
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
]);

function sanitizeThinkingLevel(raw: unknown): 'minimal' | 'low' | 'medium' | 'high' {
  if (raw === 'minimal' || raw === 'low' || raw === 'medium' || raw === 'high') {
    return raw;
  }
  return 'medium';
}

function getFriendlyApiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = rawMessage.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message: 'API key is not configured yet. Please check Settings > Secrets.',
    };
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'Unable to authenticate with the AI service. Please verify your API key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'Usage quota reached. Please wait a moment and try again.',
    };
  }
  return {
    status: 500,
    message: rawMessage.slice(0, 260) || 'Failed to generate AI response.',
  };
}

function isValidMessageArray(value: unknown): value is IncomingMessage[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 40) {
    return false;
  }
  return value.every(
    (item) =>
      item &&
      typeof item === 'object' &&
      (item.role === 'user' || item.role === 'assistant') &&
      typeof item.content === 'string' &&
      item.content.length <= 24000,
  );
}

function sanitizeAttachments(raw: unknown): IncomingAttachment[] {
  if (!Array.isArray(raw)) return [];
  const valid: IncomingAttachment[] = [];
  for (const item of raw.slice(0, 4)) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    const name = typeof candidate.name === 'string' ? candidate.name.slice(0, 120) : 'attachment';
    const mimeType = typeof candidate.mimeType === 'string' ? candidate.mimeType.toLowerCase() : '';
    const kind = candidate.kind;

    if (kind === 'image' && ALLOWED_IMAGE_MIMES.has(mimeType) && typeof candidate.base64Data === 'string') {
      if (candidate.base64Data.length <= 7_200_000) {
        valid.push({ name, mimeType, kind: 'image', base64Data: candidate.base64Data });
      }
    } else if (kind === 'document' && mimeType === 'application/pdf' && typeof candidate.base64Data === 'string') {
      if (candidate.base64Data.length <= 7_200_000) {
        valid.push({ name, mimeType: 'application/pdf', kind: 'document', base64Data: candidate.base64Data });
      }
    } else if (kind === 'text' && typeof candidate.textContent === 'string') {
      valid.push({
        name,
        mimeType: mimeType || 'text/plain',
        kind: 'text',
        textContent: candidate.textContent.slice(0, 60000),
      });
    }
  }
  return valid;
}

function hasHttpUrl(text: string): boolean {
  return /https?:\/\/[^\s)>"']+/i.test(text);
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isModelQuotaOrDemandError(err: unknown): { isQuota: boolean; isDemand: boolean; raw: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  const isQuota =
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit exceeded') ||
    lower.includes('quota');
  const isDemand =
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded');
  return { isQuota, isDemand, raw };
}

function getOrderedTextModels(): string[] {
  const now = Date.now();
  const available = TEXT_MODEL_CANDIDATES.filter((m) => (modelCooldownUntil.get(m) ?? 0) <= now);
  return available.length > 0 ? [...available] : [FALLBACK_MODEL_NAME, MODEL_NAME];
}

function markModelCooldown(model: string, err: unknown): void {
  const { isQuota, isDemand, raw } = isModelQuotaOrDemandError(err);
  if (isQuota && raw.toLowerCase().includes('per day')) {
    modelCooldownUntil.set(model, Date.now() + 15 * 60_000);
  } else if (isQuota) {
    modelCooldownUntil.set(model, Date.now() + 60_000);
  } else if (isDemand) {
    modelCooldownUntil.set(model, Date.now() + 45_000);
  }
}

async function runWithModelFallback<T>(
  executor: (model: string) => Promise<T>,
): Promise<{ result: T; modelUsed: string }> {
  const candidates = getOrderedTextModels();
  let lastError: unknown;

  for (let idx = 0; idx < candidates.length; idx += 1) {
    const candidate = candidates[idx];
    try {
      const result = await executor(candidate);
      return { result, modelUsed: candidate };
    } catch (err) {
      lastError = err;
      const { isQuota, isDemand } = isModelQuotaOrDemandError(err);
      if (isQuota || isDemand) {
        markModelCooldown(candidate, err);
        if (idx < candidates.length - 1) {
          continue;
        }
      }
      throw err;
    }
  }

  throw lastError;
}

function detectLiveSearchIntentServer(prompt: string): boolean {
  const text = (prompt ?? '').trim();
  if (!text) return false;

  const bnLive =
    /(?:^|[\s,।?!:;'"()[\]{}-])(আজ|আজকে|আজকের|সর্বশেষ|লেটেস্ট|তাজা\s*খবর|নতুন\s*খবর|ব্রেকিং|খবর|সংবাদ|লাইভ|আবহাওয়া|আবহাওয়া|বৃষ্টিপাত|তাপমাত্রা|ডলার\s*রেট|টাকার\s*রেট|সোনার\s*দাম|বাজার\s*দর|শেয়ার\s*বাজার|শেয়ার\s*বাজার|ক্রিপ্টো|বিটকয়েন|ম্যাচের\s*স্কোর|লাইভ\s*স্কোর|খেলার\s*খবর|গতকাল|এই\s*সপ্তাহে|এই\s*মাসে|এই\s*বছরে|বর্তমান\s*(?:দাম|মূল্য|রেট|খবর|সংবাদ|তাপমাত্রা|আবহাওয়া|আবহাওয়া|অবস্থা|প্রধানমন্ত্রী|রাষ্ট্রপতি|স্কোর|ফলাফল|সময়|সময়|তারিখ)|(?:দাম|মূল্য|রেট|স্কোর)\s*(?:কত|জানাও|বলো|দেখাও)|(?:আজ|আজকে|এখন)\s*(?:কত|কী|কি|কেমন)\s*(?:আবহাওয়া|আবহাওয়া|তাপমাত্রা|দাম|রেট|খবর|স্কোর|সময়|সময়))(?=$|[\s,।?!:;'"()[\]{}-])/i;
  const enLive =
    /\b(today|today's|current|currently|latest|recent|recently|live|breaking|news|weather|forecast|temperature|price|prices|cost|stock|stocks|crypto|bitcoin|exchange\s*rate|usd\s*to\s*bdt|score|scores|match|result|results|standings|election|this\s*week|this\s*month|this\s*year|yesterday|right\s*now|up[- ]to[- ]date|who\s*won|what\s*happened|release\s*date)\b/i;
  const timelessExclusion =
    /\b(typescript|javascript|python|react|css|html|sql|regex|algorithm|syntax|write\s+a\s+function|unit\s+test|email\s+template)\b/i;

  if (!bnLive.test(text) && !enLive.test(text)) return false;
  if (
    timelessExclusion.test(text) &&
    !/(news|latest|today|weather|আজ|আজকের|সর্বশেষ|খবর|আবহাওয়া|আবহাওয়া)/i.test(text)
  ) {
    return false;
  }
  return true;
}

async function runWithRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const retryable = msg.includes('503') || msg.includes('500') || msg.includes('timeout') || msg.includes('fetch');
      if (!retryable || attempt === retries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw lastError;
}

function extractCitationsFromInteraction(interaction: unknown): Array<{ url: string; title?: string }> {
  const sourcesMap = new Map<string, { url: string; title?: string }>();
  const steps = (interaction as { steps?: Array<Record<string, unknown>> } | null)?.steps;
  if (!Array.isArray(steps)) return [];

  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (
              ann?.type === 'url_citation' &&
              typeof ann.url === 'string' &&
              isSafeHttpUrl(ann.url) &&
              !sourcesMap.has(ann.url)
            ) {
              sourcesMap.set(ann.url, {
                url: ann.url,
                title: typeof ann.title === 'string' ? ann.title.slice(0, 120) : undefined,
              });
            }
          }
        }
      }
    }
  }
  return Array.from(sourcesMap.values()).slice(0, 8);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const activeOrder = getOrderedTextModels();
    const deploy = getVerifiedDeploymentInfo();
    const runtimeInfo = getRuntimeBackendInfo();
    res.json({
      status: 'online',
      application: 'Foros Creation AI',
      backend: 'ready',
      ok: true,
      modelName: 'Foros Creation AI',
      activeEngine: activeOrder[0],
      fallbackEngine: activeOrder[1] ?? FALLBACK_MODEL_NAME,
      configured: Boolean(process.env.GEMINI_API_KEY),
      environment: deploy.environment,
      isHuggingFaceSpace: deploy.isHuggingFaceSpace,
      sameOriginMode: deploy.sameOriginMode,
      sandboxMode: runtimeInfo.mode,
      capabilities: {
        streamingChat: true,
        multimodalVision: true,
        documentReading: true,
        webSearch: true,
        urlContext: true,
        voiceTranscription: true,
        textToSpeech: true,
        multilingual: true,
        integratedTerminal: true,
        structuredAiTools: AI_TERMINAL_TOOL_DECLARATIONS.length,
      },
    });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const {
      messages,
      systemInstruction,
      thinkingLevel,
      attachments,
      webSearch,
      autoWebSearch,
      urlContext,
      clientTimeLabel,
    } = req.body ?? {};

    if (!isValidMessageArray(messages)) {
      res.status(400).json({ error: 'Please provide a valid messages array (1–40 turns).' });
      return;
    }

    const lastPrompt = messages[messages.length - 1]?.content ?? '';
    const autoDetectAllowed = autoWebSearch !== false;
    const isLiveQuery = detectLiveSearchIntentServer(lastPrompt);
    const shouldRunLiveSearch = Boolean(webSearch) || (autoDetectAllowed && isLiveQuery);
    const autoTriggered = !Boolean(webSearch) && shouldRunLiveSearch;

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: shouldRunLiveSearch
          ? 'লাইভ ইন্টারনেট সার্চ সংযোগ এখন পাওয়া যাচ্ছে না (API key configured নয়)। তাই লাইভ তথ্য না জেনে কোনো উত্তর তৈরি করা হয়নি।'
          : 'API key is not configured yet. Please check Settings > Secrets.',
      });
      return;
    }

    const retrievedAtIso = new Date().toISOString();
    const dhakaFormatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
    const effectiveTimeLabel =
      typeof clientTimeLabel === 'string' && clientTimeLabel.trim() && clientTimeLabel.length <= 80
        ? clientTimeLabel.trim()
        : `${dhakaFormatted} (Asia/Dhaka / UTC ${retrievedAtIso.slice(11, 16)})`;

    const baseSystem =
      typeof systemInstruction === 'string' &&
      systemInstruction.trim().length > 0 &&
      systemInstruction.length <= 28000
        ? systemInstruction
        : 'You are Foros Creation AI, a versatile, multilingual, and accurate AI assistant.';
    const safeSystem = shouldRunLiveSearch
      ? `${baseSystem}\n\n[LIVE WEB SEARCH ACTIVE]\nRetrieval Date & Time: ${effectiveTimeLabel}.\nYou MUST ground current facts in the web search results, include reliable Source URLs, clearly state the date/time of the information, and NEVER fabricate live data if search returns no verified facts.`
      : baseSystem;

    const safeThinking = sanitizeThinkingLevel(thinkingLevel);
    const safeAttachments = sanitizeAttachments(attachments);
    const conversationInput = buildConversationInput(messages, safeAttachments);

    if (!conversationInput) {
      res.status(400).json({ error: 'Please provide a non-empty message or attachment.' });
      return;
    }

    const tools: Array<{ type: 'google_search' } | { type: 'url_context' }> = [];
    if (shouldRunLiveSearch) {
      tools.push({ type: 'google_search' });
    }
    if (Boolean(urlContext) || hasHttpUrl(lastPrompt)) {
      tools.push({ type: 'url_context' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const startTime = Date.now();
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      let fullText = '';
      let activeModelUsed = MODEL_NAME;
      const sourcesMap = new Map<string, { url: string; title?: string }>();
      const candidates = getOrderedTextModels();
      let streamErr: unknown;
      let completed = false;

      for (let idx = 0; idx < candidates.length; idx += 1) {
        const candidate = candidates[idx];
        activeModelUsed = candidate;
        let emittedAnyDelta = false;

        try {
          const requestPayload = {
            model: candidate,
            input: conversationInput,
            system_instruction: safeSystem,
            generation_config: { thinking_level: safeThinking },
            ...(tools.length > 0 ? { tools } : {}),
            stream: true as const,
            store: false as const,
          };

          const stream = await ai.interactions.create(
            requestPayload as Parameters<typeof ai.interactions.create>[0] & { stream: true },
          );

          for await (const event of stream) {
            if (clientClosed) break;

            if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
              emittedAnyDelta = true;
              fullText += event.delta.text;
              res.write(`data: ${JSON.stringify({ type: 'delta', text: event.delta.text })}\n\n`);
            } else if (event.event_type === 'interaction.completed') {
              const extracted = extractCitationsFromInteraction(event.interaction);
              for (const src of extracted) {
                if (!sourcesMap.has(src.url)) sourcesMap.set(src.url, src);
              }
            }
          }

          completed = true;
          break;
        } catch (candidateErr) {
          streamErr = candidateErr;
          const { isQuota, isDemand } = isModelQuotaOrDemandError(candidateErr);
          // Do not put healthy models on cooldown if google_search itself hit billing quota.
          if ((isQuota || isDemand) && !emittedAnyDelta && !shouldRunLiveSearch) {
            markModelCooldown(candidate, candidateErr);
          }
          if (!emittedAnyDelta && (isQuota || isDemand) && idx < candidates.length - 1) {
            continue;
          }
          throw candidateErr;
        }
      }

      if (!completed && streamErr) {
        throw streamErr;
      }

      if (!clientClosed) {
        const sources = Array.from(sourcesMap.values());
        if (sources.length > 0 || shouldRunLiveSearch) {
          res.write(
            `data: ${JSON.stringify({
              type: 'sources',
              sources,
              retrievedAt: shouldRunLiveSearch ? retrievedAtIso : undefined,
              webSearchUsed: shouldRunLiveSearch,
              webSearchAutoTriggered: autoTriggered,
            })}\n\n`,
          );
        }
        res.write(
          `data: ${JSON.stringify({
            type: 'done',
            latencyMs: Date.now() - startTime,
            textLength: fullText.length,
            modelUsed: activeModelUsed,
            webSearchUsed: shouldRunLiveSearch,
            webSearchAutoTriggered: autoTriggered,
            retrievedAt: shouldRunLiveSearch ? retrievedAtIso : undefined,
          })}\n\n`,
        );
        res.end();
      }
    } catch (err) {
      const { message } = getFriendlyApiError(err);
      const honestMessage = shouldRunLiveSearch
        ? `লাইভ ইন্টারনেট সার্চ এই মুহূর্তে ব্যবহার করা যায়নি (${message})। আপনার API প্ল্যানে লাইভ ওয়েব সার্চ কোটা শেষ থাকায় আমি নিয়ম অনুযায়ী নিজে থেকে কোনো লাইভ তথ্য তৈরি করছি না। তবে সাধারণ প্রশ্ন, কোডিং, অনুবাদ ও ইমেজ বিশ্লেষণ স্বাভাবিকভাবেই কাজ করবে—Web Search বন্ধ করে আবার চেষ্টা করতে পারেন।`
        : message;
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: honestMessage })}\n\n`);
        res.end();
      }
    }
  });

  app.post('/api/transcribe', async (req: Request, res: Response) => {
    const { audioBase64, mimeType, languageHint } = req.body ?? {};
    if (typeof audioBase64 !== 'string' || !audioBase64 || audioBase64.length > 8_500_000) {
      res.status(400).json({ error: 'Please provide a valid audio recording (under 6 MB).' });
      return;
    }

    const rawMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
    const safeMime = ALLOWED_AUDIO_MIMES.has(rawMime) ? rawMime : 'audio/webm';
    const hint = typeof languageHint === 'string' ? languageHint.slice(0, 40) : 'auto';

    try {
      const instruction =
        hint && hint !== 'auto'
          ? `Transcribe this speech accurately into text. Expected language may be ${hint}. Return only the transcription text without extra commentary.`
          : 'Transcribe this speech accurately in its original spoken language (Bengali, English, Hindi, Arabic, etc.). Return only the transcription text without extra commentary.';

      const interaction = await runWithRetry(() =>
        audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              data: audioBase64,
              mime_type: safeMime,
            },
            {
              type: 'text',
              text: instruction,
            },
          ],
          store: false,
        }),
      );

      const text = (interaction.output_text ?? '').trim();
      if (!text) {
        res.status(422).json({ error: 'No clear speech was detected in the recording.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      const { status, message } = getFriendlyApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    const { text, language } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'Please provide text to read aloud.' });
      return;
    }

    const cleanText = text
      .replace(/```[\s\S]*?```/g, ' [code block omitted] ')
      .replace(/[#*_`>~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1800);

    if (!cleanText) {
      res.status(400).json({ error: 'Please provide readable text to read aloud.' });
      return;
    }

    const bcpMap: Record<string, string> = {
      bn: 'bn-BD',
      en: 'en-US',
      hi: 'hi-IN',
      ar: 'ar-SA',
      ur: 'ur-PK',
      es: 'es-ES',
      fr: 'fr-FR',
      de: 'de-DE',
      zh: 'zh-CN',
      ja: 'ja-JP',
      ko: 'ko-KR',
    };
    const speechLang = typeof language === 'string' && bcpMap[language] ? bcpMap[language] : undefined;

    try {
      const interaction = await runWithRetry(() =>
        audioAi.interactions.create({
          model: 'gemini-3.8-flash-lite-tts',
          input: [
            {
              type: 'text',
              text: cleanText,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: 'Warm, clear, natural assistant voice',
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: [
              {
                ...(speechLang ? { language: speechLang } : {}),
                voice: 'Kore',
              },
            ],
          },
          store: false,
        }),
      );

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'Audio could not be generated for this response.' });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      const { status, message } = getFriendlyApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/evaluate', async (req: Request, res: Response) => {
    const {
      prompt,
      expectedKeyPoints,
      referenceAnswer,
      systemInstruction,
      thinkingLevel,
      language,
    } = req.body ?? {};

    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000) {
      res.status(400).json({ error: 'Please provide a valid test prompt.' });
      return;
    }

    const safeExpected =
      typeof expectedKeyPoints === 'string' && expectedKeyPoints.length <= 4000
        ? expectedKeyPoints.trim()
        : 'Answer must be factually accurate, clear, well-structured, and directly address the prompt.';
    const safeReference =
      typeof referenceAnswer === 'string' && referenceAnswer.length <= 4000
        ? referenceAnswer.trim()
        : '';
    const safeSystem =
      typeof systemInstruction === 'string' && systemInstruction.length <= 24000
        ? systemInstruction
        : 'You are Foros Creation AI, a dependable and accurate multilingual AI model.';
    const safeThinking = sanitizeThinkingLevel(thinkingLevel);
    const feedbackLang = language === 'en' ? 'English' : 'Bengali (বাংলা)';

    try {
      const startTime = Date.now();
      const { result: generation } = await runWithModelFallback((model) =>
        ai.interactions.create({
          model,
          input: prompt.trim(),
          system_instruction: safeSystem,
          generation_config: { thinking_level: safeThinking },
          store: false,
        }),
      );
      const latencyMs = Date.now() - startTime;
      const modelResponse = (generation.output_text ?? '').trim();

      if (!modelResponse) {
        res.status(502).json({ error: 'The model returned an empty response.' });
        return;
      }

      const judgePrompt = [
        'Evaluate the candidate AI response strictly and honestly against the test prompt and expected criteria.',
        `Test Prompt:\n${prompt.trim()}`,
        `Expected Key Points:\n${safeExpected}`,
        safeReference ? `Reference Answer:\n${safeReference}` : '',
        `Candidate Response:\n${modelResponse}`,
        `Write the feedback field in ${feedbackLang}. Keep scores calibrated and realistic (do not inflate scores).`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const { result: judge } = await runWithModelFallback((model) =>
        ai.interactions.create({
          model,
          input: judgePrompt,
          system_instruction:
            'You are a strict QA evaluator for AI prompt accuracy. Grade factual accuracy, groundedness, and clarity on a 0-100 scale. Set verdict to "pass" if accuracyScore >= 80, "partial" if 55-79, or "fail" if below 55.',
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                accuracyScore: { type: 'integer', description: '0 to 100 overall factual accuracy score.' },
                groundednessScore: { type: 'integer', description: '0 to 100 adherence to facts and anti-hallucination.' },
                clarityScore: { type: 'integer', description: '0 to 100 readability and helpfulness.' },
                verdict: { type: 'string', enum: ['pass', 'partial', 'fail'] },
                feedback: { type: 'string', description: 'Short concrete feedback and how to improve prompt/dataset.' },
                matchedCriteria: { type: 'array', items: { type: 'string' } },
                missingCriteria: { type: 'array', items: { type: 'string' } },
              },
              required: [
                'accuracyScore',
                'groundednessScore',
                'clarityScore',
                'verdict',
                'feedback',
                'matchedCriteria',
                'missingCriteria',
              ],
            },
          },
        }),
      );

      const rawJson = (judge.output_text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as {
        accuracyScore: number;
        groundednessScore: number;
        clarityScore: number;
        verdict: 'pass' | 'partial' | 'fail';
        feedback: string;
        matchedCriteria: string[];
        missingCriteria: string[];
      };

      const clamp = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
      const accuracyScore = clamp(parsed.accuracyScore);
      const verdict: 'pass' | 'partial' | 'fail' =
        accuracyScore >= 80 ? 'pass' : accuracyScore >= 55 ? 'partial' : 'fail';

      res.json({
        response: modelResponse,
        accuracyScore,
        groundednessScore: clamp(parsed.groundednessScore),
        clarityScore: clamp(parsed.clarityScore),
        verdict,
        feedback: String(parsed.feedback ?? ''),
        matchedCriteria: Array.isArray(parsed.matchedCriteria) ? parsed.matchedCriteria.slice(0, 8) : [],
        missingCriteria: Array.isArray(parsed.missingCriteria) ? parsed.missingCriteria.slice(0, 8) : [],
        latencyMs,
      });
    } catch (err) {
      const { status, message } = getFriendlyApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/refine-prompt', async (req: Request, res: Response) => {
    const { prompt, language } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) {
      res.status(400).json({ error: 'Please enter a prompt to optimize.' });
      return;
    }

    const outLang = language === 'en' ? 'English' : 'the same language as the user prompt (preferably clear Bengali if Bengali)';

    try {
      const { result } = await runWithModelFallback((model) =>
        ai.interactions.create({
          model,
          input: `Rewrite this prompt so Foros Creation AI returns a maximally accurate, verified, well-structured answer:\n\n"${prompt.trim()}"`,
          system_instruction: `You are a prompt engineering specialist. Preserve the user's exact goal while adding crisp constraints, desired output structure, and accuracy guardrails. Respond in ${outLang}.`,
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                improvedPrompt: { type: 'string' },
                explanation: { type: 'string' },
                recommendedStyle: { type: 'string', enum: ['concise', 'balanced', 'detailed', 'structured'] },
              },
              required: ['improvedPrompt', 'explanation', 'recommendedStyle'],
            },
          },
        }),
      );

      const parsed = JSON.parse((result.output_text ?? '{}').trim()) as {
        improvedPrompt: string;
        explanation: string;
        recommendedStyle: 'concise' | 'balanced' | 'detailed' | 'structured';
      };

      res.json({
        improvedPrompt: String(parsed.improvedPrompt ?? prompt.trim()),
        explanation: String(parsed.explanation ?? ''),
        recommendedStyle: parsed.recommendedStyle ?? 'balanced',
      });
    } catch (err) {
      const { status, message } = getFriendlyApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Authenticated helper for terminal, file explorer, and AI tool-calling endpoints.
  async function requireGoogleUser(req: Request, res: Response): Promise<VerifiedUser | null> {
    const token = extractBearerFromRequest(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Please sign in with Google to use the isolated terminal workspace.' });
      return null;
    }
    const verified = await verifyGoogleBearerToken(token);
    if (!verified) {
      res.status(401).json({ error: 'Google session expired or invalid. Please sign in again.' });
      return null;
    }
    return verified;
  }

  app.get('/api/system/status', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const deploy = getVerifiedDeploymentInfo();
    const runtimeInfo = getRuntimeBackendInfo();
    const github = await getGitHubStatus();
    const hfConfigured = Boolean(
      (process.env.HF_TOKEN ?? '').trim() &&
        (process.env.HF_USERNAME ?? '').trim() &&
        (process.env.HF_SPACE_NAME ?? '').trim(),
    );

    res.json({
      status: 'online',
      application: 'Foros Creation AI',
      backend: 'ready',
      checkedAt: new Date().toISOString(),
      deployment: deploy,
      indicators: {
        aiModel: {
          ready: Boolean(process.env.GEMINI_API_KEY),
          label: process.env.GEMINI_API_KEY ? getOrderedTextModels()[0] : 'Not configured',
        },
        backend: {
          ready: true,
          label: deploy.sameOriginMode ? 'Same-origin Express' : 'Hybrid backend',
        },
        terminal: {
          ready: true,
          label: 'WebSocket + REST',
        },
        sandbox: {
          ready: true,
          externalConfigured: runtimeInfo.externalConfigured,
          mode: runtimeInfo.mode,
          label: runtimeInfo.externalConfigured ? 'External Worker' : 'Isolated Preview Sandbox',
        },
        googleDrive: {
          ready: true,
          label: `Verified (${user.email ?? 'Google User'})`,
        },
        github: {
          ready: github.connected,
          configured: github.configured,
          label: github.connected ? `@${github.login ?? 'connected'}` : github.configured ? 'Token invalid' : 'Token not set',
        },
      },
      huggingFace: {
        runningOnSpace: deploy.isHuggingFaceSpace,
        workflowConfigured: fs.existsSync(path.resolve(process.cwd(), '.github/workflows/deploy-huggingface.yml')),
        deploySecretsConfigured: hfConfigured,
      },
      runtimes: runtimeInfo.runtimes,
      sandboxLimits: runtimeInfo.sandboxLimits,
      variables: [
        { name: 'GEMINI_API_KEY', required: true, configured: Boolean(process.env.GEMINI_API_KEY), scope: 'server-secret' },
        { name: 'PUBLIC_BASE_URL', required: false, configured: Boolean(deploy.publicBaseUrl), scope: 'auto-or-override' },
        { name: 'EXECUTION_BACKEND_URL', required: false, configured: runtimeInfo.externalConfigured, scope: 'optional-external-sandbox' },
        { name: 'EXECUTION_BACKEND_TOKEN', required: false, configured: INTERNAL_SECRET_MODE === 'configured-secret', scope: 'auto-if-same-origin' },
        { name: 'GOOGLE_CLIENT_ID', required: false, configured: Boolean((process.env.GOOGLE_CLIENT_ID ?? '').trim()), scope: 'oauth-config' },
        { name: 'GOOGLE_CLIENT_SECRET', required: false, configured: Boolean((process.env.GOOGLE_CLIENT_SECRET ?? '').trim()), scope: 'server-secret' },
        { name: 'GITHUB_TOKEN', required: false, configured: Boolean((process.env.GITHUB_TOKEN ?? '').trim()), scope: 'server-secret' },
        { name: 'HF_TOKEN', required: false, configured: Boolean((process.env.HF_TOKEN ?? '').trim()), scope: 'deployment-secret' },
        { name: 'HF_USERNAME', required: false, configured: Boolean((process.env.HF_USERNAME ?? '').trim()), scope: 'deployment-config' },
        { name: 'HF_SPACE_NAME', required: false, configured: Boolean((process.env.HF_SPACE_NAME ?? '').trim()), scope: 'deployment-config' },
        { name: 'MODEL_CACHE_DIR', required: false, configured: Boolean((process.env.MODEL_CACHE_DIR ?? process.env.HF_HOME ?? '').trim()), scope: 'qwen-image-2.1-cache' },
        { name: 'QWEN_WORKER_URL', required: false, configured: Boolean((process.env.QWEN_WORKER_URL ?? '').trim()), scope: 'optional-external-gpu-worker' },
        { name: 'QWEN_WORKER_TOKEN', required: false, configured: Boolean((process.env.QWEN_WORKER_TOKEN ?? '').trim()), scope: 'server-secret' },
        { name: 'SPACES_ZERO_GPU', required: false, configured: process.env.SPACES_ZERO_GPU === '1', scope: 'hf-zerogpu-runtime' },
      ],
      aiToolCount: AI_TERMINAL_TOOL_DECLARATIONS.length,
    });
  });

  // Unified Self-Hosted Open-Weight AI Photo Editing Engine (Qwen/Qwen-Image-2.1)
  app.get('/api/photo-editor/health', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    res.json(await defaultPhotoQueue.getHealthStatus(req.query.refresh === '1'));
  });

  app.post('/api/photo-editor/analyze', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const { instruction, hasImage, hasMask, outputFormat } = req.body ?? {};
    const fmt = outputFormat === 'jpeg' || outputFormat === 'webp' ? outputFormat : 'png';
    const analysis = analyzePhotoEditInstruction(
      typeof instruction === 'string' ? instruction : '',
      hasImage !== false,
      Boolean(hasMask),
      fmt,
    );
    res.json({ ok: true, modelId: 'Qwen/Qwen-Image-2.1', analysis });
  });

  app.get('/api/photo-editor/jobs', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    res.json({ ok: true, jobs: defaultPhotoQueue.listJobsForUser(user.userKey) });
  });

  app.post('/api/photo-editor/jobs', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;

    const { imageBase64, maskBase64, originalName, instruction, outputFormat } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || typeof instruction !== 'string') {
      res.status(400).json({ ok: false, error: 'Provide imageBase64 and instruction.' });
      return;
    }

    const fmt =
      outputFormat === 'jpeg' || outputFormat === 'webp' || outputFormat === 'png'
        ? outputFormat
        : undefined;

    const enq = defaultPhotoQueue.enqueueEditJob({
      userKey: user.userKey,
      imageBase64,
      maskBase64: typeof maskBase64 === 'string' ? maskBase64 : undefined,
      originalName: typeof originalName === 'string' ? originalName.slice(0, 120) : 'photo.png',
      instruction: instruction.slice(0, 2000),
      outputFormat: fmt,
    });

    if (!enq.ok) {
      res.status(enq.status).json(enq);
      return;
    }
    res.status(202).json(enq);
  });

  app.get('/api/photo-editor/jobs/:jobId', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const jobId = String(req.params.jobId ?? '');
    if (!/^[a-f0-9]{24}$/.test(jobId)) {
      res.status(400).json({ ok: false, error: 'Invalid job identifier.' });
      return;
    }
    const job = defaultPhotoQueue.getJobForUser(user.userKey, jobId);
    if (!job) {
      res.status(404).json({ ok: false, error: 'Photo editing job not found.' });
      return;
    }
    res.json({ ok: true, job });
  });

  app.post('/api/photo-editor/jobs/:jobId/retry', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const jobId = String(req.params.jobId ?? '');
    if (!/^[a-f0-9]{24}$/.test(jobId)) {
      res.status(400).json({ ok: false, error: 'Invalid job identifier.' });
      return;
    }
    const retried = defaultPhotoQueue.retryJob(user.userKey, jobId);
    if (!retried.ok) {
      res.status(retried.status).json(retried);
      return;
    }
    res.json(retried);
  });

  app.get('/api/photo-editor/files/:jobId', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const jobId = String(req.params.jobId ?? '');
    if (!/^[a-f0-9]{24}$/.test(jobId)) {
      res.status(400).json({ error: 'Invalid job identifier.' });
      return;
    }
    const kind = req.query.kind === 'original' ? 'original' : 'edited';
    const file = defaultPhotoQueue.getJobFileForUser(user.userKey, jobId, kind);
    if (!file) {
      res.status(404).json({ error: 'Image file not found.' });
      return;
    }
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `${disposition}; filename="${file.filename.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(file.absPath);
  });

  app.delete('/api/photo-editor/jobs/:jobId', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const jobId = String(req.params.jobId ?? '');
    if (!/^[a-f0-9]{24}$/.test(jobId)) {
      res.status(400).json({ error: 'Invalid job identifier.' });
      return;
    }
    res.json({ ok: defaultPhotoQueue.deleteJobForUser(user.userKey, jobId) });
  });

  app.get('/api/github/status', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    res.json(await getGitHubStatus());
  });

  app.get('/api/github/repos', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const out = await listGitHubRepos();
    res.status(out.ok ? 200 : 503).json(out);
  });

  app.post('/api/github/create-repo', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const { name, description, isPrivate, confirmed } = req.body ?? {};
    if (!confirmed) {
      res.status(400).json({ error: 'Explicit user confirmation is required to create a GitHub repository.' });
      return;
    }
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Provide a valid repository name.' });
      return;
    }
    const result = await createGitHubRepo({
      name,
      description: typeof description === 'string' ? description : undefined,
      isPrivate: Boolean(isPrivate),
    });
    res.status(result.status).json(result);
  });

  app.post('/api/github/push-file', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const { owner, repo, filePath, content, commitMessage, branch, confirmed } = req.body ?? {};
    if (!confirmed) {
      res.status(400).json({ error: 'Explicit user confirmation is required before pushing commits to GitHub.' });
      return;
    }
    if (
      typeof owner !== 'string' ||
      typeof repo !== 'string' ||
      typeof filePath !== 'string' ||
      typeof content !== 'string'
    ) {
      res.status(400).json({ error: 'Provide owner, repo, filePath, and content.' });
      return;
    }
    const result = await pushFileToGitHubRepo({
      owner,
      repo,
      filePath,
      content,
      commitMessage: typeof commitMessage === 'string' ? commitMessage : `Update ${filePath}`,
      branch: typeof branch === 'string' ? branch : 'main',
    });
    res.status(result.status).json(result);
  });

  app.get('/api/android/release-info', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    res.json(await inspectAndroidReleaseEnvironment());
  });

  app.post('/api/android/build', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const { buildTarget, confirmed } = req.body ?? {};
    if (!confirmed) {
      res.status(400).json({ error: 'Explicit confirmation is required before running Gradle release build.' });
      return;
    }
    const result = await runLocalGradleReleaseBuild(normalizeReleaseTarget(buildTarget));
    res.status(result.status).json(result);
  });

  app.get('/api/android/download-apk', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const out = readVerifiedLocalBinary('apk');
    if (!out.ok || !out.buffer) {
      res.status(404).json({ error: out.error });
      return;
    }
    res.setHeader('Content-Type', out.mimeType || 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename || 'app-release.apk'}"`);
    res.setHeader('Content-Length', String(out.buffer.byteLength));
    res.send(out.buffer);
  });

  app.get('/api/android/download-aab', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const out = readVerifiedLocalBinary('aab');
    if (!out.ok || !out.buffer) {
      res.status(404).json({ error: out.error });
      return;
    }
    res.setHeader('Content-Type', out.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename || 'app-release.aab'}"`);
    res.setHeader('Content-Length', String(out.buffer.byteLength));
    res.send(out.buffer);
  });

  app.get('/api/android/download-all', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const out = await createLocalReleaseAllZip();
    if (!out.ok || !out.buffer) {
      res.status(404).json({ error: out.error });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Foros-Creation-AI-Release.zip"');
    res.setHeader('Content-Length', String(out.buffer.byteLength));
    res.send(out.buffer);
  });

  app.get('/api/android/download-source', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    try {
      const zipBuffer = await createAndroidProjectZipBuffer();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="Foros-Creation-AI-Android-Studio-Project.zip"',
      );
      res.setHeader('Content-Length', String(zipBuffer.byteLength));
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to package Android Studio project archive.',
      });
    }
  });

  app.post('/api/github/android-release/trigger', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const { owner, repo, branch, buildTarget, runTests, confirmed } = req.body ?? {};
    if (!confirmed) {
      res.status(400).json({ error: 'Explicit user confirmation is required to start a release build.' });
      return;
    }
    if (typeof owner !== 'string' || typeof repo !== 'string' || !owner.trim() || !repo.trim()) {
      res.status(400).json({ error: 'Select a valid GitHub repository (owner and repo).' });
      return;
    }
    const result = await triggerAndroidReleaseWorkflow({
      owner,
      repo,
      branch: typeof branch === 'string' ? branch : 'main',
      buildTarget: normalizeReleaseTarget(buildTarget),
      runTests: runTests !== false,
    });
    res.status(result.status).json(result);
  });

  app.get('/api/github/android-release/runs', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const owner = typeof req.query.owner === 'string' ? req.query.owner : '';
    const repo = typeof req.query.repo === 'string' ? req.query.repo : '';
    if (!owner.trim() || !repo.trim()) {
      res.status(400).json({ error: 'Provide owner and repo query parameters.' });
      return;
    }
    const result = await listAndroidReleaseRuns({ owner, repo });
    res.status(result.status).json(result);
  });

  app.get('/api/github/android-release/artifact', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const owner = typeof req.query.owner === 'string' ? req.query.owner : '';
    const repo = typeof req.query.repo === 'string' ? req.query.repo : '';
    const artifactId = Number(req.query.artifactId);
    const result = await downloadAndroidReleaseArtifact({ owner, repo, artifactId });
    if (!result.ok || !result.buffer) {
      res.status(result.status).json({ error: result.error ?? 'Failed to download artifact.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename || 'Foros-Creation-AI-Release.zip'}"`,
    );
    res.setHeader('Content-Length', String(result.buffer.byteLength));
    res.send(result.buffer);
  });

  app.get('/api/github/android-release/file', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const owner = typeof req.query.owner === 'string' ? req.query.owner : '';
    const repo = typeof req.query.repo === 'string' ? req.query.repo : '';
    const artifactId = Number(req.query.artifactId);
    const ext = req.query.ext === 'aab' ? 'aab' : 'apk';
    const result = await downloadExtractedBinaryFromArtifact({ owner, repo, artifactId, extension: ext });
    if (!result.ok || !result.buffer) {
      res.status(result.status).json({ error: result.error ?? `Failed to download .${ext} binary.` });
      return;
    }
    res.setHeader('Content-Type', result.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename || `Foros-Creation-AI-1.0.0-release.${ext}`}"`,
    );
    res.setHeader('Content-Length', String(result.buffer.byteLength));
    res.send(result.buffer);
  });

  app.get('/api/terminal/runtimes', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    res.json(getRuntimeBackendInfo());
  });

  app.post('/api/terminal/execute', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const { command, cwd, sessionId, confirmed, timeoutSec } = req.body ?? {};
    if (typeof command !== 'string' || !command.trim()) {
      res.status(400).json({ error: 'Please provide a command string.' });
      return;
    }
    const result = await runSandboxedCommand({
      userKey: user.userKey,
      sessionId: typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim().slice(0, 64) : 'default',
      command,
      cwdRel: typeof cwd === 'string' ? cwd : '',
      confirmed: Boolean(confirmed),
      timeoutSec: typeof timeoutSec === 'number' ? timeoutSec : 15,
    });
    res.json(result);
  });

  app.post('/api/terminal/stop', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const sid = typeof req.body?.sessionId === 'string' ? req.body.sessionId.slice(0, 64) : 'default';
    res.json({ stopped: stopActiveProcess(user.userKey, sid) });
  });

  app.get('/api/terminal/files', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    try {
      const userRoot = ensureUserSandbox(user.userKey);
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const items = listSandboxDirectory(userRoot, relPath);
      res.json({ path: relPath, items });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not list directory.' });
    }
  });

  app.get('/api/terminal/file', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    try {
      const userRoot = ensureUserSandbox(user.userKey);
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!relPath) {
        res.status(400).json({ error: 'Missing file path.' });
        return;
      }
      const { absPath, normalizedRel } = resolveSandboxPath(userRoot, relPath);
      if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }
      const content = fs.readFileSync(absPath, 'utf8').slice(0, 500_000);
      res.json({ path: normalizedRel, content });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not read file.' });
    }
  });

  app.put('/api/terminal/file', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    try {
      const userRoot = ensureUserSandbox(user.userKey);
      const { path: relPath, content } = req.body ?? {};
      if (typeof relPath !== 'string' || !relPath.trim() || typeof content !== 'string') {
        res.status(400).json({ error: 'Provide valid path and content strings.' });
        return;
      }
      if (content.length > 500_000) {
        res.status(413).json({ error: 'File exceeds 500 KB limit.' });
        return;
      }
      const { absPath, normalizedRel } = resolveSandboxPath(userRoot, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, content, 'utf8');
      res.json({ ok: true, path: normalizedRel, sizeBytes: Buffer.byteLength(content, 'utf8') });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not write file.' });
    }
  });

  app.post('/api/terminal/mkdir', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    try {
      const userRoot = ensureUserSandbox(user.userKey);
      const relPath = typeof req.body?.path === 'string' ? req.body.path : '';
      if (!relPath.trim()) {
        res.status(400).json({ error: 'Provide a directory path.' });
        return;
      }
      const { absPath, normalizedRel } = resolveSandboxPath(userRoot, relPath);
      fs.mkdirSync(absPath, { recursive: true });
      res.json({ ok: true, path: normalizedRel });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create directory.' });
    }
  });

  app.post('/api/terminal/rename', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    try {
      const userRoot = ensureUserSandbox(user.userKey);
      const { fromPath, toPath } = req.body ?? {};
      if (typeof fromPath !== 'string' || typeof toPath !== 'string' || !fromPath.trim() || !toPath.trim()) {
        res.status(400).json({ error: 'Provide valid fromPath and toPath.' });
        return;
      }
      const src = resolveSandboxPath(userRoot, fromPath);
      const dst = resolveSandboxPath(userRoot, toPath);
      if (!fs.existsSync(src.absPath)) {
        res.status(404).json({ error: 'Source path not found.' });
        return;
      }
      fs.mkdirSync(path.dirname(dst.absPath), { recursive: true });
      fs.renameSync(src.absPath, dst.absPath);
      res.json({ ok: true, path: dst.normalizedRel });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not rename item.' });
    }
  });

  app.delete('/api/terminal/file', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;
    const { path: relPath, confirmed } = req.body ?? {};
    if (!confirmed) {
      res.status(400).json({ error: 'Explicit confirmation is required to delete files.' });
      return;
    }
    try {
      const userRoot = ensureUserSandbox(user.userKey);
      if (typeof relPath !== 'string' || !relPath.trim()) {
        res.status(400).json({ error: 'Provide a valid path to delete.' });
        return;
      }
      const { absPath, normalizedRel } = resolveSandboxPath(userRoot, relPath);
      if (absPath === path.resolve(userRoot)) {
        res.status(403).json({ error: 'Cannot delete sandbox root.' });
        return;
      }
      if (fs.existsSync(absPath)) {
        fs.rmSync(absPath, { recursive: true, force: true });
      }
      res.json({ ok: true, deleted: normalizedRel });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not delete item.' });
    }
  });

  app.post('/api/ai-terminal', async (req: Request, res: Response) => {
    const user = await requireGoogleUser(req, res);
    if (!user) return;

    const { prompt, cwd, sessionId, language } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 6000) {
      res.status(400).json({ error: 'Please provide an instruction for the AI terminal.' });
      return;
    }

    const safeCwd = typeof cwd === 'string' ? cwd : '';
    const safeSession = typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim().slice(0, 64) : 'default';
    const replyLang = language === 'en' ? 'English' : 'Bengali (বাংলা) with clear code/command names in English';
    const toolLogs: ExecutedToolLog[] = [];
    const pendingConfirmations: PendingConfirmationItem[] = [];
    const driveActions: DriveActionRequest[] = [];

    const sysInstruction = [
      'You are Foros Creation AI Terminal Agent operating inside an isolated per-user Linux sandbox.',
      `Current working directory: "${safeCwd || '/'}".`,
      'Use the declared structured function tools to inspect directories, create projects/files, edit code, run Python/Node.js/Git commands, and queue Google Drive sync actions.',
      'Never chain commands with &&, ;, or |. Never use sudo, apt on host, or Docker commands.',
      `For destructive actions (delete_file, rm, mv) or installing packages (install_package), call the appropriate tool—the system automatically pauses for user confirmation.`,
      `Summarize what you did and show exact commands/outputs concisely in ${replyLang}.`,
    ].join('\n');

    try {
      const { result: turn1Raw } = await runWithModelFallback((model) =>
        ai.interactions.create({
          model,
          input: prompt.trim(),
          system_instruction: sysInstruction,
          tools: AI_TERMINAL_TOOL_DECLARATIONS,
          generation_config: { thinking_level: 'low' },
          store: false,
        } as Parameters<typeof ai.interactions.create>[0]),
      );
      const turn1 = turn1Raw as { steps?: Array<Record<string, unknown>>; output_text?: string };

      const firstSteps = (turn1.steps ?? []) as Array<{
        type?: string;
        id?: string;
        name?: string;
        arguments?: Record<string, unknown>;
      }>;
      const fnCalls = firstSteps.filter((s) => s.type === 'function_call' && typeof s.name === 'string');

      if (fnCalls.length === 0) {
        res.json({
          reply: (turn1.output_text ?? '').trim() || 'Ready.',
          toolLogs,
          pendingConfirmations,
          driveActions,
        });
        return;
      }

      const resultSteps = [];
      for (const call of fnCalls.slice(0, 6)) {
        const execOut = await executeServerToolCall(
          user.userKey,
          safeSession,
          safeCwd,
          String(call.name),
          (call.arguments ?? {}) as Record<string, unknown>,
        );
        toolLogs.push(execOut.log);
        if (execOut.pending) pendingConfirmations.push(execOut.pending);
        if (execOut.driveAction) driveActions.push(execOut.driveAction);

        resultSteps.push({
          type: 'function_result' as const,
          call_id: String(call.id || `call_${Date.now()}`),
          name: String(call.name),
          result: JSON.stringify(execOut.resultForModel),
        });
      }

      const sanitizedTurn1Steps = (turn1.steps ?? [])
        .map((step) => {
          const maybeContent = (step as { content?: unknown }).content;
          if (!Array.isArray(maybeContent)) return step;
          const filtered = (maybeContent as Array<Record<string, unknown>>).filter(
            (block) =>
              block?.type !== 'text' ||
              (typeof block.text === 'string' && block.text.trim().length > 0),
          );
          return { ...step, content: filtered };
        })
        .filter((step) => {
          const maybeContent = (step as { content?: unknown }).content;
          return !Array.isArray(maybeContent) || maybeContent.length > 0;
        });

      const continuationInput = [
        { type: 'user_input' as const, content: [{ type: 'text' as const, text: prompt.trim() }] },
        ...sanitizedTurn1Steps,
        ...resultSteps,
      ];

      const { result: turn2Raw } = await runWithModelFallback((model) =>
        ai.interactions.create({
          model,
          input: continuationInput as Parameters<typeof ai.interactions.create>[0]['input'],
          system_instruction: sysInstruction,
          tools: AI_TERMINAL_TOOL_DECLARATIONS,
          generation_config: { thinking_level: 'low' },
          store: false,
        } as Parameters<typeof ai.interactions.create>[0]),
      );
      const turn2 = turn2Raw as { output_text?: string };

      res.json({
        reply: (turn2.output_text ?? '').trim() || 'Completed requested terminal actions.',
        toolLogs,
        pendingConfirmations,
        driveActions,
      });
    } catch (err) {
      const { status, message } = getFriendlyApiError(err);
      res.status(status).json({ error: message, toolLogs, pendingConfirmations, driveActions });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const httpServer = http.createServer(app);
  attachTerminalWebSocket(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Foros Creation AI server running on http://localhost:${PORT} (WebSocket terminal at /ws/terminal)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
