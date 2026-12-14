import {Ionicons} from '@expo/vector-icons';
import React,{useEffect,useRef,useState} from 'react';
import {AccessibilityInfo,findNodeHandle,PanResponder,Platform,ScrollView,StyleSheet,Switch,Text,View,useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {SWIPE_COLORS} from '../../constants/theme';
import {useHolySic} from '../../context/HolySicContext';
import {useSpaceHold,useSpaces} from '../../services/spaces/runtime';
import {overlay} from '../../services/spaces/model';
import {origin,resolveLook} from '../../services/playback/playerLook';
import {useSessionLook} from '../../services/playback/sessionLook';
import {fitInk} from '../../services/ui/signature';
import {styleName} from '../player/PlayerStylePreview';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {SheetModal} from '../ui/SheetModal';
import {CoverPad} from '../player/CoverPad';
import {SwipeRow} from '../ui/SwipeRow';
import {reloadControls,saveControls,useHandedness} from '../../services/ui/handednessStore';
import {
  assignSlot,canUseCover,changes,copyField,coverChoices,deckOrder,defaultControls,mergeControls,
  placeTool,swipes,tools,withPriority,
  type Book,type Controls,type Group,type Hand,type Swipe,type Tool,type Toolbar,
} from '../../services/ui/handedness';

type Icon=React.ComponentProps<typeof Ionicons>['name'];
const icons:Record<Tool|Swipe,Icon>={
  lyrics:'chatbubble-ellipses-outline',queue:'list',audioLab:'options-outline',sleep:'moon-outline',
  like:'heart-outline',download:'download-outline',next:'return-down-forward',last:'list',
};
const focus=(v:View|null)=>{
  if(!v)return;
  if(Platform.OS==='web')v.focus();
  else {const id=findNodeHandle(v);if(id)AccessibilityInfo.setAccessibilityFocus(id);}
};

export function HandednessEntry(){
  const {prefs,palette}=useHolySic();
  const {value,ready,error}=useHandedness();
  const {width,fontScale}=useWindowDimensions();
  const compact=width<360||fontScale>1.15||error;
  const ref=useRef<View>(null);
  const [base,open]=useState<Book|null>(null);
  const vi=prefs.language==='vi',hand=value.toolbar.hand;
  const title=vi?'Thuận tay':'Handedness';
  const detail=hand==='standard'&&value.toolbar.custom?(vi?'Tự xếp':'Custom'):hand==='left'?(vi?'Tay trái':'Left hand'):hand==='right'?(vi?'Tay phải':'Right hand'):(vi?'Như hiện tại':'As is');
  const status=error?(vi?'Lỗi đọc · Thử lại':'Read failed · Retry'):detail;
  return <>
    <Tap ref={ref} testID="hs-personal-hand" disabled={!ready} accessibilityRole="button"
      accessibilityLabel={title} accessibilityValue={{text:status}}
      onPress={()=>error?void reloadControls():open(value)} style={[s.row,s.entry]}>
      <View style={[s.icon,{backgroundColor:palette.accent}]}><Ionicons name="hand-left" size={20} color={fitInk(palette.onAccent,palette.accent)}/></View>
      <View style={{flex:1,minWidth:0}}>
        <Text style={[s.title,compact&&{fontSize:16}]}>{title}</Text>
        {compact&&<Text style={[s.note,{marginTop:3,marginBottom:0}]}>{status}</Text>}
      </View>
      {!compact&&<Text style={[s.note,{flexShrink:1}]}>{status}</Text>}
      <Ionicons name="chevron-forward" size={17} color={UI.text2}/>
    </Tap>
    {base&&<EditHand initial={base} close={()=>{open(null);requestAnimationFrame(()=>focus(ref.current));}}/>}
  </>;
}

function EditHand({initial,close}:{initial:Book;close:()=>void}){
  useSpaceHold();
  const {prefs,palette,haptic,showToast,rawPrefs,currentTrack,queue,queueIndex,playlists}=useHolySic();
  // Settings intentionally reads base preferences. The cover, however, belongs to
  // the current Player (including scoped looks and the active Space).
  const space=useSpaces().result.item;
  const visual=React.useMemo(()=>overlay(rawPrefs,space),[rawPrefs,space]);
  const row=queue[queueIndex];
  const list=row?.id===currentTrack?.id?origin(row)?.playlist:undefined;
  const look=resolveLook(visual.prefs,currentTrack,list&&playlists.some(p=>p.id===list)?list:undefined,useSessionLook());
  const dial=currentTrack?.isLive&&(look.style==='POSTER'||look.style==='FLAGSHIP');
  const tint=fitInk(palette.accent,UI.bg);
  const tr=(a:string,b:string)=>prefs.language==='vi'?a:b;
  const {width,fontScale}=useWindowDimensions(),insets=useSafeAreaInsets();
  const narrow=width<360||fontScale>1.15;
  const scope=look.source==='session'?tr('Phiên này','This session'):
    look.source.startsWith('song:')?tr('Riêng bài này','This song'):
    look.source.startsWith('list:')?tr('Playlist này','This playlist'):
    look.source.startsWith('album:')?tr('Album này','This album'):
    space&&visual.source('playerStyle')===space.id?tr('Không gian','Space'):tr('Mặc định','Default');
  const [base,setBase]=useState(initial);
  const [d,setDraft]=useState<Controls>(initial);
  const [group,expand]=useState<'toolbar'|'gestures'>();
  const [select,pick]=useState<number|'hold'|'double'>();
  const [swap,offer]=useState<Swipe>();
  const [proposal,propose]=useState<Toolbar>();
  const [discard,askDiscard]=useState(false);
  const [failed,fail]=useState(false);
  const [conflict,setConflict]=useState<{fresh:Book;keys:Group[]}>();
  const [busy,setBusy]=useState(false);
  const saving=useRef(false),alive=useRef(true);
  const [announcement,announce]=useState('');
  const [previewAt,setPreviewAt]=useState<'swipe'|'cover'>();
  const heading=useRef<View>(null),scroll=useRef<ScrollView>(null),saveButton=useRef<View>(null);
  useEffect(()=>{
    if(!failed||discard||conflict)return;
    const frame=requestAnimationFrame(()=>focus(saveButton.current));
    return ()=>cancelAnimationFrame(frame);
  },[failed,discard,conflict]);
  useEffect(()=>{
    alive.current=true;
    // Focus once on entry, never steal it back from someone already editing.
    const t=setTimeout(()=>focus(heading.current),Platform.OS==='web'?0:350);
    return ()=>{alive.current=false;clearTimeout(t);};
  },[]);
  const bar=d.toolbar,toolsNow=deckOrder(proposal??bar),dirty=changes(base,d).length>0;
  const title=tr('Thuận tay','Handedness');
  const names={
    standard:tr('Như hiện tại','As is'),left:tr('Tay trái','Left hand'),right:tr('Tay phải','Right hand'),
    lyrics:tr('Lời nhạc','Lyrics'),queue:tr('Hàng chờ','Queue'),audioLab:'Audio Lab',sleep:tr('Hẹn giờ','Sleep timer'),
    like:tr('Yêu thích','Like'),next:tr('Phát kế','Play next'),last:tr('Thêm cuối','Play last'),download:tr('Mở tải xuống','Download options'),
    none:tr('Không làm gì','No action'),menu:tr('Menu bài','Track menu'),
    toolbar:tr('Dãy công cụ','Toolbar'),lower:tr('Tầm với thấp','Lower reach'),slots:tr('Vuốt dòng bài','Swipe a song'),
    double:tr('Chạm hai lần','Double tap'),hold:tr('Nhấn giữ','Touch and hold'),
  };
  const right=tr('Vuốt sang phải','Swipe right'),left=tr('Vuốt sang trái','Swipe left');
  const slotName=(i:number)=>(i<2?right:left)+' · '+(i%2+1);
  const say=(label:string)=>{announce(label);if(Platform.OS==='ios')AccessibilityInfo.announceForAccessibility(label);};
  function preview(at:'swipe'|'cover',label:string){
    setPreviewAt(at);say(label);
  }
  function patch(value:Partial<Controls>){
    setDraft({...d,...value});fail(false);offer(undefined);pick(undefined);propose(undefined);setPreviewAt(undefined);announce('');
  }
  const hasEdits=dirty||!!proposal;
  const cancel=()=>{if(!saving.current){if(hasEdits)askDiscard(true);else close();}};
  async function save(){
    if(saving.current||!dirty||proposal)return;
    saving.current=true;setBusy(true);fail(false);
    const result=await saveControls(base,d);
    if(!alive.current)return;
    if(result.ok){close();showToast(tr('Đã lưu cách điều khiển','Controls saved'));return;}
    saving.current=false;setBusy(false);
    if(result.fresh&&result.conflicts)setConflict({fresh:result.fresh,keys:result.conflicts});
    else fail(true);
    scroll.current?.scrollTo({y:0,animated:false});
  }
  const position=(k:Tool,i:number)=>names[k]+tr(', vị trí ', ', position ')+(i+1)+tr(' trên 4',' of 4');
  const display=(value:Controls,k:Group)=>{
    if(k==='toolbar')return [names[value.toolbar.hand],...deckOrder(value.toolbar).map(t=>names[t])].join(' · ');
    if(k==='lower')return value.toolbar.lower?tr('Bật','On'):tr('Tắt','Off');
    if(k==='slots')return value.slots.map(s=>names[s??'none']).join(' · ');
    return names[value[k]];
  };
  function resolve(key:Group,keepMine:boolean){
    if(!conflict)return;
    const updated=keepMine?d:copyField(d,conflict.fresh,key);
    const pending=conflict.keys.filter(k=>k!==key);
    if(pending.length){setDraft(updated);setConflict({...conflict,keys:pending});return;}
    setDraft(mergeControls(base,updated,conflict.fresh).next);
    setBase(conflict.fresh);setConflict(undefined);
  }
  const move=(from:number,to:number,exchange=false)=>{
    const next=placeTool(bar,from,to,exchange);
    if(next===bar)return;
    patch({toolbar:next});
    haptic('selection');say(position(toolsNow[from],to));
  };
  const chooseHand=(hand:Hand)=>{
    if(bar.custom&&hand!==bar.hand&&hand!=='standard'){
      propose({...bar,hand,order:deckOrder(bar).reverse()});return;
    }
    patch({toolbar:bar.custom?{...bar,hand}:withPriority({...bar,order:null},hand)});
  };
  const action=(text:string,onPress:()=>void,selected?:boolean,id?:string,secondary=false)=>
    <Tap key={id??text} accessibilityRole={selected===undefined?'button':'radio'} accessibilityLabel={text}
      accessibilityState={selected===undefined?undefined:{checked:selected}} testID={id} onPress={onPress}
      style={[s.row,s.action,selected&&{backgroundColor:UI.fg(.07)}]}>
      <Text style={[s.label,{color:secondary?UI.text2:selected===false?UI.text:tint}]}>{text}</Text>
      {selected&&<Ionicons name="checkmark" color={tint} size={18}/>}
    </Tap>;
  const reset=(text:string,value:Partial<Controls>)=>action(text,()=>patch(value),undefined,undefined,true);
  const section=(key:'toolbar'|'gestures',icon:Icon,text:string)=>
    <Tap accessibilityRole="button" accessibilityState={{expanded:group===key}} accessibilityLabel={text}
      testID={'hs-personal-'+key} style={[s.row,s.section]} onPress={()=>{expand(group===key?undefined:key);pick(undefined);offer(undefined);announce('');}}>
      <Ionicons name={icon} size={20} color={UI.text2}/>
      <Text style={[s.title,{flex:1}]}>{text}</Text>
      <Ionicons name={group===key?'chevron-up':'chevron-down'} size={16} color={UI.text2}/>
    </Tap>;
  function pickSlot(i:number,value:Swipe|null){
    if(value&&d.slots[i]!==value&&d.slots.includes(value)){offer(value);return;}
    patch({slots:assignSlot(d.slots,i,value)});
  }
  const trial=(i:number)=>d.slots.slice(i,i+2).flatMap(k=>k?[{
    key:k,label:names[k],icon:icons[k],color:SWIPE_COLORS[({like:'pink',next:'indigo',last:'orange',download:'green'} as const)[k]],
    shortLabel:narrow?{like:tr('Thích','Like'),next:tr('Kế','Next'),last:tr('Cuối','Last'),download:tr('Tải…','Get…')}[k]:undefined,
    onPress:()=>preview('swipe',tr('Thử: ','Preview: ')+names[k]),
  }]:[]);
  const header=<View style={[s.row,s.header,narrow&&{gap:5,paddingHorizontal:10}]}>
    <Tap disabled={busy} onPress={cancel} style={s.touch} accessibilityLabel={tr('Đóng','Close')} accessibilityRole="button">
      <Ionicons name="chevron-down" size={23} color={UI.text}/>
    </Tap>
    <View ref={heading} accessible tabIndex={-1} accessibilityRole="header" accessibilityLabel={title} style={{flex:1}}>
      <Text style={[s.title,{textAlign:'center'},narrow&&{fontSize:15}]}>{title}</Text>
    </View>
    <Tap ref={saveButton} testID="hs-personal-save" accessibilityRole="button" accessibilityLabel={tr('Lưu','Save')} style={s.touch}
      accessibilityState={{busy,disabled:busy||!dirty||!!proposal||!!conflict||discard}}
      disabled={busy||!dirty||!!proposal||!!conflict||discard} onPress={()=>void save()}>
      <Text style={[s.title,narrow&&{fontSize:15},{color:dirty&&!proposal&&!conflict&&!discard?tint:UI.text3}]}>{busy?'…':tr('Lưu','Save')}</Text>
    </Tap>
  </View>;
  return <SheetModal visible title={title} headerContent={header} onClose={cancel}
    closeLabel={tr('Đóng','Close')}>
    <ScrollView ref={scroll} contentContainerStyle={{paddingHorizontal:16,paddingBottom:Math.max(32,insets.bottom+16)}}
      keyboardShouldPersistTaps="handled">
      {busy&&<Text accessibilityRole="alert" style={s.note}>{tr('Đang lưu…','Saving…')}</Text>}
      {discard?<View style={s.block}>
        <Text accessibilityRole="alert" style={s.title}>{tr('Bỏ các thay đổi chưa lưu?','Discard unsaved changes?')}</Text>
        {action(tr('Tiếp tục sửa','Keep editing'),()=>askDiscard(false))}
        {action(tr('Bỏ thay đổi','Discard changes'),close)}
      </View>:conflict?<View style={s.block}>
        <Text accessibilityRole="alert" style={s.title}>{tr('Cài đặt vừa thay đổi ở nơi khác','Controls changed elsewhere')}</Text>
        {conflict.keys.map(k=><View key={k} style={{marginVertical:8}}>
          <Text style={s.title}>{names[k]}</Text>
          <Text style={s.note}>{tr('Đã lưu: ','Saved: ')+display(conflict.fresh,k)}</Text>
          <Text style={s.note}>{tr('Bản nháp: ','Draft: ')+display(d,k)}</Text>
          {action(tr('Giữ phần tôi sửa','Keep my edits'),()=>resolve(k,true))}
          {action(tr('Dùng bản đã lưu','Use saved value'),()=>resolve(k,false))}
        </View>)}
      </View>:<View pointerEvents={busy?'none':'auto'}>
        {failed&&<Text accessibilityRole="alert" style={[s.note,{color:UI.text}]}>{tr('Chưa lưu được. Bản nháp vẫn còn, nhấn Lưu để thử lại.','Not saved. Your draft is still here. Press Save to retry.')}</Text>}
        <View style={s.preview}>
          <View style={[s.line,{backgroundColor:UI.fg(.2)}]}><View style={[s.line,{width:'43%',backgroundColor:palette.accent}]}/></View>
          <View style={[s.row,{justifyContent:'center',gap:30,minHeight:55}]} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Ionicons name="play-skip-back" size={17} color={UI.text}/>
            <View style={[s.icon,{borderRadius:24,backgroundColor:palette.accent}]}><Ionicons name="play" size={19} color={fitInk(palette.onAccent,palette.accent)}/></View>
            <Ionicons name="play-skip-forward" size={17} color={UI.text}/>
          </View>
          <ToolStrip order={toolsNow} label={position} move={move} disabled={!!proposal} tint={tint}
            hint={selected=>proposal?tr('Thử đảo dãy công cụ','Mirrored preview'):
              selected?names[selected]+tr(' · Chọn vị trí mới',' · Pick a new spot'):
              announcement&&!previewAt?announcement:tr('Kéo hoặc chạm hai nút để đổi chỗ','Drag or tap two icons to swap')}
            lower={bar.lower} left={tr('Dịch trái','Move left')} right={tr('Dịch phải','Move right')}/>
        </View>
        <View style={narrow?s.stack:s.segment}>
          {(['standard','left','right'] as const).map(k=>action(names[k],()=>chooseHand(k),(proposal??bar).hand===k,'hs-personal-hand-'+k))}
        </View>
        {proposal?<View style={s.block}>
          <Text style={s.note}>{tr('Thử đảo dãy công cụ cho tay vừa chọn. Không đổi các nút phát.','Try mirroring just the toolbar for this hand. Playback buttons stay put.')}</Text>
          {action(tr('Giữ cách xếp của tôi','Keep my order'),()=>patch({toolbar:{...bar,hand:proposal.hand}}))}
          {action(tr('Dùng cách xếp này','Use this order'),()=>patch({toolbar:proposal}))}
        </View>:<>
          {section('toolbar','options-outline',names.toolbar)}
          {group==='toolbar'&&<View style={s.block}>
            <Text style={s.note}>{bar.hand==='standard'
              ?tr('Dùng mũi tên để dịch từng vị trí.','Use the arrows to move one place.')
              :tr('Chạm tên để đặt sát mép thuận tay, hoặc dùng mũi tên để dịch từng vị trí.','Tap a name to bring it to your preferred edge, or use the arrows to move one place.')}</Text>
            {toolsNow.map((k,i)=><View key={k} style={s.row}>
              <Tap style={[s.row,{flex:1}]} accessibilityRole="button" disabled={bar.hand==='standard'}
                accessibilityLabel={position(k,i)+(bar.hand!=='standard'?tr(' · Ưu tiên',' · Prioritize'):'')}
                accessibilityState={{selected:bar.hand!=='standard'&&bar.priority===k&&!bar.custom}}
                onPress={()=>patch({toolbar:withPriority(bar,bar.hand,k)})}>
                <Ionicons name={icons[k]} color={UI.text2} size={19}/>
                <Text style={s.label}>{names[k]}</Text>
                {bar.hand!=='standard'&&bar.priority===k&&!bar.custom&&<Ionicons name="checkmark" color={tint} size={16}/>}
              </Tap>
              {([-1,1] as const).map(step=><Tap key={step} disabled={!toolsNow[i+step]} style={s.touch} accessibilityRole="button"
                accessibilityLabel={names[k]+(step<0?tr(' · Dịch trái',' · Move left'):tr(' · Dịch phải',' · Move right'))}
                onPress={()=>move(i,i+step)}>
                <Ionicons name={step<0?'arrow-back':'arrow-forward'} size={20} color={toolsNow[i+step]?tint:UI.fg(.2)}/>
              </Tap>)}
            </View>)}
            <Tap style={[s.row,s.section]} accessibilityRole="switch" accessibilityState={{checked:bar.lower}}
              accessibilityLabel={names.lower} onPress={()=>patch({toolbar:{...bar,lower:!bar.lower}})}>
              <Text style={s.label}>{names.lower}</Text>
              <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Switch accessible={false} focusable={false} tabIndex={-1} value={bar.lower}
                  trackColor={{true:palette.accent,false:UI.fg(.24)}}/>
              </View>
            </Tap>
            <Text style={s.note}>{tr('Hạ dãy công cụ khi cạnh dưới còn chỗ. Trình phát tối giản chỉ hiện mục đã bật.','Moves the toolbar down where room allows. Minimal Player keeps only enabled tools.')}</Text>
            {reset(tr('Đặt lại dãy công cụ','Reset toolbar'),{toolbar:defaultControls.toolbar})}
          </View>}
          {section('gestures','hand-left-outline',tr('Cử chỉ','Gestures'))}
          {group==='gestures'&&<View style={s.block}>
            <Text style={s.title}>{names.slots}</Text>
            <Text style={s.note}>{tr('Vuốt để xem, chạm để thực hiện. Không tự tải hay gỡ bài.','Swipe to reveal, tap to act. No automatic download or removal.')}</Text>
            {[0,2].map(start=><View key={start}>
              <Text style={s.note}>{start?left:right}</Text>
              <View style={narrow?s.stack:s.segment}>
                {[start,start+1].map(i=><Tap key={i} testID={'hs-personal-slot-'+i} style={[s.row,s.action]}
                  accessibilityRole="button" accessibilityState={{expanded:select===i}}
                  accessibilityLabel={slotName(i)+' · '+names[d.slots[i]??'none']}
                  onPress={()=>{pick(i===select?undefined:i);offer(undefined);}}>
                  <Text style={s.label}>{names[d.slots[i]??'none']}</Text>
                  <Ionicons name="chevron-down" size={15} color={UI.text2}/>
                </Tap>)}
              </View>
              {typeof select==='number'&&select>=start&&select<start+2&&(
                swap?<View>
                  <Text style={s.note}>{names[swap]+tr(' đang ở ',' is assigned to ')+slotName(d.slots.indexOf(swap))}</Text>
                  {action(tr('Đổi chỗ','Swap'),()=>patch({slots:assignSlot(d.slots,select,swap)}))}
                  {action(tr('Hủy','Cancel'),()=>offer(undefined))}
                </View>:<>
                  {[...swipes,null].map(k=>action(names[k??'none'],()=>pickSlot(select,k),d.slots[select]===k,'hs-personal-command-'+k))}
                </>
              )}
            </View>)}
            {d.slots.some(Boolean)?<SwipeRow identity="preview" closeLabel={tr('Đóng thao tác','Close actions')}
              key={d.slots.join('/')} fullSwipe={false} leading={trial(0)} trailing={trial(2)}>
              <View testID="hs-personal-swipe-test" style={[s.row,{padding:12,minHeight:62,backgroundColor:UI.sheet,borderRadius:14}]}>
                <Ionicons name="swap-horizontal" color={tint} size={23}/>
                <Text style={s.label}>{tr('Thử vuốt ở đây','Try swiping here')}</Text>
              </View>
            </SwipeRow>:<Text style={s.note}>{tr('Đã tắt thao tác vuốt. Chọn một lệnh để thử.','Swipes are off. Choose an action to try it.')}</Text>}
            {previewAt==='swipe'&&!!announcement&&<Text accessibilityLiveRegion="polite" style={s.note}>{announcement}</Text>}
            {reset(tr('Đặt lại thao tác vuốt','Reset swipes'),{slots:defaultControls.slots})}
            <Text style={[s.title,s.section]}>{tr('Trên bìa','On the cover')}</Text>
            <Text testID="hs-personal-cover-style" style={[s.note,{marginVertical:0}]}>
              {styleName(look.style,prefs.language==='vi')+' · '+scope}
            </Text>
            <Text style={s.note}>{canUseCover(look.style)&&!dial
              ?tr('Chỉ trên bìa trống, không áp dụng cho video hoặc nút phát.','Only on idle artwork, not videos or playback controls.')
              :tr('Không dùng trên bố cục này. Bạn vẫn có thể thử và lưu.','Not used on this layout. You can still try and save gestures.')}</Text>
            {(['double','hold'] as const).map(k=><View key={k}>
              <Tap style={s.row} testID={'hs-personal-'+k} accessibilityRole="button" accessibilityState={{expanded:select===k}}
                onPress={()=>{pick(select===k?undefined:k);offer(undefined);}}>
                <View style={[{flex:1,minWidth:0},narrow?{paddingVertical:6}:s.row]}>
                  <Text style={[s.label,narrow&&{flex:0}]}>{names[k]}</Text>
                  <Text style={[s.note,{flexShrink:1},narrow&&{marginTop:3,marginBottom:0}]}>{names[d[k]]}</Text>
                </View>
                <Ionicons name="chevron-down" size={16} color={UI.text2}/>
              </Tap>
              {select===k&&coverChoices.map(a=>action(names[a],()=>patch({[k]:a}),d[k]===a,'hs-personal-cover-'+a))}
            </View>)}
            {d.hold==='none'&&d.double==='none'
              ?<Text style={s.note}>{tr('Chọn cử chỉ trên bìa để thử tại đây.','Choose a cover gesture to try it here.')}</Text>
              :<View style={[s.row,{minHeight:80,justifyContent:'center',backgroundColor:UI.fg(.05),borderRadius:14}]}>
              <Ionicons name="disc-outline" color={tint} size={28}/>
              <Text style={[s.title,{flexShrink:1}]}>{tr('Thử ở đây','Try here')}</Text>
              <CoverPad preview key={d.hold+d.double} run={k=>preview('cover',names[k]+' · '+names[d[k]])}/>
            </View>}
            {previewAt==='cover'&&!!announcement&&<Text accessibilityLiveRegion="polite" style={s.note}>{announcement}</Text>}
            {(d.hold!=='none'||d.double!=='none')&&reset(tr('Đặt lại cử chỉ trên bìa','Reset cover gestures'),{hold:'none',double:'none'})}
            {reset(tr('Tắt cử chỉ mới','Turn off new gestures'),{hold:'none',double:'none',slots:defaultControls.slots})}
          </View>}
        </>}
      </View>}
    </ScrollView>
  </SheetModal>;
}

function ToolStrip(props:{order:Tool[];label:(t:Tool,i:number)=>string;move:(from:number,to:number,swap?:boolean)=>void;
  disabled:boolean;tint:string;lower:boolean;left:string;right:string;hint:(selected?:Tool)=>string}){
  const {order,label,move,disabled,tint,lower,left,right}=props;
  const strip=useRef<View>(null),[selected,select]=useState<number>(),[target,hover]=useState<number>();
  const bounds=useRef({x:0,y:0,w:0,h:0});
  const index=(x:number,y:number)=>{
    const r=bounds.current;
    return r.w&&x>=r.x&&x<r.x+r.w&&y>=r.y&&y<r.y+r.h?Math.floor(4*(x-r.x)/r.w):-1;
  };
  const latest=useRef(props);latest.current=props;
  const from=useRef(-1),last=useRef(0),start=useRef({x:0,y:0});
  const key=order.join('/')+disabled;
  useEffect(()=>{from.current=-1;select(undefined);hover(undefined);},[key]);
  const pan=useRef(PanResponder.create({
    onStartShouldSetPanResponderCapture:e=>{
      start.current={x:e.nativeEvent.pageX,y:e.nativeEvent.pageY};
      strip.current?.measureInWindow((x,y,w,h)=>{bounds.current={x,y,w,h};});
      return false;
    },
    onMoveShouldSetPanResponderCapture:(_,g)=>g.numberActiveTouches===1&&!latest.current.disabled&&Math.abs(g.dx)>8&&Math.abs(g.dx)>Math.abs(g.dy)*1.6,
    onPanResponderGrant:()=>{from.current=index(start.current.x,start.current.y);select(undefined);},
    onPanResponderMove:(_,g)=>{if(g.numberActiveTouches>1)from.current=-1;hover(index(g.moveX,g.moveY));},
    onPanResponderRelease:(e,g)=>{
      const to=index(e.nativeEvent.pageX??g.moveX,e.nativeEvent.pageY??g.moveY);
      if(from.current>=0&&to>=0&&!latest.current.disabled)latest.current.move(from.current,to);
      from.current=-1;hover(undefined);last.current=Date.now();
    },
    onPanResponderTerminate:()=>{from.current=-1;hover(undefined);last.current=Date.now();},
  })).current;
  return <><View ref={strip} testID="hs-personal-strip" {...pan.panHandlers}
    style={[s.strip,{marginTop:lower?14:2},Platform.OS==='web'&&({touchAction:'pan-y'} as object)]}>
    {order.map((k,i)=><Tap key={k} testID={'hs-personal-preview-'+k}
      disabled={disabled} accessibilityLabel={label(k,i)} accessibilityRole="button"
      accessibilityState={{selected:selected===i}}
      accessibilityActions={[...(i>0?[{name:'decrement',label:left}]:[]),...(i<3?[{name:'increment',label:right}]:[])]}
      onAccessibilityAction={({nativeEvent:e})=>{
        if(e.actionName==='increment')move(i,i+1);
        if(e.actionName==='decrement')move(i,i-1);
      }}
      onPress={()=>{
        if(Date.now()-last.current<350)return;
        if(selected===undefined)select(i);
        else {move(selected,i,true);select(undefined);}
      }}
      style={[s.touch,{flex:1,borderRadius:14},(selected===i||target===i)&&{borderWidth:2,borderColor:tint}]}>
      <Ionicons name={icons[k]} color={UI.text} size={21}/>
    </Tap>)}
  </View>
  <Text accessibilityLiveRegion="polite" style={[s.note,{textAlign:'center',marginTop:10,marginBottom:0}]}>
    {props.hint(selected===undefined?undefined:order[selected])}
  </Text></>;
}
const s=themedSheet(()=>({
  row:{minHeight:46,flexDirection:'row',alignItems:'center',gap:9},
  entry:{borderRadius:20,borderWidth:1,borderColor:UI.fg(.08),backgroundColor:UI.sheet,padding:15,marginTop:12},
  header:{paddingHorizontal:16,marginBottom:10},
  title:{fontSize:17,fontWeight:'700',color:UI.text},
  label:{color:UI.text,fontSize:15,fontWeight:'600',flex:1},
  note:{color:UI.text2,fontSize:13,marginVertical:6},
  icon:{width:36,height:36,borderRadius:11,alignItems:'center',justifyContent:'center'},
  block:{paddingVertical:10,gap:7},
  touch:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  preview:{borderRadius:23,backgroundColor:UI.sheet,borderColor:UI.fg(.1),borderWidth:1,paddingHorizontal:12,paddingVertical:14},
  line:{height:4,borderRadius:3},
  strip:{flexDirection:'row',borderRadius:15,backgroundColor:UI.fg(.07)},
  action:{flexGrow:1,borderRadius:12,paddingHorizontal:9,paddingVertical:6},
  segment:{flexDirection:'row',padding:3,gap:2,backgroundColor:UI.fg(.045),borderRadius:15,marginVertical:10},
  stack:{padding:3,gap:2,backgroundColor:UI.fg(.045),borderRadius:15,marginVertical:10},
  section:{marginTop:10,paddingTop:9,borderTopColor:UI.fg(.12),borderTopWidth:StyleSheet.hairlineWidth},
}));
