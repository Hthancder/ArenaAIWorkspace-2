import React,{useEffect,useRef,useState} from 'react';
import {Platform,ScrollView,Text,TextInput} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {findRetainedPlays,type ListeningClues} from '../../services/ai-dj/listeningFinder';
import {readStoredReplaySource,replaySourceAtCommit} from '../../services/library/replaySource';
import {mixSampleAudio} from '../../services/audio/mixSampleAudio';
import {previewUrl} from '../../services/ai-dj/mixRecipeEngine';
import type {Track} from '../../types/music';
import {onAiDjErase} from '../../services/ai-dj/erasure';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

const sampleUrl=(track:Track)=>track.source==='itunes'?previewUrl(track.streamUrl):undefined;

export function ListeningFinder({initial,onClose}:{initial:ListeningClues;onClose:()=>void}){
  const {history,isBlocked,prefs,playTrack,isOnline,isPlaying}=useHolySic();
  const vi=prefs.language==='vi';
  const [clues,setClues]=useState(initial);
  const [revision,refresh]=React.useReducer(n=>n+1,0);
  const [snapshot,setSnapshot]=useState<{history:typeof history;blocked:typeof isBlocked;clues:ListeningClues;revision:number;rows?:ReturnType<typeof findRetainedPlays>}>();
  const [notice,setNotice]=useState('');
  const epoch=useRef(0);
  const sample=useRef<AbortController|null>(null);
  const [sampling,setSampling]=useState('');
  useEffect(()=>{sample.current?.abort();setSampling('');return ()=>sample.current?.abort();},[clues,history,isBlocked,revision,isOnline,isPlaying]);
  const close=useRef(onClose);close.current=onClose;
  useEffect(()=>{
    const off=onAiDjErase(()=>{++epoch.current;close.current();});
    const changed=(e:StorageEvent)=>{if(!e.key||['@holysic/history_v1','@holysic/preferences_v1'].includes(e.key)){++epoch.current;refresh();}};
    if(Platform.OS==='web')window.addEventListener('storage',changed);
    return ()=>{off();if(Platform.OS==='web')window.removeEventListener('storage',changed);};
  },[]);
  async function read(){
    const src=replaySourceAtCommit(await readStoredReplaySource());
    return findRetainedPlays(src.history,t=>src.blocked(t)||isBlocked(t),clues);
  }
  useEffect(()=>{
    const ticket=++epoch.current;
    setNotice('');
    void read().then(rows=>{if(epoch.current===ticket)setSnapshot({history,blocked:isBlocked,clues,revision,rows});})
      .catch(()=>{if(epoch.current===ticket)setSnapshot({history,blocked:isBlocked,clues,revision});});
    return ()=>{++epoch.current;};
  },[history,isBlocked,clues,revision]);
  const current=snapshot?.clues===clues && snapshot.history===history && snapshot.blocked===isBlocked && snapshot.revision===revision?snapshot:undefined;
  const button=(label:string,action:()=>void)=><Tap accessibilityRole="button" style={s.button} onPress={action}><Text style={s.text}>{label}</Text></Tap>;
  return <ScrollView testID="listening-finder" keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
    <Text style={s.title}>{vi?'Hôm nọ mình nghe bài gì?':'What did I hear the other day?'}</Text>
    <Text style={s.text}>{vi?'Tối đa 12 lượt gần nhất trong 30 ngày trên máy. Tra theo thời gian, tên bài hoặc nghệ sĩ bên cạnh. Lịch sử không xác minh được giọng hát.':'Up to 12 recent plays from 30 days on this device. Match by time and neighbouring song or artist. History cannot verify vocals.'}</Text>
    <TextInput accessibilityLabel={vi?'Bài hoặc nghệ sĩ làm mốc':'Anchor song or artist'} placeholder={vi?'Ví dụ: Ngọt':'Song or artist'} placeholderTextColor={UI.text3} style={s.button} value={clues.anchor} maxLength={120} onChangeText={anchor=>setClues({...clues,anchor})}/>
    {button(clues.direction==='after'?(vi?'Sau bài mốc':'After anchor'):(vi?'Trước bài mốc':'Before anchor'),()=>setClues({...clues,direction:clues.direction==='after'?'before':'after'}))}
    {button(clues.evening?(vi?'Buổi tối · từ 18 giờ':'Evening · from 18:00'):(vi?'Cả ngày':'Any time'),()=>setClues({...clues,evening:!clues.evening}))}
    <Text style={s.text} accessibilityLiveRegion="polite">{!current?(vi?'Đang tra…':'Searching…'):!current.rows?(vi?'Không đọc được lịch sử.':'History unavailable.'):current.rows.length?(vi?'Lượt nghe khớp với mốc và thời gian đang chọn':'Recorded plays matching these filters'):(vi?'Không thấy lượt nghe khớp trong lịch sử còn lưu.':'No matching retained plays.')}</Text>
    {current?.rows?.map(({event,anchor})=><React.Fragment key={event.id}><Tap accessibilityRole="button" accessibilityLabel={(vi?'Phát lại ':'Replay ')+event.track.title} style={s.button} onPress={async()=>{
      const ticket=epoch.current;
      try{
        const row=(await read()).find(r=>r.event.id===event.id && r.event.playedAt===event.playedAt && r.event.track.id===event.track.id && r.anchor?.id===anchor?.id);
        if(ticket!==epoch.current)return;
        if(!row){refresh();return;}
        const outcome=await playTrack(row.event.track);
        if(ticket===epoch.current && outcome!=='started')setNotice(vi?'Chưa phát được bài này.':'Could not play this song.');
      }catch{if(ticket===epoch.current)setNotice(vi?'Chưa xác minh được lượt nghe.':'Could not verify this play.');}
    }}><Text style={s.title}>{event.track.title} · {event.track.artist}</Text><Text style={s.text}>{new Date(event.playedAt).toLocaleString(vi?'vi-VN':'en-GB')}{anchor?' · '+(clues.direction==='after'?(vi?'sau ':'after '):(vi?'trước ':'before '))+anchor.track.title+' · '+anchor.track.artist:''}</Text></Tap>
      {isOnline && !isPlaying && sampleUrl(event.track) && button((sampling===event.id?(vi?'Dừng mẫu':'Stop sample'):(vi?'Nghe mẫu':'Hear sample'))+' · '+event.track.title,()=>{
        sample.current?.abort();if(sampling===event.id){setSampling('');return;}
        const controller=new AbortController();sample.current=controller;
        const url=sampleUrl(event.track)!;const ticket=epoch.current;setSampling(event.id);
        void mixSampleAudio.play(url,()=>{if(sample.current===controller && !controller.signal.aborted)setSampling('');},{
          signal:controller.signal,recheck:async()=>{
            const row=(await read()).find(r=>r.event.id===event.id && r.event.track.id===event.track.id && r.anchor?.id===anchor?.id);
            if(ticket!==epoch.current || !row || sampleUrl(row.event.track)!==url)throw Error('Sample changed');
          },
        }).catch(()=>{if(ticket===epoch.current && !controller.signal.aborted){setNotice(vi?'Chưa mở được mẫu.':'Sample unavailable.');setSampling('');}});
      })}
    </React.Fragment>)}
    {!!notice&&<Text style={s.text}>{notice}</Text>}
    {button(vi?'Về Chat':'Back to Chat',onClose)}
  </ScrollView>;
}
const s=themedSheet(()=>({content:{padding:14,gap:8},title:{color:UI.text,fontSize:16,fontWeight:'700'},text:{color:UI.text2},button:{color:UI.text,padding:10,minHeight:44,borderRadius:8,borderWidth:1,borderColor:UI.fg(0.25)}}));
