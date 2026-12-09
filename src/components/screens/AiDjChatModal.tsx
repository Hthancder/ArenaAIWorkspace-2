// Talking to the DJ.
//
// The composer (`AiDjComposerModal`) is a form: type a request, review an intent, preview a mix.
// This is the other half — a conversation. You say something, the DJ decides what to look up,
// you watch it work ("đang tìm trong catalogue…"), it answers, and when it thinks it found
// something it puts the tracks on the table for you to accept.
//
// What this screen deliberately does not do: start playback on its own. The DJ can propose a
// queue; pressing ▶ is yours. That line is the difference between an assistant and something
// that hijacks the speakers.

import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, AppState, Easing, Image, KeyboardAvoidingView, Platform,
  ScrollView, Text, TextInput, View,
} from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import type { AiDataCategory, AiErrorCode, AiStreamEvent } from '../../services/ai/contracts/types';
import {
  aiDjAgentActivity,
  streamedReplyText,
  type AiDjAgentActivity,
  type AiDjAgentOutputV1,
  type AiDjAgentProposal,
  type AiDjAgentTurn,
} from '../../services/ai-dj/agent';
import { aiDjTrackIdentity, filterAiDjReviewedTracks } from '../../services/ai-dj/curate';
import { aiDjRetryMessage, aiDjTurnIsCurrent, openAiDjTurn, type AiDjTurnScope } from '../../services/ai-dj/turnScope';
import { describeAiDjFailure, isSettingsFixableFailure } from '../../services/ai/runtime/errors';
import {
  createMemoryNote,
  buildMemoryBlock,
  selectMemoryNotes,
  AI_DJ_MEMORY_BLOCK_MAX_CHARS,
  type AiDjMemoryNote,
} from '../../services/ai-dj/memoryNotes';
import { loadAiDjMemoryNotes, saveAiDjMemoryNotes } from '../../services/ai-dj/memoryStore';
import { AI_DJ_MEMORY_MAX_NOTE_LENGTH, AI_DJ_MEMORY_MAX_NOTES } from '../../services/ai-dj/memoryNotes';
import {
  AI_DJ_SESSION_MAX_AGE_DAYS,
  takeSessionPruneReport,
  AI_DJ_SESSION_MAX_COUNT,
  appendTurn,
  createSession,
  listSessions,
  renameSession,
  type AiDjSession,
} from '../../services/ai-dj/sessions';
import { clearAiDjSessions, loadAiDjSessions, saveAiDjSessions } from '../../services/ai-dj/sessionStore';
import {
  DEFAULT_CONTEXT_BUDGET,
  describeContextPlan,
  planContext,
  type AiContextBudget,
} from '../../services/ai-dj/contextPlan';
import { AI_DJ_POLICY_VERSION, loadAiPlatformSettings, runAiDjAgentTurn } from '../../services/ai/appRuntime';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import { AI_DJ_AGENT_FEATURE_ID } from '../../services/ai-dj/agent';
import { AI_DJ_SEARCH_FEATURE_ID } from '../../services/ai-dj/searchTool';
import {
  aiDjBlockMessage,
  aiDjConversationRequirements,
  checkAiDjReadiness,
  isAiDjRequestAuthorized,
  type AiDjReadiness,
} from '../../services/ai-dj/readiness';
import type { Track } from '../../types/music';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';

interface ChatEntry {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly proposal?: AiDjAgentProposal;
}

let seq = 0;
const nextId = () => `chat-${++seq}`;

export const AiDjChatModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  /** Opens AI & Privacy, on the page that can actually fix the problem. */
  onOpenSettings: () => void;
  /** Opens the composer — the other half of the same feature, one tap away. */
  onOpenComposer: () => void;
}> = ({ visible, onClose, onOpenSettings, onOpenComposer }) => {
  const {
    prefs, currentTrack, queue, playTrack, queueTracks, setIsPlayerOpen,
    searchAiDjCatalog, isBlocked, savePlaylistFromTracks,
  } = useHolySic();
  const vi = prefs.language === 'vi';

  const [entries, setEntries] = useState<ChatEntry[]>([]);
  /** Every conversation, newest first; the one on screen is `sessionId`. */
  const [sessions, setSessions] = useState<readonly AiDjSession[]>([]);
  const [sessionId, setSessionId] = useState<string>(() => createSession().id);
  // Read by `persist` instead of closing over `sessionId`: a conversation deleted and then written
  // to again must stay deleted, and a stale closure is how it came back.
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [notes, setNotes] = useState<readonly AiDjMemoryNote[]>([]);
  const [noteDraft, setNoteDraft] = useState('');
  // The rename box is its own field: sharing a draft with the note box meant a half-written note
  // became a conversation title, or vanished.
  const [renameDraft, setRenameDraft] = useState('');
  const [contextBudget, setContextBudget] = useState<AiContextBudget | undefined>(undefined);
  const [noteLine, setNoteLine] = useState('');
  /** How many turns the last plan actually sent; shown in the privacy line, not guessed. */
  const [turnHistoryLength, setTurnHistoryLength] = useState(0);
  /** Memory leaves the device only when the person turns this on, and it is theirs to turn off. */
  const [shareMemory, setShareMemory] = useState(false);
  const [renameFor, setRenameFor] = useState<string | null>(null);
  /** Two steps for the one destructive action here: these are words a person typed. */
  const [deleteFor, setDeleteFor] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<AiDjAgentActivity | null>(null);
  /** Raw provider deltas: the JSON envelope, not the sentence. */
  const [rawStream, setRawStream] = useState('');
  const streamedText = useMemo(() => streamedReplyText(rawStream), [rawStream]);
  const [error, setError] = useState('');
  /** When the last error is fixed in settings, the error line offers a button to go there. */
  const [errorFix, setErrorFix] = useState(false);
  /** One line about the last finished turn: how many lookups it took. */
  const [turnNote, setTurnNote] = useState('');
  /** The person pressed Stop, so a `cancelled` error is expected, not a failure to report. */
  const stopped = useRef(false);
  /**
   * The message being answered *and* the conversation it was asked in.
   *
   * `retryable` used to be a string, and "Retry" pushed that text back into the box of whatever
   * conversation happened to be open — so a failed question from last night could be re-sent into
   * today's conversation, carrying today's history, without the person noticing either change.
   */
  const retryable = useRef<{ message: string; sessionId: string } | null>(null);
  /**
   * Which conversation, and which attempt, the running turn belongs to.
   *
   * Deleting the conversation, starting a new one, opening another one or pressing Stop mid-turn
   * used to let the late answer append itself anyway — into a conversation the person had just
   * cleared. The rule itself lives in `aiDjTurnScope.ts` so it is testable without a screen.
   */
  const turnScope = useRef<AiDjTurnScope | null>(null);
  const turnToken = useRef(0);
  const [readiness, setReadiness] = useState<AiDjReadiness | null>(null);
  /** tracks the DJ found in this conversation, by ID — the only ones a proposal may contain */
  const seen = useRef(new Map<string, Track>());
  const controller = useRef<AbortController | null>(null);
  const scroll = useRef<ScrollView>(null);

  /**
   * Write the conversation back as a session.
   *
   * One place, not four: every append path (user turn, reply, queue confirmation) goes through here,
   * so the session list, the title and `updatedAt` can never disagree with what is on screen.
   */
  const persist = useCallback((next: ChatEntry[]) => {
    const id = sessionIdRef.current;
    const turns = next
      .filter((entry) => entry.text.trim().length > 0)
      .map((entry) => ({ role: entry.role, text: entry.text }));
    setSessions((current) => {
      const existing = current.find((entry) => entry.id === id) ?? { ...createSession(), id };
      // The stored session is exactly what is on screen; the title is derived once, by the module,
      // and only while the person has not renamed it.
      const rebuilt: AiDjSession = { ...existing, turns, updatedAt: Date.now() };
      const titled = existing.title
        ? rebuilt
        : (() => {
            const firstUser = turns.find((turn) => turn.role === 'user');
            if (!firstUser) return rebuilt;
            const seeded = appendTurn({ ...existing, turns: [] }, firstUser, { vi });
            return { ...rebuilt, title: seeded.title };
          })();
      const merged = [titled, ...current.filter((entry) => entry.id !== id)];
      void saveAiDjSessions(merged);
      return merged;
    });
  }, [vi]);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
  }, []);

  /**
   * Close the running turn for good.
   *
   * Called whenever the transcript it writes into stops existing: another conversation is opened, a
   * new one is started, the open one is deleted, the sheet closes. Aborting is only half of it — the
   * handler still runs its `finally`, and the scope is what stops it from touching this screen.
   */
  const abandonTurn = useCallback(() => {
    turnScope.current = null;
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setActivity(null);
    setRawStream('');
    setTurnNote('');
    setNoteLine('');
  }, []);

  const openSession = useCallback((session: AiDjSession) => {
    abandonTurn();
    setSessionId(session.id);
    setEntries(session.turns.map((turn) => ({ id: nextId(), role: turn.role, text: turn.text })));
    setHistoryOpen(false);
    setError('');
    retryable.current = null;
    scrollToEnd();
  }, [abandonTurn, scrollToEnd]);

  const newSession = useCallback(() => {
    abandonTurn();
    const session = createSession();
    setSessionId(session.id);
    setEntries([]);
    setHistoryOpen(false);
    setError('');
    retryable.current = null;
  }, []);

  // Conversations, memory and the context budget load once, when the sheet opens.
  useEffect(() => {
    if (!visible) return;
    let live = true;
    void (async () => {
      const [stored, savedNotes, settings] = await Promise.all([
        loadAiDjSessions(),
        loadAiDjMemoryNotes(),
        loadAiPlatformSettings(),
      ]);
      if (!live) return;
      if (savedNotes.length) setNotes(savedNotes);
        if (settings?.context) setContextBudget(settings.context);
      // No stored context means the defaults, not "no budget": falling back to a 12-turn slice
      // would quietly ignore what the settings screen says the model can take.
      else setContextBudget(DEFAULT_CONTEXT_BUDGET);
      const listed = listSessions(stored);
      setSessions(listed);
      // Old conversations are removed on read. Saying how many keeps that from looking like the app
      // lost something, and it is stated once rather than kept as a flag that nags on every open.
      const pruned = takeSessionPruneReport();
      if (pruned > 0) {
        setNoteLine(vi
          ? `Đã bỏ ${pruned} cuộc trò chuyện cũ hơn ${AI_DJ_SESSION_MAX_AGE_DAYS} ngày.`
          : `${pruned} conversation${pruned === 1 ? '' : 's'} older than ${AI_DJ_SESSION_MAX_AGE_DAYS} days were removed.`);
      }
      // Reopen the conversation you were last in; a first visit starts fresh.
      const latest = listed[0];
      if (latest && !entries.length) {
        setSessionId(latest.id);
        setEntries(latest.turns.map((turn) => ({ id: nextId(), role: turn.role, text: turn.text })));
      }
    })();
    return () => { live = false; };
    // `entries.length` is read, not depended on: this runs when the sheet opens, on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /**
   * Ask the same question the composer asks, through the same function. The chat used to skip this
   * entirely and discovered the problem only after a failed round trip.
   */
  /**
   * Ask the same question the composer asks, and be able to ask it again.
   *
   * The first version ran once, when the sheet opened. Consent is granted on a screen that opens
   * *over* this one, so coming back found the stale answer: the block said "consent needed" and the
   * input stayed shut on a setup that was already complete. Asking again is cheap — two local reads.
   */
  const refreshReadiness = useCallback(async (): Promise<AiDjReadiness | null> => {
    try {
      const [settings, config] = await Promise.all([
        loadAiPlatformSettings(),
        customProviderConfigRepository.load(),
      ]);
      // Sharing a note is a settings decision, not a UI toggle that can drift from it.
      const sharesMemory = settings.memory.useLocally && settings.memory.shareWithProvider;
      setShareMemory(sharesMemory);
      const requirements = aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID, AI_DJ_SEARCH_FEATURE_ID, { sharesMemory });
      const next = checkAiDjReadiness({ settings, config, policyVersion: AI_DJ_POLICY_VERSION, ...requirements });
      setReadiness(next);
      return next;
    } catch {
      const failed: AiDjReadiness = { ready: false, blockedBy: 'master_off', action: 'open_settings' };
      setReadiness(failed);
      return failed;
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    void refreshReadiness();
    // Coming back from Settings is a foreground on iOS and a resume on Android; both land here.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshReadiness();
    });
    return () => subscription.remove();
  }, [refreshReadiness, visible]);

  useEffect(() => {
    if (!visible) {
      // A reply that arrives after the sheet closed has nowhere to go, and the next time it opens
      // the transcript may be a different conversation.
      abandonTurn();
    }
  }, [abandonTurn, visible]);

  // The whole conversation, not the last dozen turns: how much fits is the budget's decision
  // (`maxHistoryTurns`), and a hard-coded slice here silently overrode it and under-reported how
  // many turns were dropped. `planContext` is the only place that trims.
  const history = useMemo<AiDjAgentTurn[]>(
    () => entries.map((entry) => ({ role: entry.role, content: entry.text })),
    [entries]
  );

  const send = useCallback(async (raw?: string) => {
    const message = (raw ?? draft).trim();
    if (!message || busy) return;
    // Nothing leaves the device unless every gate is satisfied — and say which gate, not "the DJ
    // could not answer", which is what the person used to see after a wasted round trip.
    if (readiness && !readiness.ready) {
      // Re-ask rather than trusting the answer from when the sheet opened: the person may have just
      // granted consent in Settings and come straight back. Send if that changed, otherwise name the
      // gate in the words that gate uses.
      const fresh = await refreshReadiness();
      if (!fresh?.ready) {
        setError(aiDjBlockMessage(fresh?.blockedBy ?? readiness.blockedBy ?? 'master_off', vi));
        return;
      }
    }
    setDraft('');
    setError('');
    setErrorFix(false);
    // This turn owns the transcript from here until it finishes; anything that replaces the
    // transcript (delete, new conversation, open another, Stop) takes that away and the late answer
    // is dropped instead of landing in someone else's conversation.
    const turnSessionId = sessionIdRef.current;
    const scope = openAiDjTurn(turnSessionId, ++turnToken.current);
    turnScope.current = scope;
    const ownsTurn = () => aiDjTurnIsCurrent(scope, {
      sessionId: sessionIdRef.current,
      liveToken: turnToken.current,
      open: turnScope.current === scope,
    });
    setRawStream('');
    setActivity({ kind: 'thinking' });
    setBusy(true);
    const turnId = nextId();
    setEntries((current) => {
      const next = [...current, { id: turnId, role: 'user' as const, text: message }];
      persist(next);
      return next;
    });
    scrollToEnd();
    /** The turn was shown optimistically; if the gate turns out to be shut, take it back. */
    const refuse = (reason: string) => {
      // Refusals here are always gate refusals: the fix is in AI & Privacy, which is why the error
      // line offers the way there.
      setErrorFix(true);
      setEntries((current) => {
        const next = current.filter((entry) => entry.id !== turnId);
        persist(next);
        return next;
      });
      setDraft(message);
      setError(reason);
      setBusy(false);
      setActivity(null);
    };

    const aborter = new AbortController();
    controller.current = aborter;
    // Trim to the configured window *before* sending: the plan says what fits, and the UI can say
    // what was left out. History is the oldest thing to go, never memory and never the new message.
    const budget = contextBudget;
    const sharedNotes = selectMemoryNotes(notes, AI_DJ_MEMORY_BLOCK_MAX_CHARS, vi ? 'vi' : 'en');
    // Built from the state we have now; the gate below confirms `shareMemory` is still true and
    // rebuilds nothing — if it is not, the request is refused rather than sent without the notes
    // the person thinks are included.
    const memoryBlock = budget ? buildMemoryBlock(sharedNotes, { share: shareMemory, language: vi ? 'vi' : 'en' }) : undefined;
    // The memory block is part of the prompt, so it is part of the budget: it goes in `head`, which
    // planContext always keeps. Sending it beside the plan meant a long conversation plus notes
    // could exceed the window the person configured, and the estimate under-reported it.
    const plan = budget
      ? planContext(
          {
            head: memoryBlock ? [{ role: 'system', content: memoryBlock }] : [],
            history: history.map((turn) => ({ role: turn.role, content: turn.content })),
            tail: [{ role: 'user', content: message }],
          },
          budget
        )
      : undefined;
    const turnHistory: readonly AiDjAgentTurn[] = plan
      ? plan.messages.slice(0, -1).map((m) => ({ role: m.role as AiDjAgentTurn['role'], content: m.content }))
      : history; // only reachable before the budget has loaded, and then history is still small
    // Say it now, not after the answer: the turns are already gone from this request, so waiting for
    // the model to report them leaves the person looking at a conversation the model cannot see.
    if (plan) setNoteLine(describeContextPlan(plan, vi) ?? '');
    setTurnHistoryLength(turnHistory.filter((turn) => turn.content.trim().length > 0).length);

    // Readiness was loaded when the sheet opened. Consent can be revoked behind the sheet, and the
    // notes that are about to be sent may be newer than that snapshot — so ask again, with the same
    // function the composer uses, and name what is missing. The memory block is built *from this
    // reading*, not from the snapshot: otherwise a note could be sent with no `memory` category.
    let memoryChecked: string | undefined;
    try {
      const [settingsNow, configNow] = await Promise.all([
        loadAiPlatformSettings(),
        customProviderConfigRepository.load(),
      ]);
      const sharesMemoryNow = settingsNow.memory.useLocally && settingsNow.memory.shareWithProvider;
      const categories: AiDataCategory[] = [
        'prompt',
        ...(sharesMemoryNow && sharedNotes.length ? ['memory' as const] : []),
      ];
      const gate = {
        settings: settingsNow,
        config: configNow,
        policyVersion: AI_DJ_POLICY_VERSION,
        ...aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID, AI_DJ_SEARCH_FEATURE_ID, { sharesMemory: sharesMemoryNow }),
      };
      const stillReady = checkAiDjReadiness(gate);
      // Keep the banner and the block message on the same reading: if consent was revoked while the
      // sheet was open, the screen must show that immediately, not only in the error line.
      setReadiness((current) => (current?.ready === stillReady.ready && current?.blockedBy === stillReady.blockedBy ? current : stillReady));
      setShareMemory(sharesMemoryNow);
      if (!stillReady.ready) { refuse(aiDjBlockMessage(stillReady.blockedBy ?? 'master_off', vi)); return; }
      if (!isAiDjRequestAuthorized(gate, categories)) { refuse(aiDjBlockMessage('consent_required', vi)); return; }
      // The block above was built under the switch as it was when this function started. If that
      // switch moved while we were reading settings, the prompt no longer matches what the person
      // sees in the privacy line — so this turn is refused rather than sent with a changed payload.
      if (sharesMemoryNow !== shareMemory) {
        refuse(vi
          ? 'Quyền chia sẻ ghi chú vừa thay đổi. Hãy gửi lại để dùng cấu hình mới.'
          : 'Sharing for notes just changed. Send again to use the new setting.');
        return;
      }
      memoryChecked = memoryBlock;
    } catch {
      refuse(describeAiDjFailure('unknown' as never, vi));
      return;
    }
    try {
      const result = await runAiDjAgentTurn(
        {
          message,
          history: turnHistory,
          ...(memoryChecked ? { memory: memoryChecked } : {}),
          ...(budget ? { contextBudget: budget } : {}),
          context: {
            appLanguage: vi ? 'vi' : 'en',
            ...(currentTrack ? { nowPlaying: { title: currentTrack.title, artist: currentTrack.artist } } : {}),
            queueLength: queue.length,
            sources: ['itunes'],
          },
        },
        {
          async search(queries) {
            const result = await searchAiDjCatalog([...queries], ['itunes']).catch(() => undefined);
            const tracks = (result?.candidates || []).map((candidate) => candidate.track);
            tracks.forEach((track) => seen.current.set(track.id, track));
            return tracks;
          },
          async nowPlaying() {
            return currentTrack ? { title: currentTrack.title, artist: currentTrack.artist } : undefined;
          },
          // The app owns resolution: the model only ever names IDs it received from a search.
          resolve(trackIds) {
            return trackIds
              .map((id) => seen.current.get(id))
              .filter((track): track is Track => !!track)
              .filter((track) => {
                try { return !isBlocked(track); } catch { return false; }
              });
          },
          async offer(tracks, note) {
            if (!tracks.length) return undefined;
            return { proposalId: `${Date.now()}`, tracks, ...(note ? { note } : {}) };
          },
        },
        aborter.signal,
        {
          onStreamEvent: (event: AiStreamEvent) => {
            const next = aiDjAgentActivity(event);
            if (!next) return;
            if (next.kind === 'writing') {
              // The deltas are the JSON envelope; show the reply sentence forming inside it.
              setRawStream((raw) => (raw + next.text).slice(-8_000));
              return;
            }
            setActivity(next);
          },
        }
      );
      retryable.current = null;
      if (!ownsTurn()) return;
      setErrorFix(false);
      const output: AiDjAgentOutputV1 = result.value;
      // What this turn cost, in the only unit the person cannot otherwise see: how many lookups the
      // DJ made, and whether it ran out. Without this, "it took a long time" has no explanation.
      if ((output.toolCallCount ?? 0) > 0) {
        setTurnNote(vi
          ? `Lượt này: ${output.toolCallCount} bước tra cứu${(output.toolCallCount ?? 0) >= 4 ? ' — khá nhiều, có thể do yêu cầu còn rộng.' : ''}`
          : `This turn: ${output.toolCallCount} lookup step${output.toolCallCount === 1 ? '' : 's'}${(output.toolCallCount ?? 0) >= 4 ? ' — a lot, which usually means the request was still broad.' : ''}`);
      } else {
        setTurnNote('');
      }
      if ((output.droppedTurns ?? 0) > (plan?.droppedTurns ?? 0)) {
        setNoteLine(describeContextPlan({ trimmed: true, droppedTurns: output.droppedTurns ?? 0 }, vi) ?? '');
      }
      setEntries((current) => {
        const next = [
          ...current,
          { id: nextId(), role: 'assistant' as const, text: output.reply, ...(output.proposal ? { proposal: output.proposal } : {}) },
        ];
        persist(next);
        return next;
      });
    } catch (e) {
      const code = (e as { code?: string } | undefined)?.code;
      if (stopped.current || code === 'cancelled') {
        // Say it once, quietly, and give the text back: the turn never reached the model, so leaving
        // it in the transcript would look like a question that was asked and ignored.
        stopped.current = false;
        retryable.current = { message, sessionId: turnSessionId };
        if (!ownsTurn()) return;
        setEntries((current) => {
          const next = current.filter((entry) => entry.id !== turnId);
          persist(next);
          return next;
        });
        setDraft(message);
        setError(vi ? 'Đã dừng câu trả lời.' : 'Answer stopped.');
        return;
      }
      // A half-streamed sentence is not an answer: drop the draft and say what went wrong, with a
      // next step that matches the actual failure instead of one catch-all sentence.
      setRawStream('');
      if (!ownsTurn()) return;
      setError(describeAiDjFailure(code as never, vi));
      // Only offer a button that leads somewhere useful: a timeout, a bad key or a wrong model is
      // fixed in AI & Privacy; a rate limit or a dropped network is not.
      setErrorFix(isSettingsFixableFailure(code as AiErrorCode | undefined));
      if (code && code !== 'cancelled') retryable.current = { message, sessionId: turnSessionId };
    } finally {
      // If another turn (or another conversation) took over, it owns `busy`/`activity` now; clearing
      // them here would stop its spinner and blank its streaming text.
      if (ownsTurn()) {
        controller.current = null;
        setBusy(false);
        setActivity(null);
        setRawStream('');
        scrollToEnd();
      }
    }
  }, [busy, contextBudget, currentTrack, draft, history, isBlocked, notes, queue.length, readiness, refreshReadiness, savePlaylistFromTracks, scrollToEnd, searchAiDjCatalog, sessionId, sessions, vi]);

  const stop = () => {
    // Keep the scope alive: the `cancelled` branch below uses it to take the optimistic question
    // back out of the transcript and put the text in the box. Closing the scope here would make the
    // question look asked-and-ignored, which is the thing Stop is not allowed to do.
    stopped.current = true;
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setActivity(null);
    setRawStream('');
  };

  /** Accept a proposal: it replaces or extends the queue, but only because you pressed this. */
  const acceptProposal = async (proposal: AiDjAgentProposal, mode: 'play' | 'queue' | 'save') => {
    const safe = filterAiDjReviewedTracks(proposal.tracks, {
      confirmedExclusions: [], explicitMode: 'default', isBlocked,
      avoidRecentlyPlayed: false,
    });
    if (!safe.length) {
      setError(vi ? 'Không còn bài hợp lệ trong đề xuất này.' : 'No eligible tracks remain in this proposal.');
      return;
    }
    if (mode === 'save') {
      // The composer has had "Save playlist" for its preview all along; a chat proposal — the same
      // list of tracks, resolved the same way — could only be played or queued, so a good result
      // disappeared when the conversation was cleared. The name comes from the conversation, not
      // from the model: it is a title the person can find later, not generated text.
      // Same name rule as the composer: a title the person will recognise in their playlist list.
      const raw = (sessions.find((entry) => entry.id === sessionId)?.title || '').trim()
        || (vi ? 'Gợi ý từ DJ' : 'From the DJ');
      const name = raw.slice(0, 80);
      try {
        savePlaylistFromTracks(
          name,
          [...safe],
          vi ? `AI DJ · ${safe.length} bài, bạn đã duyệt` : `AI DJ · ${safe.length} tracks, reviewed by you`
        );
        setError('');
        setNoteLine(vi ? `Đã lưu "${name}".` : `Saved as "${name}".`);
      } catch {
        setError(vi ? 'Không lưu được playlist.' : 'Could not save the playlist.');
      }
      return;
    }
    if (mode === 'play') {
      // `playTrack` never throws; it returns what happened. Closing the sheet on `failed` hid the
      // fact that nothing started, so the person was left on a home screen with the old track.
      const outcome = await playTrack(safe[0], safe);
      if (outcome !== 'started') {
        setError(vi ? 'Không phát được bài này. Thử bài khác trong đề xuất.' : 'That track would not play. Try another one in this proposal.');
        return;
      }
      setIsPlayerOpen(true);
      onClose();
      return;
    }
    const existing = new Set(queue.map(aiDjTrackIdentity));
    const append = safe.filter((track) => !existing.has(aiDjTrackIdentity(track)));
    if (!append.length) {
      // Everything in the proposal is already queued; saying "added 0" reads like a bug.
      setError(vi ? 'Tất cả bài trong đề xuất đã có trong hàng chờ.' : 'Every track in this proposal is already queued.');
      return;
    }
    queueTracks(append);
    const skipped = safe.length - append.length;
    setEntries((current) => {
      const next = [
        ...current,
        {
          id: nextId(),
          role: 'assistant' as const,
          text: vi
            ? `Đã thêm ${append.length} bài vào hàng chờ${skipped ? `, bỏ qua ${skipped} bài đã có` : ''}.`
            : `Added ${append.length} tracks to the queue${skipped ? `, skipped ${skipped} already queued` : ''}.`,
        },
      ];
      persist(next);
      return next;
    });
    scrollToEnd();
  };

  /**
   * Keep one of your own messages as a memory note.
   *
   * Two dead ends used to live here: a message over 160 characters had no button at all (it simply
   * was not rendered, with nothing explaining the absence), and tapping twice on the same message
   * returned silently, which reads as a broken button. The first is now a truncated note that says
   * so, the second says the note already exists.
   */
  const rememberMessage = (text: string) => {
    const whole = text.trim();
    const clipped = whole.length > AI_DJ_MEMORY_MAX_NOTE_LENGTH
      ? whole.slice(0, AI_DJ_MEMORY_MAX_NOTE_LENGTH).trimEnd()
      : text;
    const note = createMemoryNote(clipped);
    if (!note) {
      setNoteLine(vi ? 'Không lưu được câu này.' : 'That message cannot be kept.');
      return;
    }
    if (notes.some((existing) => existing.text.toLocaleLowerCase() === note.text.toLocaleLowerCase())) {
      setNoteLine(vi ? 'Câu này đã có trong điều DJ nhớ.' : 'That is already in what the DJ remembers.');
      return;
    }
    if (notes.length >= AI_DJ_MEMORY_MAX_NOTES) {
      setNoteLine(vi
        ? `Đã đủ ${AI_DJ_MEMORY_MAX_NOTES} ghi chú — xoá bớt một cái trước đã.`
        : `${AI_DJ_MEMORY_MAX_NOTES} notes is the limit — delete one first.`);
      return;
    }
    const next = [...notes, note];
    setNotes(next);
    void saveAiDjMemoryNotes(next);
    // Say the note was shortened, at the moment it is shortened. Quietly keeping 160 of 400
    // characters is a quiet lie about what the DJ will remember.
    setNoteLine(clipped.length < whole.length
      ? (vi
        ? `Đã lưu ${AI_DJ_MEMORY_MAX_NOTE_LENGTH} ký tự đầu — ghi chú ngắn để DJ dễ dùng.`
        : `Kept the first ${AI_DJ_MEMORY_MAX_NOTE_LENGTH} characters — short notes work better.`)
      : (vi ? 'Đã lưu vào điều DJ nhớ.' : 'Saved to what the DJ remembers.'));
  };

  const suggestions = vi
    ? ['Đang phát gì thế?', 'Nhạc nhẹ cho buổi tối', 'Tìm gì đó giống bài này nhưng ít nổi tiếng hơn']
    : ['What is playing?', 'Something mellow for the evening', 'Find me something like this but less obvious'];

  const activityLabel = ((): string | null => {
    if (!activity) return null;
    if (activity.kind === 'thinking') return vi ? 'Đang nghĩ…' : 'Thinking…';
    if (activity.kind === 'reading_now_playing') return vi ? 'Đang xem bài đang phát…' : 'Checking what is playing…';
    if (activity.kind === 'searching') {
      const queries = activity.queries.join(' · ');
      return vi ? `Đang tìm: ${queries}` : `Searching: ${queries}`;
    }
    if (activity.kind === 'proposing') {
      return vi ? `Đang chuẩn bị ${activity.trackCount} bài…` : `Preparing ${activity.trackCount} tracks…`;
    }
    return null;
  })();

  return (
    <SheetModal
      visible={visible}
      onClose={onClose}
      title={vi ? 'Nói với DJ' : 'Talk to the DJ'}
      closeLabel={vi ? 'Đóng' : 'Close'}
    >
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        {/* Which conversation you are in, and the two things you can do about it. */}
        <View style={styles.sessionBar}>
          <Tap
            onPress={() => setHistoryOpen((open) => !open)}
            style={styles.sessionTitleWrap}
            accessibilityRole="button"
            accessibilityState={{ expanded: historyOpen }}
            accessibilityLabel={vi ? 'Danh sách cuộc trò chuyện' : 'Conversations'}
            hitSlop={4}
          >
            <Ionicons name="chatbubbles-outline" size={13} color={UI.gold} />
            <Text numberOfLines={1} style={styles.sessionTitle}>
              {sessions.find((entry) => entry.id === sessionId)?.title || (vi ? 'Cuộc trò chuyện mới' : 'New conversation')}
            </Text>
            <Ionicons name={historyOpen ? 'chevron-up' : 'chevron-down'} size={13} color={UI.text3} />
          </Tap>
          <Tap onPress={() => setMemoryOpen((open) => !open)} style={styles.sessionIcon} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: memoryOpen }} accessibilityLabel={vi ? 'Điều DJ nhớ' : 'What the DJ remembers'}>
            <Ionicons name="bookmark-outline" size={15} color={notes.length ? UI.gold : UI.text3} />
          </Tap>
          <Tap onPress={newSession} style={styles.sessionIcon} hitSlop={8} accessibilityRole="button" accessibilityLabel={vi ? 'Cuộc trò chuyện mới' : 'New conversation'}>
            <Ionicons name="add" size={17} color={UI.text} />
          </Tap>
        </View>

        {historyOpen ? (
          <View style={styles.panel}>
            {/* The cap is real: normalizeSessions keeps 30, so say it here instead of letting the
                oldest conversation disappear without a word the day the 31st is created. */}
            <Text style={styles.panelHint}>
              {vi
                ? `Cuộc trò chuyện không mở lại trong ${AI_DJ_SESSION_MAX_AGE_DAYS} ngày sẽ tự bị xoá khỏi máy.`
                : `Conversations left untouched for ${AI_DJ_SESSION_MAX_AGE_DAYS} days are removed from this device.`}
            </Text>
            {listSessions(sessions).length >= AI_DJ_SESSION_MAX_COUNT ? (
              <Text style={styles.panelHint}>
                {vi
                  ? `Đang giữ ${AI_DJ_SESSION_MAX_COUNT} cuộc gần nhất — tạo cuộc mới sẽ bỏ cuộc cũ nhất.`
                  : `Keeping the newest ${AI_DJ_SESSION_MAX_COUNT} conversations — a new one drops the oldest.`}
              </Text>
            ) : null}
            {listSessions(sessions).length === 0 ? (
              <Text style={styles.panelEmpty}>{vi ? 'Chưa có cuộc trò chuyện nào.' : 'No conversations yet.'}</Text>
            ) : (
              <ScrollView style={styles.panelScroll} nestedScrollEnabled>
                {listSessions(sessions).map((session) => (
                  <View key={session.id} style={styles.sessionRow}>
                    <View style={styles.sessionRowInner}>
                    <Tap onPress={() => openSession(session)} style={styles.sessionRowMain} accessibilityRole="button">
                      <Text numberOfLines={1} style={[styles.sessionRowTitle, session.id === sessionId && { color: UI.gold }]}>
                        {session.title || (vi ? 'Không tiêu đề' : 'Untitled')}
                      </Text>
                      <Text style={styles.sessionRowMeta}>
                        {session.turns.length} {vi ? 'lượt' : 'turns'} · {new Date(session.updatedAt).toLocaleDateString()}
                      </Text>
                    </Tap>
                    <Tap
                      onPress={() => {
                        // One inline text field rather than a dialog: the keyboard is already here,
                        // and the draft is separate so a half-written note is never borrowed.
                        setRenameDraft(session.title);
                        setRenameFor(session.id);
                        setHistoryOpen(false);
                      }}
                      style={styles.sessionIcon} hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={vi ? 'Đổi tên' : 'Rename'}
                    >
                      <Ionicons name="pencil" size={13} color={UI.text3} />
                    </Tap>
                    <Tap
                      onPress={() => setDeleteFor(deleteFor === session.id ? null : session.id)}
                      style={styles.sessionIcon} hitSlop={8}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: deleteFor === session.id }}
                      accessibilityLabel={vi
                        ? `Xoá cuộc trò chuyện: ${session.title || 'Không tiêu đề'}`
                        : `Delete conversation: ${session.title || 'Untitled'}`}
                    >
                      <Ionicons name="trash-outline" size={13} color={deleteFor === session.id ? '#E68181' : UI.text3} />
                    </Tap>
                    </View>
                    {deleteFor === session.id ? (
                      <View style={styles.deleteConfirm}>
                        <Text style={styles.panelHint}>
                          {vi
                            ? `Xoá "${session.title || 'Không tiêu đề'}" và ${session.turns.length} lượt trong đó? Không khôi phục được.`
                            : `Delete "${session.title || 'Untitled'}" and its ${session.turns.length} turns? This cannot be undone.`}
                        </Text>
                        <View style={styles.deleteConfirmActions}>
                          <Tap onPress={() => setDeleteFor(null)} style={styles.confirmGhost} accessibilityRole="button">
                            <Text style={styles.confirmGhostText}>{vi ? 'Giữ lại' : 'Keep it'}</Text>
                          </Tap>
                          <Tap
                            onPress={() => {
                              // Read the list in the updater, not from the render: two quick deletes
                              // used to write back a list that still contained the first one.
                              setSessions((current) => {
                                const remaining = current.filter((entry) => entry.id !== session.id);
                                void saveAiDjSessions(remaining);
                                // Deleting the conversation on screen means the running turn has no
                                // transcript left to write into.
                                if (session.id === sessionIdRef.current) abandonTurn();
                                return remaining;
                              });
                              setDeleteFor(null);
                              if (session.id === sessionIdRef.current) newSession();
                            }}
                            style={styles.confirmDanger}
                            accessibilityRole="button"
                          >
                            <Text style={styles.confirmDangerText}>{vi ? 'Xoá' : 'Delete'}</Text>
                          </Tap>
                        </View>
                      </View>
                    ) : null}
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        ) : null}

        {memoryOpen ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>
              {(vi ? 'Điều DJ nhớ' : 'What the DJ remembers') + ` · ${notes.length}/${AI_DJ_MEMORY_MAX_NOTES}`}
            </Text>
            <Text style={styles.panelHint}>
              {shareMemory
                ? vi ? 'Những ghi chú này được gửi kèm yêu cầu khi bạn chat. Quyền được kiểm lại trước mỗi lần gửi.' : 'These notes are sent with your requests. Permission is re-checked before every send.'
                : vi ? 'Đang tắt: ghi chú không được gửi đi. Bật trong AI & Quyền riêng tư.' : 'Off: notes are not sent. Enable in AI & Privacy.'}
            </Text>
            <View style={styles.noteRow}>
              <TextInput
                value={noteDraft}
                onChangeText={setNoteDraft}
                placeholder={vi ? 'Ví dụ: thích Ngọt, không thích rap nhanh' : 'e.g. likes Ngọt, dislikes fast rap'}
                placeholderTextColor={UI.text3}
                maxLength={160}
                style={styles.noteInput}
              />
              <Tap
                onPress={() => {
                  const note = createMemoryNote(noteDraft);
                  if (!note) return;
                  // The stored list is capped at 20 from the front, so a note appended past the cap
                  // would be saved and then silently dropped on read. Refuse it out loud instead.
                  if (notes.length >= AI_DJ_MEMORY_MAX_NOTES) {
                    setNoteLine(vi
                      ? `Đã đủ ${AI_DJ_MEMORY_MAX_NOTES} ghi chú — xoá bớt một cái trước đã.`
                      : `${AI_DJ_MEMORY_MAX_NOTES} notes is the limit — delete one first.`);
                    return;
                  }
                  const next = [...notes, note];
                  setNotes(next);
                  setNoteDraft('');
                  void saveAiDjMemoryNotes(next);
                }}
                disabled={!noteDraft.trim()}
                style={[styles.noteAdd, !noteDraft.trim() && { opacity: 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={vi ? 'Thêm ghi chú' : 'Add note'}
              >
                <Ionicons name="add" size={16} color={UI.bg} />
              </Tap>
            </View>
            {notes.length === 0 ? (
              <Text style={styles.panelEmpty}>{vi ? 'Chưa có ghi chú nào.' : 'No notes yet.'}</Text>
            ) : null}
            {(() => {
              // Count what is actually sent, not what is stored: the block has its own character cap.
              const sent = selectMemoryNotes(notes, AI_DJ_MEMORY_BLOCK_MAX_CHARS, vi ? 'vi' : 'en');
              return notes.length && sent.length < notes.length ? (
                <Text style={styles.panelHint}>
                  {vi
                    ? `Chỉ ${sent.length}/${notes.length} ghi chú vừa giới hạn ${AI_DJ_MEMORY_BLOCK_MAX_CHARS} ký tự — bớt bớt để gửi hết.`
                    : `Only ${sent.length}/${notes.length} notes fit the ${AI_DJ_MEMORY_BLOCK_MAX_CHARS}-character limit — trim some to send them all.`}
                </Text>
              ) : null;
            })()}
            {notes.length === 0 ? null : (
              notes.map((note) => (
                <View key={note.id} style={styles.noteRowItem}>
                  <Text style={styles.noteText}>{note.text}</Text>
                  <Tap
                    onPress={() => {
                      const next = notes.filter((entry) => entry.id !== note.id);
                      setNotes(next);
                      void saveAiDjMemoryNotes(next);
                    }}
                    style={styles.sessionIcon} hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={vi ? 'Xoá ghi chú' : 'Delete note'}
                  >
                    <Ionicons name="close" size={14} color={UI.text3} />
                  </Tap>
                </View>
              ))
            )}
          </View>
        ) : null}

        {renameFor ? (
          <View style={styles.panel}>
            <Text style={styles.panelHint}>{vi ? 'Tên mới cho cuộc trò chuyện:' : 'New name for this conversation:'}</Text>
            <View style={styles.noteRow}>
              <TextInput
                value={renameDraft}
                onChangeText={setRenameDraft}
                placeholder={vi ? 'Tên cuộc trò chuyện' : 'Conversation name'}
                placeholderTextColor={UI.text3}
                autoFocus
                maxLength={60}
                style={styles.noteInput}
              />
              <Tap
                onPress={() => {
                  const next = sessions.map((entry) => (entry.id === renameFor ? renameSession(entry, renameDraft) : entry));
                  setSessions(next);
                  void saveAiDjSessions(next);
                  setRenameFor(null);
                  setRenameDraft('');
                }}
                style={styles.noteAdd}
                accessibilityRole="button"
              >
                <Ionicons name="checkmark" size={16} color={UI.bg} />
              </Tap>
            </View>
          </View>
        ) : null}

        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {/* The same sentence the composer shows, built from the same two flags: what leaves the
              device, and what does not. The conversation was the one screen with no privacy line. */}
          {readiness?.ready ? (
            <View style={styles.privacyNote} accessibilityRole="summary">
              <Ionicons name="lock-closed-outline" size={12} color={UI.text3} />
              <Text style={styles.privacyText}>
                {vi
                  // In this path the search result really does go to the model — that is what a tool
                  // call is. Only stream URLs stay here, so only that is claimed.
                  ? `Tin nhắn và ${Math.max(1, turnHistoryLength)} lượt gần nhất được gửi tới endpoint bạn chọn${shareMemory ? `, kèm ${Math.min(notes.length, AI_DJ_MEMORY_MAX_NOTES)} ghi chú` : ''}. Các bài DJ tìm thấy được gửi lại cho model để nó chọn; stream URL thì không.`
                  : `Your message and up to ${Math.max(1, turnHistoryLength)} recent turns go to your chosen endpoint${shareMemory ? `, with ${Math.min(notes.length, AI_DJ_MEMORY_MAX_NOTES)} notes` : ''}. Tracks the DJ looks up are sent back to the model so it can choose; stream URLs are not.`}
              </Text>
            </View>
          ) : null}

          {readiness && !readiness.ready ? (
            <View style={styles.blockCard}>
              <View style={styles.blockTop}>
                <Ionicons name="alert-circle-outline" size={16} color={UI.gold} />
                <Text style={styles.blockTitle}>{vi ? 'Chưa chat được' : 'Not ready yet'}</Text>
              </View>
              <Text style={styles.blockBody}>{aiDjBlockMessage(readiness.blockedBy ?? 'master_off', vi)}</Text>
              <Tap onPress={onOpenSettings} style={styles.blockButton} accessibilityRole="button">
                <Text style={styles.blockButtonText}>
                  {readiness.action === 'grant_consent'
                    ? vi ? 'Mở AI & Quyền riêng tư để đồng ý' : 'Open AI & Privacy to allow'
                    : vi ? 'Mở cài đặt AI' : 'Open AI settings'}
                </Text>
              </Tap>
            </View>
          ) : null}

          {entries.length === 0 ? (
            <View style={styles.intro}>
              <View style={styles.introIcon}><Ionicons name="sparkles" size={22} color={UI.gold} /></View>
              <Text style={styles.introTitle}>{vi ? 'Nói chuyện với DJ' : 'Talk to the DJ'}</Text>
              <Text style={styles.introBody}>
                {vi
                  ? 'DJ tự tìm trong catalogue, tự xem đang phát gì, rồi gợi ý bài. Bạn quyết định phát hay không.'
                  : 'The DJ searches the catalogue and checks what is playing on its own, then offers tracks. You decide whether to play them.'}
              </Text>
              <Tap onPress={onOpenComposer} style={styles.otherDoor} accessibilityRole="button">
                <Ionicons name="list-outline" size={14} color={UI.gold} />
                <Text style={styles.otherDoorText}>
                  {vi ? 'Hoặc mô tả một mix để xem trước từng bài' : 'Or describe a mix and preview every track'}
                </Text>
                <Ionicons name="chevron-forward" size={13} color={UI.text3} />
              </Tap>
              <View style={styles.suggestionWrap}>
                {suggestions.map((suggestion) => (
                  <Tap
                    key={suggestion}
                    onPress={() => {
                      // A suggestion tapped while the gate is shut must explain itself; doing nothing
                      // reads as a broken button.
                      if (readiness?.ready) { void send(suggestion); return; }
                      setError(aiDjBlockMessage(readiness?.blockedBy ?? 'master_off', vi));
                      setErrorFix(true);
                    }}
                    style={[styles.suggestion, !readiness?.ready && { opacity: 0.6 }]}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !readiness?.ready }}
                  >
                    <Text style={styles.suggestionText}>{suggestion}</Text>
                  </Tap>
                ))}
              </View>
            </View>
          ) : null}

          {entries.map((entry) => (
            <View key={entry.id} style={entry.role === 'user' ? styles.userRow : styles.djRow}>
              {entry.role === 'assistant' ? <View style={styles.djAvatar}><Ionicons name="sparkles" size={12} color={UI.gold} /></View> : null}
              <View style={entry.role === 'user' ? styles.userBubble : styles.djBubble}>
                <Text style={entry.role === 'user' ? styles.userText : styles.djText}>{entry.text}</Text>
                {entry.role === 'user' ? (
                  <Tap
                    onPress={() => rememberMessage(entry.text)}
                    style={styles.rememberTap} hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={vi ? 'Lưu câu này vào điều DJ nhớ' : 'Keep this as a note'}
                  >
                    <Ionicons name="bookmark-outline" size={11} color={UI.text3} />
                    <Text style={styles.rememberText}>{vi ? 'Nhớ điều này' : 'Remember this'}</Text>
                  </Tap>
                ) : null}
                {entry.proposal ? (
                  <View style={styles.proposalCard}>
                    {entry.proposal.note ? <Text style={styles.proposalNote}>{entry.proposal.note}</Text> : null}
                    {entry.proposal.tracks.slice(0, 12).map((track, index) => (
                      <View key={`${track.id}:${index}`} style={styles.proposalRow}>
                        {track.artworkUrl
                          ? <Image source={{ uri: track.artworkUrl }} style={styles.proposalArt} resizeMode="cover" accessibilityIgnoresInvertColors />
                          : <View style={[styles.proposalArt, styles.proposalArtFallback]}><Ionicons name="musical-note" size={14} color={UI.text3} /></View>}
                        <View style={styles.proposalCopy}>
                          <Text numberOfLines={1} style={styles.proposalTitle}>{track.title}</Text>
                          <Text numberOfLines={1} style={styles.proposalArtist}>{track.artist}</Text>
                        </View>
                      </View>
                    ))}
                    <Text style={styles.proposalQueueNote}>
                      {queue.length
                        ? vi ? `Hàng chờ hiện có ${queue.length} bài — thêm vào sẽ nối tiếp sau đó.` : `${queue.length} tracks queued — adding appends after them.`
                        : vi ? 'Hàng chờ đang trống.' : 'The queue is empty.'}
                    </Text>
                    <View style={styles.proposalActions}>
                      <Tap onPress={() => void acceptProposal(entry.proposal!, 'play')} style={styles.primaryButton} accessibilityRole="button">
                        <Ionicons name="play" size={13} color={UI.bg} />
                        <Text style={styles.primaryText}>{vi ? 'Phát' : 'Play'}</Text>
                      </Tap>
                      <Tap onPress={() => void acceptProposal(entry.proposal!, 'queue')} style={styles.secondaryButton} accessibilityRole="button">
                        <Text style={styles.secondaryText}>{vi ? 'Thêm vào hàng chờ' : 'Add to queue'}</Text>
                      </Tap>
                      <Tap onPress={() => void acceptProposal(entry.proposal!, 'save')} style={styles.secondaryButton} accessibilityRole="button">
                        <Text style={styles.secondaryText}>{vi ? 'Lưu playlist' : 'Save playlist'}</Text>
                      </Tap>
                    </View>
                  </View>
                ) : null}
              </View>
            </View>
          ))}

          {busy ? (
            <View style={styles.djRow}>
              <View style={styles.djAvatar}><Ionicons name="sparkles" size={12} color={UI.gold} /></View>
              <View style={styles.djBubble}>
                {streamedText ? <Text style={styles.djText}>{streamedText}</Text> : null}
                {activityLabel ? <ActivityLine label={activityLabel} vi={vi} /> : null}
                <Tap onPress={stop} style={styles.stopButton} accessibilityRole="button" accessibilityLabel={vi ? 'Dừng' : 'Stop'}>
                  <Text style={styles.stopText}>{vi ? 'Dừng' : 'Stop'}</Text>
                </Tap>
              </View>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorRow}>
              <Text style={styles.error}>{error}</Text>
              {errorFix ? (
                <Tap onPress={onOpenSettings} style={styles.retryButton} accessibilityRole="button">
                  <Ionicons name="settings-outline" size={13} color={UI.gold} />
                  <Text style={styles.retryText}>{vi ? 'Mở cài đặt' : 'Open settings'}</Text>
                </Tap>
              ) : null}
              {aiDjRetryMessage(retryable.current, sessionId) ? (
                <Tap
                  onPress={() => {
                    const pending = retryable.current;
                    retryable.current = null;
                    setError('');
                    const message = aiDjRetryMessage(pending, sessionId);
                    if (message) void send(message);
                  }}
                  style={styles.retryButton}
                  accessibilityRole="button"
                >
                  <Ionicons name="refresh" size={13} color={UI.gold} />
                  <Text style={styles.retryText}>{vi ? 'Thử lại' : 'Retry'}</Text>
                </Tap>
              ) : null}
            </View>
          ) : null}
          <View style={styles.footerRow}>
            <Tap onPress={onOpenSettings} style={styles.settingsLink} accessibilityRole="button">
              <Text style={styles.settingsLinkText}>{vi ? 'Cài đặt AI & Quyền riêng tư' : 'AI & Privacy settings'}</Text>
            </Tap>
            {entries.length ? (
              <Tap
                onPress={newSession}
                style={styles.settingsLink}
                accessibilityRole="button"
              >
                <Text style={styles.settingsLinkText}>{vi ? 'Cuộc trò chuyện mới' : 'New conversation'}</Text>
              </Tap>
            ) : null}
          </View>
        </ScrollView>

        {noteLine || turnNote ? (
          <View style={styles.trimNote}>
            <Ionicons name="information-circle-outline" size={13} color={UI.text3} />
            <Text style={styles.trimNoteText}>{[noteLine, turnNote].filter(Boolean).join(' · ')}</Text>
          </View>
        ) : null}

        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={
              readiness && !readiness.ready
                ? vi ? 'Cần bật AI DJ trong cài đặt trước' : 'Enable AI DJ in settings first'
                : vi ? 'Nói gì đó với DJ…' : 'Say something to the DJ…'
            }
            placeholderTextColor={UI.text3}
            multiline
            maxLength={2000}
            style={styles.input}
            accessibilityLabel={vi ? 'Tin nhắn cho DJ' : 'Message to the DJ'}
            editable={!busy && !!readiness?.ready}
          />
          <Tap
            onPress={() => void send()}
            disabled={busy || !draft.trim() || !readiness?.ready}
            style={[styles.sendButton, (busy || !draft.trim() || !readiness?.ready) && { opacity: 0.4 }]}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Gửi' : 'Send'}
          >
            <Ionicons name="arrow-up" size={18} color={UI.bg} />
          </Tap>
        </View>
      </KeyboardAvoidingView>
    </SheetModal>
  );
};

/** The "…is working" line: a small pulsing dot and what the agent is doing right now. */
const ActivityLine: React.FC<{ label: string; vi: boolean }> = ({ label }) => {
  const pulse = useRef(new Animated.Value(0.35)).current;
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.().then((on) => alive && setReduce(!!on)).catch(() => {});
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.35, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduce]);
  return (
    <View style={styles.activityRow}>
      <Animated.View style={[styles.activityDot, { opacity: pulse }]} />
      <Text style={styles.activityText}>{label}</Text>
    </View>
  );
};

const styles = themedSheet(() => ({
  content: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 18, gap: 12 },
  intro: { alignItems: 'center', gap: 9, paddingVertical: 26, paddingHorizontal: 10 },
  introIcon: { width: 46, height: 46, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '18', borderWidth: 1, borderColor: UI.gold + '38' },
  introTitle: { color: UI.text, fontSize: 20, fontWeight: '900', letterSpacing: -0.3 },
  introBody: { color: UI.text2, fontSize: 12.5, lineHeight: 18, textAlign: 'center' },
  suggestionWrap: { gap: 7, alignSelf: 'stretch', paddingTop: 10 },
  suggestion: { paddingHorizontal: 13, paddingVertical: 11, borderRadius: 13, borderWidth: 1, borderColor: UI.fg(0.1), backgroundColor: UI.fg(0.03) },
  suggestionText: { color: UI.text2, fontSize: 12.5 },

  userRow: { alignItems: 'flex-end' },
  djRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  djAvatar: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold + '1E', marginTop: 3 },
  userBubble: { maxWidth: '84%', paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, backgroundColor: UI.gold + '22', borderWidth: 1, borderColor: UI.gold + '3A' },
  djBubble: { flex: 1, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, backgroundColor: UI.fg(0.05), borderWidth: 1, borderColor: UI.fg(0.08), gap: 8 },
  userText: { color: UI.text, fontSize: 13.5, lineHeight: 19 },
  djText: { color: UI.text, fontSize: 13.5, lineHeight: 20 },

  activityRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  activityDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: UI.gold },
  activityText: { color: UI.text3, fontSize: 11.5, flex: 1 },
  stopButton: { alignSelf: 'flex-start', paddingVertical: 3 },
  stopText: { color: UI.gold, fontSize: 11.5, fontWeight: '700' },

  proposalCard: { marginTop: 4, padding: 10, borderRadius: 13, borderWidth: 1, borderColor: UI.gold + '40', backgroundColor: UI.gold + '08', gap: 7 },
  proposalNote: { color: UI.gold, fontSize: 11.5, fontWeight: '700' },
  proposalRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  proposalArt: { width: 34, height: 34, borderRadius: 8, backgroundColor: UI.fg(0.07) },
  proposalArtFallback: { alignItems: 'center', justifyContent: 'center' },
  proposalCopy: { flex: 1, gap: 1 },
  proposalTitle: { color: UI.text, fontSize: 12.5, fontWeight: '700' },
  proposalArtist: { color: UI.text2, fontSize: 11.5 },
  rememberTap: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, paddingVertical: 2, alignSelf: 'flex-start' },
  rememberText: { color: UI.text3, fontSize: 10 },
  proposalQueueNote: { color: UI.text3, fontSize: 10.5, marginTop: 6 },
  privacyNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 10, paddingHorizontal: 2 },
  privacyText: { color: UI.text3, fontSize: 10.5, lineHeight: 15, flex: 1 },
  proposalActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 3 },
  primaryButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, backgroundColor: UI.gold },
  primaryText: { color: UI.bg, fontSize: 12, fontWeight: '800' },
  secondaryButton: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.04) },
  secondaryText: { color: UI.text, fontSize: 12, fontWeight: '700' },

  errorRow: { gap: 8, marginTop: 10, alignItems: 'flex-start' },
  retryButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: 10, borderWidth: 1, borderColor: UI.gold + '55', backgroundColor: UI.gold + '10',
  },
  retryText: { color: UI.gold, fontSize: 12, fontWeight: '600' },
  error: { color: '#E68181', fontSize: 12, lineHeight: 17 },
  // ── session bar and panels: who you are talking to, and what the DJ keeps ──
  sessionBar: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: UI.fg(0.07),
  },
  sessionTitleWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 8 },
  sessionTitle: { flex: 1, color: UI.text, fontSize: 12.5, fontWeight: '600' },
  // 30pt glyph with 8pt of slop: the visual stays quiet, the touch target is ~46pt.
  sessionIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  panel: {
    marginHorizontal: 12, marginTop: 8, padding: 12, borderRadius: 14,
    borderWidth: 1, borderColor: UI.fg(0.09), backgroundColor: UI.fg(0.035), gap: 8,
  },
  panelTitle: { color: UI.text, fontSize: 12.5, fontWeight: '600' },
  panelHint: { color: UI.text3, fontSize: 11, lineHeight: 15 },
  panelEmpty: { color: UI.text3, fontSize: 11.5, paddingVertical: 4 },
  panelScroll: { maxHeight: 190 },
  sessionRow: { flexDirection: 'column', alignItems: 'stretch', gap: 2, paddingVertical: 3 },
  sessionRowInner: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  sessionRowMain: { flex: 1, paddingVertical: 5, gap: 1 },
  deleteConfirm: { gap: 7, paddingTop: 7, paddingBottom: 3, borderTopWidth: 1, borderTopColor: UI.fg(0.07), marginTop: 5 },
  deleteConfirmActions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end' },
  confirmGhost: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: UI.fg(0.14) },
  confirmGhostText: { color: UI.text2, fontSize: 12, fontWeight: '600' },
  confirmDanger: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: '#E68181' + '22', borderWidth: 1, borderColor: '#E68181' + '66' },
  confirmDangerText: { color: '#E68181', fontSize: 12, fontWeight: '700' },
  sessionRowTitle: { color: UI.text, fontSize: 12.5 },
  sessionRowMeta: { color: UI.text3, fontSize: 10.5 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  noteInput: {
    flex: 1, minHeight: 36, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 11,
    borderWidth: 1, borderColor: UI.fg(0.14), color: UI.text, fontSize: 12.5,
  },
  noteAdd: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold },
  noteRowItem: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6,
    borderTopWidth: 1, borderTopColor: UI.fg(0.06),
  },
  noteText: { flex: 1, color: UI.text2, fontSize: 12, lineHeight: 17 },
  trimNote: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 6,
  },
  trimNoteText: { flex: 1, color: UI.text3, fontSize: 10.5 },
  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 18, paddingVertical: 4 },
  settingsLink: { paddingVertical: 4 },

  // ── "not ready" banner: names the one thing blocking the person ──
  blockCard: {
    marginHorizontal: 4, marginBottom: 14, padding: 14, borderRadius: 16,
    borderWidth: 1, borderColor: UI.gold + '55', backgroundColor: UI.gold + '12', gap: 8,
  },
  blockTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  blockTitle: { color: UI.text, fontSize: 13, fontWeight: '600', letterSpacing: 0.2 },
  blockBody: { color: UI.text2, fontSize: 12.5, lineHeight: 18 },
  blockButton: {
    alignSelf: 'flex-start', marginTop: 2, paddingHorizontal: 13, paddingVertical: 8,
    borderRadius: 11, backgroundColor: UI.gold,
  },
  blockButtonText: { color: UI.bg, fontSize: 12.5, fontWeight: '600' },

  // ── the other door, inside the intro ──
  otherDoor: {
    flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 16, paddingVertical: 11,
    paddingHorizontal: 13, borderRadius: 13, borderWidth: 1, borderColor: UI.fg(0.1),
    backgroundColor: UI.fg(0.035),
  },
  otherDoorText: { flex: 1, color: UI.text2, fontSize: 12.5 },
  settingsLinkText: { color: UI.text3, fontSize: 11, textDecorationLine: 'underline' },

  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 9, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 22, borderTopWidth: 1, borderTopColor: UI.fg(0.08) },
  input: { flex: 1, minHeight: 42, maxHeight: 120, paddingHorizontal: 13, paddingTop: 11, paddingBottom: 11, borderRadius: 14, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.045), color: UI.text, fontSize: 13.5, lineHeight: 19 },
  sendButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.gold },
}));
