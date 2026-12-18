import React, {useMemo, useRef, useState} from 'react';
import {FlatList, Keyboard, Platform, Text, TextInput, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useHolySic} from '../../context/HolySicContext';
import {useUi} from '../../theme/ui';
import {sessionDownload} from '../../services/playback/sessionCopy';
import {foldDeviceText} from '../../services/search/deviceSearch';
import type {Saved} from '../../services/playback/savedSessions';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';

type Song = Saved['queue'][number];
const row = {flexDirection:'row', alignItems:'center', gap:10} as const;

// Snapshot order is immutable. Keep original slot keys through every filter,
// including repeated visits to the same track and same-name editions.
export function SessionTracks({saved, chosen, absent, unavailable, direct, disabled, choose}:{
  saved:Saved; chosen:number; absent:(index:number)=>boolean; unavailable:(index:number)=>boolean; direct:(track:Song)=>boolean;
  disabled?:string; choose:(index:number, play:boolean)=>void;
}) {
  const u=useUi();
  const {prefs,palette,downloads}=useHolySic();
  const tr=(vi:string,en:string)=>prefs.language==='vi'?vi:en;
  const [query, setQuery]=useState('');
  const [focused,setFocused]=useState(false);
  const field=useRef<TextInput>(null);
  const list=useRef<FlatList<{track:Song; index:number; text:string}>>(null);
  const indexed=useMemo(()=>saved.queue.map((track,index)=>({
    track, index, text:foldDeviceText([track.title,track.artist,track.album].join(' ')),
  })),[saved.queue]);
  const results=useMemo(()=>{
    const words=foldDeviceText(query).split(' ').filter(Boolean);
    return words.length?indexed.filter(r=>words.every(word=>r.text.includes(word))):indexed;
  },[indexed,query]);
  const search=(text:string)=>{
    setQuery(text);
    list.current?.scrollToOffset({offset:0,animated:false});
  };
  const clear=()=>{search('');field.current?.focus()};
  // RN Web's Modal dismisses on key-up: consume it here when clearing a filter.
  const keys=Platform.OS==='web'?{onKeyUp:(e:React.KeyboardEvent)=>{
    if(e.key==='Escape'&&query){e.preventDefault();e.stopPropagation();clear()}
  }}:{};
  return <>
    {indexed.length>6&&<View {...keys} style={{...row,marginHorizontal:18,marginBottom:6,
      backgroundColor:u.field,borderRadius:13,borderWidth:1,borderColor:focused?palette.accent:u.border,
      paddingLeft:12,gap:7}}>
      <Ionicons name="search" size={18} color={u.text2}/>
      <TextInput ref={field} value={query} onChangeText={search} autoCorrect={false} maxLength={120}
        testID="session-find" accessibilityLabel={tr('Tìm trong phiên','Search this session')}
        placeholder={tr('Bài hát, nghệ sĩ, album','Song, artist, album')} placeholderTextColor={u.text2}
        onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
        style={{flex:1,minWidth:0,color:u.text,minHeight:46,fontSize:16,
          ...(Platform.OS==='web'?{outlineWidth:0}:{})}}
        returnKeyType="search" onSubmitEditing={Keyboard.dismiss}/>
      {!!query&&<Tap onPress={clear} accessibilityRole="button" testID="session-find-clear"
        accessibilityLabel={tr('Xoá từ tìm','Clear search')}
        style={{width:44,height:46,alignItems:'center',justifyContent:'center'}}>
        <Ionicons name="close-circle" size={20} color={u.text2}/>
      </Tap>}
    </View>}
    <FlatList ref={list} data={results} initialNumToRender={9} windowSize={5}
      testID="session-tracks" keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      keyExtractor={({track})=>track._playerRow!.key}
      contentContainerStyle={{paddingHorizontal:18,paddingBottom:16}}
      ListHeaderComponent={<View style={{paddingTop:8,paddingBottom:10,gap:6}}>
        <Text accessibilityLiveRegion="polite" numberOfLines={2}
          style={{fontSize:16,fontWeight:'600',color:u.text}}>
          {saved.name} · {foldDeviceText(query)?results.length+'/':''}{indexed.length}{tr(' bài',' tracks')}
        </Text>
        <Text style={{color:u.text2,fontSize:14,lineHeight:19}}
          accessibilityLabel={disabled??tr('Chạm tên bài để mở tạm dừng, nhấn Phát để nghe từ đầu.',
            'Tap a title to open paused. Use Play to listen from the beginning.')}>
          {disabled??<>{tr('Chạm tên để mở tạm dừng, ','Tap a title to open paused, ')}
            <Ionicons name="play" size={12} color={u.text2}/>{tr(' để nghe từ đầu.',' to listen from the start.')}</>}
        </Text>
      </View>}
      ListEmptyComponent={<Text style={{color:u.text2,fontSize:15,paddingVertical:18}}>
        {tr('Không có bài phù hợp trong phiên này.','No matches in this session.')}
      </Text>}
      renderItem={({item:{track,index}})=>{
        const missing=absent(index), wrongCopy=unavailable(index), copy=sessionDownload(track,downloads);
        const caption=missing?tr('Tìm lại tệp','Locate file'):[track.artist,track.album,wrongCopy?tr('Bản tải không còn','Saved copy missing'):undefined].filter(Boolean).join(' · ');
        const label=[track.title,caption,'#'+(index+1)].filter(Boolean).join(' · ');
        return <View style={[row,{gap:2,minHeight:66,borderColor:u.border,borderBottomWidth:1}]}>
          <Tap testID={'session-row-'+index} accessibilityRole="button" disabled={!!disabled}
            accessibilityLabel={(missing?'':wrongCopy?tr('Chi tiết · ','Details · '):tr('Mở tạm dừng · ','Open paused · '))+label}
            accessibilityState={{selected:chosen===index}} onPress={()=>choose(index,false)}
            style={[row,{flex:1,gap:8,paddingVertical:9}]}>
            <Text style={{color:u.text2,fontSize:12,fontVariant:['tabular-nums'],minWidth:23}}>{index+1}</Text>
            <ArtworkImage source={{uri:copy?.artworkLocalUri}} trackId={copy?track.id:undefined} accessible={false}
              fallbackSeed={track.id} style={{width:44,height:44,borderRadius:7}}/>
            <View style={{flex:1,minWidth:0,gap:3}}>
              <Text numberOfLines={2} style={{color:u.text,fontSize:16,fontWeight:'600'}}>{track.title}</Text>
              {!!caption&&<Text numberOfLines={2} style={{color:u.text2,fontSize:14}}>{caption}</Text>}
              {chosen===index&&<Text style={{color:u.text2,fontSize:13}}>
                {index===saved.index?tr('Mốc đã cất','Saved position'):tr('Đã chọn','Selected')}
              </Text>}
            </View>
          </Tap>
          {!missing&&direct(track)&&<Tap testID={'session-listen-'+index} accessibilityRole="button"
            disabled={!!disabled} accessibilityLabel={tr('Phát · ','Play · ')+label}
            onPress={()=>choose(index,true)} style={{alignItems:'center',justifyContent:'center',width:44,minHeight:48}}>
            <Ionicons name="play" size={19} color={u.text}/>
          </Tap>}
        </View>;
      }}/>
  </>;
}
