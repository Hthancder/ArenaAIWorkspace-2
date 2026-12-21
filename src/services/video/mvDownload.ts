// Byte transport only. No player or discovery state, and no signed URLs in storage.
import {Directory, File, Paths} from 'expo-file-system';
import {createDownloadResumable} from 'expo-file-system/legacy';
import type {VideoStream} from './videoService';
import type {MvWrite} from './mvTransfers';
import {validSavedVideoHeader} from './mvOptimizePolicy';

const length = (n?: number) => n && n > 0 && Number.isSafeInteger(n) ? n : 0;

// Do not let a dead connection monopolise the serial queue. Slow, healthy
// downloads keep resetting this timer, regardless of their total duration.
function monitor(write: MvWrite, stop: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const tick = () => {
    clearTimeout(timer);
    timer = setTimeout(stop, 60_000);
  };
  write.signal.addEventListener('abort', stop);
  tick();
  return {
    tick,
    close() {
      clearTimeout(timer);
      write.signal.removeEventListener('abort', stop);
    },
  };
}

/** Reject truncated MP4 boxes even when the server mislabels a prefix as
 * a complete 200. Only peek at top-level headers, never scan the movie. */
async function validBody(bytes: number, expected: number, web: boolean,
  read: (at: number) => Promise<Uint8Array>) {
  if (bytes < 50_000 || (expected && bytes !== expected)) return false;
  const start = await read(0);
  if (!validSavedVideoHeader(start, web)) return false;
  if (start[0] === 0x1a && start[1] === 0x45) return true; // WebM
  let movie = false;
  let media = false;
  for (let at = 0, i = 0; at < bytes && i < 16; i++) {
    const head = at ? await read(at) : start;
    if (head.byteLength < 8) return false;
    const data = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const type = data.getUint32(4);
    if (type === 0x6d6f6f76) movie = true; // moov
    if (type === 0x6d646174) media = true; // mdat
    let size = data.getUint32(0);
    if (size === 0) break; // box extends to EOF
    if (size === 1) {
      if (head.byteLength < 16 || data.getUint32(8) !== 0) return false;
      size = data.getUint32(12);
      if (size < 16) return false;
    }
    if (size < 8 || size > bytes - at) return false;
    at += size;
  }
  return movie && media;
}

export async function webVideo(stream: VideoStream, write: MvWrite) {
  const controller = new AbortController();
  const watch = monitor(write, () => controller.abort());
  try {
    const response = await fetch(stream.url, {signal: controller.signal, credentials: 'omit'});
    if (response.status !== 200 || response.headers.has('Content-Range')) {
      controller.abort();
      return null;
    }
    const declared = response.headers.get('Content-Encoding') ? 0 :
      length(Number(response.headers.get('Content-Length')));
    const expected = length(stream.bytes) || declared;
    let received = 0;
    write.progress(0, expected);
    // Pipe into the browser's Blob consumer, not a second retained JS copy.
    const body = response.body && typeof TransformStream !== 'undefined'
      ? new Response(response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, sink) {
          if (!write.valid()) throw Error('stale MV');
          watch.tick();
          received += chunk.byteLength;
          write.progress(received, expected);
          sink.enqueue(chunk);
        },
      })), {headers: {'Content-Type': response.headers.get('Content-Type') || 'video/mp4'}})
      : response;
    const blob = await body.blob();
    if (controller.signal.aborted || !write.valid() || (declared && declared !== blob.size)) return null;
    write.progress(blob.size, expected);
    return await validBody(blob.size, expected, true,
      async at => new Uint8Array(await blob.slice(at, at + 16).arrayBuffer())) ? blob : null;
  } finally {
    watch.close();
  }
}

// SDK 55: same progress-capable Expo module used by audio downloads.
// Never treat a cancellation as an excuse to start an untracked retry.
async function nativePart(url: string, file: File, headers: VideoStream['headers'],
  write: MvWrite, total: number, offset = 0) {
  if (!write.valid()) return false;
  let declared = 0;
  const task = createDownloadResumable(url, file.uri, headers ? {headers} : {}, event => {
    if (stopped) return;
    if (!write.valid()) { stop(); return; }
    watch.tick();
    declared = length(event.totalBytesExpectedToWrite);
    write.progress(offset + event.totalBytesWritten, total || declared);
  });
  let stopped = false;
  const stop = () => {
    if (!stopped) void task.cancelAsync().catch(() => {});
    stopped = true;
  };
  const watch = monitor(write, stop);
  try {
    const res = await task.downloadAsync();
    return !stopped && write.valid() && !!res &&
      (res.status === 200 || res.status === 206 && total > 0) &&
      (!declared || declared === file.size);
  } finally {
    watch.close();
    // The SDK's legacy download task removes its progress listener on cancel,
    // not on success. A settled task is already detached from the native file.
    stop();
  }
}

/** One private file per attempt. A cancelled task never replaces an older MV. */
export async function nativeVideo(dir: Directory, name: string, stream: VideoStream, write: MvWrite) {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, name + '.mp4');
  if (file.exists) return null;
  const bytes = length(stream.bytes);
  let keep = false;
  try {
    let ok = await nativePart(stream.url, file, stream.headers, write, bytes);
    if (!write.valid()) return null;
    // Adaptive sources may serve only a piece. Preserve the existing ranged
    // fallback, validating each piece, never publishing a one-shot fragment.
    if (bytes && (!ok || file.size !== bytes) && /(^|\.)googlevideo\.com$/.test(new URL(stream.url).hostname)) {
      if (file.exists) file.delete();
      file.create();
      const out = file.open();
      const part = new File(Paths.cache, name + '.part');
      const chunk = 8 * 1024 * 1024;
      try {
        for (let at = 0; at < bytes; at += chunk) {
          const end = Math.min(bytes, at + chunk) - 1;
          const url = stream.url + (stream.url.includes('?') ? '&' : '?') + 'range=' + at + '-' + end;
          if (!await nativePart(url, part, stream.headers, write, bytes, at) ||
              part.size !== end - at + 1) return null;
          out.writeBytes(await part.bytes());
        }
        ok = true;
      } finally {
        out.close();
        if (part.exists) part.delete();
      }
    }
    if (!ok || !write.valid()) return null;
    const reader = file.open();
    try {
      if (!await validBody(file.size, bytes, false, async at => {
        reader.offset = at;
        return reader.readBytes(Math.min(16, file.size - at));
      })) return null;
    } finally {
      reader.close();
    }
    if (!write.valid()) return null;
    write.progress(file.size, bytes);
    keep = true;
    return file;
  } finally {
    if (!keep && file.exists) file.delete();
  }
}
