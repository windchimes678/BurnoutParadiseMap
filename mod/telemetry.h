#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <cmath>
#include <cstdint>
#include <cstring>

namespace pgps {

struct TelemetrySample {
  float x = 1389.0f;
  float y = 12.0f;
  float z = -1220.0f;
  float headingDeg = 0.0f;
  float speedMps = 0.0f;
  bool inGame = false;
};

namespace detail {

constexpr uintptr_t kDefaultImageBase = 0x00400000U;
constexpr uintptr_t kDefaultGlobalGamePtrVA = 0x010F7A2CU;

// Verified against BurnoutParadise.exe (Ultimate Box v1.1.0.0, No-ASLR):
//   g_Game      = *(uint32_t*)0x010F7A2C  (0x9F8780 bytes allocated at 0x79D67B)
//   HudMgr      = g_Game + 0x00698800     (0x4A9B0 bytes; updated at 0x51E1C7..0x51E1DF)
//   PlayerMgr   = HudMgr + 0x000372A0     (0x30B0 bytes copied via 0x4EE980 / 0x4EEFF0)
//   LocalIdx    = *(int32_t*)(PlayerMgr + 0x3030)   (-1 when not in world)
//   LocalActive = *(uint8_t*)(PlayerMgr + 0x30A0)   (non-zero when local player active)
//   PlayerSlot  = PlayerMgr + localIdx * 0x0530     (up to 8 slots)
//     +0x07C0: float[4] forward unit vector (fx, fy, fz, w)
//     +0x07D0: float[4] world position (x, y, z, w) in meters
//     +0x07F0: float[4] world velocity (vx, vy, vz, w) in m/s
constexpr uint32_t kOffsetHudMgr = 0x00698800U;
constexpr uint32_t kOffsetHudPlayerMgr = 0x000372A0U;
constexpr uint32_t kOffsetPlayerMgrLocalIdx = 0x00003030U;
constexpr uint32_t kOffsetPlayerMgrLocalActive = 0x000030A0U;
constexpr uint32_t kPlayerStride = 0x00000530U;
constexpr int32_t kMaxPlayers = 8;

constexpr uint32_t kOffsetSlotForward = 0x000007C0U;
constexpr uint32_t kOffsetSlotPos = 0x000007D0U;
constexpr uint32_t kOffsetSlotVelocity = 0x000007F0U;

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

inline float NormalizeDeg(float deg) {
  if (!std::isfinite(deg)) return 0.0f;
  float r = std::fmod(deg, 360.0f);
  if (r < 0.0f) r += 360.0f;
  return r;
}

inline uintptr_t ResolveGlobalGamePtrAddress(uintptr_t exeBase) {
  if (exeBase == 0) exeBase = kDefaultImageBase;
  const uintptr_t defaultPtrAddr = exeBase + (kDefaultGlobalGamePtrVA - kDefaultImageBase);

  // If default pointer address is readable and already points to a valid heap object, use it immediately
  uint32_t currentVal = 0;
  if (SafeRead(defaultPtrAddr, currentVal) && currentVal >= 0x00010000U && currentVal < 0x7FFE0000U) {
    return defaultPtrAddr;
  }

  // Scan .text section for signature A3 <g_Game> EB 06 89 1D <g_Game> B8 00 00 78 00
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

    const uint32_t playerMgr = gGame + detail::kOffsetHudMgr + detail::kOffsetHudPlayerMgr;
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
    if (!detail::SafeRead(slot + detail::kOffsetSlotPos, pos)) {
      return out;
    }

    // Check finite and reasonable coordinates within Paradise City bounds (approx +/-20,000 m)
    if (!std::isfinite(pos[0]) || !std::isfinite(pos[1]) || !std::isfinite(pos[2]) ||
        std::fabs(pos[0]) > 20000.0f || std::fabs(pos[2]) > 20000.0f ||
        std::fabs(pos[1]) > 5000.0f || (pos[0] == 0.0f && pos[2] == 0.0f)) {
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
        // Map heading: 0 = North (-Z), 90 = East (+X), 180 = South (+Z), 270 = West (-X)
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

    return out;
  }

 private:
  uintptr_t exeBase_ = 0;
  uintptr_t globalGamePtrAddr_ = 0;
};

}  // namespace pgps
