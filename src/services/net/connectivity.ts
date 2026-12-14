// Online / offline state for the offline banner (idea from OpenSpot Music's useConnectivity hook).

import NetInfo from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

// Delay automatic Home requests until native connectivity is known. Other playback
// paths retain their existing optimistic startup while NetInfo is pending.
const browserOffline=()=>Platform.OS==='web' && typeof navigator!=='undefined' && navigator.onLine===false;
export function useConnectivity() {
  const [online, setOnline] = useState<boolean|null>(()=>Platform.OS==='web' ? !browserOffline() : null);
  useEffect(() => {
    const unsub = NetInfo.addEventListener((s) => {
      // isInternetReachable is null while unknown — only treat an explicit false as offline
      if(Platform.OS!=='web' && s.isConnected==null && s.isInternetReachable==null)return;
      setOnline(!browserOffline() && !(s.isConnected === false || s.isInternetReachable === false));
    });
    // web: NetInfo only follows navigator.connection — the browser's own online/offline events
    // are the reliable signal there
    let off = () => {};
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const on = () => setOnline(true);
      const down = () => setOnline(false);
      window.addEventListener('online', on);
      window.addEventListener('offline', down);
      if (typeof navigator !== 'undefined' && navigator.onLine === false) setOnline(false);
      off = () => {
        window.removeEventListener('online', on);
        window.removeEventListener('offline', down);
      };
    }
    return () => {
      unsub();
      off();
    };
  }, []);
  return {isOnline:online!==false,networkReady:online!==null};
}
