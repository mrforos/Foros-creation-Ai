import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAttachmentBlocks, buildConversationInput } from './chatInput.ts';

test('skips empty historical assistant turns and preserves single user string', () => {
  const input = buildConversationInput(
    [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: '   ' },
    ],
    [],
  );

  assert.equal(input, 'Hello');
});

test('merges adjacent user turns cleanly when an empty assistant placeholder is dropped', () => {
  const input = buildConversationInput(
    [
      { role: 'user', content: 'First prompt' },
      { role: 'assistant', content: '' },
      { role: 'user', content: 'Follow up' },
    ],
    [],
  );

  // Merged into a single user_input turn with two text blocks -> returns content block array
  assert.ok(Array.isArray(input));
  assert.equal(input.length, 2);
  assert.deepEqual(input[0], { type: 'text', text: 'First prompt' });
  assert.deepEqual(input[1], { type: 'text', text: 'Follow up' });
});

test('omits empty text block when only an image attachment is sent', () => {
  const input = buildConversationInput(
    [{ role: 'user', content: '   ' }],
    [{ name: 'photo.png', mimeType: 'image/png', kind: 'image', base64Data: 'AAAA' }],
  );

  assert.ok(Array.isArray(input));
  assert.equal(input.length, 1);
  assert.deepEqual(input[0], { type: 'image', mime_type: 'image/png', data: 'AAAA' });
});

test('multi-turn history keeps alternating non-empty user_input and model_output steps', () => {
  const input = buildConversationInput(
    [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: '' },
      { role: 'assistant', content: 'Hi there!' },
      { role: 'user', content: 'Explain this' },
    ],
    [{ name: 'doc.pdf', mimeType: 'application/pdf', kind: 'document', base64Data: 'BBBB' }],
  );

  assert.ok(Array.isArray(input));
  assert.equal(input.length, 3);
  assert.deepEqual(input[0], { type: 'user_input', content: [{ type: 'text', text: 'Hi' }] });
  assert.deepEqual(input[1], { type: 'model_output', content: [{ type: 'text', text: 'Hi there!' }] });
  assert.deepEqual(input[2], {
    type: 'user_input',
    content: [
      { type: 'document', mime_type: 'application/pdf', data: 'BBBB' },
      { type: 'text', text: 'Explain this' },
    ],
  });
});

test('returns null when all messages are empty and there are no attachments', () => {
  const input = buildConversationInput(
    [
      { role: 'user', content: '' },
      { role: 'assistant', content: '   ' },
    ],
    [],
  );
  assert.equal(input, null);
});

test('ignores empty text attachments', () => {
  const blocks = buildAttachmentBlocks([
    { name: 'blank.txt', mimeType: 'text/plain', kind: 'text', textContent: '   \n  ' },
  ]);
  assert.equal(blocks.length, 0);
});
