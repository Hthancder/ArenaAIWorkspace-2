import { toHex } from '../../theme/colorMath';

type Pixel = [number, number, number];

export interface SleeveLighting {
  /** Pairs left/right, from the top down. Already toned like the player's other artwork colours. */
  rim?: string[];
  /** Optical centre of each side light, in percent of the little projection map. */
  rimY?: [number, number];
  /** Relative brightness of the part of the image used by the reflection, before tinting. */
  floorLuma?: number;
}

// A white sleeve should not form a second bright rectangle. The still
// preview and the listening surface use the same reflected light.
export function reflectionStrength({ floorLuma = .48 }: SleeveLighting, lit: boolean): number {
  return (lit ? .62 : .67) - .42 * floorLuma;
}

/**
 * Sample the edges of the *visible* square crop. A sun in the middle of a blue
 * sleeve shouldn't turn all four edges orange. Top and bottom admit the outer
 * fifth; the two sides pick up the horizon in between. Reuse the existing
 * tiny pixel grid, not the artwork URI: no second image read or blur.
 */
export function sleeveLighting(pixels: Pixel[], width: number, aspect?: number): SleeveLighting {
  if (!width) return {};
  const height = Math.floor(pixels.length / width);
  // The web sampler stretches the artwork to 32×32. Apply its original
  // aspect here without changing the user's main palette or reading it twice.
  const ratio = aspect || width / height;
  const w = Math.round(width / Math.max(1, ratio));
  const h = Math.round(height * Math.min(1, ratio));
  if (w < 6 || h < 6) return {};
  const left = Math.floor((width - w) / 2);
  const top = Math.floor((height - h) / 2);
  const sums = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0]);
  let brightness = 0;
  let floor = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixels[(y + top) * width + left + x];
      if (y >= h * .6) {
        brightness += .2126 * r + .7152 * g + .0722 * b;
        floor++;
      }
      const distance = Math.min(Math.min(x, w - 1 - x) / w, Math.min(y, h - 1 - y) / h);
      if (distance >= .2) continue;
      const row = y < h * .2 ? 0 : h - 1 - y < h * .2 ? 4 : 2;
      const sum = sums[row + (x < w / 2 ? 0 : 1)];
      // Let vivid, luminous strips (e.g. a line of sunset) cast more
      // light than a flat shadow. A white sleeve still stays neutral.
      const peak = Math.max(r, g, b);
      const chroma = peak - Math.min(r, g, b);
      const weight = (.2 - distance) * (1 + chroma / 100) * (peak + 48) ** 2;
      sum[0] += r * weight;
      sum[1] += g * weight;
      sum[2] += b * weight;
      sum[3] += weight;
      sum[4] += weight * ((y + .5) / h - .5);
    }
  }
  const rim = sums.map(([r, g, b, weight]) => {
    const peak = Math.max(r, g, b) / weight;
    // Lift dark colours without burning out a white sleeve or manufacturing
    // coloured light around a monochrome one.
    const gain = Math.min(4.2, .40 + 118 / Math.max(1, peak)) / weight;
    const grey = (r + g + b) / 3;
    const tone = (v: number) => (v + (v - grey) * .53) * gain;
    return toHex([tone(r), tone(g), tone(b)]);
  });
  const anchor = (i: number) =>
    50 + Math.round(Math.max(-10, Math.min(10, 68 * sums[i][4] / sums[i][3])));
  return { rim, rimY: [anchor(2), anchor(3)], floorLuma: Math.min(1, brightness / (floor * 255)) };
}
