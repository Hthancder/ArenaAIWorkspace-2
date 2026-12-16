import React,{memo,useLayoutEffect,useMemo,useSyncExternalStore} from 'react';
import {Text,View} from 'react-native';
import {T,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {AiDjMarkdown} from './AiDjMarkdown';
import {DjMiu} from './DjMiu';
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
  source.subscribe(()=>{frame=djSpokenFrame(source.get());});
  return {...source,getFrame:()=>frame};
}

export const DjChatCompanion=memo(function DjChatCompanion({
  performance,source,animate,busy,log,phase,id,rest,size,
}:{
  performance:DjPerformance;source:ReturnType<typeof createDjVisibleStream>;animate:boolean;
  busy:boolean;log:DjTurnActivity;phase:DjLivePhase;id?:string;rest:DjAction;size:number;
}){
  const visible=useSyncExternalStore(source.subscribe,source.getFrame,source.getFrame);
  const ask=useSyncExternalStore(subscribeDjWebRequest,currentDjWebRequest,currentDjWebRequest);
  const state=useSyncExternalStore(performance.subscribe,performance.get,performance.get);
  const final=state?.id===id?state:undefined;
  const tool=log.steps.find(s=>s.phase==='running')?.tool;
  const action:DjAction=busy
    ? ask?'permission':tool?djToolAction(tool):visible.text?'speaking':phase==='writing'?'waiting':phase
    : final?final.shown!==undefined?'speaking':'complete':rest;
  const beat=useMemo(()=>action==='speaking'?(busy?djBeat(visible.text):final?.beat):undefined,
    [action,busy,visible.text,final?.beat]);
  return <DjMiu size={size} action={action} animate={animate} beat={beat}
    expression={busy?(action==='speaking'?visible.expression:undefined):final?.expression}/>;
});

export function DjPresentedAnswer({text,performance,id,vi,sourcesOnly}:{
  text:string;performance:DjPerformance;id:string;vi:boolean;sourcesOnly?:boolean;
}){
  const state=useSyncExternalStore(performance.subscribe,performance.get,performance.get);
  const shown=state?.id===id?state.shown:undefined;
  return <>
    {shown!==undefined?<View accessible accessibilityLabel={text}>
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <AiDjMarkdown text={text.slice(0,shown)} streaming animate sourcesOnly={sourcesOnly}/>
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
