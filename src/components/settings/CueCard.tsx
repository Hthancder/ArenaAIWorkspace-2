import React,{useEffect,useState} from 'react';
import {View,Text,Switch,Platform,StyleSheet} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {useHolySic} from '../../context/HolySicContext';
import {Tap} from '../ui/Tap';
import {pickCue,playCue,storedCue,removeCue,stopCue} from '../../services/audio/trackCue';
import type {CueSound} from '../../services/audio/cueModel';

export function CueCard(){
  const {prefs,updatePrefs,palette,showToast}=useHolySic();
  const tr=(vi:string,en:string)=>prefs.language==='vi'?vi:en;
  const sound=prefs.songCue||'off';
  const vibrate=!!prefs.songCueVibrate;
  const [name,setName]=useState('');
  const [busy,setBusy]=useState(false);
  const [expanded,expand]=useState(false);
  useEffect(()=>{
    let live=true;
    storedCue().then(c=>{if(live&&c)setName(c.name)}).catch(()=>{});
    return ()=>{live=false};
  },[]);
  const labels:Record<CueSound,string>={off:tr('Tắt âm','Silent'),wood:tr('Gỗ','Wood'),pair:tr('Hai nốt','Duet'),
    glass:tr('Pha lê','Glass'),custom:name||tr('Chọn tệp âm thanh','Choose audio')};
  const choose=async()=>{
    if(busy)return;
    setBusy(true);
    try{
      const file=await pickCue();
      if(file){stopCue();setName(file);updatePrefs({songCue:'custom'})}
    }catch{showToast(tr('Chọn tệp âm thanh phát được, tối đa 3 giây và 512 KB.','Choose playable audio up to 3 seconds and 512 KB.'))}
    finally{setBusy(false)}
  };
  const title=tr('Âm báo đổi bài','Song change sound');
  const canPreview=sound!=='off'||vibrate;
  const action=(text:string,go:()=>void,icon:keyof typeof Ionicons.glyphMap)=>
    <Tap accessibilityRole="button" disabled={busy} onPress={go} style={s.action}>
      <Ionicons name={icon} size={17} color={palette.accent}/><Text style={{color:palette.accent,fontWeight:'600',flexShrink:1}}>{text}</Text>
    </Tap>;
  return <View style={s.card}>
    <Tap accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded}} onPress={()=>expand(!expanded)} style={s.row}>
      <View style={[s.icon,{backgroundColor:palette.accent}]}><Ionicons name="musical-notes" size={19} color={palette.onAccent}/></View>
      <View style={{flex:1}}><Text style={s.title}>{title}</Text><Text numberOfLines={1} style={s.note}>{labels[sound]}{vibrate?tr(' · Rung',' · Vibrate'):''}</Text></View>
      <Ionicons name={expanded?'chevron-up':'chevron-down'} size={17} color={UI.text2}/>
    </Tap>
    {expanded&&<>
      <Text style={s.note}>{tr('Báo khi bài khác bắt đầu phát, kể cả khi không bật banner.','Plays when a different song starts, even without banners.')}</Text>
      {(['off','wood','glass','pair','custom'] as const).map(k=>{
        const on=sound===k;
        return <Tap key={k} accessibilityRole="radio" accessibilityState={{checked:on}} accessibilityLabel={labels[k]} disabled={busy}
          onPress={()=>{if(k==='custom'&&!name){void choose();return}stopCue();updatePrefs({songCue:k})}} style={s.row}>
          <Ionicons name={k==='custom'?'folder-outline':k==='off'?'volume-mute-outline':k==='pair'?'musical-notes-outline':k==='wood'?'ellipse-outline':'diamond-outline'} color={on?palette.accent:UI.text2} size={19}/>
          <Text numberOfLines={1} style={{flex:1,color:on?palette.accent:UI.text,fontSize:16}}>{labels[k]}</Text>
          {on&&<Ionicons name="checkmark" size={21} color={palette.accent}/>}
        </Tap>
      })}
      <Text style={s.note}>{tr('Tệp riêng trên máy · MP3, WAV, M4A, AAC · tối đa 3 giây, 512 KB','Local MP3, WAV, M4A or AAC · up to 3 s, 512 KB')}</Text>
      {!!name&&<View style={s.wrap}>
        {action(tr('Đổi tệp','Replace'),choose,'swap-horizontal')}
        {action(tr('Gỡ âm riêng','Remove clip'),()=>{stopCue();void removeCue().then(()=>{setName('');if(sound==='custom')updatePrefs({songCue:'off'})}).catch(()=>showToast(tr('Chưa gỡ được tệp','Could not remove clip')))},'trash-outline')}
      </View>}
      {sound!=='off'&&<>
        <Text style={[s.title,{marginTop:15}]}>{tr('Âm lượng báo','Sound level')}</Text>
        <View style={[s.row,{gap:6}]}>
        {[10,25,40,60].map(n=>{
          const selected=(prefs.songCueLevel??25)===n;
          return <Tap key={n} accessibilityRole="radio" accessibilityState={{checked:selected}} onPress={()=>updatePrefs({songCueLevel:n})}
            style={[s.level,{backgroundColor:selected?palette.accent:UI.fg(.07)}]}>
            <Text style={{color:selected?palette.onAccent:UI.text,fontWeight:'600'}}>{n}%</Text></Tap>
        })}
        </View>
        {prefs.bitPerfect&&<Text style={s.note}>{tr('Bit-perfect đang bật. Tự động tắt âm báo để giữ nguyên tín hiệu.','Bit-perfect mode mutes automatic cues.')}</Text>}
      </>}
      <View style={s.row}>
        <Text style={[s.title,{flex:1}]}>{tr('Rung khi đổi bài','Vibrate on change')}</Text>
        <Switch accessibilityLabel={tr('Rung khi đổi bài','Vibrate on change')} value={vibrate}
          onValueChange={v=>updatePrefs({songCueVibrate:v})} thumbColor="#ffffff" trackColor={{true:palette.accent,false:UI.fg(.24)}}/>
      </View>
      {Platform.OS==='web'&&vibrate&&<Text style={s.note}>{tr('Rung tùy trình duyệt và thiết bị.','Vibration depends on browser and device.')}</Text>}
      {canPreview&&action(tr('Thử ngay','Preview'),()=>void playCue(prefs,true).catch(()=>showToast(tr('Không phát được âm báo. Thử chọn lại tệp.','Cannot play cue. Try another file.'))),'play')}
    </>}
    <View style={[s.row,{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:UI.fg(.15),paddingTop:12,marginTop:9}]}>
      <Ionicons name="headset-outline" size={18} color={UI.text2}/>
      <Text style={[s.note,{flex:1}]}>{tr('Tai nghe · Phát, tạm dừng và chuyển bài bằng nút trên tai nghe nếu thiết bị hỗ trợ.','Headphones · Play, pause and skip with supported headset controls.')}</Text>
    </View>
  </View>
}
const s=themedSheet(()=>({
  card:{borderRadius:22,borderWidth:1,borderColor:UI.fg(.08),backgroundColor:UI.sheet,padding:16,marginVertical:12},
  row:{minHeight:46,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:5},
  icon:{width:36,height:36,borderRadius:11,alignItems:'center',justifyContent:'center'},
  title:{fontSize:16,fontWeight:'600',color:UI.text},
  note:{color:UI.text2,fontSize:13,lineHeight:18,marginVertical:3},
  wrap:{flexDirection:'row',flexWrap:'wrap',columnGap:18},
  action:{minHeight:44,flexDirection:'row',alignItems:'center',gap:7},
  level:{minHeight:44,flex:1,justifyContent:'center',alignItems:'center',borderRadius:12},
}));
