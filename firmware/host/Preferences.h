#pragma once
#include <Arduino.h>
struct Preferences {
  std::map<std::string, std::vector<uint8_t>> m;
  bool begin(const char *) { return true; }
  String getString(const char *k, const char *d) { return m.count(k) ? String(std::string(m[k].begin(), m[k].end())) : String(d); }
  void putString(const char *k, const char *v) { m[k] = std::vector<uint8_t>(v, v + strlen(v)); }
  void putBytes(const char *k, const void *v, size_t n) { auto *b = (const uint8_t *)v; m[k] = std::vector<uint8_t>(b, b + n); }
  size_t getBytesLength(const char *k) { return m.count(k) ? m[k].size() : 0; }
  void getBytes(const char *k, void *v, size_t n) { memcpy(v, m[k].data(), n); }
  void remove(const char *k) { m.erase(k); }
};
