import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,AppState,Platform,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Tap} from '../ui/Tap';
import type {SongLink} from '../../services/ai-dj/scheduleLink';
import {checkScheduleRecording,auditionAvailability,sampleScheduledRecording,findScheduleRecordings,scheduleSources,searchScheduleRecordings,sourceTitle,scheduleRecordingDisplay,selectedScheduleRecording,
  type PublicSongService,type ScheduleRecording} from '../../services/ai-dj/scheduledTrack';

type Props={linkHint?:SongLink;query:string;recording?:ScheduleRecording;onChange:(recording?:ScheduleRecording)=>void;
  vi:boolean;color:string;sub:string;accent:string;disabled:boolean};
const time=(s:number)=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
const visible=()=>AppState.currentState==='active'&&(Platform.OS!=='web'||!document.hidden);

/** Searches are never triggered by typing, and choosing a row never starts it. */
export function ScheduledTrackPicker({linkHint,query,recording,onChange,vi,color,sub,accent,disabled}:Props){
  const t=(v:string,e:string)=>vi?v:e;
  const [rows,setRows]=useState<ScheduleRecording[]>([]);
  const [progress,setProgress]=useState<string>();
  const [issue,setIssue]=useState<string>();
  const [source,setSource]=useState<PublicSongService>();
  const [verified,setVerified]=useState<string>();
  const linked=linkHint?.pick,match=linked&&verified===linked.stamp&&!source?linked:undefined;
  const choices=match?[match,...rows.filter(s=>s.stamp!==match.stamp)]:rows;
  const [shown,setShown]=useState(4);
  const [again,setAgain]=useState(0);
  const control=useRef<AbortController|null>(null);
  const cancel=useCallback(()=>{control.current?.abort();control.current=null},[]);
  const q=query.trim();
  const flavor=recording?.stamp;
  useEffect(()=>{
    const abandon=()=>{if(!visible()&&control.current){
      cancel();setProgress(undefined);setIssue(t('Đã dừng kiểm tra. Chọn lại khi sẵn sàng.','Check stopped. Choose again when ready.'));
    }};
    const sub=AppState.addEventListener('change',abandon);
    if(Platform.OS==='web')document.addEventListener('visibilitychange',abandon);
    return ()=>{cancel();sub.remove();if(Platform.OS==='web')document.removeEventListener('visibilitychange',abandon)};
  },[cancel,vi]);
  useEffect(()=>{
    cancel();setVerified(undefined);setRows([]);setSource(undefined);setIssue(undefined);setProgress(undefined);setShown(4);
    if(flavor||disabled)return;
    const ticket=new AbortController();control.current=ticket;
    setProgress('local');
    const timer=setTimeout(()=>{
      void Promise.all([linkHint&&!linked&&!q?Promise.resolve([]):findScheduleRecordings(q),linked?checkScheduleRecording(linked):undefined]).then(([data,check])=>{
        if(control.current===ticket){
          // An identical title or another copy is never a binding.
          setRows(data);
          if(check==='ready'&&linked)setVerified(linked.stamp);
        }
      },()=>{if(control.current===ticket)setIssue(t('Chưa đọc được thư viện. Thử lại nhé.','Could not read your library. Try again.'))})
        .finally(()=>{if(control.current===ticket){control.current=null;setProgress(undefined)}});
    },200);
    return ()=>{clearTimeout(timer);cancel()};
  },[q,flavor,disabled,again,cancel,vi,linked,linkHint]);
  const run=async(key:string,operation:(signal:AbortSignal)=>Promise<void>)=>{
    if(control.current||disabled||!visible())return;
    const ticket=new AbortController();control.current=ticket;
    const timer=setTimeout(()=>{if(ticket===control.current){
      cancel();setProgress(undefined);setIssue(t('Nguồn phản hồi chậm. Thử lại hoặc chọn bản khác.','Source timed out. Retry or choose a different copy.'));
    }},20000);
    setIssue(undefined);setProgress(key);
    try{await operation(ticket.signal)}
    catch{if(!ticket.signal.aborted)setIssue(t('Không kết nối được nguồn. Thử lại hoặc dùng bản trên máy.','Could not connect. Try again or use a local copy.'))}
    finally{clearTimeout(timer);if(control.current===ticket){control.current=null;setProgress(undefined)}}
  };
  const search=(id:PublicSongService)=>run('net',async signal=>{
    const hits=await searchScheduleRecordings(q,id,signal);
    if(!signal.aborted){setSource(id);setRows(hits);setShown(4)}
  });
  const choose=(pick:ScheduleRecording,copy?:number)=>run(pick.stamp,async signal=>{
    const answer=await auditionAvailability(pick,signal);
    if(signal.aborted)return;
    if(answer==='ready'){onChange(selectedScheduleRecording(pick,copy));return}
    setIssue(answer==='offline'?t('Đang ngoại tuyến. Kết nối rồi thử lại.','Offline. Reconnect to try again.'):
      answer==='missing'||answer==='changed'?t('Bản thu đã đổi hoặc bị gỡ. Tải lại danh sách để chọn đúng bản.','This recording changed or was removed. Refresh and choose again.'):
      answer==='blocked'?t('Bản thu này đã bị chặn. Chọn bản khác.','This recording is blocked. Choose another.'):
      t('Chưa mở được bản thu này. Thử lại hoặc chọn nguồn khác.','Could not open this recording. Retry or choose another source.'));
  });
  const sample=(pick:ScheduleRecording)=>{
    if(progress==='sample'||progress==='listen'){cancel();setProgress(undefined);return}
    if(disabled||control.current||!visible())return;
    const token=new AbortController();control.current=token;setProgress('listen');setIssue(undefined);
    const finish=(failed:boolean)=>{
      if(control.current!==token)return;
      control.current=null;setProgress(undefined);
      if(failed)setIssue(t('Chưa nghe thử được. Dừng nhạc đang phát hoặc thử lại.','Preview unavailable. Pause playback or try again.'));
    };
    void sampleScheduledRecording(pick,token.signal,finish).then(()=>{
      if(control.current===token)setProgress('sample');
    },()=>finish(true));
  };
  const busy=disabled||!!progress;
  const meta=(s:ScheduleRecording)=>[s.artist,s.album,scheduleRecordingDisplay(s)?.year,s.duration?time(s.duration):'',sourceTitle(s.source,vi)].filter(Boolean).join(' · ');
  const copyLabel=(copy?:number)=>copy===undefined?'':' · '+t('Bản ','Copy ')+copy;
  const muted={fontSize:13,color:sub} as const;
  const link=(id:string,label:string,action:()=>void,off=busy)=>
    <Tap key={id} testID={id} accessibilityRole="button" accessibilityLabel={label} disabled={off}
      accessibilityState={{disabled:off}} onPress={action} style={{minHeight:44,justifyContent:'center',paddingRight:14,opacity:off ? 0.5 : 1}}>
      <Text style={{fontWeight:'600',fontSize:14,color:accent}}>{label}</Text>
    </Tap>;
  return <View testID="dj-play-recordings" style={{gap:5}}>
    {recording?<View testID="dj-play-selected">
      <Text style={{fontSize:16,fontWeight:'700',color}}>{recording.title}</Text>
      <Text style={muted}>{meta(recording)}{copyLabel(scheduleRecordingDisplay(recording)?.copy)}</Text>
      <View style={{flexDirection:'row',flexWrap:'wrap'}}>
        {link('dj-play-listen',progress==='sample'?t('Dừng nghe thử','Stop preview'):progress==='listen'?t('Hủy nghe thử','Cancel preview'):t('Nghe thử','Preview'),()=>sample(recording),disabled)}
        {link('dj-play-clear',t('Chọn bản khác','Choose another recording'),()=>{cancel();onChange(undefined)},disabled)}
      </View>
      {issue&&<Text accessibilityRole="alert" style={muted}>{issue}</Text>}
    </View>:<>
      <Text style={muted}>{match?(linkHint?.origin==='current'?t('Bài khi bạn gửi tin','Track when you sent the message'):
        linkHint?.origin==='picked'?t('Bạn vừa chọn','Your selection'):
        t('Bài số '+linkHint?.position+' vừa xem','Track '+linkHint?.position+' from the list')):
        source?sourceTitle(source,vi):t('Trên máy và trong thư viện','On device and in your library')}</Text>
      {!source&&!!linkHint&&!progress&&!match&&!issue&&<Text testID="dj-link-unresolved" style={{color,fontSize:14}}>
        {choices.length?t('Chưa khớp đúng bản có thể phát. Hãy chọn lại bên dưới.','No verified playable match. Pick a recording below.'):
          t('Chưa xác minh được bản phát trọn bài. Nhập tên để tìm bản khác hoặc chọn bài đã tải.','No verified full track. Search by name or choose a downloaded recording.')}
      </Text>}
      {!choices.length&&!progress&&!issue&&(!!source||!linkHint)&&<Text style={{color,fontSize:14}}>{source?t('Không có kết quả. Thử tên khác hoặc nguồn khác.','No results. Try another name or source.'):
        t('Chưa có bản phát được theo mã. Thử rút gọn tên, tải bài về hoặc tìm ở nguồn bên dưới.',
          'No exact playable copy here. Shorten the title, download the track, or try a source below.')}</Text>}
      {choices.slice(0,shown).map((s,i)=>{
        const base=meta(s), sameLabel=choices.filter(other=>s.title===other.title&&base===meta(other));
        const copy=sameLabel.length>1?sameLabel.indexOf(s)+1:undefined;
        const detail=base+copyLabel(copy);
        return <React.Fragment key={s.stamp}>
        {!!match&&i===1&&<Text style={muted}>{t('Các bản khác','Other recordings')}</Text>}
        <Tap testID={'dj-play-song-'+i} disabled={busy} accessibilityRole="button"
          accessibilityLabel={s.title+', '+detail} accessibilityHint={t('Kiểm tra bản thu này, không phát nhạc.','Check this recording without playback.')}
          accessibilityState={{disabled:busy,busy:progress===s.stamp}} onPress={()=>void choose(s,copy)}
          style={{minHeight:52,paddingVertical:7,flexDirection:'row',alignItems:'center',gap:10}}>
          <Ionicons name="disc-outline" color={match===s?accent:sub} size={22}/>
          <View style={{flex:1,gap:2}}>
            <Text style={{fontSize:15,fontWeight:'600',color}}>{s.title}</Text>
            <Text style={muted}>{detail}</Text>
            {match===s&&<Text testID="dj-link-exact" style={{fontSize:13,fontWeight:'600',color:accent}}>{t('Chọn đúng bản này','Choose this recording')}</Text>}
          </View>
          {progress===s.stamp?<ActivityIndicator color={accent}/>:<Ionicons name="chevron-forward" color={sub} size={18}/>}
        </Tap></React.Fragment>;
      })}
      {(shown<choices.length||source||!!issue)&&<View style={{flexDirection:'row',flexWrap:'wrap'}}>
        {shown<choices.length&&link('dj-play-more',t('Xem thêm','More'),()=>setShown(n=>n+6))}
        {!!source&&link('dj-play-back',t('Về thư viện','Back to library'),()=>setAgain(n=>n+1))}
        {!!issue&&link('dj-play-refresh',t('Tải lại danh sách','Refresh list'),()=>setAgain(n=>n+1))}
      </View>}
      {!!progress&&<Text accessibilityLiveRegion="polite" style={muted}>{progress==='local'?t('Đang tìm trên máy…','Looking on this device…'):
        progress==='net'?t('Đang tìm…','Searching…'):t('Đang kiểm tra bản thu…','Checking recording…')}</Text>}
      {issue&&<Text testID="dj-play-error" accessibilityRole="alert" style={{fontSize:14,color}}>{issue}</Text>}
      {!!q&&q.length<=80&&scheduleSources().length>0&&<View>
        <Text style={muted}>{t('Tìm “'+q+'” ở nguồn bạn chọn','Search for “'+q+'” on a service')}</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap'}}>{scheduleSources().map(id=>
          link('dj-play-search-'+id,sourceTitle(id,vi),()=>void search(id)))}</View>
      </View>}
    </>}
  </View>;
}
