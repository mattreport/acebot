const test = require('node:test');
const assert = require('node:assert');
const { setTimeout: wait } = require('node:timers/promises');
const M = require('../src/moves');
const Music = require('../src/music');
const D = require('../src/dance');

const rig = () => { const log = []; return { log, act: { vec: M.vec, drive: (v) => log.push(M.nearest(v)), lights: (n) => log.push(`light${n}`), head: (d) => log.push(`head${d}`) } }; };

test('starter dances use real moves, lights, heads and music', () => {
  for (const [k, d] of Object.entries(D.STARTERS)) {
    assert.strictEqual(d.beats.length, 8, k); assert.ok(d.music in Music.STARTERS); assert.ok(d.size in D.SIZES);
    for (const b of d.beats) assert.ok(b.move in D.MOVES && b.lights in D.LIGHTS && b.head in D.HEADS, JSON.stringify(b));
  }
});
test('surprise dances end about where they began', () => {
  for (let i = 0; i < 300; i++) {
    const beats = D.surprise(); assert.strictEqual(beats.length, 8);
    const sum = [0, 0, 0]; beats.forEach((b) => D.MOVES[b.move].go.forEach((m) => M.VEC[m].forEach((v, k) => { sum[k] += v / D.MOVES[b.move].go.length; })));
    assert.deepStrictEqual(sum.map((v) => v + 0), [0, 0, 0]);
    beats.forEach((b, k) => { if (b.move === 'forward') { assert.strictEqual(b.head, 'ahead'); assert.strictEqual(beats[(k + 7) % 8].head, 'ahead'); } });
  }
});
test('each beat moves, then pauses, and a two-part move fits in one beat', async () => {
  const { log, act } = rig(), seen = [];
  const d = new D.Dancer({ size: 'medium', beats: [{ move: 'left', lights: 'both', head: 'ahead' }, { move: 'wiggle', lights: 'flash', head: 'left' }] }, act, { onBeat: (i) => seen.push(i) });
  d.beat(200); await wait(200); d.beat(200); await wait(230);
  assert.deepStrictEqual(log, ['head90', 'light1', 'left', 'stop', 'head140', 'light1', 'spinLeft', 'stop', 'light0', 'spinRight', 'stop']);
  d.stop(); assert.deepStrictEqual(seen, [0, 1]);
});
test('stopping halts at once and nothing fires afterwards', async () => {
  const { log, act } = rig(); let ended = 0;
  const d = new D.Dancer(D.STARTERS['Spin cycle'], act, { onEnd: () => ended++ });
  d.beat(100); d.stop(); d.stop(); const n = log.length; assert.deepStrictEqual(log.slice(-3), ['stop', 'light0', 'head90']);
  await wait(200); d.beat(100); assert.strictEqual(log.length, n); assert.strictEqual(ended, 1);
});
