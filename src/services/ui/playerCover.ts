// "Does the full player hide the app behind it?" — pure logic, no React, no react-native.
//
// Lives apart from playerStack.ts so it can be tested outside Metro (tsx/node): the question is
// the one that produced a black screen. If the answer stays `true` while the player is not
// actually on screen, the tabs and dock are drawn at opacity 0 and there is nothing left to
// bring them back.

export interface CoverState {
  /** the player says it is presented, settled and resting */
  want: boolean;
  /** a sheet (track menu, editor, Audio Lab…) is open over the player */
  sheets: boolean;
  /** the app is in the background / the screen is locked */
  away: boolean;
}

/**
 * While the app is away the answer is always `false`.
 *
 * `want` and `sheets` are both set from effects and timers driven by the player's own
 * presentation. iOS parks timers and native-driver animations when the app leaves the
 * foreground, so either of them could stay `true` after the player was dismissed from the lock
 * screen or the Control Centre — leaving `true` here and the app invisible on return.
 */
export function shouldHideApp(s: CoverState): boolean {
  if (s.away) return false;
  return s.want && !s.sheets;
}

/**
 * How long the present gate still has to wait, in ms. `blockedAt` is when the block appeared
 * (0 when nothing blocks); `now` is the wall clock. Time — not a timer — decides, because a
 * timer is exactly what iOS parks while the app is in the background.
 */
export function remainingGateDelay(blockedAt: number, now: number, delayMs: number): number {
  if (!blockedAt) return 0; // nothing blocks: present now
  return Math.max(0, delayMs - (now - blockedAt));
}
