/** A local transcript marker. The provider receives a separately structured text field. */
const marker = 'HolySic-SharedMusic/1\n';
export const SHARED_MUSIC_TEXT_MAX = 1600;

export interface SharedMusicDraft {
  text: string;
  trimmed: boolean;
  omitted: boolean;
}

export function prepareSharedMusicText(value: string): SharedMusicDraft {
  const clean = value.replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '');
  // Plain text edition. Avoid sending signed URLs, file pointers or page data.
  const text = clean.replace(/(?:https?:\/\/|(?:file|content|blob):|www\.)[^\s<>]+/giu, '').trim();
  let clipped = text.slice(0, SHARED_MUSIC_TEXT_MAX);
  clipped = clipped.replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  return {text:clipped, trimmed:text.length>SHARED_MUSIC_TEXT_MAX, omitted:text!==clean.trim()};
}

export function makeSharedMusicMessage(text: string): string | undefined {
  const draft=prepareSharedMusicText(text);
  if (!draft.text || draft.trimmed) return;
  return marker+draft.text;
}

export function readSharedMusicMessage(message: string): string | undefined {
  if (!message.startsWith(marker)) return;
  const body=message.slice(marker.length);
  return makeSharedMusicMessage(body)===message ? body : undefined;
}

// v44 flattened the first shared message into an auto-generated session title.
export function isLegacyShareTitle(title:string):boolean {
  return title.startsWith(marker.trimEnd() + ' ');
}
