// Editing a DJ draft never grants access to its contents. Only the requested number and
// the new brief go to the provider; old row identity and protected slots stay on-device.
import type { Track } from '../../types/music';
import type { AiTransferBinding } from '../ai/contracts/types';
import { makeAiServiceError } from '../ai/runtime/errors';
import type { AiDjAgentProposal } from './agent';
import { aiDjCatalogueToolStatus, type AiDjCatalogSource, type AiDjCatalogSearchResult, type AiDjCatalogSearchProgress } from './catalogSearch';
import { editionKey } from './catalogueEvidence';
import { verifiedPrimaryArtist } from './queueGoal';

type Run = typeof import('../ai/appRuntime').runAiDjAgentTurn;
export interface DjDraftRevisionArgs {
  readonly proposal:AiDjAgentProposal; readonly keepIndices:readonly number[];
  readonly text:string; readonly vi:boolean; readonly sources:readonly AiDjCatalogSource[];
  readonly validate:(route?:AiTransferBinding)=>Promise<void>;
  readonly isBlocked:(track:Track)=>boolean; readonly signal:AbortSignal;
  readonly uniqueArtists?:boolean;
  readonly search:(queries:readonly string[],sources?:readonly AiDjCatalogSource[],signal?:AbortSignal,timeoutMs?:number,
    onProgress?:(progress:AiDjCatalogSearchProgress)=>void,exactEditions?:boolean)=>Promise<AiDjCatalogSearchResult>;
}
export interface DjDraftRevision {
  readonly status:'ready'|'partial'|'no_change'|'unavailable';
  readonly tracks:readonly Track[]; readonly requested:number;
  readonly changes:readonly {readonly index:number;readonly before:Track;readonly after:Track}[];
}
/** Bounded pure positional edit; never displaces pinned slots to accommodate model ranking.
 * Original repeated occurrences are legal and remain distinct. New additions cannot repeat
 * an original track or verified ISRC; ambiguous title/artist matches alone are not equality. */
export function planDjDraftRevision(original:readonly Track[],keepIndices:readonly number[],ranked:readonly Track[],
  uniqueArtists=false,unavailable=false):DjDraftRevision {
  if(!original.length || original.length>40 || !Array.isArray(keepIndices) ||
    keepIndices.some(i=>!Number.isSafeInteger(i)||i<0||i>=original.length) || new Set(keepIndices).size!==keepIndices.length)
    throw makeAiServiceError('invalid_output');
  const pinned=new Set(keepIndices),tracks=[...original],changes:{index:number;before:Track;after:Track}[]=[];
  const isrc=(t:Track)=>{const s=t.isrc?.trim().toUpperCase().replace(/-/g,'');return s&&/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(s)?s:undefined;};
  const keys=new Set(original.map(editionKey)),codes=new Set(original.map(isrc).filter(Boolean));
  for(let i=0;i<tracks.length;i++){
    if(pinned.has(i))continue;
    const next=ranked.find(t=>{
      if(!t.id||!t.title||!t.artist||keys.has(editionKey(t))||(isrc(t)&&codes.has(isrc(t))))return false;
      const artist=verifiedPrimaryArtist(t);
      return !uniqueArtists || (!!artist&&!tracks.some((other,j)=>j!==i&&verifiedPrimaryArtist(other)===artist));
    });
    if(next){
      keys.add(editionKey(next));const code=isrc(next);if(code)codes.add(code);
      tracks[i]=next; changes.push({index:i,before:original[i],after:next});
    }
  }
  const requested=original.length-pinned.size;
  return {status:changes.length===0?(unavailable?'unavailable':'no_change'):changes.length<requested?'partial':'ready',tracks,changes,requested};
}

export async function requestDjDraftRevision(args:DjDraftRevisionArgs, testRun?:Run):Promise<DjDraftRevision>{
  const {proposal,keepIndices,vi,sources,signal}=args;
  const base=planDjDraftRevision(proposal.tracks,keepIndices,[]),brief=args.text.trim();
  if(!base.requested || !brief)return base;
  if(brief.length>1200)throw makeAiServiceError('invalid_output');
  if(!sources.length)return {...base,status:'unavailable'};
  const guard=async(route?:AiTransferBinding)=>{
    if(signal.aborted)throw makeAiServiceError('cancelled');
    await args.validate(route);
    if(signal.aborted)throw makeAiServiceError('cancelled');
  };
  await guard();
  const run=testRun??(await import('../ai/appRuntime')).runAiDjAgentTurn;
  // The generated count derives from the edit the person just submitted. Do not include the
  // initial request, dialogue, note, pinned slot numbers, draft labels, private IDs or URLs.
  const message=vi?`Tìm ${base.requested} bài thay thế từ danh mục nhạc công khai theo mô tả sau.\n${brief}`:
    `Find ${base.requested} tracks in the public music catalogue as replacements for this brief.\n${brief}`;
  const publicRows=new Map<string,Track>(), firstResult=new Map<string,Track>(), ambiguousIds=new Set<string>();
  let answered=false,checkedSearch=false;
  const result=await run({message,history:[],context:{appLanguage:vi?'vi':'en',sources,publicRevision:true}},{
    nowPlaying:async()=>undefined,
    async search(queries,stepSignal){
      // Structured tool arguments, never a device path, credential, address or arbitrary URL.
      if(!queries.length || queries.some(q=>!q.trim()||q.length>160||/(?:\b[a-z][a-z\d+.-]*:\/\/|www\.|(?:^|\s)(?:~?\/|[a-z]:[\\/]|\\\\)|\S@\S|(?:^|\s)(?:Bearer\s|sk-[A-Za-z0-9_-]{12,})|[<>\p{C}])/iu.test(q)))
        throw makeAiServiceError('policy_rejected');
      await guard();
      const searched=await args.search(queries,sources,stepSignal,undefined,undefined,true);
      await guard(); if(stepSignal?.aborted)throw makeAiServiceError('cancelled');
      const tracks=searched.candidates.map(c=>c.track).filter(t=>sources.some(s=>s===t.source)&&!args.isBlocked(t));
      // Different public sources must not silently take over the same model handle.
      for(const t of tracks){
        const previous=firstResult.get(t.id);
        if(previous && (editionKey(previous)!==editionKey(t)||previous.title!==t.title||previous.artist!==t.artist||previous.album!==t.album))
          ambiguousIds.add(t.id);
        else if(!previous)firstResult.set(t.id,t);
      }
      const eligible=tracks.filter(t=>!ambiguousIds.has(t.id));
      const status=aiDjCatalogueToolStatus(searched,eligible.length);
      checkedSearch=true; if(status!=='unavailable')answered=true;
      return {tracks:eligible,status};
    },
    onCatalogueDisclosed(t){publicRows.set(t.id,t);},
    resolve(ids){return ids.flatMap(id=>{const t=publicRows.get(id);return t&&!ambiguousIds.has(id)&&!args.isBlocked(t)?[t]:[];});},
    async offer(rows){
      await guard();
      if(!rows.length||rows.some(t=>publicRows.get(t.id)!==t || ambiguousIds.has(t.id) || args.isBlocked(t)))return;
      // This run's receipt contains no signal about whether the same song was in a local draft.
      return {proposalId:'revision-options',tracks:rows};
    },
  },signal,{assertCurrent:guard},false);
  await guard();
  const chosen=result.value.proposal?.tracks??[];
  // A claimed title/count in generated prose is not an option. Check exact host object identity
  // against the disclosed result, current sources, and current block policy one last time.
  const verified=chosen.filter(t=>publicRows.get(t.id)===t && !ambiguousIds.has(t.id) && sources.some(s=>s===t.source) && !args.isBlocked(t));
  return planDjDraftRevision(proposal.tracks,keepIndices,verified,args.uniqueArtists,checkedSearch&&!answered);
}
