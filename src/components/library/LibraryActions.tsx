import React,{useLayoutEffect,useRef,useState} from 'react';
import {Keyboard,Platform,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useHolySic} from '../../context/HolySicContext';
import {T as UI,themedSheet} from '../../theme/ui';
import {NativeMenu,nativeMenuAvailable,type MenuItem} from '../ui/NativeMenu';
import {Tap} from '../ui/Tap';
import {PickerSheet,type PickerItem} from './PickerSheet';

export function LibraryActions({vi,active,onNew,onImport}:{vi:boolean;active:boolean;onNew:()=>void;onImport:()=>void}){
  const {palette,ambient}=useHolySic();
  const [open,setOpen]=useState(false);
  const [handoff,setHandoff]=useState(false);
  const pending=useRef<'new'|'import'|null>(null);
  const launchFrame=useRef(0);
  const shown=open&&active;
  const opener=useRef<View>(null);
  const returnFocus=useRef(false);
  useLayoutEffect(()=>()=>cancelAnimationFrame(launchFrame.current),[active]);
  useLayoutEffect(()=>{
    if(!active){
      pending.current=null;
      returnFocus.current=false;
      setOpen(false);
      setHandoff(false);
    }
    if(shown||!returnFocus.current||Platform.OS!=='web')return;
    returnFocus.current=false;
    const raf=requestAnimationFrame(()=>{
      const node=opener.current as unknown as HTMLButtonElement;
      if(active&&node?.isConnected)node.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(raf);
  },[shown,active]);
  const create=vi?'Tạo playlist mới':'New playlist', load=vi?'Nhập playlist':'Import playlist';
  const label=vi?'Thêm playlist':'Add playlist';
  const items:PickerItem[]=[
    {key:'new',label:create,icon:'add-outline',
      sub:vi?'Bắt đầu với một playlist trống':'Start with an empty playlist'},
    {key:'import',label:load,icon:'link-outline',
      sub:vi?'Thêm từ liên kết Spotify, YouTube hoặc nguồn khác':'Add from Spotify, YouTube or another music link'},
  ];
  const actions:MenuItem[]=[
    {id:'new',title:create,icon:'plus'},
    {id:'import',title:load,icon:'link'},
  ];
  const launch=(id:'new'|'import')=>id==='new'?onNew():onImport();
  const close=()=>{if(!pending.current){returnFocus.current=true;setOpen(false);}};
  const afterDismiss=()=>{
    const next=pending.current;
    if(!next)return;
    pending.current=null;
    setHandoff(false);
    // The old Web modal must release focus before the next one captures
    // its return target. Never park that target on a removed menu row.
    launchFrame.current=requestAnimationFrame(()=>{
      const node=opener.current as unknown as HTMLElement|null;
      if(!active||!node?.isConnected)return;
      node.focus({preventScroll:true});
      launch(next);
    });
  };
  const select=(id:string)=>{
    if(!active||pending.current||(id!=='new'&&id!=='import'))return;
    returnFocus.current=false;
    Keyboard.dismiss();
    if(Platform.OS==='web'){
      pending.current=id;
      setHandoff(true);
      setOpen(false);
      return;
    }
    setOpen(false);
    launch(id);
  };
  const add=<Ionicons name="add" size={25} color={palette.accent}/>;
  if(nativeMenuAvailable)return <NativeMenu label={label} items={actions} onSelect={select} style={s.target}>{add}</NativeMenu>;
  return <>
    <Tap ref={opener} style={s.target} testID="library-options" accessibilityRole="button"
      accessibilityLabel={label} accessibilityState={{expanded:shown}}
      feedback="opacity" onPress={()=>{Keyboard.dismiss();setOpen(true);}}>{add}</Tap>
    {active&&(shown||handoff)&&<PickerSheet visible={shown} onDismiss={afterDismiss} title={label} items={items} closeLabel={vi?'Đóng':'Close'}
      testID="library-actions-sheet" wrapItems still={ambient.reduceMotion||ambient.lowPower}
      accent={palette.accent} onAccent={UI.text} onPick={select} onClose={close}/>}
  </>;
}
const s=themedSheet(()=>({target:{width:44,height:44,alignItems:'center',justifyContent:'center'}}));
