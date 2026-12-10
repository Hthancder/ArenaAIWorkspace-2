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
import { utf8ByteLength } from '../ai/contracts/validation';
import { AiToolRegistry } from '../ai/registry/toolRegistry';
import type { Track } from '../../types/music';
import {
  AI_DJ_AGENT_TOOLS,
  djNowPlayingArgsSchema,
  djProposeArgsSchema,
  djSearchArgsSchema, djSavedArgsSchema, djMemoryQuoteSchema,
} from './agent';

export interface AiDjAgentToolHost {
  /** Run the catalogue search over the app's enabled sources. */
  search(queries: readonly string[], signal?: AbortSignal): Promise<readonly Track[] | { tracks: readonly Track[]; status: 'ok'|'empty'|'partial'|'unavailable' }>;
  /** Device-only picker pool: only accepted catalogue rows, after handle and UTF-8 bounds. */
  onCatalogueDisclosed?(track: Track): void;
  listeningDay?(): Promise<AiDjListeningRecall> | AiDjListeningRecall;
  savedTracks?(args: AiDjSavedCollectionArgs, signal?: AbortSignal): Promise<AiDjSavedCollectionResult> | AiDjSavedCollectionResult;
  previousLibraryRecipient?(): string | undefined;
  previousLibraryOrigins?(): readonly AiDjLibraryTrackOrigin[];
  suggestMemory?(quote: string): void;
  /** Optional per-turn capabilities. No access to the full library or another transcript. */
  upcoming?(): readonly Track[] | Promise<readonly Track[]>;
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

const completedSchema: RuntimeSchema<{ completed: boolean }> = Object.freeze({
  id: 'dj-completed',
  version: 1,
  parse(): ValidationResult<{ completed: boolean }> {
    return { ok: true, value: { completed: true } };
  },
});

/**
 * Build the registry for one agent run.
 *
 * A fresh registry per run keeps "tracks the model has actually seen" scoped to that
 * conversation turn: an ID from a previous turn cannot be proposed again without searching, which
 * is what stops the model from confidently naming a song it never looked up.
 */
export function createAiDjAgentToolRegistry(host: AiDjAgentToolHost): {
  registry: AiToolRegistry;
  /** IDs the app has actually returned to the model during this run. */
  seenTrackIds: Set<string>;
} {
  const registry = new AiToolRegistry();
  const seenTrackIds = new Set<string>();
  const byHandle = new Map<string, string>();
  const byRealId = new Map<string, string>();
  const originsById = new Map<string, AiDjLibraryTrackOrigin>();
  // Real track IDs can encode device paths or URLs. Only short, run-local handles leave the app.
  function expose(input: readonly Track[], limit: number, disclosed?:(track:Track)=>void) {
    const rows: ReturnType<typeof describe>[] = [];
    let bytes = 0;
    const listed = new Set<string>();
    for (const track of input.slice(0, 120)) {
      if (!track.id || listed.has(track.id)) continue;
      const handle = byRealId.get(track.id) ?? 't' + (byRealId.size + 1);
      const row = describe(track, handle);
      const size = utf8ByteLength(JSON.stringify(row)) + 1;
      if (bytes + size > 4_000 || rows.length >= limit) break;
      rows.push(row); bytes += size; listed.add(track.id);
      byHandle.set(handle, track.id); byRealId.set(track.id, handle); seenTrackIds.add(handle);
      disclosed?.(track);
    }
    return rows;
  }

  const search: AiToolDefinition<{ queries: string[] }, { tracks: ReturnType<typeof describe>[]; note?: string; status?: string }> = {
    id: AI_DJ_AGENT_TOOLS.search,
    version: 1,
    description:
      'Search the music catalogues the app has enabled. Call this before naming any song. Returns at most 24 tracks with their IDs; use those IDs to propose tracks.',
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
      const tracks = expose(output.tracks, 24, host.onCatalogueDisclosed);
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

  const selectionTool = (
    id: string, description: string, read: () => readonly Track[] | Promise<readonly Track[]>, limit: number, playback: boolean,
  ): AiToolDefinition<Record<string, never>, { tracks: ReturnType<typeof describe>[]; note?: string; status?: string }> => ({
    id, version: 1, description, permission: 'read_local', argsSchema: djNowPlayingArgsSchema,
    resultSchema: searchResultSchema,
    dataAccess: { localCategories: playback ? ['playback_context'] : [], transfers: [] },
    timeoutMs: 3_000, maxCallsPerRequest: 2,
    async execute() {
      const rows = await read();
      // Queue positions are not catalogue handles: they cannot be replayed as a proposal.
      if (playback) return { tracks: rows.slice(0, limit).map((track, index) => describe(track, 'position-' + (index + 1))) };
      const tracks = expose(rows, limit);
      for (const origin of host.previousLibraryOrigins?.() ?? []) {
        if (tracks.some(t => byHandle.get(t.id) === origin.trackId)) originsById.set(origin.trackId, origin);
      }
      return { tracks };
    },
  });
  const queue = selectionTool(AI_DJ_AGENT_TOOLS.queue,
    'Read up to eight entries after the current item in queue order (shuffle may change playback). Queue positions cannot be proposed. An empty result means none are queued.',
    () => host.upcoming?.() ?? [], 8, true);
  const previous = selectionTool(AI_DJ_AGENT_TOOLS.previous,
    'Read the most recent visible DJ proposal in this chat, in order, for follow-ups such as “the second one”.',
    () => host.previousProposal?.() ?? [], 24, false);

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
  const remember: AiToolDefinition<{quote:string},{completed:boolean}> = {
    id:AI_DJ_AGENT_TOOLS.remember,version:1,permission:'propose_write',
    description:'Privately suggest an editable local note when the user explicitly states a durable musical preference. Use only their exact short quote in this message. Never saves it and reveals no notes or decisions.',
    argsSchema:djMemoryQuoteSchema,resultSchema:completedSchema,dataAccess:{localCategories:[],transfers:[]},
    timeoutMs:3_000,maxCallsPerRequest:1,
    async execute({quote}) { host.suggestMemory?.(quote); return {completed:true}; },
  };

  const propose: AiToolDefinition<{ trackIds: string[]; note?: string }, { accepted: boolean; proposalId?: string; trackCount?: number; reason?: string }> = {
    id: AI_DJ_AGENT_TOOLS.propose,
    version: 1,
    description:
      'Offer a set of tracks to the person as a queue they can accept. Only handles returned by a tool in this turn may be used. This never starts playback — the person taps to accept.',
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
      const resolved = host.resolve(known);
      const tracks = known.flatMap(id => { const row = resolved.find(t => t.id === id); return row ? [row] : []; });
      if (!tracks.length) return { accepted: false, reason: 'none of those tracks could be resolved' };
      const built = await host.offer(tracks, args.note, tracks.flatMap(t => originsById.has(t.id) ? [originsById.get(t.id)!] : []));
      if (!built) return { accepted: false, reason: 'none of those tracks were eligible to offer' };
      return { accepted: true, proposalId: built.proposalId, trackCount: built.tracks.length };
    },
  };

  registry.register(search);
  registry.register(nowPlaying);
  registry.register(propose);
  registry.register(queue);
  registry.register(previous);
  registry.register(saved);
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

export { completedSchema };
