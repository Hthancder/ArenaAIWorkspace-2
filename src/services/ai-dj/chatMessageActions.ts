import { readSharedMusicMessage } from './sharedMusic';
// Device-only actions. Never index/copy stored model prose unless the app classified it
// as unscoped; reply strings derived from authorized tools can outlive the grant itself.
import { type AiDjSession, type AiDjSessionTurn } from './sessions';

export function canReuseChatText(turn: AiDjSessionTurn): boolean {
  return !turn.interrupted && !turn.playlistReceipt && !turn.queueReceipt && !turn.privateScopes?.length && !turn.privateRecipient &&
    (turn.role === 'user' || turn.scopeVersion === 1);
}
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g,'d');
export interface ChatSearchHit {
  session: AiDjSession;
  turn?: { index: number; snippet: string };
}
/** Most recent matching *eligible* message per conversation. Show source spelling.
 * Find the raw offset from folded lengths (decomposed accents need not occupy one code unit). */
function* scan(sessions: readonly AiDjSession[], query: string): Generator<void,ChatSearchHit[]> {
  const q = fold(query.trim());
  const found: ChatSearchHit[] = [];
  let scanned=0;
  for (const session of sessions) {
    if (!q) { found.push({ session }); continue; }
    let match: ChatSearchHit['turn'];
    for (let i=session.turns.length-1; i>=0; i--) {
      if (++scanned%128===0) yield;
      const t=session.turns[i];
      if (!canReuseChatText(t)) continue;
      const text=t.role==='user' ? readSharedMusicMessage(t.text) ?? t.text : t.text;
      const at=fold(text).indexOf(q);
      if (at<0) continue;
      let lo=0,hi=text.length;
      while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(fold(text.slice(0,mid)).length<=at)lo=mid;else hi=mid-1;}
      let start=Math.max(0,lo-24);
      if(start>0 && text.charCodeAt(start)>=0xdc00 && text.charCodeAt(start)<=0xdfff)start--;
      const end=Math.min(text.length,lo+Math.max(64,q.length+16));
      const snippet=(start?'…':'')+text.slice(start,end).replace(/\s+/g,' ').trim()+(end<text.length?'…':'');
      match={index:i,snippet};break;
    }
    if(match||fold(session.title).includes(q)) found.push({session,turn:match});
  }
  return found;
}

// Sync listing is cheap (no text scan); actual user queries are cancellable even
// when a single conversation has thousands of messages. No persisted search index.
export function localChatHits(sessions: readonly AiDjSession[], query: string): ChatSearchHit[] {
  const scanner=scan(sessions,query);
  for(;;){const result=scanner.next();if(result.done)return result.value;}
}
export async function searchLocalChats(sessions:readonly AiDjSession[],query:string,active:()=>boolean):Promise<ChatSearchHit[]>{
  const scanner=scan(sessions,query);
  let started=Date.now();
  while(active()){
    const result=scanner.next();
    if(result.done)return result.value;
    if(Date.now()-started>=5){
      await new Promise<void>(resolve=>setTimeout(resolve,0));started=Date.now();
    }
  }
  return [];
}
