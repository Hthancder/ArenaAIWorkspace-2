import type {HolySicPreferences} from '../../constants/preferences';

export type MotionLevel = HolySicPreferences['motionFx'];
// One policy, not another preference. Signature Studio's Still / Quick / Soft
// map to the same levels as Effects. A Space, reduced motion or low power wins.
const scenes = {
  off:    {tabMs:0,   rise:0,  fadeFrom:1,   artMs:0,   crop:1},
  low:    {tabMs:170, rise:0,  fadeFrom:.28, artMs:200, crop:1},
  medium: {tabMs:350, rise:16, fadeFrom:.38, artMs:425, crop:1.055},
  high:   {tabMs:420, rise:22, fadeFrom:.34, artMs:510, crop:1.075},
} as const;
export const sceneMotion=(level:MotionLevel='medium',muted=false)=>
  muted ? scenes.off : scenes[level] ?? scenes.medium;
