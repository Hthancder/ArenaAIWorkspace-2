import { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { deviceArtwork, privateDeviceTrack } from '../../services/audio/devicePlayback';
import { rankQuick, recordingKey, quickPart, type HabitFile, type HabitResult } from '../../services/home/adaptiveQuick';
import { watchErasure } from '../../services/storage/listeningAccess';
import { LocalLibrary, type LocalFile } from '../../services/local/localLibrary';
import { T as UI } from '../../theme/ui';
import { DISPLAY_SERIF } from '../../constants/theme';
import { fitInk } from '../../services/ui/signature';
import type { Track } from '../../types/music';
import { QuickSleeve, QuickCover } from './QuickSleeve';
import { formatTimeSec } from '../HolySicIcons';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';
import { QuickPages, SectionHead } from './HomeParts';
import { useHomeMotionLock, exactHeight } from './useHomeMotionLock';

type FileRow = HabitFile & {uri?: string; stamp: string};

// Check only short-listed candidates. Do not resolve a missing file by name or fall back to a provider.
async function exists(row: FileRow): Promise<boolean> {
  try {
    const uri = row.local ? (await LocalLibrary.locate(row.track,true)).uri : row.uri;
    if (!uri) return false;
    if (Platform.OS === 'web') {
      if (!uri.startsWith('blob:')) return false;
      const response = await fetch(uri, {headers:{Range:'bytes=0-0'}});
      return response.ok && (await response.blob()).size > 0;
    }
    if (!uri.startsWith('file:')) return false;
    const file = new File(uri);
    return file.exists && file.size > 0;
  } catch { return false; }
}

type Props = {
  original: Track[]; local: LocalFile[]; featured?: Track; active: boolean; scrolling: boolean;
  onFold: () => void; rotate: () => void; turn: number; pageW: number; refresh: number;
};
type Snapshot = HabitResult & {online:boolean; stamps:Map<string,string>; refresh:string};
export function AdaptiveQuick({original, local, featured, active, scrolling, onFold, rotate, turn, pageW, refresh}:Props) {
  const {prefs, palette, saveAppearance, isOnline, networkReady, downloads, likedTracks, history, currentTrack,
    playTrack, isBlocked, showToast, setActiveTab} = useHolySic();
  const vi = prefs.language === 'vi';
  const [details, setDetails] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(16);
  const [checking, setChecking] = useState(false);
  const region = useRef<View>(null);
  const more = useRef<View>(null);
  const reasonHeight = useRef<number | undefined>(undefined);
  const horizontal = useHomeMotionLock(active,region);
  const [reading,setReading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [recheck, setRecheck] = useState(0);
  const [screenReader, setScreenReader] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [touching, setTouching] = useState(false);
  const saving = useRef(false);
  const action = useRef(0);
  const pageRequest = useRef(0);
  function dismiss(){
    action.current++;
    pageRequest.current++;
    setDetails(false);
    setChecking(false);
    setExpanded(false);
    setLimit(16);
  }
  const revision = useRef(0);
  const visit = useRef({online:false,key:''});
  const previous = useRef<unknown[]>([]);
  const marker = turn+':'+refresh+':'+recheck;
  const ready = networkReady && isOnline;
  const holding = scrolling || touching || horizontal.moving;
  const keys = useMemo(() => {
    const rows = new Map<string,FileRow>();
    for (const f of local) if (f.size>0 && f.track.localIdentity && LocalLibrary.pathFor(f.track)===f.path) {
      const receipt=f.meta.arrival;
      const known=receipt && typeof receipt.id==='string' && /^[a-z0-9-]{8,64}$/.test(receipt.id) &&
        receipt.at===f.meta.addedAt && Number.isSafeInteger(receipt.ordinal) && receipt.ordinal>=0;
      rows.set(recordingKey(f.track), {track:f.track, local:true, addedAt:f.meta.addedAt,
        batch:known?receipt.id:undefined, ordinal:known?receipt.ordinal:undefined,
        stamp:[f.path,f.size,f.mtime,f.track.localIdentity,f.meta.addedAt,known?receipt.id:null].join('|')});
    }
    for (const [id,d] of Object.entries(downloads)) {
      if (d.track.id!==id || !d.localUri || !(d.sizeBytes>0) || privateDeviceTrack(d.track) || d.track.exactAppleRecording) continue;
      rows.set(recordingKey(d.track), {track:d.track,local:false,addedAt:d.downloadedAt,uri:d.localUri,
        art:d.artworkLocalUri, stamp:[d.localUri,d.sizeBytes,d.downloadedAt].join('|')});
    }
    return rows;
  },[local,downloads]);
  const enabled = React.useCallback((t: Track) => {
    if (t.source==='local' || t.source==='offline' || t.source==='audius' || t.source==='deezer') return true;
    return Object.prototype.hasOwnProperty.call(prefs.enabledModules,t.source) &&
      prefs.enabledModules[t.source as keyof typeof prefs.enabledModules] === true;
  },[prefs.enabledModules]);
  useEffect(()=>{
    if (Platform.OS==='web') return;
    let alive=true;
    void AccessibilityInfo.isScreenReaderEnabled().then(v=>{if(alive)setScreenReader(v)}).catch(()=>{});
    const sub=AccessibilityInfo.addEventListener('screenReaderChanged',setScreenReader);
    return ()=>{alive=false;sub.remove()};
  },[]);
  // Removing a stale row also removes its Play, Like and More actions.
  // Keep keyboard focus in the section, without scrolling away from the gesture.
  const focused = useRef<HTMLElement | null>(null);
  React.useLayoutEffect(()=>{
    if(Platform.OS!=='web' || !active)return;
    const node=region.current as unknown as HTMLElement;
    if(!node?.addEventListener)return;
    const enter=(event:FocusEvent)=>{
      focused.current=event.target as HTMLElement;
      setReading(!!focused.current?.matches(':focus-visible') && focused.current!==(more.current as unknown as HTMLElement));
    };
    const leave=(event:FocusEvent)=>{
      if(!event.relatedTarget)return;
      focused.current=null;
      setReading(false);
    };
    node.addEventListener('focusin',enter);
    node.addEventListener('focusout',leave);
    return ()=>{
      node.removeEventListener('focusin',enter);
      node.removeEventListener('focusout',leave);
      focused.current=null;
      setReading(false);
    };
  },[active]);
  React.useLayoutEffect(()=>{
    if(Platform.OS==='web' && active && !details && focused.current && !focused.current.isConnected){
      focused.current=null;
      setReading(false);
      if(document.activeElement===document.body)(more.current as unknown as HTMLElement)?.focus({preventScroll:true});
    }
  });
  useEffect(()=>watchErasure(()=>{
    revision.current++;dismiss();previous.current=[];
    setSnapshot(undefined);setRecheck(v=>v+1);
  }),[]);
  useEffect(()=>{
    if(!active && details)dismiss();
  },[active,details]);
  useEffect(()=>{
    const token = ++revision.current;
    const stillCurrent = () => token===revision.current;
    if(!active) {visit.current.key='';previous.current=[];return;}
    // Returning connectivity must not move a row under a finger. Explicit refresh or a new visit releases the latch.
    if(!ready || !snapshot?.tracks.length || !visit.current.key || visit.current.key!==marker) visit.current={online:ready,key:marker};
    const online = ready && visit.current.online;
    if(holding || details || ((reading || screenReader) && snapshot?.refresh===marker && history.length>0 &&
      snapshot.online===online && snapshot.tracks.every(allowed))) return;
    const identity=[marker,online,history,likedTracks,keys,enabled,currentTrack,featured,isBlocked,
      original.map(recordingKey).join('\n')];
    if (identity.every((v,i)=>v===previous.current[i])) return;
    const now = Date.now();
    const input = {original,history,liked:likedTracks,online,blocked:isBlocked,enabled,current:currentTrack,featured,now};
    const compute = async () => {
      const rejected = new Set<string>(), checked = new Set<string>();
      for (;;) {
        if(!stillCurrent())return;
        const result = rankQuick({...input,files:[...keys.values()].filter(f=>!rejected.has(recordingKey(f.track))),
          enabled:t=>enabled(t) && !rejected.has(recordingKey(t))});
        const candidates = [...result.tracks,...result.fresh.slice(0,16)];
        const pending = [...new Set(candidates.map(recordingKey))].filter(k=>keys.has(k)&&!checked.has(k));
        const missing = (await Promise.all(pending.map(async k=>(await exists(keys.get(k)!)) ? '' : k))).filter(Boolean);
        if(!stillCurrent())return;
        pending.forEach(k=>checked.add(k));
        if(missing.length) {missing.forEach(k=>rejected.add(k));continue;}
        if(quickPart(Date.now())!==result.part) {setRecheck(v=>v+1);return;}
        const stamps = new Map<string,string>();
        for(const k of checked)if(!rejected.has(k))stamps.set(k,keys.get(k)!.stamp);
        previous.current=identity;
        setSnapshot({...result,stamps,online,refresh:marker});
        return;
      }
    };
    void compute();
    return ()=>{revision.current++};
    // snapshot is the last committed result, not an input. No work on playback-clock ticks.
  },[active,holding,details,reading,screenReader,marker,ready,original,history,likedTracks,keys,enabled,currentTrack,featured,isBlocked]);
  React.useLayoutEffect(()=>{
    setChecking(false);
    return ()=>{action.current++;pageRequest.current++;};
  },[active,keys,enabled,isBlocked,currentTrack,featured,ready]);
  const allowed = (t:Track) => {
    const k=recordingKey(t);
    if (!enabled(t) || isBlocked(t) || (currentTrack && k===recordingKey(currentTrack)) ||
        (featured && k===recordingKey(featured))) return false;
    if (snapshot?.stamps.has(k)) return keys.get(k)?.stamp===snapshot.stamps.get(k);
    return ready && visit.current.online && !!snapshot?.online && !privateDeviceTrack(t);
  };
  const offline = !ready || snapshot?.online===false || (!!snapshot && !visit.current.online);
  const slots = (snapshot?.tracks ?? []).map(t=>offline ?
    {...t,artworkUrl:deviceArtwork(t,keys.get(recordingKey(t))?.art)} : t);
  const tracks = slots.filter(allowed);
  const display = holding ? slots : tracks;
  const reason = offline
    ? tracks.length ? vi?'Có sẵn trên máy':'Available on device' : vi?'Chưa có bài nghe ngoại tuyến':'No offline songs yet'
    : snapshot?.reason==='hour' && history.length && tracks.length
      ? (vi?['Bạn hay nghe đêm khuya','Bạn hay nghe buổi sáng','Bạn hay nghe buổi chiều','Bạn hay nghe buổi tối']
            :['Your late-night rotation','Your morning rotation','Your afternoon rotation','Your evening rotation'])[snapshot.part]
      : snapshot?.reason==='new' ? vi?'Mới thêm':'Recently added' : vi?'Theo gợi ý hiện có':'Original suggestions';
  const play = async (t:Track) => {
    if(!active)return;
    const id=++action.current;
    const row=keys.get(recordingKey(t));
    if(!allowed(t))return;
    const valid=row ? await exists(row) : true;
    if(id!==action.current)return;
    if(!valid) {
      if(details)dismiss();
      showToast(vi?'Không tìm thấy tệp trên máy.':'File no longer available.');
      setRecheck(v=>v+1);
      return;
    }
    if(details)dismiss();
    // Offline thumbnails can clone a row. Playback needs the exact current
    // index object, not that display copy or a track inferred from its path.
    const originalRow = (display:Track) => {
      const file=keys.get(recordingKey(display));
      return file?.local ? file.track : display;
    };
    // Opening a specific import must not quietly enqueue unrelated Quick Picks.
    const scope = details ? fresh : tracks;
    const queue = (scope.includes(t)?scope:[t]).map(originalRow);
    await playTrack(originalRow(t),queue,0,undefined,undefined,'quick');
  };
  const disable = async () => {
    if(saving.current)return;
    saving.current=true;
    setFailed(false);
    const ok=await saveAppearance({homeLayout:{...prefs.homeLayout, habits:false}});
    saving.current=false;
    if (!ok)setFailed(true);
  };
  const fresh=snapshot?.fresh.slice(0,limit).filter(allowed) ?? [];
  const moreFresh = async () => {
    if (!snapshot || checking || !details || !expanded || !active) return;
    const request=++pageRequest.current;
    setChecking(true);
    const end=Math.min(limit+16,snapshot.fresh.length), next = snapshot.fresh.slice(limit,end);
    const checked=await Promise.all(next.map(async t=>{
      const row=keys.get(recordingKey(t));
      // A rescan may recreate the Track object. Match the exact local identity,
      // not its JS reference, and probe the current index entry before revealing it.
      return row?.local && row.batch===snapshot.batch && t.localIdentity &&
        row.track.localIdentity===t.localIdentity && await exists(row) ? row : undefined;
    }));
    if(request!==pageRequest.current)return;
    setSnapshot(current=>{
      if(current!==snapshot)return current;
      const stamps=new Map(current.stamps);
      for(const row of checked)if(row)stamps.set(recordingKey(row.track),row.stamp);
      return {...current,stamps};
    });
    setLimit(end);
    setChecking(false);
  };
  const {width,height,fontScale}=useWindowDimensions();
  const small=height<700 || width<360 || fontScale>1.25;
  const coverSize=height<440?74:small?100:Math.min(160,Math.round(width*.38));
  const tint='#F6A47F';
  const hasList=fresh.length>=3;
  const title=vi?'Chọn nhanh':'Quick picks';
  const heading=!offline && snapshot?.reason==='hour' && history.length && tracks.length
    ? (vi?['Nhạc đêm khuya','Nhạc buổi sáng','Nhạc buổi chiều','Nhạc buổi tối']
         :['Late night','Morning picks','Afternoon picks','Evening picks'])[snapshot.part]
    : reason;
  const listTitle=snapshot?.batch
    ? (expanded?(vi?'Cùng đợt nhập':'Imported together'):(vi?'Xem đợt nhập':'View import'))
    : (vi?'Mới thêm · 24 giờ qua':'Recently added · Last 24 hours');
  const ink=fitInk(palette.accent,UI.bg);
  return <>
    <SectionHead title={vi?['Chọn','nhanh']:['Quick','picks']} onToggle={onFold} accent={ink} vi={vi} wrapTitle
      right={display.length>1&&<Tap disabled={tracks.length<2} accessibilityRole="button" accessibilityLabel={vi?'Đổi gợi ý':'Shuffle picks'}
        feedback="opacity" onPress={rotate} style={{height:44,width:44,alignItems:'center',justifyContent:'center'}}>
        <Ionicons name="shuffle" size={22} color={UI.text2}/>
      </Tap>}/>
    <View ref={region} testID="hs-personal-c-picks" onTouchStart={()=>setTouching(true)} onTouchEnd={()=>setTouching(false)}
      onTouchCancel={()=>setTouching(false)}>
      <Tap ref={more} accessibilityRole="button" accessibilityLabel={reason} onPress={()=>{
        setExpanded(!!snapshot?.batch && hasList && !offline && snapshot.reason==='new');
        setDetails(true);
      }}
        onLayout={e=>{if(!holding)reasonHeight.current=exactHeight(more.current,e.nativeEvent.layout.height)}}
        accessibilityHint={vi?'Vì sao có gợi ý này?':'Why these picks?'}
        style={{minHeight:44,height:holding?reasonHeight.current:undefined,overflow:'hidden',marginHorizontal:20,marginTop:-10,marginBottom:6,flexDirection:'row',alignItems:'center',gap:5}}>
        <Text style={{fontSize:14,lineHeight:20,color:UI.text2,flexShrink:1}}>{reason}</Text>
        <Ionicons name="information-circle-outline" size={16} color={UI.text2}/>
      </Tap>
      {display.length ? <QuickPages key={turn} tracks={display} pageW={pageW} onPlay={play}
        allowed={allowed} motion={horizontal}/> : <Tap accessibilityRole="button"
        onPress={()=>offline?LocalLibrary.open():setActiveTab('search')}
        style={{minHeight:44,marginHorizontal:20,justifyContent:'center'}}>
        <Text style={{fontSize:16,color:ink}}>{offline?(vi?'Mở Nhạc trên máy':'Open local music'):
          vi?'Tìm bài hát để nghe':'Find a song to play'} ›</Text>
      </Tap>}
    </View>
    {details && <SheetModal visible onClose={dismiss} title={title} closeLabel={vi?'Đóng':'Close'}
      headerContent={<View style={{flexDirection:'row',alignItems:'center',paddingHorizontal:14,paddingBottom:4}}>
        <Tap accessibilityRole="button" accessibilityLabel={vi?'Đóng':'Close'} onPress={dismiss}
          style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}>
          <View style={{width:34,height:34,borderRadius:17,alignItems:'center',justifyContent:'center',backgroundColor:UI.fg(.08)}}>
            <Ionicons name="chevron-down" size={20} color={UI.text}/>
          </View>
        </Tap>
        <Text accessibilityRole="header" style={{flex:1,textAlign:'center',fontSize:17,color:UI.text,fontWeight:'600'}}>{title}</Text>
        <View style={{width:44}}/>
      </View>}>
      <ScrollView contentContainerStyle={{paddingBottom:40,alignItems:'center'}} showsVerticalScrollIndicator={false}>
        <View style={{width:'100%',maxWidth:560}}>
          <QuickSleeve track={hasList?fresh[0]:tracks[0]} size={coverSize} tint={tint}/>
          <View style={{paddingHorizontal:small?18:26,alignItems:'center',gap:7,marginTop:small?0:8,marginBottom:small?14:24}}>
            <Text accessibilityRole="header" style={{fontSize:small?28:36,letterSpacing:-.6,textAlign:'center',color:UI.text,
              fontWeight:'600',fontFamily:DISPLAY_SERIF}}>{heading}</Text>
            <Text style={{maxWidth:350,fontSize:15,lineHeight:21,textAlign:'center',color:UI.text2}}>{offline ?
              (vi?'Chỉ hiện tệp đã kiểm tra trên máy. Khi có mạng, kéo làm mới để đổi gợi ý.':'Only verified files on this device. Pull to refresh once online.')
              :snapshot?.batch && snapshot.reason==='new' ?
              (vi?'Chọn nhanh dành một chỗ cho bài mới trong 24 giờ sau khi nhập.':'Quick picks saves a spot for new music for 24 hours after import.')
              :snapshot?.reason==='hour' && history.length ?
              (vi?`Trong 28 ngày qua, bạn nghe nhạc giờ này vào ${snapshot.days} ngày khác nhau. Vì vậy, bạn sẽ thấy thêm những bài quen.`:
                `You listened at this hour on ${snapshot.days} different days in the last 28. Familiar songs appear alongside your original picks.`)
              :(vi?'Nghe nhạc cùng khung giờ ít nhất 3 ngày trong 28 ngày qua để thấy thêm những bài quen.':'Listen at this time on at least 3 days in 28 to see familiar songs here.')}</Text>
          </View>
          <View style={{paddingHorizontal:small?16:22}}>
            {hasList && <>
              <View style={{flexDirection:'row',alignItems:'center',gap:8,paddingVertical:small?6:12,borderTopWidth:1,borderTopColor:UI.fg(.10)}}>
                <Tap accessibilityRole="button" testID="quick-batch-toggle" accessibilityState={{expanded}}
                  feedback="opacity" onPress={()=>{pageRequest.current++;action.current++;setChecking(false);setExpanded(v=>!v)}}
                  style={{flex:1,minHeight:48,justifyContent:'center',gap:4}}>
                  <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
                    <Text style={{color:UI.text,fontWeight:'700',fontSize:19,letterSpacing:-.35,flexShrink:1}}>{listTitle}</Text>
                    <Ionicons name={expanded?'chevron-up':'chevron-down'} color={UI.text2} size={16}/>
                  </View>
                  <Text accessibilityLiveRegion="polite" style={{fontSize:14,color:UI.text2}}>
                    {vi?fresh.length+' bài'+(snapshot && limit<snapshot.fresh.length?' đang hiện':' trên máy'):
                      fresh.length+' songs'+(snapshot && limit<snapshot.fresh.length?' shown':' on device')}
                  </Text>
                </Tap>
                {expanded && <Tap accessibilityRole="button" accessibilityLabel={vi?'Phát '+fresh.length+' bài đang hiện':'Play '+fresh.length+' visible songs'}
                  testID="quick-play-visible" onPress={()=>play(fresh[0])}
                  style={{width:46,height:46,borderRadius:23,backgroundColor:tint,alignItems:'center',justifyContent:'center',paddingLeft:3}}>
                  <Ionicons name="play" color="#241411" size={22}/>
                </Tap>}
              </View>
              {expanded && <View testID="quick-batch-list">
                {fresh.map((t,i)=>{
                  const artist=t.artist && !/^(không rõ nghệ sĩ|unknown artist)$/i.test(t.artist.trim())?t.artist:'';
                  const meta=artist || t.qualityBadge?.split(' · ')[0];
                  const duration=t.durationSec>0 && Number.isFinite(t.durationSec)?formatTimeSec(t.durationSec):'';
                  return <Tap key={recordingKey(t)} accessibilityRole="button" onPress={()=>play(t)}
                    accessibilityLabel={[(vi?'Phát ':'Play ')+t.title,meta,duration].filter(Boolean).join(' · ')}
                    accessibilityHint={vi?'Phát danh sách đang hiện từ bài này':'Play the visible list from this song'}
                    style={{flexDirection:'row',alignItems:'center',gap:13,paddingVertical:small?6:9}}>
                    <QuickCover uri={deviceArtwork(t)} size={small?43:50} variant={i}/>
                    <View style={{flex:1,gap:3}}>
                      <Text numberOfLines={2} style={{fontSize:17,fontWeight:'600',letterSpacing:-.2,color:UI.text}}>{t.title}</Text>
                      {!!meta && <Text numberOfLines={1} style={{fontSize:14,color:UI.text2}}>{meta}</Text>}
                    </View>
                    {duration && fontScale<=1.35
                      ? <Text style={{fontSize:14,color:UI.text2,fontVariant:['tabular-nums']}}>{duration}</Text>
                      : <Ionicons name="play" color={UI.text2} size={16}/>}
                  </Tap>;
                })}
                {snapshot && limit<snapshot.fresh.length && <Tap accessibilityRole="button" disabled={checking} onPress={moreFresh}
                  style={{minHeight:46,alignItems:'center',justifyContent:'center'}}>
                  <Text style={{color:ink,fontSize:16}}>{checking?(vi?'Đang kiểm tra…':'Checking…'):(vi?'Xem thêm':'Show more')}</Text>
                </Tap>}
              </View>}
            </>}
            <View style={{marginTop:hasList?14:0,borderTopWidth:1,borderTopColor:UI.fg(.10),paddingTop:18,alignItems:'center'}}>
              <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
                <Ionicons name="lock-closed-outline" size={15} color={UI.text2}/>
                <Text style={{fontSize:14,color:UI.text2,flexShrink:1}}>{vi?'Chỉ phân tích trên thiết bị này':'Picks are calculated on this device'}</Text>
              </View>
              <Tap accessibilityRole="button" onPress={disable} feedback="opacity"
                accessibilityHint={vi?'Trở về danh sách gốc':'Restore the original picks'} style={{minHeight:46,justifyContent:'center'}}>
                <Text style={{color:fitInk(tint,UI.bg),fontSize:15,fontWeight:'600'}}>{vi?'Tắt theo thói quen':'Turn off listening habits'}</Text>
              </Tap>
              {failed && <Text accessibilityRole="alert" style={{color:UI.text}}>{vi?'Chưa lưu được. Hãy thử lại.':'Could not save. Try again.'}</Text>}
            </View>
          </View>
        </View>
      </ScrollView>
    </SheetModal>}
  </>;
}
