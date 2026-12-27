// The binary protocol the car's stock app-control firmware speaks on TCP port 100.
//
//   FF 55 0A  00 00 00 00 00 00  ACTION DEVICE 00 VALUE
//
// 0A is the count of bytes that follow it. The firmware reads ACTION, DEVICE
// and VALUE from fixed positions and ignores the zeros. There is no checksum.

const ACTION = { RUN: 1, STANDBY: 3, LINE_2: 4, LINE_3: 5, AVOID: 6, FOLLOW: 7 };
const DEVICE = { SERVO: 0x02, TUNE: 0x03, LIGHTS: 0x05, SHOOT: 0x08, MOTOR: 0x0c, SPEED: 0x0d };
const DIR = {
  stop: 0, forward: 1, back: 2, left: 3, right: 4,
  forwardLeft: 5, backLeft: 6, forwardRight: 7, backRight: 8,
  spinLeft: 9, spinRight: 10,
};
const MODES = { line2: ACTION.LINE_2, line3: ACTION.LINE_3, avoid: ACTION.AVOID, follow: ACTION.FOLLOW };

// How long each tune blocks the car, in ms (summed from the firmware's note tables).
const TUNE_MS = { 1: 8000, 2: 3500, 3: 6000, 4: 3900 };

// Byte 200 arms the firmware's own timeout: if it is the last byte received and
// nothing follows for 3 seconds, the car hangs up and stops its motors.
const KEEPALIVE = 200;

const packet = (action, device = 0, value = 0) =>
  Buffer.from([0xff, 0x55, 0x0a, 0, 0, 0, 0, 0, 0, action, device, 0, value]);

module.exports = { ACTION, DEVICE, DIR, MODES, TUNE_MS, KEEPALIVE, packet };
