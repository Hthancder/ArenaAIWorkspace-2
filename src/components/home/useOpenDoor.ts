// Opens one of the twelve Home shortcuts (pinned on Home, or tapped in the ⋯ sheet).

import { useCallback } from 'react';
import { useHolySic } from '../../context/HolySicContext';
import { DoorId } from '../../services/home/homeLayout';
import { LocalLibrary } from '../../services/local/localLibrary';
import { LibraryNav } from '../../services/ui/libraryNav';

export function useOpenDoor(): (id: DoorId) => void {
  const {
    playlists, prefs, isOnline, showToast,
    haptic,
    openCollection,
    startInstantMix,
    openRadio,
    openCharts,
    setIsRecapOpen,
    setIsAudioLabOpen,
    setActiveTab,
    openImport,
  } = useHolySic();
  return useCallback(
    (id: DoorId) => {
      if (id !== 'mixit') haptic('light');
      const key=id.slice(id.indexOf(':')+1);
      const missing=()=>showToast(prefs.language==='vi'?'Nguồn chưa khả dụng. Giữ ô ghim để chỉnh.':'Source unavailable. Hold to edit.');
      if(id.startsWith('playlist:'))return playlists.some(p=>p.id===key)
        ? openCollection({kind:'playlist',playlistId:key}) : missing();
      if(id.startsWith('album:') || id.startsWith('artist:')){
        if(!isOnline || !prefs.enabledModules.itunes)return missing();
        if(id.startsWith('album:'))return openCollection({kind:'album',id:key});
        return openCollection({kind:'artist',id:key,name:prefs.homeLayout?.sourceLabels?.[id]?.name || key});
      }
      switch (id) {
        case 'liked':
          return openCollection({ kind: 'liked' });
        case 'downloads':
          return openCollection({ kind: 'offline' });
        case 'mixit':
          return void startInstantMix();
        case 'radio':
          return openRadio();
        case 'local':
          return LocalLibrary.open();
        case 'charts':
          return openCharts();
        case 'recap':
          return setIsRecapOpen(true);
        case 'lab':
          return setIsAudioLabOpen(true);
        case 'history':
        case 'playlists':
          LibraryNav.open(id);
          return setActiveTab('library');
        case 'list':
          return openImport('list');
        case 'search':
          return setActiveTab('search');
      }
    },
    [
      playlists,prefs,isOnline,showToast,
      haptic,
      openCollection,
      startInstantMix,
      openRadio,
      openCharts,
      setIsRecapOpen,
      setIsAudioLabOpen,
      setActiveTab,
      openImport,
    ]
  );
}
