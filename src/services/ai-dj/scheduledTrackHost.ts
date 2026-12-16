import AsyncStorage from '@react-native-async-storage/async-storage';
import {AppState,Platform} from 'react-native';
import type {HolySicPreferences} from '../../constants/preferences';
import type {Track,ResolvedStream,DownloadedTrackMeta} from '../../types/music';
import {LocalLibrary, type LocalFile} from '../local/localLibrary';
import {readScheduleMusic,readScheduleBlacklist,SCHEDULE_PREFERENCES_KEY} from './musicScheduleStore';
import {isBlacklisted} from '../library/libraryTools';
import {DOWNLOAD_KEY,samePinnedCopy,type DownloadIndex} from '../download/downloadRecord';
import {deviceMediaUri} from '../audio/devicePlayback';
import {searchSourceAccess} from '../discovery/searchBroker';
import {resolveInnerTubeStream,searchInnerTubeTracks} from '../providers/innertubeProvider';
import {mixSampleAudio} from '../audio/mixSampleAudio';
import {searchZingTracks} from '../providers/zingProvider';
import {searchBandcampTracks} from '../providers/bandcampProvider';
import {searchSoundCloudTracks} from '../providers/soundcloudProvider';
import {searchAudiusTracks} from '../providers/audiusProvider';
import {resolveSessionSource} from '../providers/streamResolver';
import {withinRequest} from '../playback/sessionMedia';
import {aiAvailableNow} from '../net/aiAvailability';
import {audioEngine} from '../audio/audioEngine';
import {recordingFor,rankScheduleSongs,resolveScheduleRecording,scheduleMatch,type ExactSource,type PublicSongService,type ScheduleRecording,type ScheduledLibrary} from './scheduledTrack';

type DeviceState={downloads:DownloadIndex;prefs:HolySicPreferences;queue:readonly Track[];online:boolean};
import {sameScheduleEdition} from './scheduledTrack';
const adapters={innertube:searchInnerTubeTracks,audius:searchAudiusTracks,zing:searchZingTracks,soundcloud:searchSoundCloudTracks,bandcamp:searchBandcampTracks};
const publicSources=Object.keys(adapters) as PublicSongService[];
const online=()=>aiAvailableNow()&&AppState.currentState==='active'&&(Platform.OS!=='web'||!document.hidden);
function versionOf(m:DownloadedTrackMeta) {
  const t=m.track;
  return JSON.stringify([m.audioCopy??'',m.sizeBytes,m.downloadedAt,t.isrc,t.albumId,t.artistId,t.videoId]);
}
function pinned(m:DownloadedTrackMeta){
  if(!m?.track)return;
  const t={...m.track,savedAlbumAt:m.downloadedAt};
  return samePinnedCopy(t,m)?recordingFor(t,'download',versionOf(m)):undefined;
}
function fileVersion(f:LocalFile){
  return recordingFor(f.track,'local',JSON.stringify([f.track.localIdentity,f.size,f.mtime]));
}
/** A track is probed only on explicit selection or when its approved rule fires.
 * No title matching, preview service or fallback-source producer is involved. */
export async function exactStream(row:ExactSource,signal:AbortSignal):Promise<ResolvedStream|undefined>{
  const {pick,uri,track}=row;
  if(signal.aborted||!row.current()||!online())return;
  if(pick.source==='download'||pick.source==='local'){
    if(!deviceMediaUri(uri))return;
    return resolveSessionSource(track,'device',uri);
  }
  if(pick.source==='innertube'){
    // Explicit video ID bypasses the resolver's fuzzy title path entirely.
    const videoId=pick.id.slice(3);
    if(!/^[a-zA-Z0-9_-]{11}$/.test(videoId)||track.videoId!==videoId)return;
    const candidates=await withinRequest(resolveInnerTubeStream({videoId,title:'',artists:[]},()=>{}),signal,11000);
    const stream=candidates?.find(s=>/^https:\/\//.test(s.url));
    if(!stream)return;
    return {...stream,source:'innertube',sourceLabel:'YouTube Music',diagnostics:[]};
  }
  if(pick.source==='audius'){
    // The ID has been validated. Reconstruct the app's public provider route,
    // never a remote URL from a schedule, a playlist, or a tool result.
    const id=pick.id.slice('audius-'.length);
    return {url:'https://api.audius.co/v1/tracks/'+id+'/stream?app_name=HolySic',
      source:'audius',sourceLabel:'Audius',codec:'MP3',qualityLabel:'Audius',diagnostics:[]};
  }
  return withinRequest(resolveSessionSource(track,pick.source),signal,11000);
}

export function createScheduleLibrary(live:()=>DeviceState):ScheduledLibrary {
  const sources=()=>{
    const access=searchSourceAccess(live().prefs.enabledModules,Platform.OS);
    return publicSources.filter(key=>access[key]);
  };
  const canRead=async(source?:PublicSongService)=>{
    const prefs=JSON.parse(await AsyncStorage.getItem(SCHEDULE_PREFERENCES_KEY)??'{}');
    if(!prefs||typeof prefs!=='object'||Array.isArray(prefs)||
       (prefs.guestMode!==undefined&&prefs.guestMode!==false))return false;
    return !source||source==='audius'||prefs.enabledModules?.[source]!==false;
  };
  const blocked=(track:Track)=>isBlacklisted(track,live().prefs.blacklist);
  const publicRow=(t:Track)=>{
    if(!t||blocked(t)||!sources().includes(t.source as PublicSongService))return;
    return recordingFor(t,t.source as PublicSongService);
  };
  return {sources,
    reference(track){
      if(blocked(track)||track.isLive||track.synthPreset)return;
      const d=Object.prototype.hasOwnProperty.call(live().downloads,track.id)?live().downloads[track.id]:undefined;
      if(d?.track&&sameScheduleEdition(track,d.track)&&(!track.savedAlbumAt||track.savedAlbumAt===d.downloadedAt))return pinned(d);
      if(track.localIdentity){
        const f=LocalLibrary.getState().files.find(f=>sameScheduleEdition(track,f.track));
        return f&&fileVersion(f);
      }
      return !track.savedAlbumAt?publicRow(track):undefined;
    },
    async local(query){
      if(!await canRead())return [];
      const {downloads,queue}=live();
      const matches=scheduleMatch(query),known=new Set<string>();
      const picks:ScheduleRecording[]=[];
      const add=(p:ScheduleRecording|undefined)=>{if(p)picks.push(p)};
      for(const m of Object.values(downloads))if(matches(m.track)&&!blocked(m.track))add(pinned(m));
      for(const f of LocalLibrary.getState().files)if(matches(f.track)&&!blocked(f.track))add(fileVersion(f));
      // Reading the local records never contacts a provider. A remote lookup
      // only happens after tapping the visibly named service / recording.
      const data=await readScheduleMusic(true,true).catch(()=>undefined);
      const addRow=(t:Track)=>{
        if(!matches(t)||known.has(t.id))return;
        const song=publicRow(t);
        if(song){known.add(t.id);add(song)}
      };
      for(const t of queue)addRow(t);
      if(data){
        for(const t of data.liked)addRow(t);
        for(const pl of data.playlists)for(const t of pl.tracks)addRow(t);
      }
      return rankScheduleSongs(picks,query);
    },
    async search(q,source,signal){
      if(!await canRead(source)||signal.aborted||!online()||!live().online||!sources().includes(source))throw Error('Offline');
      const tracks=await adapters[source](q,20,signal);
      if(signal.aborted||!online())throw Error('Interrupted');
      const rows=tracks.map(publicRow).filter((p):p is ScheduleRecording=>!!p&&p.source===source);
      // Keep actual service hits visible even when the query included
      // filler words or punctuation. Never automatically pick the top result.
      return rankScheduleSongs([...rankScheduleSongs(rows,q),...rows],'');
    },
    async resolve(pick){
      if(!await canRead(pick.source==='download'||pick.source==='local'?undefined:pick.source))return 'blocked';
      const privacy=await readScheduleBlacklist();
      if(!online()||!live().online)return 'offline';
      const allowed=(t:Track)=>!blocked(t)&&!isBlacklisted(t,privacy);
      if(pick.source==='download'){
        const row=Object.values(live().downloads).find(m=>m?.track&&pinned(m)?.id===pick.id);
        if(!row)return 'missing';
        const t={...row.track,savedAlbumAt:row.downloadedAt};
        if(!allowed(t))return 'blocked';
        const index=JSON.parse(await AsyncStorage.getItem(DOWNLOAD_KEY)??'{}');
        const saved=Object.prototype.hasOwnProperty.call(index,t.id)?index[t.id] as DownloadedTrackMeta:undefined;
        if(!saved?.track)return 'missing';
        if(pinned(row)?.stamp!==pick.stamp||saved.ambiguousLegacy||saved.track.id!==t.id||saved.track.source!==t.source||
          recordingFor(saved.track,'download',versionOf(saved))?.stamp!==pick.stamp)return 'changed';
        const current=()=>live().downloads[t.id]===row&&!blocked(t);
        return {track:t,pick,uri:row.localUri,current};
      }
      if(pick.source==='local'){
        const files=LocalLibrary.getState().files;
        const file=files.find(f=>fileVersion(f)?.id===pick.id);
        if(!file)return 'missing';
        const t=file.track;
        if(!allowed(t))return 'blocked';
        if(fileVersion(file)?.stamp!==pick.stamp)return 'changed';
        if(!await LocalLibrary.verifyLocal(t))return 'missing';
        const uri=LocalLibrary.fileUri(file.path);
        if(!deviceMediaUri(uri))return 'missing';
        return {track:t,pick,uri,current:()=>files===LocalLibrary.getState().files&&!blocked(t)};
      }
      const source=pick.source;
      const t:Track={id:pick.id,source,title:pick.title,artist:pick.artist,album:pick.album,artworkUrl:'',
        durationSec:pick.duration??0,...(!pick.duration?{durationEstimated:true}:{}),
        ...(source==='innertube'?{videoId:pick.id.slice(3)}:{}),
        ...(source==='audius'?{streamUrl:'https://api.audius.co/v1/tracks/'+pick.id.slice(7)+'/stream?app_name=HolySic'}:{})};
      if(!allowed(t))return 'blocked';
      if(!sources().includes(source))return 'unavailable';
      return {track:t,pick,current:()=>!blocked(t)&&sources().includes(source)};
    },
    async listen(row,signal,onEnd){
      const stream=await exactStream(row,signal);
      if(!stream||signal.aborted||!row.current()||!online()||stream.headers&&Object.keys(stream.headers).length)
        throw Error('Preview unavailable');
      await mixSampleAudio.play(stream.url,reason=>onEnd(reason==='failed'),{signal,recheck:async()=>{
        const refreshed=await resolveScheduleRecording(row.pick);
        if(!row.current()||typeof refreshed==='string'||!refreshed.current()||!online()||
           refreshed.uri!==row.uri)throw Error('Recording changed');
      }});
    },
    async probe(row,signal){
      const stream=await exactStream(row,signal);
      if(!stream||signal.aborted||!row.current()||!online())return 'unavailable';
      const media=await audioEngine.stageSession(stream,row.track,0,signal);
      if(typeof media==='string')return 'unavailable';
      // stageSession loads bytes with volume=0; only the runner may arm them.
      media.dispose();
      return signal.aborted||!row.current()||!online()?'changed':'ready';
    },
  };
}
