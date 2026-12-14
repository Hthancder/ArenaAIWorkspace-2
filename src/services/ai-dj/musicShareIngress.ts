import { prepareSharedMusicText, type SharedMusicDraft } from './sharedMusic';

export type IncomingMusicShare = SharedMusicDraft & {id:number};

type RawShare = {shareType:string; value:unknown};
type Dependencies = {
  enabled: () => Promise<boolean>;
  read: () => readonly RawShare[];
  clear: () => void;
  publish: (value:IncomingMusicShare|undefined) => void;
};

// Expo stores one delivery in its app group. A URL is only a wake-up signal: neither
// the URL itself, clipboard text, nor ordinary launches are a source of DJ messages.
export function musicShareIngress(io: Dependencies) {
  let queue: IncomingMusicShare[] = [];
  let active=false, pending=false, checking=false, generation=0, serial=0;
  const clear = () => { try { io.clear(); } catch { /* extension unavailable */ } };
  async function drain() {
    if (!active || !pending || checking || queue.length>=5) return;
    const own=generation;
    checking=true;
    try {
      // The first render is fail-closed while settings hydrate. Check primary storage
      // before reading the payload; an OFF/ON cycle retires an outstanding check.
      const enabled = await io.enabled().catch(()=>false);
      if (own!==generation || !active) return;
      pending=false;
      if (!enabled) { clear(); return; }
      const raw=io.read();
      if (!raw.length) return;
      const lines=raw.filter((v):v is {shareType:'text';value:string} =>
        v.shareType==='text' && typeof v.value==='string').slice(0,12);
      const draft=prepareSharedMusicText(lines.map(item=>item.value.slice(0,4000)).join('\n\n'));
      // A missing or non-writable extension must not create a persistent ghost draft.
      io.clear();
      queue.push({...draft,trimmed:draft.trimmed||lines.some(item=>item.value.length>4000),
        omitted:draft.omitted||lines.length!==raw.length,id:++serial});
      if (queue.length===1) io.publish(queue[0]);
    } catch { /* Not all iOS builds include or sign the opt-in extension. */ }
    finally { if (own===generation) checking=false; }
  }
  return {
    signal(url:string|null,available=true) {
      if (!url || !/^holysic:\/\/expo-sharing\/?$/i.test(url)) return;
      // A deep link may arrive while the app is inactive. Do not queue an
      // offline share for automatic delivery on an unrelated later foreground.
      if(!available){pending=false;clear();return;}
      pending=true;
      void drain();
    },
    foreground(yes:boolean) { active=yes; if (yes) void drain(); },
    dismiss(id:number) {
      if (queue[0]?.id!==id) return;
      queue.shift(); io.publish(queue[0]); void drain();
    },
    reset(off:boolean) {
      ++generation; checking=false; queue=[];
      if (off) { clear(); io.publish(undefined); }
      pending=false;
    },
  };
}
