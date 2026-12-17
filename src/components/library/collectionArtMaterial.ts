import {useEffect,useState} from 'react';
import {Platform} from 'react-native';
import {cachedArtworkColors,extractArtworkColors,type ArtColors} from '../../services/artwork/artworkColors';

const localCover=(uri:string)=>/^(file:|blob:|data:image\/)/i.test(uri);

function forcedMedia() {
  return Platform.OS==='web'&&typeof window!=='undefined'&&typeof window.matchMedia==='function'
    ? window.matchMedia('(forced-colors: active)'):null;
}
export function useCollectionCoverTone(uri:string|undefined,allowed:boolean) {
  const [forced,setForced]=useState(()=>forcedMedia()?.matches??false);
  const [sample,setSample]=useState<{uri:string;colors:ArtColors|null}>();
  useEffect(()=>{
    const query=forcedMedia();
    if(!query)return;
    const read=()=>setForced(query.matches);
    read();
    query.addEventListener?.('change',read);
    return ()=>query.removeEventListener?.('change',read);
  },[]);
  const active=allowed&&!forced?uri:undefined;
  // Only decode an already displayed local copy. For a remote sleeve, reuse
  // the shared artwork cache if present; never issue a request just to tint UI.
  const cached=active?cachedArtworkColors(active):undefined;
  useEffect(()=>{
    if(!active||cached!==undefined||!localCover(active))return;
    let valid=true;
    void extractArtworkColors(active).then(colors=>{if(valid)setSample({uri:active,colors});}).catch(()=>{});
    return ()=>{valid=false;};
  },[active,cached]);
  return active?(cached!==undefined?cached:sample?.uri===active?sample.colors:null):null;
}
