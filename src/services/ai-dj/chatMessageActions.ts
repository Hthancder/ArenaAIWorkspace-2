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

export type ThreadMatch={index:number;role:AiDjSessionTurn['role'];before:string;match:string;after:string};
export type Speaker='all'|AiDjSessionTurn['role'];
// Map an accent-insensitive match back to its original spelling. Boundaries
// include following combining marks and never start inside a surrogate pair.
function snippet(text:string,at:number,size:number){
  const boundary=(target:number)=>{
    let lo=0,hi=text.length;
    while(lo<hi){
      const mid=(lo+hi+1)>>>1;
      if(fold(text.slice(0,mid)).length<=target)lo=mid;else hi=mid-1;
    }
    return lo;
  };
  const start=boundary(at),end=boundary(at+size);
  // Keep short lines whole and prefer word boundaries in longer previews.
  const left=text.slice(0,start),right=text.slice(end);
  const word=left.indexOf(' ',left.length-52),last=right.lastIndexOf(' ',84);
  const from=left.length<=52?0:word>=0&&word<left.length-22?word+1:left.length-42;
  const to=right.length<=90?right.length:last>=54?last:84;
  const a=from>0&&/[\uDC00-\uDFFF]/.test(left[from])?from-1:from;
  const b=to<right.length&&/[\uDC00-\uDFFF]/.test(right[to])?to+1:to;
  return {before:(a?'…':'')+left.slice(a),match:text.slice(start,end),
    after:right.slice(0,b)+(b<right.length?'…':'')};
}
// Search a verified, immutable session, not the 32-item presentation window.
// Yield on long archives and drop old jobs when the query or owner changes.
export async function findThreadMessages(session:AiDjSession,query:string,speaker:Speaker,active:()=>boolean){
  const q=fold(query.trim().replace(/\s+/g,' '));
  const rows:ThreadMatch[]=[];
  if(!q)return rows;
  let started=Date.now();
  for(let index=session.turns.length-1;index>=0;index--){
    if(!active())return [];
    const t=session.turns[index];
    if((speaker==='all'||speaker===t.role)&&canReuseChatText(t)){
      const text=(t.role==='user'?readSharedMusicMessage(t.text)??t.text:t.text).replace(/\s+/g,' ');
      const at=fold(text).indexOf(q);
      if(at>=0)rows.push({index,role:t.role,...snippet(text,at,q.length)});
    }
    if(Date.now()-started>=6){await new Promise<void>(r=>setTimeout(r,0));started=Date.now();}
  }
  return active()?rows:[];
}
