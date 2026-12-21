import React from 'react';
import {Text,View} from 'react-native';
import type {downloadStorageMix} from '../../services/download/downloadLibrary';
import {formatBytes} from '../../services/storage/storageUsage';
import {T as UI,themedSheet} from '../../theme/ui';

const groups=[
  ['lossless','Nhạc lossless','Lossless audio','#3ca38e'],
  ['compressed','Nén có hao hụt','Lossy audio','#6882cb'],
  ['unlabelled','Chưa rõ định dạng','Unknown format','#899099'],
  ['cover','Ảnh bìa','Artwork','#b28c55'],
] as const;
export function DownloadStorageMix({mix,vi}:{mix:ReturnType<typeof downloadStorageMix>;vi:boolean}){
  const rows=groups.filter(([id])=>mix[id]>0);
  if(!rows.length)return null;
  return <View testID="download-storage-mix" style={s.block}>
    <Text accessibilityRole="header" style={s.title}>{vi?'Dung lượng theo loại':'Storage by type'}</Text>
    <View accessible={false} aria-hidden style={s.bar}>
      {rows.map(([id,,,color])=><View key={id} style={{flexGrow:mix[id],flexBasis:0,backgroundColor:color}}/>)}
    </View>
    {rows.map(([id,vn,en,color])=><View key={id} testID={'download-storage-'+id} style={s.row}>
      <View accessible={false} aria-hidden style={[s.dot,{backgroundColor:color}]}/>
      <Text style={s.label}>{vi?vn:en}</Text>
      <Text style={s.value}>{formatBytes(mix[id],vi)}</Text>
    </View>)}
    <Text style={s.hint}>{vi?'Theo nhãn đã lưu khi tải. Không tính lời hoặc video.':
      'Based on saved download labels. Lyrics and videos are not included.'}</Text>
  </View>;
}
const s=themedSheet(()=>({
  block:{marginHorizontal:16,marginTop:2,marginBottom:9,padding:12,
    borderRadius:15,backgroundColor:UI.fg(.045)},
  title:{color:UI.text,fontSize:14,fontWeight:'700'},
  bar:{height:5,marginTop:8,marginBottom:6,borderRadius:5,overflow:'hidden',flexDirection:'row'},
  row:{flexDirection:'row',gap:8,alignItems:'center',minHeight:23},
  dot:{width:7,height:7,borderRadius:4},
  label:{color:UI.text2,fontSize:12,flex:1,minWidth:0},
  value:{color:UI.text,fontSize:12,fontWeight:'600',fontVariant:['tabular-nums'],maxWidth:'48%'},
  hint:{color:UI.text2,fontSize:11,marginTop:6},
}));
