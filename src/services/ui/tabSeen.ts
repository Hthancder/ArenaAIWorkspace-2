// Is this part of a tab actually seen? Tabs stay mounted once visited (scroll position, search
// text survive a switch), so a hidden tab's live bits — playing-now bars, demo previews, loops —
// would keep running unseen. `useTabSeen` is false while its tab isn't the one shown, while the
// open player hides the app, under a full-screen editor and in the background.
// Outside a tab (the player, sheets) only the last three apply.

import React, { useContext } from 'react';
import { useOnScreen } from '../appActivity';
import { usePlayerHidesApp } from './playerStack';

export const TabSeenContext = React.createContext<boolean | null>(null);

export function useTabSeen(): boolean {
  const tab = useContext(TabSeenContext);
  const onScreen = useOnScreen();
  const hidden = usePlayerHidesApp();
  // inside a tab the player hides it; outside one (the player itself, its sheets) it doesn't
  return onScreen && (tab === null || (tab && !hidden));
}
