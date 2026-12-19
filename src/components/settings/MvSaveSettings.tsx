import {Ionicons} from '@expo/vector-icons';
import React,{useState} from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {hasMvOptimize} from '../../../modules/holysic-mv-optimize';
import {useHolySic} from '../../context/HolySicContext';
import {T} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {settingChoices} from './SettingChoices';
import type {HolySicPreferences} from '../../constants/preferences';

export function MvSaveSettings({initiallyOpen=false}:{initiallyOpen?:boolean}){
  const {prefs,updatePrefs,palette,haptic}=useHolySic();
  const [open,setOpen]=useState(initiallyOpen);
  const vi=prefs.language==='vi',tr=(vn:string,en:string)=>vi?vn:en;
  const native=hasMvOptimize();
  const modeText={
    off:tr('Không nén','Never'),
    ask:tr('Hỏi khi tải','Ask after saving'),
    download:tr('Sau khi tải','After saving'),
    idle:tr('Khi app rảnh','When idle'),
  };
  const quality=prefs.mvSaveQuality??0;
  const mode=prefs.mvOptimize??'off';
  const choices=settingChoices(palette);
  return <View style={[s.card,{backgroundColor:T.fg(.055),borderColor:T.fg(.08)}]} testID="mv-save-settings">
    <Tap accessibilityRole="button" accessibilityState={{expanded:open}} aria-expanded={open} testID="mv-save-toggle"
      onPress={()=>setOpen(x=>!x)} style={s.header}>
      <View style={[s.glyph,{backgroundColor:palette.accent+'25'}]}><Ionicons name="download-outline" size={17} color={palette.accent}/></View>
      <View style={s.title}><Text style={[s.heading,{color:T.text}]}>{tr('Bản lưu offline','Offline copies')}</Text>
        <Text style={[s.note,{color:T.text2}]}>{open?tr('Độ nét khi lưu MV','Saved video quality'):
          (quality?tr('Tối đa ','Up to ')+quality+'p':tr('Theo chất lượng phát','Same quality as playback'))+
          (native?' · '+modeText[mode]:'')}</Text></View>
      <Ionicons name={open?'chevron-up':'chevron-down'} size={17} color={T.text2}/>
    </Tap>
    {open&&<View style={s.body}>
      {choices<HolySicPreferences['mvSaveQuality']>(quality,[
        [0,tr('Theo phát','Match playback')],[480,'480p'],[720,'720p'],[1080,'1080p'],
      ],mvSaveQuality=>{haptic('selection');updatePrefs({mvSaveQuality})},tr('Độ nét bản lưu','Download quality'),'mv-save-quality-')}
      <Text style={[s.note,{color:T.text2}]}>{tr('Chỉ đổi các lần tải sau. Chất lượng xem trực tuyến và các tệp đã lưu không đổi.',
        'Applies to future downloads only. Streaming and existing saved files don’t change.')}</Text>
      {native?<>
        <Text style={[s.heading,{color:T.text,marginTop:7}]}>{tr('Chuẩn bị bản nhẹ','Prepare smaller copies')}</Text>
        {choices<HolySicPreferences['mvOptimize']>(mode,[
          ['off',modeText.off],['ask',modeText.ask],['download',modeText.download],['idle',modeText.idle],
        ],mvOptimize=>{haptic('selection');updatePrefs({mvOptimize})},tr('Lịch nén MV','Prepare smaller videos'),'mv-optimize-mode-')}
        <Text style={[s.note,{color:T.text2}]}>{tr('Chỉ xử lý khi app đang mở và không phát. Xem hai bản trong Dung lượng → MV đã lưu; chỉ thay tệp khi bạn xác nhận.',
          'Only while the app is open and idle. Compare both in Storage → Saved music videos; nothing is replaced until you confirm.')}</Text>
      </>:<Text style={[s.note,{color:T.text2}]}>{tr('Bản này không nén lại video trên máy.',
        'This build does not re-encode saved video.')}</Text>}
    </View>}
  </View>;
}
const s=StyleSheet.create({
  card:{borderWidth:1,borderRadius:22,marginTop:10},
  header:{minHeight:62,paddingHorizontal:13,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:11},
  title:{flex:1,minWidth:0,gap:3},glyph:{width:35,height:35,borderRadius:11,alignItems:'center',justifyContent:'center'},
  heading:{fontSize:15,fontWeight:'700'},note:{fontSize:13,lineHeight:19},body:{paddingHorizontal:13,paddingBottom:13,gap:9},
});
