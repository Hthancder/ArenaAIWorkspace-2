import { matchingDownload } from '../../services/download/downloadRecord';
import { confirmSongRemoval } from './confirmSongRemoval';
import {recordLink} from '../../services/library/deviceArtists';
import {scheduleMenuTrack} from '../../services/ai-dj/scheduleLink';
import {scheduleCopy} from '../../services/ai-dj/scheduledTrack';
import { useAiDjEntries, withAiDjEntry, aiDjEntryTicket } from '../../services/ai-dj/entryVisibility';
import { askAiDjAboutTrack } from '../../services/ai-dj/itemPickerActions';
// The song menu as a native iOS menu (touch and hold a row, or its "…" button) — the everyday
// actions with SF Symbols, sections and an "Add to Playlist" submenu, like Music. The rarer ones
// (block, save to Files …) stay in the full in-app sheet behind "More Options…".

import { useCallback } from 'react';
import { useHolySic } from '../../context/HolySicContext';
import { isLocalTrack, LocalLibrary, localDirOf } from '../../services/local/localLibrary';
import { Playlist, Track } from '../../types/music';
import { existingPlaylistTarget, playlistAddMessage } from '../../services/library/playlistSingleAdd';
import { openLyricsEditor } from '../player/LyricsEditor';
import { openSongEditor } from '../local/SongInfoEditor';
import { sheetIntent } from '../TrackActionSheet';
import type { MenuItem } from '../ui/NativeMenu';
import { useDownloadRequest } from '../download/DownloadOptionsSheet';
import { openTagSheet, tagNames } from '../tags/TagSheet';
import { TagStore, useTags } from '../../services/library/tags';

/** wait for the menu to finish dismissing before presenting something else (iOS ignores a
 *  presentation while another one is animating) */
const AFTER_MENU = 380;
const menuPlaylistId = (p: Playlist) => 'pl:' + JSON.stringify(existingPlaylistTarget(p));

export function useTrackMenu() {
  const {
    prefs,
    isLiked,
    playlists,
    downloads, isOnline,
    addToQueue,stageQueueDraft,
    toggleLike,
    addTrackToPlaylist,
    removeDownloads,
    openCollection,
    setIsPlayerOpen,
    setActionTrack,
    shareTrack,
    startInstantMix,
    showToast,
  } = useHolySic();
  const djEntries = useAiDjEntries();
  const vi = prefs.language === 'vi';
  const requestDownload = useDownloadRequest();
  const guest='guestMode' in prefs&&prefs.guestMode!==false;
  // the menu shows a song's tags: rebuild items when tags change
  const tagsVersion = useTags();

  const itemsFor = useCallback(
    (track: Track): MenuItem[] => {
      const liked = isLiked(track.id,track);
      const offline = !!matchingDownload(track, downloads);
      const local = isLocalTrack(track);
      const userLists = playlists.filter((p) => !p.isSystem);
      const items: MenuItem[] = [
        // the everyday three as one row of icon buttons on top (like Music) — short labels
        {
          id: 'next',
          title: vi ? 'Kế tiếp' : 'Play Next',
          icon: 'text.insert',
          section: 0,
          row: true,
        },
        {
          id: 'queue',
          title: vi ? 'Cuối hàng' : 'Play Last',
          icon: 'text.append',
          section: 0,
          row: true,
        },
        {
          id: 'like',
          title: liked ? (vi ? 'Bỏ thích' : 'Unlike') : vi ? 'Thích' : 'Love',
          icon: liked ? 'heart.fill' : 'heart',
          section: 0,
          row: true,
        },
        {
          id: 'playlist',
          title: vi ? 'Thêm vào playlist' : 'Add to Playlist',
          icon: 'text.badge.plus',
          section: 1,
          children: [
            { id: 'pl-new', title: vi ? 'Playlist mới…' : 'New Playlist…', icon: 'plus' },
            ...(userLists.length > 15 ? [
              { id: 'pl-all', title: vi ? 'Tất cả playlist…' : 'All playlists…', icon: 'magnifyingglass' },
            ] : []),
            ...userLists.slice(0, 15).map((p) => {
              const checked = p.trackIds.includes(track.id);
              return {
                id: menuPlaylistId(p),
                title: p.name,
                subtitle: checked ? (vi ? 'Đã có bài này' : 'Already added')
                  : p.chartSource ? (vi ? 'Thêm sẽ dừng tự cập nhật' : 'Adding stops chart updates') : undefined,
                icon: 'music.note.list',
                checked,
              };
            }),
          ],
        },
      ];
      if(!track.isLive)items.push(
        {id:'draft',title:vi?'Gom vào lượt nghe':'Add to listening draft',icon:'square.stack',section:1},
        {id:'lyrics',title:vi?'Lời bài hát…':'Lyrics…',icon:'text.bubble',section:1});
      const manage:MenuItem[]=[];
      const explore:MenuItem[]=[];
      const tagHint = tagNames(TagStore.idsOfTrack(track.id));
      manage.push({
        id: 'tags',
        title: vi ? 'Gắn thẻ…' : 'Tags…',
        subtitle: tagHint || undefined,
        icon: 'tag',
        section: 1,
      });
      if (local) {
        manage.push(
          {
            id: 'edit',
            title: vi ? 'Sửa thông tin & ảnh bìa' : 'Edit Info & Cover',
            icon: 'pencil',
            section: 1,
          },
          {
            id: 'folder',
            title: vi ? 'Hiện trong thư mục' : 'Show in Folder',
            subtitle: localDirOf(track) || 'HolySic',
            icon: 'folder',
            section: 1,
          }
        );
      } else if (offline || !downloads[track.id]) {
        // A different edition occupies this slot; neither Download nor Remove
        // is valid for the recording the listener actually opened.
        if(offline)manage.push({id:'undownload',title:vi?'Xoá bản tải':'Remove Download',
          icon:'trash',destructive:true,section:1});
        else items.push({id:'download',title:vi?'Tải để nghe offline':'Download for offline',
          icon:'arrow.down.circle',section:1});
      }
      explore.push({
        id: 'artist',
        title: vi ? 'Xem nghệ sĩ' : 'Go to Artist',
        subtitle: track.artist,
        icon: 'music.mic',
        section: 2,
      });
      if (track.albumId) {
        explore.push({
          id: 'album',
          title: vi ? 'Xem album' : 'Go to Album',
          subtitle: track.album || undefined,
          icon: 'square.stack',
          section: 2,
        });
      }
      if(djEntries&&!guest&&!track.isLive&&!track.synthPreset&&
        (offline||local||['audius','innertube','zing','bandcamp','soundcloud'].includes(track.source)))
        explore.push({id:'dj-play-later',title:vi?'Hẹn phát bài này':'Schedule this song',icon:'clock',section:2});
      if(djEntries)explore.push({id:'ask-dj', title:vi?'Hỏi DJ về bài này':'Ask DJ about this track', icon:'bubble.left', section:2});
      explore.push(
        {
          id: 'radio',
          title: vi ? 'Radio từ bài này' : 'Start Station',
          icon: 'dot.radiowaves.left.and.right',
          section: 2,
        },
        {
          id: 'share',
          title: vi ? 'Chia sẻ bài hát…' : 'Share Song…',
          icon: 'square.and.arrow.up',
          section: 2,
        }
      );
      manage.push({id:'more',title:vi?'Xem mọi tuỳ chọn…':'See all track options…',icon:'ellipsis.circle'});
      items.push(
        {id:'discover',title:vi?'Khám phá bài hát':'Explore this song',icon:'safari',section:2,children:explore},
        {id:'manage',title:vi?'Quản lý bài hát':'Manage this song',icon:'slider.horizontal.3',section:2,children:manage}
      );
      return items;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isLiked, downloads, playlists, vi, tagsVersion, djEntries,guest]
  );

  const select = useCallback(
    (track: Track, id: string) => {
      const later = (fn: () => void) => setTimeout(fn, AFTER_MENU);
      if(id==='dj-play-later'){
        const ticket=aiDjEntryTicket(),pick=djEntries&&!guest?scheduleCopy(track):undefined;
        if(!pick){showToast(vi?'Bản này chưa sẵn sàng để hẹn phát.':'This recording is not schedulable yet.');return;}
        later(()=>void withAiDjEntry(()=>setActionTrack(scheduleMenuTrack(track,pick,vi)),ticket));return;
      }
      if(id==='ask-dj'){const ticket=aiDjEntryTicket();later(()=>void withAiDjEntry(()=>askAiDjAboutTrack(track),ticket));return;}
      if (id.startsWith('pl:')) {
        // A native menu can outlive the snapshot that supplied its check marks.
        const pl = playlists.find(p => menuPlaylistId(p) === id);
        if (pl) void addTrackToPlaylist(existingPlaylistTarget(pl), track);
        else showToast(playlistAddMessage({ kind: 'changed' }, vi));
        return;
      }
      switch (id) {
        case 'draft':
          stageQueueDraft([track]);break;
        case 'lyrics':
          if(!track.isLive)later(()=>openLyricsEditor(track));
          break;
        case 'next':
          addToQueue(track, true);
          break;
        case 'queue':
          addToQueue(track, false);
          break;
        case 'like':
          toggleLike(track);
          break;
        case 'pl-all':
        case 'pl-new':
          later(() => {
            sheetIntent.pickPlaylist = id === 'pl-new' ? 'new' : 'all';
            setActionTrack(track);
          });
          break;
        case 'download':
          if (downloads[track.id]) {
            showToast(vi ? 'Bản tải đã thay đổi. Chọn lại bài.' : 'Download changed. Select the song again.');
            return;
          }
          // may ask what comes along (lyrics / video): wait for the menu to close
          later(() => requestDownload([track]));
          break;
        case 'tags':
          later(() => openTagSheet({ kind: 'tracks', tracks: [track] }));
          break;
        case 'undownload': {
          const copy = matchingDownload(track, downloads);
          if (!copy) {
            showToast(vi ? 'Bản tải đã thay đổi. Chọn lại bài.' : 'Download changed. Select the song again.');
            return;
          }
          later(() => confirmSongRemoval(copy, vi, () => { void removeDownloads([copy.track.id], [copy]); }));
          break;
        }
        case 'edit':
          later(() => openSongEditor(track));
          break;
        case 'folder': {
          const dir = localDirOf(track);
          setIsPlayerOpen(false);
          later(() => LocalLibrary.open(dir));
          break;
        }
        case 'artist':
          openCollection(recordLink(track,'artist',isOnline));
          break;
        case 'album':
          if (track.albumId) openCollection(recordLink(track,'album',isOnline));
          break;
        case 'radio':
          startInstantMix(`${track.artist} ${track.genre || ''}`.trim());
          break;
        case 'share':
          later(() => shareTrack(track));
          break;
        case 'more':
          later(() => setActionTrack(track));
          break;
      }
    },
    [
      playlists,
      vi,
      showToast,
      addTrackToPlaylist,
      addToQueue,stageQueueDraft,
      toggleLike,
      setActionTrack,djEntries,guest,
      requestDownload,
      downloads, removeDownloads,
      setIsPlayerOpen,
      openCollection, isOnline,
      startInstantMix,
      shareTrack,
    ]
  );

  return { itemsFor, select };
}
