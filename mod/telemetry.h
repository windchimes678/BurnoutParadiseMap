#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <cstring>

namespace pgps {

struct RemotePlayerSample {
  bool active = false;
  int32_t slot = 0;
  float x = 0.0f;
  float y = 0.0f;
  float z = 0.0f;
  float headingDeg = 0.0f;
  float speedMps = 0.0f;
  char vehicleIdHex[17]{};
  char name[21]{};
  int32_t paintColour = -1;
  int32_t paintPalette = 0;
  bool crashing = false;
};

struct TelemetrySample {
  float x = 1389.0f;
  float y = 12.0f;
  float z = -1220.0f;
  float headingDeg = 0.0f;
  float speedMps = 0.0f;
  bool inGame = false;

  // Vehicle telemetry
  char vehicleIdHex[17]{};
  char vehicleName[64]{};
  char vehicleMfg[32]{};
  int32_t vehicleType = 0;  // 0=Car, 1=Motorbike
  int32_t boostType = 3;    // 0=Danger, 1=Aggression, 2=Stunt, 3=None, 4=Infinite
  float boostCurrent = 0.0f;
  float boostMax = 0.0f;
  float boostTime = 0.0f;
  bool boostFull = false;
  int32_t paintColour = -1;
  int32_t paintPalette = 0;
  int32_t livery = 0;
  bool crashing = false;
  bool deformed = false;
  bool touchingWall = false;
  bool inAir = false;

  // World & road
  int32_t streetId = -1;
  float timeOfDay = -1.0f;

  // Event & finish target
  bool eventActive = false;
  int32_t eventType = -1;
  bool eventOnline = false;
  float eventTimerSec = 0.0f;
  float eventScore = 0.0f;
  float eventTarget = 0.0f;
  float eventProgress = 0.0f;

  bool raceActive = false;
  char raceFinishName[64]{};
  float raceFinishX = 0.0f;
  float raceFinishY = 0.0f;
  float raceFinishZ = 0.0f;

  // Active AI / Online players (non-local slots 0..7)
  int32_t playerCount = 0;
  RemotePlayerSample players[8]{};
};

namespace detail {

constexpr uintptr_t kDefaultImageBase = 0x00400000U;
constexpr uintptr_t kDefaultGlobalGamePtrVA = 0x010F7A2CU;

// Verified against BurnoutParadise.exe (Ultimate Box v1.1.0.0, No-ASLR):
//   g_Game            = *(uint32_t*)0x010F7A2C  (0x9F8780 bytes allocated at 0x79D67B)
//   HudMgr            = g_Game + 0x00698800     (0x4A9B0 bytes)
//   PlayerMgr         = HudMgr + 0x000372A0     (0x30B0 bytes, up to 8 slots, stride 0x530)
//   RaceEventHudState = g_Game + 0x00895D50
constexpr uint32_t kOffsetHudMgr = 0x00698800U;
constexpr uint32_t kOffsetHudPlayerMgr = 0x000372A0U;
constexpr uint32_t kOffsetRaceEventHudState = 0x00895D50U;

constexpr uint32_t kOffsetHudBoostIdx = 0x000365D0U;
constexpr uint32_t kOffsetHudBoostArray = 0x000375B0U;
constexpr uint32_t kBoostEntryStride = 0x00000024U;
constexpr uint32_t kOffsetHudVehicleListMgr = 0x0003CF50U;
constexpr uint32_t kOffsetHudStreetId = 0x000424E4U;
constexpr uint32_t kOffsetHudTimeOfDayMgr = 0x000425D0U;
constexpr uint32_t kOffsetHudPlayerNamesBase = 0x000426D8U;
constexpr uint32_t kPlayerNameStride = 0x14U;

constexpr uint32_t kOffsetTodHour = 0x0001F308U;
constexpr uint32_t kOffsetTodFrac = 0x0001F30CU;

constexpr uint32_t kOffsetPlayerMgrVehicleIds = 0x000002D0U;
constexpr uint32_t kOffsetPlayerMgrPaintColours = 0x00002DB0U;
constexpr uint32_t kOffsetPlayerMgrPaintPalettes = 0x00002DD0U;
constexpr uint32_t kOffsetPlayerMgrLocalIdx = 0x00003030U;
constexpr uint32_t kOffsetPlayerMgrSlotFlags = 0x00003068U;
constexpr uint32_t kOffsetPlayerMgrLocalActive = 0x000030A0U;

constexpr uint32_t kPlayerStride = 0x00000530U;
constexpr int32_t kMaxPlayers = 8;

constexpr uint32_t kOffsetSlotForward = 0x000007C0U;
constexpr uint32_t kOffsetSlotPos = 0x000007D0U;
constexpr uint32_t kOffsetSlotVelocity = 0x000007F0U;
constexpr uint32_t kOffsetSlotWallTouch = 0x000008BCU;
constexpr uint32_t kOffsetSlotInAir = 0x000008E0U;
constexpr uint32_t kOffsetSlotCrashing = 0x00000942U;
constexpr uint32_t kOffsetSlotDeformed = 0x00000945U;

constexpr uint32_t kOffsetRaceOnlineCtrl = 0x00005C98U;
constexpr uint32_t kOffsetRaceLandmarkMgr = 0x00005CACU;
constexpr uint32_t kOffsetRaceIsOnline = 0x00006DD0U;
constexpr uint32_t kOffsetRaceEventType = 0x0000C178U;
constexpr uint32_t kOffsetRaceScore = 0x0000C2B0U;
constexpr uint32_t kOffsetRaceTarget = 0x0000C2B4U;
constexpr uint32_t kOffsetRaceTimer = 0x0000C2C4U;
constexpr uint32_t kOffsetRaceFinishLandmark = 0x0000C2C8U;
constexpr uint32_t kOffsetRaceProgress = 0x0000C330U;
constexpr uint32_t kOffsetOnlineRouteIdx = 0x0000CB90U;
constexpr uint32_t kOffsetOnlineCheckpoints = 0x0000CB94U;
constexpr uint32_t kOffsetOnlineCtrlCheckpointIdx = 0x00065060U;

inline bool IsReadableAddress(uintptr_t addr, size_t size) {
  if (addr < 0x00010000U || addr >= 0x7FFE0000U || size == 0 ||
      (addr + size) < addr || (addr + size) > 0x7FFE0000U) {
    return false;
  }

  constexpr DWORD kReadableProtect =
      PAGE_READONLY | PAGE_READWRITE | PAGE_WRITECOPY |
      PAGE_EXECUTE_READ | PAGE_EXECUTE_READWRITE | PAGE_EXECUTE_WRITECOPY;

  uintptr_t cur = addr;
  const uintptr_t end = addr + size;
  while (cur < end) {
    MEMORY_BASIC_INFORMATION mbi{};
    if (VirtualQuery(reinterpret_cast<const void*>(cur), &mbi, sizeof(mbi)) != sizeof(mbi)) {
      return false;
    }
    if (mbi.State != MEM_COMMIT) {
      return false;
    }
    if ((mbi.Protect & (PAGE_NOACCESS | PAGE_GUARD)) != 0 ||
        (mbi.Protect & kReadableProtect) == 0) {
      return false;
    }
    const uintptr_t regionEnd =
        reinterpret_cast<uintptr_t>(mbi.BaseAddress) + mbi.RegionSize;
    if (regionEnd <= cur) {
      return false;
    }
    cur = regionEnd;
  }
  return true;
}

template <typename T>
inline bool SafeRead(uintptr_t addr, T& out) {
  if (!IsReadableAddress(addr, sizeof(T))) return false;
  std::memcpy(&out, reinterpret_cast<const void*>(addr), sizeof(T));
  return true;
}

inline void SanitizeAscii(char* dst, size_t dstSize, const char* src, size_t srcLen) {
  if (dstSize == 0) return;
  size_t w = 0;
  for (size_t i = 0; i < srcLen && w + 1 < dstSize; ++i) {
    const unsigned char c = static_cast<unsigned char>(src[i]);
    if (c == 0) break;
    if (c >= 0x20U && c < 0x7FU) {
      dst[w++] = static_cast<char>(c);
    }
  }
  while (w > 0 && dst[w - 1] == ' ') {
    --w;
  }
  dst[w] = '\0';
}

inline float NormalizeDeg(float deg) {
  if (!std::isfinite(deg)) return 0.0f;
  float r = std::fmod(deg, 360.0f);
  if (r < 0.0f) r += 360.0f;
  return r;
}

inline bool IsValidWorldPos(const float pos[4]) {
  return std::isfinite(pos[0]) && std::isfinite(pos[1]) && std::isfinite(pos[2]) &&
         std::fabs(pos[0]) <= 20000.0f && std::fabs(pos[2]) <= 20000.0f &&
         std::fabs(pos[1]) <= 5000.0f && !(pos[0] == 0.0f && pos[2] == 0.0f);
}

inline void FormatVehicleIdHex(uint64_t id, char out[17]) {
  if (id == 0ULL) {
    out[0] = '\0';
    return;
  }
  std::snprintf(out, 17, "%016llX", static_cast<unsigned long long>(id));
}

inline uintptr_t ResolveGlobalGamePtrAddress(uintptr_t exeBase) {
  if (exeBase == 0) exeBase = kDefaultImageBase;
  const uintptr_t defaultPtrAddr = exeBase + (kDefaultGlobalGamePtrVA - kDefaultImageBase);

  uint32_t currentVal = 0;
  if (SafeRead(defaultPtrAddr, currentVal) && currentVal >= 0x00010000U && currentVal < 0x7FFE0000U) {
    return defaultPtrAddr;
  }

  if (IsReadableAddress(exeBase, sizeof(IMAGE_DOS_HEADER))) {
    const auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(exeBase);
    if (dos->e_magic == IMAGE_DOS_SIGNATURE) {
      const uintptr_t ntAddr = exeBase + static_cast<uintptr_t>(dos->e_lfanew);
      if (IsReadableAddress(ntAddr, sizeof(IMAGE_NT_HEADERS32))) {
        const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS32*>(ntAddr);
        if (nt->Signature == IMAGE_NT_SIGNATURE) {
          const auto* sec = IMAGE_FIRST_SECTION(nt);
          for (WORD i = 0; i < nt->FileHeader.NumberOfSections; ++i) {
            if (!IsReadableAddress(reinterpret_cast<uintptr_t>(&sec[i]), sizeof(IMAGE_SECTION_HEADER))) {
              break;
            }
            if ((sec[i].Characteristics & IMAGE_SCN_MEM_EXECUTE) != 0) {
              const uintptr_t start = exeBase + sec[i].VirtualAddress;
              const size_t size = sec[i].Misc.VirtualSize;
              const size_t scanLimit = (size > 0x800000) ? 0x800000 : size;
              const auto* bytes = reinterpret_cast<const uint8_t*>(start);
              for (size_t off = 0; off + 18 <= scanLimit; ++off) {
                if ((off & 0x0FFF) == 0 && !IsReadableAddress(start + off, 4096)) {
                  off += 4095;
                  continue;
                }
                if (bytes[off] == 0xA3 && bytes[off + 5] == 0xEB && bytes[off + 6] == 0x06 &&
                    bytes[off + 7] == 0x89 && bytes[off + 8] == 0x1D && bytes[off + 13] == 0xB8 &&
                    bytes[off + 14] == 0x00 && bytes[off + 15] == 0x00 && bytes[off + 16] == 0x78 &&
                    bytes[off + 17] == 0x00) {
                  uint32_t ptr1 = 0;
                  uint32_t ptr2 = 0;
                  std::memcpy(&ptr1, bytes + off + 1, sizeof(ptr1));
                  std::memcpy(&ptr2, bytes + off + 9, sizeof(ptr2));
                  if (ptr1 == ptr2 && IsReadableAddress(ptr1, sizeof(uint32_t))) {
                    return ptr1;
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  return defaultPtrAddr;
}

}  // namespace detail

class TelemetryReader {
 public:
  void Init() {
    exeBase_ = reinterpret_cast<uintptr_t>(GetModuleHandleA(nullptr));
    if (exeBase_ == 0) {
      exeBase_ = detail::kDefaultImageBase;
    }
    globalGamePtrAddr_ = detail::ResolveGlobalGamePtrAddress(exeBase_);
  }

  TelemetrySample Read() const {
    TelemetrySample out;
    if (globalGamePtrAddr_ == 0) return out;

    uint32_t gGame = 0;
    if (!detail::SafeRead(globalGamePtrAddr_, gGame) || gGame == 0) {
      return out;
    }

    const uint32_t hudMgr = gGame + detail::kOffsetHudMgr;
    const uint32_t playerMgr = hudMgr + detail::kOffsetHudPlayerMgr;
    int32_t localIdx = -1;
    uint8_t localActive = 0;
    if (!detail::SafeRead(playerMgr + detail::kOffsetPlayerMgrLocalIdx, localIdx) ||
        !detail::SafeRead(playerMgr + detail::kOffsetPlayerMgrLocalActive, localActive)) {
      return out;
    }

    if (localIdx < 0 || localIdx >= detail::kMaxPlayers || localActive == 0) {
      return out;
    }

    const uint32_t slot = playerMgr + static_cast<uint32_t>(localIdx) * detail::kPlayerStride;

    float pos[4]{};
    if (!detail::SafeRead(slot + detail::kOffsetSlotPos, pos) || !detail::IsValidWorldPos(pos)) {
      return out;
    }

    out.x = pos[0];
    out.y = pos[1];
    out.z = pos[2];
    out.inGame = true;

    float fwd[4]{};
    if (detail::SafeRead(slot + detail::kOffsetSlotForward, fwd) &&
        std::isfinite(fwd[0]) && std::isfinite(fwd[2])) {
      const float horizSq = fwd[0] * fwd[0] + fwd[2] * fwd[2];
      if (horizSq > 0.0001f) {
        const float rad = std::atan2(fwd[0], -fwd[2]);
        out.headingDeg = detail::NormalizeDeg(rad * 57.2957795f);
      }
    }

    float vel[4]{};
    if (detail::SafeRead(slot + detail::kOffsetSlotVelocity, vel) &&
        std::isfinite(vel[0]) && std::isfinite(vel[1]) && std::isfinite(vel[2])) {
      const float speed3d = std::sqrt(vel[0] * vel[0] + vel[1] * vel[1] + vel[2] * vel[2]);
      out.speedMps = (std::isfinite(speed3d) && speed3d >= 0.05f) ? speed3d : 0.0f;
    }

    // Local vehicle ID, paint, state flags
    uint64_t localVehicleId = 0ULL;
    if (detail::SafeRead(
            playerMgr + detail::kOffsetPlayerMgrVehicleIds + static_cast<uint32_t>(localIdx) * 8U,
            localVehicleId) &&
        localVehicleId != 0ULL) {
      detail::FormatVehicleIdHex(localVehicleId, out.vehicleIdHex);
      ResolveVehicleMetadata(hudMgr, localVehicleId, out);
    }

    int32_t paintCol = -1;
    if (detail::SafeRead(
            playerMgr + detail::kOffsetPlayerMgrPaintColours + static_cast<uint32_t>(localIdx) * 4U,
            paintCol)) {
      out.paintColour = paintCol;
    }
    int32_t paintPal = 0;
    if (detail::SafeRead(
            playerMgr + detail::kOffsetPlayerMgrPaintPalettes + static_cast<uint32_t>(localIdx) * 4U,
            paintPal)) {
      out.paintPalette = paintPal;
    }

    uint8_t crashFlag = 0;
    if (detail::SafeRead(slot + detail::kOffsetSlotCrashing, crashFlag)) {
      out.crashing = (crashFlag != 0);
    }
    uint8_t deformFlag = 0;
    if (detail::SafeRead(slot + detail::kOffsetSlotDeformed, deformFlag)) {
      out.deformed = (deformFlag != 0);
    }
    float wallVal = 0.0f;
    if (detail::SafeRead(slot + detail::kOffsetSlotWallTouch, wallVal) && std::isfinite(wallVal)) {
      out.touchingWall = (wallVal > 0.0f);
    }
    float airVal = 0.0f;
    if (detail::SafeRead(slot + detail::kOffsetSlotInAir, airVal) && std::isfinite(airVal)) {
      out.inAir = (airVal > 0.0f);
    }

    // Boost telemetry
    int32_t boostIdx = -1;
    if (detail::SafeRead(hudMgr + detail::kOffsetHudBoostIdx, boostIdx) &&
        boostIdx >= 0 && boostIdx < detail::kMaxPlayers) {
      const uint32_t bEntry =
          hudMgr + detail::kOffsetHudBoostArray + static_cast<uint32_t>(boostIdx) * detail::kBoostEntryStride;
      float f08 = 0.0f;
      float f0C = 0.0f;
      float bTime = 0.0f;
      uint8_t bTypeByte = 3;
      if (detail::SafeRead(bEntry + 0x20U, bTypeByte)) {
        const int32_t bt = static_cast<int32_t>(bTypeByte & 0x7FU);
        out.boostType = (bt >= 0 && bt <= 4) ? bt : 3;
      }
      if (detail::SafeRead(bEntry + 0x08U, f08) && std::isfinite(f08) && f08 > 0.0f) {
        out.boostCurrent = f08;
      }
      if (detail::SafeRead(bEntry + 0x0CU, f0C) && std::isfinite(f0C) && f0C > 0.0f) {
        out.boostMax = f0C;
      }
      if (detail::SafeRead(bEntry + 0x10U, bTime) && std::isfinite(bTime) && bTime >= 0.0f) {
        out.boostTime = bTime;
      }
      if (out.boostCurrent > 0.001f && out.boostMax > 0.001f &&
          std::fabs(out.boostCurrent - out.boostMax) < 0.001f) {
        out.boostFull = true;
      }
    }

    // Current street ID & Time of day
    int32_t streetId = -1;
    if (detail::SafeRead(hudMgr + detail::kOffsetHudStreetId, streetId) &&
        streetId >= 0 && streetId < 64) {
      out.streetId = streetId;
    }

    uint32_t todMgr = 0;
    if (detail::SafeRead(hudMgr + detail::kOffsetHudTimeOfDayMgr, todMgr) && todMgr != 0) {
      int32_t todHr = 0;
      float todFrac = 0.0f;
      if (detail::SafeRead(todMgr + detail::kOffsetTodHour, todHr) &&
          detail::SafeRead(todMgr + detail::kOffsetTodFrac, todFrac) &&
          std::isfinite(todFrac)) {
        const float tod = static_cast<float>(todHr) + todFrac;
        if (tod >= 0.0f && tod <= 24.5f) {
          out.timeOfDay = std::fmod(tod, 24.0f);
        }
      }
    }

    // Active Event & Race Finish Coordinates
    ReadEventTelemetry(gGame + detail::kOffsetRaceEventHudState, out);

    // Non-local player slots 0..7 (Rivals / Online Freeburn)
    ReadRemotePlayers(hudMgr, playerMgr, localIdx, out);

    return out;
  }

 private:
  static void ResolveVehicleMetadata(uint32_t hudMgr, uint64_t vehicleId, TelemetrySample& out) {
    uint32_t vlist = 0;
    if (!detail::SafeRead(hudMgr + detail::kOffsetHudVehicleListMgr, vlist) || vlist == 0) {
      return;
    }
    uint32_t tableBase = 0;
    if (!detail::SafeRead(vlist + 0x04U, tableBase) || tableBase == 0) {
      return;
    }

    for (uint32_t k = 0; k < 512U; ++k) {
      const uint32_t entry = tableBase + k * 0x108U;
      uint64_t eid = 0ULL;
      if (!detail::SafeRead(entry, eid)) {
        break;
      }
      if (eid == vehicleId) {
        char rawName[64]{};
        if (detail::SafeRead(entry + 0x30U, rawName)) {
          detail::SanitizeAscii(out.vehicleName, sizeof(out.vehicleName), rawName, sizeof(rawName));
        }
        char rawMfg[32]{};
        if (detail::SafeRead(entry + 0x70U, rawMfg)) {
          detail::SanitizeAscii(out.vehicleMfg, sizeof(out.vehicleMfg), rawMfg, sizeof(rawMfg));
        }
        uint8_t vb = 0;
        if (detail::SafeRead(entry + 0xFCU, vb)) {
          out.vehicleType = static_cast<int32_t>((vb >> 4) & 0x0FU);
        }
        uint8_t liv = 0;
        if (detail::SafeRead(entry + 0xFDU, liv)) {
          out.livery = static_cast<int32_t>(liv);
        }
        return;
      }
    }
  }

  static void ReadEventTelemetry(uint32_t raceState, TelemetrySample& out) {
    int32_t evType = -1;
    if (!detail::SafeRead(raceState + detail::kOffsetRaceEventType, evType) || evType < 0) {
      return;
    }

    out.eventActive = true;
    out.eventType = evType;

    uint8_t isOnlineByte = 0;
    if (detail::SafeRead(raceState + detail::kOffsetRaceIsOnline, isOnlineByte)) {
      out.eventOnline = (isOnlineByte != 0);
    }

    float fVal = 0.0f;
    if (detail::SafeRead(raceState + detail::kOffsetRaceTimer, fVal) && std::isfinite(fVal)) {
      out.eventTimerSec = fVal;
    }
    if (detail::SafeRead(raceState + detail::kOffsetRaceScore, fVal) && std::isfinite(fVal)) {
      out.eventScore = fVal;
    }
    if (detail::SafeRead(raceState + detail::kOffsetRaceTarget, fVal) && std::isfinite(fVal)) {
      out.eventTarget = fVal;
    }
    if (detail::SafeRead(raceState + detail::kOffsetRaceProgress, fVal) && std::isfinite(fVal)) {
      out.eventProgress = fVal;
    }

    uint16_t finishLmIdx = 0xFFFFU;
    if (!out.eventOnline) {
      detail::SafeRead(raceState + detail::kOffsetRaceFinishLandmark, finishLmIdx);
    } else {
      uint32_t onlineCtrl = 0;
      if (detail::SafeRead(raceState + detail::kOffsetRaceOnlineCtrl, onlineCtrl) && onlineCtrl != 0) {
        int32_t chkIdx = -1;
        int32_t routeIdx = -1;
        if (detail::SafeRead(onlineCtrl + detail::kOffsetOnlineCtrlCheckpointIdx, chkIdx) &&
            detail::SafeRead(raceState + detail::kOffsetOnlineRouteIdx, routeIdx) &&
            chkIdx >= 0 && chkIdx < 22 && routeIdx >= 0 && routeIdx < 32) {
          const uint32_t idx = static_cast<uint32_t>(routeIdx) * 22U + static_cast<uint32_t>(chkIdx);
          detail::SafeRead(raceState + detail::kOffsetOnlineCheckpoints + idx * 2U, finishLmIdx);
        }
      }
    }

    if (finishLmIdx == 0xFFFFU) return;

    uint32_t landmarkMgr = 0;
    if (!detail::SafeRead(raceState + detail::kOffsetRaceLandmarkMgr, landmarkMgr) || landmarkMgr == 0) {
      return;
    }
    uint32_t trigList = 0;
    if (!detail::SafeRead(landmarkMgr + 0x0420U, trigList) || trigList == 0) {
      return;
    }
    uint32_t arrPtr = 0;
    int32_t count = 0;
    if (!detail::SafeRead(trigList + 0x30U, arrPtr) ||
        !detail::SafeRead(trigList + 0x34U, count) ||
        arrPtr == 0 || count <= 0) {
      return;
    }

    const int32_t clampedCount = std::min<int32_t>(count, 512);
    for (int32_t i = 0; i < clampedCount; ++i) {
      const uint32_t entry = arrPtr + static_cast<uint32_t>(i) * 0x34U;
      uint16_t lmIdx = 0xFFFFU;
      if (!detail::SafeRead(entry + 0x28U, lmIdx)) break;
      if (lmIdx == finishLmIdx) {
        float lx = 0.0f, ly = 0.0f, lz = 0.0f;
        if (detail::SafeRead(entry + 0x00U, lx) &&
            detail::SafeRead(entry + 0x04U, ly) &&
            detail::SafeRead(entry + 0x08U, lz) &&
            std::isfinite(lx) && std::isfinite(ly) && std::isfinite(lz) &&
            std::fabs(lx) <= 20000.0f && std::fabs(lz) <= 20000.0f &&
            !(lx == 0.0f && lz == 0.0f)) {
          out.raceActive = true;
          out.raceFinishX = lx;
          out.raceFinishY = ly;
          out.raceFinishZ = lz;
        }
        return;
      }
    }
  }

  static void ReadRemotePlayers(
      uint32_t hudMgr, uint32_t playerMgr, int32_t localIdx, TelemetrySample& out) {
    int32_t written = 0;
    for (int32_t i = 0; i < detail::kMaxPlayers; ++i) {
      if (i == localIdx) continue;

      uint16_t flags = 0;
      if (!detail::SafeRead(
              playerMgr + detail::kOffsetPlayerMgrSlotFlags + static_cast<uint32_t>(i) * 2U,
              flags) ||
          (flags & 1U) == 0U) {
        continue;
      }

      const uint32_t slot = playerMgr + static_cast<uint32_t>(i) * detail::kPlayerStride;
      float pos[4]{};
      if (!detail::SafeRead(slot + detail::kOffsetSlotPos, pos) || !detail::IsValidWorldPos(pos)) {
        continue;
      }

      RemotePlayerSample& rp = out.players[written++];
      rp.active = true;
      rp.slot = i;
      rp.x = pos[0];
      rp.y = pos[1];
      rp.z = pos[2];

      float fwd[4]{};
      if (detail::SafeRead(slot + detail::kOffsetSlotForward, fwd) &&
          std::isfinite(fwd[0]) && std::isfinite(fwd[2])) {
        const float hsq = fwd[0] * fwd[0] + fwd[2] * fwd[2];
        if (hsq > 0.0001f) {
          rp.headingDeg = detail::NormalizeDeg(std::atan2(fwd[0], -fwd[2]) * 57.2957795f);
        }
      }

      float vel[4]{};
      if (detail::SafeRead(slot + detail::kOffsetSlotVelocity, vel) &&
          std::isfinite(vel[0]) && std::isfinite(vel[1]) && std::isfinite(vel[2])) {
        const float sp = std::sqrt(vel[0] * vel[0] + vel[1] * vel[1] + vel[2] * vel[2]);
        rp.speedMps = (std::isfinite(sp) && sp >= 0.05f) ? sp : 0.0f;
      }

      uint64_t vid = 0ULL;
      if (detail::SafeRead(
              playerMgr + detail::kOffsetPlayerMgrVehicleIds + static_cast<uint32_t>(i) * 8U,
              vid)) {
        detail::FormatVehicleIdHex(vid, rp.vehicleIdHex);
      }

      char rawName[20]{};
      if (detail::SafeRead(
              hudMgr + detail::kOffsetHudPlayerNamesBase +
                  static_cast<uint32_t>(i) * detail::kPlayerNameStride,
              rawName)) {
        detail::SanitizeAscii(rp.name, sizeof(rp.name), rawName, sizeof(rawName));
      }

      int32_t pCol = -1;
      if (detail::SafeRead(
              playerMgr + detail::kOffsetPlayerMgrPaintColours + static_cast<uint32_t>(i) * 4U,
              pCol)) {
        rp.paintColour = pCol;
      }
      int32_t pPal = 0;
      if (detail::SafeRead(
              playerMgr + detail::kOffsetPlayerMgrPaintPalettes + static_cast<uint32_t>(i) * 4U,
              pPal)) {
        rp.paintPalette = pPal;
      }

      uint8_t cFlag = 0;
      if (detail::SafeRead(slot + detail::kOffsetSlotCrashing, cFlag)) {
        rp.crashing = (cFlag != 0);
      }
    }
    out.playerCount = written;
  }

  uintptr_t exeBase_ = 0;
  uintptr_t globalGamePtrAddr_ = 0;
};

}  // namespace pgps
