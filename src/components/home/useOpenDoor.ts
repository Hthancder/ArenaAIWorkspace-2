// Opens one of the twelve Home shortcuts (pinned on Home, or tapped in the ⋯ sheet).

import { useCallback } from 'react';
import { useHolySic } from '../../context/HolySicContext';
import { DoorId } from '../../services/home/homeLayout';
import { LocalLibrary } from '../../services/local/localLibrary';
import { LibraryNav } from '../../services/ui/libraryNav';

export function useOpenDoor(): (id: DoorId) => void {
  const {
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
