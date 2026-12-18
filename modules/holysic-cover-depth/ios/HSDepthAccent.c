#include "HSDepthAccent.h"
#include <math.h>
#include <stdlib.h>

static float linear(float x) { return fminf(1, fmaxf(0, x)); }
static float smooth(float x) { x = linear(x); return x * x * (3 - 2 * x); }

// Require one legible, centred focal point that can actually break the upper edge.
// A missing, clipped, noisy or barely perceptible subject is worse than no effect.
static float horizon(const float *mask, int stride, int side) {
  int area = 0, uncertain = 0, first = -1, transitions = 0;
  for (int y = 0; y < side; y++) {
    const float *row = mask + y * stride;
    int mass = 0;
    for (int x = 0; x < side; x++) {
      float a = row[x];
      if (!isfinite(a) || a < -.05f || a > 1.05f) return 0;
      mass += a > .77f;
      uncertain += a > .17f && a < .77f;
      if (x && (a > .5f) != (row[x - 1] > .5f)) transitions++;
    }
    area += mass;
    if (mass > side / 20 && first == -1) first = y;
  }
  int pixels = side * side;
  if (first < side * .018f || first > side * .19f ||
      area < .12f * pixels || area > .72f * pixels ||
      uncertain > .078f * pixels || transitions > side * 6) return 0;
  // The top line sits just behind the silhouette, not arbitrarily across the face.
  int y = (int)fmaxf(.12f * side, first + .072f * side);
  int left = side, right = 0, hits = 0;
  for (int x = 0; x < side; x++) {
    if (mask[y * stride + x] < .77f) continue;
    if (x < left) left = x;
    right = x;
    hits++;
  }
  if (left < side * .12f || right > side * .88f || hits < side * .11f ||
      hits < .76f * (right - left) || hits > side * .64f) return 0;
  return (y + .5f) / side;
}

// A separable, edge-clamped shadow. Even on a cut-paper illustration a stack of
// offset copies of the silhouette would leave visible steps on the lit side.
static void soften(float *matte, int n, int step, int radius) {
  float line[512];
  for (int j = 0; j < n; j++) {
    float *row = matte + j * (step == 1 ? n : 1);
    float sum = radius * row[0];
    for (int k = 0; k < n; k++) line[k] = row[k * step];
    for (int k = 0; k <= radius; k++) sum += line[k];
    for (int k = 0; k < n; k++) {
      row[k * step] = sum / (2 * radius + 1);
      sum += line[k + radius + 1 < n ? k + radius + 1 : n - 1]
           - line[k < radius ? 0 : k - radius];
    }
  }
}

// Don't put the frame through a title or subhead. A small mark well within
// the screen sits above the tint, exactly where the artist put it.
static bool captionFits(HSCoverCaption b, float top) {
  return isfinite(b.x0) && isfinite(b.x1) && isfinite(b.y0) && isfinite(b.y1) &&
    b.x0 >= .19f && b.x1 <= .81f && b.y0 >= top + .09f && b.y1 <= .85f &&
    b.x1 > b.x0 && b.y1 > b.y0 && b.x1 - b.x0 <= .18f && b.y1 - b.y0 <= .065f;
}

// Interpolate low-frequency values only. Local white type, highlights and
// hair texture can't flash or create a noisy embossed border.
static float tone(const uint8_t *luma, float u, float v) {
  float x = u * 31, y = v * 31;
  int i = (int)x, j = (int)y;
  float a = x - i, b = y - j;
  const uint8_t *row = luma + 32*j;
  return ((1-b) * ((1-a)*row[i] + a*row[i+1]) +
          b * ((1-a)*row[i+32] + a*row[i+33])) / 255;
}

bool HSDrawDepthAccent(const float *mask, size_t stride, size_t side, const uint8_t *luma,
                       const HSCoverCaption *captions, size_t count, uint8_t *rgba) {
  if (!mask || !rgba || !luma || count > 2 || (count && !captions) || side < 192 || side > 512 || stride < side * sizeof(float) ||
      stride > 16384 || stride % sizeof(float) != 0) return false;
  int n = (int)side, pitch = (int)(stride / sizeof(float));
  float top = horizon(mask, pitch, n);
  if (!top) return false;
  for (size_t i = 0; i < count; i++)
    if (!captionFits(captions[i], top)) return false;
  float *contact = malloc(side * side * sizeof(float));
  if (!contact) return false;
  for (int y = 0; y < n; y++)
    for (int x = 0; x < n; x++) contact[y * n + x] = linear(mask[y * pitch + x]);
  for (int i = 0; i < 2; i++) {
    soften(contact, n, 1, n / 49);
    soften(contact, n, n, n / 49);
  }
  for (int y = 0; y < n; y++) {
    for (int x = 0; x < n; x++) {
      float v = (y + .5f) / n, u = (x + .5f) / n;
      // Signed distance to the softly rounded edge. The frame is behind the
      // subject; even a completely white or black cover keeps its full crop.
      float dx = fabsf(u - .5f) - .366f;
      float dy = fmaxf(top - v, v - .914f) + .055f;
      float d = hypotf(fmaxf(dx, 0), fmaxf(dy, 0)) + fminf(fmaxf(dx, dy), 0) - .055f;
      float outside = smooth(.5f + d * n / 2);
      float l = smooth(tone(luma, u, v));
      // At sunrise the inset looks cut into paper, not a grey filter. At
      // night use a little more contrast, but keep the original color tones.
      float shade = .032f + (.40f - .17f * l) * outside +
                    (.09f + .07f * l) * smooth(1 - fabsf(d) * 32);
      float shine = (.68f - .26f * l) * smooth(1 - fabsf(d) * 210) +
                    (.145f - .055f * l) * smooth(1 - fabsf(d) * 22);
      shine *= 1 - .50f * v;
      float shadow = linear(contact[(y > n / 96 ? y - n / 96 : 0) * n + x]);
      float bg = linear(1 - mask[y * pitch + x]);
      for (size_t i = 0; i < count; i++) {
        HSCoverCaption b = captions[i];
        float distance = fmaxf(fmaxf(b.x0-u, u-b.x1), fmaxf(b.y0-v, v-b.y1));
        bg *= smooth((distance - .012f) * 32);
      }
      float light = shine * (1 - shadow);
      float alpha = 1 - (1 - light) * (1 - shade) * (1 - shadow * (.50f - .13f * l));
      uint8_t *pixel = rgba + 4 * (y * n + x);
      pixel[0] = (uint8_t)(255 * bg * light + .5f);
      pixel[1] = (uint8_t)(249 * bg * light + .5f);
      pixel[2] = (uint8_t)(236 * bg * light + .5f);
      pixel[3] = (uint8_t)(255 * bg * linear(alpha) + .5f);
    }
  }
  free(contact);
  return true;
}
