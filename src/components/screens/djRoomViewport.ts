import {useCallback, useLayoutEffect, useRef, useState} from 'react';
import {Keyboard, Platform, type KeyboardEvent, type View} from 'react-native';

type Bounds={x:number;y:number;width:number;height:number};
type Keys=KeyboardEvent['endCoordinates'];

/** A page sheet does not start at (0,0). Use two frames in window coordinates,
 * not a KeyboardAvoidingView's parent-relative layout minus a screen position. */
export function roomInsets(sheet:Bounds,windowHeight:number,bottomInset:number,keys?:Keys){
  const bottom=Math.min(sheet.y+sheet.height,windowHeight);
  // Do not collapse an entire iPad sheet for an undocked keyboard. A keyboard
  // ending outside the sheet, a physical keyboard, and a hidden keyboard have
  // no intersection. Ignore iOS's zero frame during an accessibility cross-fade.
  const docked=keys&&keys.height>0&&keys.screenY>0&&keys.screenY+keys.height>=windowHeight-1&&
    keys.screenX<sheet.x+sheet.width&&keys.screenX+keys.width>sheet.x;
  const overlap=docked ? Math.max(0,bottom-Math.max(sheet.y,keys.screenY)) : 0;
  return {
    overlap,
    dockBottom:overlap?6:Math.max(12,bottomInset-(windowHeight-bottom)),
    roomHeight:Math.max(0,sheet.height-overlap),
  };
}

export function useDjRoomViewport(visible:boolean,width:number,height:number,bottom:number,motion:boolean){
  const room=useRef<View>(null);
  const ios=Platform.OS==='ios'&&visible;
  const generation=useRef(0);
  const [bounds,setBounds]=useState<Bounds>();
  const [keys,setKeys]=useState<Keys>();
  const animate=useRef(motion);
  animate.current=motion;
  const measure=useCallback(()=>{
    if(!ios)return;
    const view=room.current,ticket=++generation.current;
    view?.measureInWindow((x,y,w,h)=>{
      if(!w||!h||ticket!==generation.current||room.current!==view)return;
      setBounds(old=>old&&old.x===x&&old.y===y&&old.width===w&&old.height===h ? old : {x,y,width:w,height:h});
    });
  },[ios]);
  useLayoutEffect(()=>{
    if(!ios)return;
    // Will-change also covers the suggestions bar, dictation and keyboard
    // swaps after the field is already focused. Did-show is a fallback for
    // returning from a different modal with a keyboard already on screen.
    let last=Keyboard.metrics();
    setKeys(last);
    measure();
    function update(event:KeyboardEvent,show:boolean,will:boolean){
      if(event.isEventFromThisApp===false&&show)return;
      const next=show?event.endCoordinates:undefined;
      if(next?.screenY===last?.screenY&&next?.screenX===last?.screenX&&
         next?.width===last?.width&&next?.height===last?.height)return;
      if(will&&animate.current&&event.duration>0)Keyboard.scheduleLayoutAnimation(event);
      last=next;
      setKeys(next);
      if(show)measure();
    }
    const listeners=[
      Keyboard.addListener('keyboardWillChangeFrame',event=>update(event,true,true)),
      Keyboard.addListener('keyboardWillShow',event=>update(event,true,true)),
      Keyboard.addListener('keyboardWillHide',event=>update(event,false,true)),
      Keyboard.addListener('keyboardDidShow',event=>update(event,true,false)),
      Keyboard.addListener('keyboardDidHide',event=>update(event,false,false)),
    ];
    return ()=>{++generation.current;listeners.forEach(listener=>listener.remove());};
  },[ios,measure]);
  return {
    ref:room,
    onLayout:ios?measure:undefined,
    ...roomInsets(ios&&bounds?bounds:{x:0,y:0,width,height},height,bottom,ios?keys:undefined),
  };
}

export type RoomScroll={contentOffset:{y:number};contentSize:{height:number};layoutMeasurement:{height:number}};

/** Follow a reader's direction, not proximity alone. A small backward
 * scroll is still a request to read. Resume only at the end on a forward
 * scroll; content shrink and keyboard/viewport resize do not count. */
export function tailIntent(e:RoomScroll,previous:number,oldHeight:number,inGesture:boolean,oldViewport=e.layoutMeasurement.height){
  const y=Math.max(0,e.contentOffset.y);
  const {height}=e.contentSize, viewport=e.layoutMeasurement.height;
  const stableRoom=viewport===oldViewport&&height>=oldHeight;
  if(y<previous-0.5&&(inGesture||stableRoom))return false;
  if(y>previous+0.5&&(inGesture||stableRoom)&&height-viewport-y<=2)return true;
  return undefined;
}
