import React,{useState} from 'react';
import {Linking,Platform,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {djWebHref,type DjWebSource} from '../../services/ai-dj/djWebSources';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

// The same [w1] may appear in the answer, a search and a read. Nothing here
// parses prose or follows URLs in a snippet. Re-check the exact host handle on
// the user gesture, even if the source disappeared between render and press.
function Source({source,vi}:{source:DjWebSource;vi:boolean}){
  const [expanded,setExpanded]=useState(false);
  const [error,setError]=useState(false);
  const {id,title,domain,excerpt}=source;
  const label=vi?'Mở '+domain:'Open '+domain;
  function visit(){
    const href=djWebHref(source);
    if(!href||!href.startsWith('https://')){setError(true);return;}
    setError(false);
    try {
      if(Platform.OS==='web')window.open(href,'_blank','noopener,noreferrer');
      else void Linking.openURL(href).catch(()=>setError(true));
    }catch{setError(true);}
  }
  const names=<View style={s.copy}>
    <Text numberOfLines={expanded?undefined:2} style={s.title}>{title}</Text>
    <Text style={s.domain}>{'['+id.slice(1)+']  '+domain}</Text>
  </View>;
  return <View testID={'dj-web-source-'+id} style={s.source}>
    <View style={s.head}>
      {!!excerpt?<Tap accessibilityRole="button" accessibilityState={{expanded}} aria-expanded={expanded}
        accessibilityLabel={(vi?'Trích đoạn ':'Excerpt ')+id.slice(1)+', '+title+', '+domain}
        onPress={()=>setExpanded(v=>!v)} style={s.inspect} feedback="opacity">
        {names}<Ionicons name={expanded?'chevron-up':'chevron-down'} size={14} color={UI.text2}/>
      </Tap>:names}
      {/* No raw href in the DOM. RN Web assumes that a link is a native
          anchor, so a Pressable command needs a button role for Enter. */}
      <Tap accessibilityRole={Platform.OS==='web'?'button':'link'} accessibilityLabel={label} accessibilityHint={vi?'Mở trong trình duyệt':'Open in browser'}
        style={s.open} testID={'dj-web-open-'+id} onPress={visit}>
        <Ionicons name="open-outline" size={17} color={UI.gold}/>
      </Tap>
    </View>
    {error&&<Text accessibilityLiveRegion="polite" style={s.error}>{vi?'Không mở được liên kết này.':'Could not open this link.'}</Text>}
    {!!excerpt&&expanded&&<Text selectable style={s.quote} testID={'dj-web-snippet-'+id}>{excerpt}</Text>}
  </View>;
}
export function DjToolSources({sources,vi,read}:{sources:readonly DjWebSource[];vi:boolean;read:boolean}){
  const [expanded,setExpanded]=useState(false);
  // The full page read has its own place in the timeline, but the matching
  // search row already owns the source title and the one outbound action.
  if(read&&sources.length){
    const {id,excerpt}=sources[0];
    return <View style={s.list}>
      <Text selectable style={s.quote} testID={'dj-web-excerpt-'+id}>{!expanded&&excerpt.length>220
        ?Array.from(excerpt).slice(0,200).join('').trimEnd()+'…':excerpt}</Text>
      {excerpt.length>220&&<Tap accessibilityRole="button" accessibilityState={{expanded}} aria-expanded={expanded}
        onPress={()=>setExpanded(v=>!v)} style={s.expand} feedback="opacity">
        <Text style={s.action}>{expanded?(vi?'Thu gọn':'Show less'):(vi?'Xem cả trích đoạn':'Read full excerpt')}</Text>
        <Ionicons name={expanded?'chevron-up':'chevron-down'} size={14} color={UI.gold}/>
      </Tap>}
    </View>;
  }
  return <View style={s.list}>
    {sources.map(source=><Source key={source.id} source={source} vi={vi}/>)}
  </View>;
}
const s=themedSheet(()=>({
  list:{alignSelf:'stretch',paddingBottom:6,gap:6},
  source:{gap:5,paddingVertical:7,borderTopColor:UI.fg(.1),borderTopWidth:1},
  head:{flexDirection:'row',alignItems:'center'},
  inspect:{flex:1,minWidth:0,minHeight:44,flexDirection:'row',alignItems:'center',gap:6},
  copy:{flex:1,minWidth:0,gap:3},
  title:{fontWeight:'600',color:UI.text,fontSize:14.5,lineHeight:20},
  domain:{color:UI.text2,fontSize:13,lineHeight:18},
  open:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  expand:{minHeight:44,flexDirection:'row',gap:6,alignItems:'center'},
  action:{color:UI.gold,fontWeight:'600',fontSize:14,flexShrink:1},
  quote:{fontSize:14,lineHeight:21,color:UI.text2,borderLeftWidth:2,borderLeftColor:UI.fg(.25),paddingLeft:10},
  error:{fontSize:13,lineHeight:19,color:UI.danger},
}));
