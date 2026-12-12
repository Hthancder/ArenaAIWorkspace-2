import {scheduleEditSchema,type ScheduleEditIntent} from './scheduleEdit';
import {noteLookupSchema,type LocalNoteLookup} from './localNoteLookup';
import type {DjQueueLookup} from './queueLookup';
import type {DjMemoryDecision} from './memoryDecision';
import type { upcomingTiming } from '../playback/queueTiming';
// The agent's scoped tools, registered in the app-owned closed registry.
//
// The tool *definitions* live here; what they actually do is injected at call time, because the
// catalogue search, the player state and the queue all belong to the running app. Nothing is
// downloaded and nothing is model-authored: `AiToolRegistry` refuses anything not registered in
// code, and the runtime re-validates every argument after the model proposes it.
//
// Only `dj-propose-queue` has a side effect, and its side effect is a *proposal* the person has to
// accept. It cannot start playback.

import type { AiToolDefinition, RuntimeSchema, ValidationResult } from '../ai/contracts/types';
import type { AiDjListeningRecall } from './listeningRecall';
import type { AiDjSavedCollectionArgs, AiDjSavedCollectionResult } from './savedCollection';
import type { AiDjAgentProposal, AiDjLibraryTrackOrigin } from './agent';
import { isPlainRecord, utf8ByteLength } from '../ai/contracts/validation';
import { measureProposal,validProposalTiming,type ProposalTiming } from './proposalTiming';
import { selectAiDjGoalTracks, verifiedPrimaryArtist, type AiDjQueueGoal } from './queueGoal';
import { AiToolRegistry } from '../ai/registry/toolRegistry';
import type { Track } from '../../types/music';
import { compareRecordings } from '../playback/recordingComparison';
import {
  AI_DJ_AGENT_TOOLS,
  djNowPlayingArgsSchema,
  djProposeArgsSchema,
  djSearchArgsSchema, djSavedArgsSchema, djMemoryQuoteSchema,
} from './agent';

type QueueDuration = ReturnType<typeof upcomingTiming> & { variableOrder: boolean };
type QueueRead = { tracks: ReturnType<typeof describe>[]; duration?: QueueDuration; lookup?:DjQueueLookup };

export interface AiDjAgentToolHost {
  /** Run the catalogue search over the app's enabled sources. */
  search(queries: readonly string[], signal?: AbortSignal): Promise<readonly Track[] | { tracks: readonly Track[]; status: 'ok'|'empty'|'partial'|'unavailable'; querySlots?: ReadonlyMap<Track, readonly number[]> }>;
  /** Device-only picker pool: only accepted catalogue rows, after handle and UTF-8 bounds. */
  onCatalogueDisclosed?(track: Track, handle:string): void;
  listeningDay?(): Promise<AiDjListeningRecall> | AiDjListeningRecall;
  savedTracks?(args: AiDjSavedCollectionArgs, signal?: AbortSignal): Promise<AiDjSavedCollectionResult> | AiDjSavedCollectionResult;
  previousLibraryRecipient?(): string | undefined;
  previousLibraryOrigins?(): readonly AiDjLibraryTrackOrigin[];
  offerScheduleEdit?(intent:ScheduleEditIntent,signal:AbortSignal):void|Promise<void>;
  lookupPersonalNotes?(query:LocalNoteLookup,signal:AbortSignal):Promise<void>;
  suggestMemory?(decision:DjMemoryDecision,signal:AbortSignal):void|Promise<void>;
  /** Optional per-turn capabilities. No access to the full library or another transcript. */
  upcoming?(): readonly Track[] | Promise<readonly Track[]>;
  upcomingDuration?(signal?:AbortSignal): QueueDuration | undefined | Promise<QueueDuration | undefined>;
  findUpcoming?(query:string,signal?:AbortSignal):DjQueueLookup | Promise<DjQueueLookup>;
  previousProposal?(): readonly Track[] | Promise<readonly Track[]>;
  nowPlaying(): Promise<{ title: string; artist: string } | undefined>;
  /**
   * The track objects behind IDs this run already saw. The app is the only source of truth here:
   * the model names IDs, never titles, and the queue is built from what this returns.
   */
  resolve(trackIds: readonly string[]): readonly Track[];
  /** Hand a resolved set to the app as a proposal. Never starts playback. */
  offer(tracks: readonly Track[], note?: string, origins?: readonly AiDjLibraryTrackOrigin[]): Promise<AiDjAgentProposal | undefined>;
}

// Device imports can put a media URI or path into a display field when tags are missing.
// Whitelisting field names alone would still disclose that value as a title or artist.
const display = (s:unknown, limit=120) => {
  if (typeof s!=='string' || /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:^|[\s(])(?:[a-z]:[\\/]|~?\/|\\\\)|[\u0000-\u001f])/i.test(s)) return '';
  return s.trim().slice(0,limit);
};
const describe = (track: Track, id: string) => ({
  id,
  title: display(track.title),
  artist: display(track.artists?.[0] || track.artist),
  seconds: Number.isFinite(track.durationSec) ? Math.max(0, Math.round(track.durationSec)) : 0,
});

const searchResultSchema: RuntimeSchema<{ tracks: ReturnType<typeof describe>[]; note?: string; status?: string }> = Object.freeze({
  id: 'dj-search-result',
  version: 1,
  parse(input: unknown): ValidationResult<{ tracks: ReturnType<typeof describe>[]; note?: string; status?: string }> {
    const value = input as { tracks?: unknown; note?: unknown; status?: unknown };
    const tracks = Array.isArray(value?.tracks) ? (value.tracks as ReturnType<typeof describe>[]) : [];
    return { ok: true, value: { tracks, ...(typeof value.status === 'string' && ['ok','empty','partial','unavailable','ambiguous','name_required','not_found'].includes(value.status) ? {status:value.status}:{}), ...(typeof value?.note === 'string' ? { note: value.note.slice(0, 200) } : {}) } };
  },
});

const nowPlayingResultSchema: RuntimeSchema<{ title?: string; artist?: string; nothingPlaying?: boolean }> = Object.freeze({
  id: 'dj-now-playing-result',
  version: 1,
  parse(input: unknown): ValidationResult<{ title?: string; artist?: string; nothingPlaying?: boolean }> {
    const value = input as { title?: unknown; artist?: unknown; nothingPlaying?: unknown };
    if (value?.nothingPlaying === true) return { ok: true, value: { nothingPlaying: true } };
    return {
      ok: true,
      value: {
        ...(typeof value?.title === 'string' ? { title: value.title.slice(0, 120) } : {}),
        ...(typeof value?.artist === 'string' ? { artist: value.artist.slice(0, 120) } : {}),
      },
    };
  },
});

const proposeResultSchema: RuntimeSchema<{ accepted: boolean; proposalId?: string; trackCount?: number; reason?: string }> = Object.freeze({
  id: 'dj-propose-result',
  version: 1,
  parse(input: unknown): ValidationResult<{ accepted: boolean; proposalId?: string; trackCount?: number; reason?: string }> {
    const value = input as { accepted?: unknown; proposalId?: unknown; trackCount?: unknown; reason?: unknown };
    return {
      ok: true,
      value: {
        accepted: value?.accepted === true,
        ...(typeof value?.proposalId === 'string' ? { proposalId: value.proposalId.slice(0, 100) } : {}),
        ...(Number.isSafeInteger(value?.trackCount) ? { trackCount: value.trackCount as number } : {}),
        ...(typeof value?.reason === 'string' ? { reason: value.reason.slice(0, 200) } : {}),
      },
    };
  },
});

type MemoryReviewReceipt = { status: 'handled_on_device' };
const memoryReviewSchema: RuntimeSchema<MemoryReviewReceipt> = Object.freeze({
  id: 'dj-memory-review-receipt', version: 1,
  parse(input: unknown): ValidationResult<MemoryReviewReceipt> {
    if (!isPlainRecord(input) || input.status !== 'handled_on_device' || Object.keys(input).length !== 1) {
      return { ok: false, issues: [{ path: 'status', code: 'invalid_value', message: 'Expected a local review receipt' }] };
    }
    return { ok: true, value: { status: 'handled_on_device' } };
  },
});

/**
 * Build the registry for one agent run.
 *
 * A fresh registry per run keeps "tracks the model has actually seen" scoped to that
 * conversation turn: an ID from a previous turn cannot be proposed again without searching, which
 * is what stops the model from confidently naming a song it never looked up.
 */
export function createAiDjAgentToolRegistry(host: AiDjAgentToolHost, goal?:AiDjQueueGoal, retainedPublic:readonly Track[]=[]): {
  registry: AiToolRegistry;
  /** IDs the app has actually returned to the model during this run. */
  seenTrackIds: Set<string>;
} {
  const registry = new AiToolRegistry();
  const seenTrackIds = new Set<string>();
  const byHandle = new Map<string, string>();
  const byRealId = new Map<string, string>();
  let lastSelection: string[] = []; // Run-local only; preserve valid partial picks when adding a later page.
  const originsById = new Map<string, AiDjLibraryTrackOrigin>();
  const publicHandles = new Set<string>();
  // Real track IDs can encode device paths or URLs. Only short, run-local handles leave the app.
  function expose(input: readonly Track[], limit: number, disclosed?:(track:Track,handle:string)=>void,
    querySlots?: ReadonlyMap<Track, readonly number[]>) {
    const rows: ReturnType<typeof describe>[] = [];
    let bytes = 0;
    const listed = new Set<string>();
    for (const track of input.slice(0, 120)) {
      if (!track.id || listed.has(track.id)) continue;
      const handle = byRealId.get(track.id) ?? 't' + (byRealId.size + 1);
      // Only public search can supply these fields. Private/local tools keep their narrow projection.
      const slots = querySlots?.get(track);
      const album = slots && display(track.album, 90);
      const row = {
        ...describe(track, handle),
        ...(slots?.length ? { querySlots: slots } : {}),
        ...(album ? { album } : {}),
      };
      const size = utf8ByteLength(JSON.stringify(row)) + 1;
      if (bytes + size > 4_000 || rows.length >= limit) break;
      rows.push(row); bytes += size; listed.add(track.id);
      byHandle.set(handle, track.id); byRealId.set(track.id, handle); seenTrackIds.add(handle);
      disclosed?.(track,handle);
    }
    return rows;
  }

  const search: AiToolDefinition<{ queries: string[] }, { tracks: ReturnType<typeof describe>[]; note?: string; status?: string }> = {
    id: AI_DJ_AGENT_TOOLS.search,
    version: 1,
    description:
      'Discover public tracks for a music phrase, not a saved playlist, a playback question or a reference to an earlier card. Returns up to 24 temporary handles. querySlots are 1-based positions in the executed queries, not confidence scores. Use album to distinguish editions. Empty means no matches; unavailable means the sources did not answer.',
    permission: 'network_read',
    argsSchema: djSearchArgsSchema,
    resultSchema: searchResultSchema,
    dataAccess: {
      localCategories: [],
      // The query text leaves the device for the catalogues — declared, so the runtime can refuse
      // a feature that did not ask for it.
      transfers: [{ destinationId: 'ai-dj-catalogue', categories: ['catalogue_query'] }],
    },
    timeoutMs: 20_000,
    maxCallsPerRequest: 4,
    async execute(args, context) {
      context.reportProgress?.({ title: 'Đang tìm trong catalogue', detail: args.queries.join(' · ') });
      const raw = await host.search(args.queries, context.signal);
      const output = 'tracks' in raw ? raw : {tracks:raw, status:raw.length ? 'ok' : 'empty'};
      const tracks = expose(output.tracks, 24, host.onCatalogueDisclosed, 'querySlots' in output ? output.querySlots : undefined);
      tracks.forEach(track=>publicHandles.add(track.id));
      return { tracks, status: output.status, note: output.status === 'unavailable' ? 'catalogue unavailable; do not claim there are no matching songs'
        : output.status === 'partial' ? 'only some sources answered' : tracks.length ? 'matched' : 'no matching tracks' };
    },
  };

  const nowPlaying: AiToolDefinition<Record<string, never>, { title?: string; artist?: string; nothingPlaying?: boolean }> = {
    id: AI_DJ_AGENT_TOOLS.nowPlaying,
    version: 1,
    description: 'Read what the player is playing right now, if anything. Use it before talking about the current song.',
    permission: 'read_local',
    argsSchema: djNowPlayingArgsSchema,
    resultSchema: nowPlayingResultSchema,
    dataAccess: { localCategories: ['playback_context'], transfers: [] },
    timeoutMs: 3_000,
    maxCallsPerRequest: 4,
    async execute() {
      const now = await host.nowPlaying();
      return now ? { title: display(now.title), artist: display(now.artist) } : { nothingPlaying: true };
    },
  };

  const queue: AiToolDefinition<{view:'tracks'|'duration'|'find';query:string}, QueueRead> = {
    id: AI_DJ_AGENT_TOOLS.queue, version: 1, permission: 'read_local',
    description:'Read next 8 queue rows, measure upcoming duration, or find a title/artist/album across eligible upcoming rows. Find returns a count and up to three one-based positions, editions and the next eligible label. Use a phrase from this user message. Partial counts are lower bounds; null next is unknown or absent. Shuffle/repeat can change actual order. Not handles for proposals; read only.',
    argsSchema: {
      id:'dj-queue-view',version:1,
      jsonSchema:{type:'object',additionalProperties:false,required:['view','query'],properties:{
        view:{type:'string',enum:['tracks','duration','find']},
        query:{type:'string',maxLength:96,description:'Use empty string for tracks/duration. For find use a literal music phrase from the current user message.'},
      }},
      parse(input){
        if(isPlainRecord(input)&&Object.keys(input).every(k=>k==='view'||k==='query')){
          const view=input.view??'tracks', query=input.query??'';
          if((view==='tracks'||view==='duration')&&query==='')return {ok:true,value:{view,query:''}};
          if(view==='find'&&typeof query==='string'&&query.trim().length>0&&query.length<=96&&!/[\p{C}]/u.test(query))
            return {ok:true,value:{view,query}};
        }
        return {ok:false,issues:[{path:'view',code:'invalid_value',message:'Expected tracks/duration with empty query, or find with a specific phrase'}]};
      },
    },
    resultSchema: {
      id: 'dj-queue-read', version: 1,
      parse(input) {
        const value = input as QueueRead;
        if (!value || !Array.isArray(value.tracks) || value.tracks.length > 8) {
          return { ok: false, issues: [{path:'tracks',code:'invalid_value',message:'Invalid queue result'}] };
        }
        if(value.lookup){
          // Reconstruct this whitelist from known fields; never forward a Track/URI/ID.
          const v=value.lookup;
          if(!value.tracks.length && !value.duration){
            if(v.status==='unavailable'||v.status==='query_required')return {ok:true,value:{tracks:[],lookup:{status:v.status}}};
            if('matches' in v && ['ok','partial','empty'].includes(v.status)&&Array.isArray(v.matches)&&v.matches.length<=3&&
                Number.isSafeInteger(v.matchCount)&&v.matchCount>=v.matches.length&&typeof v.complete==='boolean'&&typeof v.variableOrder==='boolean'&&
                v.matches.every(row=>Number.isSafeInteger(row.position)&&row.position>=1&&row.track&&display(row.track.title,96))){
              const compact=(t:typeof v.matches[number]['track'])=>({title:display(t.title,96),artist:display(t.artist,96),...(display(t.album,96)?{album:display(t.album,96)}:{})});
              return {ok:true,value:{tracks:[],lookup:{status:v.status,complete:v.complete,variableOrder:v.variableOrder,matchCount:v.matchCount,
                matches:v.matches.map(row=>({position:row.position,track:compact(row.track),next:row.next&&display(row.next.title,96)?compact(row.next):null}))}}};
            }
          }
          return {ok:false,issues:[{path:'lookup',code:'invalid_value',message:'Invalid queue lookup'}]};
        }
        if (!value.duration) return { ok: true, value: { tracks: value.tracks } };
        const {known, unknown, skipped, variableOrder} = value.duration;
        if (value.tracks.length || ![known, unknown, skipped].every(n => Number.isSafeInteger(n) && n >= 0) ||
            typeof variableOrder !== 'boolean') {
          return { ok: false, issues: [{path:'duration',code:'invalid_value',message:'Invalid queue duration'}] };
        }
        return { ok: true, value: { tracks: [], duration: { known, unknown, skipped, variableOrder } } };
      },
    },
    dataAccess: {localCategories:['playback_context'],transfers:[]},timeoutMs:3000,maxCallsPerRequest:2,
    async execute({view,query},context) {
      if(view==='find')return {tracks:[],lookup:await host.findUpcoming?.(query,context.signal)??{status:'unavailable'}};
      if (view === 'duration') {
        const duration = await host.upcomingDuration?.(context.signal);
        if (!duration) throw new Error('Queue duration unavailable');
        return { tracks: [], duration };
      }
      const rows = await host.upcoming?.() ?? [];
      return { tracks: rows.slice(0,8).map((t,i)=>describe(t,'position-'+(i+1))) };
    },
  };
  // Backward-compatible {} reads tracks; duration returns ONLY an aggregate from the
  // entire eligible card, not a sum of the first 24 provider-visible handles.
  type PriorResult={tracks:ReturnType<typeof describe>[];timing?:ProposalTiming};
  const previous:AiToolDefinition<{view:'tracks'|'duration'},PriorResult>={
    id:AI_DJ_AGENT_TOOLS.previous,version:1,permission:'read_local',timeoutMs:3000,maxCallsPerRequest:2,
    description:'Inspect the most recent eligible review card in this chat. Use tracks for “the second one”; duration for totals, reported separately as known, estimated, or unknown. Not playback state and not a generator.',
    dataAccess:{localCategories:[],transfers:[]},
    argsSchema:{id:'dj-previous-view',version:1,jsonSchema:{type:'object',additionalProperties:false,required:['view'],properties:{view:{type:'string',enum:['tracks','duration'],description:'tracks returns ordered temporary handles; duration measures the whole card locally without any track labels.'}}},
      parse(v){if(v && typeof v==='object'&&!Array.isArray(v)){
        const o=v as Record<string,unknown>,keys=Object.keys(o);
        if(!keys.length)return {ok:true,value:{view:'tracks'}};
        if(keys.length===1&&(o.view==='tracks'||o.view==='duration'))return {ok:true,value:{view:o.view}};
      }return {ok:false,issues:[{path:'view',code:'invalid_value',message:'Expected tracks or duration'}]};}},
    resultSchema:{id:'dj-previous-result',version:1,parse(v){
      const x=v as PriorResult;
      if(!x||!Array.isArray(x.tracks)||x.tracks.length>24||(x.timing!==undefined && (!validProposalTiming(x.timing)||x.tracks.length)))
        return {ok:false,issues:[{path:'result',code:'invalid_value',message:'Invalid prior card read'}]};
      return {ok:true,value:{tracks:x.tracks,...(x.timing?{timing:x.timing}:{})}};
    }},
    async execute({view}){
      const rows=await host.previousProposal?.()??[];
      if(view==='duration'){const timing=measureProposal(rows);return {tracks:[],...(timing?{timing}:{})};}
      const tracks=expose(rows,24);
      for(const origin of host.previousLibraryOrigins?.()??[]) if(tracks.some(t=>byHandle.get(t.id)===origin.trackId))originsById.set(origin.trackId,origin);
      return {tracks};
    },
  };

  const saved: AiToolDefinition<AiDjSavedCollectionArgs, {tracks: ReturnType<typeof describe>[]; status?:string}> = {
    id: AI_DJ_AGENT_TOOLS.library, version: 1, permission:'read_local',
    description:'Find up to 12 matching saved songs. Use liked with empty playlistName, or give the exact playlist name the user actually typed. Empty query samples that collection; otherwise match title/artist. Never enumerates playlist names.',
    argsSchema:djSavedArgsSchema, resultSchema:searchResultSchema, dataAccess:{localCategories:['library'], transfers:[]},
    timeoutMs:3_000,maxCallsPerRequest:2,
    async execute(args, context) {
      const result = await host.savedTracks?.(args, context.signal);
      if (!result) return { tracks:[], status:'unavailable' };
      if (!result.origin) return { tracks:[], status:result.tracks.length ? 'unavailable' : result.status };
      const tracks = expose(result.tracks,12);
      for (const row of tracks) {
        const trackId = byHandle.get(row.id)!;
        originsById.set(trackId, {trackId, ...result.origin});
      }
      return {tracks,status:result.status};
    },
  };
  type DayRows = {status:string; date:string|null; playCount:number; countExact:boolean; tracks:{title:string;artist:string}[]};
  const recall: AiToolDefinition<Record<string,never>,DayRows> = {
    id:AI_DJ_AGENT_TOOLS.recall,version:1,permission:'read_local',argsSchema:djNowPlayingArgsSchema,
    description:'Read a single local day of recorded qualifying plays only if the user explicitly asks what they listened to on that day. The app resolves the date from the actual message, not your parameters. Empty means nothing found in retained history; never invent dates or songs.',
    resultSchema:{id:'dj-listening-day-result',version:1, parse(x) {
      const v = x as DayRows;
      if (!v || !['ok','empty','partial','invalid_date','needs_date','ambiguous','future'].includes(v.status) ||
        !(v.date === null || /^\d{4}-\d{2}-\d{2}$/.test(v.date)) || !Number.isSafeInteger(v.playCount) ||
        v.playCount<0 || v.playCount>2_000 || !Array.isArray(v.tracks) || v.tracks.length>12) return {ok:false,issues:[{path:'day',code:'invalid_value',message:'Invalid listening summary'}]};
      return {ok:true,value:{status:v.status,date:v.date,playCount:v.playCount,countExact:v.countExact===true,
        tracks:v.tracks.map(t=>({title:String(t.title).slice(0,100),artist:String(t.artist).slice(0,100)}))}};
    }},dataAccess:{localCategories:['listening_history'],transfers:[]},timeoutMs:3_000,maxCallsPerRequest:1,
    async execute() {
      const day=await host.listeningDay?.();
      if (!day) return {status:'needs_date',date:null,playCount:0,countExact:false,tracks:[]};
      // No playable handles or event IDs: timestamp, path, artwork and stream URL stay local.
      return {status:day.status,date:day.dateLabel,playCount:day.playCount,countExact:day.countExact,
        tracks:day.tracks.slice(0,12).map(t=>({title:display(t.title,100),artist:display(t.artists?.[0]||t.artist,100)}))};
    },
  };
  const remember: AiToolDefinition<DjMemoryDecision, MemoryReviewReceipt> = {
    id:AI_DJ_AGENT_TOOLS.remember,version:1,permission:'propose_write',
    description:'Choose from current meaning: remember_stated for a durable listener preference, offer for review, save_requested for explicit retention. Use exact evidence. No tool for temporary, quoted, sensitive or third-party facts. Device mode governs writes. A neutral result does not reveal any stored note, permission, or user decision.',
    argsSchema:djMemoryQuoteSchema,resultSchema:memoryReviewSchema,dataAccess:{localCategories:[],transfers:[]},
    timeoutMs:3_000,maxCallsPerRequest:1,
    async execute(decision,context) {
      if (!host.suggestMemory) throw new Error('Local review unavailable');
      await host.suggestMemory(decision,context.signal);
      return { status: 'handled_on_device' };
    },
  };

  const propose: AiToolDefinition<{ trackIds: string[]; note?: string }, { accepted: boolean; proposalId?: string; trackCount?: number; reason?: string }> = {
    id: AI_DJ_AGENT_TOOLS.propose,
    version: 1,
    description:
      'Build one review card from ranked handles received this turn. Put preferred tracks first, then alternatives. The app enforces an explicit count and verifies one-per-artist requests locally. A partial card is not a completed goal; try another authorized source only if useful. Never saves, changes the queue or plays.',
    // propose_write: it shows something the user must confirm; it does not change playback.
    permission: 'propose_write',
    argsSchema: djProposeArgsSchema,
    resultSchema: proposeResultSchema,
    dataAccess: { localCategories: [], transfers: [] },
    timeoutMs: 5_000,
    maxCallsPerRequest: 2,
    async execute(args) {
      // Gate one: the ID was returned by a search in this run.
      const known = [...new Set(args.trackIds)].flatMap((handle) => byHandle.has(handle) ? [byHandle.get(handle)!] : []);
      if (!known.length) {
        return { accepted: false, reason: 'those track IDs were not in any search result — search first, then propose' };
      }
      // Gate two: the app can still resolve them to real tracks.
      const ranked=goal?.exact ? [...new Set([...lastSelection,...known])] : known;
      const resolved=host.resolve(ranked);
      const incoming=ranked.flatMap(id=>{const row=resolved.find(t=>t.id===id);return row?[row]:[];});
      // The explicit continuation owns this immutable prefix locally. A new run never issues
      // handles for old rows or allows the model to displace them via ranking.
      const tracks=selectAiDjGoalTracks(goal,[...retainedPublic,...incoming]);
      if(retainedPublic.length && tracks.length<=retainedPublic.length)
        return {accepted:false,reason:'no additional eligible recording; the earlier preview is unchanged'};
      if (!tracks.length) return { accepted: false, reason: goal?.uniqueArtists ? 'no eligible verified artist credits in those handles; try a distinct authorized result' : 'none of those tracks could be resolved' };
      const built = await host.offer(tracks, goal?.exact ? undefined : args.note, tracks.flatMap(t => originsById.has(t.id) ? [originsById.get(t.id)!] : []));
      if (!built) return { accepted: false, reason: 'none of those tracks were eligible to offer' };
      lastSelection=built.tracks.map(t=>t.id);
      return { accepted:true,proposalId:built.proposalId,trackCount:built.tracks.length,
        ...(goal?.uniqueArtists && built.tracks.length<goal.target ? {reason:'partial: need more distinct verified artist credits; use eligible new handles or report the shortfall'} : {}) };
    },
  };

  const handlePattern = /^t[1-9][0-9]{0,2}$/;
  registry.register<{trackIds:string[]},unknown>({
    id:AI_DJ_AGENT_TOOLS.inspect, version:1, permission:'read_local', timeoutMs:2000, maxCallsPerRequest:2,
    dataAccess:{localCategories:[],transfers:[]},
    description:'Inspect 1–40 distinct public catalogue handles from this turn before making a proposal. Returns known and estimated duration totals in seconds, unknown duration count, and handles whose primary artist is repeated or unverified. Artist repeats refer to earlier entries in supplied order. Change candidates and inspect again if useful. No card, playback or storage changes.',
    argsSchema:{
      id:'dj-inspect-selection-args',version:1,
      jsonSchema:{type:'object',additionalProperties:false,required:['trackIds'],properties:{
        trackIds:{type:'array',minItems:1,maxItems:40,items:{type:'string',pattern:handlePattern.source}},
      }},
      parse(input){
        if (!isPlainRecord(input) || Object.keys(input).length!==1 || !Array.isArray(input.trackIds) ||
            input.trackIds.length<1 || input.trackIds.length>40 || new Set(input.trackIds).size!==input.trackIds.length ||
            !input.trackIds.every((id):id is string=>typeof id==='string' && handlePattern.test(id)))
          return {ok:false,issues:[{path:'trackIds',code:'invalid_value',message:'Expected distinct current catalogue handles'}]};
        return {ok:true,value:{trackIds:input.trackIds}};
      },
    },
    resultSchema:{
      id:'dj-inspect-selection-result',version:1,
      parse(input){
        if(isPlainRecord(input) && input.status==='unavailable')return {ok:true,value:{status:'unavailable'}};
        const handles=(xs:unknown)=>Array.isArray(xs) && xs.length<=40 && xs.every(id=>typeof id==='string' && handlePattern.test(id));
        if(isPlainRecord(input) && input.status==='checked' && validProposalTiming(input.timing) &&
            handles(input.repeatedArtist) && handles(input.unverifiedArtist)){
          const {count,known,estimate,estimatedCount,unknown}=input.timing;
          return {ok:true,value:{status:'checked',timing:{count,known,estimate,estimatedCount,unknown},
            repeatedArtist:input.repeatedArtist,unverifiedArtist:input.unverifiedArtist}};
        }
        return {ok:false,issues:[{path:'$',code:'invalid_value',message:'Invalid selection evidence'}]};
      },
    },
    async execute({trackIds}){
      const ids:string[]=[];
      for(const handle of trackIds){
        const id=byHandle.get(handle);
        if(!id || !publicHandles.has(handle) || originsById.has(id))return {status:'unavailable'};
        ids.push(id);
      }
      const resolved=new Map(host.resolve(ids).map(track=>[track.id,track]));
      const rows:Track[]=[], repeatedArtist:string[]=[], unverifiedArtist:string[]=[];
      const artists=new Set<string>();
      for(const [index,id] of ids.entries()){
        const track=resolved.get(id);
        if(!track)return {status:'unavailable'};
        rows.push(track);
        const artist=verifiedPrimaryArtist(track);
        if(!artist)unverifiedArtist.push(trackIds[index]);
        else {
          if(artists.has(artist))repeatedArtist.push(trackIds[index]);
          artists.add(artist);
        }
      }
      return {status:'checked',timing:measureProposal(rows),repeatedArtist,unverifiedArtist};
    },
  });
  registry.register<{left:string;right:string},unknown>({
    id:AI_DJ_AGENT_TOOLS.compare,version:1,permission:'read_local',timeoutMs:2000,maxCallsPerRequest:1,
    dataAccess:{localCategories:[],transfers:[]},
    description:'Compare exactly two distinct public catalogue handles acquired in this turn. Use when selecting between versions or checking recording identity. Never edits a draft.',
    argsSchema:{
      id:'dj-compare-recordings-args',version:1,
      jsonSchema:{type:'object',additionalProperties:false,required:['left','right'],
        properties:{left:{type:'string',pattern:'^t[1-9][0-9]{0,2}$'},right:{type:'string',pattern:'^t[1-9][0-9]{0,2}$'}}},
      parse(input){
        if (!isPlainRecord(input) || Object.keys(input).length!==2 || typeof input.left!=='string' ||
            typeof input.right!=='string' || input.left===input.right ||
            ![input.left,input.right].every(id=>/^t[1-9][0-9]{0,2}$/.test(id))) return {ok:false,issues:[{path:'$',code:'invalid_value',message:'Two distinct catalogue handles required'}]};
        return {ok:true,value:{left:input.left,right:input.right}};
      },
    },
    resultSchema:{
      id:'dj-compare-recordings-result',version:1,
      parse(input){
        if(isPlainRecord(input) && input.status==='unavailable')return {ok:true,value:{status:'unavailable'}};
        if(isPlainRecord(input) && input.status==='checked' && typeof input.left==='string' && typeof input.right==='string' &&
            typeof input.relationship==='string' && ['same_recording','different_recordings','unverified'].includes(input.relationship) &&
            typeof input.leftSeconds==='number' && typeof input.rightSeconds==='number' &&
            [input.leftSeconds,input.rightSeconds].every(n=>Number.isFinite(n)&&n>=0)) {
          return {ok:true,value:{status:'checked',left:input.left,right:input.right,relationship:input.relationship,
            leftSeconds:input.leftSeconds,rightSeconds:input.rightSeconds}};
        }
        return {ok:false,issues:[{path:'$',code:'invalid_value',message:'Invalid recording comparison'}]};
      },
    },
    async execute(args){
      const ids = [args.left,args.right].map(handle=>publicHandles.has(handle)?byHandle.get(handle):undefined);
      if (!ids[0] || !ids[1] || ids[0]===ids[1] || ids.some(id=>id && originsById.has(id))) return {status:'unavailable'};
      const rows=host.resolve([ids[0],ids[1]]);
      const left=rows.find(track=>track.id===ids[0]), right=rows.find(track=>track.id===ids[1]);
      if (!left || !right) return {status:'unavailable'};
      const result=compareRecordings(left,right);
      return {status:'checked',left:args.left,right:args.right,relationship:result.relationship,
        leftSeconds:result.leftSeconds,rightSeconds:result.rightSeconds};
    },
  });
  registry.register<ScheduleEditIntent,MemoryReviewReceipt>({
    id:AI_DJ_AGENT_TOOLS.editSchedule,version:1,permission:'read_local',timeoutMs:3000,maxCallsPerRequest:1,
    description:'Prepare a local change to one EXISTING listening schedule at the listener’s request. Use only for a grounded change of clock time, relative minutes, repeat interval, or draft length. No schedule enumeration, creation or writes. The listener chooses the target and explicitly applies on device. Ask to clarify ambiguous/unsupported changes.',
    argsSchema:scheduleEditSchema,resultSchema:memoryReviewSchema,dataAccess:{localCategories:[],transfers:[]},
    async execute(op,context){if(!host.offerScheduleEdit||context.signal.aborted)throw Error('No schedule edit scope');await host.offerScheduleEdit(op,context.signal);return {status:'handled_on_device'};}
  });
  registry.register(search);
  registry.register(nowPlaying);
  registry.register(propose);
  registry.register(queue);
  registry.register(previous);
  registry.register(saved);
  registry.register<LocalNoteLookup, MemoryReviewReceipt>({
    id:AI_DJ_AGENT_TOOLS.personalNotes, version:1,permission:'read_local',timeoutMs:3000,maxCallsPerRequest:1,
    description:'Look up saved personal preferences when the listener asks about their own lasting listening habits or how they want the DJ to interact. The listener can reveal exact notes on the device. The model receives neither matches nor counts: never claim to know their contents or imply a note exists. Do not use for new instructions, ordinary music queries or third parties.',
    argsSchema:noteLookupSchema,resultSchema:memoryReviewSchema,dataAccess:{localCategories:['memory'],transfers:[]},
    async execute(query,context){if(!host.lookupPersonalNotes)throw Error('Local lookup unavailable');await host.lookupPersonalNotes(query,context.signal);return {status:'handled_on_device'};}
  });
  registry.register(remember);
  registry.register(recall);
  registry.seal();
  return { registry, seenTrackIds };
}

/** Registration-time check used by tests: the closed registry accepts only these compiled definitions. */
export function aiDjAgentToolIds(): readonly string[] {
  const { registry } = createAiDjAgentToolRegistry({
    search: async () => [],
    nowPlaying: async () => undefined,
    resolve: () => [],
    offer: async () => undefined,
  });
  return registry.listIds();
}
