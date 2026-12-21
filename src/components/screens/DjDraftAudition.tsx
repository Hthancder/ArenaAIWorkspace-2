// One owner per open draft, not one player per track. Nothing resolves or prefetches at render.
// Audition borrows silence; normal playback, the queue and the listener's place never change.
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,Platform,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Tap} from '../ui/Tap';
import {T as UI,themedSheet} from '../../theme/ui';
import {useHolySic} from '../../context/HolySicContext';
import {mixSampleAudio} from '../../services/audio/mixSampleAudio';
import {restoredAppleSample} from '../../services/providers/itunesPublicMedia';
import {readCataloguePrefs,cataloguePolicyAtDisplay} from '../../services/ai-dj/catalogueEvidencePolicy';
import type {Track} from '../../types/music';

type Props={vi:boolean;active:boolean;tracks:readonly Track[];validate:(track:Track)=>Promise<boolean>;
  children:(rowControl:(track:Track,index:number)=>React.ReactNode)=>React.ReactNode};
type Attempt={track:Track;index:number;ctl:AbortController;check?:()=>Promise<void>};
type Status={index:number;track:Track;phase:'loading'|'playing'|'ended'|'unavailable'|'failed'|'interrupted'};
const prefsKey='@holysic/preferences_v1';
const exactApple=(t:Track)=>t.source==='itunes'&&/^itunes-[1-9]\d{0,15}$/.test(t.id)&&Number.isSafeInteger(Number(t.id.slice(7)));
const same=(a:Track|undefined,b:Track)=>!!a&&a.source===b.source&&a.id===b.id&&a.title===b.title&&a.artist===b.artist&&
  a.album===b.album&&a.artistId===b.artistId&&a.albumId===b.albumId&&a.explicit===b.explicit&&a.durationSec===b.durationSec;
const bad=():never=>{throw Error('sample_unavailable');};

export function DjDraftAudition({vi,active,tracks,validate,children}:Props){
  const {prefs,isBlocked,isOnline,isPlaying,isBuffering}=useHolySic();
  const busy=isPlaying||isBuffering;
  const allowed=prefs.allowPreviewFallback===true&&prefs.enabledModules.itunes===true;
  const live=useRef({active,tracks,validate,isBlocked,isOnline,busy,allowed});
  live.current={active,tracks,validate,isBlocked,isOnline,busy,allowed};
  const [status,setStatus]=useState<Status>();
  const mounted=useRef(true),owner=useRef<Attempt|undefined>(undefined);
  const stop=useCallback(()=>{
    const a=owner.current;owner.current=undefined;a?.ctl.abort();
    if(mounted.current)setStatus(undefined);
  },[]);
  useEffect(()=>{
    mounted.current=true;
    const app=AppState.addEventListener('change',v=>{if(v!=='active')stop();});
    const hidden=()=>{if(document.hidden)stop();};
    const changed=(e:StorageEvent)=>{if(!e.key||e.key===prefsKey||e.key.startsWith('@holysic/ai/'))stop();};
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',hidden);
    if(typeof window!=='undefined')window.addEventListener?.('storage',changed);
    return()=>{mounted.current=false;app.remove();if(typeof document!=='undefined')document.removeEventListener('visibilitychange',hidden);
      if(typeof window!=='undefined')window.removeEventListener?.('storage',changed);stop();};
  },[stop]);
  useEffect(()=>{
    const a=owner.current;
    if(a&&(!active||!isOnline||busy||!allowed||isBlocked(a.track)||!same(tracks[a.index],a.track))) stop();
  },[active,isOnline,busy,allowed,isBlocked,tracks,stop,prefs.blacklist]);
  // Native settings edits and held cross-tab events aren't necessarily broadcast. Only check during a tap.
  const running=status?.phase==='loading'||status?.phase==='playing';
  useEffect(()=>{
    const a=owner.current;if(!running||!a)return;
    let checking=false;
    const timer=setInterval(()=>{if(owner.current!==a||checking||!a.check)return;checking=true;
      void a.check().catch(()=>{if(owner.current===a)stop();}).finally(()=>{checking=false;});},1250);
    return()=>clearInterval(timer);
  },[running,status?.index,stop]);
  const t=(v:string,e:string)=>vi?v:e;
  async function listen(track:Track,index:number){
    const prev=owner.current;stop();
    if((prev&&prev.index===index&&same(prev.track,track))||!live.current.active||!exactApple(track)||!live.current.allowed||
        !live.current.isOnline||live.current.busy||!same(live.current.tracks[index],track)||live.current.isBlocked(track))return;
    const a:Attempt={track,index,ctl:new AbortController()};owner.current=a;setStatus({track,index,phase:'loading'});
    const current=()=>{const v=live.current;return mounted.current&&owner.current===a&&!a.ctl.signal.aborted&&v.active&&v.allowed&&
      v.isOnline&&!v.busy&&same(v.tracks[index],track)&&!v.isBlocked(track)&&
      (typeof document==='undefined'||!document.hidden)&&(AppState.currentState==null||AppState.currentState==='active');};
    a.check=async()=>{
      if(!current()||!await live.current.validate(track))bad();
      const observed=await readCataloguePrefs();
      const raw=Platform.OS==='web'?window.localStorage.getItem(prefsKey):observed;
      const p=cataloguePolicyAtDisplay(raw);
      if(!p.allowed.includes('itunes')||p.blocked(track)||JSON.parse(raw??'{}')?.allowPreviewFallback!==true||!current())bad();
    };
    const finish=(phase:Status['phase'])=>{if(owner.current!==a)return;owner.current=undefined;a.ctl.abort();
      if(mounted.current)setStatus({track,index,phase});};
    try{
      const url=await restoredAppleSample(track,a.ctl.signal,a.check);
      if(!current())return;
      if(!url){finish('unavailable');return;}
      await mixSampleAudio.play(url,reason=>finish(reason),{signal:a.ctl.signal,recheck:a.check});
      if(current())setStatus({track,index,phase:'playing'});
    }catch(e){if(owner.current===a)finish(e instanceof Error&&e.message==='mix_primary_active'?'interrupted':'failed');}
    finally{if(owner.current===a&&!current())stop();}
  }
  const rowControl=(track:Track,index:number)=>{
    if(!exactApple(track))return <Text style={s.muted}>{t('Không có mẫu','No sample')}</Text>;
    const selected=!!status&&status.index===index&&same(status.track,track)&&running;
    const disabled=!selected&&(!active||busy||!isOnline||!allowed||isBlocked(track));
    const edition=[track.title,track.artist,track.album].filter(Boolean).join(' · ');
    const loading=selected&&status?.phase==='loading';
    return <Tap accessibilityRole="button" testID={'dj-draft-sample-'+index} disabled={disabled} accessibilityState={{disabled,busy:loading}} accessibilityHint={t("Chỉ nghe đoạn mẫu, không đổi bài đang mở","Plays only a sample without changing the current track")}
      accessibilityLabel={(selected?t('Dừng nghe thử: ','Stop sample: '):t('Nghe thử: ','Sample: '))+edition}
      onPress={()=>void listen(track,index)} feedback="opacity" style={[s.tap,selected&&s.selected,disabled&&s.disabled]}>
      <Ionicons name={loading?'hourglass-outline':selected?'stop':'headset-outline'} size={17} color={selected?UI.gold:UI.text2}/></Tap>;
  };
  const shown=status&&same(tracks[status.index],status.track)?status:undefined;
  const copy=shown&&({
    loading:t('Đang kiểm tra đoạn nghe thử…','Checking sample…'),
    playing:t('Đang nghe thử','Playing sample'),ended:t('Hết đoạn nghe thử','Sample finished'),
    unavailable:t('Không có đoạn nghe thử cho đúng bản thu này.','No sample for this exact edition.'),
    failed:t('Chưa nghe thử được. Chạm lại để kiểm tra.','Sample unavailable. Tap to check again.'),
    interrupted:t('Đã dừng nghe thử.','Sample stopped.'),
  }[shown.phase]);
  const hint=tracks.some(exactApple)?!allowed?t('Nghe thử cần bật nguồn iTunes và bản preview 30 giây trong Cài đặt.','To sample, enable iTunes and 30-second previews in Settings.'):
    !isOnline?t('Ngoại tuyến · không tải được đoạn nghe thử.','Offline · samples unavailable.'):
    busy?t('Nhạc chính vẫn đang phát. Bạn có thể tạm dừng để nghe thử.','Your music is still playing. Pause it to sample.'):
    t('Nghe thử đúng bản iTunes, không đổi hàng chờ.','Sample the exact iTunes edition without changing the queue.'):undefined;
  return <View style={s.wrap}>{children(rowControl)}{(copy||hint)&&<Text accessibilityLiveRegion="polite" testID="dj-draft-sample-status"
    style={[s.hint,running&&s.activeHint]}>{copy?(shown!.phase==='playing'?copy+' · '+shown!.track.title:copy):hint}</Text>}</View>;
}
const s=themedSheet(()=>({wrap:{gap:6},tap:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  selected:{backgroundColor:UI.fg(.08),borderRadius:8},disabled:{opacity:.42},activeHint:{color:UI.gold},muted:{fontSize:11,color:UI.text3,maxWidth:66},hint:{fontSize:12,lineHeight:16,color:UI.text2}}));
