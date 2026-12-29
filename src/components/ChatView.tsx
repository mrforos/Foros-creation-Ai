import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  Globe,
  HardDrive,
  History,
  Image as ImageIcon,
  Languages,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Mic,
  Paperclip,
  PenLine,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Undo2,
  Volume2,
  Wand2,
  X,
  Brain,
} from 'lucide-react';
import type {
  ChatAttachment,
  ChatMessage,
  ChatMode,
  ChatThread,
  DatasetEntry,
  DrivePhotoHistoryItem,
  DriveWorkspaceMap,
  Language,
  ModelConfig,
  PhotoEditorHealthResponse,
  PhotoEditJobResponse,
  ResponseLanguage,
  SourceCitation,
  StorageAllocationItem,
  ThinkingLevel,
} from '../types/foros';
import {
  buildEffectiveSystemInstruction,
  classifyAttachmentFile,
  detectLiveSearchIntent,
  estimateTokensAndBytes,
  getModePresetConfig,
  retrieveRelevantDatasetEntries,
  SUPPORTED_RESPONSE_LANGUAGES,
} from '../utils/forosLogic';
import {
  analyzePhotoEditInstruction,
  type QwenOutputFormat,
} from '../utils/qwenPhotoEditorLogic';
import {
  downloadDriveFile,
  ensureForosWorkspace,
  fetchDriveFileAsBase64,
  loadPhotoHistoryFromDrive,
  savePhotoHistoryEntryToDrive,
  uploadLocalFileToDrive,
} from '../services/googleDrive';
import { ForosLogo } from './ForosLogo';
import { ImageCompareSlider } from './ImageCompareSlider';
import { MarkdownMessage } from './MarkdownMessage';
import { MaskBrushCanvas } from './MaskBrushCanvas';

interface ChatViewProps {
  language: Language;
  modelConfig: ModelConfig;
  storageAllocations: StorageAllocationItem[];
  datasets: DatasetEntry[];
  threads: ChatThread[];
  activeThreadId: string;
  accessToken?: string | null;
  driveWorkspace?: DriveWorkspaceMap | null;
  onDriveWorkspaceReady?: (map: DriveWorkspaceMap) => void;
  onAuthExpired?: () => void;
  onSelectThread: (id: string) => void;
  onNewThread: () => void;
  onDeleteThread: (id: string) => void;
  onUpdateThreadMessages: (threadId: string, messages: ChatMessage[], maybeTitle?: string) => void;
  onChangeThinkingLevel: (level: ThinkingLevel) => void;
}

const MODE_OPTIONS: Array<{
  id: ChatMode;
  labelBn: string;
  labelEn: string;
  icon: typeof MessageSquare;
  placeholderBn: string;
  placeholderEn: string;
}> = [
  {
    id: 'general',
    labelBn: 'সাধারণ চ্যাট',
    labelEn: 'General',
    icon: MessageSquare,
    placeholderBn: 'যেকোনো প্রশ্ন করুন, ছবি বা PDF সংযুক্ত করুন, অথবা ভয়েসে বলুন…',
    placeholderEn: 'Ask anything, attach an image/PDF, or use voice…',
  },
  {
    id: 'search',
    labelBn: 'ওয়েব সার্চ',
    labelEn: 'Web Search',
    icon: Globe,
    placeholderBn: 'সাম্প্রতিক খবর, তথ্য বা যেকোনো বিষয় ওয়েব থেকে খুঁজে নিন…',
    placeholderEn: 'Search the live web for news, facts, or updates…',
  },
  {
    id: 'code',
    labelBn: 'কোডিং',
    labelEn: 'Code',
    icon: Code2,
    placeholderBn: 'কোড লিখুন, বাগ ফিক্স করুন বা যেকোনো স্ক্রিপ্ট ব্যাখ্যা করুন…',
    placeholderEn: 'Write code, fix bugs, or explain architecture…',
  },
  {
    id: 'translate',
    labelBn: 'অনুবাদ',
    labelEn: 'Translate',
    icon: Languages,
    placeholderBn: 'যে কোনো ভাষার লেখা পেস্ট করুন — নির্ভুল অনুবাদ পাবেন…',
    placeholderEn: 'Paste text in any language for an accurate translation…',
  },
  {
    id: 'summarize',
    labelBn: 'সারাংশ',
    labelEn: 'Summarize',
    icon: FileText,
    placeholderBn: 'বড় লেখা, লিংক বা PDF/ফাইল দিয়ে সংক্ষিপ্ত সারাংশ নিন…',
    placeholderEn: 'Paste long text, a URL, or attach a PDF to summarize…',
  },
  {
    id: 'reasoning',
    labelBn: 'গণিত ও যুক্তি',
    labelEn: 'Math & Logic',
    icon: Brain,
    placeholderBn: 'গণিত, হিসাব বা জটিল যুক্তির প্রশ্ন ধাপে ধাপে সমাধান করুন…',
    placeholderEn: 'Solve math, logic, or analysis problems step by step…',
  },
  {
    id: 'creative',
    labelBn: 'লেখালেখি',
    labelEn: 'Write',
    icon: PenLine,
    placeholderBn: 'ইমেইল, প্রবন্ধ, ক্যাপশন, গল্প বা স্ক্রিপ্ট লিখতে বলুন…',
    placeholderEn: 'Draft emails, essays, captions, stories, or scripts…',
  },
];

const QUICK_STARTERS_BN: Array<{ mode: ChatMode; label: string; prompt: string }> = [
  {
    mode: 'search',
    label: 'লাইভ ওয়েব সার্চ',
    prompt: 'আজকের প্রযুক্তি ও AI দুনিয়ার গুরুত্বপূর্ণ ৩টি খবর সংক্ষেপে বলো।',
  },
  {
    mode: 'translate',
    label: 'মাল্টি-ল্যাংগুয়েজ অনুবাদ',
    prompt: 'Translate this into English, Hindi, and Arabic politely: "Foros Creation AI আমাদের সবার জন্য সহজ ও নির্ভুল সহায়ক।"',
  },
  {
    mode: 'code',
    label: 'কোডিং সহায়তা',
    prompt: 'একটি নিরাপদ TypeScript ফাংশন লিখো যা ইমেইল ঠিকানা যাচাই করে এবং ৩টি টেস্ট কেস দেখাও।',
  },
  {
    mode: 'reasoning',
    label: '100 GB স্টোরেজ হিসাব',
    prompt: 'Foros Creation AI-এর 100 GB স্টোরেজ বণ্টন দেখাও এবং যদি Training datasets 35 GB থেকে 42 GB করা হয়, তবে কোন অংশ কমাতে হবে তা হিসাব করো।',
  },
];

const QUICK_STARTERS_EN: Array<{ mode: ChatMode; label: string; prompt: string }> = [
  {
    mode: 'search',
    label: 'Live Web Search',
    prompt: 'Summarize 3 notable recent technology and AI updates with verified sources.',
  },
  {
    mode: 'translate',
    label: 'Multilingual Translation',
    prompt: 'Translate naturally into Bengali, Hindi, Spanish, and Arabic: "Welcome to Foros Creation AI, your accurate personal assistant."',
  },
  {
    mode: 'code',
    label: 'Code Helper',
    prompt: 'Write a clean TypeScript helper that validates email addresses and include 3 test examples.',
  },
  {
    mode: 'reasoning',
    label: '100 GB Storage Math',
    prompt: 'Show the Foros Creation AI 100 GB blueprint and calculate how to adjust if Training datasets increases from 35 GB to 42 GB.',
  },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function safeHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function ChatView({
  language,
  modelConfig,
  storageAllocations,
  datasets,
  threads,
  activeThreadId,
  accessToken,
  driveWorkspace,
  onDriveWorkspaceReady,
  onAuthExpired,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onUpdateThreadMessages,
  onChangeThinkingLevel,
}: ChatViewProps) {
  const bn = language === 'bn';
  const activeThread = threads.find((t) => t.id === activeThreadId) ?? threads[0];

  const [input, setInput] = useState('');
  const [chatMode, setChatMode] = useState<ChatMode>('general');
  const [responseLanguage, setResponseLanguage] = useState<ResponseLanguage>(
    modelConfig.defaultResponseLanguage ?? 'auto',
  );
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [attachments, setAttachments] = useState<Array<ChatAttachment & { previewDataUrl?: string }>>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [isStreaming, setIsStreaming] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [loadingTtsId, setLoadingTtsId] = useState<string | null>(null);

  const [refineNote, setRefineNote] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [chatMaskOpen, setChatMaskOpen] = useState(false);
  const [chatMaskBase64, setChatMaskBase64] = useState<string | null>(null);
  const [photoFormat, setPhotoFormat] = useState<QwenOutputFormat>('png');
  const [chatImgDims, setChatImgDims] = useState<{ w: number; h: number }>({ w: 640, h: 480 });
  const [editingProgress, setEditingProgress] = useState<{
    messageId: string;
    jobId?: string;
    stage: string;
  } | null>(null);
  const [photoHealth, setPhotoHealth] = useState<PhotoEditorHealthResponse | null>(null);
  const [showHwDetails, setShowHwDetails] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [drivePhotoHistory, setDrivePhotoHistory] = useState<DrivePhotoHistoryItem[]>([]);
  const [recentServerJobs, setRecentServerJobs] = useState<PhotoEditJobResponse[]>([]);

  const jobMessageMapRef = useRef<Map<string, string>>(new Map());
  const originalRootRef = useRef<Map<string, { name: string; mimeType: string; sizeBytes: number; base64Data: string; previewDataUrl?: string }>>(new Map());
  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const activeModeMeta = MODE_OPTIONS.find((m) => m.id === chatMode) ?? MODE_OPTIONS[0];
  const starters = bn ? QUICK_STARTERS_BN : QUICK_STARTERS_EN;
  const inputStats = estimateTokensAndBytes(input);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeThread?.messages.length, isStreaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      audioElRef.current?.pause();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleSelectMode = (nextMode: ChatMode) => {
    setChatMode(nextMode);
    const preset = getModePresetConfig(nextMode);
    setWebSearchEnabled(preset.enableWebSearch);
    onChangeThinkingLevel(preset.recommendedThinking);
  };

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const processFiles = async (fileList: FileList | File[]) => {
    setErrorBanner(null);
    const incoming = Array.from(fileList);
    if (attachments.length + incoming.length > 4) {
      setErrorBanner(
        bn
          ? 'এক সাথে সর্বোচ্চ ৪টি ফাইল বা ছবি সংযুক্ত করা যাবে।'
          : 'You can attach up to 4 files per message.',
      );
      return;
    }

    const nextItems: Array<ChatAttachment & { previewDataUrl?: string }> = [];
    for (const file of incoming) {
      const checked = classifyAttachmentFile(file.name, file.type, file.size);
      if (!checked.ok) {
        setErrorBanner(checked.error);
        continue;
      }

      try {
        if (checked.kind === 'image') {
          const base64Data = await readFileAsBase64(file);
          nextItems.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType: checked.normalizedMime,
            kind: 'image',
            sizeBytes: file.size,
            base64Data,
            previewDataUrl: `data:${checked.normalizedMime};base64,${base64Data}`,
          });
        } else if (checked.kind === 'document') {
          const base64Data = await readFileAsBase64(file);
          nextItems.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType: 'application/pdf',
            kind: 'document',
            sizeBytes: file.size,
            base64Data,
          });
        } else {
          const textContent = await file.text();
          nextItems.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType: checked.normalizedMime,
            kind: 'text',
            sizeBytes: file.size,
            textContent: textContent.slice(0, 60000),
          });
        }
      } catch {
        setErrorBanner(bn ? `"${file.name}" পড়া যায়নি।` : `Could not read "${file.name}".`);
      }
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems].slice(0, 4));
    }
  };

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const handleToggleVoice = async () => {
    setErrorBanner(null);

    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorBanner(
        bn
          ? 'এই ব্রাউজারে মাইক্রোফোন রেকর্ডিং সমর্থিত নয়।'
          : 'Microphone recording is not supported in this browser.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blobType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: blobType });
        if (blob.size < 300) return;

        setIsTranscribing(true);
        try {
          const base64Data = await readFileAsBase64(
            new File([blob], 'voice.webm', { type: blobType }),
          );
          const resp = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64: base64Data,
              mimeType: blobType,
              languageHint: responseLanguage === 'auto' ? 'auto' : responseLanguage,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            throw new Error(data.error || 'Transcription failed.');
          }
          if (data.text) {
            setInput((prev) => (prev.trim() ? `${prev.trim()} ${data.text}` : data.text));
          }
        } catch (err) {
          setErrorBanner(
            err instanceof Error
              ? err.message
              : bn
                ? 'ভয়েস টেক্সটে রূপান্তর করা যায়নি।'
                : 'Could not transcribe voice recording.',
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorBanner(
        bn
          ? 'মাইক্রোফোন ব্যবহারের অনুমতি পাওয়া যায়নি।'
          : 'Microphone access was denied.',
      );
    }
  };

  const handleToggleReadAloud = async (message: ChatMessage) => {
    if (speakingMessageId === message.id) {
      audioElRef.current?.pause();
      audioElRef.current = null;
      setSpeakingMessageId(null);
      return;
    }

    audioElRef.current?.pause();
    audioElRef.current = null;
    setSpeakingMessageId(null);
    setLoadingTtsId(message.id);
    setErrorBanner(null);

    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: message.content,
          language:
            message.responseLanguage && message.responseLanguage !== 'auto'
              ? message.responseLanguage
              : responseLanguage !== 'auto'
                ? responseLanguage
                : language,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.audioBase64) {
        throw new Error(data.error || 'Audio generation failed.');
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audio.onended = () => setSpeakingMessageId(null);
      audio.onerror = () => {
        setSpeakingMessageId(null);
        setErrorBanner(bn ? 'অডিও চালানো যায়নি।' : 'Audio playback failed.');
      };
      audioElRef.current = audio;
      setSpeakingMessageId(message.id);
      await audio.play();
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : bn
            ? 'অডিও তৈরি করা যায়নি।'
            : 'Could not generate speech audio.',
      );
    } finally {
      setLoadingTtsId(null);
    }
  };

  const handleRefinePrompt = async () => {
    const trimmed = input.trim();
    if (!trimmed || isRefining) return;
    setIsRefining(true);
    setErrorBanner(null);
    setRefineNote(null);

    try {
      const response = await fetch('/api/refine-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          language: responseLanguage === 'auto' ? language : responseLanguage,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setErrorBanner(data.error || (bn ? 'প্রম্পট অপ্টিমাইজ করা যায়নি।' : 'Could not optimize prompt.'));
        return;
      }
      if (data.improvedPrompt) {
        setInput(data.improvedPrompt);
        setRefineNote(data.explanation || (bn ? 'প্রম্পট আরও নির্ভুল করা হয়েছে।' : 'Prompt refined for accuracy.'));
      }
    } catch {
      setErrorBanner(bn ? 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।' : 'Could not reach the server.');
    } finally {
      setIsRefining(false);
    }
  };

  const attachedImage = attachments.find((att) => att.kind === 'image' && att.base64Data);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    fetch('/api/photo-editor/health', {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setPhotoHealth(data as PhotoEditorHealthResponse);
      })
      .catch(() => {
        // Non-blocking health check
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  useEffect(() => {
    if (!attachedImage?.previewDataUrl) {
      setChatMaskOpen(false);
      setChatMaskBase64(null);
      return;
    }
    const img = new Image();
    img.onload = () => setChatImgDims({ w: img.naturalWidth || 640, h: img.naturalHeight || 480 });
    img.src = attachedImage.previewDataUrl;
  }, [attachedImage?.previewDataUrl]);

  const fetchAuthorizedBlobUrl = async (url: string, token: string): Promise<string> => {
    const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (resp.status === 401) {
      onAuthExpired?.();
      throw new Error('Google session expired.');
    }
    if (!resp.ok) {
      throw new Error(`Could not load image file (HTTP ${resp.status}).`);
    }
    const blob = await resp.blob();
    return URL.createObjectURL(blob);
  };

  const downloadAuthorizedPhoto = async (url: string, filename: string) => {
    if (!accessToken) return;
    try {
      const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      if (!resp.ok) throw new Error('Download failed.');
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const loadAuthorizedImageIntoComposer = async (
    url: string,
    filename: string,
    mimeType: string,
    noteText: string,
  ) => {
    if (!accessToken) return;
    setErrorBanner(null);
    try {
      const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      if (!resp.ok) throw new Error('Could not load image for editing.');
      const blob = await resp.blob();
      const file = new File([blob], filename, { type: blob.type || mimeType });
      const base64Data = await readFileAsBase64(file);
      const normalizedMime = blob.type || mimeType || 'image/png';
      setAttachments([
        {
          id: `att-${Date.now()}`,
          name: filename,
          mimeType: normalizedMime,
          kind: 'image',
          sizeBytes: file.size,
          base64Data,
          previewDataUrl: `data:${normalizedMime};base64,${base64Data}`,
        },
      ]);
      setChatMaskBase64(null);
      setChatMaskOpen(false);
      setRefineNote(noteText);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const pollPhotoEditJob = async (
    jobId: string,
    assistantId: string,
    threadId: string,
    currentMessages: ChatMessage[],
    originalPreviewUrl?: string,
    t0 = Date.now(),
  ) => {
    if (!accessToken) return;
    jobMessageMapRef.current.set(assistantId, jobId);

    for (let attempt = 0; attempt < 240; attempt += 1) {
      const resp = await fetch(`/api/photo-editor/jobs/${jobId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      if (!resp.ok) {
        throw new Error(`Status check failed (HTTP ${resp.status}).`);
      }
      const data = (await resp.json()) as { ok: boolean; job: PhotoEditJobResponse };
      const job = data.job;

      if (job.status === 'queued' || job.status === 'processing') {
        const qInfo = job.queuePosition ? ` (#${job.queuePosition} in queue)` : '';
        setEditingProgress({
          messageId: assistantId,
          jobId,
          stage: `${job.stageMessage}${qInfo}`,
        });
        await new Promise((r) => setTimeout(r, 850));
        continue;
      }

      if (job.status === 'failed') {
        const msg = job.error || 'Qwen/Qwen-Image-2.1 could not complete this photo edit.';
        onUpdateThreadMessages(
          threadId,
          currentMessages.map((m) =>
            m.id === assistantId ? { ...m, content: msg, isError: true } : m,
          ),
        );
        setErrorBanner(msg);
        return;
      }

      if (job.status === 'completed' && job.previewUrl) {
        let editedPreviewUrl: string | undefined;
        try {
          editedPreviewUrl = await fetchAuthorizedBlobUrl(job.previewUrl, accessToken);
        } catch {
          editedPreviewUrl = undefined;
        }
        onUpdateThreadMessages(
          threadId,
          currentMessages.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isError: false,
                  content:
                    job.summary ||
                    (bn
                      ? 'Qwen/Qwen-Image-2.1 দ্বারা ছবিটি সফলভাবে এডিট হয়েছে।'
                      : 'Edited photo generated by Qwen/Qwen-Image-2.1.'),
                  latencyMs: Date.now() - t0,
                  editedImage: {
                    jobId: job.id,
                    filename: job.outputFilename || 'edited.png',
                    mimeType: job.outputMime || 'image/png',
                    width: job.outputWidth,
                    height: job.outputHeight,
                    sizeBytes: job.outputSizeBytes,
                    modelId: 'Qwen/Qwen-Image-2.1',
                    executionMode: job.executionMode,
                    category: job.category,
                    summaryLabel: job.summaryLabel,
                    instruction: job.instruction,
                    preparedPrompt: job.preparedPrompt,
                    summary: job.summary,
                    originalUrl: job.originalUrl,
                    originalPreviewUrl,
                    editedPreviewUrl,
                    downloadUrl: job.downloadUrl || `/api/photo-editor/files/${job.id}?kind=edited&download=1`,
                  },
                }
              : m,
          ),
        );
        return;
      }
    }

    throw new Error('Photo edit job timed out waiting for worker completion.');
  };

  const submitUnifiedPhotoEdit = async (instructionText: string, maskOverride?: string | null) => {
    if (!activeThread || !attachedImage?.base64Data) return;
    if (!accessToken) {
      setErrorBanner(
        bn
          ? 'ফটো এডিটর ব্যবহার করতে প্রথমে Google দিয়ে সাইন ইন করুন।'
          : 'Please sign in with Google to use the Qwen/Qwen-Image-2.1 Photo Editor.',
      );
      return;
    }

    const imgSnapshot = { ...attachedImage };
    const maskToUse = maskOverride ?? chatMaskBase64 ?? undefined;
    const analysis = analyzePhotoEditInstruction(
      instructionText,
      true,
      Boolean(maskToUse),
      photoFormat,
    );

    if (analysis.needsMaskRecommended && !maskToUse) {
      setChatMaskOpen(true);
      setRefineNote(
        bn
          ? 'শুধু নির্দিষ্ট অংশ এডিট করতে ব্রাশ দিয়ে অংশটি চিহ্নিত করুন, অথবা আবার Send চাপুন।'
          : 'Paint the target region below for "Edit only the selected region", or adjust brush & click Apply Region Edit.',
      );
      return;
    }

    setErrorBanner(null);
    setRefineNote(null);
    setChatMaskOpen(false);
    setChatMaskBase64(null);
    setAttachments([]);
    setInput('');

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: instructionText,
      createdAt: new Date().toISOString(),
      mode: chatMode,
      responseLanguage,
      attachments: [
        {
          id: imgSnapshot.id,
          name: imgSnapshot.name,
          kind: 'image',
          mimeType: imgSnapshot.mimeType,
          sizeBytes: imgSnapshot.sizeBytes,
          previewDataUrl: imgSnapshot.previewDataUrl,
        },
      ],
    };
    const assistantId = `a-${Date.now() + 1}`;
    const placeholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      mode: chatMode,
      responseLanguage,
    };
    const nextBase = [...activeThread.messages, userMsg, placeholder];
    onUpdateThreadMessages(
      activeThread.id,
      nextBase,
      activeThread.messages.length === 0 ? instructionText.slice(0, 36) : undefined,
    );

    if (!originalRootRef.current.has(activeThread.id) && imgSnapshot.base64Data) {
      originalRootRef.current.set(activeThread.id, {
        name: imgSnapshot.name,
        mimeType: imgSnapshot.mimeType,
        sizeBytes: imgSnapshot.sizeBytes,
        base64Data: imgSnapshot.base64Data,
        previewDataUrl: imgSnapshot.previewDataUrl,
      });
    }

    setIsStreaming(true);
    setEditingProgress({
      messageId: assistantId,
      stage: bn
        ? 'Qwen/Qwen-Image-2.1 প্রম্পট প্রস্তুত ও কিউতে যোগ করা হচ্ছে…'
        : 'Preparing Qwen/Qwen-Image-2.1 prompt & queuing edit job…',
    });

    const t0 = Date.now();
    try {
      const resp = await fetch('/api/photo-editor/jobs', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          imageBase64: imgSnapshot.base64Data,
          maskBase64: maskToUse,
          originalName: imgSnapshot.name,
          instruction: instructionText,
          outputFormat: analysis.requiresTransparency ? 'png' : photoFormat,
        }),
      });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      const data = (await resp.json()) as { ok: boolean; job?: PhotoEditJobResponse; error?: string };
      if (!resp.ok || !data.ok || !data.job) {
        throw new Error(data.error || 'Could not queue photo editing job.');
      }

      await pollPhotoEditJob(
        data.job.id,
        assistantId,
        activeThread.id,
        nextBase,
        imgSnapshot.previewDataUrl,
        t0,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Photo editing service failed.';
      onUpdateThreadMessages(
        activeThread.id,
        nextBase.map((m) => (m.id === assistantId ? { ...m, content: msg, isError: true } : m)),
      );
      setErrorBanner(msg);
    } finally {
      setEditingProgress(null);
      setIsStreaming(false);
    }
  };

  const handleRetryPhotoJob = async (assistantMessageId: string) => {
    if (!activeThread || !accessToken || isStreaming) return;
    const jobId = jobMessageMapRef.current.get(assistantMessageId);
    if (!jobId) {
      setErrorBanner(
        bn ? 'পুনরায় চেষ্টা করতে ছবিটি আবার আপলোড করুন।' : 'Re-upload the photo to start a fresh edit job.',
      );
      return;
    }

    setErrorBanner(null);
    setIsStreaming(true);
    setEditingProgress({
      messageId: assistantMessageId,
      jobId,
      stage: bn ? 'জব পুনরায় কিউতে পাঠানো হচ্ছে…' : 'Re-queuing job for Qwen/Qwen-Image-2.1…',
    });

    const baseMessages = activeThread.messages;
    onUpdateThreadMessages(
      activeThread.id,
      baseMessages.map((m) =>
        m.id === assistantMessageId ? { ...m, content: '', isError: false } : m,
      ),
    );

    try {
      const resp = await fetch(`/api/photo-editor/jobs/${jobId}/retry`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      const data = (await resp.json()) as { ok: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Retry failed.');
      }
      const origUrl = originalRootRef.current.get(activeThread.id)?.previewDataUrl;
      await pollPhotoEditJob(jobId, assistantMessageId, activeThread.id, baseMessages, origUrl, Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Retry failed.';
      onUpdateThreadMessages(
        activeThread.id,
        baseMessages.map((m) =>
          m.id === assistantMessageId ? { ...m, content: msg, isError: true } : m,
        ),
      );
      setErrorBanner(msg);
    } finally {
      setEditingProgress(null);
      setIsStreaming(false);
    }
  };

  const handleSaveOriginalOrEditedToDrive = async (params: {
    kind: 'original' | 'edited';
    filename: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    base64Data?: string;
    serverUrl?: string;
    instruction?: string;
    category?: string;
    jobId?: string;
  }) => {
    if (!accessToken) return;
    try {
      const ws = driveWorkspace ?? (await ensureForosWorkspace(accessToken));
      if (!driveWorkspace) onDriveWorkspaceReady?.(ws);

      let bytes: Uint8Array;
      if (params.base64Data) {
        const clean = params.base64Data.replace(/^data:[^;]+;base64,/i, '');
        const bin = atob(clean);
        bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      } else if (params.serverUrl) {
        const resp = await fetch(params.serverUrl, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!resp.ok) throw new Error('Could not read file for Drive upload.');
        bytes = new Uint8Array(await resp.arrayBuffer());
      } else {
        throw new Error('No image bytes available.');
      }

      const fileBytes = new Uint8Array(bytes);
      const file = new File([fileBytes], params.filename, { type: params.mimeType });
      const targetFolder =
        params.kind === 'original' ? ws.folders.photoOriginals : ws.folders.photoEdits;
      const uploaded = await uploadLocalFileToDrive(accessToken, file, targetFolder);

      if (params.kind === 'edited' && params.instruction) {
        const updatedHistory = await savePhotoHistoryEntryToDrive(accessToken, ws.folders.photoEdits, {
          id: params.jobId || `edit-${Date.now()}`,
          createdAt: new Date().toISOString(),
          instruction: params.instruction,
          category: params.category || 'general_edit',
          originalName: params.filename,
          editedFilename: params.filename,
          editedDriveFileId: uploaded.id,
          mimeType: params.mimeType,
        });
        setDrivePhotoHistory(updatedHistory);
      }

      setRefineNote(
        bn
          ? `"${params.filename}" Google Drive-এ সংরক্ষিত হয়েছে (${params.kind === 'original' ? 'Photo-Originals' : 'Photo-Edits'})।`
          : `Saved "${params.filename}" privately to Google Drive (${params.kind === 'original' ? 'Photo-Originals' : 'Photo-Edits'}).`,
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Google Drive save failed.');
    }
  };

  const handleOpenPhotoHistory = async () => {
    setHistoryOpen(true);
    if (!accessToken) return;
    setLoadingHistory(true);
    try {
      const [jobsResp, ws] = await Promise.all([
        fetch('/api/photo-editor/jobs', { headers: { Authorization: `Bearer ${accessToken}` } })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        driveWorkspace
          ? Promise.resolve(driveWorkspace)
          : ensureForosWorkspace(accessToken).catch(() => null),
      ]);
      if (ws && !driveWorkspace) onDriveWorkspaceReady?.(ws);
      if (jobsResp && Array.isArray((jobsResp as { jobs?: PhotoEditJobResponse[] }).jobs)) {
        setRecentServerJobs((jobsResp as { jobs: PhotoEditJobResponse[] }).jobs);
      }
      if (ws) {
        const items = await loadPhotoHistoryFromDrive(accessToken, ws.folders.photoEdits).catch(() => []);
        setDrivePhotoHistory(items);
      }
    } finally {
      setLoadingHistory(false);
    }
  };

  const sendPrompt = async (rawPrompt: string, overrideMode?: ChatMode) => {
    if (!activeThread) return;
    const modeToUse = overrideMode ?? chatMode;
    const presetForMode = getModePresetConfig(modeToUse);
    const manualSearch = overrideMode ? presetForMode.enableWebSearch : webSearchEnabled;
    const prompt =
      rawPrompt.trim() ||
      (attachments.length > 0
        ? bn
          ? 'সংযুক্ত ফাইল/ছবিটি বিস্তারিত বিশ্লেষণ করে নির্ভুলভাবে ব্যাখ্যা করো।'
          : 'Analyze the attached file or image carefully and explain accurately.'
        : '');
    if (!prompt || isStreaming) return;

    // Distinguish pure chat/vision Q&A vs unified Qwen/Qwen-Image-2.1 photo editing
    const imageAtt = attachments.find((att) => att.kind === 'image' && att.base64Data);
    const photoCheck = analyzePhotoEditInstruction(
      prompt,
      Boolean(imageAtt),
      Boolean(chatMaskBase64),
      photoFormat,
    );
    if (photoCheck.intent === 'photo_edit' && imageAtt) {
      await submitUnifiedPhotoEdit(prompt);
      return;
    }

    const autoDetectedLive =
      modelConfig.autoWebSearch !== false && detectLiveSearchIntent(prompt);
    const useWebSearch = manualSearch || autoDetectedLive;
    const autoTriggered = !manualSearch && autoDetectedLive;

    if (useWebSearch && typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrorBanner(
        bn
          ? 'ইন্টারনেট সংযোগ নেই। নিয়ম অনুযায়ী লাইভ তথ্য না জেনে কোনো উত্তর তৈরি করা হয়নি।'
          : 'No internet connection detected. Live data will not be guessed without verified search results.',
      );
      return;
    }

    const clientTimeLabel = new Date().toLocaleString(bn ? 'bn-BD' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });

    const currentAttachments = [...attachments];
    setErrorBanner(null);
    setRefineNote(null);
    setInput('');
    setAttachments([]);

    const matchedEntries = retrieveRelevantDatasetEntries(prompt, datasets, 4);
    const systemInstruction = buildEffectiveSystemInstruction(
      modelConfig,
      storageAllocations,
      matchedEntries,
      {
        mode: modeToUse,
        responseLanguage,
        liveSearchActive: useWebSearch,
        retrievedAtFormatted: useWebSearch ? clientTimeLabel : undefined,
      },
    );

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      createdAt: new Date().toISOString(),
      mode: modeToUse,
      responseLanguage,
      webSearchUsed: useWebSearch,
      attachments:
        currentAttachments.length > 0
          ? currentAttachments.map((att) => ({
              id: att.id,
              name: att.name,
              kind: att.kind,
              mimeType: att.mimeType,
              sizeBytes: att.sizeBytes,
              previewDataUrl: att.previewDataUrl,
            }))
          : undefined,
      estimatedTokens: estimateTokensAndBytes(prompt).estimatedTokens,
    };

    const assistantId = `a-${Date.now() + 1}`;
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      mode: modeToUse,
      responseLanguage,
      webSearchUsed: useWebSearch,
      matchedDatasetIds: matchedEntries.map((entry) => entry.id),
      thinkingLevel: overrideMode ? presetForMode.recommendedThinking : modelConfig.thinkingLevel,
    };

    const nextBase = [...activeThread.messages, userMsg, placeholderAssistant];
    const shouldRename = activeThread.messages.length === 0;
    onUpdateThreadMessages(
      activeThread.id,
      nextBase,
      shouldRename ? (prompt.length > 36 ? `${prompt.slice(0, 36)}…` : prompt) : undefined,
    );

    const historyForApi = [
      ...activeThread.messages.filter((m) => !m.isError && m.content.trim().length > 0),
      userMsg,
    ]
      .slice(-16)
      .map((m) => ({ role: m.role, content: m.content.trim() }));

    setIsStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let accumulated = '';
    let finalLatency: number | undefined;
    let collectedSources: SourceCitation[] = [];
    let failedMessage: string | null = null;

    let serverRetrievedAt: string | undefined;
    let serverWebSearchUsed = useWebSearch;
    let serverAutoTriggered = autoTriggered;

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyForApi,
          systemInstruction,
          thinkingLevel: overrideMode ? presetForMode.recommendedThinking : modelConfig.thinkingLevel,
          webSearch: manualSearch,
          autoWebSearch: modelConfig.autoWebSearch !== false,
          clientTimeLabel,
          attachments: currentAttachments.map((att) => ({
            name: att.name,
            mimeType: att.mimeType,
            kind: att.kind,
            base64Data: att.base64Data,
            textContent: att.textContent,
          })),
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errJson = await response.json().catch(() => ({ error: 'Request failed.' }));
        throw new Error(errJson.error || `HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr) continue;
          try {
            const event = JSON.parse(payloadStr) as {
              type: 'delta' | 'sources' | 'done' | 'error';
              text?: string;
              sources?: SourceCitation[];
              retrievedAt?: string;
              webSearchUsed?: boolean;
              webSearchAutoTriggered?: boolean;
              latencyMs?: number;
              error?: string;
            };
            if (event.type === 'delta' && event.text) {
              accumulated += event.text;
              const updated = nextBase.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: accumulated,
                      sources: collectedSources.length > 0 ? collectedSources : undefined,
                      retrievedAt: serverRetrievedAt,
                      webSearchUsed: serverWebSearchUsed,
                      webSearchAutoTriggered: serverAutoTriggered,
                      estimatedTokens: estimateTokensAndBytes(accumulated).estimatedTokens,
                    }
                  : m,
              );
              onUpdateThreadMessages(activeThread.id, updated);
            } else if (event.type === 'sources') {
              if (Array.isArray(event.sources)) collectedSources = event.sources;
              if (event.retrievedAt) serverRetrievedAt = event.retrievedAt;
              if (typeof event.webSearchUsed === 'boolean') serverWebSearchUsed = event.webSearchUsed;
              if (typeof event.webSearchAutoTriggered === 'boolean') {
                serverAutoTriggered = event.webSearchAutoTriggered;
              }
            } else if (event.type === 'done') {
              finalLatency = event.latencyMs;
              if (event.retrievedAt) serverRetrievedAt = event.retrievedAt;
              if (typeof event.webSearchUsed === 'boolean') serverWebSearchUsed = event.webSearchUsed;
              if (typeof event.webSearchAutoTriggered === 'boolean') {
                serverAutoTriggered = event.webSearchAutoTriggered;
              }
            } else if (event.type === 'error') {
              failedMessage = event.error || 'Model returned an error.';
            }
          } catch {
            // Skip malformed SSE line
          }
        }
      }

      if (failedMessage) {
        const errorUpdated = nextBase.map((m) =>
          m.id === assistantId
            ? { ...m, content: failedMessage ?? 'Error', isError: true }
            : m,
        );
        onUpdateThreadMessages(activeThread.id, errorUpdated);
        setErrorBanner(failedMessage);
      } else if (!accumulated.trim()) {
        const emptyUpdated = nextBase.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: bn ? 'কোনো উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।' : 'No response received. Please try again.',
                isError: true,
              }
            : m,
        );
        onUpdateThreadMessages(activeThread.id, emptyUpdated);
      } else {
        const completed = nextBase.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: accumulated,
                sources: collectedSources.length > 0 ? collectedSources : undefined,
                retrievedAt: serverRetrievedAt,
                webSearchUsed: serverWebSearchUsed,
                webSearchAutoTriggered: serverAutoTriggered,
                latencyMs: finalLatency,
                estimatedTokens: estimateTokensAndBytes(accumulated).estimatedTokens,
              }
            : m,
        );
        onUpdateThreadMessages(activeThread.id, completed);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (accumulated.trim()) {
          const stopped = nextBase.map((m) =>
            m.id === assistantId
              ? { ...m, content: accumulated, estimatedTokens: estimateTokensAndBytes(accumulated).estimatedTokens }
              : m,
          );
          onUpdateThreadMessages(activeThread.id, stopped);
        } else {
          onUpdateThreadMessages(activeThread.id, [...activeThread.messages, userMsg]);
        }
      } else {
        const message = err instanceof Error ? err.message : 'Unable to complete chat request.';
        const errored = nextBase.map((m) =>
          m.id === assistantId ? { ...m, content: message, isError: true } : m,
        );
        onUpdateThreadMessages(activeThread.id, errored);
        setErrorBanner(message);
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  const handleRateMessage = (messageId: string, rating: 'up' | 'down') => {
    if (!activeThread) return;
    const updated = activeThread.messages.map((m) =>
      m.id === messageId ? { ...m, rating: m.rating === rating ? undefined : rating } : m,
    );
    onUpdateThreadMessages(activeThread.id, updated);
  };

  const datasetTitleMap = new Map(datasets.map((d) => [d.id, d.title]));

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left Thread History Column */}
      <aside
        aria-label={bn ? 'চ্যাট ইতিহাস' : 'Conversation history'}
        className="flex flex-col rounded-2xl border border-[#e3e8f0] bg-white p-4 lg:col-span-3"
      >
        <button
          type="button"
          onClick={onNewThread}
          className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#1f447e] px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#163360] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f447e] whitespace-nowrap"
        >
          <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{bn ? 'নতুন চ্যাট' : 'New chat'}</span>
        </button>

        <div className="mt-4 flex-1 space-y-1 overflow-y-auto lg:max-h-[420px]">
          <p className="px-2 pb-1 text-xs font-medium text-slate-500">
            {bn ? 'সাম্প্রতিক কথোপকথন' : 'Recent chats'}
          </p>
          {threads.map((thread) => {
            const active = thread.id === activeThread?.id;
            return (
              <div
                key={thread.id}
                className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 transition-colors ${
                  active ? 'bg-[#eef3fa] text-[#1f447e]' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectThread(thread.id)}
                  className="min-w-0 flex-1 truncate text-left text-sm font-medium focus-visible:outline-none"
                >
                  {thread.title}
                </button>
                {threads.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onDeleteThread(thread.id)}
                    className="rounded p-1 text-slate-400 opacity-70 transition-colors hover:bg-white hover:text-red-600 hover:opacity-100 focus-visible:outline-none"
                    aria-label={`${bn ? 'চ্যাট মুছুন' : 'Delete chat'}: ${thread.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 space-y-3 border-t border-[#e3e8f0] pt-3">
          <div>
            <label htmlFor="chat-response-lang" className="block text-xs font-medium text-slate-600">
              {bn ? 'উত্তরের ভাষা (12+ ভাষা)' : 'Response language'}
            </label>
            <select
              id="chat-response-lang"
              value={responseLanguage}
              onChange={(e) => setResponseLanguage(e.target.value as ResponseLanguage)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/20"
            >
              {SUPPORTED_RESPONSE_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {bn ? `${lang.labelBn} (${lang.nativeName})` : `${lang.labelEn} (${lang.nativeName})`}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="chat-thinking-select" className="block text-xs font-medium text-slate-600">
              {bn ? 'বিশ্লেষণের গভীরতা (Accuracy)' : 'Reasoning depth'}
            </label>
            <select
              id="chat-thinking-select"
              value={modelConfig.thinkingLevel}
              onChange={(e) => onChangeThinkingLevel(e.target.value as ThinkingLevel)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-[#1f447e] focus:outline-none focus:ring-2 focus:ring-[#1f447e]/20"
            >
              <option value="minimal">{bn ? 'দ্রুত (Minimal)' : 'Minimal (fastest)'}</option>
              <option value="low">{bn ? 'সহজ (Low)' : 'Low (quick)'}</option>
              <option value="medium">{bn ? 'সুষম নির্ভুল (Medium)' : 'Medium (balanced)'}</option>
              <option value="high">{bn ? 'সর্বোচ্চ নির্ভুল (High)' : 'High (deep accuracy)'}</option>
            </select>
          </div>
        </div>
      </aside>

      {/* Right Main Multi-Feature Chat Surface */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`relative flex min-h-[640px] flex-col overflow-hidden rounded-2xl border bg-white transition-colors lg:col-span-9 ${
          isDragging ? 'border-[#1f447e] ring-2 ring-[#1f447e]/20' : 'border-[#e3e8f0]'
        }`}
      >
        {/* Top Bar with Model Info + Mode Selector */}
        <div className="border-b border-[#e3e8f0] px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <ForosLogo size={30} />
                <div className="min-w-0">
                  <h1 className="truncate text-sm font-semibold text-slate-900">
                    {modelConfig.modelName}
                  </h1>
                  <p className="truncate text-[11px] text-slate-500">
                    {bn
                      ? 'চ্যাট · Qwen-Image-2.1 ফটো এডিটর · ওয়েব সার্চ · ভিশন · ফাইল · ভয়েস'
                      : 'Chat · Qwen-Image-2.1 Photo Editor · Web · Vision · Files · Voice'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                {accessToken && (
                  <button
                    type="button"
                    onClick={() => void handleOpenPhotoHistory()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <History className="h-3.5 w-3.5 text-[#1f447e]" aria-hidden="true" />
                    <span>{bn ? 'ফটো ইতিহাস' : 'Photo History'}</span>
                  </button>
                )}
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  {bn ? `${datasets.filter((d) => d.active).length} ডেটাসেট সংযুক্ত` : `${datasets.filter((d) => d.active).length} datasets active`}
                </span>
              </div>
            </div>

          {/* ChatGPT-style Interactive Mode Bar */}
          <div
            role="tablist"
            aria-label={bn ? 'এআই কাজের ধরন নির্বাচন' : 'Select AI mode'}
            className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            {MODE_OPTIONS.map((mode) => {
              const Icon = mode.icon;
              const active = chatMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectMode(mode.id)}
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#1f447e] bg-[#eef3fa] text-[#1f447e]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{bn ? mode.labelBn : mode.labelEn}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-7">
          {errorBanner && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorBanner}</span>
            </div>
          )}

          {activeThread && activeThread.messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-6 text-center">
              <ForosLogo size={54} />
              <h2 className="mt-4 text-xl font-bold text-slate-900">
                {bn ? 'আজ আপনাকে কীভাবে সাহায্য করতে পারি?' : 'How can Foros Creation AI help today?'}
              </h2>
              <p className="mt-1.5 max-w-lg text-sm text-slate-600">
                {bn
                  ? 'বাংলা, ইংরেজি, হিন্দি, আরবি, স্প্যানিশসহ ১২+ ভাষায় চ্যাট করুন — ছবি ও PDF বিশ্লেষণ, লাইভ ওয়েব সার্চ, ভয়েস ইনপুট এবং অডিও উত্তরসহ।'
                  : 'Chat in 12+ languages with live web search, image & PDF reading, voice input, read-aloud audio, coding, math, and translation.'}
              </p>

              <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                {starters.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => {
                      handleSelectMode(starter.mode);
                      void sendPrompt(starter.prompt, starter.mode);
                    }}
                    className="rounded-xl border border-[#e3e8f0] bg-slate-50/70 p-3.5 text-left transition-colors hover:border-[#1f447e]/40 hover:bg-[#f0f4fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1f447e]"
                  >
                    <p className="text-xs font-semibold text-[#1f447e]">{starter.label}</p>
                    <p className="mt-1 text-sm leading-snug text-slate-700 line-clamp-2">{starter.prompt}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {activeThread?.messages.map((message) => {
                const isUser = message.role === 'user';
                const matchedTitles = (message.matchedDatasetIds ?? [])
                  .map((id) => datasetTitleMap.get(id))
                  .filter(Boolean) as string[];
                const isArabic = message.responseLanguage === 'ar' || message.responseLanguage === 'ur';

                return (
                  <article
                    key={message.id}
                    className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && <ForosLogo size={30} className="mt-1" />}
                    <div
                      dir={isArabic ? 'rtl' : undefined}
                      className={`max-w-[90%] space-y-2 ${
                        isUser
                          ? 'rounded-2xl rounded-tr-sm bg-[#1f447e] px-4 py-3 text-[15px] leading-relaxed text-white'
                          : 'min-w-0 flex-1'
                      }`}
                    >
                      {isUser && message.attachments && message.attachments.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {message.attachments.map((att) =>
                            att.kind === 'image' && att.previewDataUrl ? (
                              <img
                                key={att.id}
                                src={att.previewDataUrl}
                                alt={att.name}
                                className="h-24 w-24 rounded-lg border border-white/25 object-cover"
                              />
                            ) : (
                              <span
                                key={att.id}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1 text-xs text-white"
                              >
                                <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span className="max-w-[160px] truncate">{att.name}</span>
                              </span>
                            ),
                          )}
                        </div>
                      )}

                      {isUser ? (
                        <p className="whitespace-pre-wrap">{message.content}</p>
                      ) : message.content ? (
                        <div
                          className={
                            message.isError
                              ? 'rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800'
                              : ''
                          }
                        >
                          {message.isError ? (
                            <div className="space-y-2">
                              <p>{message.content}</p>
                              {jobMessageMapRef.current.has(message.id) && (
                                <button
                                  type="button"
                                  disabled={isStreaming}
                                  onClick={() => void handleRetryPhotoJob(message.id)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                  {bn ? 'আবার চেষ্টা করুন' : 'Retry Edit'}
                                </button>
                              )}
                            </div>
                          ) : (
                            <MarkdownMessage content={message.content} />
                          )}
                        </div>
                      ) : editingProgress?.messageId === message.id ? (
                        <div className="flex items-center gap-2.5 rounded-xl border border-[#1f447e]/20 bg-[#eef3fa]/60 px-3.5 py-2.5 text-xs text-[#1f447e]">
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                          <span>{editingProgress.stage}</span>
                        </div>
                      ) : (
                        <p className="text-sm text-slate-500">
                          {message.webSearchUsed
                            ? bn
                              ? 'ওয়েব থেকে তথ্য খুঁজে উত্তর তৈরি হচ্ছে…'
                              : 'Searching the web and drafting response…'
                            : bn
                              ? 'উত্তর তৈরি হচ্ছে…'
                              : 'Generating response…'}
                        </p>
                      )}

                      {/* Unified Qwen/Qwen-Image-2.1 Result Card: Before/After + Download + Edit Again + Undo to Original + Drive Save */}
                      {!isUser && message.editedImage && (
                        <div className="mt-3 space-y-2.5 rounded-2xl border border-[#e3e8f0] bg-slate-50/70 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                            <span className="inline-flex items-center gap-1 font-semibold text-[#1f447e]">
                              <Cpu className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {message.editedImage.modelId}
                              {message.editedImage.summaryLabel ? ` · ${message.editedImage.summaryLabel}` : ''}
                            </span>
                            {message.editedImage.executionMode && (
                              <span className="font-mono text-[10px] text-slate-500">
                                {message.editedImage.executionMode}
                              </span>
                            )}
                          </div>

                          {message.editedImage.originalPreviewUrl && message.editedImage.editedPreviewUrl ? (
                            <ImageCompareSlider
                              beforeUrl={message.editedImage.originalPreviewUrl}
                              afterUrl={message.editedImage.editedPreviewUrl}
                              beforeLabel={bn ? 'মূল ছবি' : 'Before'}
                              afterLabel={bn ? 'এডিটেড' : 'After'}
                            />
                          ) : message.editedImage.editedPreviewUrl ? (
                            <img
                              src={message.editedImage.editedPreviewUrl}
                              alt={message.editedImage.filename}
                              className="max-h-[380px] w-full rounded-xl object-contain"
                            />
                          ) : null}

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                              {message.editedImage.filename}
                              {message.editedImage.width && message.editedImage.height
                                ? ` · ${message.editedImage.width}×${message.editedImage.height}px`
                                : ''}
                              {message.editedImage.sizeBytes ? ` · ${formatFileSize(message.editedImage.sizeBytes)}` : ''}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void downloadAuthorizedPhoto(
                                    message.editedImage!.downloadUrl,
                                    message.editedImage!.filename,
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-[#1f447e] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#163360]"
                              >
                                <Download className="h-3 w-3" />
                                {bn ? 'ডাউনলোড' : 'Download'}
                              </button>
                              <button
                                type="button"
                                disabled={isStreaming}
                                onClick={() =>
                                  void loadAuthorizedImageIntoComposer(
                                    `/api/photo-editor/files/${message.editedImage!.jobId}?kind=edited`,
                                    message.editedImage!.filename,
                                    message.editedImage!.mimeType,
                                    bn
                                      ? 'এডিট করা ছবিটি আবার এডিটের জন্য প্রস্তুত।'
                                      : 'Edited photo loaded into composer — type your next instruction.',
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                              >
                                <Sparkles className="h-3 w-3" />
                                {bn ? 'আবার এডিট' : 'Edit Again'}
                              </button>
                              {message.editedImage.originalUrl && (
                                <button
                                  type="button"
                                  disabled={isStreaming}
                                  onClick={() =>
                                    void loadAuthorizedImageIntoComposer(
                                      message.editedImage!.originalUrl!,
                                      `original-${message.editedImage!.filename}`,
                                      'image/png',
                                      bn
                                        ? 'মূল অপরিবর্তিত ছবিটি ফিরিয়ে আনা হয়েছে।'
                                        : 'Restored untouched original image into composer.',
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                >
                                  <Undo2 className="h-3 w-3" />
                                  {bn ? 'মূল ছবিতে ফিরুন' : 'Undo to Original'}
                                </button>
                              )}
                              {accessToken && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const ed = message.editedImage!;
                                    void handleSaveOriginalOrEditedToDrive({
                                      kind: 'edited',
                                      filename: ed.filename,
                                      mimeType: ed.mimeType,
                                      serverUrl: `/api/photo-editor/files/${ed.jobId}?kind=edited`,
                                      instruction: ed.instruction,
                                      category: ed.category,
                                      jobId: ed.jobId,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#0a6c2f]/30 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#0a6c2f] hover:bg-emerald-100"
                                >
                                  <HardDrive className="h-3 w-3" />
                                  {bn ? 'Drive-এ সেভ' : 'Save Edited to Drive'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Verified Web Sources & Retrieval Date/Time */}
                      {!isUser && message.webSearchUsed && (message.sources?.length || message.retrievedAt) && (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                            <span className="font-medium text-slate-600">
                              {message.sources && message.sources.length > 0
                                ? bn
                                  ? 'যাচাইকৃত সূত্র:'
                                  : 'Verified sources:'
                                : bn
                                  ? 'লাইভ ওয়েব সার্চ তথ্য:'
                                  : 'Live web search info:'}
                            </span>
                            {message.retrievedAt && (
                              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                                {bn ? 'সংগ্রহ:' : 'Retrieved:'}{' '}
                                {new Date(message.retrievedAt).toLocaleString(bn ? 'bn-BD' : 'en-US', {
                                  year: 'numeric',
                                  month: 'short',
                                  day: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                          </div>
                          {message.sources && message.sources.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {message.sources.map((src) => {
                                const href = safeHref(src.url);
                                if (!href) return null;
                                let host = href;
                                try {
                                  host = new URL(href).hostname.replace(/^www\./, '');
                                } catch {
                                  // fallback
                                }
                                return (
                                  <a
                                    key={href}
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-[#1f447e] transition-colors hover:bg-[#eef3fa]"
                                  >
                                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span className="max-w-[200px] truncate">{src.title || host}</span>
                                  </a>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Actions & Unboxed Metadata */}
                      {!isUser && message.content && !message.isError && (
                        <div
                          dir="ltr"
                          className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500"
                        >
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            {message.webSearchUsed && (
                              <span className="inline-flex items-center gap-1 text-[#1f447e]">
                                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                                {message.webSearchAutoTriggered
                                  ? bn
                                    ? 'অটো লাইভ সার্চ'
                                    : 'Auto Web Search'
                                  : bn
                                    ? 'লাইভ সার্চ'
                                    : 'Live Search'}
                              </span>
                            )}
                            {matchedTitles.length > 0 && (
                              <>
                                {message.webSearchUsed && <span aria-hidden="true">·</span>}
                                <span className="inline-flex items-center gap-1 text-[#0a6c2f]">
                                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                  {bn
                                    ? `${matchedTitles.length} ডেটাসেট`
                                    : `${matchedTitles.length} dataset${matchedTitles.length > 1 ? 's' : ''}`}
                                </span>
                              </>
                            )}
                            {message.latencyMs !== undefined && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {(message.latencyMs / 1000).toFixed(1)}s
                                </span>
                              </>
                            )}
                            {message.estimatedTokens !== undefined && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  ~{message.estimatedTokens} tok
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleToggleReadAloud(message)}
                              disabled={loadingTtsId === message.id}
                              className={`inline-flex items-center gap-1 rounded px-2 py-1 transition-colors hover:bg-slate-100 ${
                                speakingMessageId === message.id ? 'text-[#1f447e]' : 'text-slate-500 hover:text-slate-900'
                              }`}
                              aria-label={
                                speakingMessageId === message.id
                                  ? bn
                                    ? 'অডিও থামান'
                                    : 'Stop reading aloud'
                                  : bn
                                    ? 'শুনে নিন'
                                    : 'Read aloud'
                              }
                            >
                              {loadingTtsId === message.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : speakingMessageId === message.id ? (
                                <Square className="h-3 w-3 fill-current" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyMessage(message.id, message.content)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                              aria-label={bn ? 'উত্তর কপি করুন' : 'Copy answer'}
                            >
                              {copiedId === message.id ? (
                                <Check className="h-3.5 w-3.5 text-[#0a6c2f]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRateMessage(message.id, 'up')}
                              className={`rounded p-1 transition-colors hover:bg-slate-100 ${
                                message.rating === 'up' ? 'text-[#0a6c2f]' : 'text-slate-500'
                              }`}
                              aria-label={bn ? 'নির্ভুল উত্তর' : 'Mark accurate'}
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRateMessage(message.id, 'down')}
                              className={`rounded p-1 transition-colors hover:bg-slate-100 ${
                                message.rating === 'down' ? 'text-red-600' : 'text-slate-500'
                              }`}
                              aria-label={bn ? 'উন্নতি প্রয়োজন' : 'Needs improvement'}
                            >
                              <ThumbsDown className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Drag-drop overlay cue */}
        {isDragging && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#1f447e]/10 backdrop-blur-[1px]">
            <div className="rounded-xl border border-[#1f447e] bg-white px-5 py-3 text-sm font-semibold text-[#1f447e] shadow-sm">
              {bn ? 'ছবি, PDF বা ফাইল এখানে ছেড়ে দিন' : 'Drop image, PDF, or text file here'}
            </div>
          </div>
        )}

        {/* Multi-Feature Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(input);
          }}
          className="border-t border-[#e3e8f0] bg-slate-50/50 p-3.5 sm:p-4"
        >
          {refineNote && (
            <p className="mb-2 flex items-center gap-1.5 text-xs text-[#0a6c2f]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{refineNote}</span>
            </p>
          )}

          {/* Attachment Previews */}
          {attachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1.5 pr-2 text-xs text-slate-800"
                >
                  {att.kind === 'image' && att.previewDataUrl ? (
                    <img
                      src={att.previewDataUrl}
                      alt={att.name}
                      className="h-8 w-8 rounded object-cover"
                    />
                  ) : (
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded bg-[#eef3fa] text-[#1f447e]">
                      <FileText className="h-4 w-4" aria-hidden="true" />
                    </span>
                  )}
                  <div className="min-w-0 max-w-[160px]">
                    <p className="truncate font-medium">{att.name}</p>
                    <p className="text-[10px] text-slate-500">{formatFileSize(att.sizeBytes)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                    className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                    aria-label={`${bn ? 'সরিয়ে ফেলুন' : 'Remove'} ${att.name}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Unified Self-Hosted Qwen/Qwen-Image-2.1 Photo Editor Controls (only when image attached) */}
          {attachedImage && (
            <div className="mb-2.5 space-y-2 rounded-xl border border-[#1f447e]/20 bg-[#f6f9fd] p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1f447e]">
                    <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    Qwen/Qwen-Image-2.1
                  </span>
                  {photoHealth && (
                    <button
                      type="button"
                      onClick={() => setShowHwDetails((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold ${
                        photoHealth.readiness.canExecute
                          ? 'bg-emerald-100 text-[#0a6c2f]'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {photoHealth.readiness.canExecute
                        ? photoHealth.readiness.mode
                        : bn
                          ? 'GPU / এক্সটার্নাল ওয়ার্কার প্রয়োজন'
                          : 'GPU / Worker Setup Needed'}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label={bn ? 'আউটপুট ফরম্যাট' : 'Output format'}
                    value={photoFormat}
                    onChange={(e) => setPhotoFormat(e.target.value as QwenOutputFormat)}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                  >
                    <option value="png">PNG</option>
                    <option value="jpeg">JPEG</option>
                    <option value="webp">WebP</option>
                  </select>
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={() => setChatMaskOpen((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                      chatMaskOpen || chatMaskBase64
                        ? 'border-[#1f447e] bg-[#eef3fa] text-[#1f447e]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Eraser className="h-3 w-3" />
                    {chatMaskBase64
                      ? bn
                        ? 'নির্বাচিত অংশ চিহ্নিত'
                        : 'Region Selected'
                      : bn
                        ? 'নির্বাচিত অংশ এডিট'
                        : 'Select Region'}
                  </button>
                  {accessToken && (
                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={() =>
                        void handleSaveOriginalOrEditedToDrive({
                          kind: 'original',
                          filename: attachedImage.name,
                          mimeType:
                            (attachedImage.mimeType as 'image/png' | 'image/jpeg' | 'image/webp') ||
                            'image/png',
                          base64Data: attachedImage.base64Data,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <HardDrive className="h-3 w-3 text-[#0a6c2f]" />
                      {bn ? 'মূল ছবি Drive-এ সেভ' : 'Save Original'}
                    </button>
                  )}
                </div>
              </div>

              {showHwDetails && photoHealth && (
                <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] leading-relaxed text-slate-600">
                  <p className="font-semibold text-slate-800">{photoHealth.readiness.reason}</p>
                  <p className="mt-1">{photoHealth.readiness.hardwareRequirement}</p>
                  <p className="mt-1 text-slate-500">
                    License: {photoHealth.spec.licenseName} ·{' '}
                    <a
                      href={photoHealth.spec.officialRepoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#1f447e] underline"
                    >
                      QwenLM/Qwen-Image-2.1
                    </a>
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">
                  {bn ? 'স্বয়ংক্রিয় প্রম্পট:' : 'Try instruction:'}
                </span>
                {[
                  'Remove my background.',
                  'Replace my background with a peaceful beach at sunset.',
                  'Improve lighting, sharpness, and overall image quality.',
                  'Make this photograph look professional.',
                  'Restore this photograph naturally.',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    disabled={isStreaming}
                    onClick={() => setInput(sample)}
                    className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:border-[#1f447e] hover:text-[#1f447e]"
                  >
                    {sample}
                  </button>
                ))}
              </div>

              {chatMaskOpen && attachedImage.previewDataUrl && (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
                  <MaskBrushCanvas
                    imageUrl={attachedImage.previewDataUrl}
                    imageWidth={chatImgDims.w}
                    imageHeight={chatImgDims.h}
                    compact
                    bn={bn}
                    onMaskChange={setChatMaskBase64}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setChatMaskOpen(false)}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600"
                    >
                      {bn ? 'বন্ধ করুন' : 'Close'}
                    </button>
                    <button
                      type="button"
                      disabled={!chatMaskBase64 || isStreaming}
                      onClick={() =>
                        void submitUnifiedPhotoEdit(
                          input.trim() || 'Edit only the selected region cleanly.',
                          chatMaskBase64,
                        )
                      }
                      className="rounded-md bg-[#1f447e] px-3 py-1 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      {bn ? 'নির্বাচিত অংশ এডিট করুন' : 'Apply Region Edit'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 focus-within:border-[#1f447e] focus-within:ring-2 focus-within:ring-[#1f447e]/15">
            <label htmlFor="foros-prompt-input" className="sr-only">
              {bn ? 'Foros Creation AI-এর জন্য আপনার প্রশ্ন লিখুন' : 'Write your prompt for Foros Creation AI'}
            </label>
            <textarea
              id="foros-prompt-input"
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt(input);
                }
              }}
              placeholder={bn ? activeModeMeta.placeholderBn : activeModeMeta.placeholderEn}
              className="w-full resize-none bg-transparent text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {/* Left Feature Controls: Attach, Web Search, Voice, Optimize */}
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.jsx,.py,.html,.css,.xml,.yaml,.yml"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) void processFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  aria-label={bn ? 'ছবি বা ফাইল সংযুক্ত করুন' : 'Attach image or file'}
                >
                  <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{bn ? 'ফাইল / ছবি' : 'Attach'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setWebSearchEnabled((v) => !v)}
                  aria-pressed={webSearchEnabled}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    webSearchEnabled
                      ? 'border-[#1f447e] bg-[#eef3fa] text-[#1f447e]'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{bn ? 'ওয়েব সার্চ' : 'Search'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleVoice}
                  disabled={isTranscribing}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isRecording
                      ? 'border-red-600 bg-red-50 text-red-700'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                  aria-label={
                    isRecording
                      ? bn
                        ? 'রেকর্ডিং বন্ধ করুন'
                        : 'Stop recording'
                      : bn
                        ? 'ভয়েসে লিখুন'
                        : 'Voice input'
                  }
                >
                  {isTranscribing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : isRecording ? (
                    <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  ) : (
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">
                    {isTranscribing
                      ? bn
                        ? 'লিখছি…'
                        : 'Transcribing…'
                      : isRecording
                        ? bn
                          ? 'থামান'
                          : 'Stop'
                        : bn
                          ? 'ভয়েস'
                          : 'Voice'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleRefinePrompt}
                  disabled={!input.trim() || isRefining || isStreaming}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#1f447e] transition-colors hover:bg-[#eef3fa] disabled:opacity-40"
                >
                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">
                    {isRefining
                      ? bn
                        ? 'সাজানো হচ্ছে…'
                        : 'Refining…'
                      : bn
                        ? 'প্রম্পট ঠিক করুন'
                        : 'Optimize'}
                  </span>
                </button>
              </div>

              {/* Right Send / Stop + Token Count */}
              <div className="flex items-center gap-2">
                <span className="hidden font-mono text-[11px] text-slate-400 tabular-nums sm:inline">
                  ~{inputStats.estimatedTokens} tok
                </span>
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={stopGeneration}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>{bn ? 'থামান' : 'Stop'}</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() && attachments.length === 0}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#1f447e] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#163360] disabled:opacity-45 whitespace-nowrap"
                  >
                    <span>{bn ? 'পাঠান' : 'Send'}</span>
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      </section>

      {/* Google Drive & Server Photo Editing History Modal */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={bn ? 'ফটো এডিটিং ইতিহাস' : 'Photo Editing History'}
        >
          <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {bn ? 'ফটো এডিটিং ইতিহাস ও Google Drive ফাইল' : 'Photo Editing History & Google Drive Results'}
                </h3>
                <p className="text-xs text-slate-500">
                  {bn
                    ? 'পূর্বের এডিট ডাউনলোড করুন বা পুনরায় এডিটের জন্য লোড করুন।'
                    : 'Download previous results or reload any edited/original photo back into Chat.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label={bn ? 'বন্ধ করুন' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {loadingHistory ? (
                <div className="flex items-center justify-center py-8 text-xs text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {bn ? 'ইতিহাস লোড হচ্ছে…' : 'Loading editing history…'}
                </div>
              ) : (
                <>
                  {drivePhotoHistory.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#0a6c2f]">
                        {bn ? 'Google Drive (Outputs/Photo-Edits)' : 'Saved in Google Drive (Photo-Edits)'}
                      </h4>
                      {drivePhotoHistory.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-slate-900">{item.instruction}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {item.editedFilename} · {new Date(item.createdAt).toLocaleString()}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {accessToken && item.editedDriveFileId && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void downloadDriveFile(
                                      accessToken,
                                      item.editedDriveFileId!,
                                      item.editedFilename,
                                    )
                                  }
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  {bn ? 'ডাউনলোড' : 'Download'}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const file = await fetchDriveFileAsBase64(
                                      accessToken,
                                      item.editedDriveFileId!,
                                    );
                                    setAttachments([
                                      {
                                        id: `drive-${item.id}`,
                                        name: item.editedFilename,
                                        mimeType: file.mimeType,
                                        kind: 'image',
                                        sizeBytes: file.sizeBytes,
                                        base64Data: file.base64Data,
                                        previewDataUrl: `data:${file.mimeType};base64,${file.base64Data}`,
                                      },
                                    ]);
                                    setHistoryOpen(false);
                                    setRefineNote(
                                      bn
                                        ? 'Google Drive থেকে ছবি লোড হয়েছে।'
                                        : 'Loaded previous result from Google Drive.',
                                    );
                                  }}
                                  className="rounded-lg bg-[#1f447e] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#163360]"
                                >
                                  {bn ? 'আবার এডিট' : 'Continue Editing'}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {recentServerJobs.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        {bn ? 'সাম্প্রতিক সেশন জব' : 'Recent Session Jobs'}
                      </h4>
                      {recentServerJobs.map((job) => (
                        <div
                          key={job.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-slate-900">{job.instruction}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {job.status} · {job.summaryLabel} · {new Date(job.createdAt).toLocaleString()}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {job.status === 'completed' && job.downloadUrl && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void downloadAuthorizedPhoto(
                                      job.downloadUrl!,
                                      job.outputFilename || 'edited.png',
                                    )
                                  }
                                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  {bn ? 'ডাউনলোড' : 'Download'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    void loadAuthorizedImageIntoComposer(
                                      `/api/photo-editor/files/${job.id}?kind=edited`,
                                      job.outputFilename || 'edited.png',
                                      job.outputMime || 'image/png',
                                      bn
                                        ? 'পূর্বের এডিটেড ছবি লোড হয়েছে।'
                                        : 'Loaded previous edited result into composer.',
                                    );
                                    setHistoryOpen(false);
                                  }}
                                  className="rounded-lg bg-[#1f447e] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#163360]"
                                >
                                  {bn ? 'এডিট' : 'Edit'}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                void loadAuthorizedImageIntoComposer(
                                  job.originalUrl,
                                  job.originalName,
                                  job.originalMime,
                                  bn ? 'মূল ছবি লোড হয়েছে।' : 'Loaded original image into composer.',
                                );
                                setHistoryOpen(false);
                              }}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                            >
                              {bn ? 'মূল ছবি' : 'Original'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {drivePhotoHistory.length === 0 && recentServerJobs.length === 0 && (
                    <p className="py-6 text-center text-xs text-slate-500">
                      {bn
                        ? 'এখনো কোনো ফটো এডিট সংরক্ষিত নেই। চ্যাটে একটি ছবি আপলোড করে এডিট করুন এবং Drive-এ সেভ করুন।'
                        : 'No saved photo edits yet. Upload a photo in Chat, run an edit, and click Save Edited to Drive.'}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
