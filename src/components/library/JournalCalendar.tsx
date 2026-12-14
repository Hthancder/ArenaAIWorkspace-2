import React,{useEffect,useLayoutEffect,useMemo,useState} from 'react';
import {Platform,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useUi} from '../../theme/ui';
import {DISPLAY_SERIF} from '../../constants/theme';
import {Tap} from '../ui/Tap';
import {dateForDay,exactDay,monthGrid,monthStart,type ListeningCalendar} from '../../services/library/listeningCalendar';
import {searchJournal,type JournalIndex} from '../../services/library/journal';
import {savedPages} from '../../services/library/journalStore';
import {Action,dayTitle} from './JournalActions';

type Navigation={day:string;today:string;vi:boolean;history?:ListeningCalendar;go:(day:string)=>void;revision:number};
function useIndex(month:string,revision:number,visible=true) {
  const [index,setIndex]=useState<{month:string;revision:number;pages:JournalIndex;incomplete:boolean}>();
  useEffect(()=>{
    let live=true;
    if(visible)void savedPages(month,()=>live).then(result=>{
      if(live)setIndex({month,revision,...result});
    },()=>{if(live)setIndex({month,revision,pages:new Map(),incomplete:true});});
    else setIndex(undefined);
    return ()=>{live=false;};
  },[month,revision,visible]);
  return (index?.month===month&&index.revision===revision)?index:undefined;
}

// The floating player and tab bar are inside the viewport. Native Tab scrolling
// considers an obscured date visible; bring only occluded keyboard targets up.
function revealFocusedDate(){
  if(Platform.OS!=='web')return;
  const cell=document.activeElement;
  if(!cell||cell.matches(':active')||!cell.matches(':focus-visible'))return;
  const {top,bottom,left,width}=cell.getBoundingClientRect();
  if([top+3,bottom-3].some(y=>!cell.contains(document.elementFromPoint(left+width/2,y))))
    cell.scrollIntoView({block:'center',inline:'nearest'});
}

export function JournalCalendar({day,today,vi,history,go,revision,headingRef}:Navigation&{headingRef:React.Ref<View>}){
  const u=useUi(),say=(v:string,e:string)=>vi?v:e;
  const [month,setMonth]=useState(()=>monthStart(day));
  // Keep lookup open until leaving the calendar. Collapsing it on blur changes
  // the scroll limit between pointer-down and pointer-up on a date.
  const [typed,setTyped]=useState(''),[invalid,setInvalid]=useState(''),[entering,setEntering]=useState(false);
  // Expanding the field can wrap it onto a second line. Measure after layout
  // on first focus; subsequent Shift+Tab visits keep the same geometry.
  useLayoutEffect(()=>{if(entering)revealFocusedDate();},[entering]);
  const monthDate=dateForDay(month)!;
  const title=vi?'Tháng '+(monthDate.getMonth()+1)+' năm '+monthDate.getFullYear():
    monthDate.toLocaleDateString('en-GB',{month:'long',year:'numeric'});
  const index=useIndex(month.slice(0,7),revision);
  const grid=monthGrid(month);
  const {width,fontScale}=useWindowDimensions();
  const narrow=width<344,large=fontScale>1.7||width<308;
  function jump(){
    const raw=typed.trim(),local=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
    // Keep pasted ISO dates working as well as dates entered in the visible local order.
    const value=local?[local[3],local[2].padStart(2,'0'),local[1].padStart(2,'0')].join('-'):raw;
    if(!dateForDay(value))return setInvalid(raw.includes('-')?
      say('Ngày không hợp lệ. Nhập dạng YYYY-MM-DD.','Invalid date. Use YYYY-MM-DD.'):
      say('Ngày không hợp lệ. Nhập ngày/tháng/năm.','Invalid date. Use day/month/year.'));
    if(value>today)return setInvalid(say('Ngày này chưa đến.','This date is in the future.'));
    go(value);
  }
  const body={fontSize:16,color:u.text},sub={fontSize:14,color:u.text2};
  const rows=Array.from({length:grid.length/7},(_,i)=>grid.slice(7*i,7*i+7));
  const cell=(d:string,i:number)=>{
    if(!d)return large?null:<View key={'space-'+i} style={{flex:1}}/>;
    const selected=d===day,future=d>today;
    const count=history?.plays.get(d)?.length??0,note=index?.pages.has(d);
    const lower=history&&!exactDay(history,d);
    const label=dayTitle(d,vi)+
      (history&&!future?', '+(lower&&count?say('ít nhất ','at least '):'')+say(count+' lượt nghe',count+' plays'):'')+
      (note?', '+say('có ghi chú','has a note'):'');
    const color=selected?u.bg:future?u.text3:u.text;
    return <Tap key={d} feedback="opacity" testID={'journal-cell-'+d} accessibilityRole="button"
      onFocus={revealFocusedDate} accessibilityLabel={label} aria-pressed={selected} accessibilityState={{selected,disabled:future}} disabled={future} onPress={()=>go(d)}
      style={[large?{width:'100%' as const}:{flex:1},{minHeight:46,justifyContent:'center',alignItems:'center',gap:3,
        borderRadius:14,paddingVertical:5,backgroundColor:selected?u.text:'transparent'}]}>
      <Text style={[body,{color,textAlign:'center',fontVariant:['tabular-nums']}]}>{large?label:Number(d.slice(-2))}</Text>
      {!large&&<View style={{height:6,gap:4,flexDirection:'row'}}>
        {!!count&&<View style={{width:6,height:6,borderRadius:3,backgroundColor:color}}/>}
        {!!note&&<View style={{width:6,height:6,borderWidth:1.5,borderRadius:1,borderColor:color}}/>}
      </View>}
    </Tap>;
  };
  return <View testID="journal-calendar" style={{gap:8}}>
    <View style={{flexDirection:'row',alignItems:'center'}}>
      <Action id="journal-previous-month" onFocus={revealFocusedDate} label={say('Tháng trước','Previous month')} icon="chevron-back" run={()=>setMonth(monthStart(month,-1))} disabled={month==='1000-01-01'}/>
      <Tap ref={headingRef} testID="journal-date" accessibilityRole="button" feedback="opacity"
        accessibilityState={{expanded:true}} aria-expanded={true} onFocus={revealFocusedDate} onPress={()=>go(day)}
        accessibilityLabel={title+say(', trở về ngày đã chọn',', back to the selected day')}
        style={{flex:1,minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6}}>
        <Text style={{color:u.text,fontFamily:DISPLAY_SERIF,fontSize:narrow?18:23,flexShrink:1,textAlign:'center'}}>{title}</Text>
        <Ionicons name="chevron-up" size={15} color={u.text2}/>
      </Tap>
      <Action id="journal-next-month" onFocus={revealFocusedDate} label={say('Tháng sau','Next month')} icon="chevron-forward" run={()=>setMonth(monthStart(month,1))} disabled={month>=monthStart(today)}/>
    </View>
    <View style={{marginHorizontal:narrow&&!large?-10:0}}>
      {!large&&<View style={{flexDirection:'row'}}>
        {(vi?['T2','T3','T4','T5','T6','T7','CN']:['Mo','Tu','We','Th','Fr','Sa','Su']).map(label=>
          <Text key={label} style={[sub,{flex:1,textAlign:'center'}]}>{label}</Text>)}
      </View>}
      {rows.map((week,i)=><View key={i} style={{flexDirection:large?'column':'row'}}>{week.map(cell)}</View>)}
    </View>
    {index?.incomplete&&<Text style={sub}>{say('Chưa đọc được một số ghi chú.','Some notes could not be read.')}</Text>}
    <View testID="journal-jump" style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8,marginTop:6}}>
      {!large&&<Text style={[sub,{maxWidth:'100%'}]}>{say('●  Đã nghe     □  Có ghi chú','●  Played     □  Note')}</Text>}
      <TextInput testID="replay-date" accessibilityLabel={say('Đến ngày, ngày/tháng/năm','Go to date, day/month/year')}
        value={typed} placeholder={entering?say('Ngày/tháng/năm','Day/month/year'):say('Đến ngày…','Go to date…')}
        placeholderTextColor={entering?u.text2:u.text} autoCapitalize="none" autoCorrect={false}
        onFocus={()=>entering?revealFocusedDate():setEntering(true)} onSubmitEditing={jump} returnKeyType="go"
        onChangeText={v=>{setTyped(v);setInvalid('');}} style={[body,{minHeight:46,
          minWidth:0,flexBasis:entering?175:115,maxWidth:'100%',flexGrow:1,
          paddingHorizontal:entering?10:0,borderRadius:12,textAlign:entering?'left':'right',
          backgroundColor:entering?u.field:'transparent',fontWeight:entering?'400':'600'}]}/>
      {entering&&<Action id="replay-load" onFocus={revealFocusedDate} label={say('Xem ngày này','View this day')} run={jump}/>}
    </View>
    {!!invalid&&<Text accessibilityRole="alert" style={sub}>{invalid}</Text>}
  </View>;
}

export function JournalSearch({vi,history,go,revision}:Navigation){
  const u=useUi(),say=(v:string,e:string)=>vi?v:e;
  const [query,setQuery]=useState(''),[limit,setLimit]=useState(12);
  const typed=!!query.trim(),index=useIndex('',revision,typed);
  const hits=useMemo(()=>index?searchJournal(query,history,index.pages):[],[index,query,history]);
  return <View style={{gap:14}} testID="journal-search-panel">
    <TextInput testID="journal-query" accessibilityLabel={say('Tìm trong nhật ký','Search journal')}
      placeholder={say('Ngày, bài, nghệ sĩ, cảm xúc, ghi chú','Date, track, artist, mood, note')}
      placeholderTextColor={u.text2} autoCorrect={false} value={query} clearButtonMode="while-editing"
      style={{padding:12,minHeight:48,fontSize:16,color:u.text,borderRadius:14,backgroundColor:u.field}}
      onChangeText={q=>{setQuery(q);setLimit(12);}}/>
    <Text style={{fontSize:14,color:u.text2}} accessibilityLiveRegion="polite">
      {!typed?say('Chỉ tìm trên máy. Không tìm trong nháp.','On this device only. Drafts are excluded.'):
        !index?say('Đang tìm…','Searching…'):hits.length?say(hits.length+' ngày phù hợp',hits.length+' matching days'):
        say('Không tìm thấy ngày phù hợp.','No matching days.')}
    </Text>
    {(index?.incomplete||!history)&&<Text style={{fontSize:14,color:u.text2}}>{say('Một số dữ liệu chưa đọc được.','Some data could not be read.')}</Text>}
    {hits.slice(0,limit).map(d=><Tap key={d} testID={'journal-result-'+d} accessibilityRole="button" feedback="opacity"
      style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:10,borderBottomWidth:1,borderBottomColor:u.border,paddingBottom:6}}
      onPress={()=>go(d)}>
      <Text style={{fontSize:16,flex:1,color:u.text}}>{dayTitle(d,vi)}</Text>
      <Ionicons name="chevron-forward" size={18} color={u.text2}/>
    </Tap>)}
    {hits.length>limit&&<Action id="journal-results-more" label={say('Xem thêm','Show more')} run={()=>setLimit(n=>n+12)}/>}
  </View>;
}
