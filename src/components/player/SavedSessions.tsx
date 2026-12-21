import React,{useSyncExternalStore,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,FlatList,useWindowDimensions,KeyboardAvoidingView,Modal,Platform,ScrollView,Switch,Text,TextInput,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useHolySic} from '../../context/HolySicContext';
import {useUi} from '../../theme/ui';
import {fitInk} from '../../services/ui/signature';
import {DISPLAY_SERIF} from '../../constants/theme';
import {Tap} from '../ui/Tap';
import {ArtworkImage} from '../ArtworkImage';
import {sessionSource} from '../../services/playback/sessionMedia';
import {sessionDownload,sessionCopyMissing} from '../../services/playback/sessionCopy';
import {wiredResume,promoteUnpinned} from '../../services/home/wiredResume';
import {DEFAULT_HOME} from '../../services/home/homeLayout';
import {sameLocalFile} from '../../services/local/moveIdentity';
import {LocalLibrary,type LocalFile} from '../../services/local/localLibrary';
import {canSave,relinkLocal,keepOutgoing,pinSaved,liveRow,capture,inspect,replace,type Saved,type Capture} from '../../services/playback/savedSessions';
import type {Phase} from '../../services/playback/sessionTransfer';
import {StorageService} from '../../services/storage/storageService';
import {SessionFiles} from './SessionFiles';
import {SessionTracks} from './SessionTracks';
import {shelfNeedsRecovery,activeSavedId,forgetPlayback,isPlaybackForgotten,stageKeep,bindManualSave,holdProgress,currentShelf,bindSaved,changeShelf,refreshShelf,useShelf,verifyShelf} from '../../services/playback/sessionShelf';
import {origin} from '../../services/playback/playerLook';
import {useSpaceHold} from '../../services/spaces/runtime';

const row={flexDirection:'row',alignItems:'center',gap:10} as const;
const time=(value:number)=>[Math.floor(value/60),Math.floor(value%60)].map(n=>String(n).padStart(2,'0')).join(':');
function words(vi:boolean){
  const t=(a:string,b:string)=>vi?a:b;
  return {t,stash:t('Cất phiên','Save session'),title:t('Phiên đã cất','Saved sessions'),
    position:(s:Saved|Capture)=>t('Bài ','Track ')+(s.index+1)+'/'+s.queue.length+' · '+(s.queue[s.index]?.isLive?'LIVE':time(s.positionSec)),
    modes:(s:Saved|Capture)=>[s.shuffle?t('Trộn','Shuffle'):t('Theo thứ tự','In order'),
      s.repeat==='ONE'?t('Lặp một','Repeat one'):s.repeat==='ALL'?t('Lặp tất cả','Repeat all'):t('Không lặp','Repeat off')].join(' · ')};
}

function Action({title,run,main=false,danger=false,disabled=false,id,plain=false,icon}:{
  title:string;run:()=>void;main?:boolean;danger?:boolean;disabled?:boolean;id?:string;plain?:boolean;
  icon?:React.ComponentProps<typeof Ionicons>['name']}){
  const u=useUi(),{palette}=useHolySic();
  const ink=main?fitInk(palette.onAccent,palette.accent):danger?u.danger:plain?u.text2:u.text;
  return <Tap accessibilityRole="button" accessibilityLabel={title} testID={id} disabled={disabled} onPress={run}
    style={[row,{minHeight:main?51:46,borderRadius:15,justifyContent:'center',padding:plain?6:12,
      opacity:disabled?.45:1,backgroundColor:main?palette.accent:plain?'transparent':u.field}]}>
    {icon&&<Ionicons name={icon} color={ink} size={19}/>}
    <Text style={{flexShrink:1,textAlign:'center',color:ink,fontSize:16,fontWeight:plain?'500':'600'}}>{title}</Text>
  </Tap>;
}

// One musical identity in Queue, Save, Switch and the saved detail.
// Never resolve new artwork online just because a listener opened a snapshot.
function RecordLine({capture,index=capture.index,seek=capture.positionSec,current=false}:{
  capture:Saved|Capture;index?:number;seek?:number;current?:boolean}){
  const {prefs,downloads,palette}=useHolySic(),u=useUi();
  const {position}=words(prefs.language==='vi');
  const song=capture.queue[index];
  if(!song)return null;
  const copy=sessionDownload(song,downloads);
  const uri=current?song.artworkUrl:copy?.artworkLocalUri;
  const progress=!song.isLive&&!song.durationEstimated&&song.durationSec>0?Math.max(0,Math.min(1,seek/song.durationSec)):null;
  return <View style={[row,{gap:14}]}>
    <ArtworkImage trackId={copy?song.id:undefined} source={{uri}} fallbackSeed={song.id} style={{width:74,height:74,borderRadius:13}}/>
    <View style={{flex:1,gap:3}}>
      <Text style={{fontSize:19,fontWeight:'600',color:u.text}}>{song.title}</Text>
      <Text style={{color:u.text2,fontSize:15}} numberOfLines={2}>{[song.artist,song.album].filter(Boolean).join(' · ')}</Text>
      {progress!==null&&<View accessible={false} style={{backgroundColor:u.border,height:3,borderRadius:3,marginVertical:4}}>
        <View style={{width:(100*progress+'%') as `${number}%`,height:3,borderRadius:3,backgroundColor:palette.accent}}/>
      </View>}
      <Text style={{color:u.text2,fontSize:13,fontVariant:['tabular-nums']}}>
        {position({...capture,index,positionSec:seek})}{progress!==null?' / '+time(song.durationSec):''}
      </Text>
    </View>
  </View>;
}

function useDirectCheck(){
  const {prefs,downloads,isOnline,isBlocked}=useHolySic();
  return (track?:Saved['queue'][number])=>{
    if(!track||isBlocked(track))return false;
    if(track.source==='local')return LocalLibrary.getState().files.some(file=>sameLocalFile(track,file.track));
    if(sessionCopyMissing(track,downloads))return false;
    const row=track.isLive?liveRow(track,prefs.favoriteStations??[]):track;
    return !!row&&!!sessionSource(row,sessionDownload(row,downloads)?.localUri,isOnline,prefs.enabledModules);
  };
}
function Tile({s,open,play,compact=false}:{s:Saved;open:()=>void;play?:()=>void;compact?:boolean}){
  const {prefs,downloads}=useHolySic(),u=useUi(),{position,t}=words(prefs.language==='vi');
  const track=s.queue[s.index],d=new Date(s.updated);
  const canPlay=useDirectCheck(),direct=canPlay(track);
  const {width}=useWindowDimensions();
  const copy=sessionDownload(track,downloads);
  const prefix=compact?'home-saved-':'saved-';
  // An automatic session is usually named after its current track.
  const subtitle=(s.name.trim()===track.title.trim()?[track.artist,track.album]:[track.title,track.artist])
    .filter(Boolean).join(' · ');
  const identity=[s.name,subtitle,position(s)].filter(Boolean).join(' · ');
  return <View style={[row,{backgroundColor:u.card,paddingHorizontal:10,borderRadius:18,width:compact?Math.min(316,width-40):undefined,gap:4}]}>
    <Tap accessibilityRole="button" accessibilityLabel={identity}
      testID={prefix+s.id} onPress={open} style={[row,{paddingVertical:12,flex:1}]}>
      <ArtworkImage source={{uri:copy?.artworkLocalUri}} trackId={copy?track.id:undefined} fallbackSeed={track.id} style={{width:50,height:50,borderRadius:11}}/>
      <View style={{flex:1,gap:3}}>
        <View style={[row,{gap:4}]}>
          {s.pinned&&<Ionicons size={13} color={u.text2} name="pin"/>}
          <Text style={{flex:1,color:u.text,fontSize:16,fontWeight:'600'}} numberOfLines={1}>{s.name}</Text>
        </View>
        {!!subtitle&&<Text style={{color:u.text2,fontSize:14}} numberOfLines={1}>{subtitle}</Text>}
        <Text style={{color:u.text2,fontSize:12,fontVariant:['tabular-nums']}}>{s.automatic?t('Tự giữ · ','Auto · '):''}{position(s)} · {d.getDate()}/{d.getMonth()+1}</Text>
      </View>
    </Tap>
    {play&&direct?<Tap accessibilityRole="button" testID={prefix+'play-'+s.id}
      accessibilityLabel={t('Nghe tiếp ','Resume ')+identity} onPress={play}
      style={{width:46,height:46,borderRadius:23,alignItems:'center',justifyContent:'center',backgroundColor:u.text}}>
      <Ionicons size={20} color={u.bg} name="play" style={{marginLeft:2}}/>
    </Tap>:<Ionicons size={17} color={u.text2} name="chevron-forward"/>}
  </View>;
}

export function Sessions({place,headphones=false,scrolling=false,labelOnly=false,iconOnly=false}:{place:'queue'|'library'|'home';headphones?:boolean;scrolling?:boolean;labelOnly?:boolean;iconOnly?:boolean}){
  const {prefs,downloads,isOnline,isBlocked,currentTrack,history}=useHolySic(),{book,active}=useShelf(),u=useUi();
  const {t,stash,title}=words(prefs.language==='vi');
  const [open,show]=useState<string>();
  const [quick,resume]=useState(false);
  const others=book?.items.filter(s=>s.id!==active)??[];
  const home=place==='home';
  const queue=place==='queue';
  const [touching,setTouching]=useState(false);
  const previous=useRef<string | undefined>(undefined);
  const held=scrolling || touching || open!==undefined;
  const candidate=home && headphones && !isPlaybackForgotten() && !shelfNeedsRecovery()
    ? wiredResume.candidate(others,history,currentTrack,Date.now()):undefined;
  let preferred:string|undefined;
  if(candidate){
    const track=candidate.queue[candidate.index];
    const enabled=prefs.enabledModules[track.source as keyof typeof prefs.enabledModules];
    if(!isBlocked(track) && enabled!==false && (track.source==='local'
      ? LocalLibrary.getState().files.some(f=>f.size>0 && sameLocalFile(track,f.track))
      : !sessionCopyMissing(track,downloads)&&sessionSource(track,sessionDownload(track,downloads)?.localUri,isOnline,prefs.enabledModules)))preferred=candidate.id;
  }
  React.useLayoutEffect(()=>{if(!held)previous.current=preferred},[held,preferred]);
  const displayed=promoteUnpinned(others,held ? previous.current : preferred);
  return <>
    {home?((prefs.homeLayout?.showSessions??!book?.hidden)&&others.length>0&&<View style={{gap:8,paddingVertical:12}}>
      <View style={[row,{paddingHorizontal:20}]}>
        <Text accessibilityRole="header" style={{flex:1,color:u.text,fontFamily:DISPLAY_SERIF,fontSize:24,fontWeight:'600'}}>{t('Nghe tiếp','Continue listening')}</Text>
        <Tap accessibilityRole="button" style={{justifyContent:'center',minHeight:44}} onPress={()=>show('list')}>
          <Text style={{color:u.text2,fontSize:15}}>{t('Xem tất cả','See all')}  ›</Text>
        </Tap>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:10,paddingHorizontal:20}}
        onTouchStart={()=>setTouching(true)} onTouchEnd={()=>setTouching(false)} onTouchCancel={()=>setTouching(false)}
        onMomentumScrollBegin={()=>setTouching(true)} onMomentumScrollEnd={()=>setTouching(false)}>
        {displayed.slice(0,3).map(s=><Tile key={s.id} s={s} compact open={()=>show(s.id)} play={()=>{resume(true);show(s.id)}}/>)}
      </ScrollView>
    </View>):<Tap accessibilityRole="button" testID={'sessions-'+place} accessibilityLabel={queue?stash:title}
      onPress={()=>show(queue?'save':'list')} style={[row,{minHeight:46,gap:queue?4:10,flexShrink:queue?1:0,paddingHorizontal:queue?2:16},queue&&iconOnly&&{minWidth:44,justifyContent:'center'}]}>
      {(!queue||!labelOnly||iconOnly)&&<Ionicons name="albums-outline" size={queue?18:21} color={queue?'#FFF':u.text}/>}
      {(!queue||!iconOnly)&&<Text style={{color:queue?'#FFF':u.text,fontSize:queue?13:16,flexShrink:1,fontWeight:'600'}}>{queue?stash:title}</Text>}
      {!queue&&<Text style={{flex:1,color:u.text2,textAlign:'right'}}>{book?.items.length??''}  ›</Text>}
    </Tap>}
    {open!==undefined&&<Panel start={open} quick={quick} close={()=>{resume(false);show(undefined)}}/>}
  </>;
}

// A listener in the player should not have to open a save form or leave
// playback just to resume a different queue. Reuse the same transfer path.
export function useOtherSavedListeningSessions(){
  const {book,active}=useShelf();
  return !!book?.items.some(it=>it.id!==active);
}
export function QueueSessions({onSwitch}:{onSwitch:()=>void}){
  const {prefs}=useHolySic(),{book,active}=useShelf(),u=useUi();
  const [open,show]=useState(false);
  if(!open&&!book?.items.some(s=>s.id!==active))return null;
  return <>
    <Tap testID="queue-switch-session" accessibilityRole="button" onPress={()=>show(true)}
      style={[row,{gap:9,minHeight:44,paddingVertical:5}]}>
      <Ionicons name="albums-outline" size={20} color={u.icon}/>
      <Text style={{fontSize:15,fontWeight:'700',color:u.text,flexShrink:1}}>
        {prefs.language==='vi'?'Đổi phiên nghe':'Switch sessions'}
      </Text>
    </Tap>
    {open&&<Panel start="list" quick={false} close={()=>show(false)} onSwitch={onSwitch}/>}
  </>;
}

function Panel({start,close,quick,onSwitch}:{start:string;close:()=>void;quick:boolean;onSwitch?:()=>void}){
  const {prefs,saveAppearance,queue,queueIndex,queuePlaybackToken,captureSession,openSavedSession,playlists,currentTrack,
    isBuffering,ambient,showToast,sleepEndOfTrack,downloads}=useHolySic();
  const {book,active,failed}=useShelf();
  const u=useUi(),insets=useSafeAreaInsets(),{t,stash,position,modes,title}=words(prefs.language==='vi');
  useEffect(holdProgress,[]);
  const [page,go]=useState(start);
  const [confirm,ask]=useState<'delete'|'replace'|'forget'|'switch'>();
  const [busy,setBusy]=useState(false),lock=useRef(false),live=useRef(true);
  const [phase,setPhase]=useState<Phase>();
  const request=useRef<AbortController|undefined>(undefined);
  const generation=useRef(0);
  const [retarget,setRetarget]=useState(false);
  const [choosing,setChoosing]=useState(false);
  const kept=useRef<string|undefined>(undefined);
  const [target,select]=useState<number>();
  const [picking,pick]=useState(false);
  const local=useSyncExternalStore(LocalLibrary.subscribe,LocalLibrary.getState,LocalLibrary.getState);
  const [repair,locate]=useState<number>();
  const [candidate,previewFile]=useState<LocalFile>();
  const [query,search]=useState('');
  const [importing,setImporting]=useState(false);
  const fileIds=React.useMemo(()=>new Map(local.files.map(f=>[f.track.id,f.track])),[local.files]);
  const matches=React.useMemo(()=>{
    if(repair===undefined)return [];
    const term=query.trim().toLowerCase();
    return local.files.filter(f=>canSave(f.track)&&(!term||
      [f.path,f.track.title,f.track.artist].some(field=>field?.toLowerCase().includes(term))));
  },[repair,local.files,query]);
  const [restart,fromStart]=useState(false);
  const [review,reviewMissing]=useState<{indices:number[];keep:boolean;auto:boolean}>();
  useEffect(()=>{live.current=true;return ()=>{live.current=false;request.current?.abort()}},[]);
  useSpaceHold();
  const [error,fail]=useState('');
  const [owner]=useState(()=>({queue,queueIndex,token:queuePlaybackToken()}));
  const [preview]=useState(()=>captureSession(queue,queueIndex,owner.token));
  const [attached]=useState(active);
  const [draft,setDraft]=useState(()=>{
    const linked=book?.items.find(s=>s.id===(start==='save'?active:start));
    const entry=queue[queueIndex];
    return (linked?.name||playlists.find(p=>p.id===origin(entry)?.playlist)?.name||entry?.album||entry?.title||'').slice(0,64);
  });
  const [editing,edit]=useState(false);
  const [editName,setEditName]=useState(draft);
  const name=page==='save'?draft:editName;
  const [substitute,choose]=useState<string>();
  const saved=book?.items.find(s=>s.id===page);
  const linked=book?.items.find(s=>s.id===attached);
  const range=React.useMemo(()=>preview?inspect(preview.queue,preview.index):undefined,[preview]);
  const stale=owner.queue!==queue||owner.queueIndex!==queueIndex||owner.token!==queuePlaybackToken();
  const changed=t('Hàng chờ đã đổi. Hãy mở lại để kiểm tra.','Queue changed. Reopen to review.');
  const unavailable=t('Nguồn chưa sẵn sàng. Kiểm tra tệp, kết nối và danh sách chặn.','Source unavailable. Check files, connectivity and blocked tracks.');
  const note=(value:string)=><Text style={{color:u.text2,fontSize:14,lineHeight:20}}>{value}</Text>;
  const heading=(value:string)=><Text style={{fontFamily:DISPLAY_SERIF,color:u.text,fontSize:23,fontWeight:'600'}}>{value}</Text>;
  const input=<TextInput autoFocus={editing} value={name} accessibilityLabel={t('Tên phiên','Session name')} onChangeText={page==='save'?setDraft:setEditName} maxLength={64}
    placeholder={t('Tên phiên','Session name')} placeholderTextColor={u.text2} selectTextOnFocus
    style={{color:u.text,fontSize:18,borderRadius:14,minHeight:48,backgroundColor:u.field,paddingHorizontal:14}}/>;
  async function run(task:()=>Promise<void>,replacement=false){
    if(lock.current&&!replacement)return;
    const turn=++generation.current;
    lock.current=true;setBusy(true);fail('');
    try{await task()}catch(e){
      if(!live.current||turn!==generation.current)return;
      const msg=e instanceof Error?e.message:'';
      fail(msg==='full'?t('Đã đủ 12 phiên. Hãy chọn một phiên để thay.','All 12 slots are full. Choose a replacement.'):
        msg==='stale'?t('Phiên đã thay đổi. Đóng rồi mở lại để xem bản mới.','Sessions changed. Reopen for the latest copy.'):
        t('Chưa xác nhận được bản lưu. Kiểm tra dung lượng rồi thử lại.','Could not confirm save. Check free space and retry.'));
      if(msg==='stale')void refreshShelf();
    }finally{
      if(turn===generation.current){lock.current=false;if(live.current)setBusy(false)}
    }
  }
  const back=()=>{
    if(lock.current){
      if(phase==='checking')request.current?.abort();
      return;
    }
    fail('');
    if(candidate){previewFile(undefined);return}
    if(repair!==undefined){locate(undefined);return}
    if(editing&&saved){setEditName(saved.name);edit(false);return}
    if(review){reviewMissing(undefined);return}
    if(picking){pick(false);return}
    if(page==='backup'){go('list');return}
    if(confirm){ask(undefined);choose(undefined)}
    else if(start==='save'&&page!==start&&page!=='list')go('list');
    else if(page!==start)go(start);
    else close();
  };
  const list=()=>{go('list');ask(undefined);select(undefined);fromStart(false);pick(false);fail('')};
  function store(old?:Saved){
    if(!book)return;
    void run(async()=>{
      const c=captureSession(owner.queue,owner.queueIndex,owner.token);
      if(!c){fail(changed);return}
      const item=capture(c,name,old);
      await LocalLibrary.attest(item.queue);
      if(!captureSession(owner.queue,owner.queueIndex,owner.token))throw Error('stale');
      await changeShelf(book,replace(book,item));
      if(captureSession(owner.queue,owner.queueIndex,owner.token))bindManualSave(item.id);
      if(live.current){close();showToast(t('Đã cất phiên','Session saved'))}
    });
  }
  const selected=saved?.queue[saved.index];
  const ending=!!selected&&!selected.durationEstimated&&selected.durationSec>0&&selected.durationSec-saved!.positionSec<2;
  const needsReview=!!range&&(range.outside>0||range.omitted>0);
  const portion=range&&!range.blocked?(
    t('Cất ','Keep ')+range.count+t(' bài · Dòng ',' tracks · Rows ')+(range.start+1)+'–'+range.end+'/'+owner.queue.length+
    (range.outside?t(' · Ngoài đoạn ',' · Outside range ')+range.outside:'')+
    (range.omitted?t(' · Không lưu được ',' · Unsupported ')+range.omitted:'')):'';
  const fullManual=(book?.items.filter(x=>!x.automatic).length??0)>=12;
  const chosen=target??saved?.index??0;
  const other=!!saved&&chosen!==saved.index;
  const canPlay=useDirectCheck(),direct=canPlay(saved?.queue[chosen]);
  const absent=(i:number)=>saved?.queue[i]?.source==='local'&&local.ready&&!local.scanning&&
    !sameLocalFile(saved.queue[i],fileIds.get(saved.queue[i].id));
  const missingCopy=(i:number)=>{
    const row=saved?.queue[i];
    return !!row&&sessionCopyMissing(row,downloads);
  };
  const startRepair=(i:number)=>{
    fail('');ask(undefined);edit(false);reviewMissing(undefined);pick(false);
    locate(i);previewFile(undefined);search('');
  };
  const oldFile=repair!==undefined?saved?.queue[repair]:undefined;
  const relink=()=>run(async()=>{
    if(!book||!saved||!candidate||repair===undefined||!oldFile)return;
    const latest=LocalLibrary.getState();
    if(latest.scanning||!latest.files.includes(candidate)||!LocalLibrary.fileUri(candidate.path)||
        !await LocalLibrary.verifyLocal(candidate.track)||latest.files!==LocalLibrary.getState().files){
      fail(t('Tệp đã đổi. Hãy chọn lại.','File changed. Select it again.'));return;
    }
    await LocalLibrary.attest([candidate.track]);
    const fixed=relinkLocal(saved,new Map([[oldFile.id,candidate.track]]),repair);
    await changeShelf(book,{...book,items:book.items.map(item=>item===saved?fixed:item)});
    previewFile(undefined);locate(undefined);
    showToast(t('Đã nối lại tệp cho một dòng','Reconnected one saved row'));
  });
  const importFiles=async()=>{
    if(importing)return;
    setImporting(true);fail('');
    try{
      if(await LocalLibrary.importFromPicker(''))search('');
    }catch{fail(t('Không nhập được tệp. Hãy thử lại.','Could not import file. Try again.'))}
    finally{setImporting(false)}
  };
  const [play,setPlay]=useState(false);
  function switchSession(keep:boolean,destination=chosen,reset=restart||ending||other,accepted?:number[],immediate=play,auto=false,replacement?:Saved){
    const saved=replacement??book?.items.find(s=>s.id===page);
    if(!saved||!book||replacement&&(!retarget||stale||!request.current))return;
    if(replacement){
      go(replacement.id);select(undefined);fromStart(false);setEditName(replacement.name);
    }
    setRetarget(auto&&!accepted);
    setChoosing(false);
    void run(async()=>{
      if(stale){fail(changed);return}
      reviewMissing(undefined);
      const ctrl=new AbortController();
      request.current=ctrl;
      let snapshot=book;
      let outgoing=owner;
      let activeId=attached;
      try{
        const result=await openSavedSession(saved,owner.queue,owner.queueIndex,owner.token,destination,reset,{
          signal:ctrl.signal,accepted,play:immediate,automatic:auto,
          reviewMissing:indices=>reviewMissing({indices,keep,auto}),
          stage:v=>{if(live.current&&request.current===ctrl)setPhase(v)},
          rebase:fresh=>{
            const next=currentShelf();
            // Never reuse "discard A" or "save A" consent for a new owner.
            if(keep&&!auto||!next||auto&&!next.autoKeep||!next.items.includes(saved))return false;
            outgoing=fresh;
            activeId=next.items.find(x=>x.id===activeSavedId())?.id;
            if(!activeId||activeId===saved.id)return false;
            snapshot=next;
            return true;
          },
          valid:()=>live.current&&currentShelf()===snapshot&&snapshot.items.includes(saved),
          verify:()=>verifyShelf(snapshot),
          keep:keep?async()=>{
            const c=captureSession(outgoing.queue,outgoing.queueIndex,outgoing.token);
            if(!c)throw Error('stale');
            const previous=snapshot.items.find(x=>x.id===(kept.current??activeId));
            if(previous?.id===saved.id)throw Error('stale');
            if(auto){
              const {next,item}=keepOutgoing(snapshot,c,previous?.id,prefs.resumeQueue,saved.id);
              return stageKeep(snapshot,next,item);
            }
            // A reviewed partial window is a new manual save, not permission
            // to silently replace all rows in the original saved copy.
            const a=capture(c,previous?.name||c.queue[c.index].title,needsReview&&!kept.current?undefined:previous);
            await LocalLibrary.attest(a.queue);
            if(!captureSession(outgoing.queue,outgoing.queueIndex,outgoing.token))throw Error('stale');
            await changeShelf(snapshot,replace(snapshot,a));
            const next=currentShelf();
            if(!next||!next.items.includes(a))throw Error('stale');
            snapshot=next;
            kept.current=a.id;
            if(captureSession(owner.queue,owner.queueIndex,owner.token))bindSaved(a.id);
          }:undefined,
        });
        if(!live.current||request.current!==ctrl)return;
        if(result==='opened'){
          close();
          onSwitch?.();
          if(!immediate)showToast(t('Đã mở · Nhấn phát để nghe','Opened · Press play to listen'));
        }else if(result==='missing')return;
        else if(result==='unknownSource'){
          ask(undefined);
          fail(t('Chưa xác minh được đúng bản thu. Bạn có thể mở ở trạng thái tạm dừng.','Recording not verified. You can open the queue paused.'));
        }else if(result==='damaged'){
          ask(undefined);
          fail(t('Không đọc được tệp. Hãy kiểm tra lại hoặc chọn bài khác.','Cannot read this file. Check it or choose another track.'));
        }else if(result==='disk')throw Error('disk');
        else if(result==='uncertain')fail(t('Không xác nhận được mốc khôi phục. Hãy cất lại phiên đang nghe.','Recovery point unconfirmed. Save the current queue again.'));
        else if(result==='range'||result==='unavailable'){
          ask(undefined);
          if(result==='range')fromStart(true);
          fail(result==='range'?t('Tệp ngắn hơn mốc đã cất. Có thể mở từ đầu hoặc chọn bài khác.','Saved time exceeds file length. Restart or choose another track.'):unavailable);
        }else if(result!=='cancelled')fail(result==='timer'?t('Tắt hẹn giờ cuối bài trước khi chuyển.','Cancel the end-of-track timer first.'):changed);
      }finally{
        if(request.current===ctrl){
          request.current=undefined;
          if(live.current){setPhase(undefined);setRetarget(false);setChoosing(false)}
        }
      }
    },!!replacement);
  }
  function begin(index=chosen,reset=other||restart||ending,immediate=false){
    edit(false);setPlay(immediate);
    fail('');pick(false);select(index);fromStart(reset);
    if(currentTrack&&!isPlaybackForgotten()&&book?.autoKeep&&prefs.resumeQueue&&preview&&!needsReview&&!range?.blocked&&
        saved&&saved.id!==linked?.id&&saved.id!==kept.current)
      switchSession(true,index,reset,undefined,immediate,true);
    else if(currentTrack)ask('switch');
    else switchSession(false,index,reset,undefined,immediate);
  }
  // Consume the explicit play button once, never on a shelf refresh or modal remount.
  const pendingQuick=useRef(quick);
  useEffect(()=>{
    if(!pendingQuick.current)return;
    if(!direct||absent(chosen)||ending||stale||sleepEndOfTrack||isBuffering){pendingQuick.current=false;return}
    const timer=setTimeout(()=>{pendingQuick.current=false;begin(chosen,false,true)},0);
    return ()=>{clearTimeout(timer);if(!live.current)request.current?.abort()};
  },[page]);
  const current=preview?.queue[preview.index];
  const description=preview&&current&&<RecordLine capture={preview} current/>;
  const items=book?.items??[];
  // A new request may replace a slow probe. Once exclusive, the transfer
  // queue keeps only the latest request. Never reuse an explicit save,
  // discard or missing-row decision for an unrelated destination.
  const alternatives=retarget&&phase&&!stale&&book?.autoKeep ? items.filter(s=>{
    if(s===saved||s.id===attached)return false;
    const row=s.queue[s.index];
    if(!row||(!row.durationEstimated&&row.durationSec>0&&row.durationSec-s.positionSec<2))return false;
    return s.queue.every(r=>r.isLive?!!liveRow(r,prefs.favoriteStations??[])?.streamUrl:
      r.source==='local'?sameLocalFile(r,fileIds.get(r.id)):!sessionCopyMissing(r,downloads));
  }):[];
  const tiles=page!=='list'?[]:(onSwitch?items.filter(s=>s.id!==active):items).map(s=>{
    const selectSession=(play:boolean)=>{
      pendingQuick.current=play;
      go(s.id);select(undefined);fromStart(false);setEditName(s.name);
    };
    return <Tile key={s.id} s={s} open={()=>selectSession(false)} play={()=>selectSession(true)}/>;
  });
  const manual=items.filter(x=>!x.automatic);
  const full=manual.length>=12;
  const autoLabel=t('Tự giữ khi thay hàng chờ','Keep previous queues');
  const closeRoot=page===start&&repair===undefined&&!confirm&&!picking&&!review&&!editing;
  const nav=<Tap testID="session-back" disabled={busy&&phase!=='checking'}
    accessibilityLabel={phase==='checking'?t('Hủy kiểm tra','Cancel check'):closeRoot?t('Đóng','Close'):t('Quay lại','Back')}
    accessibilityRole="button" onPress={back} style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}>
    <Ionicons name={closeRoot?'close':'chevron-back'} size={23} color={u.text}/>
  </Tap>;
  const pin=(discard?:Saved)=>run(async()=>{
    if(!book||!saved)return;
    await changeShelf(book,pinSaved(book,saved,discard));
    ask(undefined);choose(undefined);
  });
  return <Modal visible transparent animationType={ambient.reduceMotion?'none':'fade'} statusBarTranslucent onRequestClose={back}>
    <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={{flex:1,justifyContent:'flex-end',alignItems:'center',backgroundColor:u.scrim,paddingTop:insets.top+15}}>
      <View accessibilityViewIsModal style={{maxHeight:'100%',height:picking&&saved&&saved.queue.length>6?620:undefined,width:'100%',maxWidth:540,backgroundColor:u.sheet,borderTopLeftRadius:28,borderTopRightRadius:28,paddingBottom:insets.bottom+12}}>
        <View style={[row,{paddingLeft:closeRoot?20:8,paddingRight:12,paddingVertical:9,gap:3}]}>
          {!closeRoot&&nav}
          <Text accessibilityRole="header" style={{color:u.text,fontSize:20,fontWeight:'600',flex:1}}>
            {picking?t('Nghe từ bài nào?','Start from which track?'):onSwitch?t('Đổi phiên nghe','Switch sessions'):
              editing?t('Đổi tên phiên','Rename session'):page==='save'?stash:page==='backup'?t('Sao lưu phiên','Session backups'):title}
          </Text>
          {closeRoot&&nav}
        </View>
        {!!error&&<Text accessibilityLiveRegion="polite" style={{paddingHorizontal:20,color:u.danger,fontSize:15}}>{error}</Text>}
        {oldFile&&repair!==undefined&&saved?candidate?
          <ScrollView contentContainerStyle={{padding:18,gap:14}}>
            {heading(t('Nối lại tệp?','Reconnect file?'))}
            {note(t('Dòng ','Row ')+(repair+1)+' · '+saved.name)}
            <View style={{gap:6}}>
              {note(oldFile.id.slice(3))}
              <Ionicons name="arrow-down" size={18} color={u.text2}/>
              <Text style={{fontSize:17,fontWeight:'600',color:u.text}}>{candidate.track.title}</Text>
              {note(candidate.path)}
              {note([candidate.track.artist,candidate.track.durationSec>0?time(candidate.track.durationSec):'',
                (candidate.size/1048576).toFixed(1)+' MB'].filter(Boolean).join(' · '))}
            </View>
            {note(t('Chỉ đổi dòng này trong phiên đã cất. Giữ mốc nghe và hàng chờ đang mở.','Only this saved row changes. Playback position and the open queue stay intact.'))}
            {repair===saved.index&&candidate.track.durationSec>0&&candidate.track.durationSec<=saved.positionSec&&
              note(t('Tệp ngắn hơn mốc nghe. Khi mở, hãy chọn phát từ đầu.','File shorter than the saved position. Start from the beginning when opening.'))}
            <Action id="session-link" main disabled={busy||local.scanning} title={t('Xác nhận tệp này','Use this file')} run={relink}/>
            <Action title={t('Hủy','Cancel')} run={back}/>
          </ScrollView>:<>
            <View style={{paddingHorizontal:18,paddingTop:4,gap:8}}>
              {heading(t('Tìm lại tệp','Locate file'))}
              {note((repair+1)+' · '+oldFile.id.slice(3))}
              <TextInput accessibilityLabel={t('Tìm trong tệp trên máy','Search local files')} value={query} onChangeText={search}
                autoCorrect={false} placeholder={t('Tên bài, nghệ sĩ hoặc thư mục','Title, artist or folder')} placeholderTextColor={u.text2}
                style={{color:u.text,backgroundColor:u.field,borderRadius:12,minHeight:44,paddingHorizontal:12,fontSize:16}}/>
            </View>
            <FlatList data={matches} keyboardShouldPersistTaps="handled" keyExtractor={file=>file.path}
              contentContainerStyle={{paddingHorizontal:18,paddingVertical:8}} initialNumToRender={8}
              ListEmptyComponent={note(local.scanning?t('Đang quét…','Scanning…'):t('Không tìm thấy tệp trên máy.','No local files found.'))}
              renderItem={({item})=><Tap accessibilityRole="button" onPress={()=>previewFile(item)}
                style={[row,{minHeight:62,paddingVertical:8}]}>
                <Ionicons name="musical-note" color={u.text2} size={18}/>
                <View style={{flex:1,gap:3}}><Text style={{color:u.text,fontSize:16,fontWeight:'600'}}>{item.track.title}</Text>{note(item.path)}</View>
                <Ionicons name="chevron-forward" color={u.text2} size={16}/>
              </Tap>}/>
            <View style={{paddingHorizontal:18,paddingBottom:12,gap:6}}>
              <Action id="session-import" disabled={importing||local.scanning} title={t('Nhập tệp vào Thư viện','Import into Library')} run={importFiles}/>
              {note(t('Bản nhập vẫn ở Thư viện nếu bạn hủy nối tệp.','Imported files remain in your Library if you cancel.'))}
            </View>
          </>:picking&&saved?<SessionTracks saved={saved} chosen={chosen} absent={absent} unavailable={missingCopy} direct={canPlay}
          disabled={stale?changed:sleepEndOfTrack?t('Tắt hẹn cuối bài trước khi đổi phiên.','Cancel the end-of-track timer before switching.'):
            isBuffering?t('Đang mở bài…','Loading track…'):undefined} choose={(index,immediate)=>{
            if(absent(index))startRepair(index);
            else if(missingCopy(index)){select(index);fromStart(true);pick(false);fail('')}
            else begin(index,true,immediate);
          }}/>:<ScrollView key={page+confirm} keyboardShouldPersistTaps="handled" pointerEvents={busy&&!phase?'none':'auto'} contentContainerStyle={{padding:18,gap:12}}>
          {phase?<View style={{gap:12,paddingBottom:18}}>
            <ActivityIndicator color={u.text}/>
            <Text accessibilityLiveRegion="polite" style={{color:u.text,fontSize:17,fontWeight:'600'}}>
              {phase==='checking'?t('Đang kiểm tra bài…','Checking track…'):phase==='saving'?t('Đang lưu vị trí…','Saving position…'):t('Đang đổi phiên…','Switching sessions…')}
            </Text>
            {saved&&heading(saved.name)}
            {note(phase==='checking'?t('Bài đang nghe vẫn được giữ. Bấm quay lại để hủy.','Current playback stays active. Go back to cancel.'):t('Đang xác nhận vị trí nghe.','Confirming playback position.'))}
            {!!alternatives.length&&(choosing ? alternatives.map(s=>
              <Action key={s.id} id={'session-next-'+s.id}
                title={(play?t('Nghe tiếp ','Resume '):t('Mở tạm dừng · ','Open paused · '))+s.name+' · '+position(s)}
                run={()=>switchSession(true,s.index,false,undefined,play,true,s)}/>) :
              <Action id="session-choose-next" title={t('Chọn phiên khác','Choose another session')} run={()=>setChoosing(true)}/>)}
          </View>:!book?(failed?<>{note(t('Không đọc được danh sách. Dữ liệu gốc vẫn được giữ.','Cannot read sessions. Original data retained.'))}
            <Action title={t('Đọc lại','Reload')} run={()=>void refreshShelf()}/></>:note(t('Đang mở…','Loading…'))):
          confirm==='forget'||confirm==='delete'?<>
            {heading(confirm==='forget'?t('Quên mọi phiên?','Forget all sessions?'):t('Xóa phiên này?','Delete this session?'))}
            {note(t('Bài đang nghe, playlist và tệp nhạc vẫn giữ nguyên.','Playback, playlists and music files stay intact.'))}
            <Action danger title={t('Xác nhận xóa','Confirm deletion')} run={()=>run(async()=>{
              if(confirm==='forget'){
                await verifyShelf(book);
                await forgetPlayback(StorageService.forgetSession);
              }
              await changeShelf(book,{...book,items:confirm==='forget'?[]:items.filter(s=>s.id!==page)});list();
            })}/>
            <Action title={t('Hủy','Cancel')} run={back}/>
          </>:confirm==='replace'?<>
            {note(t('Chọn phiên sẽ bị thay. Không có phiên nào tự bị xóa.','Choose a session to overwrite. Nothing is removed automatically.'))}
            {substitute?<Action danger title={t('Thay ','Overwrite ')+items.find(s=>s.id===substitute)?.name}
              run={()=>saved?pin(manual.find(s=>s.id===substitute)):store(manual.find(s=>s.id===substitute))}/>:manual.map(s=><Tile key={s.id} s={s} open={()=>choose(s.id)}/>)}
            <Action title={t('Hủy','Cancel')} run={back}/>
          </>:page==='save'?<>
            {description}
            {preview&&note(modes(preview))}
            <View style={{gap:6,marginTop:6}}>
              {note(t('Tên phiên','Session name'))}
              {input}
              {note(t('Mốc nghe được lưu khi bạn bấm Cất.','Your position is saved when you confirm.'))}
            </View>
            {!prefs.resumeQueue&&note(t('Nhớ hàng chờ đang tắt. Chỉ lưu khi bạn bấm Cất.','Queue memory is off. Only manual saves are kept.'))}
            {preview?.queue.some(r=>r.isLive)&&note(t('Để mở lại radio, hãy lưu đài vào mục yêu thích.','Save stations to Favorites to reopen live radio.'))}
            {needsReview&&portion&&note(portion)}
            {stale||!preview||range?.blocked?note(stale?changed:t('Chưa thể cất dòng hiện tại. Chọn bài khác hoặc đợi tải xong.','Cannot save this row. Choose another track or wait for loading.')):<>
              <Action id="session-save" main icon="bookmark-outline"  disabled={!name.trim()||isBuffering} title={needsReview?t('Đồng ý cất phần còn lại','Save the indicated portion'):linked?t('Cất lại','Update session'):stash}
                run={()=>full&&(!linked||linked.automatic)?ask('replace'):store(linked)}/>
              {linked&&<Action title={t('Cất bản khác','Save a copy')} disabled={!name.trim()} run={()=>full?ask('replace'):store()}/>}
            </>}
            {!!items.length&&<Action title={title} run={list}/>}
          </>:page==='backup'?<SessionFiles book={book} run={run} done={list}/>:page==='list'&&onSwitch?<>{tiles.length?tiles:note(changed)}</>:page==='list'?<>
            <View style={[row,{paddingVertical:6}]}>
              <View style={{flex:1,gap:4}}>
                <Text style={{fontSize:16,fontWeight:'600',color:u.text}}>{autoLabel}</Text>
                {note(!prefs.resumeQueue?t('Đang tạm ngưng. Bật Nhớ hàng chờ để dùng.','Paused while queue memory is off.'):
                  t('Giữ 3 phiên gần nhất khi đổi album, playlist hoặc phiên. Ghim để giữ lâu hơn.','Keep 3 recent queues when switching albums, playlists or sessions. Pin to keep longer.'))}
              </View>
              <Switch testID="session-auto" accessibilityLabel={autoLabel} disabled={!prefs.resumeQueue&&!book.autoKeep}
                value={!!book.autoKeep} onValueChange={autoKeep=>run(()=>changeShelf(book,{...book,autoKeep}))}/>
            </View>
            {!items.length&&note(t('Vào Trình phát → Hàng chờ → Cất phiên để giữ lại một lần nghe.','Choose Player → Queue → Save session to keep a listening position.'))}
            {tiles}
            <Action id="session-files" title={t('Sao lưu và khôi phục','Backup and restore')} run={()=>go('backup')}/>
            {!!items.length&&<>
              <View style={row}><Text style={{flex:1,fontSize:16,color:u.text}}>{t('Hiện Nghe tiếp ở Trang chủ','Show on Home')}</Text>
                <Switch accessibilityLabel={t('Hiện Nghe tiếp ở Trang chủ','Show on Home')} value={prefs.homeLayout?.showSessions??!book.hidden}
                  onValueChange={showSessions=>run(async()=>{
                    if(!await saveAppearance({homeLayout:{...(prefs.homeLayout??DEFAULT_HOME),showSessions}}))
                      fail(t('Chưa lưu được bố cục. Hãy thử lại.','Could not save layout. Try again.'));
                  })}/></View>
              <Action danger title={t('Quên mọi phiên','Forget all sessions')} run={()=>ask('forget')}/>
            </>}
          </>:saved&&editing?<>
            <RecordLine capture={saved}/>
            <View style={{gap:6,marginTop:4}}>
              {note(t('Tên phiên','Session name'))}
              {input}
            </View>
            <Action id="session-confirm-name" main title={t('Đổi tên','Rename')} disabled={!name.trim()||name.trim()===saved.name||busy}
              run={()=>run(async()=>{await changeShelf(book,replace(book,{...saved,name:name.trim()}));edit(false)})}/>
          </>:saved&&selected?review?<>
            {heading(t('Thiếu nguồn phát','Missing sources'))}
            {note(t('Số bài chưa tìm thấy · ','Unavailable tracks · ')+review.indices.length)}
            {review.indices.slice(0,4).map(i=><Text key={i} style={{fontSize:16,color:u.text}}>{i+1} · {saved.queue[i].title}</Text>)}
            {review.indices.length>4&&note('… +'+(review.indices.length-4))}
            {note(t('Chỉ bỏ qua trong lần mở này. Bản đã cất vẫn giữ đủ các bài.','Skip only for this queue. The saved copy keeps every row.'))}
            {review.indices.some(absent)&&<Action title={t('Tìm lại tệp','Locate file')} run={()=>startRepair(review.indices.find(absent)!)}/>}
            <Action id="session-accept"  main title={t('Mở phần còn lại','Open remaining tracks')} run={()=>switchSession(review.keep,chosen,restart||ending||other,review.indices,play,review.auto)}/>
            <Action title={t('Hủy','Cancel')} run={back}/>
          </>:confirm==='switch'?<>
            {heading(t('Đổi hàng chờ?','Switch queue?'))}
            {note(t('Đang mở','Current queue'))}
            {description}
            <View style={{borderTopWidth:1,borderTopColor:u.border,paddingTop:14,paddingBottom:6,gap:10}}>
              {note((play?t('Sẽ phát · ','Play · '):t('Mở và tạm dừng · ','Open paused · '))+saved.name)}
              <RecordLine capture={saved} index={chosen} seek={other||restart||ending?0:saved.positionSec}/>
            </View>
            {needsReview&&portion&&<>
              {note(portion)}
              {!fullManual&&linked?.id!==saved.id?
                <Action id="session-portion-switch" main title={t('Cất đoạn này và chuyển','Save this portion and switch')} run={()=>switchSession(true)}/>:
                note(t('Cất riêng hàng chờ hiện tại để chọn mục cần thay.','Save the current queue separately to choose a replacement.'))}
            </>}
            {range?.blocked&&note(t('Không thể cất bài này. Hủy để chọn bài khác.','Cannot save this track. Cancel to choose another.'))}
            {preview&&!needsReview&&!range?.blocked&&(!full||linked&&!linked.automatic||kept.current)&&saved.id!==linked?.id&&saved.id!==kept.current&&
              <Action main title={t('Cất và chuyển','Save and switch')} run={()=>switchSession(true)}/>}
            <Action id="session-discard" title={t('Chuyển không cất','Switch without saving')} run={()=>switchSession(false)}/>
            <Action title={t('Hủy','Cancel')} plain run={back}/>
          </>:<>
            <View style={row}>
              <View style={{flex:1}}>{heading(saved.name)}</View>
              {!onSwitch&&<Tap testID="session-rename" accessibilityRole="button" accessibilityLabel={t('Đổi tên phiên','Rename session')}
                onPress={()=>{fail('');setEditName(saved.name);edit(true)}} style={{width:44,height:44,alignItems:'center',justifyContent:'center'}}>
                <Ionicons size={19} color={u.text2} name="pencil-outline"/>
              </Tap>}
            </View>
            {saved.queue.some(r=>r.isLive)&&note(t('Radio mở trực tiếp. Cần giữ đài trong mục yêu thích.','Live radio requires the station in Favorites.'))}
            <RecordLine capture={saved} index={chosen} seek={other||restart||ending?0:saved.positionSec}/>
            <View style={[row,{flexWrap:'wrap',paddingBottom:4,gap:6}]}>
              <Ionicons name={saved.shuffle?'shuffle':'list-outline'} size={16} color={u.text2}/>
              <Text style={{color:u.text2,flexShrink:1,fontSize:14}}>{modes(saved)}</Text>
            </View>
            {absent(chosen)?<>
              {note(t('Chưa xác minh được tệp. Hãy nối lại hoặc chọn một bài khác.','File not verified. Locate it or select another track.'))}
              <Action id="session-locate" main title={t('Tìm lại tệp','Locate file')} run={()=>startRepair(chosen)}/>
              {saved.queue.length>1&&<Action id="session-choose" plain icon="list" title={t('Chọn bài khác…','Choose another track…')} run={()=>pick(true)}/>}
            </>:missingCopy(chosen)?<>
              {note(t('Bản tải của lần nghe này không còn trên máy.','The downloaded copy used in this session is no longer on this device.'))}
              {saved.queue.length>1&&<Action id="session-choose" plain icon="list" title={t('Chọn bài khác…','Choose another track…')} run={()=>pick(true)}/>}
              {other&&<Action title={t('Về mốc đã cất','Use saved position')} run={()=>{select(undefined);fromStart(false);fail('')}}/>}
            </>:sleepEndOfTrack?note(t('Tắt hẹn cuối bài trước khi đổi phiên.','Cancel the end-of-track timer before switching.')):
              <>
                {direct&&<Action main icon="play" id="session-play" disabled={isBuffering||stale}
                  title={other?t('Phát bài ','Play track ')+(chosen+1):ending||restart?t('Nghe từ đầu','Play from start'):t('Nghe tiếp','Resume')}
                  run={()=>begin(chosen,other||restart||ending,true)}/>}
                <Action main={!direct} icon="pause" id="session-open"  disabled={isBuffering||stale} title={other?t('Mở tạm dừng · Bài ','Open paused · Track ')+(chosen+1):restart||ending?t('Mở từ đầu và tạm dừng','Open paused from start'):t('Mở và tạm dừng','Open paused')}
                  run={()=>begin()}/>
                {ending&&saved.index+1<saved.queue.length&&
                  <Action id="session-next" plain icon="play-skip-forward" disabled={isBuffering||stale} title={t('Bài kế · ','Next · ')+saved.queue[saved.index+1].title} run={()=>begin(saved.index+1,true)}/>}
                {saved.queue.length>1&&<Action id="session-choose" plain icon="list" disabled={isBuffering||stale} title={t('Chọn bài khác…','Choose another track…')} run={()=>{fail('');pick(true)}}/>}
                {other&&<Action title={t('Về mốc đã cất','Use saved position')} run={()=>{select(undefined);fromStart(false);fail('')}}/>}
              </>}
            {stale&&note(changed)}
            {saved.queue.length>chosen+1&&<View style={{borderTopWidth:1,borderColor:u.border,paddingTop:14,gap:9}}>
              {note(saved.shuffle?t('Thứ tự đã cất · Khi trộn có thể khác','Saved order · Shuffle may differ'):t('Tiếp theo','Up next'))}
              {saved.queue.slice(chosen+1,chosen+4).map((track,i)=><View key={track._playerRow!.key} style={row}>
                <Text style={{color:u.text2,minWidth:22,fontVariant:['tabular-nums']}}>{chosen+i+2}</Text>
                <ArtworkImage source={{uri:sessionDownload(track,downloads)?.artworkLocalUri}} trackId={sessionDownload(track,downloads)?track.id:undefined} fallbackSeed={track.id}
                  accessible={false} style={{width:38,height:38,borderRadius:6}}/>
                <View style={{flex:1,gap:2}}><Text style={{fontSize:16,color:u.text}}>{track.title}</Text>
                  {note([track.artist,track.album].filter(Boolean).join(' · '))}</View>
              </View>)}
            </View>}
            {!onSwitch&&<View style={[row,{justifyContent:'space-between',flexWrap:'wrap',borderTopWidth:1,borderTopColor:u.border,marginTop:4}]}>
              <Tap accessibilityRole="button" onPress={()=>saved.automatic&&full?ask('replace'):pin()}
                style={[row,{minHeight:46,flexShrink:1,gap:6}]}>
                <Ionicons size={18} name={saved.pinned?'pin':'pin-outline'} color={u.text2}/>
                <Text style={{color:u.text2,fontSize:15,flexShrink:1}}>{saved.pinned?t('Bỏ ghim','Unpin'):t('Ghim phiên','Pin session')}</Text>
              </Tap>
              <Tap accessibilityRole="button" onPress={()=>{edit(false);ask('delete')}} style={[row,{minHeight:46,gap:6,flexShrink:1}]}>
                <Ionicons name="trash-outline" size={18} color={u.danger}/>
                <Text style={{fontSize:15,color:u.danger,flexShrink:1}}>{t('Xóa phiên','Delete session')}</Text>
              </Tap>
            </View>}
          </>:note(changed)}
        </ScrollView>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
