import React,{useState} from 'react';
import {Text,TextInput,View} from 'react-native';
import {Tap} from '../ui/Tap';
import {previewLyricRange,RangePreview,RangeProblem} from '../../services/lyrics/lyricRangeShift';

const problems:Record<RangeProblem,[string,string]>={
 range:['Chọn số dòng có mốc giờ hợp lệ, từ nhỏ đến lớn.','Choose existing timed line numbers, first to last.'],
 offset:['Nhập độ dịch khác 0, tối đa ±600 giây và 3 chữ số thập phân.','Enter a nonzero shift up to ±600 seconds, with up to 3 decimals.'],
 underflow:['Có mốc sẽ âm. Hãy giảm độ dịch.','A timestamp would go below zero. Use a smaller shift.'],
 overflow:['Có mốc sẽ vượt định dạng LRC.','A timestamp would exceed the LRC time format.'],
 tooLong:['Văn bản vượt giới hạn xử lý.','This text exceeds the editing limit.'],
};
export function LyricRangeTool({source,apply,vi,color,ink,muted}:{source:string;apply:(original:string,next:string)=>boolean;vi:boolean;color:string;ink:string;muted:string}){
 const [open,setOpen]=useState(false),[from,F]=useState('1'),[to,T]=useState('2'),[delta,D]=useState('+0.100');
 const [preview,P]=useState<RangePreview|null>(null),[problem,E]=useState('');
 const fresh=preview?.source===source?preview:null;
 const clear=()=>{P(null);E('');};
 const button=(key:string,label:string,fn:()=>void)=><Tap key={key} accessibilityRole="button" accessibilityLabel={label} testID={'lyric-range-'+key} onPress={fn} style={{paddingVertical:7,paddingHorizontal:8}}><Text style={{color,fontWeight:'700'}}>{label}</Text></Tap>;
 const input=(key:string,label:string,v:string,set:(v:string)=>void)=><View key={key} style={{flexGrow:1,minWidth:60}}><Text style={{fontSize:12,color:muted}}>{label}</Text><TextInput testID={'lyric-range-'+key} accessibilityLabel={label} value={v} onChangeText={t=>{set(t);clear();}} maxLength={9} autoCapitalize="none" autoCorrect={false} style={{color:ink,borderWidth:1,borderColor:muted,borderRadius:6,minHeight:36,paddingHorizontal:6}}/></View>;
 return <View style={{paddingHorizontal:8}}>
  {button('toggle',open?(vi?'Đóng công cụ dịch đoạn':'Close section timing'):(vi?'Dịch giờ một đoạn':'Shift a timed section'),()=>{clear();setOpen(!open);})}
  {open&&<View style={{gap:4}}>
   <Text style={{color:muted,fontSize:12}}>{vi?'Đếm từ 1, chỉ tính dòng có mốc giờ đầu dòng. Số âm dịch sớm hơn.':'Count from 1, skipping lines without a starting timestamp. Negative shifts move earlier.'}</Text>
   <View style={{flexDirection:'row',gap:5,flexWrap:'wrap'}}>{input('from',vi?'Từ dòng':'First line',from,F)}{input('to',vi?'Đến dòng':'Last line',to,T)}{input('offset',vi?'Dịch (giây)':'Shift (seconds)',delta,D)}</View>
   {!!problem&&<Text accessibilityLiveRegion="polite" style={{color:ink}}>{problem}</Text>}
   {fresh&&<View accessibilityLiveRegion="polite"><Text style={{color:ink}}>{vi?`${fresh.count} dòng sẽ thay đổi`:`Timed lines to change: ${fresh.count}`}</Text><Text numberOfLines={2} style={{color:muted}}>{fresh.first}</Text>{fresh.count>1&&<Text numberOfLines={2} style={{color:muted}}>{fresh.last}</Text>}</View>}
   {fresh?button('apply',vi?'Áp dụng vào bản nháp':'Apply to draft',()=>{if(apply(fresh.source,fresh.next)){setOpen(false);clear();}else{P(null);E(vi?'Bản nháp đã đổi. Xem trước lại.':'The draft changed. Preview it again.');}}):
    button('preview',vi?'Xem trước đoạn':'Preview section',()=>{const r=previewLyricRange(source,from.trim(),to.trim(),delta.trim());if(r.ok){P(r.value);E('');}else{P(null);E(problems[r.reason][vi?0:1]);}})}
  </View>}
 </View>;
}
