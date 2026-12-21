// Browsing controls for the Library: report the two current choices here,
// change them in the same clear sections rather than dimmed icon toggles.
import {Ionicons} from '@expo/vector-icons';
import React from 'react';
import {StyleSheet,Text,View,type StyleProp,type ViewStyle} from 'react-native';
import {useUi} from '../../theme/ui';
import {Tap} from '../ui/Tap';

type Props={
  label:string; primary:string; detail:string; compactCaption?:string;
  icon:keyof typeof Ionicons.glyphMap; testID:string; expanded:boolean;
  onPress:()=>void; style?:StyleProp<ViewStyle>;
};
export const LibraryViewButton=React.forwardRef<View,Props>(
  ({label,primary,detail,compactCaption,icon,testID,expanded,onPress,style},ref)=>{
    const c=useUi();
    return <Tap ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={label}
      accessibilityValue={{text:primary+' · '+detail}} accessibilityState={{expanded}}
      feedback="opacity" onPress={onPress} style={[s.target,{backgroundColor:c.field},style]}>
      <Ionicons name={icon} size={16} color={c.icon}/>
      <View style={s.copy}>
        <Text style={[s.main,{color:c.text}]} numberOfLines={2}>{compactCaption??primary}</Text>
        {compactCaption===undefined&&<Text style={[s.sub,{color:c.text2}]} numberOfLines={2}>{detail}</Text>}
      </View>
      <Ionicons name="chevron-down" size={12} color={c.text2}/>
    </Tap>;
  });
const s=StyleSheet.create({
  target:{minHeight:44,minWidth:44,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:10,
    paddingVertical:4,borderRadius:12},
  copy:{flexGrow:1,flexShrink:1,minWidth:0},
  main:{fontSize:13,fontWeight:'700',flexShrink:1},
  sub:{fontSize:11,fontWeight:'600',flexShrink:1},
});
