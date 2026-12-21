import React,{memo,useLayoutEffect,useMemo,useSyncExternalStore} from 'react';
import {Text,View} from 'react-native';
import {T,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {AiDjMarkdown} from './AiDjMarkdown';
import {DjMiu} from './DjMiu';
import type {MiuBeatSource} from './miuRoomDriver';
import {useDjAppearance,useDjForeground,useDjScreenReader} from './useDjAppearance';
import {currentDjWebRequest,subscribeDjWebRequest} from '../../services/ai-dj/djWebSession';
import {createDjPerformance,djBeat,djToolAction,type DjAction,type DjPerformance} from '../../services/ai-dj/djCompanion';
import {expressionAt} from '../../services/ai-dj/djExpression';
import {streamedReplyPresentation} from '../../services/ai-dj/agent';
import {safeDjVisibleStream} from '../../services/ai-dj/musicMemoryIntent';
import {chatStreamPresentation} from '../../services/ai-dj/chatStreamPresentation';
import type {DjLivePhase} from './AiDjChatVisuals';
import type {DjTurnActivity} from './djTurnActivity';

export function useDjStage(visible:boolean,motion:boolean,session:string){
  const performance=useMemo(()=>createDjPerformance(),[]);
  const foreground=useDjForeground(),reader=useDjScreenReader();
  const {mascot,reveal,ready}=useDjAppearance();
  const active=visible&&foreground&&ready;
  const animate=active&&motion&&!reader;
  useLayoutEffect(()=>{
    performance.show(active&&(mascot||animate&&reveal),animate&&reveal);
    return ()=>performance.show(false,false);
  },[performance,active,mascot,animate,reveal,session]);
  return {performance,animate,mascot:visible&&ready&&mascot};
}

// The same projection as LiveDjResponse. If a sentence was withheld, drop
// its side channel too: the visible text no longer owns those offsets.
export function djSpokenFrame(raw:string){
  const clean=streamedReplyPresentation(raw);
  const text=safeDjVisibleStream(clean.text);
  return {text,expression:text===clean.text?expressionAt(clean.cues,text.length):undefined};
}

// Parse the provider envelope, expression offsets and display filter once per
// published frame, not again for each observer. Both surfaces see the exact
// same snapshot. Hiding the source synchronously withdraws both text and cues.
export function createDjVisibleStream(){
  const source=chatStreamPresentation();
  let frame=djSpokenFrame('');
  let prompt:boolean|NonNullable<typeof frame.expression>=false;
  let lastSpeech='',freshSpeech=false,replayed=false;
  const presence=new Set<()=>void>(),cues=new Set<()=>void>();
  const listen=(group:Set<()=>void>,subscriber:()=>void)=>{
    group.add(subscriber);return ()=>{group.delete(subscriber);};
  };
  source.subscribe(()=>{
    const next=djSpokenFrame(source.get());
    if(next.text===frame.text&&next.expression===frame.expression)return;
    // Re-showing a sheet can republish exactly the same Markdown; that is
    // not another syllable. Only newly exposed prose advances the mouth.
    freshSpeech=!!next.text&&next.text!==lastSpeech;
    replayed=!!next.text&&!freshSpeech&&!frame.text;
    if(next.text)lastSpeech=next.text;
    const presenceChanged=!!frame.text!==!!next.text;
    frame=next;
    const current=frame.text?(frame.expression??true):false;
    if(presenceChanged)presence.forEach(listener=>listener());
    if(current!==prompt){prompt=current;cues.forEach(listener=>listener());}
  });
  const beats:MiuBeatSource={subscribe:source.subscribe,read:()=>freshSpeech&&frame.text?djBeat(frame.text):undefined};
  const clear=()=>{lastSpeech='';freshSpeech=replayed=false;source.clear();};
  return {...source,clear,getFrame:()=>frame,hasText:()=>!!frame.text,
    subscribePresence:(f:()=>void)=>listen(presence,f),
    getMiuPrompt:()=>prompt,replayedPrefix:()=>replayed,subscribeMiuPrompt:(f:()=>void)=>listen(cues,f),beats};
}

export const DjChatCompanion=memo(function DjChatCompanion({
  performance,source,animate,busy,log,phase,id,rest,size,
}:{
  performance:DjPerformance;source:ReturnType<typeof createDjVisibleStream>;animate:boolean;
  busy:boolean;log:DjTurnActivity;phase:DjLivePhase;id?:string;rest:DjAction;size:number;
}){
  const prompt=useSyncExternalStore(source.subscribeMiuPrompt,source.getMiuPrompt,source.getMiuPrompt);
  const ask=useSyncExternalStore(subscribeDjWebRequest,currentDjWebRequest,currentDjWebRequest);
  const state=useSyncExternalStore(performance.subscribe,performance.get,performance.get);
  const final=state?.id===id?state:undefined;
  const tool=log.steps.find(s=>s.phase==='running');
  const action:DjAction=busy
    ? ask?'permission':tool?djToolAction(tool.tool):prompt?'speaking':phase==='writing'?'waiting':phase
    : final?final.shown!==undefined?'speaking':'complete':rest;
  return <DjMiu room size={size} action={action} animate={animate}
    allowCue={!(busy&&action==='speaking'&&source.replayedPrefix())} cueKey={busy&&tool?String(tool.ordinal):''}
    beats={busy&&action==='speaking'?source.beats:undefined} beat={!busy&&action==='speaking'?final?.beat:undefined}
    expression={busy?(action==='speaking'&&typeof prompt==='string'?prompt:undefined):final?.expression}/>;
});

export function DjPresentedAnswer({text,performance,id,vi,sourcesOnly}:{
  text:string;performance:DjPerformance;id:string;vi:boolean;sourcesOnly?:boolean;
}){
  const state=useSyncExternalStore(performance.subscribe,performance.get,performance.get);
  const shown=state?.id===id?state.shown:undefined;
  return <>
    {shown!==undefined?<View accessible accessibilityLabel={text}>
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {/* This copy is just for the opted-in staged reveal; it may not
            own a keyboard stop. The complete answer gets the real links. */}
        <AiDjMarkdown text={text.slice(0,shown)} streaming animate visualOnly sourcesOnly={sourcesOnly}/>
      </View>
    </View>:<AiDjMarkdown text={text} sourcesOnly={sourcesOnly}/>}
    {shown!==undefined&&<Tap testID="dj-reveal-now" accessibilityRole="button" style={s.skip}
      accessibilityLabel={vi?'Đã nhận đủ câu trả lời. Hiện ngay':'Full answer received. Show now'}
      onPress={performance.skip}>
      <Text style={s.note}>{vi?'Đã nhận đủ  ·  ':'Received  ·  '}<Text style={s.action}>{vi?'Hiện ngay':'Show now'}</Text></Text>
    </Tap>}
  </>;
}
const s=themedSheet(()=>({
  skip:{alignSelf:'flex-start',minHeight:44,justifyContent:'center'},
  note:{fontSize:13,color:T.text2},action:{fontWeight:'600',color:T.gold},
}));
