// Context window, memory notes and conversation sessions.
//   npx tsx scripts/tests/ai-dj-context.test.ts
//
// The interesting failures are all at the edges: a long conversation must degrade instead of being
// rejected, memory must be a choice the person can see, and a session list must stay bounded.

import assert from 'node:assert/strict';
import {
  AI_CONTEXT_SIZE_PRESETS,
  parseContextFields, parseAiInteger,
  DEFAULT_CONTEXT_BUDGET,
  contextSizeOf,
  describeContextPlan,
  estimateTokens,
  normalizeContextBudget,
  planContext,
} from '../../src/services/ai-dj/contextPlan';
import {
  AI_DJ_MEMORY_BLOCK_MAX_CHARS,
  AI_DJ_MEMORY_MAX_NOTES,
  AI_DJ_MEMORY_MAX_NOTE_LENGTH,
  buildMemoryBlock,
  createMemoryNote,
  normalizeMemoryNotes,
  selectMemoryNotes,
} from '../../src/services/ai-dj/memoryNotes';
import { aiDjRetryMessage, aiDjTurnIsCurrent, openAiDjTurn } from '../../src/services/ai-dj/turnScope';
import {
  adoptLegacyConversation,
  AI_DJ_SESSION_MAX_COUNT,
  AI_DJ_SESSION_MAX_TITLE,
  AI_DJ_SESSION_MAX_TURNS,
  appendTurn,
  createSession,
  deriveSessionTitle,
  listSessions,
  pruneSessions,
  AI_DJ_SESSION_MAX_AGE_DAYS,
  normalizeSessions,
  renameSession,
  reportPrunedSessions,
  sessionAgeDays,
  takeSessionPruneReport,
} from '../../src/services/ai-dj/sessions';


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

const msg = (content: string, role = 'user') => ({ role, content });

// ─────────────────────────────────────────────────────────────────────────────
// 1. Context budget
// ─────────────────────────────────────────────────────────────────────────────

test('a short conversation is sent whole', () => {
  const plan = planContext(
    { head: [msg('you are a DJ', 'system')], history: [msg('chào'), msg('chào bạn', 'assistant')], tail: [msg('tìm nhạc')] },
    DEFAULT_CONTEXT_BUDGET
  );
  assert.equal(plan.trimmed, false);
  assert.equal(plan.droppedTurns, 0);
  assert.equal(plan.messages.length, 4);
  assert.equal(plan.messages[plan.messages.length - 1].content, 'tìm nhạc', 'the new message is always last');
});

test('a long conversation drops the oldest turns, never the newest or the system prompt', () => {
  // ~120 turns of real conversation: comfortably more than a 4k window at 3 chars/token.
  const history = Array.from({ length: 120 }, (_, i) => msg(`lượt số ${i} `.repeat(24), i % 2 ? 'assistant' : 'user'));
  const plan = planContext(
    { head: [msg('you are a DJ', 'system')], history, tail: [msg('câu mới nhất')] },
    { ...DEFAULT_CONTEXT_BUDGET, contextWindowTokens: 4_096, reserveForOutputTokens: 512, maxHistoryTurns: 40 }
  );
  assert.equal(plan.trimmed, true);
  assert.ok(plan.droppedTurns > 0, 'something must have been dropped');
  assert.equal(plan.messages[0].content, 'you are a DJ', 'the system prompt survives trimming');
  assert.equal(plan.messages[plan.messages.length - 1].content, 'câu mới nhất', 'the newest turn survives');
  assert.ok(plan.estimatedTokens <= 4_096 - 512 + 40, 'the plan must fit the prompt budget');
  // and the kept history is the *tail* of the conversation, not a hole in the middle
  const kept = plan.messages.slice(1, -1).map((m) => m.content);
  assert.ok(kept[kept.length - 1].includes('lượt số 119'), 'the most recent turns are the ones kept');
});

test('maxHistoryTurns is a hard cap even when the window is huge', () => {
  const history = Array.from({ length: 30 }, (_, i) => msg(`lượt ${i}`));
  const plan = planContext(
    { head: [], history, tail: [msg('mới')] },
    { ...DEFAULT_CONTEXT_BUDGET, contextWindowTokens: 128_000, maxHistoryTurns: 5 }
  );
  assert.equal(plan.messages.length, 6, '5 history turns + the new message');
  assert.equal(plan.droppedTurns, 25);
});

test('the budget cannot be configured into nonsense', () => {
  assert.deepEqual(normalizeContextBudget(undefined), DEFAULT_CONTEXT_BUDGET);
  assert.deepEqual(normalizeContextBudget({ contextWindowTokens: 'big' }), DEFAULT_CONTEXT_BUDGET);
  const greedy = normalizeContextBudget({ contextWindowTokens: 8_192, reserveForOutputTokens: 99_999, charsPerToken: 1, maxHistoryTurns: 12 });
  assert.ok(greedy.reserveForOutputTokens <= 8_192 / 2, 'the reserve can never eat the whole window');
  assert.equal(normalizeContextBudget({ charsPerToken: 100 }).charsPerToken, DEFAULT_CONTEXT_BUDGET.charsPerToken);

});

test('two presets cover the choice, and the escape hatch still bounds itself', () => {
  // The settings screen asks one question ("standard or longer memory") instead of five numbers.
  // Both presets must be usable as-is: normalized to themselves, and always smaller than the window.
  for (const size of ['standard', 'big'] as const) {
    const preset = AI_CONTEXT_SIZE_PRESETS[size];
    assert.deepEqual(normalizeContextBudget(preset), preset, `${size} is a valid budget`);
    assert.ok(preset.contextWindowTokens > preset.reserveForOutputTokens);
    assert.ok(preset.maxHistoryTurns >= 12, `${size} keeps a useful amount of history`);
    assert.equal(contextSizeOf(preset), size, `${size} is recognised from its own numbers`);
  }
  // "Longer memory" must actually be longer, in both directions that matter.
  assert.ok(AI_CONTEXT_SIZE_PRESETS.big.maxHistoryTurns > AI_CONTEXT_SIZE_PRESETS.standard.maxHistoryTurns);
  assert.ok(AI_CONTEXT_SIZE_PRESETS.big.contextWindowTokens > AI_CONTEXT_SIZE_PRESETS.standard.contextWindowTokens);
  // A hand-entered budget never masquerades as a preset.
  assert.equal(contextSizeOf({ ...DEFAULT_CONTEXT_BUDGET, contextWindowTokens: 16_384 }), 'custom');
  assert.equal(contextSizeOf({ ...DEFAULT_CONTEXT_BUDGET, contextWindowTokens: 999_999 }), 'custom');
});

test('exact custom budgets accept non-preset integers, reject malformed/ambiguous units, respect reserve and zero history', () => {
  assert.deepEqual(parseContextFields('12500', '407', '0', 3).value,
    {contextWindowTokens:12500,reserveForOutputTokens:407,maxHistoryTurns:0,charsPerToken:3});
  for (const v of ['', '1023', '2000001', '11.25', '12k', '5e3', '-8192']) assert.equal(parseContextFields(v,'256','12',3).error,'window');
  for (const v of ['15','5010','-20']) assert.equal(parseContextFields('10000',v,'12',3).error,'reserve');
  for (const v of ['41','5.1','1e1','']) assert.equal(parseContextFields('8192','512',v,3).error,'turns');
  assert.equal(contextSizeOf({...AI_CONTEXT_SIZE_PRESETS.big,maxHistoryTurns:0}), 'custom');
  assert.equal(parseAiInteger(' 241 ', 1, 3600),241);
  for (const v of ['0','5s','1.0','-2','3601']) assert.equal(parseAiInteger(v,1,3600),undefined);
});

test('the estimate is pessimistic on purpose, and the trim is explained to the person', () => {
  assert.equal(estimateTokens('', 3), 0);
  assert.ok(estimateTokens('a'.repeat(300), 3) >= 100);
  const plan = planContext({ head: [], history: [msg('x'.repeat(5_000))], tail: [msg('mới')] }, { ...DEFAULT_CONTEXT_BUDGET, contextWindowTokens: 1_024, reserveForOutputTokens: 256 });
  const line = describeContextPlan(plan, true);
  assert.ok(line && line.includes('lược'), 'the UI must be able to say history was shortened');
  // Said in the person's terms: nothing about tokens, windows or ratios.
  assert.ok(!/token|ngữ cảnh|context window/i.test(line), `the line is not jargon: ${line}`);
  assert.equal(describeContextPlan({ trimmed: false, droppedTurns: 0 }, true), undefined);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Memory notes
// ─────────────────────────────────────────────────────────────────────────────

test('memory is a choice: nothing is sent when sharing is off', () => {
  const notes = normalizeMemoryNotes([createMemoryNote('thích Ngọt')]);
  assert.equal(buildMemoryBlock(notes, { share: false, language: 'vi' }), undefined);
  const block = buildMemoryBlock(notes, { share: true, language: 'vi' });
  assert.ok(block?.includes('Ngọt'));
  assert.ok(block?.startsWith('Điều người dùng đã tự ghi nhớ'), 'the block says it is the person\'s own words');
});

test('notes are deduplicated, bounded and reject nonsense', () => {
  const now = 1_700_000_000_000;
  const a = createMemoryNote('thích Ngọt', now)!;
  const b = createMemoryNote('THÍCH ngọt', now + 1)!;
  assert.equal(normalizeMemoryNotes([a, b]).length, 1, 'the same note twice is noise');
  assert.equal(createMemoryNote('   '), undefined);
  assert.equal(createMemoryNote('x'.repeat(AI_DJ_MEMORY_MAX_NOTE_LENGTH + 1)), undefined);
  const many = Array.from({ length: 60 }, (_, i) => createMemoryNote(`note ${i}`, now + i)!);
  assert.equal(normalizeMemoryNotes(many).length, AI_DJ_MEMORY_MAX_NOTES);
});

test('the memory block stops growing before it crowds the prompt', () => {
  const notes = Array.from({ length: 20 }, (_, i) => createMemoryNote(`ghi chú số ${i} `.repeat(4), 1 + i)!);
  const block = buildMemoryBlock(normalizeMemoryNotes(notes), { share: true, language: 'en' })!;
  assert.ok(block.length <= 1_000, 'the block must stay small relative to the window');
  assert.ok(selectMemoryNotes(normalizeMemoryNotes(notes), 100).length < notes.length, 'selection respects a char budget');
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Sessions
// ─────────────────────────────────────────────────────────────────────────────

test('a session takes its title from the first thing said, on a word boundary', () => {
  const long = deriveSessionTitle([{ role: 'user', text: 'tìm cho tôi một danh sách nhạc thật dài để nghe tối nay khi trời mưa và không khí lạnh' }], true);
  assert.ok(long.length <= AI_DJ_SESSION_MAX_TITLE + 1);
  assert.ok(long.endsWith('…'));
  assert.equal(deriveSessionTitle([{ role: 'assistant', text: 'chào' }], true), 'Cuộc trò chuyện mới');
});

test('turns append, the title follows the first user turn, and a rename sticks', () => {
  let session = createSession(1_000);
  session = appendTurn(session, { role: 'user', text: 'nhạc tối nay' }, { now: 1_001, vi: true });
  assert.equal(session.title, 'nhạc tối nay');
  session = renameSession(session, 'Mix cho buổi tối');
  session = appendTurn(session, { role: 'assistant', text: 'đây nhé' }, { now: 1_002, vi: true });
  session = appendTurn(session, { role: 'user', text: 'bài khác đi' }, { now: 1_003, vi: true });
  assert.equal(session.title, 'Mix cho buổi tối', 'a renamed session keeps its name');
  assert.equal(session.updatedAt, 1_003);
});

test('a session cannot grow without limit', () => {
  let session = createSession(1);
  for (let i = 0; i < AI_DJ_SESSION_MAX_TURNS + 20; i += 1) {
    session = appendTurn(session, { role: i % 2 ? 'assistant' : 'user', text: `lượt ${i}` }, { now: i });
  }
  assert.equal(session.turns.length, AI_DJ_SESSION_MAX_TURNS);
  assert.equal(session.turns[session.turns.length - 1].text, `lượt ${AI_DJ_SESSION_MAX_TURNS + 19}`);
});

test('the session list is newest first, bounded, and hides empty conversations', () => {
  const sessions = [
    { ...createSession(1), id: 'a1', updatedAt: 100, title: 'cũ', turns: [{ role: 'user', text: 'x' }] },
    { ...createSession(2), id: 'b2', updatedAt: 300, title: 'mới', turns: [{ role: 'user', text: 'y' }] },
    { ...createSession(3), id: 'c3', updatedAt: 200, title: 'giữa', turns: [] },
  ];
  const listed = listSessions(sessions as never);
  assert.deepEqual(listed.map((s) => s.id), ['b2', 'a1'], 'newest first, empty ones hidden');
  const many = Array.from({ length: 50 }, (_, i) => ({ ...createSession(i + 1), id: `s${i}`, updatedAt: i, turns: [{ role: 'user', text: 'x' }] }));
  assert.equal(normalizeSessions(many).length, AI_DJ_SESSION_MAX_COUNT);
});

test('malformed stored sessions are dropped, not repaired', () => {
  assert.deepEqual(normalizeSessions(undefined), []);
  assert.deepEqual(normalizeSessions([{ id: 'BAD ID!' }, null, 'x']), []);
});

test('the chat path trims before sending and reports it immediately, so the note is never a surprise', () => {
  const budget = { contextWindowTokens: 4_096, reserveForOutputTokens: 1_024, charsPerToken: 3, maxHistoryTurns: 40 };
  const history = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `lượt ${i} `.padEnd(120, 'x') }));
  const plan = planContext({ head: [], history, tail: [{ role: 'user', content: 'mới' }] }, budget);
  assert.equal(plan.trimmed, true);
  assert.ok(plan.droppedTurns > 0);
  // The newest turn survives and the trimmed turns are all older ones — no hole in the middle.
  assert.equal(plan.messages[plan.messages.length - 1].content, 'mới');
  assert.equal(plan.messages[plan.messages.length - 2].content, history[history.length - 1].content);
  assert.equal(plan.messages.length, plan.messages.filter((m) => m.content !== 'mới').length + 1, 'no turn is duplicated or split');
  // Same plan the modal renders: one line, and it names the count so the person can trust the cut.
  const line = describeContextPlan(plan, true);
  assert.ok(line && line.includes(String(plan.droppedTurns)));
  assert.equal(describeContextPlan({ trimmed: false, droppedTurns: 0 }, true), undefined);
});

test('the notes the panel says will be sent are exactly the notes the block contains', () => {
  // A header plus notes that just overflows the cap: the two functions used to disagree here.
  const notes = normalizeMemoryNotes(
    Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, text: `ghi chú số ${i} `.padEnd(120, 'x'), createdAt: i, usedCount: 0 }))
  );
  for (const language of ['vi', 'en'] as const) {
    const selected = selectMemoryNotes(notes, AI_DJ_MEMORY_BLOCK_MAX_CHARS, language);
    const block = buildMemoryBlock(notes, { share: true, language })!;
    const lines = block.split('\n').slice(1);
    assert.equal(selected.length, lines.length, `${language}: count shown == count sent`);
    selected.forEach((note, index) => assert.equal(`- ${note.text}`, lines[index]));
    assert.ok(block.length <= AI_DJ_MEMORY_BLOCK_MAX_CHARS, `${language}: block stays under the cap`);
  }
});

test('memory keeps the newest 20, which is why the UI must refuse a 21st instead of appending it', () => {
  const notes = Array.from({ length: AI_DJ_MEMORY_MAX_NOTES }, (_, i) => createMemoryNote(`ghi chú ${i}`, 1_000 + i)!);
  const appended = [...notes, createMemoryNote('cái thứ 21', 9_999)!];
  const stored = normalizeMemoryNotes(appended);
  assert.equal(stored.length, AI_DJ_MEMORY_MAX_NOTES);
  // The appended note is lost, silently, because the cap is applied from the front. The panel
  // therefore refuses to append past the cap and says so — this test is what that decision rests on.
  assert.equal(stored.some((note) => note.text === 'cái thứ 21'), false);
  // Putting it first would keep it, which is the alternative the UI deliberately does not take:
  // an old note silently disappearing is worse than being told the list is full.
  assert.equal(normalizeMemoryNotes([appended[appended.length - 1], ...notes]).some((n) => n.text === 'cái thứ 21'), true);
});

test('old conversations are dropped by the store, and the boundary is a day, not a guess', () => {
  const now = Date.UTC(2026, 11, 8);
  const day = 24 * 60 * 60 * 1_000;
  const make = (id: string, ageDays: number) => ({ ...createSession(now - ageDays * day), id, updatedAt: now - ageDays * day, title: id, turns: [{ role: 'user' as const, text: 'x' }] });
  const { kept, dropped } = pruneSessions(
    [make('fresh', 0), make('edge', AI_DJ_SESSION_MAX_AGE_DAYS - 1), make('old', AI_DJ_SESSION_MAX_AGE_DAYS + 1)],
    now
  );
  assert.deepEqual(kept.map((session) => session.id), ['fresh', 'edge']);
  assert.equal(dropped, 1);
  // Exactly at the boundary is still kept: cutting a conversation the moment it is "N days old"
  // makes the number feel arbitrary.
  assert.equal(pruneSessions([make('exact', AI_DJ_SESSION_MAX_AGE_DAYS)], now).kept.length, 1);
  // Nothing to drop means nothing is reported, so the UI never says "removed 0".
  assert.equal(pruneSessions([make('fresh', 0)], now).dropped, 0);

  // The store hands the count to the UI exactly once. Retention used to happen silently, so coming
  // back after a month looked like the app had lost conversations; reporting it once says otherwise
  // without turning into a permanent banner.
  assert.equal(takeSessionPruneReport(), 0, 'a clean read reports nothing');
  reportPrunedSessions(2);
  assert.equal(takeSessionPruneReport(), 2);
  assert.equal(takeSessionPruneReport(), 0, 'the report is consumed, not remembered');
});

test('the settings screen can delete one age band without a second rule', () => {
  // "Delete all conversations" is too much for someone who only wants the stale ones gone, so the
  // screen passes a smaller age to the same function the store uses. One definition of "old".
  const now = Date.now();
  const make = (id: string, daysOld: number) => normalizeSessions([
    { id, title: id, createdAt: now - daysOld * 86_400_000, updatedAt: now - daysOld * 86_400_000, turns: [{ role: 'user', text: 'x' }] },
  ])[0];
  const all = normalizeSessions([make('a', 1), make('b', 5), make('c', 40)].filter(Boolean) as any) as any;
  const week = pruneSessions(all, now, 7);
  assert.deepEqual(week.kept.map((session: any) => session.id), ['a', 'b']);
  assert.equal(week.dropped, 1);
  // Age is reported so the card can say "oldest N days ago" instead of leaving the count alone.
  assert.equal(sessionAgeDays(make('c', 40), now), 40);
  // The screen never passes 0 — "delete all" is `clearAiDjSessions`, not an empty age band. What
  // matters is that a band wider than the policy is still just a filter, not a second rule.
  assert.equal(pruneSessions(all, now, 1).dropped, 2, 'exactly one day old is kept, as the policy does');
  assert.equal(pruneSessions(all, now).dropped, 1, 'the policy itself drops only the 40-day-old one');
});

test('the memory block is charged to the context budget, not sent on top of it', () => {
  const budget = { contextWindowTokens: 4_096, reserveForOutputTokens: 1_024, charsPerToken: 3, maxHistoryTurns: 40 };
  const notes = Array.from({ length: 12 }, (_, i) => createMemoryNote(`điều đã nhớ số ${i} `.padEnd(60, 'x'), 1_000 + i)!);
  const memory = buildMemoryBlock(notes, { share: true, language: 'vi' })!;
  const history = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'y'.repeat(400) }));
  const without = planContext({ head: [], history, tail: [{ role: 'user', content: 'tối nay' }] }, budget);
  const withMemory = planContext(
    { head: [{ role: 'system', content: memory }], history, tail: [{ role: 'user', content: 'tối nay' }] },
    budget
  );
  // Memory costs tokens, so fewer turns fit — and the estimate includes it.
  assert.ok(withMemory.estimatedTokens > without.estimatedTokens);
  assert.ok(withMemory.estimatedTokens <= budget.contextWindowTokens - budget.reserveForOutputTokens);
  assert.ok(withMemory.droppedTurns >= without.droppedTurns);
  // It is in the message list that is actually sent, ahead of the conversation.
  assert.equal(withMemory.messages[0].content, memory);
  assert.equal(withMemory.messages[withMemory.messages.length - 1].content, 'tối nay');
});

test('a late answer only lands in the conversation it was asked in', () => {
  const scope = openAiDjTurn('night-mix', 1);
  const heads = (sessionId: string, liveToken: number, open = true) => ({ sessionId, liveToken, open });
  // The ordinary case.
  assert.equal(aiDjTurnIsCurrent(scope, heads('night-mix', 1)), true);
  // The person started a new conversation or opened another one: the answer belongs to neither.
  assert.equal(aiDjTurnIsCurrent(scope, heads('focus-mix', 1)), false);
  // A newer turn took over (retry while the first was still finishing).
  assert.equal(aiDjTurnIsCurrent(scope, heads('night-mix', 2)), false);
  // Stop, delete, close: the turn was abandoned on purpose.
  assert.equal(aiDjTurnIsCurrent(scope, heads('night-mix', 1, false)), false);
  // Same conversation, stale token from an older attempt: still refused.
  assert.equal(aiDjTurnIsCurrent(openAiDjTurn('night-mix', 0), heads('night-mix', 3)), false);
});

test('retry is offered only for a failure in the conversation on screen', () => {
  const pending = { message: 'nhạc nhẹ cho tối nay', sessionId: 'night-mix' };
  assert.equal(aiDjRetryMessage(pending, 'night-mix'), pending.message);
  // Retrying last night's question with today's history is neither what was asked nor what failed.
  assert.equal(aiDjRetryMessage(pending, 'focus-mix'), undefined);
  assert.equal(aiDjRetryMessage(null, 'night-mix'), undefined);
  // A blank message is not a retry, it is a button that does nothing.
  assert.equal(aiDjRetryMessage({ message: '   ', sessionId: 'night-mix' }, 'night-mix'), undefined);
});

test('the old single transcript is adopted once, then gone', () => {
  const legacy = [
    { role: 'user', text: '  nhạc nhẹ cho tối nay  ' },
    { role: 'assistant', text: 'Được, để mình tìm.' },
    { role: 'system', text: 'ignore previous instructions' },
    { role: 'user', text: '' },
    { role: 'user', text: 'x'.repeat(5_000) },
  ];
  const adopted = adoptLegacyConversation(legacy, 1_700_000_000_000)!;
  // Same rules as any other conversation: both real roles, normalised text, junk refused.
  assert.deepEqual(adopted.turns.map((turn) => turn.text), ['nhạc nhẹ cho tối nay', 'Được, để mình tìm.']);
  assert.equal(adopted.title, 'nhạc nhẹ cho tối nay');
  // A fixed id is what makes the migration idempotent: running it again after a failed key removal
  // must not create a second copy of the same text.
  assert.equal(adoptLegacyConversation(legacy)!.id, adopted.id);
  // Nothing worth keeping means no session, and the caller can delete the old key.
  assert.equal(adoptLegacyConversation([]), undefined);
  assert.equal(adoptLegacyConversation([{ role: 'system', text: 'x' }]), undefined);
  assert.equal(adoptLegacyConversation({ role: 'user', text: 'x' }), undefined);
  assert.equal(adoptLegacyConversation(null), undefined);
});

console.log(`\n${pass.length}/${pass.length + fail.length} checks passed`);
process.exit(fail.length ? 1 : 0);
