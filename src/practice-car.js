// A pretend car: a TCP server that parses bytes the way the real firmware does.
// Used by "Practice without the car" and by the tests.
const net = require('node:net');
const { ACTION, DEVICE, KEEPALIVE } = require('./protocol');

class PracticeCar {
  constructor({ timeoutMs = 3000 } = {}) {
    this.timeoutMs = timeoutMs;
    this.log = [];
    this.motor = 0; this.mode = 0; this.speed = 250; this.lights = 0; this.hungUp = false;
  }

  listen() {
    this.server = net.createServer((s) => this.accept(s));
    return new Promise((ok) => this.server.listen(0, '127.0.0.1', () => ok(this.server.address().port)));
  }

  close() { this.client?.destroy(); this.server?.close(); }

  accept(socket) {
    this.client = socket;
    this.hungUp = false;
    let prev = 0, started = false, index = 0, remaining = 0, armed = false, last = Date.now();
    const buf = Buffer.alloc(256);
    const timer = setInterval(() => {
      if (armed && Date.now() - last > this.timeoutMs) { this.hungUp = true; socket.destroy(); }
    }, 50);
    socket.on('error', () => {});
    socket.on('close', () => { clearInterval(timer); this.motor = 0; });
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
        }
      }
    });
  }

  handle(action, device, value) {
    this.log.push([action, device, value]);
    if (action === ACTION.RUN) {
      this.mode = 0;
      if (device === DEVICE.MOTOR) this.motor = value;
      if (device === DEVICE.SPEED) this.speed = value;
      if (device === DEVICE.LIGHTS) this.lights = value;
    } else if (action === ACTION.STANDBY) { this.mode = 0; this.motor = 0; }
    else if (action >= 4 && action <= 7) { this.mode = action; this.motor = 1; }
  }
}

module.exports = { PracticeCar };
