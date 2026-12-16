import {Ionicons} from '@expo/vector-icons';
import React,{useLayoutEffect,useRef,useState} from 'react';
import {ScrollView,Text,View} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {DEFAULT_HOME,DOORS,normalizeHome,pinDoor,type DoorId} from '../../services/home/homeLayout';
import {pinChoices,playlistDoor,isPlaylistDoor} from '../../services/home/playlistPins';
import {StorageService} from '../../services/storage/storageService';
import {T,themedSheet} from '../../theme/ui';
import type {Playlist} from '../../types/music';
import {PlaylistJacket} from '../library/PlaylistJacket';
import {SheetModal} from '../ui/SheetModal';
import {Tap} from '../ui/Tap';

export function homeOption(pl:Playlist,vi:boolean,doors:readonly DoorId[]=[]){
  const id=playlistDoor(pl.id);
  if(!isPlaylistDoor(id))return [];
  const pinned=doors.includes(id);
  return [{id:'home',icon:'house',section:1,title:pinned?
    vi?'Bỏ khỏi Trang chủ':'Remove from Home':
    vi?'Ghim ra Trang chủ':'Pin to Home'}];
}

// Pinning to Home is separate from moving a playlist to the top of Library.
// Re-check the occupant before replacing a slot, never evict the last by default.
export function PlaylistHomeSheet({pl,close}:{pl:Playlist;close:()=>void}){
  const {prefs,playlists,palette,downloads,syncPlaylists,saveAppearance,showToast,ambient}=useHolySic();
  const vi=prefs.language==='vi';
  const say=(v:string,e:string)=>vi?v:e;
  const [start]=useState(()=>prefs.homeLayout||DEFAULT_HOME);
  const [original]=useState(()=>pl);
  const pin=playlistDoor(pl.id);
  const removing=start.doors.includes(pin),full=!removing&&start.doors.length>=4;
  const [replace,choose]=useState<DoorId>();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const locked=useRef(false),alive=useRef(true);
  useLayoutEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const [names]=useState(()=>pinChoices(playlists,vi));
  const label=(d:DoorId)=>{
    const def=DOORS.find(row=>row.id===d);
    return def?(vi?def.vi:def.en):isPlaylistDoor(d)?names.get(d)||say('Thiếu playlist','Missing playlist'):
      start.sourceLabels?.[d]?.name||say('Thư mục','Folder');
  };
  const canSave=!busy&&(!full||!!replace);
  const save=async()=>{
    if(locked.current||!canSave)return;
    locked.current=true;setBusy(true);setError('');
    const failed=say('Chưa lưu được. Thử lại nhé.','Couldn’t save. Try again.');
    try{
      const [rows,stored]=await Promise.all([syncPlaylists(),StorageService.readSetupPrefs()]);
      if(!alive.current)return;
      if(!rows||!stored){setError(failed);return;}
      const actual=pinChoices(rows,vi);
      const stale=JSON.stringify(normalizeHome(stored.homeLayout))!==JSON.stringify(normalizeHome(start))
        || !rows.some(row=>row.id===original.id&&row.createdAt===original.createdAt&&row.name===original.name)
        || !actual.has(pin)||actual.get(pin)!==names.get(pin)
        || replace&&isPlaylistDoor(replace)&&actual.get(replace)!==names.get(replace);
      if(stale){
        setError(say('Trang chủ hoặc playlist đã đổi. Đóng rồi chọn lại.','Home or playlist changed. Close and choose again.'));
        return;
      }
      const next=pinDoor(start,pin,replace).layout;
      if(next===start||!await saveAppearance({homeLayout:normalizeHome(next)},undefined,{homeLayout:start})){setError(failed);return;}
      if(alive.current){
        close();
        showToast(removing?say('Đã bỏ lối tắt trên Trang chủ','Removed from Home'):say('Đã ghim ra Trang chủ','Pinned to Home'));
      }
    }catch{setError(failed);}finally{locked.current=false;setBusy(false);}
  };
  const action=removing?say('Bỏ lối tắt','Remove shortcut'):replace?
    say('Thay ô ','Replace slot ')+(start.doors.indexOf(replace)+1):say('Ghim ra Trang chủ','Pin to Home');
  return <SheetModal visible wrapTitle title={say('Lối tắt Trang chủ','Home shortcuts')} still={ambient.reduceMotion}
    closeLabel={say('Đóng','Close')} onClose={()=>{if(!locked.current)close();}} canGestureClose={()=>!locked.current}>
    <ScrollView testID="home-shortcuts" contentContainerStyle={{gap:13,padding:20,paddingBottom:48}}>
      <View style={s.row}>
        <PlaylistJacket pl={pl} downloads={downloads} style={{width:70,height:70,borderRadius:15}}/>
        <Text style={[s.text,{fontWeight:'700',fontSize:19}]}>{names.get(pin)||pl.name}</Text>
      </View>
      <Text style={s.note}>{removing?say('Playlist vẫn còn trong Thư viện.','The playlist stays in your Library.'):
        full?say('Chọn một ô để thay. Mục cũ vẫn còn trong ứng dụng.','Choose a slot to replace. The old item stays in the app.'):
        say('Chạm bìa trên Trang chủ để mở playlist.','Tap the cover on Home to open this playlist.')}</Text>
      {full&&start.doors.map((d,i)=><Tap key={d} testID={'home-slot-'+i} accessibilityRole="radio"
        aria-checked={replace===d} accessibilityState={{checked:replace===d,disabled:busy}} disabled={busy}
        style={[s.row,s.option]} onPress={()=>{choose(d);setError('');}}>
        <Text style={s.note}>{i+1}</Text>
        <Text style={s.text}>{label(d)}</Text>
        <Ionicons size={22} color={replace===d?T.gold:T.text3} name={replace===d?'checkmark-circle':'ellipse-outline'}/>
      </Tap>)}
      {!!error&&<Text accessibilityRole="alert" style={s.note}>{error}</Text>}
      <Tap testID="save-home-slot" disabled={!canSave} accessibilityRole="button"
        accessibilityState={{disabled:!canSave,busy}} style={[s.apply,{backgroundColor:palette.accent,opacity:canSave?1:.55}]}
        onPress={()=>void save()}><Text style={{color:palette.onAccent,fontWeight:'700',fontSize:16}}>{busy?say('Đang lưu…','Saving…'):action}</Text></Tap>
    </ScrollView>
  </SheetModal>;
}
const s=themedSheet(()=>({
  row:{flexDirection:'row',alignItems:'center',gap:14},
  option:{minHeight:48,paddingVertical:8,borderBottomColor:T.fg(.09),borderBottomWidth:1},
  text:{fontSize:16,flex:1,color:T.text},note:{fontSize:15,lineHeight:22,color:T.text2},
  apply:{padding:14,borderRadius:24,alignItems:'center',marginTop:8},
}));
