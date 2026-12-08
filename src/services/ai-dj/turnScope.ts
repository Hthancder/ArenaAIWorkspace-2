// Whose conversation is this answer for?
//
// A turn is: the person's message went out, the model is working, an answer will come back a few
// seconds later. In those seconds the screen can change underneath it — the person deletes the
// conversation they were in, starts a new one, opens an old one, or closes the sheet. Every one of
// those used to let the late answer append itself anyway, into a transcript it was never asked in:
// a deleted conversation that came back with one more message, or a fresh conversation whose second
// line answered a question from the previous one.
//
// The rule is one sentence, and this module is that sentence so it can be tested without a screen:
// **a turn may only write into the transcript it was opened in, and only while nothing newer has
// taken over.** Pure: no timers, no storage, no React.

export interface AiDjTurnScope {
  /** The conversation the message was asked in. */
  readonly sessionId: string;
  /** Monotonic per-screen counter: a later turn supersedes an earlier one. */
  readonly token: number;
}

/** The screen's live state, as the component sees it when the answer arrives. */
export interface AiDjTurnHeads {
  readonly sessionId: string;
  /** The token the screen most recently handed out, and whether the current turn is still open. */
  readonly liveToken: number;
  readonly open: boolean;
}

export function openAiDjTurn(sessionId: string, token: number): AiDjTurnScope {
  return Object.freeze({ sessionId, token });
}

/**
 * Whether a finished turn may commit its result to the transcript on screen.
 *
 * Three ways to answer "no", and they are different failures with the same correct outcome:
 *  - the conversation changed (delete / new / open another),
 *  - a newer turn started (the person retried while this one was still finishing),
 *  - the screen closed the turn (sheet closed, stop, delete of the open conversation).
 */
export function aiDjTurnIsCurrent(scope: AiDjTurnScope, heads: AiDjTurnHeads): boolean {
  if (!heads.open) return false;
  return scope.token === heads.liveToken && scope.sessionId === heads.sessionId;
}

/**
 * "Retry" is offered only for a failure in the conversation you are looking at.
 *
 * The failure was a text and a conversation; retrying it from another conversation would send the
 * old question with the new conversation's history, which is neither what was asked nor what
 * happened. `undefined` means: no button, because there is nothing here to retry.
 */
export function aiDjRetryMessage(
  pending: { readonly message: string; readonly sessionId: string } | null,
  currentSessionId: string
): string | undefined {
  if (!pending) return undefined;
  if (pending.sessionId !== currentSessionId) return undefined;
  const message = pending.message.trim();
  return message ? pending.message : undefined;
}
