import React,{useEffect,useRef,useState} from 'react';
import {Platform,ScrollView,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useHolySic} from '../../context/HolySicContext';
import {fitInk} from '../../services/ui/signature';
import {useUi} from '../../theme/ui';
import {mix} from '../../theme/colorMath';
import {SheetModal} from '../ui/SheetModal';
import {Tap} from '../ui/Tap';
import {focusJournal} from '../library/JournalActions';
import {eraseListening,previewErasure,type Review,type Span} from '../../services/storage/clearListening';
import {cleanJournalExports} from '../../services/library/journalTransfer';

// RN Web handles Enter, but only buttons get Space by default.
const space=(activate:()=>void)=>Platform.OS==='web'?{
  onKeyDown:(e:React.KeyboardEvent)=>{
    if(e.key!==' ')return;
    e.preventDefault();
    if(!e.repeat)activate();
  },
}:{};

function ReviewSheet({close}:{close:()=>void}){
  const {prefs,showToast}=useHolySic(),u=useUi(),safe=useSafeAreaInsets();
  const vi=prefs.language==='vi',say=(v:string,e:string)=>vi?v:e;
  const [span,setSpan]=useState<Span>('all'),[review,setReview]=useState<Review>();
  const [include,setInclude]=useState(false),[busy,setBusy]=useState(false);
  const [message,setMessage]=useState(''),[retry,setRetry]=useState(0);
  const saving=useRef(false),cancel=useRef<View>(null);
  const exit=()=>{if(!saving.current)close();};
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>focusJournal(cancel.current));
    return ()=>cancelAnimationFrame(frame);
  },[]);
  useEffect(()=>{
    let live=true;
    setReview(undefined);setInclude(false);
    void previewErasure(span).then(value=>{if(live)setReview(value);},
      error=>{
        if(!live)return;
        if(error?.message==='listening_loading')
          setMessage(say('Hãy thử lại khi ứng dụng đã mở xong.','Retry once the app is ready.'));
        else if(error?.message==='listening_lock')
          setMessage(say('Trình duyệt này không hỗ trợ xóa an toàn giữa các thẻ.','This browser cannot clear data safely across tabs.'));
        else setMessage(say('Chưa đọc được lịch sử. Không có gì bị xóa. Hãy kiểm tra bản sao lưu.',
          'Cannot read history. Nothing deleted. Check your backups.'));
      });
    return ()=>{live=false;};
  },[span,retry]);

  const now=review?.span===span?review:undefined;
  const j=now?.journal;
  const removeNotes=include&&!!j?.days;
  const ready=!!now&&(!!now.plays||removeNotes)&&!busy;
  const confirm=removeNotes?(now?.plays?say('Xóa lịch sử và nhật ký','Delete history and journal'):say('Xóa nhật ký','Delete journal')):
    say('Chỉ xóa lịch sử','Clear history only');
  async function clear(){
    if(!ready||!now||saving.current)return;
    saving.current=true;setBusy(true);setMessage('');
    try{
      const result=await eraseListening(now,removeNotes);
      if(result.days||result.history)cleanJournalExports();
      if(!result.failed){
        const text=removeNotes?(result.history?say('Đã xóa lịch sử và nhật ký','History and journal cleared'):say('Đã xóa nhật ký','Journal cleared')):
          say('Đã xóa lịch sử. Nhật ký vẫn còn.','History cleared. Journal kept.');
        if(!result.pendingPhotos){showToast(text);close();return;}
        setMessage(text+say(' Ảnh tạm sẽ được dọn khi mở lại nhật ký.',' Photo cleanup will retry when you reopen the journal.'));
      }else if(now.plays&&!result.history){
        setMessage(say('Chưa xác nhận được việc xóa lịch sử. Nhật ký vẫn còn. Kiểm tra lại và thử lại.',
          'Could not confirm history deletion. Journal kept. Review and try again.'));
      }else{
        const done=result.history?say('Đã xóa lịch sử. ','History cleared. '):'';
        setMessage(done+say('Chưa xóa xong. Đã xóa '+result.days+' ngày nhật ký. Kiểm tra lại trước khi tiếp tục.',
          'Deletion incomplete. Journal days deleted: '+result.days+'. Review before trying again.'));
      }
    }catch(e){
      setMessage(e instanceof Error&&e.message==='listening_changed'?
        say('Dữ liệu đã đổi. Chưa xóa gì. Hãy xem lại số lượng.','Data changed. Nothing deleted. Please review the new counts.'):
        say('Chưa xóa được dữ liệu. Hãy thử lại.','Could not clear data. Try again.'));
    }finally{
      saving.current=false;setBusy(false);setReview(undefined);setInclude(false);setRetry(i=>i+1);
    }
  }

  const warningTint=mix(u.bg,u.danger,.1);
  const title=say('Xóa lịch sử nghe','Clear listening history');
  const label=now?.plays?say('Xóa cả nhật ký trong khoảng này','Also delete journal for this period'):
    say('Xóa nhật ký trong khoảng này','Delete journal for this period');
  const caption={fontSize:15,color:u.text2},body={fontSize:16,color:u.text};
  const spans:[Span,string][]=[['today',say('Hôm nay','Today')],['week',say('7 ngày qua','Last 7 days')],['all',say('Tất cả','All time')]];
  const journalSummary=j?say(j.days+' ngày · '+j.drafts+' bản nháp · '+j.photos+' ảnh riêng',
    j.days+' '+(j.days===1?'day':'days')+' · '+j.drafts+' '+(j.drafts===1?'draft':'drafts')+' · '+j.photos+' '+(j.photos===1?'private photo':'private photos')):'';
  return <SheetModal visible title={title} wrapTitle onClose={exit} canGestureClose={()=>!saving.current}
    closeLabel={say('Hủy','Cancel')} headerContent={
      <View style={{flexDirection:'row',alignItems:'center',paddingHorizontal:18,gap:8,paddingBottom:8}}>
        <Text accessibilityRole="header" style={{flex:1,fontSize:20,fontWeight:'700',color:u.text}}>{title}</Text>
        <Tap ref={cancel} testID="history-cancel" feedback="opacity" onPress={exit} disabled={busy} accessibilityRole="button"
          accessibilityLabel={say('Hủy','Cancel')} style={{minHeight:46,minWidth:48,justifyContent:'center',alignItems:'center'}}>
          <Text style={{...body,fontWeight:'600'}}>{say('Hủy','Cancel')}</Text>
        </Tap>
      </View>}>
    <ScrollView contentContainerStyle={{gap:20,paddingHorizontal:20,paddingTop:12,paddingBottom:safe.bottom+28,width:'100%',maxWidth:560,alignSelf:'center'}}>
      <View style={{flexDirection:'row',gap:6,flexWrap:'wrap'}}>{spans.map(([id,name])=>{
        const checked=id===span;
        const select=()=>{if(!busy&&!checked){setMessage('');setSpan(id);}};
        return <Tap key={id} testID={'history-range-'+id} accessibilityLabel={name} accessibilityRole="radio"
          accessibilityState={{checked,disabled:busy}} aria-checked={checked} disabled={busy}
          onPress={select} {...space(select)} feedback="opacity"
          style={{minWidth:44,minHeight:46,flexGrow:1,paddingHorizontal:9,paddingVertical:9,borderRadius:13,justifyContent:'center',
            backgroundColor:checked?u.text:u.field}}>
          <Text style={{fontSize:15,fontWeight:'600',color:checked?u.bg:u.text,textAlign:'center'}}>{name}</Text>
        </Tap>;
      })}</View>
      {!!message&&<Text testID="history-error" accessibilityRole="alert" style={body}>{message}</Text>}
      {now?<View style={{gap:16}}>
        <View style={{gap:6}}>
          <Text testID="history-count" accessibilityLiveRegion="polite" style={{color:u.text,fontSize:22,fontWeight:'600'}}>
            {say(now.plays+' lượt nghe trên máy',now.plays+(now.plays===1?' play':' plays')+' on this device')}
          </Text>
          <Text style={caption}>{now.plays?say('Thống kê và gợi ý sẽ không còn tính những lượt này. Bài hát và playlist vẫn còn.',
            'Stats and picks will no longer use these plays. Songs and playlists stay.'):
            say('Không có lượt nghe trong khoảng này.','No plays in this period.')}</Text>
        </View>
        {j?.days?<Tap testID="history-include-journal" accessibilityRole="checkbox" accessibilityLabel={label}
          accessibilityHint={journalSummary} accessibilityState={{checked:include,disabled:busy}} aria-checked={include}
          disabled={busy} onPress={()=>setInclude(v=>!v)} {...space(()=>{if(!busy)setInclude(v=>!v);})} feedback="opacity"
          style={{flexDirection:'row',alignItems:'center',gap:13,minHeight:52,paddingVertical:17,borderTopWidth:1,borderBottomWidth:1,borderColor:u.borderStrong}}>
          <Ionicons name={include?'checkbox':'square-outline'} size={24} color={u.text}/>
          <View style={{flex:1,gap:6}}>
            <Text style={{...body,fontWeight:'600'}}>{label}</Text>
            <Text testID="history-journal-count" style={caption}>{journalSummary}</Text>
            <Text style={caption}>{include?say('Gồm cả ngày không nghe nhạc. Không xóa ảnh gốc.',
              'Includes days without plays. Original photos stay.'):say('Giữ lại ghi chú, nháp và ảnh.','Notes, drafts and photos will stay.')}</Text>
          </View>
        </Tap>:<Text style={caption}>{j?say('Không có nhật ký trong khoảng này.','No journal entries in this period.'):
          say('Chưa đọc được nhật ký nên không thể xóa kèm.','Journal unavailable. It cannot be cleared here.')}</Text>}
        {(!!now.plays||!!j?.days)&&<Text style={caption}>{Platform.OS==='web'?
          say('Không thể hoàn tác. Bạn tự quản lý các tệp đã xuất.',
            'This cannot be undone. Manage exported files separately.'):
          say('Không thể hoàn tác. Bạn tự quản lý các tệp đã xuất và các bản trong Tệp › HolySic › Backups.',
            'This cannot be undone. Manage exported files and copies in Files › HolySic › Backups separately.')}</Text>}
        {(!!now.plays||removeNotes)&&<Tap testID="history-confirm" accessibilityRole="button" accessibilityLabel={confirm}
          disabled={!ready} accessibilityState={{disabled:!ready,busy}} onPress={()=>void clear()}
          style={{minHeight:52,padding:13,alignItems:'center',justifyContent:'center',backgroundColor:warningTint,borderRadius:15}}>
          <Text style={{fontSize:16,color:fitInk(u.danger,warningTint),textAlign:'center',fontWeight:'700'}}>
            {busy?say('Đang xóa…','Deleting…'):confirm}
          </Text>
        </Tap>}
      </View>:message?<Tap testID="history-retry" accessibilityRole="button" onPress={()=>{setMessage('');setRetry(i=>i+1);}}
        style={{minHeight:48,justifyContent:'center'}}><Text style={body}>{say('Thử lại','Retry')}</Text></Tap>:
        <Text style={caption}>{say('Đang đếm…','Counting…')}</Text>}
    </ScrollView>
  </SheetModal>;
}

export function ClearListening(){
  const {prefs}=useHolySic(),u=useUi(),vi=prefs.language==='vi';
  const [open,setOpen]=useState(false);
  const entry=useRef<View>(null);
  const title=vi?'Xóa lịch sử nghe':'Clear listening history';
  return <>
    <Tap ref={entry} testID="history-clear" accessibilityRole="button" accessibilityLabel={title} onPress={()=>setOpen(true)}
      feedback="opacity" style={{minHeight:50,paddingVertical:12,flexDirection:'row',alignItems:'center',gap:10}}>
      <Ionicons name="time-outline" color={u.text2} size={20}/>
      <Text style={{flex:1,fontSize:16,fontWeight:'600',color:u.text}}>{title}</Text>
      <Ionicons name="chevron-forward" color={u.text2} size={17}/>
    </Tap>
    {open&&<ReviewSheet close={()=>{setOpen(false);requestAnimationFrame(()=>focusJournal(entry.current));}}/>}
  </>;
}
