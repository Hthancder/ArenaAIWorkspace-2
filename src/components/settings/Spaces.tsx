import React,{useState,useMemo} from 'react';
import {Animated,KeyboardAvoidingView,Modal,Platform,ScrollView,StyleSheet,Switch,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import Svg,{Circle,Path,Rect} from 'react-native-svg';
import {useHolySic} from '../../context/HolySicContext';
import {PLAYER_STYLE_META} from '../../constants/preferences';
import {coverStyle,coverStyles} from '../../services/home/homeFeature';
import {DISPLAY_SERIF,SERIF_FAMILY} from '../../constants/theme';
import {useUi} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {useDragReorder} from '../ui/useDragReorder';
import {families,lyricType} from '../../services/lyrics/lyricStyle';
import {resolveLook} from '../../services/playback/playerLook';
import {PlayerStylePreview,styleName} from '../player/PlayerStylePreview';
import {allowed,clock,conflicts,effects,matches,minute,overlay,parseClock,ports,remove,symbols,tones,uid,validRule,
  type Book,type Port,type Rule,type Space,type Visual} from '../../services/spaces/model';
import {fitInk,legible,readBook,linkedStyle,signatures,signatureColors} from '../../services/ui/signature';
import {pickPrivateJSON,sharePrivateJSON} from '../../services/ui/privateJsonFile';
import {exportSpaces,reviewSpaces,spacesLimit,spacesSuffix,type Review} from '../../services/spaces/transfer';
import {currentRevision,reload,save,useSpaceHold,useSpaces} from '../../services/spaces/runtime';

type Icon=React.ComponentProps<typeof Ionicons>['name'];
const row={flexDirection:'row',alignItems:'center',gap:10} as const;
const days=[1,2,3,4,5,6,0];
function language(vi:boolean){
  const t=(a:string,b:string)=>vi?a:b;
  const day=(n:number)=>(vi?['CN','T2','T3','T4','T5','T6','T7']:['Su','Mo','Tu','We','Th','Fr','Sa'])[n];
  const port=(p?:Port)=>p?({Speaker:t('Loa máy','Speaker'),Headphones:t('Tai nghe dây','Wired'),BluetoothA2DPOutput:'Bluetooth',AirPlay:'AirPlay',USBAudio:'USB'}[p]):t('Mọi đầu ra','Any output');
  const when=(r:Rule)=>[r.all?t('Cả ngày','All day'):clock(r.start)+'–'+clock(r.end),r.port&&port(r.port)].filter(Boolean).join(' · ');
  const week=(r:Rule)=>r.days.length===7?t('Hằng ngày','Daily'):days.filter(d=>r.days.includes(d)).map(day).join(' ');
  return {t,day,port,when,week,common:t('Chung','Default'),title:t('Không gian','Spaces')};
}
function useCopy(){return language(useHolySic().rawPrefs.language==='vi')}
function Note({children,error=false}:{children:React.ReactNode;error?:boolean}){
  const u=useUi();
  return <Text accessibilityLiveRegion={error?'polite':undefined} style={{fontSize:14,lineHeight:20,color:error?u.danger:u.text2}}>{children}</Text>;
}
function Heading({children}:{children:React.ReactNode}){
  const u=useUi();
  return <Text accessibilityRole="header" style={{fontSize:20,fontWeight:'700',color:u.text,marginTop:12}}>{children}</Text>;
}
function Button({label,on,primary,selected,icon,test,destructive,disabled,hint,small}:{
  label:string;on:()=>void;primary?:boolean;selected?:boolean;icon?:Icon;test?:string;destructive?:boolean;disabled?:boolean;hint?:string;small?:boolean}){
  const u=useUi(),{palette:paint}=useHolySic();
  const color=disabled&&primary?u.text2:destructive?u.danger:primary?fitInk(paint.onAccent,paint.accent):selected?u.bg:u.text;
  return <Tap testID={test} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
    accessibilityState={{selected,disabled}} onPress={on}
    style={[row,{minHeight:primary?51:44,minWidth:44,borderRadius:15,paddingHorizontal:small?8:14,justifyContent:'center',
      backgroundColor:primary&&!disabled?paint.accent:selected?u.text:small?'transparent':u.field,opacity:disabled&&!primary?.5:1}]}>
    {icon&&<Ionicons name={icon} color={color} size={20}/>}
    {!small&&<Text style={{color,fontSize:15,fontWeight:'600',flexShrink:1,textAlign:'center'}}>{label}</Text>}
  </Tap>;
}
function Toggle({label,value,on}:{label:string;value:boolean;on:(v:boolean)=>void}){
  const u=useUi();
  return <View style={[row,{minHeight:52}]}>
    <Text style={{color:u.text,flex:1,fontSize:16}}>{label}</Text>
    <Switch value={value} accessibilityLabel={label} onValueChange={on}/>
  </View>;
}
function Input({label,value,on,short=false}:{label:string;value:string;on:(s:string)=>void;short?:boolean}){
  const u=useUi();
  return <View style={{gap:6,flex:short?1:undefined}}>
    <Note>{label}</Note>
    <TextInput accessibilityLabel={label} value={value} selectTextOnFocus maxLength={short?5:32}
      keyboardType={short?'numbers-and-punctuation':'default'} returnKeyType="done" onChangeText={on}
      style={{borderRadius:14,backgroundColor:u.field,color:u.text,paddingHorizontal:14,minHeight:48,fontSize:18,fontVariant:short?['tabular-nums']:undefined}}/>
  </View>;
}
function Choices({values,on,current}:{values:[string,string][];on:(v:string)=>void;current:string}){
  return <View style={[row,{gap:6,flexWrap:'wrap'}]}>{values.map(([id,label])=>
    <Button key={id} label={label} selected={id===current} on={()=>on(id)}/>)}</View>;
}
function palette(v:Visual):[string,string,string]{
  switch(v.tone){
    case 'ivory':return ['#FFF3D6','#E7BF8A','#402314'];
    case 'oled':return ['#393458','#101020','#EBE6FF'];
    case 'forest':return ['#16433C','#0F2329','#B3F1D8'];
    case 'rose':return ['#652E49','#2B1525','#FFDCE8'];
    default:return ['#45454B','#25252D','#F4F1E9'];
  }
}
// A local illustration for the preview only. Never start a search for missing artwork.
const proofCover='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360">
  <defs><linearGradient id="dusk" x2="0%" y2="100%">
    <stop stop-color="#242342"/><stop offset=".67" stop-color="#ae7f91"/><stop offset="1" stop-color="#f9c78f"/>
  </linearGradient></defs>
  <rect width="480" height="360" fill="url(#dusk)"/>
  <circle cx="312" cy="140" r="48" fill="#ffebc2"/>
  <path d="M0 165Q94 117 189 161T350 170T480 132V360H0Z" fill="#584866"/>
  <path d="M0 146Q92 149 220 209T480 182V360H0Z" fill="#302e4c"/>
  <path d="M0 245Q115 250 290 204T480 199V360H0Z" fill="#17182d"/>
</svg>`);
function Badge({s}:{s?:Space}){
  const {rawPrefs:p}=useHolySic();
  const v=allowed(s?.visual??{});
  const signature=v.signatureId?linkedStyle(p.signatureStyles,v.signatureId):v.signatureSnapshot;
  const ink=signature?signatureColors(signature,signature.scheme==='light'):undefined;
  const [a,b,c]=ink?[ink.bg,ink.bg,ink.accent]:palette(v);
  return <LinearGradient colors={[a,b]} style={{width:44,height:44,borderRadius:15,alignItems:'center',justifyContent:'center'}}>
    <Ionicons name={s?.symbol??'layers-outline'} size={22} color={c}/>
  </LinearGradient>;
}
function summary(s:Space,vi:boolean){
  const v=allowed(s.visual);
  return [v.tone&&({ivory:'Ivory',oled:'OLED',rose:'Rose',forest:'Forest'})[v.tone],
    v.playerStyle&&styleName(v.playerStyle,vi),v.quiet&&(vi?'Giảm chuyển động':'Less motion')].filter(Boolean).join(' · ')||
    (Object.keys(v).length?(vi?'Tùy chỉnh riêng':'Custom'):(vi?'Theo cài đặt chung':'Uses defaults'));
}
function examples(vi:boolean):Space[]{
  return [
    {id:'day',name:vi?'Ban ngày':'Daylight',symbol:'sunny',visual:{tone:'ivory',playerStyle:'GALLERY'}},
    {id:'night',name:vi?'Đêm khuya':'Late night',offerSleep:true,symbol:'moon',visual:{tone:'oled',playerStyle:'CINEMATIC',quiet:true}},
    {id:'focus',name:vi?'Tập trung':'Focus',symbol:'headset',visual:{playerStyle:'TYPOGRAPHY',quiet:true}},
  ];
}
// Three small record sleeves, painted here rather than pulled from the network.
// The same horizon runs through both daylight and evening scenes.
function Sleeve({id}:{id:string}){
  const day=id==='day',night=id==='night';
  return <View accessible={false} importantForAccessibility="no-hide-descendants"
      style={{width:80,height:80,borderRadius:11,overflow:'hidden'}}>
    <Svg viewBox="0 0 100 100" width={80} height={80}>
      <Rect width={100} height={100} fill={day?'#F5D69C':night?'#29294E':'#214941'}/>
      {day||night?<React.Fragment>
        <Circle cx={68} cy={34} r={day?21:15} fill={day?'#FFF3CA':'#FEE6AA'}/>
        {night&&<React.Fragment>
          <Circle cx={62} cy={29} r={14} fill="#29294E"/>
          <Path d="M11 30h2 M46 12h2 M88 42h2 M29 19h1 M34 39h1 M79 9h1" stroke="#ECE1C3" strokeWidth={1.6}/>
        </React.Fragment>}
        <Path d="M0 50L10 46L23 47L40 40L58 49L80 53L100 33V100H0Z" fill={day?'#DC8350':'#655A81'}/>
        <Path d="M0 37Q19 40 43 58L65 62Q88 56 100 52V100H0Z" fill={day?'#954331':'#35325D'}/>
        <Rect x={0} y={62} width={100} height={38} fill={day?'#F2AC62':'#4F4B75'}/>
        <Path d="M54 65h29M58 69h21M64 73h9M52 77h26M66 82h6" stroke={day?'#FFEDAE':'#DDCFAF'} strokeWidth={1.9}/>
        <Path d="M0 59Q38 64 49 72L18 77Q44 89 88 85L100 82V100H0Z" fill={day?'#522731':'#1A1A36'}/>
      </React.Fragment>:<React.Fragment>
        {[8,17,26,35,44,53,62,71,80,89,98].map(r=>
          <Circle key={r} cx={75} cy={28} r={r} fill="none" stroke="#96B79B" strokeWidth={1.6}/>)}
        <Path d="M0 21H15L57 100H0Z" fill="#15332E"/>
        <Path d="M6 0L58 100" stroke="#F0C384" strokeWidth={3}/>
        <Circle cx={75} cy={28} r={20} fill="#EFC787"/>
        <Circle cx={75} cy={28} r={4} fill="#123329"/>
      </React.Fragment>}
    </Svg>
  </View>;
}
function Starter({start}:{start:(s:Space)=>void}){
  const vi=useHolySic().rawPrefs.language==='vi',u=useUi();
  const {t}=language(vi);
  return <>
    <Note>{t('Chọn một mẫu để xem trước. Nhạc và hàng chờ vẫn như cũ.',
      'Preview a look without changing your music or queue.')}</Note>
    <View>{examples(vi).map((s,i)=>
      <Tap key={s.id} testID={'template-'+s.id} accessibilityRole="button" accessibilityLabel={s.name}
        accessibilityHint={summary(s,vi)} onPress={()=>start(s)}
        style={[row,{gap:14,paddingVertical:15,borderTopWidth:i?StyleSheet.hairlineWidth:0,borderColor:u.border}]}>
        <Sleeve id={s.id}/>
        <View style={{flex:1,gap:4}}>
          <Text style={{color:u.text,fontFamily:DISPLAY_SERIF,fontSize:25,fontWeight:'600'}}>{s.name}</Text>
          <Note>{s.id==='night'?t('OLED · Ít chuyển động','OLED · Less motion'):summary(s,vi)}</Note>
        </View>
        <Ionicons name="chevron-forward" size={17} color={u.icon}/>
      </Tap>)}</View>
    <Button label={t('Tạo không gian','Create space')} icon="add" on={()=>start({id:'',symbol:'leaf',name:'',visual:{}})}/>
  </>;
}

type Commit=(b:Book,explicit?:boolean,reset?:boolean)=>Promise<boolean>;
type EditorProps={book:Book;commit:Commit;done:()=>void};
function Editor({book,commit,done,initial,duplicate,del}:EditorProps&{initial:Space;duplicate:(s:Space)=>void;del:(s:Space)=>void}){
  const {rawPrefs:p,currentTrack}=useHolySic();
  const {width,fontScale}=useWindowDimensions();
  const narrow=width<360||fontScale>1.3;
  const vi=p.language==='vi', {t}=language(vi),u=useUi();
  const [draft,set]=useState(()=>{
    const visual=allowed(initial.visual);
    if(visual.lyricsEffect&&p.hiddenLyricEffects.includes(visual.lyricsEffect))delete visual.lyricsEffect;
    return {...initial,visual};
  });
  const [open,expand]=useState<keyof Visual>();
  const v=draft.visual, stored=book.items.some(i=>i.id===draft.id);
  const styles=useMemo(()=>{
    try{return [...signatures,...readBook(p.signatureStyles).items.filter(s=>legible(s.visual))]}
    catch{return signatures}
  },[p.signatureStyles]);
  const linked=v.signatureId?linkedStyle(p.signatureStyles,v.signatureId):v.signatureSnapshot;
  const frozen=t('Bản chụp đã giữ','Retained snapshot');
  const out=overlay(p,draft);
  const ink=linked?signatureColors(linked,linked.scheme==='light'):undefined;
  const swatch=ink?[ink.bg,ink.bg,ink.text]:palette(v);
  const look=resolveLook(out.prefs);
  const sample=currentTrack?.artworkUrl?currentTrack:{
    id:'spaces:sample',source:'itunes' as const,title:t('Sau hoàng hôn','After dusk'),artist:'HolySic',
    durationSec:0,artworkUrl:proofCover,
  };
  const inherit=t('Kế thừa','Inherit');
  const fonts=families.map(([id,a,b])=>[id,vi?a:b] as [string,string]);
  const fx=vi?['Tối giản','Nâng chữ','Dải lụa','Hồi âm','Mực loang','Thanh điệu','Khúc xạ']:['Minimal','Lift','Silk','Echo','Ink','Tone','Refraction'];
  const covers=vi?['Điện ảnh','Đĩa than','Tạp chí','Gọn']:['Cinema','Vinyl','Editorial','Compact'];
  const fields:[keyof Visual,string,string,[string,string][]][]=[
    ['signatureId',t('Phong cách','Style'),t('Chung','Default'),[
      ...styles.map(s=>[s.id,s.name] as [string,string]),
      ...(v.signatureSnapshot?[['@snapshot',t('Bản chụp đã nhập','Imported snapshot')] as [string,string]]:[]),
      ...(linked&&v.signatureId&&!styles.some(s=>s.id===v.signatureId)?[[v.signatureId,frozen] as [string,string]]:[])]],
    ['tone',t('Màu nền','Palette'),p.pureBlack?'OLED':p.themeMode==='light'?t('Sáng','Light'):p.themeMode==='auto'?t('Hệ thống','System'):t('Tối','Dark'),
      tones.map((id,i)=>[id,['Ivory','OLED','Rose','Forest'][i]])],
    ['playerStyle',t('Trình phát','Player'),styleName(resolveLook(p).style,vi),PLAYER_STYLE_META.map(s=>[s.id,styleName(s.id,vi)])],
    ['homeCover',t('Bìa trang chủ','Home cover'),covers[coverStyles.indexOf(coverStyle(p.homeLayout?.coverStyle))],
      coverStyles.map((id,i)=>[id,covers[i]])],
    ['quiet',t('Chuyển động','Motion'),p.motionFx==='off'?t('Tắt','Off'):t('Theo máy','System'),[['true',t('Giảm','Reduce')]]],
    ['lyricFamily',t('Chữ lời bài hát','Lyric font'),fonts.find(([id])=>id===p.lyricFamily)?.[1]??t('Chữ riêng','Custom'),fonts],
    ['lyricPoints',t('Cỡ chữ','Size'),lyricType(p).size+' pt',[18,21,25,28,30,34,38,42].map(n=>[String(n),n+' pt'])],
    ['lyricsEffect',t('Hiệu ứng lời','Lyric effect'),fx[effects.findIndex(x=>x===p.lyricsEffect)]??p.lyricsEffect,
      effects.flatMap((id,i):[string,string][]=>p.hiddenLyricEffects.includes(id)?[]:[[id,fx[i]]])],
  ];
  async function finish(use:boolean){
    const item={...draft,name:draft.name.trim()};
    const items=stored?book.items.map(s=>s.id===draft.id?item:s):[...book.items,item];
    if(await commit({...book,items,manual:use?{id:item.id}:book.manual},use))done();
  }
  return <>
    <LinearGradient colors={swatch.slice(0,2) as [string,string]} style={{padding:12,gap:10,borderRadius:25}}>
      <PlayerStylePreview look={{...look,motion:look.motion&&!out.quiet}} track={sample} vi={vi} compact/>
      <Text numberOfLines={2} style={{color:swatch[2],fontSize:lyricType(out.prefs).size,
        fontFamily:out.prefs.lyricFamily==='serif'?SERIF_FAMILY:out.prefs.lyricFamily==='mono'?(Platform.OS==='ios'?'Menlo':'monospace'):undefined,
        paddingHorizontal:6,paddingBottom:4}}>{t('Một ngày dịu êm','A quiet day')}</Text>
    </LinearGradient>
    <Input label={t('Tên không gian','Space name')} value={draft.name} on={name=>set({...draft,name})}/>
    <View style={[row,{gap:0,justifyContent:'space-between',flexWrap:'wrap'}]}>{symbols.map((symbol,i)=>
      <View key={symbol} style={{width:width<388?'25%':'12.5%',alignItems:'center'}}>
      <Button small label={(vi?['Mặt trời','Mặt trăng','Tai nghe','Lá','Sách','Cà phê','Hành tinh','Tim']:['Sun','Moon','Headphones','Leaf','Book','Coffee','Planet','Heart'])[i]}
        selected={symbol===draft.symbol} icon={symbol} on={()=>set({...draft,symbol})}/></View>)}</View>
    <View style={{borderRadius:20,backgroundColor:u.card,paddingHorizontal:14}}>
      {fields.map(([key,title,base,options],i)=>{
        const id=key==='signatureId'&&v.signatureSnapshot?'@snapshot':v[key]===undefined?'':String(v[key]);
        const to=options.find(([x])=>x===id)?.[1];
        const chosen=to??(key==='signatureId'&&id?t('Mẫu không còn · Theo chung','Unavailable · Default'):base);
        const label=key==='homeCover'&&v.preferAlbum?chosen+' · '+t('Ưu tiên album','Albums first'):chosen;
        return <View key={key} style={{borderTopWidth:i?StyleSheet.hairlineWidth:0,borderColor:u.border}}>
          <Tap testID={'space-field-'+key} accessibilityRole="button" accessibilityState={{expanded:open===key}} onPress={()=>expand(open===key?undefined:key)} style={[row,{minHeight:52,paddingVertical:10}]}>
            <View style={{flex:1,gap:narrow?4:12,flexDirection:narrow?'column':'row',alignItems:narrow?'flex-start':'center',justifyContent:'space-between'}}>
              <Text style={{color:u.text,fontSize:16,fontWeight:'500',flexShrink:1}}>{title}</Text>
              <Text style={{color:to?u.text:u.text2,fontSize:15,fontWeight:to?'600':'400',textAlign:narrow?'left':'right',flexShrink:1}}>{label}</Text>
            </View>
            <Ionicons name={open===key?'chevron-up':'chevron-down'} size={18} color={u.icon}/>
          </Tap>
          {open===key&&<View style={{paddingBottom:12,gap:8}}>
            <Note>{t('Cài đặt chung','Default')} · {base}</Note>
            <Choices current={id} values={[[ '',inherit],...options]} on={value=>{
            const visual={...v};
            if(value==='@snapshot')return;
            if(value&&key==='tone')delete visual.signatureId;
            if(key==='signatureId'||(value&&key==='tone'))delete visual.signatureSnapshot;
            if(value&&key==='signatureId')delete visual.tone;
            if(!value)delete visual[key];
            else Object.assign(visual,{[key]:key==='quiet'?true:key==='lyricPoints'?Number(value):value});
            set({...draft,visual});
          }}/>
          {key==='homeCover'&&<>
            <Toggle label={t('Ưu tiên album trên bìa','Prefer albums on the cover')} value={!!v.preferAlbum} on={yes=>{
              const visual={...v};
              if(yes)visual.preferAlbum=true;else delete visual.preferAlbum;
              set({...draft,visual});
            }}/>
            <Note>{t('Nếu không có album phù hợp, giữ bài nghe gần đây. Không đổi ghim hay mở mục đã ẩn hoặc gập.',
              'Falls back to recent music. Pins stay put and hidden or collapsed sections stay closed.')}</Note>
          </>}</View>}
        </View>;
      })}
    </View>
    {open==='signatureId'&&<Note>{t('Chọn mẫu thay màu nền riêng. Chữ và bề mặt theo mẫu, không đổi rung hay chế độ phát.','A style replaces a palette override. Its type and surfaces do not change haptics or playback.')}</Note>}
    <Note>{t('Bài, playlist, album và phiên có kiểu riêng vẫn được ưu tiên.','Track, playlist, album and session overrides still take priority.')}</Note>
    <Heading>{t('Khi nghe nhạc','While listening')}</Heading>
    <Toggle label={t('Gợi ý hẹn ngủ 30 phút','Offer a 30-minute sleep timer')} value={!!draft.offerSleep} on={value=>set({...draft,offerSleep:value||undefined})}/>
    <Toggle label={t('Dừng khi hết hàng chờ','Stop at the end of the queue')} value={!!draft.stopAfterQueue} on={value=>set({...draft,stopAfterQueue:value||undefined})}/>
    <Note>{t('Từ hàng chờ sau · Chỉ áp dụng khi bạn mở danh sách mới. Vẫn giữ chế độ lặp.','From your next queue · Only for new lists you start. Repeat stays unchanged.')}</Note>
    <Button test="space-use" label={t('Lưu và dùng','Save and use')} primary disabled={!draft.name.trim()} on={()=>finish(true)}/>
    <Button test="space-save" label={stored?t('Lưu thay đổi','Save changes'):t('Chỉ lưu','Save only')} disabled={!draft.name.trim()} on={()=>finish(false)}/>
    {stored&&<>
      <Button label={t('Tạo bản sao','Duplicate')} icon="copy-outline" on={()=>duplicate(draft)}/>
      <Button label={t('Xóa không gian','Delete space')} destructive on={()=>del(initial)}/>
    </>}
  </>;
}

function Week({selected,on}:{selected:number[];on:(n:number)=>void}){
  const {day}=useCopy(),u=useUi(),{width,fontScale}=useWindowDimensions();
  const groups=width<350||fontScale>1.35?[days.slice(0,4),days.slice(4)]:[days];
  return <View style={{gap:4}}>{groups.map(group=><View key={group[0]} style={[row,{gap:0}]}>{group.map(n=>{
    const yes=selected.includes(n);
    return <Tap key={n} onPress={()=>on(n)} accessibilityRole="button" accessibilityState={{selected:yes}}
      style={{flex:1,minWidth:44,minHeight:52,paddingHorizontal:2,justifyContent:'center'}}>
      <Text style={{fontSize:14,textAlign:'center',fontWeight:'600',color:yes?u.bg:u.text,backgroundColor:yes?u.text:u.field,borderRadius:13,paddingVertical:12}}>{day(n)}</Text>
    </Tap>;
  })}</View>)}</View>;
}
function Outputs({value,set,sim=false}:{value?:Port;set:(p?:Port)=>void;sim?:boolean}){
  const {port,t}=useCopy();
  return <Choices values={[[ '',sim?t('Chưa biết','Unknown'):port()],...ports.map(p=>[p,port(p)] as [string,string])]}
    current={value??''} on={v=>set(v?v as Port:undefined)}/>;
}
function RuleEditor({initial,book,commit,done,del}:EditorProps&{initial:Rule;del:()=>void}){
  const {t}=useCopy(),{supported}=useSpaces();
  const [r,set]=useState(initial);
  const [start,from]=useState(clock(initial.start)),[end,to]=useState(clock(initial.end));
  const final={...r,start:r.all?0:parseClock(start),end:r.all?0:parseClock(end)};
  const index=book.rules.findIndex(x=>x.id===r.id);
  const rules=index<0?[...book.rules,final]:book.rules.map((a,i)=>i===index?final:a);
  const warnings=useMemo(()=>conflicts(rules),[book.rules,r,start,end]);
  const shadow=warnings.findIndex(w=>w==='shadowed');
  const valid=validRule(final);
  return <>
    <Note>{t('Dùng không gian','Use space')}</Note>
    <Choices values={book.items.map(s=>[s.id,s.name])} current={r.target} on={target=>set({...r,target})}/>
    <Heading>{t('Ngày bắt đầu','Start days')}</Heading>
    <Week selected={r.days} on={d=>set({...r,days:r.days.includes(d)?r.days.filter(x=>x!==d):[...r.days,d]})}/>
    <Toggle label={t('Cả ngày','All day')} value={r.all} on={all=>set({...r,all})}/>
    {!r.all&&<>
      <View style={row}><Input short label={t('Từ','From')} value={start} on={from}/><Input short label={t('Đến','Until')} value={end} on={to}/></View>
      <Note>{valid&&final.end<final.start?t('Kết thúc vào ngày hôm sau.','Ends the following day.'):t('Giờ địa phương · 24 giờ','Local time · 24 hours')}</Note>
    </>}
    {supported?<><Heading>{t('Đầu ra âm thanh','Audio output')}</Heading><Outputs value={r.port} set={port=>set({...r,port})}/></>:
      r.port?<><Note>{t('Máy này không nhận diện được đầu ra. Quy tắc này sẽ không khớp.','Output detection is unavailable here. This rule cannot match.')}</Note>
        <Button label={t('Bỏ điều kiện đầu ra','Remove output condition')} on={()=>set({...r,port:undefined})}/></>:null}
    <Toggle label={t('Cho phép quy tắc này','Enable this rule')} value={r.enabled} on={enabled=>set({...r,enabled})}/>
    {!valid?<Note error>{t('Chọn ít nhất một ngày. Nhập hai giờ khác nhau theo dạng 22:00.','Choose a day and two distinct times such as 22:00.')}</Note>:
      shadow>=0?<Note>{t('Luật phía trên luôn che quy tắc','Higher rules always override rule')} #{shadow+1}.</Note>:
      warnings.some(Boolean)?<Note>{t('Có khoảng trùng. Quy tắc trên cùng được ưu tiên.','These rules overlap. The first match wins.')}</Note>:null}
    <Button test="rule-save" primary label={t('Lưu quy tắc','Save rule')} disabled={!valid} on={async()=>{
      if(await commit({...book,rules}))done();
    }}/>
    {index>=0&&<Button label={t('Xóa quy tắc','Delete rule')} destructive on={del}/>}
  </>;
}
function Simulator({book}:{book:Book}){
  const {t,common,when,week}=useCopy(),u=useUi();
  const [day,set]=useState(()=>new Date().getDay());
  const [time,input]=useState(()=>clock(minute(new Date())));
  const {result}=useSpaces();
  const [port,output]=useState<Port|undefined>(result.port);
  const [rules,reorder]=useState(book.rules);
  const move=(r:Rule)=>{
    const next=rules.filter(other=>other.id!==r.id);
    reorder([r,...next]);
  };
  const m=parseClock(time);
  const list=m<0?[]:matches(rules,day,m,port);
  return <>
    <Note>{t('Thử thứ tự ưu tiên mà không đổi giao diện thật. Bỏ qua lựa chọn thủ công.','Test priority without applying any changes. Manual selections are ignored.')}</Note>
    <Week selected={[day]} on={set}/>
    <Input label={t('Giờ giả lập','Simulated time')} value={time} on={input}/>
    <Heading>{t('Đầu ra giả lập','Simulated output')}</Heading>
    <Outputs sim value={port} set={output}/>
    {m<0?<Note error>{t('Nhập giờ dạng 22:00.','Use 22:00 format.')}</Note>:
      <View testID="sim-result" accessibilityLiveRegion="polite" style={{backgroundColor:u.card,padding:18,borderRadius:20,gap:10}}>
        <Note>{t('Theo quy tắc','Following rules')} · {time}</Note>
        {!list.length&&<Heading>{common} · {t('Không có luật khớp','No match')}</Heading>}
        {list.map((r,i)=><View key={r.id} style={{gap:5}}>
          <Text style={{color:i?u.text2:u.text,fontSize:i?16:24,fontWeight:'700'}}>#{rules.indexOf(r)+1} · {book.items.find(x=>x.id===r.target)?.name}</Text>
          <Note>{week(r)} · {when(r)}</Note>
          {i>0&&<Button test={'sim-first-'+i} label={t('Thử ưu tiên quy tắc này','Try this rule first')} on={()=>move(r)} icon="arrow-up"/>}
        </View>)}
        {rules!==book.rules&&<Button label={t('Trả về thứ tự đã lưu','Reset test order')} on={()=>reorder(book.rules)}/>}
      </View>}
  </>;
}
function RuleList({book,edit,commit}:{book:Book; edit:(r:Rule)=>void;commit:Commit}){
  const {t,when,week}=useCopy(),u=useUi(),{haptic}=useHolySic(),{busy}=useSpaces();
  const {fontScale,width}=useWindowDimensions();
  const {rules}=book;
  // Text scaling on web may not be reflected by fontScale. Size every drag
  // slot from the tallest uncompressed label; remeasure on width/scale changes.
  const [measured,measure]=useState({width,fontScale,h:0});
  const height=Math.max(Math.round(108*Math.max(1,fontScale))+(width<360?14:0),
    measured.width===width&&measured.fontScale===fontScale?measured.h:0);
  const fit=(content:number)=>{
    const h=Math.ceil(content)+20;
    measure(prev=>prev.width===width&&prev.fontScale===fontScale&&prev.h>=h?prev:{width,fontScale,h});
  };
  const move=(from:number,to:number)=>{
    if(from===to||to<0||to>=rules.length||busy)return;
    const next=rules.slice();
    next.splice(to,0,...next.splice(from,1));
    void commit({...book,rules:next});
  };
  const drag=useDragReorder({count:rules.length,rowH:height,orderKey:rules.map(r=>r.id).join(),onMove:move,haptic});
  useSpaceHold(drag.dragFrom!==null);
  const warnings=useMemo(()=>conflicts(rules),[rules]);
  return <View>{rules.map((r,i)=>{
    const name=book.items.find(s=>s.id===r.target)?.name;
    const state=!r.enabled?t('Đã tắt','Off'):warnings[i]==='shadowed'?t('Bị che','Shadowed'):warnings[i]?t('Trùng giờ','Overlap'):week(r);
    return <Animated.View key={r.id} style={[row,{height,backgroundColor:u.card,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:u.border,gap:0},drag.rowStyle(i)]}>
      <View {...drag.grip(i)} style={{width:44,alignItems:'center',justifyContent:'center',height:'100%'}}><Ionicons name="reorder-three" size={24} color={u.icon}/></View>
      <Tap testID={'rule-'+i} accessibilityRole="button" accessibilityLabel={name+' · '+week(r)+' · '+when(r)+' · '+state}
        onPress={()=>edit(r)} style={{flex:1,justifyContent:'center',height:'100%'}}>
        <View onLayout={e=>fit(e.nativeEvent.layout.height)} style={{flexShrink:0,gap:4}}>
          <Text numberOfLines={2} style={{fontSize:16,color:u.text,fontWeight:'700'}}>{i+1}. {name}</Text>
          <Text style={{fontSize:14,color:u.text2}}>{when(r)}</Text>
          <Text numberOfLines={2} style={{fontSize:13,color:u.text2}}>{state}</Text>
        </View>
      </Tap>
      <View>
        <Button small icon="chevron-up" label={t('Đưa lên','Move up')+' '+name} disabled={i===0||busy} on={()=>move(i,i-1)}/>
        <Button small icon="chevron-down" label={t('Đưa xuống','Move down')+' '+name} disabled={i===rules.length-1||busy} on={()=>move(i,i+1)}/>
      </View>
    </Animated.View>;
  })}</View>;
}

// The same private file path as Signature. No permission, cloud sync or extra
// shortcut on Home. Review is detached from both the playback and rules engines.
function Transfer({book,commit,done}:EditorProps){
  const {rawPrefs:p}=useHolySic();
  const {supported,busy}=useSpaces();
  const vi=p.language==='vi',{t,week,when}=language(vi),u=useUi();
  const [review,setReview]=useState<Review>();
  const [error,report]=useState('');
  const [working,wait]=useState(false);
  const [approved,approve]=useState(false);
  const lock=React.useRef(false);
  async function perform(job:()=>Promise<void>){
    if(lock.current||busy)return;
    lock.current=true;wait(true);report('');
    try{await job()}catch(e){
      const code=(e as Error).message;
      report(code==='changed'?t('Dữ liệu đã đổi. Mở lại ứng dụng rồi xuất bản mới nhất.','Data changed. Reopen the app before exporting.'):
        code==='capacity'?t('Mỗi máy lưu tối đa 64 không gian và 64 quy tắc. Chưa thêm bản nào.','Up to 64 spaces and 64 rules fit on this device. Nothing was added.'):
        code==='extension'?t('Hãy chọn tệp .holysic-spaces.json.','Choose a .holysic-spaces.json file.'):
        code==='size'?t('Tệp vượt quá 128 KiB.','File exceeds 128 KiB.'):
        code==='link'?t('Có phong cách không còn đọc được. Chọn lại mẫu trước khi xuất.','Reselect the unavailable style before exporting.'):
        code==='name'?t('Kiểm tra tên không gian: tránh liên kết, đường dẫn và ký tự điều khiển.','Check space names for links, paths and control characters.'):
        code==='share'?t('Máy này chưa hỗ trợ chia sẻ tệp.','File sharing is unavailable on this device.'):
        t('Không đọc hoặc lưu được tệp. Kiểm tra bản gốc rồi thử lại.','Could not read or save this file. Check the original and try again.'));
    }finally{lock.current=false;wait(false)}
  }
  const pending=working||busy;
  const notice=error?<Note error>{error}</Note>:pending?<Note>{t('Đang xử lý…','Working…')}</Note>:null;
  if(!review)return <>
    {!!book.items.length?<View style={row}>
      <View style={[row,{gap:0}]}>{book.items.slice(0,3).map((s,i)=><View key={s.id} style={{marginLeft:i?-13:0,padding:2,borderRadius:17,backgroundColor:u.sheet}}><Badge s={s}/></View>)}</View>
      <Text style={{flex:1,fontSize:16,fontWeight:'600',color:u.text}}>{book.items.length+t(' không gian',book.items.length===1?' space':' spaces')+' · '+book.rules.length+t(' quy tắc',book.rules.length===1?' rule':' rules')}</Text>
    </View>:<Note>{t('Mở tệp .holysic-spaces.json từ máy khác để xem trước.','Open a .holysic-spaces.json file from another device to preview it.')}</Note>}
    <Note>{t('Tệp giữ tên, giao diện, giờ và loại đầu ra. Mẫu liên kết được chép riêng, không kèm tên mẫu.',
      'Files include names, looks, times and output types. Linked styles are copied without their names.')}</Note>
    <Note>{t('Không kèm lịch sử, lối tắt, chế độ đang dùng, hẹn ngủ hay cách phát. Chỉ chia sẻ với người bạn tin tưởng.',
      'No history, shortcuts, active selection, sleep or playback settings. Share only with someone you trust.')}</Note>
    <Button label={t('Chọn tệp để xem trước','Choose file to preview')} test="spaces-import" icon="folder-open-outline"
      disabled={pending} on={()=>void perform(async()=>{
        const raw=await pickPrivateJSON(spacesSuffix,spacesLimit);
        if(raw===undefined)return;
        approve(false);
        setReview(reviewSpaces(raw,book,p.hiddenLyricEffects));
      })}/>
    {!!book.items.length&&<Button label={t('Xuất ra tệp','Export to file')} icon="share-outline" test="spaces-export" disabled={pending}
      on={()=>void perform(async()=>{
        // Recheck the local revision before the system sheet, not an open tab's stale copy.
        const raw=exportSpaces(book,p.signatureStyles);
        if(!await currentRevision(book,p.signatureStyles))throw Error('changed');
        await sharePrivateJSON(raw,'HolySic',spacesSuffix,spacesLimit);
      })}/>}
    {notice}
  </>;
  return <>
    <Note>{t('Chỉ thêm bản sao. Không thay giao diện hiện tại. Các quy tắc mới đều tắt cho tới khi bạn bật từng quy tắc.',
      'Adds copies only. Your current look stays in place. New rules stay off until you enable each one.')}</Note>
    {review.ports>0&&!supported&&<Note>{t('Máy này chưa nhận diện đầu ra. Quy tắc cần đầu ra cụ thể sẽ không chạy.',
      'This device cannot detect outputs. Rules that require a specific output won’t run here.')}</Note>}
    {review.hidden>0&&<Note>{t('Bỏ qua các hiệu ứng lời bạn đã ẩn.','Your hidden lyric effects will be skipped.')}</Note>}
    <View testID="spaces-review" style={{backgroundColor:u.card,paddingHorizontal:14,borderRadius:18}}>
      {review.items.map((s,i)=><View key={s.id} style={[row,{paddingVertical:14,borderTopWidth:i?StyleSheet.hairlineWidth:0,borderColor:u.border,alignItems:'flex-start'}]}>
        <Badge s={s}/><View style={{flex:1,gap:5}}>
          <Text style={{color:u.text,fontSize:18,fontWeight:'600'}}>{s.name}</Text>
          <Note>{summary(s,vi)}</Note>
          {review.rules.filter(r=>r.target===s.id).map(r=><Note key={r.id}>{week(r)} · {when(r)}</Note>)}
        </View>
      </View>)}
    </View>
    {review.fallback&&<>
      <Note>{t('Nếu thiếu phông của mẫu, máy sẽ dùng phông hệ thống.','Missing style fonts will use the system font.')}</Note>
      <Toggle label={t('Cho phép dùng phông hệ thống','Allow system font fallback')} value={approved} on={approve}/>
    </>}
    {notice}
    <Button primary label={t('Thêm '+review.items.length+' bản sao','Add '+review.items.length+(review.items.length===1?' copy':' copies'))}
      test="spaces-import-add" disabled={pending||review.fallback&&!approved}
      on={()=>void perform(async()=>{if(await commit(review.book))done()})}/>
    <Button label={t('Hủy','Cancel')} test="spaces-import-cancel" disabled={pending} on={()=>{report('');setReview(undefined)}}/>
  </>;
}

type Page='transfer'|'quick'|'main'|'new'|'editor'|'rules'|'rule'|'test';
function Panel({home,close}:{home:boolean;close:()=>void}){
  const {book,result,busy,status}=useSpaces();
  const {rawPrefs,ambient,sleepActive,sleepEndOfTrack,setSleepTimer,currentTrack}=useHolySic(),vi=rawPrefs.language==='vi';
  const {title,common,t,when}=language(vi),u=useUi(),insets=useSafeAreaInsets();
  const [page,go]=useState<Page>(home?'quick':'main');
  const [added,acknowledge]=useState(false);
  React.useEffect(()=>{if(page!=='main')acknowledge(false)},[page]);
  const [temporary,limit]=useState(false);
  const [scrolling,setScrolling]=useState(false);
  useSpaceHold(scrolling);
  const [returnTo,returnPage]=useState<Page>('rules');
  const [draft,start]=useState<Space>();
  const [rule,edit]=useState<Rule>();
  const [confirm,ask]=useState<{text:string;run:()=>void}>();
  const [error,report]=useState('');

  const editing=page==='editor'||page==='rule';
  useSpaceHold(editing||page==='new'||page==='test'||page==='transfer'||!!confirm);
  const commit:Commit=async(data,explicit,reset)=>{
    report('');
    const ok=await save(data,explicit,reset);
    if(!ok)report(t('Chưa lưu được. Kiểm tra bộ nhớ và thử lại.','Could not save. Check storage and retry.'));
    return ok;
  };
  const copy=(s:Space)=>{start({...s,id:uid()});go('editor')};
  const back=()=>{
    if(busy)return;
    if(confirm){ask(undefined);return}
    report('');
    if(editing){ask({text:t('Bỏ thay đổi chưa lưu?','Discard unsaved changes?'),run:()=>go(page==='editor'?'main':'rules')});return}
    if(page==='quick'||page==='main')close();
    else go(page==='test'?returnTo:'main');
  };
  function choose(id:string|null){
    void commit({...book,manual:temporary?{id,until:Date.now()+3600000}:{id}},true).then(ok=>{
      if(ok){limit(false);if(page==='quick')close()}
    });
  }
  const names={transfer:t('Nhập và xuất','Import & export'),quick:title,main:title,new:t('Tạo không gian','Create space'),editor:t('Tùy chỉnh','Customize'),rules:t('Quy tắc','Rules'),
    rule:t('Điều kiện','Conditions'),test:t('Thử quy tắc','Test rules')};
  const auto=t('Theo quy tắc','Follow rules');
  const receipt=result.manual?(result.manual.until?t('Đến ','Until ')+clock(minute(new Date(result.manual.until))):t('Thủ công','Manual')):
    result.rule?when(result.rule):t('Không có luật khớp','No matching rule');
  const fromHome=page==='quick',rootPage=fromHome||page==='main';
  const nav=<Button small label={rootPage?t('Đóng','Close'):t('Quay lại','Back')} disabled={busy}
    icon={rootPage?'close':'chevron-back'} on={back}/>;
  const disabled=status!=='ready'&&status!=='safe';
  const next=result.next&&new Date(result.next);
  return <Modal visible transparent animationType={ambient.reduceMotion?'none':'fade'} onRequestClose={back} statusBarTranslucent>
    <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={{flex:1,backgroundColor:u.scrim,alignItems:'center',justifyContent:'flex-end',paddingTop:insets.top+12}}>
      <View accessibilityViewIsModal style={{width:'100%',maxWidth:550,maxHeight:'97%',height:rootPage||page==='new'||page==='transfer'?undefined:'97%',borderTopLeftRadius:28,borderTopRightRadius:28,backgroundColor:u.sheet,paddingBottom:Math.max(12,insets.bottom)}}>
        <View style={[row,{paddingLeft:rootPage?19:8,paddingRight:12,paddingTop:12,paddingBottom:10,gap:3}]}>
          {!rootPage&&nav}
          <Text accessibilityRole="header" style={{flex:1,color:u.text,fontWeight:'700',fontSize:22}}>{names[page]}</Text>
          {page==='main'&&status==='ready'&&<Button small icon="ellipsis-horizontal" test="spaces-transfer" disabled={busy}
            label={t('Nhập và xuất không gian','Import and export spaces')} on={()=>{acknowledge(false);go('transfer')}}/>}
          {rootPage&&nav}
        </View>
        {error!==''&&<View style={{paddingHorizontal:20}}><Note error>{error}</Note></View>}
        {confirm&&<ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0,flexShrink:0,maxHeight:'70%',backgroundColor:u.card}} contentContainerStyle={{padding:18,gap:10}}>
          <Note>{confirm.text}</Note>
          <View style={[row,{flexWrap:'wrap'}]}>
            <Button label={t('Hủy','Cancel')} on={()=>ask(undefined)}/>
            <Button destructive label={t('Xác nhận','Confirm')} on={()=>{ask(undefined);confirm.run()}}/>
          </View>
        </ScrollView>}
        <ScrollView testID="space-panel" key={page} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
          onScrollBeginDrag={()=>setScrolling(true)} onScrollEndDrag={()=>setScrolling(false)}
          onMomentumScrollBegin={()=>setScrolling(true)} onMomentumScrollEnd={()=>setScrolling(false)}
          pointerEvents={busy||confirm?'none':'auto'} accessibilityElementsHidden={!!confirm}
          contentContainerStyle={{paddingHorizontal:18,paddingBottom:30,gap:12}}>
          {status==='safe'&&<>
            <Note error>{t('Đang dùng Chung sau lỗi giao diện. Tắt quy tắc trước khi thử lại.','Using defaults after a display error. Turn off rules before retrying.')}</Note>
            <Button label={t('Tắt quy tắc và dùng Chung','Disable rules and use defaults')} on={()=>commit({...book,manual:{id:null},rules:book.rules.map(r=>({...r,enabled:false}))},true)}/>
          </>}
          {status==='safe'?null:disabled?<>{status==='loading'?<Note>{t('Đang mở…','Loading…')}</Note>:<>
            <Note error>{t('Chưa đọc được cấu hình hoặc dữ liệu đã đổi. Đang dùng Chung và giữ bản gốc.','Settings changed or could not be loaded. Defaults are active. The original is intact.')}</Note>
            <Button label={t('Đọc lại','Reload')} on={()=>{report('');go('main');void reload()}}/>
            {status==='invalid'&&<Button label={t('Đặt lại Không gian','Reset spaces')} destructive on={()=>ask({text:t('Xóa toàn bộ cấu hình Không gian trên máy này?','Erase all space settings on this device?'),run:()=>commit(book,true,true)})}/>}
          </>}</>:<>
            {page==='transfer'&&<Transfer book={book} commit={commit} done={()=>{acknowledge(true);go('main')}}/>}
            {(page==='main'||fromHome)&&<>
              {added&&<Tap accessibilityRole="button" accessibilityLabel={t('Ẩn thông báo','Dismiss message')} onPress={()=>acknowledge(false)} style={{minHeight:44,justifyContent:'center'}}><Note>{t('Đã thêm bản sao. Quy tắc mới đang tắt.','Copies added. New rules are off.')}</Note></Tap>}
              {!book.items.length?null:<>
                <View style={[row,{paddingBottom:5}]}>
                  <Badge s={result.item}/>
                  <View style={{flex:1,gap:4}}>
                    <Text numberOfLines={2} style={{fontSize:27,color:u.text,fontFamily:DISPLAY_SERIF,fontWeight:'600'}}>{result.item?.name??common}</Text>
                    {result.rule?<Tap accessibilityRole="button" onPress={()=>{returnPage(page);go('test')}} style={{minHeight:44,justifyContent:'center'}}>
                      <Note>{receipt}  ›</Note></Tap>:<Note>{receipt}</Note>}
                    {!result.manual&&next instanceof Date&&<Note>{t('Xét lại','Next check')} · {next.getDate()}/{next.getMonth()+1} · {clock(minute(next))}</Note>}
                  </View>
                </View>
                {result.item?.offerSleep&&currentTrack&&!sleepActive&&!sleepEndOfTrack&&
                  <Button label={t('Hẹn ngủ sau 30 phút','Set a 30-minute sleep timer')} icon="moon-outline"
                    on={()=>ask({text:t('Dừng nhạc sau 30 phút?','Pause playback in 30 minutes?'),run:()=>setSleepTimer(30)})}/>}
                {!!book.rules.length&&<>
                  <Button label={auto} icon="time-outline" selected={!result.manual} test="spaces-auto" on={async()=>{
                    if(await commit({...book,manual:null},true)){limit(false);if(fromHome)close()}
                  }}/>
                  {!result.manual&&<Toggle value={temporary} on={limit} label={t('Chỉ chọn tay trong 1 giờ','Override for one hour')}/>}
                </>}
                <View style={{backgroundColor:u.card,paddingHorizontal:12,borderRadius:20}}>
                  {[undefined,...book.items].map(s=>{
                    const chosen=(result.item?.id??null)===(s?.id??null);
                    return <View key={s?.id??''} style={[row,{gap:2,borderTopWidth:s?StyleSheet.hairlineWidth:0,borderColor:u.border}]}>
                      <Tap testID={'pick-'+(s?.id??'common')} accessibilityRole="button" accessibilityState={{selected:chosen}}
                        accessibilityLabel={s?.name??common} onPress={()=>choose(s?.id??null)} style={[row,{flex:1,paddingVertical:12}]}>
                        <Badge s={s}/><View style={{flex:1,gap:3}}>
                          <Text style={{fontSize:16,fontWeight:'600',color:u.text}}>{s?.name??common}</Text>
                          {s&&<Note>{summary(s,vi)}</Note>}
                        </View>
                        {chosen&&<Ionicons name="checkmark" color={u.text} size={21}/>}
                      </Tap>
                      {s&&!fromHome&&<Button small label={t('Sửa ','Edit ')+s.name} icon="ellipsis-horizontal" on={()=>{start(s);go('editor')}}/>}
                    </View>;
                  })}
                </View>
              </>}
              {fromHome?<Button label={t('Quản lý','Manage')} on={()=>go('main')}/>:!book.items.length?<Starter start={copy}/>:<>
                <Button test="new-space" label={names.new} icon="add" on={()=>go('new')}/>
                <Button test="space-rules" label={names.rules+' · '+book.rules.length} icon="options-outline" on={()=>go('rules')}/>
                <Toggle label={t('Lối tắt dưới lời chào','Shortcut under greeting')} value={book.shortcut} on={shortcut=>commit({...book,shortcut})}/>
              </>}
            </>}
            {page==='new'&&<Starter start={copy}/>}
            {page==='editor'&&draft&&<Editor key={draft.id} initial={draft} book={book} commit={commit} done={()=>go('main')}
              duplicate={s=>copy({...s,name:s.name.slice(0,24)+t(' · Bản 2',' · Copy')})}
              del={s=>ask({text:t('Xóa ','Delete ')+s.name+t(' và các quy tắc liên kết · ',' and linked rules · ')+book.rules.filter(r=>r.target===s.id).length+'?',
                run:async()=>{let next=remove(book,s.id);if(result.item?.id===s.id)next={...next,manual:{id:null}};
                  if(await commit(next,true))go('main')}})}/>}
            {page==='rules'&&<>
              <Note>{t('Quy tắc khớp đầu tiên sẽ thắng. Kéo hoặc dùng mũi tên để đổi ưu tiên.','First match wins. Drag or use arrows to change priority.')}</Note>
              {!!book.rules.length&&<RuleList book={book} edit={r=>{edit(r);go('rule')}} commit={commit}/>}
              <Button label={t('Thêm quy tắc','Add rule')} icon="add" primary test="add-rule" on={()=>{
                edit({id:uid(),target:book.items[0].id,days,start:1320,end:360,all:false,enabled:true});go('rule')
              }}/>
              {!!book.rules.length&&<Button label={names.test} test="sim-open" icon="play-circle-outline" on={()=>{returnPage('rules');go('test')}}/>}
              {result.manual&&<Note>{t('Đang chọn thủ công. Để tự động đổi, chọn “Theo quy tắc” trong Không gian.','Manual selection is active. Choose “Follow rules” in Spaces to switch automatically.')}</Note>}
            </>}
            {page==='test'&&<Simulator book={book}/>}
            {page==='rule'&&rule&&<RuleEditor book={book} initial={rule} commit={commit} done={()=>go('rules')}
              del={()=>ask({text:t('Xóa quy tắc này?','Delete this rule?'),run:async()=>{
                if(await commit({...book,rules:book.rules.filter(r=>r.id!==rule.id)}))go('rules')
              }})}/>}
          </>}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
export function SpaceEntry({home=false}:{home?:boolean}){
  const {book,result}=useSpaces(),u=useUi(),{title,t,common}=useCopy();
  const [open,show]=useState(false);
  if(home&&!open&&(!book.shortcut||!book.items.length))return null;
  return <>
    <Tap testID={home?'home-space':'space-entry'} accessibilityRole="button" accessibilityLabel={title} onPress={()=>show(true)}
      style={[row,home?{alignSelf:'flex-start',minHeight:44,gap:6}:{backgroundColor:u.card,padding:14,borderRadius:20,marginVertical:10}]}>
      {home?<Ionicons name={result.item?.symbol??'layers-outline'} size={16} color={u.text2}/>:<Badge s={result.item}/>}
      {home?<Text numberOfLines={1} style={{fontSize:14,color:u.text2,flexShrink:1}}>{result.item?.name??common}</Text>:
        <View style={{flex:1,gap:4}}>
          <Text style={{color:u.text,fontWeight:'600',fontSize:17}}>{title}</Text>
          <Note>{result.item?.name??t('Dùng cài đặt chung','Using defaults')}</Note>
        </View>}
      <Ionicons name={home?'chevron-down':'chevron-forward'} size={home?14:18} color={u.icon}/>
    </Tap>
    {open&&<Panel home={home} close={()=>show(false)}/>}
  </>;
}
