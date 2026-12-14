export type ChatPlayerAction = { kind: 'queue-time' };

const queueQuestions = new Set([
  'hang cho con bao lau', 'hang cho con bao nhieu phut', 'cac bai sau dai bao lau',
  'how long is the queue', 'how much time is left in the queue', 'how long are the upcoming tracks',
]);

// Use the full request. Quoted, compound or deadline-based requests are not navigation commands.
export function chatPlayerAction(message: string): ChatPlayerAction | undefined {
  const text = message.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')
    .trim().replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
  if (queueQuestions.has(text)) return { kind: 'queue-time' };
}
