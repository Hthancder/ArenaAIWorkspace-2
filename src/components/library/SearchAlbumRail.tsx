import React,{useLayoutEffect,useRef} from 'react';
import {Keyboard,Platform,ScrollView,Text,View} from 'react-native';
import {DISPLAY_SERIF} from '../../constants/theme';
import {T as UI,themedSheet} from '../../theme/ui';
import type {AlbumSummary} from '../../types/music';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';

type Props={
  albums:readonly AlbumSummary[];
  width:number;
  title:string;
  vi:boolean;
  fontFamily?:string;
  active:boolean;
  covering:boolean;
  onOpen:(album:AlbumSummary)=>void;
};

/** In Search, the jacket is the identifier. Keep the original square, don't
 * add a decorative backdrop or run a second image request for palette. */
export function SearchAlbumRail({albums,width,title,vi,fontFamily,onOpen,active,covering}:Props) {
  const opener=useRef<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    if(!active){opener.current=null;return;}
    if(covering||!opener.current||Platform.OS!=='web')return;
    const target=opener.current;
    opener.current=null;
    const frame=requestAnimationFrame(()=>{if(target.isConnected)target.focus({preventScroll:true});});
    return ()=>cancelAnimationFrame(frame);
  },[active,covering]);
  const side=width<360?105:width>550?128:120;
  return <View style={s.section} testID="search-album-rail">
    <Text style={s.heading} accessibilityRole="header">{title}</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled" contentContainerStyle={s.rail}>
      {albums.map(album=>{
        const year=album.year;
        const detail=[album.artist,year].filter(Boolean).join(' · ');
        return <Tap key={album.id} focusable accessibilityRole="button" feedback="opacity"
          accessibilityLabel={['Album',album.title,detail].filter(Boolean).join(', ')}
          accessibilityHint={vi?'Mở album':'Open album'}
          onPress={event=>{
            if(Platform.OS==='web')opener.current=event.currentTarget as unknown as HTMLElement;
            Keyboard.dismiss();
            onOpen(album);
          }}
          style={[s.item,{width:side}]} testID="search-catalogue-album">
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            pointerEvents="none" testID="search-catalogue-jacket">
            <ArtworkImage source={{uri:album.artworkUrl}} neutralFallback resizeMode="contain"
              style={[s.jacket,{width:side,height:side}]}/>
          </View>
          <Text style={[s.name,{fontFamily}]} numberOfLines={2}>{album.title}</Text>
          {!!detail&&<Text style={[s.detail,{fontFamily}]} numberOfLines={2}>{detail}</Text>}
        </Tap>;
      })}
    </ScrollView>
  </View>;
}
const s=themedSheet(()=>({
  section:{paddingTop:7,paddingBottom:12},
  heading:{paddingHorizontal:16,paddingTop:7,paddingBottom:12,fontFamily:DISPLAY_SERIF,
    fontWeight:'600',fontSize:21,color:UI.text},
  rail:{paddingHorizontal:16,gap:12,paddingBottom:2},
  item:{minHeight:44,flexShrink:0,alignSelf:'flex-start'},
  jacket:{borderRadius:8,backgroundColor:UI.fg(.06)},
  name:{color:UI.text,fontWeight:'600',fontSize:14,marginTop:7},
  detail:{color:UI.text2,fontSize:12.5,marginTop:3},
}));
