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
  AccessibilityInfo, Animated, Easing, Image, KeyboardAvoidingView, Platform,
  ScrollView, Text, TextInput, View,
} from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import type { AiStreamEvent } from '../../services/ai/contracts/types';
import {
  aiDjAgentActivity,
  type AiDjAgentActivity,
  type AiDjAgentOutputV1,
  type AiDjAgentProposal,
  type AiDjAgentTurn,
} from '../../services/ai-dj/agent';
import { aiDjTrackIdentity, filterAiDjReviewedTracks } from '../../services/ai-dj/curate';
import { AI_DJ_POLICY_VERSION, loadAiPlatformSettings, runAiDjAgentTurn } from '../../services/ai/appRuntime';
import { customProviderConfigRepository } from '../../services/ai/providers/customProviderConfig';
import { AI_DJ_AGENT_FEATURE_ID } from '../../services/ai-dj/agent';
import { AI_DJ_SEARCH_FEATURE_ID } from '../../services/ai-dj/searchTool';
import {
  aiDjBlockMessage,
  aiDjConversationRequirements,
  checkAiDjReadiness,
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
    searchAiDjCatalog, isBlocked,
  } = useHolySic();
  const vi = prefs.language === 'vi';

  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<AiDjAgentActivity | null>(null);
  const [streamedText, setStreamedText] = useState('');
  const [error, setError] = useState('');
  const [readiness, setReadiness] = useState<AiDjReadiness | null>(null);
  /** tracks the DJ found in this conversation, by ID — the only ones a proposal may contain */
  const seen = useRef(new Map<string, Track>());
  const controller = useRef<AbortController | null>(null);
  const scroll = useRef<ScrollView>(null);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
  }, []);

  /**
   * Ask the same question the composer asks, through the same function. The chat used to skip this
   * entirely and discovered the problem only after a failed round trip.
   */
  useEffect(() => {
    if (!visible) return;
    let live = true;
    void (async () => {
      try {
        const [settings, config] = await Promise.all([
          loadAiPlatformSettings(),
          customProviderConfigRepository.load(),
        ]);
        if (!live) return;
        const requirements = aiDjConversationRequirements(AI_DJ_AGENT_FEATURE_ID, AI_DJ_SEARCH_FEATURE_ID);
        setReadiness(checkAiDjReadiness({ settings, config, policyVersion: AI_DJ_POLICY_VERSION, ...requirements }));
      } catch {
        if (live) setReadiness({ ready: false, blockedBy: 'master_off', action: 'open_settings' });
      }
    })();
    return () => { live = false; };
  }, [visible]);

  useEffect(() => {
    if (!visible) {
      controller.current?.abort();
      controller.current = null;
      setBusy(false);
      setActivity(null);
    }
  }, [visible]);

  const history = useMemo<AiDjAgentTurn[]>(
    () => entries.slice(-12).map((entry) => ({ role: entry.role, content: entry.text })),
    [entries]
  );

  const send = useCallback(async (raw?: string) => {
    const message = (raw ?? draft).trim();
    if (!message || busy) return;
    // Nothing leaves the device unless every gate is satisfied — and say which gate, not "the DJ
    // could not answer", which is what the person used to see after a wasted round trip.
    if (readiness && !readiness.ready) {
      setError(aiDjBlockMessage(readiness.blockedBy ?? 'master_off', vi));
      return;
    }
    setDraft('');
    setError('');
    setStreamedText('');
    setActivity({ kind: 'thinking' });
    setBusy(true);
    setEntries((current) => [...current, { id: nextId(), role: 'user', text: message }]);
    scrollToEnd();

    const aborter = new AbortController();
    controller.current = aborter;
    const turnHistory = history;

    try {
      const result = await runAiDjAgentTurn(
        {
          message,
          history: turnHistory,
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
              setStreamedText((text) => (text + next.text).slice(-4_000));
              return;
            }
            setActivity(next);
          },
        }
      );
      const output: AiDjAgentOutputV1 = result.value;
      setEntries((current) => [
        ...current,
        { id: nextId(), role: 'assistant', text: output.reply, ...(output.proposal ? { proposal: output.proposal } : {}) },
      ]);
    } catch (e) {
      const cancelled = (e as { code?: string })?.code === 'cancelled';
      if (!cancelled) {
        setError(vi
          ? 'DJ không trả lời được. Kiểm tra endpoint/model trong AI & Quyền riêng tư.'
          : 'The DJ could not answer. Check the endpoint/model in AI & Privacy.');
      }
    } finally {
      controller.current = null;
      setBusy(false);
      setActivity(null);
      setStreamedText('');
      scrollToEnd();
    }
  }, [busy, currentTrack, draft, history, isBlocked, queue.length, scrollToEnd, searchAiDjCatalog, vi]);

  const stop = () => {
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    setActivity(null);
  };

  /** Accept a proposal: it replaces or extends the queue, but only because you pressed this. */
  const acceptProposal = async (proposal: AiDjAgentProposal, mode: 'play' | 'queue') => {
    const safe = filterAiDjReviewedTracks(proposal.tracks, {
      confirmedExclusions: [], explicitMode: 'default', isBlocked,
      avoidRecentlyPlayed: false,
    });
    if (!safe.length) {
      setError(vi ? 'Không còn bài hợp lệ trong đề xuất này.' : 'No eligible tracks remain in this proposal.');
      return;
    }
    if (mode === 'play') {
      await playTrack(safe[0], safe);
      setIsPlayerOpen(true);
      onClose();
      return;
    }
    const existing = new Set(queue.map(aiDjTrackIdentity));
    const append = safe.filter((track) => !existing.has(aiDjTrackIdentity(track)));
    if (append.length) queueTracks(append);
    setEntries((current) => [
      ...current,
      {
        id: nextId(),
        role: 'assistant',
        text: vi ? `Đã thêm ${append.length} bài vào hàng chờ.` : `Added ${append.length} tracks to the queue.`,
      },
    ]);
    scrollToEnd();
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
        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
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
                  <Tap key={suggestion} onPress={() => { if (readiness?.ready) void send(suggestion); }} style={styles.suggestion} accessibilityRole="button">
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
                    <View style={styles.proposalActions}>
                      <Tap onPress={() => void acceptProposal(entry.proposal!, 'play')} style={styles.primaryButton} accessibilityRole="button">
                        <Ionicons name="play" size={13} color={UI.bg} />
                        <Text style={styles.primaryText}>{vi ? 'Phát' : 'Play'}</Text>
                      </Tap>
                      <Tap onPress={() => void acceptProposal(entry.proposal!, 'queue')} style={styles.secondaryButton} accessibilityRole="button">
                        <Text style={styles.secondaryText}>{vi ? 'Thêm vào hàng chờ' : 'Add to queue'}</Text>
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

          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Tap onPress={onOpenSettings} style={styles.settingsLink} accessibilityRole="button">
            <Text style={styles.settingsLinkText}>{vi ? 'Cài đặt AI & Quyền riêng tư' : 'AI & Privacy settings'}</Text>
          </Tap>
        </ScrollView>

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
  proposalActions: { flexDirection: 'row', gap: 8, paddingTop: 3 },
  primaryButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, backgroundColor: UI.gold },
  primaryText: { color: UI.bg, fontSize: 12, fontWeight: '800' },
  secondaryButton: { paddingHorizontal: 13, paddingVertical: 9, borderRadius: 11, borderWidth: 1, borderColor: UI.fg(0.14), backgroundColor: UI.fg(0.04) },
  secondaryText: { color: UI.text, fontSize: 12, fontWeight: '700' },

  error: { color: '#E68181', fontSize: 12, lineHeight: 17 },
  settingsLink: { alignSelf: 'center', paddingVertical: 4 },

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
