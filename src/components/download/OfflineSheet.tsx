import { Ionicons } from '@expo/vector-icons';
import React, {useEffect, useMemo, useState, useRef} from 'react';
import {FlatList, Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useHolySic} from '../../context/HolySicContext';
import {isVideoSong, mvChoiceOf, warmVideoCache} from '../../services/video/videoService';
import {useOfflineTasks} from './useOfflinePlan';
import {openMvOptions} from '../video/MvOptionsSheet';
import {deviceArtwork,privateDeviceTrack} from '../../services/audio/devicePlayback';
import {useDownloadJob} from '../../services/download/downloadJobs';
import {currentDownloadCopies, sameAudio} from '../../services/download/downloadRecord';
import {assets, bulkRetryable, complete, needsRetry, OfflineQueue, ownsCopy, running, stoppable,
  type Asset, type OfflineTask, type Step} from '../../services/download/offlinePlan';
import {hasLyricsSource} from '../../services/lyrics/lyricsSources';
import {readOfflineLyrics, storedLyricsInfo, useStoredLyrics, type OfflineLyricsState} from '../../services/lyrics/lyricsStore';
import {ANY_ORIENTATION} from '../../services/ui/orientations';
import {MvCache, useMvCache, useMvTransfer} from '../../services/video/mvCache';
import {useUi, useThemedStyles, type UiColors} from '../../theme/ui';
import type {DownloadedTrackMeta} from '../../types/music';
import {ArtworkImage} from '../ArtworkImage';
import {Tap} from '../ui/Tap';
import {useCheckedKeys} from '../ui/useCheckedKeys';
import {transferLabel, videoEstimate} from './transferLabel';
import {recordingYear} from '../../services/playback/recordingTime';

type Copy = DownloadedTrackMeta;
type Option = Exclude<Asset,'audio'>;
const options: Option[] = ['lyrics','cover','mv'];
const names = {audio:['Nhạc','Audio'],cover:['Bìa','Cover'],lyrics:['Lời','Lyrics'],mv:['MV','Video']};
const paused=(t:OfflineTask)=>Object.values(t.parts).includes('paused');
const status: Record<Step, [string,string]> = {
  done:['Đã lưu','Saved'], timed:['Khớp thời gian','Synced'], plain:['Lời thường','Plain text'],
  edited:['Đã chỉnh','Edited'], excluded:['Giữ nguyên','Unchanged'], missing:['Chưa tìm thấy','Not found'],
  sources:['Chưa bật nguồn lời','No lyric sources enabled'],
  unreadable:['Không đọc được','Unreadable'], failed:['Chưa lưu được','Save failed'], offline:['Mất mạng','Offline'],
  wifi:['Cần xác nhận Wi-Fi','Wi-Fi not confirmed'], quality:['Đổi độ nét lưu','Try another quality'],
  picked:['Đã chọn MV · Chưa tải','Video selected · Not saved'],
  none:['Cần chọn MV','Pick a video'], hls:['Chỉ phát trực tuyến','Stream only'],
  cancelled:['Đã dừng','Stopped'], changed:['Bản tải đã đổi','Copy changed'],
  paused:['Tạm ngưng','Paused'],
  queued:['Chờ lượt','Queued'], busy:['Đang lấy…','Retrieving…'], committing:['Đang lưu…','Saving…'],
  waiting:['Chờ tải nhạc','Needs audio'], stopping:['Đang dừng…','Stopping…'],
};
/** This control owns its subscription: the album list does not receive byte ticks. */
export function OfflineHub({vi, compact, empty, onPress}: {
  vi:boolean; compact:boolean; empty:boolean; onPress:(history:boolean)=>void;
}) {
  const tasks = useOfflineTasks();
  const c=useUi(),s=useThemedStyles(styles);
  const active=tasks.filter(running).length;
  const {downloads,palette,isOnline}=useHolySic();
  const interrupted=tasks.filter(t=>ownsCopy(t,downloads[t.track.id])&&needsRetry(t)).length;
  const pausedCount=tasks.filter(t=>ownsCopy(t,downloads[t.track.id])&&paused(t)).length;
  const label=active?(vi?'Hàng tải · ':'Transfers · ')+active:pausedCount?(vi?'Tải dở · ':'Paused · ')+pausedCount:interrupted?(vi?'Xem lại · ':'Check · ')+interrupted:
    tasks.length?(vi?'Lượt tải':'Transfers'):isOnline?(vi?'Bổ sung':'Add extras'):(vi?'Phần đã lưu':'Saved extras');
  if(empty&&!tasks.length)return null;
  const hint=tasks.length?(vi?'Xem trạng thái các lượt tải.':'View transfer status.'):
    isOnline?(vi?'Chọn lời, bìa hoặc MV để bổ sung.':'Choose lyrics, artwork or videos to add.'):
      (vi?'Kiểm tra lời, bìa và MV đã lưu trên máy.':'Check what lyrics, artwork and videos are saved.');
  return <Tap testID="offline-hub" accessibilityRole="button" accessibilityLabel={label}
    accessibilityHint={hint}
    style={[s.hub,compact&&s.compactHub]} onPress={()=>onPress(!!tasks.length)}>
    <Ionicons name={active?'cloud-download-outline':interrupted?'alert-circle-outline':tasks.length?'time-outline':
      isOnline?'download-outline':'file-tray-outline'}
      size={compact?19:17} color={active||interrupted?palette.accent:c.icon}/>
    {!compact&&<Text style={s.hubText}>{label}</Text>}
    {compact&&!!(active||pausedCount||interrupted)&&<Text numberOfLines={1} maxFontSizeMultiplier={1.25}
      style={[s.hubCount,{color:active||interrupted?palette.accent:c.text}]}>{Math.min(99,active||pausedCount||interrupted)}</Text>}
  </Tap>;
}

// The inspector already presents each result. Do not announce it again
// behind a native modal or cover the back button with the same summary.
let inspectors=0;
export const viewingTransfers=()=>inspectors>0;

type Props={copies: readonly Copy[]; history?:boolean; preset?:'lyrics'; onClose:()=>void; onQueued?:()=>void};
export function OfflineSheet({copies:selection,history=false,preset,onClose,onQueued}:Props) {
  const tasks=useOfflineTasks();
  const {prefs,palette,isOnline,downloads,haptic,ambient}=useHolySic();
  const vi=prefs.language==='vi',i=vi?0:1;
  const c=useUi(),s=useThemedStyles(styles);
  const checkedKeys=useCheckedKeys();
  const q=prefs.mvSaveQuality||prefs.videoQuality||720;
  const quality=prefs.videoWifiOnly?' · Wi-Fi':'';
  const insets=useSafeAreaInsets();
  const {height,width,fontScale}=useWindowDimensions();
  const short=height<450;
  const wide=short&&width-insets.left-insets.right>=510&&fontScale<=1.2;
  const savedLabel=isOnline?(vi?'Bổ sung':'Add extras'):(vi?'Phần đã lưu':'Saved extras');
  const historyLabel=vi?'Lượt tải':'Transfers';
  const [recent,setRecent]=useState(history);
  React.useLayoutEffect(()=>{
    if(!recent)return;
    inspectors++;
    return ()=>{inspectors--;};
  },[recent]);
  const [scope,setScope]=useState<ReadonlySet<string>|null>(null);
  const [lyrics,setLyrics]=useState(new Map<string,OfflineLyricsState>());
  const source=hasLyricsSource(prefs.lyricsSources);
  const [flags,setFlags]=useState({cover:preset!=='lyrics',lyrics:true,mv:false});
  const [notice,setNotice]=useState('');
  // Selection is a snapshot of exact recordings. Rebase metadata only for
  // those identities as artwork commits, never for a replacement or deletion.
  const copies=useMemo(()=>selection.map(m=>{
    const updated=downloads[m.track.id];
    return sameAudio(m,updated)?updated:m;
  }),[selection,downloads]);
  const version=useStoredLyrics();
  const checks=useRef(new Map<string, {stamp:string;state:OfflineLyricsState}>());
  useMvCache();
  useEffect(()=>{
    if(recent){checks.current.clear();return;}
    let live=true;
    void (async()=>{
      const map=new Map<string,OfflineLyricsState>();
      await Promise.all([MvCache.ready(),warmVideoCache()]);
      // Small batches keep the sheet responsive for long offline libraries.
      // One lyric commit must not trigger a disk scan of the whole library.
      const inspect=selection.map(({track})=>{
        const stamp=JSON.stringify(storedLyricsInfo(track));
        const known=checks.current.get(track.id);
        if(known?.stamp===stamp)map.set(track.id,known.state);
        return {track,stamp};
      }).filter(({track})=>!map.has(track.id));
      if(!inspect.length&&live)setLyrics(map);
      for(let start=0;live&&start<inspect.length;start+=8){
        const group=inspect.slice(start,start+8);
        const states=await Promise.all(group.map(m=>readOfflineLyrics(m.track)));
        if(!live)return;
        group.forEach(({track,stamp},j)=>{
          checks.current.set(track.id,{stamp,state:states[j]});
          map.set(track.id,states[j]);
        });
        setLyrics(new Map(map));
        if(start+8<inspect.length)await new Promise(r=>setTimeout(r,0));
      }
    })();
    return ()=>{live=false;};
  },[selection,recent,version]);
  const checked=lyrics.size===copies.length;
  // Count candidates and form the batch from the same local snapshot. A
  // source lookup for a track need not be repeated for the count and footer.
  const counts={lyrics:0,cover:0,mv:0};
  const pending:{m:Copy;parts:Option[]}[]=[];
  if(!recent)for(const m of copies){
    const task=OfflineQueue.get(m.track.id);
    if(task&&running(task)||m.ambiguousLegacy)continue;
    const eligible:Option[]=[];
    if(source&&lyrics.get(m.track.id)==='missing')eligible.push('lyrics');
    if(!m.artworkLocalUri)eligible.push('cover');
    if(!MvCache.byTrack(m.track.id)){
      const picked=mvChoiceOf(m.track)?.id;
      if(picked!==null&&(!privateDeviceTrack(m.track)||!!picked))eligible.push('mv');
    }
    eligible.forEach(a=>{counts[a]++});
    const parts=eligible.filter(a=>flags[a]);
    if(parts.length)pending.push({m,parts});
  }
  const rows=useMemo(()=>tasks.filter(t=>!scope||scope.has(t.track.id)),[tasks,scope]);
  const active=rows.filter(running).length;
  const retry=rows.filter(t=>ownsCopy(t,downloads[t.track.id])&&needsRetry(t)).length;
  const pausedCount=rows.filter(t=>ownsCopy(t,downloads[t.track.id])&&paused(t)).length;
  const retryBatch=rows.filter(t=>ownsCopy(t,downloads[t.track.id])&&bulkRetryable(t));
  const now=rows.filter(t=>Object.values(t.parts).some(p=>p==='busy'||p==='committing'||p==='stopping')).length;
  const queued=active-now;
  const canStop=rows.some(stoppable);
  const [inspect,setInspect]=useState<ReadonlySet<string>|null>(null);
  const twoViews=!!copies.length&&!!tasks.length;
  const savedTab=useRef<View>(null), historyTab=useRef<View>(null);
  const chooseView=(historyView:boolean)=>{
    if(historyView===recent)return;
    setScope(null);setInspect(null);setNotice('');setLyrics(new Map());setRecent(historyView);
  };
  const shown=inspect?rows.filter(t=>inspect.has(t.track.id)):rows;
  const review=Math.max(0,retry-pausedCount);
  const transferFacts=[
    now?(vi?'Đang tải '+now+' bài':now+' in progress'):'',
    queued?(vi?queued+' chờ lượt':queued+' queued'):'',
    pausedCount?(vi?pausedCount+' bài tải dở':pausedCount+' unfinished'):'',
    review?(vi?review+' cần xem lại':review+' to review'):'',
  ].filter(Boolean);
  const subtitle=recent?(transferFacts.length?transferFacts.join(' · '):rows.length+(vi?' lượt tải':' transfers')):
    copies.length+(vi?isOnline?' bài có sẵn · Không tải lại nhạc':' bài tải trên máy':
      isOnline?' saved · Audio stays in place':' downloads on this device');
  const start=()=>{
    if(!isOnline||!checked||!pending.length)return;
    const live=currentDownloadCopies(downloads,copies.map(m=>m.track.id),copies);
    if(!live){setNotice(vi?'Bản tải đã thay đổi. Hãy chọn lại.':'Downloads changed. Select again.');return;}
    const attempted=new Set<string>();
    for(const {m,parts} of pending){
      const copy=downloads[m.track.id];
      if(OfflineQueue.add(copy.track,parts,q,copy))attempted.add(m.track.id);
    }
    if(!attempted.size){setNotice(vi?'Đã có trong hàng tải.':'Already queued.');return;}
    haptic('medium');setNotice('');setScope(attempted);setInspect(null);setRecent(true);onQueued?.();
  };
  const action=(label:string,run:()=>void,testID:string,enabled=true,primary=false)=>
    <Tap accessibilityRole="button" accessibilityState={{disabled:!enabled}} disabled={!enabled}
      testID={testID} style={[s.button,primary&&{backgroundColor:palette.accent},!enabled&&s.disabled]} onPress={run}>
      <Text style={[s.bold,s.center,primary&&{color:palette.onAccent}]}>{label}</Text>
    </Tap>;
  const option=(a:Option)=>{
    const n=counts[a];
    const available=checked&&n>0;
    const title={lyrics:vi?'Lời bài hát':'Lyrics',cover:vi?'Ảnh bìa & thông tin':'Artwork & details',mv:vi?'Video âm nhạc':'Music video'}[a];
    const desc={lyrics:vi?'Giữ lời đã sửa và bản nháp.':'Keeps edits and drafts.',
      cover:vi?'Đọc thẻ nhạc trước khi tìm bìa.':'Checks audio tags before looking up artwork.',
      mv:(vi?'Tối đa ':'Up to ')+q+'p'+quality+' · '+(vi?'mỗi lần một MV':'one video at a time')}[a];
    const hint=a==='lyrics'&&!source?(vi?'Bật nguồn trong Cài đặt › Lời bài hát.':'Enable a source in Settings › Lyrics.'):!checked?(vi?'Đang kiểm tra…':'Checking…'):n?
      (vi?n+' bài còn thiếu':n+' missing')+' · '+desc:(vi?'Không còn mục cần tải':'Nothing to add');
    const shortHint=!available?hint:
      (vi?n+' bài còn thiếu':n+' missing')+(a==='mv'?' · ≤'+q+'p'+quality:'');
    const icon=a==='lyrics'?'text-outline':a==='cover'?'image-outline':'film-outline';
    const mark=<Ionicons name={!available?'remove-outline':flags[a]?'checkmark-circle':'ellipse-outline'} size={21}
      color={available&&flags[a]?palette.accent:c.text3}/>;
    return <Tap key={a} testID={'offline-'+a} accessibilityRole="checkbox" accessibilityLabel={title}
      accessibilityHint={hint} aria-checked={available&&flags[a]} aria-disabled={!available} disabled={!available} accessibilityState={{checked:available&&flags[a],disabled:!available}}
      onPress={()=>{haptic('selection');setFlags(old=>({...old,[a]:!old[a]}))}}
      style={[s.option,wide&&s.shortOption]}>
      {wide?<><View style={s.optionTitle}>
        <Ionicons color={c.icon} name={icon} size={16}/>
        <Text style={[s.bold,s.shortOptionName]}>{title}</Text>
        {mark}
      </View>
      <Text style={[s.hint,s.shortOptionHint]}>{shortHint}</Text></>:
        <>
          <Ionicons color={c.icon} name={icon} size={20}/>
          <View style={s.expand}><Text style={s.bold}>{title}</Text><Text style={s.hint}>{hint}</Text></View>
          {mark}
        </>}
    </Tap>;
  };
  const offering=!recent&&checked&&options.some(a=>counts[a]>0);
  const awaitingChoice=rows.some(t=>ownsCopy(t,downloads[t.track.id])&&t.parts.mv==='picked');
  const pendingMv=pending.filter(x=>x.parts.includes('mv')).length;
  const estimate=pendingMv?(vi?'Ước tính ':'About ')+videoEstimate(q,pendingMv)+
      (vi?' nếu mỗi MV dài 4 phút.':' for 4-minute videos.'):'';
  const offline=recent&&pausedCount?(vi?'Kết nối lại rồi chọn Tiếp tục.':'Reconnect before resuming.'):
    recent&&retry?(vi?'Kết nối lại rồi chọn Thử lại.':'Reconnect before retrying.'):
    recent?(vi?'Đang xem các phần đã lưu trên máy.':'Showing saved items on this device.'):
      (vi?'Kết nối mạng để tải phần còn thiếu.':'Connect to download any missing extras.');
  const caption=notice||(!isOnline?offline:recent?
    active?(vi?'Cứ chuyển bài. Giữ HolySic mở khi tải.':'Switch songs freely. Keep HolySic open while saving.'):
    awaitingChoice?(vi?'Chọn MV chưa tải tệp. Bấm Tải MV để lưu.':'Selecting a video does not save it. Tap Save to download.'):
    pausedCount?(vi?'Ứng dụng đã mở lại. Tiếp tục sẽ tải từ đầu phần chưa xong.':'App reopened. Resume restarts unfinished files only.'):
    retry?(vi?'Thử lại từ đầu phần chưa xong. Giữ nguyên phần đã lưu.':'Retry restarts unfinished files only.'):
      (vi?'Xoá khỏi danh sách không xoá bài trên máy.':'Clearing entries keeps your files on this device.'):
    checked&&!offering?(vi?'Không có phần nào cần bổ sung lúc này.':'There’s nothing to add right now.'):
    estimate||(vi?'Chỉ bổ sung phần còn thiếu.':'Only missing items will be added.'));
  return <Modal transparent visible supportedOrientations={ANY_ORIENTATION} onRequestClose={onClose}
    animationType={Platform.OS==='web'||prefs.motionFx==='off'||ambient.reduceMotion||ambient.lowPower?'none':'fade'}>
    <View style={[s.root,{paddingTop:insets.top,paddingLeft:insets.left,paddingRight:insets.right}]}>
      <Pressable onPress={onClose} accessibilityLabel={vi?'Đóng bảng':'Close sheet'} style={s.scrim}/>
      <View accessibilityViewIsModal style={[s.sheet,short&&s.short,{paddingBottom:Math.max(8,insets.bottom)}]}>
        <View style={s.head}>
          <View style={s.expand}>
            <Text style={s.title} accessibilityRole="header">{twoViews?(vi?'Ngoại tuyến':'Offline'):
              recent?historyLabel:isOnline?(vi?'Bổ sung ngoại tuyến':'Offline extras'):savedLabel}</Text>
            {!short&&!twoViews&&<Text style={s.hint} accessibilityLiveRegion="polite">{subtitle}</Text>}
          </View>
          <Tap accessibilityRole="button" accessibilityLabel={vi?'Đóng':'Close'} onPress={onClose}
            testID="offline-close" style={s.small}>
            <Ionicons name="close" size={23} color={c.icon}/>
          </Tap>
        </View>
        {twoViews&&<View style={s.views} accessibilityRole="tablist"
          accessibilityLabel={vi?'Nội dung ngoại tuyến':'Offline views'}>
          {[false,true].map(historyView=>{
            const selected=historyView===recent;
            const label=historyView?historyLabel:savedLabel;
            return <Tap key={label} ref={historyView?historyTab:savedTab} focusable={Platform.OS!=='web'||selected}
              accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected}} aria-selected={selected}
              testID={selected?'offline-current-view':'offline-switch'}
              onPress={()=>chooseView(historyView)} feedback="opacity"
              {...(Platform.OS==='web'?{onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>{
                if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft'&&e.key!=='Home'&&e.key!=='End')return;
                e.preventDefault();
                const to=e.key==='Home'?false:e.key==='End'?true:!historyView;
                chooseView(to);
                requestAnimationFrame(()=>{(to?historyTab:savedTab).current?.focus();});
              }}:{})}
              style={[s.viewTab,selected&&{borderBottomColor:palette.accent}]}>
              <Ionicons name={historyView?'time-outline':isOnline?'download-outline':'file-tray-outline'}
                size={17} color={selected?palette.accent:c.icon}/>
              <Text style={[s.viewLabel,selected&&{color:palette.accent}]}>{label}</Text>
            </Tap>;
          })}
        </View>}
        {recent?
          <FlatList key="jobs" style={s.list} keyboardShouldPersistTaps="handled"
            data={shown} keyExtractor={t=>t.track.id} initialNumToRender={8} windowSize={4}
            ListHeaderComponent={<>
              {(short||twoViews)&&<Text testID="offline-view-summary" style={s.hint} accessibilityLiveRegion="polite">{subtitle}</Text>}
              <Text accessibilityLiveRegion="polite" style={s.explain}>{caption}</Text>
              {inspect?action(vi?'Xem lại tất cả':'Show all',()=>setInspect(null),'offline-unfilter'):
                rows.length>4&&retry>0&&retry<rows.length&&action(
                  vi?'Xem '+retry+' bài cần chú ý':'Show '+retry+' to review',
                  ()=>setInspect(new Set(rows.filter(t=>ownsCopy(t,downloads[t.track.id])&&needsRetry(t)).map(t=>t.track.id))),
                  'offline-inspect')}
              {!inspect&&scope&&rows.length<tasks.length&&action(vi?'Xem tất cả lượt tải':'All transfers',()=>setScope(null),'offline-all')}
            </>}
            renderItem={({item})=><TaskRow task={item} vi={vi} online={isOnline} quality={q}
              copy={downloads[item.track.id]} accent={palette.accent}
              pick={()=>{
                // Dismiss the current iOS presenter before the sibling picker.
                onClose();
                const open=()=>openMvOptions(item.track,'pick');
                if(Platform.OS==='ios')setTimeout(open,400);else requestAnimationFrame(open);
              }}/>}
            ListFooterComponent={!inspect&&!active&&rows.length? <Tap accessibilityRole="button" style={s.clear}
              onPress={()=>{rows.forEach(t=>OfflineQueue.forget(t.track.id));setScope(null);if(tasks.length===rows.length)onClose()}}>
              <Text style={s.hint}>{vi?'Xoá khỏi danh sách · Giữ tệp':'Clear list · Keep files'}</Text>
            </Tap>:null}
          />:
          <FlatList key="plan" data={copies} keyExtractor={m=>m.track.id} initialNumToRender={6}
            windowSize={4} style={s.list} keyboardShouldPersistTaps="handled"
            ListHeaderComponent={<View>
              {(short||twoViews)&&<Text testID="offline-view-summary" style={s.hint} accessibilityLiveRegion="polite">{subtitle}</Text>}
              {isOnline && <View style={wide&&s.optionsWide} {...checkedKeys}>{options.map(option)}</View>}
              {/* On a short screen the heading already promises not to
                  download audio again. Leave room for the actual files. */}
              {(!wide||notice||!checked||!offering||!!estimate||!isOnline)&&
                <Text accessibilityLiveRegion="polite" style={[s.explain,wide&&s.shortExplain]}>{caption}</Text>}
              {isOnline && <Text accessibilityRole="header" style={[s.section,wide&&s.shortSection]}>
                {vi?'Trên máy':'On this device'}</Text>}
            </View>}
            renderItem={({item:m})=>{
              const t=m.track, l=lyrics.get(t.id), v=MvCache.byTrack(t.id);
              const lyricInfo=l==='edited'?(vi?'Đã chỉnh lời':'Edited lyrics'):l==='timed'?
                (vi?'Lời khớp thời gian':'Synced lyrics'):l&&complete(l)?status[l][i]:'';
              const info=[m.artworkLocalUri?names.cover[i]:'', lyricInfo?lyricInfo:l==='excluded'?
                (vi?'Giữ nguyên lời':'Lyrics unchanged'):l==='unreadable'?(vi?'Lỗi đọc lời':'Unreadable lyrics'):'',
                v?'MV '+v.height+'p':mvChoiceOf(t)?.id===null?(vi?'MV đã tắt':'Video off'):''].filter(Boolean);
              return <View style={s.line} testID={'offline-inventory-'+t.id}>
                <Sleeve m={m}/>
                <View style={s.expand}>
                  <Text style={s.bold} numberOfLines={2}>{t.title}</Text>
                  <Text style={s.artist} numberOfLines={2}>{[t.artist,t.album,recordingYear(t),t.isLive?'LIVE':''].filter(Boolean).join(' · ')}</Text>
                  <Text style={s.hint}>{m.ambiguousLegacy?(vi?'Cần chọn lại bản ghi':'Select the recording again'):
                    !l?(vi?'Đang kiểm tra…':'Checking…'):[names.audio[i],...info].join(' · ')}</Text>
                </View>
              </View>;
            }}
          />}
        {!recent&&isOnline&&(!checked||offering)&&<View style={s.footer}>{action(
          !checked?(vi?'Đang kiểm tra…':'Checking…'):
          pending.length?(vi?'Bổ sung cho '+pending.length+' bài':'Add to '+pending.length+' songs'):
          (vi?'Chọn phần cần tải':'Choose what to add'), start,'offline-start',!!checked&&!!isOnline&&!!pending.length,true)}</View>}
        {recent&&!inspect&&rows.length>1&&(canStop||retryBatch.length>1)&&<View style={s.footer}>
          {canStop&&action(vi?'Dừng tất cả':'Stop all',()=>rows.forEach(t=>OfflineQueue.stop(t.track.id)),'offline-stop-all')}
          {retryBatch.length>1&&action((vi?(pausedCount?'Tiếp tục ':'Thử lại '):(pausedCount?'Resume ':'Retry '))+retryBatch.length+(vi?' bài':''),()=>retryBatch.forEach(t=>{
            OfflineQueue.retry(t.track.id,undefined,true);
          }),'offline-retry-all',isOnline,true)}
        </View>}
      </View>
    </View>
  </Modal>;
}
function Sleeve({m}:{m:Copy}) {
  const s=useThemedStyles(styles);
  return <ArtworkImage source={{uri:deviceArtwork(m.track,m.artworkLocalUri)}} fallbackSeed={m.track.title} style={s.art}/>;
}
function TaskRow({task,vi,online,quality,copy,accent,pick}:{
  task:OfflineTask;vi:boolean;online:boolean;quality:number;copy?:Copy;accent:string;pick:()=>void;
}) {
  const id=task.track.id,i=vi?0:1;
  const audio=useDownloadJob(id), video=useMvTransfer(id);
  const s=useThemedStyles(styles), c=useUi();
  const valid=ownsCopy(task,copy);
  const stop=stoppable(task),retry=needsRetry(task)&&valid;
  const choose=(task.parts.mv==='none'||task.parts.mv==='hls')&&retry&&!isVideoSong(task.track);
  const picked=task.parts.mv==='picked'&&retry&&(!task.parts.audio||task.parts.audio==='done');
  const other=(choose||picked)&&bulkRetryable(task);
  const savedMv=task.parts.mv==='done'?MvCache.byTrack(id):undefined;
  const newCap=task.parts.mv==='quality'&&quality!==task.quality?quality:undefined;
  // Some sources only report that no usable stream was returned, not why.
  // Keep the default retry stable; changing the cap for this MV is a named choice.
  const canChangeFailedMv=retry&&task.parts.mv==='failed'&&quality!==task.quality&&
    (!task.parts.audio||task.parts.audio==='done');
  const capLabel=(vi?'Thử riêng MV ':'Try only video at ')+quality+'p';
  const progress=task.parts.audio==='busy'&&audio?.phase==='downloading'?audio:
    task.parts.mv==='busy'&&video?.phase==='loading'?video:undefined;
  const texts=assets.filter(a=>task.parts[a]).map(a=>{
    const state=task.parts[a]!;
    const transfer=a==='audio'?audio:a==='mv'?video:undefined;
    const value=state==='paused'?status.paused[i]+(a==='mv'?' · '+task.quality+'p':''):state==='busy'&&transfer&&!['done','failed','cancelled'].includes(transfer.phase)?
      transferLabel(transfer,vi):state==='offline'&&online?(vi?'Đã ngắt do mất mạng':'Interrupted offline'):status[state][i];
    if(a==='mv'&&state==='excluded')return vi?'MV · Đã tắt':'Video · Off';
    if(a==='mv'&&state==='picked')return status.picked[i];
    if(a==='mv'&&state==='done'&&!savedMv)return vi?'MV · Kiểm tra lại bản lưu':'Video · Check saved copy';
    if(a==='mv'&&state==='quality')return vi?'MV · Không có bản ≤'+task.quality+'p':'Video · No copy up to '+task.quality+'p';
    const cap=a==='mv'&&['offline','wifi','failed'].includes(state)?' · '+task.quality+'p':'';
    return names[a][i]+' · '+value+cap+(a==='mv'&&savedMv?' '+savedMv.height+'p':'');
  });
  if(!copy&&task.parts.mv&&!task.parts.audio&&!privateDeviceTrack(task.track))
    texts.push(vi?'Chưa tải nhạc để nghe ngoại tuyến.':'Audio not saved for offline playback.');
  const action=stop?(vi?'Dừng':'Stop'):choose?(vi?'Chọn MV':'Choose'):picked?(vi?'Tải MV':'Save'):
    newCap?(vi?'Thử ':'Try ')+newCap+'p':paused(task)?(vi?'Tiếp tục':'Resume'):(vi?'Thử lại':'Retry');
  return <View testID={'offline-task-'+id} style={s.line}>
    {valid&&copy?<Sleeve m={copy}/>:<View style={[s.art,s.blank]}><Ionicons name="musical-note" color={c.text3} size={20}/></View>}
    <View style={s.expand}>
      <Text style={s.bold} numberOfLines={2}>{task.track.title}</Text>
      <Text style={s.artist} numberOfLines={2}>{[task.track.artist,task.track.album,recordingYear(task.track),task.track.isLive?'LIVE':''].filter(Boolean).join(' · ')}</Text>
      <Text style={s.hint}>{valid?texts.join('\n'):status.changed[i]}</Text>
      {other&&<Tap accessibilityRole="button" disabled={!online} testID={'offline-retry-other-'+id}
        style={[s.clear,!online&&s.disabled]} onPress={()=>OfflineQueue.retry(id,undefined,true)}>
        <Text style={[s.hint,{color:accent}]}>{vi?'Thử lại phần khác':'Retry other parts'}</Text>
      </Tap>}
      {canChangeFailedMv&&online&&<Tap accessibilityRole="button"
        accessibilityLabel={capLabel+' · '+task.track.title} testID={'offline-retry-cap-'+id}
        style={s.clear} onPress={()=>OfflineQueue.retry(id,quality,false,'mv')}>
        <Text style={[s.hint,{color:accent}]}>{capLabel}</Text>
      </Tap>}
      {!!progress&&progress.total>0&&<View style={s.progress} accessibilityRole="progressbar"
        accessibilityValue={{min:0,max:100,now:Math.min(100,Math.floor(progress.received*100/progress.total))}}>
        <View style={{backgroundColor:accent,height:3,width:`${Math.min(100,100*progress.received/progress.total)}%`}}/>
      </View>}
    </View>
    {(stop||retry)&&<Tap accessibilityRole="button" accessibilityLabel={action+' · '+task.track.title}
      disabled={!stop&&!online} testID={(stop?'offline-stop-':'offline-retry-')+id}
      style={[s.small,s.control,!stop&&!online&&s.disabled]} onPress={()=>{
        if(stop)OfflineQueue.stop(id);
        else if(choose)pick();
        else if(picked)OfflineQueue.requestVideo(id,quality);
        else OfflineQueue.retry(id,newCap);
      }}>
      <Ionicons name={stop?'stop-circle-outline':choose?'film-outline':'refresh'} size={20} color={stop?c.icon:accent}/>
      <Text style={s.controlText}>{action}</Text>
    </Tap>}
  </View>;
}

const styles=(c:UiColors)=>({
  root:{flex:1,alignItems:'center' as const,justifyContent:'flex-end' as const},
  scrim:{position:'absolute' as const,top:0,bottom:0,left:0,right:0,backgroundColor:c.scrim},
  sheet:{width:'100%' as const,maxWidth:580,maxHeight:'89%' as const,backgroundColor:c.sheet,borderTopLeftRadius:25,borderTopRightRadius:25,
    borderWidth:1,borderColor:c.border,paddingHorizontal:18,paddingTop:12},
  short:{maxHeight:'100%' as const,paddingTop:2},
  head:{flexDirection:'row' as const,alignItems:'center' as const,gap:4,paddingVertical:4},
  expand:{flex:1,minWidth:0},
  views:{flexDirection:'row' as const,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:c.border,
    columnGap:14,marginBottom:3},
  viewTab:{flex:1,minHeight:44,flexDirection:'row' as const,alignItems:'center' as const,justifyContent:'center' as const,
    gap:6,paddingHorizontal:4,paddingVertical:3,borderBottomWidth:2,borderBottomColor:'transparent'},
  viewLabel:{flexShrink:1,fontSize:13,fontWeight:'700' as const,color:c.text2},
  title:{fontSize:20,fontWeight:'800' as const,color:c.text,letterSpacing:-0.35},
  section:{fontSize:15,fontWeight:'700' as const,color:c.text,paddingVertical:9},
  bold:{fontSize:15,fontWeight:'700' as const,color:c.text},
  hint:{fontSize:13,lineHeight:18,color:c.text2,marginTop:3},
  artist:{fontSize:12,color:c.text2,marginTop:2},
  explain:{fontSize:13,lineHeight:19,color:c.text2,paddingVertical:11},
  progress:{height:3,borderRadius:2,overflow:'hidden' as const,backgroundColor:c.field,marginTop:8},
  line:{flexDirection:'row' as const,alignItems:'center' as const,gap:11,borderTopWidth:1,borderColor:c.border,paddingVertical:12},
  option:{flexDirection:'row' as const,alignItems:'center' as const,gap:12,minHeight:54,paddingVertical:12,borderBottomWidth:1,borderColor:c.border},
  optionsWide:{flexDirection:'row' as const,gap:8,marginTop:6},
  shortOption:{flex:1,minWidth:0,minHeight:56,paddingHorizontal:8,paddingVertical:6,gap:1,
    flexDirection:'column' as const,alignItems:'stretch' as const,
    borderWidth:StyleSheet.hairlineWidth,borderColor:c.border,borderRadius:12,backgroundColor:c.field},
  optionTitle:{minWidth:0,flexDirection:'row' as const,alignItems:'center' as const,gap:4},
  shortOptionName:{minWidth:0,flex:1,fontSize:13},
  shortOptionHint:{marginTop:3,fontSize:12,lineHeight:16},
  shortExplain:{paddingVertical:5},
  shortSection:{paddingTop:9,paddingBottom:4},
  art:{height:43,width:43,borderRadius:9},
  blank:{backgroundColor:c.field,justifyContent:'center' as const,alignItems:'center' as const},
  footer:{flexDirection:'row' as const,gap:8,paddingTop:6},
  list:{flexShrink:1},
  button:{flex:1,backgroundColor:c.field,minHeight:47,borderRadius:16,padding:8,alignItems:'center' as const,justifyContent:'center' as const},
  center:{textAlign:'center' as const},
  clear:{minHeight:44,alignItems:'center' as const,justifyContent:'center' as const},
  disabled:{opacity:0.52},
  small:{width:44,minHeight:44,alignItems:'center' as const,justifyContent:'center' as const},
  control:{width:62,gap:2,backgroundColor:c.field,borderRadius:14,paddingVertical:6},
  controlText:{color:c.text,fontSize:11,textAlign:'center' as const,fontWeight:'600' as const},
  hub:{minHeight:44,flexDirection:'row' as const,alignItems:'center' as const,justifyContent:'center' as const,
    gap:5,alignSelf:'center' as const,paddingHorizontal:6},
  hubText:{color:c.text,fontWeight:'700' as const,fontSize:13},
  compactHub:{width:44,paddingHorizontal:0},
  hubCount:{fontSize:9,fontVariant:['tabular-nums'] as 'tabular-nums'[],
    fontWeight:'800' as const,textAlign:'center' as const,minWidth:13,position:'absolute' as const,bottom:1,right:0},
});
