import React,{useLayoutEffect,useRef,useState} from 'react';
import {Keyboard,Platform,Text,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useHolySic} from '../../context/HolySicContext';
import {DISPLAY_SERIF,buildArtworkPalette} from '../../constants/theme';
import {T as UI,themedSheet} from '../../theme/ui';
import {artistMatches,type DeviceArtist} from '../../services/library/deviceArtists';
import {likedRuntime} from '../../services/library/likedListening';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';

// A sleeve identifies recordings, not a guessed portrait of the artist.
function Sleeve({artist,size}:{artist:DeviceArtist;size:number}) {
  const t=artist.jacket;
  const label=buildArtworkPalette(artist.name).accent;
  return <View style={{width:size*1.26,height:size}} pointerEvents="none" accessibilityElementsHidden>
    <View style={[s.disc,{width:size*.95,height:size*.95,borderRadius:size,top:size*.025}]}>
      <View style={[s.ring,{borderRadius:size}]}/>
      <View style={[s.ring,{borderRadius:size,width:'70%',height:'70%'}]}/>
      <View style={[s.centre,{borderRadius:size,backgroundColor:label}]}/>
    </View>
    <ArtworkImage trackId={t.id} source={{uri:t.artworkUrl}} fallbackSeed={artist.name}
      style={{width:size,height:size,borderRadius:size*.07}}/>
  </View>;
}

export function ArtistShelf({artists,query='',compact=false,matchOnly=false}:{
  artists:DeviceArtist[];query?:string;compact?:boolean;matchOnly?:boolean
}) {
  const {prefs,openCollection,collectionTarget}=useHolySic();
  const vi=prefs.language==='vi';
  const {width,fontScale}=useWindowDimensions();
  const [limit,setLimit]=useState({query,n:12});
  const shown=limit.query===query?limit.n:12;
  const list=query?artists.filter(a=>artistMatches(a,query)):artists;
  const opener=useRef<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    if(collectionTarget||!opener.current)return;
    const element=opener.current;
    opener.current=null;
    if(Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>element.focus?.({preventScroll:true}));
    return ()=>cancelAnimationFrame(frame);
  },[collectionTarget]);
  if(!list.length)return null;
  // Never claim the first ambiguous credit is the exact match.
  if(matchOnly&&list.length>3)return null;
  const visible=matchOnly?list:list.slice(0,shown);
  const duplicates=new Map<string,number>();
  for(const a of list)duplicates.set(a.name,(duplicates.get(a.name)??0)+1);
  return <View style={s.shelf} testID="device-artists">
    {!matchOnly&&<Text style={s.caption} accessibilityRole="header">{vi?'Nghệ sĩ trên máy':'Artists on this device'}</Text>}
    {visible.map((a,i)=>{
      const hero=!compact&&!matchOnly&&!i&&fontScale<1.45;
      const count=a.works.length;
      const runtime=hero?likedRuntime(a.works,vi):'';
      const info=[matchOnly?(vi?'Nghệ sĩ trên máy':'On device'):'',count+(vi?' bài':count===1?' song':' songs'),runtime].filter(Boolean).join(' · ');
      const edition=(duplicates.get(a.name)??0)>1?(a.jacket.album||a.jacket.title):'';
      return <Tap key={a.key} testID={'device-artist-'+i} feedback="opacity" accessibilityRole="button"
        accessibilityLabel={[a.name,edition,info].filter(Boolean).join(', ')}
        onPress={event=>{
          if(Platform.OS==='web')opener.current=event.currentTarget as unknown as HTMLElement;
          Keyboard.dismiss();
          openCollection({kind:'offline',artistKey:a.key,name:a.name});
        }} style={[s.row,hero&&s.hero,i===visible.length-1&&s.last]}>
        <Sleeve artist={a} size={hero?(width<360?76:110):46}/>
        <View style={s.copy}>
          <Text numberOfLines={hero?3:2} style={hero?[s.bigName,width<360&&{fontSize:24}]:s.name}>{a.name}</Text>
          {!!edition&&<Text numberOfLines={1} style={s.info}>{edition}</Text>}
          <Text style={s.info}>{info}</Text>
        </View>
        <Ionicons name="chevron-forward" size={17} color={UI.text3}/>
      </Tap>;
    })}
    {!matchOnly&&list.length>shown&&<Tap accessibilityRole="button" style={s.more}
      onPress={()=>setLimit({query,n:shown+24})}>
      <Text style={s.name}>{vi?'Xem thêm nghệ sĩ':'More artists'}</Text>
      <Ionicons name="chevron-down" size={15} color={UI.text2}/>
    </Tap>}
  </View>;
}
const s=themedSheet(()=>({
  shelf:{paddingHorizontal:18,paddingVertical:8},
  caption:{fontSize:13,fontWeight:'600',letterSpacing:.4,color:UI.text2},
  row:{flexDirection:'row',alignItems:'center',paddingVertical:11,gap:13,borderBottomWidth:1,borderColor:UI.fg(.09)},
  hero:{paddingVertical:20,gap:16},last:{borderBottomWidth:0},
  disc:{position:'absolute',right:0,backgroundColor:'#151419',borderColor:'#404046',borderWidth:1,alignItems:'center',justifyContent:'center'},
  ring:{position:'absolute',width:'88%',height:'88%',borderColor:'#343438',borderWidth:1},
  centre:{width:'34%',height:'34%'},
  copy:{flex:1,minWidth:0,gap:4},
  bigName:{fontSize:29,fontFamily:DISPLAY_SERIF,letterSpacing:-.55,color:UI.text},
  name:{fontSize:16,fontWeight:'600',color:UI.text,flexShrink:1},
  info:{fontSize:13,color:UI.text2},
  more:{flexDirection:'row',minHeight:48,justifyContent:'center',alignItems:'center',gap:8},
}));
