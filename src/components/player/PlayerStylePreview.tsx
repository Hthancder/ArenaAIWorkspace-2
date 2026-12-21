import {ReprisePhrase} from './Reprise';
import {LyricCurtain,lyricCurtainSheet} from './LyricCurtain';
import {closingEffect,repriseLine} from '../../services/playback/ending';
import {SpectrumBars} from './SpectrumBars';
import {CoverEnding} from './Ending';
import { VinylEdge, SleeveFold } from './PlayerMaterials';
import { Lens, LiquidGlass, LiquidScene, useLiquidGlass } from './LiquidMaterial';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { PLAYER_STYLE_META, type HolySicPreferences, type PlayerStyle } from '../../constants/preferences';
import { useHolySic } from '../../context/HolySicContext';
import { useOnScreen } from '../../services/appActivity';
import { usePlaybackText } from '../../services/audio/playbackClock';
import type { resolveLook } from '../../services/playback/playerLook';
import type { Track } from '../../types/music';
import { ArtworkImage } from '../ArtworkImage';
import { Tap } from '../ui/Tap';

import { SERIF_FAMILY } from '../../constants/theme';
export const serif = SERIF_FAMILY;
export const accent = '#dac2ff';
type Resolved = ReturnType<typeof resolveLook>;
type Sample = { track?: Track | null; look: Resolved; vi: boolean };

export function styleName(id: PlayerStyle, vi: boolean) {
  if (id === 'TURNTABLE') return vi ? 'Đĩa than' : 'Turntable';
  if (id === 'BEDSIDE') return vi ? 'Đầu giường' : 'Bedside';
  if (id === 'POSTER') return 'Poster';
  const meta = PLAYER_STYLE_META.find(m => m.id === id);
  return (vi ? meta?.titleVi : meta?.titleEn) || id;
}

// Only the large lyric sample subscribes to playback ticks.
function LyricSample({ track, look, vi }: Sample) {
  const { lyrics, currentTrack, lyricsOffsetSec } = useHolySic();
  const seen = useOnScreen();
  const lines = track?.id === currentTrack?.id ? lyrics?.lines : undefined;
  const selected=usePlaybackText(seen&&!!lines?.length&&!!lyrics?.synced,seconds=>{
    const time=seconds-lyricsOffsetSec;
    let lo=0,hi=lines?.length??0;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(lines![mid].startSec<=time)lo=mid+1;
      else hi=mid;
    }
    return String(Math.max(0,lo-1));
  });
  const index=Number(selected??'0');
  const stage = look.text === 'stage';
  const align = look.text === 'editorial' ? 'left' : 'center';
  return <View style={{ width: '86%', gap: 10 }}>
    <Text numberOfLines={stage?2:1} style={{ color: 'white', fontWeight: '700', textAlign: align,
      fontSize: stage ? 30 : 23, fontFamily: look.text === 'poetry' ? serif : undefined }}>
      {lines?.[index]?.text || track?.title || (vi ? 'Lời bài hát' : 'Lyrics')}
    </Text>
    {!stage && <Text numberOfLines={1} style={{ color: '#ffffff99', fontSize: 18, textAlign: align }}>
      {lines?.[index+1]?.text || track?.artist}
    </Text>}
  </View>;
}

function Spectrum({ink='#fff',label}:{ink?:string;label?:string}) {
  return <View accessibilityElementsHidden testID={label} style={styles.spectrum}>
    {[3,6,12,7,14,11,19,10,6,9,16,11,7,11,5,3].map((height, i) =>
      <View key={i} style={{ height, width: 2, backgroundColor: ink, borderRadius: 1 }}/>)}
  </View>;
}

// Both preview buttons must reflect the same motion gates as the live surfaces.
type PreviewPhase='vocalTail'|'coverEnd';
export function previewPhase(look:Resolved,prefs:HolySicPreferences,phase?:PreviewPhase):PreviewPhase|undefined {
  if(!look.ending || !look.motion || prefs.motionFx==='off')return;
  const effect=closingEffect(look.coverEnd,look.style);
  const lyric=look.vocalTail!=='off' && prefs.motionLyrics!==false;
  const cover=effect!=='off' && (look.style==='TYPOGRAPHY' ?
    prefs.motionLyrics!==false : prefs.motionCover!==false && (look.style!=='TURNTABLE'||prefs.motionVinyl!==false));
  // The still line is already on screen in its picker. There is nothing to replay.
  if (phase==='vocalTail') return lyric && look.vocalTail!=='line'?phase:undefined;
  if (phase==='coverEnd') return cover?phase:undefined;
  return cover && (effect!=='lyric-dim' || !lyric)?'coverEnd':lyric?'vocalTail':undefined;
}

export function PlayerStylePreview({ track, look, vi, compact, endingPreview=0, phase }: Sample & { compact: boolean; endingPreview?:number; phase?:'vocalTail'|'coverEnd' }) {
  const { ambient, darkPalette, isPlaying, prefs, lyrics, currentTrack } = useHolySic();
  const seen = useOnScreen();
  const animate = seen && look.motion && !ambient.reduceMotion && !ambient.lowPower && prefs.motionFx!=='off';
  const id = look.style;
  const glass = useLiquidGlass(id === 'LIQUID'&&phase!=='vocalTail');
  const close=useRef(new Animated.Value(0)).current;
  const [trying,tryNow]=useState(false);
  const sampleLine=React.useMemo(()=>{
    if(lyrics?.trackId!==track?.id||!lyrics?.synced)return '';
    return lyrics.lines[repriseLine(lyrics.lines)]?.text.trim()??'';
  },[lyrics,track?.id]);
  const effect=closingEffect(look.coverEnd,id);
  const available=previewPhase(look,prefs,phase);
  const lyricDemo=(phase||available)==='vocalTail';
  const sampleLyric=lyricDemo&&look.vocalTail!=='off';
  const allowed=animate&&!!available;
  const visibleEffect=!lyricDemo&&trying;
  const custom=look.coverEnd!=='auto';
  const still=look.vocalTail==='line';
  const curtain=lyricDemo&&look.vocalTail==='curtain';
  // Rotating the Studio is presentation only; don't replay an old request
  // just because the preview moved to its side panel.
  const played=useRef(endingPreview);
  useEffect(()=>{
    close.setValue(0);tryNow(false);
    if(played.current===endingPreview)return;
    played.current=endingPreview;
    if(!allowed)return;
    const to=(toValue:number,duration:number)=>Animated.timing(close,{
      toValue,duration,useNativeDriver:Platform.OS!=='web',isInteraction:false,easing:Easing.inOut(Easing.cubic)});
    const anim=Animated.sequence([to(1,curtain?840:lyricDemo?3200:1150),Animated.delay(curtain?900:id==='CINEMATIC'?60:500),to(0,curtain?200:480)]);
    tryNow(true);
    anim.start(({finished})=>{if(finished)tryNow(false)});
    return ()=>anim.stop();
  },[close,endingPreview,allowed,id,lyricDemo,phase,look.coverEnd,look.vocalTail,curtain]);
  const spinning = id === 'TURNTABLE' && animate && isPlaying && !phase && prefs.motionVinyl!==false;
  const spin = useRef(new Animated.Value(0)).current;
  const enter = useRef(new Animated.Value(1)).current;
  const driver = Platform.OS !== 'web';
  useEffect(() => {
    if (!animate || phase) { enter.setValue(1); return; }
    enter.setValue(0);
    const anim = Animated.timing(enter, {
      toValue: 1, duration: 300, easing: Easing.out(Easing.cubic),
      useNativeDriver: driver, isInteraction: false,
    });
    anim.start();
    return () => anim.stop();
  }, [enter, id, animate, phase, driver, look.paper, look.text, look.tone]);
  useEffect(() => {
    if (!spinning) return;
    const loop = Animated.loop(Animated.timing(spin, {
      toValue: 1, duration: 12000, easing: Easing.linear, useNativeDriver: driver, isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [spin, spinning, driver]);

  const tint = look.tone === 'cool' ? '#345879' : look.tone === 'warm' ? '#8b4636' : darkPalette.accent + '77';
  const name = track?.title || styleName(id, vi);
  const {height} = useWindowDimensions();
  const short = height < (phase?680:640);
  const frameHeight=short?104:compact?128:phase?156:214;
  const size = short ? 64 : compact ? 80 : phase ? 110 : 138;
  const cover = (width: number, radius = 6) =>
    <ArtworkImage trackId={track?.id} recording={track??undefined} source={{ uri: track?.artworkUrl }} fallbackSeed={name} style={{ width, height: width, borderRadius: radius }}/>;
  const label = <Text numberOfLines={1} style={styles.name}>{name}</Text>;
  // Preview only the same surface that changes at playback. In small players
  // the clock, click wheel and text never sit behind the curtain.
  const overlay=visibleEffect ? <CoverEnding sheet={id==='TYPOGRAPHY'} value={close} effect={effect}/> : null;
  const framed=(width:number,radius=6) => <View style={{width,height:width,borderRadius:radius,overflow:'hidden'}}>
    {cover(width,radius)}{overlay}
  </View>;
  const row=sampleLine&&sampleLine.length<=34 ? sampleLine : vi?'Còn ta ở lại':'Here we stay';
  function content() {
    switch (id) {
      case 'POSTER': {
        const meter=!phase&&prefs.posterSpectrum!==false&&!track?.isLive;
        // The sample represents album art plus a separate, optional bar strip.
        // It does not subscribe to PCM just to draw a thumbnail.
        const side=meter?(short?46:compact?65:112):size;
        return <View style={{alignItems:'center',maxWidth:'92%',gap:short?2:5}}>
          {framed(side,10)}
          {meter&&<Spectrum ink={darkPalette.accent} label="poster-meter-preview"/>}
          {label}
        </View>;
      }
      case 'CINEMATIC':
        return <>
          <ArtworkImage trackId={track?.id} recording={track??undefined} source={{uri: track?.artworkUrl}} fallbackSeed={name} style={StyleSheet.absoluteFill}/>
          {overlay}
          <LinearGradient colors={['#05040700','#0504072a','#070609ed']} locations={[0,.42,1]} style={StyleSheet.absoluteFill}/>
          <View style={styles.overlay}>
            {!!track?.artist &&
              <Text numberOfLines={1} style={styles.artist}>{track.artist}</Text>}
            <Text numberOfLines={compact ? 1 : 2} style={[styles.heroLabel, {fontSize: compact ? 22 : 27},
              {fontFamily:serif,fontWeight:'400'}]}>{name}</Text>
          </View>
        </>;
      case 'GALLERY': {
        const paper = look.paper === 'album' ? darkPalette.accent : look.paper === 'noir' ? '#201e22' : '#f8efdd';
        return <View style={{width:size*1.34+12}}>
          <Animated.View style={[StyleSheet.absoluteFill,{transform:[{translateX:!custom&&!lyricDemo?close.interpolate({
            inputRange:[0,1],outputRange:[0,-size*.34]}):0}]}]}><VinylEdge size={size+12}/></Animated.View>
          <View style={[styles.sleeve, {backgroundColor:paper,alignSelf:'flex-start',padding:6,gap:1}]}>
          {cover(size, 0)}
          <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{width:size, letterSpacing:1, fontSize:9,
            color:look.paper==='noir'?'#fff':'#211b17'}}>{(track?.artist||name).toUpperCase()}</Text>
          <SleeveFold/>{overlay}</View>
        </View>;
      }
      case 'LIQUID':
        return <>
          <Lens size={size-8} track={track} glass={glass} motion={animate} vi={vi}>{overlay}</Lens>
          <View style={styles.glass}>
            <LiquidGlass radius={18} glass={glass}/>
            <Ionicons name={isPlaying?'pause':'play'} size={14} color="#fff"/>
            {label}
          </View>
        </>;
      case 'TYPOGRAPHY': return <>
        {phase==='coverEnd'&&look.vocalTail!=='off' ?
          <Text numberOfLines={2} style={[styles.name,{fontSize:short?16:19}]}>{row}</Text> :
          <LyricSample track={track} look={look} vi={vi}/>}
        {overlay}
      </>;
      case 'TURNTABLE':
        return <Animated.View style={[styles.record, {width:size,height:size,
          transform:[{rotate:spin.interpolate({inputRange:[0,1],outputRange:['0deg','360deg']})}]}]}>
          {cover(size*.54, 80)}
          <View style={styles.spindle}/>
          {overlay&&<View style={[StyleSheet.absoluteFill,{overflow:'hidden',borderRadius:100}]}>{overlay}</View>}
        </Animated.View>;
      case 'IPOD':
        return <View style={styles.ipod}>
          {framed(compact ? 34 : 64, 3)}
          <View style={{width:compact?40:72,aspectRatio:1,borderRadius:50,borderWidth:compact?12:22,borderColor:'#fff'}}/>
        </View>;
      case 'BEDSIDE':
        return <><Text style={styles.clock}>{new Date().toTimeString().slice(0,5)}</Text>
          {(phase||overlay)?<View style={{flexDirection:'row',alignItems:'center',gap:8,maxWidth:'80%'}}>
            {framed(compact?28:40,5)}{label}
          </View>:label}
        </>;
      default: return <>{framed(size,12)}{label}</>;
    }
  }
  const settle=!custom&&(effect==='settle'||effect==='ripple');
  const held=phase==='vocalTail'&&sampleLyric&&!curtain;
  const lyricScene=phase==='vocalTail'||curtain;
  const sampleLyrics=<View style={styles.lyricSample}>
    <Text numberOfLines={1} style={styles.samplePrevious}>{vi?'Nắng nghiêng qua thềm':'Sunlight across the floor'}</Text>
    <Text numberOfLines={2} style={[styles.name,{fontSize:short?16:21}]}>{row}</Text>
  </View>;

  return <LinearGradient colors={[tint,'#17141c']} pointerEvents="none"
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[styles.preview,{height:frameHeight}]}>
    {glass && look.tone==='album' && prefs.playerBackground==='AMBIENT' && ambient.level>0 &&
      <LiquidScene track={track} level={ambient.level} small/>}
    <Animated.View style={[styles.sample, {
      opacity: held?0:curtain?lyricCurtainSheet(close):Animated.multiply(enter.interpolate({inputRange:[0,1],outputRange:[.6,1]}),
        close.interpolate({inputRange:[0,lyricDemo ? .12 : 1],outputRange:[1,lyricDemo ? 0 : settle ? .52 : effect==='lyric-dim' ? .4 : 1],extrapolate:'clamp'})),
      transform:[{scale:enter.interpolate({inputRange:[0,1],outputRange:[1.035,1]})}],
    }]}>{lyricScene?sampleLyrics:content()}</Animated.View>
    {curtain&&trying&&<LyricCurtain phase={close} height={frameHeight} vi={vi} preview compact/>}
    {!curtain&&sampleLyric&&(held||trying)&&<Animated.View testID="reprise-preview" style={[styles.sample,StyleSheet.absoluteFill,{
      overflow:'hidden',paddingHorizontal:14,opacity:held?1:close.interpolate({inputRange:[0,.1,.22,1],outputRange:[0,0,1,1]})}]}>
      <ReprisePhrase phase={close} text={row} still={still}
        type={{fontSize:short?16:19,lineHeight:short?20:24,fontFamily:look.text==='poetry'?serif:undefined,fontWeight:'600'}}/>
      {!still&&<View style={{height:16,opacity:.8}}>
        {trying&&allowed&&isPlaying&&!!track&&track.id===currentTrack?.id&&!prefs.bitPerfect&&<SpectrumBars quietLine isPlaying bars={25} height={14} color="#fff0d5" colorHigh={accent}/>}
      </View>}
    </Animated.View>}
  </LinearGradient>;
}

function Miniature({ id, track, showMeter }: {id:PlayerStyle; track?:Track|null;showMeter:boolean}) {
  const full = id === 'CINEMATIC' || id === 'POSTER';
  const disc = id === 'TURNTABLE';
  const art = <ArtworkImage trackId={track?.id} recording={track??undefined} source={{uri:track?.artworkUrl}} fallbackSeed={track?.title || id}
    style={full ? StyleSheet.absoluteFill : {width:38,height:38,borderRadius:disc||id==='LIQUID' ? 40 : id==='GALLERY'?0:7}}/>;
  if (id === 'TYPOGRAPHY') return <Text style={{color:'#f3e7ff',fontSize:27,fontFamily:serif}}>Aa</Text>;
  if (id === 'BEDSIDE') return <Text style={{color:'#ffd7b0',fontSize:18,fontWeight:'500'}}>22:08</Text>;
  if (id === 'IPOD') return <View style={{backgroundColor:'#ddd',padding:3,gap:3,borderRadius:5,alignItems:'center'}}>
    <View style={{width:24,height:14,borderRadius:2,backgroundColor:'#47435a'}}/>
    <View style={{width:20,height:20,borderWidth:6,borderRadius:10,borderColor:'white'}}/>
  </View>;
  if (id === 'GALLERY') return <View style={{padding:3,paddingBottom:6,backgroundColor:'#f8efdd'}}>{art}</View>;
  if (disc) return <View style={{padding:5,borderRadius:26,backgroundColor:'#070709'}}>{art}</View>;
  return <>
    {art}
    {full && <LinearGradient colors={['#08051100','#080511bd']} style={StyleSheet.absoluteFill}/>}
    {id === 'POSTER' && showMeter && !track?.isLive && <Spectrum/>}
    {id === 'LIQUID' && <View style={styles.miniGlass}/>}
  </>;
}

export function StyleStrip({ track, look, vi, all, busy, choose }: Sample & {
  all:boolean; busy:boolean; choose:(id:PlayerStyle)=>void;
}) {
  const {fontScale,height} = useWindowDimensions();
  const {ambient,prefs} = useHolySic();
  const strip = useRef<ScrollView>(null);
  const [width, measure] = useState(0);
  const columns = Math.max(1,Math.min(all ? 2 : 3,Math.floor((width+10)/(95*fontScale))));
  const step = (width+10)/columns;
  const index = PLAYER_STYLE_META.findIndex(item=>item.id===look.style);
  const reduced = !look.motion || ambient.reduceMotion || ambient.lowPower || prefs.motionFx==='off';
  const first = useRef(true);
  useEffect(()=>{
    if (!width || all) { first.current=true; return; }
    const x = Math.max(0,index-Math.floor(columns/2))*step;
    const frame=requestAnimationFrame(()=>{
      strip.current?.scrollTo({x,animated:!first.current&&!reduced});
      first.current=false;
    });
    return ()=>cancelAnimationFrame(frame);
  },[index,columns,step,width,all,reduced]);
  const cards = PLAYER_STYLE_META.map(({id})=>{
    const selected = look.style===id;
    const name = styleName(id,vi);
    return <Tap key={id} disabled={busy} onPress={()=>choose(id)} feedback={reduced?'opacity':'scale'}
      accessibilityRole="button" accessibilityLabel={name} accessibilityState={{selected}}
      style={{width:Math.max(1,step-10),gap:7,alignItems:'center'}}>
      <View style={[styles.tile,selected&&styles.selectedTile]}>
        <View pointerEvents="none" style={[styles.mini,(all||height<640)&&{height:50}]}>
          <Miniature id={id} track={track} showMeter={prefs.posterSpectrum!==false}/>
        </View>
        {selected && <View style={styles.tick}><Ionicons name="checkmark" size={12} color="#16111e"/></View>}
      </View>
      <Text numberOfLines={2} style={{color:selected?accent:'#cdc7d6',fontWeight:selected?'700':'500',
        fontSize:13,textAlign:'center'}}>{name}</Text>
    </Tap>;
  });
  return <View onLayout={event=>measure(event.nativeEvent.layout.width)}>
    {width>0 && (all ? <View style={styles.grid}>{cards}</View> :
      <ScrollView horizontal ref={strip} showsHorizontalScrollIndicator={false}
        snapToInterval={step} decelerationRate="fast" contentContainerStyle={{gap:10}}>{cards}</ScrollView>)}
  </View>;
}

const styles = StyleSheet.create({
  lyricSample:{width:'88%',alignItems:'center',gap:6,paddingHorizontal:10},
  samplePrevious:{color:'#ffffff9e',fontSize:13,fontWeight:'500',textAlign:'center'},

  preview:{width:'100%',borderRadius:23,overflow:'hidden',backgroundColor:'#17151c'},
  sample:{flex:1,alignItems:'center',justifyContent:'center',gap:9},
  overlay:{position:'absolute',bottom:18,left:18,right:18,gap:3},
  artist:{fontWeight:'600',fontSize:11,color:'#f6eef2',textTransform:'uppercase',letterSpacing:1.6},
  heroLabel:{color:'white',fontWeight:'800',letterSpacing:-.8},
  name:{fontSize:15,color:'white',maxWidth:'90%',fontWeight:'600',flexShrink:1},
  sleeve:{padding:8,gap:5,borderRadius:3,shadowColor:'black',shadowRadius:9,shadowOpacity:.38,shadowOffset:{width:0,height:6}},
  spectrum:{flexDirection:'row',alignItems:'center',gap:2},
  glass:{flexDirection:'row',alignItems:'center',borderRadius:18,
    paddingHorizontal:18,gap:10,maxWidth:'88%',height:35},
  record:{borderColor:'#ffffff20',borderWidth:2,borderRadius:100,backgroundColor:'#141318',justifyContent:'center',alignItems:'center'},
  spindle:{width:6,height:6,borderRadius:3,backgroundColor:'#16131f',position:'absolute'},
  ipod:{alignItems:'center',width:100,padding:9,gap:6,backgroundColor:'#dad9dc',borderRadius:13},
  clock:{fontSize:45,color:'#fff0dc',fontWeight:'300',letterSpacing:-1},
  grid:{flexDirection:'row',flexWrap:'wrap',columnGap:10,rowGap:10},
  tile:{width:'100%',padding:2,borderRadius:15,borderWidth:2,borderColor:'transparent'},
  selectedTile:{borderColor:accent},
  mini:{height:61,width:'100%',justifyContent:'center',alignItems:'center',backgroundColor:'#302b39',borderRadius:11,overflow:'hidden'},
  miniGlass:{position:'absolute',bottom:7,width:'64%',height:11,backgroundColor:'#eee5ff77',borderColor:'#ffffff80',borderWidth:1,borderRadius:9},
  tick:{position:'absolute',right:6,top:6,width:18,height:18,borderRadius:9,backgroundColor:accent,alignItems:'center',justifyContent:'center'},
});
