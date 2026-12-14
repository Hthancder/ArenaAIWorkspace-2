import { Ionicons } from '@expo/vector-icons';
import { File } from 'expo-file-system';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, ScrollView, Text, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { deviceArtwork, privateDeviceTrack } from '../../services/audio/devicePlayback';
import { rankQuick, recordingKey, quickPart, type HabitFile, type HabitResult } from '../../services/home/adaptiveQuick';
import { watchErasure } from '../../services/storage/listeningAccess';
import { LocalLibrary, type LocalFile } from '../../services/local/localLibrary';
import { T as UI } from '../../theme/ui';
import { DISPLAY_SERIF } from '../../constants/theme';
import { fitInk } from '../../services/ui/signature';
import type { Track } from '../../types/music';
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
        stamp:[f.path,f.size,f.mtime,f.track.localIdentity].join('|')});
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
    revision.current++;action.current++;previous.current=[];
    setSnapshot(undefined);setDetails(false);setRecheck(v=>v+1);
  }),[]);
  useEffect(()=>{
    if(!details){setExpanded(false);setLimit(16)}
  },[details]);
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
  useEffect(()=>()=>{action.current++},[active,keys,enabled,isBlocked,currentTrack,featured,ready]);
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
      showToast(vi?'Không tìm thấy tệp trên máy.':'File no longer available.');
      setRecheck(v=>v+1);
      return;
    }
    if(details)setDetails(false);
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
    if (!snapshot || checking) return;
    setChecking(true);
    const end=Math.min(limit+16,snapshot.fresh.length), next = snapshot.fresh.slice(limit,end);
    const checked=await Promise.all(next.map(async t=>{
      const row=keys.get(recordingKey(t));
      return row?.local && row.batch===snapshot.batch && row.track===t && await exists(row)?row:undefined;
    }));
    setSnapshot(current=>{
      if(current!==snapshot)return current;
      const stamps=new Map(current.stamps);
      for(const row of checked)if(row)stamps.set(recordingKey(row.track),row.stamp);
      return {...current,stamps};
    });
    setLimit(end);
    setChecking(false);
  };
  const ink=fitInk(palette.accent,UI.bg);
  return <>
    <SectionHead title={vi?['Chọn','nhanh']:['Quick','picks']} onToggle={onFold} accent={ink} vi={vi} wrapTitle
      right={display.length>1&&<Tap disabled={tracks.length<2} accessibilityRole="button" accessibilityLabel={vi?'Đổi gợi ý':'Shuffle picks'}
        feedback="opacity" onPress={rotate} style={{height:44,width:44,alignItems:'center',justifyContent:'center'}}>
        <Ionicons name="shuffle" size={22} color={UI.text2}/>
      </Tap>}/>
    <View ref={region} testID="hs-personal-c-picks" onTouchStart={()=>setTouching(true)} onTouchEnd={()=>setTouching(false)}
      onTouchCancel={()=>setTouching(false)}>
      <Tap ref={more} accessibilityRole="button" accessibilityLabel={reason} onPress={()=>setDetails(true)}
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
    {details && <SheetModal visible onClose={()=>setDetails(false)} title={vi?'Chọn nhanh':'Quick picks'} closeLabel={vi?'Đóng':'Close'}>
      <ScrollView contentContainerStyle={{padding:20,gap:16,paddingBottom:56}}>
        <Text accessibilityRole="header" style={{fontSize:27,color:UI.text,fontWeight:'600',fontFamily:DISPLAY_SERIF}}>{reason}</Text>
        <Text style={{fontSize:16,lineHeight:23,color:UI.text2}}>{offline ?
          (vi?'Chỉ hiện những bài đã kiểm tra trên máy. Khi có mạng, kéo làm mới để xem gợi ý khác.':'Only files checked on this device. Pull to refresh once online to see other picks.')
          :snapshot?.reason==='hour' && history.length ?
          (vi?`Trong 28 ngày qua, bạn nghe nhạc vào giờ này ở ${snapshot.days} ngày khác nhau. Chọn nhanh xen kẽ bài quen với gợi ý ban đầu.`:
            `You listened at this time on ${snapshot.days} different days in the last 28. Familiar songs are mixed with your original picks.`)
          :(vi?'Chọn nhanh sẽ ưu tiên bài quen khi bạn nghe cùng khung giờ ít nhất 3 ngày trong 28 ngày gần đây.':'A familiar song gets priority after listening at this time on at least 3 days in the past 28.')}</Text>
        <Text style={{fontSize:15,color:UI.text2}}>{vi?'Chỉ tính trên máy. Tắt để trở về danh sách gốc.':'Calculated on this device only. Turn off listening habits to restore the original picks.'}</Text>
        <Tap accessibilityRole="button" onPress={disable} style={{minHeight:48,justifyContent:'center'}}>
          <Text style={{color:ink,fontSize:17,fontWeight:'600'}}>{vi?'Tắt theo thói quen':'Turn off listening habits'}</Text>
        </Tap>
        {failed && <Text accessibilityRole="alert" style={{color:UI.text}}>{vi?'Chưa lưu được. Hãy thử lại.':'Could not save. Try again.'}</Text>}
        {fresh.length>=3 && <>
          <Tap accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(v=>!v)}
            style={{minHeight:48,borderTopWidth:1,borderTopColor:UI.fg(.14),flexDirection:'row',alignItems:'center',gap:12}}>
            <Text style={{color:UI.text,fontWeight:'600',fontSize:17,flex:1}}>{snapshot?.batch
              ? (vi?'Xem đợt nhập':'View import')
              : (vi?'Mới thêm · 24 giờ qua':'Recently added · Last 24 hours')}</Text>
            <Ionicons name={expanded?'chevron-up':'chevron-down'} color={UI.text2} size={17}/>
          </Tap>
          {expanded && <>
            {fresh.map(t=><Tap key={recordingKey(t)} accessibilityRole="button" onPress={()=>play(t)}
              accessibilityLabel={(vi?'Phát ':'Play ')+t.title+' · '+t.artist}
              style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:14}}>
              <Ionicons name="play" color={ink} size={16}/>
              <View style={{flex:1,gap:3}}>
                <Text style={{fontSize:16,color:UI.text}}>{t.title}</Text>
                <Text style={{fontSize:14,color:UI.text2}}>{t.artist}</Text>
              </View>
            </Tap>)}
            {snapshot && limit<snapshot.fresh.length && <Tap accessibilityRole="button" disabled={checking} onPress={moreFresh}
              style={{minHeight:44,justifyContent:'center'}}>
              <Text style={{color:ink,fontSize:16}}>{checking?(vi?'Đang kiểm tra…':'Checking…'):(vi?'Xem thêm':'Show more')}</Text>
            </Tap>}
          </>}
        </>}
      </ScrollView>
    </SheetModal>}
  </>;
}
