import {Ionicons} from '@expo/vector-icons';
import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AppState,FlatList,Platform,Text,View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useHolySic} from '../../context/HolySicContext';
import {audioEngine} from '../../services/audio/audioEngine';
import {PlaybackClock,usePositionSecWhile} from '../../services/audio/playbackClock';
import {AppActivity} from '../../services/appActivity';
import {lyricAt} from '../../services/lyrics/passage';
import type {LyricsData} from '../../types/music';
import {emptyBook,moveEdge,passageKey,validPassage,recentPassage,samePassage,
  type Edge,type Passage,type PassageBook} from '../../services/playback/listeningPassage';
import {holdPassage,repeatPassage} from '../../services/playback/passageRepeat';
import {editPassage,getPassages} from '../../services/playback/passageStore';
import {T as UI,themedSheet} from '../../theme/ui';
import {ArtworkImage} from '../ArtworkImage';
import {formatTimeSec as clock} from '../HolySicIcons';
import {Tap} from '../ui/Tap';
import {ScrubBar} from './ScrubBar';

const caption=(r:Passage)=>clock(r.start)+' – '+clock(r.end);
const awake=()=>AppActivity.isActive()&&AppState.currentState==='active'&&
  (Platform.OS!=='web'||!document.hidden);

// Split the time readout from the editor and the saved list. Nothing else
// here needs audio-clock updates, even during a long repeating chorus.
function LoopProgress({range}:{range:Passage}){
  const pos=usePositionSecWhile(true);
  return <View style={s.position} pointerEvents="none">
    <View style={[s.progress,{width:(100*Math.min(1,Math.max(0,(pos-range.start)/(range.end-range.start))))+'%' as `${number}%`}]}/>
  </View>;
}
type Props={at:number;initial?:Passage;savedFirst?:boolean;valid:()=>boolean;lyrics?:LyricsData;back:()=>void;fontFamily?:string};

export function PassageView({at,initial,savedFirst,valid,lyrics,back,fontFamily}:Props) {
  const app=useHolySic();
  const {currentTrack,durationSec,downloads,resolvedStream,lyricsOffsetSec,playerControlState,
    prefs,isPlaying,isBuffering,togglePlay,seekTo}=app;
  const t=(vi:string,en:string)=>prefs.language==='vi'?vi:en;
  const safe=useSafeAreaInsets();
  const key=currentTrack?passageKey(currentTrack,resolvedStream,downloads):undefined;
  // Keep one second of actual recording after B. Never race the end-of-item
  // hand-off or attempt to rewind an already replaced source.
  const last=Math.max(2,Math.floor(durationSec-1));
  const [range,setRange]=useState(()=>validPassage(initial,last)?initial:recentPassage(at,last));
  const [edge,select]=useState<Edge>('start');
  const [savedOnly,showSavedOnly]=useState(!!savedFirst);
  const liveRange=useRef(range);liveRange.current=range;
  // The loop owns its own immutable bounds. A saved row or a slider edit
  // can change the draft without tearing down its current audio observer.
  const [loop,setLoop]=useState<Passage>();
  const replaces=!!loop&&!samePassage(loop,range);
  const [status,setStatus]=useState('');
  const [pending,setPending]=useState(false);
  const [book,setBook]=useState<PassageBook>();
  const [reload,setReload]=useState(0);
  const busy=useRef(false);
  const listener=useRef<(()=>void)|undefined>(undefined);
  const armed=useRef<Passage | undefined>(undefined);
  const stop=useCallback(()=>{
    listener.current?.();listener.current=undefined;
    armed.current=undefined;setLoop(undefined);
  },[]);
  const owns=useRef(valid);
  owns.current=valid;
  const generation=useRef(0);
  const input=useRef<View>(null);
  const list=useRef<FlatList<Passage>>(null);
  const main=useRef<View>(null);
  useLayoutEffect(()=>{
    const ticket=++generation.current;
    setBook(undefined);
    setPending(false);
    busy.current=false;
    if(Platform.OS==='web')input.current?.focus();
    if(key)void getPassages(key).then(value=>{
      if(ticket===generation.current)setBook(value);
    },()=>{
      if(ticket===generation.current)setStatus(t('Chưa đọc được đoạn đã lưu.','Saved moments unavailable.'));
    });
    return ()=>{generation.current++};
  },[key,reload]);
  useLayoutEffect(()=>()=>{listener.current?.()},[]);
  useEffect(()=>{
    if(loop&&!validPassage(loop,last))stop();
    if(!validPassage(range,last))setRange(recentPassage(at,last));
  },[range,last,at,loop,stop]);
  const saved=book?.items.some(p=>samePassage(p,range));
  const save=async()=>{
    if(!key||!book||busy.current||!valid()||!validPassage(range,last))return;
    const ticket=generation.current;
    busy.current=true;
    setPending(true);setStatus('');
    try {
      const result=await editPassage(key,book.revision,range,!saved);
      if(ticket!==generation.current)return;
      setBook(result.book);
      setStatus(result.stale?t('Danh sách đã đổi. Kiểm tra rồi chọn lại.','List changed. Review and try again.'):
        (saved?t('Đã bỏ lưu · ','Removed · '):t('Đã lưu trên máy · ','Saved locally · '))+caption(range));
    }catch{
      if(ticket===generation.current)setStatus(t('Chưa lưu được thay đổi. Thử lại nhé.','Could not save. Please try again.'));
    }finally{
      if(ticket===generation.current){busy.current=false;setPending(false)}
    }
  };
  const choose=(p:Passage)=>{
    if(samePassage(p,range))return;
    setStatus('');setRange(p);
  };
  const start=(target=range)=>{
    if(!valid()||!awake()||isBuffering||!validPassage(target,last)||!audioEngine.hasActiveSource()||
      !playerControlState()||audioEngine.isJukebox()||
      (armed.current&&samePassage(armed.current,target)))return;
    // Only an explicit "loop this" may replace the current observer. The
    // previous owner detaches before the seek, so it can't rewind the new clip.
    stop();armed.current=target;setStatus('');
    seekTo(target.start);
    if(!isPlaying)togglePlay();
    const owner=()=>{
      if(!awake()||!owns.current()||audioEngine.isJukebox())return;
      const state=playerControlState('passage');
      if(state)return state.stamp+'#'+audioEngine.sessionEpoch();
    };
    let playing=isPlaying,buffering=false;
    const sample=()=>({playing,buffering,time:audioEngine.positionNow(),rate:PlaybackClock.rate()});
    const failed=t('Không thể lặp đoạn trên nguồn phát này.','Cannot repeat this source.');
    setLoop(target);
    let retired=false;
    const unsubscribe=repeatPassage(target,{
      owner,sample,
      rewind:sec=>audioEngine.seekTo(sec),
      subscribe:(tick,end,ownsLoop)=>{
        const release=holdPassage(ownsLoop);
        const offState=AppState.addEventListener('change',s=>{if(s!=='active')end()});
        const offAudio=audioEngine.onStatus(s=>{
          if(s.error||s.didJustFinish){end();return}
          playing=s.isPlaying;buffering=s.isBuffering;tick();
        });
        return ()=>{release();offState.remove();offAudio()};
      },
      done:error=>{
        retired=true;
        if(armed.current!==target)return;
        listener.current=undefined;armed.current=undefined;setLoop(undefined);if(error)setStatus(failed);
      },
    });
    if(!retired)listener.current=unsubscribe;
  };
  const revisit=async(item:Passage,play:boolean)=>{
    if(!key||!valid()||busy.current)return;
    const ticket=generation.current,preserved=liveRange.current;
    busy.current=true;setPending(true);
    try{
      const fresh=await getPassages(key);
      if(ticket!==generation.current||!valid()||liveRange.current!==preserved)return;
      setBook(fresh);
      if(!fresh.items.some(row=>samePassage(row,item))||!validPassage(item,last)){
        setStatus(t('Đoạn đã đổi. Chọn lại nhé.','That passage changed. Choose it again.'));return;
      }
      choose(item);showSavedOnly(false);
      if(play)start(item);
      list.current?.scrollToOffset({offset:0,animated:false});
      if(Platform.OS==='web')requestAnimationFrame(()=>main.current?.focus());
    }catch{
      if(ticket===generation.current&&valid())setStatus(t('Chưa đọc được đoạn đã lưu.','Saved moments unavailable.'));
    }finally{
      if(ticket===generation.current){busy.current=false;setPending(false)}
    }
  };
  const stepped=(by:number)=>moveEdge(range,edge,range[edge]+by,last);
  const title=(s:number)=>lyrics?.synced&&lyricAt(lyrics.lines,s,lyricsOffsetSec)?.text;
  const cue=title(edge==='start'?range.start:range.end-.1);
  const validSaved=book?.items.filter(p=>validPassage(p,last))??emptyBook.items;
  const ready=!!resolvedStream&&!isBuffering&&!audioEngine.isJukebox()&&audioEngine.hasActiveSource();
  const info=audioEngine.isJukebox()?t('Chọn nghe nguyên bản để lặp đoạn.','Switch to original audio to repeat.'):
    !resolvedStream&&!isBuffering?t('Phát bài để nghe lặp đoạn.','Play the song to repeat a passage.'):
    !ready?t('Chờ bản nhạc sẵn sàng.','Waiting for the track.'):
    replaces?t('Đoạn đang chỉnh chưa áp dụng.','Your edited passage is not active yet.'):
    loop?t('Bỏ lặp hoặc đóng để nghe tiếp.','Stop repeating or close to continue.'):
    t('Chọn đầu hoặc cuối rồi kéo để chỉnh.','Select a boundary, then drag to adjust.');
  const saveLabel=saved?t('Bỏ lưu','Unsave'):t('Lưu đoạn','Save');
  const inLoop=!!loop&&!replaces;
  const repeatLabel=inLoop?t('Bỏ lặp','Exit loop'):
    replaces?t('Lặp đoạn mới','Loop the edited passage'):t('Nghe lặp','Loop');
  const exitControl=(pause:boolean)=>{
    const focused=Platform.OS==='web'&&document.activeElement?.matches(':focus-visible');
    stop();
    if(pause&&valid()&&isPlaying)togglePlay();
    if(focused)requestAnimationFrame(()=>main.current?.focus());
  };
  // Keep pause with the range it actually affects when the editor is on a
  // different draft. That leaves the primary and Save together at 320 pt.
  const pauseLoop=loop?<Tap testID="passage-pause" accessibilityRole="button" style={replaces?s.liveStop:s.adjust}
    accessibilityLabel={t('Tạm dừng','Pause')} onPress={()=>exitControl(true)}>
    <Ionicons name="pause" size={22} color={UI.text}/>
  </Tap>:null;
  return <FlatList ref={list} testID="passage-editor" keyboardShouldPersistTaps="handled"
    contentContainerStyle={{paddingHorizontal:20,paddingBottom:safe.bottom+24}}
    data={validSaved} keyExtractor={caption}
    ListHeaderComponent={<>
      <Tap testID="passage-back-to-search" ref={input} accessibilityRole="button" onPress={back} style={s.back}>
        <Ionicons name="chevron-back" color={UI.text2} size={16}/>
        <Text style={[s.detail,{fontFamily}]}>{t('Tìm đoạn nhạc','Find a passage')}</Text>
      </Tap>
      <View style={s.song}>
        <ArtworkImage source={{uri:currentTrack?.artworkUrl}} trackId={currentTrack?.id} recording={currentTrack??undefined}
          neutralFallback style={s.cover}/>
        <View style={{flex:1,gap:4}}>
          <Text style={[s.title,{fontFamily}]} numberOfLines={2}>{currentTrack?.title}</Text>
          <Text style={[s.detail,{fontFamily}]} numberOfLines={2}>{currentTrack?.artist}</Text>
        </View>
      </View>
      {savedOnly?<>
        <Text testID="passage-saved-index" accessibilityRole="header" style={s.saved}>{t('Đoạn đã lưu','Saved moments')}</Text>
        <Text style={[s.info,{fontFamily}]} accessibilityLiveRegion="polite">{status||
          (validSaved.length?t('Chọn đoạn để chỉnh hoặc phát lặp.','Choose a passage to edit or loop.'):
            book?t('Chưa có đoạn đã lưu.','No saved passages yet.'):t('Đang đọc các đoạn đã lưu…','Loading saved passages…'))}</Text>
        {key&&!book&&!!status&&<Tap onPress={()=>{setStatus('');setReload(x=>x+1)}} style={s.adjust} accessibilityRole="button">
          <Text style={s.accent}>{t('Thử lại','Retry')}</Text></Tap>}
      </>:<>
      {loop&&replaces&&<View style={s.live} testID="passage-playing-range">
        <Ionicons name="repeat" size={18} color={UI.gold}/>
        <Text style={s.liveText} accessibilityLiveRegion="polite">
          {t('Đang lặp ','Looping ')+caption(loop)}
        </Text>
        {pauseLoop}
        <Tap style={s.liveStop} testID="passage-stop-range" accessibilityRole="button"
          accessibilityLabel={t('Bỏ lặp ','Exit loop ')+caption(loop)} onPress={()=>exitControl(false)}>
          <Ionicons name="stop-circle-outline" size={25} color={UI.text}/>
        </Tap>
      </View>}
      <View style={s.borders}>
        {(['start','end'] as const).map(id=>{
          const name=replaces
            ? id==='start'?t('Đầu bản chỉnh','Edited start'):t('Cuối bản chỉnh','Edited end')
            : id==='start'?t('Bắt đầu','Start'):t('Kết thúc','End');
          const on=id===edge;
          return <Tap key={id} testID={'passage-'+id} accessibilityRole="button"
            accessibilityState={{selected:on}} accessibilityLabel={name+' '+clock(range[id])}
            onPress={()=>select(id)} style={[s.edge,on&&s.selected]}>
            <Text style={[s.detail,{fontFamily},on&&s.accent]}>{name}</Text>
            <Text maxFontSizeMultiplier={1.3} adjustsFontSizeToFit numberOfLines={1} style={s.time}>{clock(range[id])}</Text>
          </Tap>;
        })}
      </View>
      <View style={s.controls}>
        {([-1,0,1] as const).map(n=>!n?<View key={n} style={{flex:1,justifyContent:'center'}}>
          <ScrubBar thumb value={range[edge]/last} step={1/last}
            opposite={range[edge==='start'?'end':'start']/last}
            color={UI.gold} trackColor={UI.fg(.14)} style={{height:46}}
            accessibilityLabel={edge==='start'?t('Chỉnh điểm đầu','Adjust start'):t('Chỉnh điểm cuối','Adjust end')}
            accessibilityValueText={clock(range[edge])}
            onChange={v=>choose(moveEdge(range,edge,v*last,last))}/>
        </View>:<Tap key={n} testID={n<0?'passage-minus':'passage-plus'} accessibilityRole="button"
          style={[s.adjust,samePassage(range,stepped(n))&&{opacity:.35}]}
          disabled={samePassage(range,stepped(n))}
          accessibilityLabel={n<0?t('Lùi một giây','One second earlier'):t('Tiến một giây','One second later')}
          onPress={()=>choose(stepped(n))}>
          <Text style={s.second}>{n<0?'−1':'+1'} s</Text>
        </Tap>)}
      </View>
      <View style={s.caption}>
        <Text style={[s.cue,{fontFamily}]} numberOfLines={2}>{cue||t('Thời lượng','Duration')}</Text>
        <Text style={s.duration}>{clock(range.end-range.start)}</Text>
      </View>
      <View style={s.actions}>
        <Tap ref={main} testID="passage-loop" accessibilityRole="button" accessibilityLabel={repeatLabel}
          disabled={!inLoop&&!ready} style={[s.primary,!inLoop&&!ready&&{opacity:.5}]} onPress={()=>inLoop?stop():start()}>
          <Ionicons name={inLoop?'stop':'repeat'} size={22} color={UI.bg}/>
          <Text style={[s.main,{fontFamily}]}>{repeatLabel}</Text>
          {inLoop&&loop&&<LoopProgress range={loop}/>}
        </Tap>
        {!replaces&&pauseLoop}
        {!!key&&<Tap testID="passage-save" accessibilityRole="button" accessibilityLabel={saveLabel}
          disabled={pending||!book} style={[s.secondary,(pending||!book)&&{opacity:.5}]} onPress={save}>
          <Ionicons name={saved?'bookmark':'bookmark-outline'} size={18} color={saved?UI.gold:UI.text}/>
          <Text style={[s.save,{fontFamily}]}>{saveLabel}</Text>
        </Tap>}
      </View>
      <Text style={[s.info,{fontFamily}]} accessibilityLiveRegion="polite">{status||info}</Text>
      {!key&&<Text style={[s.info,{fontFamily}]}>{t('Lưu đoạn trên bản tải hoặc tệp có định danh riêng.',
        'Saving requires an identified download or local file.')}</Text>}
      {key&&!book&&!!status&&<Tap onPress={()=>{setStatus('');setReload(x=>x+1)}} style={s.adjust} accessibilityRole="button">
        <Text style={s.accent}>{t('Thử lại','Retry')}</Text></Tap>}
      {!!validSaved.length&&<Text accessibilityRole="header" style={s.saved}>{t('Đoạn đã lưu','Saved moments')}</Text>}
      </>}
    </>}
    renderItem={({item})=>{
      const on=!savedOnly&&samePassage(item,range);
      const listening=!!loop&&samePassage(item,loop);
      return <View style={s.mark}>
        <Tap accessibilityRole="button" accessibilityState={{selected:on}} style={s.selectMark}
          accessibilityLabel={t('Chỉnh đoạn ','Edit ')+caption(item)}
          testID={'passage-saved-'+item.start+'-'+item.end} disabled={pending} onPress={()=>void revisit(item,false)}>
          <Ionicons name={on?'checkmark-circle':'bookmark-outline'} size={18} color={on?UI.gold:UI.text2}/>
          <View style={{flex:1,gap:3}}>
            <Text style={[s.label,on&&s.accent]}>{caption(item)}</Text>
            {!!title(item.start)&&<Text style={[s.detail,{fontFamily}]} numberOfLines={2}>{title(item.start)}</Text>}
          </View>
        </Tap>
        <Tap accessibilityRole="button" disabled={pending||!listening&&!ready}
          accessibilityLabel={(listening?t('Bỏ lặp ','Exit loop '):t('Nghe lặp ','Loop '))+caption(item)}
          testID={'passage-play-'+item.start+'-'+item.end}
          style={[s.adjust,!listening&&!ready&&{opacity:.45}]}
          onPress={()=>{if(listening)stop();else void revisit(item,true)}}>
          <Ionicons name={listening?'stop':'play'} size={18} color={UI.text}/>
        </Tap>
      </View>;
    }}/>;
}

const s=themedSheet(()=>({
  back:{flexDirection:'row',gap:4,alignItems:'center',alignSelf:'flex-start',minHeight:44,marginLeft:-4},
  song:{flexDirection:'row',alignItems:'center',gap:14,marginTop:6,marginBottom:22},
  cover:{height:66,width:66,borderRadius:9},
  title:{fontSize:19,fontWeight:'600',color:UI.text},
  detail:{fontSize:14,color:UI.text2},
  live:{flexDirection:'row',alignItems:'center',gap:8,minHeight:44,paddingLeft:10,marginBottom:8,
    borderRadius:10,backgroundColor:UI.fg(.07)},
  liveText:{flex:1,flexShrink:1,fontSize:14,color:UI.text,fontVariant:['tabular-nums']},
  liveStop:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  borders:{flexDirection:'row',flexWrap:'wrap',gap:12},
  edge:{flexBasis:112,flexGrow:1,alignItems:'center',gap:4,paddingVertical:9,
    borderBottomWidth:2,borderColor:UI.fg(.13)},
  selected:{borderColor:UI.gold},
  time:{fontSize:30,color:UI.text,fontWeight:'500',letterSpacing:-.8,fontVariant:['tabular-nums']},
  accent:{color:UI.gold},
  controls:{flexDirection:'row',alignItems:'center',gap:8,marginTop:8},
  adjust:{minWidth:48,minHeight:48,justifyContent:'center',alignItems:'center'},
  second:{fontSize:15,fontWeight:'600',color:UI.text,fontVariant:['tabular-nums']},
  caption:{flexDirection:'row',alignItems:'center',gap:12,minHeight:38,justifyContent:'space-between'},
  cue:{fontSize:15,color:UI.text2,flexShrink:1},
  duration:{color:UI.text,fontSize:15,fontWeight:'600',fontVariant:['tabular-nums']},
  actions:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8,marginTop:12},
  primary:{flexGrow:1,flexBasis:105,flexDirection:'row',gap:7,paddingHorizontal:12,paddingVertical:12,
    minHeight:50,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:UI.text,overflow:'hidden'},
  position:{position:'absolute',height:3,left:12,right:12,bottom:2,opacity:.64},
  progress:{height:3,backgroundColor:UI.bg},
  main:{color:UI.bg,fontSize:16,fontWeight:'600',flexShrink:1},
  secondary:{flexDirection:'row',alignItems:'center',justifyContent:'center',paddingHorizontal:12,
    flexShrink:1,minHeight:50,gap:6,borderWidth:1,borderColor:UI.fg(.16),borderRadius:15},
  save:{color:UI.text,fontSize:15,fontWeight:'500',flexShrink:1},
  info:{color:UI.text2,fontSize:13,marginTop:12},
  saved:{fontSize:18,fontWeight:'600',color:UI.text,marginTop:24,marginBottom:6},
  selectMark:{flexDirection:'row',alignItems:'center',flex:1,gap:13,minHeight:58,paddingVertical:10},
  mark:{flexDirection:'row',alignItems:'center',gap:6,
    borderTopWidth:1,borderColor:UI.fg(.1)},
  label:{fontSize:16,fontWeight:'600',fontVariant:['tabular-nums'],color:UI.text},
}));
