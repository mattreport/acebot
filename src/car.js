const net = require('node:net');
const { EventEmitter } = require('node:events');
const { ACTION, DEVICE, SETTING, DIR, MODES, TUNE_MS, KEEPALIVE, frame, packet } = require('./protocol');
const Moves = require('./moves');

const KEEPALIVE_MS = 500;
const DRIVE_WATCHDOG_MS = 400; // stop if the window stops confirming a held key
const NUDGE_MS = 150;
const SILENCE_MS = 2000; // the acebot program reports constantly, so silence means it's gone
const STILL = { y: 0, x: 0, r: 0 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

class Car extends EventEmitter {
  constructor() {
    super();
    this.socket = null;
    this.nudge = false;
    this.settings = { brake: true, brakeCm: 25, edge: false, radar: true, cat: false, autoSignal: true, swapLights: false };
    this.reset();
  }

  reset() {
    clearInterval(this.keepalive);
    clearTimeout(this.watchdog);
    clearTimeout(this.nudgeTimer);
    clearTimeout(this.tuneTimer);
    this.sentDrive = null;
    this.state = { status: 'offline', dir: 'stop', vec: STILL, mode: null, tune: null, signal: 0, enhanced: false, version: null, wifi: null, problem: null, lights: 0, speed: 200, error: null };
  }

  update(patch) {
    Object.assign(this.state, patch);
    this.emit('state', { ...this.state });
  }

  connect(host, port, speed = 200) {
    this.disconnect();
    this.update({ status: 'connecting', error: null, speed: clamp(speed, 0, 255) });
    const socket = net.connect({ host, port });
    this.socket = socket;
    socket.setNoDelay(true);
    const timer = setTimeout(() => socket.destroy(new Error('timeout')), 5000);
    let failure = null;

    socket.on('connect', () => {
      clearTimeout(timer);
      // The firmware remembers an auto mode across connections, so clear it first.
      this.send(ACTION.STANDBY);
      this.run(DEVICE.SPEED, this.state.speed);
      this.run(DEVICE.LIGHTS, 0);
      this.write(frame(ACTION.HELLO));
      this.heard = Date.now();
      this.keepalive = setInterval(() => {
        if (this.state.enhanced && Date.now() - this.heard > SILENCE_MS) return socket.destroy();
        socket.write(Buffer.from([KEEPALIVE]));
      }, KEEPALIVE_MS);
      this.update({ status: 'online' });
    });
    let text = '';
    socket.on('data', (d) => {
      if (this.socket !== socket) return;
      this.heard = Date.now();
      const lines = (text + d.toString('latin1')).split('\n');
      text = lines.pop().slice(-200);
      lines.forEach((l) => this.hear(l));
    });
    socket.on('error', (e) => { failure = e; });
    socket.on('close', () => {
      clearTimeout(timer);
      if (this.socket !== socket) return;
      const wasOnline = this.state.status === 'online';
      this.socket = null;
      this.reset();
      this.update({ error: wasOnline ? 'lost' : (failure && failure.code) || 'timeout' });
    });
  }

  disconnect() {
    const socket = this.socket;
    if (!socket) return;
    if (this.state.status === 'online') {
      this.send(ACTION.STANDBY);
      socket.end();
      setTimeout(() => socket.destroy(), 500).unref();
    } else socket.destroy();
    this.socket = null;
    this.reset();
    this.update({});
  }

  get online() { return this.state.status === 'online'; }

  write(message) {
    if (!this.socket || this.socket.destroyed) return;
    // Re-arm the car's own timeout after every command.
    this.socket.write(Buffer.concat([message, Buffer.from([KEEPALIVE])]));
  }

  send(action, device, value) { this.write(packet(action, device, value)); }
  extra(...bytes) { if (this.online && this.state.enhanced) this.write(frame(...bytes)); }

  // One line of text from the acebot car program.
  hear(line) {
    const [kind, ...f] = line.trim().split(',');
    if (kind === 'H') {
      this.update({ enhanced: true, version: f[0] });
      this.pushSettings();
    } else if (!this.state.enhanced) return;
    else if (kind === 'P') this.emit('ping', { deg: Number(f[0]), mm: Number(f[1]) });
    else if (kind === 'T') {
      const [front, l, m, r, tape, flags] = f.map(Number);
      this.emit('sensors', { front, line: [l, m, r], onTape: [1, 2, 4].map((b) => !!(tape & b)),
        braking: !!(flags & 1), overEdge: !!(flags & 2), tapeReady: !!(flags & 4), edgeReady: !!(flags & 8), edgeOn: !!(flags & 16) });
    } else if (kind === 'L') this.emit('step', Number(f[0]));
    else if (kind === 'G') this.emit('guard', { stage: f[0], deg: Number(f[1]), mm: Number(f[2]) });
    else if (kind === 'W') this.update({ wifi: { status: f[0], ip: f[1] || null } });
    else if (kind === 'E') this.update({ problem: { code: f[0], at: Date.now() } });
  }

  pushSettings(names = Object.keys(this.settings)) {
    for (const n of names) if (n in SETTING) this.extra(ACTION.SET, SETTING[n], Number(this.settings[n]));
  }

  set(patch) {
    for (const [k, v] of Object.entries(patch)) if (k in SETTING) this.settings[k] = k === 'brakeCm' ? clamp(v, 10, 80) : !!v;
    this.pushSettings(Object.keys(patch));
  }

  calibrate(what) {
    const i = ['floor', 'tape', 'air', 'reset'].indexOf(what);
    if (i < 0) return;
    this.halt();
    this.update({ problem: null });
    this.extra(ACTION.CALIBRATE, i);
  }

  horn() { this.extra(ACTION.SOUND, 1); }
  // { notes: [midi or 0, ...], ms, join } to play, or nothing to stop
  loop(l) {
    if (!l) return this.extra(ACTION.LOOP, 0);
    const ms = clamp(l.ms, 60, 1500);
    this.extra(ACTION.LOOP, l.join ? 3 : 1, ms >> 8, ms & 255, ...l.notes.slice(0, 32).map((n) => clamp(n, 0, 96)));
  }
  note(n) { this.extra(ACTION.NOTE, clamp(n, 0, 96)); }
  look(deg) { this.extra(ACTION.HEAD, clamp(deg, 10, 170)); }
  signal(side) { if (!this.state.enhanced) return; this.extra(ACTION.SIGNAL, side & 3); this.update({ signal: side & 3 }); }

  joinWifi({ ssid, password }) {
    const name = Buffer.from(String(ssid)), pass = Buffer.from(String(password));
    if (!name.length || name.length > 32 || pass.length > 63) return this.update({ problem: { code: 'wifi-bad', at: Date.now() } });
    this.halt();
    this.extra(ACTION.WIFI, name.length, ...name, ...pass);
  }
  forgetWifi() { this.halt(); this.extra(ACTION.WIFI_FORGET); }

  run(device, value) { this.send(ACTION.RUN, device, value); }

  // On the stock program any RUN command silently ends an auto mode but leaves
  // the motors turning, so put the mode straight back afterwards.
  runKeepingMode(device, value) {
    this.run(device, value);
    if (this.state.mode && !this.state.enhanced) this.send(MODES[this.state.mode]);
  }

  // Called repeatedly while a control is held, with a move name or a vector
  // { y, x, r } of -1..1. Only changes reach the car.
  drive(move) {
    if (!this.online || !move) return;
    const vec = typeof move === 'string' ? Moves.vec(move) : { y: +move.y || 0, x: +move.x || 0, r: +move.r || 0 };
    const dir = Moves.nearest(vec);
    if (dir === 'stop') return this.stopDriving();
    if (this.state.tune) return;
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.stopDriving(), DRIVE_WATCHDOG_MS);

    if (this.state.enhanced) {
      const bytes = this.driveBytes(vec);
      if (String(bytes) === this.sentDrive) return;
      this.sentDrive = String(bytes);
      this.extra(ACTION.DRIVE, ...bytes);
      return this.update({ dir, vec, mode: null });
    }
    if (dir === this.state.dir) return;
    clearTimeout(this.nudgeTimer);
    const needsNudge = ['spinLeft', 'spinRight', 'backLeft', 'backRight'].includes(dir);
    if (this.nudge && needsNudge) {
      this.run(DEVICE.MOTOR, DIR.back);
      this.nudgeTimer = setTimeout(() => this.run(DEVICE.MOTOR, DIR[dir]), NUDGE_MS);
    } else this.run(DEVICE.MOTOR, DIR[dir]);
    this.update({ dir, vec: Moves.vec(dir), mode: null });
  }

  driveBytes(vec) {
    const k = this.state.speed / 255 * 100, f = Moves.fit(vec);
    return [f.y, f.x, f.r].map((v) => Math.round(v * k));
  }

  stopDriving() {
    clearTimeout(this.watchdog);
    clearTimeout(this.nudgeTimer);
    if (!this.online || this.state.dir === 'stop') return;
    this.sentDrive = null;
    this.run(DEVICE.MOTOR, DIR.stop);
    this.update({ dir: 'stop', vec: STILL });
  }

  // The Stop button: always sends, whatever we believe the car is doing.
  halt() {
    if (!this.online) return;
    clearTimeout(this.watchdog);
    clearTimeout(this.nudgeTimer);
    this.sentDrive = null;
    this.send(ACTION.STANDBY);
    this.update({ dir: 'stop', vec: STILL, mode: null });
  }

  setMode(mode) {
    if (!this.online || this.state.tune) return;
    this.halt();
    if (!(mode in MODES)) return;
    this.send(MODES[mode]);
    this.update({ mode });
  }

  // Sit still, learn the room, and sound the alarm if something comes within `cm`.
  guard({ cm = 100, silent = false, delay = 5 } = {}) {
    if (!this.online || !this.state.enhanced) return;
    this.halt();
    this.extra(ACTION.GUARD, clamp(cm, 20, 200), silent ? 1 : 0, clamp(delay, 0, 30));
    this.update({ mode: 'guard' });
  }

  setSpeed(value) {
    const speed = clamp(value, 0, 255);
    if (this.online) {
      this.runKeepingMode(DEVICE.SPEED, speed);
      // The firmware applies a new speed only on the next move command.
      if (this.state.dir !== 'stop' && !this.state.enhanced) this.run(DEVICE.MOTOR, DIR[this.state.dir]);
    }
    this.update({ speed });
    if (this.state.enhanced && this.state.dir !== 'stop') this.drive(this.state.vec);
  }

  // 0 off, 1 both, 2 left, 3 right. The stock program lights both for any of them.
  setLights(which) {
    if (!this.online) return;
    const lights = clamp(which, 0, 3);
    if (lights === this.state.lights) return;
    this.runKeepingMode(DEVICE.LIGHTS, lights);
    this.update({ lights });
  }

  // The stock program ignores everything until a tune ends, so never start one while moving.
  playTune(n) {
    if (!this.online || this.state.tune || !(n in TUNE_MS)) return;
    if (this.state.enhanced) return this.run(DEVICE.TUNE, n);
    this.halt();
    this.run(DEVICE.TUNE, n);
    this.update({ tune: n });
    this.tuneTimer = setTimeout(() => this.update({ tune: null }), TUNE_MS[n] + 300);
  }

  setServo(angle) { if (this.online) this.runKeepingMode(DEVICE.SERVO, clamp(angle, 0, 180)); }
  shoot() { if (this.online) this.runKeepingMode(DEVICE.SHOOT, 1); }
}

module.exports = { Car };
