import React,{useEffect,useRef,useState} from 'react';
import {FlatList,Keyboard,Platform,Text,TextInput,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T,themedSheet} from '../../theme/ui';
import {withAlpha} from '../../theme/colorMath';
import type {AiDjSession} from '../../services/ai-dj/sessions';
import {findThreadMessages,type Speaker,type ThreadMatch} from '../../services/ai-dj/chatMessageActions';
import {storedChatAtCommit,storedChatStillMatches} from '../../services/ai-dj/chatLocalRead';
import {Tap} from '../ui/Tap';

type Found={source:AiDjSession;query:string;speaker:Speaker;rows:ThreadMatch[]};
export function DjThreadSearch({source,vi,onPick}:{source:AiDjSession;vi:boolean;onPick:(i:number)=>void}){
  const [focused,focus]=useState(false);
  const [query,type]=useState(''),[speaker,filter]=useState<Speaker>('all');
  const [result,publish]=useState<Found>(),[stale,reject]=useState(false);
  const epoch=useRef(0),field=useRef<TextInput>(null);
  const current=result?.source===source&&result.query===query&&result.speaker===speaker?result:undefined;
  const q=query.trim();
  useEffect(()=>{
    const id=++epoch.current,live=()=>id===epoch.current;
    reject(false);publish(undefined);
    const task=setTimeout(async()=>{
      if(!q||!live())return;
      try{
        if(!await storedChatStillMatches(source))throw Error();
        const rows=await findThreadMessages(source,query,speaker,live);
        if(!live())return;
        if(!storedChatAtCommit(source))throw Error();
        publish({source,query,speaker,rows});
      }catch{if(live())reject(true);}
    },145);
    return ()=>{++epoch.current;clearTimeout(task);};
  },[source,query,speaker,q]);
  const pick=async(i:number)=>{
    const id=epoch.current;
    const valid=await storedChatStillMatches(source);
    if(epoch.current!==id)return;
    if(!valid||!storedChatAtCommit(source)){reject(true);publish(undefined);return;}
    Keyboard.dismiss();onPick(i);
  };
  const label=vi?'Tìm trong cuộc trò chuyện':'Find in this chat';
  const who=(role:Speaker)=>role==='all'?(vi?'Tất cả':'All'):role==='user'?(vi?'Bạn':'You'):'Miu';
  const n=current?.rows.length??0;
  return <View style={s.wrap} testID="dj-thread-search">
    <View style={[s.search,focused&&s.focus]}>
      <Ionicons name="search" size={18} color={T.text2}/>
      <TextInput ref={field} autoFocus onFocus={()=>focus(true)} onBlur={()=>focus(false)} accessibilityLabel={label} value={query} onChangeText={type}
        maxLength={160} autoCorrect={false} placeholder={label} placeholderTextColor={T.text2}
        returnKeyType="search" onSubmitEditing={()=>{if(n&&current)void pick(current.rows[0].index);}}
        style={s.input} keyboardAppearance={T.scheme}/>
      {!!query&&<Tap accessibilityRole="button" accessibilityLabel={vi?'Xoá từ khoá':'Clear search'}
        onPress={()=>{type('');field.current?.focus();}} style={s.clear}><Ionicons name="close-circle" size={18} color={T.text2}/></Tap>}
    </View>
    <View style={s.bar}>
      {(['all','user','assistant'] as const).map(role=><Tap key={role} accessibilityRole="button"
        testID={'dj-filter-'+role} accessibilityState={{selected:speaker===role}} onPress={()=>filter(role)}
        style={[s.filter,speaker===role&&s.active]}>
        <Text style={[s.label,speaker===role&&s.tint]}>{who(role)}</Text>
      </Tap>)}
      <Text accessibilityLiveRegion="polite" style={s.count}>{stale||!q?'':current?
        (vi?n+' tin':n+(n===1?' match':' matches')):'…'}</Text>
    </View>
    {!n?<View style={s.empty}>
      <Text style={s.heading}>{stale?(vi?'Hội thoại đã thay đổi':'Chat changed'):!q?(vi?'Tìm lại một câu':'Find a message'):
        current?(vi?'Không có kết quả':'No results'):(vi?'Đang tìm…':'Searching…')}</Text>
      <Text style={s.hint}>{stale?(vi?'Mở lại hội thoại để tìm trong bản mới.':'Reopen the chat to search its latest version.'):
        !q?(vi?'Thử tên bài hát hoặc một cụm từ. Bạn có thể gõ không dấu.':'Try a song title or phrase. Accents are optional.'):
        current?(vi?'Thử cụm từ ngắn hơn hoặc đổi người gửi.':'Try a shorter phrase or another sender.'):''}</Text>
    </View>:<FlatList key={speaker+query} data={current?.rows} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      initialNumToRender={7} windowSize={5} keyExtractor={item=>String(item.index)}
      renderItem={({item})=><Tap accessibilityRole="button" testID="dj-thread-hit" style={s.hit}
        onPress={()=>void pick(item.index)}>
        <View style={s.meta}><Text style={[s.label,item.role==='assistant'&&s.tint]}>{who(item.role)}</Text>
          <Text style={s.ordinal}>{(vi?'Tin ':'Message ')+(item.index+1)}</Text>
          <Ionicons name="arrow-forward" size={15} color={T.text2}/></View>
        <Text style={s.body}>{item.before}<Text style={s.mark}>{item.match}</Text>{item.after}</Text>
      </Tap>}/>}
  </View>;
}
const s=themedSheet(()=>({
  wrap:{flex:1,minHeight:0,paddingHorizontal:17,paddingTop:10},
  search:{flexDirection:'row',alignItems:'center',borderRadius:14,borderWidth:1,borderColor:'transparent',backgroundColor:T.fg(.066),paddingLeft:12,gap:8},
  focus:{borderColor:withAlpha(T.gold,.58)},
  input:{...(Platform.OS==='web'?{outlineWidth:0}:{}),flex:1,minWidth:0,minHeight:46,color:T.text,fontSize:16},clear:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  bar:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',borderBottomWidth:1,borderColor:T.fg(.12)},
  filter:{minHeight:48,minWidth:49,justifyContent:'center',alignItems:'center',paddingHorizontal:10,borderBottomWidth:2,borderColor:'transparent'},
  active:{borderColor:T.gold},label:{color:T.text2,fontSize:14,fontWeight:'600'},tint:{color:T.gold},
  count:{marginLeft:'auto',color:T.text2,fontSize:13,paddingRight:4},
  hit:{paddingVertical:15,gap:6,borderBottomWidth:1,borderColor:T.fg(.11)},
  meta:{flexDirection:'row',alignItems:'center',gap:8},ordinal:{color:T.text2,fontSize:12,marginLeft:'auto'},
  body:{fontSize:16,lineHeight:24,color:T.text},mark:{backgroundColor:withAlpha(T.gold,.16),color:T.gold,fontWeight:'700'},
  empty:{paddingTop:24,gap:6},heading:{fontSize:18,fontWeight:'600',color:T.text},hint:{fontSize:14,lineHeight:21,color:T.text2},
}));
