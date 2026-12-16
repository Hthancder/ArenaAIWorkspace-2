import {Ionicons} from '@expo/vector-icons';
import React from 'react';
import {Text,View} from 'react-native';
import {listeningFilterLabel,type ListeningFilter} from '../../services/library/playlistView';
import type {Track} from '../../types/music';
import {T,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

const choices:ListeningFilter[]=['local','liked','fresh'];

export function ListeningFilters({queryRows,active,omit,match,change,vi,done,count}:{
  queryRows:Track[];active:ListeningFilter[];omit?:ListeningFilter;
  match:(song:Track,key:ListeningFilter)=>boolean;change:(keys:ListeningFilter[])=>void;
  vi:boolean;done:()=>void;count:number;
}){
  return <View style={s.wrap}>
    {choices.filter(key=>key!==omit).map(key=>{
      const checked=active.includes(key);
      const union=checked?active:[...active,key];
      // Count additional matches against the current intersection, not a
      // misleading total next to each checked option.
      const n=checked?undefined:queryRows.filter(song=>union.every(k=>match(song,k))).length;
      const label=listeningFilterLabel(key,vi);
      return <Tap key={key} testID={'listen-'+key} accessibilityRole="checkbox" accessibilityLabel={label}
        aria-checked={checked} accessibilityState={{checked}} accessibilityValue={n===undefined?undefined:{text:String(n)}}
        style={s.filter} onPress={()=>change(checked?active.filter(k=>k!==key):union)}>
        <Ionicons name={key==='local'?'arrow-down-circle-outline':key==='liked'?'heart-outline':'time-outline'}
          color={T.text2} size={21}/>
        <View style={{flex:1}}>
          <Text style={s.label}>{label}</Text>
          {key==='fresh'&&<Text style={s.hint}>{vi?'Theo lịch sử đã lưu, không tính nghe thử.':'Based on saved history, excluding previews.'}</Text>}
        </View>
        {n!==undefined&&<Text style={s.value}>{n}</Text>}
        <Ionicons name={checked?'checkbox':'square-outline'} size={21} color={checked?T.gold:T.text3}/>
      </Tap>;
    })}
    <View style={s.actions}>
      {!!active.length&&<Tap accessibilityRole="button" onPress={()=>change([])} style={s.button}>
        <Text style={s.label}>{vi?'Bỏ lọc':'Clear filters'}</Text>
      </Tap>}
      <Tap accessibilityLiveRegion="polite" testID="show-filtered" accessibilityRole="button" onPress={done} style={[s.button,s.show]}>
        <Text style={[s.label,{fontWeight:'700'}]}>{vi?'Xem '+count+' bài':'Show '+count+' tracks'}</Text>
      </Tap>
    </View>
    <Text style={s.legend}>{vi?'Sắp xếp':'Sort by'}</Text>
  </View>;
}

const s=themedSheet(()=>({
  wrap:{paddingHorizontal:20,paddingTop:6},
  filter:{gap:14,minHeight:56,paddingVertical:11,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:T.fg(.07)},
  label:{color:T.text,fontSize:16,fontWeight:'500',flexShrink:1},
  hint:{fontSize:13,color:T.text2,lineHeight:18,marginTop:4},
  value:{fontSize:15,color:T.text2,fontVariant:['tabular-nums']},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:9,marginTop:17,marginBottom:22},
  button:{minHeight:46,paddingHorizontal:15,paddingVertical:9,maxWidth:'100%',alignItems:'center',justifyContent:'center'},
  show:{flexGrow:1,borderRadius:26,backgroundColor:T.fg(.10)},
  legend:{fontSize:19,fontWeight:'700',color:T.text},
}));
