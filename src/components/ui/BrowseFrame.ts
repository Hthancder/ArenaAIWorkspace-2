import {createContext,useContext} from 'react';

// The dock includes the Home indicator, mini player, scaled labels and
// optional lyric ticker. List tails only need a small gap above its real edge.
export const BrowseFrame=createContext<{keyboard:number;clearance?:number}>({keyboard:0});
export function useDockClearance(){return useContext(BrowseFrame).clearance}
