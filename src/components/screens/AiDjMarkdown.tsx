import React from 'react';
import { Animated, Easing, Linking, Platform, Text, View, useWindowDimensions } from 'react-native';
import { chatBlocks, chatInline, type ChatBlock } from '../../services/ai-dj/chatMarkdown';
import { T, themedSheet, useUi } from '../../theme/ui';

const styles=themedSheet(()=>({
  body:{color:T.text,fontSize:16,lineHeight:24},
  stack:{gap:10,minWidth:0,maxWidth:'100%'},
  row:{flexDirection:'row',gap:7,alignItems:'flex-start'},
  grow:{flexShrink:1,minWidth:0},
  heading:{fontWeight:'700',fontSize:21,lineHeight:28,letterSpacing:-.4},
  subtitle:{fontWeight:'600',fontSize:17,lineHeight:23,letterSpacing:-.18},
  section:{marginTop:5},
  marker:{flexShrink:0,minWidth:18,fontSize:15,lineHeight:24,fontWeight:'600',color:T.gold,fontVariant:['tabular-nums']},
  quote:{borderLeftWidth:2,borderColor:T.gold,paddingLeft:12,paddingVertical:1},
  aside:{fontStyle:'italic',fontSize:15,lineHeight:23},
  rule:{height:1,backgroundColor:T.fg(.14),marginVertical:3},
  code:{fontFamily:Platform.OS==='ios'?'Menlo':'monospace',color:T.text,backgroundColor:T.bg2,fontSize:13},
  pre:{padding:9,borderRadius:6,lineHeight:20},link:{color:T.gold,textDecorationLine:'underline'},
  strong:{fontWeight:'700'},em:{fontStyle:'italic'},
  tableRow:{flexDirection:'row',gap:7,paddingVertical:7,alignItems:'baseline'},
  line:{borderTopWidth:1,borderColor:T.fg(.14)},
  column:{flex:1,minWidth:0},
  cell:{fontSize:15,lineHeight:21,color:T.text,fontVariant:['tabular-nums']},
  label:{fontSize:13,lineHeight:19,color:T.gold,fontWeight:'600'},
  record:{gap:4,paddingVertical:9},
  pair:{flexDirection:'row',gap:9,alignItems:'baseline'},
}));

function inline(text:string, live:boolean, sourcesOnly:boolean){
  // A model-generated URL is never evidence on a web answer. Only the
  // dedicated, verified source entries can have an action on those turns.
  return chatInline(text,live).map((p,j)=>p.kind==='link'&&!sourcesOnly?
    <Text key={j} accessibilityRole="link" style={styles.link}
      {...(Platform.OS==='web'?{href:p.href,hrefAttrs:{target:'_blank',rel:'noopener noreferrer'}}:
        {onPress:()=>{void Linking.openURL(p.href!).catch(()=>undefined);}})}>{p.text}</Text>:
    <Text key={j} testID={p.kind==='text'?undefined:'dj-md-'+p.kind}
      style={p.kind==='bold'?styles.strong:p.kind==='italic'?styles.em:p.kind==='code'?styles.code:undefined}>
      {sourcesOnly&&p.kind!=='code'?p.text.replace(/\[w([1-4])\]/g,'[$1]'):p.text}
    </Text>);
}

type Display={live:boolean;sourcesOnly:boolean};
function Comparison({table,live,sourcesOnly}:Display&{table:Extract<ChatBlock,{kind:'table'}>}){
  const {width,fontScale}=useWindowDimensions();
  // Allow space for the margins and reply menu from the beginning. The
  // saved transcript mustn't turn a column into a one-letter-wide strip.
  const stacked=(Math.min(width,760)-84)/fontScale<table.align.length*90;
  const header=table.rows[0];
  return <View testID="dj-md-table">
    {table.rows.map((row,y)=>{
      const content=(value:string,x:number)=>inline(value,live&&y===table.rows.length-1&&x===row.length-1,sourcesOnly);
      if(stacked)return y===0?null:<View key={y} style={[styles.record,y>1&&styles.line]}>
        {row.map((value,x)=><View key={x} style={styles.pair}>
          <Text selectable style={[styles.label,styles.column]}>{inline(header[x],false,sourcesOnly)}</Text>
          <Text selectable style={[styles.cell,{flex:1.65,minWidth:0}]}>{content(value,x)}</Text>
        </View>)}
      </View>;
      return <View key={y} style={[styles.tableRow,y>0&&styles.line]}>
        {row.map((value,x)=><Text key={x} selectable accessibilityRole={y===0?'header':undefined}
          style={[styles.column,y===0?styles.label:styles.cell,{textAlign:table.align[x]}]}>{content(value,x)}</Text>)}
      </View>;
    })}
  </View>;
}

// Fade up once on arrival, never on every delta. No per-letter timers or
// animation of old history. Motion is gated by the existing Miu stage.
function Arrival({children}:React.PropsWithChildren){
  const [progress]=React.useState(()=>new Animated.Value(0));
  React.useEffect(()=>{
    const entrance=Animated.timing(progress,{toValue:1,duration:170,easing:Easing.out(Easing.quad),
      useNativeDriver:Platform.OS!=='web',isInteraction:false});
    entrance.start();
    return ()=>entrance.stop();
  },[progress]);
  return <Animated.View style={{opacity:progress.interpolate({inputRange:[0,1],outputRange:[.76,1]}),
    transform:[{translateY:progress.interpolate({inputRange:[0,1],outputRange:[3,0]})}]}}>{children}</Animated.View>;
}

function blockView(b:ChatBlock,index:number,live:boolean,sourcesOnly:boolean){
  if(b.kind==='table')return <Comparison table={b} live={live} sourcesOnly={sourcesOnly}/>;
  if(b.kind==='rule')return <View style={styles.rule}/>;
  if(b.kind==='code')return <Text selectable style={[styles.code,styles.pre]} testID="dj-md-fence">{b.text}</Text>;
  const heading=b.kind==='heading';
  return <View style={b.kind==='item'?styles.row:b.kind==='quote'?styles.quote:heading&&index>0?styles.section:undefined}>
    {b.marker?<Text numberOfLines={1} style={styles.marker}>{b.marker}</Text>:null}
    <Text selectable accessibilityRole={heading?'header':undefined} style={[styles.body,styles.grow,
      heading&&((b.depth??1)>2?styles.subtitle:styles.heading),b.kind==='quote'&&styles.aside]}>
      {inline(b.text,live,sourcesOnly)}
    </Text>
  </View>;
}
export const AiDjMarkdown=React.memo(function AiDjMarkdown({text,streaming=false,animate=false,sourcesOnly=false}:{
  text:string;streaming?:boolean;animate?:boolean;sourcesOnly?:boolean;
}){
  useUi();
  const blocks=React.useMemo(()=>chatBlocks(text),[text]);
  return <View style={styles.stack} testID={streaming?'dj-stream-markdown':'dj-saved-markdown'}>
    {blocks.map((block,i)=>{
      const view=blockView(block,i,streaming&&i===blocks.length-1,sourcesOnly);
      return animate&&streaming&&i<32?<Arrival key={i}>{view}</Arrival>:<React.Fragment key={i}>{view}</React.Fragment>;
    })}
  </View>;
});
