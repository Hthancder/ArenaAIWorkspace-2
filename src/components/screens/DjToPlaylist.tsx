// Inline in Chat: opening, choosing and filtering are strictly local. No nested
// modal, request, autoplay, or playlist write until the labelled final action.
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Playlist } from '../../types/music';
import { useHolySic } from '../../context/HolySicContext';
import type { AiDjAgentProposal } from '../../services/ai-dj/agent';
import { appendRows, ownedDestination, sameDestination, type AppendCommit, type AppendProof } from '../../services/ai-dj/playlistAppend';
import { commitDjPlaylist } from '../../services/ai-dj/playlistAppendStore';
import { foldDeviceText } from '../../services/search/deviceSearch';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { DjMixSelection, exactDuration } from './AiDjMixCard';

interface Props {
  vi: boolean;
  proposal: AiDjAgentProposal;
  playlists: readonly Playlist[];
  hint?: string;
  disabled: boolean;
  settled?: boolean;
  commit: AppendCommit;
}

export function DjToPlaylist(props: Props) {
  // A revision must retire the exact previous review, even when the app keeps
  // its proposalId. Reopening the same card preserves a local undo proof.
  const [source, setSource] = useState({ proposal: props.proposal, revision: 0 });
  if (source.proposal !== props.proposal) {
    setSource({ proposal: props.proposal, revision: source.revision + 1 });
    return null;
  }
  return <DestinationReview key={source.revision} {...props}/>;
}

function DestinationReview({ vi, proposal, playlists, hint, disabled, settled, commit }: Props) {
  const { syncPlaylists } = useHolySic();
  const tr = (v: string, e: string) => vi ? v : e;
  const songs = (n: number) => n + tr(' bài', n === 1 ? ' song' : ' songs');
  const targetName = hint?.trim() ?? '';
  const [open, setOpen] = useState(!!targetName);
  const [chosen, choose] = useState<Playlist | undefined>(() => {
    if (!targetName) return;
    // Search is accent-insensitive; a hint is not. “Mưa” and “Mua” may
    // describe different destinations, so a near-match must be picked.
    const name = (s: string) => s.trim().normalize('NFC').toLowerCase();
    const exact = playlists.filter(p => name(p.name) === name(targetName));
    return exact.length === 1 && ownedDestination(exact[0]) ? exact[0] : undefined;
  });
  const [query, setQuery] = useState(targetName);
  const [limit, setLimit] = useState(5);
  const [excluded, setExcluded] = useState<readonly number[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [pending, setPending] = useState(false);
  const [undo, setUndo] = useState<AppendProof>();
  const [message, setMessage] = useState('');
  const [unknown, setUnknown] = useState(false);
  const claimed = useRef(false), mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const blocked = disabled || pending || unknown;
  const tracks = proposal.tracks;
  const rows = useMemo(() => chosen ? appendRows(chosen, tracks) : [], [chosen, tracks]);
  const available = rows.flatMap((v, i) => v === 'new' ? [i] : []);
  const indices = available.filter(i => !excluded.includes(i));
  const duplicates = rows.filter(x => x === 'present' || x === 'repeat').length;
  const conflicts = rows.filter(x => x === 'conflict').length;
  const live = (p: Playlist) => sameDestination(playlists.find(x => x.id === p.id), p);
  const stale = chosen && !pending && !live(chosen);
  const setSelecting = React.useContext(DjMixSelection);
  const selecting = !!(chosen && !stale && open && showAll && !undo && !unknown && !settled);
  useLayoutEffect(() => {
    if (!selecting || !setSelecting) return;
    setSelecting(true);
    return () => setSelecting(false);
  }, [selecting, setSelecting]);
  const status = (label: string) => <Text testID="dj-existing-status" accessibilityLiveRegion="polite" style={s.hint}>{label}</Text>;
  const button = (id: string, label: string, onPress: () => void, locked = false, primary = false) =>
    <Tap testID={'dj-existing-' + id} accessibilityRole="button" accessibilityLabel={label}
      disabled={locked} accessibilityState={{ disabled: locked }} onPress={onPress}
      style={[s.button, primary && s.primary, locked && { opacity: .55 }]}>
      <Text style={[s.action, primary && { color: UI.bg }]}>{label}</Text>
    </Tap>;

  const submit = async (revert = false) => {
    if (claimed.current || blocked || (revert ? !undo || !live(undo.after) : !chosen || stale || !indices.length)) return;
    const intent = revert ? { kind: 'undo' as const, proof: undo! }
      : { kind: 'add' as const, destination: chosen!, proposal, indices };
    claimed.current = true;
    setPending(true);
    setMessage('');
    let evidence: Awaited<ReturnType<typeof commitDjPlaylist>> | undefined;
    try {
      const result = await commit(revert ? undo!.count : indices.length, revert, async guard => {
        evidence = await commitDjPlaylist(intent, async () => {
          const authorized = await guard();
          return () => mounted.current && authorized();
        });
        return evidence.status;
      });
      if (!mounted.current) return;
      if (result === 'applied' && evidence?.status === 'applied') {
        setUndo(evidence.proof);
        choose(undefined);
        setOpen(false);
      } else if (result === 'not_applied' && (!evidence || evidence.status === 'not_applied')) {
        if (evidence?.problem === 'destination') {
          await syncPlaylists();
          if (!mounted.current) return;
          choose(undefined);
          setUndo(undefined);
          setMessage(tr('Playlist đã đổi. Chưa sửa gì, hãy chọn lại.', 'Playlist changed. Nothing edited. Choose again.'));
        } else if (evidence?.problem === 'storage') {
          setMessage(tr('Chưa lưu được. Kiểm tra dung lượng rồi thử lại.', 'Not saved. Check free space and try again.'));
        } else setMessage(tr('Bản mix, nguồn hoặc quyền đã đổi. Chưa sửa playlist.',
          'Mix, sources or access changed. No playlist changes.'));
      } else setUnknown(true);
    } catch {
      if (mounted.current) setUnknown(true);
    } finally {
      claimed.current = false;
      if (mounted.current) setPending(false);
    }
  };

  if (unknown) return status(tr('Chưa xác nhận. Mở Thư viện để kiểm tra, không thêm lại.',
    'Unconfirmed. Check your Library instead of adding again.'));
  if (undo) return <View style={s.review}>
    <View style={s.row}>
      <Ionicons name="checkmark-circle-outline" color={UI.gold} size={18}/>
      <View style={s.flex}>{status(tr('Trong “', 'In “') + undo.after.name + '”')}</View>
      {(live(undo.after) || pending) && button('undo', pending ? tr('Đang hoàn tác…', 'Undoing…') :
        tr('Hoàn tác', 'Undo'), () => void submit(true), blocked)}
    </View>
    {!!message && <Text style={s.hint}>{message}</Text>}
    {!pending && !live(undo.after) && <Text style={s.hint}>{tr('Playlist đã đổi, không thể hoàn tác an toàn.', 'Playlist changed. Undo is no longer safe.')}</Text>}
  </View>;
  // Remounts do not carry the transient Undo proof. The host's durable
  // receipt is authoritative: don't offer a new write for a settled action.
  if (settled && !pending) return null;
  if (!open) return <View>
    {!!message && status(message)}
    <Tap testID="dj-existing-open" accessibilityRole="button" disabled={blocked} accessibilityState={{ disabled: blocked }}
      accessibilityLabel={tr('Thêm vào playlist…', 'Add to playlist…')} style={s.row} onPress={() => {
        setOpen(true); setMessage('');
      }}>
      <Ionicons name="add-circle-outline" color={UI.gold} size={17}/>
      <Text style={s.action}>{tr('Thêm vào playlist…', 'Add to playlist…')}</Text>
    </Tap>
  </View>;

  const filter = foldDeviceText(query);
  const choices = chosen ? [] : playlists.filter(ownedDestination);
  const matches = filter ? choices.filter(p => foldDeviceText([p.name, p.creator].filter(Boolean).join(' ')).includes(filter)) : choices;
  const summary = (p: Playlist) => {
    const sameName = playlists.filter(x => x.name === p.name && !x.isSystem && !x.chartSource);
    const index = sameName.findIndex(x => x.id === p.id && x.createdAt === p.createdAt);
    const number = sameName.length > 1 && index >= 0 ? '#' + (index + 1) : '';
    return [number, p.creator, songs(p.tracks.length), p.tracks[0]?.title].filter(Boolean).join(' · ');
  };
  const change = () => {
    // If the listener explicitly narrowed the set, a song previously
    // unavailable in this playlist must not be silently selected in another.
    if (chosen && excluded.length) setExcluded(rows.flatMap((_, i) => indices.includes(i) ? [] : [i]));
    choose(undefined);
    setQuery('');
    setLimit(5);
    setMessage('');
  };
  return <View testID="dj-existing-review" style={s.review}>
    <View style={s.row}>
      <View style={s.flex}>
        <Text accessibilityRole="header" style={s.heading}>{chosen ? tr('Thêm vào “', 'Add to “') + chosen.name + '”' :
          tr('Thêm vào playlist', 'Add to playlist')}</Text>
        {!!chosen && <Text style={s.hint} numberOfLines={2}>{summary(chosen)}</Text>}
      </View>
      <Tap testID="dj-existing-close" accessibilityRole="button" disabled={pending}
        accessibilityLabel={tr('Đóng lựa chọn playlist', 'Close playlist selection')}
        style={s.close} onPress={() => { setOpen(false); setMessage(''); }}>
        <Ionicons name="close" size={20} color={UI.text2}/>
      </Tap>
    </View>
    {!chosen ? <>
      {!choices.length ? <Text style={s.hint}>{tr('Chưa có playlist có thể sửa. Bạn vẫn có thể lưu bản mix thành playlist mới.',
        'No editable playlist yet. You can still save this mix as a new playlist.')}</Text> : <>
        {(choices.length > 5 || !!targetName) && <TextInput testID="dj-existing-search" value={query} editable={!blocked}
          onChangeText={v => { setQuery(v); setLimit(5); }} placeholderTextColor={UI.text2} style={s.search}
          accessibilityLabel={tr('Tìm playlist của bạn', 'Find your playlist')} placeholder={tr('Tên playlist hoặc người tạo', 'Name or creator')}
          returnKeyType="search" autoCorrect={false}/>}
        {!matches.length && <Text style={s.hint}>{tr('Không tìm thấy playlist có thể sửa.', 'No matching editable playlist.')}</Text>}
        {matches.slice(0, limit).map((p, i) => {
          const details = summary(p);
          return <Tap key={p.id} testID={'dj-existing-target-' + p.id} accessibilityRole="button"
            accessibilityLabel={(i + 1) + '. ' + p.name + ' · ' + details} disabled={blocked} style={[s.row, s.rule]}
            onPress={() => { choose(p); setMessage(''); }}>
            <Ionicons name="musical-notes-outline" color={UI.text2} size={17}/>
            <View style={s.flex}><Text style={s.name}>{p.name}</Text><Text style={s.hint} numberOfLines={2}>{details}</Text></View>
            <Ionicons name="chevron-forward" size={15} color={UI.text2}/>
          </Tap>;
        })}
        {matches.length > limit && button('more', tr('Xem thêm', 'Show more'), () => setLimit(n => n + 8), blocked)}
        {!!query && button('clear', tr('Xem mọi playlist', 'Show all playlists'), change, blocked)}
      </>}
    </> : <>
      <View style={s.tools}>
        {!stale && button('expand', showAll ? tr('Thu gọn', 'Collapse') :
          tr('Chọn bài để thêm', 'Choose tracks to add'), () => setShowAll(v => !v), blocked)}
        {button('change', tr('Đổi playlist', 'Change playlist'), change, blocked)}
      </View>
      {stale ? status(tr('Playlist đã đổi. Hãy chọn lại trước khi thêm.', 'Playlist changed. Choose again before adding.')) : <>
        {(duplicates > 0 || conflicts > 0 || showAll) && <Text style={s.hint} accessibilityLiveRegion="polite">
          {available.length === 0 && !conflicts ? tr('Playlist đã có đủ các bài.', 'All songs already in this playlist.') :
            [songs(indices.length) + tr(' sẽ thêm cuối', ' to append'), duplicates ? duplicates + tr(' trùng', ' duplicates') : '',
              conflicts ? conflicts + tr(' khác phiên bản', ' conflicts') : ''].filter(Boolean).join(' · ')}
        </Text>}
        {showAll && tracks.map((track, i) => {
          const kind = rows[i], enabled = kind === 'new', checked = enabled && !excluded.includes(i), locked = blocked || !enabled;
          const title = (i + 1) + '. ' + track.title;
          const reason = kind === 'present' ? tr('Đã có', 'Already in playlist') : kind === 'repeat' ?
            tr('Đã có trong mix', 'Repeated in mix') : kind === 'conflict' ? tr('Trùng mã, khác phiên bản', 'Version conflict') : '';
          const detail = [reason, track.artist, track.album, exactDuration(track)].filter(Boolean).join(' · ');
          const select = () => {
            if (locked || claimed.current) return;
            setExcluded(prev => prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i]);
            setMessage('');
          };
          const id = 'dj-existing-row-' + i, label = title + ' · ' + detail;
          const body = <>
            <Ionicons name={checked ? 'checkbox' : enabled ? 'square-outline' : 'remove-outline'}
              color={checked ? UI.gold : UI.text2} size={18}/>
            <View style={s.flex}><Text style={[s.name, !enabled && { color: UI.text2 }]}>{title}</Text>
              <Text style={s.hint}>{detail}</Text></View>
          </>;
          // Preserve Space and Enter on web; RN Web's checkbox Pressable handles only Enter.
          return Platform.OS === 'web' ?
            <button key={i} type="button" role="checkbox" data-testid={id} aria-label={label} aria-checked={checked}
              disabled={locked} onClick={select} style={{display:'flex',width:'100%',border:0,padding:0,
                background:'transparent',textAlign:'left',cursor:locked?'default':'pointer'}}>
              <View style={[s.row, s.rule, s.flex]}>{body}</View>
            </button> :
            <Tap key={i} testID={id} accessibilityRole="checkbox" accessibilityLabel={label}
              accessibilityState={{checked, disabled:locked}} disabled={locked} style={[s.row, s.rule]} onPress={select}>{body}</Tap>;
        })}
        {showAll && available.length > 1 && button('all', indices.length === available.length ?
            tr('Bỏ chọn', 'Clear selection') : tr('Chọn tất cả', 'Select all'), () => {
              setExcluded(indices.length === available.length ? available : []); setMessage('');
            }, blocked)}
        {available.length > 0 && button('apply', pending ? tr('Đang thêm…', 'Adding…') :
          tr('Thêm ', 'Add ') + songs(indices.length), () => void submit(), blocked || !indices.length, true)}
      </>}
    </>}
    {!!message && !stale && status(message)}
  </View>;
}

const s = themedSheet(() => ({
  review: { gap: 5, borderTopWidth: 1, borderColor: UI.fg(.12), paddingVertical: 5, minWidth: 0 },
  heading: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: UI.text },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 9 },
  rule: { borderTopColor: UI.fg(.1), borderTopWidth: 1, paddingVertical: 7 },
  search: { fontSize: 16, color: UI.text, padding: 10, backgroundColor: UI.fg(.06), borderRadius: 10, minHeight: 44 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  button: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 8, maxWidth: '100%' },
  primary: { backgroundColor: UI.gold, borderRadius: 15, paddingVertical: 8 },
  action: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: UI.gold, flexShrink: 1 },
  hint: { fontSize: 13, lineHeight: 18, color: UI.text2 },
  name: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: UI.text },
}));
