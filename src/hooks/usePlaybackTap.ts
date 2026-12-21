import {useCallback,useLayoutEffect,useRef} from 'react';
import {AppActivity,ScreenCover} from '../services/appActivity';
import type {GestureResponderEvent} from 'react-native';

type Press={token:number;retired:boolean;touch:boolean};

/** The UI can keep one Pressable as the queue advances. Its action belongs
 * to the item at physical touch-down, not whichever item the release renders. */
export function usePlaybackTap(tokenNow:()=>number,active=true) {
  const latest=useRef({tokenNow,active});
  latest.current={tokenNow,active};
  const owner=useRef<Press|undefined>(undefined);
  const reset=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const reachable=useCallback(()=>latest.current.active&&AppActivity.isActive()&&!ScreenCover.isCovered(),[]);
  useLayoutEffect(()=>{
    if(!active&&owner.current)owner.current.retired=true;
  },[active]);
  useLayoutEffect(()=>()=>{clearTimeout(reset.current);owner.current=undefined},[]);
  const capture=useCallback((touch:boolean,invalid=false)=>{
    clearTimeout(reset.current);
    owner.current={token:latest.current.tokenNow(),retired:invalid||!reachable(),touch};
  },[reachable]);
  const onTouchStart=useCallback((event:GestureResponderEvent)=>{
    capture(true,(event.nativeEvent.touches?.length??1)>1);
  },[capture]);
  const onPressIn=useCallback(()=>{
    // RN Web may synthesize press-in near release. It must not replace the
    // physical snapshot; non-touch keyboard/mouse still get a normal owner.
    if(!owner.current?.touch)capture(false);
  },[capture]);
  const onPressOut=useCallback(()=>{
    const press=owner.current;
    clearTimeout(reset.current);
    // Pressable dispatches onPress after onPressOut. Keep that contact's
    // verdict until dispatch but don't clear a new, independent press.
    reset.current=setTimeout(()=>{if(owner.current===press)owner.current=undefined},120);
  },[]);
  const onTouchCancel=useCallback(()=>{
    if(owner.current)owner.current.retired=true;
    onPressOut();
  },[onPressOut]);
  const guard=useCallback((work:()=>void)=>()=>{
    const press=owner.current;
    if(!reachable())return;
    if(press){
      const retired=press.retired||press.token!==latest.current.tokenNow();
      press.retired=true;
      if(retired)return;
    }
    // Direct keyboard/assistive activation need not have a press-in.
    work();
  },[reachable]);
  return {press:{onTouchStart,onTouchCancel,onPressIn,onPressOut},guard};
}
