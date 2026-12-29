export type QueueStartResult = 'started' | 'failed' | 'superseded' | 'missing-local';
export type QueueStartAction = 'ignore' | 'started' | 'retry';

export function queueStartAction(result: QueueStartResult, before: number, current: number,
  sameQueue: boolean): QueueStartAction {
  if (!sameQueue || result === 'superseded' ||
      current !== (result === 'missing-local' ? before : before + 1)) return 'ignore';
  return result === 'started' ? 'started' : 'retry';
}
