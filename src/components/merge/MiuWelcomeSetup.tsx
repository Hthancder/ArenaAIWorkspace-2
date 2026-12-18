import React,{useEffect,useRef,useState} from 'react';
import {ScrollView,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {appDurable} from '../../services/storage/store';
import {useAiOnline,onAiOffline} from '../../services/net/aiAvailability';
import {useAiMasterSwitch} from '../../services/ai-dj/entryVisibility';
import {AI_SETTINGS_STORAGE_KEY} from '../../services/ai/settings/settingsRepository';
import {AiPrivacySettings} from '../settings/AiPrivacySettings';
import {SheetModal} from '../ui/SheetModal';
import {Tap} from '../ui/Tap';

const initialRoute={door:null,seq:0};
// Detailed setup only. Preserve the five existing pages and quick exit. A
// fresh install can open the same AI switch as Settings; an explicit Off
// or a connection loss removes the invitation, not the music setup.
export function MiuWelcomeSetup({vi,disabled}:{vi:boolean;disabled:boolean}){
  const master=useAiMasterSwitch(),online=useAiOnline();
  const [open,show]=useState(false),[fresh,allow]=useState(false);
  const scroll=useRef<ScrollView>(null);
  useEffect(()=>{
    let current=true;allow(false);
    if(!master&&online)void appDurable.read(AI_SETTINGS_STORAGE_KEY,{fallback:null,primaryOnly:true}).then(
      row=>{if(current)allow(row.source==='empty');},()=>{});
    const stop=onAiOffline(()=>show(false));
    return ()=>{current=false;stop();};
  },[master,online]);
  if(!online||(!master&&!fresh&&!open))return null;
  const label=vi?'Thiết lập AI và quyền riêng tư':'Set up AI and privacy';
  return <>
    <Tap testID="miu-welcome-setup" accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      style={{flexDirection:'row',gap:12,alignItems:'center',minHeight:54,paddingVertical:8}}
      onPress={()=>show(true)}>
      <View style={{width:36,alignItems:'center'}}><Ionicons name="headset-outline" size={22} color="#FFD378"/></View>
      <View style={{flex:1,gap:3}}>
        <Text style={{color:'#FFF',fontSize:16,fontWeight:'600'}}>{label}</Text>
        <Text style={{color:'#CDC9D3',fontSize:14}}>{vi?'Tuỳ chọn. Có thể làm sau trong Cài đặt.':'Optional. You can do this later in Settings.'}</Text>
      </View>
      <Ionicons name="chevron-forward" color="#CDC9D3" size={17}/>
    </Tap>
    {open&&<SheetModal visible title={vi?'Cài đặt AI':'AI settings'} closeLabel={vi?'Về thiết lập':'Back to setup'} onClose={()=>show(false)}>
      <AiPrivacySettings routeRequest={initialRoute} scrollRef={scroll}/>
    </SheetModal>}
  </>;
}
