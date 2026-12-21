import React,{useEffect,useRef,useState} from 'react';
import {useTabSeen} from '../../services/ui/tabSeen';
import {View,Text,Switch,Platform,StyleSheet,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {useHolySic} from '../../context/HolySicContext';
import {Tap} from '../ui/Tap';
import {pickCue,playCue,storedCue,removeCue,stopCue} from '../../services/audio/trackCue';
import type {CueSound} from '../../services/audio/cueModel';

export function CueCard({expandedOnEntry=false}:{expandedOnEntry?:boolean}){
  const {prefs,updatePrefs,palette,showToast}=useHolySic();
  const tr=(vi:string,en:string)=>prefs.language==='vi'?vi:en;
  const sound=prefs.songCue||'off';
  const vibrate=!!prefs.songCueVibrate;
  const [name,setName]=useState('');
  const [busy,setBusy]=useState(false);
  const [expanded,expand]=useState(expandedOnEntry);
  const seen=useTabSeen();
  const {fontScale}=useWindowDimensions();
  const importOwner=useRef<AbortController | undefined>(undefined);
  useEffect(()=>{
    if (!seen || !expanded) stopCue('preview');
    return ()=>stopCue('preview');
  },[seen,expanded]);
  useEffect(()=>()=>importOwner.current?.abort(),[]);
  useEffect(()=>{
    let live=true;
    storedCue().then(c=>{if(live&&c)setName(c.name)}).catch(()=>{});
    return ()=>{live=false};
  },[]);
  const labels:Record<CueSound,string>={off:tr('Tắt âm','Silent'),wood:tr('Gỗ','Wood'),pair:tr('Hai nốt','Duet'),
    glass:tr('Pha lê','Glass'),custom:name||tr('Chọn tệp âm thanh','Choose audio')};
  const choose=async()=>{
    if(importOwner.current)return;
    const pending=new AbortController();importOwner.current=pending;
    setBusy(true);
    try{
      const file=await pickCue(pending.signal);
      if(file&&!pending.signal.aborted){stopCue('preview');setName(file);updatePrefs({songCue:'custom'})}
    }catch{if(!pending.signal.aborted)showToast(tr('Chọn tệp âm thanh phát được, tối đa 3 giây và 512 KB.','Choose playable audio up to 3 seconds and 512 KB.'))}
    finally{importOwner.current=undefined;if(!pending.signal.aborted)setBusy(false)}
  };
  const title=tr('Âm báo đổi bài','Song change sound');
  const canPreview=sound!=='off'||vibrate;
  const action=(text:string,go:()=>void,icon:keyof typeof Ionicons.glyphMap)=>
    <Tap accessibilityRole="button" accessibilityLabel={text} disabled={busy} onPress={go} style={s.action}>
      <Ionicons name={icon} size={17} color={palette.accent}/><Text style={{color:palette.accent,fontWeight:'600',flexShrink:1}}>{text}</Text>
    </Tap>;
  return <View style={s.card}>
    <Tap accessibilityRole="button" accessibilityLabel={title} accessibilityState={{expanded}} aria-expanded={expanded} onPress={()=>expand(open=>!open)} style={s.row}>
      <View style={[s.icon,{backgroundColor:palette.accent}]}><Ionicons name="musical-notes" size={19} color={palette.onAccent}/></View>
      <View style={{flex:1}}><Text style={s.title}>{title}</Text><Text numberOfLines={1} style={s.note}>{labels[sound]}{vibrate?tr(' · Rung',' · Vibrate'):''}</Text></View>
      <Ionicons name={expanded?'chevron-up':'chevron-down'} size={17} color={UI.text2}/>
    </Tap>
    {expanded&&<>
      <Text style={s.note}>{tr('Chỉ báo khi bài khác thực sự bắt đầu. Không báo khi tua hoặc lặp một bài.','Plays only when a different song really starts. Never on seeks or single-track repeat.')}</Text>
      <View style={s.preview}>
        <View style={s.row}>
          <Text style={[s.title,{flex:1,minWidth:0}]}>{tr('Rung khi đổi bài','Vibrate on change')}</Text>
          <Switch accessibilityLabel={tr('Rung khi đổi bài','Vibrate on change')} value={vibrate}
            onValueChange={v=>updatePrefs({songCueVibrate:v})} thumbColor="#ffffff" trackColor={{true:palette.accent,false:UI.fg(.24)}}/>
        </View>
        {Platform.OS==='web'&&vibrate&&<Text style={s.note}>{tr('Rung tùy trình duyệt và thiết bị.','Vibration depends on browser and device.')}</Text>}
        {canPreview && action(tr('Thử ngay','Preview'),()=>
          void playCue(prefs,true).catch(()=>showToast(tr('Không phát được âm báo. Thử chọn lại tệp.','Cannot play cue. Try another file.'))),'play')}
      </View>
      <Text accessibilityRole="header" style={s.section}>{tr('Kiểu âm','Sound')}</Text>
      <View style={s.presets}>
        {(['off','wood','glass','pair'] as const).map(key=>{
          const selected=sound===key;
          return <Tap key={key} accessibilityRole="radio" accessibilityState={{checked:selected}} aria-checked={selected}
            accessibilityLabel={labels[key]} disabled={busy}
            onPress={()=>{stopCue();updatePrefs({songCue:key});}}
            style={[s.preset,fontScale>1.4&&{flexBasis:'100%'},selected&&{borderColor:palette.accent,backgroundColor:palette.accent+'16'}]}>
            <Ionicons name={key==='off'?'volume-mute-outline':key==='wood'?'ellipse-outline':key==='pair'?'musical-notes-outline':'diamond-outline'}
              size={18} color={selected?palette.accent:UI.text2}/>
            <Text style={{color:selected?palette.accent:UI.text,flexShrink:1,fontWeight:'600'}}>{labels[key]}</Text>
          </Tap>;
        })}
      </View>
      <Tap accessibilityRole="radio" accessibilityState={{checked:sound==='custom'}} aria-checked={sound==='custom'} accessibilityLabel={labels.custom}
        disabled={busy} style={s.row} onPress={()=>{
          if(!name){void choose();return;}
          stopCue();updatePrefs({songCue:'custom'});
        }}>
        <Ionicons name="folder-outline" color={sound==='custom'?palette.accent:UI.text2} size={19}/>
        <Text numberOfLines={2} style={{flex:1,minWidth:0,color:sound==='custom'?palette.accent:UI.text,fontSize:16}}>{labels.custom}</Text>
        {sound==='custom'&&<Ionicons name="checkmark" size={21} color={palette.accent}/>}
      </Tap>
      <Text style={s.note}>{tr('Tệp riêng trên máy · MP3, WAV, M4A, AAC · tối đa 3 giây, 512 KB','Local MP3, WAV, M4A or AAC · up to 3 s, 512 KB')}</Text>
      {!!name&&<View style={s.wrap}>
        {action(tr('Đổi tệp','Replace'),choose,'swap-horizontal')}
        {action(tr('Gỡ âm riêng','Remove clip'),()=>{stopCue();void removeCue().then(()=>{setName('');if(sound==='custom')updatePrefs({songCue:'off'})}).catch(()=>showToast(tr('Chưa gỡ được tệp','Could not remove clip')))},'trash-outline')}
      </View>}
      {sound!=='off'&&<>
        <Text style={[s.title,{marginTop:15}]}>{tr('Âm lượng báo','Sound level')}</Text>
        <View style={s.levels}>
        {[10,25,40,60].map(n=>{
          const selected=(prefs.songCueLevel??25)===n;
          return <Tap key={n} accessibilityRole="radio" accessibilityState={{checked:selected}} aria-checked={selected} onPress={()=>updatePrefs({songCueLevel:n})}
            style={[s.level,{backgroundColor:selected?palette.accent:UI.fg(.07)}]}>
            <Text style={{color:selected?palette.onAccent:UI.text,fontWeight:'600'}}>{n}%</Text></Tap>
        })}
        </View>
        {prefs.bitPerfect&&<Text style={s.note}>{tr('Bit-perfect đang bật. Tự động tắt âm báo để giữ nguyên tín hiệu.','Bit-perfect mode mutes automatic cues.')}</Text>}
      </>}

    </>}
    <View style={[s.row,{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:UI.fg(.15),paddingTop:12,marginTop:9}]}>
      <Ionicons name="headset-outline" size={18} color={UI.text2}/>
      <Text style={[s.note,{flex:1}]}>{tr('Tai nghe · Phát, tạm dừng và chuyển bài bằng nút trên tai nghe nếu thiết bị hỗ trợ.','Headphones · Play, pause and skip with supported headset controls.')}</Text>
    </View>
  </View>
}
const s=themedSheet(()=>({
  card:{borderRadius:22,borderWidth:1,borderColor:UI.fg(.08),backgroundColor:UI.sheet,padding:16,marginVertical:12},
  section:{fontSize:12,fontWeight:'700',color:UI.text2,marginTop:14},
  preview:{marginTop:8,paddingHorizontal:10,paddingVertical:3,backgroundColor:UI.fg(.05),borderRadius:13},
  presets:{flexDirection:'row',flexWrap:'wrap',gap:6,marginTop:7,marginBottom:5},
  preset:{flexBasis:'46%',flexGrow:1,minHeight:46,paddingHorizontal:8,paddingVertical:6,
    borderWidth:1,borderColor:UI.fg(.10),borderRadius:12,flexDirection:'row',alignItems:'center',gap:7},
  levels:{flexDirection:'row',flexWrap:'wrap',gap:6,marginVertical:6},
  row:{minHeight:46,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:5},
  icon:{width:36,height:36,borderRadius:11,alignItems:'center',justifyContent:'center'},
  title:{fontSize:16,fontWeight:'600',color:UI.text},
  note:{color:UI.text2,fontSize:13,lineHeight:18,marginVertical:3},
  wrap:{flexDirection:'row',flexWrap:'wrap',columnGap:18},
  action:{minHeight:44,flexDirection:'row',alignItems:'center',gap:7},
  level:{minHeight:44,minWidth:53,paddingHorizontal:8,flexGrow:1,justifyContent:'center',alignItems:'center',borderRadius:12},
}));
