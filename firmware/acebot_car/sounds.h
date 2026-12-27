#pragma once
#include <stdint.h>
struct Note { uint16_t hz, ms; };
#define N_(f, m) {f, (uint16_t)((m) - 20)}, {0, 20}
constexpr uint16_t nG3 = 196, nA3 = 220, nC4 = 262, nD4 = 294, nE4 = 330, nF4 = 349, nG4 = 392, nA4 = 440, nC5 = 523, nD5 = 587, nE5 = 659, nF5 = 698, nG5 = 784;

const Note STAR[] = {N_(nC4,400),N_(nC4,400),N_(nG4,400),N_(nG4,400),N_(nA4,400),N_(nA4,400),N_(nG4,800),
  N_(nF4,400),N_(nF4,400),N_(nE4,400),N_(nE4,400),N_(nD4,400),N_(nD4,400),N_(nC4,800),{0,0}};
const Note BELLS[] = {N_(nE4,250),N_(nE4,250),N_(nE4,500),N_(nE4,250),N_(nE4,250),N_(nE4,500),
  N_(nE4,250),N_(nG4,250),N_(nC4,375),N_(nD4,125),N_(nE4,900),{0,0}};
const Note NEWYEAR[] = {N_(nC5,200),N_(nC5,200),N_(nC5,400),N_(nG4,400),N_(nE5,200),N_(nE5,200),N_(nE5,400),N_(nC5,400),
  N_(nC5,200),N_(nE5,200),N_(nG5,600),N_(nG5,200),N_(nF5,200),N_(nE5,200),N_(nD5,800),{0,0}};
const Note FARM[] = {N_(nC4,300),N_(nC4,300),N_(nC4,300),N_(nG3,300),N_(nA3,300),N_(nA3,300),N_(nG3,600),
  N_(nE4,300),N_(nE4,300),N_(nD4,300),N_(nD4,300),N_(nC4,900),{0,0}};
const Note HORN[] = {N_(nG4,160),N_(nG4,320),{0,0}};
const Note CHIRP[] = {{1200,40},{1700,40},{2300,60},{1900,50},{0,0}};
const Note UHOH[] = {{500,90},{0,40},{330,160},{0,0}};
const Note OKAY[] = {{880,70},{1320,110},{0,0}};
