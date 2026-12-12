// The list itself is offline: neither rendering a track nor its numbered sleeve
// requests artwork, looks up audio, or activates the app's primary player.
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Tap} from '../ui/Tap';
import {T as UI,themedSheet} from '../../theme/ui';
import {useHolySic} from '../../context/HolySicContext';
import {authorizedMixSample} from '../../services/ai-dj/mixSample';
import {mixSampleAudio} from '../../services/audio/mixSampleAudio';
import {mixWorkbench} from '../../services/ai-dj/mixWorkbench';
import type {MixJob,MixPublicTrack} from '../../services/ai-dj/mixWorkspace';

type SampleState={id:number;phase:'loading'|'playing'|'failed'|'interrupted'|'ended'|'primary'|'unavailable'};
type Attempt={id:number;ctl:AbortController;media:boolean;recheck?:()=>Promise<void>;checking?:boolean};
const eligible=(rows:readonly MixPublicTrack[],id:number)=>rows.some(row=>row.id===id&&row.hasSample);

export function AiDjMixSampleRows({job,tracks,vi,enabled,onRecheck}:{job:MixJob;tracks:readonly MixPublicTrack[];vi:boolean;enabled:boolean;onRecheck:()=>void}){
  const {isOnline,isPlaying,isBuffering}=useHolySic();
  const primaryBusy=isPlaying||isBuffering;
  const [state,setState]=useState<SampleState>();
  const [removed,setRemoved]=useState<readonly number[]>([]);
  const owner=useRef<Attempt|undefined>(undefined);
  const mounted=useRef(true);
  const update=(next?:SampleState)=>{if(mounted.current)setState(next);};
  const stop=useCallback(()=>{
    const cur=owner.current;
    if(!cur)return;
    owner.current=undefined;
    cur.ctl.abort();
    if(cur.media)mixSampleAudio.stop();
    if(mounted.current)setState(undefined);
  },[]);
  useEffect(()=>{
    mounted.current=true;
    const off=mixWorkbench.subscribe(stop);
    const app=AppState.addEventListener('change',v=>{if(v!=='active')stop();});
    const hide=()=>{if(document.hidden)stop();};
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',hide);
    return ()=>{mounted.current=false;off();app.remove();if(typeof document!=='undefined')document.removeEventListener('visibilitychange',hide);stop();};
  },[stop]);
  useEffect(()=>{
    const attempt=owner.current;
    if(attempt&&(!enabled||!isOnline||primaryBusy||!eligible(tracks,attempt.id)))stop();
  },[enabled,isOnline,primaryBusy,tracks,stop]);

  // Cross-tab events can be suspended; native and same-tab preference edits need not emit one.
  // Nothing polls or opens the network at rest. An in-flight check may cancel only its own tap.
  const liveId=state?.phase==='loading'||state?.phase==='playing'?state.id:undefined;
  useEffect(()=>{
    const attempt=owner.current;
    if(liveId===undefined||attempt?.id!==liveId)return;
    const deadline=setTimeout(()=>{if(owner.current===attempt){stop();onRecheck();}},Math.max(0,job.expiresAt-Date.now()));
    const interval=setInterval(()=>{
      if(!attempt.recheck||attempt.checking||owner.current!==attempt)return;
      attempt.checking=true;
      void attempt.recheck().catch(()=>{if(owner.current===attempt){stop();onRecheck();}}).finally(()=>{attempt.checking=false;});
    },1500);
    return ()=>{clearTimeout(deadline);clearInterval(interval);};
  },[liveId,job.expiresAt,stop,onRecheck]);

  const listen=async(id:number)=>{
    const previous=owner.current?.id;
    stop();update();
    if(previous===id||!enabled||!isOnline||primaryBusy||job.expiresAt<=Date.now()||removed.includes(id)||!eligible(tracks,id))return;
    const cur:Attempt={id,ctl:new AbortController(),media:false};
    owner.current=cur;update({id,phase:'loading'});
    try{
      const {url,recheck}=await authorizedMixSample(job,id,cur.ctl.signal);
      if(owner.current!==cur||cur.ctl.signal.aborted)return;
      cur.recheck=recheck;cur.media=true;
      await mixSampleAudio.play(url,reason=>{
        if(owner.current!==cur)return;
        owner.current=undefined;cur.ctl.abort();update({id,phase:reason});
        if(reason==='failed')onRecheck();
      },{signal:cur.ctl.signal,recheck});
      if(owner.current===cur)update({id,phase:'playing'});
    }catch(error){
      if(owner.current===cur){
        stop();onRecheck();
        const code=error instanceof Error?error.message:'';
        if(code==='mix_unavailable_track')setRemoved(old=>old.includes(id)?old:[...old,id]);
        update({id,phase:code==='mix_unavailable_track'?'unavailable':code==='mix_primary_active'?'primary':'failed'});
      }
    }
  };
  const tr=(v:string,e:string)=>vi?v:e;
  const caption=(phase:SampleState['phase'])=>{
    switch(phase){
      case 'loading':return tr('Đang tải đoạn mẫu…','Loading sample…');
      case 'playing':return tr('Đang nghe đoạn mẫu','Playing sample');
      case 'unavailable':return tr('Không còn đoạn mẫu','Sample no longer available');
      case 'failed':return tr('Chưa nghe được · Chạm để thử lại','Sample unavailable · Tap to retry');
      case 'interrupted':return tr('Đoạn mẫu đã dừng','Sample stopped');
      case 'ended':return tr('Hết đoạn mẫu','Sample ended');
      case 'primary':return tr('Tạm dừng nhạc chính để nghe mẫu','Pause the main player to sample');
    }
  };
  return <View style={s.list}>
    {tracks.map((track,index)=>{
      const rowState=removed.includes(track.id)?'unavailable':state?.id===track.id?state.phase:undefined;
      const selected=rowState==='loading'||rowState==='playing';
      const disabled=!selected&&(!enabled||!isOnline||primaryBusy);
      const number=String(index+1).padStart(2,'0');
      return <View key={track.id} style={[s.row,index>0&&s.divider]} testID={'mix-music-row-'+track.id}>
        <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={[s.sleeve,selected&&s.sleeveOn]}>
          {rowState==='playing'?<Ionicons name="volume-medium" size={19} color={UI.gold}/>:<Text style={s.number}>{number}</Text>}
        </View>
        <View style={s.labels}>
          <Text style={s.title}>{track.title}</Text>
          <Text style={s.artist}>{track.artist}</Text>
          {rowState&&<Text testID={'mix-sample-state-'+track.id} style={s.caption} accessibilityLiveRegion="polite">{caption(rowState)}</Text>}
        </View>
        {track.hasSample&&rowState!=='unavailable'&&<Tap testID={'mix-sample-'+track.id} accessibilityRole="button" disabled={disabled}
          accessibilityState={{disabled}} accessibilityLabel={(selected?tr('Dừng đoạn mẫu: ','Stop sample: '):tr('Nghe đoạn mẫu từ iTunes: ','Hear iTunes sample: '))+track.title}
          onPress={()=>void listen(track.id)} feedback="opacity" style={[s.control,disabled&&{opacity:.4}]}>
          <View style={[s.disc,selected&&s.selectedDisc]}><Ionicons name={selected?'stop':'play'} size={15} color={selected?UI.gold:UI.text}/></View>
        </Tap>}
      </View>;
    })}
    {tracks.some(x=>x.hasSample&&!removed.includes(x.id))&&<Text style={s.hint}>{!isOnline?tr('Ngoại tuyến · Không thể tải đoạn mẫu.','Offline · Samples unavailable.'):primaryBusy?tr('Tạm dừng nhạc chính để nghe đoạn mẫu.','Pause the main player to hear a sample.'):tr('Chạm phát để gửi mã bài tới iTunes và nghe đoạn mẫu.','Tap play to send the track ID to iTunes and hear a sample.')}</Text>}
  </View>;
}
const s=themedSheet(()=>({
  list:{gap:0},row:{flexDirection:'row',alignItems:'center',gap:10,minHeight:56,paddingVertical:5},
  divider:{borderTopWidth:1,borderTopColor:UI.fg(.075)},
  sleeve:{width:34,height:38,borderRadius:6,alignItems:'center',justifyContent:'center',backgroundColor:UI.fg(.055)},
  sleeveOn:{backgroundColor:UI.fg(.095)},number:{color:UI.text2,fontSize:13,fontWeight:'700',fontVariant:['tabular-nums']},
  labels:{flex:1,minWidth:0},title:{color:UI.text,fontWeight:'700',fontSize:15},artist:{color:UI.text2,fontSize:13,marginTop:1},
  control:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},disc:{width:30,height:30,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:UI.fg(.075)},
  selectedDisc:{backgroundColor:UI.fg(.12)},caption:{color:UI.gold,fontSize:12,marginTop:3},hint:{color:UI.text2,fontSize:12,marginTop:4},
}));
