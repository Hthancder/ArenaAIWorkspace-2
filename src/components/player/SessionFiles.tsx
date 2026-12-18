import React,{useRef,useState,useEffect} from 'react';
import {Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useHolySic} from '../../context/HolySicContext';
import {addSessions,exportSessions,parseSessions,roomForSessions,sessionSuffix,sessionLimit} from '../../services/playback/sessionBackup';
import type {Shelf,Saved} from '../../services/playback/savedSessions';
import {changeShelf,verifyShelf} from '../../services/playback/sessionShelf';
import {pickPrivateJSON,sharePrivateJSON} from '../../services/ui/privateJsonFile';
import {useUi} from '../../theme/ui';
import {Tap} from '../ui/Tap';

type Review={source:Shelf;restore:boolean;items:Saved[];selected:Set<string>};
type Props={book:Shelf;run:(task:()=>Promise<void>)=>Promise<void>;done:()=>void};

export function SessionFiles({book,run,done}:Props){
  const {prefs,playlists,showToast}=useHolySic();
  const t=(vi:string,en:string)=>prefs.language==='vi'?vi:en;
  const u=useUi(),room=roomForSessions(book);
  const [review,setReview]=useState<Review>();
  const [error,fail]=useState('');
  const live=useRef(true);
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[]);
  const chosen=review?.items.filter(s=>review.selected.has(s.id))??[];
  const localCount=chosen.reduce((total,s)=>total+s.queue.filter(r=>
    r.source==='local'||r.source==='offline'||r.savedAlbumAt!==undefined).length,0);
  const collides=(s:Saved)=>book.items.some(old=>old.id===s.id);
  function choose(s:Saved){
    if(!review)return;
    const selected=new Set(review.selected);
    if(selected.has(s.id))selected.delete(s.id);else selected.add(s.id);
    fail('');setReview({...review,selected});
  }
  function button(id:string,label:string,action:()=>void,disabled=false,primary=false){
    return <Tap accessibilityRole="button" accessibilityLabel={label} disabled={disabled} testID={id}
      onPress={action} style={{minHeight:46,justifyContent:'center',borderRadius:16,padding:12,
        opacity:disabled?.5:1,backgroundColor:primary?u.text:u.field}}>
      <Text style={{fontSize:16,fontWeight:'600',textAlign:'center',color:primary?u.bg:u.text}}>{label}</Text>
    </Tap>;
  }
  const note=(text:string)=><Text style={{color:u.text2,fontSize:15,lineHeight:21}}>{text}</Text>;
  const unavailable=t('Tệp không đúng định dạng hoặc có dữ liệu không thể chuyển.','Unsupported backup format or non-portable fields.');
  const begin=(restore:boolean)=>void run(async()=>{
    fail('');
    let items=book.items;
    if(restore){
      try{
        const payload=await pickPrivateJSON(sessionSuffix,sessionLimit);
        if(!live.current||payload===undefined)return;
        items=parseSessions(payload);
      }catch(e){
        fail(e instanceof Error&&e.message==='size'?t('Tệp lớn hơn 8 MiB.','File is larger than 8 MiB.'):unavailable);
        return;
      }
    }
    const defaults=items.filter(s=>restore?!collides(s):!s.automatic);
    const selected=new Set(restore&&defaults.length>room?[]:defaults.map(s=>s.id));
    setReview({source:book,restore,items,selected});
  });
  const finish=()=>void run(async()=>{
    if(!review||!chosen.length)return;
    fail('');
    await verifyShelf(review.source);
    if(!live.current)return;
    if(review.restore){
      const next=addSessions(review.source,chosen,playlists);
      await changeShelf(review.source,next);
      if(live.current){
        showToast(t('Đã thêm ','Restored ')+chosen.length+t(' phiên.',' sessions.'));
        done();
      }
    }else{
      try{
        const raw=exportSessions(chosen);
        await sharePrivateJSON(raw,'HolySic',sessionSuffix,sessionLimit);
        if(live.current)setReview(undefined);
      }catch(e){
        const key=e instanceof Error?e.message:'';
        fail(key==='size'?t('Chọn ít phiên hơn để mỗi tệp dưới 8 MiB.','Select fewer sessions to stay under 8 MiB.'):
          key==='invalid'?unavailable:t('Không mở được trình chia sẻ.','Could not open the share sheet.'));
      }
    }
  });
  return <View style={{gap:12}}>
    {!review?<>
      {note(t('Chỉ chuyển phiên bạn chọn. Không kèm nhạc, đường dẫn, cài đặt hoặc nhật ký.',
        'Transfer selected sessions only. No audio, paths, settings or journal.'))}
      {!!book.items.length&&button('session-export',t('Chọn phiên để xuất','Choose sessions to export'),()=>begin(false))}
      {button('session-import',t('Chọn tệp sao lưu','Choose backup file'),()=>begin(true),!room)}
      {note(room?t('Tệp .holysic-sessions.json · tối đa 8 MiB.','Use a .holysic-sessions.json file up to 8 MiB.'):
        t('Đã đủ 12 phiên thủ công. Cần chỗ trống để khôi phục.','All 12 manual slots are used. Free a slot to restore a session.'))}
    </>:<>
      {note(review.restore?t('Thêm bản thủ công, không ghi đè hay phát nhạc. Còn ','Add manual copies. No overwrite or playback. Available slots: ')+room+t(' chỗ.',''):
        t('Tệp có tên phiên, thông tin bài hát, thứ tự và vị trí nghe. Chỉ chia sẻ với người bạn tin cậy.',
          'The file includes session names, track details, order and listening positions. Share only with people you trust.'))}
      {review.items.map((s,index)=>{
        const checked=review.selected.has(s.id);
        const disabled=review.restore&&!checked&&chosen.length>=room;
        const detail=(review.restore&&collides(s)?t('Tạo bản sao · ','Create copy · '):
          s.automatic?t('Tự giữ · ','Automatic · '):'')+s.queue.length+t(' bài · ',' tracks · ')+s.queue[s.index].title;
        return <Tap key={s.id} testID={'session-file-row-'+index} accessibilityRole="checkbox"
          accessibilityLabel={s.name+' · '+detail} accessibilityState={{checked,disabled}} disabled={disabled} onPress={()=>choose(s)}
          style={{flexDirection:'row',alignItems:'center',minHeight:48,gap:12,opacity:disabled?.5:1}}>
          <Ionicons name={checked?'checkmark-circle':'ellipse-outline'} size={24} color={u.text}/>
          <View style={{flex:1,gap:4}}>
            <Text style={{fontSize:16,fontWeight:'600',color:u.text}}>{s.name}</Text>
            <Text numberOfLines={2} style={{fontSize:14,color:u.text2}}>{detail}</Text>
          </View>
        </Tap>;
      })}
      {!!localCount&&note(t('Cần chọn lại tệp trên máy cho ','Locate local files again for ')+localCount+t(' dòng. Không dò theo tên.',' rows. No filename matching.'))}
      {button('session-file-confirm',(review.restore?t('Thêm ','Add '):t('Xuất ','Export '))+chosen.length+t(' phiên',' sessions'),finish,!chosen.length,true)}
      {button('session-file-cancel',t('Hủy','Cancel'),()=>{fail('');setReview(undefined)})}
    </>}
    {!!error&&<Text accessibilityLiveRegion="polite" style={{fontSize:15,color:u.danger}}>{error}</Text>}
  </View>;
}
