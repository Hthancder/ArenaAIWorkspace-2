import type { HolySicPreferences } from '../../constants/preferences';

export type CoverEffect = Exclude<HolySicPreferences['fullCoverEffect'], 'auto'>;

// Existing installations keep their global light-off preference. Once explicitly chosen
// here, the scene is independent of MV fit, player skins and video ambient lighting.
export function coverEffect(mode: HolySicPreferences['fullCoverEffect'], level: number): CoverEffect {
  switch (mode) {
    case 'off': case 'light': case 'mirror': case 'both': return mode;
    default: return level > 0 ? 'both' : 'off';
  }
}

// No timers, audio position, or control visibility in this calculation. The album and
// the subtitles don't move every time the controls fade or the effects tray opens.
export function coverStage(w: number, h: number, left: number, right: number,
  top: number, bottom: number, subtitles: boolean, status: boolean, font: number) {
  const width = w - left - right;
  const split = w > h && width >= 424;
  const rail = split ? Math.min(width * 0.47, Math.max(h, width * 0.38)) : 0;
  const column = width - rail;
  const x = left + rail;
  const end = h - bottom - 51; // room for the scrubber, times and home indicator
  const short = end - top < 470;
  const transport = short ? 64 : 80;
  const centerY = end - transport / 2;
  const statusH = status ? 48 : 0;
  const textEnd = end - transport - statusH;
  const available = Math.max(0, textEnd - top);
  const rows = !split && available > 500 ? 4 : 3;
  const room = subtitles ? Math.min(162, available * (split ? 1 : 0.30)) : 0;
  const maxFont = Math.floor((room - 14) / (rows * 1.36));
  const scale = Math.min(split ? 0.95 : 1, Math.max(12, maxFont) / (font * .95));
  const lyricsHeight = subtitles ? Math.round(Math.round(font * .95 * scale) * 1.36) * rows + 14 : 62;
  const height = Math.max(0, (split ? end + 43 : textEnd - room) - top);
  // Give some of the floor back to the photograph. A side-by-side lyric
  // lane can use the extra height without moving a caption or control.
  const side = Math.round(Math.min(split ? rail * .92 : width * .95, height * (split ? .76 : .80), 560));
  const artY = Math.round(top + (height - side * (split ? 1.23 : 1.14)) / 2);
  const textY = Math.round(textEnd - ((split ? available : room) + lyricsHeight) / 2);
  // Compress the reflection, not the lyrics, on a short phone. Do not let the
  // mirrored text or faces behind a caption compete with the actual words.
  const floorEnd = split ? end + 48 : textY - 6;
  const depth = Math.max(0, Math.min(side * .43, floorEnd - artY - side - 5));
  return {
    artY, textY, depth,
    split, x, column, centerY, rows, scale, side,
    artX: Math.round(left + ((split ? rail : width) - side) / 2),
    statusY: textEnd, trayHeight: Math.max(100, end - top + 44),
  };
}
