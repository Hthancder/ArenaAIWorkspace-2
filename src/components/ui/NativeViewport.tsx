import React,{useEffect,useState} from 'react';
import {Keyboard,Platform,StyleSheet} from 'react-native';
import {requireNativeView,requireOptionalNativeModule} from 'expo';
import {visibleFrame,type LocalFrame} from '../../services/ui/iosViewport';

type Props={style:unknown;pointerEvents:'none';onViewport:(e:{nativeEvent:LocalFrame})=>void};
function loadProbe(){
  if(Platform.OS!=='ios')return null;
  try {
    if(requireOptionalNativeModule('HolySicViewport'))
      return requireNativeView<Props>('HolySicViewport','HolySicViewportView');
  }catch{}
  return null;
}
const Probe=loadProbe();

// Put the probe beside the content that moves, never inside it. Otherwise
// applying keyboard padding would shrink the measurement on the next pass.
export function useNativeViewport(active:boolean){
  const [frame,setFrame]=useState<LocalFrame>();
  const [fallback,setFallback]=useState(0);
  useEffect(()=>{
    if(!active){setFrame(undefined);setFallback(0);return;}
    if(Probe||Platform.OS!=='ios')return;
    // Older development clients may have the touch guard but no guide.
    const show=Keyboard.addListener('keyboardWillShow',e=>setFallback(e.endCoordinates.height));
    const hide=Keyboard.addListener('keyboardWillHide',()=>setFallback(0));
    setFallback(Keyboard.metrics()?.height??0);
    return ()=>{show.remove();hide.remove();};
  },[active]);
  const current=active?frame:undefined;
  const visible=current&&visibleFrame(current);
  const probe=active&&Probe?<Probe pointerEvents="none" style={StyleSheet.absoluteFill}
    onViewport={({nativeEvent:f})=>{
      const result=visibleFrame(f);
      if(result)setFrame({width:f.width,height:f.height,top:f.top,bottom:f.bottom,
        left:f.left,right:f.right,keyboard:result.overlap});
    }}/>:null;
  return {probe,frame:visible?current:undefined,overlap:active?(visible?.overlap??fallback):0};
}
