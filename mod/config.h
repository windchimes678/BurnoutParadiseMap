#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <cstdint>
#include <string>

namespace pgps {

struct ModConfig {
  uint16_t port = 8765;
  int updateHz = 25;
  std::string webRootDir;
};

inline std::string GetModuleDirectory(HMODULE mod) {
  char path[MAX_PATH]{};
  DWORD len = GetModuleFileNameA(mod, path, MAX_PATH);
  if (len == 0 || len >= MAX_PATH) return ".";
  std::string s(path, len);
  const size_t slash = s.find_last_of("\\/");
  if (slash == std::string::npos) return ".";
  return s.substr(0, slash);
}

inline ModConfig LoadModConfig(HMODULE mod) {
  ModConfig cfg;
  const std::string baseDir = GetModuleDirectory(mod);
  const std::string iniPath = baseDir + "\\paradise_gps.ini";

  const int rawPort = GetPrivateProfileIntA("network", "port", 8765, iniPath.c_str());
  if (rawPort >= 1024 && rawPort <= 65535) {
    cfg.port = static_cast<uint16_t>(rawPort);
  }

  const int rawHz = GetPrivateProfileIntA("network", "hz", 25, iniPath.c_str());
  if (rawHz >= 1 && rawHz <= 60) {
    cfg.updateHz = rawHz;
  }

  char webBuf[MAX_PATH]{};
  GetPrivateProfileStringA(
      "network", "web_root", "paradise_gps_web", webBuf, sizeof(webBuf), iniPath.c_str());
  std::string webRel(webBuf);
  if (!webRel.empty()) {
    const bool isAbsolute =
        (webRel.size() >= 2 && webRel[1] == ':') || webRel[0] == '\\' || webRel[0] == '/';
    cfg.webRootDir = isAbsolute ? webRel : (baseDir + "\\" + webRel);
  }

  return cfg;
}

}  // namespace pgps
