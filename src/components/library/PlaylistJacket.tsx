import React,{useMemo} from 'react';
import {Ionicons} from '@expo/vector-icons';
import {StyleProp,View,ViewStyle} from 'react-native';
import type {Playlist} from '../../types/music';
import {matchingDownload,type DownloadIndex} from '../../services/download/downloadRecord';
import {LocalLibrary} from '../../services/local/localLibrary';
import {ArtworkImage} from '../ArtworkImage';
import {SoundPrint} from '../art/SoundPrint';
import {T} from '../../theme/ui';

// Only the original lead picture may need a network request. Extra panels
// come from embedded or saved artwork. Never persist their temporary URIs.
type Source={uri:string;id?:string};
export function PlaylistJacket({pl,downloads,style,override}:{
  pl:Playlist;downloads:DownloadIndex;style:StyleProp<ViewStyle>;override?:string|null;
}){
  const {tracks,coverUrl}=pl;
  const pieces=useMemo(()=>{
    const manual=override===undefined?LocalLibrary.resolveImageRef(coverUrl):override;
    if(manual)return [{uri:manual}] as Source[];
    const out:Source[]=[],seen=new Set<string>();
    for(const track of tracks.slice(0,32)){
      const original=track.artworkUrl;
      const local=matchingDownload(track,downloads)?.artworkLocalUri;
      const uri=local || original;
      if(!uri||seen.has(original||uri)||seen.has(uri))continue;
      if(track!==tracks[0]&&!/^(?:data:image|file:|content:|blob:)/i.test(uri))continue;
      out.push({uri,id:track.id});
      seen.add(original||uri);seen.add(uri);
      if(out.length===3)break;
    }
    return out;
  },[override,tracks,coverUrl,downloads]);
  const panel=({id,uri}:Source)=><ArtworkImage trackId={id} source={{uri}}
    fallbackSeed={pl.name} style={{flex:1,width:'100%',height:'100%'}}/>;
  return <View pointerEvents="none" accessible={false} testID="playlist-jacket"
    style={[style,{overflow:'hidden',flexDirection:'row',gap:1,backgroundColor:pl.coverTint||T.fg(.11)}]}>
    {pieces.length?<View style={{flex:pieces.length===3?1.45:1}}>{panel(pieces[0])}</View>:
      pl.coverTint?<View style={{flex:1,alignItems:'center',justifyContent:'center'}}>
        <Ionicons name="musical-notes" size={20} color="#fff"/>
      </View>:<View testID="playlist-jacket-print" style={{flex:1}}>
        {/* Same local print vocabulary as the player; never a network lookup or a saved cover. */}
        <SoundPrint small seed={'playlist:'+pl.id}/>
      </View>}
    {pieces.length>1&&<View style={{flex:1,gap:1}}>
      {panel(pieces[1])}
      {pieces[2]&&panel(pieces[2])}
    </View>}
  </View>;
}
