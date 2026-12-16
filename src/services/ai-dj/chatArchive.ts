// Shared by the writer and read-only search/clipboard fences. Never trust a revision
// instead of re-reading the primary; a delayed storage event must not expose a deleted chat.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeSessions, type AiDjSession } from './sessions';

export const DJ_ARCHIVE_KEY='@holysic/ai/ai_dj_sessions_v1';
type Archive = readonly AiDjSession[];

// Keep one immutable decode, not another persistent index or a history of deleted snapshots.
// The string comparison still checks every byte, but repeated tool guards and incremental
// searches don't parse/normalize every single turn in every chat.
let previous:{raw:string;rows:Archive}|undefined;
export function forgetDjArchive(){previous=undefined;}

function checkedDjArchive(input:unknown):Archive{
  if (!Array.isArray(input)) throw new Error('Conversation archive unreadable');
  const rows=normalizeSessions(input);
  // A mutation in one chat must not silently drop messages from a different one.
  // Validate identity *and* row counts, including old archives with no revisions.
  const byId=new Map(rows.map(row=>[row.id,row]));
  if(rows.length!==input.length || input.some(s=>!Array.isArray(s.turns)||byId.get(s.id)?.turns.length!==s.turns.length))
    throw new Error('Conversation archive incomplete');
  return rows;
}
// After a successful atomic write, reuse the immutable rows we just encoded.
// Precompute the byte-equivalent key before I/O, so nothing that can fail runs
// between a successful write and the caller's receipt. On each future read we
// still fetch and compare the full primary before returning the cached objects.
export function prepareDjArchive(input:Archive){
  const rows=checkedDjArchive(input),raw=JSON.stringify(rows);
  return {rows,async confirm(){
    // A resolved Promise (or a failed acknowledgement) is not a storage receipt.
    // Never seed the cache with rows absent from the authoritative key.
    if(await AsyncStorage.getItem(DJ_ARCHIVE_KEY)!==raw)return false;
    previous={raw,rows};
    return true;
  }};
}

export function decodeDjArchive(raw:string|null):Archive{
  if (previous && previous.raw===raw) return previous.rows;
  forgetDjArchive();
  if(raw===null)return Object.freeze([]);
  const rows=checkedDjArchive(JSON.parse(raw));
  previous={raw,rows};
  return rows;
}
export async function readDjArchive(){
  return decodeDjArchive(await AsyncStorage.getItem(DJ_ARCHIVE_KEY));
}
