// A small bottom sheet: a list of choices (folders, playlists, actions) with an optional
// "new…" text field. Used by the Downloads manager for move / group / rename.

import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UiColors, useThemedStyles, useUi } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { ANY_ORIENTATION } from '../../services/ui/orientations';
import { ToastHere } from '../overlay/ToastPill';

export interface PickerItem {
  key: string;
  label: string;
  sub?: string;
  section?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  danger?: boolean;
  selected?: boolean;
  /** indent level (sub-folders) */
  depth?: number;
}

export const PickerSheet: React.FC<{
  visible: boolean;
  testID?: string;
  wrapItems?: boolean;
  navigateChoices?:boolean;
  still?: boolean;
  title: string;
  closeLabel: string;
  back?: boolean;
  message?: string;
  items: PickerItem[];
  accent: string;
  onAccent: string;
  /** shows a text field + button; called with the typed name */
  newLabel?: string;
  newPlaceholder?: string;
  initialText?: string;
  onNew?: (text: string) => void;
  onPick: (key: string) => void;
  onDismiss?: () => void;
  onClose: () => void;
}> = ({
  visible,
  testID = 'download-picker-body',
  wrapItems = false,
  navigateChoices = false,
  still = false,
  title,
  closeLabel,
  back=false,
  message,
  items,
  accent,
  onAccent,
  newLabel,
  newPlaceholder,
  initialText,
  onNew,
  onPick,
  onDismiss,
  onClose,
}) => {
  const c = useUi();
  const s = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const {width,height,fontScale}=useWindowDimensions();
  const split=width-insets.left-insets.right>=515&&height<480&&fontScale<=1.25&&items.every(it=>!!it.section);
  const grouped:{key:string; items:PickerItem[]}[]=[];
  for(const item of items){
    const last=grouped[grouped.length-1];
    const key=item.section??'';
    if(last?.key===key)last.items.push(item);
    else grouped.push({key,items:[item]});
  }
  const columns=split&&grouped.length===2;
  const choices=useRef(new Map<string,View>());
  const firstChoice=items.find(it=>it.selected)?.key??items[0]?.key;
  useEffect(()=>{
    if(!visible||!navigateChoices||Platform.OS!=='web'||!firstChoice)return;
    let next=0;
    const start=requestAnimationFrame(()=>{
      next=requestAnimationFrame(()=>choices.current.get(firstChoice)?.focus());
    });
    return ()=>{cancelAnimationFrame(start);cancelAnimationFrame(next)};
  },[visible,navigateChoices,firstChoice]);
  const arrow=(key:string,event:React.KeyboardEvent)=>{
    const i=items.findIndex(it=>it.key===key);
    if(i<0)return;
    const next=event.key==='Home'?0:event.key==='End'?items.length-1:
      event.key==='ArrowDown'?(i+1)%items.length:event.key==='ArrowUp'?(i+items.length-1)%items.length:-1;
    if(next<0)return;
    event.preventDefault();event.stopPropagation();
    choices.current.get(items[next].key)?.focus();
  };
  const [text, setText] = useState(initialText || '');
  useEffect(() => {
    if (visible) setText(initialText || '');
  }, [visible, initialText]);
  const changed=text.trim().length>0 && (initialText===undefined || text.trim()!==initialText.trim());
  const submit = () => {
    if (!changed || !onNew) return;
    onNew(text.trim());
  };
  const leave = <Tap accessibilityRole="button" accessibilityLabel={closeLabel}
    onPress={onClose} style={s.close}>
      <Ionicons name={back?'chevron-back':'close'} size={21} color={c.icon}/>
    </Tap>;
  const titleRow = (
    <View style={s.titleRow}>
      {back&&leave}
      <Text accessibilityRole="header" style={s.title}>{title}</Text>
      {!back&&leave}
    </View>
  );
  return (
    <Modal
      supportedOrientations={ANY_ORIENTATION}
      visible={visible}
      transparent
      animationType={still||Platform.OS==='web'?"none":"slide"}
      onRequestClose={onClose}
      onDismiss={onDismiss}
    >
      <View style={{ flex: 1 }}>
        <Pressable accessible={false} style={s.scrim} onPress={onClose} />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[s.wrap,{paddingLeft:insets.left,paddingRight:insets.right,paddingTop:insets.top}]}
          pointerEvents="box-none"
        >
          <View style={[s.sheet, columns&&s.compactSheet, {paddingBottom:Math.max(insets.bottom,columns?6:14)}]}>
            {!columns&&<View style={s.handle}/>}
            {titleRow}
            <ScrollView keyboardShouldPersistTaps="handled" testID={testID}
              contentContainerStyle={s.pickerContent}>
              {message ? <Text style={[s.message,columns&&s.compactMessage]}>{message}</Text> : null}
              {onNew && (
                <View style={s.newRow}>
                  <TextInput
                    value={text}
                    onChangeText={setText}
                    placeholder={newPlaceholder}
                    placeholderTextColor={c.text3}
                    onSubmitEditing={submit}
                    returnKeyType="done"
                    maxLength={60}
                    autoFocus={!items.length}
                    style={s.input}
                    accessibilityLabel={newPlaceholder}
                  />
                  <Tap
                    accessibilityRole="button"
                    onPress={submit}
                    disabled={!changed}
                    style={[s.newBtn, { backgroundColor: accent, opacity: changed ? 1 : 0.45 }]}
                  >
                    <Text style={[s.newBtnText, { color: onAccent }]}>{newLabel}</Text>
                  </Tap>
                </View>
              )}
              <View style={columns&&s.columns} testID={columns?'picker-split-index':'picker-row-index'}>
              {grouped.map(group=><View key={group.items[0].key} style={columns&&s.column}>
                {!!group.key&&<Text accessibilityRole="header" style={[s.section,columns&&s.compactSection]}>{group.key}</Text>}
                {group.items.map(it=><Tap key={it.key}
                  {...(navigateChoices&&Platform.OS==='web'?{
                    ref:(node:View|null)=>{if(node)choices.current.set(it.key,node);else choices.current.delete(it.key)},
                    onKeyDown:(event:React.KeyboardEvent)=>arrow(it.key,event),
                  }:{})}
                  accessibilityRole="button" accessibilityLabel={it.section?it.section+': '+it.label:it.label} accessibilityHint={it.sub}
                  accessibilityState={{ selected: !!it.selected }}
                  feedback="opacity"
                  onPress={() => onPick(it.key)}
                  style={[s.item,columns&&s.compactItem,{paddingLeft:6+Math.min(it.depth||0,5)*18}]}
                >
                  <Ionicons
                    name={it.icon || 'folder-outline'}
                    size={20}
                    color={it.danger ? c.danger : it.selected ? accent : c.icon}
                  />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={wrapItems?undefined:2} style={[s.itemLabel, it.danger && { color: c.danger }]}>
                      {it.label}
                    </Text>
                    {it.sub ? (
                      <Text numberOfLines={wrapItems?undefined:2} style={[s.itemSub,wrapItems&&s.readableSub]}>
                        {it.sub}
                      </Text>
                    ) : null}
                  </View>
                  {it.selected && <Ionicons name="checkmark" size={18} color={accent} />}
                </Tap>)}
              </View>)}
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
      <ToastHere visible={visible} />
    </Modal>
  );
};

const makeStyles = (c: UiColors) => ({
  scrim: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: c.scrim,
  },
  wrap: { flex: 1, justifyContent: 'flex-end' as const },
  sheet: {
    maxHeight: '90%' as const,maxWidth:620,width:'100%' as const,alignSelf:'center' as const,
    flexShrink: 1,
    backgroundColor: c.sheet,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 8,
    borderWidth: c.scheme === 'light' ? 0 : 1,
    borderColor: c.border,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.borderStrong,
    alignSelf: 'center' as const,
    marginBottom: 10,
  },
  titleRow: { flexDirection: 'row' as const, alignItems: 'center' as const },
  close: { width: 44, height: 44, alignItems: 'center' as const, justifyContent: 'center' as const },
  title: { flex: 1, color: c.text, fontSize: 17, fontWeight: '800' as const, marginBottom: 4 },
  pickerContent:{paddingBottom:4},
  compactSheet:{maxHeight:'100%' as const,paddingTop:2},
  compactMessage:{marginBottom:3},
  compactSection:{paddingTop:4,paddingBottom:4},
  compactItem:{paddingVertical:6},
  columns:{flexDirection:'row' as const,gap:14,alignItems:'flex-start' as const},
  column:{flex:1,minWidth:0},
  message: { color: c.text2, fontSize: 12.5, lineHeight: 18, marginBottom: 6 },
  newRow: { flexDirection: 'row' as const, gap: 8, marginVertical: 8 },
  input: {
    flex: 1,
    minWidth: 0,
    width: 0,
    backgroundColor: c.field,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 10 : 7,
    color: c.text,
    fontSize: 15,
  },
  newBtn: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  newBtnText: { fontSize: 14, fontWeight: '800' as const },
  section: {color:c.text2,fontSize:12.5,fontWeight:'700' as const,paddingHorizontal:6,paddingTop:14,paddingBottom:4},
  item: {
    minHeight: 44,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 12,
    paddingVertical: 11,
    paddingRight: 6,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  itemLabel: { color: c.text, fontSize: 15, fontWeight: '600' as const },
  itemSub: { color: c.text3, fontSize: 12, marginTop: 1 },
  readableSub:{color:c.text2},
});
