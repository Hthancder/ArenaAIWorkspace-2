import type { SessionGoal } from '../playback/listeningSession';

export type ChatPlayerAction = { kind: 'queue-time' } | { kind: 'session'; goal: SessionGoal; review?: true };

const queueQuestions = new Set([
  'hang cho con bao lau', 'hang cho con bao nhieu phut', 'cac bai sau dai bao lau',
  'how long is the queue', 'how much time is left in the queue', 'how long are the upcoming tracks',
]);

// Use the full request. Quoted, compound or deadline-based requests are not navigation commands.
export function chatPlayerAction(message: string): ChatPlayerAction | undefined {
  const text = message.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')
    .trim().replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
  if (queueQuestions.has(text)) return { kind: 'queue-time' };
  const review = /^(?:so sanh ban thu|doi bai trong phien nghe)(?: (15|30) phut)?$/.exec(text);
  if (review) return {kind:'session',goal:review[1]==='15'?15:review[1]==='30'?30:'five',review:true};
  if (/^(?:compare recordings|review replacements in the listening session)$/.test(text))
    return {kind:'session',goal:'five',review:true};
  const minutes = /^(?:soan (?:phien nghe )?(15|30) phut(?: nhac)? sau bai nay|(?:plan|build) a (15|30)[ -]minute session after this song)$/.exec(text);
  if (minutes) return { kind: 'session', goal: (minutes[1] || minutes[2]) === '15' ? 15 : 30 };
  if (/^(?:soan (?:phien nghe )?5 bai sau bai nay|plan 5 songs after this song)$/.test(text)) {
    return { kind: 'session', goal: 'five' };
  }
}
