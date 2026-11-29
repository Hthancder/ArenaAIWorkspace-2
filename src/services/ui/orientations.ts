// Every <Modal> that can open over the player must accept the player's orientations: on iOS a
// modal presented while the interface is turned to landscape (the landscape player, the music
// video full screen) with only 'portrait' allowed throws UIApplicationInvalidInterfaceOrientation
// and the app is killed — e.g. the ⋯ button of the full-screen video opening the MV options.

export const ANY_ORIENTATION: ('portrait' | 'landscape' | 'landscape-left' | 'landscape-right')[] =
  ['portrait', 'landscape', 'landscape-left', 'landscape-right'];
