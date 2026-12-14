import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PREFERENCES as base } from '../../src/constants/preferences';
import { resolveLook } from '../../src/services/playback/playerLook';
import { advance, readProgress } from '../../src/components/merge/setupProgress';
import { beginLook, chooseTaste, editTaste, matchingTaste, planLook, resolveConflict, tastes, trialValues } from '../../src/services/ui/setupLook';

const initial = { ...base, profileName: 'Minh', language: 'vi' as const, videoWifiOnly: true,
  motionFx: 'off' as const, playerStyle: 'FLAGSHIP' as const, playerLooks: {
    global: { style: 'FLAGSHIP' as const, tone: 'warm' as const },
    'song:X': { style: 'POSTER' as const },
  } };
const song = { id: 'X', title: 'X', artist: 'M', source: 'local' as const, artworkUrl: '', durationSec: 10 };
const [halo, oled, art, tape, ocean] = tastes;
const trial = chooseTaste(beginLook(initial), art);

test('A.1: precise pack matching, fresh preview, no implicit writes', () => {
  assert.deepEqual(planLook(beginLook(initial), initial).patch, {});
  for (const pack of tastes) {
    const a = chooseTaste(chooseTaste(trial, tape), pack);
    const p = { ...initial, ...trialValues(a) };
    assert.deepEqual(trialValues(a), { ...pack.pack.patch, musicColorMode: pack.color });
    assert.equal(matchingTaste(p), pack);
    assert.equal(matchingTaste({ ...p, musicColorMode: 'blend' }), undefined);
    assert.equal(matchingTaste({ ...p, appBgColor2: 'forest' }), undefined);
    assert.deepEqual(planLook(beginLook(p), p).patch, {});
    const hand = editTaste({ ...a, applyPlayer: true }, { themeMode: 'light' });
    assert.equal(hand.selected, undefined);
    assert.equal(hand.applyPlayer, false);
    assert.equal(trialValues(hand).accentColor, pack.pack.patch.accentColor);
    assert.deepEqual(chooseTaste(chooseTaste(hand, ocean)), hand);
  }
  assert.equal(editTaste(trial, { accentColor: '#CCDDFF' }).manual.musicColorMode, 'theme');
  assert.equal(editTaste(chooseTaste(trial, oled), { accentColor: 'dynamic' }).manual.musicColorMode, 'art');
  assert.deepEqual(planLook(editTaste(beginLook(initial), { themeMode: 'light' }), initial).patch, { themeMode: 'light' });
  assert.deepEqual(planLook(editTaste(beginLook(initial), { motionFx: 'off' }), initial).patch, {});
  const flagged = { ...trial, applyPlayer: true };
  assert.equal(chooseTaste(flagged, halo).applyPlayer, true);
  assert.equal(chooseTaste(flagged).applyPlayer, false);
});

test('A3: two explicit global fields; later scope edits, song X and motion preserved', () => {
  const latest = { ...initial, musicInfluence: 71, playerLooks: { ...initial.playerLooks,
    global: { ...initial.playerLooks.global, text: 'poetry' as const, motion: false, paper: 'noir' as const },
    'list:l': { style: 'IPOD' as const } } };
  for (const applyPlayer of [true, false]) {
    const { patch, conflict } = planLook({ ...trial, applyPlayer }, latest);
    assert.equal(conflict, undefined);
    const p = { ...latest, ...patch };
    const style = applyPlayer ? 'CINEMATIC' : 'FLAGSHIP';
    assert.equal(p.musicColorMode, 'art');
    assert.equal(p.accentColor, 'dynamic');
    assert.equal(p.playerStyle, style);
    assert.equal(p.playerLooks.global.style, style);
    assert.equal(resolveLook(p, song).style, 'POSTER');
    assert.equal(resolveLook(p, { ...song, id: 'Y' }).style, style);
    assert.equal(resolveLook(p, { ...song, id: 'Y' }, 'l').style, 'IPOD');
    assert.deepEqual(p.playerLooks.global, { ...latest.playerLooks.global, style });
    assert.equal(p.musicInfluence, 71);
    assert.equal(p.videoWifiOnly, true);
    assert.equal(p.motionFx, 'off');
    assert.equal(patch.motionFx, undefined);
    if (!applyPlayer) assert(!('playerLooks' in patch) && !('playerStyle' in patch));
  }
});

test('A5: no blind overwrite, resolve only a changed field then check again', () => {
  const latest = { ...initial, themeMode: 'light' as const, musicColorMode: 'theme' as const };
  const { conflict, patch } = planLook(trial, latest);
  assert.deepEqual(patch, {});
  assert.equal(conflict?.key, 'musicColorMode');
  const mine = resolveConflict(trial, conflict!, true);
  assert.equal(planLook(mine, latest).patch.musicColorMode, 'art');
  assert.equal(planLook(mine, latest).patch.themeMode, undefined);
  assert.equal(planLook(mine, initial).conflict?.key, 'musicColorMode');
  const theirs = resolveConflict(trial, conflict!, false);
  assert.equal(planLook(theirs, latest).patch.musicColorMode, undefined);
  const changed = { ...initial, playerLooks: { ...initial.playerLooks, global: { style: 'LIQUID' as const } } };
  const review = planLook({ ...trial, applyPlayer: true }, changed);
  assert.equal(review.conflict?.key, 'playerStyle');
  assert.equal(planLook(resolveConflict(trial, review.conflict!, true), changed).patch.playerLooks?.global.style, 'CINEMATIC');
});

test('A2/A4: old strings round-trip, Back then quick start leaves only unfinished pages', () => {
  const sequence = (start: string, ...actions: Parameters<typeof advance>[1][]) =>
    actions.reduce((progress, action) => advance(progress, action).setupProgress, start);
  assert.equal(sequence('sources,look,tour', 'next', 'later'), 'look,look,tour');
  assert.equal(sequence('look,look,tour', 'next'), 'tour,tour');
  assert.equal(sequence('tour,tour', 'next'), '');
  const pending = sequence('sources', 'next', 'skip', 'back', 'back', 'back', 'finish');
  assert.equal(pending, 'look,tour');
  assert.equal(sequence(pending, 'next', 'next'), '');
  assert.equal(sequence('look', 'back', 'later', 'back', 'finish'), 'look,tour');
  assert.equal(sequence('tour', 'back', 'back', 'back', 'finish'), 'tour');
  assert.equal(sequence('sources', 'back', 'finish'), 'sources,look,tour');
  assert.deepEqual(readProgress('look,look,tour,look').pending, ['look','tour']);
});
