// The messages the car understands on TCP port 100. See "The messages" in the README.
//   FF 55 LEN  00 00 00 00 00 00  ACTION DATA...

const ACTION = {
  RUN: 1, STANDBY: 3, LINE_2: 4, LINE_3: 5, AVOID: 6, FOLLOW: 7,
  // Only the acebot car program knows these. The stock program ignores them.
  HELLO: 0x20, DRIVE: 0x21, SET: 0x22, CALIBRATE: 0x23, SOUND: 0x24, HEAD: 0x25, SIGNAL: 0x26, WIFI: 0x27, WIFI_FORGET: 0x28,
  LOOP: 0x29, NOTE: 0x2a, GUARD: 0x2b,
};
const DEVICE = { SERVO: 0x02, TUNE: 0x03, LIGHTS: 0x05, SHOOT: 0x08, MOTOR: 0x0c, SPEED: 0x0d };
const SETTING = { brake: 1, brakeCm: 2, edge: 3, radar: 4, cat: 5, autoSignal: 6, swapLights: 7 };
const DIR = {
  stop: 0, forward: 1, back: 2, left: 3, right: 4,
  forwardLeft: 5, backLeft: 6, forwardRight: 7, backRight: 8,
  spinLeft: 9, spinRight: 10,
};
const MODES = { line2: ACTION.LINE_2, line3: ACTION.LINE_3, avoid: ACTION.AVOID, follow: ACTION.FOLLOW };

// How long each tune blocks a car on the stock program, in ms.
const TUNE_MS = { 1: 8000, 2: 3500, 3: 6000, 4: 3900 };

// Byte 200 arms the car's own timeout: if it is the last byte received and
// nothing follows, the car hangs up and stops its motors.
const KEEPALIVE = 200;

const frame = (action, ...data) => Buffer.from([0xff, 0x55, 7 + data.length, 0, 0, 0, 0, 0, 0, action, ...data.map((d) => d & 0xff)]);
const packet = (action, device = 0, value = 0) => frame(action, device, 0, value);

module.exports = { ACTION, DEVICE, SETTING, DIR, MODES, TUNE_MS, KEEPALIVE, frame, packet };
