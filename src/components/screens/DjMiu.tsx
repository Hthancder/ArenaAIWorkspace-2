// Miu, the cat at the turntable. Original artwork built from HolySic's gold
// halo, the seven-inch sleeve on the welcome screen and its tangerine label.
// One continuous rig, not a sequence of swapped icons or portrait images.
import React,{memo,useId,useLayoutEffect,useRef,useState} from 'react';
import {View} from 'react-native';
import Svg,{Circle,Defs,Ellipse,G,LinearGradient,Path,RadialGradient,Rect,Stop} from 'react-native-svg';
import {djArticulation,djVoice,type DjAction,type DjBeat,type DjVoice} from '../../services/ai-dj/djCompanion';
import type {DjExpression} from '../../services/ai-dj/djExpression';

type Direction={action:DjAction;expression?:DjExpression};
const ink='#1B1623',honey='#FFC557',cream='#FFF3D0',coral='#FB8063';
const shine='M0 -10 Q1 -2 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -2 0 -10Z';

const rest={angle:0,x:0,y:0,ear:0,look:0,lift:0,eye:1,wink:0,closed:0,
  brow:0,smile:.4,open:0,blush:.45,heart:0,star:0,tear:0,mic:0,hand:0,play:0,grip:0,align:0};
type Pose=typeof rest;
// Blend speech, app actions and the face on independent channels. No emotions
// are inferred from a word, a tool, a recording or a user's listening habits.
const faces:Record<DjExpression,Partial<Pose>>={
  neutral:{smile:0},
  happy:{closed:1,smile:1,open:.55,blush:1,angle:-4,star:1,ear:4},
  excited:{eye:1.16,smile:1.3,open:1,blush:1,star:1,ear:7,hand:6,y:-3},
  surprised:{eye:1.2,brow:5,smile:0,open:.85,ear:7,y:-2},
  curious:{angle:10,look:2,lift:-2,eye:1.06,brow:3,ear:8,smile:0},
  thoughtful:{angle:-6,look:-2.8,lift:-2.1,eye:.87,brow:-1,smile:-.1},
  playful:{wink:1,smile:1,open:.5,angle:-10,blush:1,ear:6,star:.6},
  sad:{eye:.84,lift:1.8,angle:5,ear:-12,tear:1,brow:-5,smile:-1,blush:.7,y:3},
  empathetic:{angle:7,ear:-6,blush:.8,smile:.32,brow:-4,eye:.86,heart:.7},
  sorry:{angle:-4,ear:-12,brow:-5,smile:-.65,lift:2,y:4,eye:.68},
  warm:{angle:5,eye:.86,smile:1,blush:1,heart:.9},
  calm:{closed:-1,angle:-2,ear:-3,smile:.62,y:1},
  love:{closed:1,angle:-6,blush:1,smile:1,open:.32,heart:1,hand:5},
};
const gestures:Record<DjAction,Partial<Pose>>={
  idle:{},listening:{angle:-5,ear:7,lift:2,look:1},
  preparing:{look:-2,lift:2,angle:-5,ear:4,hand:7},
  waiting:{look:2,lift:-2.3,angle:5,brow:2,smile:0},
  permission:{angle:9,ear:6,brow:3},
  checking:{angle:-5,eye:.84,lift:1.2,smile:0},
  fitting:{angle:3,eye:.94,look:1,lift:2.6,ear:4,hand:2,align:1},
  search:{angle:4,eye:1.06,brow:2,hand:8,grip:1},
  read:{angle:-4,lift:2,ear:-2,smile:0},
  mix:{lift:2,angle:6,ear:3,hand:3,play:1},
  cue:{angle:-9,closed:-1,ear:6,hand:8,play:.8},
  note:{look:2,lift:2,angle:5,hand:4},
  schedule:{look:2.7,lift:-1.5,angle:4,ear:3},
  tool:{lift:2,angle:2,hand:3,play:.7},
  speaking:{mic:1,ear:2},complete:{ear:2},
  review:{angle:-5,ear:5,lift:2,hand:2},
  stopped:{angle:0,ear:-3,closed:-1,smile:0},
  interrupted:{angle:-6,ear:-6,brow:-3,smile:-.35},
  failed:{angle:4,ear:-9,brow:-4,smile:-.6},
  recover:{ear:5,look:2,angle:4,hand:2},
};
const keys=Object.keys(rest) as (keyof Pose)[];
function target({action,expression}:Direction):Pose{
  return {...rest,...gestures[action],...(expression?faces[expression]:{})};
}
function resting(action:DjAction){
  return action==='idle'||action==='listening'||action==='review'||action==='stopped'||action==='failed'||
    action==='interrupted'||action==='recover';
}
// The Player gets a single gesture per event, never an animation loop for
// the duration of a song. Change the flourish number to react to another
// pick, even when the action stays the same. Chat keeps its own speech rig.
const flourishSeconds=1.35;
function useRig(direction:Direction,animate:boolean,beat?:DjBeat,flourish?:number){
  const {action,expression}=direction;
  const [frame,setFrame]=useState(()=>({pose:target(direction),t:0,age:0,jaw:0,round:0}));
  const current=useRef(frame);
  const voice=useRef<DjVoice|undefined>(undefined);
  const at=beat?.at,shape=beat?.shape;
  // Never restart the face/gesture blend for every token. This timestamp
  // drives the existing rig; it doesn't allocate an extra animation loop.
  useLayoutEffect(()=>{
    voice.current=djVoice(voice.current,
      action==='speaking'&&animate&&at&&shape?{at,shape}:undefined,performance.now());
  },[animate,action,at,shape]);
  useLayoutEffect(()=>{
    if(!animate){current.current={pose:target({action,expression}),t:0,age:0,jaw:0,round:0};setFrame(current.current);return;}
    const from=current.current,to=target({action,expression}),start=performance.now();
    const quiet=resting(action),brief=flourish!==undefined;
    let timer:ReturnType<typeof setTimeout>;
    function draw(){
      const now=performance.now(),age=(now-start)/1000;
      const blend=1-Math.pow(1-Math.min(1,age/.29),3);
      const pose={...to};
      if(blend<1)for(const k of keys)pose[k]=from.pose[k]+(to[k]-from.pose[k])*blend;
      current.current={pose,t:from.t+age,age,...djArticulation(voice.current,now)};
      setFrame(current.current);
      // Settle after the greeting. Resting faces don't cost a frame loop
      // for the lifetime of an open conversation.
      if(brief?age<flourishSeconds:(!quiet||age<4.8))timer=setTimeout(draw,!brief&&quiet&&age>.4?90:action==='waiting'&&age>1?76:42);
    }
    draw();return ()=>clearTimeout(timer);
  },[action,expression,animate,flourish]);
  return frame;
}

const Paint=memo(function Paint({id}:{id:string}){
  return <Defs>
    <LinearGradient id={id+'gold'} x1="5%" y1="0%" x2="75%" y2="95%">
      <Stop offset="0" stopColor="#FFF5BF"/><Stop offset=".28" stopColor="#FFE27D"/>
      <Stop offset=".58" stopColor="#FFBA40"/><Stop offset="1" stopColor="#D2702A"/>
    </LinearGradient>
    <LinearGradient id={id+'fur'} x1="34%" y1="0%" x2="63%" y2="100%">
      <Stop offset="0" stopColor="#504057"/><Stop offset=".47" stopColor="#30283F"/>
      <Stop offset="1" stopColor="#211A2A"/>
    </LinearGradient>
    <LinearGradient id={id+'iris'} x1="0%" y1="0%" x2="25%" y2="100%">
      <Stop offset="0" stopColor="#FFA645"/><Stop offset=".7" stopColor="#FFDC77"/>
      <Stop offset="1" stopColor="#FFF2C0"/>
    </LinearGradient>
    <RadialGradient id={id+'pink'} cx="50%" cy="50%" rx="50%" ry="50%">
      <Stop offset="0" stopColor="#FF886D"/><Stop offset="1" stopColor="#FF6978" stopOpacity={0}/>
    </RadialGradient>
  </Defs>;
});

const Ear=memo(function Ear({gold,fur}:{gold:string;fur:string}){
  return <>
    <Path d="M-48 -3 Q-52 -26 -45 -44 Q-42 -51 -36 -48 Q-17 -38 -10 -25 L-31 -5Z"
      fill={fur} stroke={cream} strokeWidth={2.8} strokeLinejoin="round"/>
    <Path d="M-42 -12 Q-45 -24 -41 -40 Q-26 -33 -22 -25Z" fill="#C36456"/>
    <Path d="M-42 -12 Q-45 -24 -40 -35 Q-30 -30 -28 -23 L-34 -25 L-32 -21Z" fill="#FFAA85"/>
    <Path d="M-44 -37 Q-41 -46 -37 -44 L-32 -41" fill="none" stroke={gold} strokeWidth={2} strokeLinecap="round"/>
  </>;
});
const Can=memo(function Can({gold}:{gold:string}){
  return <G transform="translate(-57 5) rotate(9)">
    <Rect x={-11} y={-21} width={24} height={42} rx={9} fill={ink} stroke="#795D48" strokeWidth={1.6}/>
    <Path d="M-10 -18 H-3 Q2 -16 2 0 Q2 15 -4 18 H-9 Q-21 15 -21 0 Q-21 -14 -10 -18" fill={gold} stroke={ink} strokeWidth={2.1}/>
    <Path d="M-15 -11 Q-10 -16 -6 -15" stroke="#FFF9CE" strokeLinecap="round" strokeWidth={2.8} fill="none"/>
    <Ellipse cx={-10} cy={2} rx={6.2} ry={11.4} fill="#7C4631"/>
    <Ellipse cx={-10} cy={1} rx={5.2} ry={10} fill="#352637"/>
    <Path d="M-13 0V3 M-10 -4V6 M-7 -1V4" stroke={honey} strokeWidth={1.6} strokeLinecap="round"/>
    <Path d="M6 -15 Q9 -4 6 11" stroke="#514356" strokeWidth={2.4} fill="none"/>
  </G>;
});

function Eye({pose:p,side,blink,iris}:{pose:Pose;side:number;blink:number;iris:string}){
  const closed=side===1?Math.max(Math.abs(p.closed),p.wink):Math.abs(p.closed);
  const aperture=Math.max(.03,p.eye*(1-closed)*(1-blink));
  const bend=p.closed<0?9:-13;
  return <G transform={'translate('+side*23+' 3)'}>
    <Path d={'M-8 '+(-18-side*p.brow/2)+' Q-3 '+(-21-Math.abs(p.brow)/2)+' 6 '+(-18+side*p.brow/2)}
      stroke="#F8DEB9" strokeOpacity={.85} strokeLinecap="round" strokeWidth={3.3} fill="none"/>
    <G transform={'scale(1 '+aperture+')'} opacity={Math.min(1,aperture*5)}>
      <Ellipse rx={14.5} ry={16.8} fill="#181321"/>
      <Ellipse rx={12.5} ry={14.7} fill={iris}/>
      <Ellipse cx={p.look} cy={p.lift-1} rx={8.6} ry={12} fill="#120F1D"/>
      <Circle cx={p.look-3.6} cy={p.lift-6.4} r={3.45} fill="#FFFCF1"/>
      <Circle cx={p.look+3.3} cy={p.lift+4} r={1.62} fill="#FFF6DA"/>
      <Path d="M-7 10 Q-3 14 1 13" stroke="#FFFAE9" strokeWidth={1.65} strokeLinecap="round" fill="none"/>
    </G>
    <Path d={'M-11 2 Q0 '+bend+' 11 2'} stroke={cream} strokeLinecap="round" strokeWidth={4.8}
      opacity={Math.max(closed,blink)} fill="none"/>
  </G>;
}

const Vinyl=memo(function Vinyl({angle}:{angle:number}){
  return <G transform="translate(88 139)">
    <Path d="M-57 0Q-57 13 0 13T57 0" fill="#50394A" stroke="#110F19" strokeWidth={2}/>
    <G transform="scale(1 .178)">
      <Circle r={57} stroke={cream} strokeWidth={2} fill="#181621"/>
      {[52,47,41,36,31].map(r=><Circle key={r} r={r} stroke="#5C4B60" strokeWidth={1.3} fill="none"/>)}
      <G rotation={angle} origin="0,0">
        <Path d="M-21 -52L7 -55L0 0L14 53L-20 51L0 0Z" opacity={.3} fill="#F5DCF4"/>
        <Circle r={23} fill={coral}/><Path d="M-20 -10Q-13 -25 3 -22L8 22Q2 24 -6 22Z" fill={honey}/>
      </G>
    </G>
    <Circle cx={0} cy={-1} r={2.6} fill={cream}/>
  </G>;
});
export function MiuPaw({x,y}:{x:number;y:number}){
  return <G transform={'translate('+x+' '+y+')'}>
    <Path d="M-13 0Q-11 -13 1 -13Q12 -13 14 -2Q15 7 6 7H-6Q-14 7 -13 0Z" fill="#FFEABD" stroke={ink} strokeWidth={2.8}/>
    <Path d="M-5 5Q-5 2 -3 .5 M4 5Q4 2 5 1" strokeWidth={1.8} strokeLinecap="round" stroke="#C98856" fill="none"/>
  </G>;
}

// Props belong to the action currently reported by the harness. None of
// them indicate success. A single clock also steers the eyes and the paws.
function Gesture({action,expression,t}:Direction&{t:number}){
  const beat=Math.sin(t*5);
  if(action==='search')return <G transform={'translate('+(62+beat*8)+' '+(87+2*Math.cos(t*5))+') rotate(9)'}>
    <Path d="M-12 13L-27 32" stroke={ink} strokeWidth={11} strokeLinecap="round"/>
    <Path d="M-12 13L-27 32" stroke={honey} strokeWidth={6.5} strokeLinecap="round"/>
    <Circle r={21} stroke={ink} strokeWidth={7} fill="#9CDFFF" fillOpacity={.15}/>
    <Circle r={21} stroke={cream} strokeWidth={4} fill="none"/>
    <Path d="M-14 -6Q-11 -13 -4 -14" stroke="#FFFBED" strokeWidth={3.4}
      rotation={beat*16} origin="0,0" strokeLinecap="round" fill="none"/>
  </G>;
  const x=147+2*beat,y=27+2*Math.cos(t*4);
  const mark=(()=>{
    switch(action){
      case 'preparing':return <G rotation={-9*beat} origin="0,0">
        <Circle cx={-3} cy={2} r={11} strokeWidth={3} fill={ink}/>
        <Circle cx={-3} cy={2} r={2.5} fill={coral} strokeWidth={1}/>
        <Path d="M12 -11V-3L6 6" stroke={cream}/></G>;
      case 'waiting':return <>{[0,1,2].map(n=>
        <Circle key={n} cx={10*n-10} cy={-3*Math.sin(t*6-n)} r={3.3} fill={honey} opacity={.72+.27*Math.sin(t*6-n)}/>)}</>;
      case 'permission':return <Path d="M-7 -6Q-7 -14 1 -14 Q10 -14 8 -6 Q7 -2 0 0 V4 M0 12V12.4"/>;
      case 'read':return <>
        <Path d="M-10 -13H10V13H-10Z" fill={cream} strokeWidth={2}/>
        <Path d="M-5 -6H5M-5 0H5M-5 6H1" stroke="#693F2A" strokeWidth={2.4}/>
        <Path d="M-13 0H13" transform={'translate(0 '+(6*Math.sin(t*2.6))+')'} stroke={coral} strokeWidth={3.2}/>
      </>;
      case 'note':return <G rotation={-7} origin="0,0">
        <Path d="M-13 -10H6V13H-13Z" fill={cream} strokeWidth={2}/>
        <Path d="M-8 7H1" stroke="#895631" strokeWidth={2.5}/>
        <Path d="M-5 4L-4 -3L8 -15L14 -9L2 3Z" fill={coral} stroke={ink}
          strokeWidth={2.3} transform={'translate('+(4*beat)+' '+Math.sin(t*10)+')'}/>
      </G>;
      case 'schedule':return <><Circle r={13} fill={ink} strokeWidth={3}/><Path d="M0 -8V0L6 3" rotation={t*68} origin="0,0" strokeWidth={3}/></>;
      case 'review':return <G rotation={8+beat*3} origin="0,0">
        <Rect x={-15} y={-10} width={30} height={20} rx={3} fill={honey} stroke={ink} strokeWidth={2}/>
        <Rect x={-11} y={-7} width={22} height={11} rx={4} fill={ink} stroke="none"/>
        <Circle cx={-6} cy={-1.5} r={3.1} fill={cream} stroke="none"/>
        <Circle cx={6} cy={-1.5} r={3.1} fill={cream} stroke="none"/>
        <Path d="M-6 8H6" stroke="#8F4730" strokeWidth={2.7}/>
      </G>;
      case 'recover':return <Path d="M-9 -1A10 10 0 1 1-3 9M-11 -9L-10 0L-3 -4"/>;
      case 'interrupted':case 'stopped':return <Path d="M-4 -6V6M5 -6V6" strokeWidth={5}/>;
      case 'failed':return <Path d="M1 -10V1 M1 9V9.4" stroke={coral} strokeWidth={5}/>;
      case 'cue':return <G rotation={-12+beat*8} origin="0,0">
        <Path d="M0 5V-11L10 -8"/><Ellipse cx={-5} cy={7} rx={5} ry={4} fill={honey}/>
        <Path d="M9 -1Q15 2 10 8" strokeWidth={2.8}/>
      </G>;
      case 'mix':case 'tool':return <G rotation={-10+beat*10} origin="0,0">
        <Path d="M-7 6V-9L8 -13V2"/><Ellipse cx={-10} cy={8} rx={4} ry={3} fill={honey}/><Ellipse cx={5} cy={5} rx={4} ry={3} fill={honey}/>
      </G>;
      case 'checking':return <>
        <Path d="M-11 -6H11M-11 6H11" strokeWidth={3}/>
        <Circle cx={7*Math.cos(t*4)} cy={-6} r={3.5} fill={cream} strokeWidth={2}/>
        <Circle cx={-7*Math.cos(t*4)} cy={6} r={3.5} fill={coral} strokeWidth={2}/>
      </>;
      case 'fitting':return <>
        <Path d="M-13 -10V10M13 -10V10" strokeWidth={3}/>
        <Path d="M-7 -5H2" stroke={cream} strokeWidth={5} transform={'translate('+(2+2*beat)+' 0)'}/>
        <Path d="M-2 5H7" stroke={coral} strokeWidth={5} transform={'translate('+(-2-2*beat)+' 0)'}/>
      </>;
      default:
        if(expression==='surprised')return <Path d="M-5 -12L-4 -2M3 0L11 -9M6 7L15 6"/>;
        if(expression==='thoughtful'||expression==='curious')return <><Circle r={4} fill={honey}/><Circle cx={-10} cy={7} r={1.6}/></>;
        return null;
    }
  })();
  return mark?<G transform={'translate('+x+' '+y+')'} stroke={honey} strokeLinecap="round" strokeLinejoin="round" strokeWidth={3.8} fill="none">{mark}</G>:null;
}

export const DjMiu=memo(function DjMiu({size,animate,action,expression,beat,flourish}:Direction&{size:number;animate:boolean;beat?:DjBeat;flourish?:number}){
  const brief=flourish!==undefined;
  const frame=useRig({action,expression},animate,beat,flourish);
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
    testID={'dj-miu-'+action} style={{width:size,height:size*154/176,flexShrink:0}}>
    <Svg width={size} height={size*154/176} viewBox="0 0 176 154">
      <Figure {...frame} action={action} expression={expression} animate={animate} size={size} brief={brief}/>
    </Svg>
  </View>;
});

// A contact shot reuses the chat artwork. Its owner drives the entire shot
// (gaze, head, paw and the real UI object) from one short, interruptible clock.
export function MiuAtDesk({lean,gaze,lookDown,press,blink}:{
  lean:number;gaze:number;lookDown:number;press:number;blink:number;
}){
  const pose={...rest,x:0,y:4*press-2*lean,angle:lean*9-press*4,ear:7*lean-6*press,
    look:gaze*4.1,lift:lookDown*2.8,closed:blink,blush:.45+.35*press,hand:4*lean};
  return <Figure pose={pose} t={0} age={0} jaw={0} round={0} action="idle"
    size={56} animate={false} brief={false} separatePaw/>;
}

function Figure({pose,t,age,jaw,round,action,expression,size,animate,brief,separatePaw}:Direction&
  ReturnType<typeof useRig>&{size:number;animate:boolean;brief:boolean;separatePaw?:boolean}){
  const id='miu'+useId().replace(/[^a-zA-Z0-9]/g,'');
  const gold='url(#'+id+'gold)',fur='url(#'+id+'fur)',iris='url(#'+id+'iris)';
  const p={...pose};
  const sway=Math.sin(t*2.15),pulse=Math.sin(t*5.6);
  // Settle idle eyes open even if the last frame fell in a blink.
  const blink=animate&&(brief?age<flourishSeconds:(!resting(action)||age<4.5))?Math.max(0,1-Math.abs((t+2)%3.8-1.1)*7.9):0;
  const enter=animate?1-Math.pow(1-Math.min(1,age/.23),3):1;
  const sweep=Math.sin(t*5),scan=Math.sin(t*4);
  if(action==='search')p.look+=sweep*2.7*enter;
  if(action==='read'||action==='checking')p.look+=scan*2.6*enter;
  if(action==='read')p.lift+=1.2*Math.sin(t*2.6)*enter;
  if(action==='fitting')p.look+=sweep*2*enter;
  if(action==='listening'&&animate&&age<.55)p.ear+=Math.sin(age/.55*Math.PI)*7;
  if(brief&&animate&&age<flourishSeconds){
    // Follow the record down with one paw, then tip an ear to the listener.
    // Respond to the gesture, not to a guessed sentiment or the audio stream.
    const down=Math.sin(Math.PI*Math.min(1,age/.5))**2;
    const up=Math.sin(Math.PI*Math.max(0,Math.min(1,(age-.26)/.76)))**2;
    p.angle+=down*8-up*6;p.y+=down*3-up*2;p.lift+=down*3;
    p.look+=down*3-up*2;p.hand+=up*11-down*2;p.ear+=up*9;
  }
  if(brief&&action==='cue')p.closed*=animate?Math.min(1,Math.max(0,(1.12-age)/.35)):0;
  const bounce=animate&&action==='complete'&&age<.65?Math.sin(age/.65*Math.PI)*5:0;
  const pitch=p.angle+sway*1.7+p.play*pulse*5;
  const y=80+p.y+1.6*sway+p.play*2*pulse+bounce-p.mic*jaw*1.75;
  const opening=2+12*Math.min(1,p.open*(1-.68*p.mic)+p.mic*jaw*.85);
  const trim=p.align*(4+4*sweep);
  return <>
      <Paint id={id}/>
      <Path d="M43 137Q43 108 68 103H108Q135 111 135 137Z" stroke="#C7905D" strokeWidth={2} fill={fur}/>
      <G transform={'translate(88 '+y+') rotate('+pitch+')'}>
        {/* The tilted, open gold ring is the same shape as the HolySic halo. */}
        <G transform={'translate(-5 '+(-60+2*sway)+') rotate(-8)'}>
          <Ellipse rx={36} ry={9.5} fill="none" stroke="#C6803A" strokeWidth={6}/>
          <Ellipse cy={-1} rx={36} ry={9.5} fill="none" stroke={gold} strokeWidth={4.7}/>
          <Path d="M-25 -8Q-12 -12 3 -10" strokeWidth={2} strokeLinecap="round" stroke={cream} fill="none"/>
        </G>
        <Path d="M-61 0C-65 -68 65 -68 61 0" stroke="#80512A" strokeWidth={12} fill="none"/>
        <Path d="M-61 -2C-65 -70 65 -70 61 -2" stroke={gold} strokeWidth={8.2} fill="none"/>
        {[-1,1].map(side=><G key={side} transform={'scale('+side+' 1) rotate('+(-p.ear+sway*side*2)+' -32 -18)'}>
          <Ear gold={gold} fur={fur}/>
        </G>)}
        <Path d="M-52 -5C-49 -31 -20 -38 0 -37C29 -38 51 -22 52 -5Q55 4 51 9L56 17L50 16L53 24Q36 43 0 43Q-36 43 -53 24L-50 16L-56 17L-51 9Q-54 4 -52 -5" fill={fur} stroke="#665264" strokeWidth={2}/>
        <Path d="M-10 -33L-6 -25M0 -34V-23M10 -33L6 -25" stroke="#847087" strokeOpacity={.65} strokeWidth={3.5} strokeLinecap="round"/>
        {[-1,1].map(side=><G key={side}>
          <G transform={'scale('+side+' 1)'}><Can gold={gold}/></G>
          <Eye pose={p} side={side} blink={blink} iris={iris}/>
          <Ellipse cx={side*34} cy={21} rx={13.5} ry={7.6} fill={'url(#'+id+'pink)'} opacity={p.blush}/>
          <Path d={'M'+(side*34-4)+' 23l2 -4m3 4l2 -4'} stroke="#FFB28F" strokeWidth={1.65} strokeLinecap="round" opacity={p.blush}/>
        </G>)}
        <G transform="translate(0 14)">
          <Path d="M-4 -3Q0 -5 4 -3Q6 -1 0 3Q-6 -1 -4 -3Z" fill="#FFB38C"/>
          <G opacity={Math.min(1,(opening-2)*.42)} transform={'scale('+(1-round)+' 1)'}>
            <Path d={'M-8 6Q0 7 8 6Q7 '+(6+opening*1.48)+' 0 '+(6+opening)+'Q-7 '+(6+opening*1.48)+' -8 6Z'} fill="#100F1B" stroke={cream} strokeWidth={1.7}/>
            <Ellipse cy={6+opening*.72} rx={5.1} ry={opening*.25} fill="#F48579"/>
          </G>
          <Path d={'M-11 '+(7-p.smile*3.5)+' Q-6 '+(6+p.smile*6.4)+' 0 5 Q6 '+(6+p.smile*6.4)+' 11 '+(7-p.smile*3.5)}
            stroke={cream} strokeWidth={2.8} strokeLinecap="round" fill="none"/>
        </G>
        <G transform={'translate(54 20) rotate('+(-18*(1-p.mic))+')'} opacity={p.mic}>
          <Path d="M0 0Q-3 15 -28 14" fill="none" stroke="#100D18" strokeWidth={6}/>
          <Path d="M0 0Q-3 15 -28 14" fill="none" stroke="#DEC39A" strokeWidth={2.4}/>
          <Rect x={-38} y={8} width={15} height={11} rx={5.5} stroke={ink} strokeWidth={2} fill={gold}/>
        </G>
        {p.tear>.02&&<Path transform={'translate(-29 '+(21+1.4*pulse)+')'} d="M0 -3Q-10 10 0 11Q10 10 0 -3" fill="#80D3F4" stroke="#C1F3FF" strokeWidth={1.2} opacity={p.tear}/>}
      </G>
      <Vinyl angle={p.play*77*Math.sin(t*4)+5*sway}/>
      <G opacity={.2+.8*enter}><Gesture action={action} expression={expression} t={t}/></G>
      <MiuPaw x={54+p.play*pulse*7+p.grip*(-21+sweep*8)+trim} y={132-p.hand-p.play*3*pulse-p.grip*7}/>
      {!separatePaw&&<MiuPaw x={122-p.play*pulse*6-trim} y={132-p.hand*.36+p.play*2*pulse}/>}
      {p.heart>.02&&<Path transform={'translate(149 '+(28+2*sway)+') scale('+(1+.07*pulse)+')'} opacity={p.heart}
        d="M0 11C-30 -4 -7 -21 0 -9C9 -21 29 -4 0 11" fill="#FC8178" stroke="#FFD3B4" strokeWidth={2}/>}
      {p.star>.02&&<G opacity={p.star} fill={cream}>
        <Path d={shine} transform={'translate(149 25) scale('+(1.25+.24*pulse)+')'}/>
        <Path d={shine} transform={'translate(161 40) scale('+(.6-.2*pulse)+')'}/>
      </G>}
      {size>90&&<G fill={honey}>
        <Path d={shine} transform={'translate(21 32) scale('+(.82+.15*pulse)+')'}/>
        <Path d={shine} transform="translate(8 46) scale(.4)"/>
        {action==='idle'&&<Path d={shine} transform={'translate(155 36) scale('+(.62-.12*pulse)+')'}/>}
      </G>}
  </>;
}
