// The lyrics delay as people read and type it (pure: shared by the panel and its tests).

/** "+1.50 s" · "−1:05.20" */
export function fmtOffset(sec: number): string {
  const sign = sec > 0.0049 ? '+' : sec < -0.0049 ? '−' : '';
  const a = Math.abs(sec);
  if (a < 60) return `${sign}${a.toFixed(2)} s`;
  const m = Math.floor(a / 60);
  return `${sign}${m}:${(a - m * 60).toFixed(2).padStart(5, '0')}`;
}

/** what the user typed, in ms ("12.5", "-3", "1:05", "-1:05,5", "+2s") — null if not a time */
export function parseOffsetInput(raw: string): number | null {
  const t = raw
    .trim()
    .replace(/[−–—]/g, '-')
    .replace(/,/g, '.')
    .replace(/\s*(s|giây|sec)$/i, '');
  const m = t.match(/^([+-]?)(?:(\d+):)?(\d+(?:\.\d*)?|\.\d+)$/);
  if (!m) return null;
  const sec = (m[2] ? parseInt(m[2], 10) * 60 : 0) + parseFloat(m[3]);
  if (!Number.isFinite(sec)) return null;
  return Math.round((m[1] === '-' ? -sec : sec) * 1000);
}
