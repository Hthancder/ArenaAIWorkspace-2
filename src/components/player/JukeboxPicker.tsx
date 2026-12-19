import React,{useMemo,useState} from 'react';
import {FlatList,StyleSheet,Text,TextInput,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import type {Track} from '../../types/music';
import {matchingDownload} from '../../services/download/downloadRecord';
import {downloadPlaybackTrack} from '../../services/download/downloadGroups';
import {isLocalTrack} from '../../services/local/localLibrary';
import {recordingTagsConflict} from '../../services/playback/recordingIdentity';
import {useHolySic} from '../../context/HolySicContext';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';

const compare=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d');
const same=(a:Track,b:Track)=>a.id===b.id&&!recordingTagsConflict(a,b);

type Item={key:string; title:string; detail:string; track?:Track; album?:string};
type Source='queue'|'playlists'|'downloads';
export type JukeboxBrowse={kind:Source;collection?:string};
export function JukeboxPicker({slot,other,close,pick,initial,remember}:{
  slot:0|1;other?:Track;close:()=>void;pick:(t:Track)=>void;
  initial:JukeboxBrowse;remember:(next:JukeboxBrowse)=>void;
}){
  const {prefs,queue,playlists,downloads,isBlocked,darkPalette}=useHolySic();
  const vi=prefs.language==='vi';
  const t=(a:string,b:string)=>vi?a:b;
  const accent=darkPalette.accent;
  const [browse,setBrowse]=useState(initial);
  const {kind,collection}=browse;
  const [text,setText]=useState('');
  const locate=(next:JukeboxBrowse)=>{
    setBrowse(next);remember(next);setText('');
  };
  const playlist=playlists.find(p=>p.id===collection);
  const atList=kind==='playlists'&&!playlist;
  const device=useMemo(()=>kind==='downloads'?Object.values(downloads)
    .sort((a,b)=>b.downloadedAt-a.downloadedAt)
    .map(downloadPlaybackTrack).filter((track):track is Track=>!!track):[],[downloads,kind]);
  const items=useMemo<Item[]>(()=>atList?playlists
    .filter(p=>p.tracks.length>0)
    .map(p=>({key:p.id,title:p.name,detail:p.tracks.length+(vi?' bài':' tracks'),album:p.id})):
    (kind==='queue'?queue:kind==='downloads'?device:playlist?.tracks??[]).map((track,i)=>({
      key:track.id+':'+i,title:track.title,
      detail:[track.artist,track.album,track.releaseYear].filter(Boolean).join(' · '),
      track,
    })),[atList,kind,playlist,playlists,queue,device,vi]);
  const matching=useMemo(()=>{
    const words=compare(text).trim().split(/\s+/).filter(Boolean);
    return words.length?items.filter(row=>words.every(w=>compare(row.title+' '+row.detail).includes(w))):items;
  },[items,text]);
  return <View style={s.root} testID="jb-picker">
    <View style={s.header}>
      <Tap onPress={close} accessibilityLabel={t('Quay lại cặp nhạc','Back to the pair')} accessibilityRole="button" style={s.icon}>
        <Ionicons name="chevron-back" size={23} color="#fff"/>
      </Tap>
      <View style={s.meta}>
        <Text style={s.title} accessibilityRole="header">{slot===0?t('Chọn bài mở đầu','Choose the first song'):t('Chọn bài nối vào','Choose the next song')}</Text>
        <Text style={s.dim}>{t('Chỉ phân tích tệp đã tải hoặc trên máy.','Only downloaded and on-device audio is analyzed.')}</Text>
      </View>
    </View>
    <View style={s.tabs} accessibilityRole="radiogroup" accessibilityLabel={t('Nguồn chọn bài','Song source')}>
      {(['queue','playlists','downloads'] as const).map(key=>{
        const label=key==='queue'?t('Hàng chờ','Queue'):key==='downloads'?t('Đã tải','Downloads'):'Playlist';
        const checked=kind===key;
        return <Tap key={key} testID={'jb-source-'+key} accessibilityRole="radio" accessibilityLabel={label}
          accessibilityState={{checked}} onPress={()=>locate({kind:key})}
          style={[s.tab,checked&&{borderColor:accent,backgroundColor:accent+'1c'}]}>
          <Text style={[s.tabText,checked&&{color:accent}]}>{label}</Text>
        </Tap>
      })}
    </View>
    {!!playlist&&kind==='playlists'&&<Tap testID="jb-source-back" onPress={()=>locate({kind:'playlists'})}
      accessibilityRole="button" accessibilityLabel={t('Chọn playlist khác','Choose another playlist')} style={s.crumb}>
      <Ionicons name="chevron-back" color={accent} size={17}/>
      <Text numberOfLines={1} style={[s.tabText,{color:accent}]}>{playlist.name}</Text>
    </Tap>}
    <TextInput value={text} onChangeText={setText} style={s.input}
      placeholder={atList?t('Tìm playlist','Find a playlist'):t('Tìm bài hoặc tên nghệ sĩ','Find a track or artist')}
      placeholderTextColor="#ffffff8a" autoCorrect={false}
      accessibilityLabel={atList?t('Tìm playlist','Find a playlist'):t('Tìm bài để nối','Find a track to join')}/>
    <FlatList data={matching} keyExtractor={row=>row.key} keyboardShouldPersistTaps="handled"
      testID="jb-pair-sources" ListEmptyComponent={<Text style={s.empty}>{t('Không thấy mục phù hợp.','No matching items.')}</Text>}
      renderItem={({item,index})=>{
        const track=item.track;
        const unavailable=track&&(track.isLive||isBlocked(track)||!matchingDownload(track,downloads)&&!isLocalTrack(track));
        const duplicate=!!track&&!!other&&same(track,other);
        const label=duplicate?t('Đã chọn cho đầu còn lại','Already on the other side'):
          unavailable?t('Chưa có bản dùng được trên máy','No playable local copy'):undefined;
        return <Tap testID={'jb-source-row-'+index} accessibilityRole="button"
          accessibilityLabel={[item.title,item.detail,label].filter(Boolean).join(' · ')}
          accessibilityState={{disabled:!!label}} disabled={!!label}
          onPress={()=>track?pick(track):locate({kind:'playlists',collection:item.album})} style={s.row}>
          {track?<ArtworkImage trackId={track.id} recording={track} source={{uri:track.artworkUrl}}
            fallbackSeed={track.title} style={s.art} accessible={false}/>:
            <View style={[s.art,s.icon]}><Ionicons name="albums-outline" size={21} color={accent}/></View>}
          <View style={s.meta}>
            <Text numberOfLines={2} style={[s.song,!!label&&{color:'#ffffffad'}]}>{item.title}</Text>
            <Text numberOfLines={2} style={s.dim}>{[item.detail,label].filter(Boolean).join(' · ')}</Text>
          </View>
          {!label&&<Ionicons name={track?'add-circle-outline':'chevron-forward'} color={accent} size={21}/>}
        </Tap>
      }}/>
  </View>
}
const s=StyleSheet.create({
  root:{flex:1,width:'100%',maxWidth:850,alignSelf:'center'},
  header:{flexDirection:'row',alignItems:'center',gap:7,marginBottom:7},
  icon:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  title:{color:'#fff',fontSize:18,fontWeight:'800'},
  tabs:{flexDirection:'row',gap:6,marginBottom:6},
  tab:{flex:1,borderRadius:12,borderWidth:1,borderColor:'#ffffff25',minHeight:44,alignItems:'center',justifyContent:'center'},
  tabText:{color:'#fff',fontSize:13,fontWeight:'700'},
  crumb:{flexDirection:'row',alignItems:'center',gap:4,minHeight:44},
  input:{color:'#fff',borderWidth:1,borderColor:'#ffffff30',backgroundColor:'#ffffff0a',borderRadius:12,minHeight:44,paddingHorizontal:12,marginBottom:4},
  row:{flexDirection:'row',alignItems:'center',gap:9,minHeight:52,paddingVertical:5,paddingHorizontal:3,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#ffffff25'},
  art:{width:44,height:44,borderRadius:8,backgroundColor:'#ffffff15'},meta:{flex:1,minWidth:0},
  song:{color:'#fff',fontSize:14,fontWeight:'700'},dim:{color:'#ffffffbc',fontSize:12},
  empty:{paddingVertical:15,color:'#ffffffbc'},
});
