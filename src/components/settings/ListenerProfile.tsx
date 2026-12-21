import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, Image, KeyboardAvoidingView, Platform, ScrollView,
  Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DISPLAY_SERIF } from '../../constants/theme';
import { useSpaceHold } from '../../services/spaces/runtime';
import { graphemes, tidySignature, type Profile, type ProfileField } from '../../services/ui/listenerProfile';
import { choosePortrait } from '../../services/ui/profilePhoto';
import { loadProfile, saveProfile, useProfile } from '../../services/ui/profileStore';
import { T as UI, themedSheet } from '../../theme/ui';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';

function Portrait({ name, photo, size }: { name: string; photo?: string; size: number }) {
  const letter = React.useMemo(() => graphemes(name.trim())[0]?.toUpperCase(), [name]);
  const [bad, setBad] = useState<string>();
  if (photo && photo !== bad) return <Image source={{ uri: photo }} onError={() => setBad(photo)}
    testID="hs-personal-portrait" style={{ width:size, height:size, borderRadius:size/2 }} />;
  return <View style={{ width:size, height:size, borderRadius:size/2, justifyContent:'center', alignItems:'center' }}>
    {letter ? <Text maxFontSizeMultiplier={1.15} style={{ color:UI.gold, fontSize:size*.45, fontWeight:'600' }}>{letter}</Text>
      : <Ionicons name="person" size={size*.44} color={UI.gold} />}
  </View>;
}

// The listening card remains the single owner of the Home avatar tap.
export function HomePortrait({ name }: { name: string }) {
  const p = useProfile();
  return <Portrait name={name} photo={p?.showHome ? p.photo : undefined} size={34} />;
}

export function ProfileSignature({ home = false }: { home?: boolean }) {
  const p = useProfile();
  if (!p?.signature || (home && !p.showHome)) return null;
  return <Text testID={home ? 'hs-personal-home-signature' : 'hs-personal-settings-signature'}
    style={styles.signature}>{p.signature}</Text>;
}

function focus(target: View | Text | null) {
  if (Platform.OS === 'web') target?.focus();
  else {
    const handle = findNodeHandle(target);
    if (handle != null) AccessibilityInfo.setAccessibilityFocus(handle);
  }
}

type Props = { name: string; vi: boolean };
export function ProfileHeader({ name, vi, children }: React.PropsWithChildren<Props>) {
  const p = useProfile();
  const [editing, edit] = useState<Profile>();
  const [failed, setFailed] = useState(false);
  const launch = useRef<View>(null);
  const pending = useRef(false);
  const open = async () => {
    if (pending.current) return;
    pending.current = true;
    setFailed(false);
    try { edit(await loadProfile()); } catch { setFailed(true); } finally { pending.current = false; }
  };
  return <>
    <View style={styles.row}>
      <View style={{ flex: 1 }}>{children}</View>
      <Tap ref={launch} accessibilityRole="button" feedback="opacity" style={styles.portrait}
        accessibilityLabel={vi ? 'Chỉnh hồ sơ' : 'Edit profile'} onPress={open}>
        <Portrait name={name} size={48} photo={p?.photo} />
        <View style={styles.pen}><Ionicons name="pencil" size={11} color={UI.text} /></View>
      </Tap>
    </View>
    <ProfileSignature />
    {failed && <Text accessibilityRole="alert" style={styles.note}>
      {vi ? 'Chưa đọc được hồ sơ. Chạm ảnh để thử lại.' : 'Couldn’t load your profile. Tap your photo to retry.'}</Text>}
    {editing && <Editor initial={editing} name={name} vi={vi} close={() => {
      edit(undefined);
      requestAnimationFrame(() => focus(launch.current));
    }} />}
  </>;
}

type Conflict = { key: ProfileField; latest: Profile };
function Editor({ name, vi, initial, close }: Props & { initial: Profile; close: () => void }) {
  useSpaceHold();
  const t = (a: string, b: string) => vi ? a : b;
  const [base, setBase] = useState(initial);
  const [draft, change] = useState(initial);
  const [conflict, review] = useState<Conflict>();
  const [error, fail] = useState<'save' | 'photo'>();
  const [discard, confirm] = useState(false);
  const [working, busy] = useState<'pick' | 'save'>();
  const guard = useRef(false);
  const mounted = useRef(true);
  const title = useRef<Text>(null);
  const scroll = useRef<ScrollView>(null);
  const firstDecision = useRef<View>(null);
  const signatureField = useRef<TextInput>(null);
  const fieldTop = useRef(0);
  const revealField = () => requestAnimationFrame(() => {
    if (signatureField.current?.isFocused()) scroll.current?.scrollTo({ y: Math.max(0, fieldTop.current - 8), animated: false });
  });
  const { width, height } = useWindowDimensions();
  const compact = width < 360 || height < 640;
  const size = compact ? 80 : 108;
  const insets = useSafeAreaInsets();
  const signature = tidySignature(draft.signature);
  const count = graphemes(signature).length;
  const dirty = draft.photo !== base.photo || signature !== base.signature || draft.showHome !== base.showHome;
  const canShow = !!(signature || draft.photo);
  const canSave = dirty && count <= 60 && !working && !conflict && !discard;
  const label = t('Hồ sơ', 'Profile');
  const cancel = () => { if (!guard.current) dirty ? confirm(true) : close(); };
  const update = (patch: Partial<Profile>) => { change({ ...draft, ...patch }); fail(undefined); };

  useEffect(() => {
    mounted.current = true;
    const frame = requestAnimationFrame(() => focus(title.current));
    return () => { mounted.current = false; cancelAnimationFrame(frame); };
  }, []);
  useEffect(() => {
    if (!discard && !error && !conflict) return;
    const frame = requestAnimationFrame(() => {
      scroll.current?.scrollTo({y:0, animated:false});
      focus(discard || conflict ? firstDecision.current : title.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [discard, error, conflict]);

  const pick = async () => {
    if (guard.current) return;
    guard.current = true;
    busy('pick');
    fail(undefined);
    try {
      const photo = await choosePortrait();
      if (photo && mounted.current) change(prev => ({ ...prev, photo }));
    } catch { if (mounted.current) fail('photo'); }
    finally { guard.current = false; if (mounted.current) busy(undefined); }
  };

  const save = async () => {
    if (!canSave || guard.current) return;
    guard.current = true;
    busy('save');
    fail(undefined);
    try {
      const result = await saveProfile(base, { ...draft, signature });
      if (!mounted.current) return;
      if (result.conflict) review({ key: result.conflict, latest: result.latest });
      else close();
    } catch { if (mounted.current) fail('save'); }
    finally { guard.current = false; if (mounted.current) busy(undefined); }
  };

  return <SheetModal visible title={label} closeLabel={t('Đóng','Close')} onClose={cancel}
    canGestureClose={() => !guard.current} headerContent={
      <View style={[styles.row, { paddingHorizontal: 16, paddingBottom: 10 }]}>
        <Tap accessibilityRole="button" accessibilityLabel={t('Đóng','Close')} style={styles.close}
          disabled={!!working} feedback="opacity" onPress={cancel}>
          <Ionicons name="chevron-down" size={22} color={UI.text} />
        </Tap>
        <Text ref={title} {...(Platform.OS === 'web' ? { tabIndex: -1 as const } : {})}
          accessibilityRole="header" style={styles.title}>{label}</Text>
        <Tap accessibilityRole="button" disabled={!canSave} feedback="opacity"
          style={[styles.save, !canSave && styles.inactive]} onPress={save}>
          <Text accessibilityLiveRegion="polite" style={[styles.text, { color:canSave ? UI.inv : UI.text2 }]}>
            {working === 'save' ? t('Đang lưu','Saving') : error === 'save' ? t('Thử lại','Retry') : t('Lưu','Save')}
          </Text>
        </Tap>
      </View>
    }>
    <KeyboardAvoidingView style={{ flex:1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" onLayout={revealField}
        contentContainerStyle={{ paddingHorizontal: width < 360 ? 16 : 20, paddingTop:compact ? 8 : 22, paddingBottom:insets.bottom+24, gap:compact ? 16 : 24 }}>
        {discard ? <>
          <Text accessibilityRole="alert" style={styles.text}>{t('Bỏ thay đổi trong hồ sơ?', 'Discard changes to your profile?')}</Text>
          <Tap ref={firstDecision} accessibilityRole="button" style={styles.link} onPress={() => confirm(false)}>
            <Text style={styles.text}>{t('Tiếp tục sửa','Keep editing')}</Text></Tap>
          <Tap accessibilityRole="button" style={styles.link} onPress={close}>
            <Text style={styles.text}>{t('Bỏ thay đổi','Discard changes')}</Text></Tap>
        </> : conflict ? <>
          <Text accessibilityRole="alert" style={styles.text}>{t('Hồ sơ vừa thay đổi. Giữ bản nào?', 'Your profile changed. Which version should stay?')}</Text>
          {[false,true].map(mine => {
            const { key, latest } = conflict;
            const option = mine ? draft : latest;
            return <Tap key={String(mine)} ref={!mine ? firstDecision : undefined}
              accessibilityRole="button" style={styles.link} onPress={() => {
                setBase({ ...base, [key]: latest[key] });
                if (!mine) update({ [key]: latest[key] });
                review(undefined);
              }}>
              <Text style={styles.text}>{mine ? t('Bản đang sửa','My draft') : t('Bản vừa lưu','Latest saved')}</Text>
              {key === 'photo' ? <Portrait size={64} name={name} photo={option.photo} /> :
                <Text style={styles.note}>{key === 'signature' ? option.signature || t('Trống','Empty') :
                  option.showHome ? t('Hiện trên Trang chủ','Show on Home') : t('Chỉ trong Cài đặt','Settings only')}</Text>}
            </Tap>;
          })}
        </> : <>
          {error && <Text accessibilityRole="alert" style={styles.note}>
            {error === 'save' ? t('Chưa lưu được. Lựa chọn của bạn vẫn còn.','Couldn’t save. Your changes are still here.')
              : t('Không dùng được ảnh này. Hãy chọn ảnh khác.','This photo couldn’t be used. Choose another one.')}</Text>}
          <View style={{alignItems:'center'}}>
            <View style={[styles.picture,{width:size, height:size, borderRadius:size/2}]}>
              <Portrait name={name} photo={draft.photo} size={size} />
            </View>
            {!!name.trim() && <Text style={styles.name}>{name.trim()}</Text>}
            <View style={[styles.row,styles.photoActions]}>
              <Tap accessibilityRole="button" disabled={!!working} style={styles.link} onPress={pick}>
                <Text style={[styles.text, {textAlign:'center'}]}>{working === 'pick' ? t('Đang xử lý…','Processing…') :
                  draft.photo ? t('Đổi ảnh','Change photo') : t('Chọn ảnh','Choose photo')}</Text>
              </Tap>
              {!!draft.photo && <Tap accessibilityRole="button" disabled={!!working} style={styles.link}
                onPress={() => update({ photo:'' })}><Text style={[styles.note, {textAlign:'center'}]}>{t('Xóa ảnh','Remove photo')}</Text></Tap>}
            </View>
          </View>
          <View style={{gap:8}} onLayout={event => {
            fieldTop.current = event.nativeEvent.layout.y;
            revealField();
          }}>
            <View style={[styles.row,{flexWrap:'wrap', justifyContent:'space-between'}]}>
              <Text style={styles.text}>{t('Chữ ký','Signature')}</Text>
              <Text style={styles.note} accessibilityLiveRegion={count > 60 ? 'polite' : 'none'}>
                {count > 60 ? t('Rút ngắn còn 60 ký tự. ', 'Use up to 60 characters. ') : ''}{count} / 60</Text>
            </View>
            <TextInput ref={signatureField} onFocus={revealField} accessibilityLabel={t('Chữ ký','Signature')} value={draft.signature}
              editable={!working} multiline maxLength={4096} textAlignVertical="top"
              onChangeText={signature => update({ signature })} style={styles.input}
              placeholder={t('Một dòng về bạn','A line about you')} placeholderTextColor={UI.text2} />
          </View>
          {canShow && <Tap accessibilityRole="checkbox" accessibilityLabel={t('Hiện ở lời chào Trang chủ','Show with the Home greeting')}
            aria-checked={draft.showHome}
            accessibilityState={{ checked:draft.showHome }} style={[styles.row,styles.link]} disabled={!!working}
            onPress={() => update({ showHome:!draft.showHome })}>
            <Ionicons name={draft.showHome ? 'checkbox' : 'square-outline'} color={UI.text} size={22} />
            <Text style={[styles.text,{flex:1}]}>{t('Hiện ở lời chào Trang chủ','Show with the Home greeting')}</Text>
          </Tap>}
          <Text style={styles.note}>{t('Ảnh và chữ ký chỉ lưu trên máy, không đi kèm khi chia sẻ phong cách.',
            'Your photo and signature stay on this device and are never included in a shared style.')}</Text>
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
  </SheetModal>;
}

const styles = themedSheet(() => ({
  row:{ flexDirection:'row', alignItems:'center', gap:12 },
  signature:{ color:UI.text, fontSize:15, marginTop:7, fontStyle:'italic' },
  portrait:{ width:50, height:50, borderRadius:25, borderWidth:1, borderColor:UI.fg(.22), backgroundColor:UI.fg(.06) },
  pen:{ position:'absolute', right:-1, bottom:-1, backgroundColor:UI.sheet, borderColor:UI.fg(.25), borderWidth:1,
    width:19, height:19, borderRadius:10, alignItems:'center', justifyContent:'center' },
  picture:{ backgroundColor:UI.fg(.07) },
  name:{ alignSelf:'stretch', maxWidth:'100%', color:UI.text, fontFamily:DISPLAY_SERIF, fontSize:28, fontWeight:'500', textAlign:'center', marginTop:12 },
  photoActions:{ flexWrap:'wrap', justifyContent:'center', columnGap:22, rowGap:0, maxWidth:'100%' },
  close:{ width:44, height:44, alignItems:'center', justifyContent:'center' },
  save:{ minHeight:44, paddingHorizontal:16, maxWidth:'42%', justifyContent:'center', borderRadius:22, backgroundColor:UI.text },
  inactive:{ backgroundColor:UI.fg(.08) },
  link:{ minHeight:44, maxWidth:'100%', justifyContent:'center' },
  title:{ color:UI.text, fontWeight:'700', fontSize:21, flex:1 },
  input:{ color:UI.text, fontSize:17, backgroundColor:UI.fg(.06), borderColor:UI.fg(.24),
    minHeight:84, borderWidth:1, borderRadius:14, paddingHorizontal:14, paddingVertical:12 },
  text:{ color:UI.text, fontWeight:'600', fontSize:16 },
  note:{ color:UI.text2, fontSize:15 },
}));
