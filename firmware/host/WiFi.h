#pragma once
#include <Arduino.h>
enum { WIFI_AP, WIFI_AP_STA, WL_CONNECTED = 3 };
struct IPAddress { std::string s; String toString() { return String(s); } };
struct WiFiClass {
  std::atomic<bool> up{false};
  void mode(int) {} void persistent(bool) {} void setSleep(bool) {} void softAP(const char *, const char *, int) {}
  void begin(const char *ssid, const char *pass) { up = !strcmp(ssid, "Home") && !strcmp(pass, "correct horse"); }
  void disconnect() { up = false; } int status() { return up ? 3 : 0; }
  IPAddress localIP() { return {"192.168.1.57"}; } IPAddress softAPIP() { return {"192.168.4.1"}; }
};
extern WiFiClass WiFi;
class WiFiClient {
 public:
  int fd = -1;
  explicit operator bool() const { return fd >= 0; }
  bool connected() { char c; int n = recv(fd, &c, 1, MSG_PEEK | MSG_DONTWAIT); return n > 0 || (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)); }
  int available() { int n = 0; ioctl(fd, FIONREAD, &n); return n; }
  int read(uint8_t *b, int n) { return recv(fd, b, n, 0); }
  size_t write(const uint8_t *b, size_t n) { return send(fd, b, n, MSG_NOSIGNAL); }
  void stop() { if (fd >= 0) close(fd); fd = -1; }
  void setNoDelay(bool) {}
};
class WiFiServer {
 public:
  int fd = -1;
  WiFiServer(int) {}
  void setNoDelay(bool) {}
  void begin() {
    fd = socket(AF_INET, SOCK_STREAM, 0); sockaddr_in a{}; a.sin_family = AF_INET; a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    bind(fd, (sockaddr *)&a, sizeof a); listen(fd, 1); fcntl(fd, F_SETFL, O_NONBLOCK);
    socklen_t l = sizeof a; getsockname(fd, (sockaddr *)&a, &l); printf("PORT %d\n", ntohs(a.sin_port)); fflush(stdout);
  }
  WiFiClient accept() { WiFiClient c; c.fd = ::accept(fd, nullptr, nullptr); return c; }
};
