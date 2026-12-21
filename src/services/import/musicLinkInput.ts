export type ParsedLink =
  | { kind: 'youtube-video'; id: string }
  | { kind: 'youtube-playlist'; id: string }
  | { kind: 'spotify'; type: SpotifyType; id: string }
  /** spotify.link/… share links: the real link is behind a redirect */
  | { kind: 'spotify-short'; url: string }
  | { kind: 'apple'; type: 'song' | 'album' | 'playlist'; id: string; url: string }
  | { kind: 'deezer' | 'soundcloud' | 'bandcamp' | 'zing' | 'other'; url: string };

export type SpotifyType = 'track' | 'playlist' | 'album' | 'artist';

export function looksLikeLink(text: string): boolean {
  return /^(https?:\/\/|www\.|open\.spotify|music\.youtube|youtu\.be|youtube\.com|spotify:)/i.test(
    text.trim()
  );
}

export function parseMusicLink(raw: string): ParsedLink | null {
  const text = raw.trim();
  const spUri = text.match(/^spotify:(track|playlist|album|artist):([A-Za-z0-9]{22})/);
  if (spUri) return { kind: 'spotify', type: spUri[1] as 'track', id: spUri[2] };
  // React Native's URL polyfill lacks hostname/pathname/searchParams, so parse by hand
  const href = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  const hm = href.match(/^https?:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i);
  if (!hm) return null;
  const host = hm[1].toLowerCase().replace(/^www\.|^m\./, '');
  const isHost=(domain:string)=>host===domain||host.endsWith('.'+domain);
  const pathname = hm[2] || '/';
  const query = hm[3] || '';
  const param = (name: string) => (query.match(new RegExp(`[?&]${name}=([^&]+)`)) || [])[1];

  if (host === 'youtu.be') {
    const id = pathname.slice(1, 12);
    return id.length === 11 ? { kind: 'youtube-video', id } : null;
  }
  if (isHost('youtube.com')) {
    const list = param('list');
    const v =
      (param('v') || '').slice(0, 11) ||
      (pathname.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})/) || [])[1];
    if (list && (!v || pathname.startsWith('/playlist')))
      return { kind: 'youtube-playlist', id: list };
    if (v && v.length === 11) return { kind: 'youtube-video', id: v };
    if (list) return { kind: 'youtube-playlist', id: list };
    return null;
  }
  if (host === 'spotify.link' || host === 'spotify.app.link')
    return { kind: 'spotify-short', url: href };
  if (isHost('spotify.com')) {
    const m = pathname.match(
      /\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|playlist|album|artist)\/([A-Za-z0-9]{22})/
    );
    return m ? { kind: 'spotify', type: m[1] as 'track', id: m[2] } : null;
  }
  if (isHost('music.apple.com')) {
    const song = param('i');
    const m = pathname.match(/\/(album|playlist|song)\/(?:[^/]*\/)?([a-z0-9.\-]+)\/?$/i);
    if (song && /^\d+$/.test(song)) return { kind: 'apple', type: 'song', id: song, url: href };
    if (m) return { kind: 'apple', type: m[1].toLowerCase() as 'album', id: m[2], url: href };
    return null;
  }
  if (isHost('deezer.com') || host === 'deezer.page.link' || host === 'dzr.page.link')
    return { kind: 'deezer', url: href };
  if (isHost('soundcloud.com') || host === 'soundcloud.app.goo.gl')
    return { kind: 'soundcloud', url: href };
  if (isHost('bandcamp.com')) return { kind: 'bandcamp', url: href };
  if (host === 'zingmp3.vn' || host === 'mp3.zing.vn') return { kind: 'zing', url: href };
  return { kind: 'other', url: href };
}
