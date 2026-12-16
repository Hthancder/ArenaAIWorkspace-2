import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Keyboard,Platform,TextInput,useWindowDimensions} from 'react-native';

/**
 * Keep the result pane usable while a portrait keyboard takes the dock's space.
 * Measure the focused frame so rotation or a permanently short desktop window
 * doesn't masquerade as a software keyboard. Search and Library use the same
 * gesture lifetime: dismissing on pointer-down must not steal the pointer-up.
 */
export function useBrowseInputViewport(active:boolean,onCompact:(visible:boolean)=>void) {
  const {width,height,fontScale}=useWindowDimensions();
  const input=useRef<TextInput>(null);
  const [focusFrame,setFocusFrame]=useState<{width:number;height:number}|null>(null);
  const [keyboardHeight,setKeyboardHeight]=useState(0);
  const held=useRef(false);
  const availableHeight=height-keyboardHeight;
  const compact=active&&!!focusFrame&&focusFrame.height>focusFrame.width&&
    Math.abs(focusFrame.width-width)<8&&focusFrame.height-availableHeight>100&&availableHeight<=400;

  useEffect(()=>{
    if(!active)setFocusFrame(null);
    if(Platform.OS!=='ios'||!active){setKeyboardHeight(0);return;}
    const show=Keyboard.addListener('keyboardWillChangeFrame',e=>setKeyboardHeight(Math.max(0,height-e.endCoordinates.screenY)));
    const hide=Keyboard.addListener('keyboardWillHide',()=>setKeyboardHeight(0));
    return ()=>{show.remove();hide.remove();};
  },[active,height]);

  useLayoutEffect(()=>{
    if(Platform.OS!=='web'||!compact)return;
    let frame=0;
    const down=()=>{held.current=true;};
    const release=()=>{
      held.current=false;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        if(!held.current&&!input.current?.isFocused())setFocusFrame(null);
      });
    };
    document.addEventListener('mousedown',down,true);
    document.addEventListener('mouseup',release,true);
    window.addEventListener('blur',release);
    return ()=>{
      held.current=false;
      cancelAnimationFrame(frame);
      document.removeEventListener('mousedown',down,true);
      document.removeEventListener('mouseup',release,true);
      window.removeEventListener('blur',release);
    };
  },[compact]);

  useLayoutEffect(()=>{
    if(focusFrame&&height>focusFrame.height&&Math.abs(width-focusFrame.width)<8)
      setFocusFrame({width,height});
  },[focusFrame,height,width]);

  useLayoutEffect(()=>{
    onCompact(compact);
    return ()=>onCompact(false);
  },[compact,onCompact]);

  return {input,width,fontScale,compact,short:availableHeight<460,availableHeight,focused:!!focusFrame,
    onFocus:()=>setFocusFrame(frame=>frame??{width,height}),
    onBlur:()=>{if(!held.current)setFocusFrame(null);}};
}
