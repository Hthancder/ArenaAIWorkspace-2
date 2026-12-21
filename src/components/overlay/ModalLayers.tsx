// Modal layers — why this exists: on iOS a React Native <Modal> is presented by the view
// controller it lives under. Two sibling modals at the app root can't both be on screen: while
// the full-screen player (a Modal) is up, a second root-level Modal (the ⋯ track menu, Audio Lab,
// an artist page) is silently refused by UIKit — "nothing happens" when you tap. The web preview
// stacks modals in the DOM, so it never shows the bug.
//
// Fix: every full-screen modal registers itself as a *layer* and renders a <SheetSlot/> inside its
// own tree. Shared sheets (track menu, artist/album page, Audio Lab) and the toast are rendered in
// the slot of the layer that was on top when they opened, so iOS presents them from the right
// view controller — on top of the player, the charts, an album page, etc.

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import {QueueDraftReview} from '../player/QueueDraftReview';
import {useQueueDraftOpen} from '../../services/playback/queueDraftStore';
import { AudioLabModal } from '../screens/AudioLabModal';
import { SongInfoEditor, useSongEditorTarget } from '../local/SongInfoEditor';
import { PlaylistEditor, usePlaylistEditorTarget } from '../library/PlaylistEditor';
import { LyricsEditor, useLyricsEditorTarget } from '../player/LyricsEditor';
import { CollectionModal } from '../screens/CollectionScreen';
import { BackdropEditor, useBackdropEditorTarget } from '../backdrop/BackdropEditor';
import { TrackActionSheet } from '../TrackActionSheet';
import { TagSheet, useTagSheetTarget } from '../tags/TagSheet';
import { DownloadIsland } from '../download/DownloadIsland';
import { DownloadOptionsSheet, useDownloadOptionsTarget } from '../download/DownloadOptionsSheet';
import { MvOptionsSheet, useMvOptionsTarget } from '../video/MvOptionsSheet';
import { HomeEditor } from '../home/HomeEditor';
import { useHomeEditorOpen } from '../home/homeEditorStore';
import { useToastHostCount } from '../../services/ui/toastStore';
import { ToastPill } from './ToastPill';
import { PlayerCover } from '../../services/ui/playerStack';

export type LayerId =
  | 'root'
  | 'player'
  | 'collection'
  | 'audiolab'
  | 'charts'
  | 'radio'
  | 'import'
  | 'recap'
  | 'welcome';

type SheetId =
  | 'collection'
  | 'audiolab'
  | 'action'
  | 'editor'
  | 'plEditor'
  | 'lyEditor'
  | 'bgEditor'
  | 'tags'
  | 'download'
  | 'mv'
  | 'home'
  | 'queueDraft';

let stack: LayerId[] = ['root'];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};
const snapshot = () => stack.join('>');

/** Register a full-screen modal as a layer while it is visible. */
export function useModalLayer(id: LayerId, visible: boolean): void {
  useEffect(() => {
    if (!visible) return;
    stack = [...stack.filter((x) => x !== id), id];
    emit();
    return () => {
      stack = stack.filter((x) => x !== id);
      emit();
    };
  }, [id, visible]);
}

/**
 * Gate for a root-level modal (the full player): only present once nothing else is presented
 * from the root and any dismiss animation has finished — otherwise UIKit refuses it and the
 * player never appears (e.g. "Song radio" from the ⋯ menu, "Play" in Import). Once shown it
 * stays up while other layers open on top of it.
 */
export function usePresentGate(want: boolean, self: LayerId): boolean {
  const order = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { actionTrack } = useHolySic();
  const drafting=useQueueDraftOpen();
  const blocked =
    order.split('>').some((l) => l !== 'root' && l !== self) ||
    (!!actionTrack && anchors.action.layer === 'root')||drafting;
  // The delay exists so a root sheet's dismiss animation finishes before UIKit is asked to
  // present the player. A timer is the wrong clock for it: iOS parks timers while the app is in
  // the background. Playing music with the phone locked or the app put away, then asking for the
  // player (lock-screen / widget / Siri "play", a deep link), left `clear` false for as long as
  // the app stayed away — and `shown` false with it, so the player never appeared. Worse, the
  // app under it had already been told to hide (PlayerCover), so what came back was a black
  // screen.
  //
  // Time, not timers: `blockedAt` records when the block appeared, and the gate opens once the
  // app leaves the background *and* enough real time has passed. A timer still does the common
  // in-app case; the foreground branch repairs the parked one.
  const blockedAt = useRef(0);
  const [clear, setClear] = useState(!blocked);
  const open = useCallback(() => {
    const wait = Platform.OS === 'ios' ? 600 : 0;
    const since = blockedAt.current ? Date.now() - blockedAt.current : wait;
    if (since >= wait) {
      setClear(true);
      return;
    }
    return setTimeout(() => setClear(true), wait - since);
  }, []);
  useEffect(() => {
    if (blocked) {
      blockedAt.current = blockedAt.current || Date.now();
      setClear(false);
      return;
    }
    blockedAt.current = 0;
    const t = open();
    return () => {
      if (t) clearTimeout(t);
    };
  }, [blocked, open]);
  // back on screen: neither a parked timer nor a `clear` that never arrived may keep it closed
  useEffect(() => {
    if (!want) return;
    let last = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      const cameBack = next === 'active' && last !== 'active';
      last = next;
      if (!cameBack || blocked) return;
      setClear(true);
    });
    return () => sub.remove();
  }, [want, blocked]);
  const shown = useRef(false);
  if (!want) shown.current = false;
  else if (clear) shown.current = true;
  return want && shown.current;
}

function topExcluding(self?: LayerId): LayerId {
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i] !== self) return stack[i];
  return 'root';
}

// Where each shared sheet is anchored: decided when it opens, kept until it opens again (so it can
// animate out where it was). If its layer disappears while it is open, it moves to the new top.
const anchors: Record<SheetId, { layer: LayerId; open: boolean }> = {
  collection: { layer: 'root', open: false },
  audiolab: { layer: 'root', open: false },
  action: { layer: 'root', open: false },
  editor: { layer: 'root', open: false },
  plEditor: { layer: 'root', open: false },
  lyEditor: { layer: 'root', open: false },
  bgEditor: { layer: 'root', open: false },
  tags: { layer: 'root', open: false },
  download: { layer: 'root', open: false },
  mv: { layer: 'root', open: false },
  home: { layer: 'root', open: false },
  queueDraft:{layer:'root',open:false},
};
const OWN_LAYER: Record<SheetId, LayerId | undefined> = {
  collection: 'collection',
  audiolab: 'audiolab',
  action: undefined,
  editor: undefined,
  plEditor: undefined,
  lyEditor: undefined,
  bgEditor: undefined,
  tags: undefined,
  download: undefined,
  mv: undefined,
  home: undefined,
  queueDraft:undefined,
};

function anchorFor(sheet: SheetId, visible: boolean): LayerId {
  const a = anchors[sheet];
  if (visible && (!a.open || !stack.includes(a.layer))) {
    a.layer = topExcluding(OWN_LAYER[sheet]);
    a.open = true;
  } else if (!visible && a.open) {
    a.open = false;
  }
  return a.layer;
}

/** Shared sheets + toast for one layer. Put it as the LAST child inside each layer's Modal. */
export const SheetSlot: React.FC<{ layer: LayerId; coverStage?: boolean; toastColumn?: {left:number;right:number} }> = ({ layer, coverStage, toastColumn }) => {
  const order = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { collectionTarget, isAudioLabOpen, actionTrack, prefs, palette, ambient, activeTab } = useHolySic();
  const top = order.split('>').pop();
  const col = anchorFor('collection', !!collectionTarget) === layer && layer !== 'collection';
  const lab = anchorFor('audiolab', isAudioLabOpen) === layer && layer !== 'audiolab';
  const act = anchorFor('action', !!actionTrack) === layer;
  const editing = useSongEditorTarget();
  const ed = anchorFor('editor', !!editing) === layer;
  const plEditing = usePlaylistEditorTarget();
  const ple = anchorFor('plEditor', !!plEditing) === layer;
  const lyEditing = useLyricsEditorTarget();
  const lye = anchorFor('lyEditor', !!lyEditing) === layer;
  const bgEditing = useBackdropEditorTarget();
  const bge = anchorFor('bgEditor', !!bgEditing) === layer;
  const tagging = useTagSheetTarget();
  const tgs = anchorFor('tags', !!tagging) === layer;
  const dlAsk = useDownloadOptionsTarget();
  const dls = anchorFor('download', !!dlAsk) === layer;
  const mvOpt = useMvOptionsTarget();
  const mvs = anchorFor('mv', !!mvOpt) === layer;
  const homeEd = useHomeEditorOpen();
  // a sheet (its own iOS Modal) that is up draws the toast itself — here it would sit behind it
  const sheetHosts = useToastHostCount();
  const hms = anchorFor('home', homeEd) === layer;
  const drafting=useQueueDraftOpen();
  const draft=anchorFor('queueDraft',drafting)===layer;
  // over the player: while any sheet (or another layer) is up, the app behind stays drawn
  const anySheet =
    col || lab || act || ed || ple || lye || bge || tgs || dls || mvs || hms || draft&&drafting || top !== layer;
  useEffect(() => {
    if (layer !== 'player') return;
    PlayerCover.setSheets(anySheet);
  }, [layer, anySheet]);
  useEffect(() => (layer === 'player' ? () => PlayerCover.setSheets(false) : undefined), [layer]);
  return (
    <>
      {col && <CollectionModal />}
      {lab && <AudioLabModal />}
      {act && <TrackActionSheet />}
      {ed && <SongInfoEditor />}
      {ple && <PlaylistEditor />}
      {lye && <LyricsEditor />}
      {bge && <BackdropEditor />}
      {tgs && <TagSheet />}
      {dls && <DownloadOptionsSheet />}
      {mvs && <MvOptionsSheet />}
      {hms && <HomeEditor />}
      {draft && drafting && <QueueDraftReview />}
      {/* A root-only island cannot be seen or pressed above a native album
          or player. Present its details from the visible controller. */}
      {top===layer&&(layer==='root'||layer==='collection')&&
        <DownloadIsland accent={palette.accent} vi={prefs.language==='vi'}
          mode={prefs.downloadIndicator||'island'} collectionOpen={layer==='collection'}
          occupied={layer==='root'&&activeTab!=='home'}
          still={ambient.reduceMotion||ambient.lowPower||prefs.motionFx==='off'}/>}
      {top === layer && sheetHosts === 0 && <ToastPill column={toastColumn} playerCover={layer==='player'&&coverStage} />}
    </>
  );
};
