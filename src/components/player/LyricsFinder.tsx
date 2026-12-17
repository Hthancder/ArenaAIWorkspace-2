import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { foldLyric, indexPassages, lyricAt, lyricTarget, matchingPassages, parsePassageTime } from '../../services/lyrics/passage';
import { T as UI, themedSheet } from '../../theme/ui';
import { LyricsData } from '../../types/music';
import { formatTimeSec } from '../HolySicIcons';
import { SheetModal } from '../ui/SheetModal';
import {PassageView} from './PassageView';
import { Tap } from '../ui/Tap';

export { lyricTarget };

type Props = {title:string; fontFamily?:string; onClose:()=>void} & (
  | {lyrics:LyricsData; jump?:undefined; onPick:(index:number, command:'seek'|'read')=>void}
  | {lyrics?:LyricsData; jump:{anchor:number; valid:()=>boolean; onSeek:(seconds:number)=>void}; onPick?:undefined}
);

// Only mounted while searching. Neither the index nor the query leaves this sheet.
// The Player entry point previews a destination; the lyrics pane also permits
// plain-text reading. No query, preview or +/- gesture ever changes playback.
export const LyricsFinder = ({ lyrics, title, fontFamily, onClose, onPick, jump }:Props) => {
  const { prefs, palette, lyricsOffsetSec, durationSec, currentTrack } = useHolySic();
  const vi = prefs.language === 'vi';
  const [moment,showMoment]=useState<number>();
  const [query, setQuery] = useState('');
  const [focused,setFocused] = useState(false);
  const [preview, setPreview] = useState(Math.floor(jump?.anchor??0));
  const input = useRef<TextInput>(null);
  const bottom = useSafeAreaInsets().bottom;
  const key = foldLyric(query);
  const index = useMemo(() => indexPassages(lyrics?.lines??[]), [lyrics]);
  const synced = !!lyrics?.synced && !currentTrack?.isLive && durationSec > 0;
  const label = jump ? vi?'Tìm đoạn nhạc':'Find a passage' : vi ? 'Tìm trong lời' : 'Find in lyrics';
  const stamp = jump ? parsePassageTime(query,durationSec) : undefined;
  const lastSecond = Math.max(0,Math.ceil(durationSec)-1);
  const at = typeof stamp==='number' ? stamp : Math.min(preview,lastSecond);
  const browsing = jump && (!key || stamp!==undefined);
  const here = browsing && synced && lyrics ? lyricAt(lyrics.lines,at,lyricsOffsetSec) : undefined;
  const fromPlayer = !!jump;
  const timed = useMemo(()=>fromPlayer ? index.filter(({line})=>lyricTarget(line,synced,lyricsOffsetSec,durationSec)!==undefined) : [],
    [fromPlayer,index,synced,lyricsOffsetSec,durationSec]);
  const hits = useMemo(()=>{
    if(!browsing){
      const found=matchingPassages(index,key);
      return fromPlayer ? found.filter(({line})=>lyricTarget(line,synced,lyricsOffsetSec,durationSec)!==undefined) : found;
    }
    if(stamp==='invalid')return [];
    // Keep the phrase in context; +/- buttons move the window as well as the clock.
    const after=timed.findIndex(({line})=>line.startSec+lyricsOffsetSec>at);
    const from=Math.max(0,(after<0?timed.length:after)-2);
    return timed.slice(from,from+8).map(({i,line})=>({i,line,detail:undefined}));
  },[browsing,timed,stamp,index,key,fromPlayer,synced,lyricsOffsetSec,durationSec,at]);
  const hasTimedResult = hits.some(({line}) => lyricTarget(line, synced, lyricsOffsetSec, durationSec) !== undefined);
  const separateActions = !jump && hasTimedResult;
  const hint = hasTimedResult
    ? vi ? 'Chạm câu có mốc giờ để tua đến đó.' : 'Tap a timed line to seek.'
    : vi ? 'Chạm kết quả để đọc tại dòng đó.' : 'Tap a result to read from that line.';
  const clockHint = vi ? 'Nhập m:ss hoặc h:mm:ss, trước '+formatTimeSec(durationSec)+'.'
    : 'Enter m:ss or h:mm:ss before '+formatTimeSec(durationSec)+'.';
  const nudge = (by:number) => {
    setPreview(Math.min(lastSecond,Math.max(0,at+by)));
    setQuery('');
    Keyboard.dismiss();
  };
  return (
    <SheetModal visible onClose={onClose}
      title={moment!==undefined?(vi?'Lặp đoạn':'Loop a passage'):label} subtitle={moment===undefined?title:undefined} fontFamily={fontFamily}
      closeLabel={jump ? vi?'Đóng tìm đoạn nhạc':'Close passage search' : vi ? 'Đóng tìm trong lời' : 'Close lyric search'}>
      {jump&&moment!==undefined?<PassageView at={moment} valid={jump.valid} lyrics={lyrics}
        back={()=>showMoment(undefined)} fontFamily={fontFamily}/>:<KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[s.field,focused && {borderColor:palette.accent}]}>
          <Ionicons name="search-outline" size={20} color={UI.text2} />
          <TextInput ref={input} testID="lyrics-find-input" autoFocus={!jump} value={query}
            onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
            onChangeText={setQuery} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
            onSubmitEditing={Keyboard.dismiss} accessibilityLabel={label}
            placeholder={jump ? timed.length ? (vi?'Câu hát hoặc 1:23':'A line or 1:23') : (vi?'Mốc thời gian, ví dụ 1:23':'Time, e.g. 1:23')
              : vi ? 'Nhập một câu bạn nhớ' : 'Enter a line you remember'}
            placeholderTextColor={UI.text2} selectionColor={palette.accent}
            style={[s.input, { fontFamily }]} />
          {!!query && (
            <Tap style={s.clear} accessibilityRole="button" accessibilityLabel={vi ? 'Xóa từ tìm' : 'Clear query'}
              onPress={() => { setQuery(''); input.current?.focus(); }}>
              <Ionicons name="close-circle" size={19} color={UI.text2} />
            </Tap>
          )}
        </View>
        <FlatList key={browsing?'clock':'search-'+key} data={hits} keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: bottom + 16 }}
          keyExtractor={row => String(row.i)}
          ListHeaderComponent={<>
            {jump && browsing && stamp!=='invalid' && <View style={s.transport}>
              {([-1,0,1] as const).map(sign=> sign===0 ?
                <Tap key={sign} testID="passage-commit" accessibilityRole="button" style={s.confirm}
                  accessibilityLabel={(vi?'Tua đến ':'Seek to ')+formatTimeSec(at)} onPress={()=>jump.onSeek(at)}>
                  <Text style={s.cue}>{vi?'Tua đến':'Seek to'}</Text>
                  <Text style={s.time} accessibilityLiveRegion="polite">{formatTimeSec(at)}</Text>
                </Tap> :
                <Tap key={sign} testID={sign<0?'passage-back':'passage-forward'} accessibilityRole="button"
                  accessibilityLabel={sign<0 ? (vi?'Xem trước lùi 10 giây':'Preview 10 seconds earlier')
                    : (vi?'Xem trước thêm 10 giây':'Preview 10 seconds later')}
                  disabled={sign<0?!at:at>=lastSecond} style={[s.step,(sign<0?!at:at>=lastSecond)&&s.muted]}
                  onPress={()=>nudge(10*sign)}>
                  <Ionicons name={sign<0?'play-back':'play-forward'} size={17} color={UI.text}/>
                  <Text style={s.stepText}>{sign<0?'−10':'+10'} s</Text>
                </Tap>)}
            </View>}
            {jump&&browsing&&stamp!=='invalid'&&durationSec>=4&&<View style={s.shortcuts}>
              <Tap testID="passage-replay" accessibilityRole="button" style={s.shortcut}
                disabled={jump.anchor<1} onPress={()=>jump.onSeek(Math.max(0,jump.anchor-15))}>
                <Ionicons name="play-back-outline" size={18} color={UI.text2}/>
                <Text style={[s.link,{fontFamily},jump.anchor<1&&s.muted]}>{vi?'Lùi 15 giây':'Back 15 s'}</Text>
              </Tap>
              <Tap testID="passage-open-loop" accessibilityRole="button" style={s.shortcut}
                onPress={()=>{if(jump.valid()){Keyboard.dismiss();showMoment(at)}}}>
                <Ionicons name="repeat" size={19} color={UI.text2}/>
                <Text style={[s.link,{fontFamily}]}>{vi?'Lặp đoạn':'Loop a passage'}</Text>
                <Ionicons name="chevron-forward" size={13} color={UI.text2}/>
              </Tap>
            </View>}
            <View style={separateActions && s.actionHelp}>
            <Text style={separateActions ? s.count : s.info} accessibilityLiveRegion="polite">
              {stamp==='invalid'||(jump&&!timed.length) ? clockHint
                : browsing ? (vi ? 'Chạm một câu để tua đến đó.' : 'Tap a line to seek to it.')
                : !key ? (vi ? 'Bạn có thể gõ không dấu.' : 'You can leave out accents.')
                : !hits.length ? (vi ? 'Không tìm thấy câu này. Thử ít từ hơn.' : 'No matching lines. Try fewer words.')
                : (vi ? hits.length + ' kết quả' : hits.length + (hits.length === 1 ? ' match' : ' matches'))}
            </Text>
            {separateActions && <Text style={s.readHint}>{vi ? 'Chọn Đọc để không tua' : 'Read without seeking'}</Text>}
            </View>
          </>}
          ListFooterComponent={!browsing&&hits.length&&(jump||!hasTimedResult) ? <Text style={s.info}>{hint}</Text> : null}
          renderItem={({ item: { i, line, detail } }) => {
            const target = lyricTarget(line, synced, lyricsOffsetSec, durationSec);
            const marker = target === undefined ? (vi ? 'Dòng ' : 'Line ') + (i + 1) : formatTimeSec(target);
            const current = here===line;
            const split = !jump && target!==undefined;
            const result = (
              <Tap testID={'lyrics-hit-' + i} style={[s.row,browsing&&s.near,split&&s.hitContent]} accessibilityRole="button"
                accessibilityLabel={[current?(vi?'Mốc đang xem':'Preview position'):undefined,
                  split ? (vi?'Tua đến ':'Seek to ')+marker : marker, line.text, detail].filter(Boolean).join(', ')}
                accessibilityState={{selected:current}}
                accessibilityHint={target === undefined ? (vi ? 'Đọc từ đây' : 'Read from here')
                  : (vi ? 'Tua tới câu này' : 'Seek to this line')}
                onPress={() => jump ? target!==undefined && jump.onSeek(target) : onPick(i,target===undefined?'read':'seek')}>
                {!split && <Text style={[s.marker, { color:browsing&&!current?UI.text2:palette.accent }]}>{marker}</Text>}
                <View style={{ flex: 1 }}>
                  {split && <Text style={[s.seekLabel,{color:palette.accent}]}>{(vi ? 'Tua · ' : 'Seek · ')+marker}</Text>}
                  <Text style={[s.line, { fontFamily }, browsing&&!current&&s.quiet,current&&{color:palette.accent}]}>{line.text}</Text>
                  {!!detail && <Text style={s.detail} numberOfLines={2}>{detail}</Text>}
                </View>
                {!browsing&&!split&&<Ionicons name="chevron-forward" size={16} color={UI.text2} />}
              </Tap>
            );
            if(!split || jump)return result;
            return <View style={s.split}>
              {result}
              <Tap testID={'lyrics-read-hit-' + i} style={s.read} accessibilityRole="button"
                accessibilityLabel={(vi?'Đọc từ ':'Read from ')+marker+': '+line.text}
                accessibilityHint={vi?'Giữ nguyên vị trí phát của bài.':'Leave playback at its current position.'}
                onPress={()=>onPick(i,'read')}>
                <Text style={s.readLabel}>{vi?'Đọc':'Read'}</Text>
              </Tap>
            </View>;
          }} />
      </KeyboardAvoidingView>}
    </SheetModal>
  );
};

const s = themedSheet(() => ({
  shortcuts:{marginHorizontal:20,marginTop:4,flexDirection:'row',flexWrap:'wrap',alignItems:'center',
    justifyContent:'space-between',gap:6,borderBottomWidth:1,borderColor:UI.fg(.1),paddingBottom:4},
  shortcut:{minHeight:44,paddingHorizontal:2,gap:6,flexDirection:'row',alignItems:'center'},
  link:{fontSize:15,fontWeight:'500',color:UI.text,flexShrink:1},
  transport: {marginHorizontal:20, marginTop:18, gap:10, flexDirection:'row', alignItems:'center'},
  confirm: {flex:1, minHeight:68, borderRadius:16, backgroundColor:UI.fg(.075), alignItems:'center', paddingVertical:8, justifyContent:'center'},
  time: {color:UI.text,fontVariant:['tabular-nums'], fontSize:25, fontWeight:'600', letterSpacing:-.6},
  cue: {color:UI.text2,fontSize:13, fontWeight:'500', marginBottom:1},
  step: {minHeight:54, minWidth:52, alignItems:'center', justifyContent:'center', gap:4},
  stepText: {color:UI.text,fontSize:13,fontWeight:'500',fontVariant:['tabular-nums']},
  muted: {opacity:.35},
  near: {minHeight:48,paddingVertical:12,borderBottomWidth:0},
  quiet: {color:UI.text2,fontWeight:'400'},
  field: { flexDirection: 'row', alignItems: 'center', backgroundColor: UI.fg(0.08),
    paddingLeft: 11, borderWidth: 2, borderColor: 'transparent', borderRadius: 15, marginHorizontal: 20, marginTop: 8 },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 10, minHeight: 44, fontSize: 16, color: UI.text,
    ...(Platform.OS==='web' ? {outlineWidth:0} : {}) },
  clear: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  info: { marginHorizontal: 22, marginVertical: 16, fontSize: 14, lineHeight: 20, color: UI.text2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20,
    paddingVertical: 14, minHeight: 56, borderBottomWidth: 1, borderBottomColor: UI.fg(0.08) },
  actionHelp: {marginHorizontal:20,marginTop:16,marginBottom:6,flexDirection:'row',
    alignItems:'baseline',justifyContent:'space-between',flexWrap:'wrap',columnGap:10,rowGap:3},
  count: {fontSize:14,fontWeight:'600',color:UI.text},
  readHint: {fontSize:13,color:UI.text2,flexShrink:1},
  seekLabel: {fontSize:13,fontWeight:'600',fontVariant:['tabular-nums'],marginBottom:4},
  split: {flexDirection:'row',alignItems:'center',gap:10,marginHorizontal:20,
    borderBottomWidth:1,borderBottomColor:UI.fg(.08)},
  hitContent: {flex:1,minWidth:0,marginHorizontal:0,borderBottomWidth:0,paddingVertical:12},
  read: {minWidth:54,minHeight:44,paddingHorizontal:10,paddingVertical:4,
    justifyContent:'center',alignItems:'center',borderRadius:12,backgroundColor:UI.fg(.075)},
  readLabel: {color:UI.text,fontSize:13,fontWeight:'700'},
  marker: { minWidth: 46, maxWidth: '30%', fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  line: { fontSize: 17, fontWeight: '600', color: UI.text },
  detail: { marginTop: 4, fontSize: 14, color: UI.text2 },
}));
