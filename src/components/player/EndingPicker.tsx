import React,{useRef,useState} from 'react';
import {ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Tap} from '../ui/Tap';
import {useHolySic} from '../../context/HolySicContext';
import {useEndingBlock} from './Ending';
import {accent,PlayerStylePreview,previewPhase} from './PlayerStylePreview';
import {afterVocals,closingEffect,measuredVoiceEnd} from '../../services/playback/ending';
import {coverEnds,vocalTails,type Look,type resolveLook} from '../../services/playback/playerLook';
import type {Track} from '../../types/music';

type Phase='vocalTail'|'coverEnd';
type Choice=NonNullable<Look[Phase]>;
type Resolved=ReturnType<typeof resolveLook>;

export function endingNames(vi:boolean) {
  return {
    off: vi?'Tắt':'Off',
    reprise: vi?'Hồi tưởng':'Reprise',
    line: vi?'Giữ câu cuối':'Hold the line',
    auto: vi?'Theo kiểu trình phát':'Follow player style',
    fade: vi?'Mờ dần':'Fade to dusk',
    ripple: vi?'Gợn sóng':'Ripple',
    iris: vi?'Khép màn':'Curtain',
  };
}

interface PickerProps {
  vi:boolean;
  track?:Track|null;
  draft:Look;
  projected:Resolved;
  project:(value:Look)=>Resolved;
  playing:Resolved;
  priority:(owner:string)=>boolean;
  scopeName:(key:string)=>string;
  global:boolean;
  busy:boolean;
  cancel:()=>void;
  edit:(value:Look)=>void;
  otherChanges:boolean;
}

// A subpage of Style Studio, not a second settings store. Drafting previews only
// the pinned scope. The original footer handles Apply, persistence and Undo.
export function EndingPicker({vi,track,draft,projected,project,playing,priority,scopeName,global,busy,cancel,edit,otherChanges}:PickerProps){
  const {prefs,ambient,haptic,lyrics,isLoadingLyrics,lyricsOffsetSec,currentTrack,durationSec}=useHolySic();
  const {height,fontScale}=useWindowDimensions();
  const endingBlock=useEndingBlock();
  const t=(v:string,e:string)=>vi?v:e;
  const [phase,setPhase]=useState<Phase>(projected.style==='TYPOGRAPHY'?'vocalTail':'coverEnd');
  const [trial,replay]=useState(0);
  const content=useRef<ScrollView>(null);
  const names=endingNames(vi);
  const lyric=phase==='vocalTail';
  const inherited={...draft};
  delete inherited[phase];
  const lower=project(inherited);
  const owner=playing.sources[phase];
  const active=projected[phase];
  const options=lyric?vocalTails:coverEnds;
  const surface=closingEffect(projected.coverEnd,projected.style);
  const lyricsSurface=lyric||projected.style==='TYPOGRAPHY';
  const blocked=!projected.motion ? t('Chuyển động đang tắt.','Motion is off.') :
    !projected.ending ? t('Chuyển cảnh cuối bài đang tắt.','Song endings are off.') :
    ambient.reduceMotion ? t('Đang giảm chuyển động.','Reduced motion is on.') :
    ambient.lowPower ? t('Đang tiết kiệm pin.','Low power mode is on.') :
    prefs.motionFx==='off' ? t('Hiệu ứng chuyển động đang tắt.','Motion effects are off.') :
    lyricsSurface&&prefs.motionLyrics===false ? t('Chuyển động lời đang tắt.','Lyrics motion is off.') :
    !lyricsSurface&&prefs.motionCover===false ? t('Chuyển động bìa đang tắt.','Cover motion is off.') :
    !lyric&&projected.style==='TURNTABLE'&&prefs.motionVinyl===false ? t('Chuyển động đĩa đang tắt.','Vinyl motion is off.') : '';
  const shadow=!playing.motion&&priority(playing.sources.motion)?playing.sources.motion:
    !playing.ending&&priority(playing.sources.ending)?playing.sources.ending:priority(owner)?owner:undefined;
  const canPreview=!blocked&&!!previewPhase(projected,prefs,phase);
  const help={
    off:lyric?t('Giữ nguyên trang lời.','Leave the lyrics as they are.'):t('Giữ nguyên hình đến hết bài.','Leave the picture as it is.'),
    line:t('Một câu đứng yên, không phổ âm.','A still line without the spectrum.'),
    reprise:t('Câu cuối tan nhẹ theo phổ âm khi có.','Let the last line linger with live audio when available.'),
    auto:surface==='off'?t('Kiểu này giữ nguyên hình.','This style stays still.') :
      surface==='sleeve'?t('Đĩa trượt vào bìa.','The record slips into its sleeve.'):
      surface==='lyric-dim'?t('Lời dịu dần cùng nhạc.','The lyrics fade with the music.'):
      surface==='iris'?t('Hai màn khép về tâm.','The curtains close to a fine line.'):
      surface==='ripple'?t('Một vòng sóng lan trên bìa.','A ripple crosses the cover.'):
      t('Bìa lùi nhẹ vào nền.','The cover settles into the background.'),
    fade:t('Màu tối phủ dần lên hình.','A soft shade over the picture.'),
    iris:t('Hai màn khép về tâm.','The curtains close to a fine line.'),
    ripple:t('Một vòng sóng lan ra từ tâm.','A ring travels out from the center.'),
  };
  // The sample is available even on an ineligible track. Distinguish
  // the latter from a broken switch, without guessing another track's timing.
  const availability=React.useMemo(()=>{
    if (blocked || active==='off' || !track || currentTrack?.id!==track.id) return '';
    if (endingBlock==='live') return vi?'Không áp dụng khi phát trực tiếp.':'Unavailable on a live stream.';
    if (endingBlock==='gapless') return vi?'Đang phát liền mạch trong album.':'Playing a gapless album transition.';
    if (endingBlock==='overlap') return vi?'Chuyển bài chồng âm đang bật.':'Crossfade takes priority on this track.';
    if (endingBlock==='duration') return vi?'Thời lượng chưa rõ hoặc bài quá ngắn.':'Unknown duration or track too short.';
    if (!lyric) return '';
    if (isLoadingLyrics) return vi?'Đang đọc lời bài này…':'Reading this track’s lyrics…';
    if (!lyrics?.synced || lyrics.trackId!==track.id || !lyrics.lines.length)
      return vi?'Bài này cần lời đã đồng bộ.':'This track needs synced lyrics.';
    if (measuredVoiceEnd(lyrics.lines)===null)
      return vi?'Bài này thiếu mốc dứt giọng. Vào Đồng bộ → ⋯ để đánh dấu.':'No reliable vocal end. Mark it under Sync → ⋯.';
    const at=afterVocals(lyrics.lines,lyricsOffsetSec,durationSec);
    if (at===null) return vi?'Đoạn nhạc sau lời quá ngắn.':'The instrumental tail is too short.';
    const sec=Math.round(at);
    return (vi?'Bài này · Khoảng ':'This track · Around ')+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
  },[blocked,endingBlock,lyric,active,track,currentTrack?.id,isLoadingLyrics,lyrics,lyricsOffsetSec,durationSec,vi]);
  const change=(value?:Choice)=>{
    const next={...draft};
    if(!value)delete next[phase];
    else if(lyric)next.vocalTail=value as Look['vocalTail'];
    else next.coverEnd=value as Look['coverEnd'];
    edit(next);
    haptic('selection');
    replay(v=>v+1);
  };
  const option=(id:'inherit'|Choice,label:string,subtitle?:string)=>{
    const selected=id==='inherit'?draft[phase]===undefined:draft[phase]===id;
    return <Tap key={id} accessibilityRole="radio" accessibilityLabel={label} accessibilityHint={subtitle}
      accessibilityState={{checked:selected}} aria-checked={selected}
      testID={'ending-'+phase+'-'+id} disabled={busy} onPress={()=>change(id==='inherit'?undefined:id)}
      style={styles.option}>
      <View style={{flex:1,gap:2}}>
        <Text style={[styles.name,selected&&{color:accent,fontWeight:'600'}]}>{label}</Text>
        {!!subtitle&&<Text style={styles.note}>{subtitle}</Text>}
      </View>
      {selected&&<Ionicons name="checkmark" size={21} color={accent}/>}
    </Tap>;
  };
  const selectPhase=(next:Phase)=>{
    if(next===phase)return;
    setPhase(next);
    content.current?.scrollTo({y:0,animated:false});
  };
  return <View testID="ending-editor" style={{flex:1}}>
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>{t('Chuyển cảnh cuối bài','Song endings')}</Text>
      <Tap accessibilityRole="button" testID="ending-cancel" disabled={busy} style={styles.action} onPress={cancel}>
        <Text style={{color:accent,fontSize:16}}>{t('Hủy','Cancel')}</Text>
      </Tap>
    </View>
    <View style={styles.tabs} accessibilityRole="tablist">
      {(['vocalTail','coverEnd'] as const).map(k=>
        <Tap key={k} accessibilityRole="tab" aria-selected={phase===k} testID={'ending-'+k}
          accessibilityState={{selected:phase===k}} onPress={()=>selectPhase(k)}
          style={[styles.tab,phase===k&&styles.chosen]}>
          <Text style={{textAlign:'center',color:phase===k?'white':'#bdb6c8',fontWeight:'600'}}>
            {k==='vocalTail'?t('Sau câu cuối','After vocals'):t('Cuối bài','Final seconds')}
          </Text>
        </Tap>)}
    </View>
    <ScrollView ref={content} contentContainerStyle={{paddingBottom:12}}>
      <PlayerStylePreview track={track} vi={vi} look={projected} compact={height<760||fontScale>1.2}
        endingPreview={trial} phase={phase}/>
      <View style={styles.caption}>
        <Text style={[styles.note,{flex:1}]} accessibilityLiveRegion="polite" testID="ending-summary">
          {blocked||help[active]}
        </Text>
        {canPreview&&<Tap accessibilityRole="button" style={styles.action} onPress={()=>{
          content.current?.scrollTo({y:0,animated:false});replay(v=>v+1);
        }} testID="ending-preview" accessibilityLabel={t('Xem thử chuyển cảnh','Preview ending')}>
          <Ionicons name="play-circle-outline" size={18} color={accent}/>
          <Text style={{fontSize:14,color:accent,fontWeight:'600'}}>{t('Xem thử','Preview')}</Text>
        </Tap>}
      </View>
      {!!availability&&<Text testID="ending-track-status" style={[styles.note,{marginBottom:6}]}>{availability}</Text>}
      {shadow&&<Text testID="ending-override" accessibilityLiveRegion="polite" style={styles.notice}>
        {t('Khi phát ưu tiên: ','In playback, overridden by ')+scopeName(shadow)}
      </Text>}
      <View accessibilityRole="radiogroup">
        {option('inherit',global?t('Mặc định','Default'):t('Kế thừa','Inherit'),
          (global?'':scopeName(lower.sources[phase])+' · ')+names[lower[phase]])}
        {option('off',names.off)}
        {options.map(id=>id==='off'?null:option(id,names[id]))}
      </View>
      <Text style={[styles.note,{marginTop:12}]}>{lyric ?
        t('Trong Lời nhạc hoặc Typography, khi có mốc dứt giọng rõ và còn đủ nhạc.','In Lyrics or Typography, with a known vocal ending and enough music left.') :
        t('Không đổi âm thanh. Bỏ qua khi phát liền mạch.','Visual only. Skips gapless transitions.')}</Text>
      {otherChanges&&<Text style={styles.notice}>{t('Áp dụng cả thay đổi đang thử trong Kiểu trình phát.','Apply also saves your other Player style edits.')}</Text>}
    </ScrollView>
  </View>;
}

const styles=StyleSheet.create({
  header:{minHeight:52,flexDirection:'row',alignItems:'center',gap:8},
  title:{color:'#faf7ff',fontSize:20,letterSpacing:-.45,fontWeight:'700',flex:1},
  action:{minHeight:44,minWidth:44,flexDirection:'row',gap:5,alignItems:'center',justifyContent:'center'},
  tabs:{flexDirection:'row',backgroundColor:'#211f28',borderRadius:15,padding:3,marginBottom:12},
  tab:{flex:1,minHeight:42,justifyContent:'center',borderRadius:12,paddingHorizontal:4},
  chosen:{backgroundColor:'#45414e'},
  caption:{minHeight:50,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:4},
  note:{color:'#bcb5c7',fontSize:13,lineHeight:18},
  notice:{color:'#f3cd96',fontSize:13,lineHeight:18,marginVertical:6},
  name:{color:'#f2eff6',fontSize:16},
  option:{minHeight:46,paddingVertical:8,flexDirection:'row',alignItems:'center',gap:10,
    borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#ffffff1c'},
});
