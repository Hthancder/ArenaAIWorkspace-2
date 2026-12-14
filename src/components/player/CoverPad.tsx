// A listener on otherwise idle cover art, not a responder. Parent pans still own navigation.
import React,{useEffect,useRef,useState} from 'react';
import {AccessibilityInfo,AppState,Platform,StyleSheet,View} from 'react-native';
import {coverRecognizer} from '../../services/ui/handedness';

export function CoverPad({run,preview=false}:{run:(kind:'hold'|'double')=>void;preview?:boolean}){
  const [reader,setReader]=useState(Platform.OS!=='web');
  const gesture=useRef(coverRecognizer()).current;
  useEffect(()=>{
    let live=true;
    const change=(enabled:boolean)=>{gesture.cancel();if(live)setReader(enabled);};
    const listener=AccessibilityInfo.addEventListener('screenReaderChanged',change);
    // RN Web reports a reader on *every* browser. Its accessibility activation
    // is a click, not a physical pointer sequence; never handle synthetic clicks.
    if(Platform.OS!=='web')AccessibilityInfo.isScreenReaderEnabled().then(value=>{if(live)change(value);}).catch(()=>{});
    const app=AppState.addEventListener('change',gesture.cancel);
    return ()=>{live=false;listener?.remove?.();app.remove();gesture.cancel();};
  },[gesture]);
  if(reader)return null;
  const end=(x:number,y:number)=>{
    const action=gesture.end(x,y,Date.now());
    if(action&&AppState.currentState==='active')run(action);
  };
  return <View accessible={false} style={[StyleSheet.absoluteFill,Platform.OS==='web'&&({userSelect:'none',touchAction:'manipulation'} as object)]}
    testID={preview?'hs-personal-cover-test':'hs-personal-cover'}
    {...(Platform.OS==='web'?{
      onPointerDown:({nativeEvent:e})=>{if(e.isPrimary&&e.button===0)gesture.start(e.pageX,e.pageY,Date.now());else gesture.cancel();},
      onPointerMove:({nativeEvent:e})=>gesture.move(e.pageX,e.pageY),
      onPointerUp:({nativeEvent:e})=>end(e.pageX,e.pageY),
      onPointerCancel:gesture.cancel,onPointerLeave:gesture.cancel,
    }:{
      onTouchStart:({nativeEvent:e})=>{if(e.touches.length===1)gesture.start(e.pageX,e.pageY,Date.now());else gesture.cancel();},
      onTouchMove:({nativeEvent:e})=>gesture.move(e.pageX,e.pageY),
      onTouchEnd:({nativeEvent:e})=>end(e.pageX,e.pageY),onTouchCancel:gesture.cancel,
    })}/>
}
