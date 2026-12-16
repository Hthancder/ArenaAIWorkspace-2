// Regression tests for the "app comes back to a black screen" bugs.
//   npx tsx scripts/tests/player-black-screen.test.ts
//
// These pin the two decisions that produced a black screen:
//   1. whether the app behind the player is drawn (shouldHideApp)
//   2. how long the player's present gate still has to wait (remainingGateDelay)
// Both are pure functions, so they are tested for real — no React, no Metro, no phone needed.
// They also assert the source-level repairs whose effect only shows on a device.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { remainingGateDelay, shouldHideApp } from '../../src/services/ui/playerCover';

const pass: string[] = [];
const fail: string[] = [];
const test = (name: string, run: () => void) => {
  try {
    run();
    pass.push(name);
    console.log(`[OK  ] ${name}`);
  } catch (e) {
    fail.push(name);
    console.log(`[FAIL] ${name}\n        ${e instanceof Error ? e.message : e}`);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. Hiding the app behind the player
// ─────────────────────────────────────────────────────────────────────────────
test('the open player hides the app (normal case)', () => {
  assert.equal(shouldHideApp({ want: true, sheets: false, away: false }), true);
});

test('a sheet over the player keeps the app drawn behind it', () => {
  assert.equal(shouldHideApp({ want: true, sheets: true, away: false }), false);
});

test('THE BLACK SCREEN: a parked `want` cannot hide the app while it is away', () => {
  // The player settled and took the app away, then the phone locked and the player was
  // dismissed from the lock screen: the effect that clears `want` never ran.
  assert.equal(
    shouldHideApp({ want: true, sheets: false, away: true }),
    false,
    'while away the app must never be kept at opacity 0' 
  );
  // Same thing with a sheet whose close (also an effect) was parked.
  assert.equal(shouldHideApp({ want: true, sheets: true, away: true }), false);
});

test('back on screen, a stale `want` still hides — so the player must re-assert', () => {
  // This documents the remaining contract rather than a fix: when the app is active again the
  // answer follows `want` again, and the player sets it from its own resting effect.
  assert.equal(shouldHideApp({ want: true, sheets: false, away: false }), true);
  assert.equal(shouldHideApp({ want: false, sheets: false, away: false }), false);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. The present gate
// ─────────────────────────────────────────────────────────────────────────────
test('nothing blocking → the player presents immediately', () => {
  assert.equal(remainingGateDelay(0, 1_000_000, 600), 0);
});

test('just blocked → waits the full delay (a sheet is still dismissing)', () => {
  const now = 1_000_000;
  assert.equal(remainingGateDelay(now, now, 600), 600);
  assert.equal(remainingGateDelay(now, now + 200, 600), 400);
});

test('THE BLACK SCREEN: a parked timer does not keep the gate shut forever', () => {
  const blockedAt = 1_000_000;
  // the app slept for a minute with the block up; the 600 ms timer never fired
  const now = blockedAt + 60_000;
  assert.equal(
    remainingGateDelay(blockedAt, now, 600),
    0,
    'enough real time passed — present now, do not wait for a timer'
  );
});

test('the gate never waits a negative time', () => {
  assert.equal(remainingGateDelay(500, 2000, 600), 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Source-level repairs whose effect is only visible on a device
// ─────────────────────────────────────────────────────────────────────────────
const read = (p: string) => readFileSync(join(__dirname, '../..', p), 'utf8');
const flat = (s: string) => s.replace(/\s+/g, ' ');

test('LaunchIntro lands itself when the app returns mid-intro', () => {
  const view = flat(read('src/components/brand/LaunchIntro.tsx'));
  const src = flat(read('src/components/brand/launchMotion.ts'));
  assert.ok(view.includes('return playLaunch('), 'must connect the controller and its cleanup');
  assert.ok(src.includes('AppState.addEventListener'), 'must watch AppState');
  assert.ok(view.includes('if (!run') && view.includes('setRun(0)'), 'must unmount the veil');
  assert.ok(src.includes('reveal.setValue(1); onRunning(false); end();'), 'must restore the shell');
  assert.ok(src.includes('setTimeout(finish,'), 'must also recover a missing driver callback');
});

test('StandBy turns immediately when the player is already open', () => {
  const src = read('src/components/system/StandbyMode.tsx');
  assert.ok(
    /if \(open\) Orientation\.setTop\('landscape'\)/.test(src),
    'an already-open player must not wait for a 350 ms timer that iOS can park'
  );
});

test('the present gate uses wall-clock time, not only a timer', () => {
  const src = read('src/components/overlay/ModalLayers.tsx');
  assert.ok(src.includes('blockedAt'), 'must record when the block appeared');
  assert.ok(src.includes('Date.now()'), 'must measure real elapsed time');
  assert.ok(src.includes("next === 'active'"), 'must repair itself on returning to the foreground');
});

test('PlayerCover consults AppState', () => {
  const src = read('src/services/ui/playerStack.ts');
  assert.ok(src.includes('shouldHideApp'), 'must route the decision through the pure function');
  assert.ok(src.includes('AppState.addEventListener'), 'must react to the app leaving the screen');
});

// ─────────────────────────────────────────────────────────────────────────────
console.log(`\n${pass.length}/${pass.length + fail.length} checks passed`);
process.exit(fail.length ? 1 : 0);
