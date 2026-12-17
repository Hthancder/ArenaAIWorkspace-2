#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

// Vision's soft matte is one float/pixel. stride is in bytes including any padding.
// Output is a transparent premultiplied RGBA wash, never a second copy of the sleeve.
// Both images have the same square dimensions and top-left origin.
// Caption boxes and the 32x32 luminance grid use the same top-left normalized
// artwork coordinates as the matte. The grid comes from the original sleeve.
typedef struct { float x0, y0, x1, y1; } HSCoverCaption;
bool HSDrawDepthAccent(const float *mask, size_t stride, size_t side, const uint8_t *luma,
                       const HSCoverCaption *captions, size_t count, uint8_t *rgba);
