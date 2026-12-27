// Runs the actual car program (firmware/acebot_car) on this computer with
// pretend sensors, and drives it with the app's own driver. Needs g++.
const test = require('node:test');
const assert = require('node:assert');
const { spawn, spawnSync } = require('node:child_process');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { Car } = require('../src/car');
const Moves = require('../src/moves');
const { Dancer, STARTERS } = require('../src/dance');
const { DIR, frame, packet } = require('../src/protocol');

const host = path.join(__dirname, '../firmware/host');
const bin = path.join(os.tmpdir(), `acebot-host-${process.pid}`);
const built = spawnSync('g++', ['-std=gnu++20', '-O1', '-w', `-I${host}`, path.join(host, 'host.cpp'), '-o', bin, '-lpthread'], { encoding: 'utf8' });
const skip = built.error ? 'g++ is not installed' : false;
if (!skip) assert.strictEqual(built.status, 0, built.stderr);
const run = (name, fn) => test(name, { skip }, fn);
test.after(() => require('node:fs').rmSync(bin, { force: true }));

async function rig(t, { connect = true, settings = {} } = {}) {
  const proc = spawn(bin, { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = []; let port, text = '';
  const ready = new Promise((ok) => proc.stdout.on('data', (d) => {
    text += d; const lines = text.split('\n'); text = lines.pop();
    for (const l of lines) if (l.startsWith('PORT')) ok(port = Number(l.slice(5))); else waiting.shift()?.(JSON.parse(l));
  }));
  await ready;
  const world = (s) => proc.stdin.write(s + '\n');
  const look = () => new Promise((ok) => { waiting.push(ok); world('?'); });
  const car = new Car();
  Object.assign(car.settings, { radar: false, autoSignal: false }, settings);
  let sensors = null; const pings = [], problems = [];
  car.on('sensors', (s) => { sensors = s; }); car.on('ping', (p) => pings.push(p));
  car.on('state', (s) => { if (s.problem && problems.at(-1) !== s.problem.code) problems.push(s.problem.code); });
  t.after(() => { car.disconnect(); proc.kill('SIGKILL'); });
  if (connect) { car.connect('127.0.0.1', port, 255); await wait(500); assert.ok(car.state.enhanced); }
  return { car, world, look, port, pings, problems, proc, sensors: () => sensors };
}
// Keep confirming a move, as the window does
async function hold(car, move, ms) { for (const end = Date.now() + ms; Date.now() < end;) { car.drive(move); await wait(50); } }
const signs = (w) => w.map(Math.sign); // front left, rear left, front right, rear right

run('every move turns the right wheels', async (t) => {
  const { car, look } = await rig(t, { settings: { brake: false } });
  const expect = { forward: [1, 1, 1, 1], back: [-1, -1, -1, -1], left: [-1, 1, 1, -1], right: [1, -1, -1, 1],
    forwardLeft: [0, 1, 1, 0], forwardRight: [1, 0, 0, 1], backLeft: [-1, 0, 0, -1], backRight: [0, -1, -1, 0],
    spinLeft: [-1, -1, 1, 1], spinRight: [1, 1, -1, -1] };
  for (const [m, w] of Object.entries(expect)) { await hold(car, m, 150); assert.deepStrictEqual(signs((await look()).wheels), w, m); }
  await hold(car, 'curveRight', 150);
  const [fl, , fr] = (await look()).wheels; assert.ok(fl > fr && fr > 0, 'a curve drives both sides, one faster');
  car.drive('stop'); await wait(80); assert.deepStrictEqual((await look()).wheels.map(Math.abs), [0, 0, 0, 0]);
});

run('the ACEBOTT phone app still works: stock commands, no unexpected replies', async (t) => {
  const { look, port } = await rig(t, { connect: false });
  const s = net.connect(port, '127.0.0.1'); let heard = 0; s.on('data', (d) => { heard += d.length; });
  t.after(() => s.destroy());
  s.write(packet(1, 0x0d, 255));
  for (const [m, w] of [['forward', [1, 1, 1, 1]], ['left', [-1, 1, 1, -1]], ['spinRight', [1, 1, -1, -1]]]) {
    s.write(packet(1, 0x0c, DIR[m])); await wait(150); assert.deepStrictEqual(signs((await look()).wheels), w, m);
  }
  assert.strictEqual(heard, 0);
  s.destroy(); await wait(150); assert.deepStrictEqual(signs((await look()).wheels.map(Math.abs)), [0, 0, 0, 0], 'stops on hang-up');
});

run('auto-brake stops for a wall, allows reverse, then drives again', async (t) => {
  const { car, world, look, sensors } = await rig(t);
  world('ahead 1500'); await hold(car, 'forward', 500);
  const fast = (await look()).wheels[0]; assert.strictEqual(fast, 100);
  world('ahead 400'); await hold(car, 'forward', 300);
  const slow = (await look()).wheels[0]; assert.ok(slow > 0 && slow < fast, 'slows down first');
  world('ahead 200'); await hold(car, 'forward', 300);
  assert.strictEqual(Math.abs((await look()).wheels[0]), 0); assert.ok(sensors().braking);
  await hold(car, 'back', 150); assert.ok((await look()).wheels[0] < 0);
  world('ahead 0'); await hold(car, 'forward', 700); assert.strictEqual((await look()).wheels[0], 100, 'no echo means clear');
});

run('auto-brake looks ahead before moving when the radar was looking away', async (t) => {
  const { car, world, look, pings } = await rig(t, { settings: { radar: true } });
  world('ahead 150'); world('left 900'); world('right 700'); await wait(1800);
  const seen = pings.map((p) => p.deg); assert.ok(Math.min(...seen) <= 30 && Math.max(...seen) >= 150, 'sweeps');
  assert.ok(pings.some((p) => p.deg > 120 && Math.abs(p.mm - 900) < 80));
  assert.ok(pings.some((p) => p.deg < 60 && Math.abs(p.mm - 700) < 80));
  for (let i = 0; i < 12; i++) { car.drive('forward'); await wait(50); assert.strictEqual(Math.abs((await look()).wheels[0]), 0, 'never lurches'); }
  assert.strictEqual((await look()).head, 90);
});

run('car stops by itself when the computer goes silent', async (t) => {
  const { car, look } = await rig(t, { settings: { brake: false } });
  await hold(car, 'forward', 150);
  clearInterval(car.keepalive); clearTimeout(car.watchdog);
  assert.ok((await look()).wheels[0] > 0);
  await wait(1700); assert.strictEqual(Math.abs((await look()).wheels[0]), 0);
});

run('app notices when the car goes silent', async (t) => {
  const { car, proc } = await rig(t);
  proc.kill('SIGSTOP'); await wait(3200);
  assert.strictEqual(car.state.status, 'offline'); assert.strictEqual(car.state.error, 'lost');
});

run('a second controller cannot take over', async (t) => {
  const { car, look, port } = await rig(t);
  const s = net.connect(port, '127.0.0.1'); t.after(() => s.destroy());
  s.on('error', () => {}); s.write(packet(1, 0x0c, 1)); await wait(300);
  assert.strictEqual(Math.abs((await look()).wheels[0]), 0); assert.ok(car.online);
});

run('line sensors learn a floor brighter or darker than the tape', async (t) => {
  const { car, world, sensors, problems } = await rig(t);
  world('line 3900 3900 3900'); await wait(50); car.calibrate('floor'); await wait(250);
  car.calibrate('tape'); await wait(300); assert.ok(problems.includes('tape-same')); assert.ok(!sensors().tapeReady);
  world('line 1500 1600 1700'); await wait(50); car.calibrate('tape'); await wait(300); assert.ok(sensors().tapeReady);
  world('line 3900 1600 3900'); await wait(300); assert.deepStrictEqual(sensors().onTape, [false, true, false]);
});

run('line following steers toward the tape and gives up when lost', async (t) => {
  const { car, world, look } = await rig(t, { settings: { brake: false } });
  world('line 1000 3000 1000'); car.setMode('line3'); await wait(200);
  assert.deepStrictEqual(signs((await look()).wheels), [1, 1, 1, 1]);
  world('line 3000 1000 1000'); await wait(150); assert.deepStrictEqual(signs((await look()).wheels), [-1, -1, 1, 1]);
  world('line 1000 1000 1000'); await wait(300); assert.deepStrictEqual(signs((await look()).wheels), [-1, -1, 1, 1], 'keeps looking');
  await wait(1300); assert.strictEqual(Math.abs((await look()).wheels[0]), 0);
});

run('edge guard refuses to arm uncalibrated, then stops at an edge but allows reverse', async (t) => {
  const { car, world, look, sensors, problems } = await rig(t, { settings: { brake: false } });
  car.set({ edge: true }); await wait(250); assert.ok(problems.includes('edge-uncalibrated'));
  world('line 1000 1000 1000'); await wait(50); car.calibrate('floor'); await wait(200);
  world('line 4095 4095 4095'); await wait(50); car.calibrate('air'); await wait(200);
  world('line 1000 1000 1000'); car.set({ edge: true }); await wait(300); assert.ok(sensors().edgeOn);
  await hold(car, 'forward', 150); assert.ok((await look()).wheels[0] > 0);
  world('line 4095 4095 1000'); await hold(car, 'forward', 150); assert.strictEqual(Math.abs((await look()).wheels[0]), 0);
  await hold(car, 'spinLeft', 150); assert.strictEqual(Math.abs((await look()).wheels[0]), 0);
  await hold(car, 'back', 150); assert.ok((await look()).wheels[0] < 0);
});

run('obstacle avoidance backs up and turns toward the open side', async (t) => {
  const { car, world, look } = await rig(t);
  world('ahead 1500'); world('left 1200'); world('right 300'); car.setMode('avoid'); await wait(400);
  assert.deepStrictEqual(signs((await look()).wheels), [1, 1, 1, 1]);
  world('ahead 200'); const seen = [];
  for (let i = 0; i < 40; i++) { await wait(50); seen.push(signs((await look()).wheels).join()); }
  assert.ok(seen.includes('-1,-1,-1,-1')); assert.ok(seen.includes('-1,-1,1,1'), 'turns left'); assert.ok(!seen.includes('1,1,-1,-1'));
  car.halt(); await wait(80); assert.strictEqual(Math.abs((await look()).wheels[0]), 0);
});

// The car can't sense its own turning speed, so try slow, middling and fast floors.
for (const rate of [90, 180, 330]) run(`follow turns to face something and closes in, turning ${rate} degrees a second`, async (t) => {
  const { car, world, look } = await rig(t);
  for (const start of [150, 35]) {
    world(`target ${start} 500 ${rate}`); car.setMode('follow'); await wait(6000);
    const s = await look();
    // It leaves up to about 25 degrees alone, since tiny turns would only make it twitch
    assert.ok(Math.abs(s.target[0] - 90) <= 26, `faces it: ${s.target}`);
    assert.ok(Math.abs(s.head - s.target[0]) <= 45, `head on it: ${s.head}`);
    assert.ok(s.target[1] >= 100 && s.target[1] <= 290, `right distance: ${s.target}`);
    for (let i = 0; i < 25; i++) { await wait(60); assert.strictEqual(Math.abs((await look()).wheels[0]), 0, 'settles instead of rocking'); }
  }
});

run('follow backs away when too close, and stays put when nothing is there', async (t) => {
  const { car, world, look } = await rig(t);
  world('target 90 80 180'); car.setMode('follow'); await wait(2500);
  assert.ok((await look()).target[1] >= 110);
  world('target 90 3000 180'); await wait(1200); const heads = new Set();
  for (let i = 0; i < 30; i++) { await wait(60); const s = await look(); heads.add(s.head); assert.strictEqual(Math.abs(s.wheels[0]), 0); }
  assert.ok(Math.min(...heads) <= 50 && Math.max(...heads) >= 130, 'searches');
  car.halt(); await wait(200); assert.strictEqual((await look()).mode, 0);
});

run('tunes no longer block driving, and Stop works during one', async (t) => {
  const { car, look } = await rig(t, { settings: { brake: false } });
  car.playTune(1); await hold(car, 'forward', 250);
  const s = await look(); assert.ok(s.tone > 0); assert.ok(s.wheels[0] > 0);
  car.halt(); await wait(80); assert.strictEqual(Math.abs((await look()).wheels[0]), 0);
});

run('your loop plays in order, repeats, keeps going while driving, and stops', async (t) => {
  const { car, look } = await rig(t, { settings: { brake: false } });
  await wait(300); const steps = []; car.on('step', (i) => steps.push(i));
  car.loop({ notes: [69, 0, 81, 60], ms: 200, join: false });
  const heard = []; const end = Date.now() + 1700;
  while (Date.now() < end) { car.drive('forward'); const { tone, wheels } = await look(); if (heard.at(-1) !== tone) heard.push(tone); if (heard.length > 4) assert.ok(wheels[0] > 0); await wait(8); }
  const notes = heard.filter(Boolean); assert.deepStrictEqual(notes.slice(0, 6), [440, 880, 262, 440, 880, 262]);
  assert.deepStrictEqual(steps.slice(0, 6), [0, 1, 2, 3, 0, 1]);
  car.halt(); await wait(250); car.loop(null); await wait(60); assert.strictEqual((await look()).tone, 0);
});

run('joined repeats hold, effects and live notes cut in, then the loop resumes', async (t) => {
  const { car, look } = await rig(t);
  await wait(300); car.loop({ notes: [69, 69], ms: 150, join: true });
  for (let i = 0; i < 40; i++) { await wait(12); assert.strictEqual((await look()).tone, 440); }
  car.note(81); await wait(60); assert.strictEqual((await look()).tone, 880); car.note(0); await wait(60); assert.strictEqual((await look()).tone, 440);
  car.horn(); await wait(60); assert.strictEqual((await look()).tone, 392); await wait(700); assert.strictEqual((await look()).tone, 440);
  car.loop({ notes: [60], ms: 9999, join: true }); await wait(60); assert.strictEqual((await look()).tone, 262);
});

run('music stops when the computer goes away, and a held note cannot stick', async (t) => {
  const { car, look } = await rig(t);
  await wait(300); car.note(69); await wait(3200); assert.strictEqual((await look()).tone, 0);
  car.loop({ notes: [69, 69], ms: 200, join: true }); await wait(80); assert.strictEqual((await look()).tone, 440);
  clearInterval(car.keepalive); await wait(1900); assert.strictEqual((await look()).tone, 0);
});

run('a dance keeps time with the music on the real car program', async (t) => {
  const { car, look } = await rig(t, { settings: { brake: true } });
  const act = { vec: Moves.vec, drive: (v) => car.drive(v), lights: (n) => car.setLights(n), head: (d) => car.look(d) };
  const at = [], d = new Dancer(STARTERS['Side shuffle'], act, { onBeat: () => at.push(Date.now()) });
  let n = 0; car.on('step', () => { if (n++ % 2 === 0) d.beat(460); });
  car.loop({ notes: Array(16).fill(69), ms: 230, join: false });
  const seen = []; for (const end = Date.now() + 3900; Date.now() < end;) { await wait(25); const s = signs((await look()).wheels).join(); if (seen.at(-1) !== s) seen.push(s); }
  const moves = seen.filter((s) => /1/.test(s)); // left, right, left, right, then wiggle, rest, wiggle
  assert.deepStrictEqual(moves.slice(0, 6), ['-1,1,1,-1', '1,-1,-1,1', '-1,1,1,-1', '1,-1,-1,1', '-1,-1,1,1', '1,1,-1,-1']);
  const gaps = at.slice(1).map((v, i) => v - at[i]); assert.ok(gaps.every((g) => Math.abs(g - 460) < 60), String(gaps));
  d.stop(); await wait(120); assert.strictEqual(Math.abs((await look()).wheels[0]), 0);
});

run('guard learns the room, raises the alarm for something new, and never moves', async (t) => {
  const { car, world, look } = await rig(t);
  const heard = []; car.on('guard', (g) => heard.push(g));
  world('ahead 600'); world('left 1500'); world('right 1500');
  car.guard({ cm: 100, delay: 1 }); await wait(700);
  assert.deepStrictEqual(heard.map((g) => g.stage), ['waiting']); await wait(700); assert.strictEqual(heard.at(-1).stage, 'learning');
  await wait(6500); assert.strictEqual(heard.at(-1).stage, 'watching', 'the wall already at 60 cm is not an alarm');
  await wait(3500); assert.strictEqual(heard.at(-1).stage, 'watching');
  world('left 1200'); await wait(3500); assert.strictEqual(heard.at(-1).stage, 'watching', 'closer, but still too far to matter');
  world('left 500');
  let siren = false, flash = new Set(), alarm;
  for (let i = 0; i < 70; i++) { await wait(50); const s = await look(); siren ||= s.tone >= 880; if (heard.at(-1).stage === 'alarm') { alarm = heard.at(-1); flash.add(!!s.ledL); } assert.strictEqual(Math.abs(s.wheels[0]), 0); }
  assert.ok(alarm && alarm.deg > 110 && Math.abs(alarm.mm - 500) < 80); assert.ok(siren); assert.strictEqual(flash.size, 2);
  car.halt(); await wait(100); assert.strictEqual((await look()).tone, 0, 'stopping silences it');
});

run('guard accepts something left in place, and can be silent', async (t) => {
  const { car, world, look } = await rig(t);
  const alarms = []; car.on('guard', (g) => { if (g.stage === 'alarm') alarms.push(g); });
  world('ahead 1500'); world('left 1500'); world('right 1500'); car.guard({ cm: 100, silent: true, delay: 0 }); await wait(6500);
  world('ahead 400'); let loud = false;
  for (let i = 0; i < 230; i++) { await wait(100); loud ||= (await look()).tone > 0; }
  assert.ok(!loud); assert.ok(alarms.length >= 3 && alarms.length <= 6, `${alarms.length} alarms`);
  const n = alarms.length; await wait(5000); assert.strictEqual(alarms.length, n);
});

run('each light can be lit alone', async (t) => {
  const { car, look } = await rig(t);
  for (const [v, l, r] of [[2, true, false], [3, false, true], [1, true, true], [0, false, false]]) { car.setLights(v); await wait(80); const s = await look(); assert.deepStrictEqual([!!s.ledL, !!s.ledR], [l, r], v); }
});

run('lights, turn signals and swapped sides', async (t) => {
  const { car, look } = await rig(t);
  car.setLights(true); await wait(80); let s = await look(); assert.ok(s.ledL && s.ledR);
  car.setLights(false); car.signal(1); const l = new Set(), r = new Set();
  for (let i = 0; i < 20; i++) { await wait(50); s = await look(); l.add(!!s.ledL); r.add(!!s.ledR); }
  assert.strictEqual(l.size, 2); assert.deepStrictEqual([...r], [false]);
  car.set({ swapLights: true }); await wait(80); r.clear();
  for (let i = 0; i < 20; i++) { await wait(50); r.add(!!(await look()).ledR); }
  assert.strictEqual(r.size, 2);
});

run('the cat looks around, chirps up close, and never touches the wheels', async (t) => {
  const { car, world, look } = await rig(t, { settings: { cat: true } });
  world('ahead 150'); world('left 150'); world('right 150');
  const heads = new Set(); let chirped = false;
  for (let i = 0; i < 80; i++) { await wait(100); const s = await look(); heads.add(s.head); chirped ||= s.tone > 1000; assert.strictEqual(Math.abs(s.wheels[0]), 0); }
  assert.ok(heads.size >= 3); assert.ok(chirped);
  await hold(car, 'forward', 400); assert.strictEqual((await look()).head, 90);
});

run('home Wi-Fi: joins, reports its address, forgets', async (t) => {
  const { car } = await rig(t);
  car.joinWifi({ ssid: 'Home', password: 'correct horse' }); await wait(300);
  assert.deepStrictEqual(car.state.wifi, { status: 'ok', ip: '192.168.1.57' });
  car.forgetWifi(); await wait(200); assert.strictEqual(car.state.wifi.status, 'none');
  car.joinWifi({ ssid: 'x'.repeat(33), password: '' }); assert.strictEqual(car.state.problem.code, 'wifi-bad');
});

run('junk on the wire does no harm', async (t) => {
  const { look, port } = await rig(t, { connect: false });
  const s = net.connect(port, '127.0.0.1'); t.after(() => s.destroy());
  for (let i = 0; i < 200; i++) s.write(Buffer.from(Array.from({ length: 200 }, () => Math.random() < .15 ? 0xff : Math.random() < .15 ? 0x55 : Math.random() * 256)));
  s.write(Buffer.alloc(130)); s.write(frame(3)); await wait(1200); s.write(packet(1, 0x0d, 255));
  s.write(packet(1, 0x0c, 1)); await wait(150); assert.deepStrictEqual(signs((await look()).wheels), [1, 1, 1, 1]);
});
