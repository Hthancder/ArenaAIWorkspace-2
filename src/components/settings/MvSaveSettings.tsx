import {Ionicons} from '@expo/vector-icons';
import React,{useState} from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {hasMvOptimize} from '../../../modules/holysic-mv-optimize';
import {useHolySic} from '../../context/HolySicContext';
import {T} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import type {HolySicPreferences} from '../../constants/preferences';

export function MvSaveSettings(){
  const {prefs,updatePrefs,palette,haptic}=useHolySic();
  const [open,setOpen]=useState(false);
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
  const choices=<TChoice extends string|number>(items:readonly TChoice[], value:TChoice, label:string,
    name:(c:TChoice)=>string,save:(c:TChoice)=>void,id:string)=>
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={s.choices}>
      {items.map(c=><Tap key={c} testID={id+c} accessibilityRole="radio" accessibilityState={{checked:c===value}}
        style={[s.choice,{borderColor:c===value?palette.accent:T.fg(.18),backgroundColor:c===value?palette.accent+'20':'transparent'}]}
        onPress={()=>{haptic('selection');save(c)}}>
        {c===value&&<Ionicons name="checkmark" size={15} color={T.text}/>}
        <Text style={[s.label,{color:T.text}]}>{name(c)}</Text>
      </Tap>)}
    </View>;
  return <View style={[s.card,{backgroundColor:T.surface('rgba(128,128,128,0.11)')}]} testID="mv-save-settings">
    <Tap accessibilityRole="button" accessibilityState={{expanded:open}} testID="mv-save-toggle"
      onPress={()=>setOpen(x=>!x)} style={s.header}>
      <View style={[s.glyph,{backgroundColor:palette.accent+'25'}]}><Ionicons name="download-outline" size={17} color={palette.accent}/></View>
      <View style={s.title}><Text style={[s.heading,{color:T.text}]}>{tr('Bản lưu offline','Offline copies')}</Text>
        <Text style={[s.note,{color:T.text2}]}>{quality?tr('Tối đa ','Up to ')+quality+'p':tr('Theo chất lượng phát','Same quality as playback')}
          {native?' · '+modeText[mode]:''}</Text></View>
      <Ionicons name={open?'chevron-up':'chevron-down'} size={17} color={T.text2}/>
    </Tap>
    {open&&<View style={s.body}>
      <Text style={[s.heading,{color:T.text}]}>{tr('Độ nét khi lưu MV','Saved video quality')}</Text>
      {choices<HolySicPreferences['mvSaveQuality']>([0,480,720,1080],quality,tr('Độ nét bản lưu','Download quality'),
        v=>v?v+'p':tr('Theo phát','Match playback'),mvSaveQuality=>updatePrefs({mvSaveQuality}),'mv-save-quality-')}
      <Text style={[s.note,{color:T.text2}]}>{tr('Chỉ áp dụng cho lần tải sau. Không giảm độ nét khi xem trực tuyến và không sửa các tệp đã lưu.',
        'Applies to future downloads only. Streaming and existing saved files don’t change.')}</Text>
      {native?<>
        <Text style={[s.heading,{color:T.text,marginTop:7}]}>{tr('Chuẩn bị bản nhẹ','Prepare smaller copies')}</Text>
        {choices<HolySicPreferences['mvOptimize']>(['off','ask','download','idle'],mode,tr('Lịch nén MV','Prepare smaller videos'),
          v=>modeText[v],mvOptimize=>updatePrefs({mvOptimize}),'mv-optimize-mode-')}
        <Text style={[s.note,{color:T.text2}]}>{tr('Chỉ xử lý khi app đang mở và không phát. Xem hai bản trong Dung lượng → MV đã lưu; chỉ thay tệp khi bạn xác nhận.',
          'Only while the app is open and idle. Compare both in Storage → Saved music videos; nothing is replaced until you confirm.')}</Text>
      </>:<Text style={[s.note,{color:T.text2}]}>{tr('Có thể chọn độ nét lúc tải. Bản này không nén lại tệp video trên máy.',
        'You can choose the download resolution. This build does not re-encode saved video.')}</Text>}
    </View>}
  </View>;
}
const s=StyleSheet.create({
  card:{borderRadius:17,marginBottom:14},
  header:{minHeight:62,paddingHorizontal:13,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:11},
  title:{flex:1,minWidth:0,gap:3},glyph:{width:35,height:35,borderRadius:11,alignItems:'center',justifyContent:'center'},
  heading:{fontSize:15,fontWeight:'700'},note:{fontSize:13,lineHeight:19},body:{paddingHorizontal:13,paddingBottom:13,gap:9},
  choices:{flexDirection:'row',flexWrap:'wrap',gap:7},choice:{minHeight:44,borderWidth:1,borderRadius:12,paddingHorizontal:10,paddingVertical:5,
    flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,maxWidth:'100%'},
  label:{fontSize:14,fontWeight:'600',flexShrink:1,textAlign:'center'},
});
