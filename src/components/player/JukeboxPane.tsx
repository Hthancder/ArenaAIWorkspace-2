import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Platform,ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import Svg,{Path,Rect} from 'react-native-svg';
import {useHolySic,continuesAlbum} from '../../context/HolySicContext';
import {Tap} from '../ui/Tap';
import {useCheckedKeys} from '../ui/useCheckedKeys';
import {JukeboxPicker,freshPairBrowse,type PairBrowseDraft} from './JukeboxPicker';
import type {Track} from '../../types/music';
import {editionKey,recordingTagsConflict} from '../../services/playback/recordingIdentity';
import {ScrubBar} from './ScrubBar';
import {LiveJukeboxSettings} from '../audio/LiveJukeboxSettings';
import {ArtworkImage} from '../ArtworkImage';
import {DOWNLOAD_KEY,matchingDownload,sameQueueAudio} from '../../services/download/downloadRecord';
import {audioEngine} from '../../services/audio/audioEngine';
import {planJoin,renderRange,type Blend,type Edge,type Join} from '../../services/audio/phraseJoin';
import {preparePair,type PairSource} from '../../services/audio/pairSource';
import {borrowPair,type PairEnd,type Transport} from '../../services/audio/pairOutput';
import {pairForeground,pairOutputCanResume,pairOutputStamp,watchPairBoundary,type PairBoundaryLoss} from '../../services/audio/pairBoundary';
import {storedLyricsInfo,useStoredLyrics} from '../../services/lyrics/lyricsStore';
import {isLyricsEditorActive} from '../../services/lyrics/editingSession';

type Setup=Blend|'original';
type State={source?:PairSource;issue?:string};
type Play={full:boolean;reference:boolean;time:number;duration:number;offset:number;paused:boolean;transport?:Transport};
const clock=(seconds:number)=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
const tint=['#F8CE86','#8EE3DB'];

function envelope(edge:Edge,from:number,to:number,tail:boolean,trim:number) {
  const n=to-from;
  const pad=Math.round(trim*100/edge.rate);
  const values=tail?edge.rms.slice(edge.rms.length-pad-n,edge.rms.length-pad):edge.rms.slice(pad,pad+n);
  const max=Math.max(.01,...values);
  let path='';
  for(let i=0;i<100;i++){
    const v=values.slice(Math.floor(n*i/100),Math.floor(n*(i+1)/100));
    const px=from+n*i/100,amp=Math.max(...v)/max;
    path+='M'+px+' '+(tail?30:34)+'v'+(tail?-1:1)*(1+25*Math.sqrt(amp));
  }
  return path;
}
const Wave=React.memo(function Wave({source,join}:{source:PairSource;join?:Join}){
  const n=Math.round((join?.overlap??0)*100/source.a.rate);
  return <View style={styles.wave} accessible={false}>
    <Svg width="100%" height="100%" viewBox={'0 0 '+(800+n)+' 64'} preserveAspectRatio="none">
      <Rect x={400} y={0} width={Math.max(2,n)} height={64} fill="#ffffff" opacity={.09}/>
      <Path d={envelope(source.a,0,400+n,true,join?.trimA??0)} strokeWidth={3.1} stroke={tint[0]}/>
      <Path d={envelope(source.b,400,800+n,false,join?.trimB??0)} strokeWidth={3.1} stroke={tint[1]}/>
    </Svg>
  </View>;
});

export function JukeboxPane({close,video,back}:{close:()=>void;video:boolean;back?:React.RefObject<(()=>boolean)|null>}){
  const app=useHolySic();
  const choiceKeys=useCheckedKeys();
  const {queue,queueIndex,prefs,downloads,jukeboxLiveState,queuePlaybackToken,listeningQueueStamp,isPlaying,
    isBuffering,isPlayerOpen,repeatMode,shuffle,sleepActive,isBlocked,volume}=app;
  const vi=prefs.language==='vi';
  const {width,height}=useWindowDimensions();
  const landscape=width>=540&&height<width;
  const art=Math.min(176, Math.max(68,Math.floor(landscape?Math.min(width*.17,height*.28):Math.min((width-68)/2,height*.21))));
  const gap=height>720?18:height<620?7:10;
  const token=queuePlaybackToken();
  const owner=useMemo(()=>({queue,index:queueIndex,token}),[queue,queueIndex,token]);
  const [step,setStep]=useState<{owner:typeof owner;index:number}>();
  const index=step?.owner===owner?step.index:queueIndex;
  const [attempt,setAttempt]=useState(0);
  const [style,setStyle]=useState<{pair:string;mode:Setup}>({pair:'',mode:'flow'});
  const [{source,issue},setState]=useState<State>({});
  const [play,setPlay]=useState<Play>();
  const [notice,setNotice]=useState<PairEnd|'transport'|''>('');
  const active=useRef<AbortController|null>(null);
  const [picker,setPicker]=useState<0|1>();
  const browseBack=useRef<(()=>boolean)|null>(null);
  const lastBrowse=useRef<PairBrowseDraft>(freshPairBrowse());
  const rememberBrowse=React.useCallback((draft:PairBrowseDraft)=>{lastBrowse.current=draft;},[]);
  const firstButton=useRef<View>(null), secondButton=useRef<View>(null);
  const dismissPicker=React.useCallback(()=>{
    if(picker===undefined)return false;
    const button=picker===0?firstButton:secondButton;
    setPicker(undefined);
    if(Platform.OS==='web')requestAnimationFrame(()=>button.current?.focus());
    return true;
  },[picker]);
  useLayoutEffect(()=>{
    if(!back)return;
    const go=()=>picker!==undefined&&browseBack.current?.()?true:dismissPicker();
    back.current=go;
    return ()=>{if(back.current===go)back.current=null};
  },[back,dismissPicker,picker]);
  const [chosen,setChosen]=useState<readonly [Track|undefined,Track|undefined]>();
  // Track choices are a draft. They aren't permission to keep using the
  // audio output if the real song or a queue occurrence has moved on.
  const a=chosen?chosen[0]:queue[index], b=chosen?chosen[1]:queue[index+1];
  const waitingOriginal=useRef<{owner:typeof owner;engine:string;output?:number}|undefined>(undefined);
  const [canResume,setCanResume]=useState(false);
  const showingQueue=!!jukeboxLiveState;
  const shownIndex=showingQueue?queueIndex:index;
  const shownSongs=showingQueue?queue.slice(queueIndex,queueIndex+2):[a,b];
  const data=useRef(app); data.current=app;
  const manual=(id:string|undefined)=>id?(prefs.lyricsOffsets?.[id]||0)/1000:0;
  const offsetA=manual(a?.id),offsetB=manual(b?.id);
  useStoredLyrics();
  const recording=(t?:Track)=>t?JSON.stringify([editionKey(t),t.savedAlbumAt]):'';
  const audioKey=(t?:Track)=>{
    const d=t&&matchingDownload(t,downloads);
    return d?[d.audioCopy,d.localUri,d.sizeBytes,d.downloadedAt,d.ambiguousLegacy]:[];
  };
  const lyricKey=(t?:Track)=>{
    const item=storedLyricsInfo(t);
    return item?[item.kind,item.savedAt,item.bodyId]:[];
  };
  const pairKey=recording(a)+'/'+recording(b);
  const inputKey=JSON.stringify([audioKey(a),audioKey(b),lyricKey(a),lyricKey(b),offsetA,offsetB]);
  const current=(expected=owner)=>expected.queue===data.current.queue&&expected.index===data.current.queueIndex&&
    expected.token===queuePlaybackToken()&&data.current.isPlayerOpen;
  const stillPaused=()=>{
    const held=waitingOriginal.current;
    return !!held&&current(held.owner)&&!data.current.isPlaying&&pairOutputCanResume()&&audioEngine.hasActiveSource()&&
      held.engine===audioEngine.sessionEpoch()&&held.output===pairOutputStamp();
  };
  const message=(v:string,en:string)=>vi?v:en;
  let blocked='';
  if(jukeboxLiveState?.phase==='preparing')blocked=message('Chờ một chút để app kiểm tra điểm nối. Chưa đổi thứ tự phát.',
     'Checking the transition. The queue order is unchanged.');
  else if(jukeboxLiveState?.phase==='playing')blocked=isPlaying
    ? message('Đang nghe bản nối trong hàng chờ, không phải bản nghe thử.', 'This is a live queue blend, not an audition.')
    : message('Bản nối trong hàng chờ đang tạm dừng.', 'The queue blend is paused.');
  else if(!current())blocked=message('Đang cập nhật lượt phát.','Updating the playback occurrence.');
  else if(!a||!b)blocked=message('Chọn đủ hai bản thu để nghe thử.','Choose both recordings to audition.');
  else if(prefs.bitPerfect)blocked=message('Đang nghe nguyên bản (Bit-perfect).','Bit-perfect is on.');
  else if(video)blocked=message('Không ghép khi đang xem MV.','Unavailable during music videos.');
  else if((!chosen&&(shuffle||repeatMode!=='OFF'))||sleepActive)
    blocked=message('Hẹn giờ hoặc chế độ phát đang giữ đầu ra. Chọn riêng hai bài để nghe thử khi có thể.','A timer or playback mode owns the output. Choose a separate pair when available.');
  else if(a.id===b.id&&!recordingTagsConflict(a,b)||isBlocked(a)||isBlocked(b))blocked=message('Chọn hai bản thu khác nhau có thể phát.','Choose two different, playable recordings.');
  else if(!chosen&&continuesAlbum(a,b))blocked=message('Hai bài cùng album. Chọn riêng hai bài nếu muốn thử điểm nối.','Same album. Choose a separate pair to audition a blend.');
  else if(isBuffering||listeningQueueStamp(chosen?'audition':undefined)<0||isLyricsEditorActive(a.id)||isLyricsEditorActive(b.id))blocked=message('Đang có tác vụ phát khác.','Another playback action is active.');
  const reason=useRef('');reason.current=blocked;
  const stop=React.useCallback(()=>{
    const item=active.current;
    active.current=null;
    item?.abort();
    setPlay(undefined);
  },[]);
  const clearOriginal=React.useCallback(()=>{
    waitingOriginal.current=undefined;
    setCanResume(false);
  },[]);
  const lose=React.useCallback((why:PairBoundaryLoss|'transport')=>{
    const usedOutput=!!active.current||!!waitingOriginal.current;
    if(usedOutput){
      stop();
      clearOriginal();
      setNotice(why);
    }
  },[stop,clearOriginal]);
  const lastOwner=useRef(owner);
  useLayoutEffect(()=>{
    if(lastOwner.current===owner)return;
    lastOwner.current=owner;
    lose('transport');
    if(chosen)setNotice(n=>n==='output-changed'||n==='left'?n:'transport');
  },[owner,chosen,lose]);
  useLayoutEffect(()=>{
    setState({});
    setPlay(undefined);
    if(blocked||!isPlayerOpen||!a||!b)return;
    const scan=new AbortController();
    void preparePair([a,b],downloads,scan.signal,[offsetA,offsetB]).then(result=>{
      if(scan.signal.aborted)return;
      setState({source:result});
    }).catch(err=>{if(!scan.signal.aborted)setState({issue:err.message})});
    return ()=>{
      scan.abort();
      const item=active.current;
      active.current=null;
      item?.abort();
    };
    // Reopening/canceling a source picker must not re-decode the same
    // two files. Runtime boundary checks still reverify exact bytes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pairKey,inputKey,attempt,blocked,isPlayerOpen]);
  useEffect(()=>watchPairBoundary(lose),[lose]);
  // Local deletion/replacement in another app tab invalidates this capture.
  useEffect(()=>{
    if(typeof window==='undefined'||!window.addEventListener)return;
    const stale=(event:StorageEvent)=>{
      if(event.key===null||event.key===DOWNLOAD_KEY){stop();setAttempt(v=>v+1)}
    };
    window.addEventListener('storage',stale);
    return ()=>window.removeEventListener('storage',stale);
  },[]);
  const plans=useMemo(()=>source&&({
    short:planJoin(source.a,source.b,'short'), flow:planJoin(source.a,source.b,'flow'),
    long:planJoin(source.a,source.b,'long'), original:undefined,
  }),[source]);
  const suggested=plans?.flow?'flow':plans?.short?'short':plans?.long?'long':'original';
  const requested=style.pair===pairKey?style.mode:'flow';
  const choice=requested==='original'||plans?.[requested]?requested:suggested;
  const join=plans?.[choice];
  const start=async(full:boolean,reference=false)=>{
    if(!source||active.current||!current()||blocked||isPlaying||isBuffering||volume<=0||!pairForeground())return;
    const mode=chosen?'audition':undefined;
    const stamp=listeningQueueStamp(mode),epoch=audioEngine.sessionEpoch();
    if(stamp<0)return;
    const controller=active.current=new AbortController(), signal=controller.signal;
    const valid=()=>!signal.aborted&&current()&&pairForeground()&&!reason.current&&
      !data.current.isPlaying&&data.current.volume===volume&&listeningQueueStamp(mode)===stamp&&
      !!a&&!!b&&sameQueueAudio([a,b],downloads,data.current.downloads)&&audioEngine.sessionEpoch()===epoch;
    const ended=(why:PairEnd)=>{
      if(controller!==active.current)return;
      if(why==='output-changed'||why==='left'||why==='interrupted')clearOriginal();
      stop();setNotice(why);
    };
    const session=borrowPair(signal,valid,ended);
    if(!session)return ended('busy');
    const selected=reference?undefined:join;
    const range=renderRange(source.a,source.b,selected,full);
    const track:Play={full,reference,time:0,duration:(range.end-range.start)/source.a.rate,
      offset:range.start/source.a.rate,paused:false};
    setNotice('');setPlay(track);
    try{
      await source.verify(downloads);
      if(!valid())return ended('interrupted');
      await audioEngine.ensureInitialized();
      if(!valid())return ended('interrupted');
      const uri=await source.render(selected,full,signal);
      await source.verify(downloads);
      if(!valid())return ended('interrupted');
      const transport=await session.play(uri,volume,(time,paused)=>{
        if(!signal.aborted)setPlay(before=>before&&{...before,time,paused});
      });
      if(transport&&!signal.aborted)setPlay(before=>before&&{...before,transport});
    }catch{ended('error')}
  };
  const button=(id:string,label:string,icon:keyof typeof Ionicons.glyphMap,action:()=>void,
                primary=false,disabled=false)=>(
    <Tap testID={'jb-'+id} accessibilityLabel={label} accessibilityRole="button" onPress={action}
      disabled={disabled} accessibilityState={{disabled}}
      style={[styles.button,primary&&styles.primary,disabled&&{opacity:.35}]}>
      <Ionicons name={icon} color={primary?'#171719':'white'} size={17}/>
      <Text style={[styles.buttonText,primary&&{color:'#171719'}]}>{label}</Text>
    </Tap>);
  const status=blocked||(issue?(issue==='missing'?message('Cần cả hai bản thu trong Tệp trên máy hoặc Đã tải.','Both tracks must be in Local files or Downloads.'):
    issue==='rate'?message('Hai tệp có tần số lấy mẫu khác nhau; iOS chưa ghép trực tiếp được cặp này.','These files have different sample rates; iOS cannot blend this pair directly yet.'):
    issue==='short'?message('Một đoạn dưới 12 giây. Chọn bản thu đầy đủ hơn để phân tích.','One clip is shorter than 12 seconds. Choose a longer recording.'):
    issue==='size'?message('Chọn cặp ngắn hơn, tổng tối đa 10 phút.','Choose a shorter pair, up to 10 minutes total.'):
    message('Không mở được định dạng của một trong hai tệp. Kiểm tra bản tải hoặc đổi bài để thử.','One of these files could not be decoded. Check the download or try another track.')):
    !source?message('Đang dò nhịp hai bản thu…','Reading both recordings…'):'');
  const sounding=play?.reference?undefined:join;
  const span=source?renderRange(source.a,source.b,sounding,false):undefined;
  const seconds=(c:number)=>c.toFixed(2).replace('.',vi?',':'.');
  const trim=sounding&&source?(sounding.trimA+sounding.trimB)/source.a.rate:0;
  const voiceHint=!!source&&(source.a.voice!==undefined||source.b.voice!==undefined);
  const compare=!play?.full&&!!join&&!!play?.transport;
  const switchReference=()=>{
    if(!compare||!play?.transport||!active.current)return;
    const reference=!play.reference;
    stop();void start(false,reference);
  };
  const seam=source&&span?span.firstB/source.a.rate:0;
  const played=play?play.offset+play.time:0;
  const inWindow=played>=seam-4&&played<=seam+4+(sounding?.overlap??0)/(source?.a.rate??1);
  const on=play?.transport?played>=seam+(source?(sounding?.overlap??0)/source.a.rate/2:0)?1:0:-1;
  const move=(by:number)=>{if(!current())return;stop();setChosen(undefined);setStep({owner,index:index+by});setNotice('')};
  const resumeOriginal=()=>{
    if(!stillPaused()){clearOriginal();return}
    clearOriginal();
    stop();audioEngine.play();
  };
  const noticeNode=!play&&notice&&notice!=='ended'?<Text testID="jb-notice" style={styles.notice} accessibilityLiveRegion="polite">
        {notice==='output-changed'?message('Đầu ra âm thanh đã thay đổi. Bản nghe thử đã dừng. Hãy chọn phát lại khi sẵn sàng.',
          'The audio output changed. The audition stopped. Play again when you are ready.'):
          notice==='left'?message('Đã dừng nghe thử khi rời màn hình. Không tự phát lại.',
            'The audition stopped when you left. Nothing restarts automatically.'):
          notice==='transport'?message(chosen?'Lượt phát đã đổi. Vẫn giữ cặp bạn chọn.':'Lượt phát đã đổi. Bản nghe thử đã dừng.',
            chosen?'Playback changed. Your selected pair is still here.':'Playback changed. The audition stopped.'):
          notice==='busy'?message('Đầu ra đang bận. Tạm dừng âm thanh khác rồi thử lại.','Audio busy. Pause other playback and retry.'):
          notice==='error'?message('Không phát được. Kiểm tra tệp và dung lượng trống.','Cannot play. Check files and free space.'):
          message('Đã dừng. Hàng chờ vẫn như cũ.','Stopped. Queue unchanged.')}</Text>:null;
  if(picker!==undefined)return <JukeboxPicker slot={picker} other={picker===0?b:a} close={dismissPicker}
    initial={lastBrowse.current} remember={rememberBrowse} back={browseBack}
    pick={track=>{setChosen(picker===0?[track,b]:[a,track]);setNotice('');dismissPicker()}}/>;
  return <View style={styles.root} testID="jb-pane">
    <View style={styles.header}>
      <Tap style={styles.back} onPress={()=>{stop();clearOriginal();close()}} testID="jb-back" accessibilityRole="button"
           accessibilityLabel={message('Về hàng chờ','Back to queue')}>
        <Ionicons name="chevron-back" size={22} color="white"/><Text style={styles.title}>Jukebox</Text>
      </Tap>
      {!chosen&&!showingQueue&&queue.length>queueIndex+2&&[-1,1].map(by=>
        <Tap key={by} testID={by===1?'jb-next':'jb-prev'} accessibilityRole="button"
          accessibilityLabel={by===1?message('Cặp sau','Next pair'):message('Cặp trước','Previous pair')}
          style={[styles.step,(index+by<queueIndex||index+by>=queue.length-1)&&{opacity:.28}]}
          disabled={index+by<queueIndex||index+by>=queue.length-1} onPress={()=>move(by)}>
          <Ionicons name={by===1?'arrow-forward':'arrow-back'} size={19} color="white"/>
        </Tap>)}
    </View>
    <ScrollView contentContainerStyle={{flexGrow:1,paddingBottom:14}}
      keyboardShouldPersistTaps="handled">
      {showingQueue&&<LiveJukeboxSettings inQueue onReturn={close} />}
      <View style={[styles.section,landscape&&!showingQueue&&styles.shortSection]}>
        <Text style={styles.sectionLabel} accessibilityRole="header">
          {showingQueue?message('Trong hàng chờ', 'In your queue'):message('Nghe thử riêng', 'Audition separately')}
        </Text>
        {!showingQueue&&!play&&!!a&&!!b&&<Tap testID="jb-swap" style={styles.swap} accessibilityRole="button"
          accessibilityLabel={message('Đảo thứ tự','Swap order')} onPress={()=>setChosen([b,a])} feedback="opacity">
          <Ionicons name="swap-horizontal" color={tint[1]} size={21}/>
        </Tap>}
      </View>
      <View style={{flexDirection:landscape?'row':'column',gap:landscape?25:gap,
        alignItems:landscape&&!showingQueue?'flex-start':'center'}}>
        <View style={[styles.sleeves,landscape&&{width:'41%'}]}>
          {([0,1] as const).map(i=>{
            const track=shownSongs[i];
            const caption=i===0?message('Bài đầu','First song'):message('Bài nối','Next song');
            const shape={width:art,height:art,maxWidth:'100%' as const,borderRadius:11};
            const sleeve=track?<ArtworkImage trackId={track.id} recording={track} accessible={false}
              source={{uri:track.artworkUrl}} fallbackSeed={track.title} style={shape}/>:
              <View style={[shape,styles.emptySleeve]}>
                <Ionicons name="add-outline" size={25} color={tint[i]}/>
                <Text style={[styles.emptyTitle,{color:tint[i]}]}>{caption}</Text>
              </View>;
            return <View key={i} style={styles.song}>
              {!showingQueue&&!play?
                <Tap ref={i===0?firstButton:secondButton} testID={i===0?'jb-choose-first':'jb-choose-second'}
                  onPress={()=>setPicker(i)} accessibilityRole="button" feedback="opacity"
                  accessibilityLabel={message(track?'Đổi '+caption.toLowerCase():'Chọn '+caption.toLowerCase(),
                    (track?'Change ':'Choose ')+caption.toLowerCase())}
                  accessibilityHint={track?[track.title,track.artist,track.album].filter(Boolean).join(' · '):undefined}
                  style={[shape,styles.sleeveControl]}>
                  {sleeve}
                  {!!track&&<View pointerEvents="none" style={styles.sleeveBadge}>
                    <Ionicons name="albums-outline" color="#fff" size={16}/>
                    <Text style={styles.sleeveBadgeText}>{message('Đổi','Change')}</Text>
                  </View>}
                </Tap>:sleeve}
              {!!track&&<>
                <View style={styles.identity}>
                  {on===i?<Ionicons name={play?.paused?'pause':'musical-notes'} color={tint[i]} size={16}/>:
                    <Text style={[styles.index,{color:tint[i]}]}>{chosen?(i===0?'A':'B'):'#'+(shownIndex+i+1)}</Text>}
                  <Text style={[styles.name,{color:tint[i]}]} numberOfLines={2}>{track.title}</Text>
                </View>
                <Text style={[styles.sub,{textAlign:'center'}]} numberOfLines={2}>
                  {[track.artist,track.album,track.releaseYear].filter(Boolean).join(' · ')}
                </Text>
              </>}
            </View>;
          })}
        </View>
        <View style={[{width:'100%',gap},landscape&&{flex:1,gap:6}]}>
      {status?<><Text style={styles.sub} accessibilityLiveRegion="polite">{status}</Text>{noticeNode}</>:source&&<>
        <View>
          <Wave source={source} join={sounding}/>
          {play&&inWindow&&<View pointerEvents="none" style={[styles.cursor,{left:(100*Math.max(0,Math.min(1,
            (played-seam+4)/(8+(sounding?.overlap??0)/source.a.rate))))+'%' as `${number}%`}]}/>}
        </View>
        {!play&&suggested!=='original'&&<View {...choiceKeys} accessibilityRole="radiogroup" accessibilityLabel={message('Độ dài nối','Transition length')} style={styles.options}>
          {(['original','short','flow','long'] as const).map((key,i)=>
            <Tap key={key} accessibilityRole="radio" aria-checked={key===choice} testID={'jb-'+key} disabled={key!=='original'&&!plans?.[key]}
              accessibilityHint={key!=='original'&&!plans?.[key]?message('Chưa có điểm nối tin cậy ở độ dài này','No reliable join at this length'):undefined}
              accessibilityState={{checked:key===choice,disabled:key!=='original'&&!plans?.[key]}} onPress={()=>{setStyle({pair:pairKey,mode:key});setNotice('')}}
              style={[styles.choice,key===choice&&styles.chosen,key!=='original'&&!plans?.[key]&&{opacity:.48}]}>
              <Text style={[styles.buttonText,{color:key===choice?'white':'#c9c8ca'}]}>
                {(vi?['Gốc','Ngắn','Vừa','Dài']:['Original','Short','Medium','Long'])[i]}
              </Text>
            </Tap>)}
        </View>}
        <Text style={[styles.sub,{textAlign:'center'}]} testID="jb-analysis" accessibilityLiveRegion="polite">{sounding?
          sounding.bpm+' BPM · '+seconds(sounding.overlap/source.a.rate)+message(' giây giao nhau',' s overlap'):
          suggested==='original'?(voiceHint?message('Chưa có điểm nối phù hợp nhịp và mốc lời. Giữ nguyên hai bài.','No transition fits the beat and known lyric cues. Keeping both tracks intact.'):
            message('Chưa có điểm nối đủ tin cậy. Giữ nguyên hai bài.','No reliable transition. Keeping both songs intact.')):
          message('Bản gốc · Không bỏ quãng lặng, không chồng nhạc.','Original · No silence removed, no overlap.') }</Text>
        {trim>0&&<Text style={styles.hint}>{message('Bỏ '+seconds(trim)+' giây gần như im lặng ở mép hai bài.',
          'Skips '+seconds(trim)+' s of nearly silent padding at the join.')}</Text>}
        {noticeNode}
        {play?<View style={{gap:7}}>
          {!!play.transport&&<ScrubBar value={play.time/play.duration} thumb thickness={4}
            color="#f9f9f9" style={{marginVertical:-5}} step={Math.min(1,5/play.duration)}
            accessibilityLabel={message('Tua bản nối','Seek pair')}
            accessibilityValueText={clock(play.time)+' / '+clock(play.duration)}
            onCommit={v=>play.transport?.seek(Math.min(play.duration-.03,v*play.duration))}/>}
          <Text style={styles.counter}>{play.transport?
             (play.full?message('Cả cặp','Both songs'):play.reference?message('So sánh · Gốc','Compare · Original'):message('Điểm nối','Transition'))+'   ·   '+clock(play.time)+' / '+clock(play.duration):
             message('Đang chuẩn bị âm thanh…','Preparing audio…')}</Text>
          <View style={styles.actions}>
            {play.transport&&button('pause',play.paused?message('Tiếp tục','Resume'):message('Tạm dừng','Pause'),
              play.paused?'play':'pause',play.paused?play.transport.resume:play.transport.pause,true)}
            {play.transport&&button('seam',message('Về điểm nối','Go to blend'),'repeat',
              ()=>play.transport?.seek(Math.max(0,seam-play.offset-3)))}
            {button('stop',message('Dừng','Stop'),'stop',stop)}
          </View>
          {compare&&<Tap testID="jb-compare" accessibilityRole="button" onPress={switchReference} style={styles.compare}>
            <Ionicons name="swap-horizontal" size={18} color={tint[1]}/>
            <Text style={[styles.buttonText,{color:tint[1]}]}>{play.reference?message('Nghe lại bản nối','Back to edited blend'):
              message('So sánh với bản gốc','Compare with original')}</Text>
          </Tap>}
        </View>:volume<=0?<Text style={styles.sub}>{message('Tăng âm lượng để nghe.','Raise the volume to listen.')}</Text>:
        isPlaying?button('quiet',message('Tạm dừng bài đang phát','Pause current song'),'pause',()=>{
          if(current()&&data.current.isPlaying&&pairForeground()){
            audioEngine.pause();
            waitingOriginal.current={owner,engine:audioEngine.sessionEpoch(),output:pairOutputStamp()};
            setCanResume(true);
          }
        },true):<View style={styles.actions}>
          {button('preview',message('Nghe điểm nối','Play transition'),'play',()=>void start(false),true)}
          {button('full',message('Phát cả hai','Play both'),'albums-outline',()=>void start(true))}
        </View>}
        {canResume&&!play&&stillPaused()&&
          button('resume-original',message('Tiếp tục bài đang nghe','Resume current song'),'play',resumeOriginal)}
        <Text style={styles.hint}>{message('Nghe thử không đổi hàng chờ. Rời màn hình sẽ dừng bản nghe thử.',
          'An audition never changes the queue. Leaving stops the audition.')}</Text>
      </>}
      {!!issue&&!blocked&&<View style={styles.actions}>{button('retry',message('Thử lại','Retry'),'refresh',()=>setAttempt(v=>v+1))}</View>}
        </View>
      </View>
      {!showingQueue&&<View style={styles.automatic}><LiveJukeboxSettings inQueue onReturn={close}/></View>}
    </ScrollView>
  </View>;
}
const styles=StyleSheet.create({
  root:{flex:1,width:'100%',maxWidth:850,alignSelf:'center'},
  sleeves:{width:'100%',flexDirection:'row',gap:12},
  identity:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,marginTop:6},
  index:{fontSize:12,fontWeight:'500',fontVariant:['tabular-nums']},
  header:{flexDirection:'row',alignItems:'center',marginBottom:6},
  back:{flex:1,flexDirection:'row',alignItems:'center',minHeight:44,gap:4},
  title:{fontSize:19,color:'white',fontWeight:'800',flexShrink:1},
  step:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  song:{flex:1,minWidth:0,gap:5,alignItems:'center'},
  name:{fontSize:16,fontWeight:'700',flexShrink:1,textAlign:'center'},
  sub:{color:'#e3e1e1',fontSize:13},hint:{fontSize:12,color:'#cccace',marginTop:3,textAlign:'center'},
  notice:{color:'#f8f6f0',fontSize:13,lineHeight:19,fontWeight:'500'},
  section:{minHeight:44,flexDirection:'row',alignItems:'center',marginTop:4,marginBottom:1},
  shortSection:{marginTop:0},
  automatic:{marginTop:18},
  sectionLabel:{flex:1,color:'#fff',fontSize:14,fontWeight:'700'},
  swap:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  sleeveControl:{overflow:'hidden'},sleeveBadge:{position:'absolute',right:7,bottom:7,
    flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:8,paddingVertical:4,
    borderRadius:12,backgroundColor:'#08090be0'},
  sleeveBadgeText:{fontSize:11,fontWeight:'700',color:'#fff'},
  emptySleeve:{borderWidth:1,borderColor:'#ffffff26',backgroundColor:'#ffffff09',
    alignItems:'center',justifyContent:'center',gap:5},
  emptyTitle:{fontSize:13,fontWeight:'700',textAlign:'center'},
  wave:{height:60,marginVertical:4},cursor:{position:'absolute',top:2,bottom:2,width:2,backgroundColor:'#fff'},
  options:{flexDirection:'row',flexWrap:'wrap',columnGap:3,borderBottomWidth:1,borderColor:'#ffffff20'},
  choice:{minHeight:44,flexGrow:1,alignItems:'center',justifyContent:'center',borderBottomWidth:2,
    paddingHorizontal:6,borderColor:'transparent'},chosen:{borderColor:tint[1]},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:7},
  button:{minHeight:44,justifyContent:'center',flexDirection:'row',alignItems:'center',gap:6,
    paddingHorizontal:12,paddingVertical:6,borderRadius:22,backgroundColor:'#ffffff1d',flexGrow:1,flexShrink:1},
  primary:{backgroundColor:'#f8f6f0'},buttonText:{color:'white',fontSize:14,fontWeight:'700',flexShrink:1},
  compare:{minHeight:44,alignSelf:'center',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,paddingHorizontal:8},
  counter:{fontSize:13,color:'white',fontVariant:['tabular-nums']},
});
