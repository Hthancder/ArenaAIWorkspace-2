import React from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { chatBlocks, chatInline } from '../../services/ai-dj/chatMarkdown';
import { T, themedSheet } from '../../theme/ui';

const mono = Platform.OS==='ios'?'Menlo':'monospace';
const styles=themedSheet(()=>({
  body:{color:T.text,fontSize:13.5,lineHeight:20},
  stack:{gap:7, minWidth:0, maxWidth:'100%'},
  row:{flexDirection:'row',gap:6,alignItems:'flex-start'},
  grow:{flexShrink:1}, heading:{fontWeight:'700',fontSize:16,lineHeight:22},
  quote:{borderLeftWidth:2,borderColor:T.gold,paddingLeft:9},
  code:{fontFamily:mono,color:T.text,backgroundColor:T.bg2,fontSize:12.5},
  pre:{padding:9,borderRadius:6,lineHeight:18},link:{color:T.gold,textDecorationLine:'underline'},
  strong:{fontWeight:'700'},em:{fontStyle:'italic'}
}));
export const AiDjMarkdown=React.memo(function AiDjMarkdown({text,streaming=false}:{text:string;streaming?:boolean}){
  const blocks=React.useMemo(()=>chatBlocks(text),[text]);
  return <View style={styles.stack} testID={streaming?'dj-stream-markdown':'dj-saved-markdown'}>
    {blocks.map((block,i)=>{
      if(block.kind==='code')return <Text key={i} selectable style={[styles.code,styles.pre]} testID="dj-md-fence">{block.text}</Text>;
      const content=chatInline(block.text,streaming && i===blocks.length-1).map((p,j)=>p.kind==='link'?
        <Text key={j} accessibilityRole="link" style={styles.link} onPress={()=>{void Linking.openURL(p.href!).catch(()=>undefined);}}>{p.text}</Text>:
        <Text key={j} testID={p.kind==='text'?undefined:'dj-md-'+p.kind} style={p.kind==='bold'?styles.strong:p.kind==='italic'?styles.em:p.kind==='code'?styles.code:undefined}>{p.text}</Text>);
      return <View key={i} style={block.kind==='item'?styles.row:block.kind==='quote'?styles.quote:undefined}>
        {block.marker?<Text style={styles.body}>{block.marker}</Text>:null}
        <Text selectable accessibilityRole={block.kind==='heading'?'header':undefined} style={[styles.body,styles.grow,block.kind==='heading'&&styles.heading]}>{content}</Text>
      </View>;
    })}
  </View>;
});
