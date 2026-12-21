import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, Platform, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHolySic } from '../../context/HolySicContext';
import { foldLyric, indexPassages, lyricAt, lyricTarget, matchingPassages, parsePassageTime } from '../../services/lyrics/passage';
import { T as UI, themedSheet } from '../../theme/ui';
import { LyricsData } from '../../types/music';
import { formatTimeSec } from '../HolySicIcons';
import { SheetModal } from '../ui/SheetModal';
import {PassageView} from './PassageView';
import {nearbyPassages,passageKey,samePassage,validPassage,type Passage,type PassageBook} from '../../services/playback/listeningPassage';
import {getPassages} from '../../services/playback/passageStore';
import { Tap } from '../ui/Tap';
import {LyricsOffsetPanel,useOffsetPanel} from './LyricsOffsetPanel';

export { lyricTarget };

type Props = {title:string; fontFamily?:string; onClose:()=>void;stagePeek?:boolean} & (
  | {lyrics:LyricsData; jump?:undefined; onPick:(index:number, command:'seek'|'read')=>void}
  | {lyrics?:LyricsData; jump:{anchor:number; valid:()=>boolean; onSeek:(seconds:number)=>void;beginAlignment?:()=>boolean}; onPick?:undefined}
);

// Only mounted while searching. Neither the index nor the query leaves this sheet.
// The Player entry point previews a destination; the lyrics pane also permits
// plain-text reading. No query, preview or +/- gesture ever changes playback.
export const LyricsFinder = ({ lyrics, title, fontFamily, onClose, onPick, jump,stagePeek }:Props) => {
  const {prefs,palette,ambient,lyricsOffsetSec,durationSec,currentTrack,resolvedStream,downloads,queuePlaybackToken,isPlaying}=useHolySic();
  const vi=prefs.language==='vi';
  const {height,width,fontScale}=useWindowDimensions();
  const {bottom,left,right}=useSafeAreaInsets();
  const wide=height<455&&width-left-right>=500&&fontScale<=1.2;
  const backDoor=useRef<View>(null);
  const loopDoor=useRef<View>(null);
  const [moment,showMoment]=useState<{anchor:number;initial?:Passage;savedFirst?:boolean}>();
  const safeKey=jump&&currentTrack?passageKey(currentTrack,resolvedStream,downloads):undefined;
  const turn=jump?queuePlaybackToken():undefined;
  const syncSource=stagePeek&&jump?.beginAlignment&&jump.valid()&&lyrics?.synced&&!currentTrack?.isLive?lyrics:null;
  const delay=useOffsetPanel(syncSource,turn??-1);
  const delayButton=useRef<View>(null);
  const restoreDelayFocus=useRef(false);
  const closeDelay=()=>{restoreDelayFocus.current=true;delay.close()};
  useLayoutEffect(()=>{
    if(delay.active||!restoreDelayFocus.current)return;
    restoreDelayFocus.current=false;
    if(Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>delayButton.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[delay.active]);
  const bookOwner=useMemo(()=>safeKey?{key:safeKey,turn}:undefined,[safeKey,turn]);
  const activeBook=useRef(bookOwner);
  activeBook.current=bookOwner;
  const [book,setBook]=useState<{owner:NonNullable<typeof bookOwner>;value:PassageBook}>();
  const checking=useRef<object|undefined>(undefined);
  const [checkingSaved,setCheckingSaved]=useState(false);
  const [savedNotice,setSavedNotice]=useState(false);
  const returning=useRef<Passage|'all'|'loop'|undefined>(undefined);
  const allSavedFocus=useRef<View>(null);
  const bookmarkFocus=useRef(new Map<string,View>()).current;
  const bookmarkId=(range:Passage)=>range.start+'-'+range.end;
  const bookEnd=useRef(Math.floor(durationSec-1));
  bookEnd.current=Math.floor(durationSec-1);
  useLayoutEffect(()=>{
    activeBook.current=bookOwner;
    checking.current=undefined;
    setCheckingSaved(false);
    setSavedNotice(false);
    return ()=>{
      if(activeBook.current===bookOwner)activeBook.current=undefined;
    };
  },[bookOwner]);
  // Read only this actually playing local copy. Reopen after an edit, never
  // guess a different download by title or reuse a previous recording's book.
  useEffect(()=>{
    if(!bookOwner||moment)return;
    let current=true;
    void getPassages(bookOwner.key).then(value=>{
      if(current&&activeBook.current===bookOwner)setBook({owner:bookOwner,value});
    },()=>{
      if(current&&activeBook.current===bookOwner)setBook(undefined);
    });
    return ()=>{current=false};
  },[bookOwner,moment]);
  useLayoutEffect(()=>{
    if(!moment&&returning.current&&Platform.OS==='web'){
      const destination=returning.current;
      returning.current=undefined;
      const frame=requestAnimationFrame(()=>{
        if(destination==='all')allSavedFocus.current?.focus();
        else if(destination==='loop')loopDoor.current?.focus();
        else bookmarkFocus.get(bookmarkId(destination))?.focus();
      });
      return ()=>cancelAnimationFrame(frame);
    }
  },[moment,bookmarkFocus]);
  async function useSaved(range:Passage,loop:boolean){
    if(!jump||!bookOwner||!jump.valid()||checking.current||
       activeBook.current!==bookOwner||!validPassage(range,bookEnd.current))return;
    const request={};checking.current=request;setCheckingSaved(true);setSavedNotice(false);
    try {
      const value=await getPassages(bookOwner.key);
      if(activeBook.current!==bookOwner||checking.current!==request||!jump.valid())return;
      if(!validPassage(range,bookEnd.current)||!value.items.some(entry=>samePassage(entry,range))){
        setBook({owner:bookOwner,value});setSavedNotice(true);return;
      }
      Keyboard.dismiss();
      if(loop){
        returning.current=range;
        showMoment({anchor:range.start,initial:range});
      }else jump.onSeek(range.start);
    }catch{
      if(activeBook.current===bookOwner&&jump.valid())setSavedNotice(true);
    }finally{
      if(checking.current===request){
        checking.current=undefined;
        if(activeBook.current===bookOwner)setCheckingSaved(false);
      }
    }
  }
  const [query, setQuery] = useState('');
  const [focused,setFocused] = useState(false);
  const [preview, setPreview] = useState(Math.floor(jump?.anchor??0));
  const input = useRef<TextInput>(null);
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
  const verifiedBook=book?.owner===bookOwner?book?.value:undefined;
  const savedRanges=useMemo(()=>verifiedBook&&jump&&Number.isFinite(durationSec)
    ?nearbyPassages(verifiedBook,jump.anchor,Math.floor(durationSec-1)):[],
    [verifiedBook,jump?.anchor,durationSec]);
  const savedCount=verifiedBook?.items.filter(item=>validPassage(item,Math.floor(durationSec-1))).length??0;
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
  const back=delay.active?closeDelay:moment?()=>showMoment(undefined):onClose;
  useLayoutEffect(()=>{
    if(!moment||Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>backDoor.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[moment]);
  return (
    <SheetModal visible onClose={back} closeButton={{
      back:!!delay.active||!!moment, ref:backDoor,
      testID:moment?'passage-back-to-search':delay.active?'passage-back-to-finder':undefined,
    }}
      peek={stagePeek?(delay.active?'controls':moment?'roomy':'brief'):undefined} still={stagePeek&&(ambient.reduceMotion||prefs.motionFx==='off')}
      title={delay.active?(vi?'Căn lúc chữ hiện':'Align subtitles'):moment!==undefined?(vi?'Lặp đoạn':'Loop a passage'):label}
      subtitle={moment===undefined||wide?title:undefined} fontFamily={fontFamily}
      closeLabel={delay.active||moment?(vi?'Quay lại tìm đoạn nhạc':'Back to passage search'):
        jump ? vi?'Đóng tìm đoạn nhạc':'Close passage search' : vi ? 'Đóng tìm trong lời':'Close lyric search'}>
      {delay.active?<View style={s.embeddedDelay}>
        <Text style={s.delayHint}>{vi?'Chỉ đổi lời của bản đang nghe, không đổi độ trễ hình.':
          'Applies to this recording’s lyrics, not video timing.'}</Text>
        <LyricsOffsetPanel selection={delay.active} move={delay.move} onClose={closeDelay} embedded/>
      </View>:jump&&moment!==undefined?<PassageView at={moment.anchor} initial={moment.initial} savedFirst={moment.savedFirst} valid={jump.valid} lyrics={lyrics}
        compact={wide} fontFamily={fontFamily}/>:<View style={{flex:1}}>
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
        <FlatList automaticallyAdjustKeyboardInsets key={browsing?'clock':'search-'+key} data={hits} keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: bottom + 16 }}
          keyExtractor={row => String(row.i)}
          ListHeaderComponent={<>
            {jump && browsing && stamp!=='invalid' && <View style={wide?s.shortTools:undefined}>
            <View style={[s.transport,wide&&s.inlineTransport]}>
              {([-1,0,1] as const).map(sign=> sign===0 ?
                <Tap key={sign} testID="passage-commit" accessibilityRole="button" style={[s.confirm,wide&&s.shortConfirm]}
                  accessibilityLabel={(vi?'Tua đến ':'Seek to ')+formatTimeSec(at)} onPress={()=>jump.onSeek(at)}>
                  <Text style={s.cue}>{vi?'Tua đến':'Seek to'}</Text>
                  <Text style={[s.time,wide&&s.inlineTime]} accessibilityLiveRegion="polite">{formatTimeSec(at)}</Text>
                </Tap> :
                <Tap key={sign} testID={sign<0?'passage-back':'passage-forward'} accessibilityRole="button"
                  accessibilityLabel={sign<0 ? (vi?'Xem trước lùi 10 giây':'Preview 10 seconds earlier')
                    : (vi?'Xem trước thêm 10 giây':'Preview 10 seconds later')}
                  disabled={sign<0?!at:at>=lastSecond} style={[s.step,wide&&s.inlineStep,(sign<0?!at:at>=lastSecond)&&s.muted]}
                  onPress={()=>nudge(10*sign)}>
                  <Ionicons name={sign<0?'play-back':'play-forward'} size={17} color={UI.text}/>
                  <Text style={s.stepText}>{sign<0?'−10':'+10'} s</Text>
                </Tap>)}
            </View>
            {durationSec>=4&&<View style={[s.shortcuts,wide&&s.inlineShortcuts]}>
              <Tap testID="passage-replay" accessibilityRole="button" style={s.shortcut}
                disabled={jump.anchor<1} onPress={()=>jump.onSeek(Math.max(0,jump.anchor-15))}>
                <Ionicons name="play-back-outline" size={18} color={UI.text2}/>
                <Text style={[s.link,{fontFamily},jump.anchor<1&&s.muted]}>{vi?'Lùi 15 giây':'Back 15 s'}</Text>
              </Tap>
              <Tap ref={loopDoor} testID="passage-open-loop" accessibilityRole="button" style={s.shortcut}
                onPress={()=>{if(jump.valid()){Keyboard.dismiss();returning.current='loop';showMoment({anchor:at})}}}>
                <Ionicons name="repeat" size={19} color={UI.text2}/>
                <Text style={[s.link,{fontFamily}]}>{vi?'Lặp đoạn':'Loop a passage'}</Text>
                <Ionicons name="chevron-forward" size={13} color={UI.text2}/>
              </Tap>
              {syncSource&&<Tap ref={delayButton} testID="passage-open-lyric-offset" accessibilityRole="button"
                accessibilityHint={vi?'Không chỉnh hình của MV':'Does not adjust the video'}
                style={s.shortcut} onPress={()=>{if(jump.beginAlignment?.()){Keyboard.dismiss();delay.toggle(isPlaying,lyricsOffsetSec)}}}>
                <Ionicons name="timer-outline" size={18} color={UI.text2}/>
                <Text style={[s.link,{fontFamily}]}>{vi?'Căn lời':'Align lyrics'}</Text>
              </Tap>}
            </View>}
            </View>}
            {jump&&!key&&!!savedRanges.length&&<View testID="passage-saved-quick" style={s.savedTray}>
              <View style={s.savedHead}>
                <Text accessibilityRole="header" style={[s.savedKicker,{color:palette.accent}]}>
                  {vi?'ĐOẠN ĐÃ LƯU':'SAVED PASSAGES'}
                </Text>
                {savedCount>savedRanges.length&&<Tap ref={allSavedFocus} testID="passage-saved-all"
                  accessibilityRole="button" accessibilityLabel={vi?`Xem cả ${savedCount} đoạn đã lưu`:`See all ${savedCount} saved passages`}
                  style={s.savedAll} feedback="opacity" onPress={()=>{
                    if(!jump.valid()||!bookOwner||activeBook.current!==bookOwner||checking.current)return;
                    Keyboard.dismiss();returning.current='all';showMoment({anchor:at,savedFirst:true});
                  }}>
                  <Text style={[s.link,{fontFamily}]}>{vi?`Xem cả ${savedCount}`:`See all ${savedCount}`}</Text>
                  <Ionicons name="chevron-forward" size={13} color={UI.text2}/>
                </Tap>}
              </View>
              {savedRanges.map((range,i)=>{
                const time=formatTimeSec(range.start)+' – '+formatTimeSec(range.end);
                const words=synced&&lyrics?lyricAt(lyrics.lines,range.start,lyricsOffsetSec)?.text:undefined;
                const id=bookmarkId(range);
                return <View key={id} style={s.savedRow}>
                  <Tap testID={'passage-saved-seek-'+i} accessibilityRole="button"
                    accessibilityLabel={(vi?'Tua đến đoạn đã lưu ':'Seek to saved passage ')+time+(words?', '+words:'')}
                    disabled={checkingSaved} style={s.savedGo} feedback="opacity"
                    onPress={()=>void useSaved(range,false)}>
                    <Ionicons name="bookmark-outline" size={16} color={palette.accent}/>
                    <View style={s.savedWords}>
                      <Text style={s.savedTime}>{time}</Text>
                      {!!words&&<Text style={[s.savedLyric,{fontFamily}]} numberOfLines={1}>{words}</Text>}
                    </View>
                  </Tap>
                  <Tap ref={node=>{if(node)bookmarkFocus.set(id,node);else bookmarkFocus.delete(id)}}
                    testID={'passage-saved-edit-'+i} accessibilityRole="button"
                    accessibilityLabel={(vi?'Mở vòng lặp đoạn ':'Open loop for ')+time}
                    disabled={checkingSaved} style={s.savedEdit} feedback="opacity"
                    onPress={()=>void useSaved(range,true)}>
                    <Ionicons name="repeat" size={19} color={palette.accent}/>
                  </Tap>
                </View>;
              })}
            </View>}
            {savedNotice&&jump&&!key&&<Text accessibilityLiveRegion="polite" style={s.savedNotice}>
              {vi?'Đoạn đã đổi hoặc chưa đọc được. Chọn lại nhé.':'The saved passage changed or could not be read. Choose again.'}
            </Text>}
            <View style={separateActions && s.actionHelp}>
            <Text style={separateActions?s.count:[s.info,wide&&jump&&s.shortInfo]} accessibilityLiveRegion="polite">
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
      </View>}
    </SheetModal>
  );
};

const s = themedSheet(() => ({
  savedTray:{marginHorizontal:20,marginTop:10,paddingTop:8,paddingHorizontal:8,borderRadius:14,backgroundColor:UI.fg(.055)},
  savedHead:{minHeight:24,flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap'},
  savedKicker:{fontWeight:'800',fontSize:10,letterSpacing:.9,paddingHorizontal:5,flexShrink:1},
  savedAll:{minHeight:44,paddingHorizontal:8,flexDirection:'row',alignItems:'center',gap:4},

  savedRow:{flexDirection:'row',alignItems:'stretch',gap:4,borderBottomWidth:1,borderColor:UI.fg(.06)},
  savedGo:{flex:1,minWidth:0,minHeight:44,flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:5,paddingVertical:4},
  savedWords:{flex:1,minWidth:0},
  savedTime:{fontSize:15,color:UI.text,fontWeight:'700',fontVariant:['tabular-nums']},
  savedLyric:{fontSize:12,color:UI.text2,marginTop:2},
  savedEdit:{minWidth:44,minHeight:44,justifyContent:'center',alignItems:'center'},
  savedNotice:{marginHorizontal:20,marginTop:6,fontSize:13,color:UI.text2},
  embeddedDelay:{flex:1,minHeight:0,paddingHorizontal:16,paddingBottom:10,gap:7},
  delayHint:{color:UI.text2,fontSize:13},
  shortcuts:{marginHorizontal:20,marginTop:4,flexDirection:'row',flexWrap:'wrap',alignItems:'center',
    justifyContent:'space-between',gap:6,borderBottomWidth:1,borderColor:UI.fg(.1),paddingBottom:4},
  shortcut:{minHeight:44,paddingHorizontal:2,gap:6,flexDirection:'row',alignItems:'center'},
  link:{fontSize:15,fontWeight:'500',color:UI.text,flexShrink:1},
  shortTools:{marginHorizontal:20,marginTop:8,flexDirection:'row',alignItems:'center',gap:10},
  inlineTransport:{flex:1,minWidth:208,maxWidth:255,marginHorizontal:0,marginTop:0,gap:4},
  shortConfirm:{minHeight:48,paddingVertical:4,borderRadius:12},
  inlineTime:{fontSize:22},
  inlineStep:{minHeight:44,minWidth:44,gap:1},
  inlineShortcuts:{flex:1,justifyContent:'flex-start',columnGap:12,rowGap:0,
    marginHorizontal:0,marginTop:0,paddingBottom:0,borderBottomWidth:0},
  shortInfo:{marginTop:9,marginBottom:3,fontSize:13},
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
