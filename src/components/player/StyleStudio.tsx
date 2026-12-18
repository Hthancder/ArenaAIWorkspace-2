import {useSpaceHold} from '../../services/spaces/runtime';
import { EndingPicker, endingNames } from './EndingPicker';
import {VinylEdge,SleeveFold} from './PlayerMaterials';
import { Ionicons } from '@expo/vector-icons';
import { Tap } from '../ui/Tap';
import { PlayerStylePreview, previewPhase, StyleStrip, styleName, serif, accent } from './PlayerStylePreview';
export { serif } from './PlayerStylePreview';
import React,{useState} from 'react';
import {Animated,Easing,Switch,StyleSheet,TextInput,View,Text,ScrollView,Platform,useWindowDimensions,Pressable} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {PlayerStyle} from '../../constants/preferences';
import {albumRows,seekPreviews,lookFields,lookFieldOverride,type LookField,snapshotLook,albumKey,Look,origin,resolveLook} from '../../services/playback/playerLook';
import {onQueueReplacement} from '../../services/playback/queueReplacement';
import type {AlbumSummary,Track} from '../../types/music';
import {ArtworkImage} from '../ArtworkImage';

import {setSession,useSessionLook} from '../../services/playback/sessionLook';
export {useSessionLook};
let epoch=0;
onQueueReplacement(()=>{epoch++});
export function Sleeve({finale,closing,motion,track,paper,accent,vi,tracks}:{finale?:React.ReactNode;closing?:Animated.Value;motion?:boolean;tracks?:Track[];track:Track;paper:Look['paper'];accent:string;vi:boolean}){
 const [back,flip]=useState(false);
 const [slide]=useState(()=>new Animated.Value(motion?0:1));
 React.useLayoutEffect(()=>{
   const toValue=back?0:1;
   if(!motion){slide.setValue(toValue);return;}
   const anim=Animated.timing(slide,{toValue,duration:back?260:490,easing:Easing.out(Easing.cubic),isInteraction:false,useNativeDriver:Platform.OS!=='web'});
   anim.start();
   return ()=>anim.stop();
 },[motion,slide,back]);
 const {isOnline,loadAlbumFull}=useHolySic();
 const [album,setAlbum]=useState<AlbumSummary|null>(null);
 const id=track.albumId;
 React.useEffect(()=>{
   if(!back||!tracks||album||!isOnline||track.source!=='itunes'||!id||!/^\d+$/.test(id))return;
   let live=true;
   loadAlbumFull(id).then(result=>{
     if(live&&result?.id===id)setAlbum(result);
   }).catch(()=>{});
   return ()=>{live=false;};
 },[id,track.source,back,album,isOnline,loadAlbumFull,!!tracks]);
 const rows=React.useMemo(()=>back&&tracks?albumRows(track,album?.tracks?.length?album.tracks:tracks):[],[album,back,track,tracks]);
 const reveal=React.useMemo(()=>closing?Animated.multiply(slide,closing.interpolate({
   inputRange:[0,1],outputRange:[1,0]})):slide,[slide,closing]);
 const dark=paper==='noir';
 const ink=dark?'#f8f1e4':'#231e19';
 const color=dark?'#201f22':paper==='album'?accent:'#f4eddd';
 const info=[track.album,track.releaseYear||album?.year].filter(Boolean);
 const duration=track.durationSec>0?Math.floor(track.durationSec/60)+':'+String(Math.floor(track.durationSec%60)).padStart(2,'0'):null;
 return <View style={{width:336,height:278,justifyContent:'center'}}>
  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{transform:[{translateX:reveal.interpolate({inputRange:[0,1],outputRange:[-35,0]})}]}]}>
    <VinylEdge size={266}/>
  </Animated.View>
  <Animated.View style={{width:268,transform:[{translateX:reveal.interpolate({inputRange:[0,1],outputRange:[34,0]})}]}}>
  <Pressable onPress={()=>flip(!back)} accessibilityRole="button"
  accessibilityLabel={back?(vi?'Trở về bìa':'Show cover'):(vi?'Xem thông tin bản thu':'Recording details')}
  style={{width:268,height:278,backgroundColor:color,paddingHorizontal:12,paddingTop:12,paddingBottom:9,borderRadius:2,justifyContent:'space-between',
    shadowColor:'#000',shadowOffset:{width:3,height:12},shadowOpacity:.45,shadowRadius:16}}>
  {back?<View style={{flex:1,gap:7}}>
    <View style={{flexDirection:'row',alignItems:'center',gap:8,borderBottomColor:ink,borderBottomWidth:1,paddingBottom:8}}>
      <View style={{width:13,height:13,borderColor:ink,borderWidth:3.5,borderRadius:7}}/>
      <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{flex:1,color:ink,fontSize:10,letterSpacing:1.3,fontWeight:'600'}}>{(track.qualityBadge||track.source).toUpperCase()}</Text>
      {!!duration&&<Text maxFontSizeMultiplier={1.2} style={{fontFamily:serif,fontSize:14,color:ink}}>{duration}</Text>}
    </View>
    <ScrollView showsVerticalScrollIndicator={false} style={{flex:1}} contentContainerStyle={{gap:5,paddingVertical:6}}>
    <Text style={{color:ink,fontFamily:serif,fontSize:29,letterSpacing:-.6}}>{track.title}</Text>
    <Text style={{color:ink,fontSize:15,fontWeight:'600',marginBottom:8}}>{track.artist}</Text>
    {info.map((v,i)=><Text key={i} numberOfLines={2} style={{color:ink,fontSize:15}}>{v}</Text>)}
    {rows.length>1&&<Text style={{color:ink,fontWeight:'700'}}>{album?.tracks?.length?'Album':vi?'Cùng album trong hàng chờ':'Album in queue'}</Text>}
    {rows.length>1&&rows.map((r,i)=><Text key={r.id} style={{color:ink}}>{i+1}. {r.title}</Text>)}
    </ScrollView>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderTopWidth:StyleSheet.hairlineWidth,borderColor:ink}}>
    <Text style={{color:ink,paddingVertical:10}}>← {vi?'Ảnh bìa':'Cover'}</Text>
    <Text maxFontSizeMultiplier={1.2} style={{color:ink,fontSize:10,fontWeight:'600',letterSpacing:2}}>HOLYSIC</Text>
    </View>
    <SleeveFold/>
  </View>:<>
    <ArtworkImage trackId={track.id} source={{uri:track.artworkUrl}} fallbackSeed={track.title} style={{width:244,height:226}}/>
    <View style={{flexDirection:'row',alignItems:'center',gap:10}}>
      <View style={{width:13,height:13,borderColor:ink,borderWidth:3.5,borderRadius:7}}/>
      <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={{flex:1,fontSize:10,fontWeight:'600',letterSpacing:1.5,color:ink}}>{(track.album||track.artist||track.source).toUpperCase()}</Text>
      <Text maxFontSizeMultiplier={1.2} style={{fontFamily:serif,color:ink,fontSize:14}}>{duration||'♪'}</Text>
    </View>
    <SleeveFold/>
    {finale}
  </>}
 </Pressable></Animated.View></View>
}
type Target={track?:Track;playlist?:string; global?:boolean};
export function StyleStudio({close,target,back,initialEnding}:{close:()=>void;target?:Target;initialEnding?:'ending'|'vocalTail'|'coverEnd';
  back?:React.RefObject<(() => boolean)|null>}){
 useSpaceHold();
  const {rawPrefs:prefs,currentTrack,queue,queueIndex,playlists,saveAppearance,haptic,ambient}=useHolySic();
 const vi=prefs.language==='vi', tr=(a:string,b:string)=>vi?a:b;
 const activeSession=useSessionLook();
 const [pin,repin]=useState(()=>{
   const track=target&&!target.global?target.track:currentTrack;
   const playing=queue[queueIndex];
   const playlist=target?target.playlist:playing?.id===track?.id?origin(playing)?.playlist:undefined;
   return {track,playlist,epoch,row:origin(playing)?.key};
 });
 // Settings writes only the global rule, but its impact depends on every
 // higher layer of the *currently playing* track, even if the song changes.
 // Song- and playlist-specific editors keep their existing pinned target.
 const playbackRow=queue[queueIndex];
 const t=target?.global?currentTrack:pin.track;
 const playlist=target?.global
   ? playbackRow?.id===t?.id?origin(playbackRow)?.playlist:undefined
   : pin.playlist;
 const list=playlists.find(p=>p.id===playlist);
 const album=albumKey(t);
 const session=!target||target.global?activeSession:undefined;
 const effective=resolveLook(prefs,t,list?.id,session);
 const song=t?'song:'+t.id:'', pl=playlist?'list:'+playlist:'';
 const layers=[['session',tr('Phiên này','Session')],[song,t?.title||''],[pl,list?.name||'Playlist'],[album,t?.album||'Album'],['global',tr('Toàn ứng dụng','Everywhere')]].filter(([k])=>!!k);
 const scopes=target?.global?layers.slice(-1):target?
   [[pl||album,list?.name||t?.album||'Album']].filter(([k])=>!!k):layers;
 const priorityOrder=target?.global?layers:scopes;
 const [key,select]=useState(target?scopes[0]?.[0]||'global':effective.source==='global'?song:effective.source);
 const rules=prefs.playerLooks||{};
 const existing=(k:string):Look=>snapshotLook(k==='session'?activeSession||{}:k==='global'?{...rules.global,style:prefs.playerStyle}:rules[k]||{});
 const [draft,edit]=useState<Look>(()=>existing(key));
 const [extra,more]=useState(false);
 const [endingPreview,tryEnding]=useState(0);
 // The direct Settings entry edits the same scoped draft as Customize & presets.
 const [picker,openPicker]=useState<{key:string;before:Look;changed:boolean;direct?:boolean} | undefined>(
   ()=>initialEnding&&target?.global?{key,before:draft,changed:false,direct:true}:undefined
 );
 const [busy,wait]=useState(false);
 const [error,fail]=useState('');
 const [removed,remember]=useState<{id:string;value:{name:string;look:Look}}>();
 const [name,rename]=useState('');
 const presets=prefs.playerPresets||{};
 const [all,expand]=useState(false);
 const [showScopes,setShowScopes]=useState(false);
 const [expandedSources,showSources]=useState(false);
 const content=React.useRef<ScrollView>(null);
 const contentY=React.useRef(0);
 const endingEntry=React.useRef<View>(null);
 const endingWasOpen=React.useRef(false);
 React.useLayoutEffect(()=>{
   const returned=endingWasOpen.current&&!picker;
   endingWasOpen.current=!!picker;
   if(!returned)return;
   const y=contentY.current;
   const frame=requestAnimationFrame(()=>{
     content.current?.scrollTo({y,animated:false});
     if(Platform.OS==='web')endingEntry.current?.focus();
   });
   return ()=>cancelAnimationFrame(frame);
 },[picker]);
 const [undo,setUndo]=useState<{key:string;before:Look;after:Look;fields:LookField[]}>();
 const {height,width,fontScale}=useWindowDimensions();
 const expired=key==='session'&&pin.epoch!==epoch;
 const moved=!!currentTrack&&(currentTrack.id!==t?.id||pin.row!==origin(queue[queueIndex])?.key||pin.epoch!==epoch);
 const dead=expired||!!pl&&key===pl&&!list;
 const short=height<640;
 const small=extra||all||height<680;
 const split=height<440&&width>=520&&fontScale<=1.3;
 const scopeName=(k:string)=>priorityOrder.find(([v])=>v===k)?.[1]||
   (k==='global'?tr('Toàn ứng dụng','Everywhere'):k===song?t?.title:k===album?t?.album:k===pl?list?.name:null)||tr('Mặc định','Default');
 const shadow=key!=='session' && (effective.source==='session'||(effective.source===song&&key!==song)||(effective.source===pl&&(key===album||key==='global'))||(effective.source===album&&key==='global'));
 const project=(value:Look,includeOverrides=false)=>resolveLook({
   ...prefs,playerStyle:key==='global'?value.style||prefs.playerStyle:prefs.playerStyle,
   playerLooks:{...rules,[key]:value}},
   includeOverrides?t:key==='global'?null:key===song||key==='session'?t:t?{...t,id:''}:null,
   !includeOverrides&&(key===album||key==='global')?undefined:list?.id,
   key==='session'?value:includeOverrides?session:undefined);
 const projected=project(draft);
 const playing=project(draft,true);
 const endNames=endingNames(vi);
 const priority=(k:string)=>priorityOrder.findIndex(([v])=>v===k)>=0&&
   priorityOrder.findIndex(([v])=>v===k)<priorityOrder.findIndex(([v])=>v===key);
 const style=projected.style;
 const paper=projected.paper, mode=projected.text;
 async function save(patch:Parameters<typeof saveAppearance>[0]){
   if(busy)return false;
   fail('');wait(true);
   const ok=await saveAppearance(patch);
   wait(false);
   if(!ok)fail(tr('Không lưu được. Bản thử vẫn còn, hãy thử lại.','Save failed. Preview retained. Try again.'));
   return ok;
 }
 async function write(k:string,value:Look){
   if(dead||busy||k==='session'&&pin.epoch!==epoch)return false;
   if(k==='session')setSession(value);
   else {
     const next={...rules};
     const patch={...value};
     if(k==='global')delete patch.style;
     if(Object.values(patch).some(v=>v!==undefined))next[k]=patch;else delete next[k];
     if(!await save({playerLooks:next,...(k==='global'&&value.style?{playerStyle:value.style}:{})}))return false;
   }
   haptic('selection');return true;
 }
 const btn=(name:string,chosen:boolean,press:()=>void,id=name)=>(
  <Tap key={id} accessibilityLabel={name} disabled={busy} accessibilityRole="button"
    onPress={press} style={[ui.button,chosen&&ui.primary]}>
    <Text style={[ui.buttonText,chosen&&ui.dark]} numberOfLines={2}>{name}</Text>
  </Tap>);
 const changedFields=lookFields.filter(k=>existing(key)[k]!==draft[k]);
 const changed=changedFields.length>0;
 const touched=changed?changedFields:undo?.key===key?undo.fields:[];
 const labels={seekPreview:tr('Khi kéo thanh tua','Scrub preview'),style:tr('Bố cục','Layout'),paper:tr('Giấy','Paper'),text:tr('Chữ','Text'),tone:tr('Màu','Color'),motion:tr('Chuyển động','Motion'),ending:tr('Chuyển cảnh cuối bài','Song endings'),vocalTail:tr('Hết lời','After vocals'),coverEnd:tr('Hết bài','End of track')};
 const values=(f:LookField,v:typeof playing)=>{
   switch(f){
     case 'style':return styleName(v.style,vi);
     case 'motion':return v.motion?tr('Bật','On'):tr('Tắt','Off');
     case 'ending':return v.ending?tr('Bật','On'):tr('Tắt','Off');
     case 'vocalTail':return endNames[v.vocalTail];
     case 'coverEnd':return endNames[v.coverEnd];
     case 'seekPreview':return v.seekPreview==='lyrics'?tr('Câu hát','Lyrics'):
       v.seekPreview==='clock'?tr('Thời gian','Time'):tr('Tắt','Off');
     case 'tone':return v.tone==='album'?tr('Theo bìa','Artwork'):
       v.tone==='warm'?tr('Ấm','Warm'):tr('Lạnh','Cool');
     case 'paper':return {paper:'Paper',noir:'Noir',album:'Album'}[v.paper];
     case 'text':return {poetry:'Poetry',editorial:'Editorial',stage:'Stage'}[v.text];
   }
 };
 const impact=(f:LookField)=>lookFieldOverride(f,projected,playing,priority);
 const affected=touched.find(f=>!!impact(f));
 const actual=affected?impact(affected):undefined;
 const result=affected&&actual?(actual.field===affected?values(affected,playing):tr('Tắt','Off')):undefined;
 const preview={...projected,style,paper,text:mode};
 const scopeType=(k:string)=> {
   if(k===song)return tr('Bài hát','Song');
   if(k===album)return 'Album';
   if(k===pl)return 'Playlist';
   return scopeName(k);
 };
 const scopeLabel=(k:string)=>scopeType(k)===scopeName(k)?scopeName(k):scopeType(k)+' · '+scopeName(k);
 function changeScope(next:string) {
   if(next!==key) {
     const carry=lookFields.filter(f=>draft[f]!==undefined&&draft[f]!==existing(key)[f]);
     select(next);
     edit({...existing(next),...Object.fromEntries(carry.map(f=>[f,draft[f]]))});
     fail('');
   }
   setShowScopes(false);
 }
 function choose(id:PlayerStyle) {
   if(id!==style)haptic('selection');
   edit({...draft,style:id});
   if(all){
     expand(false);
     content.current?.scrollTo({y:0,animated:!ambient.reduceMotion&&projected.motion});
   }
 }
 const fieldList=lookFields.filter(f=>f==='paper'?style==='GALLERY':f==='text'?style==='TYPOGRAPHY':true);
 const separate=key!=='global' && Object.keys(existing(key)).length>0;
 const sample=<View testID="style-studio-sample">
   <PlayerStylePreview track={t} look={preview} compact={small} vi={vi} endingPreview={endingPreview}/>
 </View>;
 const motionLabel=tr('Chuyển động','Motion');
 const cancelEnding=()=>{
   if(!picker)return;
   if(picker.direct){close();return;}
   select(picker.key);edit(picker.before);setShowScopes(false);openPicker(undefined);fail('');
 };
 React.useLayoutEffect(()=>{
   if(!back)return;
   const dismiss=()=>{
     if(busy)return true;
     if(showScopes){setShowScopes(false);return true;}
     if(picker){cancelEnding();return true;}
     return false;
   };
   back.current=dismiss;
   return ()=>{if(back.current===dismiss)back.current=null;};
 });
 return <View style={[ui.root,target&&{paddingHorizontal:16}]}>
  {picker?<EndingPicker vi={vi} track={t} draft={draft} projected={projected} project={project}
    playing={playing} priority={priority} scopeName={scopeName} global={key==='global'}
    initialPhase={picker.direct&&initialEnding!=='ending'?initialEnding:undefined}
    otherChanges={picker.changed} busy={busy} edit={edit} cancel={cancelEnding}/> : <>
  {!target&&<View style={[ui.heading,short&&{minHeight:44,marginBottom:6}]}>
   <Text style={ui.title} numberOfLines={1}>{tr('Kiểu trình phát','Player style')}</Text>
   <Tap accessibilityRole="button" accessibilityLabel={changed?tr('Hủy bản thử','Discard preview'):tr('Đóng','Close')}
     disabled={busy} onPress={close} style={ui.close}>
     <Ionicons name="close" size={21} color="#fff"/>
   </Tap>
  </View>}
  <View style={[ui.workspace,split&&ui.workspaceSplit]}>
   {split&&<View style={ui.sampleAside}>{sample}</View>}
   <ScrollView ref={content} automaticallyAdjustKeyboardInsets showsVerticalScrollIndicator={false}
     keyboardShouldPersistTaps="handled" style={ui.tuning}
     contentContainerStyle={{paddingBottom:16}}
     scrollEventThrottle={100} onScroll={e=>{contentY.current=e.nativeEvent.contentOffset.y;}}>
   {!split&&sample}
   <View style={[ui.line,!short&&{marginTop:8,marginBottom:6}]}>
     <Text style={ui.section} numberOfLines={1}>{styleName(style,vi)}</Text>
     <Tap accessibilityRole="button" accessibilityLabel={all?tr('Thu gọn','Collapse'):tr('Xem tất cả','All styles')} accessibilityState={{expanded:all}} onPress={()=>expand(!all)} style={ui.link}>
       <Ionicons name={all?'albums-outline':'grid-outline'} size={15} color={accent}/>
       <Text style={ui.action}>{all?tr('Thu gọn','Collapse'):tr('Xem tất cả','All styles')}</Text>
     </Tap>
   </View>
   <StyleStrip track={t} look={preview} vi={vi} all={all} busy={busy} choose={choose}/>
   {style==='GALLERY'&&<Segments names={['Paper','Noir','Album']} index={['paper','noir','album'].indexOf(paper)}
     disabled={busy} select={i=>edit({...draft,paper:(['paper','noir','album'] as const)[i]})}/>}
   {style==='TYPOGRAPHY'&&<Segments names={['Editorial','Poetry','Stage']} index={['editorial','poetry','stage'].indexOf(mode)}
     disabled={busy} select={i=>edit({...draft,text:(['editorial','poetry','stage'] as const)[i]})}/>}
   <View style={[ui.group,short&&{marginTop:8}]}>
     <View style={[ui.row,short&&{minHeight:44,paddingVertical:0}]}>
       <Ionicons name="pulse-outline" size={21} color={accent}/>
       <Text style={ui.rowTitle}>{motionLabel}</Text>
       <MotionToggle label={motionLabel} value={projected.motion} disabled={busy} reduce={ambient.reduceMotion}
         toggle={motion=>{edit({...draft,motion});haptic('selection')}}/>
     </View>
     <View style={ui.rule}/>
     <Tap accessibilityRole="button" accessibilityLabel={tr('Tùy chỉnh và mẫu','Customize & presets')} accessibilityState={{expanded:extra}} onPress={()=>more(!extra)} style={[ui.row,short&&{minHeight:44}]}>
       <Ionicons name="options-outline" size={21} color={accent}/>
       <View style={{flex:1}}>
         <Text style={{color:'#faf7ff',fontSize:15,fontWeight:'600'}}>{tr('Tùy chỉnh và mẫu','Customize & presets')}</Text>
         {!extra&&<Text style={{color:'#c5becd',fontSize:13,marginTop:3}}>{tr('Kết lời · Kết bài · Màu · Tua','Endings · Color · Scrubbing')}</Text>}
       </View>
       <Ionicons name={extra?'chevron-up':'chevron-forward'} size={17} color="#aaa4b5"/>
     </Tap>
   </View>
   {extra&&<View style={{gap:10,paddingTop:12}}>
    <View style={ui.row}>
      <Tap ref={endingEntry} testID="ending-open" accessibilityRole="button" accessibilityLabel={tr('Chọn hiệu ứng cuối bài','Choose ending effects')}
        disabled={busy} style={{flex:1,minHeight:48,flexDirection:'row',gap:10,alignItems:'center'}}
        onPress={()=>{setShowScopes(false);fail('');openPicker({key,before:draft,changed})}}>
      <Ionicons name="albums-outline" size={20} color={accent}/>
      <View style={{flex:1}}>
        <Text style={{color:'#faf7ff',fontSize:15,fontWeight:'600'}}>{labels.ending}</Text>
        <Text style={{color:'#c5becd',fontSize:13,marginTop:4}}>{!projected.motion?
          tr('Bật Chuyển động để dùng','Turn on Motion to use'):
          ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off'?
          tr('Tạm dừng theo cài đặt chuyển động hoặc pin','Paused by motion or power settings'):
          !projected.ending?tr('Tắt cả hai · Chọn hiệu ứng','Both off · Choose effects'):
          projected.vocalTail==='off'&&projected.coverEnd==='off'?tr('Không dùng hiệu ứng · Chọn lại','No effects · Choose again'):
          (projected.vocalTail==='curtain'?endNames.curtain:tr('Hết lời: ','Vocals: ')+endNames[projected.vocalTail])+' · '+tr('Hết bài: ','Track: ')+endNames[projected.coverEnd]}</Text>
      </View>
      <Ionicons name="chevron-forward" size={15} color="#aaa4b5"/>
      </Tap>
      <MotionToggle label={labels.ending} value={projected.ending&&projected.motion} disabled={busy||!projected.motion}
        reduce={ambient.reduceMotion} toggle={ending=>{edit({...draft,ending});haptic('selection')}}/>
    </View>
    {!ambient.reduceMotion&&!ambient.lowPower&&previewPhase(projected,prefs)&&
      <Tap style={ui.link} accessibilityRole="button" accessibilityLabel={tr('Xem thử chuyển cảnh','Preview ending')} onPress={()=>{
        content.current?.scrollTo({y:0,animated:false});tryEnding(n=>n+1);
      }}>
        <Ionicons name="play-circle-outline" size={20} color={accent}/>
        <Text style={ui.action}>{tr('Xem thử chuyển cảnh','Preview ending')}</Text>
      </Tap>}
    <Segments names={[tr('Theo bìa','Artwork'),tr('Ấm','Warm'),tr('Lạnh','Cool')]}
      index={['album','warm','cool'].indexOf(projected.tone)} disabled={busy}
      select={i=>edit({...draft,tone:(['album','warm','cool'] as const)[i]})}/>
    <Text style={[ui.rowTitle,{marginTop:10}]}>{labels.seekPreview}</Text>
    <Segments names={[tr('Câu hát','Lyrics'),tr('Thời gian','Time'),tr('Tắt','Off')]}
      index={seekPreviews.indexOf(projected.seekPreview)} disabled={busy}
      select={i=>edit({...draft,seekPreview:seekPreviews[i]})}/>
    <Text style={{fontSize:13,lineHeight:18,color:'#c5becd'}}>{tr(
      projected.style==='FLAGSHIP'&&projected.seekPreview==='lyrics'
        ?'Vạch cao đánh dấu đầu câu hát. Chạm thời gian đã phát để tìm đoạn.'
        :'Chạm thời gian đã phát để tìm câu hát hoặc nhập mốc tua.',
      projected.style==='FLAGSHIP'&&projected.seekPreview==='lyrics'
        ?'Tall ticks mark lyric starts. Tap elapsed time to find a passage.'
        :'Tap elapsed time to find a line or enter a time.')}</Text>
    <Tap style={ui.line} accessibilityRole="button" accessibilityState={{expanded:expandedSources}}
      onPress={()=>showSources(!expandedSources)}>
      <Text style={[ui.action,{flex:1}]}>{tr('Phạm vi từng mục','Sources by setting')}</Text>
      <Ionicons name={expandedSources?'chevron-up':'chevron-down'} color={accent} size={16}/>
    </Tap>
    {expandedSources&&fieldList.map(f=>{
      const hidden=impact(f);
      return <View key={f} style={ui.line}>
       <View style={{flex:1,gap:2}}>
         <Text style={{color:'#f4edf9'}}>{labels[f]} · {values(f,projected)}</Text>
         <Text style={{color:'#bcb5c4',fontSize:13}}>{scopeName(projected.sources[f])}</Text>
         {hidden&&<Text style={{color:'#e5bcaa',fontSize:13}} testID={'style-owner-'+f}>
           {tr('Khi nghe · ','In playback · ')+(hidden.field===f?values(f,playing):tr('Tắt','Off'))+
             ' · '+scopeName(hidden.scope)}
         </Text>}
       </View>
       {draft[f]!==undefined&&btn(tr('Đặt lại ','Reset ')+labels[f],false,()=>{
          const next={...draft};
          delete next[f];
          if(f==='style'&&key==='global')next.style='FLAGSHIP';
          edit(next);
       })}
      </View>;
    })}
    <Text style={ui.section}>{tr('Mẫu của tôi','My presets')}</Text>
    {removed&&btn(tr('Hoàn tác xóa · ','Restore · ')+removed.value.name,false,async()=>{
      if(await save({playerPresets:{...presets,[removed.id]:removed.value}}))remember(undefined);
    })}
    {Object.entries(presets).filter(([,v])=>v?.look&&typeof v.name==='string').map(([id,v])=>
      <View key={id} style={{flexDirection:'row',gap:6}}>
       <View style={{flex:1}}>{btn(v.name,false,()=>edit(snapshotLook(v.look)))}</View>
       {btn(tr('Xóa','Delete'),false,async()=>{const next={...presets};delete next[id];if(await save({playerPresets:next}))remember({id,value:v})})}
      </View>)}
    <View style={{flexDirection:'row',gap:6}}>
      <TextInput editable={!busy} maxLength={36} placeholder={tr('Tên mẫu mới','New preset name')} placeholderTextColor="#aaa" value={name} onChangeText={rename} style={{flex:1,borderRadius:12,padding:12,color:'white',backgroundColor:'#282631'}}/>
      {!!name.trim()&&btn(tr('Lưu mẫu','Save preset'),true,async()=>{
        if(Object.values(presets).some(v=>v?.name===name.trim()))return fail(tr('Tên đã dùng. Hãy chọn tên khác.','Name taken. Choose another.'));
        if(await save({playerPresets:{...presets,[Date.now().toString(36)]:{name:name.trim(),look:snapshotLook(preview)}}}))rename('');
      })}
    </View>
   </View>}

   <View style={ui.line}>
     <Text numberOfLines={2} style={ui.hint}>{tr('Đang dùng · ','Current · ')}{styleName(effective.style,vi)}</Text>
     {(key==='global'||separate)&&<Tap style={ui.link} accessibilityRole="button" disabled={busy}
       onPress={()=>edit(key==='global'?{style:'FLAGSHIP'}:{})}>
       <Ionicons name="refresh-outline" size={16} color={accent}/>
       <Text style={ui.action}>{key==='global'?tr('Mặc định','Default'):tr('Bỏ tùy chỉnh','Reset')}</Text>
     </Tap>}
   </View>
   {!!shadow&&!actual&&<Text style={{color:'#f3cd96'}}>{tr('Đang ưu tiên ','Overridden by ')}{scopeName(effective.source)}</Text>}
   {shadow&&!actual&&!target&&!changed&&btn(tr('Xem thiết lập ưu tiên','View active settings'),false,()=>{select(effective.source);edit(existing(effective.source))})}
   {!target&&currentTrack&&moved&&<Text style={{color:'white'}}>{tr('Đang chỉnh bài đã ghim · ','Editing pinned song · ')}{t?.title}</Text>}
   {!target&&currentTrack&&moved&&btn(tr('Chỉnh bài đang phát','Edit current song'),false,()=>{
    const k='song:'+currentTrack.id;
    repin({track:currentTrack,epoch,row:origin(queue[queueIndex])?.key,playlist:origin(queue[queueIndex])?.playlist});select(k);edit(existing(k));setUndo(undefined);fail('');
   })}

   </ScrollView>
  </View>
  </>}
  <View style={ui.footer}>
    {showScopes&&<ScrollView style={{maxHeight:Math.min(300,height*.39)}} showsVerticalScrollIndicator={false}>
     {scopes.map(([k,n])=><Tap key={k} onPress={()=>changeScope(k)} disabled={busy}
       accessibilityRole="button" accessibilityLabel={scopeLabel(k)} accessibilityState={{selected:key===k}} style={ui.row}>
       <View style={{flex:1,gap:3}}>
         <Text style={{fontSize:16,color:key===k?accent:'#fff'}}>{scopeType(k)}</Text>
         {scopeType(k)!==n&&<Text numberOfLines={2} style={{color:'#bbb6c6'}}>{n}</Text>}
       </View>
       {key===k&&<Ionicons name="checkmark" size={20} color={accent}/>}
     </Tap>)}
    </ScrollView>}
    {/* The Settings sheet already names the one fixed scope in its header. */}
    {!(target?.global&&height<500)&&<Tap accessibilityRole="button" disabled={busy||scopes.length<2} accessibilityState={{expanded:showScopes}}
      accessibilityLabel={tr('Áp dụng cho · ','Apply to · ')+scopeLabel(key)}
      style={ui.line} onPress={()=>setShowScopes(!showScopes)}>
      <Text style={{color:'#c1bacb',fontSize:15}}>{tr('Áp dụng cho','Apply to')}</Text>
      <Text numberOfLines={2} style={{flex:1,textAlign:'right',color:'#fff',fontWeight:'600',fontSize:15}}>{(short||width<=340||fontScale>1.2)&&key===song?scopeName(key):scopeLabel(key)}</Text>
      {scopes.length>1&&<Ionicons name={showScopes?'chevron-up':'chevron-expand'} color={accent} size={18}/>}
    </Tap>}
  {!!error&&<Text accessibilityLiveRegion="polite" style={{color:'#ffbc98'}}>{error}</Text>}
  {!showScopes&&!!affected&&!!actual&&!!t&&<View style={ui.impact}>
    <Ionicons name="information-circle-outline" size={18} color="#efb89e"/>
    <Text testID="style-playback-impact" accessibilityLiveRegion="polite" style={ui.impactText}
      accessibilityLabel={tr('Bài này · ','This song · ')+labels[affected]+': '+result+' · '+scopeLabel(actual.scope)}>
      {tr('Bài này · ','This song · ')+labels[affected]+': '+result+' · '+scopeType(actual.scope)}
    </Text>
  </View>}
  {!showScopes&&(dead?<Text style={{color:'white'}}>{expired?tr('Phiên đã đổi. Chọn bài đang phát.','Session changed. Select current song.'):tr('Playlist đã bị xóa','Playlist deleted')}</Text>:
   changed?btn(Object.keys(draft).length?tr('Áp dụng · ','Apply · ')+scopeName(key):tr('Bỏ tùy chỉnh · ','Reset · ')+scopeName(key),true,async()=>{
     const before=existing(key);
     if(await write(key,draft)){setUndo({key,before,after:draft,fields:changedFields});openPicker(undefined)}
   }):
   !picker&&undo&&undo.key===key?btn(actual?tr('Đã lưu · Hoàn tác','Saved · Undo'):tr('Đã áp dụng · Hoàn tác','Applied · Undo'),false,async()=>{
     if(lookFields.some(f=>existing(key)[f]!==undo.after[f])){
       fail(tr('Tuỳ chỉnh đã đổi. Không hoàn tác để giữ thiết lập mới hơn.','Settings changed. Undo was skipped to keep the newer settings.'));
       setUndo(undefined);
       return;
     }
     if(await write(key,undo.before)){edit(undo.before);setUndo(undefined)}
   }):null)}
  </View>
 </View>
}

function Segments({names,index,select,disabled}:{
  names:string[]; index:number; select:(index:number)=>void; disabled:boolean;
}) {
  return <View style={ui.segments}>
    {names.map((label,i)=><Tap key={label} accessibilityRole="button" accessibilityState={{selected:i===index}}
      disabled={disabled} style={[ui.segment,i===index&&ui.activeSegment]} onPress={()=>select(i)}>
      <Text adjustsFontSizeToFit numberOfLines={1} style={{color:i===index?'#fff':'#c3bdcc',fontWeight:'600'}}>{label}</Text>
    </Tap>)}
  </View>;
}

type ToggleProps={
  label:string; value:boolean; disabled:boolean; reduce:boolean; toggle:(next:boolean)=>void;
};
function MotionToggle(props:ToggleProps) {
  if(Platform.OS==='web')return <WebToggle {...props}/>;
  return <Switch accessibilityLabel={props.label} value={props.value} disabled={props.disabled}
    onValueChange={props.toggle} ios_backgroundColor="#46434d" trackColor={{false:'#46434d',true:'#a67cda'}}/>;
}

// Web pointer capture keeps drags continuous outside the track. A simple click and
// keyboard activation use the button's built-in semantics.
function WebToggle({value, label, disabled, reduce, toggle}:ToggleProps) {
  const [drag,setDrag]=useState<number|null>(null);
  const start=React.useRef<number|null>(null);
  const slid=React.useRef(false);
  const offset=drag??(value?20:0);
  const transition=reduce||drag!==null?'none':'transform 180ms cubic-bezier(.2,.8,.2,1)';
  return React.createElement('button',{
    type:'button',role:'switch','aria-checked':value,'aria-label':label,disabled,
    style:{width:51,height:44,border:0,padding:0,display:'grid',alignItems:'center',
      background:'transparent',cursor:'pointer',touchAction:'pan-y',borderRadius:18},
    onPointerDown:(event:React.PointerEvent<HTMLButtonElement>)=>{
      if(event.button!==0||!event.isPrimary)return;
      event.currentTarget.setPointerCapture(event.pointerId);
      start.current=event.clientX;
      slid.current=false;
    },
    onPointerMove:(event:React.PointerEvent<HTMLButtonElement>)=>{
      if(start.current===null||!event.isPrimary)return;
      const delta=event.clientX-start.current;
      if(Math.abs(delta)>3)slid.current=true;
      if(slid.current)setDrag(Math.min(20,Math.max(0,(value?20:0)+delta)));
    },
    onPointerCancel:()=>{start.current=null;setDrag(null);slid.current=false;},
    onPointerUp:(event:React.PointerEvent<HTMLButtonElement>)=>{
      if(start.current===null||!event.isPrimary)return;
      const next=(value?20:0)+event.clientX-start.current>10;
      start.current=null;
      setDrag(null);
      if(slid.current&&next!==value)toggle(next);
    },
    onClick:(event:React.MouseEvent)=>{
      if(!slid.current||event.detail===0)toggle(!value);
      slid.current=false;
    },
  },React.createElement('span',{style:{
    display:'block',padding:2,width:51,height:31,boxSizing:'border-box',borderRadius:16,
    backgroundColor:offset>=10?'#a67cda':'#46434d',transition:reduce?'none':'background-color 150ms',
  }},React.createElement('span',{style:{display:'block',width:27,height:27,borderRadius:14,
    background:'white',boxShadow:'0 1px 4px #0005',transform:'translateX('+offset+'px)',transition}})));
}

const ui=StyleSheet.create({
  root:{flex:1,backgroundColor:'#111015',paddingBottom:4},
  heading:{flexDirection:'row',alignItems:'center',minHeight:52,gap:10,marginBottom:10},
  workspace:{flex:1,minHeight:0},
  workspaceSplit:{flexDirection:'row',alignItems:'stretch',gap:15},
  sampleAside:{width:'36%',maxWidth:240,alignSelf:'flex-start'},
  tuning:{flex:1,minWidth:0,minHeight:0},

  title:{color:'white',fontSize:24,fontWeight:'700',letterSpacing:-.7,flex:1},
  close:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:'#ffffff11'},
  line:{minHeight:48,flexDirection:'row',alignItems:'center',gap:9,justifyContent:'space-between'},
  section:{fontSize:19,color:'white',fontWeight:'700',letterSpacing:-.35,flexShrink:1},
  link:{minHeight:44,flexDirection:'row',alignItems:'center',gap:6},
  action:{color:accent,fontSize:14,fontWeight:'600'},
  group:{backgroundColor:'#ffffff0a',borderRadius:10,marginTop:14,paddingHorizontal:12},
  rule:{height:StyleSheet.hairlineWidth,backgroundColor:'#ffffff21',marginLeft:33},
  row:{minHeight:56,gap:12,flexDirection:'row',alignItems:'center',paddingVertical:4},
  rowTitle:{color:'#f5f2f9',flex:1,fontSize:16,fontWeight:'500'},
  hint:{flex:1,color:'#ada6b8',fontSize:13},
  button:{minHeight:46,paddingHorizontal:14,alignItems:'center',justifyContent:'center',borderRadius:16,backgroundColor:'#292831'},
  buttonText:{fontSize:15,color:'#f5f2f9',fontWeight:'600',textAlign:'center'},
  primary:{backgroundColor:accent},dark:{color:'#1c1327'},
  impact:{flexDirection:'row',gap:7,alignItems:'flex-start',borderRadius:11,backgroundColor:'#9a584522',
    paddingHorizontal:8,paddingVertical:5},
  impactText:{flex:1,color:'#f5cabc',fontSize:13,lineHeight:17},
  footer:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'#ffffff29',paddingTop:4,gap:5},
  segments:{flexDirection:'row',marginTop:14,borderRadius:14,padding:3,backgroundColor:'#211f28'},
  segment:{flex:1,minHeight:42,alignItems:'center',justifyContent:'center',borderRadius:11},
  activeSegment:{backgroundColor:'#45414e'},
});
