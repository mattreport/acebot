// acebot car program for the ACEBOTT ESP32 smart car with the V2.0 shield.
//
// Two jobs run side by side so a stalled radio link can never freeze the motors:
//   netTask   (core 0) talks Wi-Fi, turns bytes into commands
//   loop()    (core 1) sensors, motors, lights, sound and every safety stop
#include <Arduino.h>
#include <WiFi.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include "frame.h"
#include "motion.h"
#include "sounds.h"

const char *VERSION = "2.3";
const char *AP_NAME = "ESP32-CAR", *AP_PASS = "12345678";   // same as stock

// ---- Pins, ACEBOTT-ESP32-Car-Shield-V2.0
constexpr int PIN_TRIG = 13, PIN_ECHO = 14, PIN_HEAD = 25, PIN_BUZZER = 33, PIN_SHOOT = 32;
constexpr int PIN_LED_L = 12, PIN_LED_R = 2, PIN_MOTOR_RX = 16, PIN_MOTOR_TX = 17;
constexpr int PIN_LINE[3] = {35, 36, 39};   // left, middle, right
constexpr int CH_HEAD = 0, CH_BUZZER = 2, CH_LED_L = 4, CH_LED_R = 5;   // separate PWM timers

// ---- Tuning
constexpr uint32_t APP_SILENCE_MS = 1500, STOCK_SILENCE_MS = 3000;
constexpr uint32_t FRONT_FRESH_MS = 400;
constexpr int SLOW_ZONE_MM = 350, STOCK_BLACK = 2000;

struct Out { char s[64]; };
QueueHandle_t cmdQ, outQ;
Preferences prefs;

template <typename... A> void say(const char *fmt, A... a) {
  Out o; snprintf(o.s, sizeof o.s, fmt, a...);  // callers pass fixed formats only
  xQueueSend(outQ, &o, 0);   // drop it rather than wait
}

// ================================================================ Network
WiFiServer server(100);
volatile bool linkUp = false, helloed = false, armed = false;
volatile uint32_t lastRx = 0;

enum Join { JOIN_NONE, JOIN_TRYING, JOIN_OK, JOIN_FAILED };
volatile Join join = JOIN_NONE;
uint32_t joinAt = 0;

bool linkSilent(uint32_t now) {
  const uint32_t quiet = now - lastRx;
  if ((int32_t)quiet < 0) return false;   // the other core stamped lastRx just after we read the clock
  return helloed ? quiet > APP_SILENCE_MS : armed && quiet > STOCK_SILENCE_MS;
}

void sayWifi() {
  if (join == JOIN_OK) say("W,ok,%s\n", WiFi.localIP().toString().c_str());
  else say("W,%s\n", join == JOIN_TRYING ? "joining" : join == JOIN_FAILED ? "failed" : "none");
}

void joinHome() {
  const String ssid = prefs.getString("ssid", ""), pass = prefs.getString("pass", "");
  if (!ssid.length()) { join = JOIN_NONE; return; }
  WiFi.mode(WIFI_AP_STA);
  WiFi.begin(ssid.c_str(), pass.c_str());
  join = JOIN_TRYING; joinAt = millis();
}

void wifiTick() {
  const bool on = WiFi.status() == WL_CONNECTED;
  if (join == JOIN_TRYING && on) { join = JOIN_OK; MDNS.begin("acebot"); sayWifi(); }
  else if (join == JOIN_OK && !on) { join = JOIN_TRYING; joinAt = millis(); }
  else if (join == JOIN_TRYING && millis() - joinAt > 20000) {
    // Endless searching would disturb the car's own network, so give up until restart.
    WiFi.disconnect(); WiFi.mode(WIFI_AP); join = JOIN_FAILED; sayWifi();
  }
}

void post(const Cmd &c) { xQueueSend(cmdQ, &c, portMAX_DELAY); }
void postEvent(uint8_t up) { Cmd c; c.n = 0; c.b[0] = up; post(c); }
void postStandby() { Cmd c; c.n = 1; c.b[0] = ACT_STANDBY; post(c); }

// ACT_WIFI data: name length, name, password
void saveHome(const Cmd &c) {
  const uint8_t len = c.at(1);
  if (!len || len > 32 || c.n < 2 + len || c.n - 2 - len > 63) { say("E,wifi-bad\n"); return; }
  char ssid[33] = {0}, pass[64] = {0};
  memcpy(ssid, c.b + 2, len);
  memcpy(pass, c.b + 2 + len, c.n - 2 - len);
  prefs.putString("ssid", ssid); prefs.putString("pass", pass);
  WiFi.disconnect();
  joinHome(); sayWifi();
}

void netTask(void *) {
  WiFiClient client;
  FrameParser parser;
  Cmd cmd;
  for (;;) {
    wifiTick();
    if (!client || !client.connected() || linkSilent(millis())) {
      if (linkUp) { client.stop(); helloed = false; linkUp = false; postEvent(0); }
      client = server.accept();
      if (!client) { vTaskDelay(pdMS_TO_TICKS(10)); continue; }
      client.setNoDelay(true);
      parser.reset(); xQueueReset(outQ);
      helloed = false; armed = false; lastRx = millis();
      postEvent(1);
      linkUp = true;
    }
    uint8_t buf[64];
    int n = client.available();
    if (n > 0) n = client.read(buf, n > (int)sizeof buf ? sizeof buf : n);
    for (int i = 0; i < n; i++) {
      lastRx = millis();
      armed = buf[i] == KEEPALIVE;
      if (!parser.feed(buf[i], cmd)) continue;
      switch (cmd.at(0)) {
        case ACT_HELLO: helloed = true; say("H,%s\n", VERSION); sayWifi(); post(cmd); break;
        case ACT_WIFI: postStandby(); saveHome(cmd); break;
        case ACT_WIFI_FORGET:
          prefs.remove("ssid"); prefs.remove("pass");
          WiFi.disconnect(); WiFi.mode(WIFI_AP); join = JOIN_NONE; sayWifi(); break;
        default: post(cmd);
      }
    }
    Out o;
    while (helloed && xQueueReceive(outQ, &o, 0) == pdTRUE) client.write((const uint8_t *)o.s, strlen(o.s));
    vTaskDelay(pdMS_TO_TICKS(n > 0 ? 1 : 5));
  }
}

// ================================================================ Settings
bool brakeOn = false, edgeOn = false, radarOn = false, catOn = false, autoSignal = false, swapLights = false;
int brakeMm = 250;

// ================================================================ Sound
// One buzzer, one note at a time. Effects and tunes play over a held note, which
// plays over your loop. The loop keeps time underneath and carries on afterwards.
const Note *song = nullptr;
int songHz = 0;
uint32_t noteEnd = 0;
void play(const Note *s) { song = s; noteEnd = 0; }

constexpr int LOOP_MAX = 32;
struct { bool on, join; uint8_t n, step, note[LOOP_MAX]; uint16_t ms; uint32_t at; } tuneLoop;
uint8_t liveNote = 0;
uint32_t liveEnd = 0;

int noteHz(uint8_t n) { return n < 48 || n > 96 ? 0 : lround(440 * pow(2, (n - 69) / 12.0)); }   // 0 is a rest

int loopHz(uint32_t now) {
  while (now - tuneLoop.at >= tuneLoop.ms) {
    tuneLoop.at += tuneLoop.ms;
    tuneLoop.step = (tuneLoop.step + 1) % tuneLoop.n;
    say("L,%d\n", (int)tuneLoop.step);
  }
  const uint8_t n = tuneLoop.note[tuneLoop.step], next = tuneLoop.note[(tuneLoop.step + 1) % tuneLoop.n];
  const bool gap = now - tuneLoop.at >= (uint32_t)tuneLoop.ms - min(25, tuneLoop.ms / 4);   // so repeats sound separate
  return gap && !(tuneLoop.join && n == next) ? 0 : noteHz(n);
}

void soundTick(uint32_t now) {
  static int sounding = 0;
  if (song && (!noteEnd || (int32_t)(now - noteEnd) >= 0)) {
    if (!song->ms) song = nullptr;
    else { songHz = song->hz; noteEnd = (now + song->ms) | 1; song++; }
  }
  int hz = tuneLoop.on ? loopHz(now) : 0;
  if (liveNote && (int32_t)(liveEnd - now) > 0) hz = noteHz(liveNote);
  if (song) hz = songHz;
  if (hz != sounding) { sounding = hz; ledcWriteTone(PIN_BUZZER, hz); }
}
void quiet() { song = nullptr; tuneLoop.on = false; liveNote = 0; }

// Data: bit 0 play, bit 1 join repeats; step length in ms (2 bytes); then one note per step.
// A new version of a playing loop slots in without losing its place.
void onLoop(const Cmd &c) {
  const int n = c.n - 4, ms = c.at(2) << 8 | c.at(3);
  if (!(c.at(1) & 1) || n < 1 || n > LOOP_MAX || ms < 60 || ms > 1500) { tuneLoop.on = false; return; }
  if (!tuneLoop.on) { tuneLoop.step = 0; tuneLoop.at = millis(); say("L,0\n"); }
  tuneLoop.step %= n;
  tuneLoop.n = n; tuneLoop.ms = ms; tuneLoop.join = c.at(1) & 2; tuneLoop.on = true;
  memcpy(tuneLoop.note, c.b + 4, n);
}

// ================================================================ Head and distance
int head = 90, headHold = 90;          // 90 ahead, over 90 looks left
uint32_t headReady = 0;
void headTo(int deg) {
  deg = constrain(deg, 10, 170);
  if (deg == head) return;
  headReady = millis() + 30 + abs(deg - head) * 3;
  head = deg;
  ledcWrite(PIN_HEAD, (uint32_t)(544 + deg * 1856L / 180) * 65536 / 20000);
}

volatile uint32_t echoStart = 0, echoUs = 0;
volatile bool echoDone = false;
void IRAM_ATTR onEcho() {
  const uint32_t t = micros();
  if (digitalRead(PIN_ECHO)) echoStart = t;
  else if (echoStart) { echoUs = t - echoStart; echoStart = 0; echoDone = true; }
}

bool pinging = false, freshPing = false;
uint32_t pingAt = 0, frontAt = 0;
int pingDeg = 90, pingMm = 0;          // 0 means no echo
int frontMm = 0, frontClears = 0;
bool frontKnown = false;

void pingTick(uint32_t now) {
  freshPing = false;
  if (pinging) {
    if (!echoDone && now - pingAt < 30) return;
    pinging = false;
    int mm = echoDone ? echoUs * 1715 / 10000 : 0;
    if (mm < 20 || mm > 4000) mm = 0;
    pingMm = mm; freshPing = true;
    say("P,%d,%d\n", pingDeg, mm);
    if (abs(pingDeg - 90) <= 5) {
      frontAt = now; frontKnown = true;
      // One missed echo right in front of something isn't proof the way is clear.
      if (mm) { frontMm = mm; frontClears = 0; }
      else if (!frontMm || frontMm > brakeMm + 100 || ++frontClears >= 3) frontMm = 0;
    }
    return;
  }
  if (now - pingAt < 50 || (int32_t)(now - headReady) < 0 || digitalRead(PIN_ECHO)) return;
  echoDone = false; echoStart = 0;
  pingDeg = head; pingAt = now; pinging = true;
  digitalWrite(PIN_TRIG, HIGH); delayMicroseconds(10); digitalWrite(PIN_TRIG, LOW);
}
bool frontFresh(uint32_t now) { return frontKnown && head == 90 && now - frontAt < FRONT_FRESH_MS; }

// ================================================================ Line sensor
enum { FLOOR, TAPE, AIR };
uint16_t cal[3][3];                    // [surface][sensor]
bool calSet[3] = {false, false, false};
int line[3] = {0, 0, 0};
uint8_t onTape = 0;                    // bit 0 left, 1 middle, 2 right
int airCount = 0;
bool overEdge = false;

bool differs(int a, int b, int by, int need) {
  int n = 0;
  for (int i = 0; i < 3; i++) if (abs(cal[a][i] - cal[b][i]) >= by) n++;
  return n >= need;
}
bool tapeReady() { return calSet[FLOOR] && calSet[TAPE] && differs(FLOOR, TAPE, 200, 3); }
bool edgeReady() { return calSet[FLOOR] && calSet[AIR] && differs(FLOOR, AIR, 300, 2); }

void lineTick() {
  const bool tape = tapeReady(), edge = edgeReady();
  int inAir = 0;
  onTape = 0;
  for (int i = 0; i < 3; i++) {
    const int v = line[i] = analogRead(PIN_LINE[i]);
    const int dFloor = abs(v - cal[FLOOR][i]), dTape = abs(v - cal[TAPE][i]), dAir = abs(v - cal[AIR][i]);
    if (tape ? dTape < dFloor : v >= STOCK_BLACK) onTape |= 1 << i;
    if (edge && abs(cal[AIR][i] - cal[FLOOR][i]) >= 300 && dAir < dFloor && (!tape || dAir <= dTape)) inAir++;
  }
  airCount = inAir >= 2 ? min(airCount + 1, 3) : 0;
  overEdge = airCount >= 3;
}

void calibrate(uint8_t what) {
  if (what == 3) {
    for (int s = 0; s < 3; s++) calSet[s] = false;
    prefs.remove("cal"); prefs.remove("calset"); edgeOn = false;
    return;
  }
  if (what > AIR) return;
  for (int i = 0; i < 3; i++) {
    uint32_t sum = 0;
    for (int k = 0; k < 32; k++) { sum += analogRead(PIN_LINE[i]); delayMicroseconds(200); }
    cal[what][i] = sum / 32;
  }
  calSet[what] = true;
  prefs.putBytes("cal", cal, sizeof cal);
  prefs.putBytes("calset", calSet, sizeof calSet);
  if (calSet[FLOOR] && calSet[TAPE] && !tapeReady()) say("E,tape-same\n");
  else if (calSet[FLOOR] && calSet[AIR] && !edgeReady()) say("E,air-same\n");
  else play(OKAY);
}

// ================================================================ Lights
uint8_t lamps = 0;                     // bit 0 left, bit 1 right
uint8_t signalMode = 0;                // 0 off, 1 left, 2 right, 3 both
uint32_t winkUntil = 0;
void lightsTick(uint32_t now, const Vec &going) {
  uint8_t sig = signalMode;
  if (!sig && autoSignal) {
    const int side = going.r ? going.r : going.x;
    if (abs(side) > 40) sig = side < 0 ? 1 : 2;
  }
  const bool phase = now / 350 % 2;
  bool l = sig & 1 ? phase : lamps & 1, r = sig & 2 ? phase : lamps & 2;
  if ((int32_t)(winkUntil - now) > 0) l = r = now / 90 % 2;
  if (swapLights) { const bool t = l; l = r; r = t; }
  static int shown = -1;
  const int want = l | r << 1;
  if (want == shown) return;
  shown = want;
  ledcWrite(PIN_LED_L, l ? 255 : 0); ledcWrite(PIN_LED_R, r ? 255 : 0);
}

// ================================================================ Motors
void motorsTick(uint32_t now, const Vec &v) {
  static uint32_t at = 0, fullAt = 0;
  static uint8_t sentDir[4], sentPow[4] = {255, 255, 255, 255};
  int w[4]; mixWheels(v, w);
  const bool stopping = !v.y && !v.x && !v.r;
  if (now - at < 40 && !(stopping && (sentPow[0] | sentPow[1] | sentPow[2] | sentPow[3]))) return;
  at = now;
  const bool all = now - fullAt >= 500;   // repeat, in case the shield missed a byte
  if (all) fullAt = now;
  for (int i = 0; i < 4; i++) {
    const uint8_t p = wheelPower(w[i]), d = wheelDir(i, w[i]);
    if (!all && p == sentPow[i] && (d == sentDir[i] || !p)) continue;
    sentPow[i] = p; sentDir[i] = d;
    const uint8_t pkt[5] = {(uint8_t)(i + 1), d, p, '\r', '\n'};
    Serial2.write(pkt, 5);
  }
}

// ================================================================ Behaviour
uint8_t mode = 0;                      // 0 manual, or ACT_LINE2..ACT_FOLLOW
Vec want = {0, 0, 0};
int speedNow = 250;
bool braking = false;
uint32_t lastBusy = 0, shootUntil = 0;
int step = 0; uint32_t stepAt = 0; int seenRight = 0;   // obstacle avoidance
int lineTurn = 0; uint32_t lineSeen = 0;

void halt() { if (mode == ACT_GUARD) { song = nullptr; winkUntil = 0; } mode = 0; want = {0, 0, 0}; braking = false; step = 0; }
void followReset();
void setMode(uint8_t m) { halt(); followReset(); mode = m; step = 0; stepAt = millis(); lineSeen = 0; lineTurn = 0; }

Vec lineVec(uint32_t now) {
  if (overEdge) return {0, 0, 0};
  const bool l = onTape & 1, m = onTape & 2, r = onTape & 4;
  if (mode == ACT_LINE2) {
    if (l && r) return {0, 0, 0};
    if (l || r) return {0, 0, l ? -150 : 150};
    return {180, 0, 0};
  }
  if (l && m && r) return {0, 0, 0};
  if (m) { lineSeen = now | 1; lineTurn = 0; return {180, 0, 0}; }
  if (l != r) { lineSeen = now | 1; lineTurn = l ? -1 : 1; return {0, 0, lineTurn * 200}; }
  // Lost it: keep turning the way it went for a moment, then give up.
  if (lineSeen && lineTurn && now - lineSeen < 1200) return {0, 0, lineTurn * 200};
  return {0, 0, 0};
}

// Follow: the head keeps looking a little to each side of the nearest thing, and
// the car turns to face it. Turns are short bursts with a fresh look after each,
// because the car can't measure how far it has turned.
constexpr int FOLLOW_RANGE_MM = 700, FOLLOW_SPREAD = 25, FOLLOW_AIM = 16;
constexpr int FOLLOW_MS_PER_DEG = 3;   // raise if it turns too little, lower if it swings past
struct Follow {
  int deg, look, drive;
  int seenDeg[7], seenMm[7];
  bool lost;
  uint32_t turnUntil; int turn;
} fol;
void followReset() { fol = {}; fol.deg = 90; }

int followLooks() { return fol.lost ? 7 : 4; }
int followAngle() {
  if (fol.lost) return 30 + fol.look * 20;                       // search the whole front
  const int side[4] = {0, FOLLOW_SPREAD, 0, -FOLLOW_SPREAD};
  return constrain(fol.deg + side[fol.look], 20, 160);
}

Vec followVec(uint32_t now) {
  if (fol.turn) {
    if ((int32_t)(fol.turnUntil - now) > 0) return {0, 0, fol.turn * 170};
    fol.turn = 0;
    headTo(followAngle());
    return {0, 0, 0};
  }
  headTo(followAngle());
  if (!freshPing || pingDeg != head) return {fol.drive, 0, 0};
  fol.seenDeg[fol.look] = pingDeg;
  fol.seenMm[fol.look] = pingMm && pingMm <= FOLLOW_RANGE_MM ? pingMm : 0;
  // Stop as soon as any look says it's close enough. The gaps between these numbers and
  // the starting ones below leave room to coast, or it would rock back and forth.
  if (pingMm && (fol.drive > 0 ? pingMm <= 220 : pingMm >= 150)) fol.drive = 0;
  if (++fol.look < followLooks()) return {fol.drive, 0, 0};

  // Aim at the middle of the looks that hit the nearest thing, not at any single one.
  int mm = 0, sum = 0, hits = 0;
  for (int i = 0; i < followLooks(); i++) if (fol.seenMm[i] && (!mm || fol.seenMm[i] < mm)) mm = fol.seenMm[i];
  for (int i = 0; i < followLooks(); i++) if (fol.seenMm[i] && fol.seenMm[i] - mm < 120) { sum += fol.seenDeg[i]; hits++; }
  fol.look = 0;
  fol.lost = !mm;
  if (!mm) { fol.drive = 0; return {0, 0, 0}; }
  fol.deg = sum / hits;
  const int off = fol.deg - 90;                                   // over 0 is to the left
  if (abs(off) > FOLLOW_AIM) {
    fol.drive = 0;
    fol.turn = off > 0 ? -1 : 1;
    fol.turnUntil = now + constrain(abs(off) * FOLLOW_MS_PER_DEG, 80, 220);   // motors ignore shorter ones
    fol.deg = 90 + off / 3;                                       // where it should be after the turn
  } else if (mm < 120) fol.drive = -150;
  else if (mm > 270) fol.drive = mm > 450 ? 200 : 150;
  return {fol.drive, 0, 0};
}

Vec avoidVec(uint32_t now) {
  const auto next = [&](int s) { step = s; stepAt = now; };
  const auto clear = [](int mm) { return mm ? mm : 4000; };
  switch (step) {
    case 0:
      headTo(90);
      if (!frontFresh(now)) return {0, 0, 0};
      if (frontMm && frontMm <= 250) { next(1); headTo(45); return {0, 0, 0}; }
      return {150, 0, 0};
    case 1:
      if (freshPing && pingDeg == 45) { seenRight = clear(pingMm); headTo(135); next(2); }
      return {0, 0, 0};
    case 2:
      if (freshPing && pingDeg == 135) { next(clear(pingMm) > seenRight ? 3 : 4); headTo(90); }
      return {0, 0, 0};
    case 3: case 4:
      if (now - stepAt < 500) return {-180, 0, 0};
      if (now - stepAt < 1000) return {0, 0, step == 3 ? -180 : 180};
      next(0);
  }
  return {0, 0, 0};
}

// Guard: learn how far away everything is, then sound the alarm if something comes
// closer than that. The car itself never moves.
constexpr int GUARD_LOOKS = 15, GUARD_PASSES = 3, GUARD_CLOSER_MM = 150, NOTHING = 9999;
constexpr uint32_t GUARD_ALARM_MS = 3600;
enum { GUARD_WAIT, GUARD_LEARN, GUARD_WATCH, GUARD_ALARM };
struct {
  uint8_t stage; bool silent; int nearMm;
  int look, dir, pass, sure, base[GUARD_LOOKS];
  uint32_t until, lastAlarm; int lastLook, repeats;
} grd;

bool guardNext() {   // true at the end of each sweep
  grd.look += grd.dir;
  if (grd.look > 0 && grd.look < GUARD_LOOKS - 1) return false;
  grd.dir = -grd.dir;
  return true;
}

// Data: distance to care about in cm, 1 for lights only, seconds to wait first
void guardStart(const Cmd &c) {
  setMode(ACT_GUARD);
  grd = {};
  grd.nearMm = constrain(c.at(1), 20, 200) * 10; grd.silent = c.at(2);
  grd.dir = 1; grd.lastLook = -9;
  grd.until = millis() + min((int)c.at(3), 30) * 1000;
  say("G,waiting\n");
}

void guardTick(uint32_t now) {
  if (grd.stage == GUARD_WAIT) {
    headTo(90);
    if ((int32_t)(now - grd.until) < 0) return;
    grd.stage = GUARD_LEARN; say("G,learning\n");
  }
  if (grd.stage == GUARD_ALARM) {
    if ((int32_t)(now - grd.until) < 0) return;   // keep staring at it
    grd.stage = GUARD_WATCH; say("G,watching\n");
  }
  headTo(20 + grd.look * 10);
  if (!freshPing || pingDeg != head) return;
  const int i = grd.look, mm = pingMm ? pingMm : NOTHING;
  if (grd.stage == GUARD_LEARN) {
    grd.base[i] = grd.pass && grd.base[i] ? min(grd.base[i], mm) : mm;
    if (guardNext() && ++grd.pass >= GUARD_PASSES) {
      grd.stage = GUARD_WATCH; say("G,watching\n");
      if (!grd.silent) play(OKAY);
    }
    return;
  }
  // The beam is wide, so compare with the looks on either side as well.
  int usual = grd.base[i];
  if (i) usual = min(usual, grd.base[i - 1]);
  if (i < GUARD_LOOKS - 1) usual = min(usual, grd.base[i + 1]);
  if (mm > grd.nearMm || mm + GUARD_CLOSER_MM > usual) { grd.sure = 0; guardNext(); return; }
  if (++grd.sure < 3) return;                     // look again before crying wolf
  grd.sure = 0;
  grd.stage = GUARD_ALARM; grd.until = now + GUARD_ALARM_MS;
  winkUntil = grd.until;
  if (!grd.silent) play(SIREN);
  say("G,alarm,%d,%d\n", pingDeg, mm);
  // Something left in the same spot becomes part of the room after three alarms.
  grd.repeats = abs(i - grd.lastLook) <= 1 && now - grd.lastAlarm < 12000 ? grd.repeats + 1 : 1;
  grd.lastLook = i; grd.lastAlarm = now;
  if (grd.repeats >= 3) {
    for (int k = max(0, i - 2); k <= min(GUARD_LOOKS - 1, i + 2); k++) grd.base[k] = min(grd.base[k], mm);
    grd.repeats = 0;
  }
}

// The cat only moves its head, never the wheels.
void catTick(uint32_t now) {
  static uint32_t nextLook = 0, startleOk = 0;
  static int nearDeg = 90, nearMm = 0, looks = 0;
  if (freshPing && pingMm && (!nearMm || pingMm < nearMm)) { nearMm = pingMm; nearDeg = pingDeg; }
  if (freshPing && pingMm && pingMm < 250 && (int32_t)(now - startleOk) > 0) {
    play(CHIRP); winkUntil = now + 700; startleOk = now + 4000; nextLook = now + 2500;
    return;
  }
  if ((int32_t)(now - nextLook) < 0) return;
  if (++looks >= 4) {                  // after a look around, stare at the nearest thing
    headTo(nearMm && nearMm < 1200 ? nearDeg : 90);
    looks = 0; nearMm = 0; nextLook = now + 3000;
  } else {
    headTo(random(30, 151)); nextLook = now + random(500, 1600);
  }
}

void aimHead(uint32_t now, bool forward) {
  static int sweep = 10;
  if (mode == ACT_GUARD) { guardTick(now); return; }
  if (mode == ACT_AVOID || mode == ACT_FOLLOW) return;   // these aim it themselves
  if (mode || (forward && brakeOn)) { headTo(90); return; }
  if (radarOn) {
    if (freshPing && pingDeg == head) {
      if (head + sweep > 160 || head + sweep < 20) sweep = -sweep;
      headTo(head + sweep);
    }
    return;
  }
  if (catOn && now - lastBusy > 5000) { catTick(now); return; }
  headTo(headHold);
}

int brakeForward(uint32_t now, int y) {
  if (!brakeOn || y <= 0) { braking = false; return y; }
  if (!frontFresh(now)) return 0;      // look before moving
  if (!frontMm) { braking = false; return y; }
  if (frontMm <= brakeMm || (braking && frontMm < brakeMm + 50)) {
    if (!braking) { braking = true; play(UHOH); }
    return 0;
  }
  braking = false;
  const int room = frontMm - brakeMm;
  return room < SLOW_ZONE_MM ? min(y, max(50, y * room / SLOW_ZONE_MM)) : y;
}

Vec decide(uint32_t now) {
  Vec v = want;
  if (mode == ACT_LINE2 || mode == ACT_LINE3) v = lineVec(now);
  else if (mode == ACT_FOLLOW) v = followVec(now);
  else if (mode == ACT_AVOID) v = avoidVec(now);
  if (v.y || v.x || v.r || mode) lastBusy = now;
  aimHead(now, v.y > 0);
  if (mode != ACT_AVOID && mode != ACT_FOLLOW) v.y = brakeForward(now, v.y);
  if (edgeOn && overEdge) { if (v.y > 0) v.y = 0; v.x = v.r = 0; }   // only reverse is allowed
  return v;
}

void onRun(uint8_t dev, uint8_t val) {
  switch (dev) {
    case DEV_MOTOR: mode = 0; want = vecFromCode(val, speedNow); break;
    case DEV_SPEED: speedNow = val; break;
    case DEV_LIGHTS: lamps = val == 1 ? 3 : val == 2 ? 1 : val == 3 ? 2 : 0; break;   // both, left, right, off
    case DEV_SERVO: headHold = constrain(val, 10, 170); break;
    case DEV_SHOOT: digitalWrite(PIN_SHOOT, HIGH); shootUntil = millis() + 150; break;
    case DEV_TUNE: {
      const Note *t[] = {STAR, BELLS, NEWYEAR, FARM};
      if (val >= 1 && val <= 4) play(t[val - 1]);
    }
  }
}

void onSet(uint8_t id, uint8_t v) {
  switch (id) {
    case SET_BRAKE: brakeOn = v; break;
    case SET_BRAKE_CM: brakeMm = constrain(v, 10, 80) * 10; break;
    case SET_EDGE:
      edgeOn = v && edgeReady();
      if (v && !edgeOn) say("E,edge-uncalibrated\n");
      break;
    case SET_RADAR: radarOn = v; break;
    case SET_CAT: catOn = v; lastBusy = millis() - 4000; break;
    case SET_AUTO_SIGNAL: autoSignal = v; break;
    case SET_SWAP_LIGHTS: swapLights = v; break;
  }
}

void handle(const Cmd &c) {
  if (!c.n) {   // link came up or went away: back to stock behaviour, standing still
    halt(); quiet();
    brakeOn = edgeOn = radarOn = autoSignal = false; signalMode = 0; headHold = 90;
    if (c.b[0]) catOn = false;
    return;
  }
  lastBusy = millis();
  switch (c.at(0)) {
    case ACT_RUN: onRun(c.at(1), c.at(3)); break;
    case ACT_STANDBY: halt(); headHold = 90; break;
    case ACT_LINE2: case ACT_LINE3: case ACT_AVOID: case ACT_FOLLOW: setMode(c.at(0)); break;
    case ACT_DRIVE:
      mode = 0;
      want = {constrain((int8_t)c.at(1), -100, 100) * 255 / 100, constrain((int8_t)c.at(2), -100, 100) * 255 / 100,
              constrain((int8_t)c.at(3), -100, 100) * 255 / 100};
      break;
    case ACT_SET: onSet(c.at(1), c.at(2)); break;
    case ACT_CAL: halt(); motorsTick(millis(), want); calibrate(c.at(1)); break;
    case ACT_SOUND: play(c.at(1) == 2 ? CHIRP : HORN); break;
    case ACT_HEAD: headHold = constrain(c.at(1), 10, 170); break;
    case ACT_LOOP: onLoop(c); break;
    case ACT_GUARD: guardStart(c); break;
    case ACT_NOTE: liveNote = c.at(1); liveEnd = millis() + 3000; break;
    case ACT_SIGNAL: signalMode = c.at(1) & 3; break;
  }
}

void report(uint32_t now) {
  static uint32_t at = 0;
  if (!helloed || now - at < 150) return;
  at = now;
  const int flags = braking | (edgeOn && overEdge) << 1 | tapeReady() << 2 | edgeReady() << 3 | edgeOn << 4;
  say("T,%d,%d,%d,%d,%d,%d,%d\n", frontFresh(now) ? frontMm : -1, line[0], line[1], line[2], (int)onTape, flags, (int)mode);
}

void setup() {
  Serial.begin(115200);
  Serial2.begin(9600, SERIAL_8N1, PIN_MOTOR_RX, PIN_MOTOR_TX);
  pinMode(PIN_SHOOT, OUTPUT); digitalWrite(PIN_SHOOT, LOW);
  pinMode(PIN_TRIG, OUTPUT); digitalWrite(PIN_TRIG, LOW);
  pinMode(PIN_ECHO, INPUT);
  attachInterrupt(digitalPinToInterrupt(PIN_ECHO), onEcho, CHANGE);
  ledcAttachChannel(PIN_HEAD, 50, 16, CH_HEAD);
  ledcAttachChannel(PIN_BUZZER, 1000, 10, CH_BUZZER);
  ledcAttachChannel(PIN_LED_L, 5000, 8, CH_LED_L);
  ledcAttachChannel(PIN_LED_R, 5000, 8, CH_LED_R);
  ledcWriteTone(PIN_BUZZER, 0);
  head = 91; headTo(90);

  prefs.begin("acebot");
  if (prefs.getBytesLength("cal") == sizeof cal && prefs.getBytesLength("calset") == sizeof calSet) {
    prefs.getBytes("cal", cal, sizeof cal); prefs.getBytes("calset", calSet, sizeof calSet);
  }
  cmdQ = xQueueCreate(16, sizeof(Cmd));
  outQ = xQueueCreate(32, sizeof(Out));

  WiFi.persistent(false);
  WiFi.mode(WIFI_AP);
  WiFi.setSleep(false);
  WiFi.softAP(AP_NAME, AP_PASS, 5);
  joinHome();
  server.begin(); server.setNoDelay(true);
  xTaskCreatePinnedToCore(netTask, "net", 8192, nullptr, 2, nullptr, 0);
  play(OKAY);
  Serial.printf("acebot %s ready at %s port 100\n", VERSION, WiFi.softAPIP().toString().c_str());
}

void loop() {
  static uint32_t lineAt = 0;
  Cmd c;
  while (xQueueReceive(cmdQ, &c, 0) == pdTRUE) handle(c);
  const uint32_t now = millis();
  // Checked here as well as in netTask, which could be stuck sending.
  if (linkUp ? linkSilent(now) : (mode || want.y || want.x || want.r)) halt();
  pingTick(now);
  if (now - lineAt >= 5) { lineAt = now; lineTick(); }
  const Vec v = decide(now);
  motorsTick(now, v);
  lightsTick(now, v);
  soundTick(now);
  if (shootUntil && (int32_t)(now - shootUntil) >= 0) { digitalWrite(PIN_SHOOT, LOW); shootUntil = 0; }
  report(now);
  delay(1);
}
