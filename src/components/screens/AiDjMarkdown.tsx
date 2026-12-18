import React from 'react';
import { Animated, Easing, Linking, Platform, Text, View, useWindowDimensions } from 'react-native';
import { chatBlocks, chatInline, type ChatBlock } from '../../services/ai-dj/chatMarkdown';
import { T, themedSheet, useUi, type UiColors } from '../../theme/ui';
import { animateRoomElement, djRoomEase, djRoomTiming } from './djRoomMotion';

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

function inline(text:string, live:boolean, sourcesOnly:boolean, visualOnly:boolean){
  // A model-generated URL is never evidence on a web answer. Only the
  // dedicated, verified source entries can have an action on those turns.
  return chatInline(text,live).map((p,j)=>p.kind==='link'&&!sourcesOnly&&!visualOnly?
    <Text key={j} accessibilityRole="link" style={styles.link}
      {...(Platform.OS==='web'?{href:p.href,hrefAttrs:{target:'_blank',rel:'noopener noreferrer'}}:
        {onPress:()=>{void Linking.openURL(p.href!).catch(()=>undefined);}})}>{p.text}</Text>:
    <Text key={j} testID={p.kind==='text'?undefined:'dj-md-'+p.kind}
      style={p.kind==='bold'?styles.strong:p.kind==='italic'?styles.em:p.kind==='code'?styles.code:undefined}>
      {sourcesOnly&&p.kind!=='code'?p.text.replace(/\[w([1-4])\]/g,'[$1]'):p.text}
    </Text>);
}

type Display={live:boolean;sourcesOnly:boolean;visualOnly:boolean};
function Comparison({table,live,sourcesOnly,visualOnly}:Display&{table:Extract<ChatBlock,{kind:'table'}>}){
  const {width,fontScale}=useWindowDimensions();
  // Allow space for the margins and reply menu from the beginning. The
  // saved transcript mustn't turn a column into a one-letter-wide strip.
  const stacked=(Math.min(width,760)-84)/fontScale<table.align.length*90;
  const header=table.rows[0];
  return <View testID="dj-md-table">
    {table.rows.map((row,y)=>{
      const content=(value:string,x:number)=>inline(value,live&&y===table.rows.length-1&&x===row.length-1,sourcesOnly,visualOnly);
      if(stacked)return y===0?null:<View key={y} style={[styles.record,y>1&&styles.line]}>
        {row.map((value,x)=><View key={x} style={styles.pair}>
          <Text selectable style={[styles.label,styles.column]}>{inline(header[x],false,sourcesOnly,visualOnly)}</Text>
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

// First arrival only; keep the same DOM/React identity across deltas,
// tab visibility and Reduce Motion changes so a live link keeps its focus.
function Arrival({children,animate}:React.PropsWithChildren<{animate:boolean}>){
  const ref=React.useRef<View>(null);
  const [progress]=React.useState(()=>new Animated.Value(1));
  const first=React.useRef(true);
  React.useLayoutEffect(()=>{
    const enter=first.current;first.current=false;
    if(!animate||!enter){progress.setValue(1);return;}
    if(Platform.OS==='web'){
      const e=ref.current as unknown as HTMLElement|null;
      const clip=animateRoomElement(e,[{opacity:.78,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0px)'}],
        {duration:djRoomTiming.arrival,easing:djRoomEase});
      return ()=>clip?.cancel();
    }
    progress.setValue(0);
    const entrance=Animated.timing(progress,{toValue:1,duration:djRoomTiming.arrival,easing:Easing.out(Easing.cubic),
      useNativeDriver:true,isInteraction:false});
    entrance.start();
    return ()=>entrance.stop();
  },[progress,animate]);
  if(Platform.OS==='web')return <View ref={ref}>{children}</View>;
  return <Animated.View style={{opacity:progress.interpolate({inputRange:[0,1],outputRange:[.78,1]}),
    transform:[{translateY:progress.interpolate({inputRange:[0,1],outputRange:[3,0]})}]}}>{children}</Animated.View>;
}

function blockView(b:ChatBlock,index:number,live:boolean,sourcesOnly:boolean,visualOnly:boolean){
  if(b.kind==='table')return <Comparison table={b} live={live} sourcesOnly={sourcesOnly} visualOnly={visualOnly}/>;
  if(b.kind==='rule')return <View style={styles.rule}/>;
  if(b.kind==='code')return <Text selectable style={[styles.code,styles.pre]} testID="dj-md-fence">{b.text}</Text>;
  const heading=b.kind==='heading';
  return <View style={b.kind==='item'?styles.row:b.kind==='quote'?styles.quote:heading&&index>0?styles.section:undefined}>
    {b.marker?<Text numberOfLines={1} style={styles.marker}>{b.marker}</Text>:null}
    <Text selectable accessibilityRole={heading?'header':undefined} style={[styles.body,styles.grow,
      heading&&((b.depth??1)>2?styles.subtitle:styles.heading),b.kind==='quote'&&styles.aside]}>
      {inline(b.text,live,sourcesOnly,visualOnly)}
    </Text>
  </View>;
}
type BlockProps={block:ChatBlock;index:number;live:boolean;animate:boolean;arrival:boolean;sourcesOnly:boolean;visualOnly:boolean;palette:UiColors};
function sameContent(a:ChatBlock,b:ChatBlock){
  if(a.kind!==b.kind||a.text!==b.text)return false;
  // Table geometry and alignment are derived deterministically from text.
  if(a.kind==='table'||b.kind==='table')return true;
  return a.depth===b.depth&&a.marker===b.marker;
}
const MarkdownBlock=React.memo(function MarkdownBlock({block,index,live,sourcesOnly,visualOnly,arrival,animate}:BlockProps){
  const view=blockView(block,index,live,sourcesOnly,visualOnly);
  return arrival?<Arrival animate={animate}>{view}</Arrival>:view;
},(a,b)=>a.index===b.index&&a.live===b.live&&a.sourcesOnly===b.sourcesOnly&&a.arrival===b.arrival&&
  a.animate===b.animate&&a.visualOnly===b.visualOnly&&a.palette===b.palette&&sameContent(a.block,b.block));

export const AiDjMarkdown=React.memo(function AiDjMarkdown({text,streaming=false,animate=false,sourcesOnly=false,visualOnly=false}:{
  text:string;streaming?:boolean;animate?:boolean;sourcesOnly?:boolean;visualOnly?:boolean;
}){
  const palette=useUi();
  const blocks=React.useMemo(()=>chatBlocks(text),[text]);
  return <View style={styles.stack} testID={streaming?'dj-stream-markdown':'dj-saved-markdown'}>
    {blocks.map((block,i)=><MarkdownBlock key={i} block={block} index={i} live={streaming&&i===blocks.length-1}
      arrival={streaming&&i<32} animate={streaming&&animate&&i<32} sourcesOnly={sourcesOnly} visualOnly={visualOnly} palette={palette}/>)}
  </View>;
});
