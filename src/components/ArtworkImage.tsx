// Robust artwork renderer for HolySic iOS
// - `data:image/svg+xml` covers: iOS UIImage cannot decode SVG, so they are drawn with react-native-svg
// - Protocol-relative / http URLs are normalised
// - Failed or missing images fall back to a deterministic illustrated cover instead of an empty box

import { Ionicons } from '@expo/vector-icons';
import {SoundPrint} from './art/SoundPrint';
import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Image, ImageProps, ImageStyle, StyleProp, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import {T as UI} from '../theme/ui';
import type {Track} from '../types/music';


export function normalizeArtworkUrl(raw?: string | null): string {
  if (!raw) return '';
  let url = String(raw).trim();
  if (url.startsWith('//')) url = `https:${url}`;
  // Upgrade known CDNs to https (ATS-friendly and avoids mixed content on the web preview)
  if (
    url.startsWith('http://') &&
    /(mzstatic|ytimg|googleusercontent|saavncdn|jiosaavn)/.test(url)
  ) {
    url = url.replace(/^http:\/\//, 'https://');
  }
  return url;
}

export function decodeSvgDataUri(uri: string): string | null {
  try {
    const comma = uri.indexOf(',');
    if (comma < 0) return null;
    const meta = uri.slice(0, comma);
    const payload = uri.slice(comma + 1);
    if (meta.includes(';base64')) {
      const g: any = globalThis as any;
      return typeof g.atob === 'function' ? g.atob(payload) : null;
    }
    return decodeURIComponent(payload);
  } catch {
    return null;
  }
}

// Track-aware views can repair an expired blob URI by recording ID. Album
// collages that have only an exact catalogue URL never guess by artist or title.
type ResolveArtwork=(raw:string,trackId?:string,recording?:Track)=>string;
export type CurrentArtworkPaint={
  trackId:string;uri:string;report:(kind:'decoded'|'failed')=>void;
};
const ArtworkLookup=createContext<ResolveArtwork>(raw=>raw);
const MissingLocalImage=createContext<((uri:string)=>void)|undefined>(undefined);
type FindCurrentPaint=(trackId:string|undefined,uri:string)=>CurrentArtworkPaint['report']|undefined;
const CurrentPaint=createContext<FindCurrentPaint>(()=>undefined);
export function OfflineArtworkProvider({lookup,paint,children,onMissing}:{
  lookup:ResolveArtwork;paint:FindCurrentPaint;
  onMissing?:(uri:string)=>void;children:React.ReactNode;
}){
  return <MissingLocalImage.Provider value={onMissing}>
    <ArtworkLookup.Provider value={lookup}>
      <CurrentPaint.Provider value={paint}>{children}</CurrentPaint.Provider>
    </ArtworkLookup.Provider>
  </MissingLocalImage.Provider>;
}
export function useArtworkUri(raw?:string|null,trackId?:string,recording?:Track){
  return useContext(ArtworkLookup)(normalizeArtworkUrl(raw),trackId,recording);
}

export interface ArtworkImageProps extends Omit<ImageProps, 'source'> {
  source: { uri?: string | null } | undefined | null;
  /** Fallback identity when there is no recording ID */
  fallbackSeed?: string;
  /** An undecorated placeholder where surrounding sleeves carry the colour. */
  neutralFallback?: boolean;
  trackId?: string;
  /** Optional edition proof for song/queue surfaces that have the full Track. */
  recording?: Track;
}

export const ArtworkImage: React.FC<ArtworkImageProps> = ({
  source,
  style,
  fallbackSeed,
  neutralFallback,
  trackId,
  recording,
  ...rest
}) => {
  const uri = useArtworkUri(source?.uri,trackId,recording);
  const reportMissing=useContext(MissingLocalImage);
  const currentPaint=useContext(CurrentPaint);
  // Unrelated album rows don't subscribe to track changes. The function
  // captures an exact report only for the current artwork at this render.
  const report=currentPaint(trackId,uri);
  const current=useRef(uri);
  current.current=uri;
  const [failedUri,setFailedUri]=useState('');
  const failed=!!uri&&failedUri===uri;

  const isSvgData = uri.startsWith('data:image/svg+xml');
  const svgXml = useMemo(() => (isSvgData ? decodeSvgDataUri(uri) : null), [isSvgData, uri]);
  useLayoutEffect(()=>{
    if(uri&&(failed||isSvgData&&!svgXml))report?.('failed');
  },[uri,failed,isSvgData,svgXml,report]);
  const fail=()=>{
    if(current.current!==uri)return false;
    report?.('failed');
    setFailedUri(uri);
    return true;
  };

  const flat = (StyleSheet.flatten(style) || {}) as ImageStyle;
  const containerStyle: StyleProp<any> = [
    style,
    { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  ];

  if (svgXml && !failed) {
    return (
      <View style={containerStyle}>
        <SvgXml
          xml={svgXml}
          width="100%"
          height="100%"
          preserveAspectRatio="xMidYMid slice"
          onError={fail}
        />
      </View>
    );
  }

  if (!uri || failed || (isSvgData && !svgXml)) {
    if (neutralFallback) return (
      <View style={[containerStyle,{backgroundColor:UI.fg(.075)}]}>
        <Ionicons name="disc-outline" size={Math.max(18,Math.min(34,(typeof flat.width==='number'?flat.width:90)*.28))}
          color={UI.text3}/>
      </View>
    );
    const small = typeof flat.width==='number' && flat.width<104;
    return <View style={containerStyle}>
      <SoundPrint small={small} seed={trackId||fallbackSeed||uri||'holysic'}/>
    </View>;
  }

  return <Image key={uri} {...rest} source={{ uri }} style={style} onLoad={event=>{
    if(current.current!==uri)return;
    report?.('decoded');
    rest.onLoad?.(event);
  }} onError={event=>{
    if(!fail())return;
    if(/^(?:blob|file):/i.test(uri))reportMissing?.(uri);
    rest.onError?.(event);
  }} />;
};
