// Device-only, primary-only. No migration, backup repair or writes while a person
// types a search or uses the clipboard. Never navigate/export a stale chat snapshot.
import { decodeDjArchive, DJ_ARCHIVE_KEY, readDjArchive } from './chatArchive';
import { normalizeSession, type AiDjSession } from './sessions';
export async function verifiedSearchRows(expected: readonly AiDjSession[]): Promise<readonly AiDjSession[]> {
  const current=new Map((await readDjArchive()).map(s=>[s.id,s]));
  return expected.filter(s=>{const row=current.get(s.id);return !!row&&sameContent(s,row);});
}
function sameContent(a:AiDjSession,b:AiDjSession){
  // Compare the underlying text as well as the revision (legacy rows have no revision).
  return a===b || JSON.stringify(normalizeSession(a))===JSON.stringify(normalizeSession(b));
}
export async function storedChatStillMatches(expected: AiDjSession): Promise<boolean> {
  try{const row=(await readDjArchive()).find(s=>s.id===expected.id);return !!row&&sameContent(expected,row);}catch{return false;}
}

/** Final web gesture fence if the storage event announcing a rewind/erase is still queued. */
export function storedChatAtCommit(expected:AiDjSession):boolean{
  if(typeof window==='undefined'||typeof document==='undefined')return true;
  try{
    const row=decodeDjArchive(window.localStorage.getItem(DJ_ARCHIVE_KEY)).find(s=>s.id===expected.id);
    return !!row&&sameContent(expected,row);
  }catch{return false;}
}
