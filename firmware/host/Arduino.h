// Just enough of the Arduino/ESP32 API to run acebot_car.ino on a computer,
// with a pretend car attached. Used only by the tests.
#pragma once
#include <arpa/inet.h>
#include <atomic>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <fcntl.h>
#include <map>
#include <mutex>
#include <netinet/tcp.h>
#include <string>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <thread>
#include <unistd.h>
#include <vector>
#include <csignal>
#include <algorithm>
using std::min; using std::max;
#define IRAM_ATTR
#define HIGH 1
#define LOW 0
#define INPUT 0
#define OUTPUT 1
#define CHANGE 1
#define SERIAL_8N1 0
#define constrain(v, a, b) ((v) < (a) ? (a) : (v) > (b) ? (b) : (v))
#define digitalPinToInterrupt(p) (p)

inline uint32_t micros() { static auto t0 = std::chrono::steady_clock::now(); return std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - t0).count(); }
inline uint32_t millis() { return micros() / 1000; }
inline void delay(int ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }
inline void delayMicroseconds(int us) { std::this_thread::sleep_for(std::chrono::microseconds(us)); }
inline long random(long a, long b) { return a + rand() % (b - a); }

// ---- The pretend car
struct World {
  std::atomic<int> ahead{0}, left{0}, right{0};       // distances in mm, 0 = nothing there
  std::atomic<float> targetDeg{90}, targetMm{0}, turnRate{0};   // a thing to follow, and how fast the car turns
  std::atomic<int> line[3];
  std::atomic<int> dir[5], power[5], duty[40], tone{0}, shots{0};
  std::atomic<int> echoPin{0};
  void (*isr)() = nullptr;
  int headDeg() { return (int)((duty[25] * 20000L / 65536 - 544) * 180.0 / 1856 + .5); }
  int distance() { int d = headDeg(); if (turnRate > 0) return fabs(d - targetDeg) <= 18 ? (int)targetMm : 0; return d < 70 ? right : d > 110 ? left : ahead; }
};
extern World world;

inline void pinMode(int, int) {}
inline int digitalRead(int p) { return p == 14 ? world.echoPin.load() : 0; }
inline void digitalWrite(int p, int v) {
  if (p == 32 && v) world.shots++;
  if (p == 13 && !v && world.isr) {
    const int mm = world.distance();
    if (mm) std::thread([mm] { delayMicroseconds(300); world.echoPin = 1; world.isr(); delayMicroseconds(mm * 5.831); world.echoPin = 0; world.isr(); }).detach();
  }
}
inline int analogRead(int p) { int i = p == 35 ? 0 : p == 36 ? 1 : 2; return world.line[i].load(); }
inline void attachInterrupt(int, void (*f)(), int) { world.isr = f; }
inline bool ledcAttachChannel(int, int, int, int) { return true; }
inline bool ledcWrite(int p, uint32_t v) { world.duty[p] = v; return true; }
inline uint32_t ledcWriteTone(int, uint32_t hz) { world.tone = hz; return hz; }

class String {
 public:
  String(const char *s = "") : s_(s) {} String(std::string s) : s_(s) {}
  const char *c_str() const { return s_.c_str(); } size_t length() const { return s_.size(); }
 private: std::string s_;
};
struct HardwareSerial {
  int id; std::vector<uint8_t> pkt;
  void begin(int, int = 0, int = 0, int = 0) {}
  void write(const uint8_t *b, size_t n) {
    if (id != 2 || n != 5 || b[3] != '\r' || b[4] != '\n' || b[0] < 1 || b[0] > 4 || (b[2] && (b[2] < 40 || b[2] > 100))) { fprintf(stderr, "BAD MOTOR PACKET\n"); exit(9); }
    world.dir[b[0]] = b[1]; world.power[b[0]] = b[2];
  }
  void printf(const char *f, ...) { va_list a; va_start(a, f); vfprintf(stderr, f, a); va_end(a); }
};
extern HardwareSerial Serial, Serial2;

// ---- FreeRTOS
struct Queue { std::mutex m; std::condition_variable cv; std::deque<std::vector<uint8_t>> q; size_t len, size; };
typedef Queue *QueueHandle_t;
#define pdTRUE 1
#define portMAX_DELAY 0xffffffffu
#define pdMS_TO_TICKS(x) (x)
inline QueueHandle_t xQueueCreate(int n, int size) { auto *q = new Queue; q->len = n; q->size = size; return q; }
inline int xQueueSend(QueueHandle_t q, const void *p, uint32_t wait) {
  std::unique_lock<std::mutex> l(q->m);
  if (q->q.size() >= q->len) { if (!wait) return 0; q->cv.wait(l, [&] { return q->q.size() < q->len; }); }
  auto *b = (const uint8_t *)p; q->q.emplace_back(b, b + q->size); return 1;
}
inline int xQueueReceive(QueueHandle_t q, void *p, uint32_t) {
  std::lock_guard<std::mutex> l(q->m); if (q->q.empty()) return 0;
  memcpy(p, q->q.front().data(), q->size); q->q.pop_front(); q->cv.notify_all(); return 1;
}
inline void xQueueReset(QueueHandle_t q) { std::lock_guard<std::mutex> l(q->m); q->q.clear(); q->cv.notify_all(); }
inline void vTaskDelay(int ms) { delay(ms); }
inline void xTaskCreatePinnedToCore(void (*f)(void *), const char *, int, void *a, int, void *, int) { std::thread(f, a).detach(); }
