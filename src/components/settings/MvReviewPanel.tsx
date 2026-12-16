import {Ionicons} from '@expo/vector-icons';
import React,{useEffect,useState} from 'react';
import {AppState,StyleSheet,Text,View} from 'react-native';
import {useVideoPlayer,VideoView} from 'expo-video';
import {useHolySic} from '../../context/HolySicContext';
import {MvCache,useMvCache,type SavedMv} from '../../services/video/mvCache';
import {formatBytes} from '../../services/storage/storageUsage';
import {T} from '../../theme/ui';
import {Tap} from '../ui/Tap';

function Preview({file}:{file:string}){
  const player=useVideoPlayer({uri:file},p=>{p.muted=true;p.loop=true;p.play()});
  useEffect(()=>{
    const sub=AppState.addEventListener('change',s=>{if(s!=='active')player.pause()});
    return ()=>sub.remove();
  },[player]);
  return <VideoView player={player} nativeControls={false} allowsPictureInPicture={false}
    contentFit="contain" style={{width:'100%',aspectRatio:16/9,borderRadius:11,backgroundColor:'#111'}}/>;
}

export function MvReviewPanel(){
  const {prefs,palette,isPlaying,isBuffering,showToast,haptic}=useHolySic();
  const vi=prefs.language==='vi', tr=(vn:string,en:string)=>vi?vn:en;
  useMvCache();
  const items=MvCache.list(), prepared=items.find(m=>!!m.review), running=MvCache.progress(), waiting=MvCache.waiting();
  const feedback=MvCache.result();
  const [open,setOpen]=useState(false),[more,setMore]=useState(false),[confirm,setConfirm]=useState(false);
  const [preview,setPreview]=useState<'original'|'compact'>();
  const [working,setWorking]=useState(false);
  useEffect(()=>{setPreview(undefined);setConfirm(false)},[prepared?.review?.file]);
  useEffect(()=>{if(isPlaying||isBuffering)setPreview(undefined)},[isPlaying,isBuffering]);
  const action=(text:string,fn:()=>void,primary=false,testID?:string,disabled=false)=>
    <Tap accessibilityRole="button" disabled={disabled} testID={testID} onPress={()=>{haptic('selection');fn()}}
      style={[s.button,{borderColor:T.fg(.16)},primary&&{backgroundColor:palette.accent,borderColor:palette.accent},
      disabled&&{opacity:.50}]}>
      <Text style={[s.buttonText,{color:primary?palette.onAccent:T.text}]}>{text}</Text>
    </Tap>;
  const done=async(m:SavedMv,replace:boolean)=>{
    setWorking(true);setPreview(undefined);
    try{
      const ok=await MvCache.resolveReview(m,replace);
      showToast(ok?(replace?tr('Đã dùng bản nhẹ.','Smaller copy is now saved.'):tr('Đã bỏ bản thử.','Review copy discarded.')):
        tr('Chưa thay đổi tệp đang lưu. Dừng nhạc hoặc kiểm tra lại dung lượng.','Saved video unchanged. Stop playback or check storage.'));
      setConfirm(false);
    }catch{showToast(tr('Không thay đổi tệp đang lưu.','Saved video unchanged.'))}
    finally{setWorking(false)}
  };
  const summary=prepared?tr('1 bản nhẹ chờ bạn xem','1 smaller copy to review'):running?
    tr('Đang kiểm tra bản nhẹ…','Preparing and checking…'):waiting?tr('Chờ app rảnh','Waiting until idle'):
    tr('Chuẩn bị, xem thử, rồi chọn','Prepare, compare, then choose');
  const candidates=MvCache.candidates().sort((a,b)=>b.bytes-a.bytes);
  const notice=feedback&&feedback.status!=='ready'?({
    power:tr('Chờ máy nguội hoặc tắt chế độ nguồn điện thấp.','Wait for the device to cool or exit Low Power Mode.'),
    space:tr('Không đủ chỗ để giữ đồng thời hai bản.','There isn’t room to keep both copies safely.'),
    unsupported:tr('MV này chưa phù hợp với cách nén đang có.','This video is not supported by the local encoder.'),
    cancelled:tr('Đã dừng. Bản gốc không đổi.','Stopped. Original unchanged.'),
    busy:tr('Đang phát hoặc đang lưu video khác.','Playback or another save is active.'),
    changed:tr('Bản lưu đã đổi. Hãy chọn lại.','The saved copy changed. Select it again.'),
    'no-gain':tr('Không giảm đủ dung lượng hoặc không qua kiểm tra hình/tiếng. Giữ bản gốc.','No meaningful savings or quality check did not pass. Keeping original.'),
    failed:tr('Không tạo được bản nhẹ. Bản gốc không đổi.','Could not make a smaller copy. Original unchanged.'),
    disk:tr('Chưa lưu được bản thử. Bản gốc không đổi.','Could not save the review. Original unchanged.'),
  } as const)[feedback.status]:undefined;
  return <View style={[s.card,{borderColor:T.fg(.15)}]} testID="mv-review-panel">
    <Tap testID="mv-review-toggle" accessibilityRole="button" accessibilityState={{expanded:open}}
      onPress={()=>{setOpen(!open);setPreview(undefined)}} style={s.row}>
      <Ionicons name="film-outline" size={20} color={palette.accent}/>
      <View style={s.label}><Text style={[s.title,{color:T.text}]}>{tr('Bản nhẹ MV','Smaller video copy')}</Text>
      <Text style={[s.note,{color:T.text2}]} accessibilityLiveRegion="polite">{summary}</Text></View>
      <Ionicons name={open?'chevron-up':'chevron-down'} size={17} color={T.text2}/>
    </Tap>
    {open&&<View style={s.body}>
      {!!notice&&<Text style={[s.note,{color:T.text2}]} accessibilityLiveRegion="polite">{notice}</Text>}
      {running||waiting?<View style={s.buttons}>{action(tr('Dừng chuẩn bị','Cancel preparation'),()=>MvCache.cancelQueue())}</View>:null}
      {prepared?.review?<View style={{gap:8}}>
        <Text style={[s.title,{color:T.text}]}>{prepared.title}</Text>
        <Text style={[s.note,{color:T.text2}]}>{formatBytes(prepared.bytes,vi)} → {formatBytes(prepared.review.bytes,vi)}{' · '}
          {prepared.review.width} × {prepared.review.height}{' · '+tr('Tiết kiệm ','Saves ')+formatBytes(prepared.bytes-prepared.review.bytes,vi)}</Text>
        <Text style={[s.note,{color:T.text2}]}>{tr('Đã so kích thước, thời lượng và một số cảnh. Xem thử không tiếng rồi quyết định.','Dimensions, duration and sample scenes checked. Compare muted before deciding.')}</Text>
        {!isPlaying&&!isBuffering&&preview?<Preview key={preview} file={preview==='original'?prepared.file:prepared.review.file}/>:null}
        <View style={s.buttons}>
          {action(tr('Xem gốc','Original'),()=>setPreview(preview==='original'?undefined:'original'),preview==='original',undefined,isPlaying||isBuffering)}
          {action(tr('Xem bản nhẹ','Smaller copy'),()=>setPreview(preview==='compact'?undefined:'compact'),preview==='compact',undefined,isPlaying||isBuffering)}
        </View>
        {!confirm?<View style={s.buttons}>
          {action(tr('Dùng bản nhẹ…','Use smaller copy…'),()=>{setPreview(undefined);setConfirm(true)},true,'mv-approve-open',isPlaying||isBuffering||working)}
          {action(tr('Bỏ bản thử','Discard copy'),()=>void done(prepared,false),false,undefined,working)}
        </View>:<><Text style={[s.note,{color:T.text2}]}>{tr('Thay bản lưu trên máy bằng bản nhẹ đã kiểm tra. Sau khi lưu thành công mới xoá tệp MV gốc.','Replace the saved video with the checked copy. The old local file is removed only after the change is saved.')}</Text>
          <View style={s.buttons}>{action(tr('Xác nhận thay','Replace now'),()=>void done(prepared,true),true,'mv-approve',working||isPlaying||isBuffering)}
          {action(tr('Quay lại','Back'),()=>setConfirm(false),false,undefined,working)}</View></>}
      </View>:!running&&!waiting&&prefs.mvOptimize!=='off'&&<>
        <Text style={[s.note,{color:T.text2}]}>{tr('Chạy từng MV khi app đang mở và không phát. Bản gốc giữ nguyên đến khi bạn xác nhận.','One video at a time, with the app open and playback stopped. Originals stay until you confirm.')}</Text>
        {!candidates.length&&<Text style={[s.note,{color:T.text2}]}>{tr('Chưa có MV đủ điều kiện.','No eligible saved video.')}</Text>}
        {candidates.slice(0,more?18:3).map(m=><Tap key={m.videoId} onPress={()=>{haptic('selection');if(!MvCache.requestReview(m.videoId))showToast(tr('Chưa thể chuẩn bị MV này.','This video can’t be prepared right now.'));}}
          accessibilityRole="button" accessibilityLabel={tr('Chuẩn bị bản nhẹ cho ','Prepare a smaller copy for ')+m.title}
          style={[s.row,{minHeight:48,borderTopWidth:StyleSheet.hairlineWidth,borderColor:T.fg(.15)}]}>
          <View style={s.label}><Text numberOfLines={2} style={[s.title,{color:T.text}]}>{m.title}</Text>
          <Text style={[s.note,{color:T.text2}]}>{formatBytes(m.bytes,vi)}</Text></View>
          <Ionicons name="chevron-forward" size={17} color={T.text2}/>
        </Tap>)}
        {candidates.length>3&&!more&&action(tr('Xem thêm','See more'),()=>setMore(true))}
      </>}
    </View>}
  </View>;
}
const s=StyleSheet.create({
  card:{borderWidth:StyleSheet.hairlineWidth,borderRadius:15,marginHorizontal:2,marginBottom:12,overflow:'hidden'},
  row:{minHeight:54,flexDirection:'row',alignItems:'center',gap:11,paddingHorizontal:13,paddingVertical:7},
  label:{flex:1,minWidth:0,gap:4},title:{fontSize:15,fontWeight:'700'},note:{fontSize:13,lineHeight:19},
  body:{gap:10,paddingHorizontal:13,paddingBottom:13},buttons:{flexDirection:'row',flexWrap:'wrap',gap:8},
  button:{minHeight:44,borderWidth:StyleSheet.hairlineWidth,borderRadius:15,alignItems:'center',
    justifyContent:'center',paddingVertical:7,paddingHorizontal:12,maxWidth:'100%'},
  buttonText:{fontSize:14,fontWeight:'700',flexShrink:1,textAlign:'center'},
});
