// Loops are lists of MIDI notes, one per step, where 60 is middle C and 0 is a rest.
(function (root) {
  const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const SCALES = {
    easy: { label: 'Easy', notes: [0, 2, 4, 7, 9] },
    major: { label: 'Bright', notes: [0, 2, 4, 5, 7, 9, 11] },
    minor: { label: 'Moody', notes: [0, 2, 3, 5, 7, 8, 10] },
    all: { label: 'Every note', notes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  };
  const ROWS = 15;

  // Highest first, the way the grid shows them
  const rows = (scale) => { const s = SCALES[scale].notes; return Array.from({ length: ROWS }, (_, i) => 60 + 12 * Math.floor(i / s.length) + s[i % s.length]).reverse(); };
  const name = (n) => NAMES[n % 12] + (Math.floor(n / 12) - 1);
  const hz = (n) => 440 * 2 ** ((n - 69) / 12);
  const stepMs = (bpm) => Math.round(30000 / bpm); // two steps to a beat

  // Move notes onto the nearest line when the scale changes
  const snap = (notes, scale) => { const r = rows(scale); return notes.map((n) => n && r.reduce((a, b) => Math.abs(b - n) < Math.abs(a - n) ? b : a)); };
  const resize = (notes, n) => Array.from({ length: n }, (_, i) => notes[i % notes.length] || 0);

  const STARTERS = {
    'Robot march': { scale: 'easy', bpm: 130, join: false, notes: [60, 60, 67, 0, 64, 64, 69, 0, 60, 60, 67, 69, 72, 69, 64, 0] },
    'Sneaky cat': { scale: 'minor', bpm: 105, join: false, notes: [60, 0, 63, 0, 65, 63, 60, 0, 67, 0, 65, 0, 63, 62, 60, 0] },
    'Siren': { scale: 'major', bpm: 150, join: true, notes: [69, 69, 76, 76, 69, 69, 76, 76] },
  };
  const api = { SCALES, STARTERS, rows, name, hz, stepMs, snap, resize };
  if (typeof module !== 'undefined') module.exports = api; else root.Music = api;
})(this);
