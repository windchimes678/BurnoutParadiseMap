#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>

#include <algorithm>
#include <atomic>
#include <cstdio>
#include <cstdint>
#include <fstream>
#include <string>
#include <vector>

#include "config.h"
#include "telemetry.h"
#include "ws_protocol.h"

namespace pgps {

class TelemetryServer {
 public:
  void Run(const ModConfig& cfg, const TelemetryReader& reader, const std::atomic<bool>& running) {
    WSADATA wsaData{};
    if (WSAStartup(MAKEWORD(2, 2), &wsaData) != 0) {
      return;
    }

    SOCKET listenSock = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (listenSock == INVALID_SOCKET) {
      WSACleanup();
      return;
    }

    const int yes = 1;
    setsockopt(listenSock, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&yes), sizeof(yes));
    u_long nonBlock = 1;
    ioctlsocket(listenSock, FIONBIO, &nonBlock);

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_ANY);
    addr.sin_port = htons(cfg.port);

    if (bind(listenSock, reinterpret_cast<const sockaddr*>(&addr), sizeof(addr)) == SOCKET_ERROR ||
        listen(listenSock, SOMAXCONN) == SOCKET_ERROR) {
      closesocket(listenSock);
      WSACleanup();
      return;
    }

    const DWORD sampleIntervalMs = static_cast<DWORD>(std::max(16, 1000 / std::max(1, cfg.updateHz)));
    DWORD lastSampleTick = GetTickCount();
    TelemetrySample initialSample;
    std::string latestJson = FormatTelemetryJson(initialSample);

    while (running.load(std::memory_order_relaxed)) {
      fd_set readSet;
      fd_set writeSet;
      FD_ZERO(&readSet);
      FD_ZERO(&writeSet);
      FD_SET(listenSock, &readSet);

      bool hasWsClient = false;
      for (const auto& c : clients_) {
        FD_SET(c.sock, &readSet);
        if (c.sendOffset < c.sendBuf.size()) {
          FD_SET(c.sock, &writeSet);
        }
        if (c.isWebSocket) {
          hasWsClient = true;
        }
      }

      timeval tv{};
      if (hasWsClient) {
        tv.tv_sec = 0;
        tv.tv_usec = 10000;  // 10 ms responsive cadence while streaming
      } else {
        tv.tv_sec = 0;
        tv.tv_usec = 100000;  // 100 ms idle sleep when no GPS client connected
      }

      const int ready = select(0, &readSet, &writeSet, nullptr, &tv);
      if (!running.load(std::memory_order_relaxed)) break;

      if (ready > 0) {
        if (FD_ISSET(listenSock, &readSet)) {
          AcceptNewClients(listenSock);
        }
        for (size_t i = 0; i < clients_.size();) {
          Client& c = clients_[i];
          bool keep = true;
          if (FD_ISSET(c.sock, &readSet)) {
            keep = HandleClientRead(c, cfg, reader, latestJson);
          }
          if (keep && FD_ISSET(c.sock, &writeSet)) {
            keep = FlushClientWrite(c);
          }
          if (!keep) {
            closesocket(c.sock);
            clients_.erase(clients_.begin() + static_cast<ptrdiff_t>(i));
          } else {
            ++i;
          }
        }
      }

      const DWORD now = GetTickCount();
      if (hasWsClient && static_cast<DWORD>(now - lastSampleTick) >= sampleIntervalMs) {
        lastSampleTick = now;
        const TelemetrySample sample = reader.Read();
        latestJson = FormatTelemetryJson(sample);
        const auto frame = BuildWebSocketTextFrame(latestJson);

        for (size_t i = 0; i < clients_.size();) {
          Client& c = clients_[i];
          if (c.isWebSocket) {
            if (c.sendBuf.size() - c.sendOffset > 65536) {
              closesocket(c.sock);
              clients_.erase(clients_.begin() + static_cast<ptrdiff_t>(i));
              continue;
            }
            c.sendBuf.insert(c.sendBuf.end(), frame.begin(), frame.end());
            if (!FlushClientWrite(c)) {
              closesocket(c.sock);
              clients_.erase(clients_.begin() + static_cast<ptrdiff_t>(i));
              continue;
            }
          }
          ++i;
        }
      }
    }

    for (auto& c : clients_) {
      closesocket(c.sock);
    }
    clients_.clear();
    closesocket(listenSock);
    WSACleanup();
  }

 private:
  struct Client {
    SOCKET sock = INVALID_SOCKET;
    bool isWebSocket = false;
    bool closeAfterWrite = false;
    std::string recvText;
    std::vector<uint8_t> wsRecvBuf;
    std::vector<uint8_t> sendBuf;
    size_t sendOffset = 0;
  };

  static constexpr size_t kMaxClients = 32;
  std::vector<Client> clients_;

  void AcceptNewClients(SOCKET listenSock) {
    for (;;) {
      SOCKET s = accept(listenSock, nullptr, nullptr);
      if (s == INVALID_SOCKET) break;
      if (clients_.size() >= kMaxClients) {
        closesocket(s);
        continue;
      }
      u_long nonBlock = 1;
      ioctlsocket(s, FIONBIO, &nonBlock);
      const int yes = 1;
      setsockopt(s, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<const char*>(&yes), sizeof(yes));
      Client c;
      c.sock = s;
      clients_.push_back(std::move(c));
    }
  }

  static bool FlushClientWrite(Client& c) {
    while (c.sendOffset < c.sendBuf.size()) {
      const int remaining = static_cast<int>(
          std::min<size_t>(c.sendBuf.size() - c.sendOffset, 65536));
      const int sent = send(
          c.sock,
          reinterpret_cast<const char*>(c.sendBuf.data() + c.sendOffset),
          remaining,
          0);
      if (sent > 0) {
        c.sendOffset += static_cast<size_t>(sent);
      } else if (sent == SOCKET_ERROR) {
        const int err = WSAGetLastError();
        if (err == WSAEWOULDBLOCK) {
          return true;
        }
        return false;
      } else {
        return false;
      }
    }
    c.sendBuf.clear();
    c.sendOffset = 0;
    return !c.closeAfterWrite;
  }

  static void QueueStringResponse(Client& c, const std::string& resp, bool closeWhenDone) {
    c.sendBuf.assign(resp.begin(), resp.end());
    c.sendOffset = 0;
    c.closeAfterWrite = closeWhenDone;
  }

  static std::string BuildHttpResponse(
      int code,
      const char* statusText,
      const std::string& contentType,
      const std::string& body,
      const char* cacheControl = "no-cache") {
    char header[512];
    std::snprintf(
        header,
        sizeof(header),
        "HTTP/1.1 %d %s\r\n"
        "Content-Type: %s\r\n"
        "Content-Length: %lu\r\n"
        "Access-Control-Allow-Origin: *\r\n"
        "Cache-Control: %s\r\n"
        "Connection: close\r\n\r\n",
        code,
        statusText,
        contentType.c_str(),
        static_cast<unsigned long>(body.size()),
        cacheControl);
    return std::string(header) + body;
  }

  static bool TryServeStaticFile(Client& c, const ModConfig& cfg, const std::string& urlPath) {
    if (cfg.webRootDir.empty()) return false;
    if (urlPath.find("..") != std::string::npos || urlPath.find('\\') != std::string::npos ||
        urlPath.find(':') != std::string::npos) {
      return false;
    }

    const bool isImmutableAsset = (urlPath.rfind("/assets/", 0) == 0);
    std::string rel = (urlPath == "/") ? "/index.html" : urlPath;
    for (char& ch : rel) {
      if (ch == '/') ch = '\\';
    }
    const std::string fullPath = cfg.webRootDir + rel;
    std::ifstream ifs(fullPath, std::ios::binary | std::ios::ate);
    if (!ifs.is_open()) {
      return false;
    }

    const std::streamsize sz = ifs.tellg();
    if (sz < 0 || sz > 16 * 1024 * 1024) {
      return false;
    }
    ifs.seekg(0, std::ios::beg);
    std::string body(static_cast<size_t>(sz), '\0');
    if (sz > 0 && !ifs.read(&body[0], sz)) {
      return false;
    }

    const std::string mime = GetMimeType(fullPath);
    const char* cacheCtrl = isImmutableAsset ? "public, max-age=31536000, immutable" : "no-cache";
    QueueStringResponse(c, BuildHttpResponse(200, "OK", mime, body, cacheCtrl), true);
    return true;
  }

  bool HandleClientRead(
      Client& c, const ModConfig& cfg, const TelemetryReader& reader, std::string& latestJson) {
    char buf[4096];
    for (;;) {
      const int n = recv(c.sock, buf, sizeof(buf), 0);
      if (n > 0) {
        if (c.isWebSocket) {
          c.wsRecvBuf.insert(
              c.wsRecvBuf.end(),
              reinterpret_cast<const uint8_t*>(buf),
              reinterpret_cast<const uint8_t*>(buf + n));
          if (!ProcessWebSocketInput(c)) return false;
        } else {
          if (c.recvText.size() + static_cast<size_t>(n) > 16384) return false;
          c.recvText.append(buf, static_cast<size_t>(n));
          const size_t hdrEnd = c.recvText.find("\r\n\r\n");
          if (hdrEnd != std::string::npos) {
            return HandleHttpHeaders(c, cfg, reader, latestJson);
          }
        }
      } else if (n == 0) {
        return false;
      } else {
        const int err = WSAGetLastError();
        if (err == WSAEWOULDBLOCK) break;
        return false;
      }
    }
    return true;
  }

  bool HandleHttpHeaders(
      Client& c, const ModConfig& cfg, const TelemetryReader& reader, std::string& latestJson) {
    const ParsedHttpRequest req = ParseHttpRequest(c.recvText);
    c.recvText.clear();
    if (!req.valid) {
      QueueStringResponse(c, BuildHttpResponse(400, "Bad Request", "text/plain", "Bad Request"), true);
      return FlushClientWrite(c);
    }

    if (req.method == "OPTIONS") {
      const std::string corsPreflight =
          "HTTP/1.1 204 No Content\r\n"
          "Access-Control-Allow-Origin: *\r\n"
          "Access-Control-Allow-Methods: GET, OPTIONS\r\n"
          "Access-Control-Allow-Headers: Content-Type\r\n"
          "Content-Length: 0\r\n"
          "Connection: close\r\n\r\n";
      QueueStringResponse(c, corsPreflight, true);
      return FlushClientWrite(c);
    }

    if (req.path == "/ws" && req.upgrade == "websocket" && !req.wsKey.empty()) {
      const std::string accept = ComputeWebSocketAccept(req.wsKey);
      const std::string handshake =
          "HTTP/1.1 101 Switching Protocols\r\n"
          "Upgrade: websocket\r\n"
          "Connection: Upgrade\r\n"
          "Sec-WebSocket-Accept: " +
          accept + "\r\n\r\n";
      c.isWebSocket = true;
      QueueStringResponse(c, handshake, false);

      const TelemetrySample sample = reader.Read();
      latestJson = FormatTelemetryJson(sample);
      const auto initFrame = BuildWebSocketTextFrame(latestJson);
      c.sendBuf.insert(c.sendBuf.end(), initFrame.begin(), initFrame.end());
      return FlushClientWrite(c);
    }

    if (req.path == "/telemetry" || req.path == "/api/telemetry") {
      const TelemetrySample sample = reader.Read();
      latestJson = FormatTelemetryJson(sample);
      QueueStringResponse(
          c, BuildHttpResponse(200, "OK", "application/json; charset=utf-8", latestJson), true);
      return FlushClientWrite(c);
    }

    if (TryServeStaticFile(c, cfg, req.path)) {
      return FlushClientWrite(c);
    }

    if (req.path == "/") {
      const TelemetrySample sample = reader.Read();
      latestJson = FormatTelemetryJson(sample);
      char portBuf[16];
      std::snprintf(portBuf, sizeof(portBuf), "%u", static_cast<unsigned>(cfg.port));
      std::string html =
          "<!doctype html><html><head><meta charset='utf-8'><title>Paradise GPS Telemetry</title>"
          "<style>body{font-family:sans-serif;background:#111318;color:#e8eaed;padding:24px;line-height:1.5}"
          "code{background:#1f2430;padding:2px 6px;border-radius:4px}pre{white-space:pre-wrap;word-break:break-word}</style></head><body>"
          "<h2>Paradise GPS Telemetry Mod Active</h2>"
          "<p>WebSocket endpoint: <code>ws://&lt;PC-IP&gt;:";
      html += portBuf;
      html +=
          "/ws</code></p>"
          "<p>HTTP JSON endpoint: <a href='/telemetry' style='color:#8ab4f8'><code>/telemetry</code></a></p>"
          "<pre>";
      html += latestJson;
      html +=
          "</pre>"
          "<p style='color:#9aa0a6'>Tip: Copy the built web app <code>dist/</code> folder into "
          "<code>paradise_gps_web/</code> next to the game executable to open the map directly here over HTTP.</p>"
          "</body></html>";
      QueueStringResponse(c, BuildHttpResponse(200, "OK", "text/html; charset=utf-8", html), true);
      return FlushClientWrite(c);
    }

    QueueStringResponse(c, BuildHttpResponse(404, "Not Found", "text/plain", "Not Found"), true);
    return FlushClientWrite(c);
  }

  static bool ProcessWebSocketInput(Client& c) {
    while (c.wsRecvBuf.size() >= 2) {
      const uint8_t b0 = c.wsRecvBuf[0];
      const uint8_t b1 = c.wsRecvBuf[1];
      const uint8_t opcode = b0 & 0x0FU;
      const bool masked = (b1 & 0x80U) != 0;
      uint64_t payloadLen = b1 & 0x7FU;
      size_t headerLen = 2;

      if (payloadLen == 126) {
        if (c.wsRecvBuf.size() < 4) break;
        payloadLen = (static_cast<uint64_t>(c.wsRecvBuf[2]) << 8) | c.wsRecvBuf[3];
        headerLen = 4;
      } else if (payloadLen == 127) {
        if (c.wsRecvBuf.size() < 10) break;
        payloadLen = 0;
        for (int i = 0; i < 8; ++i) {
          payloadLen = (payloadLen << 8) | c.wsRecvBuf[2 + i];
        }
        headerLen = 10;
      }

      if (payloadLen > 65536) return false;
      const size_t maskOffset = headerLen;
      if (masked) headerLen += 4;
      const size_t totalLen = headerLen + static_cast<size_t>(payloadLen);
      if (c.wsRecvBuf.size() < totalLen) break;

      std::vector<uint8_t> payload(
          c.wsRecvBuf.begin() + static_cast<ptrdiff_t>(headerLen),
          c.wsRecvBuf.begin() + static_cast<ptrdiff_t>(totalLen));
      if (masked) {
        for (size_t i = 0; i < payload.size(); ++i) {
          payload[i] ^= c.wsRecvBuf[maskOffset + (i & 3U)];
        }
      }

      c.wsRecvBuf.erase(c.wsRecvBuf.begin(), c.wsRecvBuf.begin() + static_cast<ptrdiff_t>(totalLen));

      if (opcode == 0x08U) {
        const auto closeFrame = BuildWebSocketFrame(0x08U, nullptr, 0);
        c.sendBuf.insert(c.sendBuf.end(), closeFrame.begin(), closeFrame.end());
        c.closeAfterWrite = true;
        FlushClientWrite(c);
        return false;
      }
      if (opcode == 0x09U) {
        const auto pong = BuildWebSocketFrame(0x0AU, payload.data(), payload.size());
        c.sendBuf.insert(c.sendBuf.end(), pong.begin(), pong.end());
        if (!FlushClientWrite(c)) return false;
      }
    }
    return true;
  }
};

}  // namespace pgps
