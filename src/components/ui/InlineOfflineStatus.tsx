import React from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';

/** In its own slot. Never participates in hit testing or presents a fake button. */
export function InlineOfflineStatus({vi,testID,compact=false}:{vi:boolean;testID:string;compact?:boolean}) {
  return <View testID={testID} pointerEvents="none" accessible style={styles.mark}
    accessibilityLabel={vi?'Ngoại tuyến. Nhạc đã tải vẫn phát.':'Offline. Downloads still play.'}
    accessibilityLiveRegion="polite">
    <Ionicons name="cloud-offline-outline" size={17} color={UI.text2} accessible={false}/>
    {!compact&&<Text aria-hidden style={styles.caption}>{vi?'Ngoại tuyến':'Offline'}</Text>}
  </View>;
}
const styles=themedSheet(()=>({
  mark:{flexDirection:'row',alignItems:'center',justifyContent:'center',
    flexShrink:0,minHeight:26,paddingHorizontal:4,gap:5},
  caption:{fontSize:12,fontWeight:'600',color:UI.text2},
}));
