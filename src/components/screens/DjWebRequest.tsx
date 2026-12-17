import React from 'react';
import { Text, View } from 'react-native';
import { currentDjWebRequest, subscribeDjWebRequest } from '../../services/ai-dj/djWebSession';
import { T as UI } from '../../theme/ui';
import { Tap } from '../ui/Tap';

export function DjWebRequest({vi}:{vi:boolean}){
  const ask=React.useSyncExternalStore(subscribeDjWebRequest,currentDjWebRequest,currentDjWebRequest);
  if(!ask)return null;
  return <View testID="dj-web-request" style={{paddingVertical:6,gap:6}}>
    <Text accessibilityLiveRegion="polite" style={{color:UI.text,fontWeight:'600',fontSize:15}}>
      {vi?'Gửi cụm này đến Tavily?':'Send this phrase to Tavily?'}
    </Text>
    <Text selectable style={{color:UI.text,fontSize:16}}>“{ask.query}”</Text>
    <Text style={{color:UI.text2,fontSize:13}}>
      {ask.read?(vi?'DJ có thể đọc thêm một trang trong kết quả. ':'DJ may also read one returned page. '):''}
      {vi?'Trích đoạn được gửi cho AI bạn đã chọn.':'Excerpts go to your selected AI.'}
    </Text>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:24}}>
      <Tap testID="dj-web-allow" accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}} onPress={()=>ask.decide(true)}>
        <Text style={{fontSize:15,color:UI.gold,fontWeight:'700'}}>{vi?'Tra cứu lần này':'Search this time'}</Text>
      </Tap>
      <Tap testID="dj-web-deny" accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}} onPress={()=>ask.decide(false)}>
        <Text style={{fontSize:15,color:UI.text2}}>{vi?'Bỏ qua':'Skip'}</Text>
      </Tap>
    </View>
  </View>;
}
