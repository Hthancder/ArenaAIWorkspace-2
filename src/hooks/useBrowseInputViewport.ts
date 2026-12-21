import {useContext} from 'react';
import {BrowseFrame} from '../components/ui/BrowseFrame';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Platform,TextInput,useWindowDimensions} from 'react-native';

/**
 * Keep the result pane usable while a portrait keyboard takes the dock's space.
 * Measure the focused frame so rotation or a permanently short desktop window
 * doesn't masquerade as a software keyboard. Search and Library use the same
 * gesture lifetime: dismissing on pointer-down must not steal the pointer-up.
 */
export function useBrowseInputViewport(active:boolean,onCompact:(visible:boolean)=>void) {
  const {width:screenWidth,height,fontScale}=useWindowDimensions();
  const edges=useSafeAreaInsets();
  const width=screenWidth-edges.left-edges.right;
  const input=useRef<TextInput>(null);
  const [focusFrame,setFocusFrame]=useState<{width:number;height:number}|null>(null);
  const layout=useContext(BrowseFrame);
  const held=useRef(false);
  const docked=active&&!!focusFrame&&layout.keyboard>0;
  const availableHeight=height-(docked?layout.keyboard:0)-(Platform.OS==='ios'?edges.top:0);
  const compact=docked ? availableHeight<=460 : Platform.OS==='web'&&active&&!!focusFrame&&
    focusFrame.height>focusFrame.width&&Math.abs(focusFrame.width-width)<8&&
    focusFrame.height-availableHeight>100&&availableHeight<=400;

  useEffect(()=>{if(!active)setFocusFrame(null)},[active]);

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
    onCompact(compact||docked);
    return ()=>onCompact(false);
  },[compact,docked,onCompact]);

  return {clearance:layout.clearance,input,width,fontScale,compact,short:availableHeight<460,availableHeight,focused:!!focusFrame,
    onFocus:()=>setFocusFrame(frame=>frame??{width,height}),
    onBlur:()=>{if(!held.current)setFocusFrame(null);}};
}
