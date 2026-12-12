import { copyTiming } from '../../services/lyrics/lyricWords';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { isLocalTrack, LocalLibrary, localPathOf } from '../../services/local/localLibrary';
import { loadLyricsDraftSnapshot, MAX_DRAFT_CHARS } from '../../services/lyrics/lyricsDrafts';
import { exactLyricsInfo, lyricsToLrc, readLyricsSource, savedLocalLyricsIds, useStoredLyrics } from '../../services/lyrics/lyricsStore';
import { lyricsFromText } from '../../services/lyrics/lyricsService';
import { foldDeviceText } from '../../services/search/deviceSearch';
import { useUi } from '../../theme/ui';
import type { Track } from '../../types/music';
import { Tap } from '../ui/Tap';

type Props = {
  destination: Track;
  ready: boolean;
  dirty: boolean;
  hasLyrics: boolean;
  onBack: () => void;
  onCopy: (value: string) => void;
};

function duration(t: Track) {
  if (t.durationEstimated || !t.durationSec) return '';
  const seconds = Math.round(t.durationSec);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
}

function difference(a: Track, b: Track) {
  return duration(a) && duration(b) ? Math.abs(a.durationSec - b.durationSec) : Infinity;
}

export function LyricsCopyPane({destination,ready,dirty,hasLyrics,onBack,onCopy}: Props) {
  const {prefs,palette,queue,likedTracks,playlists,history,downloads} = useHolySic();
  const vi = prefs.language === 'vi';
  const c = useUi();
  const local = useSyncExternalStore(LocalLibrary.subscribe, LocalLibrary.getState, LocalLibrary.getState);
  const version = useStoredLyrics();
  const [query,setQuery] = useState('');
  const [song,setSong] = useState<Track | null>(null);
  const [result,setResult] = useState<{saved:string;draft:string;error?:boolean} | null>(null);
  const [draft,setDraft] = useState(false);
  const [plain,setPlain] = useState(false);

  const sources = useMemo(() => {
    const items = new Map<string,Track>();
    const add = (t:Track) => {
      if (t && t.id !== destination.id && !t.isLive && !items.has(t.id)) items.set(t.id,t);
    };
    local.files.forEach(file => add(file.track));
    Object.values(downloads).forEach(item => add(item.track));
    queue.forEach(add);
    likedTracks.forEach(add);
    history.forEach(event => add(event.track));
    playlists.forEach(p => p.tracks.forEach(add));
    for (const id of savedLocalLyricsIds()) {
      add({id,title:id.split('/').pop()!.replace(/^lf:/,''),artist:'',durationSec:0,artworkUrl:'',source:'local'});
    }
    return [...items.values()].map(track => {
      const info = exactLyricsInfo(track.id);
      const path = isLocalTrack(track) ? localPathOf(track) : '';
      const saved = !!info && info.kind !== 'none';
      return {track,path,saved,delta:difference(track,destination),
        search:foldDeviceText([track.title,track.artist,path].join(' '))};
    }).sort((a,b) => Number(b.saved)-Number(a.saved) || a.delta-b.delta);
  },[local.files,downloads,queue,likedTracks,history,playlists,destination,version]);
  const rows = useMemo(() => {
    const parts = foldDeviceText(query).split(' ');
    return sources.filter(row => parts.every(part => row.search.includes(part)));
  },[sources,query]);

  useEffect(() => {
    if (!song) return;
    let live = true;
    Promise.all([readLyricsSource(song,destination.id),loadLyricsDraftSnapshot(song.id)])
      .then(([data,snapshot]) => {
        if (!live) return;
        const saved = data ? lyricsToLrc(data) : '';
        const pending = snapshot?.text || '';
        setDraft(!saved.trim());
        setResult({saved,draft:pending.trim() && pending !== saved ? pending : ''});
      }).catch(() => { if (live) setResult({saved:'',draft:'',error:true}); });
    return () => { live = false; };
  },[song,destination.id]);

  const raw = (draft ? result?.draft : result?.saved) || '';
  const data = useMemo(() => raw.length <= MAX_DRAFT_CHARS && raw.trim()
    ? lyricsFromText(raw,destination.durationSec,{keepUntimed:true}) : null,[raw,destination.durationSec]);
  const value = useMemo(() => {
    if (!song || !data?.synced) return raw;
    if (plain) return data.lines.map(line => line.text).join('\n');
    return copyTiming(raw,prefs.lyricsOffsets[song.id] || 0,prefs.lyricsOffsets[destination.id] || 0);
  },[song,data,raw,plain,prefs.lyricsOffsets,destination.id]);
  const back = () => {
    if (!song) return onBack();
    setSong(null);
    setResult(null);
    setPlain(false);
  };
  const label = (a:string,b:string) => vi ? a : b;
  const button = (title:string,selected:boolean,action:()=>void) =>
    <Tap accessibilityRole="button" accessibilityState={{selected}} onPress={action}
      style={[s.option,{borderColor:selected ? palette.accent : c.border}]}>
      <Text style={{color:selected ? palette.accent : c.text2,fontWeight:'600'}}>{title}</Text>
    </Tap>;
  const delta = song ? difference(song,destination) : Infinity;
  return <View style={{flex:1}}>
    <View style={s.row}>
      <Tap accessibilityRole="button" accessibilityLabel={label('Quay lại','Back')} onPress={back} style={s.back}>
        <Ionicons name="chevron-back" size={23} color={c.text}/>
      </Tap>
      <View style={{flex:1}}>
        <Text style={[s.title,{color:c.text}]}>{label('Lấy lời từ bài khác','Copy from another song')}</Text>
        <Text numberOfLines={1} style={{color:c.text2}}>{label('Cho bài ','For ')}{destination.title} · {duration(destination) || destination.artist}</Text>
      </View>
    </View>
    {!song ? <>
      <View style={[s.search,{borderColor:c.border}]}>
        <Ionicons name="search" size={18} color={c.text2}/>
        <TextInput value={query} onChangeText={setQuery} autoCorrect={false} style={{flex:1,color:c.text,fontSize:16}}
          placeholderTextColor={c.text3} placeholder={label('Tên bài, nghệ sĩ hoặc tên tệp','Song, artist or filename')} />
      </View>
      <FlatList data={rows} keyExtractor={item=>item.track.id} keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={{color:c.text2}}>{local.scanning ? '…' : label('Không tìm thấy bài khác trên máy.','No other songs found on this device.')}</Text>}
        renderItem={({item}) => <Tap accessibilityRole="button" onPress={()=>setSong(item.track)}
          style={[s.row,{borderBottomWidth:StyleSheet.hairlineWidth,borderColor:c.border}]}>
          <Ionicons name={item.saved?'document-text-outline':'musical-note'} color={item.saved?palette.accent:c.text2} size={19}/>
          <View style={{flex:1}}>
            <Text numberOfLines={1} style={[s.name,{color:c.text}]}>{item.track.title}</Text>
            <Text numberOfLines={1} ellipsizeMode="middle" style={{color:c.text2}}>
              {[item.track.artist,item.path].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <Text style={{color:item.delta<=1 ? palette.accent:c.text2}}>{duration(item.track)}</Text>
          <Ionicons name="chevron-forward" color={c.text3} size={16}/>
        </Tap>}/>
    </> : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:14,paddingBottom:20}}>
      <Text style={[s.title,{color:c.text}]}>{[song.title,song.artist,duration(song)].filter(Boolean).join(' · ')}</Text>
      {!result ? <ActivityIndicator color={palette.accent}/> : !data?.lines.length ?
        <Text style={{color:c.text2}}>{result.error || raw.length>MAX_DRAFT_CHARS ?
          label('Không đọc được bản lời đầy đủ.','Could not read the complete lyrics.') :
          label('Bài này chưa có lời trên máy.','No lyrics on this device for this song.')}</Text> :
        <>
          {result.draft && result.saved ? <View style={s.options}>
            {button(label('Đã lưu','Saved'),!draft,()=>setDraft(false))}
            {button(label('Bản nháp','Draft'),draft,()=>setDraft(true))}
          </View> : null}
          <Text style={{color:c.text2}}>{[draft ? label('Bản nháp','Draft') : '',data.lines.length+label(' dòng',' lines'),
            data.wordSynced ? label('Từng chữ','Word timing') : data.synced ? label('Từng câu','Line timing') : label('Lời thường','Plain text')].filter(Boolean).join(' · ')}</Text>
          {data.synced && <View style={s.options}>
            {button(label('Giữ thời gian','Keep timing'),!plain,()=>setPlain(false))}
            {button(label('Chỉ lấy chữ','Text only'),plain,()=>setPlain(true))}
          </View>}
          {data.synced && !plain && Number.isFinite(delta) && delta>2 &&
            <Text style={{color:c.text2}}>{label('Hai bài lệch ','Lengths differ by ')}{Math.round(delta)}{label(' giây. Kiểm tra lại trong Đồng bộ.',' s. Check the sync before saving.')}</Text>}
          <Text style={{fontSize:17,lineHeight:26,color:c.text}} numberOfLines={6}>{data.lines.slice(0,6).map(l=>l.text).join('\n')}</Text>
          {dirty || !ready || value.length>MAX_DRAFT_CHARS ?
            <Text style={{color:c.text2}}>{dirty ? label('Bài đích có bản nháp. Quay lại lưu hoặc bỏ nháp trước khi chép.','Save or discard the destination draft first.') :
              value.length>MAX_DRAFT_CHARS ? label('Lời quá dài để chép.','Lyrics too long to copy.') : label('Quay lại kiểm tra trạng thái bản nháp.','Check the destination draft first.')}</Text> :
            <>
              {hasLyrics && <Text style={{color:c.text2}}>{label('Lời hiện tại chỉ được thay khi bạn bấm Lưu trong Soạn lời.','Existing lyrics change only when you save in Write.')}</Text>}
              <Tap accessibilityRole="button" testID="lyrics-copy-use" onPress={()=>onCopy(value)}
                style={[s.option,{backgroundColor:palette.accent,borderColor:palette.accent}]}>
                <Text style={{fontWeight:'700',color:palette.onAccent}}>{label('Chép vào Soạn lời','Copy into editor')}</Text>
              </Tap>
            </>}
        </>}
      {result && <Tap accessibilityRole="button" onPress={back} style={s.back}><Text style={{color:palette.accent}}>{label('Chọn bài khác','Choose another song')}</Text></Tap>}
    </ScrollView>}
  </View>;
}

const s=StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:12},
  title:{fontSize:18,fontWeight:'700',marginBottom:3},
  name:{fontSize:16,fontWeight:'600',marginBottom:3},
  back:{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center'},
  search:{flexDirection:'row',gap:8,borderRadius:14,paddingHorizontal:12,alignItems:'center',minHeight:46,borderWidth:1,marginBottom:8},
  options:{flexDirection:'row',flexWrap:'wrap',gap:8},
  option:{minHeight:46,borderRadius:14,paddingHorizontal:14,justifyContent:'center',alignItems:'center',borderWidth:1},
});
