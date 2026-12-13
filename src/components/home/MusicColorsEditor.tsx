import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { buildArtworkPalette, hexToHue, paletteForLightUi } from '../../constants/theme';
import { bases, readable, musicDefaults, musicPalette, MusicSettings, readMusicSettings } from '../../theme/musicColors';
import { T as UI } from '../../theme/ui';
import { Tap } from '../ui/Tap';

const modes = [
  ['blend','Kết hợp','Blend'], ['art','Theo nhạc','Artwork'],
  ['theme','Theo giao diện','Theme'], ['custom','Tùy chỉnh','Custom'],
] as const;
const names = ['Mận','Rượu vang','Biển','Rêu','Than'];
const english = ['Plum','Wine','Ocean','Moss','Coal'];

type Props = {
  value: MusicSettings;
  accent: string;
  vi: boolean;
  onChange: (s: MusicSettings) => void;
  embedded?: boolean;
};

export function MusicColorsEditor({value,accent,vi,onChange,embedded}:Props) {
  const [draft,writeDraft] = useState<MusicSettings | null>(null);
  const original=React.useRef(readMusicSettings(value));
  const setDraft=(next:MusicSettings|null)=>{
    writeDraft(next);
    if(next && embedded)onChange(next);
  };
  const s = draft ?? value;
  const label = modes.find(m=>m[0]===s.musicColorMode)?.[vi?1:2] ?? (vi?'Giữ màu cũ':'Previous colours');
  const title = vi?'Màu theo nhạc':'Music colours';
  const row = {flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8} as const;
  const button = (name:string,action:()=>void,selected?:boolean,disabled=false) =>
    <Tap key={name} accessibilityRole="button" accessibilityState={{selected,disabled}}
      disabled={disabled} onPress={action} style={{minHeight:44,minWidth:44,paddingHorizontal:12,
        alignItems:'center',justifyContent:'center',borderRadius:14,opacity:disabled ? .4 : 1,
        backgroundColor:UI.fg(selected ? .18 : .07)}}>
      <Text style={{color:UI.text,fontWeight:selected?'700':'500'}}>{selected?'✓ ':''}{name}</Text>
    </Tap>;
  if (!draft) return (
    <Tap accessibilityRole="button" accessibilityState={{expanded:false}}
      style={{...row,paddingVertical:14,justifyContent:'space-between'}} onPress={()=>{original.current=readMusicSettings(value);writeDraft(original.current)}}>
      <Text style={{color:UI.text,fontSize:16,fontWeight:'600'}}>{title}</Text>
      <Text style={{color:UI.text3}}>{label}  ›</Text>
    </Tap>
  );
  const base=buildArtworkPalette('holysic-default',hexToHue(accent)??41);
  if (accent==='dynamic') base.accent='#E9C98B';
  const dark=musicPalette(s,base,buildArtworkPalette('sample',198));
  const preview=UI.scheme==='light'?readable(paletteForLightUi(dark),true):dark;
  const step=(by:number)=>setDraft({...s,musicInfluence:Math.max(0,Math.min(100,s.musicInfluence+by))});
  return <View style={{gap:12,paddingVertical:14}}>
    <Text accessibilityRole="header" style={{fontSize:17,fontWeight:'600',color:UI.text}}>{title}</Text>
    <View style={row}>{modes.map(([id,v,e])=>button(vi?v:e,()=>setDraft({...s,musicColorMode:id}),s.musicColorMode===id))}</View>
    {s.musicColorMode==='legacy' ? <Text style={{color:UI.text3}}>{vi?'Chọn một chế độ để thử màu.':'Choose a mode to preview.'}</Text> :
      <View style={{backgroundColor:preview.surface,borderRadius:18,padding:14,gap:10}}>
        <Text style={{color:UI.text}}>{vi?'Bìa mẫu · Xanh biển':'Sample · Ocean'}</Text>
        <View style={{...row,justifyContent:'space-between'}}>
          <Text style={{color:preview.accent,fontSize:22,fontStyle:'italic'}}>{vi?'Trang chủ':'Home'}</Text>
          <View style={{backgroundColor:preview.accent,padding:10,borderRadius:24}}>
            <Text style={{color:preview.onAccent}}>▶  1:24</Text>
          </View>
        </View>
        <View style={{height:4,borderRadius:2,backgroundColor:preview.container}}>
          <View style={{width:'40%',height:4,borderRadius:2,backgroundColor:preview.accent}}/>
        </View>
        <Text style={{color:preview.accent,fontSize:18,fontWeight:'600'}}>{vi?'Sóng vỗ bên thềm…':'Waves at the shore…'}</Text>
      </View>}
    {s.musicColorMode==='custom' && <>
      <Text style={{color:UI.text}}>{vi?'Nền · Dùng màu nhấn của giao diện':'Base · Uses your interface accent'}</Text>
      <View style={row}>{bases.map((b,i)=><Tap key={b} accessibilityLabel={(vi?names:english)[i]} accessibilityRole="button"
        accessibilityState={{selected:b===s.musicBase}} onPress={()=>setDraft({...s,musicBase:b})}
        style={{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:b,
          borderWidth:2,borderColor:s.musicBase===b?UI.text:UI.fg(.3)}}>
        <Text style={{color:'white'}}>{s.musicBase===b?'✓':''}</Text></Tap>)}</View>
      <View style={row}>
        <Text accessibilityLiveRegion="polite" style={{flex:1,color:UI.text}}>{vi?'Ảnh hưởng của bìa':'Artwork influence'} · {s.musicInfluence}%</Text>
        {button('−5%',()=>step(-5),undefined,s.musicInfluence===0)}
        {button('+5%',()=>step(5),undefined,s.musicInfluence===100)}
      </View>
      {button(vi?'Về mặc định':'Reset',()=>setDraft(musicDefaults))}
    </>}
    <View style={{...row,justifyContent:'flex-end'}}>
      {button(vi?'Hủy':'Cancel',()=>{if(embedded)onChange(original.current);setDraft(null)})}
      {button(embedded?(vi?'Thu gọn':'Collapse'):(vi?'Xong':'Done'),()=>{onChange(draft);setDraft(null)})}
    </View>
  </View>;
}
