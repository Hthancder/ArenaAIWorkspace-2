import React,{useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import type { Track } from '../../types/music';
import type { AiDjAgentProposal } from '../../services/ai-dj/agent';
import { aiDjMixTiming, type AiDjTimedSpec } from '../../services/ai-dj/timedMix';
import { T } from '../../theme/ui';
const clock=(s:number)=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
export function AiDjTimedMix({proposal,vi,prepare}:{proposal:AiDjAgentProposal;vi:boolean;prepare:(closer:Track,min:number,max:number)=>Promise<void>}){
  const [open,show]=useState(false),[min,setMin]=useState('23'),[max,setMax]=useState('27'),[pin,select]=useState<Track>();
  const spec=proposal.timedMix,tm=aiDjMixTiming(proposal.tracks);
  const action=(label:string,run:()=>void,disabled=false)=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={run} style={{padding:5,opacity:disabled?0.45:1}}><Text style={{color:T.gold}}>{label}</Text></Pressable>;
  const valid=/^\d{1,3}$/.test(min)&&/^\d{1,3}$/.test(max)&&+min>=1&&+max<=120&&+min<=+max;
  const describe=(s:AiDjTimedSpec)=>{
    const variance=tm.total<s.minSec?s.minSec-tm.total:tm.total>s.maxSec?tm.total-s.maxSec:0;
    const qualifier=tm.unknown?(vi?'chưa thể xác định tổng':'total cannot be determined'):tm.estimatedCount?(vi?'tổng ước lượng':'estimated total'):(vi?'tổng theo catalogue':'catalogue total');
    return (vi?'Mục tiêu ':'Target ')+clock(s.minSec)+'–'+clock(s.maxSec)+' · '+qualifier+': '+clock(tm.known)+(vi?' đã biết':' known')+
      (tm.estimatedCount?' + ≈'+clock(tm.estimate)+(vi?' ước lượng':' estimated'):'')+(tm.unknown?' + '+tm.unknown+(vi?' chưa rõ':' unknown'):'')+
      (tm.unknown?(tm.known>s.maxSec?' · '+clock(tm.known-s.maxSec)+(vi?' ít nhất trên khoảng':' at least above range'):''):variance?' · '+clock(variance)+(tm.total<s.minSec?(vi?' dưới khoảng':' below range'):(vi?' trên khoảng':' above range')):tm.estimatedCount?(vi?' · có thể trong khoảng':' · possibly in range'):(vi?' · trong khoảng':' · in range'));
  };
  return <View>{spec?<Text style={{color:T.text}}>{describe(spec)}{'\n'}{vi?'Bài kết đã ghim: ':'Pinned closer: '}{proposal.tracks[proposal.tracks.length-1]?.title}{'\n'}{vi?'Thời lượng theo metadata; tốc độ phát, chuyển bài và đoạn nghe thử có thể thay đổi thời gian nghe.':'Metadata runtime; speed, crossfade and previews may change listening time.'}</Text>:null}
    {action(vi?'Chỉnh thời lượng và bài kết':'Set duration and closer',()=>{if(!open&&spec){setMin(String(spec.minSec/60));setMax(String(spec.maxSec/60));select(proposal.tracks[proposal.tracks.length-1]);}show(!open);})}
    {open?<View><Text style={{color:T.text}}>{vi?'Khoảng phút (1–120). Mặc định 25 ±2 phút. Chọn bài kết trong đề xuất:':'Minutes (1–120). Default 25 ±2 minutes. Choose a closing track from the preview:'}</Text>
      {([['min',min,setMin],['max',max,setMax]] as const).map(([key,v,set])=><View key={key}><Text style={{color:T.text}}>{key==='min'?(vi?'Từ (phút)':'From (minutes)'):(vi?'Đến (phút)':'To (minutes)')}</Text><TextInput accessibilityLabel={key==='min'?(vi?'Số phút tối thiểu':'Minimum minutes'):(vi?'Số phút tối đa':'Maximum minutes')} keyboardType="number-pad" value={v} maxLength={3} onChangeText={set} style={{color:T.text,borderBottomWidth:1,borderColor:T.gold,padding:5}}/></View>)}
      {proposal.tracks.map((t,i)=>action((pin?.id===t.id?'✓ ':'')+(vi?'Bài kết ':'Closer ')+(i+1)+': '+t.title+' · '+t.artist,()=>select(t),!!t.isLive))}
      {!valid?<Text style={{color:T.text}}>{vi?'Nhập khoảng phút hợp lệ.':'Enter a valid minute range.'}</Text>:null}
      {action(vi?'Lập bản xem trước theo thời lượng':'Prepare timed preview',()=>{if(pin&&valid){void prepare(pin,+min*60,+max*60);show(false);}},!pin||!valid)}
    </View>:null}</View>;
}
