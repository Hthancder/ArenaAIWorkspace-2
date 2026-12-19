import React,{useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Keyboard,Platform,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useHolySic} from '../../context/HolySicContext';
import {DISPLAY_SERIF,resolveFontFamily} from '../../constants/theme';
import type {DeviceCollectionHit} from '../../services/library/deviceCollectionSearch';
import {T as UI,themedSheet} from '../../theme/ui';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';

const PREVIEW=3;
const MORE=12;
const captionKey=(hit:DeviceCollectionHit)=>JSON.stringify([hit.kind,hit.title,
  hit.kind==='album'?hit.artist:null,hit.kind==='album'?hit.year:null,hit.count]);

/** List rows, not another card shelf. Deep-link into the existing on-device
 * detail, so disc order, playback and Browse/Back are the same everywhere. */
export function LibraryCollectionMatches({hits,surface='library',compact=false}:{
  hits:DeviceCollectionHit[];surface?:'library'|'search';compact?:boolean;
}) {
  const {prefs,palette,openCollection,collectionTarget,activeTab}=useHolySic();
  const vi=prefs.language==='vi',fontFamily=resolveFontFamily(prefs.fontStyle);
  const [limit,setLimit]=useState(PREVIEW);
  const opener=useRef<HTMLElement|null>(null);
  const revealIndex=useRef(-1);
  const newlyShown=useRef<View|null>(null);
  useLayoutEffect(()=>{
    if(Platform.OS!=='web'||revealIndex.current<0)return;
    revealIndex.current=-1;
    const target=newlyShown.current as unknown as HTMLElement|null;
    if(target?.isConnected)target.focus({preventScroll:true});
  },[limit]);
  useLayoutEffect(()=>{
    if(collectionTarget||!opener.current)return;
    const element=opener.current;
    opener.current=null;
    if(activeTab!==surface||Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>{if(element.isConnected)element.focus({preventScroll:true});});
    return ()=>cancelAnimationFrame(frame);
  },[collectionTarget,activeTab,surface]);
  const captions=useMemo(()=>{
    const counts=new Map<string,number>();
    for(const hit of hits){const key=captionKey(hit);counts.set(key,(counts.get(key)??0)+1);}
    return counts;
  },[hits]);
  if(!hits.length)return null;
  const more=Math.min(Math.max(hits.length-limit,0),MORE);
  const hasAlbums=hits.some(hit=>hit.kind==='album'),hasArtists=hits.some(hit=>hit.kind==='artist');
  const kindLabel=hasAlbums&&hasArtists?(vi?'Album & nghệ sĩ':'Albums & artists')
    :hasAlbums?(vi?'Album':'Albums'):(vi?'Nghệ sĩ':'Artists');
  const subject=hasAlbums&&hasArtists?(vi?'kết quả':'results')
    :hasAlbums?(vi?'album':more===1?'album':'albums'):(vi?'nghệ sĩ':more===1?'artist':'artists');
  let artists=0,albums=0;
  return <View testID={surface+'-device-collections'} style={[s.section,surface==='search'&&s.searchSection,compact&&s.compactSection]}>
    <Text accessibilityRole="header" style={[s.heading,{fontFamily},surface==='search'&&s.searchHeading,compact&&s.compactHeading]}>
      {kindLabel+(surface==='search'?(vi?' đã lưu':' saved'):(vi?' trên máy':' on device'))}
    </Text>
    {hits.slice(0,limit).map((hit,i)=>{
      const isAlbum=hit.kind==='album';
      const count=isAlbum&&hit.total&&hit.total!==hit.count
        ?(vi?hit.count+'/'+hit.total+' bài đã tải':hit.count+'/'+hit.total+' downloaded')
        :(vi?hit.count+' bài':hit.count+(hit.count===1?' song':' songs'));
      // Keep useful evidence for same-name releases/credits when even the date
      // and download count cannot tell them apart. Never guess a version.
      const jacket=(captions.get(captionKey(hit))??0)>1?hit.jacket.title:'';
      const detail=(isAlbum?[hit.artist,hit.year,count,jacket]:[count,jacket]).filter(Boolean).join(' · ');
      const kind=isAlbum?'Album':vi?'Nghệ sĩ':'Artist';
      return <Tap key={hit.key} ref={i===revealIndex.current?newlyShown:undefined} testID={isAlbum?surface+'-album-match-'+albums++:surface==='search'?'search-device-artist-'+artists++:'device-artist-'+artists++}
        accessibilityRole="button" accessibilityLabel={[kind,hit.title,detail].join(', ')}
        feedback="opacity" style={[s.row,compact&&s.compactRow]} onPress={event=>{
          if(Platform.OS==='web')opener.current=event.currentTarget as unknown as HTMLElement;
          Keyboard.dismiss();
          openCollection({kind:'offline',artistKey:hit.artistKey,name:hit.title,
            ...(isAlbum?{albumId:hit.albumId}:{})});
        }}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.cover}>
          <ArtworkImage trackId={hit.jacket.id} source={{uri:hit.jacket.artworkUrl}}
            fallbackSeed={hit.title} neutralFallback={surface==='search'} style={[s.art,!isAlbum&&s.artist]}/>
          {surface!=='search' && <View style={s.mark}>
            <Ionicons size={10} name={isAlbum?'disc-outline':'person-outline'} color={UI.text}/>
          </View>}
        </View>
        <View style={s.copy}>
          <Text style={[s.title,{fontFamily}]} numberOfLines={2}>{hit.title}</Text>
          <Text style={[s.detail,{fontFamily}]} numberOfLines={2}>{detail}</Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={UI.text3}/>
      </Tap>;
    })}
    {more>0&&<Tap testID={surface+'-more-collections'} accessibilityRole="button" style={s.more}
      onPress={()=>{if(Platform.OS==='web')revealIndex.current=limit;setLimit(n=>n+MORE);}}>
      <Text style={[s.moreText,{color:palette.accent,fontFamily}]}>
        {vi?`Xem thêm ${more} ${subject}`:`Show ${more} more ${subject}`}
      </Text>
      <Ionicons name="chevron-down" size={15} color={palette.accent}/>
    </Tap>}
  </View>;
}
const s=themedSheet(()=>({
  section:{paddingHorizontal:16,paddingTop:12,paddingBottom:7},
  searchSection:{paddingTop:8,paddingBottom:4},
  compactSection:{paddingTop:2,paddingBottom:0},
  compactHeading:{fontSize:17,marginBottom:4},
  compactRow:{minHeight:54,paddingVertical:5},
  searchHeading:{fontFamily:DISPLAY_SERIF,fontWeight:'600',fontSize:21,color:UI.text,marginBottom:8},
  heading:{color:UI.text2,fontSize:13,fontWeight:'600',marginBottom:5},
  row:{flexDirection:'row',alignItems:'center',minHeight:61,gap:12,paddingVertical:8,
    borderBottomWidth:1,borderColor:UI.fg(.09)},
  cover:{width:43,height:43,flexShrink:0},
  artist:{borderRadius:22},
  art:{width:43,height:43,borderRadius:7},
  mark:{width:17,height:17,borderRadius:5,position:'absolute',right:-3,bottom:-2,
    backgroundColor:UI.surface('#17171C'),borderColor:UI.fg(.2),borderWidth:1,
    alignItems:'center',justifyContent:'center'},
  copy:{minWidth:0,flex:1,gap:3},
  title:{fontSize:16,fontWeight:'600',color:UI.text},
  detail:{fontSize:13,color:UI.text2},
  more:{flexDirection:'row',alignItems:'center',gap:8,minHeight:44,paddingVertical:5},
  moreText:{flexShrink:1,minWidth:0,fontSize:14,fontWeight:'600'},
}));
