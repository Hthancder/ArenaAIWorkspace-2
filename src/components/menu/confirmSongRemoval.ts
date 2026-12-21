import type { DownloadedTrackMeta } from '../../types/music';
import { confirmAsk } from '../library/confirmAsk';

/** The native menu and the in-app sheet offer the same destructive operation.
 * Name the actual stored recording (including edition) before dropping its bytes. */
export function confirmSongRemoval(copy: DownloadedTrackMeta, vi: boolean, remove: () => void) {
  const {title, artist, album, releaseYear} = copy.track;
  const detail = [title, artist, album, releaseYear].filter(Boolean).join(' · ');
  const keep = vi ? 'Bài vẫn còn trong playlist.' : 'The song stays in your playlists.';
  const video = copy.withMv ? vi ? 'Xoá cả MV đi kèm. ' : 'This also removes the included video. ' : '';
  confirmAsk(
    vi ? 'Xoá bản tải?' : 'Remove this download?',
    detail + '\n' + video + keep,
    vi ? 'Xoá' : 'Remove', vi ? 'Huỷ' : 'Cancel', remove,
  );
}
