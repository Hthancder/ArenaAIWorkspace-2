import Svg, {Path} from 'react-native-svg';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TextStyle, View } from 'react-native';
import { PlaybackClock } from '../../services/audio/playbackClock';
import { phraseTiming, singingVoices, toneOf, type LineTransition, type WordMotion } from '../../services/lyrics/lyricStyle';

export const LyricTime = React.createContext<Pick<typeof PlaybackClock, 'now' | 'rate' | 'subscribe'>>(PlaybackClock);
export const QuietLyrics = React.createContext(false);

// Stylised written tones, not pitch detection. The same samples drive the
// letter and the cursor. The enclosing text keeps its typographic baseline.
const shapes = {
  acute: [5, 5, 4.6, 4, 3, 1.5, 0],
  grave: [1, 1.3, 2, 3.2, 4.6, 5.4, 6],
  hook: [2, 4, 5.5, 6, 5, 3, .5],
  tilde: [4, 1.5, 1, 3.5, 4.5, 2, 0],
  dot: [1, 1.5, 2, 4.2, 6, 6, 6],
  level: [3, 3, 3, 3, 3, 3, 3],
};
const ToneLine = React.memo(function ToneLine({tone,color}:{tone:keyof typeof shapes;color:string}) {
  const d=shapes[tone].map((y,i)=>(i?'L':'M')+i*10+' '+(y+1)).join(' ');
  return <Svg width="100%" height={8} viewBox="0 0 60 8" preserveAspectRatio="none">
    <Path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" opacity={.84}/>
  </Svg>;
});

type WordProps = {
  effect: WordMotion;
  text: string;
  start: number;
  end: number;
  offset: number;
  playing: boolean;
  accent: string;
  style: TextStyle;
};

// Only the current syllable gets masks and a driver. Each copy uses the full shaped text,
// so a slice can never separate a diacritic, a joined glyph or a surrogate pair.
export const MovingWord = React.memo(function MovingWord({
  effect, text, start, end, offset, playing, accent, style,
}: WordProps) {
  const clock = React.useContext(LyricTime);
  const [bounds, setBounds] = useState({width:0,height:0});
  const {width,height}=bounds;
  const span = Math.min(1.8, Math.max(0.14, end - start));
  const progress = () => Math.max(0, Math.min(1, (clock.now(playing) - offset - start + 0.08) / span));
  const [p] = useState(() => new Animated.Value(progress()));
  useEffect(() => {
    let anchor = 0;
    let rate = clock.rate();
    const sync = (force: boolean) => {
      const phase = progress();
      const now = Date.now();
      const expected = playing ? (now - anchor) * rate / (1000 * span) : anchor;
      if (!force && rate === clock.rate() && Math.abs(Math.min(1, expected) - phase) < 0.1) return;
      rate = clock.rate();
      anchor = playing ? now - phase * span * 1000 / rate : phase;
      p.stopAnimation();
      p.setValue(phase);
      if (playing && phase < 1) {
        Animated.timing(p, {toValue: 1, duration: (1 - phase) * span * 1000 / rate,
          easing: Easing.linear, useNativeDriver: true, isInteraction: false}).start();
      }
    };
    sync(true);
    const off = clock.subscribe(() => sync(false));
    return () => { off(); p.stopAnimation(); };
  }, [clock, playing, offset, start, span, p]);

  const size = style.fontSize || 25;
  const curve = (...values: number[]) => p.interpolate({
    inputRange: values.map((_, i) => i / (values.length - 1)), outputRange: values,
  });
  const main = [style, styles.white];
  const measure = (e:import('react-native').LayoutChangeEvent) => {
    const w=Math.ceil(e.nativeEvent.layout.width),h=Math.ceil(e.nativeEvent.layout.height);
    setBounds(prev=>prev.width===w && prev.height===h?prev:{width:w,height:h});
  };
  // Glyph overhang and fractional tracking can wrap a duplicate even when
  // the original measured as one line. Give the copy slack inside its clip.
  const copyWidth=width+Math.max(4,Math.ceil(size*.16));
  const singleLine=height>0 && height<=(style.lineHeight??size*1.5)*1.32;
  const shade = {textShadowRadius:Math.min(7,size*.22),textShadowColor:accent};
  if (effect === 'tonal') {
    const tone=toneOf(text);
    const pitch=shapes[tone];
    const lift=curve(...pitch.map((y,i)=> i===0 || i===6 ? 0 : (y-3)*size*.069-size*.04));
    return <View onLayout={measure}>
      <Animated.Text style={[main,shade,{transform:[{translateY:lift},
        {scaleY:tone==='dot'?curve(1,1,.82,1.05,1):curve(1,1.08,1)}]}]}>{text}</Animated.Text>
      {singleLine && width>6 && <Animated.View pointerEvents="none" style={{position:'absolute',bottom:-5,left:1,width:width-2,height:8,
        opacity:curve(.25,1,1,1,1,0)}}>
        <ToneLine tone={tone} color={accent}/>
        <Animated.View style={{position:'absolute',width:4,height:4,top:-1,left:-2,borderRadius:2,
          backgroundColor:'#fff',transform:[{translateX:curve(0,width-2)},{translateY:curve(...pitch)}]}}/>
      </Animated.View>}
    </View>;
  }
  if (effect === 'echo') {
    // Two separate arrivals. On a fast beat there is only room for one reflection.
    return <View>
      {(span>.42?[2,1]:[1]).map(n=>
        <Animated.Text key={n} accessible={false} aria-hidden style={[style,styles.copy,{textAlign:'left',
          color:accent,opacity:n===1?curve(0,.58,.39,.15,.04,0):curve(0,0,.36,.21,.07,0),
          transform:[{translateY:curve(0,-size*.16*n,-size*.32*n,-size*.36*n)},
            {translateX:curve(0,size*.14*n)},{scale:curve(1,1+.095*n)}],
        }]}>{text}</Animated.Text>)}
      <Animated.Text style={[main,{transform:[{scale:curve(.94,1.05,1,1)}]}]}>{text}</Animated.Text>
    </View>;
  }
  // A fixed-size, moving aperture with a counter-transformed copy leaves the
  // base word legible throughout. No new text measurement on an animation frame.
  const refract=()=>{
    const band=Math.min(width*.74,size*1.35);
    const travel=curve(-band,-band*.18,width*.5-band*.5,width-band*.8,width);
    return <Animated.View pointerEvents="none" aria-hidden style={[styles.clip,{
      width:band,transform:[{translateX:travel},{skewX:'-14deg'}],
    }]}>
      <Animated.View style={{width:band,transform:[{skewX:'14deg'}]}}>
        <Animated.View style={{width,transform:[{translateX:Animated.multiply(travel,-1)}]}}>
          {['#80f4ff','#ff91b9','#ffffff'].map((color,i)=>
            <Animated.Text accessible={false} key={color} style={[main,i!==2&&styles.copy,{
              color, width:copyWidth, transform:[{translateX:[-1.45,1.45,0][i]},{scaleY:curve(1,1.18,1.22,1.18,1)}],
            }]}>{text}</Animated.Text>)}
        </Animated.View>
      </Animated.View>
    </Animated.View>;
  };
  // The white core catches up with a pigment front. Both masks are centred
  // on the word, so inverse scaling doesn't distort the letters.
  const bloom=(core:boolean)=>{
    const diameter=Math.hypot(width,style.lineHeight??size*1.5)+4;
    const k=core?curve(.03,.11,.43,.74,1,1):curve(.09,.48,.75,1,1,1);
    return <Animated.View key={String(core)} aria-hidden pointerEvents="none"
      style={{position:'absolute',top:'50%',left:'50%',width:diameter,height:diameter,
        marginTop:-diameter/2,marginLeft:-diameter/2,borderRadius:diameter/2,overflow:'hidden',
        alignItems:'center',justifyContent:'center',transform:[{scale:k}]}}>
      <Animated.Text accessible={false} style={[main,{width:copyWidth,left:(copyWidth-width)/2,color:core?'#fff':accent,
        transform:[{scale:Animated.divide(1,k)}]}]}>{text}</Animated.Text>
    </Animated.View>;
  };
  const silk=singleLine&&effect==='silk';
  const count=span<.3?4:6;
  return <View style={effect==='glass'?styles.crop:undefined}>
    <Animated.Text onLayout={measure} style={[main,
      effect==='ink'&&{opacity:curve(.55,.7,1)},silk&&width>0&&{opacity:0}]}>{text}</Animated.Text>
    {singleLine&&width>0&&effect==='glass'&&refract()}
    {singleLine&&width>0&&effect==='ink'&&[bloom(false),bloom(true)]}
    {width>0&&silk&&Array.from({length:count},(_,i)=>{
      const w=width/count;
      const profile=[0,-.055,-.17,-.215,-.13,.016,.059,.024,0];
      const wave=Array.from({length:profile.length+count-1},(_,j)=>profile[j-i]??0);
      return <Animated.View aria-hidden key={i} style={[styles.clip,{left:i*w,width:w+(i===count-1?1:.35),
        transform:[{translateY:curve(...wave.map(y=>size*y))}]}]}>
        <Text accessible={false} style={[main,shade,{width:copyWidth,left:-w*i}]}>{text}</Text>
        <Animated.Text accessible={false} style={[main,styles.copy,{width:copyWidth,left:-w*i,color:accent,
          opacity:curve(...wave.map(y=>Math.max(0,-y*4)))}]}>{text}</Animated.Text>
      </Animated.View>;
    })}
  </View>;
});

// Only the two/three lines at the phrase boundary use a driver. Layout,
// words and playback position never update on these compositor frames.
export function LineMotion(props:{
  mode: LineTransition; distance?: number; children: React.ReactNode; duration?: number;
  step?: number; preview?: boolean; cueStart?:number; liveCue?:boolean; toneSize?:number;
  leaving?:boolean; // pane's previous subtitle: invisible after the handoff
}) {
  if (props.distance===undefined) return <View>{props.children}</View>;
  return <NearbyLine {...props} distance={props.distance}/>;
}

function NearbyLine({mode,distance,children,duration=460,step,preview,cueStart,liveCue=true,toneSize=25,leaving=false}:{
  mode:LineTransition; distance:number; children:React.ReactNode; duration?:number;
  step?:number; preview?:boolean; cueStart?:number; liveCue?:boolean; toneSize?:number; leaving?:boolean;
}) {
  const [p] = useState(() => new Animated.Value(1));
  const position = step ?? -distance;
  const prev = useRef<{position:number;mode:LineTransition}|undefined>(
    preview && distance===0 ? {position:position-1,mode} : undefined);
  React.useLayoutEffect(() => {
    const old=prev.current;
    prev.current={position,mode};
    // A first mount or choosing another style is not a musical event. Only a
    // natural one-cue advance (including the first lyric after a prelude).
    const timing=cueStart===undefined?{delay:0,phase:0}:
      phraseTiming(cueStart,PlaybackClock.now(true),PlaybackClock.rate(),duration);
    if (mode==='none'||!liveCue||(distance>0&&mode!=='cascade')||!old||old.mode!==mode||
      position-old.position!==1||timing===null||duration<=0) {
      p.setValue(1);
      return;
    }
    p.setValue(timing.phase);
    const movement=Animated.timing(p,{
      toValue:1,duration:duration*(1-timing.phase),delay:timing.delay,
      useNativeDriver:true,isInteraction:false,easing:Easing.linear,
    });
    movement.start();
    return ()=>movement.stop();
  },[position,mode,duration,p,cueStart,distance,liveCue]);
  const style=useMemo(()=>{
    const interp=(at:number[],values:number[])=>p.interpolate({
      inputRange:at,outputRange:values,extrapolate:'clamp',
    });
    const past=distance<0||leaving;
    const h=Math.min(35,Math.max(13,toneSize*.9));
    const curve=(...n:number[])=>interp([0,.23,.56,1],n);
    switch(mode) {
      case 'cascade': return {transform:[{translateY:curve(past ? .35*h:distance===0?h:h*.48,
        past ? .2*h:h*.37,past ? .08*h:h*.08,0)}]};
      case 'spring': return {transform:[{translateY:interp([0,.27,.50,.74,1],
        [past ? -.26*h:.69*h,past ? -.15*h:-.36*h,past?0:.13*h,past?0:-.06*h,0])}]};
      case 'horizon': return {opacity:past?1:curve(.68,.9,.985,1),
        transform:[{perspective:520},{rotateX:p.interpolate({
          inputRange:[0,.35,1],outputRange:[past?'22deg':'-41deg',past?'7deg':'-11deg','0deg']})},
          {translateY:curve(past?-h*.12:h*.2,0,0,0)},{scale:curve(past?1.11:.79,past?1.04:.91,1,1)}]};
      case 'cinema': return {opacity:past?1:curve(.52,.8,.97,1),
        transform:[{scaleX:curve(past ? .94:1.09,past ? .99:1.045,1,1)},
          {scaleY:curve(past ? .71:.46,past ? .9:.77,.98,1)}]};
      case 'cross': return {opacity:leaving?curve(.82,.63,.29,0):past?1:curve(.53,.7,.97,1),
        transform:[{translateX:curve(past?0:.72*h,past ? -.2*h:.47*h,past ? -.4*h:.12*h,past&&leaving ? -.54*h:0)}]};
      default:return undefined;
    }
  },[distance,mode,p,toneSize,leaving]);
  return <Animated.View testID={mode==='none'?undefined:leaving?'lyric-transition-previous':'lyric-transition-'+mode}
    style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  white:{color:'#fff',textAlign:'left'},
  copy:{position:'absolute',left:0,top:0},
  clip:{position:'absolute',top:0,bottom:0,left:0,overflow:'hidden'},
  crop:{overflow:'hidden'},
});

// Only subscribe while a previous voice is still singing. The nearest end, not a
// frame loop, wakes the list. Seeking within the same line also restores overlaps.
export function useSingingVoices(
  layout: ReturnType<typeof import('../../services/lyrics/lyricStyle').vocalLayout>,
  index: number, offset: number, playing: boolean, visible: boolean
) {
  const [,refresh] = useState(0);
  const previous = layout.overlaps[index];
  useEffect(() => {
    if (!visible || !previous?.length) return;
    let timer: ReturnType<typeof setTimeout>;
    let active = singingVoices(layout, index, PlaybackClock.now(playing) - offset).join(',');
    function update() {
      clearTimeout(timer);
      const at = PlaybackClock.now(playing) - offset;
      const remaining = singingVoices(layout, index, at);
      const key = remaining.join(',');
      if (active !== key) { active = key; refresh(n => n + 1); }
      if (!playing || !remaining.length) return;
      const next = Math.min(...remaining.map(i => layout.ends[i]));
      timer = setTimeout(update, Math.max(20, (next - at) * 1000 / PlaybackClock.rate()));
    }
    const off = PlaybackClock.subscribe(update);
    update();
    return () => {clearTimeout(timer); off();};
  }, [previous, index, layout, offset, playing, visible]);
  const now = PlaybackClock.now(playing) - offset;
  return visible ? singingVoices(layout, index, now) : [index];
}
