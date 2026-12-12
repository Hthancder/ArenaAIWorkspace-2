import React, {useState} from 'react';
import {LinearGradient} from 'expo-linear-gradient';
import {Reveal} from '../ui/Reveal';
import {Keyboard, ScrollView, Text, TextInput, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Tap} from '../ui/Tap';
import {T as UI, themedSheet} from '../../theme/ui';
import {prepareSharedMusicText, SHARED_MUSIC_TEXT_MAX} from '../../services/ai-dj/sharedMusic';

interface Props {
  vi:boolean;
  value:string;
  onChange:(text:string)=>void;
  truncated:boolean;
  omitted:boolean;
  recipient?:string;
  ready:boolean;
  hasSources:boolean;
  disabled:boolean;
  error:string;
  onSettings:()=>void;
  onSend:()=>void;
}

export function DjSharedMusicReview({vi,value,onChange,truncated,omitted,recipient,ready,hasSources,disabled,error,onSettings,onSend}:Props){
  const t=(v:string,e:string)=>vi?v:e;
  const [focused,setFocused]=useState(false);
  const [preview,setPreview]=useState(false);
  const cleaned=prepareSharedMusicText(value);
  const locked=disabled || !ready || !hasSources || !cleaned.text || cleaned.trimmed;
  const changed=cleaned.text!==value.trim();
  const message=error || (!hasSources ? t('Bật một nguồn nhạc trong Cài đặt để tìm bài.','Enable a music source in Settings to search.') :
    !ready ? t('DJ cần quyền tìm nhạc trước khi nhận đoạn này.','The DJ needs catalogue access to look up this text.') : '');
  const showPreview = preview && !!cleaned.text && changed;
  return <Reveal style={{flex:1}}>
    <ScrollView testID="dj-share-review" keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={s.body}>
    <LinearGradient colors={UI.dark?['#392C1A','#221E22']:['#FFF0C6','#F5E8DA']}
      start={{x:0,y:0}} end={{x:1,y:1}} style={s.hero}>
      <View style={s.record}>
        <View style={s.groove}><View style={s.disc}><View style={s.hole}/></View></View>
      </View>
      <View style={s.details}>
        <Text accessibilityRole="header" style={s.title}>{t('Tìm bài từ văn bản','Find songs in text')}</Text>
        <Text style={s.help}>{t('Dán tin nhắn hoặc danh sách bài. DJ sẽ tìm các bản thu phù hợp.',
          'Paste a message or tracklist to find matching recordings.')}</Text>
      </View>
    </LinearGradient>
    <View style={[s.box,focused&&s.focus]}>
      {showPreview ? <Reveal>
        <Text selectable testID="dj-share-preview-text" style={s.field}>{cleaned.text}</Text>
      </Reveal> : <>
      <TextInput testID="dj-share-text" accessibilityLabel={t('Đoạn văn bản gửi DJ','Text to send to DJ')}
        value={value} onChangeText={text=>{onChange(text);setPreview(false);}} maxLength={SHARED_MUSIC_TEXT_MAX} multiline
        onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} textAlignVertical="top"
        placeholder={t('Tên bài · Nghệ sĩ · Bản Live…','Track · Artist · Live version…')}
        placeholderTextColor={UI.text3} style={[s.field,{maxHeight:210}]}/>
      <View style={s.toolbar}>
        {!!value && <Tap accessibilityRole="button" accessibilityLabel={t('Xoá nội dung','Clear text')}
          onPress={()=>{onChange('');setPreview(false);}} style={s.clear}>
          <Ionicons name="close-circle" size={16} color={UI.text2}/>
          <Text style={s.help}>{t('Xoá','Clear')}</Text>
        </Tap>}
        <Text style={s.count}>{value.length}/{SHARED_MUSIC_TEXT_MAX}</Text>
      </View>
      </>}
    </View>
    {(omitted||cleaned.omitted)&&<Text accessibilityLiveRegion="polite" style={s.help}>
      {t('Chỉ gửi phần văn bản. Liên kết và tệp đính kèm được bỏ qua.','Only text is sent. Links and attachments are left out.')}
    </Text>}
    {truncated&&<Text accessibilityLiveRegion="polite" style={s.help}>
      {t('Đoạn nhập đã được rút ngắn. Hãy xem lại trước khi gửi.','The imported text was shortened. Review it before sending.')}
    </Text>}
    {changed&&!!cleaned.text&&<View>
      <Tap testID="dj-share-preview" accessibilityRole="button" accessibilityState={{expanded:preview}}
        onPress={()=>{Keyboard.dismiss();setPreview(!preview);}} style={s.toggle}>
        <Ionicons name={showPreview?'create-outline':'eye-outline'} size={18} color={UI.gold}/>
        <Text style={s.gold}>{showPreview?t('Sửa văn bản gốc','Edit original text'):t('Xem văn bản sẽ gửi','Preview outgoing text')}</Text>
      </Tap>
    </View>}
    <View style={s.disclosure}>
      <Ionicons name="shield-checkmark-outline" size={18} color={UI.text2}/>
      <View style={s.details}>
        <Text style={s.label}>{t('Chỉ dùng đoạn này','Only this excerpt')}</Text>
        <Text style={s.help}>{t('DJ chỉ nhận phần chữ bạn duyệt. Nguồn nhạc nhận cụm tìm kiếm.',
          'The DJ gets the reviewed text. Music services get search terms.')}</Text>
        {!!recipient&&<Text style={s.help} numberOfLines={2}>{recipient}</Text>}
      </View>
    </View>
    {!!message&&<Text accessibilityLiveRegion="polite" style={s.help}>{message}</Text>}
    </ScrollView>
    <View style={s.footer}>
    {!ready&&hasSources ? <Tap accessibilityRole="button" onPress={onSettings} style={s.primary}>
      <Text style={s.primaryLabel}>{t('Mở AI & Quyền riêng tư','Open AI & Privacy')}</Text>
    </Tap> : <Tap testID="dj-share-submit" accessibilityRole="button" accessibilityState={{disabled:locked}}
      accessibilityLabel={t('Tìm nhạc từ đoạn này','Find tracks from this text')}
      disabled={locked} onPress={onSend} style={[s.primary,locked&&s.disabled]}>
      <Ionicons name="search" color={UI.bg} size={17}/>
      <Text style={s.primaryLabel}>{t('Tìm nhạc từ đoạn này','Find tracks from this text')}</Text>
    </Tap>}
    </View>
  </Reveal>;
}

const s=themedSheet(()=>({
  body:{padding:16,gap:12},
  hero:{flexDirection:'row',alignItems:'center',gap:14,padding:16,borderRadius:20},
  record:{height:62,width:62,borderRadius:31,backgroundColor:'#100F12',alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'#514239'},
  groove:{height:46,width:46,borderRadius:23,borderColor:'#453E37',borderWidth:1,alignItems:'center',justifyContent:'center'},
  disc:{width:24,height:24,borderRadius:12,backgroundColor:'#FCD34D',alignItems:'center',justifyContent:'center'},
  hole:{width:6,height:6,borderRadius:3,backgroundColor:'#161315'},
  title:{color:UI.text,fontSize:19,lineHeight:24,fontWeight:'700',letterSpacing:-.4},
  footer:{borderTopColor:UI.fg(.09),borderTopWidth:1,paddingHorizontal:16,paddingVertical:12},
  help:{color:UI.text2,fontSize:13,lineHeight:19},
  box:{borderWidth:1,borderColor:UI.fg(.20),borderRadius:16,backgroundColor:UI.fg(.04),overflow:'hidden'},
  focus:{borderColor:UI.gold},
  field:{minHeight:126,color:UI.text,fontSize:16,lineHeight:23,paddingHorizontal:14,paddingVertical:13},
  toolbar:{borderTopWidth:1,borderTopColor:UI.fg(.08),minHeight:44,paddingHorizontal:12,flexDirection:'row',alignItems:'center'},
  clear:{flexDirection:'row',gap:5,minHeight:44,alignItems:'center',paddingRight:8},
  count:{marginLeft:'auto',color:UI.text2,fontSize:12,fontVariant:['tabular-nums']},
  toggle:{backgroundColor:UI.fg(.06),paddingHorizontal:12,borderRadius:12,minHeight:44,flexDirection:'row',alignItems:'center',gap:6},
  gold:{color:UI.gold,fontSize:13,fontWeight:'600',flexShrink:1},
  disclosure:{flexDirection:'row',gap:9,paddingVertical:4},
  details:{flex:1,gap:3},
  label:{color:UI.text,fontSize:14,fontWeight:'600'},
  primary:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:7,backgroundColor:UI.gold,borderRadius:14,padding:9},
  primaryLabel:{color:UI.bg,fontWeight:'700',textAlign:'center',flexShrink:1},
  disabled:{opacity:.5},
}));
