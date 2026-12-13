import type {TextItem} from './linkImport';
export function parseTextList(raw: string): TextItem[] {
  const parts = raw
    .split(/[\r\n]/.test(raw) ? /\r?\n|\r/ : /;|,(?![^()]*\))/)
    .map((l) =>
      l
        .replace(/^\s*\d+[.)\s-]+/, '')
        .replace(/^[-•*]\s*/, '')
        .trim()
    )
    .filter((l) => l.length >= 2 && !l.startsWith('#'));
  return parts.slice(0, 200).map((line) => {
    const m = line.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    // "Artist - Title" is the common copy/paste format; keep the whole line as title otherwise
    return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: line, artist: '' };
  });
}
