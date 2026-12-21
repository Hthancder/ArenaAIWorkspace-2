// Native surfaces still share one hardware player. Web implements this boundary in
// MvPicture.web.tsx because Expo Web allocates a separate decoder for each view.
import React from 'react';
import { useVideoPlayer, VideoPlayer, VideoView as ExpoView, VideoViewProps } from 'expo-video';

export function useMvPlayer(setup: (p: VideoPlayer) => void) {
  return useVideoPlayer(null, setup);
}

export function VideoView({ layer, ...props }: VideoViewProps & { layer: 'stage' | 'ambient' | 'full' }) {
  return <ExpoView {...props} />;
}
