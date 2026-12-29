export interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface IncomingAttachment {
  name: string;
  mimeType: string;
  kind: 'image' | 'document' | 'text';
  base64Data?: string;
  textContent?: string;
}

export type InteractionContentBlock =
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string }
  | { type: 'text'; text: string };

export interface InteractionTurnStep {
  type: 'user_input' | 'model_output';
  content: InteractionContentBlock[];
}

export function buildAttachmentBlocks(attachments: IncomingAttachment[]): InteractionContentBlock[] {
  const blocks: InteractionContentBlock[] = [];

  for (const att of attachments) {
    if (att.kind === 'image' && att.base64Data) {
      blocks.push({ type: 'image', mime_type: att.mimeType, data: att.base64Data });
    } else if (att.kind === 'document' && att.base64Data) {
      blocks.push({ type: 'document', mime_type: 'application/pdf', data: att.base64Data });
    } else if (att.kind === 'text' && typeof att.textContent === 'string' && att.textContent.trim().length > 0) {
      const safeName = att.name.trim() || 'attachment.txt';
      blocks.push({
        type: 'text',
        text: `[Attached file: ${safeName}]\n${att.textContent}`,
      });
    }
  }
  return blocks;
}

/**
 * Builds a valid Gemini Interactions API `input` payload.
 * Guarantees no `{ type: 'text' }` block ever has empty/missing `text`
 * (preventing HTTP 400 "Missing text in content of type text."), merges
 * adjacent same-role turns when empty history items are pruned, and returns
 * `null` if no valid content remains.
 */
export function buildConversationInput(
  messages: IncomingMessage[],
  latestAttachments: IncomingAttachment[],
): string | InteractionContentBlock[] | InteractionTurnStep[] | null {
  const attachBlocks = buildAttachmentBlocks(latestAttachments);
  const lastUserIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') return i;
    }
    return -1;
  })();

  const rawSteps: InteractionTurnStep[] = [];

  for (let idx = 0; idx < messages.length; idx += 1) {
    const msg = messages[idx];
    const hasText = typeof msg.content === 'string' && msg.content.trim().length > 0;
    const isFinalUserTurn = idx === lastUserIdx && msg.role === 'user';

    const content: InteractionContentBlock[] = [];
    if (isFinalUserTurn && attachBlocks.length > 0) {
      content.push(...attachBlocks);
    }
    if (hasText) {
      content.push({ type: 'text', text: msg.content });
    }

    if (content.length === 0) {
      continue;
    }

    const stepType: 'user_input' | 'model_output' =
      msg.role === 'user' ? 'user_input' : 'model_output';

    const prev = rawSteps[rawSteps.length - 1];
    if (prev && prev.type === stepType) {
      prev.content.push(...content);
    } else {
      rawSteps.push({ type: stepType, content });
    }
  }

  // Drop leading model_output turns if prior user turn was empty/dropped.
  while (rawSteps.length > 0 && rawSteps[0].type === 'model_output') {
    rawSteps.shift();
  }

  if (rawSteps.length === 0) {
    if (attachBlocks.length > 0) {
      return attachBlocks;
    }
    return null;
  }

  if (rawSteps.length === 1 && rawSteps[0].type === 'user_input') {
    const blocks = rawSteps[0].content;
    if (blocks.length === 1 && blocks[0].type === 'text') {
      return blocks[0].text;
    }
    return blocks;
  }

  return rawSteps;
}
