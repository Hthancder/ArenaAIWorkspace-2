import React from 'react';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { useSvgId } from '../motion/TiltLayers';
import type { AmbientColors } from './AmbientLight';

// Place each pair just behind the corresponding contour of the cover. The
// shoulders fall to zero *inside* the field so moving it never reveals a seam.
const POOLS = [
  [39, 30, 39, 30, .62], [61, 30, 39, 30, .62],
  [29, 50, 29, 39, .54], [71, 50, 29, 39, .54],
  [39, 70, 39, 30, .36], [61, 70, 39, 30, .36],
];

/** One static light map for the Player and full-screen modes. Its small
 * parent alone responds to the music, never the photo or the individual stops. */
export const SleeveLight = React.memo(function SleeveLight({ colors, level }: {
  colors: AmbientColors; level: number;
}) {
  const tag = useSvgId('sleeveLight');
  const [tl, tr, bl, br] = colors.corners;
  const tints = colors.rim ?? [tl, tr, colors.primary, colors.secondary, bl, br];
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs>
        {POOLS.map((p, i) => {
          const power = level * p[4] * (colors.rim ? 1 : .55);
          const tint = tints[i];
          return (
            <RadialGradient key={i} id={tag+'-'+i} cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0" stopColor={tint} stopOpacity={power}/>
              <Stop offset=".42" stopColor={tint} stopOpacity={power * .65}/>
              <Stop offset=".76" stopColor={tint} stopOpacity={power * .17}/>
              <Stop offset="1" stopColor={tint} stopOpacity={0}/>
            </RadialGradient>
          );
        })}
      </Defs>
      {POOLS.map(([cx, cy, rx, ry], i) =>
        <Ellipse key={i} cx={cx} cy={(i === 2 || i === 3) && colors.rimY ? colors.rimY[i - 2] : cy}
          rx={rx} ry={ry} fill={'url(#'+tag+'-'+i+')'}/>)}
    </Svg>
  );
});
