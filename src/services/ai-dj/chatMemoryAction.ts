// Local composer shortcuts. Match the whole request so a song search mentioning
// "remember" or a question about a lyric still goes through ordinary chat.
export type ChatMemoryAction = { kind: 'view' } | { kind: 'draft'; text: string };

const viewRequests = new Set([
  'dj nho gi ve minh', 'ban nho gi ve minh', 'ban nho gi ve toi',
  'dieu dj nho', 'xem ghi chu dj', 'mo ghi chu dj',
  'what do you remember about me', 'show my dj notes', 'open my dj notes',
]);

export function chatMemoryAction(message: string): ChatMemoryAction | undefined {
  const trimmed = message.trim();
  const folded = trimmed.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/đ/g, 'd').replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
  if (viewRequests.has(folded)) return { kind: 'view' };
  const match = /^(?:ghi chú dj|ghi chu dj|dj note)\s*:\s*([\s\S]+)$/iu.exec(trimmed);
  if (match?.[1].trim()) return { kind: 'draft', text: match[1].trim() };
}
