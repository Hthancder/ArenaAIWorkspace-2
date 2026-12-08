// The agent's three tools, registered in the app-owned closed registry.
//
// The tool *definitions* live here; what they actually do is injected at call time, because the
// catalogue search, the player state and the queue all belong to the running app. Nothing is
// downloaded and nothing is model-authored: `AiToolRegistry` refuses anything not registered in
// code, and the runtime re-validates every argument after the model proposes it.
//
// Only `dj-propose-queue` has a side effect, and its side effect is a *proposal* the person has to
// accept. It cannot start playback.

import type { AiToolDefinition, RuntimeSchema, ValidationResult } from '../ai/contracts/types';
import type { AiDjAgentProposal } from './agent';
import { AiToolRegistry } from '../ai/registry/toolRegistry';
import type { Track } from '../../types/music';
import {
  AI_DJ_AGENT_TOOLS,
  djNowPlayingArgsSchema,
  djProposeArgsSchema,
  djSearchArgsSchema,
} from './agent';

export interface AiDjAgentToolHost {
  /** Run the catalogue search over the app's enabled sources. */
  search(queries: readonly string[]): Promise<readonly Track[]>;
  nowPlaying(): Promise<{ title: string; artist: string } | undefined>;
  /**
   * The track objects behind IDs this run already saw. The app is the only source of truth here:
   * the model names IDs, never titles, and the queue is built from what this returns.
   */
  resolve(trackIds: readonly string[]): readonly Track[];
  /** Hand a resolved set to the app as a proposal. Never starts playback. */
  offer(tracks: readonly Track[], note?: string): Promise<AiDjAgentProposal | undefined>;
}

const describe = (track: Track) => ({
  id: track.id.slice(0, 200),
  title: track.title.slice(0, 120),
  artist: (track.artists?.[0] || track.artist || '').slice(0, 120),
  seconds: Number.isFinite(track.durationSec) ? Math.max(0, Math.round(track.durationSec)) : 0,
});

const searchResultSchema: RuntimeSchema<{ tracks: ReturnType<typeof describe>[]; note?: string }> = Object.freeze({
  id: 'dj-search-result',
  version: 1,
  parse(input: unknown): ValidationResult<{ tracks: ReturnType<typeof describe>[]; note?: string }> {
    const value = input as { tracks?: unknown; note?: unknown };
    const tracks = Array.isArray(value?.tracks) ? (value.tracks as ReturnType<typeof describe>[]) : [];
    return { ok: true, value: { tracks, ...(typeof value?.note === 'string' ? { note: value.note.slice(0, 200) } : {}) } };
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

  const search: AiToolDefinition<{ queries: string[] }, { tracks: ReturnType<typeof describe>[]; note?: string }> = {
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
      const tracks = await host.search(args.queries);
      tracks.forEach((track) => seenTrackIds.add(track.id));
      return {
        tracks: tracks.slice(0, 24).map(describe),
        note: tracks.length ? `${tracks.length} tracks` : 'no results — try a different angle',
      };
    },
  };

  const nowPlaying: AiToolDefinition<Record<string, never>, { title?: string; artist?: string; nothingPlaying?: boolean }> = {
    id: AI_DJ_AGENT_TOOLS.nowPlaying,
    version: 1,
    description: 'Read what the player is playing right now, if anything. Use it before talking about the current song.',
    permission: 'read_local',
    argsSchema: djNowPlayingArgsSchema,
    resultSchema: nowPlayingResultSchema,
    dataAccess: { localCategories: [], transfers: [] },
    timeoutMs: 3_000,
    maxCallsPerRequest: 4,
    async execute() {
      const now = await host.nowPlaying();
      return now ? { title: now.title.slice(0, 120), artist: now.artist.slice(0, 120) } : { nothingPlaying: true };
    },
  };

  const propose: AiToolDefinition<{ trackIds: string[]; note?: string }, { accepted: boolean; proposalId?: string; trackCount?: number; reason?: string }> = {
    id: AI_DJ_AGENT_TOOLS.propose,
    version: 1,
    description:
      'Offer a set of tracks to the person as a queue they can accept. Only IDs returned by a search in this conversation may be used. This never starts playback — the person taps to accept.',
    // propose_write: it shows something the user must confirm; it does not change playback.
    permission: 'propose_write',
    argsSchema: djProposeArgsSchema,
    resultSchema: proposeResultSchema,
    dataAccess: { localCategories: [], transfers: [] },
    timeoutMs: 5_000,
    maxCallsPerRequest: 2,
    async execute(args) {
      // Gate one: the ID was returned by a search in this run.
      const known = args.trackIds.filter((id) => seenTrackIds.has(id));
      if (!known.length) {
        return { accepted: false, reason: 'those track IDs were not in any search result — search first, then propose' };
      }
      // Gate two: the app can still resolve them to real tracks.
      const tracks = host.resolve(known);
      if (!tracks.length) return { accepted: false, reason: 'none of those tracks could be resolved' };
      const built = await host.offer(tracks, args.note);
      if (!built) return { accepted: false, reason: 'none of those tracks were eligible to offer' };
      return { accepted: true, proposalId: built.proposalId, trackCount: built.tracks.length };
    },
  };

  registry.register(search);
  registry.register(nowPlaying);
  registry.register(propose);
  registry.seal();
  return { registry, seenTrackIds };
}

/** Registration-time check used by tests: the closed registry accepts exactly these three. */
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
