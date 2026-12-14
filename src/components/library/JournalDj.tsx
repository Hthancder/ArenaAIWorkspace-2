import {onAiOffline} from '../../services/net/aiAvailability';
import React,{useLayoutEffect,useRef,useState} from 'react';
import {Text,TextInput,useWindowDimensions,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {DISPLAY_SERIF} from '../../constants/theme';
import {useHolySic} from '../../context/HolySicContext';
import {useUi} from '../../theme/ui';
import {aiSettingsRepository} from '../../services/ai/appRuntime';
import {AiServiceError,describeAiDjFailure} from '../../services/ai/runtime/errors';
import {onAiDjErase} from '../../services/ai-dj/erasure';
import {inputDay,MAX_JOURNAL_DAYS,type DayRef} from '../../services/ai-dj/journalGrant';
import {journalDjChanged,openJournalDj,type JournalReview,type JournalSearchResult} from '../../services/ai-dj/journalDj';
import type {JournalPage} from '../../services/library/journal';
import {civilDay,shiftDay} from '../../services/library/listeningCalendar';
import {Action,dayTitle,revealJournalControl} from './JournalActions';
import {Tap} from '../ui/Tap';

type Props={page?:JournalPage;current:()=>boolean;scrollUp:()=>void};
type Field={stats:boolean;note:boolean};
const local=(day:string)=>day.split('-').reverse().join('/');

// Keep review, acknowledgement and even the answer outside the conversation store.
// A new visit starts from no date access, no selected note and a new private question.
export function JournalDj({page,current,scrollUp}:Props){
  const {prefs,isBlocked}=useHolySic(),u=useUi(),{width,fontScale}=useWindowDimensions();
  const vi=prefs.language==='vi',say=(v:string,e:string)=>vi?v:e;
  const [range,setRange]=useState(()=>{
    const today=civilDay(new Date());
    return {from:local(shiftDay(today,-6)),through:local(today),query:''};
  });
  const [list,setList]=useState<JournalSearchResult>(),[selected,setSelected]=useState<DayRef[]>([]);
  const [limit,setLimit]=useState(12);
  const [review,setReview]=useState<JournalReview>(),[fields,setFields]=useState<Field[]>([]);
  const question=say('Gợi ý ba bài hợp với những ngày này.','Suggest three songs to match these days.');
  const [ask,setAsk]=useState(question);
  const [error,setError]=useState(''),[answer,setAnswer]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null),pending=useRef(false);
  const title={color:u.text,fontFamily:DISPLAY_SERIF,fontSize:width<350?20:23};
  const body={fontSize:16,color:u.text},sub={fontSize:14,color:u.text2};
  const input={...body,paddingHorizontal:12,paddingVertical:10,minHeight:46,borderRadius:12,backgroundColor:u.field};
  const changed=say('Dữ liệu hoặc quyền đã đổi. Hãy chọn lại.','Data or permissions changed. Choose again.');
  const short=width<355||fontScale>1.2;
  function clear(){
    active.current?.abort();active.current=null;pending.current=false;
    setList(undefined);setReview(undefined);setSelected([]);setFields([]);setAnswer('');setBusy(false);
    setLimit(12);setError('');setAsk(question);scrollUp();
  }
  function end(message:string){clear();setError(message);}
  function fail(e:unknown){
    const code=e instanceof Error?e.message:'';
    end(code==='range'?say('Kiểm tra thứ tự ngày và nhập ngày/tháng/năm, không chọn ngày tương lai.',
      'Check the day/month/year range and avoid future dates.'):
      code==='setup'?say('Kiểm tra kết nối và quyền gửi tin trong AI & Quyền riêng tư.','Check your connection and permission to send in AI & Privacy.'):
      code==='https'?say('Chỉ gửi nhật ký qua kết nối HTTPS.','Journal sharing requires HTTPS.'):
      code==='expired'||code==='cancelled'?changed:e instanceof AiServiceError?describeAiDjFailure(e.code,vi,e.providerStatus,e.validationPath):
      say('Chưa đọc được dữ liệu. Thử mở lại nhật ký.','Couldn’t read this data. Reopen the journal.'));
  }
  function show(result:JournalSearchResult,refs:readonly DayRef[]){
    if(!refs.length)return end(say('Chưa có nội dung để gửi. Kiểm tra quyền lịch sử nghe nếu cần.',
      'Nothing to send. Check listening history access if needed.'));
    const opened=result.choose(refs);
    setReview(opened);setList(undefined);setSelected([]);setRange(r=>({...r,query:''}));
    setFields(opened.choices.map(c=>({stats:!!c.stats.length,note:false})));
    setAsk(opened.choices.length===1?say('Gợi ý ba bài hợp với ngày này.','Suggest three songs to match this day.'):question);
    scrollUp();
  }
  function begin(){
    clear();
    const controller=new AbortController();active.current=controller;
    try{
      const result=openJournalDj(page?{page}:{...range,from:inputDay(range.from),through:inputDay(range.through)},
        vi,controller.signal,isBlocked,current);
      if(page)show(result,result.refs);else setList(result);
    }catch(e){fail(e);}
  }
  useLayoutEffect(()=>{
    const revoke=()=>{if(active.current){setRange(r=>({...r,query:''}));end(changed);}};
    const onStorage=(e:StorageEvent)=>{if(journalDjChanged(e,!page))revoke();};
    const hide=()=>{if(document.hidden)revoke();};
    window.addEventListener('storage',onStorage);
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',revoke);
    const off=aiSettingsRepository.subscribe(revoke),erase=onAiDjErase(revoke);
    const disconnect=onAiOffline(revoke);
    if(page)begin();
    return ()=>{
      active.current?.abort();active.current=null;
      disconnect();off();erase();window.removeEventListener('storage',onStorage);
      document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',revoke);
    };
  },[]);
  async function send(){
    const controller=active.current;
    if(!review||!controller||pending.current)return;
    pending.current=true;setBusy(true);scrollUp();
    try{
      const text=await review.send(ask,fields);
      if(active.current!==controller||controller.signal.aborted)return;
      setReview(undefined);setFields([]);setAsk(question);setBusy(false);setAnswer(text);
    }catch(e){if(active.current===controller)fail(e);}
  }
  const toggle=(id:string,label:string,checked:boolean,run:()=>void,disabled=false,day?:string)=>
    <Tap key={id} testID={id} accessibilityRole="checkbox" feedback="opacity" accessibilityLabel={day?label+', '+dayTitle(day,vi):label}
      onFocus={revealJournalControl} accessibilityState={{checked,disabled}} aria-checked={checked} onPress={run} disabled={disabled}
      style={{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:8,minHeight:46,opacity:disabled?.55:1}}>
      <Ionicons name={checked?'checkmark-circle':'ellipse-outline'} size={22} color={checked?u.text:u.text2}/>
      <Text style={[body,{flex:1,fontWeight:checked?'600':'400'}]}>{label}</Text>
    </Tap>;
  const include=(day:string,index:number,key:keyof Field,label:string)=>toggle('journal-dj-'+key+'-'+day,
    label,fields[index][key],()=>setFields(old=>old.map((f,i)=>i===index?{...f,[key]:!f[key]}:f)),false,day);
  return <View testID="journal-dj-panel" style={{gap:14,paddingBottom:page&&short?80:0}}>
    {!page&&<Text style={title} accessibilityRole="header">{review?say('Xem trước','Review'):say('Hỏi từ nhật ký','Ask from your journal')}</Text>}
    {!!error&&<Text testID="journal-dj-error" accessibilityRole="alert" style={body}>{error}</Text>}
    {busy?<View style={{gap:10}}>
      <Text style={body} accessibilityLiveRegion="polite">{say('Đang chờ DJ…','Waiting for the DJ…')}</Text>
      <Action onFocus={revealJournalControl} id="journal-dj-stop" label={say('Dừng','Stop')} run={()=>end(say('Đã dừng. Dữ liệu đã gửi không thể thu hồi.',
        'Stopped. Data already sent cannot be recalled.'))}/>
    </View>:answer?<View testID="journal-dj-answer" style={{gap:14}}>
      <Text style={body} selectable accessibilityLiveRegion="polite">{answer}</Text>
      <Text style={sub}>{say('Câu trả lời chỉ hiện ở đây. Rời màn hình sẽ đóng lượt này.',
        'This answer is only here. Leaving closes this exchange.')}</Text>
      <Action onFocus={revealJournalControl} id="journal-dj-again" label={say('Chọn lại','Choose again')} run={page?begin:clear}/>
    </View>:review?<View testID="journal-dj-review" style={{gap:12}}>
      {review.choices.map(({day,note,stats},i)=><View key={day} style={{gap:4,borderBottomColor:u.borderStrong,borderBottomWidth:1,paddingBottom:10}}>
        <Text style={title}>{dayTitle(day,vi)}</Text>
        {!!stats.length&&include(day,i,'stats',say('Tóm tắt nghe','Listening summary'))}
        {fields[i].stats&&stats.map((s,n)=><Text key={n} style={body}>{s}</Text>)}
        {!!note&&include(day,i,'note',say('Kèm ghi chú đã lưu','Include saved note'))}
        {fields[i].note&&<Text testID={'journal-dj-text-'+day} selectable style={body}>{note}</Text>}
      </View>)}
      {!review.recall&&<Text style={sub}>{say('Không kèm lịch sử nghe vì chưa bật chia sẻ mục này.',
        'Listening history is excluded because sharing is off.')}</Text>}
      <Text style={[sub,{fontWeight:'600'}]}>{say('Câu hỏi của bạn','Your question')}</Text>
      <TextInput autoComplete="off" spellCheck={false} onFocus={revealJournalControl} testID="journal-dj-question" multiline autoCorrect={false} maxLength={1000}
        style={[input,{minHeight:68}]} value={ask} onChangeText={setAsk}
        placeholderTextColor={u.text2} placeholder={say('Hỏi DJ…','Ask the DJ…')} accessibilityLabel={say('Câu hỏi riêng','Private question')}/>
      <View style={{gap:4}}>
        <Text style={[sub,{fontWeight:'600'}]}>{say('Gửi đến ','To ')}{review.recipient} · {review.model}</Text>
        <Text style={sub}>{say('Chỉ gửi câu hỏi và phần đã chọn. Ảnh và nháp ở lại trên máy. Lượt này không lưu vào Chat hay bộ nhớ. Đã gửi thì không thể thu hồi.',
          'Only the question and checked items are sent. Photos and drafts stay here. Not saved to Chat or memory. Once sent, it cannot be recalled.')}</Text>
      </View>
      <Action onFocus={revealJournalControl} id="journal-dj-send" main disabled={!ask.trim()||!fields.some(f=>f.note||f.stats)} label={say('Gửi một lần','Send once')} run={()=>void send()}/>
      {!page&&<Action onFocus={revealJournalControl} id="journal-dj-new" label={say('Chọn lại ngày','Choose dates again')} run={clear}/>}
    </View>:page?<Action onFocus={revealJournalControl} id="journal-dj-again" label={say('Xem lại','Review again')} run={begin}/>:
    list?<View style={{gap:8}}>
      <Text style={sub} accessibilityLiveRegion="polite">{list.refs.length?
        say('Chỉ trên máy · Chọn tối đa 12 ngày','On device only · Choose up to 12 days'):
        say('Không tìm thấy ngày phù hợp.','No matching days.')}</Text>
      {!list.recall&&<Text style={sub}>{say('Chỉ tìm trong ghi chú đã lưu.','Searching saved notes only.')}</Text>}
      {list.refs.slice(0,limit).map(ref=>{
        const checked=selected.includes(ref);
        return toggle('journal-dj-day-'+ref.day,dayTitle(ref.day,vi),checked,()=>setSelected(old=>old.includes(ref)?
          old.filter(d=>d!==ref):old.length>=MAX_JOURNAL_DAYS?old:[...old,ref]),!checked&&selected.length>=MAX_JOURNAL_DAYS);
      })}
      {list.refs.length>limit&&<Action onFocus={revealJournalControl} id="journal-dj-more" label={say('Xem thêm','Show more')} run={()=>setLimit(n=>n+12)}/>}
      {!!selected.length&&<Action onFocus={revealJournalControl} id="journal-dj-select" main label={say('Xem trước','Preview')+' · '+selected.length}
        run={()=>{try{show(list,selected);}catch(e){fail(e);}}}/>}
      <Action onFocus={revealJournalControl} id="journal-dj-new" label={say('Đổi khoảng ngày','Change date range')} run={clear}/>
    </View>:<>
      <Text style={sub}>{say('Cho phép tìm trên máy trong khoảng này. Chỉ hiện ngày khớp. Bạn sẽ xem trước khi gửi.',
        'Allow one local search in this range. Only matching dates appear. Review before sending.')}</Text>
      <View style={{flexDirection:short?'column':'row',gap:12}}>
        {(['from','through'] as const).map(k=>{
          const label=k==='from'?say('Từ ngày','From'):say('Đến ngày','Through');
          return <View key={k} style={{flex:short?undefined:1,gap:6}}>
            <Text style={sub}>{label}</Text>
            <TextInput autoComplete="off" spellCheck={false} onFocus={revealJournalControl} testID={'journal-dj-'+k} accessibilityLabel={label} value={range[k]} autoCorrect={false} placeholder="DD/MM/YYYY"
              placeholderTextColor={u.text2} onChangeText={v=>{setRange({...range,[k]:v});setError('');}} style={input}/>
          </View>;
        })}
      </View>
      <TextInput autoComplete="off" spellCheck={false} onFocus={revealJournalControl} testID="journal-dj-query" accessibilityLabel={say('Tìm trong khoảng ngày','Search dates')}
        placeholder={say('Từ khóa (không bắt buộc)','Keyword (optional)')} value={range.query}
        onChangeText={v=>setRange({...range,query:v})} style={input} placeholderTextColor={u.text2} maxLength={120} autoCorrect={false}/>
      <Action onFocus={revealJournalControl} id="journal-dj-allow" main label={say('Cho phép tìm lần này','Allow this search')} run={begin}/>
    </>}
  </View>;
}
