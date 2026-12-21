import {Ionicons} from '@expo/vector-icons';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {FlatList, Keyboard, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type StyleProp, type ViewStyle} from 'react-native';
import {resolveFontFamily} from '../../constants/theme';
import {useHolySic} from '../../context/HolySicContext';
import {selectionOrder, shiftSelected, toggleSelected, type QueueSelection} from '../../services/playback/promoteUpcoming';
import {canCountUpcoming, queueUnavailableLabel, queueTimingLabel, upcomingTiming} from '../../services/playback/queueTiming';
import {foldDeviceText} from '../../services/search/deviceSearch';
import type {QueueLabel} from '../../services/playback/queueLabels';
import type {Track} from '../../types/music';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';

export type Selection = QueueSelection & {
  queue: Track[];
  index: number;
  token: number;
  query: string;
  review: boolean;
};

type Props = {
  draft: Selection;
  indexed:readonly QueueLabel[];
  setDraft: React.Dispatch<React.SetStateAction<Selection | null>>;
  onApply: (order: readonly number[]) => void;
  onCancel: () => void;
  reviewButton: React.RefObject<View|null>;
  orderControls: React.ReactNode;
};

const clock = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

// React Native Web's generic Pressable handles Enter, but not Space on
// checkbox/radio roles. Use an actual button for one native activation.
function Choice({id, role, checked, label, activate, onKey, tab, webRef, style, children}:{
  id:string; role:'checkbox'|'radio'; checked:boolean; label:string; activate:()=>void;
  onKey?:(e:React.KeyboardEvent<HTMLButtonElement>)=>void; tab?:number;
  webRef?:(el:HTMLButtonElement|null)=>void;
  style:StyleProp<ViewStyle>; children:React.ReactNode;
}){
  if(Platform.OS==='web')return <button type="button" role={role} data-testid={id}
    aria-label={label} aria-checked={checked} onClick={activate} tabIndex={tab} ref={webRef}
    onKeyDown={e=>{
      if(e.repeat&&(e.key===' '||e.key==='Enter')){e.preventDefault();return;}
      onKey?.(e);
    }} style={{display:'flex',flex:1,minWidth:0,minHeight:44,alignItems:'stretch',textAlign:'left',
      border:0,padding:0,background:'transparent',cursor:'pointer'}}>
    <View style={style}>{children}</View>
  </button>;
  return <Tap testID={id} accessibilityRole={role} accessibilityState={{checked}}
    accessibilityLabel={label} onPress={activate} style={style}>{children}</Tap>;
}

// Selection and filtering are local to the open Player. Only Apply writes to
// the queue. An occurrence keeps its original index even in the ranked view.
export function QueueSelectionPane({draft, indexed, setDraft, onApply, onCancel, reviewButton, orderControls}: Props) {
  const {prefs, darkPalette: {accent, onAccent}, isBlocked, isOnline, downloads, haptic} = useHolySic();
  const vi = prefs.language === 'vi';
  const {queue, index, query, review, order, picks, custom} = draft;
  const [room, setRoom] = useState({width:0,height:0});
  const [header,setHeader]=useState(44);
  const {fontScale}=useWindowDimensions();
  const narrow=(room.width>0&&room.width<270)||fontScale>=1.4;
  const shallow=room.height>0&&room.height<325;
  const compact=narrow||shallow;
  const list = useRef<FlatList<number>>(null);
  const field = useRef<TextInput>(null);
  const running = useMemo(() => selectionOrder({picks, order, custom}), [picks, order, custom]);
  const rank = useMemo(() => new Map(running.map((id, i) => [id, i + 1])), [running]);
  const words = foldDeviceText(query);
  const candidates = useMemo(() => {
    const terms = words.split(' ');
    return indexed.flatMap(({text}, i) => i > index && terms.every(t => text.includes(t)) ? [i] : []);
  }, [indexed, words, index]);
  const timing = useMemo(() => upcomingTiming(running.map(i => queue[i]), -1, track =>
    !isBlocked(track) && canCountUpcoming(track, isOnline, downloads)),
    [running, queue, isBlocked, isOnline, downloads]);
  const total = timing.known ? clock(timing.known) + (timing.unknown ? '+' : '') : '';
  const count = picks.length;
  const label = vi ? 'Tìm bài sau' : 'Find upcoming tracks';
  const update = (patch: Partial<Selection>) => setDraft(d => d && {...d, ...patch});
  const allSelected = !!words && candidates.every(i => rank.has(i));
  const toggle = (slots: readonly number[]) => {
    haptic('selection');
    setDraft(d => {
      if (!d) return null;
      const next = toggleSelected(d, slots);
      return {...d, ...next, review: d.review && next.picks.length > 0};
    });
  };
  const shifted = useRef<number | undefined>(undefined);
  const shift = (slot: number, step: -1 | 1) => {
    const to = (rank.get(slot) ?? 0) - 1 + step;
    if (!review || to < 0 || to >= count) return;
    haptic('selection');
    shifted.current = slot;
    setDraft(d => d && {...d, ...shiftSelected(d, slot, step)});
  };
  useEffect(() => {
    // Follow a moved song, but never dispatch an old index after cancellation,
    // filtering, deselection or an automatic change of track.
    if (shifted.current === undefined) return;
    const position = rank.get(shifted.current);
    shifted.current = undefined;
    if (!review || !position) return;
    const frame = requestAnimationFrame(() =>
      list.current?.scrollToIndex({index:position - 1, animated:false, viewPosition:0.5}));
    return () => cancelAnimationFrame(frame);
  }, [rank, review]);
  useEffect(() => {
    list.current?.scrollToOffset({offset:0, animated:false});
  }, [review, words]);

  const presetButtons=useRef(new Map<QueueSelection['order'],HTMLButtonElement>());
  const presets: [QueueSelection['order'], string,string][] = [
    ['queue', vi ? 'Theo hàng chờ' : 'Queue order',vi?'Hàng':'Queue'],
    ['picked', vi ? 'Theo lượt chọn' : 'Pick order',vi?'Lượt':'Picked'],
  ];
  if (custom) presets.push(['custom', vi ? 'Tự xếp' : 'Manual',vi?'Tự':'Manual']);
  function stepPreset(e:React.KeyboardEvent<HTMLButtonElement>,i:number){
    const step=e.key==='ArrowRight'||e.key==='ArrowDown'?1:e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:0;
    if(!step&&e.key!=='Home'&&e.key!=='End')return;
    e.preventDefault();
    const at=e.key==='Home'?0:e.key==='End'?presets.length-1:(i+step+presets.length)%presets.length;
    const key=presets[at][0];
    update({order:key});presetButtons.current.get(key)?.focus();
  }

  return <View style={s.pane} testID="queue-selection-pane" onLayout={e=>{
    const {width,height}=e.nativeEvent.layout;
    setRoom(old=>old.width===width&&old.height===height?old:{width,height});
  }}>
    {/* Keep Cancel and Apply in view even when the presets need their own
        scroll room above the list in a short, split Player. */}
    <View style={s.head} onLayout={e=>setHeader(e.nativeEvent.layout.height)}>
      <Tap accessibilityRole="button" accessibilityLabel={vi?'Huỷ':'Cancel'} style={[s.control,compact&&s.iconButton]} onPress={onCancel}>
        {compact?<Ionicons size={21} name="close" color="#FFFFFFD4"/>:
          <Text style={s.secondary}>{vi ? 'Huỷ' : 'Cancel'}</Text>}
      </Tap>
      <Tap ref={reviewButton} testID="queue-selection-review" style={[s.control, s.center]} disabled={!count}
        accessibilityRole={count ? 'button' : 'header'} accessibilityState={{expanded:review}}
        accessibilityLabel={count ? [
          review ? vi ? 'Chọn thêm bài' : 'Pick more' : vi ? 'Xem thứ tự' : 'Review order',
          vi ? count + ' bài' : count + ' tracks', queueTimingLabel(timing, vi)].join(' · ') : undefined}
        onPress={() => {Keyboard.dismiss(); update({review:!review});}}>
        <Text style={s.heading}>{!count ? vi ? compact?'Chọn bài':'Chọn bài sau' : compact?'Select':'Select upcoming'
          : review ? (compact?(vi?'Thêm':'More'):(vi?'Chọn thêm':'Pick more'))
          : compact ? (vi?'Xem ':'Review ')+count : (vi?'Xem thứ tự':'Review order')+' · '+count}</Text>
        {!!count && <Ionicons name={review ? 'chevron-up' : 'chevron-down'} color="#FFF" size={14}/>}
      </Tap>
      <Tap testID="queue-selection-apply" accessibilityRole="button" disabled={!count}
        accessibilityLabel={vi?'Xếp tiếp':'Play next'} accessibilityState={{disabled:!count}} style={[s.control,s.commit]} onPress={() => onApply(running)}>
        <Text style={[s.action, {color:count ? accent : '#FFFFFF85'}]}>{vi ? compact?'Xếp':'Xếp tiếp' : compact?'Next':'Play next'}</Text>
      </Tap>
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" testID="queue-selection-tools"
      style={{flexGrow:0,maxHeight:room.height ? Math.max(44,room.height-header-(shallow?108:122)) : '55%'}}>
      {review ? <View style={s.line}>
        <View style={s.presets} accessibilityRole="radiogroup" accessibilityLabel={vi?'Thứ tự phát tiếp':'Play next order'}>
          {presets.map(([key,name,short],i)=><Choice key={key} role="radio" id={'queue-order-'+key} label={name} checked={order===key}
            tab={order===key?0:-1} webRef={el=>{if(el)presetButtons.current.set(key,el);else presetButtons.current.delete(key);}}
            onKey={e=>stepPreset(e,i)} activate={()=>update({order:key})}
            style={[s.control,s.preset,order===key&&{borderBottomColor:accent}]}>
            <Ionicons name={key==='queue'?'list-outline':key==='picked'?'checkmark-done-outline':'shuffle-outline'}
              color={order===key?accent:'#FFFFFFB0'} size={compact?13:16}/>
            <Text style={[s.caption,order===key&&[s.chosen,{color:accent}]]}>{compact?short:name}</Text>
          </Choice>)}
        </View>
      </View> : <View style={s.line}>
        <View style={s.find}>
          <Ionicons name="search" size={17} color="#FFFFFFC7"/>
          <TextInput ref={field} testID="queue-selection-search" style={s.field} accessibilityLabel={label}
            accessibilityHint={vi?'Cũng có thể tìm theo năm hoặc thời lượng':'You can also search by year or duration'}
            placeholder={vi ? 'Tên bài, nghệ sĩ, album' : 'Song, artist, album'} placeholderTextColor="#FFFFFFAA"
            autoCorrect={false} autoCapitalize="none" value={query} onChangeText={value => update({query:value})}
            returnKeyType="search"/>
          {!!query && <Tap accessibilityRole="button" accessibilityLabel={vi ? 'Xoá từ tìm' : 'Clear search'}
            style={s.square} onPress={() => {update({query:''}); field.current?.focus();}}>
            <Ionicons name="close-circle" color="#FFFFFFC7" size={18}/>
          </Tap>}
        </View>
        {orderControls}
      </View>}
      <View style={[s.summary,compact&&review&&s.shortSummary]}>
        {!review && !!words && candidates.length > 1 ? <Tap accessibilityRole="button"
          testID="queue-selection-matches" style={s.matches} onPress={() => toggle(candidates)}>
          <Ionicons size={16} name={allSelected ? 'checkmark-circle' : 'add-circle-outline'} color={accent}/>
          <Text style={s.group}>{vi ? (allSelected ? 'Bỏ chọn ' : 'Chọn cả ') + candidates.length + ' bài'
            : (allSelected ? 'Deselect ' : 'Select all ') + candidates.length}</Text>
        </Tap> : <Text accessibilityLiveRegion="polite" style={s.meta}>
          {review ? (compact ? (vi?'Phát tiếp':'Up next') : vi ? 'Phát tiếp · '+count+' bài' : 'Up next · '+count+' tracks')
            : vi ? candidates.length + ' bài' : candidates.length + (candidates.length === 1 ? ' track' : ' tracks')}
        </Text>}
        {!!count && <Text testID="queue-selection-duration" style={[s.meta, s.time]}>
          {[total,
            timing.unknown && (vi ? timing.unknown + ' chưa rõ' : timing.unknown + ' unknown'),
            timing.skipped && (vi ? timing.skipped + ' bị bỏ qua' : timing.skipped + ' skipped')]
            .filter(Boolean).join(' · ')}
        </Text>}
      </View>
    </ScrollView>
    <FlatList ref={list} testID="queue-choices" style={s.pane} data={review ? running : candidates}
      keyExtractor={String} initialNumToRender={10} maxToRenderPerBatch={8} windowSize={5}
      showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      onScrollToIndexFailed={({index, averageItemLength}) =>
        list.current?.scrollToOffset({offset:averageItemLength * index, animated:false})}
      ListEmptyComponent={<Text style={s.empty}>{vi ? 'Không có bài phù hợp phía sau.' : 'No matches after this song.'}</Text>}
      renderItem={({item: slot}) => {
        const song = queue[slot];
        const position = rank.get(slot);
        // Matched recordings share their artist. In a split rail just show
        // the differing edition first; the accessible name still reads both.
        const editionOnly=compact&&review&&indexed[slot].sameArtist&&song.album;
        const qualifier=[indexed[slot].duplicate&&('#'+(slot+1)),indexed[slot].edition].filter(Boolean).join(' · ');
        const detail=[qualifier,...(editionOnly?[song.album]:[song.artist,song.album])]
          .filter(Boolean).join(' · ');
        const reason = isBlocked(song) ? vi ? 'Đã chặn' : 'Blocked'
          : !canCountUpcoming(song, isOnline, downloads) ? queueUnavailableLabel(song, vi) : '';
        return <View style={[s.row,compact&&review&&s.reviewRow]}>
          <Choice style={s.pick} role="checkbox" id={'queue-pick-'+slot} checked={!!position}
            label={[slot+1+'. '+song.title,song.artist,song.album,indexed[slot].edition,reason,
              position&&(vi?'Phát thứ ':'Play number ')+position].filter(Boolean).join(' · ')}
            activate={()=>toggle([slot])} onKey={e=>{
              if(review&&(e.key==='ArrowUp'||e.key==='ArrowDown')){
                e.preventDefault();shift(slot,e.key==='ArrowUp'?-1:1);
              }
            }}>
            <View style={[s.mark,!!position&&{backgroundColor:accent,borderColor:accent}]}>
              {!!position&&<Text style={[s.number,{color:onAccent}]}>{position}</Text>}
            </View>
            {!(compact&&review)&&<ArtworkImage trackId={song.id} source={{uri:song.artworkUrl}} fallbackSeed={song.title} style={s.cover}/>}
            <View style={s.pane}>
              <Text numberOfLines={review?undefined:1}
                style={[s.title,{fontFamily:resolveFontFamily(prefs.fontStyle)}]}>{song.title}</Text>
              <Text numberOfLines={review?undefined:1}
                style={s.meta}>{reason?reason+' · '+detail:detail}</Text>
            </View>
          </Choice>
          {review&&<View style={compact?s.stack:s.row}>
            {([-1,1] as const).map(step=>{
              const up=step===-1;
              const disabled=up?position===1:position===count;
              return <Tap key={step} accessibilityRole="button" disabled={disabled} accessibilityState={{disabled}}
                testID={'queue-'+(up?'up-':'down-')+slot}
                accessibilityLabel={(vi?(up?'Đưa lên: ':'Đưa xuống: '):(up?'Move up: ':'Move down: '))+
                  song.title+' · '+position} style={s.square} onPress={()=>shift(slot,step)}>
                <Ionicons name={up?'chevron-up':'chevron-down'} size={19} color={disabled?'#FFFFFF42':'#FFF'}/>
              </Tap>;
            })}
          </View>}
        </View>;
      }}/>
  </View>;
}

const s = StyleSheet.create({
  pane:{flex:1, minWidth:0},
  head:{flexDirection:'row', alignItems:'center', gap:6},
  control:{flexDirection:'row', alignItems:'center', minWidth:44, minHeight:44, flexShrink:1},
  iconButton:{width:44,justifyContent:'center'},
  commit:{justifyContent:'center',paddingHorizontal:2},
  center:{flex:1, justifyContent:'center', gap:4},
  heading:{color:'#FFF', fontSize:16, fontWeight:'700', flexShrink:1, textAlign:'center'},
  secondary:{color:'#FFFFFFD4', fontSize:14, flexShrink:1},
  action:{fontSize:14, fontWeight:'800', flexShrink:1, textAlign:'right'},
  line:{flexDirection:'row', alignItems:'center', gap:3, marginVertical:3},
  find:{flex:1, flexDirection:'row', alignItems:'center', gap:8, paddingLeft:12,
    borderRadius:14, backgroundColor:'#FFFFFF16'},
  field:{flex:1, minWidth:0, minHeight:44, color:'#FFF', fontSize:16, paddingVertical:6,
    ...(Platform.OS === 'web' ? {outlineWidth:0} : {})},
  presets:{flex:1,flexDirection:'row',alignItems:'stretch',borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#FFFFFF24'},
  preset:{flex:1,minWidth:0,paddingHorizontal:3,paddingVertical:3,gap:5,justifyContent:'center',
    borderBottomWidth:2,borderBottomColor:'transparent'},
  caption:{fontSize:13, color:'#FFFFFFC9', fontWeight:'500', flexShrink:1, textAlign:'center'},
  chosen:{color:'#FFF', fontWeight:'700'},
  summary:{flexDirection:'row', justifyContent:'space-between', flexWrap:'wrap', columnGap:8,
    alignItems:'center', minHeight:36, paddingVertical:1, borderBottomWidth:StyleSheet.hairlineWidth, borderBottomColor:'#FFFFFF24'},
  shortSummary:{minHeight:26},
  matches:{flexDirection:'row', alignItems:'center', gap:5, minHeight:44, flexShrink:1},
  group:{fontSize:13, fontWeight:'600', color:'#FFF', flexShrink:1},
  row:{flexDirection:'row', alignItems:'center'},
  reviewRow:{borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#FFFFFF24'},
  stack:{alignSelf:'center',width:44},
  pick:{flex:1, minWidth:0, minHeight:60, flexDirection:'row', alignItems:'center', gap:8, paddingVertical:7},
  mark:{minHeight:24, minWidth:24, paddingHorizontal:2, alignItems:'center', justifyContent:'center',
    borderRadius:12, borderWidth:1.5, borderColor:'#FFFFFF6B'},
  number:{fontSize:12, fontWeight:'800', fontVariant:['tabular-nums']},
  cover:{width:42, height:42, borderRadius:9},
  title:{color:'#FFF', fontWeight:'700', fontSize:14.5, ...(Platform.OS==='web'?{overflowWrap:'anywhere'} as const:{})},
  meta:{fontSize:12.5, color:'#FFFFFFC2', marginTop:2, ...(Platform.OS==='web'?{overflowWrap:'anywhere'} as const:{})},
  time:{fontVariant:['tabular-nums'], color:'#FFF'},
  square:{alignItems:'center', justifyContent:'center', width:44, minHeight:44},
  empty:{color:'#FFFFFFCF', paddingVertical:24, textAlign:'center', fontSize:14},
});
