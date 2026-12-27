// A pretend car in a pretend room, for "Practice without the car" and the tests.
// With { stock: true } it behaves like the stock ACEBOTT program instead of ours.
// The real acebot program is tested separately, in test/firmware.test.js.
const net = require('node:net');
const { ACTION, DEVICE, DIR, SETTING, KEEPALIVE } = require('./protocol');
const Moves = require('./moves');

// Room in metres, with the car starting in the middle facing up.
const ROOM = { x0: -1.6, x1: 1.6, y0: -1.2, y1: 1.2 };
const BOXES = [{ x0: .5, x1: .85, y0: .45, y1: .8 }, { x0: -1.1, x1: -.8, y0: -.2, y1: .4 }];
const NAMES = Object.fromEntries(Object.entries(DIR).map(([k, v]) => [v, k]));

class PracticeCar {
  constructor({ timeoutMs = 3000, stock = false } = {}) {
    this.stock = stock;
    this.resetRoom();
    this.timeoutMs = timeoutMs;
    this.log = [];
    this.motor = 0; this.mode = 0; this.speed = 250; this.lights = 0; this.hungUp = false;
  }

  resetRoom() {
    this.pose = { x: 0, y: 0, a: 0 };
    this.vec = { y: 0, x: 0, r: 0 };
    this.head = 90; this.headHold = 90; this.sweep = 15; this.braking = false; this.hello = false; this.catAt = 0; this.cal = 0; this.wifi = 'none';
    this.set = {};
  }

  tell(line) { if (this.hello && !this.client.destroyed) this.client.write(line + '\n'); }

  distance(deg) {
    const a = this.pose.a + (90 - deg) * Math.PI / 180, dx = Math.sin(a), dy = Math.cos(a);
    const ox = this.pose.x, oy = this.pose.y;
    let best = 9;
    const hit = (b, inside) => {
      const tx = [(b.x0 - ox) / dx, (b.x1 - ox) / dx].sort((p, q) => p - q), ty = [(b.y0 - oy) / dy, (b.y1 - oy) / dy].sort((p, q) => p - q);
      const near = Math.max(tx[0], ty[0]), far = Math.min(tx[1], ty[1]);
      if (inside) best = Math.min(best, far); else if (near > 0 && near < far) best = Math.min(best, near);
    };
    hit(ROOM, true); BOXES.forEach((b) => hit(b, false));
    return Math.max(20, Math.round((best - .1) * 1000));
  }

  // Someone wanders past the practice car every ten seconds or so.
  guardTick() {
    const g = this.guard, n = ++g.n;
    if (n === g.wait) this.tell('G,learning');
    if (n === g.wait + 25) this.tell('G,watching');
    if (n > g.wait + 25 && (n - g.wait) % 100 === 80) { g.deg = 40 + Math.floor(Math.random() * 100); g.until = n + 36; this.tell(`G,alarm,${g.deg},${Math.round(g.near * (.4 + Math.random() * .5))}`); }
    if (n === g.until) this.tell('G,watching');
    if (n < g.until) this.head = g.deg;
    else if (n >= g.wait) { if (this.head + this.sweep > 165 || this.head + this.sweep < 15) this.sweep *= -1; this.head += this.sweep; } else this.head = 90;
  }

  // Ten times a second: move, look, report.
  tick() {
    const dt = .1, front = this.distance(90), v = { ...this.vec };
    if (this.mode === ACTION.AVOID) Object.assign(v, front < 300 ? { y: 0, r: .5 } : { y: .5, r: 0 });
    else if (this.mode) Object.assign(v, { y: 0, x: 0, r: 0 });
    const stop = this.set.brakeCm * 10 || 250;
    this.braking = !!this.set.brake && v.y > 0 && front <= stop + (this.braking ? 50 : 0);
    if (this.braking) v.y = 0;
    else if (this.set.brake && v.y > 0 && front < stop + 350) v.y *= Math.max(.2, (front - stop) / 350);
    const { a } = this.pose, s = .7 * dt, p = this.pose;
    p.a += v.r * 3 * dt;
    p.x += (v.y * Math.sin(a) + v.x * Math.cos(a)) * s; p.y += (v.y * Math.cos(a) - v.x * Math.sin(a)) * s;
    p.x = Math.min(ROOM.x1 - .12, Math.max(ROOM.x0 + .12, p.x)); p.y = Math.min(ROOM.y1 - .12, Math.max(ROOM.y0 + .12, p.y));

    if (this.mode === ACTION.GUARD) this.guardTick();
    else if (this.mode || (this.set.brake && this.vec.y > 0)) this.head = 90;
    else if (this.set.radar) {
      if (this.head + this.sweep > 165 || this.head + this.sweep < 15) this.sweep *= -1;
      this.head += this.sweep;
    } else if (this.set.cat) { if (++this.catAt % 12 === 0) this.head = 30 + Math.floor(Math.random() * 121); }
    else this.head = this.headHold;
    this.tell(`P,${this.head},${this.distance(this.head)}`);
    const flags = (this.braking ? 1 : 0) | ((this.cal & 3) === 3 ? 4 : 0) | ((this.cal & 5) === 5 ? 8 : 0) | (this.set.edge && (this.cal & 5) === 5 ? 16 : 0);
    const seen = () => 1000 + Math.floor(Math.random() * 60);
    this.tell(`T,${this.head === 90 ? front : -1},${seen()},${seen()},${seen()},0,${flags},${this.mode}`);
  }

  listen() {
    this.server = net.createServer((s) => this.accept(s));
    return new Promise((ok) => this.server.listen(0, '127.0.0.1', () => ok(this.server.address().port)));
  }

  close() { this.client?.destroy(); this.server?.close(); }

  accept(socket) {
    this.client = socket;
    this.resetRoom();
    const world = this.stock ? null : setInterval(() => this.tick(), 100);
    this.hungUp = false;
    let prev = 0, started = false, index = 0, remaining = 0, armed = false, last = Date.now();
    const buf = Buffer.alloc(256);
    const timer = setInterval(() => {
      if (armed && Date.now() - last > this.timeoutMs) { this.hungUp = true; socket.destroy(); }
    }, 50);
    socket.on('error', () => {});
    socket.on('close', () => { clearInterval(timer); clearInterval(world); this.motor = 0; this.vec = { y: 0, x: 0, r: 0 }; });
    socket.on('data', (data) => {
      for (const c of data) {
        last = Date.now();
        armed = c === KEEPALIVE;
        if (c === 0x55 && !started) {
          if (prev === 0xff) { index = 1; started = true; }
        } else {
          prev = c;
          if (started) {
            if (index === 2) remaining = c;
            else if (index > 2) remaining--;
            buf[index] = c;
          }
        }
        index++;
        if (index > 120) { index = 0; started = false; }
        if (started && remaining === 0 && index > 3) {
          started = false; index = 0;
          this.handle(buf[9], buf[10], buf[12]);
          if (!this.stock) this.handleExtra(buf);
        }
      }
    });
  }

  handle(action, device, value) {
    this.log.push([action, device, value]);
    if (action === ACTION.RUN) {
      this.mode = 0;
      if (device === DEVICE.MOTOR) { this.motor = value; this.vec = Moves.vec(NAMES[value]); }
      if (device === DEVICE.SPEED) this.speed = value;
      if (device === DEVICE.LIGHTS) this.lights = value;
    } else if (action === ACTION.STANDBY) { this.mode = 0; this.motor = 0; this.vec = { y: 0, x: 0, r: 0 }; }
    else if (action >= 4 && action <= 7) { this.mode = action; this.motor = 1; }
  }

  handleExtra(buf) {
    const [action, a, b, c] = buf.subarray(9, 13), pct = (v) => (v > 127 ? v - 256 : v) / 100;
    if (action === ACTION.HELLO) { this.hello = true; this.tell('H,practice'); this.tell('W,none'); }
    if (action === ACTION.DRIVE) { this.mode = 0; this.vec = { y: pct(a), x: pct(b), r: pct(c) }; }
    if (action === ACTION.SET) {
      const name = Object.keys(SETTING).find((k) => SETTING[k] === a);
      this.set[name] = b;
      if (name === 'edge' && b && (this.cal & 5) !== 5) this.tell('E,edge-uncalibrated');
    }
    if (action === ACTION.CALIBRATE) this.cal = a === 3 ? 0 : this.cal | 1 << a;
    if (action === ACTION.GUARD) { this.mode = action; this.guard = { n: 0, wait: Math.max(1, c * 10), near: a * 10, until: 0 }; this.tell('G,waiting'); }
    if (action === ACTION.HEAD) this.headHold = a;
    if (action === ACTION.WIFI) { this.tell('W,joining'); setTimeout(() => this.tell('W,ok,192.168.1.57'), 1200); }
    if (action === ACTION.WIFI_FORGET) this.tell('W,none');
  }
}

module.exports = { PracticeCar };
