import React from 'react';
import {AccessibilityInfo,findNodeHandle,Platform,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useUi} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {dateForDay} from '../../services/library/listeningCalendar';

export const dayTitle=(day:string,vi:boolean)=>dateForDay(day)!.toLocaleDateString(vi?'vi-VN':'en-GB',
  {weekday:'long',day:'numeric',month:'long',year:'numeric'});
export const stamp=(time:number,vi:boolean)=>new Date(time).toLocaleString(vi?'vi-VN':'en-GB',
  {day:'numeric',month:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'});

// The floating player and tab bar are inside the viewport. Native Tab scrolling
// considers an obscured field visible; bring only occluded keyboard targets up.
export function revealJournalControl(){
  if(Platform.OS!=='web')return;
  const cell=document.activeElement;
  if(!cell||cell.matches(':active')||!cell.matches(':focus-visible'))return;
  const {top,bottom,left,width}=cell.getBoundingClientRect();
  if([top+3,bottom-3].some(y=>!cell.contains(document.elementFromPoint(left+width/2,y))))
    cell.scrollIntoView({block:'center',inline:'nearest'});
}

export function focusJournal(ref:View|null) {
  if(!ref)return;
  if(Platform.OS==='web')ref.focus?.();
  else{
    const handle=findNodeHandle(ref);
    if(handle)AccessibilityInfo.setAccessibilityFocus(handle);
  }
}
export const Action=React.forwardRef<View,{
  id:string;label:string;run:()=>void;onFocus?:()=>void;main?:boolean;danger?:boolean;disabled?:boolean;icon?:React.ComponentProps<typeof Ionicons>['name'];
}>(({id,label,run,onFocus,main,danger,disabled,icon},ref)=>{
  const u=useUi();
  const color=main?u.bg:danger?u.danger:u.text;
  return <Tap ref={ref} feedback="opacity" testID={id} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{disabled:!!disabled}} disabled={disabled} onFocus={onFocus} onPress={run}
    style={{alignItems:'center',justifyContent:'center',minHeight:main?50:44,minWidth:44,
      maxWidth:'100%',flexShrink:icon?0:1,paddingHorizontal:icon?0:10,paddingVertical:7,
      opacity:disabled?.42:1,borderRadius:16,backgroundColor:main?u.text:'transparent'}}>
    {icon?<Ionicons name={icon} color={color} size={21}/>:<Text style={{fontSize:16,fontWeight:main?'700':'600',color,textAlign:'center'}}>{label}</Text>}
  </Tap>;
});
Action.displayName='JournalAction';

export function Confirm({vi,label,working,run,cancel}:{vi:boolean;label:string;working:boolean;run:()=>void;cancel:()=>void}){
  const u=useUi();
  return <View style={{paddingVertical:8,gap:4}}>
    <Text accessibilityRole="alert" style={{color:u.text,fontSize:16}}>{label}</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-around'}}>
      <Action id="journal-cancel" label={vi?'Hủy':'Cancel'} run={cancel} disabled={working}/>
      <Action id="journal-confirm" danger label={vi?'Xóa':'Delete'} run={run} disabled={working}/>
    </View>
  </View>;
}
