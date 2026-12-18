// cc -std=c99 -O2 scripts/tests/cover_depth39.c modules/holysic-cover-depth/ios/HSDepthAccent.c -lm -o depth-test && ./depth-test
// Deterministic soft-matte fixtures. Exercises the shipping compositor, not Vision.
#include "../../modules/holysic-cover-depth/ios/HSDepthAccent.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void check(int n) {
  const int pitch = n + 13; // padded buffer, including an odd image width
  const size_t stride = sizeof(float) * pitch, bytes = 4 * n * n;
  float *mask = malloc(stride * n);
  uint8_t *rgba = malloc(bytes), *copy = malloc(bytes);
  assert(mask && rgba && copy);
  uint8_t tonal[32 * 32];
  memset(tonal, 70, sizeof tonal);
  for (int y = 0; y < n; y++) {
    for (int x = 0; x < pitch; x++) {
      float u = (x + .5f) / n - .5f, v = (y + .5f) / n;
      float distance = hypotf(u, v - .30f);
      mask[y*pitch+x] = x >= n ? NAN : (distance < .229f || (v > .4f && fabsf(u) < .27f)) ?
                        1 : distance < .235f ? .5f : 0;
    }
  }
  assert(HSDrawDepthAccent(mask, stride, n, tonal, NULL, 0, rgba));
  assert(HSDrawDepthAccent(mask, stride, n, tonal, NULL, 0, copy));
  assert(!memcmp(copy, rgba, bytes)); // no temporal variation
  int shine = 0, clear = 0;
  for (int k = 0; k < n*n; k++) {
    uint8_t *pixel = rgba + 4 * k;
    for (int c = 0; c < 3; c++) assert(pixel[c] <= pixel[3]); // premultiplied
    if (mask[k/n*pitch + k%n] == 1) {
      assert(pixel[3] == 0); // no touching subject pixels, even at frame crossings
      clear++;
    }
    if (pixel[0] > 120) shine++;
  }
  assert(clear > n*n/5 && shine > n/4);
  memset(tonal, 222, sizeof tonal);
  assert(HSDrawDepthAccent(mask, stride, n, tonal, NULL, 0, copy));
  assert(rgba[3] > copy[3] && rgba[3] - copy[3] >= 20); // sunny edge stays brighter
  HSCoverCaption tiny = {.23f, .344f, .315f, .40f};
  assert(HSDrawDepthAccent(mask, stride, n, tonal, &tiny, 1, copy));
  assert(copy[4*((int)(.37*n)*n+(int)(.26*n))+3] == 0); // mark remains exactly as painted
  HSCoverCaption bad[] = {{.20f,.14f,.77f,.24f}, {.73f,.15f,.86f,.18f},
                          {.23f,.11f,.27f,.14f}, {.4f,.832f,.47f,.89f}};
  for (size_t i = 0; i < sizeof bad / sizeof *bad; i++)
    assert(!HSDrawDepthAccent(mask, stride, n, tonal, bad + i, 1, copy));
  assert(!HSDrawDepthAccent(mask, stride, n, tonal, bad, 3, copy));
  assert(!HSDrawDepthAccent(mask, stride, n, tonal, NULL, 1, copy));

  assert(!HSDrawDepthAccent(mask, n*sizeof(float)-1, n, tonal, NULL, 0, rgba));
  assert(!HSDrawDepthAccent(mask, stride, 513, tonal, NULL, 0, rgba));
  assert(!HSDrawDepthAccent(mask, stride, 191, tonal, NULL, 0, rgba));
  assert(!HSDrawDepthAccent(NULL, stride, n, tonal, NULL, 0, rgba));
  mask[0] = NAN;
  assert(!HSDrawDepthAccent(mask, stride, n, tonal, NULL, 0, rgba));
  for (int k = 0; k < 7; k++) {
    for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
      float u = (x + .5f) / n, v = (y + .5f) / n;
      mask[y*pitch+x] =
        k == 0 ? 0 : // no subject
        k == 1 ? 1 : // all cut-out
        k == 2 ? .5f : // indecisive
        k == 3 ? (u > .35f && u < .65f) : // clipped at crown
        k == 4 ? (v > .05f && fabsf(fabsf(u-.5f) - .21f) < .08f) : // two heads
        k == 5 ? (v > .05f && x%2) : // corrupt stripes
        (u < .32f && v > .07f); // off the side
    }
    assert(!HSDrawDepthAccent(mask, stride, n, tonal, NULL, 0, rgba));
  }
  printf("PASS %dx%d: original subject (%d pixels), edge, light adaptation, captions, padded stride and fallback cases\n",
    n, n, clear);
  free(rgba); free(copy); free(mask);
}

int main(void) {
  check(192);
  check(357);
  check(512);
  return 0;
}
