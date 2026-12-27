const net = require('node:net');
const { EventEmitter } = require('node:events');
const { ACTION, DEVICE, DIR, MODES, TUNE_MS, KEEPALIVE, packet } = require('./protocol');

const KEEPALIVE_MS = 500;
const DRIVE_WATCHDOG_MS = 400; // stop if the window stops confirming a held key
const NUDGE_MS = 150;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

class Car extends EventEmitter {
  constructor() {
    super();
    this.socket = null;
    this.nudge = false;
    this.reset();
  }

  reset() {
    clearInterval(this.keepalive);
    clearTimeout(this.watchdog);
    clearTimeout(this.nudgeTimer);
    clearTimeout(this.tuneTimer);
    this.state = { status: 'offline', dir: 'stop', mode: null, tune: null, lights: false, speed: 200, error: null };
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
      this.keepalive = setInterval(() => socket.write(Buffer.from([KEEPALIVE])), KEEPALIVE_MS);
      this.update({ status: 'online' });
    });
    socket.on('data', () => {}); // the car echoes serial text; drain it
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

  send(action, device, value) {
    if (!this.socket || this.socket.destroyed) return;
    // Re-arm the car's own timeout after every command.
    this.socket.write(Buffer.concat([packet(action, device, value), Buffer.from([KEEPALIVE])]));
  }

  run(device, value) { this.send(ACTION.RUN, device, value); }

  // Any RUN command silently ends an auto mode but leaves the motors turning,
  // so put the mode straight back afterwards.
  runKeepingMode(device, value) {
    this.run(device, value);
    if (this.state.mode) this.send(MODES[this.state.mode]);
  }

  // Called repeatedly while a direction is held. Only changes reach the car.
  drive(dir) {
    if (!this.online || !(dir in DIR)) return;
    if (dir === 'stop') return this.stopDriving();
    if (this.state.tune) return;
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.stopDriving(), DRIVE_WATCHDOG_MS);
    if (dir === this.state.dir) return;

    clearTimeout(this.nudgeTimer);
    const needsNudge = ['spinLeft', 'spinRight', 'backLeft', 'backRight'].includes(dir);
    if (this.nudge && needsNudge) {
      this.run(DEVICE.MOTOR, DIR.back);
      this.nudgeTimer = setTimeout(() => this.run(DEVICE.MOTOR, DIR[dir]), NUDGE_MS);
    } else this.run(DEVICE.MOTOR, DIR[dir]);
    this.update({ dir, mode: null });
  }

  stopDriving() {
    clearTimeout(this.watchdog);
    clearTimeout(this.nudgeTimer);
    if (!this.online || this.state.dir === 'stop') return;
    this.run(DEVICE.MOTOR, DIR.stop);
    this.update({ dir: 'stop' });
  }

  // The Stop button: always sends, whatever we believe the car is doing.
  halt() {
    if (!this.online) return;
    clearTimeout(this.watchdog);
    clearTimeout(this.nudgeTimer);
    this.send(ACTION.STANDBY);
    this.update({ dir: 'stop', mode: null });
  }

  setMode(mode) {
    if (!this.online || this.state.tune) return;
    this.halt();
    if (!(mode in MODES)) return;
    this.send(MODES[mode]);
    this.update({ mode });
  }

  setSpeed(value) {
    const speed = clamp(value, 0, 255);
    if (this.online) {
      this.runKeepingMode(DEVICE.SPEED, speed);
      // The firmware applies a new speed only on the next move command.
      if (this.state.dir !== 'stop') this.run(DEVICE.MOTOR, DIR[this.state.dir]);
    }
    this.update({ speed });
  }

  setLights(on) {
    if (!this.online) return;
    this.runKeepingMode(DEVICE.LIGHTS, on ? 1 : 0);
    this.update({ lights: !!on });
  }

  // The car ignores everything until a tune ends, so never start one while moving.
  playTune(n) {
    if (!this.online || this.state.tune || !(n in TUNE_MS)) return;
    this.halt();
    this.run(DEVICE.TUNE, n);
    this.update({ tune: n });
    this.tuneTimer = setTimeout(() => this.update({ tune: null }), TUNE_MS[n] + 300);
  }

  setServo(angle) { if (this.online) this.runKeepingMode(DEVICE.SERVO, clamp(angle, 0, 180)); }
  shoot() { if (this.online) this.runKeepingMode(DEVICE.SHOOT, 1); }
}

module.exports = { Car };
