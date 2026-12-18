import { Ionicons } from '@expo/vector-icons';
import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sameAiDjSession } from '../../services/ai-dj/sessionStore';
import type { ChatSearchHit } from '../../services/ai-dj/chatMessageActions';
import type { AiDjSession } from '../../services/ai-dj/sessions';
import { DISPLAY_SERIF } from '../../constants/theme';
import { withAlpha } from '../../theme/colorMath';
import { T as UI, themedSheet } from '../../theme/ui';
import { closeOpenSwipeRow, SwipeRow, swipedRecently } from '../ui/SwipeRow';
import { Tap } from '../ui/Tap';

export type HistoryEdit =
  | { kind: 'rename'; session: AiDjSession; title: string }
  | { kind: 'delete'; targets: readonly AiDjSession[] };
export interface HistoryNavigation { dismissAction: () => boolean; saving: () => boolean }
type Props = {
  vi: boolean;
  rows: readonly AiDjSession[];
  hits: readonly ChatSearchHit[];
  currentId: string;
  running: boolean;
  hasDraft: boolean;
  pendingDraft?:(id:string)=>boolean;
  writable: boolean;
  query: string;
  notice: string;
  pendingSearch: boolean;
  failedSearch: boolean;
  onManage: (managing: boolean) => void;
  onQuery: (query: string) => void;
  onRetry: () => void;
  onOpen: (hit: ChatSearchHit) => void;
  onEdit: (edit: HistoryEdit) => Promise<void>;
  children?: React.ReactNode;
};

// Page only what we *render*. The search and the storage transaction see the complete archive.
const PAGE = 24;
export const DjConversationList = forwardRef<HistoryNavigation, Props>(function DjConversationList({
  vi, rows, hits, currentId, running, hasDraft, pendingDraft, writable, query, notice, pendingSearch,
  failedSearch, onQuery, onRetry, onOpen, onEdit, onManage, children,
}, ref) {
  const insets = useSafeAreaInsets();
  const {width,height}=useWindowDimensions();
  const lowRoom=height<=420;
  const footerInline=lowRoom&&width>=480;
  const scroll = useRef<ScrollView>(null);
  const keep = useRef<View>(null);
  const origin = useRef<View>(null);
  const returnTo = useRef<string>(undefined);
  const select = useRef<View>(null);
  const reviewSelection = useRef<View>(null);
  const search = useRef<TextInput>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const [index, setIndex] = useState(0);
  const [menu, setMenu] = useState<string>();
  // A selection owns the exact versions the listener saw, never row indices, titles
  // or a later snapshot looked up by id. The store compares every version again.
  const [selected, setSelected] = useState<ReadonlyMap<string, AiDjSession>>();
  const [review, setReview] = useState<HistoryEdit>();
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  const [stale, setStale] = useState(false);
  const managing = !!selected || !!review || !!menu;
  React.useLayoutEffect(() => {
    onManage(managing);
    return () => onManage(false);
  }, [managing, onManage]);
  // Drop outdated titles when a visible storage event invalidates a selection.
  // The atomic check still runs at commit: other tabs may be backgrounded.
  React.useLayoutEffect(() => {
    if (locked.current || (!review && !selected)) return;
    const pinned = review?.kind === 'rename' ? [review.session] :
      review?.targets ?? Array.from(selected?.values() ?? []);
    const live = new Map(rows.map(s => [s.id, s]));
    if (!pinned.some(s => !sameAiDjSession(s, live.get(s.id)))) return;
    setReview(undefined);
    setSelected(undefined);
    setStale(true);
    scroll.current?.scrollTo({y:0,animated:false});
  }, [rows]);
  const last = Math.max(0, Math.ceil(hits.length / PAGE) - 1);
  const page = Math.min(index, last);
  const visibleHits = hits.slice(page*PAGE, (page+1)*PAGE);
  // Compare only the mounted page with the listener's pinned selection. A
  // query or page change must neither retarget nor silently shrink that set.
  const hiddenCount = selected && !pendingSearch && !failedSearch
    ? selected.size - visibleHits.filter(hit => selected.has(hit.session.id)).length : 0;
  const display = (s: AiDjSession) => s.title || (vi ? 'Không tiêu đề' : 'Untitled');
  const stamps = (s: AiDjSession) => {
    const date = new Date(s.updatedAt);
    const stamp = date.toDateString() === new Date().toDateString()
      ? (vi ? 'Hôm nay' : 'Today') : date.toLocaleDateString(vi ? 'vi-VN' : 'en-US');
    const at = date.toLocaleTimeString(vi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
    const open = s.id === currentId;
    const draft = open ? hasDraft : pendingDraft?.(s.id);
    const flags = [open && (vi ? 'Đang mở' : 'Open'), draft && (vi ? 'Bản nháp' : 'Draft')].filter(Boolean);
    const state=flags.join(' · ');
    const unit = vi ? 'tin' : s.turns.length === 1 ? 'message' : 'messages';
    const time=stamp + ' · ' + at + ' · ' + s.turns.length + ' ' + unit;
    return {state,time,spoken:state?state+' · '+time:time};
  };
  const toTop = () => scroll.current?.scrollTo({y:0, animated:false});
  // A filtered edit can remove its last hit. Wait for the list to mount;
  // the old Select button may no longer exist, but its search field still does.
  const restoreAfterEdit = useRef(false);
  React.useLayoutEffect(() => {
    if (review || !restoreAfterEdit.current) return;
    restoreAfterEdit.current = false;
    toTop();
    if (Platform.OS === 'web') (query.trim() ? search.current : select.current)?.focus();
  }, [review, query]);
  const show = (edit: HistoryEdit) => {
    Keyboard.dismiss();
    closeOpenSwipeRow();
    setMenu(undefined);
    setSearchFocused(false);
    returnTo.current = edit.kind === 'rename' ? edit.session.id : !selected ? edit.targets[0]?.id : undefined;
    setStale(false);
    setReview(edit);
    requestAnimationFrame(() => {
      toTop();
      if (Platform.OS === 'web' && edit.kind === 'delete') keep.current?.focus();
    });
  };
  const dismissAction = () => {
    if (locked.current) return true;
    if (review) setReview(undefined);
    else if (menu) { returnTo.current = menu; setMenu(undefined); }
    else if (selected) setSelected(undefined);
    else return false;
    if (Platform.OS === 'web') requestAnimationFrame(() => {
      if (review && selected) reviewSelection.current?.focus();
      else (origin.current ?? select.current ?? search.current)?.focus();
    });
    return true;
  };
  useImperativeHandle(ref, () => ({ dismissAction, saving: () => locked.current }));
  const commit = async () => {
    if (!review || locked.current || !writable) return;
    locked.current = true;
    setStale(false);
    setSaving(true);
    try { await onEdit(review); }
    finally {
      locked.current = false;
      restoreAfterEdit.current = true;
      setSaving(false);
      setReview(undefined);
      setSelected(undefined);
    }
  };
  const toggle = (s: AiDjSession) => {
    const next = new Map(selected);
    if (next.has(s.id)) next.delete(s.id);
    else next.set(s.id, s);
    setSelected(next);
  };
  const listAction = (event: GestureResponderEvent, run: () => void) => {
    // Ignore only a ghost pointer click. A keyboard activation immediately
    // after closing the swipe review is still an intentional action.
    const keyboard = Platform.OS === 'web' && (event.type?.startsWith('key') ||
      (event.type === 'click' && (event as {detail?:number}).detail === 0));
    if (!keyboard && swipedRecently()) return;
    closeOpenSwipeRow();
    run();
  };
  const go = (target: number) => {
    closeOpenSwipeRow();
    setMenu(undefined);
    setIndex(target);
    setStale(false);
    toTop();
  };
  const pager = last > 0 ? <View style={styles.pager}>
    {([0, page-1, page+1, last] as const).map((target, i) => {
      const unavailable = i < 2 ? page === 0 : page === last;
      return <React.Fragment key={i}>
        {i === 2 && <Text style={styles.page} accessibilityLiveRegion="polite">{page+1}/{last+1}</Text>}
        <Tap style={styles.icon} accessibilityRole="button" disabled={unavailable}
          accessibilityLabel={(vi ? ['Mới nhất','Trang trước','Trang sau','Cũ nhất'] :
            ['Newest','Previous page','Next page','Oldest'])[i]} onPress={() => go(target)}>
          <Ionicons color={unavailable ? UI.text3 : UI.text} size={18}
            name={(['play-skip-back','chevron-back','chevron-forward','play-skip-forward'] as const)[i]}/>
        </Tap>
      </React.Fragment>;
    })}
  </View> : null;
  const targets = review?.kind === 'delete' ? review.targets : [];
  const active = targets.some(s => s.id === currentId);
  const disabled = !writable || saving || (review?.kind === 'rename' && !review.title.trim());
  const label = vi ? 'Xoá' : 'Delete';
  const cancel = vi ? 'Huỷ' : 'Cancel';
  const count = targets.length;
  const filtered = !!query.trim() && !pendingSearch && !failedSearch && hits.length > 0;
  const focusSearch = () => {
    if (Platform.OS === 'web') requestAnimationFrame(() => search.current?.focus());
  };
  const offPage=!review&&hiddenCount>0?
    <Text style={[styles.outside,footerInline&&styles.outsideInline]} accessibilityLiveRegion="polite"
      accessibilityLabel={hiddenCount + (vi ? ' mục đã chọn nằm ngoài trang này' : ' selected outside this page')}>
      {hiddenCount + (vi ? ' mục ẩn' : ' hidden')}
    </Text>:null;
  return <>
    <ScrollView ref={scroll} testID="dj-history-panel" keyboardShouldPersistTaps="handled" style={styles.scroll}
      contentContainerStyle={[styles.content,lowRoom&&styles.lowRoom,{paddingBottom: Math.max(18,insets.bottom)}]} onScrollBeginDrag={closeOpenSwipeRow}>
      {review ? <>
        <Text accessibilityRole="header" style={[styles.heading,lowRoom&&styles.lowHeading]}>{review.kind === 'delete'
          ? (vi ? `Xoá ${count} cuộc trò chuyện?` : `Delete ${count} conversation${count === 1 ? '' : 's'}?`)
          : (vi ? 'Đổi tên cuộc trò chuyện' : 'Rename conversation')}</Text>
        {review.kind === 'rename' ?
          <TextInput style={styles.rename} autoFocus maxLength={60}
            accessibilityLabel={vi ? 'Tên mới cho cuộc trò chuyện' : 'New conversation name'}
            value={review.title} onChangeText={title => setReview({...review, title})}
            editable={!saving} onSubmitEditing={() => { if (!disabled) void commit(); }}/> :
          <View testID="dj-history-review" style={[styles.review,lowRoom&&styles.lowReview]}>
            <Text style={[styles.reviewLead,lowRoom&&styles.lowReviewLead]}>
              {vi?'Không thể hoàn tác.':'This cannot be undone.'}
            </Text>
            {active && running && <Text testID="dj-history-stop-warning" style={[styles.warning,lowRoom&&styles.lowWarning]}>
              {vi ? 'DJ đang trả lời. Xoá sẽ dừng lượt này.' : 'The DJ is replying. Deleting will stop this turn.'}</Text>}
            {targets.some(s=>pendingDraft?.(s.id)) && <Text style={[styles.warning,lowRoom&&styles.lowWarning]}>
              {vi?'Bản nháp chưa gửi của các cuộc được chọn cũng sẽ mất.':'Unsent drafts in selected conversations will also be lost.'}</Text>}
            {active && hasDraft && <Text style={[styles.warning,lowRoom&&styles.lowWarning]}>
              {vi ? 'Bản nháp chưa gửi trong cuộc hiện tại cũng sẽ mất.' : 'The unsent draft in this conversation will also be lost.'}</Text>}
            <Text style={styles.hint}>{vi
              ? 'Bộ nhớ, playlist và lịch DJ vẫn được giữ.'
              : 'Memories, playlists and DJ schedules are kept.'}</Text>
            {targets.map(s => {
              const {state,time}=stamps(s);
              return <View key={s.id} style={styles.reviewItem}>
                {!!state&&<Text style={styles.stamp}>{state}</Text>}
                <Text style={styles.title}>{display(s)}</Text>
                <Text style={styles.meta}>{time}</Text>
              </View>;
            })}
          </View>}
      </> : <>
        <View style={styles.head}>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.heading,lowRoom&&styles.lowHeading]}>
            {filtered ? hits.length + (vi ? ' kết quả' : hits.length === 1 ? ' result' : ' results') :
              selected ? (vi ? 'Chọn hội thoại' : 'Select conversations') : (vi ? 'Lịch sử' : 'Conversations')}
          </Text>
          {!selected && writable && hits.length > 0 &&
            <Tap ref={select} style={styles.link} accessibilityRole="button" accessibilityLabel={vi ? 'Chọn hội thoại' : 'Select conversations'}
              onPress={() => { Keyboard.dismiss(); closeOpenSwipeRow(); returnTo.current=undefined; setMenu(undefined); setSelected(new Map()); }}>
              <Text style={styles.accent}>{vi ? 'Chọn' : 'Select'}</Text>
            </Tap>}
        </View>
        {(rows.length > 0 || !!query) && <View testID="dj-history-search" style={[styles.search,searchFocused&&styles.searchFocus]}>
          <Ionicons name="search" color={searchFocused?UI.gold:UI.text2} size={17}
            aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"/>
          <TextInput ref={search} style={styles.input} value={query} maxLength={80}
            onFocus={() => {closeOpenSwipeRow();setSearchFocused(true);}} onBlur={() => setSearchFocused(false)} onChangeText={q => { go(0); onQuery(q); }}
            placeholder={vi ? 'Tìm hội thoại' : 'Search conversations'} placeholderTextColor={UI.text2}
            accessibilityLabel={vi ? 'Tìm hội thoại' : 'Search conversations'}/>
          {!!query && <Tap style={styles.icon} accessibilityRole="button" accessibilityLabel={vi ? 'Xoá tìm kiếm' : 'Clear search'}
            onPress={() => { go(0); onQuery(''); focusSearch(); }}>
            <Ionicons name="close-circle" color={UI.text2} size={18}/>
          </Tap>}
        </View>}
        {(stale || !!notice) && <Text accessibilityLiveRegion="polite" style={styles.hint}>
          {stale ? (vi ? 'Hội thoại đã thay đổi. Hãy chọn lại.' : 'Conversations changed. Select again.') : notice}
        </Text>}
        {pendingSearch || failedSearch || !hits.length ? <View style={styles.empty}>
          <Text style={styles.hint} accessibilityLiveRegion="polite">
            {pendingSearch ? (vi ? 'Đang tìm trên máy…' : 'Searching on this device…') :
              failedSearch ? (vi ? 'Không đọc được lịch sử trên máy.' : 'Local history could not be read.') :
                query.trim() ? (vi ? 'Không tìm thấy cuộc trò chuyện.' : 'No matching conversations.') :
                  (vi ? 'Chưa có cuộc trò chuyện nào.' : 'No conversations yet.')}
          </Text>
          {failedSearch && <Tap style={styles.retry} accessibilityRole="button"
            accessibilityLabel={vi ? 'Thử tìm lại' : 'Retry search'} onPress={() => { onRetry(); focusSearch(); }}>
            <Ionicons name="refresh" size={18} color={UI.gold}/>
            <Text style={styles.accent}>{vi ? 'Thử tìm lại' : 'Retry search'}</Text>
          </Tap>}
        </View> : <View>
          {pager}
          {visibleHits.map(hit => {
            const s = hit.session, title = display(s), current = s.id === currentId;
            const checked = selected?.has(s.id), expanded = menu === s.id;
            const {state,time,spoken}=stamps(s);
            const remove = () => show({kind:'delete',targets:[s]});
            const deleteLabel = (vi ? 'Xoá cuộc trò chuyện: ' : 'Delete conversation: ') + title;
            return <View key={s.id} testID="dj-history-row" style={styles.row}>
              {/* Keep the same swipe subtree while ⋯ is expanded: otherwise Tab loses its trigger. */}
              <SwipeRow owner={rows} identity={s.id} intent={query} fullSwipe={false} radius={10} disabled={expanded}
                closeLabel={vi ? 'Đóng thao tác' : 'Close actions'}
                trailing={!selected && writable ? [{key:'delete', icon:'trash-outline',
                  label:(vi ? 'Vuốt · ' : 'Swipe · ') + deleteLabel, shortLabel:label, color:'#AF303B', onPress:remove}] : []}>
                <View testID={current?'dj-history-current':undefined}
                  style={[styles.line,checked&&styles.checkedLine,current&&styles.openLine]}>
                  <Tap accessibilityRole={selected ? 'checkbox' : 'button'}
                    accessibilityState={selected ? {checked} : {selected:current}} aria-checked={checked}
                    {...(selected && Platform.OS === 'web' ? {onKeyDown: (e: React.KeyboardEvent) => {
                      if (e.key === ' ') { e.preventDefault(); if (!e.repeat) toggle(s); }
                    }} : {})}
                    accessibilityLabel={(selected ? (vi ? 'Chọn: ' : 'Select: ') : '') + title + ', ' + spoken}
                    feedback="opacity" style={styles.item}
                    onPress={e => selected ? toggle(s) : listAction(e, () => onOpen(hit))}>
                    {selected && <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={22}
                      color={checked ? UI.gold : UI.text2}/>}
                    <View style={styles.name}>
                      {!!state&&<Text style={[styles.stamp,current&&styles.openStamp]}>{state}</Text>}
                      <Text style={[styles.title,current&&styles.openTitle]} numberOfLines={2}>{title}</Text>
                      {hit.turn && <Text style={styles.snippet} testID="dj-search-snippet" numberOfLines={2}>{hit.turn.snippet}</Text>}
                      <Text style={styles.meta}>{time}</Text>
                    </View>
                  </Tap>
                  {!selected && writable && <Tap ref={expanded || returnTo.current === s.id ? origin : undefined}
                    style={styles.icon} accessibilityRole="button" accessibilityState={{expanded}} aria-expanded={expanded}
                    accessibilityLabel={(vi ? 'Tuỳ chọn: ' : 'Options: ') + title}
                    onPress={e => listAction(e, () => setMenu(expanded ? undefined : s.id))}>
                    <Ionicons name="ellipsis-horizontal" color={UI.text2} size={19}/>
                  </Tap>}
                </View>
              </SwipeRow>
              {expanded && <View style={styles.actions}>
                <Tap accessibilityRole="button" style={styles.link} disabled={running && current}
                  onPress={() => show({kind:'rename',session:s,title:s.title})}>
                  <Text style={[styles.linkText, running && current && {color:UI.text3}]}>{vi ? 'Đổi tên' : 'Rename'}</Text>
                </Tap>
                <Tap accessibilityRole="button" style={styles.link} accessibilityLabel={deleteLabel} onPress={remove}>
                  <Text style={styles.warning}>{label}</Text>
                </Tap>
              </View>}
            </View>;
          })}
          {pager}
        </View>}
        {!selected && !query.trim() && children}
      </>}
    </ScrollView>
    {(selected || review) && <View testID="dj-history-footer"
      style={[styles.bar, {paddingBottom:Math.max(8,insets.bottom)}]}>
      {!footerInline&&offPage}
      <View style={[styles.barButtons,review?.kind==='delete'&&styles.reverseButtons]}>
        <Tap ref={keep} disabled={saving} accessibilityRole="button" onPress={dismissAction} style={styles.link}>
          <Text style={styles.linkText}>{review?.kind === 'delete' ? (vi ? 'Giữ lại' : 'Keep it') : cancel}</Text>
        </Tap>
        {footerInline&&offPage}
        {review ? <Tap accessibilityRole="button" onPress={() => void commit()} disabled={disabled}
          accessibilityLabel={review.kind === 'rename' ? (vi ? 'Lưu tên mới' : 'Save new name') : label}
          style={[styles.confirm, review.kind === 'delete' && styles.delete, disabled && styles.disabled]}>
          <Text style={styles.confirmText}>{saving ? '…' : review.kind === 'delete' ? label : (vi ? 'Lưu' : 'Save')}</Text>
        </Tap> : selected && <Tap ref={reviewSelection} accessibilityRole="button" disabled={!selected.size} style={styles.link}
          onPress={() => show({kind:'delete',targets:Array.from(selected.values())})}>
          <Text accessibilityLiveRegion="polite" style={[styles.warning, !selected.size && styles.disabled]}>{label} ({selected.size})</Text>
        </Tap>}
      </View>
    </View>}

  </>;
});

const longWord=Platform.OS==='web'?{overflowWrap:'anywhere'} as const:undefined;
const styles = themedSheet(() => ({
  scroll: {flex:1,minHeight:0},
  content: {paddingHorizontal:18,paddingTop:10,paddingBottom:18,gap:10,width:'100%',maxWidth:656,alignSelf:'center'},
  lowRoom:{paddingTop:6,gap:6},
  line: {flexDirection:'row',alignItems:'center',gap:4,borderLeftWidth:2,borderLeftColor:'transparent',
    borderTopRightRadius:8,borderBottomRightRadius:8},
  openLine:{borderLeftColor:withAlpha(UI.gold,.62),backgroundColor:withAlpha(UI.gold,.055)},
  checkedLine:{backgroundColor:UI.fg(.045)},
  head: {flexDirection:'row',alignItems:'center',alignContent:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap',minHeight:44},
  heading: {fontFamily:DISPLAY_SERIF,fontSize:28,lineHeight:34,fontWeight:'600',letterSpacing:-.5,color:UI.text,flexShrink:1,...longWord},
  lowHeading:{fontSize:20,lineHeight:25},
  search: {backgroundColor:UI.bg,borderWidth:1,borderColor:UI.fg(.18),borderRadius:10,minHeight:46,
    flexDirection:'row',alignItems:'center',paddingLeft:12,gap:9},
  searchFocus:{borderColor:withAlpha(UI.gold,.76)},
  input: {fontSize:16,color:UI.text,minHeight:44,paddingVertical:8,minWidth:0,paddingRight:8,flexGrow:1,flexBasis:0},
  rename:{fontSize:16,color:UI.text,minHeight:46,paddingHorizontal:12,paddingVertical:8,minWidth:0,
    borderWidth:1,borderColor:withAlpha(UI.gold,.55),borderRadius:10,backgroundColor:UI.bg},
  hint: {fontSize:14,lineHeight:20,color:UI.text2,paddingVertical:3,...longWord},
  empty: {alignItems:'flex-start',gap:4},
  retry: {minHeight:44,minWidth:44,flexDirection:'row',alignItems:'center',gap:6,paddingRight:8},
  outside: {textAlign:'center',color:UI.text2,fontSize:13,lineHeight:18,paddingBottom:2,...longWord},
  outsideInline:{flex:1,paddingBottom:0},
  pager: {flexDirection:'row',alignItems:'center',justifyContent:'center',flexWrap:'wrap'},
  page: {color:UI.text2,textAlign:'center',minWidth:58,flexShrink:1,fontSize:13,fontVariant:['tabular-nums']},
  row: {borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:UI.fg(.13),paddingVertical:2},
  item: {flex:1,minWidth:0,flexDirection:'row',gap:10,alignItems:'center',minHeight:54,paddingLeft:9,paddingVertical:9},
  name: {minWidth:0,flex:1,gap:3},
  title: {fontSize:16,lineHeight:21,fontWeight:'600',color:UI.text,letterSpacing:-.15,...longWord},
  openTitle:{fontWeight:'700'},
  stamp:{fontSize:12,lineHeight:17,fontWeight:'600',color:UI.text2,...longWord},
  openStamp:{color:UI.gold},
  meta: {fontSize:12,lineHeight:17,color:UI.text2,fontVariant:['tabular-nums'],...longWord},
  snippet:{fontSize:13,lineHeight:18,color:UI.text2,...longWord},
  icon: {width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  link: {minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center',paddingHorizontal:4,flexShrink:1},
  linkText: {fontSize:15,lineHeight:20,fontWeight:'600',color:UI.text,flexShrink:1,...longWord},
  accent: {fontSize:15,lineHeight:20,fontWeight:'600',color:UI.gold,flexShrink:1},
  actions: {flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:16,paddingRight:4},
  review: {gap:8,paddingTop:3},
  lowReview:{gap:5,paddingTop:1},
  reviewLead:{fontSize:14,lineHeight:20,color:UI.text,fontWeight:'600',...longWord},
  lowReviewLead:{fontSize:13,lineHeight:17},
  lowWarning:{fontSize:14,lineHeight:18},
  reviewItem: {borderTopWidth:1,borderTopColor:UI.fg(.15),paddingVertical:9,gap:3,paddingLeft:9},
  warning: {fontSize:15,lineHeight:20,color:UI.danger,fontWeight:'600',flexShrink:1,...longWord},
  bar: {width:'100%',maxWidth:656,alignSelf:'center',gap:3,paddingHorizontal:18,paddingTop:5,paddingBottom:8,
    borderTopWidth:1,borderTopColor:UI.fg(.14),backgroundColor:UI.bg},
  barButtons:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},
  reverseButtons:{flexDirection:'row-reverse'},
  confirm: {borderRadius:10,minWidth:76,minHeight:44,paddingHorizontal:12,paddingVertical:8,justifyContent:'center',
    alignItems:'center',flexShrink:1,backgroundColor:'#246346'},
  delete: {backgroundColor:'#AF303B'},
  confirmText: {fontSize:15,lineHeight:20,fontWeight:'700',color:'#FFF',flexShrink:1,...longWord},
  disabled: {opacity:.5},
}));
