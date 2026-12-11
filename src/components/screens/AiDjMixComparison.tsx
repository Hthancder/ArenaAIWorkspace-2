import React,{useState} from 'react';
import {Text,View} from 'react-native';
import type {Track} from '../../types/music';
import {T as C} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {compareVerifiedMix,type MixChoice} from '../../services/ai-dj/mixComparison';

type Props={vi:boolean;a:readonly Track[];eligible:readonly Track[];removed:ReadonlySet<string>;valid:boolean;apply:(t:readonly Track[])=>Promise<void>;cancel:()=>void};
const txt={color:C.text,fontSize:14},muted={color:C.text2,fontSize:12},box={borderColor:C.gold+'88',borderWidth:1,borderRadius:10,padding:10};
export function AiDjMixComparison({vi,a,eligible,removed,valid,apply,cancel}:Props){
  const [locked,setLocked]=useState<Set<number>>(()=>new Set()),[b,setB]=useState<MixChoice|null>(null),[side,setSide]=useState<'A'|'B'>('A'),[notice,setNotice]=useState('');
  const rows=side==='B'&&b?b.tracks:a;
  const reset=()=>{setB(null);setSide('A');setNotice('');};
  const toggle=(i:number)=>{if(!valid)return;reset();const next=new Set(locked);if(next.has(i))next.delete(i);else next.add(i);setLocked(next);};
  const generate=()=>{if(!valid)return;const next=compareVerifiedMix(a,eligible,locked,removed);
    if(!next.changed.length){setNotice(vi?'Không còn vị trí hoặc bài dự phòng phù hợp để so sánh.':'No unlocked slot with an eligible alternative.');return;}
    setB(next);setSide('B');setNotice('');};
  const button=(label:string,fn:()=>void,id:string,selected?:boolean,disabled=false)=><Tap testID={id} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{selected,disabled}} disabled={disabled} onPress={fn} style={[box,{alignSelf:'flex-start',opacity:disabled?.48:1,backgroundColor:selected?C.gold+'22':'transparent'}]}><Text style={{...txt,color:selected?C.gold:C.text}}>{label}</Text></Tap>;
  return <View testID="mix-ab-panel" style={{gap:9,padding:12,borderWidth:1,borderRadius:14,borderColor:C.gold+'66'}}>
    <Text accessibilityRole="header" style={{...txt,fontWeight:'800'}}>{vi?'Phòng thử mix A/B':'A/B mix studio'}</Text>
    <Text style={muted}>{vi?'Giữ bài ở đúng vị trí. B ưu tiên nghệ sĩ khác từ kết quả sẵn có, không tìm thêm. A vẫn nguyên vẹn.':'Lock favorites in place. B favors different artists from existing results, without another search. A stays intact.'}</Text>
    {!valid?<Text accessibilityLiveRegion="polite" style={muted}>{vi?'Một bài hoặc nguồn không còn hợp lệ. Đóng để tạo mix mới.':'A track or source is no longer eligible. Close and build a fresh mix.'}</Text>:null}
    {b?<><Text accessibilityLiveRegion="polite" style={txt}>{vi?`Thay ${b.changed.length}/${a.length} bài · số nghệ sĩ: A ${b.artistsA}, B ${b.artistsB}`:`${b.changed.length}/${a.length} picks changed · artists: A ${b.artistsA}, B ${b.artistsB}`}</Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{button(vi?'Xem bản A':'View A',()=>setSide('A'),'mix-ab-view-a',side==='A')}{button(vi?'Xem bản B':'View B',()=>setSide('B'),'mix-ab-view-b',side==='B')}</View></>:null}
    {rows.map((t,i)=><View key={i} testID={'mix-ab-row-'+i} style={{paddingVertical:7,borderBottomWidth:1,borderBottomColor:C.gold+'33',gap:3}}>
      <Text style={txt}>{i+1}. {t.title} · {t.artist}</Text>
      {b?.changed.includes(i)?<Text style={muted}>{side==='B'?'A: ':'B: '}{(side==='B'?a:b.tracks)[i].title} · {(side==='B'?a:b.tracks)[i].artist}</Text>:null}
      {(!b||side==='A')?<Tap testID={'mix-ab-lock-'+i} accessibilityRole="checkbox" accessibilityState={{checked:locked.has(i)}} accessibilityLabel={(vi?'Giữ vị trí ':'Keep slot ')+(i+1)+': '+a[i].title}
        onPress={()=>toggle(i)} style={{alignSelf:'flex-start',paddingVertical:7,paddingHorizontal:4}}><Text style={{...muted,color:C.gold}}>{locked.has(i)?(vi?'✓ Đã giữ vị trí':'✓ Position locked'):(vi?'Giữ vị trí này':'Keep this position')}</Text></Tap>:locked.has(i)?<Text style={muted}>{vi?'✓ Đã giữ vị trí':'✓ Position locked'}</Text>:null}
    </View>)}
    {!!notice&&<Text accessibilityLiveRegion="polite" style={muted}>{notice}</Text>}
    {!b?button(vi?'Tạo bản B từ bài dự phòng':'Build B from reserve tracks',generate,'mix-ab-generate',false,!valid):button(vi?`Dùng bản ${side} trong xem trước`:`Use ${side} in preview`,()=>{void apply(rows);},'mix-ab-use',true,!valid)}
    {button(vi?'Huỷ so sánh, giữ bản A':'Cancel comparison, keep A',cancel,'mix-ab-cancel')}
  </View>;
}
