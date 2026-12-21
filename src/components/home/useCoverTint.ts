// The colours of a cover for a Home card (the panel under a Top Picks card, the glow of the memory
// banner). Reads the shared artwork-colour cache first, so covers seen before paint at once.

import { useArtworkUri } from '../ArtworkImage';
import { useEffect, useState } from 'react';
import {
  ArtColors,
  cachedArtworkColors,
  extractArtworkColors,
} from '../../services/artwork/artworkColors';
import { mix } from '../../theme/colorMath';

export function useCoverColors(raw?: string | null, trackId?: string): ArtColors | null {
  const uri = useArtworkUri(raw, trackId);
  const [c, setC] = useState<ArtColors | null>(() => (uri && cachedArtworkColors(uri)) || null);
  useEffect(() => {
    if (!uri) {
      setC(null);
      return;
    }
    const hit = cachedArtworkColors(uri);
    if (hit !== undefined) {
      setC(hit);
      return;
    }
    let on = true;
    extractArtworkColors(uri)
      .then((r) => on && setC(r))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [uri]);
  return c;
}

/** a deep, readable panel colour from a cover (white text sits on it), or the fallback */
export function useCoverPanel(uri: string | null | undefined, fallback: string, trackId?: string): string {
  const c = useCoverColors(uri, trackId);
  if (!c) return fallback;
  return mix(c.mono ? c.dark : c.primary, '#0B0A09', c.mono ? 0.4 : 0.66);
}
