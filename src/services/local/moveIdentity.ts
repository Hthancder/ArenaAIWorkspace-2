// A path can be reused while the app is closed. Keep a stable library key
// for a moved recording; all existing consumers (saved occurrences, lyrics,
// drafts and offsets) retain their own keys. Only touched files are probed.
export interface Move {
  id:string;
  identity:string;
  from:string;
  to:string;
  proof:string;
  pending:boolean;
  sidecar?:{from:string;to:string;proof:string};
}
export interface MoveLedger {version:1; entries:Move[]}
export const emptyMoves:MoveLedger={version:1,entries:[]};
export const newIdentity=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
export const validIdentity=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9-]{8,64}$/.test(v);
const path=(x:unknown)=>typeof x==='string'&&x.length>0&&!x.includes('\0')&&
  !x.split('/').some(part=>!part||part==='.'||part==='..');
export function validMoves(value:unknown):value is MoveLedger{
  const book=value as MoveLedger;
  return !!book&&book.version===1&&Array.isArray(book.entries)&&
    book.entries.every((m:Move)=>m&&typeof m.id==='string'&&m.id.startsWith('lf:')&&
      validIdentity(m.identity)&&path(m.from)&&path(m.to)&&typeof m.pending==='boolean'&&
      typeof m.proof==='string'&&/^[a-z0-9-]{8,128}$/.test(m.proof)&&
      (m.sidecar===undefined||m.sidecar&&path(m.sidecar.from)&&path(m.sidecar.to)&&
        typeof m.sidecar.proof==='string'&&/^[a-z0-9-]{8,128}$/.test(m.sidecar.proof)))&&
    new Set(book.entries.map(m=>m.id)).size===book.entries.length;
}
export function prepareMoves(book:MoveLedger,changes:Move[]):MoveLedger{
  const ids=new Set(changes.map(change=>change.id));
  const next:MoveLedger={version:1,entries:[...book.entries.filter(m=>!ids.has(m.id)),...changes]};
  if(!validMoves(next)||changes.some(m=>!m.pending))throw Error('invalid_file_move');
  return next;
}
export type Proof=(path:string)=>Promise<string|undefined>;
// Reconcile only the source and destination of an interrupted move. A file
// with the same name, tags, size and duration is not proof. No file is ever
// moved/deleted during recovery. An ambiguous pair stays unbound for Locate.
export async function recoverMoves(book:MoveLedger,proof:Proof){
  const entries:Move[]=[];
  const resolved:Move[]=[];
  for(const m of book.entries){
    if(!m.pending){entries.push(m);continue}
    const to=(await proof(m.to))===m.proof;
    const from=(await proof(m.from))===m.proof;
    if(from===to){entries.push(m);continue}
    if(to)resolved.push(m);
    entries.push({...m,pending:false,to:to?m.to:m.from});
  }
  return {book:{version:1,entries} as MoveLedger,resolved};
}
export function fileBindings(book:MoveLedger){
  const reserved=new Set(book.entries.map(m=>m.id));
  // A file can be replaced, explicitly located, and saved again at a
  // previous path. Keep distinct generations addressable without rebinding
  // an older saved track to the last occupant.
  const claimed=new Set<string>(), names=new Map<string,string>();
  for(const m of book.entries){
    claimed.add(m.to);
    if(m.pending){claimed.add(m.from);continue}
    names.set(m.identity+'\0'+m.to,m.id);
  }
  return (rel:string,identity:string)=>{
    const bound=names.get(identity+'\0'+rel);
    if(bound)return bound;
    const id='lf:'+rel;
    // '/@' is unreachable as a first path segment in this relative store.
    return reserved.has(id)||claimed.has(rel)?'lf:/@'+identity+'/'+rel:id;
  };
}
export function sameLocalFile(saved:{id:string;localIdentity?:string},live?:{id:string;localIdentity?:string}){
  return !!live&&saved.id===live.id&&validIdentity(saved.localIdentity)&&saved.localIdentity===live.localIdentity;
}
