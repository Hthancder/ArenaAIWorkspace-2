import { readableRows, type SavedAlbum } from '../../services/home/savedAlbum';
import { probeAudio } from '../../services/home/probeAudio';
import React, { useEffect, useRef, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { activeReview, albumRows, Change, confirmed, Destination, matches, plan, Review, undoPlan } from '../../services/home/homeQueue';
import { T as UI } from '../../theme/ui';
import type { AlbumSummary } from '../../types/music';
import { SheetModal } from '../ui/SheetModal';
import { Tap } from '../ui/Tap';
import { ArtworkImage } from '../ArtworkImage';

export function AlbumQueueSheet({album,close,saved}:{album:AlbumSummary;saved?:SavedAlbum; close:()=>void}) {
  const {prefs,queue,queueIndex,currentTrack,shuffle,repeatMode,queuePlaybackToken,isOnline,
    downloads,playTrack,isBlocked,loadAlbumFull,applyHomeChange,palette}=useHolySic();
  const vi=prefs.language==='vi';
  const online=isOnline && prefs.enabledModules.itunes;
  const live:Review={queue,index:queueIndex,current:currentTrack,token:queuePlaybackToken(),
    repeat:repeatMode,shuffle,online,downloads:isOnline?undefined:downloads,revision:prefs.djCatalogueRevision};
  const [review,setReview]=useState(live);
  const [detail,setDetail]=useState<AlbumSummary|null>();
  const [checking,setChecking]=useState(false);
  const [missing,setMissing]=useState(false);
  const visible=useRef(true);
  const latest=useRef(live);
  latest.current=live;
  useEffect(()=>{visible.current=true;return ()=>{visible.current=false}},[]);
  const [attempt,reload]=useState(0);
  const [selected,select]=useState<number[]|null>(null);
  const [pending,setPending]=useState<Change>();
  const [receipt,setReceipt]=useState<Change>();
  const [unknown,setUnknown]=useState(false);
  const [view,showQueue]=useState(false);
  const lock=useRef(false);
  const list=useRef<FlatList>(null);
  const changed=missing || !matches(review,live);
  const manual=!!saved && !saved.ordered;
  const startOnly=!!saved && !currentTrack && !queue.length;
  const canUse=online || !!saved;
  const viewing=view || unknown;
  useEffect(()=>{
    if(!canUse || changed || viewing || receipt || pending) return;
    let active=true;
    setDetail(undefined);
    if(saved){
      void readableRows(saved.tracks,downloads,probeAudio,()=>active).then(tracks=>{
        if(active){setDetail({...saved,tracks});select(manual?[]:null);}
      });
      return ()=>{active=false};
    }
    loadAlbumFull(album.id).then(a=>{
      if(active) setDetail(a?.id===album.id ? a : null);
    }).catch(()=>{if(active)setDetail(null)});
    return ()=>{active=false};
  },[album.id,canUse,changed,saved,manual,loadAlbumFull,attempt,viewing,!!receipt,!!pending]);

  useEffect(()=>{
    if(!pending)return;
    if(confirmed(pending,live)){
      setReceipt(pending);
      setPending(undefined);
      lock.current=false;
      return;
    }
    const timer=setTimeout(()=>{setUnknown(true);setPending(undefined)},1500);
    return ()=>clearTimeout(timer);
  },[pending,queue,queueIndex]);
  const rows=React.useMemo(()=>albumRows(album.id,detail?.tracks??[],isBlocked),
    [album.id,detail,isBlocked,prefs.blacklist]);
  const count=selected?.length??rows.length;
  const total=Math.max(album.trackCount??0,detail?.trackCount??0,detail?.tracks?.length??0);
  const perform=(change:Change|null)=>{
    if(lock.current || !change)return;
    lock.current=true;
    if(!applyHomeChange(change)){
      setUnknown(true);
      return;
    }
    setPending(change);
    list.current?.scrollToOffset({offset:0,animated:false});
  };
  const add=async(dest:Destination)=>{
    if(lock.current || changed || !count)return;
    const positions=selected??rows.map((_,i)=>i);
    if(saved){
      lock.current=true;setChecking(true);
      const valid=await readableRows(rows,downloads,probeAudio,()=>visible.current);
      if(!visible.current)return;
      lock.current=false;setChecking(false);
      if(valid.length!==rows.length || !matches(review,latest.current)){
        select(null);setMissing(true);return;
      }
      if(startOnly){
        const picked=manual?positions.map(i=>rows[i]):rows.filter((_,i)=>positions.includes(i));
        lock.current=true;
        close();
        void playTrack(picked[0],picked);
        return;
      }
    }
    perform(plan(review,rows,positions,dest,manual));
  };
  const button=(title:string,press:()=>void,accent=false,disabled=false)=>
    <Tap accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={press}
      style={{minHeight:48,padding:12,borderRadius:14,alignItems:'center',justifyContent:'center',
        opacity:disabled ? .5 : 1,backgroundColor:accent?palette.accent:UI.fg(.08)}}>
      <Text style={{color:accent?palette.onAccent:UI.text,fontSize:16,fontWeight:'600',textAlign:'center'}}>{title}</Text>
    </Tap>;
  const info=(line:string)=><Text accessibilityLiveRegion="polite" style={{color:UI.text,fontSize:16}}>{line}</Text>;
  const undo=receipt && undoPlan(receipt,live);
  const ready=!checking && !pending && !receipt && !viewing && !changed && canUse && (activeReview(live)||startOnly) && rows.length>0;
  const header=<View style={{gap:12,paddingBottom:12}}>
    {!viewing && <View style={{flexDirection:'row',alignItems:'center',gap:14}}>
      <ArtworkImage source={{uri:isOnline?album.artworkUrl:saved?.artworkUrl??''}} fallbackSeed={album.title} style={{width:64,height:64,borderRadius:9}}/>
      <View style={{flex:1,gap:4}}>
        <Text style={{color:UI.text,fontWeight:'600',fontSize:21}}>{album.title}</Text>
        <Text style={{color:UI.text3}}>{album.artist}</Text>
      </View>
    </View>}
    {viewing ? <>
      {unknown && info(vi?'Chưa xác nhận được thay đổi. Kiểm tra hàng chờ bên dưới.':'Change not confirmed. Check the queue below.')}
      {info(vi?'Hàng chờ hiện tại':'Current queue')}
    </> : checking ? info(vi?'Đang kiểm tra tệp…':'Checking files…') : pending ? info(vi?'Đang kiểm tra hàng chờ…':'Checking queue…') : receipt ? <>
      {info(receipt.undo ? (vi?'Đã hoàn tác':'Undone') : vi?
        `Đã thêm ${receipt.rows.length} bài từ vị trí ${receipt.at+1}.`:
        `Added ${receipt.rows.length} tracks at position ${receipt.at+1}.`)}
      {undo && button(vi?'Hoàn tác':'Undo',()=>perform(undo),true)}
      {button(vi?'Xem hàng chờ':'View queue',()=>showQueue(true))}
    </> : !canUse ? info(vi?'Không có bản khả dụng trên máy.':'No local copy available.')
      : !startOnly && !activeReview(live) ? info(vi?'Không còn bài hiện tại.':'No current track.')
      : changed ? <>
        {info(missing?(vi?'Tệp hoặc phiên nghe đã thay đổi. Kiểm tra lại trước khi thêm.':'Files or playback changed. Review again.'):vi?'Bài, hàng chờ hoặc nguồn đã thay đổi. Hãy chọn lại.':'Playback, queue or source changed. Review again.')}
        {button(vi?'Cập nhật':'Refresh',()=>{setMissing(false);select(null);setReview(live);setDetail(undefined);reload(x=>x+1)},true)}
      </> : detail===undefined ? info(vi?'Đang tải danh sách bài…':'Loading tracks…')
      : !rows.length ? <>
        {info(vi?'Chưa lấy được bài khả dụng.':'No available tracks.')}
        {button(vi?'Thử lại':'Retry',()=>reload(x=>x+1))}
      </> : <>
        {!startOnly && info(vi?`Sau “${currentTrack?.title}” còn ${queue.length-queueIndex-1} bài.`:
          `${queue.length-queueIndex-1} queued after “${currentTrack?.title}”.`)}
        {saved && !saved.trackCount && !album.trackCount && info(vi?`${rows.length} bài trên máy · chưa rõ tổng số`:`${rows.length} saved · album total unknown`)}
        {manual && info(vi?'Thiếu thứ tự gốc. Chọn bài theo thứ tự muốn nghe.':'Original order unavailable. Select in listening order.')}
        {rows.length<total && info(vi?`Chỉ có ${rows.length}/${total} bài khả dụng.`:`Only ${rows.length}/${total} tracks available.`)}
        {shuffle && info(vi?'Đang trộn. Thứ tự phát có thể khác thứ tự thêm.':'Shuffle is on. Playback order may differ.')}
        {repeatMode==='ONE' && info(vi?'Đang lặp một bài. Chuyển bài hoặc tắt lặp để nghe bài kế.':'Repeat one is on. Skip or turn off repeat to hear the next track.')}
        {startOnly ? button(vi?`Phát · ${count} bài`:`Play · ${count}`,()=>void add('end'),true,!count) : button(vi?`Thêm vào cuối · ${count} bài`:`Add to end · ${count}`,()=>add('end'),true,!count)}
        {!startOnly && !shuffle && button(vi?`Phát tiếp theo · ${count} bài`:`Play next · ${count}`,()=>add('next'),false,!count)}
        {manual ? button(vi?'Bỏ chọn tất cả':'Clear selection',()=>select([]),false,!count) : button(selected ? (vi?'Quay lại album':'Back to album') : (vi?'Chọn bài để thêm':'Choose tracks'),()=>select(selected?null:[]))}
      </>}
  </View>;
  return <SheetModal visible onClose={()=>{if(!pending){visible.current=false;close()}}} title={startOnly?(vi?'Album trên máy':'Saved album'):viewing?(vi?'Hàng chờ':'Queue'):(vi?'Thêm vào hàng chờ':'Add to queue')} closeLabel={vi?'Đóng':'Close'}>
    <FlatList ref={list} contentContainerStyle={{padding:20,paddingBottom:56}} ListHeaderComponent={header}
      data={viewing?queue:ready && selected?rows:[]} keyExtractor={(t,i)=>i+'-'+t.id}
      renderItem={({item,index})=>{
        const checked=!!selected?.includes(index);
        const position=!viewing && saved?.ordered && item.albumPosition ? item.albumPosition.disc+'.'+item.albumPosition.number : index+1;
        const title=`${position}. ${item.title} · ${item.artist}`;
        if(viewing)return <Text style={{color:index===queueIndex?palette.accent:UI.text,paddingVertical:12}}>
          {index===queueIndex?(vi?'Hiện tại · ':'Current · '):''}{title}</Text>;
        return <Tap accessibilityRole="checkbox" accessibilityState={{checked}}
          onPress={()=>select(prev=>prev?.includes(index)?prev.filter(n=>n!==index):[...(prev??[]),index])}
          style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:8}}>
          <Text style={{color:palette.accent,fontSize:20}}>{checked?(manual?(selected?.indexOf(index)??0)+1:'☑'):'☐'}</Text>
          <Text style={{flex:1,color:UI.text,fontSize:16}}>{title}</Text>
        </Tap>;
      }}/>
  </SheetModal>;
}
