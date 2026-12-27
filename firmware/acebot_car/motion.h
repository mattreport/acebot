#pragma once
#include <stdint.h>
#include <stdlib.h>

// y forward(+), x right(+), r clockwise(+). Each -255..255.
struct Vec { int y, x, r; };

// Stock direction codes 0..10
inline Vec vecFromCode(uint8_t code, int s) {
  const int h = s / 2;
  switch (code) {
    case 1: return {s, 0, 0};    case 2: return {-s, 0, 0};
    case 3: return {0, -s, 0};   case 4: return {0, s, 0};
    case 5: return {h, -h, 0};   case 6: return {-h, -h, 0};
    case 7: return {h, h, 0};    case 8: return {-h, h, 0};
    case 9: return {0, 0, -s};   case 10: return {0, 0, s};
  }
  return {0, 0, 0};
}

// Wheels: M1 front left, M2 rear left, M3 front right, M4 rear right.
inline void mixWheels(const Vec &v, int out[4]) {
  const int m[4] = {v.y + v.x + v.r, v.y - v.x + v.r, v.y - v.x - v.r, v.y + v.x - v.r};
  int peak = 255;
  for (int w : m) if (abs(w) > peak) peak = abs(w);
  for (int i = 0; i < 4; i++) out[i] = m[i] * 255 / peak;
}

// The V2.0 shield takes 0 for stop, or 40..100. M3 and M4 are mounted mirrored.
inline uint8_t wheelPower(int w) { w = abs(w); return w < 10 ? 0 : 40 + w * 60 / 255; }
inline uint8_t wheelDir(int i, int w) { return (i < 2) == (w > 0) ? 1 : 2; }
