// Robust artwork renderer for HolySic iOS
// - `data:image/svg+xml` covers: iOS UIImage cannot decode SVG, so they are drawn with react-native-svg
// - Protocol-relative / http URLs are normalised
// - Failed or missing images fall back to a deterministic gradient cover instead of an empty box

import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Image, ImageProps, ImageStyle, StyleProp, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

import type { DownloadIndex } from '../services/download/downloadRecord';

const FALLBACK_GRADIENTS: [string, string][] = [
  ['#4F46E5', '#0F172A'],
  ['#DB2777', '#311042'],
  ['#D97706', '#451A03'],
  ['#0F766E', '#1E3A8A'],
  ['#7C3AED', '#1E1B4B'],
  ['#B91C1C', '#2A0A0A'],
  ['#0284C7', '#082F49'],
  ['#65A30D', '#14290A'],
  ['#C026D3', '#2E0A33'],
  ['#E11D48', '#3B0716'],
  ['#0891B2', '#132A2E'],
  ['#9333EA', '#3B0764'],
];

/** FNV-1a — spreads similar titles across the palette (no runs of one colour) */
function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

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
const ArtworkLookup=createContext<(raw:string,id?:string)=>string>(raw=>raw);
const MissingLocalImage=createContext<((uri:string)=>void)|undefined>(undefined);
export function OfflineArtworkProvider({downloads,online,children,onMissing}:{
  onMissing?:(uri:string)=>void;
  downloads:DownloadIndex;online:boolean;children:React.ReactNode;
}){
  const lookup=useMemo(()=>{
    const urls=new Map<string,string>();
    for(const m of Object.values(downloads)){
      const source=normalizeArtworkUrl(m.track.artworkUrl);
      if(m.artworkLocalUri&&/^https?:\/\//i.test(source)){
        const known=urls.get(source);
        // A common placeholder URL is not proof two embedded covers match.
        urls.set(source,known===undefined||known===m.artworkLocalUri?m.artworkLocalUri:'');
      }
    }
    return (raw:string,id?:string)=>{
      if(/^(?:file:|content:|data:)/i.test(raw))return raw; // custom local override
      const meta=id?downloads[id]:undefined;
      if(meta?.artworkLocalUri&&(!raw||/^blob:/i.test(raw)||normalizeArtworkUrl(meta.track.artworkUrl)===raw))
        return meta.artworkLocalUri;
      if(!/^https?:\/\//i.test(raw))return raw;
      return urls.get(raw) || (online?raw:'');
    };
  },[downloads,online]);
  return <MissingLocalImage.Provider value={onMissing}>
    <ArtworkLookup.Provider value={lookup}>{children}</ArtworkLookup.Provider>
  </MissingLocalImage.Provider>;
}
export function useArtworkUri(raw?:string|null,trackId?:string){
  return useContext(ArtworkLookup)(normalizeArtworkUrl(raw),trackId);
}

export interface ArtworkImageProps extends Omit<ImageProps, 'source'> {
  source: { uri?: string | null } | undefined | null;
  /** Seed for the fallback gradient (defaults to the uri) */
  fallbackSeed?: string;
  trackId?: string;
}

export const ArtworkImage: React.FC<ArtworkImageProps> = ({
  source,
  style,
  fallbackSeed,
  trackId,
  ...rest
}) => {
  const uri = useArtworkUri(source?.uri,trackId);
  const reportMissing=useContext(MissingLocalImage);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  const isSvgData = uri.startsWith('data:image/svg+xml');
  const svgXml = useMemo(() => (isSvgData ? decodeSvgDataUri(uri) : null), [isSvgData, uri]);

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
          onError={() => setFailed(true)}
        />
      </View>
    );
  }

  if (!uri || failed || (isSvgData && !svgXml)) {
    const colors =
      FALLBACK_GRADIENTS[hashString(fallbackSeed || uri || 'holysic') % FALLBACK_GRADIENTS.length];
    const w = typeof flat.width === 'number' ? flat.width : 48;
    return (
      <View style={containerStyle}>
        <LinearGradient
          colors={colors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Ionicons
          name="musical-notes"
          size={Math.max(14, Math.min(64, w * 0.38))}
          color="rgba(255,255,255,0.72)"
        />
      </View>
    );
  }

  return <Image {...rest} source={{ uri }} style={style} onError={event=>{
    setFailed(true);
    if(/^(?:blob|file):/i.test(uri))reportMissing?.(uri);
    rest.onError?.(event);
  }} />;
};
