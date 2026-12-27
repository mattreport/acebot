const test = require('node:test');
const assert = require('node:assert');
const { setTimeout: wait } = require('node:timers/promises');
const M = require('../src/moves');
const { Recorder, Player } = require('../src/routines');

test('recording turns driving into tidy steps', () => {
  const r = new Recorder(M, 0);
  r.move(M.vec('forward'), 1000); r.move(M.vec('curveLeft'), 2000); r.event('horn', 2500);
  r.move(M.vec('stop'), 3000); r.move({ y: .5, x: .1, r: 0 }, 3400); r.move(M.vec('stop'), 3900);
  assert.deepStrictEqual(r.finish(9000), [
    { do: 'forward', secs: 1 }, { do: 'curveLeft', secs: .5 }, { do: 'horn' }, { do: 'curveLeft', secs: .5 },
    { do: 'wait', secs: .4 }, { do: 'drive', vec: { y: .5, x: .1, r: 0 }, secs: .5 }]);
});

test('playing runs steps in order and always ends stopped', async () => {
  const log = [], act = { vec: M.vec, drive: (v) => log.push(M.nearest(v)), event: (e) => log.push(e) };
  let ended = 0;
  new Player([{ do: 'forward', secs: .05 }, { do: 'horn' }, { do: 'spinLeft', secs: .05 }], act, { onEnd: () => ended++ }).start();
  await wait(250);
  assert.deepStrictEqual(log, ['forward', 'horn', 'spinLeft', 'stop']); assert.strictEqual(ended, 1);
});

test('repeating stops on request, and instant-only routines cannot spin forever', async () => {
  const log = [], act = { vec: M.vec, drive: (v) => log.push(M.nearest(v)), event: (e) => log.push(e) };
  const p = new Player([{ do: 'forward', secs: .05 }], act, { loop: true }).start();
  await wait(180); p.stop(); const n = log.length; await wait(120);
  assert.ok(n >= 3); assert.strictEqual(log.length, n); assert.strictEqual(log.at(-1), 'stop');
  new Player([{ do: 'horn' }], act, { loop: true }).start();
});

test('no move asks a wheel for more than full power', () => {
  for (const k of Object.keys(M.VEC)) for (const w of M.wheels(M.fit(M.vec(k)))) assert.ok(Math.abs(w) <= 1.0001, k);
});
