import React,{useMemo,useRef,useState} from 'react';
import {Text,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {DISPLAY_SERIF,relativeLuminance,resolveFontFamily} from '../../constants/theme';
import {useHolySic} from '../../context/HolySicContext';
import {likedLabel,likedRuntime,orders} from '../../services/library/likedListening';
import {shuffledTracks} from '../../services/library/listeningQueue';
import {T,themedSheet} from '../../theme/ui';
import type {Track} from '../../types/music';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';
import {useOrderPicker} from './useOrderPicker';

export function LikedListening({ordered,set,returnToTop}:{ordered:Track[];set:Track[];returnToTop:()=>void}){
  const {prefs,palette,haptic,updatePrefs,playTrack,openCollection,isOnline,likedTracks}=useHolySic();
  const vi=prefs.language==='vi',mode=prefs.likedOrder||'saved';
  const tr=(v:string,e:string)=>vi?v:e;
  const {width,height,fontScale}=useWindowDimensions();
  const short=width>=480&&height<440;
  const small=width<360||fontScale>1.2;
  const order=useOrderPicker(orders.indexOf(mode),returnToTop);
  const [pending,wait]=useState(false);
  const locked=useRef(false);
  const play=async(random=false)=>{
    if(!set.length||locked.current)return;
    locked.current=true;wait(true);
    const rows=random?shuffledTracks(set):set;
    try{await playTrack(rows[0],rows,0,undefined,undefined,'quick');}
    finally{locked.current=false;wait(false);}
  };
  const sample=(set.length?set:ordered).slice(0,3);
  const duration=useMemo(()=>likedRuntime(set,vi),[set,vi]);
  const count=set.length===ordered.length?String(set.length):set.length+'/'+ordered.length;
  const meta=[count+tr(' bài',set.length===1?' song':' songs'),duration,!isOnline?tr('Trên máy','Offline'):''].filter(Boolean);
  const accent=palette.accent,ink=relativeLuminance(accent)>.18?'#08080B':'#fff';
  const help={
    saved:tr('Theo thứ tự lưu, mới nhất trước.','Newest saves first.'),
    rotation:tr('Ưu tiên những bài bạn nghe nhiều, không tính nghe thử.','Frequent plays first, excluding previews.'),
    revisit:tr('Ưu tiên những bài bạn đã lâu không mở.','Return to the tracks you haven’t heard in a while.'),
    variety:tr('Mỗi nghệ sĩ một lượt trước khi quay lại.','One turn per artist before coming back around.'),
  };
  return <View {...order.keys} style={[s.root,short&&s.shortRoot]} testID="liked-listening">
    <View style={s.line}>
      <Tap testID="liked-options" accessibilityRole="button" {...order.trigger}
        accessibilityLabel={tr('Cách nghe: ','Listening order: ')+likedLabel(mode,vi)}
        accessibilityValue={{text:meta.join(', ')}} style={[s.choice,short&&s.shortChoice]}>
        {!small&&sample.length>=2&&<View style={[s.covers,short&&s.shortCovers]} accessible={false}>
          {sample.map((_,i)=>{
            const index=sample.length-1-i,t=sample[index];
            return <View key={t.id} style={[s.sleeve,{left:index*11,transform:[{rotate:(index*7-5)+'deg'}]}]}>
              <ArtworkImage trackId={t.id} source={{uri:t.artworkUrl}} fallbackSeed={t.id} style={[s.art,short&&s.shortArt]}/>
            </View>;
          })}
        </View>}
        <View style={s.label}>
          <View style={s.line}>
            <Text style={[s.head,short&&s.shortHead,{fontFamily:prefs.headingFont==='body'?resolveFontFamily(prefs.fontStyle):DISPLAY_SERIF}]}>
              {likedLabel(mode,vi)}
            </Text>
            <Ionicons name={order.open?'chevron-up':'chevron-down'} size={16} color={T.text2}/>
          </View>
          <Text style={s.meta}>{meta.join(' · ')}</Text>
        </View>
      </Tap>
      <Tap style={[s.play,short&&s.shortPlay,{backgroundColor:accent},(!set.length||pending)&&s.dim]} accessibilityRole="button"
        accessibilityLabel={tr('Phát ','Play ')+count+tr(' bài',' songs')}
        testID="liked-play" disabled={!set.length||pending} onPress={()=>void play()}>
        <Ionicons name="play" size={23} color={ink}/>
      </Tap>
    </View>
    {ordered===likedTracks&&(mode==='rotation'||mode==='revisit')&&
      <Text style={s.meta}>{tr('Chưa đủ lịch sử, vẫn theo thứ tự lưu.','Not enough history yet. Showing saved order.')}</Text>}
    {order.open&&<View style={s.panel} testID="liked-panel">
      {orders.map((id,i)=><Tap key={id} {...order.item(i)} testID={'liked-'+id} accessibilityRole="radio"
        accessibilityState={{checked:mode===id}} aria-checked={mode===id} style={s.option}
        onPress={()=>{if(id!==mode){haptic('selection');updatePrefs({likedOrder:id});}order.close();}}>
        <View style={s.label}>
          <Text style={s.name}>{likedLabel(id,vi)}</Text>
          <Text style={s.meta}>{help[id]}</Text>
        </View>
        {mode===id&&<Ionicons name="checkmark" size={21} color={accent}/>}
      </Tap>)}
      <View style={s.actions}>
        <Tap accessibilityRole="button" testID="liked-shuffle" style={[s.link,(pending||!set.length)&&s.dim]}
          disabled={pending||!set.length} onPress={()=>void play(true)}>
          <Ionicons name="shuffle" size={21} color={T.text}/>
          <Text style={s.action}>{tr('Phát trộn','Shuffle')}</Text>
        </Tap>
        <Tap accessibilityRole="button" testID="liked-details" style={s.link} onPress={()=>openCollection({kind:'liked'})}>
          <Ionicons name="albums-outline" size={19} color={T.text}/>
          <Text style={s.action}>{tr('Mở bộ sưu tập','Open collection')}</Text>
        </Tap>
      </View>
    </View>}
    {!set.length&&<Text style={s.meta}>{isOnline?tr('Chưa có bản nào sẵn sàng phát.','No playable recordings.'):
      tr('Chưa có bản trên máy. Bạn vẫn có thể xem danh sách.','No offline copies. You can still browse this list.')}</Text>}
  </View>;
}
const s=themedSheet(()=>({
  root:{marginHorizontal:17,paddingTop:9,paddingBottom:12,borderBottomWidth:1,borderBottomColor:T.fg(.12),gap:8},
  shortRoot:{paddingTop:2,paddingBottom:3},
  shortChoice:{minHeight:46,gap:11},
  shortCovers:{width:64,height:46},
  shortArt:{width:39,height:39},
  shortHead:{fontSize:19,lineHeight:23},
  shortPlay:{width:44,height:44},
  line:{flexDirection:'row',alignItems:'center',gap:9},
  choice:{flex:1,flexDirection:'row',alignItems:'center',minHeight:60,gap:13},
  covers:{width:73,height:56,justifyContent:'center'},
  sleeve:{position:'absolute',borderColor:T.bg,borderWidth:2,borderRadius:9,overflow:'hidden'},
  art:{width:47,height:47},
  play:{width:48,height:48,backgroundColor:T.gold,borderRadius:24,alignItems:'center',justifyContent:'center',paddingLeft:3},
  label:{flex:1,gap:3,minWidth:0},
  head:{color:T.text,fontWeight:'600',fontSize:23,lineHeight:29,flexShrink:1},
  meta:{color:T.text2,fontSize:13,lineHeight:18,fontVariant:['tabular-nums']},
  dim:{opacity:.48},
  panel:{paddingTop:5,borderTopWidth:1,borderTopColor:T.fg(.1)},
  option:{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:8},
  name:{color:T.text,fontSize:16,fontWeight:'600',lineHeight:21},
  actions:{marginTop:6,flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:10,borderTopWidth:1,borderTopColor:T.fg(.1)},
  link:{minHeight:48,paddingVertical:5,flexDirection:'row',alignItems:'center',gap:7,maxWidth:'100%'},
  action:{flexShrink:1,fontSize:14,fontWeight:'600',color:T.text},
}));
