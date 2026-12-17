import React from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

/** Same two destinations from Settings, Chat and Home; no new app tab. */
export function ScheduleTabs({vi,runs=false,switchTab,busy,activeRef,switchRef}:{
  vi:boolean;runs?:boolean;switchTab:()=>void;busy?:boolean;
  activeRef?:React.Ref<View>;switchRef?:React.Ref<View>;
}){
  const t=(a:string,b:string)=>vi?a:b;
  return <View style={S.rail}>
    {[false,true].map(isRuns=>{
      const selected=runs===isRuns;
      const title=isRuns?t('Lần chạy','Runs'):t('Lịch','Schedules');
      return <Tap ref={selected?activeRef:switchRef} key={title} feedback="opacity" accessibilityRole="button" testID={isRuns?'dj-tab-runs':'dj-tab-rules'}
        accessibilityState={{selected,disabled:busy}} disabled={busy} aria-pressed={selected}
        accessibilityLabel={selected?title:isRuns?t('Tra kết quả lịch','Find schedule results'):t('Về Lịch DJ','Back to DJ schedules')}
        onPress={selected?undefined:switchTab} style={[S.tab,selected&&S.current]}>
        <Ionicons name={isRuns?'time-outline':'calendar-outline'} color={selected?UI.gold:UI.text2} size={17}/>
        <Text style={[S.title,selected&&S.active]}>{title}</Text>
      </Tap>;
    })}
  </View>;
}

const S=themedSheet(()=>({
  rail:{flexDirection:'row',borderBottomWidth:1,borderBottomColor:UI.fg(.12)},
  tab:{flex:1,minWidth:0,minHeight:46,paddingVertical:8,alignItems:'center',justifyContent:'center',
    flexDirection:'row',gap:7,borderBottomWidth:2,borderBottomColor:'transparent'},
  current:{borderBottomColor:UI.gold},
  title:{flexShrink:1,minWidth:0,color:UI.text2,fontSize:14,fontWeight:'600'},
  active:{color:UI.gold,fontWeight:'700'},
}));
