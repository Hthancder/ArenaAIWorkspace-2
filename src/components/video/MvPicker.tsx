// "Wrong video? Pick another": the songs' music video chooser, a page of the MV options sheet.
// It lists what YouTube has for the song (best match first, weak matches too — the right one
// may score low), takes a search of its own or a pasted YouTube link, and offers "this song has
// no video" and "let the app search again". A pick is remembered for the song and beats the
// automatic search from then on; a toast offers to undo it.

import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import {MvCache,useMvCache,type SavedMv} from '../../services/video/mvCache';
import {foldDeviceText} from '../../services/search/deviceSearch';
import {privateDeviceTrack} from '../../services/audio/devicePlayback';
import {suitable} from '../../services/video/mvDiscovery';
import {
  MvCandidate,
  MvPick,
  mvChoiceOf,
  parseYouTubeId,
  peekMusicVideo,
  searchMvCandidates,
  setMvChoice,
} from '../../services/video/videoService';
import { VideoHidden, VideoStore, useVideoState } from '../../services/video/videoStore';
import { ToastStore } from '../../services/ui/toastStore';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Track } from '../../types/music';
import { Tap } from '../ui/Tap';

const thumbOf = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
const clock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const views = (n: number | undefined, vi: boolean) => {
  if (!n) return '';
  const f = (x: number) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
  const num = (x: number) => (vi ? String(f(x)).replace('.', ',') : String(f(x)));
  const t =
    n >= 1e9
      ? `${num(n / 1e9)}${vi ? ' tỷ' : 'B'}`
      : n >= 1e6
        ? `${num(n / 1e6)}${vi ? ' Tr' : 'M'}`
        : n >= 1e3
          ? `${num(n / 1e3)}${vi ? ' N' : 'K'}`
          : String(n);
  return vi ? `${t} lượt xem` : `${t} views`;
};

export const MvPicker: React.FC<{
  track: Track;
  fitContents?:boolean;
  isCurrent?:()=>boolean;
  /** back to the options page */
  onBack?: () => void;
  /** closes the whole sheet (after a pick: the video is what the user wants to see) */
  onClose: () => void;
}> = ({ track, fitContents, isCurrent, onBack, onClose }) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const { prefs, palette, haptic, isOnline, queuePlaybackToken } = useHolySic();
  const vi = prefs.language === 'vi';
  // small phones: a smaller picture leaves the title room for two readable lines
  const {width,height,fontScale}=useWindowDimensions();
  const short=height<440;
  const narrow=width<360||fontScale>1.25;
  const thumbSize=short?{width:88,height:50}:narrow?{width:96,height:54}:null;
  const video = useVideoState();
  const isThis = video.trackId === track.id;
  // the video on screen now (or the one the song would get)
  const pick = mvChoiceOf(track);
  const nowId = pick ? pick.id : (isThis ? video.videoId : null) ?? peekMusicVideo(track)
    ?? MvCache.byTrack(track.id)?.videoId ?? null;
  const privateFile = privateDeviceTrack(track);
  const input=useRef<TextInput>(null);
  const savedTab=useRef<View>(null), onlineTab=useRef<View>(null);
  const [scope,setScope]=useState<'saved'|'online'>('saved');

  const [query, setQuery] = useState('');
  const [localQuery,setLocalQuery]=useState('');
  const [shownLocal,setShownLocal]=useState(8);
  const [searchFocused,setSearchFocused]=useState(false);
  const [storageRevision,setStorageRevision]=useState(0);
  const [readyCache,setReadyCache]=useState(false);
  const [checked,setChecked]=useState<{target:readonly Choice[];revision:number;rows:readonly Choice[]}>();
  const [savedNotice,setSavedNotice]=useState('');
  const alive=useRef(true);
  const onlineRef=useRef(isOnline);onlineRef.current=isOnline;
  const version=useMvCache();
  useEffect(()=>{
    alive.current=true;
    void MvCache.ready().then(()=>{if(alive.current)setReadyCache(true)});
    const unwatch=MvCache.watchChoices(()=>setStorageRevision(revision=>revision+1));
    return ()=>{alive.current=false;unwatch()};
  },[]);

  type Choice={copy:SavedMv;name:string;details:string};
  const inventory=useMemo<Choice[]>(()=>{
    const order=Array.from(MvCache.savedChoices(track.id)).sort((a,b)=>b.savedAt-a.savedAt);
    return order.map((copy,i)=>{
      const title=typeof copy.videoTitle==='string'?copy.videoTitle.trim():'';
      const picked=copy.videoId===pick?.id&&typeof pick.title==='string'?pick.title.trim():undefined;
      const name=title||picked||(vi?'Bản tải ':'Saved copy ')+(i+1);
      const quality=Number.isFinite(copy.height)&&copy.height>0?copy.height+'p':'';
      const detail=copy.savedAt>0&&Number.isFinite(copy.savedAt)?new Date(copy.savedAt).toLocaleString(vi?'vi-VN':'en',{
        day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
      const channel=typeof copy.videoChannel==='string'?copy.videoChannel:'';
      return {copy,name,details:[quality,channel,detail].filter(Boolean).join(' · ')};
    });
  },[track.id,pick,version,vi]);
  const canSwitch=isOnline&&inventory.length>0;
  const browsingSaved=!isOnline||(inventory.length>0&&scope==='saved');
  const browsingOnline=isOnline&&readyCache&&!browsingSaved;
  const selectScope=(next:'saved'|'online',focus=false)=>{
    setScope(next);
    if(focus&&Platform.OS==='web')requestAnimationFrame(()=>(next==='saved'?savedTab:onlineTab).current?.focus());
  };
  const tabKeys=Platform.OS==='web'?{
    onKeyDown:(event:React.KeyboardEvent)=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      event.preventDefault();event.stopPropagation();
      selectScope(event.key==='Home'?'saved':event.key==='End'?'online':browsingSaved?'online':'saved',true);
    },
  }:{};
  useEffect(()=>{if(!isOnline)setScope('saved');},[isOnline]);
  const matches=useMemo(()=>{
    const words=foldDeviceText(localQuery).split(' ').filter(Boolean);
    return words.length?inventory.filter(x=>{
      const label=foldDeviceText(x.name+' '+x.details+' '+x.copy.videoId);
      return words.every(word=>label.includes(word));
    }):inventory;
  },[localQuery,inventory]);
  const page=useMemo(()=>matches.slice(0,shownLocal),[matches,shownLocal]);
  useEffect(()=>{
    if(!browsingSaved||!readyCache||!page.length)return;
    let current=true;
    void Promise.all(page.map(async row=>[row,await MvCache.canUseSavedChoice(row.copy,track.id)] as const))
      .then(rows=>{
        if(current)setChecked({target:page,revision:storageRevision,rows:rows.filter(([,ok])=>ok).map(([row])=>row)});
      });
    return ()=>{current=false};
  },[browsingSaved,page,readyCache,storageRevision,track.id]);
  const present=checked?.target===page&&checked.revision===storageRevision?checked.rows:[];
  const inspecting=browsingSaved&&(!readyCache||(page.length>0&&(checked?.target!==page||checked.revision!==storageRevision)));
  const missingPick=!!pick?.id&&(!inventory.some(row=>row.copy.videoId===pick.id)||
    (!inspecting&&page.some(row=>row.copy.videoId===pick.id)&&!present.some(row=>row.copy.videoId===pick.id)));

  const [asked, setAsked] = useState(''); // the search the list shows ('' = automatic)
  const [list, setList] = useState<MvCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const token = useRef(0);
  const applying = useRef(false);
  const run = useCallback(
    (q: string,fresh=false) => {
      const my = ++token.current;
      setAsked(q);
      if(!browsingOnline){setBusy(false);return;}
      setBusy(true);
      searchMvCandidates(track, q || undefined,fresh)
        .catch(() => [] as MvCandidate[])
        .then((r) => {
          if (my !== token.current) return;
          setList(r);
          setBusy(false);
        });
    },
    [track,browsingOnline]
  );
  useEffect(() => {
    if(browsingOnline)run('');
    else setBusy(false);
    return ()=>{token.current++};
  }, [run,browsingOnline]);

  const linkId = browsingOnline?parseYouTubeId(query):null;

  /** remember the choice, reload the video, and offer an undo */
  const choose = async (
    next: { id: string; title?: string; channel?: string; preferSaved?:true } | null | 'auto',
    said: string,
    local?:SavedMv,
  ) => {
    const currentPicker=()=>alive.current&&(isCurrent?.()??true);
    if(applying.current||!currentPicker())return;
    applying.current=true;
    setSavedNotice('');
    const playback=queuePlaybackToken();
    const prev: MvPick | undefined = mvChoiceOf(track);
    const reload = (reveal:boolean) => {
      const current=VideoStore.get();
      // The song can advance while the picker or a disk write is pending.
      // Do not restart the next recording or change its cover preference.
      if (current.trackId!==track.id || current.status==='off'||queuePlaybackToken()!==playback) return;
      if (reveal) VideoHidden.set(false);
      VideoStore.retry(track.id, playback);
    };
    const failed=()=>ToastStore.show(vi?'Chưa lưu được lựa chọn MV. Hãy thử lại.':'Could not save your choice. Try again.');
    try {
      if(local){
        const available=await MvCache.canUseSavedChoice(local,track.id);
        if(!currentPicker())return;
        if(!available){
          setSavedNotice(vi?'Tệp MV này không còn trên máy. Chọn bản khác nhé.':'This downloaded video is no longer on the device. Choose another copy.');
          setStorageRevision(revision=>revision+1);
          return;
        }
        const playing=VideoStore.get();
        if(pick?.id===local.videoId&&pick.preferSaved&&playing.trackId===track.id&&
           playing.videoId===local.videoId&&playing.local&&playing.status==='ready'){onClose();return}
      }else if(next&&next!=='auto'&&!onlineRef.current){
        setSavedNotice(vi?'Mất mạng. Chọn một MV đã tải.':'Disconnected. Choose a downloaded video.');
        return;
      }
      if(!currentPicker())return;
      haptic(next === null ? 'medium' : 'light');
      await setMvChoice(track,next);
    }
    catch { if(currentPicker())failed();return; }
    finally { applying.current=false; }
    if(!currentPicker())return;
    const applied=mvChoiceOf(track);
    reload(!!next && next!=='auto');
    onClose();
    ToastStore.show(said, undefined, {
      label: vi ? 'Hoàn tác' : 'Undo',
      onPress: () => {
        if(mvChoiceOf(track)!==applied)return;
        setMvChoice(track,
          prev ? prev.id ? {id:prev.id,title:prev.title,channel:prev.channel,preferSaved:prev.preferSaved} : null : 'auto'
        ).then(()=>reload(false),failed);
      },
    });
  };

  const row = (cand: MvCandidate, i: number) => {
    const v = cand.hit;
    const selected = v.videoId === nowId;
    const best = !asked && i === 0 && suitable(cand);
    const diff = track.durationSec ? v.durationSec - track.durationSec : 0;
    const meta = [
      v.channel,
      views(v.views, vi),
      Math.abs(diff) >= 25
        ? vi
          ? `${diff > 0 ? 'dài' : 'ngắn'} hơn bài ${clock(Math.abs(diff))}`
          : `${clock(Math.abs(diff))} ${diff > 0 ? 'longer' : 'shorter'} than the song`
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <Tap
        key={v.videoId}
        testID={'mv-result-'+v.videoId}
        feedback="opacity"
        onPress={() =>
          selected && pick?.id === v.videoId && isThis && video.status==='ready'
            ? onClose()
            : choose(
                { id: v.videoId, title: v.title, channel: v.channel },
                vi ? `Đã đổi MV: ${v.title}` : `Video changed: ${v.title}`
              )
        }
        style={[s.item, selected && { backgroundColor: palette.accent + '1F' }]}
        accessibilityRole="button"
        accessibilityLabel={
          `${v.title}, ${v.channel}, ${clock(v.durationSec)}` +
          (selected ? (vi ? ', đã chọn' : ', selected') : '')
        }
        accessibilityHint={vi ? 'Dùng video này làm MV của bài' : 'Use this as the song’s video'}
      >
        <View style={[s.thumbBox, thumbSize]}>
          <Image source={{ uri: thumbOf(v.videoId) }} style={s.thumb} resizeMode="cover" />
          <View style={s.dur}>
            <Text style={s.durText}>{clock(v.durationSec)}</Text>
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.itemTitle} numberOfLines={2}>
            {v.title}
          </Text>
          <Text style={s.itemMeta} numberOfLines={1}>
            {meta}
          </Text>
          {(selected || best) && (
            <View style={s.tags}>
              {selected && (
                <View style={[s.tag, { backgroundColor: palette.accent }]}>
                  <Ionicons name="checkmark" size={10} color={palette.onAccent} />
                  <Text style={[s.tagText, { color: palette.onAccent }]}>
                    {vi ? 'Đã chọn' : 'Selected'}
                  </Text>
                </View>
              )}
              {best && !selected && (
                <View style={[s.tag, { backgroundColor: c.field }]}>
                  <Text style={[s.tagText, { color: c.text2 }]}>
                    {vi ? 'Khớp nhất' : 'Best match'}
                  </Text>
                </View>
              )}
            </View>
          )}
        </View>
      </Tap>
    );
  };

  const shown = list || [];
  // the playing video first when the search left it out (so "in use" is always visible)
  const nowMissing =
    !asked && nowId && !busy && list && !shown.some((x) => x.hit.videoId === nowId);

  return (
    <View style={fitContents?s.fitted:{flex:1}}>
      <View style={s.head}>
        {onBack ? (
          <Tap
            feedback="opacity"
            onPress={onBack}
            style={s.back}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Quay lại tuỳ chọn MV' : 'Back to video options'}
          >
            <Ionicons name="chevron-back" size={22} color={palette.accent} />
          </Tap>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" style={s.title}
            accessibilityLabel={(vi?'Chọn MV cho bài: ':'Choose the video: ')+track.title+' · '+track.artist}>
            {vi ? 'Chọn MV cho bài' : 'Choose the video'}
          </Text>
          <Text style={s.sub} numberOfLines={1}>
            {track.title} · {track.artist}
          </Text>
        </View>
        <Tap feedback="opacity" style={s.doneButton} onPress={onClose} accessibilityRole="button">
          <Text style={[s.done, { color: palette.accent }]}>{vi ? 'Xong' : 'Done'}</Text>
        </Tap>
      </View>

      {canSwitch&&<View testID="mv-choice-sources" style={[s.sourceTabs,short&&{marginTop:4}]} accessibilityRole="tablist"
        accessibilityLabel={vi?'Nguồn MV':'Video sources'}>
        {(['saved','online'] as const).map(key=>{
          const selected=browsingSaved===(key==='saved');
          const name=key==='saved'?(vi?'Đã tải · ':'Downloaded · ')+inventory.length:(vi?'Tìm thêm':'Find more');
          return <Tap key={key} testID={'mv-choice-source-'+key} accessibilityRole="tab" ref={key==='saved'?savedTab:onlineTab}
            aria-selected={selected} accessibilityState={{selected}} focusable={selected||Platform.OS!=='web'}
            onPress={()=>selectScope(key)} {...tabKeys} feedback="opacity"
            style={[s.sourceTab,selected&&{backgroundColor:palette.accent+'1A',borderColor:palette.accent+'70'}]}>
            <Ionicons name={key==='saved'?'download-outline':'search-outline'} size={15} color={selected?palette.accent:c.text2}/>
            <Text style={[s.sourceText,{color:selected?palette.accent:c.text2}]}>{name}</Text>
          </Tap>;
        })}
      </View>}
      {(browsingOnline||(browsingSaved&&(inventory.length>3||!!localQuery)))&&<View style={[s.searchBox,short&&s.shortSearch,searchFocused&&{borderColor:palette.accent}]}>
        <Ionicons name={linkId ? 'link' : 'search'} size={16} color={c.text3} />
        <TextInput
          ref={input} testID="mv-picker-query"
          value={browsingSaved?localQuery:query}
          onFocus={()=>setSearchFocused(true)} onBlur={()=>setSearchFocused(false)}
          onChangeText={(t) => {
            if(browsingSaved){setLocalQuery(t);setShownLocal(8);return;}
            setQuery(t);
            if (!t.trim() && asked) run('');
          }}
          onSubmitEditing={() => {
            if(browsingSaved){Keyboard.dismiss();return;}
            const q = query.trim();
            if (!parseYouTubeId(q)) run(q);
          }}
          placeholder={browsingOnline?(vi?'Tìm hoặc dán link YouTube':'Search YouTube or paste a link'):(vi?'Lọc MV đã tải':'Filter downloaded videos')}
          placeholderTextColor={c.text3}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          style={[s.input,Platform.OS==='web'?({outlineStyle:'none'} as object):undefined]}
          accessibilityLabel={browsingOnline?(vi?'Tìm MV':'Search videos'):(vi?'Lọc MV đã tải':'Filter downloaded videos')}
        />
        {!!(browsingSaved?localQuery:query) && (
          <Tap
            feedback="opacity"
            style={s.clearButton}
            onPress={() => {
              if(browsingSaved){setLocalQuery('');setShownLocal(8);input.current?.focus();return}
              setQuery('');
              if (asked) run('');
              input.current?.focus();
            }}
            accessibilityRole="button"
            accessibilityLabel={vi ? 'Xoá ô tìm' : 'Clear the search'}
          >
            <Ionicons name="close-circle" size={17} color={c.text3} />
          </Tap>
        )}
      </View>}
      {browsingOnline&&!!query.trim() && !linkId && query.trim() !== asked && (!short||!!pick) && (
        <Tap
          feedback="opacity"
          onPress={() => run(query.trim())}
          style={s.searchGo}
          accessibilityRole="button"
        >
          <Ionicons name="search" size={14} color={palette.accent} />
          <Text style={[s.searchGoText, { color: palette.accent }]} numberOfLines={1}>
            {vi ? `Tìm “${query.trim()}”` : `Search “${query.trim()}”`}
          </Text>
        </Tap>
      )}

      <ScrollView
        testID="mv-picker-results"
        style={[s.list,fitContents&&s.fittedList]}
        contentContainerStyle={{ paddingBottom: 6 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {!!savedNotice&&<Text accessibilityLiveRegion="polite" style={s.localNote}>{savedNotice}</Text>}
        {browsingSaved&&<View testID="mv-saved-choices" style={s.localShelf}>
          <Text style={s.section} accessibilityRole="header">{vi?'MV đã tải cho bài này':'Downloaded videos for this song'}</Text>
          {missingPick&&inventory.length>0&&<Text style={s.localNote}>
            {pick?.preferSaved
              ? (vi?'Bản đã chọn không còn trên máy.':'The selected copy is no longer on this device.')
              : (vi?'Bản đang chọn chưa được tải.':'The selected video is not downloaded.')}
          </Text>}
          {present.map(({copy,name,details})=>{
            const selected=copy.videoId===nowId;
            return <Tap key={copy.videoId} testID={'mv-saved-choice-'+copy.videoId} feedback="opacity"
              accessibilityRole="button" accessibilityState={{selected}}
              aria-selected={selected} accessibilityLabel={[name,details,vi?'Trên máy':'On device'].filter(Boolean).join(' · ')}
              accessibilityHint={vi?'Phát bản tải này, kể cả khi có mạng':'Use this downloaded copy, even when connected'}
              onPress={()=>void choose({id:copy.videoId,title:typeof copy.videoTitle==='string'?copy.videoTitle:
                  copy.videoId===pick?.id?pick.title:undefined,channel:typeof copy.videoChannel==='string'?copy.videoChannel:undefined,preferSaved:true},
                vi?'Đã chọn MV đã tải: '+name:'Downloaded video selected: '+name,copy)}
              style={[s.item,s.savedRow,selected&&{backgroundColor:palette.accent+'1F'}]}>
              <View style={[s.localFilm,{backgroundColor:palette.accent+'22'}]}>
                <Ionicons name="film-outline" size={19} color={palette.accent}/>
              </View>
              <View style={{flex:1,minWidth:0}}>
                <Text style={s.itemTitle} numberOfLines={2}>{name}</Text>
                {!!details&&<Text style={s.itemMeta} numberOfLines={2}>{details}</Text>}
                {selected&&<Text style={[s.tagText,{color:palette.accent,marginTop:3}]}>{vi?'Đã chọn':'Selected'}</Text>}
              </View>
              <Ionicons name={selected?'checkmark-circle':'play-circle-outline'} size={20} color={palette.accent}/>
            </Tap>;
          })}
          {(inspecting||!present.length)&&<Text accessibilityLiveRegion="polite" style={s.localNote}>
            {inspecting?(vi?'Đang kiểm tra bản tải…':'Checking downloaded videos…'):
              localQuery.trim()?(vi?'Không có bản tải khớp bộ lọc.':'No downloaded videos match the filter.'):
                (vi?(isOnline?'Chưa có bản tải dùng được. Chuyển sang Tìm thêm.':'Chưa có bản MV dùng được trên máy cho bài này. Kết nối mạng để tìm thêm.'):
                  (isOnline?'No usable copy. Open Find more.':'No usable video is downloaded for this song. Reconnect to find more.'))}
          </Text>}
          {matches.length>shownLocal&&<Tap style={s.localMore} accessibilityRole="button" onPress={()=>setShownLocal(n=>n+8)}>
            <Text style={[s.itemMeta,{color:palette.accent}]}>{vi?'Xem thêm bản đã tải':'See more downloaded videos'}</Text>
            <Ionicons name="chevron-down" size={15} color={palette.accent}/>
          </Tap>}
        </View>}
        {browsingOnline&&linkId && (
          <Tap
            feedback="opacity"
            onPress={() =>
              choose(
                { id: linkId },
                vi ? 'Đã đổi MV theo link bạn dán' : 'Video changed to your link'
              )
            }
            style={[s.item, { backgroundColor: palette.accent + '1F' }]}
            accessibilityRole="button"
          >
            <View style={[s.thumbBox, thumbSize]}>
              {isOnline&&<Image source={{ uri: thumbOf(linkId) }} style={s.thumb} resizeMode="cover" />}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.itemTitle}>{vi ? 'Dùng video từ link' : 'Use the linked video'}</Text>
              <Text style={s.itemMeta} numberOfLines={1}>
                youtube.com/watch?v={linkId}
              </Text>
            </View>
            <Ionicons name="checkmark-circle" size={22} color={palette.accent} />
          </Tap>
        )}
        {browsingOnline&&!linkId && (
          <>
            {(!short||(!nowMissing&&!shown.length))&&<Text style={s.section}>
              {!asked && privateFile ? (vi?'Tìm bằng tên hoặc liên kết':'Search by name or link')
                : asked
                ? vi
                  ? `Kết quả cho “${asked}”`
                  : `Results for “${asked}”`
                : vi
                  ? 'Gợi ý từ YouTube · chạm để dùng'
                  : 'From YouTube · tap one to use it'}
            </Text>}
            {nowMissing && (
              <View style={[s.item, { backgroundColor: palette.accent + '1F' }]}>
                <View style={[s.thumbBox, thumbSize]}>
                  <Image source={{ uri: thumbOf(nowId!) }} style={s.thumb} resizeMode="cover" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.itemTitle} numberOfLines={2}>
                    {pick?.title || (vi ? 'Video đã chọn' : 'Selected video')}
                  </Text>
                  <Text style={s.itemMeta} numberOfLines={1}>
                    {pick?.channel ||
                      (pick
                        ? vi
                          ? 'Bạn đã chọn'
                          : 'Your pick'
                        : vi
                          ? 'Tự tìm'
                          : 'Found by itself')}
                  </Text>
                  <View style={s.tags}>
                    <View style={[s.tag, { backgroundColor: palette.accent }]}>
                      <Ionicons name="checkmark" size={10} color={palette.onAccent} />
                      <Text style={[s.tagText, { color: palette.onAccent }]}>
                        {vi ? 'Đã chọn' : 'Selected'}
                      </Text>
                    </View>
                  </View>
                </View>
              </View>
            )}
            {busy && !shown.length ? (
              <View style={s.empty}>
                <ActivityIndicator color={palette.accent} />
                <Text style={s.emptyText}>{vi ? 'Đang tìm video…' : 'Searching…'}</Text>
              </View>
            ) : !shown.length ? (
              <View style={s.empty}>
                <Ionicons name="videocam-off-outline" size={22} color={c.text3} />
                <Text style={s.emptyText}>
                  {!asked && privateFile
                      ? (vi?'Gõ tên bài hoặc dán liên kết. Tên tệp không tự gửi đi.':'Type a song or paste a link. File names stay private.')
                      : vi ? 'Thử gõ tên khác, dán liên kết hoặc kiểm tra mạng.'
                        : 'Try another name, paste a link or check the connection.'}
                </Text>
              </View>
            ) : (
              <View style={{ opacity: busy ? 0.5 : 1 }}>{shown.map(row)}</View>
            )}
          </>
        )}
      </ScrollView>

      <View style={s.actions}>
        <Tap
          feedback="opacity"
          accessibilityLabel={vi?'Tắt MV cho bài này':'Turn off this video'}
          accessibilityState={{selected:!!pick&&!pick.id}}
          disabled={!!pick&&!pick.id}
          onPress={() => choose(null, vi ? 'Đã tắt MV cho bài này' : 'Video off for this song')}
          style={[s.action, pick && !pick.id && { borderColor: palette.accent }]}
          accessibilityRole="button"
          accessibilityHint={
            vi ? 'Bài này sẽ hiện ảnh bìa thay vì MV' : 'The song shows its cover instead'
          }
        >
          <Ionicons name="videocam-off-outline" size={16} color={c.text} />
          <Text style={s.actionText} numberOfLines={2}>
            {vi ? 'Tắt MV' : 'Turn off MV'}
          </Text>
        </Tap>
        {(browsingOnline||!!pick)&&<Tap
          feedback="opacity"
          testID="mv-picker-alternative"
          disabled={!pick&&(!isOnline||busy)}
          onPress={() => {
            if(pick) {
              void choose('auto',vi?'Đã bỏ lựa chọn riêng':'Custom choice cleared');
              return;
            }
            if(linkId || (privateFile&&!query.trim())) {
              input.current?.focus();
              return;
            }
            run(query.trim(),true);
          }}
          style={[s.action,!pick&&(!isOnline||busy)&&{opacity:.5}]}
          accessibilityRole="button"
        >
          <Ionicons name={pick?'arrow-undo-outline':'search'} size={16} color={c.text} />
          <Text style={s.actionText} numberOfLines={2}>
            {pick ? (browsingSaved?(vi?'Dùng mặc định':'Use default'):privateFile?(vi?'Bỏ chọn':'Reset'):(vi?'Tự tìm MV':'Auto-select')) :
              linkId || (privateFile&&!query.trim()) ? (vi?'Nhập tên':'Edit search') :
              query.trim()!==asked ? (vi?'Tìm MV':'Search') : (vi?'Tìm lại':'Search again')}
          </Text>
        </Tap>}
      </View>
      {browsingOnline&&!short&&<Text style={s.foot}>
        {pick
          ? pick.id
            ? vi
              ? 'Bài này đang dùng MV bạn chọn — app nhớ lựa chọn này.'
              : 'This song uses the video you chose — it’s remembered.'
            : vi
              ? 'Chọn một video để bật lại MV cho bài này.'
              : 'Choose a video to turn it back on.'
          : vi
            ? 'Lựa chọn của bạn được nhớ cho bài này.'
            : 'Your choice is remembered for this song.'}
      </Text>}
    </View>
  );
};

const makeStyles = (c: UiColors) => ({
  sourceTabs:{flexDirection:'row' as const,gap:7,marginTop:9},
  sourceTab:{flex:1,minHeight:44,borderRadius:11,borderWidth:1,borderColor:c.borderStrong,paddingHorizontal:8,
    flexDirection:'row' as const,alignItems:'center' as const,justifyContent:'center' as const,gap:6},
  sourceText:{fontSize:13,fontWeight:'700' as const,flexShrink:1},
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 },
  back: {
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    marginLeft: -6,
  },
  title: { color: c.text, fontSize: 17, fontWeight: '800' as const },
  sub: { color: c.text2, fontSize: 13, marginTop: 2 },
  doneButton:{minWidth:44,minHeight:44,alignItems:'center' as const,justifyContent:'center' as const},
  done: { fontSize: 16, fontWeight: '700' as const },
  searchBox: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor:c.field,
    backgroundColor: c.field,
  },
  shortSearch:{marginTop:6},
  clearButton:{width:44,height:44,marginRight:-8,alignItems:'center' as const,justifyContent:'center' as const},
  input: { flex: 1, minWidth: 0, color: c.text, fontSize: 14.5, paddingVertical: 5 },
  searchGo: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
    minHeight:44,
    marginTop: 3,
    paddingVertical: 4,
  },
  searchGoText: { fontSize: 13.5, fontWeight: '700' as const, flexShrink: 1 },
  list: { flex: 1, marginTop: 4 },
  fitted:{flexShrink:1,minHeight:0},
  fittedList:{flexGrow:0,flexShrink:1,flexBasis:'auto' as const,minHeight:0},
  section: {
    color: c.text3,
    fontSize: 12,
    fontWeight: '700' as const,
    marginTop: 10,
    marginBottom: 4,
  },
  item: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    paddingVertical: 7,
    paddingHorizontal: 6,
    marginHorizontal: -6,
    borderRadius: 12,
  },
  thumbBox: {
    width: 112,
    height: 63,
    borderRadius: 8,
    overflow: 'hidden' as const,
    backgroundColor: c.field,
  },
  thumb: { width: '100%' as const, height: '100%' as const },
  dur: {
    position: 'absolute' as const,
    right: 4,
    bottom: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.78)',
  },
  durText: { color: '#fff', fontSize: 10.5, fontWeight: '700' as const },
  itemTitle: { color: c.text, fontSize: 13.5, fontWeight: '600' as const, lineHeight: 17 },
  itemMeta: { color: c.text2, fontSize: 11.5, marginTop: 2 },
  tags: { flexDirection: 'row' as const, gap: 5, marginTop: 4 },
  tag: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 3,
    paddingHorizontal: 6,
    height: 17,
    borderRadius: 9,
  },
  tagText: { fontSize: 10.5, fontWeight: '800' as const },
  localShelf:{paddingTop:4,paddingBottom:8},
  localNote:{color:c.text2,fontSize:13,lineHeight:19,paddingHorizontal:3,paddingVertical:7},
  savedRow:{minHeight:62},
  localFilm:{width:42,height:42,borderRadius:10,alignItems:'center' as const,justifyContent:'center' as const},
  localMore:{minHeight:44,flexDirection:'row' as const,alignItems:'center' as const,gap:7,paddingHorizontal:4},
  empty: { alignItems: 'center' as const, gap: 8, paddingVertical: 26, paddingHorizontal: 20 },
  emptyText: { color: c.text2, fontSize: 12.5, textAlign: 'center' as const, lineHeight: 17 },
  actions: { flexDirection: 'row' as const, gap: 8, marginTop: 8 },
  action: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    minHeight:44,
    paddingVertical:4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
    paddingHorizontal: 8,
  },
  actionText: { color: c.text, fontSize: 13, fontWeight: '700' as const, flexShrink: 1 },
  foot: { color: c.text3, fontSize: 11.5, textAlign: 'center' as const, marginTop: 8 },
});
