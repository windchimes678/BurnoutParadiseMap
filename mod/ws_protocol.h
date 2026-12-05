#pragma once

#include <algorithm>
#include <array>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

#include "telemetry.h"

namespace pgps {

inline std::string ToLowerAscii(std::string s) {
  for (char& ch : s) {
    ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
  }
  return s;
}

inline std::string TrimAscii(const std::string& s) {
  size_t start = 0;
  while (start < s.size() &&
         (s[start] == ' ' || s[start] == '\t' || s[start] == '\r' || s[start] == '\n')) {
    ++start;
  }
  size_t end = s.size();
  while (end > start &&
         (s[end - 1] == ' ' || s[end - 1] == '\t' || s[end - 1] == '\r' || s[end - 1] == '\n')) {
    --end;
  }
  return s.substr(start, end - start);
}

inline uint32_t Rol32(uint32_t value, unsigned int bits) {
  return (value << bits) | (value >> (32U - bits));
}

inline std::array<uint8_t, 20> Sha1(const uint8_t* data, size_t len) {
  uint32_t h0 = 0x67452301U;
  uint32_t h1 = 0xEFCDAB89U;
  uint32_t h2 = 0x98BADCFEU;
  uint32_t h3 = 0x10325476U;
  uint32_t h4 = 0xC3D2E1F0U;

  const uint64_t bitLen = static_cast<uint64_t>(len) * 8ULL;
  std::vector<uint8_t> msg(data, data + len);
  msg.push_back(0x80);
  while ((msg.size() % 64) != 56) {
    msg.push_back(0x00);
  }
  for (int i = 7; i >= 0; --i) {
    msg.push_back(static_cast<uint8_t>((bitLen >> (i * 8)) & 0xFFU));
  }

  for (size_t offset = 0; offset < msg.size(); offset += 64) {
    uint32_t w[80]{};
    for (int i = 0; i < 16; ++i) {
      w[i] = (static_cast<uint32_t>(msg[offset + i * 4]) << 24) |
             (static_cast<uint32_t>(msg[offset + i * 4 + 1]) << 16) |
             (static_cast<uint32_t>(msg[offset + i * 4 + 2]) << 8) |
             static_cast<uint32_t>(msg[offset + i * 4 + 3]);
    }
    for (int i = 16; i < 80; ++i) {
      w[i] = Rol32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    uint32_t a = h0;
    uint32_t b = h1;
    uint32_t c = h2;
    uint32_t d = h3;
    uint32_t e = h4;

    for (int i = 0; i < 80; ++i) {
      uint32_t f = 0;
      uint32_t k = 0;
      if (i < 20) {
        f = (b & c) | ((~b) & d);
        k = 0x5A827999U;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ED9EBA1U;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8F1BBCDCU;
      } else {
        f = b ^ c ^ d;
        k = 0xCA62C1D6U;
      }
      const uint32_t temp = Rol32(a, 5) + f + e + k + w[i];
      e = d;
      d = c;
      c = Rol32(b, 30);
      b = a;
      a = temp;
    }

    h0 += a;
    h1 += b;
    h2 += c;
    h3 += d;
    h4 += e;
  }

  std::array<uint8_t, 20> digest{};
  const uint32_t hs[5] = {h0, h1, h2, h3, h4};
  for (int i = 0; i < 5; ++i) {
    digest[i * 4 + 0] = static_cast<uint8_t>((hs[i] >> 24) & 0xFFU);
    digest[i * 4 + 1] = static_cast<uint8_t>((hs[i] >> 16) & 0xFFU);
    digest[i * 4 + 2] = static_cast<uint8_t>((hs[i] >> 8) & 0xFFU);
    digest[i * 4 + 3] = static_cast<uint8_t>(hs[i] & 0xFFU);
  }
  return digest;
}

inline std::string Base64Encode(const uint8_t* data, size_t len) {
  static constexpr char kTable[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2) / 3) * 4);
  for (size_t i = 0; i < len; i += 3) {
    const uint32_t b0 = data[i];
    const uint32_t b1 = (i + 1 < len) ? data[i + 1] : 0;
    const uint32_t b2 = (i + 2 < len) ? data[i + 2] : 0;
    const uint32_t triple = (b0 << 16) | (b1 << 8) | b2;
    out.push_back(kTable[(triple >> 18) & 0x3F]);
    out.push_back(kTable[(triple >> 12) & 0x3F]);
    out.push_back((i + 1 < len) ? kTable[(triple >> 6) & 0x3F] : '=');
    out.push_back((i + 2 < len) ? kTable[triple & 0x3F] : '=');
  }
  return out;
}

inline std::string ComputeWebSocketAccept(const std::string& clientKey) {
  static constexpr char kWsMagic[] = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  const std::string combined = TrimAscii(clientKey) + kWsMagic;
  const auto digest =
      Sha1(reinterpret_cast<const uint8_t*>(combined.data()), combined.size());
  return Base64Encode(digest.data(), digest.size());
}

inline std::vector<uint8_t> BuildWebSocketFrame(uint8_t opcode, const uint8_t* payload, size_t len) {
  std::vector<uint8_t> frame;
  frame.reserve(len + 10);
  frame.push_back(static_cast<uint8_t>(0x80U | (opcode & 0x0FU)));
  if (len <= 125) {
    frame.push_back(static_cast<uint8_t>(len));
  } else if (len <= 65535) {
    frame.push_back(126);
    frame.push_back(static_cast<uint8_t>((len >> 8) & 0xFFU));
    frame.push_back(static_cast<uint8_t>(len & 0xFFU));
  } else {
    frame.push_back(127);
    const uint64_t ulen = static_cast<uint64_t>(len);
    for (int i = 7; i >= 0; --i) {
      frame.push_back(static_cast<uint8_t>((ulen >> (i * 8)) & 0xFFU));
    }
  }
  if (len > 0 && payload != nullptr) {
    frame.insert(frame.end(), payload, payload + len);
  }
  return frame;
}

inline std::vector<uint8_t> BuildWebSocketTextFrame(const std::string& text) {
  return BuildWebSocketFrame(0x01U, reinterpret_cast<const uint8_t*>(text.data()), text.size());
}

struct ParsedHttpRequest {
  bool valid = false;
  std::string method;
  std::string path;
  std::string upgrade;
  std::string wsKey;
};

inline ParsedHttpRequest ParseHttpRequest(const std::string& rawHeaders) {
  ParsedHttpRequest req;
  const size_t firstLineEnd = rawHeaders.find("\r\n");
  if (firstLineEnd == std::string::npos) return req;

  const std::string reqLine = rawHeaders.substr(0, firstLineEnd);
  const size_t sp1 = reqLine.find(' ');
  if (sp1 == std::string::npos) return req;
  const size_t sp2 = reqLine.find(' ', sp1 + 1);
  if (sp2 == std::string::npos) return req;

  req.method = reqLine.substr(0, sp1);
  std::string target = reqLine.substr(sp1 + 1, sp2 - sp1 - 1);
  const size_t qPos = target.find('?');
  if (qPos != std::string::npos) {
    target = target.substr(0, qPos);
  }
  req.path = target;
  req.valid = !req.method.empty() && !req.path.empty();

  size_t pos = firstLineEnd + 2;
  while (pos < rawHeaders.size()) {
    size_t lineEnd = rawHeaders.find("\r\n", pos);
    if (lineEnd == std::string::npos) lineEnd = rawHeaders.size();
    const std::string line = rawHeaders.substr(pos, lineEnd - pos);
    if (line.empty()) break;

    const size_t colon = line.find(':');
    if (colon != std::string::npos) {
      const std::string name = ToLowerAscii(TrimAscii(line.substr(0, colon)));
      const std::string value = TrimAscii(line.substr(colon + 1));
      if (name == "upgrade") {
        req.upgrade = ToLowerAscii(value);
      } else if (name == "sec-websocket-key") {
        req.wsKey = value;
      }
    }
    pos = lineEnd + 2;
  }
  return req;
}

inline std::string FormatFloatC(float val, int decimals) {
  if (!std::isfinite(val)) val = 0.0f;
  char fmt[16];
  char outBuf[48];
  std::snprintf(fmt, sizeof(fmt), "%%.%df", decimals);
  std::snprintf(outBuf, sizeof(outBuf), fmt, static_cast<double>(val));
  for (size_t i = 0; outBuf[i] != '\0'; ++i) {
    if (outBuf[i] == ',') outBuf[i] = '.';
  }
  return std::string(outBuf);
}

inline std::string EscapeJsonString(const char* src) {
  std::string out;
  if (!src) return out;
  for (size_t i = 0; src[i] != '\0'; ++i) {
    const unsigned char c = static_cast<unsigned char>(src[i]);
    if (c == '"' || c == '\\') {
      out.push_back('\\');
      out.push_back(static_cast<char>(c));
    } else if (c >= 0x20U) {
      out.push_back(static_cast<char>(c));
    }
  }
  return out;
}

inline void AppendJsonInt(std::string& out, const char* key, int32_t value) {
  char buf[32];
  std::snprintf(buf, sizeof(buf), "%d", static_cast<int>(value));
  out += ",\"";
  out += key;
  out += "\":";
  out += buf;
}

inline void AppendJsonFloat(std::string& out, const char* key, float value, int decimals) {
  out += ",\"";
  out += key;
  out += "\":";
  out += FormatFloatC(value, decimals);
}

inline void AppendJsonBool(std::string& out, const char* key, bool value) {
  out += ",\"";
  out += key;
  out += "\":";
  out += (value ? "true" : "false");
}

inline void AppendJsonStr(std::string& out, const char* key, const char* value) {
  out += ",\"";
  out += key;
  out += "\":\"";
  out += EscapeJsonString(value);
  out += "\"";
}

inline std::string FormatTelemetryJson(const TelemetrySample& s) {
  std::string out;
  out.reserve(768);
  out += "{\"x\":";
  out += FormatFloatC(s.x, 2);
  AppendJsonFloat(out, "y", s.y, 2);
  AppendJsonFloat(out, "z", s.z, 2);
  AppendJsonFloat(out, "headingDeg", s.headingDeg, 1);
  AppendJsonFloat(out, "speedMps", s.speedMps, 2);
  AppendJsonBool(out, "inGame", s.inGame);

  if (s.inGame) {
    if (s.vehicleIdHex[0] != '\0') AppendJsonStr(out, "vehicleId", s.vehicleIdHex);
    if (s.vehicleName[0] != '\0') AppendJsonStr(out, "vehicleName", s.vehicleName);
    if (s.vehicleMfg[0] != '\0') AppendJsonStr(out, "vehicleMfg", s.vehicleMfg);
    AppendJsonInt(out, "vehicleType", s.vehicleType);
    AppendJsonInt(out, "boostType", s.boostType);
    AppendJsonFloat(out, "boostCurrent", s.boostCurrent, 3);
    AppendJsonFloat(out, "boostMax", s.boostMax, 3);
    AppendJsonFloat(out, "boostTime", s.boostTime, 2);
    AppendJsonBool(out, "boostFull", s.boostFull);
    AppendJsonInt(out, "paintColour", s.paintColour);
    AppendJsonInt(out, "paintPalette", s.paintPalette);
    AppendJsonInt(out, "livery", s.livery);
    AppendJsonBool(out, "crashing", s.crashing);
    AppendJsonBool(out, "deformed", s.deformed);
    AppendJsonBool(out, "touchingWall", s.touchingWall);
    AppendJsonBool(out, "inAir", s.inAir);

    if (s.streetId >= 0) AppendJsonInt(out, "streetId", s.streetId);
    if (s.timeOfDay >= 0.0f) AppendJsonFloat(out, "timeOfDay", s.timeOfDay, 2);
  }

  AppendJsonBool(out, "eventActive", s.eventActive);
  if (s.eventActive) {
    AppendJsonInt(out, "eventType", s.eventType);
    AppendJsonBool(out, "eventOnline", s.eventOnline);
    AppendJsonFloat(out, "eventTimerSec", s.eventTimerSec, 2);
    AppendJsonFloat(out, "eventScore", s.eventScore, 1);
    AppendJsonFloat(out, "eventTarget", s.eventTarget, 1);
    AppendJsonFloat(out, "eventProgress", s.eventProgress, 3);
  }

  AppendJsonBool(out, "raceActive", s.raceActive);
  if (s.raceActive) {
    if (s.raceFinishName[0] != '\0') AppendJsonStr(out, "raceFinishName", s.raceFinishName);
    AppendJsonFloat(out, "raceFinishX", s.raceFinishX, 2);
    AppendJsonFloat(out, "raceFinishY", s.raceFinishY, 2);
    AppendJsonFloat(out, "raceFinishZ", s.raceFinishZ, 2);
  }

  out += ",\"players\":[";
  bool firstPlayer = true;
  for (int32_t i = 0; i < s.playerCount && i < 8; ++i) {
    const RemotePlayerSample& rp = s.players[i];
    if (!rp.active) continue;
    if (!firstPlayer) out.push_back(',');
    firstPlayer = false;
    char slotBuf[16];
    std::snprintf(slotBuf, sizeof(slotBuf), "%d", static_cast<int>(rp.slot));
    out += "{\"slot\":";
    out += slotBuf;
    AppendJsonFloat(out, "x", rp.x, 2);
    AppendJsonFloat(out, "y", rp.y, 2);
    AppendJsonFloat(out, "z", rp.z, 2);
    AppendJsonFloat(out, "headingDeg", rp.headingDeg, 1);
    AppendJsonFloat(out, "speedMps", rp.speedMps, 2);
    if (rp.vehicleIdHex[0] != '\0') AppendJsonStr(out, "vehicleId", rp.vehicleIdHex);
    if (rp.name[0] != '\0') AppendJsonStr(out, "name", rp.name);
    AppendJsonInt(out, "paintColour", rp.paintColour);
    AppendJsonInt(out, "paintPalette", rp.paintPalette);
    AppendJsonBool(out, "crashing", rp.crashing);
    out.push_back('}');
  }
  out.push_back(']');
  out.push_back('}');
  return out;
}

inline std::string GetMimeType(const std::string& path) {
  const size_t dot = path.rfind('.');
  if (dot == std::string::npos) return "application/octet-stream";
  const std::string ext = ToLowerAscii(path.substr(dot));
  if (ext == ".html" || ext == ".htm") return "text/html; charset=utf-8";
  if (ext == ".js" || ext == ".mjs") return "application/javascript; charset=utf-8";
  if (ext == ".css") return "text/css; charset=utf-8";
  if (ext == ".svg") return "image/svg+xml";
  if (ext == ".png") return "image/png";
  if (ext == ".jpg" || ext == ".jpeg") return "image/jpeg";
  if (ext == ".webp") return "image/webp";
  if (ext == ".json") return "application/json; charset=utf-8";
  if (ext == ".webmanifest") return "application/manifest+json; charset=utf-8";
  if (ext == ".woff2") return "font/woff2";
  if (ext == ".ico") return "image/x-icon";
  return "application/octet-stream";
}

}  // namespace pgps
