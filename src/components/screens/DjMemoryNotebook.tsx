import React,{useEffect,useState} from 'react';
import {AppState,Text,TextInput,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Tap} from '../ui/Tap';
import {T,themedSheet} from '../../theme/ui';
import {currentDjNote,type AiDjMemoryNote} from '../../services/ai-dj/memoryNotes';
import {sameStoredAiDjMemoryNote} from '../../services/ai-dj/memoryStore';
import {MiuNotebook} from './MiuNotebook';

interface Props {
  vi:boolean;
  notes:readonly AiDjMemoryNote[];
  busy:boolean;
  editing?:string;
  settings?:boolean;
  shareManual:boolean;
  shareRequested:boolean;
  selected?:readonly AiDjMemoryNote[];
  selectedAt?:number;
  onEdit:(note:AiDjMemoryNote)=>void;
  onRemove:(note:AiDjMemoryNote)=>void;
  onConfirm:(note:AiDjMemoryNote,period:'today'|'ongoing')=>void;
}

function date(ms:number,vi:boolean){
  const d=new Date(ms);
  try{return d.toLocaleDateString(vi?'vi-VN':'en-US',{day:'numeric',month:'short',year:'numeric'})+
    ' · '+d.toLocaleTimeString(vi?'vi-VN':'en-US',{hour:'2-digit',minute:'2-digit'});}
  catch{return d.toISOString().slice(0,10);}
}
// Dates are displayed to the minute, so merge coincident events in the
// visual timeline without collapsing or rewriting their source timestamps.
const sameMinute=(a?:number,b?:number)=>!!a&&!!b&&Math.floor(a/60000)===Math.floor(b/60000);
const fold=(s:string)=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d').trim();
function source(n:AiDjMemoryNote,vi:boolean){
  switch(n.origin){
    case 'imported':return vi?'Từ bản sao':'Restored';
    case 'requested':return vi?'Bạn dặn Miu':'You asked';
    case 'reviewed':return vi?'Bạn đã duyệt':'Reviewed by you';
    case 'automatic':return vi?'Từ lời bạn kể':'From your words';
    case 'manual':return vi?'Bạn viết':'Written by you';
    default:return vi?'Ghi chú cũ':'Earlier note';
  }
}

/** The same sheet behind Chat and Settings. The list keeps three plain affordances:
 * provenance, edit, remove. Never label a selected input as proof of what a model thought. */
export function DjMemoryNotebook(p:Props){
  const {vi,notes,selected}=p;
  const t=(v:string,e:string)=>vi?v:e;
  const [expanded,setExpanded]=useState('');
  const [query,search]=useState(''),[limit,show]=useState(8);
  const [clock,tick]=useState(Date.now);
  const {width,fontScale}=useWindowDimensions();
  const tight=width/fontScale<290;
  const note=notes.find(row=>row.id===expanded);
  const filter=notes.length>8?fold(query):'';
  const selectedFor=(n:AiDjMemoryNote)=>!!selected?.some(old=>sameStoredAiDjMemoryNote(old,n));
  const matching=filter?notes.filter(row=>fold(row.text).includes(filter)):notes;
  const ranked=selected?.length?[...matching].sort((a,b)=>Number(selectedFor(b))-Number(selectedFor(a))):matching;
  useEffect(()=>{
    let wake:ReturnType<typeof setTimeout>|undefined;
    const refresh=()=>{
      if(wake)clearTimeout(wake);
      const now=Date.now();tick(now);
      const next=notes.reduce((min,n)=>n.expiresAt&&n.expiresAt>now?Math.min(min,n.expiresAt):min,Infinity);
      if(Number.isFinite(next))wake=setTimeout(refresh,Math.min(86400000,next-now+5));
    };
    refresh();
    const sub=AppState.addEventListener('change',refresh);
    return ()=>{sub.remove();if(wake)clearTimeout(wake);};
  },[notes]);
  const when=(label:string,time?:number)=>!!time&&<View style={s.timeline}>
    <Text style={s.dateLabel}>{label}</Text><Text style={s.meta}>{date(time,vi)}</Text>
  </View>;
  function details(n:AiDjMemoryNote){
    const active=currentDjNote(n,clock);
    const scope=!active?t('Đã hết hạn. Miu không dùng ghi chú này nữa.','Expired. Miu no longer uses this note.'):
      n.autoLocalOnly? n.requestedFor&&n.origin==='requested'&&p.shareRequested?
        t('Chỉ gửi khi liên quan và vẫn dùng đúng mô hình, đúng quyền lúc lưu.','Only relevant chats with the original model and permission can use this.'):
        t('Chỉ trên máy. Không đính kèm vào câu hỏi gửi đi.','Device only. Never attached to a provider request.'):
      p.shareManual?t('Chỉ gửi khi phù hợp và còn quyền chia sẻ ghi chú.','Shared only when relevant and permitted.'):
        t('Chia sẻ ghi chú đang tắt.','Note sharing is off.');
    const cause=n.origin==='imported'?t('Bạn chọn nhập từ một bản sao. Quyền chia sẻ không đi theo.','You chose this from a backup. Sharing permissions do not transfer.'):
      n.origin==='automatic'?t('Miu lưu nguyên lời bạn kể, không tự suy diễn.','Miu kept your words from Chat, not a guess about your personality.'):
      n.origin==='requested'?t('Bạn đã dặn Miu nhớ điều này trong Chat.','You asked Miu to keep this in Chat.'):
      n.origin==='reviewed'?t('Bạn đã xem và lưu đề nghị của Miu.','You reviewed and saved a suggestion from Miu.'):
      n.origin==='manual'?t('Bạn tự viết hoặc chỉnh ghi chú này.','You wrote or edited this note.'):
        t('Bản cũ không cho biết ai ghi lại điều này.','The earlier version did not record this source.');
    const editConfirmed=sameMinute(n.updatedAt,n.confirmedAt);
    const saveConfirmed=n.origin!=='imported'&&!n.updatedAt&&sameMinute(n.createdAt,n.confirmedAt);
    const distinctWords=n.occurredAt&&!sameMinute(n.occurredAt,n.updatedAt||n.createdAt);
    return <View style={s.details} testID="dj-note-details">
      <View style={s.wrap}>
        <MiuNotebook stamp={'index-'+n.id}/>
        <Text style={s.why}>{cause}</Text>
      </View>
      {distinctWords&&!n.updatedAt&&when(t('Bạn đã nói','You said it'),n.occurredAt)}
      {when(n.origin==='imported'?t('Lưu ở máy cũ','Original save'):
        saveConfirmed?t('Bạn xác nhận lưu','Save confirmed'):t('Lưu lần đầu','First saved'),n.createdAt)}
      {distinctWords&&!!n.updatedAt&&when(t('Bạn đính chính','You corrected it'),n.occurredAt)}
      {n.importedAt&&n.updatedAt&&n.importedAt<=n.updatedAt?when(t('Nhập vào máy','Restored'),n.importedAt):null}
      {when(editConfirmed?t('Bạn xác nhận sửa','Edit confirmed'):t('Đã sửa','Edited'),n.updatedAt)}
      {(!n.updatedAt||!n.importedAt||n.importedAt>n.updatedAt)&&when(t('Nhập vào máy','Restored'),n.importedAt)}
      {n.confirmedAt?!saveConfirmed&&!editConfirmed&&when(t('Bạn xác nhận','Confirmed by you'),n.confirmedAt):
        <Text style={s.meta}>{t('Chưa có mốc xác nhận.','No confirmation on record.')}</Text>}
      {selectedFor(n)&&when(t('Chọn cho Chat','Chosen for Chat'),p.selectedAt)}
      {when(t('Hết hạn','Expires'),n.expiresAt)}
      <Text style={s.meta}>{scope}</Text>
      {selectedFor(n)&&<Text style={s.meta}>{t('Đã đưa vào ngữ cảnh. Miu có thể dùng hoặc không.','Selected as context for the last exchange. This does not prove it shaped the reply.')}</Text>}
      <View style={s.actions}>
        {(['today','ongoing'] as const).map(period=>{
          const today=period==='today';
          const chosen=active&&!!n.confirmedAt&&(!today?!n.expiresAt:
            !!n.expiresAt&&new Date(n.expiresAt-1).toDateString()===new Date(clock).toDateString());
          const label=today?t('Đến hết hôm nay','Until tonight'):t('Giữ lâu dài','Keep until I change it');
          return <Tap key={period} testID={'dj-note-period-'+period} accessibilityRole="button"
            disabled={p.busy||!!p.editing||chosen} accessibilityState={{selected:chosen,disabled:p.busy||!!p.editing||chosen}}
            accessibilityLabel={label} onPress={()=>p.onConfirm(n,period)} style={s.period}>
            {chosen&&<Ionicons name="checkmark" size={15} color={T.text2}/>}
            <Text style={[s.action,chosen&&{color:T.text2}]}>{label}</Text>
          </Tap>;
        })}
      </View>
      <Text style={s.foot}>{t('Hết hạn thì Miu ngừng dùng. Xoá ghi chú vẫn giữ tin nhắn cũ.','Expiry stops use. Deleting a note keeps your old messages.')}</Text>
    </View>;
  }
  const heading=t('Vì sao Miu nhớ?','Why Miu remembers');
  return <View testID="dj-notebook">
    {notes.length>8&&<TextInput accessibilityLabel={t('Tìm trong ghi chú','Find in notes')}
      placeholder={t('Tìm trong ghi chú','Find in notes')} placeholderTextColor={T.text3} style={s.search}
      value={query} onChangeText={v=>{search(v);show(8);setExpanded('');}} clearButtonMode="while-editing"/>}
    {notes.length>0&&<Text style={s.legend}>{t('Chạm vào ghi chú để xem nguồn và thời hạn.','Tap a note for its source and lifetime.')}</Text>}
    {ranked.slice(0,limit).map(n=>{
      const open=n===note;
      const active=currentDjNote(n,clock);
      const sub=[source(n,vi),!active?t('Hết hạn','Expired'):n.expiresAt?t('Có thời hạn','Time-limited'):undefined,
        n.autoLocalOnly&&(!n.requestedFor||!p.shareRequested||n.origin!=='requested')?t('Chỉ trên máy','Device only'):undefined];
      const edit=t('Sửa ghi chú','Edit note'),remove=t('Xoá ghi chú','Delete note');
      return <View key={n.id} style={s.row}>
        <View style={[s.top,tight&&s.stacked]}>
          <Tap accessibilityRole="button" testID="dj-why-memory" aria-expanded={open} accessibilityState={{expanded:open}}
            accessibilityLabel={heading+' '+n.text} onPress={()=>setExpanded(open?'':n.id)} style={s.copy}>
            {selectedFor(n)&&<Text style={s.selected}>{t('Đã chọn cho lượt vừa rồi','Selected last turn')}</Text>}
            <Text style={[s.title,!active&&{color:T.text2}]}>{n.text}</Text>
            <View style={s.byline}>
              <Text style={s.meta}>{sub.filter(Boolean).join(' · ')}</Text>
              <Ionicons name={open?'chevron-up':'chevron-down'} color={T.text3} size={12}/>
            </View>
          </Tap>
          <View style={s.icons}>
            <Tap accessibilityRole="button" accessibilityLabel={p.settings?edit+': '+n.text:edit} accessibilityHint={n.text}
              disabled={p.busy||!!p.editing&&p.editing!==n.id} onPress={()=>p.onEdit(n)} style={s.icon}>
              <Ionicons name="pencil" size={16} color={T.text2}/>
            </Tap>
            <Tap accessibilityRole="button" accessibilityLabel={p.settings?remove+': '+n.text:remove} accessibilityHint={n.text}
              disabled={p.busy||!!p.editing&&p.editing!==n.id} onPress={()=>p.onRemove(n)} style={s.icon}>
              <Ionicons name="trash-outline" size={17} color={T.text2}/>
            </Tap>
          </View>
        </View>
        {open&&details(n)}
      </View>;
    })}
    {!matching.length&&!!filter&&<Text style={s.meta}>{t('Không tìm thấy ghi chú.','No matching notes.')}</Text>}
    {ranked.length>limit&&<Tap accessibilityRole="button" onPress={()=>show(limit+12)} style={s.period}>
      <Text style={s.action}>{t('Xem thêm','Show more')+' · '+(ranked.length-limit)}</Text>
    </Tap>}
  </View>;
}
const s=themedSheet(()=>({
  top:{flexDirection:'row',gap:2,alignItems:'flex-start'},
  stacked:{flexDirection:'column',alignItems:'stretch'},
  row:{borderTopColor:T.fg(.10),borderTopWidth:1,paddingVertical:9},
  copy:{flexGrow:1,flexShrink:1,flexBasis:'auto',minWidth:0,minHeight:44,gap:6,justifyContent:'center'},
  icons:{flexDirection:'row',alignSelf:'flex-start'},
  icon:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  title:{fontSize:15,fontWeight:'500',color:T.text,flexShrink:1},
  meta:{fontSize:13,color:T.text2,flexShrink:1},
  dateLabel:{fontSize:13,color:T.text,fontWeight:'500'},
  foot:{fontSize:12,color:T.text2},
  legend:{fontSize:13,color:T.text2,paddingBottom:9},
  selected:{color:T.gold,fontSize:12,fontWeight:'600'},
  search:{color:T.text,fontSize:15,paddingVertical:8,paddingHorizontal:12,minHeight:44,backgroundColor:T.fg(.06),borderRadius:10,marginBottom:12},
  details:{paddingTop:5,paddingBottom:6,gap:9},
  wrap:{flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'},
  why:{flexGrow:1,flexBasis:130,flexShrink:1,color:T.text,fontSize:14},
  byline:{flexDirection:'row',alignItems:'center',gap:5},
  timeline:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',justifyContent:'space-between',columnGap:8,rowGap:2},
  actions:{flexDirection:'row',flexWrap:'wrap',columnGap:18,borderBottomWidth:1,borderBottomColor:T.fg(.11)},
  period:{flexDirection:'row',gap:4,alignItems:'center',minHeight:44,maxWidth:'100%',paddingVertical:4},
  action:{fontSize:14,color:T.gold,fontWeight:'600',flexShrink:1},
}));
