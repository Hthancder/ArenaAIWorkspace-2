import React,{useEffect,useRef} from 'react';
import {Animated,Easing,Text,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {DISPLAY_SERIF} from '../../constants/theme';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {ListeningStage} from './DjRoomPrint';

interface WelcomeProps {
  vi:boolean;
  voice?:'short'|'story'|'custom';
  compact:boolean;
  animate:boolean;
  companion?:React.ReactNode;
  starters:readonly string[];
  queueTiming:boolean;
  onStarter:(text:string,local:boolean)=>void;
}

/** A local listening-room cover, then real entry points. No new reads, timers
 * or provider work can be triggered by merely showing or moving through it. */
export function DjChatWelcome({vi,voice,compact,animate,companion,starters,queueTiming,onStarter}:WelcomeProps){
  const {width,height,fontScale}=useWindowDimensions();
  const cover=!compact&&height>=540&&fontScale<1.7;
  const sideBySide=cover&&width/fontScale>=700;
  const title=voice==='short'?(vi?'Chọn một bài nhé?':'Shall we pick a song?'):
    voice==='story'?(vi?'Hôm nay mình nghe gì cùng nhau?':'What shall we explore together?'):
    voice==='custom'?(vi?'Mình bắt đầu từ đâu nhỉ?':'Where shall we begin?'):
    vi?'Hôm nay nghe gì?':'What shall we play?';
  return <View testID="dj-listening-room" style={[s.room,compact&&s.quietRoom]}>
    <View style={[s.sleeve,sideBySide&&s.wideSleeve,compact&&s.quietSleeve]}>
      {cover&&<WelcomeCover animate={animate} wide={sideBySide}>{companion}</WelcomeCover>}
      <View style={[s.copy,sideBySide&&s.wideCopy,(!cover||compact)&&s.shortCopy,compact&&s.quietCopy]}>
        {!compact&&<Text style={s.overline}>{vi?'PHÒNG NGHE':'LISTENING ROOM'}</Text>}
        <Text accessibilityRole="header" style={[s.title,compact&&s.shortTitle]}>{title}</Text>
        {cover&&<Text style={s.lede}>{vi?'Tìm đúng bản thu, ghép một mix, hoặc nói với Miu về gu của bạn.':
          'Find the right recording, build a mix, or tell Miu what you like.'}</Text>}
      </View>
    </View>
    {!!starters.length&&<View style={s.index}>
      <Text style={s.indexLabel}>{vi?'Gợi ý để bắt đầu':'A place to start'}</Text>
      {starters.map((label,i)=>{
        const local=i===1&&queueTiming;
        return <Tap key={label} testID={'dj-starter-'+i} accessibilityRole="button" accessibilityLabel={label}
          accessibilityHint={local?(vi?'Tính ngay trên máy':'Check on this device'):
            (vi?'Đưa vào ô soạn để bạn sửa trước khi gửi':'Edit in the message box before sending')}
          feedback="opacity" style={s.trackLine} onPress={()=>onStarter(label,local)}>
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={s.indexSlot}>
            {local?<Ionicons name="time-outline" size={17} color={UI.gold}/>:<Text style={s.number}>{String(i+1).padStart(2,'0')}</Text>}
          </View>
          <Text style={s.starter}>{label}</Text>
          <Ionicons name={local?'chevron-forward':'arrow-up-outline'} size={15} color={UI.gold}
            style={local?undefined:{transform:[{rotate:'45deg'}]}} accessible={false} aria-hidden/>
        </Tap>;
      })}
    </View>}
  </View>;
}

function WelcomeCover({animate,wide,children}:{animate:boolean;wide:boolean;children:React.ReactNode}){
  const enter=useRef(new Animated.Value(animate ? .83 : 1)).current;
  useEffect(()=>{
    if(!animate){enter.setValue(1);return;}
    const turn=Animated.timing(enter,{toValue:1,duration:230,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false});
    turn.start();return()=>turn.stop();
  },[enter,animate]);
  return <Animated.View style={[s.cover,wide&&s.wideCover,{opacity:enter}]}>
    <ListeningStage>{children}</ListeningStage>
  </Animated.View>;
}

const s=themedSheet(()=>({
  room:{width:'100%',maxWidth:610,alignSelf:'center',gap:16,paddingVertical:7},
  quietRoom:{paddingVertical:0},
  sleeve:{borderRadius:UI.radius??18,borderColor:UI.fg(.12),borderWidth:1,overflow:'hidden',
    backgroundColor:UI.fg(.035)},
  wideSleeve:{flexDirection:'row',alignItems:'stretch',minHeight:185},
  quietSleeve:{borderWidth:0,backgroundColor:'transparent',borderRadius:0},
  cover:{alignSelf:'stretch',minWidth:0,height:144,borderBottomWidth:1,borderBottomColor:UI.fg(.11)},
  wideCover:{width:'43%',height:'auto',minHeight:184,borderBottomWidth:0,borderRightWidth:1,borderRightColor:UI.fg(.11)},
  copy:{gap:7,paddingHorizontal:18,paddingTop:13,paddingBottom:17,minWidth:0},
  wideCopy:{flex:1,justifyContent:'center',paddingHorizontal:19},
  shortCopy:{paddingVertical:11},
  quietCopy:{paddingHorizontal:0,paddingVertical:4},
  overline:{color:UI.gold,fontSize:11,lineHeight:15,letterSpacing:1.45,fontWeight:'700'},
  title:{fontFamily:DISPLAY_SERIF,color:UI.text,fontWeight:'600',fontSize:36,lineHeight:39,letterSpacing:-.8},
  shortTitle:{fontSize:25,lineHeight:31,letterSpacing:-.35},
  lede:{color:UI.text2,fontSize:14,lineHeight:20,maxWidth:470},
  index:{alignSelf:'stretch',paddingHorizontal:2},
  indexLabel:{fontSize:12,lineHeight:17,fontWeight:'600',color:UI.text2,marginBottom:4,paddingHorizontal:4},
  trackLine:{flexDirection:'row',alignItems:'center',gap:10,borderTopWidth:1,borderColor:UI.fg(.12),
    minHeight:46,paddingVertical:6,paddingHorizontal:4},
  indexSlot:{minWidth:26,alignItems:'flex-start'},
  number:{color:UI.gold,fontSize:12,fontWeight:'600',fontVariant:['tabular-nums']},
  starter:{flex:1,minWidth:0,flexShrink:1,color:UI.text,fontSize:15,lineHeight:21},
}));
