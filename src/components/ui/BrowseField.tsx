import React from 'react';
import {Ionicons} from '@expo/vector-icons';
import {StyleSheet,View,type StyleProp,type ViewStyle} from 'react-native';
import {T as UI} from '../../theme/ui';
import {folio} from '../../theme/listeningFolio';

/**
 * The lens is decoration over the input, not a second button or a dead zone.
 * Callers still own query, scope, clear and keyboard/IME behaviour.
 */
export function BrowseField({children,focused,accent,trigger=false,style}:{
  children:React.ReactNode;
  focused:boolean;
  accent:string;
  trigger?:boolean;
  style?:StyleProp<ViewStyle>;
}) {
  return <View style={[folio.searchField,style,trigger&&folio.searchPlain,focused&&!trigger&&{borderColor:accent}]}>
    {children}
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
      style={styles.lens}>
      <Ionicons name="search" size={trigger?20:18} color={UI.text2}/>
    </View>
  </View>;
}
const styles=StyleSheet.create({
  lens:{position:'absolute',left:0,top:0,bottom:0,width:40,alignItems:'center',justifyContent:'center'},
});
