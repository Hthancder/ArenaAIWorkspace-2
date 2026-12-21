export type LoopMode = 'OFF' | 'ALL' | 'ONE';
export function nextLoopMode(mode: LoopMode): LoopMode {
  return mode === 'OFF' ? 'ALL' : mode === 'ALL' ? 'ONE' : 'OFF';
}

// Applies to engine events only. A user skip always uses the queue's next-track policy.
export function automaticAction(mode: LoopMode, event: 'error' | 'finish') {
  if (mode !== 'ONE') return 'advance';
  return event === 'error' ? 'hold' : 'restart';
}
