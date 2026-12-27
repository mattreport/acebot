#pragma once
// The message format shared with the stock ACEBOTT program:
//   FF 55 LEN  six zero bytes  ACTION  DATA...
// LEN counts every byte after it. See ../../README.md for the full list.
#include <stdint.h>

enum : uint8_t {
  // Stock actions, so the ACEBOTT phone app keeps working
  ACT_RUN = 1, ACT_STANDBY = 3, ACT_LINE2 = 4, ACT_LINE3 = 5, ACT_AVOID = 6, ACT_FOLLOW = 7,
  // Added by acebot. The stock program ignores these.
  ACT_HELLO = 0x20, ACT_DRIVE = 0x21, ACT_SET = 0x22, ACT_CAL = 0x23, ACT_SOUND = 0x24,
  ACT_HEAD = 0x25, ACT_SIGNAL = 0x26, ACT_WIFI = 0x27, ACT_WIFI_FORGET = 0x28,
  ACT_LOOP = 0x29, ACT_NOTE = 0x2A, ACT_GUARD = 0x2B,
};
enum : uint8_t { DEV_SERVO = 0x02, DEV_TUNE = 0x03, DEV_LIGHTS = 0x05, DEV_SHOOT = 0x08, DEV_MOTOR = 0x0C, DEV_SPEED = 0x0D };
enum : uint8_t { SET_BRAKE = 1, SET_BRAKE_CM, SET_EDGE, SET_RADAR, SET_CAT, SET_AUTO_SIGNAL, SET_SWAP_LIGHTS };
constexpr uint8_t KEEPALIVE = 200;

struct Cmd {
  uint8_t n;        // bytes used in b; 0 marks a link event, with b[0] = 1 up, 0 down
  uint8_t b[111];   // b[0] is ACTION, then its data
  uint8_t at(uint8_t i) const { return i < n ? b[i] : 0; }
};

class FrameParser {
 public:
  void reset() { started_ = false; prev_ = 0; }
  // Feed one byte. Returns true when cmd holds a complete message.
  bool feed(uint8_t c, Cmd &cmd) {
    if (!started_) {
      if (c == 0x55 && prev_ == 0xFF) { started_ = true; index_ = 2; }
      prev_ = c;
      return false;
    }
    if (index_ == 2) {
      left_ = c;
      if (c < 7 || c > 6 + sizeof(cmd.b)) reset();
      index_ = 3;
      return false;
    }
    if (index_ >= 9) out_.b[index_ - 9] = c;
    index_++;
    if (--left_) return false;
    out_.n = index_ - 9;
    cmd = out_;
    reset();
    return true;
  }
 private:
  Cmd out_;
  bool started_ = false;
  uint8_t prev_ = 0, index_ = 0, left_ = 0;
};
