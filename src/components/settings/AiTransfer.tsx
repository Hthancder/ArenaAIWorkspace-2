import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Platform,ScrollView,Text,TextInput,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useHolySic} from '../../context/HolySicContext';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {SheetModal} from '../ui/SheetModal';
import {DjMiu} from '../screens/DjMiu';
import {useDjAppearance,useDjForeground,useDjScreenReader} from '../screens/useDjAppearance';
import {pickPrivateJSON} from '../../services/ui/privateJsonFile';
import {onAiDjErase} from '../../services/ai-dj/erasure';
import {onAiOffline} from '../../services/net/aiAvailability';
import {describePortableSchedule} from '../../services/ai-dj/portableSchedule';
import {AI_FILE_LIMIT,GROUPS,decodeFile,eligible,token,type Portable,type Group,type Review} from '../../services/ai-dj/portableData';
import {openTransfer,type Transfer} from '../../services/ai-dj/portableTransfer';

type Mode='read'|'write';
const names:Record<Group,[string,string,React.ComponentProps<typeof Ionicons>['name']]> = {
  notes:['Ghi nhớ','Memories','bookmark-outline'],
  roles:['Vai trò','Roles','people-outline'],
  chats:['Trò chuyện','Chats','chatbubbles-outline'],
  schedules:['Lịch DJ','DJ schedules','calendar-outline'],
  recipes:['Công thức mix','Mix recipes','musical-notes-outline'],
  appearance:['Hiển thị Miu','Miu appearance','eye-outline'],
};
const hints:Record<Group,[string,string]> = {
  notes:['Ký ức nhập chỉ ở trên máy. Ngày gốc được giữ nếu có.','Imported memories stay on this device. Original dates are kept when known.'],
  roles:['Vai trò mới chưa được bật. Đọc kỹ hướng dẫn trước khi dùng.','Imported roles stay inactive. Read their instructions before use.'],
  chats:['Chỉ lưu lời trò chuyện. Không dùng đoạn đã nhập làm ngữ cảnh cho AI.','Text archive only. Imported messages are not sent back as context.'],
  schedules:['Lịch được nhập ở trạng thái tạm dừng. Chọn lại nguồn và thời gian trước khi chạy.','Imported schedules are paused. Review the source and time before running.'],
  recipes:['Chỉ lưu công thức. Không tìm nhạc hay thay bản mix đang soạn.','Recipes only. No searches or changes to a mix in progress.'],
  appearance:['Chỉ thay cách Miu hiển thị. Không đổi cấu hình mô hình.','Only changes how Miu appears, not the model settings.'],
};
const pageSize=12;
const fold=(s:string)=>s.trim().toLowerCase().normalize('NFD').replace(/\p{Mark}/gu,'').replace(/đ/g,'d');
const titleOf=(g:Group,vi:boolean)=>names[g][vi?0:1];
const fdate=(at:number,vi:boolean)=>at?new Date(at).toLocaleDateString(vi?'vi-VN':'en-US',{day:'numeric',month:'short',year:'numeric'}):vi?'Không rõ ngày':'Unknown date';
function labels(item:Portable,vi:boolean,reading=false){
  const t=(a:string,b:string)=>vi?a:b;
  switch(item.kind){
    case 'roles':return [item.name,item.style];
    case 'notes':{
      const source=item.source&&({manual:t('Tự viết','Written'),reviewed:t('Đã duyệt','Reviewed'),automatic:t('Tự ghi nhớ','Automatic'),
        requested:t('Theo yêu cầu','Requested'),imported:t('Từ tệp','Imported')} as Record<string,string>)[item.source];
      return [item.text,[source&&reading?t('Tệp ghi: ','File says: ')+source:source,fdate(item.createdAt,vi),item.updatedAt?t('Sửa ','Edited ')+fdate(item.updatedAt,vi):'',
        item.expiresAt?t('Hết hạn ','Expires ')+fdate(item.expiresAt,vi):''].filter(Boolean).join(' · ')];
    }
    case 'chats':return [item.title,item.turns.length+t(' tin nhắn · ',' messages · ')+fdate(item.updatedAt,vi)];
    case 'recipes':{
      const c=item.criteria;
      const occasion=c.occasion&&{focus:t('Tập trung','Focus'),workout:t('Tập luyện','Workout'),unwind:t('Thư giãn','Unwind')}[c.occasion];
      return [item.name,[c.vibe,occasion,c.count+t(' bài',' tracks'),c.minutes?c.minutes+t(' phút',' min'):''].filter(Boolean).join(' · ')];
    }
    case 'schedules':{
      const [title,...detail]=describePortableSchedule(item.plan,vi).split('\n');
      return [title,detail.join('\n')];
    }
    case 'appearance':return [item.field==='mascot'?t('Hiện Miu','Show Miu'):t('Hiện chữ theo nhịp Miu','Reveal text with Miu'),
      item.value?t('Bật','On'):t('Tắt','Off')];
  }
}
function details(row:Review,vi:boolean){
  switch(row.verdict){
    case 'same':return vi?'Đã có hoặc trùng trong tệp':'Already here or repeated in this file';
    case 'current':return vi?'Giữ bản đang dùng':'Keeping your current copy';
    case 'expired':return vi?'Đã hết hạn':'Expired';
    case 'forgotten':return vi?'Đã xoá ở máy này':'Deleted on this device';
    case 'copy':return (vi?'Thêm bản riêng: ':'Add a copy: ')+row.copyName;
    case 'change':return row.item.kind==='appearance'?(row.item.value?(vi?'Tắt → Bật':'Off → On'):(vi?'Bật → Tắt':'On → Off')):'';
    default:return '';
  }
}
function Transcript({item,vi}:{item:Extract<Portable,{kind:'chats'}>;vi:boolean}){
  const [count,setCount]=useState(6);
  return <View style={s.transcript}>{item.turns.slice(0,count).map((turn,i)=>
    <View key={i}><Text style={s.kicker}>{turn.role==='assistant'?'Miu':vi?'Bạn':'You'}</Text><Text style={s.body}>{turn.text}</Text></View>)}
    {count<item.turns.length?<Tap accessibilityRole="button" onPress={()=>setCount(n=>n+6)} style={s.link}>
      <Text style={s.accent}>{vi?'Đọc tiếp':'Read more'}</Text></Tap>:null}</View>;
}
function message(e:unknown,vi:boolean){
  const code=e instanceof Error?e.message:'';
  switch(code){
    case 'extension':case 'format':case 'invalid':return vi?'Chọn tệp .json dữ liệu AI của HolySic. Tệp này không đúng định dạng.':'Choose a HolySic AI .json file. This format is not supported.';
    case 'size':return vi?'Mỗi tệp tối đa 4 MB và 4.000 mục. Hãy chia thành các nhóm nhỏ hơn.':'Maximum 4 MB and 4,000 items per file. Try smaller groups.';
    case 'capacity':return vi?'Nhóm này không còn đủ chỗ. Chọn ít mục hơn hoặc dọn bớt.':'Not enough space in this group. Select fewer items or free up space.';
    case 'profile':return vi?'Hãy trở về hồ sơ chính của bạn rồi mở lại.':'Return to your own profile and open this again.';
    case 'changed':return vi?'Dữ liệu vừa thay đổi. Mở lại để xem bản mới.':'Data changed. Open again to review the latest copy.';
    case 'share':return vi?'Không mở được trang chia sẻ trên máy này.':'Sharing is unavailable on this device.';
    default:return vi?'Chưa xác nhận được. Kiểm tra lại dữ liệu và dung lượng trên máy.':'Not confirmed. Check your local data and available storage.';
  }
}

export function AiTransfer({vi,refresh}:{vi:boolean;refresh:()=>void}){
  const t=(a:string,b:string)=>vi?a:b;
  const {prefs,ambient}=useHolySic(),view=useDjAppearance(),foreground=useDjForeground(),reader=useDjScreenReader();
  const [mode,setMode]=useState<Mode|null>(null),[transfer,setTransfer]=useState<Transfer>();
  const [group,setGroup]=useState<Group>(),[keys,setKeys]=useState(new Set<string>());
  const [filter,setFilter]=useState('');
  const [expanded,setExpanded]=useState(''),[reviewing,setReviewing]=useState(false),[page,setPage]=useState(0);
  const [status,setStatus]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const scroller=useRef<ScrollView>(null),ticket=useRef(0),working=useRef(false),insets=useSafeAreaInsets();
  const move=()=>{setExpanded('');setPage(0);scroller.current?.scrollTo({y:0,animated:false})};
  const reset=()=>{move();setFilter('');setGroup(undefined);setKeys(new Set());setReviewing(false);setError('');setStatus('')};
  const close=()=>{
    ++ticket.current;working.current=false;
    setMode(null);setTransfer(undefined);setBusy(false);reset();
  };
  useEffect(()=>{
    const off=onAiOffline(close),erase=onAiDjErase(close);
    return ()=>{++ticket.current;off();erase()};
  },[]);
  useEffect(()=>{
    if(!transfer||typeof window==='undefined'||typeof document==='undefined')return;
    const changed=()=>{
      if(!working.current)try{transfer.guard()}catch{close();setError(message(Error('changed'),vi))}
    };
    window.addEventListener('storage',changed);changed();
    return ()=>window.removeEventListener('storage',changed);
  },[transfer,vi]);
  const start=async(action:Mode)=>{
    if(working.current)return;
    const request=++ticket.current;
    reset();working.current=true;setBusy(true);
    try{
      const text=action==='read'?await pickPrivateJSON('.json',AI_FILE_LIMIT):undefined;
      if(request!==ticket.current||action==='read'&&text===undefined)return;
      const next=await openTransfer(text===undefined?undefined:decodeFile(text));
      if(request!==ticket.current)return;
      setTransfer(next);setMode(action);
      const kinds=new Set(next.rows.map(r=>r.item.kind));
      if(kinds.size===1)setGroup([...kinds][0]);
    }catch(e){if(request===ticket.current)setError(message(e,vi))}
    finally{if(request===ticket.current){working.current=false;setBusy(false)}}
  };
  const reading=mode==='read';
  const apply=async()=>{
    if(!reviewing||!transfer||!keys.size||working.current)return;
    const request=++ticket.current,live=()=>request===ticket.current;
    working.current=true;setBusy(true);setError('');
    try{
      await transfer.commit(keys,live);
      if(!live())return;
      const n=keys.size;
      if(!reading){
        close();
        setStatus(Platform.OS==='web'?t('Đã tạo tệp. Kiểm tra mục Tải xuống.','File created. Check your downloads.'):
          t('Đã mở trang chia sẻ. Kiểm tra nơi bạn chọn lưu.','Share sheet opened. Check where you chose to save it.'));
        return;
      }
      refresh();
      const success=t('Đã nhập ','Imported ')+n+' · '+titleOf(group!,vi);
      const next=await openTransfer(transfer.file).catch(()=>undefined);
      if(!live())return;
      if(!next||next.scope!==transfer.scope){close();setStatus(success);return}
      reset();setTransfer(next);setStatus(success);
    }catch(e){
      if(!live())return;
      if(e instanceof Error&&['changed','profile'].includes(e.message)){close();setError(message(e,vi))}
      else {setError(message(e,vi));setReviewing(false);move()}
    }finally{if(live()){working.current=false;setBusy(false)}}
  };
  const rows=transfer?.rows??[],part=rows.filter(r=>r.item.kind===group),term=fold(filter);
  const shown=reviewing?rows.filter(r=>keys.has(token(r.item))):term?
    part.filter(r=>r.verdict!=='forgotten'&&fold(labels(r.item,vi).join(' ')).includes(term)):part;
  const pageRows=shown.slice(page*pageSize,(page+1)*pageSize);
  const many=shown.length>pageSize;
  const checked=shown.filter(r=>r.verdict==='new');
  const selected=checked.every(r=>keys.has(token(r.item)));
  const toggle=(values:Review[],remove:boolean)=>{
    const copy=new Set(keys);
    for(const r of values){if(remove)copy.delete(token(r.item));else copy.add(token(r.item))}
    setKeys(copy);
  };
  const back=()=>{
    if(reviewing)setReviewing(false);
    else {setFilter('');setGroup(undefined);if(reading)setKeys(new Set())}
    setError('');move();
  };
  const title=reading?t('Nhập dữ liệu AI','Import AI data'):t('Xuất dữ liệu AI','Export AI data');
  const summary=reviewing?t('Kiểm tra lần cuối','One last check'):group?titleOf(group,vi):
    reading?t('Chọn nhóm để nhập','Pick a group to import'):t('Chọn nội dung mang theo','Choose what to take');
  const lead=reviewing?reading?hints[group!][vi?0:1]:t('Đây là tệp văn bản không mã hoá. Chỉ chia sẻ với người bạn tin tưởng.','The file is not encrypted. Only share it with someone you trust.'):
    group?hints[group][vi?0:1]:reading?t('Nhập riêng từng nhóm. Bản đang dùng không bị ghi đè.','Import each group separately. Current copies are kept.'):
    t('Không kèm khoá, quyền, tên hồ sơ hay nhật ký nghe.','No keys, permissions, profile name or listening journal.');
  const ask=reading?t('Nhập','Import'):t('Tạo tệp','Create file');
  return <>
    <View style={s.entry}>
      {(['write','read'] as const).map(key=><Tap key={key} testID={'miu-file-'+key} accessibilityRole="button" disabled={busy}
        onPress={()=>void start(key)} style={s.entryAction}>
        <Ionicons size={19} color={UI.gold} name={key==='write'?'share-outline':'download-outline'}/>
        <Text style={s.entryTitle}>{key==='write'?t('Xuất dữ liệu AI','Export AI data'):t('Nhập từ tệp','Import file')}</Text>
      </Tap>)}
    </View>
    {!mode&&busy&&<ActivityIndicator color={UI.gold}/>}
    {!mode&&!!(status||error)&&<Text accessibilityLiveRegion="polite" style={error?s.error:s.body}>{error||status}</Text>}
    <SheetModal visible={!!mode} title={title} wrapTitle closeLabel={t('Đóng tệp','Close file')}
      onClose={()=>{if(!working.current)close()}} canGestureClose={()=>!working.current}>
      {!mode||!foreground?null:<>
        <ScrollView automaticallyAdjustKeyboardInsets ref={scroller} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled" testID="miu-file-sheet">
          {(group||reviewing)&&<Tap accessibilityRole="button" disabled={busy} onPress={back} style={s.link} testID="miu-file-back">
            <Ionicons name="chevron-back" size={17} color={UI.gold}/>
            <Text style={s.accent}>{reviewing?t('Sửa lựa chọn','Change selection'):
                reading&&keys.size?t('Bỏ chọn và trở lại','Clear picks and go back'):t('Các nhóm','All groups')}</Text></Tap>}
          <View style={s.lead}>
            <View style={s.flex}><Text style={s.heading} accessibilityRole="header">{summary}</Text>
              <Text style={s.body}>{lead}</Text>
            </View>
            {view.ready&&view.mascot?<DjMiu size={64} action={busy?'checking':status?'complete':reviewing?'review':group?'read':'note'}
              animate={!ambient.reduceMotion&&!ambient.lowPower&&prefs.motionFx!=='off'&&!reader}/>:null}
          </View>
          {reading&&transfer?.file?.legacy&&<Text style={s.info}>{t('Tệp cũ · Chỉ đọc ghi nhớ, chưa xác minh nguồn. Các quyền cũ không được nhập.','Older file · Memories only. Source unverified; old permissions are ignored.')}</Text>}
          {!!status&&<Text style={s.accent} accessibilityLiveRegion="polite">{status}</Text>}
          {!!error&&<Text accessibilityLiveRegion="assertive" style={s.error}>{error}</Text>}
          {!group&&!reviewing&&GROUPS.map(kind=>{
            const part=rows.filter(r=>r.item.kind===kind),open=part.filter(eligible).length;
            const n=part.filter(r=>keys.has(token(r.item))).length;
            if(!part.length)return null;
            return <Tap key={kind} onPress={()=>{move();setStatus('');setGroup(kind)}} disabled={busy} accessibilityRole="button"
              style={s.line} testID={'miu-file-'+kind}>
              <Ionicons name={names[kind][2]} color={n?UI.gold:UI.text2} size={21}/>
              <View style={s.flex}><Text style={s.name}>{titleOf(kind,vi)}</Text>
                {reading&&open!==part.length?<Text style={s.body}>{open?t(open+' mục có thể nhập',open+' available'):t('Không có mục mới','Nothing new')}</Text>:null}
              </View>
              <Text style={n?s.accent:s.body}>{n?n+' / ':''}{part.length}</Text>
              <Ionicons name="chevron-forward" size={16} color={UI.text2}/>
            </Tap>;
          })}
          {!reviewing&&part.length>pageSize&&<View style={s.search}>
            <Ionicons name="search" size={17} color={UI.text2}/>
            <TextInput value={filter} onChangeText={v=>{setFilter(v);setPage(0);setExpanded('')}}
              accessibilityLabel={t('Tìm trong nhóm','Find in group')} placeholder={t('Tìm trong nhóm','Find in group')}
              autoCorrect={false} maxLength={160} placeholderTextColor={UI.text2} style={s.input}/>
            {!!filter&&<Tap accessibilityRole="button" accessibilityLabel={t('Xoá từ khoá','Clear search')}
              style={s.box} onPress={()=>{setFilter('');setPage(0);setExpanded('')}}>
              <Ionicons name="close-circle" color={UI.text2} size={19}/></Tap>}
          </View>}
          {!reviewing&&!!term&&!shown.length&&<Text style={s.body}>{t('Không tìm thấy mục nào.','No matching items.')}</Text>}
          {!reviewing&&group&&checked.length>1?<Tap onPress={()=>toggle(checked,selected)} accessibilityRole="button"
            style={s.link} disabled={busy} testID="miu-file-group">
            <Text style={s.accent}>{selected?t('Bỏ chọn','Clear selection'):term?t('Chọn kết quả mới','Select new matches'):reading?t('Chọn các mục mới','Select new items'):t('Chọn nhóm này','Select this group')} · {checked.length}</Text>
          </Tap>:null}
          {pageRows.map((row,index)=>{
            const item=row.item,id=token(item),picked=keys.has(id),allowed=eligible(row),open=expanded===id;
            const erased=row.verdict==='forgotten';
            const [name,subtitle]=erased?[titleOf(item.kind,vi),'']:labels(item,vi,reading),note=details(row,vi);
            const explain=item.kind==='chats'||item.kind==='schedules'||name.length>42||subtitle.length>54;
            const toggleRow=()=>{if(explain)setExpanded(open?'':id);else if(!reviewing&&allowed)toggle([row],picked)};
            return <View style={s.record} key={id}>
              <View style={s.align}>
                {!reviewing&&<Tap accessibilityRole="checkbox" accessibilityState={{checked:picked,disabled:!allowed}} accessibilityLabel={name}
                  style={s.box} disabled={!allowed||busy} testID={'miu-file-pick-'+index} onPress={()=>toggle([row],picked)}>
                  <Ionicons name={picked?'checkmark-circle':allowed?'ellipse-outline':'remove-circle-outline'} color={picked?UI.gold:allowed?UI.text2:UI.text3} size={25}/>
                </Tap>}
                <Tap accessibilityRole={explain?'button':undefined} accessibilityState={explain?{expanded:open}:undefined}
                  disabled={busy||erased||!explain&&(!allowed||reviewing)} style={s.item} onPress={toggleRow}
                  testID={'miu-file-info-'+index}>
                  <View style={s.flex}>
                    {reviewing&&!reading&&<Text style={s.kicker}>{titleOf(item.kind,vi)}</Text>}
                    <Text style={s.name} numberOfLines={open||reviewing||!explain?undefined:2}>{name}</Text>
                    {!!subtitle&&<Text style={s.body} numberOfLines={open||reviewing||!explain?undefined:2}>{subtitle}</Text>}
                    {!!note&&<Text style={allowed?s.accent:s.body}>{note}</Text>}
                  </View>
                  {explain&&!erased&&<Ionicons name={open?'chevron-up':'chevron-down'} size={16} color={UI.text2}/>}
                </Tap>
              </View>
              {open&&item.kind==='chats'?<Transcript item={item} vi={vi}/>:null}
              {open&&item.kind==='schedules'&&<View style={s.transcript}>
                <Text style={s.body}>{[item.plan.plan.date,item.plan.plan.endDate].filter(Boolean).join(' → ')} · {t('Tối đa ','Up to ')}{item.plan.plan.limit}{t(' lượt',' runs')}</Text>
                {item.plan.history.map(h=><Text key={h.at} style={s.body}>{new Date(h.at).toLocaleString(vi?'vi-VN':'en-US',{timeZone:item.plan.plan.zone})} · {({
                  playback:t('Lịch phát','Playback'),ready:t('Đã xong','Ready'),skipped:t('Đã bỏ qua','Skipped'),empty:t('Trống','Empty'),missed:t('Bỏ lỡ','Missed'),source_changed:t('Nguồn đã đổi','Source changed')})[h.state]}</Text>)}
              </View>}
            </View>;
          })}
          {many?<View style={s.pager}>
            <Tap accessibilityRole="button" accessibilityLabel={t('Trang trước','Previous page')} style={s.box} disabled={page<=0}
              onPress={()=>{move();setPage(page-1)}}><Ionicons name="arrow-back" size={20} color={page>0?UI.gold:UI.text3}/></Tap>
            <Text style={s.body}>{page+1} / {Math.ceil(shown.length/pageSize)}</Text>
            <Tap accessibilityRole="button" accessibilityLabel={t('Trang sau','Next page')} style={s.box} disabled={(page+1)*pageSize>=shown.length}
              onPress={()=>{move();setPage(page+1)}}><Ionicons name="arrow-forward" size={20} color={(page+1)*pageSize<shown.length?UI.gold:UI.text3}/></Tap>
          </View>:null}
          {!rows.length&&<Text style={s.info}>{t('Không có mục phù hợp.','Nothing eligible.')}</Text>}
          {!reviewing&&!!transfer?.broken.length&&<Text style={s.error}>{t('Không đọc được: ','Unavailable: ')+transfer.broken.map(g=>titleOf(g,vi)).join(', ')}</Text>}
          {!reviewing&&!!transfer?.omitted&&<Text style={s.body}>{t('Đã bỏ qua ','Skipped ')+transfer.omitted+t(' mục riêng tư, quá hạn hoặc không hợp lệ.',' private, expired or invalid items.')}</Text>}
          {!group&&!reviewing&&<Text style={s.meta}>{reading?
            ((transfer?.file?.stamp?fdate(Date.parse(transfer.file.stamp),vi)+' · ':'')+t('Không gửi dữ liệu cho AI.','Nothing sent to AI.')):
            t('Chỉ nội dung được chọn sẽ vào tệp. Không kèm tác vụ đang chạy, kết quả riêng tư hay cấu hình kết nối.','Only selected data goes into the file. Live tasks, private results and connection settings are excluded.')}</Text>}
        </ScrollView>
        {!!keys.size&&<View style={[s.footer,{paddingBottom:Math.max(14,insets.bottom)}]}>
          <Tap style={s.commit} disabled={busy} accessibilityRole="button" onPress={()=>{if(reviewing)void apply();else{setReviewing(true);move()}}}
            testID={reviewing?'miu-file-commit':'miu-file-review'}>
            {busy?<ActivityIndicator color={UI.inv}/>:<Text style={s.commitLabel}>{reviewing?ask:t('Xem lại','Review')} · {keys.size}</Text>}
          </Tap>
        </View>}
      </>}
    </SheetModal>
  </>;
}

const s=themedSheet(()=>({
  entry:{flexDirection:'row',flexWrap:'wrap',gap:10,paddingVertical:5},
  entryAction:{flexGrow:1,flexBasis:136,minHeight:50,padding:12,gap:9,flexDirection:'row',alignItems:'center',backgroundColor:UI.fg(.06),borderRadius:15},
  entryTitle:{fontSize:14,fontWeight:'700',color:UI.text,flexShrink:1},
  pad:{paddingHorizontal:20,paddingBottom:42},
  lead:{flexDirection:'row',gap:14,alignItems:'center',paddingTop:10,paddingBottom:22},
  flex:{flex:1,minWidth:0,gap:5},
  heading:{fontSize:23,fontWeight:'800',color:UI.text,letterSpacing:-.55},
  body:{fontSize:14,lineHeight:20,color:UI.text2,flexShrink:1},
  info:{color:UI.text2,fontSize:14,lineHeight:20,marginBottom:16},
  kicker:{fontSize:13,color:UI.gold,fontWeight:'700',marginBottom:4},
  line:{flexDirection:'row',alignItems:'center',gap:15,borderTopWidth:1,borderTopColor:UI.fg(.1),paddingVertical:18,minHeight:62},
  name:{fontSize:16,lineHeight:22,fontWeight:'600',color:UI.text,flexShrink:1},
  accent:{color:UI.gold,fontSize:14,fontWeight:'600',lineHeight:20,flexShrink:1},
  meta:{fontSize:13,lineHeight:19,color:UI.text2,marginTop:14,paddingBottom:7},
  record:{borderTopWidth:1,borderTopColor:UI.fg(.1),paddingVertical:12},
  align:{flexDirection:'row',alignItems:'flex-start',gap:6},
  box:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  item:{flex:1,flexDirection:'row',gap:8,alignItems:'center',minHeight:44},
  link:{flexDirection:'row',gap:4,alignItems:'center',minHeight:44,alignSelf:'flex-start'},
  search:{minHeight:46,marginBottom:8,borderRadius:14,paddingHorizontal:12,backgroundColor:UI.fg(.06),flexDirection:'row',gap:8,alignItems:'center'},
  input:{color:UI.text,fontSize:15,minHeight:44,flex:1,minWidth:0},
  transcript:{padding:12,gap:16,marginTop:12,borderRadius:14,backgroundColor:UI.fg(.045)},
  pager:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  error:{color:UI.danger,fontSize:14,lineHeight:20,marginBottom:12},
  footer:{borderTopWidth:1,borderTopColor:UI.fg(.1),paddingHorizontal:20,paddingTop:12},
  commit:{borderRadius:24,minHeight:48,alignItems:'center',justifyContent:'center',padding:12,backgroundColor:UI.text},
  commitLabel:{fontSize:16,fontWeight:'700',textAlign:'center',color:UI.inv},
}));
