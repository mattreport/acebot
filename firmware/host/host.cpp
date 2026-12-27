#include "../acebot_car/acebot_car.ino"
World world; HardwareSerial Serial{0}, Serial2{2}; WiFiClass WiFi; MDNSClass MDNS;
// "target DEG MM RATE" puts something to follow in the world; the car then moves relative to it
// stdin: "ahead|left|right MM", "line L M R", "stall" (freeze the radio side), "?" prints the car's state
int main() {
  for (auto &l : world.line) l = 1000;
  setup();
  std::thread([] {   // turning right swings the target left, driving forward brings it closer
    for (;; delay(5)) {
      if (world.turnRate <= 0) continue;
      float w[4]; for (int i = 0; i < 4; i++) w[i] = world.power[i + 1] * ((world.dir[i + 1] == 1) == (i < 2) ? 1 : -1) / 80.f;
      const float spin = (w[0] + w[1] - w[2] - w[3]) / 4, fwd = (w[0] + w[1] + w[2] + w[3]) / 4;
      world.targetDeg = world.targetDeg + spin * world.turnRate * .005f;
      world.targetMm = max(30.f, world.targetMm - fwd * 450 * .005f * cosf((world.targetDeg - 90) * .01745f));
    }
  }).detach();
  std::thread([] {
    char b[128];
    while (fgets(b, sizeof b, stdin)) {
      int x, y, z;
      float d, m, r;
      if (sscanf(b, "target %f %f %f", &d, &m, &r) == 3) { world.targetDeg = d; world.targetMm = m; world.turnRate = r; }
      else if (sscanf(b, "ahead %d", &x) == 1) world.ahead = x;
      else if (sscanf(b, "left %d", &x) == 1) world.left = x;
      else if (sscanf(b, "right %d", &x) == 1) world.right = x;
      else if (sscanf(b, "line %d %d %d", &x, &y, &z) == 3) { world.line[0] = x; world.line[1] = y; world.line[2] = z; }
      else if (b[0] == '?') {
        int w[4]; for (int i = 0; i < 4; i++) w[i] = world.power[i + 1] * ((world.dir[i + 1] == 1) == (i < 2) ? 1 : -1);
        printf("{\"wheels\":[%d,%d,%d,%d],\"head\":%d,\"tone\":%d,\"ledL\":%d,\"ledR\":%d,\"shots\":%d,\"mode\":%d,\"target\":[%d,%d]}\n", w[0], w[1], w[2], w[3],
          world.headDeg(), world.tone.load(), world.duty[12].load(), world.duty[2].load(), world.shots.load(), mode, (int)world.targetDeg, (int)world.targetMm);
        fflush(stdout);
      }
    }
    _exit(0);
  }).detach();
  for (;;) loop();
}
