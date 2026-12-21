// Multi-Module Priority Stream Resolver — inspired by HolySic's SourceModule pipeline
//
// Produces an ordered queue of playable stream candidates. Every enabled module starts resolving
// concurrently and candidates are handed out in priority order — with three speed-ups so a song
// doesn't wait on every module:
//   1. Source Memory: the exact stream / module that played this song before is tried first, and
//      modules on a recent failure streak are tried last (sourceMemory.ts).
//   2. Grace window: if the top-priority module hasn't answered after GRACE_MS, a lower-priority
//      module that already has a stream goes first instead of waiting.
//   3. On iOS, Monochrome FLAC (which needs a one-time download) waits behind instant-start
//      sources unless it is already cached. Apple's 30 s previews are only used when allowed.

import { HolySicPreferences } from '../../constants/preferences';
import { getOrCreateSynthWavUri } from '../../data/curatedCatalog';
import { DiagnosticStep, ModuleServerConfig, ResolvedStream, Track } from '../../types/music';
import { TrackQueryInput } from '../trackMatcher';
import { resolveInnerTubeStream } from './innertubeProvider';
import {deviceMediaUri,privateDeviceTrack} from '../audio/devicePlayback';
import {restoredAppleSample} from './itunesPublicMedia';
import { searchItunesTracks } from './itunesProvider';
import { resolveJioSaavnStream } from './jiosaavnProvider';
import { MONOCHROME_STREAM_HEADERS, resolveMonochromeStream } from './monochromeProvider';
import { SourceMemory } from './sourceMemory';
import {
  resolveSoundCloudStream,
  SoundCloudStream,
  soundCloudStreamsById,
} from './soundcloudProvider';
import { BandcampStream, bandcampStreamById, resolveBandcampStream } from './bandcampProvider';
import { resolveZingStream, ZingStream, zingStreamById } from './zingProvider';
import { InvidiousStream, invidiousAudio, resolveInvidiousStream } from './invidiousProvider';
import { StreamFileCache } from '../audio/streamFileCache';

const GRACE_MS = 1300;

type Candidate = Omit<ResolvedStream, 'diagnostics'>;

const scCandidate = (s: SoundCloudStream): Candidate => ({
  url: s.url,
  source: 'soundcloud',
  sourceLabel: 'SoundCloud',
  qualityLabel: s.qualityLabel,
  codec: s.codec,
});
const bcCandidate = (s: BandcampStream): Candidate => ({
  url: s.url,
  source: 'bandcamp',
  sourceLabel: 'Bandcamp',
  qualityLabel: s.qualityLabel,
  codec: 'MP3',
});
const zingCandidate = (s: ZingStream): Candidate => ({
  url: s.url,
  source: 'zing',
  sourceLabel: 'Zing MP3',
  qualityLabel: s.qualityLabel,
  codec: 'MP3',
});
const invCandidate = (s: InvidiousStream, label = 'YouTube · Invidious'): Candidate => ({
  url: s.url,
  source: 'invidious',
  sourceLabel: label,
  qualityLabel: s.qualityLabel,
  codec: s.codec,
});

export interface StreamCandidateQueue {
  /** Shared, growing diagnostics log for this playback attempt */
  diagnostics: DiagnosticStep[];
  /** Next candidate in priority order, or null when every module is exhausted */
  next(): Promise<ResolvedStream | null>;
}

// Deliberately independent of the fallback producers below. Restoring a named
// session cannot select a different recording, even if another module is faster.
export async function resolveSessionSource(track:Track,kind:'device'|'radio'|'zing'|'bandcamp'|'soundcloud',
    uri?:string):Promise<ResolvedStream|undefined>{
  const diagnostics:DiagnosticStep[]=[];
  const log=(step:DiagnosticStep)=>{diagnostics.push(step)};
  if(kind==='device'){
    if(!deviceMediaUri(uri))return;
    return {url:uri,source:'offline',sourceLabel:'Offline Cache',qualityLabel:track.qualityBadge||'Offline · Cached',
      codec:'Local',isOffline:true,diagnostics};
  }
  if(privateDeviceTrack(track)||track.source!==kind)return;
  if(kind==='radio')return track.isLive&&track.streamUrl?{url:track.streamUrl,source:'radio',sourceLabel:'Radio',
    qualityLabel:track.qualityBadge||'LIVE',codec:'Stream',diagnostics}:undefined;
  const candidates=kind==='zing'?(await zingStreamById(track.id,log)).map(zingCandidate)
    :kind==='soundcloud'?(await soundCloudStreamsById(track.id.slice(3),log)).map(scCandidate)
    :(await bandcampStreamById(track.id,log)).map(bcCandidate);
  const hit=candidates.find(c=>/^https?:\/\//i.test(c.url));
  return hit?{...hit,diagnostics}:undefined;
}

export function createStreamCandidateQueue(
  track: Track,
  prefs: HolySicPreferences,
  monochromeServers: ModuleServerConfig[],
  offlineUri?: string,
  offlineOnly = false,
  signal?: AbortSignal
): StreamCandidateQueue {
  // Bit-perfect: lossless first — Monochrome FLAC leads and is never pushed behind
  // instant-start (lossy) sources
  if (prefs.bitPerfect) {
    prefs = {
      ...prefs,
      preferInstantStart: false,
      moduleOrder: [
        'monochrome',
        ...prefs.moduleOrder.filter((m) => m !== 'monochrome'),
      ] as HolySicPreferences['moduleOrder'],
    };
  }
  const diagnostics: DiagnosticStep[] = [];
  const pushStep = (step: DiagnosticStep) => diagnostics.push(step);
  const producers: Promise<Candidate[]>[] = [];

  // A recovered row is an identity, not a stream. Old downloads and cached streams
  // are keyed by the requested track, not by the identity of the audio they contain.
  if(track.exactAppleRecording){
    const vi=prefs.language==='vi';
    const unavailable=vi?'Không có bản nghe thử đã xác minh cho đúng bản thu này.':'No verified preview for this exact recording.';
    const unavailableStep=()=>pushStep({module:'Apple',step:vi?'Đúng bản thu':'Exact recording',ok:false,detail:unavailable});
    if(!offlineOnly&&!privateDeviceTrack(track)&&prefs.enabledModules.itunes===true&&prefs.allowPreviewFallback===true){
      producers.push(restoredAppleSample(track,signal??new AbortController().signal).catch(()=>undefined).then(url=>{
        if(!url){unavailableStep();return [];}
        pushStep({module:'Apple',step:vi?'Đúng bản thu':'Exact recording',ok:true,detail:vi?'Bản nghe thử Apple đã đối chiếu mã bài.':'Apple preview matched by recording ID.'});
        return [{url,source:'itunes',sourceLabel:'Apple Preview',qualityLabel:'AAC · Preview',codec:'AAC',isPreview:true}];
      }));
    }else unavailableStep();
    return makeQueue(producers,diagnostics,prefs);
  }

  // 1. Offline downloaded file takes highest priority
  if (deviceMediaUri(offlineUri)) {
    pushStep({
      module: 'Offline Storage',
      step: 'Local cache hit',
      ok: true,
      detail: 'Playing directly from device storage',
      latencyMs: 1,
    });
    producers.push(
      Promise.resolve([
        {
          url: offlineUri,
          source: 'offline',
          sourceLabel: 'Offline Cache',
          qualityLabel: track.qualityBadge || 'Offline · Cached',
          codec: 'Local',
          isOffline: true,
        },
      ])
    );
  }

  // Never pass a local track's title/artist to a provider, even when bytes are missing.
  // A restored download in offline mode likewise cannot fall through to a remote direct URL.
  if(privateDeviceTrack(track)||(offlineOnly&&!(track.source==='synth'||track.synthPreset))){
    if(!producers.length)pushStep({module:'Device storage',step:'Local file unavailable',ok:false,detail:'No playable device file; no network lookup was made.'});
    return makeQueue(producers,diagnostics,prefs);
  }

  // 2. Built-in HolySic Sound Lab showcase track (synthesized locally, no network)
  if (track.source === 'synth' || track.synthPreset) {
    producers.push(
      Promise.resolve().then(() => {
        const t0 = Date.now();
        const wavUri = getOrCreateSynthWavUri(
          track.synthPreset || 'dreamy',
          track.durationSec || 32
        );
        pushStep({
          module: 'HolySic Sound Lab',
          step: 'Synthesize stereo PCM',
          ok: true,
          detail: 'PCM 16-bit · 22.05 kHz stereo',
          latencyMs: Date.now() - t0,
        });
        return [
          {
            url: wavUri,
            source: 'synth',
            sourceLabel: 'HolySic Sound Lab',
            qualityLabel: 'PCM 16-bit · 22.05 kHz',
            codec: 'WAV',
            sampleRateHz: 22050,
          } as Candidate,
        ];
      })
    );
    return makeQueue(producers, diagnostics, prefs);
  }

  // 2b. Catalog-only sources carry their own stream: Audius (MP3 320) and live radio stations
  if ((track.source === 'audius' || track.source === 'radio') && track.streamUrl) {
    const radio = track.source === 'radio';
    pushStep({
      module: radio ? 'Radio Browser' : 'Audius',
      step: radio ? 'Live station stream' : 'Artist-uploaded stream',
      ok: true,
      detail: track.qualityBadge || (radio ? 'LIVE' : 'MP3 320 kbps'),
      latencyMs: 1,
    });
    producers.push(
      Promise.resolve([
        {
          url: track.streamUrl,
          source: track.source,
          sourceLabel: radio ? 'Radio' : 'Audius',
          qualityLabel: track.qualityBadge || (radio ? 'LIVE' : 'MP3 320 kbps'),
          codec: radio ? (/\.m3u8/i.test(track.streamUrl) ? 'HLS' : 'Stream') : 'MP3',
        } as Candidate,
      ])
    );
    return makeQueue(producers, diagnostics, prefs);
  }

  // 2b'. SoundCloud / Bandcamp catalog tracks: that exact upload / release (a remix or DJ edit
  // found there has no equal elsewhere); the stream link is asked for now because it expires
  if (track.source === 'soundcloud' && track.id.startsWith('sc-')) {
    producers.push(
      soundCloudStreamsById(track.id.slice(3), pushStep)
        .then((list) => list.map(scCandidate))
        .catch(() => [])
    );
    return makeQueue(producers, diagnostics, prefs);
  }
  if (track.source === 'bandcamp' && track.id.startsWith('bc-')) {
    producers.push(
      bandcampStreamById(track.id, pushStep)
        .then((list) => list.map(bcCandidate))
        .catch(() => [])
    );
    return makeQueue(producers, diagnostics, prefs);
  }
  // Zing MP3 catalog tracks: that song from Zing first; a VIP-only song (no free stream) still
  // plays — the other modules below look for it by title / artist / length
  let zingExact = false;
  if (track.source === 'zing' && track.id.startsWith('zing-')) {
    zingExact = true;
    producers.push(
      zingStreamById(track.id, pushStep)
        .then((list) => list.map(zingCandidate))
        .catch(() => [])
    );
  }

  // 2c. Music video mode with "audio from the video": the sound comes from the very video that is
  // on screen, so picture and sound line up exactly (instead of a different cut of the song)
  const fromVideo =
    !!track.mvId &&
    (track.id.startsWith('ytv-') ||
      (!!prefs.musicVideo && !!prefs.videoAudio && prefs.enabledModules.innertube !== false));
  let mvIndex = -1;
  if (fromVideo) {
    mvIndex = producers.length;
    producers.push(
      resolveInnerTubeStream(
        {
          title: track.title,
          artists: track.artists?.length ? track.artists : [track.artist],
          durationSec: track.durationSec,
          videoId: track.mvId,
        },
        pushStep
      )
        .then((list) =>
          list.map(
            (yt) =>
              ({
                url: yt.url,
                source: 'innertube',
                sourceLabel: 'YouTube MV',
                qualityLabel: yt.qualityLabel.replace('YouTube', 'MV'),
                codec: yt.codec,
                headers: yt.headers,
                gainDb: yt.gainDb,
              }) as Candidate
          )
        )
        // the direct clients didn't give it: the same video through an Invidious instance
        .then(async (list) => {
          if (list.length || prefs.enabledModules.invidious === false || !track.mvId) return list;
          const inv = await invidiousAudio(track.mvId).catch(() => null);
          pushStep({
            module: 'Invidious',
            step: 'Audio from the video',
            ok: !!inv,
            detail: inv ? `${inv.qualityLabel} · ${inv.instance}` : 'No instance served it',
          });
          return inv ? [invCandidate(inv, 'YouTube MV · Invidious')] : [];
        })
        .catch(() => [])
    );
  }

  // 3. Source Memory — what played this song last time goes first
  if (prefs.rememberSources && !fromVideo) {
    const mem = SourceMemory.get(track);
    if (mem?.localUri && StreamFileCache.isLocalUriAlive(mem.localUri)) {
      pushStep({
        module: 'Source Memory',
        step: 'Cached stream file',
        ok: true,
        detail: `${mem.sourceLabel} · ${mem.qualityLabel}`,
        latencyMs: 1,
      });
      producers.push(
        Promise.resolve([
          {
            url: mem.localUri,
            source: mem.module,
            sourceLabel: mem.sourceLabel,
            qualityLabel: mem.qualityLabel,
            codec: mem.codec,
            sampleRateHz: mem.sampleRateHz,
            cacheKey: mem.cacheKey,
            fromMemory: true,
          } as Candidate,
        ])
      );
    } else {
      const reuse = SourceMemory.reusableUrl(track);
      if (reuse?.url) {
        pushStep({
          module: 'Source Memory',
          step: 'Last working source',
          ok: true,
          detail: `${reuse.sourceLabel} · ${reuse.qualityLabel}`,
          latencyMs: 1,
        });
        producers.push(
          Promise.resolve([
            {
              url: reuse.url,
              source: reuse.module,
              sourceLabel: reuse.sourceLabel,
              qualityLabel: reuse.qualityLabel,
              codec: reuse.codec,
              headers: reuse.headers,
              sampleRateHz: reuse.sampleRateHz,
              cacheKey: reuse.cacheKey,
              fromMemory: true,
            } as Candidate,
          ])
        );
      }
    }
  }

  // 4. JioSaavn catalog tracks already carry a direct full-length AAC stream
  if (track.source === 'jiosaavn' && track.streamUrl) {
    pushStep({
      module: 'JioSaavn',
      step: 'Direct catalog stream',
      ok: true,
      detail: track.qualityBadge || 'AAC 320 kbps',
      latencyMs: 2,
    });
    producers.push(
      Promise.resolve([
        {
          url: track.streamUrl,
          source: 'jiosaavn',
          sourceLabel: 'JioSaavn',
          qualityLabel: track.qualityBadge || 'AAC 320 kbps',
          codec: 'AAC',
        },
      ])
    );
  }

  const query: TrackQueryInput = {
    title: track.title,
    artists: track.artists?.length ? track.artists : [track.artist],
    album: track.album,
    durationSec: track.durationSec,
    isrc: track.isrc,
    videoId: track.videoId,
  };

  const safe = (p: Promise<Candidate[]>): Promise<Candidate[]> => p.catch(() => []);

  // 5. Every enabled module starts now (in parallel); results are consumed in priority order
  const order = prefs.rememberSources
    ? SourceMemory.rankModules(prefs.moduleOrder, track)
    : prefs.moduleOrder;
  for (const modId of order) {
    // Apple previews follow the single "Allow 30-second previews" switch (checked below)
    if (modId !== 'itunes' && !prefs.enabledModules[modId]) continue;

    if (modId === 'monochrome') {
      producers.push(
        safe(
          resolveMonochromeStream(query, monochromeServers, pushStep).then((mono) =>
            mono
              ? [
                  {
                    url: mono.url,
                    source: 'monochrome',
                    sourceLabel: 'Monochrome',
                    qualityLabel: mono.qualityLabel,
                    codec: 'FLAC',
                    sampleRateHz: mono.sampleRateHz,
                    headers: MONOCHROME_STREAM_HEADERS,
                    cacheKey: `mono-${mono.id}`,
                    gainDb: mono.gainDb,
                    peak: mono.peak,
                  } as Candidate,
                ]
              : []
          )
        )
      );
    }

    if (modId === 'jiosaavn') {
      producers.push(
        safe(
          resolveJioSaavnStream(query, prefs.preferredJioSaavnQuality, pushStep).then((saavn) =>
            saavn
              ? [
                  {
                    url: saavn.url,
                    source: 'jiosaavn',
                    sourceLabel: 'JioSaavn',
                    qualityLabel: saavn.qualityLabel,
                    codec: 'AAC',
                  } as Candidate,
                ]
              : []
          )
        )
      );
    }

    if (modId === 'innertube') {
      producers.push(
        safe(
          resolveInnerTubeStream(query, pushStep).then((list) =>
            list.map(
              (yt) =>
                ({
                  url: yt.url,
                  source: 'innertube',
                  sourceLabel: 'YouTube Music',
                  qualityLabel: yt.qualityLabel,
                  codec: yt.codec,
                  headers: yt.headers,
                  gainDb: yt.gainDb,
                }) as Candidate
            )
          )
        )
      );
    }

    if (modId === 'soundcloud') {
      producers.push(
        safe(resolveSoundCloudStream(query, pushStep).then((list) => list.map(scCandidate)))
      );
    }

    if (modId === 'bandcamp') {
      producers.push(
        safe(resolveBandcampStream(query, pushStep).then((list) => list.map(bcCandidate)))
      );
    }

    // (a Zing track already asked Zing for its own song above)
    if (modId === 'zing' && !zingExact) {
      producers.push(
        safe(resolveZingStream(query, pushStep).then((list) => list.map(zingCandidate)))
      );
    }

    if (modId === 'invidious') {
      producers.push(
        safe(
          resolveInvidiousStream(query, pushStep).then((list) => list.map((x) => invCandidate(x)))
        )
      );
    }

    if (modId === 'itunes') {
      if (!prefs.allowPreviewFallback) {
        pushStep({
          module: 'Apple Preview',
          step: '30s preview fallback',
          ok: null,
          detail: 'Off — only full-length sources are used (Settings → Source modules)',
        });
        continue;
      }
      producers.push(
        safe(
          (async (): Promise<Candidate[]> => {
            if (track.source === 'itunes' && track.streamUrl?.startsWith('http')) {
              pushStep({
                module: 'Apple Preview',
                step: 'Direct CDN AAC',
                ok: true,
                detail: 'AAC · 30s preview',
                latencyMs: 2,
              });
              return [
                {
                  url: track.streamUrl,
                  source: 'itunes',
                  sourceLabel: 'Apple Preview',
                  qualityLabel: 'AAC · 30s preview',
                  codec: 'AAC',
                  isPreview: true,
                },
              ];
            }
            const t0 = Date.now();
            const itunesLookup = await searchItunesTracks(
              `${track.artist} ${track.title}`,
              4,
              'VN'
            );
            const hit = itunesLookup.find((c) => c.streamUrl);
            pushStep({
              module: 'Apple Preview',
              step: 'Catalog match',
              ok: !!hit?.streamUrl,
              detail: hit ? `${hit.title} · 30s preview` : 'No preview available',
              latencyMs: Date.now() - t0,
            });
            return hit?.streamUrl
              ? [
                  {
                    url: hit.streamUrl,
                    source: 'itunes',
                    sourceLabel: 'Apple Preview',
                    qualityLabel: 'AAC · 30s preview',
                    codec: 'AAC',
                    isPreview: true,
                  },
                ]
              : [];
          })()
        )
      );
    }
  }

  // 6. Whatever direct URL the catalog item carried (e.g. a Monochrome streamer URL)
  const directIsPreview = track.source === 'itunes';
  if (
    track.streamUrl &&
    track.source !== 'jiosaavn' &&
    (!directIsPreview || prefs.allowPreviewFallback)
  ) {
    producers.push(
      Promise.resolve([
        {
          url: track.streamUrl,
          source: track.source,
          sourceLabel: 'Direct Stream',
          qualityLabel: track.qualityBadge || 'Direct Stream',
          codec: track.source === 'monochrome' ? 'FLAC' : 'AAC',
          isPreview: directIsPreview,
          ...(track.source === 'monochrome'
            ? { headers: MONOCHROME_STREAM_HEADERS, cacheKey: track.id }
            : {}),
        },
      ])
    );
  }

  // the video's own audio is waited for (no grace-window jump to another cut of the song)
  if (mvIndex >= 0) {
    const mv = producers[mvIndex];
    for (let i = mvIndex + 1; i < producers.length; i++) {
      const p = producers[i];
      producers[i] = Promise.all([p, mv.catch(() => [])]).then(([v]) => v);
    }
  }
  return makeQueue(producers, diagnostics, prefs);
}

interface Slot {
  promise: Promise<void>;
  done: boolean;
  value: Candidate[];
}

function makeQueue(
  producers: Promise<Candidate[]>[],
  diagnostics: DiagnosticStep[],
  prefs: Pick<HolySicPreferences, 'preferInstantStart'>
): StreamCandidateQueue {
  const slots: Slot[] = producers.map((p) => {
    const slot: Slot = { done: false, value: [], promise: Promise.resolve() };
    slot.promise = p
      .then((v) => {
        slot.value = v || [];
      })
      .catch(() => {
        slot.value = [];
      })
      .finally(() => {
        slot.done = true;
      });
    return slot;
  });
  const graceDeadline = Date.now() + GRACE_MS;
  const buffer: Candidate[] = [];
  const deferred: Candidate[] = []; // FLAC that needs a one-time download on iOS
  const previews: Candidate[] = []; // Apple 30 s previews — always last
  const seen = new Set<string>();

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  const consume = (slot: Slot) => {
    slots.splice(slots.indexOf(slot), 1);
    for (const c of slot.value) {
      if (!c.url || seen.has(c.url)) continue;
      seen.add(c.url);
      if (c.isPreview) previews.push(c);
      else if (
        prefs.preferInstantStart &&
        !c.fromMemory &&
        StreamFileCache.needsLocalFile(c.codec, c.url) &&
        !StreamFileCache.cachedUri(c.cacheKey || '')
      )
        deferred.push(c);
      else buffer.push(c);
    }
  };

  return {
    diagnostics,
    async next() {
      while (buffer.length === 0 && slots.length > 0) {
        const head = slots[0];
        if (head.done) {
          consume(head);
          continue;
        }
        const graceLeft = graceDeadline - Date.now();
        if (graceLeft > 0) {
          await Promise.race([head.promise, sleep(graceLeft)]);
          if (head.done) continue;
        }
        // Top priority module is still busy: take a lower-priority module that already has a stream
        const ready = slots.find((sl) => sl.done && sl.value.length > 0);
        if (ready) {
          consume(ready);
          continue;
        }
        // Drop finished-but-empty slots, then wait for whichever module answers next
        slots.filter((sl) => sl.done).forEach((sl) => consume(sl));
        if (slots.length > 0) await Promise.race(slots.map((sl) => sl.promise));
      }
      const c = buffer.shift() || deferred.shift() || previews.shift();
      return c ? { ...c, diagnostics: [...diagnostics] } : null;
    },
  };
}

/**
 * Convenience: first candidate only (used by the offline downloader).
 * Returns null when nothing could be resolved.
 */
export async function resolvePlayableStream(
  track: Track,
  prefs: HolySicPreferences,
  monochromeServers: ModuleServerConfig[],
  offlineUri?: string,
  offlineOnly = false
): Promise<ResolvedStream | null> {
  return createStreamCandidateQueue(track, prefs, monochromeServers, offlineUri, offlineOnly).next();
}
