import {DISPLAY_SERIF} from '../../constants/theme';
import {folio} from '../../theme/listeningFolio';
import {fitInk} from '../../services/ui/signature';
import {Ionicons} from '@expo/vector-icons';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,Platform,ScrollView,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useHolySic} from '../../context/HolySicContext';
import {mixSampleAudio} from '../../services/audio/mixSampleAudio';
import {watchPairBoundary} from '../../services/audio/pairBoundary';
import {matchingDownload,sameAudio} from '../../services/download/downloadRecord';
import {canStageStatus,sameDraftAnchor,type DraftAnchor,type DraftRow,type DraftStatus} from '../../services/playback/queueDraft';
import {QueueDraft,useQueueDraft} from '../../services/playback/queueDraftStore';
import {recordingYear,recordingLength} from '../../services/playback/queueLabels';
import {ToastStore} from '../../services/ui/toastStore';
import {T as UI,themedSheet} from '../../theme/ui';
import {ArtworkImage} from '../ArtworkImage';
import {SheetModal} from '../ui/SheetModal';
import {Tap} from '../ui/Tap';

export function QueueDraftReview(){
  const {prefs,palette,ambient,queue,queueIndex,queuePlaybackToken,shuffle,repeatMode,isBuffering,
    currentTrack,isPlaying,downloads,queueDraftStatus,applyQueueDraft,startQueueDraft,canUndoQueueDraft,undoQueueDraft}=useHolySic();
  const {rows,place,receipt}=useQueueDraft();
  const vi=prefs.language==='vi';
  const t=(v:string,en:string)=>vi?v:en;
  const {height,width,fontScale}=useWindowDimensions();
  const short=height<540||fontScale>1.25;
  const landscape=height<420&&width>=530&&width>height*1.3;
  const rowLaunchers=useRef(new Map<string,View>());
  const insets=useSafeAreaInsets();
  const now:DraftAnchor={queue,index:queueIndex,token:queuePlaybackToken(),shuffle,repeat:repeatMode};
  const [anchor,setAnchor]=useState(now);
  const [menu,setMenu]=useState<string>();
  const menuRef=useRef(menu);menuRef.current=menu;
  const collapseRow=(restore:boolean)=>{
    const id=menuRef.current;
    sample.current?.abort();setMenu(undefined);
    if(id&&restore&&Platform.OS==='web')requestAnimationFrame(()=>rowLaunchers.current.get(id)?.focus());
  };
  const [running,setRunning]=useState(false);
  const [receiptOpen,setReceiptOpen]=useState(false);
  const occupied=useRef(false);
  const [notice,setNotice]=useState('');
  const [focusNext,setFocusNext]=useState<'draft-undo'|'draft-receipt-heading'|'draft-apply'>();
  const keyboard=(id:string)=>Platform.OS==='web'&&typeof document!=='undefined'&&
    document.activeElement?.getAttribute('data-testid')===id&&document.activeElement.matches(':focus-visible');
  useEffect(()=>{
    if(!focusNext||Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>{
      const target=document.querySelector<HTMLElement>('[data-testid="'+focusNext+'"]');
      if(target&&target.getAttribute('aria-disabled')!=='true')target.focus({preventScroll:true});
      else document.querySelector<HTMLElement>('[data-testid="draft-focus"]')?.focus({preventScroll:true});
      setFocusNext(undefined);
    });
    return ()=>cancelAnimationFrame(frame);
  },[focusNext]);
  const sample=useRef<AbortController|undefined>(undefined),starting=useRef<AbortController|undefined>(undefined);
  const [listening,setListening]=useState('');
  const latest=useRef({downloads,isPlaying,queueDraftStatus});
  latest.current={downloads,isPlaying,queueDraftStatus};
  const close=()=>{
    sample.current?.abort();starting.current?.abort();QueueDraft.close();
  };
  useEffect(()=>()=>{
    sample.current?.abort();starting.current?.abort();
  },[]);
  useEffect(()=>{
    // Don't park a previous "Review" bubble above the review itself. An
    // unrelated player or download notification keeps its own lifecycle.
    const old=ToastStore.get();
    if(old?.action?.onPress===QueueDraft.show)ToastStore.dismiss(old);
    return watchPairBoundary(()=>sample.current?.abort());
  },[]);
  useEffect(()=>{if(isPlaying)sample.current?.abort();},[isPlaying]);
  useEffect(()=>{
    if(Platform.OS!=='web'||typeof document==='undefined')return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:undefined;
    const frame=requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-testid="draft-focus"]')?.focus({preventScroll:true}));
    return ()=>{
      cancelAnimationFrame(frame);
      if(!QueueDraft.get().open)requestAnimationFrame(()=>{if(previous?.isConnected)previous.focus({preventScroll:true});});
    };
  },[]);
  const statuses=rows.map(row=>queueDraftStatus(row.track));
  const unavailable=statuses.filter(status=>!canStageStatus(status)).length;
  const previewCount=statuses.filter(status=>status==='preview').length;
  const uniform=rows.length>1&&(statuses.every(v=>v==='saved')?'saved':statuses.every(v=>v==='local')?'local':undefined);
  const changed=!sameDraftAnchor(anchor,now);
  const anchorTrack=anchor.queue[anchor.index];
  const active=!!currentTrack&&!!anchorTrack;
  const anchorIdentity=anchorTrack&&[anchorTrack.album,
    anchorTrack.releaseYear&&!anchorTrack.album?.includes(String(anchorTrack.releaseYear))?anchorTrack.releaseYear:'',
    anchorTrack.artist].filter(Boolean).join(' · ');
  const accentInk=fitInk(palette.accent,UI.sheet);

  const couldUndo=!!receipt&&canUndoQueueDraft(receipt);
  const apply=async()=>{
    if(occupied.current||changed||!rows.length||unavailable)return;
    const wantsFocus=keyboard('draft-apply');
    occupied.current=true;setRunning(true);setNotice('');sample.current?.abort();
    try{
      if(active){
        const result=await applyQueueDraft(anchor,rows,place);
        if(result==='applied'){
          setReceiptOpen(false);
          if(wantsFocus)setFocusNext('draft-undo');
        }
        else setNotice(result==='changed'?t('Hàng chờ đang đổi. Kiểm tra mốc và thử lại.','The queue is changing. Review the anchor and retry.'):
          result==='busy'?t('Đang chuyển bài. Nháp vẫn còn, thử lại sau chốc lát.','Playback is changing. Your draft is kept; try again in a moment.'):
          t('Một bản thu không còn sẵn sàng.','One recording is no longer available.'));
      }else{
        const use=starting.current=new AbortController();
        const began=await startQueueDraft(anchor,rows,use.signal);
        if(began&&!use.signal.aborted)QueueDraft.close();
        else if(!use.signal.aborted)setNotice(t('Chưa phát được bài đầu. Bản nháp vẫn còn.','The first track could not play. Your draft is still here.'));
      }
    }catch{setNotice(t('Chưa xếp được lượt này. Bản nháp vẫn còn.','Could not apply this batch. Your draft is still here.'));}
    finally{starting.current=undefined;occupied.current=false;setRunning(false);}
  };
  const undo=async()=>{
    if(!receipt||occupied.current)return;
    const wantsFocus=keyboard('draft-undo');
    occupied.current=true;setRunning(true);sample.current?.abort();
    try{
      const done=await undoQueueDraft(receipt);
      setNotice(done?t('Đã rút lượt vừa xếp.','The batch was removed.'):
        t('Không thể hoàn tác vì lượt phát đã đổi.','Unable to undo because playback changed.'));
      if(wantsFocus)setFocusNext('draft-receipt-heading');
    }finally{occupied.current=false;setRunning(false);}
  };
  const clear=()=>{
    if(running||!rows.length)return;
    const drop=()=>{sample.current?.abort();QueueDraft.discard(rows);};
    if(Platform.OS==='web'){if(window.confirm(t('Bỏ bản nháp này? Hàng chờ không đổi.','Discard this draft? The queue won’t change.')))drop();}
    else Alert.alert(t('Bỏ bản nháp?','Discard draft?'),t('Hàng chờ không đổi.','The queue won’t change.'),[
      {text:t('Giữ lại','Keep'),style:'cancel'},{text:t('Bỏ','Discard'),style:'destructive',onPress:drop},
    ]);
  };
  const listen=(row:DraftRow)=>{
    const was=listening===row.id;
    sample.current?.abort();
    if(was||latest.current.isPlaying)return;
    const copy=matchingDownload(row.track,latest.current.downloads);
    if(!copy||latest.current.queueDraftStatus(row.track)!=='saved')return;
    const audition=sample.current=new AbortController();
    setListening(row.id);
    const ended=()=>{if(sample.current===audition)setListening('');};
    void mixSampleAudio.play(copy.localUri,ended,{signal:audition.signal,recheck:async()=>{
      const current=latest.current;
      if(current.isPlaying||!QueueDraft.get().open||!QueueDraft.get().rows.includes(row)||
        current.queueDraftStatus(row.track)!=='saved'||
        !sameAudio(copy,matchingDownload(row.track,current.downloads)))throw Error('draft audition retired');
    }}).catch(()=>{
      if(!audition.signal.aborted)setNotice(t('Chưa nghe thử được bản này.','This audition could not start.'));
      ended();
    });
  };
  const status=(s:DraftStatus)=>{
    if(s==='saved')return t('Bản đã tải','Downloaded copy');
    if(s==='local')return t('Trên máy','On device');
    if(s==='preview')return t('Mẫu Apple','Apple preview');
    if(s==='online')return t('Nguồn gốc · trực tuyến','Original source · online');
    if(s==='blocked')return t('Đã chặn','Blocked');
    if(s==='missing')return t('Bản đã chọn chưa sẵn sàng','Selected copy unavailable');
    return t('Chưa xác minh nguồn đúng bản thu','No exact source verified');
  };
  const selected=t('Dàn lượt nghe','Listening draft');
  const measured=rows.reduce((sum,{track})=>sum+(recordingLength(track)?track.durationSec:0),0);
  const minuteLabel=measured?[Math.floor(measured/60),String(Math.floor(measured%60)).padStart(2,'0')].join(':'):'';
  const minutesUnknown=rows.some(({track})=>!recordingLength(track));
  const ready=!!rows.length&&!unavailable&&!running&&!changed&&!isBuffering;
  const action=(icon:keyof typeof Ionicons.glyphMap,label:string,fn:()=>void,disabled=false)=>
    <Tap accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled}
      style={[s.rowAction,disabled&&s.dim]} onPress={fn}>
      <Ionicons name={icon} color={UI.text} size={17}/><Text style={s.meta}>{label}</Text>
    </Tap>;
  return <SheetModal visible still={ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off'} peek="contents" title={selected} closeLabel={t('Đóng bản nháp','Close draft')}
    onClose={close} canGestureClose={()=>!running&&!occupied.current}
    onBackRequest={()=>{if(menuRef.current)collapseRow(true);else close();}} headerContent={<View style={s.head}>
      <View pointerEvents="none" style={[s.caseLine,{backgroundColor:accentInk}]} />
      <View style={s.grow}>
        <View testID="draft-focus" tabIndex={-1} accessibilityRole="header">
          <Text style={s.title}>{selected}</Text>
        </View>
        {(!!rows.length||!short)&&<Text style={s.meta}>{rows.length?
          [t(rows.length+' bài',rows.length===1?'1 track':rows.length+' tracks'),
            minuteLabel&&(minuteLabel+(minutesUnknown?'+':'')),
            uniform==='saved'?t('Đều đã tải','All downloaded'):uniform==='local'?t('Đều trên máy','All on device'):''].filter(Boolean).join(' · '):
          t('Chốt thứ tự, không ngắt nhạc.','Set the order without stopping music.')}</Text>}
      </View>
      <Tap testID="draft-close" onPress={close} accessibilityRole="button" style={s.square}
        accessibilityLabel={t('Đóng và giữ bản nháp','Close and keep draft')}>
        <Ionicons name="close" color={UI.text} size={22}/>
      </Tap>
    </View>}>
    <View testID="queue-draft-review" style={s.shell}>
      {!!rows.length&&active&&<View testID="draft-anchor-bar" style={[s.anchor,landscape&&s.anchorWide]}>
          <View style={[s.seg,landscape&&s.segWide]} accessibilityLabel={t('Điểm chèn vào hàng chờ','Queue insertion point')}>
            {(['next','end'] as const).map(key=><Tap key={key} testID={'draft-place-'+key} accessibilityRole="button"
              accessibilityState={{selected:key===place,disabled:running}} disabled={running}
              onPress={()=>{QueueDraft.place(key);setNotice('');}}
              style={[s.segment,key===place&&[s.selected,{borderBottomColor:accentInk}]]}>
              <Text style={[s.label,key===place&&{color:accentInk}]}>{key==='next'?t('Phát kế','Play next'):t('Cuối hàng','Play last')}</Text>
            </Tap>)}
          </View>
          <View style={[s.anchorLine,landscape&&s.anchorLineWide]}>
            <Text testID="draft-anchor" accessibilityRole="text"
              accessibilityLabel={place==='next'?t('Sau '+anchorTrack!.title,'After '+anchorTrack!.title):
                t('Sau các bài đang chờ','After the waiting tracks')}
              style={s.anchorText} numberOfLines={2}>{place==='next'
              ?t('Sau '+anchorTrack!.title,'After '+anchorTrack!.title)
              :t('Sau các bài đang chờ','After the waiting tracks')}</Text>
            {place==='next'&&!!anchorIdentity&&<Text testID="draft-anchor-recording" style={s.meta}
              numberOfLines={landscape?1:2}>{anchorIdentity}</Text>}
            {anchor.repeat==='ONE'&&<Text style={s.meta}>{t('Lặp một bài vẫn bật.','Repeat one remains on.')}</Text>}
          </View>
      </View>}
      <ScrollView style={s.list} contentContainerStyle={s.content} testID="draft-list"
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
        {!rows.length&&!receipt&&!notice&&<View style={s.empty}>
          <Text style={s.label}>{t('Chưa có bài trong bản nháp','Nothing drafted yet')}</Text>
          <Text style={s.meta}>{t('Mở ⋯ của bài hát, chọn Gom vào lượt nghe. Nhạc cứ phát trong khi bạn chọn.',
            'Open a track’s menu and add it to the listening draft. Keep listening while you choose.')}</Text>
        </View>}
        {rows.map((row,i)=>{
          const chosen=menu===row.id,entry= row.track, state=statuses[i], year=recordingYear(entry);
          const detail=[entry.artist,entry.album,year&&!entry.album?.includes(year)?year:''].filter(Boolean).join(' · ');
          return <View key={row.id} testID="draft-row" style={[s.block,folio.musicRule]}>
            <View style={s.row}>
              <Text style={s.ordinal}>{i+1<10?'0'+(i+1):i+1}</Text>
              <ArtworkImage trackId={entry.id} recording={entry} source={{uri:entry.artworkUrl}} style={s.art}
                fallbackSeed={entry.title} accessible={false}/>
              <View style={s.grow}>
                <Text style={s.track} numberOfLines={2}>{entry.title}</Text>
                <Text style={s.meta} numberOfLines={2}>{detail}</Text>
                {!uniform&&<Text style={[s.status,!canStageStatus(state)&&{color:UI.dark?'#ffd18d':'#754600'}]}>{status(state)}</Text>}
              </View>
              <Tap ref={el=>{if(el)rowLaunchers.current.set(row.id,el);else rowLaunchers.current.delete(row.id);}}
                testID={'draft-row-menu-'+i} accessibilityRole="button"
                accessibilityState={{expanded:chosen,disabled:running}} aria-expanded={chosen}
                accessibilityLabel={t('Tuỳ chọn ','Options for ')+[entry.title,detail].filter(Boolean).join(' · ')}
                accessibilityHint={status(state)} disabled={running} feedback="opacity"
                onPress={()=>{if(chosen){collapseRow(false);return;}sample.current?.abort();setMenu(row.id);}} style={s.square}>
                <Ionicons name="ellipsis-horizontal" color={UI.text} size={21}/>
              </Tap>
            </View>
            {chosen&&<View style={s.tools} testID="draft-row-actions">
              {action('arrow-up',t('Lên','Up'),()=>QueueDraft.move(row.id,-1),i===0)}
              {action('arrow-down',t('Xuống','Down'),()=>QueueDraft.move(row.id,1),i===rows.length-1)}
              {state==='saved'&&action(listening===row.id?'stop':'headset-outline',
                listening===row.id?t('Dừng thử','Stop sample'):t('Nghe thử','Sample'),()=>listen(row),isPlaying)}
              {action('remove-circle-outline',t('Bỏ bài','Remove'),()=>{sample.current?.abort();QueueDraft.remove(row.id);setMenu(undefined);})}
              {state==='saved'&&isPlaying&&<Text style={s.sampleHint}>{t(
                'Tạm dừng bài đang nghe để nghe thử.','Pause the current song to audition.'
              )}</Text>}
            </View>}
          </View>;
        })}
        {previewCount>0&&<Text style={s.meta}>{t('Mẫu Apple chỉ phát đoạn đã xác minh, không thay bằng bản khác.',
          'Apple previews play the verified sample only and do not substitute another recording.')}</Text>}
        {rows.length>0&&<Tap accessibilityRole="button" testID="draft-discard" onPress={clear} disabled={running} style={s.discard}>
          <Text style={s.meta}>{t('Bỏ bản nháp','Discard draft')}</Text>
        </Tap>}
        {!!receipt&&<View style={s.receipt} testID="draft-receipt">
          <View style={s.receiptHead} testID="draft-receipt-heading" tabIndex={-1}
            accessibilityRole="header">
            <Ionicons name="checkmark-circle-outline" color={accentInk} size={20}/>
            <View style={s.grow}>
              <Text style={s.label}>{t('Đã xếp '+receipt.length+' bài',receipt.length+' tracks queued')}</Text>
              {!rows.length&&<Text style={s.meta}>{t('Không ngắt bài đang nghe.','Your music kept playing.')}</Text>}
            </View>
            {couldUndo&&<Tap accessibilityRole="button" testID="draft-undo" onPress={()=>void undo()} disabled={running} style={s.undo}>
              <Ionicons name="arrow-undo-outline" size={17} color={palette.accent}/>
              <Text style={[s.label,{color:palette.accent}]}>{t('Hoàn tác','Undo')}</Text>
            </Tap>}
          </View>
          {!couldUndo&&<Text style={s.meta}>{t('Không thể hoàn tác khi lượt đã phát hoặc đã đổi.','Undo is unavailable after the batch plays or changes.')}</Text>}
          {!rows.length&&receipt.slice(0,receiptOpen?receipt.length:3).map((song,i)=><View key={i} style={s.receiptRow}>
            <Text style={s.ordinal}>{i+1<10?'0'+(i+1):i+1}</Text>
            <View style={s.grow}>
              <Text style={s.track} numberOfLines={1}>{song.title}</Text>
              <Text style={s.meta} numberOfLines={1}>{[song.album, song.releaseYear&&!song.album?.includes(String(song.releaseYear))?song.releaseYear:''].filter(Boolean).join(' · ')}</Text>
            </View>
          </View>)}
          {!rows.length&&receipt.length>3&&<Tap style={s.undo} accessibilityRole="button" accessibilityState={{expanded:receiptOpen}}
            onPress={()=>setReceiptOpen(v=>!v)}>
            <Text style={[s.meta,{color:palette.accent}]}>{receiptOpen?t('Thu gọn','Show less'):
              t('Xem đủ '+receipt.length+' bài','Show all '+receipt.length)}</Text>
          </Tap>}
        </View>}
      </ScrollView>
      {(!!rows.length||!!notice)&&<View style={[s.foot,{paddingBottom:Math.max(insets.bottom,landscape?4:8)}]}>
        {!!notice&&<Text testID="draft-notice" accessibilityLiveRegion="polite" style={s.meta}>{notice}</Text>}
        {!!rows.length&&changed?<Tap testID="draft-refresh-anchor" accessibilityRole="button" style={s.undo} onPress={()=>{
          const wantsFocus=keyboard('draft-refresh-anchor');
          setAnchor(now);setNotice('');
          if(wantsFocus)setFocusNext('draft-apply');
        }}>
          <Text style={s.label}>{t('Hàng chờ đã đổi · Cập nhật mốc','Queue changed · Refresh anchor')}</Text>
        </Tap>:!!rows.length&&<>
          {!!unavailable&&<Text style={s.meta} accessibilityLiveRegion="polite">{t(unavailable+' bản chưa sẵn sàng. Bỏ các bản đó hoặc thử lại.',
            unavailable+' unavailable. Remove those recordings or try again.')}</Text>}
          <Tap testID="draft-apply" accessibilityRole="button" disabled={!ready} accessibilityState={{disabled:!ready,busy:running}}
            style={[s.primary,{backgroundColor:palette.accent},!ready&&s.dim]} onPress={()=>void apply()}>
            <Ionicons name={active?'list':'play'} size={17} color={palette.onAccent}/>
            <Text style={[s.label,{color:palette.onAccent}]}>
              {running?t('Đang xử lý…','Working…'):active?t('Xếp '+rows.length+' bài','Queue '+rows.length):t('Phát '+rows.length+' bài','Play '+rows.length)}
            </Text>
          </Tap>
        </>}
      </View>}
    </View>
  </SheetModal>;
}

const s=themedSheet(()=>({
  shell:{flexGrow:0,flexShrink:1,minHeight:0,width:'100%',maxWidth:590,alignSelf:'center'},
  list:{flexGrow:0,flexShrink:1,minHeight:0},
  grow:{flex:1,minWidth:0},
  head:{flexDirection:'row',alignItems:'center',minHeight:50,gap:10,paddingHorizontal:16,paddingBottom:7},
  caseLine:{width:2,height:29,borderRadius:1},
  title:{fontSize:24,fontWeight:'600',color:UI.text,fontFamily:DISPLAY_SERIF},
  label:{color:UI.text,fontWeight:'700',fontSize:14},
  meta:{fontSize:12,color:UI.text2,lineHeight:17},content:{paddingHorizontal:16,paddingTop:3,paddingBottom:10},
  anchor:{paddingHorizontal:16,gap:3,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:UI.fg(.14)},
  anchorWide:{flexDirection:'row',alignItems:'center',gap:10,paddingBottom:3},
  anchorLine:{paddingVertical:4,paddingHorizontal:2},
  anchorLineWide:{flex:1,minWidth:0},
  anchorText:{color:UI.text,fontSize:13,fontWeight:'600'},
  seg:{flexDirection:'row',gap:4,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:UI.fg(.14)},
  segWide:{width:'49%',flexShrink:0},
  segment:{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',borderBottomWidth:2,borderBottomColor:'transparent'},
  selected:{backgroundColor:UI.fg(.035)},empty:{padding:15,backgroundColor:UI.fg(.05),borderRadius:10,gap:5},
  square:{width:44,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:10},
  block:{overflow:'hidden'},
  row:{paddingVertical:7,flexDirection:'row',alignItems:'center',gap:7},
  ordinal:{fontSize:11,color:UI.text2,fontWeight:'600',minWidth:17,fontVariant:['tabular-nums']},
  art:{width:40,height:40,borderRadius:6},track:{fontSize:14,fontWeight:'700',color:UI.text},
  status:{fontSize:11.5,fontWeight:'600',color:UI.text2,marginTop:2},
  tools:{flexDirection:'row',flexWrap:'wrap',paddingHorizontal:5,backgroundColor:UI.fg(.035)},
  sampleHint:{width:'100%',fontSize:12,color:UI.text2,paddingBottom:7},
  rowAction:{minHeight:44,minWidth:44,paddingHorizontal:6,gap:5,flexDirection:'row',alignItems:'center'},
  dim:{opacity:.44},discard:{alignSelf:'flex-end',minHeight:44,justifyContent:'center',paddingHorizontal:7},
  receipt:{padding:11,gap:6,borderRadius:14,backgroundColor:UI.fg(.07)},
  receiptHead:{flexDirection:'row',alignItems:'center',gap:7,minHeight:44},
  receiptRow:{minHeight:36,alignItems:'center',flexDirection:'row',gap:7,borderTopWidth:StyleSheet.hairlineWidth,
    borderColor:UI.fg(.13),paddingTop:4},
  undo:{minHeight:44,flexDirection:'row',gap:7,alignItems:'center'},
  foot:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.13),paddingTop:8,paddingHorizontal:16,gap:5},
  primary:{minHeight:46,borderRadius:10,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:8},
}));
