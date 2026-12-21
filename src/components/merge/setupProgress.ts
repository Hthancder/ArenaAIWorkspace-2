export const steps = ['name', 'listening', 'sources', 'look', 'tour'] as const;
type Step = typeof steps[number];
export function readProgress(raw: string) {
  const [cursor, ...later] = (typeof raw === 'string' ? raw : '').split(',');
  const index = Math.max(0, steps.findIndex(s => s === cursor));
  return { index, pending: steps.filter(s => later.includes(s)) };
}

// The first token is the current page. Deferred pages survive relaunches and
// are offered in priority order on explicit resume, never in a loop at finish.
export function advance(raw: string, action: 'back'|'later'|'next'|'skip'|'finish') {
  const {index, pending} = readProgress(raw);
  const current: Step = steps[index];
  const done = action === 'finish' || ((action === 'next' || action === 'skip') && index === steps.length - 1);
  const rest = steps.filter(s => s === current ? action === 'skip' ||
    (action === 'back' && pending.includes(s)) : pending.includes(s));
  // A backward visit to a completed detail page is a review, not an
  // unfinished step. v71 readers ignore the extra +tokens. Never persist
  // them on completion; retain the cursor/pending semantics of old strings.
  const tokens = typeof raw === 'string' ? raw.split(',') : [];
  const reviewed = steps.slice(2, 4).filter(s =>
    (s !== current || action === 'later' || action === 'back') &&
    (tokens.includes('+' + s) || (action === 'back' && s === steps[index - 1] && !pending.includes(s))));
  if (action === 'finish' && index === 1)
    rest.push(...steps.slice(2).filter(s => !rest.includes(s) && !reviewed.includes(s)));
  if (done) return {onboarded:true,setupProgress:rest.join(',')};
  const extra = reviewed.map(s => '+' + s);
  if (action === 'later') return {onboarded:true,setupProgress:[current,...pending,...extra].join(',')};
  const next = steps[Math.max(0,index + (action === 'back' ? -1 : 1))];
  return {onboarded:false,setupProgress:[next,...rest,...extra].join(',')};
}
