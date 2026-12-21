import React,{useEffect,useRef,useState} from 'react';
import {Animated,Easing,KeyboardAvoidingView,Platform,Pressable,ScrollView,StyleSheet as S,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import Svg,{Circle,Path} from 'react-native-svg';
import {LinearGradient} from 'expo-linear-gradient';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {ArtworkImage} from '../ArtworkImage';
import {serif} from './PlayerStylePreview';
import {useDjAppearance,useDjForeground,useDjScreenReader} from '../screens/useDjAppearance';
import {DjMiu} from '../screens/DjMiu';
import {formatTimeSec} from '../HolySicIcons';
import type {MiuSetController} from '../../hooks/useMiuSet';
import type {Track} from '../../types/music';
import {hasWords,normalized,plainDirection,songKey,takeKey,whyThisTake,type SetArc} from '../../services/ai-dj/miuSet';

type Icon=React.ComponentProps<typeof Ionicons>['name'];
type Props={set:MiuSetController;motion:boolean};
const ink='#fbf6e8',sub='#b8c0c3',gold='#ffda8e',dim='#819298',warn='#ffc7ad',paper='#101820';
const arcNames:Record<SetArc,string[]>={orbit:['Đi một vòng','Round trip'],close:['Gần bài này','Stay close'],roam:['Đổi gió','Branch out']};
const number=(i:number)=>String(i+1).padStart(2,'0');
const caption=(t:Track)=>[t.artist,t.album].filter(Boolean).join('  ·  ');
function Stamp({item,side=42}:{item:Track;side?:number}){
  return <ArtworkImage source={{uri:item.artworkUrl}} fallbackSeed={item.title+item.artist}
    style={{width:side,height:side,borderRadius:6,backgroundColor:'#304450'}}/>;
}
function IconTap({icon,label,id,press,hot,disabled}:{icon:Icon;label:string;id:string;press:()=>void;hot?:boolean;disabled?:boolean}){
  return <Pressable testID={'miu-set-'+id} accessibilityRole="button" accessibilityLabel={label}
    style={({pressed})=>[s.icon,(pressed||disabled)&&s.dim]} disabled={disabled} onPress={press}>
    <Ionicons name={icon} size={21} color={hot?gold:ink}/>
  </Pressable>;
}
function Button({label,press,id,minor,disabled}:{label:string;press:()=>void;id:string;minor?:boolean;disabled?:boolean}){
  return <Pressable testID={'miu-set-'+id} accessibilityRole="button" accessibilityState={{disabled:!!disabled}}
    disabled={disabled} onPress={press} style={({pressed})=>[s.button,!minor&&s.primary,(disabled||pressed)&&s.dim]}>
    <Text style={[s.text,{color:minor?ink:paper,textAlign:'center',fontWeight:'700'}]}>{label}</Text>
  </Pressable>;
}
function Option({id,label,detail,yes,toggle}:{id:string;label:string;detail:string;yes:boolean;toggle:()=>void}){
  return <Pressable testID={'miu-set-'+id} accessibilityRole="switch" accessibilityState={{checked:yes}} onPress={toggle}
    style={({pressed})=>[s.option,pressed&&s.dim]}>
    <View style={{flex:1}}><Text style={s.text}>{label}</Text><Text style={s.help}>{detail}</Text></View>
    <View style={[s.switch,yes&&{backgroundColor:gold,alignItems:'flex-end'}]}><View style={s.thumb}/></View>
  </Pressable>;
}
function Face({motion,phase,size=44}:{motion:boolean;phase:'mix'|'listening'|'complete'|'search';size?:number}){
  const a=useDjAppearance(),front=useDjForeground(),reader=useDjScreenReader();
  return a.ready&&!a.failed&&a.mascot?<DjMiu action={phase} size={size} animate={motion&&front&&!reader}/>:
    <Ionicons name="disc-outline" size={size*.78} color={gold}/>;
}

/** The staff denotes positions, not predicted sound features. Miu follows
 * the verified playing slot, including after a lock-screen skip. */
function Score({count,at,arc,motion,done}:{count:number;at:number;arc:SetArc;motion:boolean;done:boolean}){
  const n=Math.max(1,count),pos=Array.from({length:n+1},(_,i)=>{
    const x=21+278*i/n;
    const y=arc==='close'?27+5*Math.cos(i/n*Math.PI*2):arc==='roam'?40-25*i/n:39-25*Math.sin(i/n*Math.PI);
    return {x,y};
  });
  const path=pos.reduce((p,{x,y},i)=>i?p+' C'+((pos[i-1].x+x)/2)+' '+pos[i-1].y+' '+((pos[i-1].x+x)/2)+' '+y+' '+x+' '+y:'M'+x+' '+y,'');
  const now=pos[Math.min(n,Math.max(at,0))];
  const win=useWindowDimensions(),insets=useSafeAreaInsets();
  const width=Math.max(60,Math.min(540,win.width-insets.left-insets.right)-36);
  const aimX=width*now.x/320-23,aimY=Math.max(0,now.y-18);
  const [cursor]=useState(()=>new Animated.ValueXY({x:aimX,y:aimY}));
  const front=useDjForeground(),reader=useDjScreenReader();
  const animate=motion&&front&&!reader;
  useEffect(()=>{
    const toValue={x:aimX,y:aimY};
    if(!animate){cursor.setValue(toValue);return;}
    const travel=Animated.timing(cursor,{toValue,duration:430,easing:Easing.out(Easing.cubic),
      useNativeDriver:Platform.OS!=='web',isInteraction:false});
    travel.start();return ()=>travel.stop();
  },[cursor,aimX,aimY,animate]);
  return <View style={{height:68,marginVertical:4}} pointerEvents="none" importantForAccessibility="no-hide-descendants">
    <Svg height={58} width="100%" viewBox="0 0 320 58" preserveAspectRatio="none" style={{position:'absolute',bottom:0}}>
      {[-7,-3.5,0,3.5,7].map(shift=><Path key={shift} d={path} transform={'translate(0 '+shift+')'} fill="none"
        stroke={shift===0?gold:'#ffdc9f'} opacity={shift===0?.82:.21} strokeWidth={shift===0?1.25:.7}/>)}
      {pos.map(({x,y},i)=><Circle key={i} cx={x} cy={y} r={i===at?7:4} fill={i<=at?gold:paper} stroke={gold} strokeWidth={1.6}/>)}
    </Svg>
    <Animated.View style={{position:'absolute',top:0,left:0,transform:cursor.getTranslateTransform()}}>
      <Face motion={motion} phase={done?'complete':'mix'} size={46}/>
    </Animated.View>
  </View>;
}

export function MiuSetRow({set:c,motion}:Props){
  if(!c.enabled)return null;
  const vi=c.m.prefs.language==='vi',j=c.j;
  return <Pressable testID="miu-set-open" accessibilityRole="button" onPress={c.open} style={({pressed})=>[s.door,pressed&&s.dim]}>
    <Face phase={c.recap?'complete':j?'listening':'mix'} motion={motion} size={33}/>
    <View style={{flex:1}}>
      <Text style={[s.text,{fontWeight:'700',fontSize:14}]}>{c.recap?(vi?'Nhìn lại set nhạc':'Your set recap'):
        j?(vi?'Set cùng Miu':'Miu live set')+'  ·  '+j.played+'/'+j.total:(vi?'Set nhạc cùng Miu':'A set with Miu')}</Text>
      {!j&&!c.recap&&<Text style={s.hint}>{vi?'Chọn hướng đi, đổi ngay lúc nghe':'Steer the next tracks as you listen'}</Text>}
    </View><Ionicons name="chevron-forward" color={gold} size={18}/>
  </Pressable>;
}

function TrailRow({track,place,reason,strike=false,press,trailing,id,was}:{
  track:Track;place:string;reason?:string;strike?:boolean;press?:()=>void;trailing?:React.ReactNode;id:string;was?:Track;
}){
  const info=<><Text style={[s.place,strike&&s.dim]}>{place}</Text><Stamp item={track}/>
    <View style={{flex:1,gap:2}}>
      <Text style={[s.text,{fontWeight:'600'},strike&&s.dim]} numberOfLines={id.startsWith('pick-')?undefined:2}>{track.title}</Text>
      <Text style={s.small} numberOfLines={id.startsWith('pick-')?undefined:2}>{caption(track)}{track.durationSec>0&&!track.durationEstimated?'  ·  '+formatTimeSec(track.durationSec):''}</Text>
      {!!was&&<Text style={[s.hint,{textDecorationLine:'line-through'}]} numberOfLines={1}>{was.title} · {was.artist}</Text>}
      {!!reason&&<Text style={[s.hint,{color:strike?sub:gold}]} numberOfLines={2}>{reason}</Text>}
    </View></>;
  return <View style={s.line} testID={'miu-set-item-'+id}>
    {press?<Pressable accessibilityRole="button" testID={'miu-set-track-'+id} onPress={press}
      style={({pressed})=>[s.cells,pressed&&s.dim]}>{info}</Pressable>:<View style={s.cells}>{info}</View>}
    {trailing}
  </View>;
}
function PickTake({set:c,slot,back}:{set:MiuSetController;slot:number;back:()=>void}){
  const vi=c.m.prefs.language==='vi',d=c.draft!;
  const [text,search]=useState(''),[limit,more]=useState(16);
  const selected=d.tracks[slot];
  const rows=d.pool.filter(t=>!text.trim()||normalized([t.title,t.album,t.artist,t.genre].join(' ')).includes(normalized(text)));
  return <>
    <Text style={s.heading}>{vi?'Đổi bài số ':'Replace track '}{slot+(c.j?.played??0)+1}</Text>
    <Text style={s.help}>{vi?'Chạm vào bản muốn ghim ở vị trí này. Bản đã có trong set sẽ đổi chỗ.':'Pin a take to this slot. A take already in this set will swap places.'}</Text>
    <TextInput testID="miu-set-find" style={s.input} placeholder={vi?'Tên bài, nghệ sĩ, album…':'Song, artist, album…'}
      placeholderTextColor={sub} onChangeText={search} value={text} accessibilityLabel={vi?'Tìm trong set':'Find a take'}/>
    {rows.slice(0,limit).map((t,i)=>{
      const old=d.tracks.findIndex(row=>songKey(t)===songKey(row));
      const pinned=old!==-1&&d.pins.has(old+(c.j?.played??0))&&old!==slot;
      return <TrailRow track={t} id={'pick-'+i} key={songKey(t)} place={old===-1?'':number(old+(c.j?.played??0))}
        press={pinned?undefined:()=>{c.swap(slot,t);back();}}
        reason={pinned?(vi?'Đã ghim ở vị trí khác':'Pinned elsewhere'):takeKey(t)===takeKey(selected)?(vi?'Đang chọn':'Selected'):undefined}
        trailing={!pinned?<Ionicons name="add" size={20} color={gold}/>:null}/>;
    })}
    {!rows.length&&<Text style={s.help}>{vi?'Không có bản phù hợp.':'No matching takes.'}</Text>}
    {rows.length>limit&&<Button minor id="more" label={vi?'Thêm bài':'More'} press={()=>more(n=>n+16)}/>}
  </>;
}
function Ask({set:c}:{set:MiuSetController}){
  const vi=c.m.prefs.language==='vi';
  const [brief,type]=useState(''),[show,open]=useState(false);
  const last=useRef(c.draft?.direction);
  useEffect(()=>{
    if(last.current!==c.draft?.direction){last.current=c.draft?.direction;open(false);type('');}
  },[c.draft?.direction]);
  if(!c.target)return null;
  return <View>
    <Pressable accessibilityRole="button" accessibilityState={{expanded:show}} testID="miu-set-ask" onPress={()=>{c.pauseRequest();open(!show);}} style={s.flexLine}>
      <Ionicons name="chatbubble-ellipses-outline" color={gold} size={16}/>
      <Text style={[s.small,{flex:1,color:gold}]}>{vi?'Nói với Miu theo cách của bạn':'Give Miu your own direction'}</Text>
      <Ionicons name={show?'chevron-up':'chevron-down'} color={sub} size={15}/>
    </Pressable>
    {show&&<>
      <TextInput testID="miu-set-brief" accessibilityLabel={vi?'Lời nhắn gửi Miu':'Direction for Miu'} value={brief} onChangeText={type} editable={!c.request}
        multiline maxLength={280} style={s.input} placeholderTextColor={sub} placeholder={vi?'Ví dụ: Đổi gió, ưu tiên jazz, tránh piano':'Try: branch out, more jazz, no piano'}/>
      <Text style={s.help}>{vi?'Chỉ gửi lời nhắn tới ':'Send only this text to '}{c.target.label}{vi?'. Bài hát được chọn trên máy.':'. Tracks stay on this device.'}</Text>
      <Button minor id="send" disabled={!c.request&&!brief.trim()} press={()=>c.request?c.pauseRequest():void c.direct(brief)}
        label={c.request?(vi?'Dừng':'Cancel'):(vi?'Gửi để xem trước':'Send for preview')}/>
    </>}
  </View>;
}

function Alert({set:c}:{set:MiuSetController}){
  const v=c.m.prefs.language==='vi';
  const key=c.stale?'changed':c.notice;
  if(!key||key==='saved'||key==='turn')return null;
  const lines={
    changed:['Bài đang phát hoặc hàng chờ đã đổi. Xem lại trước khi xếp.','Playback or queue changed. Review again.'],
    blocked:['Chưa thể xếp. Kiểm tra phát ngẫu nhiên, lặp, hẹn giờ và nguồn âm thanh.','Check shuffle, repeat, sleep timer and audio source.'],
    invalid:['Không đọc được một bản đã chọn. Hãy chọn bản khác hoặc tải lại.','A chosen take is unavailable. Pick another or download again.'],
    unchanged:['Các bản hiện tại vẫn phù hợp nhất. Chạm vào một bài để tự đổi.','The current picks still fit best. Tap a track to replace it.'],
    kept:['Hãy bỏ ghim trước khi đổi vị trí này.','Release that pin before changing this slot.'],
    noSwap:['Chưa có bản thay tốt hơn. Phần còn lại vẫn giữ nguyên.','No better swap. The rest stays as planned.'],
    manual:['Đã khôi phục thứ tự trước khi đổi.','Previous order restored.'],
    failed:['Miu chưa hiểu được lời nhắn. Bản xếp bên dưới chưa đổi.','Miu could not use that cue. The draft did not change.']
  };
  return <Text style={[s.help,{color:warn,marginVertical:8}]} accessibilityLiveRegion="polite" testID="miu-set-notice">{lines[key][v?0:1]}</Text>;
}

function Draft({set:c,motion,pick}:Props&{pick:(i:number)=>void}){
  const d=c.draft!,vi=c.m.prefs.language==='vi',anchor=d.anchor,j=c.j,n=j?.played??0,dir=d.direction;
  const useHeart=c.history;
  const max=Math.min(d.pool.length,8-n);
  const [chooseCount,lengths]=useState(false);
  const endStop=d.end==='stop';
  const changed=j?Math.max(0,j.remaining.length-d.tracks.length)+d.tracks.reduce((r,t,i)=>r+(!j.remaining[i]||takeKey(j.remaining[i])!==takeKey(t)?1:0),0):0;
  const duration=d.tracks.every(t=>t.durationSec>0&&!t.durationEstimated)?Math.round(d.tracks.reduce((sum,t)=>sum+t.durationSec,0)/60):0;
  return <View testID="miu-set-draft">
    <Text style={s.heading}>{j?(vi?'Rẽ hướng':'Change course'):(vi?'Set nhạc cùng Miu':'A set with Miu')}</Text>
    {!d.pool.length?<>
      <Text style={s.help}>{vi?'Hãy thêm bài vào hàng chờ hoặc tải về ít nhất một bài khác. Miu sẽ không tự tìm bản thay thế trên mạng.':'Queue or download at least one other track. No online version is substituted.'}</Text>
      <Button minor id="refresh" label={vi?'Đọc lại kho nhạc':'Refresh tracks'} press={c.start}/>
    </>:<>
      <Score arc={dir.arc} count={d.tracks.length} at={0} motion={motion} done={false}/>
      <View style={s.tabs}>{(['orbit','close','roam'] as SetArc[]).map(arc=><Pressable key={arc} accessibilityRole="button"
        testID={'miu-set-arc-'+arc} accessibilityState={{selected:arc===dir.arc}} disabled={c.stale||c.busy}
        onPress={()=>c.modify({direction:plainDirection(arc)})} style={[s.tab,dir.arc===arc&&s.selected]}>
        <Text style={[s.tabText,dir.arc===arc&&{color:gold,fontWeight:'700'}]}>{arcNames[arc][vi?0:1]}</Text>
      </Pressable>)}</View>
      <Text style={s.help}>{dir.arc==='roam'?(vi?'Đi xa hơn với nhiều nghệ sĩ khác nhau.':'Explore a wider range of artists.'):dir.arc==='close'?(vi?'Tìm nét chung với bài đang phát qua nghệ sĩ, album và thể loại.':'Follow the current artist, album and genre.'):
        (d.tracks.length<3?(vi?'Bắt đầu từ bài đang nghe.':'Start with this track.'):(vi?'Bắt đầu từ bài quen, thử điều mới rồi quay về.':'Start close, explore, then find a way home.'))}</Text>
      <View style={[s.flexLine,{minHeight:38,flexWrap:'wrap'}]}>
        <Text testID="miu-set-source-label" style={[s.small,{flexGrow:1,minWidth:110,flexShrink:1}]}>{d.source==='queue'?(vi?'Chỉ xếp lại hàng chờ':'Your queue only'):(vi?'Từ nhạc trên máy':'From this device')}</Text>
        {!j&&d.otherCount>0&&<Pressable testID="miu-set-source" accessibilityRole="button" style={s.flexLine}
          disabled={c.busy||c.stale||c.request} onPress={c.switchSource}>
          <Ionicons name="swap-horizontal" color={gold} size={16}/><Text style={[s.small,{color:gold}]}>{d.source==='queue'?(vi?'Dùng kho máy':'Use device'):(vi?'Dùng hàng chờ':'Use queue')}</Text>
        </Pressable>}
      </View>
      <Ask set={c}/>
      {!!(dir.avoid||dir.bias||dir.length!=='any')&&<Text style={[s.small,{color:gold}]} testID="miu-set-direction">
        {[dir.bias&&(vi?'Ưu tiên ':'Prefer ')+dir.bias,dir.avoid&&(vi?'Tránh ':'Avoid ')+dir.avoid,
          dir.length==='short'&&(vi?'Bài ngắn':'Short tracks'),dir.length==='long'&&(vi?'Bài dài':'Long tracks')].filter(Boolean).join('  ·  ')}
      </Text>}
      <Alert set={c}/>
      {d.unmatched&&<Text style={s.help}>{vi?'Không tìm thấy ưu tiên này. Chỉ hiển thị các lựa chọn khác.':'Preference unavailable. Showing alternatives only.'}</Text>}
      <View style={s.flexLine}>
        <Pressable testID="miu-set-length" style={[s.flexLine,{flex:1}]} accessibilityRole="button" accessibilityState={{expanded:chooseCount}}
          accessibilityLabel={vi?'Đổi số bài':'Change track count'} disabled={c.stale||c.busy} onPress={()=>lengths(!chooseCount)}>
          <Text style={[s.eyebrow,{flexShrink:1}]}>{d.tracks.length+(vi?' BÀI':' TRACKS')+(duration?'  /  '+duration+(vi?' PHÚT':' MIN'):'')}</Text>
          <Ionicons name={chooseCount?'chevron-up':'chevron-down'} color={gold} size={13}/>
        </Pressable>
        {!j&&[...new Set([3,5,8].map(size=>Math.min(size,max)))].map(size=>
          <Pressable accessibilityRole="button" accessibilityLabel={size+(vi?' bài':' tracks')} accessibilityState={{selected:d.count===size}}
            key={size} testID={'miu-set-size-'+size} style={s.size} onPress={()=>c.modify({count:size})}>
            <Text style={[s.text,d.count===size?{color:gold,fontWeight:'900'}:{color:sub}]}>{size}</Text>
          </Pressable>)}
        <IconTap icon="shuffle-outline" id="reroll" label={vi?'Xếp lại, giữ bài đã ghim':'Shuffle unpinned tracks'} press={()=>c.modify({},true)}/>
      </View>
      {chooseCount&&<View style={{flexDirection:'row',flexWrap:'wrap',marginBottom:8}}>
        {Array.from({length:max},(_,i)=>i+1).map(size=><Pressable key={size} testID={'miu-set-count-'+size}
          accessibilityRole="button" accessibilityState={{selected:d.count===size}}
          style={[s.icon,{width:44},d.count===size&&s.selected]} onPress={()=>{c.modify({count:size});lengths(false);}}>
          <Text style={[s.text,d.count===size&&{color:gold}]}>{size}</Text>
        </Pressable>)}
      </View>}
      {d.tracks.map((t,i)=>{
        const pinned=d.pins.has(n+i),was=j?.remaining[i];
        return <TrailRow track={t} id={''+i} key={takeKey(t)} place={number(i+n)}
          press={!c.busy&&!c.request&&!c.stale?()=>pick(i):undefined}
          reason={pinned?(vi?'Giữ bài này':'Pinned'):whyThisTake(t,anchor,useHeart&&c.m.isLiked(t.id,t),dir,vi)}
          was={was&&takeKey(was)!==takeKey(t)?was:undefined}
          trailing={<IconTap icon={pinned?'pin':'pin-outline'} hot={pinned} label={(pinned?(vi?'Bỏ ghim ':'Unpin '):(vi?'Ghim ':'Pin '))+t.title}
            press={()=>c.pin(i)} id={'pin-'+i} disabled={c.busy||c.request||c.stale}/>}/>;
      })}
      {!d.tracks.length?<Text style={s.help}>{vi?'Không còn bài phù hợp. Thử chọn hướng khác.':'No matching takes. Try another direction.'}</Text>:
        <Text style={[s.hint,{marginVertical:8}]}>{j?(vi?'Sẽ thay '+changed+' vị trí. Bài đang nghe vẫn tiếp tục.':changed+' changes. Current track continues.'):(vi?'Chạm tên bài để thay bản, ghim để giữ đúng vị trí.':'Tap a track to replace it, pin to hold its place.')}</Text>}
      {!!dir.avoid&&d.tracks.some(t=>hasWords(t,dir.avoid))&&<Text style={[s.hint,{color:warn}]}>{vi?'Bài tự chọn hoặc ghim được giữ dù trùng mục tránh.':'Your manual picks override exclusions.'}</Text>}
      <Option id="auto" yes={d.auto} toggle={()=>c.modify({auto:!d.auto})} label={vi?'Điều chỉnh khi bỏ qua':'Adapt to early skips'}
        detail={vi?'Bỏ qua trước nửa bài, Miu sẽ tìm bản khác thay cho các bài cùng nghệ sĩ phía sau, trừ bài đã ghim. Chỉ trong set này.':'An early skip lets Miu replace upcoming unpinned tracks by that artist. This set only.'}/>
      <Option id="end" yes={endStop} toggle={()=>c.modify({end:endStop?'return':'stop'})} label={vi?'Dừng khi hết set':'Stop at the end'}
        detail={endStop?(vi?'Tạm dừng trước khi về hàng chờ.':'Pause before your original queue.'):(vi?'Xong set, nghe tiếp phần còn lại của hàng chờ.':'Return to the rest of your queue.')}/>
      <Text style={s.hint}>{(d.source==='queue'?(vi?'Không thêm bài mới. Phát trực tuyến có thể dùng dữ liệu':'No new tracks. Streaming may use data'):(vi?'Từ bản tải về và tệp trên máy':'From downloads and local files'))+(useHeart?(vi?', có xét lượt thích.':', including likes.'):'.')}
        {!!c.preview?.borrowed&&(vi?' Dùng lại '+c.preview.borrowed+' lượt sẵn có, không thêm trùng.':' Reuses '+c.preview.borrowed+' queued slots.')}</Text>
    </>}
  </View>;
}

function Live({set:c,motion}:Props){
  const run=c.j!,vi=c.m.prefs.language==='vi',g=c.guide;
  const after=run.end==='stop'?undefined:run.tail[0];
  return <View testID="miu-set-live">
    <Text style={s.heading}>{arcNames[g?.direction.arc??'orbit'][vi?0:1]}</Text>
    <Text style={s.help}>{run.played?(vi?'Bài ':'Track ')+run.played+' / '+run.total:
      (vi?'Set bắt đầu sau bài đang phát.':'Starts after the current track.')}</Text>
    <Score count={run.total} at={run.played} arc={g?.direction.arc??'orbit'} motion={motion} done={false}/>
    {!!c.reaction&&<View testID="miu-set-adapted" style={s.event}>
      <Text style={[s.text,{color:gold}]} accessibilityLiveRegion="polite">{vi?'Vừa bỏ qua sớm, Miu đổi hướng':'Miu adjusted after your skip'}</Text>
      {c.reaction.after.map((t,i)=>takeKey(t)!==takeKey(c.reaction!.before[i])?<Text key={t.id} style={s.help}>{c.reaction!.before[i].title} → {t.title}</Text>:null)}
      <Button id="undo" minor press={c.undo} label={vi?'Hoàn tác':'Undo'}/>
    </View>}
    <Alert set={c}/>
    {!!run.remaining.length&&<Text style={s.eyebrow}>{vi?'TIẾP THEO':'UP NEXT'}</Text>}
    {run.remaining.map((t,i)=><TrailRow key={takeKey(t)} track={t} place={number(i+run.played)} id={'live-'+i}
      reason={g?.pins.has(i+run.played)?(vi?'Đã ghim':'Pinned'):g?whyThisTake(t,g.anchor,c.history&&c.m.isLiked(t.id,t),g.direction,vi):undefined}/>)}
    <Text style={[s.help,{marginVertical:14}]}>{run.end==='stop'?(vi?'Dừng khi hết set.':'Stops at the end.'):after?
      (vi?'Sau set, trở về: ':'Back to: ')+after.title+' · '+after.artist:(vi?'Set ở cuối hàng chờ.':'The set is last in your queue.')}</Text>
    {!!g?.auto&&<Text style={s.small}>{vi?'Tự điều chỉnh khi bỏ qua sớm đang bật.':'Adapting to early skips.'}</Text>}
    {!!run.played&&<Text style={[s.eyebrow,{marginTop:18}]}>{vi?'TRONG SET':'IN THIS SET'}</Text>}
    {run.tracks.slice(0,run.played).map((t,i)=><TrailRow key={takeKey(t)} track={t} id={'past-'+i} place={number(i)}
      strike={run.skips.includes(i)||run.failed.includes(i)}
      reason={run.failed.includes(i)?(vi?'Không phát được':'Unavailable'):run.skips.includes(i)?(vi?'Bỏ qua sớm':'Skipped early'):
        i===run.played-1?(vi?'Hiện tại':'Now'):undefined}/>)}
  </View>;
}

function Recap({set:c,motion}:Props){
  const row=c.recap!,vi=c.m.prefs.language==='vi';
  const takes=row.tracks.slice(0,row.played);
  const [picked,choose]=useState(()=>new Set(c.receipt?.selection??takes.filter((_,i)=>!row.failed.includes(i)&&!row.skips.includes(i)).map(takeKey)));
  const [title,type]=useState(c.receipt?.title??((vi?'Cùng Miu · ':'With Miu · ')+arcNames[c.guide?.direction.arc??'orbit'][vi?0:1]));
  const status=c.receipt?.status;
  const blocked=!!status&&status!=='failed';
  return <View testID="miu-set-recap">
    <Text style={s.heading}>{row.reason==='finished'?(vi?'Hết một vòng':'That’s a wrap'):(vi?'Set đã khép lại':'Your set ended')}</Text>
    <Text style={s.help}>{row.reason==='changed'?(vi?'Hàng chờ đã đổi. Miu nhường quyền xếp nhạc cho bạn.':'Your queue changed. Miu stepped aside.'):
      row.reason==='unavailable'?(vi?'Không còn bản phát được.':'No available takes remain.'):
      takes.length?(vi?'Chọn những bản bạn muốn giữ lại.':'Which takes would you keep?'):(vi?'Set dừng trước bài đầu tiên.':'Stopped before the first track.')}</Text>
    <Score arc={c.guide?.direction.arc??'orbit'} at={row.played} count={row.total} motion={motion} done/>
    {takes.map((t,i)=>{
      const failed=row.failed.includes(i),done=picked.has(takeKey(t)),skipped=row.skips.includes(i);
      const toggle=()=>choose(old=>{const next=new Set(old);if(done)next.delete(takeKey(t));else next.add(takeKey(t));return next;});
      return <TrailRow key={takeKey(t)} id={'keep-'+i} place={number(i)} track={t} press={!blocked&&!failed?toggle:undefined}
        strike={failed||skipped} reason={failed?(vi?'Không phát được':'Unavailable'):skipped?(vi?'Bạn bỏ qua sớm':'Skipped early'):undefined}
        trailing={failed?undefined:<IconTap id={'check-'+i} label={t.title} press={toggle} disabled={blocked}
          icon={done?'checkmark-circle':'ellipse-outline'} hot={done}/>}/>;
    })}
    {!!takes.length&&status!=='done'&&status!=='unknown'&&<>
      <TextInput testID="miu-set-name" style={s.input} accessibilityLabel={vi?'Tên playlist mới':'New playlist name'}
        value={title} onChangeText={type} maxLength={80} editable={!blocked}/>
      <Button id="save" disabled={!picked.size||!title.trim()||blocked} label={vi?'Lưu '+picked.size+' bài thành playlist':'Save '+picked.size+' as a playlist'} press={()=>void c.keepTakes(title,picked)}/>
    </>}
    {!!status&&status!=='working'&&<Text style={s.text} testID="miu-set-saved" accessibilityLiveRegion="polite">{status==='done'?(vi?'Đã lưu vào Thư viện. ':'Saved to Library. ')+c.receipt!.title:
      status==='unknown'?(vi?'Chưa xác nhận. Kiểm tra Thư viện trước khi lưu lại.':'Unconfirmed. Check Library before saving again.'):
      (vi?'Chưa lưu được. Hãy thử lại.':'Could not save. Try again.')}</Text>}
  </View>;
}

export function MiuSetPanel({set:c,motion}:Props){
  const vi=c.m.prefs.language==='vi',track=c.m.currentTrack!;
  const [slot,pick]=useState<number>();
  const inset=useSafeAreaInsets(),win=useWindowDimensions(),body=useRef<ScrollView>(null);
  const compact=win.height<440;
  const id=c.j?'live':c.recap?'recap':'review';
  useEffect(()=>{body.current?.scrollTo({y:0,animated:false});},[id,!!c.draft,slot,c.j?.played]);
  useEffect(()=>{if(c.stale||!c.draft)pick(undefined);},[c.stale,!!c.draft]);
  const inPicker=slot!==undefined&&c.draft?.tracks[slot]&&!c.stale;
  const disabled=c.m.shuffle||c.m.repeatMode!=='OFF'||c.m.sleepActive||c.m.sleepEndOfTrack;
  const back=()=>inPicker?pick(undefined):c.close();
  return <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={[S.absoluteFill,s.sheet,
    {paddingTop:Math.max(7,inset.top),paddingBottom:Math.max(8,inset.bottom),paddingLeft:inset.left,paddingRight:inset.right}]}>
    <LinearGradient pointerEvents="none" style={S.absoluteFill} colors={['#233844','#101820','#0d1217']} locations={[0,.53,1]}/>
    <View style={s.page}>
      <View style={s.bar}>
        <IconTap id="close" icon={inPicker?'chevron-back':'chevron-down'} label={vi?'Quay lại':'Back'} press={back}/>
        <View style={{flex:1}}>
          <Text style={s.eyebrow} numberOfLines={1}>{c.m.isBuffering?(vi?'ĐANG TẢI':'LOADING'):c.m.isPlaying?(vi?'ĐANG PHÁT':'NOW PLAYING'):(vi?'ĐANG DỪNG':'PAUSED')}</Text>
          <Text style={s.text} numberOfLines={1}>{track.title}</Text>
        </View>
        <IconTap id="toggle" icon={c.m.isBuffering||c.m.isPlaying?'pause':'play'} label={vi?'Phát hoặc tạm dừng':'Play or pause'} press={c.m.togglePlay}/>
        <IconTap id="next" icon="play-skip-forward" label={vi?'Bài tiếp theo':'Next track'} press={c.m.playNext}/>
      </View>
      <ScrollView ref={body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        contentContainerStyle={{paddingTop:compact?8:18,paddingBottom:20}} style={{flex:1}}>
        {inPicker?<PickTake set={c} slot={slot!} back={()=>pick(undefined)}/>:c.draft?<Draft set={c} motion={motion} pick={pick}/>:
          c.j?<Live set={c} motion={motion}/>:c.recap?<Recap key={c.recap.id} set={c} motion={motion}/>:null}
      </ScrollView>
      {!inPicker&&<View style={s.footer}>
        {c.draft?<>
          {!!disabled&&<Text style={[s.help,{color:warn}]}>{vi?'Cần tắt ngẫu nhiên, lặp và hẹn giờ trước.':'Turn off shuffle, repeat and sleep first.'}</Text>}
          <View style={s.buttons}>
            {!!c.j&&<Button minor id="cancel" label={vi?'Bỏ qua':'Cancel'} press={c.cancel} disabled={c.busy}/>}
            {c.stale||c.notice==='invalid'?<Button id="reload" press={c.start} label={vi?'Xem lại':'Refresh'}/>:
              <Button id="apply" disabled={!!disabled||!c.preview||c.busy||c.request} press={c.apply}
                label={c.busy?(vi?'Đang kiểm tra…':'Checking…'):c.j?(vi?'Áp dụng':'Apply'):(vi?'Bắt đầu sau bài này':'Start after this track')}/>}
          </View>
        </>:c.j?<View style={s.buttons}>
          <Button minor id="finish" press={c.finish} disabled={c.busy} label={vi?'Kết thúc set':'End set'}/>
          {!!c.j.remaining.length&&<Button id="edit" press={c.start} disabled={c.busy} label={vi?'Đổi hướng':'Steer'}/>}
        </View>:c.recap?<View style={s.buttons}>
          <Button minor id="dismiss" disabled={c.receipt?.status==='working'} press={c.dismiss} label={vi?'Xong':'Done'}/>
          <Button id="again" disabled={c.receipt?.status==='working'} press={c.again} label={vi?'Set mới':'New set'}/>
        </View>:null}
      </View>}
    </View>
  </KeyboardAvoidingView>;
}
const s=S.create({
  door:{flexDirection:'row',alignItems:'center',gap:9,paddingVertical:6,minHeight:45,borderBottomColor:'#ffffff28',borderBottomWidth:S.hairlineWidth},
  sheet:{backgroundColor:paper,zIndex:1600},
  page:{flex:1,alignSelf:'center',width:'100%',maxWidth:540,paddingHorizontal:18},
  bar:{flexDirection:'row',alignItems:'center',gap:4,minHeight:54,paddingBottom:6,borderBottomColor:'#ffffff35',borderBottomWidth:S.hairlineWidth},
  icon:{minWidth:43,minHeight:44,justifyContent:'center',alignItems:'center'},
  eyebrow:{fontSize:10.5,fontWeight:'700',color:gold,letterSpacing:1.55},
  heading:{fontFamily:serif,fontSize:32,letterSpacing:-.8,color:ink,marginBottom:3},
  text:{fontSize:15,color:ink},small:{fontSize:13,color:sub},hint:{fontSize:12,color:sub},
  help:{color:sub,fontSize:13,marginVertical:5},
  tabs:{flexDirection:'row',alignItems:'stretch',marginTop:2,marginBottom:5},
  tab:{flex:1,minHeight:42,padding:4,alignItems:'center',justifyContent:'center',borderBottomWidth:1,borderBottomColor:'#ffffff30'},
  selected:{borderBottomWidth:2,borderBottomColor:gold},tabText:{fontSize:14,color:sub,textAlign:'center'},
  flexLine:{flexDirection:'row',gap:8,minHeight:44,alignItems:'center'},
  size:{minWidth:36,minHeight:44,alignItems:'center',justifyContent:'center'},
  line:{flexDirection:'row',alignItems:'center',gap:2,borderTopWidth:S.hairlineWidth,borderTopColor:'#ffffff20',minHeight:68,paddingVertical:8},
  cells:{flex:1,flexDirection:'row',alignItems:'center',gap:10},
  place:{fontSize:11,color:sub,fontVariant:['tabular-nums']},
  option:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:10,borderTopWidth:S.hairlineWidth,borderTopColor:'#ffffff20'},
  switch:{width:43,height:26,borderRadius:15,backgroundColor:'#526269',padding:3},thumb:{width:20,height:20,borderRadius:10,backgroundColor:'#0e1920'},
  footer:{paddingTop:8,borderTopWidth:S.hairlineWidth,borderTopColor:'#ffffff26'},
  buttons:{flexDirection:'row',gap:7,alignItems:'center'},
  button:{flexGrow:1,flexShrink:1,minHeight:47,borderRadius:24,alignItems:'center',justifyContent:'center',paddingHorizontal:13,paddingVertical:10},
  primary:{backgroundColor:gold},dim:{opacity:.48},
  input:{fontSize:16,color:ink,borderRadius:10,backgroundColor:'#ffffff12',paddingHorizontal:14,paddingVertical:11,marginTop:10,marginBottom:7},
  event:{marginVertical:10,paddingLeft:12,borderLeftColor:gold,borderLeftWidth:2}
});
