import {holdSpace} from '../spaces/gate';
const activeTracks = new Map<string, number>();

/** Mark an edited song so end-of-track handling can keep the lyrics editor open. */
export function beginLyricsEditSession(trackId: string): () => void {
  activeTracks.set(trackId, (activeTracks.get(trackId) ?? 0) + 1);
  const unlock=holdSpace();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    unlock();
    const count = activeTracks.get(trackId) ?? 0;
    if (count <= 1) activeTracks.delete(trackId);
    else activeTracks.set(trackId, count - 1);
  };
}

export function isLyricsEditorActive(trackId: string): boolean {
  return (activeTracks.get(trackId) ?? 0) > 0;
}
