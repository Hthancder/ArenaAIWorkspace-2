import React,{useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {FlatList,Platform,StyleSheet,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import type {Playlist,Track} from '../../types/music';
import {AudioIntegrity} from '../../services/download/audioIntegrity';
import {canDownloadPairRecording} from '../../services/download/pairDownload';
import {matchingDownload} from '../../services/download/downloadRecord';
import {downloadPlaybackTrack} from '../../services/download/downloadGroups';
import {isLocalTrack,LocalLibrary} from '../../services/local/localLibrary';
import {editionKey,samePlaybackRecording} from '../../services/playback/recordingIdentity';
import {useHolySic,type SearchFilter} from '../../context/HolySicContext';
import {searchSourceAccess} from '../../services/discovery/searchBroker';
import {deviceQueryMode} from '../../services/search/deviceSearch';
import {useDownloadRequest} from '../download/DownloadOptionsSheet';
import {browseCatalogueTracks,searchEditionLabels} from '../../services/search/deviceSearch';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';
import {PlaylistJacket} from '../library/PlaylistJacket';
import {playlistTitleQualifiers} from '../../services/library/playlistNames';
import {foldDeviceText} from '../../services/search/deviceSearch';

const compare=foldDeviceText;
const same=samePlaybackRecording;

type Item={key:string; title:string; detail:string; track?:Track; playlist?:Playlist; legacy?:boolean};
type Source='queue'|'playlists'|'downloads'|'catalog';
const scopes=['queue','playlists','downloads','catalog'] as const;
const sourceName:Partial<Record<Track['source'],string>>={
  itunes:'Apple',jiosaavn:'JioSaavn',monochrome:'TIDAL',innertube:'YouTube',invidious:'YouTube',
  zing:'Zing MP3',audius:'Audius',bandcamp:'Bandcamp',deezer:'Deezer',soundcloud:'SoundCloud',
};
const catalogueLanes:SearchFilter[]=['audius','deezer','soundcloud','bandcamp'];
export type JukeboxBrowse={kind:Source;collection?:string};
type Catalogue={query:string;tracks:Track[];failed:boolean;partial:boolean};
export type PairBrowseDraft={
  browse:JukeboxBrowse;
  tracksQuery:string;
  playlistsQuery:string;
  catalogueQuery:string;
  catalogue?:Catalogue;
  catalogueStopped?:boolean;
};
export const freshPairBrowse=():PairBrowseDraft=>({
  browse:{kind:'queue'},tracksQuery:'',playlistsQuery:'',catalogueQuery:'',
});
export function JukeboxPicker({slot,other,close,pick,initial,remember,back}:{
  slot:0|1;other?:Track;close:()=>void;pick:(t:Track)=>void;
  initial:PairBrowseDraft;remember:(next:PairBrowseDraft)=>void;back?:React.RefObject<(()=>boolean)|null>;
}){
  const {prefs,queue,playlists,downloads,downloadingIds,isBlocked,darkPalette,searchTracks,isOnline}=useHolySic();
  const requestDownload=useDownloadRequest();
  const vi=prefs.language==='vi';
  const t=(a:string,b:string)=>vi?a:b;
  const accent=darkPalette.accent;
  const {height,fontScale}=useWindowDimensions();
  const [room,setRoom]=useState(0);
  const split=height<430&&room>=475&&fontScale<=1.25;
  const [browse,setBrowse]=useState(initial.browse);
  const {kind,collection}=browse;
  const playlist=playlists.find(p=>p.id===collection);
  const atList=kind==='playlists'&&!playlist;
  const field=useRef<TextInput>(null);
  const rowRefs=useRef(new Map<string,View>());
  const restoreRow=(key:string)=>()=>{
    const node=rowRefs.current.get(key);
    if(node)node.focus();
    else field.current?.focus();
  };
  const sourceRefs=useRef<Partial<Record<Source,View>>>({});
  const [tracksQuery,setTracksQuery]=useState(initial.tracksQuery);
  const [playlistsQuery,setPlaylistsQuery]=useState(initial.playlistsQuery);
  const [catalogueQuery,setCatalogueQuery]=useState(initial.catalogueQuery);
  const text=kind==='catalog'?catalogueQuery:atList?playlistsQuery:tracksQuery;
  const setText=kind==='catalog'?setCatalogueQuery:atList?setPlaylistsQuery:setTracksQuery;
  const [online,setOnline]=useState(initial.catalogue);
  const [interrupted,setInterrupted]=useState(!!initial.catalogueStopped);
  const [pending,setPending]=useState(false);
  const request=useRef<AbortController|undefined>(undefined);
  const inFlight=useRef('');
  const access=useMemo(()=>searchSourceAccess(prefs.enabledModules,Platform.OS),[prefs.enabledModules]);
  const playerState=useRef({isOnline,kind,modules:prefs.enabledModules});
  playerState.current={isOnline,kind,modules:prefs.enabledModules};
  const cancel=(stopped:boolean)=>{
    if(!request.current)return;
    request.current.abort();
    request.current=undefined;
    setPending(false);
    if(stopped)setInterrupted(true);
  };
  const locate=(next:JukeboxBrowse)=>{
    if(kind==='catalog'&&next.kind!=='catalog')cancel(true);
    setBrowse(next);
  };
  // Session-only, no persistence or network on remount. Keep the listener's
  // search and results when choosing another input of the same draft.
  useLayoutEffect(()=>{
    remember({browse,tracksQuery,playlistsQuery,catalogueQuery,catalogue:online,catalogueStopped:interrupted||pending});
  },[browse,tracksQuery,playlistsQuery,catalogueQuery,online,interrupted,pending,remember]);
  useEffect(()=>{if(!isOnline)cancel(true);},[isOnline]);
  useLayoutEffect(()=>{cancel(true);},[prefs.enabledModules]);
  useEffect(()=>()=>{request.current?.abort();},[]);
  // Native may be delayed on publishing a network snapshot; web can close
  // the public query immediately on the browser's offline signal.
  useEffect(()=>{
    if(Platform.OS!=='web')return;
    const offline=()=>cancel(true);
    window.addEventListener('offline',offline);
    return ()=>window.removeEventListener('offline',offline);
  },[]);
  const find=()=>{
    const query=catalogueQuery.trim();
    if(kind!=='catalog'||!isOnline||query.length<2||query.length>160||
      deviceQueryMode(query,/(?:https?:\/\/|www\.)/i.test(query))!=='normal')return;
    // Network calls are owned solely by a new Search press. A reconnect,
    // changing search permissions, or leaving/returning never resubmits.
    if(request.current&&inFlight.current===query)return;
    cancel(false);
    inFlight.current=query;
    const ctl=new AbortController();
    request.current=ctl;
    setPending(true);
    setInterrupted(false);
    const modules=prefs.enabledModules;
    const extras=catalogueLanes.filter(key=>key!=='all'&&key!=='video'&&key!=='radio'&&key in access&&access[key as keyof typeof access]);
    void Promise.all(['all' as const,...extras].map(source=>searchTracks(
      query,source,ctl.signal,true).catch(()=>null))).then(reports=>{
      if(ctl.signal.aborted||request.current!==ctl)return;
      request.current=undefined;
      setPending(false);
      if(!playerState.current.isOnline||playerState.current.kind!=='catalog'||playerState.current.modules!==modules){
        setInterrupted(true);
        return;
      }
      const good=reports.filter(x=>x?.status==='ok'||x?.status==='partial');
      const tracks=browseCatalogueTracks(reports.flatMap(x=>x?.tracks??[]).filter(t=>!t.isLive&&!t.id.startsWith('ytv-')),false);
      if(good.length||!online)setOnline({query,tracks,failed:!good.length,
        partial:reports.some(x=>x?.status==='unavailable'||x?.status==='partial'||!x)});
      else setInterrupted(true);
    });
  };
  const hasFiles=kind==='downloads';
  const browsingFiles=hasFiles&&collection==='@device';
  const nestedList=kind==='playlists'?playlist:undefined;
  const deviceOpener=useRef<View>(null);
  const previousFocus=useRef<string|undefined>(undefined);
  const leaveSource=()=>{
    if(nestedList){previousFocus.current=nestedList.id;locate({kind:'playlists'});return true;}
    if(browsingFiles){previousFocus.current='@device';locate({kind:'downloads'});return true;}
    return false;
  };
  useLayoutEffect(()=>{
    if(!back)return;
    back.current=leaveSource;
    return ()=>{if(back.current===leaveSource)back.current=null;};
  });
  useLayoutEffect(()=>{
    if(Platform.OS!=='web'||nestedList||browsingFiles||!previousFocus.current)return;
    const key=previousFocus.current;previousFocus.current=undefined;
    const frame=requestAnimationFrame(()=>{
      if(key==='@device')deviceOpener.current?.focus();
      else restoreRow(key)();
    });
    return ()=>cancelAnimationFrame(frame);
  },[nestedList,browsingFiles]);
  // Reuse the local-file index already used by Library/Search. Import titles
  // and paths must never become a public catalogue query on their own.
  const files=useSyncExternalStore(LocalLibrary.subscribe,()=>LocalLibrary.getState().files,()=>LocalLibrary.getState().files);
  const imported=useMemo(()=>hasFiles?files.filter(file=>file.size>0).map(file=>file.track):[],[hasFiles,files]);
  const damaged=useSyncExternalStore(AudioIntegrity.subscribe,AudioIntegrity.entries,AudioIntegrity.entries);
  const damagedIds=useMemo(()=>new Set(damaged.map(row=>row.track.id)),[damaged]);
  const device=useMemo(()=>kind==='downloads'?[...Object.values(downloads),
    ...damaged.filter(row=>!downloads[row.track.id])]
    .sort((a,b)=>b.downloadedAt-a.downloadedAt).map(row=>{
      const integrityFailed=damaged.includes(row);
      const copy=integrityFailed?undefined:downloadPlaybackTrack(row);
      return {track:copy??row.track,legacy:!copy,folder:row.folder};
    }):[],[downloads,kind,damaged]);
  const permitted=useMemo(()=>(online?.tracks??[]).filter(track=>
    track.source==='invidious'?access.innertube:
      track.source in access ? access[track.source as keyof typeof access] : false),[online,access]);
  const items=useMemo<Item[]>(()=>{
    if(atList)return playlists.filter(p=>p.tracks.length>0)
      .map(p=>({key:p.id,title:p.name,detail:p.tracks.length+(vi?' bài':p.tracks.length===1?' track':' tracks'),playlist:p}));
    const rows=browsingFiles?imported.map(track=>({track,legacy:false,folder:undefined})):
      kind==='downloads'?device:
      (kind==='queue'?queue:kind==='catalog'?permitted:playlist?.tracks??[]).map(track=>({track,legacy:false,folder:undefined}));
    const editions=searchEditionLabels(rows.map(r=>r.track));
    return rows.map(({track,legacy,folder},i)=>({
      key:editionKey(track)+':'+i,title:track.title,legacy,
      detail:[track.artist,editions.get(track.id)||track.album,track.releaseYear,folder,kind!=='downloads'?sourceName[track.source]:undefined].filter(Boolean).join(' · '),track,
    }));
  },[atList,kind,playlist,playlists,queue,device,permitted,vi,browsingFiles,imported]);
  const names=useMemo(()=>atList?playlistTitleQualifiers(playlists):undefined,[atList,playlists]);
  const lookup=useMemo(()=>items.map(item=>compare(item.title+' '+item.detail)),[items]);
  const matching=useMemo(()=>{
    if(kind==='catalog')return items;
    const words=compare(text).split(/\s+/).filter(Boolean);
    return words.length?items.filter((_,i)=>words.every(w=>lookup[i].includes(w))):items;
  },[items,lookup,text,kind]);
  const hint=t('Ghép từ bản đầy đủ trên máy. Có thể tìm bài để tải trước.','Use full local recordings for a blend. Search for a track to download first.');
  return <View style={s.root} testID="jb-picker" onLayout={e=>setRoom(e.nativeEvent.layout.width)}>
    <View style={s.header}>
      <Tap onPress={()=>{if(!leaveSource())close();}}
        testID={nestedList?'jb-source-back':browsingFiles?'jb-device-library':'jb-back-to-pair'}
        accessibilityLabel={nestedList?t('Chọn playlist khác','Choose another playlist'):
          browsingFiles?t('Về Đã tải','Back to Downloads'):t('Quay lại cặp nhạc','Back to the pair')}
        accessibilityRole="button" style={s.icon}>
        <Ionicons name="chevron-back" size={23} color="#fff"/>
      </Tap>
      <View style={s.meta}>
        <Text style={s.title} accessibilityRole="header" accessibilityHint={split?hint:undefined}>
          {slot===0?t('Chọn bài mở đầu','Choose the first song'):t('Chọn bài nối vào','Choose the next song')}
        </Text>
        {nestedList&&<Text testID="jb-current-playlist" style={s.dim} numberOfLines={2}>{nestedList.name}</Text>}
        {browsingFiles&&<Text style={s.dim}>{t('Tệp trên máy','On-device files')}</Text>}
        {!split&&!nestedList&&!browsingFiles&&<Text style={s.dim}>{hint}</Text>}
      </View>
    </View>
    <View style={[s.findTools,split&&s.sideBySide]} testID={split?'jb-picker-compact-tools':'jb-picker-tools'}>
      <View style={[s.tabs,split&&s.tabColumn]} accessibilityRole="tablist" accessibilityLabel={t('Nguồn chọn bài','Song source')}>
        {scopes.map((key,i)=>{
          const label=key==='queue'?t('Hàng chờ','Queue'):key==='downloads'?t('Đã tải','Downloads'):key==='catalog'?t('Tìm thêm','Find more'):'Playlist';
          const checked=kind===key;
          return <Tap key={key} testID={'jb-source-'+key} accessibilityRole="tab" accessibilityLabel={label}
            accessibilityState={{selected:checked}} aria-selected={checked}
            onPress={()=>{if(!checked)locate({kind:key});}} feedback="opacity"
            ref={el=>{if(el)sourceRefs.current[key]=el;else delete sourceRefs.current[key];}}
            {...(Platform.OS==='web'?{focusable:checked,onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>{
              const direction=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
              if(!direction&&e.key!=='Home'&&e.key!=='End')return;
              e.preventDefault();
              const next=e.key==='Home'?scopes[0]:e.key==='End'?scopes[scopes.length-1]:scopes[(i+direction+scopes.length)%scopes.length];
              if(next!==kind)locate({kind:next});
              requestAnimationFrame(()=>sourceRefs.current[next]?.focus());
            }}:{})}
            style={[s.tab,checked&&{borderBottomColor:accent}]}>
            <Text style={[s.tabText,checked&&{color:accent}]}>{label}</Text>
          </Tap>
        })}
      </View>
      <View style={[s.fieldShell,split&&s.fieldColumn]}>
        <View pointerEvents="none" style={s.lens}><Ionicons name="search" size={17} color="#FFFFFFAC"/></View>
        <TextInput ref={field} value={text} onChangeText={setText} style={s.input} onSubmitEditing={kind==='catalog'?find:undefined}
          placeholder={kind==='catalog'?t('Tìm trên nguồn nhạc','Search music sources'):
            atList?t('Tìm playlist','Find a playlist'):t('Tìm bài hoặc tên nghệ sĩ','Find a track or artist')}
          placeholderTextColor="#ffffff9f" autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          accessibilityLabel={atList?t('Tìm playlist','Find a playlist'):t('Tìm bài để nối','Find a track to join')}/>
        {kind==='catalog'&&<Tap testID="jb-catalog-search" accessibilityRole="button"
          accessibilityLabel={t('Tìm trên nguồn nhạc','Search music catalogues')}
          onPress={find} disabled={!isOnline||text.trim().length<2||text.length>160} style={s.icon}>
          <Ionicons name="arrow-forward" size={20} color={accent}/>
        </Tap>}
        {!!text&&kind!=='catalog'&&<Tap onPress={()=>{setText('');field.current?.focus();}} testID="jb-query-clear" style={s.icon}
          feedback="opacity" accessibilityRole="button" accessibilityLabel={t('Xoá từ tìm','Clear search')}>
          <Ionicons name="close-circle" size={18} color="#FFFFFFBC"/>
        </Tap>}
      </View>
    </View>
    {hasFiles&&!browsingFiles&&imported.length>0&&<Tap ref={deviceOpener} testID="jb-device-library" accessibilityRole="button"
      accessibilityLabel={t('Mở tệp trên máy','Browse files on this device')}
      onPress={()=>locate({kind:'downloads',collection:'@device'})} style={s.crumb}>
      <Ionicons accessible={false} name="folder-open-outline" color={accent} size={18}/>
      <Text numberOfLines={2} style={[s.tabText,{color:accent}]}>
        {t('Tệp trên máy','On-device files')+' · '+imported.length}
      </Text>
    </Tap>}
    {kind==='catalog'&&<Text accessibilityLiveRegion="polite" testID="jb-catalog-state" style={s.findState}>
      {!isOnline?t('Ngoại tuyến · Chọn bài từ Đã tải.','Offline · Choose from Downloads.'):
        pending?t('Đang tìm…','Searching…'):interrupted?
        t('Đã dừng tìm. Bấm tìm để thử lại.','Search stopped. Press Search to retry.'):online?.failed?t('Chưa kết nối được nguồn nhạc. Thử tìm lại.','Sources could not be reached. Retry search.'):
        online?t('Kết quả cho ','Results for ')+online.query+(online.partial?t(' · Một số nguồn không phản hồi',' · Some sources did not respond'):''):
        t('Nhập tên bài hoặc nghệ sĩ rồi bấm tìm.','Enter a song or artist, then search.')}
    </Text>}
    <FlatList data={matching} keyExtractor={row=>row.key} keyboardShouldPersistTaps="handled"
      testID="jb-pair-sources" style={{flex:1,minHeight:0}}
      ListEmptyComponent={kind==='catalog'&&(!online||pending||online.failed||!isOnline)?null:
        <Text style={s.empty}>{t('Không thấy mục phù hợp.','No matching items.')}</Text>}
      renderItem={({item,index})=>{
        const track=item.track,blocked=!!track&&(track.isLive||isBlocked(track));
        const copy=track&&matchingDownload(track,downloads);
        const onDevice=copy&&downloadPlaybackTrack(copy);
        const local=!!track&&(isLocalTrack(track)||!!onDevice);
        const duplicate=!!track&&!!other&&same(track,other);
        const transferring=!!track&&!!downloadingIds[track.id]&&!local;
        const downloadExact=!!track&&canDownloadPairRecording(track,access);
        const needsRepair=!!track&&damagedIds.has(track.id)&&!local;
        const available=!needsRepair&&downloadExact&&!(kind==='catalog'&&pending)&&isOnline&&!blocked&&!item.legacy&&!local&&!transferring&&!copy;
        const label=duplicate?t('Đã chọn cho đầu còn lại','Already on the other side'):
          blocked?t('Bài này không dùng để nối','Cannot use this track for a blend'):
          transferring?t('Đang tải bản này','This recording is downloading'):
          item.legacy||needsRepair||copy&&!local?t('Chưa xác minh tệp · Kiểm tra trong Đã tải','Unverified file · Check Downloads'):
          available?t('Tải bản đầy đủ để thử nối','Download the full recording to try it'):
          downloadExact&&!local&&!isOnline?t('Chờ có mạng để tải bản này','Connect to download this recording'):
          track&&!local?(kind==='catalog'?t('Nguồn này chưa có bản đầy đủ đã xác minh','This source has no verified full recording'):
            t('Chưa có bản dùng được trên máy','No playable local copy')):undefined;
        const disabled=!!label&&(!available||duplicate) || kind==='catalog'&&pending&&!local;
        const deviceMark=kind!=='downloads'&&onDevice?t('Đã tải · Dùng bản trên máy','Downloaded · Use local copy'):undefined;
        const secondary=label??deviceMark;
        const qualifier=item.playlist&&names?.get(item.playlist.id);
        return <Tap testID={'jb-source-row-'+index} accessibilityRole="button"
          ref={node=>{if(node)rowRefs.current.set(item.key,node);else rowRefs.current.delete(item.key);}}
          accessibilityLabel={[item.title,item.detail,secondary].filter(Boolean).join(' · ')}
          accessibilityState={{disabled}} disabled={disabled}
          onPress={()=>track?(available?requestDownload([track],{confirm:true,forPair:true,returnFocus:restoreRow(item.key)}):pick(onDevice??track)):locate({kind:'playlists',collection:item.playlist?.id})} style={s.row}>
          {track?<ArtworkImage trackId={track.id} recording={track} source={{uri:track.artworkUrl}}
            fallbackSeed={track.title} style={s.art} accessible={false}/>:
            item.playlist?<PlaylistJacket pl={item.playlist} downloads={downloads} style={s.art}/>:
            <View style={[s.art,s.icon]}><Ionicons name="albums-outline" size={21} color={accent}/></View>}
          <View style={s.meta}>
            <Text numberOfLines={qualifier?1:2} style={[s.song,!!label&&{color:'#ffffffad'}]}>
              {qualifier?.prefix??item.title}
            </Text>
            {!!item.detail&&<Text numberOfLines={2} style={s.dim}>
              {qualifier&&<Text style={s.qualifier}>{qualifier.tail+' · '}</Text>}{item.detail}
            </Text>}
            {!!secondary&&<Text numberOfLines={2} style={[s.reason,(available||deviceMark)&&{color:accent}]}>{secondary}</Text>}
          </View>
          {!disabled&&<Ionicons name={available?'arrow-down-circle-outline':track?'add-circle-outline':'chevron-forward'} color={accent} size={21}/>}
        </Tap>
      }}/>
  </View>
}
const s=StyleSheet.create({
  root:{flex:1,width:'100%',maxWidth:850,alignSelf:'center'},
  header:{flexDirection:'row',alignItems:'center',gap:7,marginBottom:7},
  icon:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  title:{color:'#fff',fontSize:18,fontWeight:'800'},
  qualifier:{fontWeight:'700',color:'#fff'},
  findTools:{gap:4,marginBottom:3},
  sideBySide:{flexDirection:'row',alignItems:'center',gap:9},
  tabs:{flexDirection:'row',gap:4,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#ffffff30'},
  tabColumn:{width:'49%'},
  tab:{flex:1,minWidth:0,minHeight:44,alignItems:'center',justifyContent:'center',paddingHorizontal:2,
    paddingVertical:4,borderBottomWidth:2,borderBottomColor:'transparent'},
  tabText:{color:'#fff',fontSize:13,fontWeight:'700',flexShrink:1},
  crumb:{flexDirection:'row',alignItems:'center',gap:5,minHeight:44,paddingHorizontal:2},
  fieldShell:{flexDirection:'row',alignItems:'center',minHeight:44,borderWidth:1,
    borderColor:'#ffffff30',backgroundColor:'#ffffff0a',borderRadius:9},
  fieldColumn:{flex:1,minWidth:0},
  lens:{position:'absolute',width:34,height:44,alignItems:'center',justifyContent:'center',left:0,top:0},
  input:{flex:1,minWidth:0,color:'#fff',minHeight:44,paddingLeft:34,paddingRight:5,paddingVertical:3},
  row:{flexDirection:'row',alignItems:'center',gap:9,minHeight:52,paddingVertical:5,paddingHorizontal:3,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#ffffff25'},
  art:{width:44,height:44,borderRadius:8,backgroundColor:'#ffffff15'},meta:{flex:1,minWidth:0},
  song:{color:'#fff',fontSize:14,fontWeight:'700'},dim:{color:'#ffffffbc',fontSize:12},
  reason:{color:'#ffffffbc',fontWeight:'600',fontSize:12,marginTop:3},
  findState:{fontSize:12,color:'#ffffffbc',paddingVertical:5},
  empty:{paddingVertical:15,color:'#ffffffbc'},
});
