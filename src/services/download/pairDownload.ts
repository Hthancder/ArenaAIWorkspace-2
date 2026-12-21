import type {Track} from '../../types/music';
import type {searchSourceAccess} from '../discovery/searchBroker';

/** Only an authentic source route that cannot fall back by title. */
export function canDownloadPairRecording(track:Track,access:ReturnType<typeof searchSourceAccess>) {
  if(track.isLive||track.exactAppleRecording||track.synthPreset)return false;
  if(track.source==='audius'&&track.id.startsWith('audius-')&&access.audius){
    try{
      const url=new URL(track.streamUrl??'');
      return url.protocol==='https:'&&!url.username&&!url.password&&
        /^\/v1\/tracks\/[0-9a-zA-Z_-]+\/stream\/?$/.test(url.pathname)&&
        url.pathname.split('/')[3]===track.id.slice('audius-'.length);
    }catch{return false;}
  }
  return track.source==='soundcloud'&&access.soundcloud&&/^sc-[0-9]+$/.test(track.id)||
    track.source==='bandcamp'&&access.bandcamp&&/^bc-[0-9]+-[0-9]+$/.test(track.id);
}
