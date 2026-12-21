// Edit a playlist: name, description, cover (Photos / a song's artwork / automatic), and the
// song order (hold ≡ and drag, or one-tap sorts) — everything is a draft until "Lưu".

import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { isLocalTrack, LocalLibrary } from '../../services/local/localLibrary';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Playlist, Track } from '../../types/music';
import {PlaylistJacket} from './PlaylistJacket';
import {useListeningAvailability} from './ListeningSet';
import {recordingHints} from '../../services/library/recordingHints';
import {editionKey} from '../../services/playback/recordingIdentity';
import { ArtworkImage } from '../ArtworkImage';
import { Tap } from '../ui/Tap';
import { TouchGuardOverlay } from '../ui/TouchGuard';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import { ToastHere } from '../overlay/ToastPill';

// ---------- open/close store ----------

let target: { id: string; focus?: 'cover' | 'order' } | null = null;
const subs = new Set<() => void>();
export function openPlaylistEditor(id: string | null, focus?: 'cover' | 'order') {
  target = id ? { id, focus } : null;
  subs.forEach((f) => f());
}
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};
export const usePlaylistEditorTarget = () =>
  useSyncExternalStore(
    subscribe,
    () => target,
    () => target
  );

// ---------- the sheet ----------

const ACTION_LINE = 21;
const TITLE_LINE = 19;
const ARTIST_LINE = 16;
const editParts=['info','songs'] as const;
type EditPart=typeof editParts[number];
type CoverDraft = { ref: string | null; shown: string; from: string } | undefined; // undefined = unchanged

export const PlaylistEditor: React.FC = () => {
  const tg = usePlaylistEditorTarget();
  const { playlists } = useHolySic();
  const pl = tg ? playlists.find((p) => p.id === tg.id) : undefined;
  // Keep exactly the row shown when this edit began, including if another tab deletes it.
  // Reading live props as a baseline would let an old form overwrite newer manual changes.
  const serial=useRef(0);
  const opening=useRef<{target:typeof tg;base:Playlist;key:number}|undefined>(undefined);
  const cancel=useRef<()=>void>(()=>{});
  if(!tg){opening.current=undefined;return null;}
  if(opening.current?.target!==tg){
    if(!pl)return null;
    opening.current={target:tg,base:pl,key:++serial.current};
  }
  const session=opening.current;
  if(!session)return null;
  return <Modal supportedOrientations={ANY_ORIENTATION} visible transparent animationType="slide" onRequestClose={()=>cancel.current()}>
    <EditorBody key={session.key} pl={session.base} active={()=>target===tg} cancel={cancel} focus={tg.focus}/>
    <ToastHere visible/>
  </Modal>;
};

const EditorBody: React.FC<{ pl: Playlist; focus?: 'cover' | 'order';active:()=>boolean;cancel:React.RefObject<()=>void> }> = ({ pl, focus, active, cancel }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { palette, prefs, showToast, updatePlaylist, downloads, haptic } = useHolySic();
  const vi = prefs.language === 'vi';
  const { width, height, fontScale } = useWindowDimensions();
  // Browser text zoom isn't reflected in fontScale. Measure a visible action, not the viewport alone.
  const [webScale, setWebScale] = useState(1);
  const scale = Platform.OS === 'web' ? webScale : fontScale;
  const short=height<465;
  const wide=short&&width-insets.left-insets.right>=520&&scale<=1.22;
  const [part,setPart]=useState<EditPart>(focus==='order'?'songs':'info');
  const partButtons=useRef<Partial<Record<EditPart,View>>>({});
  const scrollPlace=useRef<Record<EditPart,number>>({info:0,songs:0});
  const rowHeight = Math.max(58, Math.ceil((TITLE_LINE + ARTIST_LINE) * scale) + 14);

  const [name, setName] = useState(pl.name);
  const [desc, setDesc] = useState(pl.description || '');
  const [creator, setCreator] = useState(pl.creator || '');
  const [cover, setCover] = useState<CoverDraft>(undefined);
  const [songs, setSongs] = useState<Track[]>(pl.tracks);
  const [showArtPicker, setShowArtPicker] = useState(focus === 'cover');
  const [showSort, setShowSort] = useState(false);
  const sortButton = useRef<View>(null);
  const [saving, setSaving] = useState(false);
  const savingNow=useRef(false);const [problem,setProblem]=useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const cancelButton = useRef<View>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const descriptionInput = useRef<TextInput>(null);
  const creatorInput = useRef<TextInput>(null);
  const undoButton = useRef<View>(null);
  // Reserve the sheet gutters and room for all three labels plus their 44 pt targets.
  const splitHeader = width - 38 < (confirmDiscard ? 242 : vi ? 184 : 213) * scale;
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  const orderChanged = useMemo(() =>
    songs.length !== pl.tracks.length || songs.some((t, i) => t.id !== pl.tracks[i]?.id),
    [songs, pl.tracks]
  );
  const dirty =
    name.trim() !== pl.name ||
    desc.trim() !== (pl.description || '') ||
    creator.trim() !== (pl.creator || '') ||
    cover !== undefined ||
    orderChanged;

  const nameMissing = !name.trim();
  const allowed=useListeningAvailability();
  const offline=useCallback((t:Track)=>allowed(t,false),[allowed]);
  const offlineCount=useMemo(()=>songs.filter(offline).length,[songs,offline]);

  // distinct song covers to choose from
  const songArts = useMemo(() => {
    const seen = new Set<string>();
    const out: { uri: string; title: string }[] = [];
    for (const t of pl.tracks) {
      if (!t.artworkUrl || seen.has(t.artworkUrl)) continue;
      seen.add(t.artworkUrl);
      out.push({ uri: t.artworkUrl, title: t.title });
      if (out.length >= 30) break;
    }
    return out;
  }, [pl.tracks]);

  // Draft fields are owned by the editor, not either page. Restore each
  // page's scroll position without mounting the long song list to edit a name.
  useLayoutEffect(() => {
    const frame=requestAnimationFrame(()=>scrollRef.current?.scrollTo({y:scrollPlace.current[part],animated:false}));
    return ()=>cancelAnimationFrame(frame);
  }, [part]);
  const enterPart=(next:EditPart,focusTab:boolean)=>{
    if(savingNow.current||dragging||next===part)return;
    setShowSort(false);setConfirmDiscard(false);setPart(next);
    if(focusTab&&Platform.OS==='web')requestAnimationFrame(()=>partButtons.current[next]?.focus());
  };

  // Keep the draft and all actions reachable on a short viewport, even after a failed save.
  useEffect(() => {
    if (problem) scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [problem]);
  useEffect(() => setConfirmDiscard(false), [name, desc, creator, cover, songs]);
  useEffect(() => {
    if (Platform.OS === 'web' && confirmDiscard) cancelButton.current?.focus();
  }, [confirmDiscard]);

  const close = () => openPlaylistEditor(null);
  const requestClose = () => {
    if (savingNow.current || !active() || dragging) return;
    if (!dirty) return close();
    // A second Escape/backdrop tap backs out of the question; only an explicit choice discards.
    if (Platform.OS === 'web') {
      if (!confirmDiscard) {
        returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      } else if (returnFocus.current?.isConnected) {
        returnFocus.current.focus();
      }
    }
    setConfirmDiscard((asking) => !asking);
  };
  cancel.current=()=>{
    if(showSort&&!savingNow.current&&!dragging){
      setShowSort(false);
      if(Platform.OS==='web')requestAnimationFrame(()=>sortButton.current?.focus());
      return;
    }
    requestClose();
  };
  const pickPhoto = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      const uri = res.canceled ? undefined : res.assets?.[0]?.uri;
      if (uri && active() && !savingNow.current) setCover({ ref: uri, shown: uri, from: vi ? 'Ảnh' : 'Photos' });
    } catch {
      showToast(vi ? 'Không mở được thư viện ảnh' : 'Couldn’t open Photos');
    }
  };

  const save = async () => {
    if (savingNow.current || !active() || dragging || nameMissing) return;
    if(!dirty)return close();
    savingNow.current=true;setSaving(true);setConfirmDiscard(false);setProblem('');
    let staged:string|undefined,committed=false;
    try{
      let ref:string|null|undefined;
      if(cover){
        if(cover.ref===null||/^https?:/i.test(cover.ref))ref=cover.ref;
        else{
          staged=await LocalLibrary.keepImage(cover.ref,pl.id+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
          if(!staged){setProblem(vi?'Không lưu được ảnh bìa. Các thay đổi vẫn ở đây.':'Cover could not be saved. Your edits are still here.');return;}
          ref=staged;
        }
      }
      if(!active())return;
      const value=name.trim()||pl.name;
      const ok=await updatePlaylist(pl.id,{
        ...(value!==pl.name?{name:value}:{}),
        ...(desc.trim()!==(pl.description||'')?{description:desc.trim()}:{}),
        ...(creator.trim()!==(pl.creator||'')?{creator:creator.trim()||null}:{}),
        ...(ref!==undefined?{coverUrl:ref}:{}),...(orderChanged?{tracks:songs}:{})
      },pl);
      if(!ok)throw Error('not_saved');
      committed=true;
      if(active()){haptic('light');showToast(vi?'Đã lưu playlist':'Playlist saved');close();}
    }catch{
      if(active())setProblem(vi?'Chưa lưu được playlist. Playlist có thể đã thay đổi ở nơi khác. Bản sửa của bạn vẫn ở đây.':'Playlist not saved. It may have changed elsewhere. Your edits are still here.');
    }finally{
      // Discard only our uncommitted staging file, never the existing durable cover.
      if(!committed&&staged&&staged!==pl.coverUrl)LocalLibrary.forgetImage(staged);
      savingNow.current=false;if(active())setSaving(false);
    }
  };

  const sortBy = (kind: 'title' | 'artist' | 'reverse' | 'offline') => {
    if (savingNow.current || dragging) return;
    setShowSort(false);
    if (Platform.OS === 'web') sortButton.current?.focus();
    haptic('selection');
    setSongs((cur) => {
      const list = [...cur];
      if (kind === 'title') return list.sort((a, b) => a.title.localeCompare(b.title));
      if (kind === 'artist')
        return list.sort(
          (a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title)
        );
      if (kind === 'offline') {
        const off = (t: Track) => offline(t)?0:1;
        return list.sort((a, b) => off(a) - off(b));
      }
      return list.reverse();
    });
  };

  const move = useCallback((from: number, to: number) => {
    if (from === to) return;
    setSongs((cur) => {
      const list = [...cur];
      const [t] = list.splice(from, 1);
      list.splice(to, 0, t);
      return list;
    });
  }, []);
  const remove = useCallback((i: number) => {
    setShowSort(false);
    setSongs((cur) => cur.filter((_, k) => k !== i));
  }, []);
  const pick = useCallback(() => haptic('medium'), [haptic]);

  const artLabel = vi ? 'Ảnh của một bài' : 'A song’s cover';
  const autoLabel = vi ? 'Tự động' : 'Automatic';
  const photoLabel = vi ? 'Chọn từ Ảnh' : 'From Photos';
  const sortLabel = vi ? 'Sắp xếp' : 'Sort';
  const undoLabel = vi ? 'Hoàn tác' : 'Undo';
  const heading = confirmDiscard ? (
    <Tap feedback="opacity" accessibilityRole="button" style={s.discard}
      onPress={() => { if (!savingNow.current && active() && !dragging) close(); }}
      disabled={saving || dragging}>
      <Text style={[s.topTitle, { color: c.danger }]}>{vi ? 'Bỏ thay đổi?' : 'Discard?'}</Text>
    </Tap>
  ) : (
    <Text accessibilityRole="header" style={s.topTitle}>{vi ? 'Sửa playlist' : 'Edit playlist'}</Text>
  );

  const artDraft=({square=false}:{square?:boolean}={})=>
    <PlaylistJacket pl={{...pl,tracks:songs,name}} downloads={downloads} style={square?s.orderCover:s.cover}
      override={cover===undefined?undefined:cover.ref===null?null:cover.shown}/>;

  return (
    <View style={s.root}>
      <Pressable accessible={false} focusable={false} style={s.scrim} onPress={requestClose} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={s.wrap}
        pointerEvents="box-none"
      >
        <View testID="playlist-editor-sheet" style={[s.sheet,short&&s.shortSheet,
          {paddingBottom:Math.max(insets.bottom,short?6:12),paddingLeft:Math.max(18,insets.left+6),
            paddingRight:Math.max(18,insets.right+6)}]}>
          {!short&&<View style={s.handle} />}
          <View style={s.topBar}>
            <Tap ref={cancelButton} feedback="opacity" accessibilityRole="button"
              disabled={saving || dragging} onPress={requestClose} style={[s.action, { flexShrink: 1 }]}>
              <Text style={s.topBtn}>
                {confirmDiscard ? (vi ? 'Sửa tiếp' : 'Keep editing') : vi ? 'Huỷ' : 'Cancel'}
              </Text>
            </Tap>
            {!splitHeader && heading}
            <Tap
              feedback="opacity"
              accessibilityRole="button"
              onPress={save}
              disabled={saving || dragging || nameMissing}
              style={[s.action, { alignItems: 'flex-end' }]}
              accessibilityLabel={vi ? 'Lưu playlist' : 'Save playlist'}
            >
              {saving ? (
                <ActivityIndicator color={palette.accent} />
              ) : (
                <Text style={[s.topBtn, s.saveBtn, { color: dirty && !nameMissing ? palette.accent : c.text3 }]}
                  onLayout={Platform.OS === 'web' ? (e) => {
                    const h = e.nativeEvent.layout.height;
                    if (h > 0) setWebScale(h / ACTION_LINE);
                  } : undefined}>
                  {vi ? 'Lưu' : 'Save'}
                </Text>
              )}
            </Tap>
          </View>
          {splitHeader && <View style={{ paddingVertical: 5 }}>{heading}</View>}
          <View style={s.editTabs} accessibilityRole="tablist"
            accessibilityLabel={vi?'Nội dung sửa playlist':'Playlist editing sections'}>
            {editParts.map((target,i)=>{
              const selected=target===part;
              const label=target==='info'?(vi?'Thông tin & ảnh':'Details & cover'):
                (vi?'Bài hát':'Songs')+' · '+songs.length;
              return <Tap key={target} testID={'playlist-editor-tab-'+target}
                ref={node=>{if(node)partButtons.current[target]=node;else delete partButtons.current[target];}}
                disabled={saving||dragging} focusable={Platform.OS!=='web'||selected}
                accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected}} aria-selected={selected}
                feedback="opacity" onPress={()=>enterPart(target,false)}
                {...(Platform.OS==='web'?{onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>{
                  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
                  e.preventDefault();
                  enterPart(editParts[e.key==='Home'?0:e.key==='End'?1:1-i],true);
                }}:{})}
                style={[s.editTab,selected&&{borderBottomColor:palette.accent}]}>
                <Ionicons name={target==='info'?'image-outline':'list-outline'} size={17} color={selected?palette.accent:c.text2}/>
                <Text style={[s.editLabel,selected&&{color:palette.accent}]}>{label}</Text>
              </Tap>;
            })}
          </View>
          {nameMissing&&part==='songs'&&<Text testID="playlist-editor-name-needed" style={s.problem}>
            {vi?'Thêm tên ở phần Thông tin & ảnh để lưu.':'Enter a name in Details & cover to save.'}
          </Text>}

          <ScrollView key={part} testID={'playlist-editor-body-'+part} pointerEvents={saving?'none':'auto'}
            ref={scrollRef}
            onScroll={e=>{scrollPlace.current[part]=Math.max(0,e.nativeEvent.contentOffset.y);}}
            scrollEventThrottle={32}
            scrollEnabled={!dragging}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
            contentContainerStyle={{ paddingBottom: 18 }}
            showsVerticalScrollIndicator={false}
          >
            {!!problem && (
              <Text testID="playlist-editor-error" accessibilityRole="alert"
                accessibilityLiveRegion="polite" style={s.problem}>{problem}</Text>
            )}
            {part==='info'?<View style={wide&&s.infoWide} testID="playlist-editor-info">
            <View style={wide&&s.infoArtwork}>
            <View style={[s.coverRow,wide&&s.coverRowWide]}>
              <View style={s.coverFrame}>
                {artDraft()}
                {cover?.from && cover.from !== 'song' ? (
                  <View style={[s.coverTag, { backgroundColor: palette.accent }]}>
                    <Text style={[s.coverTagText, { color: palette.onAccent }]}>
                      {cover.ref === null ? (vi ? 'Tự động' : 'Auto') : cover.from}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
                <Tap accessibilityLabel={photoLabel} accessibilityRole="button" disabled={saving}
                  onPress={pickPhoto} style={s.coverBtn}>
                  <Ionicons name="images-outline" size={17} color={c.icon} />
                  <Text style={s.coverBtnText}>{photoLabel}</Text>
                </Tap>
                {songArts.length > 0 && (
                  <Tap
                    accessibilityRole="button"
                    disabled={saving}
                    accessibilityLabel={artLabel}
                    aria-expanded={showArtPicker}
                    accessibilityState={{ expanded: showArtPicker }}
                    onPress={() => setShowArtPicker((v) => !v)}
                    style={[s.coverBtn, showArtPicker && { borderColor: palette.accent }]}
                  >
                    <Ionicons name="disc-outline" size={17} color={c.icon} />
                    <Text style={s.coverBtnText}>{artLabel}</Text>
                  </Tap>
                )}
                {(pl.coverUrl && cover?.ref !== null) || (cover && cover.ref !== null) ? (
                  <Tap
                    accessibilityRole="button"
                    disabled={saving}
                    accessibilityLabel={autoLabel}
                    onPress={() =>
                      setCover({ ref: null, shown: songs[0]?.artworkUrl || '', from: 'auto' })
                    }
                    style={s.coverBtn}
                  >
                    <Ionicons name="sparkles-outline" size={17} color={c.icon} />
                    <Text style={s.coverBtnText}>{autoLabel}</Text>
                  </Tap>
                ) : null}
              </View>
            </View>
            {showArtPicker && songArts.length > 0 && (
              <ScrollView
                horizontal
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.artStrip}
                style={!wide&&{marginHorizontal:-18}}
              >
                {songArts.map((a) => {
                  const on = (cover ? cover.ref : pl.coverUrl) === a.uri;
                  return (
                    <Tap
                      key={a.uri}
                      disabled={saving}
                      onPress={() => setCover({ ref: a.uri, shown: a.uri, from: 'song' })}
                      style={[s.artPick, on && { borderColor: palette.accent }]}
                      accessibilityRole="button"
                      aria-selected={on}
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={a.title}
                    >
                      <ArtworkImage source={{ uri: a.uri }} style={s.artPickImg} />
                      {on && (
                        <View style={[s.artCheck, { backgroundColor: palette.accent }]}>
                          <Ionicons name="checkmark" size={12} color={palette.onAccent} />
                        </View>
                      )}
                    </Tap>
                  );
                })}
              </ScrollView>
            )}

            </View>
            <View style={wide&&s.infoFields}>
            <Text style={s.label}>{vi ? 'Tên playlist' : 'Name'}</Text>
            <TextInput
              value={name}
              editable={!saving} onChangeText={setName}
              returnKeyType="next"
              onSubmitEditing={() => descriptionInput.current?.focus()}
              placeholder={vi ? 'Nhập tên playlist' : 'Enter a playlist name'}
              placeholderTextColor={c.text3}
              maxLength={80}
              style={s.input}
              accessibilityLabel={vi ? 'Tên playlist' : 'Playlist name'}
            />
            {nameMissing && (
              <Text accessibilityLiveRegion="polite" style={s.problem}>
                {vi ? 'Cần có tên để lưu playlist.' : 'Enter a name to save.'}
              </Text>
            )}
            <Text style={s.label}>{vi ? 'Mô tả' : 'Description'}</Text>
            <TextInput
              ref={descriptionInput}
              value={desc}
              editable={!saving} onChangeText={setDesc}
              placeholder={vi ? 'Thêm mô tả ngắn…' : 'Add a short description…'}
              placeholderTextColor={c.text3}
              maxLength={200}
              multiline
              style={[s.input, { minHeight: Math.max(72, 39 * scale + 18), textAlignVertical: 'top' }]}
              accessibilityLabel={vi ? 'Mô tả' : 'Description'}
            />
            <Text style={s.label}>{vi ? 'Người tạo' : 'Creator'}</Text>
            <View style={s.creatorWrap}>
              <TextInput
                ref={creatorInput}
                value={creator}
                editable={!saving} onChangeText={setCreator}
                placeholder={vi ? 'Tên người tạo playlist…' : 'Who made this playlist…'}
                placeholderTextColor={c.text3}
                maxLength={60}
                autoCapitalize="words"
                style={[s.input, { flex: 1, minWidth: 0, paddingRight: creator ? 44 : 13 }]}
                accessibilityLabel={vi ? 'Tên người tạo playlist' : 'Playlist creator'}
              />
              {creator ? (
                <Tap
                  feedback="opacity"
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => {
                    setCreator('');
                    creatorInput.current?.focus();
                    haptic('light');
                  }}
                  style={s.creatorClear}
                  accessibilityLabel={vi ? 'Xoá tên người tạo' : 'Remove creator'}
                >
                  <Ionicons name="close-circle" size={18} color={c.text3} />
                </Tap>
              ) : null}
            </View>
            {pl.creator && !creator.trim() ? (
              <Text style={s.creatorHint}>
                {vi
                  ? 'Tên người tạo sẽ bị xoá khi lưu'
                  : 'The creator name will be removed when you save'}
              </Text>
            ) : null}

            </View>
            </View>:<>
            <View style={[s.songsHead,short&&s.shortSongsHead]}>
              <View style={s.orderIdentity}>
                {artDraft({square:true})}
                <View style={{flex:1,minWidth:0}}>
                  <Text accessibilityRole="header" numberOfLines={wide?1:2} style={s.section}>
                    {name.trim()||pl.name}
                  </Text>
                  <Text style={s.offlineText}>
                    {songs.length?(vi ? `${offlineCount} nghe ngoại tuyến` : `${offlineCount} offline`):
                      vi?'Playlist trống':'Empty playlist'}
                  </Text>
                </View>
              </View>
              {(songs.length > 1 || orderChanged) && (
                <View style={s.orderActions}>
                  {orderChanged && (
                    <Tap ref={undoButton} accessibilityRole="button" accessibilityLabel={undoLabel}
                      disabled={dragging || saving}
                      onPress={() => { setShowSort(false); setSongs(pl.tracks); }}
                      style={s.sortButton}>
                      <Ionicons name="arrow-undo-outline" size={15} color={c.icon} />
                      <Text style={s.sortChipText}>{undoLabel}</Text>
                    </Tap>
                  )}
                  {songs.length > 1 && (
                    <Tap ref={sortButton} accessibilityRole="button" accessibilityLabel={sortLabel}
                      disabled={dragging || saving} onPress={() => setShowSort((v) => !v)}
                      aria-expanded={showSort} accessibilityState={{ expanded: showSort }}
                      style={s.sortButton}>
                      <Text style={s.sortChipText}>{sortLabel}</Text>
                      <Ionicons name={showSort ? 'chevron-up' : 'chevron-down'} size={14} color={c.icon} />
                    </Tap>
                  )}
                </View>
              )}
            </View>
            {songs.length > 1 && showSort && (
              <View style={s.sortRow}>
                {(
                  [
                    ['title', 'text-outline', vi ? 'Tên A–Z' : 'Title'],
                    ['artist', 'person-outline', vi ? 'Nghệ sĩ' : 'Artist'],
                    ['offline', 'cloud-offline-outline', vi ? 'Offline lên đầu' : 'Offline first'],
                    ['reverse', 'swap-vertical', vi ? 'Đảo ngược' : 'Reverse'],
                  ] as const
                ).map(([k, icon, label]) => (
                  <Tap key={k} accessibilityRole="button" accessibilityLabel={label}
                    disabled={dragging || saving} onPress={() => sortBy(k)}
                    style={[s.sortChip, width - 38 < 270 * scale && { width: '100%' }]}>
                    <Ionicons name={icon} size={13} color={c.icon} />
                    <Text style={s.sortChipText}>{label}</Text>
                  </Tap>
                ))}
              </View>
            )}
            {songs.length > 1 && (
              <Text style={[s.hint,short&&s.shortHint]}>
                {Platform.OS === 'web'
                  ? (vi ? 'Kéo ≡ hoặc dùng phím ↑ ↓ để đổi thứ tự.' : 'Drag ≡ or use ↑ ↓ to reorder.')
                  : (vi ? 'Giữ biểu tượng ≡ rồi kéo để đổi thứ tự.' : 'Hold ≡ and drag to change the order.')}
              </Text>
            )}
            <ReorderList
              songs={songs}
              accent={palette.accent}
              offline={offline}
              rowHeight={rowHeight}
              disabled={saving}
              undoButton={undoButton}
              onMove={move}
              onRemove={remove}
              onDragState={setDragging}
              onPick={pick}
              vi={vi}
            />
            </>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
};

// ---------- drag-to-reorder list ----------

// Typing a name or description should not rebuild every row in a long playlist.
const ReorderList = React.memo(function ReorderList({
  songs, accent, offline, rowHeight, disabled, undoButton, onMove, onRemove, onDragState, onPick, vi,
}: {
  songs: Track[];
  accent: string;
  offline: (t: Track) => boolean;
  rowHeight: number;
  disabled: boolean;
  undoButton: React.RefObject<View | null>;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  onDragState: (on: boolean) => void;
  onPick: () => void;
  vi: boolean;
}) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dy = useRef(new Animated.Value(0)).current;
  const grips = useRef<(View | null)[]>([]);
  const focusNext = useRef<number | null>(null);
  const gesture = useRef<{ from: number; to: number } | null>(null);
  const editions=useMemo(()=>recordingHints(songs,'',{keyOf:editionKey,compact:true}),[songs]);

  // Follow the moved occurrence, including repeated titles. Removing the last row must still
  // leave a reachable Undo. Don't move the keyboard focus for pointer drags.
  useLayoutEffect(() => {
    const next = focusNext.current;
    if (next === null) return;
    focusNext.current = null;
    if (songs.length > 1) grips.current[Math.min(next, songs.length - 1)]?.focus();
    else undoButton.current?.focus();
  }, [songs, undoButton]);

  const step = (from: number, to: number) => {
    if (disabled || gesture.current || to < 0 || to >= songs.length) return;
    if (Platform.OS === 'web') focusNext.current = to;
    onMove(from, to);
  };

  const reset = useCallback(() => {
    gesture.current = null;
    dy.setValue(0);
    setDrag(null);
    onDragState(false);
  }, [dy, onDragState]);
  // A cancellation, a change of row metrics or a stale settle must not move a different track.
  useLayoutEffect(() => {
    if (gesture.current) reset();
  }, [songs, rowHeight, disabled, reset]);
  useLayoutEffect(() => () => {
    gesture.current = null;
    dy.stopAnimation();
  }, [dy]);
  const start = (i: number) => {
    if (disabled || gesture.current) return;
    dy.setValue(0);
    gesture.current = { from: i, to: i };
    setDrag({ from: i, to: i });
    onDragState(true);
    onPick();
  };
  const slot = (i: number, d: number) =>
    Math.max(0, Math.min(songs.length - 1, i + Math.round(d / rowHeight)));
  const moveTo = (i: number, d: number) => {
    const current = gesture.current;
    if (current?.from !== i) return;
    dy.setValue(d);
    const to = slot(i, d);
    if (current.to !== to) {
      current.to = to;
      setDrag({ from: i, to });
    }
  };
  const end = (i: number, d: number) => {
    const current = gesture.current;
    if (current?.from !== i) return;
    const to = slot(i, d);
    Animated.timing(dy, {
      toValue: (to - i) * rowHeight,
      duration: 120,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (gesture.current !== current) return;
      if (finished) onMove(i, to);
      reset();
    });
  };

  return (
    <View>
      {songs.map((t, i) => {
        let shift = 0;
        if (drag && i !== drag.from) {
          if (drag.from < drag.to && i > drag.from && i <= drag.to) shift = -rowHeight;
          else if (drag.from > drag.to && i >= drag.to && i < drag.from) shift = rowHeight;
        }
        return (
          <ReorderRow
            key={`${t.id}-${i}`}
            track={t}
            edition={editions.get(editionKey(t))}
            index={i}
            shift={shift}
            lifted={drag?.from === i}
            dy={dy}
            accent={accent}
            offline={offline(t)}
            onStart={start}
            onMoveTo={moveTo}
            onEnd={end}
            onCancel={reset}
            onRemove={(index) => {
              if (gesture.current || disabled) return;
              if (Platform.OS === 'web') focusNext.current = index;
              onRemove(index);
            }}
            onStep={step}
            gripRef={(view) => { grips.current[i] = view; }}
            rowHeight={rowHeight}
            count={songs.length}
            disabled={disabled || !!drag}
            vi={vi}
          />
        );
      })}
    </View>
  );
});

const ReorderRow: React.FC<{
  track: Track;
  edition?:string;
  index: number;
  shift: number;
  lifted: boolean;
  dy: Animated.Value;
  accent: string;
  offline: boolean;
  onStart: (i: number) => void;
  onMoveTo: (i: number, d: number) => void;
  onEnd: (i: number, d: number) => void;
  onRemove: (i: number) => void;
  onCancel: () => void;
  onStep: (i: number, to: number) => void;
  gripRef: (view: View | null) => void;
  count: number;
  rowHeight: number;
  disabled: boolean;
  vi: boolean;
}> = ({
  track,
  edition,
  index,
  shift,
  lifted,
  dy,
  accent,
  offline,
  onStart,
  onMoveTo,
  onEnd,
  onRemove,
  onCancel,
  onStep,
  gripRef,
  count,
  rowHeight,
  disabled,
  vi,
}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const caption=[edition,track.artist].filter(Boolean).join(' · ');
  const identification=`${index+1}/${count} · ${track.title} · ${caption}`;
  const shiftV = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(shiftV, { toValue: shift, duration: 140, useNativeDriver: true }).start();
  }, [shift, shiftV]);
  const idx = useRef(index);
  idx.current = index;
  const cb = useRef({ onStart, onMoveTo, onEnd, onCancel, disabled });
  cb.current = { onStart, onMoveTo, onEnd, onCancel, disabled };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !cb.current.disabled,
      onStartShouldSetPanResponderCapture: () => !cb.current.disabled,
      onMoveShouldSetPanResponderCapture: () => !cb.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => cb.current.onStart(idx.current),
      onPanResponderMove: (_e, g) => cb.current.onMoveTo(idx.current, g.dy),
      onPanResponderRelease: (_e, g) => cb.current.onEnd(idx.current, g.dy),
      onPanResponderTerminate: () => cb.current.onCancel(),
    })
  ).current;

  return (
    <Animated.View
      style={[
        s.row,
        { height: rowHeight },
        lifted && s.rowLifted,
        { zIndex: lifted ? 10 : 0, transform: [{ translateY: lifted ? dy : shiftV }] },
      ]}
    >
      <Tap
        feedback="opacity"
        accessibilityRole="button"
        style={s.remove}
        disabled={disabled}
        onPress={() => onRemove(index)}
        accessibilityLabel={vi ? `Bỏ ${track.title}` : `Remove ${track.title}`}
      >
        <Ionicons name="remove-circle-outline" size={22} color={c.text2} />
      </Tap>
      <ArtworkImage trackId={track.id} source={{ uri: track.artworkUrl }} fallbackSeed={track.title} style={s.art} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={s.title}>
          {track.title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {offline && (
            <Ionicons
              name={isLocalTrack(track) ? 'phone-portrait-outline' : 'arrow-down-circle'}
              size={12}
              color={accent}
            />
          )}
          <Text numberOfLines={1} style={s.sub}>
            {caption}
          </Text>
        </View>
      </View>
      {count > 1 && <View
        {...pan.panHandlers}
        ref={gripRef}
        collapsable={false}
        style={s.grip}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={vi ? 'Kéo để sắp xếp' : 'Drag to reorder'}
        accessibilityValue={{ min: 1, max: count, now: index + 1, text: identification }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onStep(index, index + (e.nativeEvent.actionName === 'increment' ? -1 : 1))}
        {...(Platform.OS === 'web' ? {
          tabIndex: disabled ? -1 as const : 0 as const,
          'aria-valuemin': 1,
          'aria-valuemax': count,
          'aria-valuenow': index + 1,
          'aria-valuetext': identification,
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            onStep(index, index + (e.key === 'ArrowUp' ? -1 : 1));
          },
        } : {})}
      >
        <Ionicons name="reorder-three" size={24} color={lifted ? accent : c.text3} />
        <TouchGuardOverlay />
      </View>}
    </Animated.View>
  );
};

const makeStyles = (c: UiColors) => ({
  root: { flex: 1 },
  scrim: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: c.scrim,
  },
  wrap: { flex: 1, justifyContent: 'flex-end' as const },
  sheet: {
    backgroundColor: c.sheet,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 8,
    maxHeight: '92%' as const,
    borderWidth: c.scheme === 'light' ? 0 : 1,
    borderColor: c.border,
  },
  shortSheet:{paddingTop:3,maxHeight:'100%' as const,borderTopLeftRadius:20,borderTopRightRadius:20},
  editTabs:{flexDirection:'row' as const,gap:10,borderBottomWidth:1,borderBottomColor:c.border,
    marginBottom:3},
  editTab:{flex:1,flexDirection:'row' as const,alignItems:'center' as const,justifyContent:'center' as const,
    minHeight:44,gap:6,paddingVertical:4,paddingHorizontal:4,borderBottomWidth:2,borderBottomColor:'transparent'},
  editLabel:{fontSize:14,fontWeight:'700' as const,flexShrink:1,textAlign:'center' as const,color:c.text2},
  infoWide:{flexDirection:'row' as const,alignItems:'flex-start' as const,gap:18},
  infoArtwork:{flex:1,minWidth:0},
  infoFields:{flex:1.35,minWidth:0},
  coverRowWide:{gap:8},
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.borderStrong,
    alignSelf: 'center' as const,
    marginBottom: 8,
  },
  topBar: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: 10,
  },
  action: { minWidth: 44, minHeight: 44, borderRadius: 8, justifyContent: 'center' as const, alignItems: 'flex-start' as const },
  topBtn: { color: c.text2, fontSize: 16, lineHeight: ACTION_LINE, fontWeight: '600' as const },
  saveBtn: { textAlign: 'right' as const, fontWeight: '800' as const },
  topTitle: { color: c.text, fontSize: 16, fontWeight: '800' as const, textAlign: 'center' as const, flexShrink: 1 },
  discard: {
    alignSelf: 'center' as const,
    minHeight: 44,
    justifyContent: 'center' as const,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: c.danger + '13',
  },
  problem: { marginVertical: 6, color: c.danger, fontSize: 14 },
  coverRow: {
    flexDirection: 'row' as const,
    gap: 12,
    alignItems: 'center' as const,
    marginVertical: 8,
  },
  coverFrame: { width: '34%' as const, maxWidth: 98, aspectRatio: 1 },
  cover: { width: '100%' as const, height: '100%' as const, borderRadius: 16 },
  coverTag: {
    position: 'absolute' as const,
    left: 4,
    right: 4,
    bottom: 6,
    borderRadius: 12,
    paddingHorizontal: 4,
    paddingVertical: 3,
  },
  coverTagText: { fontSize: 10, textAlign: 'center' as const, fontWeight: '800' as const },
  coverBtn: {
    minHeight: 44,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    backgroundColor: c.field,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  coverBtnText: { color: c.text, flexShrink: 1, fontSize: 14, fontWeight: '600' as const },
  artStrip: { gap: 8, paddingHorizontal: 18, paddingVertical: 8 },
  artPick: { borderRadius: 12, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  artPickImg: { width: 60, height: 60, borderRadius: 9 },
  artCheck: {
    position: 'absolute' as const,
    right: 4,
    bottom: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  label: {
    color: c.text2,
    fontSize: 11,
    fontWeight: '700' as const,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 5,
    marginLeft: 2,
  },
  input: {
    minHeight: 44,
    backgroundColor: c.field,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: Platform.OS === 'ios' ? 11 : 8,
    color: c.text,
    fontSize: 16,
  },
  creatorWrap: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  creatorClear: {
    position: 'absolute' as const,
    right: 0,
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  creatorHint: { color: c.text2, fontSize: 12, marginTop: 5, marginLeft: 2 },
  songsHead: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: 6,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    marginTop: 20,
    marginBottom: 8,
  },
  shortSongsHead:{marginTop:5,marginBottom:4},
  orderIdentity:{flexDirection:'row' as const,alignItems:'center' as const,gap:8,
    flex:1,minWidth:154},
  orderCover:{width:40,height:40,borderRadius:8},
  shortHint:{marginBottom:2,fontSize:11},
  section: { color: c.text, fontSize: 16, fontWeight: '800' as const },
  offlineText: { color: c.text2, fontSize: 12, marginTop: 2 },
  orderActions: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 6 },
  sortButton: {
    minHeight: 44,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    backgroundColor: c.field,
    borderRadius: 12,
    paddingHorizontal: 10,
  },
  sortRow: {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    marginBottom: 8,
    backgroundColor: c.field,
    borderRadius: 12,
  },
  sortChip: {
    width: '50%' as const,
    minHeight: 44,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  sortChipText: { color: c.text, flexShrink: 1, fontSize: 12.5, fontWeight: '600' as const },
  hint: { color: c.text2, fontSize: 12, marginBottom: 6, marginLeft: 2 },
  row: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 7,
    backgroundColor: c.sheet,
    borderRadius: 12,
  },
  rowLifted: {
    backgroundColor: c.scheme === 'light' ? '#FFFFFF' : '#23232E',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  art: { width: 42, height: 42, borderRadius: 8 },
  title: { color: c.text, fontSize: 14.5, lineHeight: TITLE_LINE, fontWeight: '700' as const },
  sub: { color: c.text2, fontSize: 12, lineHeight: ARTIST_LINE, flexShrink: 1 },
  remove: {
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  grip: {
    width: 44,
    height: '100%' as const,
    borderRadius: 8,
    ...(Platform.OS === 'web' ? { touchAction: 'none' as const, userSelect: 'none' as const } : {}),
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
});
