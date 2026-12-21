import React, { useMemo, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { DEFAULT_HOME } from '../../services/home/homeLayout';
import { pinChoices, playlistDoor, repairPin, type PlaylistDoor } from '../../services/home/playlistPins';
import { T as UI } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';

const fold=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').trim();

export function PlaylistPinSheet({id,slot,close}:{id:PlaylistDoor;slot:number;close:()=>void}){
  const {prefs,playlists,palette,syncPlaylists,saveAppearance,ambient}=useHolySic();
  const vi=prefs.language==='vi';
  const layout=prefs.homeLayout || DEFAULT_HOME;
  const insets=useSafeAreaInsets();
  const [query,setQuery]=useState('');
  const [limit,setLimit]=useState(12);
  const [selection,select]=useState<PlaylistDoor|null>();
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const choices=useMemo(()=>pinChoices(playlists,vi),[playlists,vi]);
  const restored=playlists.some(p=>playlistDoor(p.id)===id);
  const changed=layout.doors[slot]!==id;
  const q=fold(query);
  const matches=useMemo(()=>Array.from(choices).filter(([key,label])=>
    !layout.doors.includes(key) && (!q || fold(label).includes(q))),[choices,layout.doors,q]);
  const request=async(save:boolean)=>{
    if(lock.current)return;
    lock.current=true;
    setMessage('');
    setBusy(true);
    try{
      const rows=await syncPlaylists();
      if(!rows){setMessage(vi?'Chưa đọc được Thư viện. Thử lại sau.':'Library unavailable. Try again.');return;}
      if(!save || selection===undefined){
        if(!rows.some(p=>playlistDoor(p.id)===id))setMessage(vi?'Vẫn chưa tìm thấy playlist cũ.':'Original playlist still unavailable.');
        return;
      }
      const next=repairPin(layout,slot,id,selection,rows);
      if(!next || (selection && pinChoices(rows,vi).get(selection)!==choices.get(selection))){
        select(undefined);
        setMessage(vi?'Thư viện vừa thay đổi. Hãy chọn lại.':'Library changed. Choose again.');
        return;
      }
      if(await saveAppearance({homeLayout:next},undefined,{homeLayout:layout}))close();
      else setMessage(vi?'Chưa lưu được. Ghim cũ vẫn còn.':'Save failed. Original pin kept.');
    }finally{lock.current=false;setBusy(false);}
  };
  const button=(label:string,press:()=>void,selected=false)=>(
    <Tap accessibilityRole="button" accessibilityState={{selected,disabled:busy}} disabled={busy}
      onPress={press} style={{minHeight:46,padding:12,borderRadius:14,justifyContent:'center',
        backgroundColor:selected?palette.accent:UI.surface('#29262e')}}>
      <Text style={{fontWeight:'600',color:selected?palette.onAccent:UI.text}}>{label}</Text>
    </Tap>);
  return <SheetModal visible wrapTitle still={ambient.reduceMotion} title={vi?`Playlist ở ô ${slot+1}`:`Playlist in slot ${slot+1}`}
    closeLabel={vi?'Đóng':'Close'} canGestureClose={()=>!lock.current} onClose={()=>{if(!lock.current)close();}}>
    <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      contentContainerStyle={{padding:18,paddingBottom:insets.bottom+22,gap:10}}>
      {changed || restored ? <Text accessibilityRole="alert" style={{color:UI.text}}>
        {changed?(vi?'Ô ghim đã thay đổi.':'Shortcut changed.'):(vi?'Đã tìm lại playlist cũ. Ghim vẫn ở vị trí ban đầu.':'Original playlist restored in the same slot.')}
      </Text> : <>
        <Text style={{color:UI.text2,fontSize:16}}>{vi?'Không tìm thấy playlist đã ghim. Kiểm tra lại Thư viện hoặc chọn playlist khác.':'Playlist unavailable. Check the library or choose another playlist.'}</Text>
        {!!message && <Text accessibilityRole="alert" style={{color:UI.text}}>{message}</Text>}
        {busy ? <Text accessibilityLiveRegion="polite" style={{color:UI.text}}>{vi?'Đang kiểm tra…':'Checking…'}</Text> :
        selection!==undefined ? <>
          <Text style={{color:UI.text,fontWeight:'600',fontSize:17}}>{selection===null?
            (vi?'Bỏ lối tắt này khỏi Trang chủ?':'Remove this Home shortcut?'):choices.get(selection) || (vi?'Playlist đã thay đổi':'Playlist changed')}</Text>
          {button(selection===null?(vi?'Xác nhận bỏ ghim':'Confirm removal'):(vi?'Thay ghim':'Replace pin'),()=>void request(true),true)}
          {button(vi?'Quay lại':'Back',()=>{select(undefined);setMessage('');})}
        </> : <>
          <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
            {button(vi?'Kiểm tra lại':'Check again',()=>void request(false))}
            {button(vi?'Bỏ ghim':'Unpin',()=>select(null))}
          </View>
          <TextInput accessibilityLabel={vi?'Tìm playlist thay thế':'Find a replacement'} value={query}
            onChangeText={value=>{setQuery(value);setLimit(12);}} autoCorrect={false} clearButtonMode="while-editing"
            placeholder={vi?'Tìm playlist khác':'Search playlists'} placeholderTextColor={UI.text3}
            style={{minHeight:46,fontSize:16,color:UI.text,borderBottomWidth:1,borderColor:UI.fg(0.2)}}/>
          {matches.slice(0,limit).map(([key,title])=><View key={key}>{button(title,()=>{select(key);setMessage('');})}</View>)}
          {!matches.length && <Text style={{color:UI.text2}}>{vi?'Chưa có playlist phù hợp.':'No matching playlists.'}</Text>}
          {matches.length>limit && button(vi?'Xem thêm':'More',()=>setLimit(limit+12))}
        </>}
      </>}
    </ScrollView>
  </SheetModal>;
}
