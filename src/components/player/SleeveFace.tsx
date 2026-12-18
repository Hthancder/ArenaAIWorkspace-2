import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import React from 'react';
import {StyleSheet,View} from 'react-native';
import {SoundPrint} from '../art/SoundPrint';

type Face={side:number;id:string}&({waiting:true;seed?:never}|{waiting?:false;seed:string});

// A quiet loading face prevents a flash of the generated illustration
// before the real image loads. Only a missing or failed image gets a print.
export function SleeveFace({side,waiting,id,seed}:Face){
  const disc=Math.round(side*.36);
  return <View testID={id} pointerEvents="none" accessible={false}
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.matte}>
    {waiting ? <>
      <LinearGradient colors={['#26232d','#17151d','#15131a']} locations={[0,.58,1]}
        start={{x:0,y:0}} end={{x:1,y:1}} style={StyleSheet.absoluteFill}/>
      <View style={[styles.matteDisc,{width:disc,height:disc}]}>
        <Ionicons name="musical-note-outline" color="#d8cbd480" size={Math.round(Math.min(28,side*.11))}/>
      </View>
    </> : <SoundPrint seed={seed}/>}
  </View>;
}

const styles=StyleSheet.create({
  matte: { ...StyleSheet.absoluteFillObject, alignItems:'center', justifyContent:'center' },
  matteDisc: { borderRadius: 9999, borderColor:'#e5cce42d', borderWidth: StyleSheet.hairlineWidth,
    backgroundColor:'#cbb1ce07', alignItems:'center', justifyContent:'center' },
});
