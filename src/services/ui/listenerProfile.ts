// D.4 lives outside theme packs, app preferences and exports. Only the local,
// recompressed square is retained. No source URL, original file or picker info.
export const PROFILE_KEY = '@holysic/listener_profile_v1';
export type Profile = {
  version: 1;
  revision: number;
  photo: string;
  signature: string;
  showHome: boolean;
};
export const blank: Profile = { version: 1, revision: 0, photo: '', signature: '', showHome: false };
const fields = ['signature', 'showHome', 'photo'] as const;
export type ProfileField = typeof fields[number];

export function graphemes(value: string) {
  const normalized = value.normalize('NFC');
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(normalized), part => part.segment);
  }
  // Older Hermes: keep combining diacritics, emoji families, skin tones and flag pairs whole.
  const out: string[] = [];
  let pair = false;
  for (const ch of normalized) {
    const cp = ch.codePointAt(0)!;
    const flag = cp >= 0x1f1e6 && cp <= 0x1f1ff;
    const last = out[out.length - 1];
    if (last && (last.endsWith('\u200d') || ch === '\u200d' || /\p{Mark}/u.test(ch) ||
      (cp >= 0x1f3fb && cp <= 0x1f3ff) || (flag && pair))) out[out.length - 1] += ch;
    else out.push(ch);
    pair = flag && !pair;
  }
  return out;
}

export const tidySignature = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().normalize('NFC');

export function readProfile(raw: string | null): Profile {
  if (raw === null) return blank;
  const p = JSON.parse(raw);
  if (p?.version !== 1 || !Number.isSafeInteger(p.revision) || p.revision < 0 ||
      typeof p.showHome !== 'boolean' || typeof p.signature !== 'string' ||
      p.signature.length > 4096 || graphemes(p.signature).length > 60 ||
      typeof p.photo !== 'string' || p.photo.length > 786432 ||
      (p.photo && !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(p.photo))) {
    throw Error('Invalid listener profile');
  }
  return { version: 1, revision: p.revision, signature: tidySignature(p.signature), photo: p.photo, showHome: p.showHome };
}

export function mergeProfile(base: Profile, latest: Profile, draft: Profile) {
  const next = { ...latest };
  for (const key of fields) {
    if (draft[key] === base[key] || draft[key] === latest[key]) continue;
    if (base[key] !== latest[key]) return { conflict: key, latest } as const;
    Object.assign(next, { [key]: draft[key] });
  }
  if (!next.photo && !next.signature) next.showHome = false;
  return { next: readProfile(JSON.stringify({ ...next, revision: latest.revision + 1 })) } as const;
}
