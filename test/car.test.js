const test = require('node:test');
const assert = require('node:assert');
const { setTimeout: wait } = require('node:timers/promises');
const { Car } = require('../src/car');
const { PracticeCar } = require('../src/practice-car');
const { packet, DIR, DEVICE } = require('../src/protocol');

async function setup(t, opts) {
  const sim = new PracticeCar({ stock: true, ...opts }), car = new Car();
  car.connect('127.0.0.1', await sim.listen(), 200);
  await wait(80);
  t.after(() => { car.disconnect(); sim.close(); });
  return { sim, car };
}

test('forward packet matches the firmware layout', () => {
  assert.strictEqual(packet(1, 0x0c, 1).toString('hex'), 'ff550a000000000000010c0001');
});

test('connecting clears any leftover auto mode and sets speed', async (t) => {
  const { sim, car } = await setup(t);
  assert.ok(car.online);
  assert.deepStrictEqual(sim.log[0], [3, 0, 0]);
  assert.strictEqual(sim.speed, 200);
});

test('every direction arrives as the right code', async (t) => {
  const { sim, car } = await setup(t);
  for (const d of Object.keys(DIR)) { car.drive(d); await wait(15); assert.strictEqual(sim.motor, DIR[d], d); }
});

test('every speed value survives framing, including header look-alikes', async (t) => {
  const { sim, car } = await setup(t);
  for (let v = 0; v <= 255; v++) { car.setSpeed(v); await wait(2); }
  await wait(30);
  assert.deepStrictEqual(sim.log.filter((l) => l[1] === DEVICE.SPEED).slice(1).map((l) => l[2]), [...Array(256).keys()]);
});

test('car stops if the window goes quiet', async (t) => {
  const { sim, car } = await setup(t);
  car.drive('forward'); await wait(50); assert.strictEqual(sim.motor, 1);
  await wait(450); assert.strictEqual(sim.motor, 0);
});

test('car hangs up and stops if the computer vanishes', async (t) => {
  const { sim, car } = await setup(t, { timeoutMs: 700 });
  await wait(1000); assert.ok(!sim.hungUp, 'keepalive holds the line');
  car.drive('forward'); await wait(30);
  clearInterval(car.keepalive); clearTimeout(car.watchdog);
  await wait(900);
  assert.ok(sim.hungUp); assert.strictEqual(sim.motor, 0);
  assert.strictEqual(car.state.error, 'lost');
});

test('lights during an auto mode do not leave it rolling with no mode', async (t) => {
  const { sim, car } = await setup(t);
  car.setMode('avoid'); await wait(20); car.setLights(true); await wait(20);
  assert.strictEqual(sim.mode, 6); assert.strictEqual(sim.lights, 1);
  car.halt(); await wait(20);
  assert.strictEqual(sim.mode, 0); assert.strictEqual(sim.motor, 0);
});

test('a tune stops the car first and blocks driving', async (t) => {
  const { sim, car } = await setup(t);
  car.drive('forward'); await wait(20); car.playTune(2); car.drive('forward'); await wait(20);
  assert.strictEqual(sim.motor, 0); assert.strictEqual(car.state.tune, 2);
});

test('nudge is cancelled when the key is released early', async (t) => {
  const { sim, car } = await setup(t);
  car.nudge = true;
  car.drive('spinLeft'); await wait(30); assert.strictEqual(sim.motor, DIR.back);
  car.drive('stop'); await wait(200); assert.strictEqual(sim.motor, 0);
});

test('refused connection reports an error', async () => {
  const car = new Car(); car.connect('127.0.0.1', 1); await wait(80);
  assert.strictEqual(car.state.error, 'ECONNREFUSED');
});
