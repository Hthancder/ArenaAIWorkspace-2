import {useSpaceHold} from '../../services/spaces/runtime';
import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Platform, ScrollView, Text, View, useWindowDimensions} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import Svg, {Path} from 'react-native-svg';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {fitInk} from '../../services/ui/signature';
import {mix} from '../../theme/colorMath';
import type {HolySicPreferences,LyricsEffect,LyricsPosition} from '../../constants/preferences';
import {useHolySic} from '../../context/HolySicContext';
import {useAppActive} from '../../services/appActivity';
import {families, lyricType, transitions, validFamily, type LyricType, type LineTransition} from '../../services/lyrics/lyricStyle';
import {lyricRecordingKey} from '../../services/lyrics/lyricsStore';
import {PlaybackClock} from '../../services/audio/playbackClock';
import {loadPlaybackLyrics, useStoredLyrics} from '../../services/lyrics/lyricsStore';
import type {LyricLine} from '../../types/music';
import {T as UI, themedSheet} from '../../theme/ui';
import {SheetModal} from '../ui/SheetModal';
import {useCheckedKeys} from '../ui/useCheckedKeys';
import {Tap} from '../ui/Tap';
import {LineMotion, LyricTime, QuietLyrics} from './LyricMotion';
import {importLyricFont, useLyricFont} from './lyricFonts';
import type {PreviewRowProps} from './LyricsView';

interface Props {
  effects: {id: LyricsEffect; vi: string; en: string; descVi: string; descEn: string}[];
  settings: boolean;
  scopedMotion?:boolean;
  initialClassic?:boolean;
  onClose: () => void;
  Row: React.ComponentType<PreviewRowProps>;
}

// Static line drawings keep the chooser still while the single live sample runs.
const motif: Partial<Record<LyricsEffect,string>>={
  silk:'M1 14C9 -2 16 25 27 6M1 18C11 2 18 28 27 10',
  echo:'M4 9Q8 12 4 15M9 6Q16 12 9 18M15 4Q24 12 15 20M21 2Q32 12 21 22',
  tonal:'M1 12Q5 4 9 12T17 14L27 4M21 4H27V10',
  glass:'M1 7H11L19 3H27M1 12H10L18 12H27M1 17H9L17 21H27M14 2L7 22',
  ink:'M14 2C10 8 6 10 6 14A8 8 0 1 0 22 14C22 10 18 8 14 2ZM10 14Q10 18 14 18',
  wave:'M2 15V10M8 19V6M14 22V2M20 19V6M26 15V10',
  minimal:'M4 12H24',typewriter:'M3 5H16M9 5V20M6 20H12M21 4V20',
  marker:'M3 21H22M5 16L8 10L17 2L23 8L14 16ZM8 10L14 16',
  glitch:'M4 6H19V10H23M1 12H10M14 12H27M6 14H9V18H23',
  bloom:'M14 2V22M4 12H24M7 5L21 19M21 5L7 19',
  spectrum:'M2 12H5L8 4L12 21L16 9L19 16L22 8L24 12H27',
  lift:'M4 18H24M7 11L14 4L21 11M14 4V14',
  scramble:'M2 7H7C14 7 14 18 21 18H26L23 15M2 18H7Q9 18 11 16M17 9Q19 7 21 7H26L23 4',
  ball:'M2 19Q8 1 15 19Q20 9 25 19M16 6A2.5 2.5 0 1 0 21 6A2.5 2.5 0 1 0 16 6',
  pen:'M1 18C16 12 13 -3 8 8S8 23 14 14S16 21 21 15L27 11',
  bubble:'M9 4H19A7 7 0 0 1 19 18H12L6 22L7 18A7 7 0 0 1 9 4Z',
};
const noop = () => {};
const classic = new Set<LyricsEffect>(['glow','depth','focus','rain']);
// Synthetic stage is only used when the current recording has no known lines.
const phrases = {
  tonal: [['Mây qua ngõ', 'Biển lặng', 'Nắng về'], ['Mây trắng', 'Biển lặng', 'Vẫn về'], ['Mơ', 'Gió', 'Về', 'Ở', 'Vẫn', 'Lặng']],
  vi: [['Mây trắng về', 'Gió vẫn đợi', 'Nắng qua thềm'], ['Mơ về', 'Nắng', 'Vẫn đợi'], ['Mơ','Về','Em']],
  en: [['Soft as rain', 'We drift home', 'Over the sea'], ['Drift', 'We go', 'So far'], ['Go','On','By']],
};
function makeLine(text:string, index:number): LyricLine {
  const words = text.split(' ');
  return {id:String(index), text, startSec:0, endSec:2.3, words:words.map((word, i) => ({
    text:word, startSec:i * 0.57, endSec:i === words.length - 1 ? 2.2 : (i + 1) * 0.57,
  }))};
}

/** Preview up to six cues around the current line, without seeking or
 * acquiring lyrics. Local timings keep their relative spacing at preview scale. */
function previewLyrics(lines:readonly LyricLine[],at:number):LyricLine[] {
  const start=Math.max(0,Math.min(lines.length-1,at));
  const nearby=lines.slice(Math.max(0,start-3),Math.min(lines.length,start+10))
    .filter(line=>!line.isBackground&&!!line.text.trim());
  const next=nearby.findIndex(line=>line===lines[start]);
  const sample=[...nearby.slice(Math.max(0,next)),...nearby.slice(0,Math.max(0,next))].slice(0,6);
  return sample.map((line,i)=>{
    if(!line.words?.length)return {...makeLine(line.text,i),agent:line.agent};
    const start=line.words[0].startSec;
    const span=Math.max(.1,line.words.reduce((end,w)=>Math.max(end,w.endSec),start)-start);
    const time=(v:number)=>Math.max(0,Math.min(2.2,(v-start)/span*2.2));
    return {...line,id:String(i),startSec:0,endSec:2.3,words:line.words.map(word=>({
      ...word,startSec:time(word.startSec),endSec:time(word.endSec),
    }))};
  });
}

// A local clock lets the actual renderer run even with the player paused or empty.
// Advancing the sample never calls seek, updates playback history or touches the queue.
function Preview({Row, effect, mode, size, fontFamily, accent, align, quiet, duet, vi, rate, width, single, scale, epoch, sample}: {
  width:number; single:boolean; scale:number; epoch:number; sample:readonly LyricLine[];
  Row: Props['Row']; effect:LyricsEffect; mode:LineTransition; size:number;
  fontFamily?:string; accent:string; align:LyricsPosition; quiet:boolean; duet:boolean; vi:boolean; rate:number;
}) {
  const [index,setIndex] = useState(0);
  const active = useAppActive();
  const space = (width - (effect==='bubble' ? 72 : 36)) / (size*scale);
  const length = space >= 8.75 ? 0 : space >= 5.9 ? 1 : 2;
  const lang = effect==='tonal' ? 'tonal' : vi ? 'vi' : 'en';
  const lines = useMemo(() => sample.length ? sample : phrases[lang][length].map(makeLine), [sample,lang,length]);
  const at = (n:number)=>lines[n % lines.length];
  const cue = quiet ? epoch : index;
  const period = duet || mode === 'cross' ? 1.86 : 2.34;
  const clock = useMemo(() => {
    const epoch = Date.now();
    return {now:() => quiet ? 2.3 : rate * (Date.now()-epoch)/1000, rate:() => rate, subscribe:() => noop};
  }, [index, active, rate, quiet]);
  useEffect(() => {
    if (!active || quiet) return;
    const timer = setTimeout(() => setIndex(n => n + 1), period * 1000 / rate);
    return () => clearTimeout(timer);
  }, [index, active, period, rate, quiet]);
  const font = size;
  const lineH = Math.ceil(font * 1.4);
  // Keep the picker stationary when switching to/from bubbles.
  const rowH=Math.ceil(lineH*scale)+30;
  const motion=quiet?'none':mode;
  if (!active) return null;
  return <QuietLyrics.Provider value={quiet}>
    <LyricTime.Provider value={clock}>
      {/* No independent scrolling layer here: it used to make all the
          samples look like the same move. Watch the exact live renderer. */}
      <View testID="lyric-style-preview" pointerEvents="none" style={{minHeight:rowH*(single?1:2),maxHeight:rowH*(single?1.55:2.3),overflow:'hidden'}}
        accessible accessibilityLabel={at(cue).text}>
        {motion==='cross'&&!duet&&<View aria-hidden accessible={false} pointerEvents="none"
          style={{position:'absolute',top:0,left:12,right:12,height:rowH,justifyContent:'center'}}>
          <LineMotion preview mode={motion} distance={-1} step={index} leaving duration={460/rate} toneSize={font}>
            {!!index&&<Text numberOfLines={1} style={{color:accent,fontFamily,fontSize:font,lineHeight:lineH,
              fontWeight:'800',textAlign:align==='CENTER'?'center':align==='RIGHT'?'right':'left'}}>
              {at(index-1).text}
            </Text>}
          </LineMotion>
        </View>}
        {(single||lines.length===1?[cue]:[cue,duet&&cue?cue-1:cue+1]).map(n => <View key={n} style={{minHeight:rowH,justifyContent:'center'}}>
          <Row preview line={at(n)} idx={n}
            voiceSide={duet ? (n % 2 ? 'right' : 'left') : undefined}
            isActive={n<=cue} isPast={n<cue} endSec={2.3} effect={effect} accent={accent}
            offset={n<cue ? -period : 0} playing={!quiet&&n<=cue} baseAlign={align==='CENTER'?'center':align==='RIGHT'?'right':'left'}
            fontFamily={fontFamily} font={font} lineH={lineH} onRowLayout={noop} onRowPress={noop}
            transition={n<cue?'none':motion} transitionMs={460/rate} distance={n-cue}/>
        </View>)}
      </View>
    </LyricTime.Provider>
  </QuietLyrics.Provider>;
}

export function LyricStyleSheet({Row, effects, settings, scopedMotion, initialClassic, onClose}: Props) {
  useSpaceHold();
  const {rawPrefs:prefs, currentTrack, lyrics, lyricsOffsetSec, isLoadingLyrics, isPlaying, updatePrefs, haptic, palette, darkPalette, ambient} = useHolySic();
  const {width, height, fontScale} = useWindowDimensions();
  const vi = prefs.language === 'vi';
  const {bottom,left,right} = useSafeAreaInsets();
  const track=currentTrack?.isLive?null:currentTrack;
  const key = track ? 'song:' + track.id : '';
  const sampleKey=lyricRecordingKey(currentTrack);
  const rev=useStoredLyrics();
  const owner=useRef(currentTrack);owner.current=currentTrack;
  const [previewLocal,setPreviewLocal]=useState<{key:string;lines:LyricLine[]}>();
  useEffect(()=>{
    const source=owner.current;
    if(!source||source.isLive)return;
    let active=true;
    void loadPlaybackLyrics(source,false).then(data=>{
      if(active&&data.trackId===source.id)setPreviewLocal({key:sampleKey,lines:data.lines});
    });
    return ()=>{active=false;};
  },[sampleKey,rev]);
  const sampleLines=useMemo(()=>{
    const lines=currentTrack&&!currentTrack.isLive&&!isLoadingLyrics&&lyrics?.trackId===currentTrack.id&&lyrics.lines.length
      ? lyrics.lines : previewLocal?.key===sampleKey?previewLocal.lines:[];
    const at=PlaybackClock.now(isPlaying)-lyricsOffsetSec;
    let index=0;
    for(let i=0;i<lines.length;i++)if(lines[i].startSec<=at)index=i;else break;
    return previewLyrics(lines,index);
    // Keep the preview independent of playback while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[currentTrack?.id,currentTrack?.isLive,isLoadingLyrics,lyrics,previewLocal,sampleKey]);
  const checkedKeys = useCheckedKeys();
  const [tab,setTab] = useState(0);
  const [manage,setManage] = useState(false);
  const [effect,setEffect] = useState(() => effects.find(item => item.id === prefs.lyricsEffect)?.id ?? 'lift');
  const [classicOpen,setClassicOpen]=useState(()=>!!initialClassic||classic.has(effect));
  const [hidden,setHidden] = useState(() => effects.filter(item => item.id !== effect &&
    prefs.hiddenLyricEffects?.includes(item.id)).map(item => item.id));
  const [mode,setMode] = useState(prefs.lyricTransition);
  const [align,setAlign] = useState(prefs.lyricsPosition);
  const [global,setGlobal] = useState(() => lyricType(prefs));
  // A default point size is a base, not a manual override. Preserve the
  // automatic type rhythm of Poetry, Stage and Editorial when editing effects.
  const [auto,setAuto] = useState(!prefs.lyricPoints);
  // The preview follows the real song. A local typography draft therefore
  // has to move with the same owner, not keep a hidden previous song target.
  // Read a fresh setting for the newly active recording without overwriting
  // an existing choice when Save only changes the global effect.
  const [overrideDraft,setOverrideDraft]=useState<{owner:string;value?:LyricType}>();
  const hasDraft=overrideDraft?.owner===sampleKey;
  const local=hasDraft?overrideDraft?.value:
    key&&prefs.songLyricTypes[key]?lyricType(prefs,track?.id):undefined;
  const [localScope,setLocalScope]=useState(!settings&&!!local?sampleKey:'');
  const perSong=!!track&&localScope===sampleKey;
  const setPerSong=(on:boolean)=>setLocalScope(on?sampleKey:'');
  const [staleLocal,setStaleLocal]=useState(false);
  const setLocal=(value?:LyricType)=>{setStaleLocal(false);setOverrideDraft({owner:sampleKey,value});};
  const styleTurn=useMemo(()=>({sampleKey}),[sampleKey]);
  const currentStyleOwner=useRef(styleTurn);currentStyleOwner.current=styleTurn;
  useLayoutEffect(()=>{
    if(localScope&&localScope!==sampleKey)setLocalScope('');
    if(overrideDraft&&overrideDraft.owner!==sampleKey){
      setOverrideDraft(undefined);
      setStaleLocal(true);
    }
  },[overrideDraft,sampleKey,localScope]);
  const initial=useRef({effect,mode,align,hidden,auto,global});
  const [duet,setDuet] = useState(false);
  const [rate,setRate] = useState(1);
  const [epoch,restart] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const alive = useRef(true);
  useEffect(() => {alive.current = true; return () => {alive.current = false;};}, []);
  const type=perSong&&local?local:global;
  const {fontFamily,missing} = useLyricFont(type.family, prefs.fontStyle);
  const changeType = (patch: Partial<LyricType>) => {
    const next = {...type,...patch};
    if (perSong) setLocal(next);
    else {
      setGlobal(next);
      if (patch.size!==undefined) setAuto(false);
    }
  };
  const importFont = async () => {
    const startedFor=styleTurn;
    setBusy(true);
    setError(false);
    try {
      const result = await importLyricFont();
      if (result) {
        updatePrefs({lyricFontNames:{...prefs.lyricFontNames, [result.id]:result.name}});
        if (alive.current&&(!perSong||currentStyleOwner.current===startedFor))changeType({family:result.id});
      }
    } catch { if (alive.current) setError(true); }
    finally { if (alive.current) setBusy(false); }
  };
  const apply = () => {
    const first=initial.current;
    const patch:Partial<HolySicPreferences>={};
    if(effect!==first.effect)patch.lyricsEffect=effect;
    if(mode!==first.mode)patch.lyricTransition=mode;
    if(align!==first.align)patch.lyricsPosition=align;
    if(hidden.join('|')!==first.hidden.join('|'))patch.hiddenLyricEffects=hidden;
    if(auto!==first.auto||global.size!==first.global.size){
      patch.lyricPoints=auto?0:global.size;
      if(!auto)patch.lyricsSize=global.size<=22?'S':global.size>=29?'L':'M';
    }
    if(global.family!==first.global.family)patch.lyricFamily=global.family;
    if(key&&hasDraft&&styleTurn===currentStyleOwner.current){
      const overrides={...prefs.songLyricTypes};
      if(local)overrides[key]=local;
      else delete overrides[key];
      patch.songLyricTypes=overrides;
    }
    if(Object.keys(patch).length)updatePrefs(patch);
    haptic('selection');
    onClose();
  };
  const toggleHidden = (id:LyricsEffect) => {
    if (hidden.includes(id)) {setHidden(hidden.filter(x => x !== id));return;}
    const replacement = effects.find(e => e.id !== id && !hidden.includes(e.id));
    if (!replacement) return;
    if (id === effect) setEffect(replacement.id);
    setHidden([...hidden,id]);
  };
  const quiet = ambient.lowPower || ambient.reduceMotion || prefs.motionFx==='off';
  const tabs = vi ? ['Hiệu ứng', 'Chuyển câu', 'Kiểu chữ'] : ['Effects', 'Transitions', 'Text'];
  const selected = effects.find(e => e.id === effect)!;
  const cue = transitions.find(([id])=>id===mode);
  const followsLayout = auto && !(perSong && local);
  const sizeTag = followsLayout ? (vi?'Tự động':'Auto') : type.size+' pt';
  const caption = tab===2 ? sizeTag : tab===1 ? cue?.[vi?1:2] : vi ? selected.vi : selected.en;
  // On short, wide screens the preview and controls must both stay visible
  // while trying the last effects in the list. No second playback surface.
  const usable = width-left-right;
  const split = usable>=440 && (height<560 || usable>=820);
  const stageW = split ? Math.min(390,Math.floor(usable*.43)) : usable-32;
  const controlsW = split ? usable-stageW-48 : usable-32;
  const [largeLabels,setLargeLabels]=useState(false);
  const scale = Math.max(1,fontScale,largeLabels?2:1);
  const single = scale>1.22 || (height<630 && type.size>29) || height<310 || (!split&&height<475) || (split&&height<390&&type.size>32);
  const wideType=scale>1.22;
  const oneColumn = controlsW/scale < 263;
  // Keep the first four choices anchored while trying other effects.
  const notesHeight=wideType ? undefined : controlsW<265?74:controlsW<390?60:42;
  const columns = oneColumn ? '100%' : controlsW/scale >= 485 ? '32%' : '49%';
  const ink = fitInk(palette.accent,UI.bg);
  const accent = darkPalette.accent;
  const stageBase = mix(darkPalette.gradient?.[0] || '#181721','#08060b',.47);
  const tabRefs = useRef<(View|null)[]>([]);
  const visit = (i:number) => {
    setTab(i);
    setManage(false);
  };
  const choice = (label:string, selected:boolean, action:()=>void, id:string) =>
    <Tap key={id} testID={'style-'+id} accessibilityRole="radio" accessibilityState={{checked:selected}} aria-checked={selected}
      onPress={action} style={[s.choice, selected && {borderColor:ink,backgroundColor:UI.fg(.06)}]}>
      <Text style={[s.label, selected && {color:ink}]}>{label}</Text>
    </Tap>;
  const effectTile = (e:Props['effects'][number])=>{
            const shown = !hidden.includes(e.id);
            const checked = manage ? shown : e.id===effect;
            return <Tap key={e.id} testID={'lyric-'+e.id} accessibilityRole={manage?'checkbox':'button'}
              accessibilityLabel={vi?e.vi:e.en} accessibilityState={manage ? {checked} : {selected:checked}}
              aria-checked={manage?checked:undefined} aria-pressed={manage?undefined:checked}
              disabled={manage && shown && hidden.length===effects.length-1}
              onPress={() => manage ? toggleHidden(e.id) : setEffect(e.id)}
              style={[s.tile,{width:columns},!manage&&checked && {backgroundColor:UI.fg(.08)}]}>
              {!manage && motif[e.id] && <Svg width={22} height={20} viewBox="0 0 28 24" accessible={false}>
                <Path d={motif[e.id]} fill="none" stroke={checked?ink:UI.text2} strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round"/>
              </Svg>}
              <Text style={[s.label,{flex:1,textAlign:'left',color:checked?ink:shown?UI.text:UI.text2}]}>{vi?e.vi:e.en}</Text>
              {manage && <Ionicons name={checked?'checkmark-circle':'ellipse-outline'} size={18} color={checked?ink:UI.text3}/>}
              {!manage && checked && <View style={[s.tick,{backgroundColor:ink}]}/>}
            </Tap>;
  };
  // Measure an invariant, single-line word. Using the first tab itself
  // alternated between its full and short forms when only one wrapped.
  const title = wideType && !split && height<510
    ? vi?'Kiểu lời':'Lyrics'
    : vi?'Kiểu lời nhạc':'Lyrics style';
  const sample = <View testID="style-stage" style={[s.stage,{backgroundColor:stageBase}, split&&{width:stageW}]}>
    <LinearGradient pointerEvents="none" start={{x:0,y:1}} end={{x:1,y:0}}
      colors={[mix(stageBase,'#090912',.64),stageBase,mix(stageBase,accent,.19)]}
      style={{position:'absolute',top:0,bottom:0,left:0,right:0}}/>
    <View style={[s.row,{paddingLeft:12},wideType&&s.bigHeader]}>
      <Text testID="style-caption" style={[s.white,{fontWeight:'700'},!wideType&&{flex:1}]} numberOfLines={wideType?1:2}>{caption}</Text>
      <View style={{flexDirection:'row'}}>
        <Tap onPress={() => setDuet(!duet)} accessibilityRole="button" accessibilityState={{selected:duet}}
          accessibilityLabel={vi?'Song ca':'Duet'} accessibilityHint={vi?'Xem thử hai giọng':'Preview two voices'}
          style={[s.tool,duet&&s.on]}>
          <Ionicons name={duet?'people':'person'} size={17} color="#fff"/>
        </Tap>
        {!quiet&&<Tap accessibilityRole="button" accessibilityState={{selected:rate<1}}
          accessibilityLabel={vi?'Xem chậm một nửa':'Half speed preview'}
          onPress={() => setRate(rate === 1 ? 0.5 : 1)} style={[s.tool,rate<1&&s.on]}>
          <Text style={[s.white,{fontWeight:'600'}]}>{rate===1?'1×':'½×'}</Text>
        </Tap>}
        <Tap accessibilityRole="button" accessibilityLabel={quiet?(vi?'Mẫu tiếp theo':'Next sample'):(vi?'Xem lại':'Replay')}
          style={s.tool} onPress={() => restart(n => n+1)}>
          <Ionicons name={quiet?'chevron-forward':'refresh'} size={18} color="#fff"/>
        </Tap>
      </View>
    </View>
    <Text testID="style-preview-source" numberOfLines={1} style={[s.white,{opacity:.73,fontSize:11,paddingHorizontal:12}]}>
      {sampleLines.length?(vi?'Lời bài đang mở':'Current song lyrics'):(vi?'Lời mẫu':'Sample lyrics')}
    </Text>
    <Preview key={[sampleKey,epoch,effect,mode,duet,tab,rate].join('/')} Row={Row} effect={effect} mode={mode}
      width={stageW} single={single} scale={scale} epoch={epoch} sample={sampleLines}
      size={type.size} fontFamily={fontFamily} accent={accent} align={align}
      quiet={quiet} duet={duet} vi={vi} rate={rate}/>
  </View>;
  return <SheetModal visible wrapTitle still={quiet} title={title} onClose={onClose}
    closeLabel={vi?'Hủy':'Cancel'} action={<Tap testID="style-save" accessibilityRole="button" style={s.tool}
      disabled={busy} onPress={apply}><Text numberOfLines={1}
        onLayout={Platform.OS==='web'?e=>setLargeLabels(e.nativeEvent.layout.height>21):undefined}
        style={[s.label,{color:ink}]}>{vi?'Lưu':'Save'}</Text></Tap>}>
    <View {...checkedKeys} style={[s.body,{marginLeft:16+left,marginRight:16+right},split && s.split]}>
      {sample}
      <View style={{flex:1,minHeight:0,minWidth:0}}>
      <View style={s.tabs} accessibilityRole="tablist">{tabs.map((name,i) =>
        <Tap key={name} accessibilityRole="tab" ref={el=>{tabRefs.current[i]=el;}}
          accessibilityLabel={name} accessibilityState={{selected:tab===i}}
          {...(Platform.OS==='web'?{onKeyDown:(e:React.KeyboardEvent)=>{
            const next = e.key==='ArrowRight' ? (i+1)%3 : e.key==='ArrowLeft' ? (i+2)%3 :
              e.key==='Home'?0:e.key==='End'?2:e.key===' '?i:-1;
            if(next<0)return;
            e.preventDefault();e.stopPropagation();visit(next);tabRefs.current[next]?.focus();
          }}:{})}
          onPress={() => visit(i)} style={[s.tab,wideType&&i===1&&{flex:1.45},tab===i && {borderBottomColor:ink}]}>
          <Text style={[s.label,{color:tab===i ? ink : UI.text2}]}>
            {scale>1.22 ? (vi?['Kiểu','Chuyển','Chữ']:['FX','Move','Text'])[i] : name}
          </Text>
        </Tap>)}</View>
      <ScrollView key={tab} testID="style-options" style={{flex:1,minHeight:0}}
        contentContainerStyle={{paddingBottom:bottom+28}}>
      {quiet && <Text style={s.note}>{vi?'Đang giảm chuyển động theo cài đặt hiện tại.':'Reduced motion is active.'}</Text>}
      {tab===0 && <>
        <View style={[s.row,wideType&&s.bigHeader,{minHeight:notesHeight}]}>
          <Text style={[s.note,!wideType&&{flex:1}]}>{manage ? (vi?'Chọn các kiểu muốn hiện':'Choose visible effects') :
            vi ? selected.descVi : selected.descEn}</Text>
          <Tap testID="style-manage" style={s.tool} accessibilityRole="button" accessibilityState={{expanded:manage}} aria-expanded={manage} onPress={() => setManage(!manage)}>
            <Ionicons name={manage?'checkmark':'options-outline'} size={18} color={ink}/>
            <Text style={{color:ink}}>{manage ? (vi?'Xong':'Done') : (vi?'Ẩn bớt':'Manage')}</Text>
          </Tap>
        </View>
        {manage && <Tap accessibilityRole="button" style={s.tool} onPress={() => setHidden([])}><Text style={s.label}>{vi?'Hiện tất cả':'Show all'}</Text></Tap>}
        {effects.some(e=>classic.has(e.id)&&(manage||!hidden.includes(e.id)))&&<>
          <Tap testID="style-classic-group" accessibilityRole="button" accessibilityState={{expanded:classicOpen}}
            aria-expanded={classicOpen} accessibilityLabel={vi?'Hiệu ứng gốc':'Classic effects'}
            onPress={()=>setClassicOpen(v=>!v)} style={[s.row,{minHeight:44,justifyContent:'space-between'}]}>
            <Text style={s.label}>{vi?'Hiệu ứng gốc':'Classic effects'}</Text>
            <Ionicons accessible={false} name={classicOpen?'chevron-up':'chevron-down'} size={17} color={UI.text2}/>
          </Tap>
          {classicOpen&&<View style={s.tiles}>
            {effects.filter(e=>classic.has(e.id)&&(manage||!hidden.includes(e.id))).map(effectTile)}
          </View>}
        </>}
        <View style={s.tiles}>
          {effects.filter(e => (manage || !hidden.includes(e.id)) && !classic.has(e.id)).map(effectTile)}
        </View>
      </>}
      {tab===1 && <>
        {!quiet&&scopedMotion===false&&mode!=='none'&&<Text style={s.note}>
          {vi?'Kiểu nghe hiện tại đã tắt chuyển động. Vẫn có thể xem trước ở đây.'
             :'Motion is off for the current player look. You can still preview it here.'}
        </Text>}
        <Text style={s.note}>{(vi ? {
          cascade:'Câu đang hát lướt lên, dòng sau theo nhẹ hơn.',
          spring:'Câu mới bật lên, nảy một nhịp rồi đứng yên.',
          horizon:'Câu mới nghiêng từ xa rồi tiến gần và dựng thẳng.',
          cinema:'Câu mới mở dần theo chiều dọc rồi vào nét.',
          cross:'Câu trước mờ dần bên trái, câu mới lướt vào từ phải.',
          none:'Giữ cuộn theo nhạc, tắt hiệu ứng chuyển câu.',
        } : {
          cascade:'The sung line glides up, with the next one following.',
          spring:'The next line springs up and bounces into place.',
          horizon:'The new line tilts from a distance and comes into view.',
          cinema:'The new line opens vertically and comes into focus.',
          cross:'The last line fades left as the new line enters from the right.',
          none:'Follow the music without a transition.',
        })[mode]}</Text>
        <View style={s.grid} accessibilityRole="radiogroup" accessibilityLabel={vi?'Kiểu chuyển câu':'Line transition'}>
        {transitions.map(([id,v,e]) => choice(vi?v:e,mode===id,() => setMode(id),id))}
      </View></>}
      {tab===2 && <>
        {!!track && <>
          <View style={s.grid}>
            {choice(vi?'Tất cả bài':'All songs',!perSong,()=>setPerSong(false),'all')}
            {choice(vi?'Riêng bài này':'This song',perSong,()=>setPerSong(true),'song')}
          </View>
          {staleLocal&&<Text accessibilityLiveRegion="polite" testID="lyrics-style-stale-local" style={s.note}>
            {vi?'Bài đã đổi. Không lưu chỉnh riêng của bài trước.':'The song changed. Individual changes for the previous song will not be saved.'}
          </Text>}
          <Text numberOfLines={2} style={s.note}>{perSong ? track.title :
            local ? (vi ? track.title+' có kiểu chữ riêng.' : track.title+' uses its own type style.') :
              (vi?'Áp dụng cho các bài dùng kiểu chung.':'Used for songs without overrides.')}</Text>
          {perSong && local && <Tap style={s.tool} accessibilityRole="button" onPress={()=>setLocal(undefined)}>
            <Text style={{color:ink}}>{vi?'Dùng lại kiểu chung':'Use global style'}</Text>
          </Tap>}
        </>}
        <View style={[s.row,{flexWrap:'wrap'}]}>
          <Text testID="style-points" style={s.label}>{vi?'Cỡ chữ':'Size'} · {followsLayout ? sizeTag : type.size}</Text>
          <View style={s.stepper}>{[-1,1].map(delta => {
            const limit = delta===1 ? type.size>=42 : type.size<=16;
            return <Tap key={delta} style={s.tool} disabled={limit} accessibilityState={{disabled:limit}}
              accessibilityRole="button" accessibilityLabel={delta===1?(vi?'Tăng cỡ chữ':'Larger'):(vi?'Giảm cỡ chữ':'Smaller')}
              onPress={()=>changeType({size:Math.min(42,Math.max(16,type.size+delta))})}>
              <Ionicons name={delta===1?'add':'remove'} size={22} color={limit?UI.text3:UI.text}/>
            </Tap>;
          })}</View>
        </View>
        {!perSong && <Tap testID="style-auto" accessibilityRole="button" disabled={auto}
          accessibilityState={{disabled:auto}} onPress={()=>{
            setAuto(true);setGlobal({...global,size:lyricType({...prefs,lyricPoints:0}).size});
          }} style={[s.tool,{justifyContent:'flex-start'}]}>
          <Ionicons name={auto?'checkmark':'refresh'} size={16} color={auto?UI.text2:ink}/>
          <Text style={{flexShrink:1,color:auto?UI.text2:ink}}>
            {auto ? vi?'Cỡ chữ theo bố cục':'Size follows layout' : vi?'Đặt lại theo bố cục':'Use layout size'}
          </Text>
        </Tap>}
        <View style={s.grid}>
          {families.map(([id,v,e])=>choice(vi?v:e,type.family===id,()=>changeType({family:id}),id))}
          {Object.entries(prefs.lyricFontNames).map(([id,name])=>validFamily(id) && id.startsWith('file-') &&
            typeof name==='string' && choice(name,type.family===id,()=>changeType({family:id}),id))}
        </View>
        <Tap style={s.tool} disabled={busy} accessibilityRole="button" onPress={importFont}>
          <Ionicons name="add" color={palette.accent} size={20}/>
          <Text style={{color:ink,flexShrink:1}}>{busy?'…':vi?'Nhập phông chữ TTF hoặc OTF':'Import TTF or OTF'}</Text>
        </Tap>
        {(error || missing) && <Text style={s.note}>{vi?'Không mở được phông. Chọn tệp TTF hoặc OTF tối đa 12 MB.':'Cannot load font. Choose a TTF or OTF up to 12 MB.'}</Text>}
        <Text style={s.note}>{vi?'Căn lề chung':'Global alignment'}</Text>
        <View style={s.grid}>{(['LEFT','CENTER','RIGHT'] as const).map((id,i) =>
          choice((vi?['Trái','Giữa','Phải']:['Left','Centre','Right'])[i],align===id,()=>setAlign(id),id))}</View>
      </>}
      </ScrollView>
      </View>
    </View>
  </SheetModal>;
}

const s = themedSheet(()=>({
  body:{flex:1,gap:8,minHeight:0},
  split:{flexDirection:'row',gap:16,paddingBottom:12},
  stage:{marginBottom:2,borderRadius:18,overflow:'hidden',paddingHorizontal:4,paddingBottom:7,justifyContent:'center',maxHeight:'100%'},
  bigHeader:{flexDirection:'column',alignItems:'flex-start',gap:0},
  row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6},
  tool:{minWidth:44,minHeight:44,paddingHorizontal:6,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5},
  on:{backgroundColor:'rgba(255,255,255,.14)',borderRadius:16},
  white:{color:'#fff',fontSize:14},
  tabs:{flexDirection:'row',marginBottom:4,borderBottomWidth:1,borderBottomColor:UI.fg(.10)},
  tab:{flex:1,minHeight:44,borderBottomWidth:2,borderBottomColor:'transparent',alignItems:'center',justifyContent:'center'},
  grid:{flexDirection:'row',flexWrap:'wrap',gap:8,marginVertical:8},
  stepper:{flexDirection:'row',borderRadius:14,backgroundColor:UI.fg(.07),gap:4},
  tiles:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',rowGap:4,marginVertical:6},
  choice:{flexGrow:1,maxWidth:'100%',paddingHorizontal:12,minHeight:46,alignItems:'center',justifyContent:'center',
    borderRadius:14,borderWidth:1,borderColor:UI.fg(0.12)},
  tile:{minHeight:47,paddingHorizontal:7,flexDirection:'row',gap:6,alignItems:'center',borderRadius:12},
  tick:{position:'absolute',left:0,width:2,height:18,borderRadius:2},
  label:{fontSize:14,fontWeight:'600',textAlign:'center',color:UI.text},
  note:{color:UI.text2,fontSize:14,lineHeight:20,marginVertical:6},
}));
