// Classify before constructing any resolver promises: starting a promise already starts its network work.
import type {Track} from '../../types/music';
export function privateDeviceTrack(t:Pick<Track,'id'|'source'>|null|undefined):boolean{
  return !!t&&(t.source==='local'||t.source==='offline'||t.id.startsWith('lf:'));
}
export function devicePlaybackOnly(t:Pick<Track,'id'|'source'|'savedAlbumAt'>|null|undefined,online:boolean):boolean{
  return !online||t?.savedAlbumAt!==undefined||privateDeviceTrack(t);
}
// Only a URI returned by a device locator/download cache may enter here, never track.streamUrl.
export function deviceMediaUri(uri:unknown):uri is string{
  return typeof uri==='string'&&/^(?:file:\/\/\/|content:\/\/|blob:)/i.test(uri)&&!/[\u0000-\u001f]/.test(uri);
}
export function deviceArtwork(t:Track,downloaded?:string):string{
  for(const uri of [downloaded,t.artworkUrl])
    if(deviceMediaUri(uri)||typeof uri==='string'&&/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(uri))return uri;
  return '';
}
