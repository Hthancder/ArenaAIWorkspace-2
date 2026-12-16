import React,{useEffect,useRef,useState} from 'react';
import {AppState,Platform,Text,View} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {T as UI,themedSheet} from '../../theme/ui';
import {aiOnlineEpoch,sameAiConnection} from '../../services/net/aiAvailability';
import {Tap} from '../ui/Tap';

/** The preview is exactly what will enter the composer. Rebuild on tap,
 * never transfer on render or send a report to a model in the background. */
export function RunDiscussion({vi,preview,recheck,onAskDj}:{
  vi:boolean;preview:string;recheck:()=>Promise<string|undefined>;onAskDj?:(text:string)=>void;
}){
  const t=(a:string,b:string)=>vi?a:b;
  const [open,setOpen]=useState(false);
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef(true),held=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const transfer=async()=>{
    if(held.current)return;
    const epoch=aiOnlineEpoch();
    const safe=()=>active.current&&sameAiConnection(epoch)&&
      (AppState.currentState==null||AppState.currentState==='active')&&
      (typeof document==='undefined'||!document.hidden);
    if(!safe())return;
    held.current=true;setBusy(true);setNotice('');
    try{
      const current=await recheck();
      if(!safe())return;
      if(!current||current!==preview){
        setNotice(t('Kết quả đã đổi. Mở lại lần chạy để xem bản mới.','The result changed. Reopen the run for a fresh preview.'));return;
      }
      if(onAskDj){onAskDj(preview);return;}
      if(Platform.OS==='web'){
        if(typeof navigator==='undefined'||!navigator.clipboard?.writeText)throw Error('Clipboard');
        await navigator.clipboard.writeText(preview);
      }else if(!await Clipboard.setStringAsync(preview))throw Error('Clipboard');
      if(safe())setNotice(t('Đã sao chép. Chưa gửi cho Miu.','Copied. Nothing sent to Miu.'));
    }catch{
      if(safe())setNotice(t('Chưa chuyển được. Hãy kiểm tra kết quả rồi thử lại.','Not transferred. Check the result and try again.'));
    }finally{
      held.current=false;
      if(active.current)setBusy(false);
    }
  };
  return <View style={S.layout}>
    <Tap accessibilityRole="button" accessibilityState={{expanded:open}} testID="dj-run-discuss"
      style={S.link} disabled={busy} onPress={()=>{setNotice('');setOpen(!open);}}>
      <Text style={S.action}>{open?t('Đóng bản xem trước','Close preview'):t('Trao đổi với Miu','Discuss with Miu')}</Text>
    </Tap>
    {open&&<View style={S.preview}>
      <Text testID="dj-run-preview" style={S.copy} selectable>{preview}</Text>
      <Text style={S.body}>{onAskDj?t('Chưa gửi. Bạn có thể chỉnh lại trước khi gửi.','Not sent. You can edit before sending.'):
        t('Không ghi đè bản nháp. Bạn có thể sao chép để dán vào Chat.','No drafts will be replaced. Copy this to paste in Chat.')}</Text>
      <Tap testID="dj-run-transfer" accessibilityRole="button" disabled={busy} onPress={()=>void transfer()} style={S.send}>
        <Text style={S.label}>{onAskDj?t('Đưa vào ô chat','Open in composer'):t('Sao chép tóm tắt','Copy summary')}</Text>
      </Tap>
      {!!notice&&<Text style={S.body} accessibilityLiveRegion="polite">{notice}</Text>}
    </View>}
  </View>;
}
const S=themedSheet(()=>({
  layout:{gap:4},preview:{gap:9,paddingLeft:12,borderLeftWidth:2,borderColor:UI.gold},
  copy:{fontSize:14,color:UI.text,lineHeight:21},body:{fontSize:13,color:UI.text2,lineHeight:20},
  link:{minHeight:44,justifyContent:'center',alignSelf:'flex-start',maxWidth:'100%'},
  action:{color:UI.gold,fontSize:14,fontWeight:'700'},
  send:{minHeight:44,alignSelf:'flex-start',maxWidth:'100%',paddingHorizontal:12,borderRadius:12,
    backgroundColor:UI.gold,justifyContent:'center'},
  label:{color:UI.bg,fontSize:14,fontWeight:'700'},
}));
