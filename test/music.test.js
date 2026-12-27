const test = require('node:test');
const assert = require('node:assert');
const M = require('../src/music');

test('every grid line is a note the car can play', () => {
  for (const s of Object.keys(M.SCALES)) { const r = M.rows(s); assert.strictEqual(new Set(r).size, 15); assert.ok(Math.min(...r) >= 48 && Math.max(...r) <= 96, s); }
});
test('notes land on the grid when the scale changes, and rests stay rests', () => {
  assert.deepStrictEqual(M.snap([60, 0, 63, 61], 'major').map((n) => n === 0 || M.rows('major').includes(n)), [true, true, true, true]);
  assert.strictEqual(M.snap([0], 'easy')[0], 0);
});
test('starter loops fit their own scale', () => {
  for (const [k, l] of Object.entries(M.STARTERS)) { assert.deepStrictEqual(M.snap(l.notes, l.scale), l.notes, k); assert.ok([8, 16].includes(l.notes.length)); }
});
test('growing a loop repeats it', () => assert.deepStrictEqual(M.resize([1, 2], 4), [1, 2, 1, 2]));
test('names and pitches', () => { assert.strictEqual(M.name(60), 'C4'); assert.strictEqual(M.hz(69), 440); assert.strictEqual(M.stepMs(120), 250); });
