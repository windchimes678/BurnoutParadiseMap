#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <objbase.h>

#include <atomic>
#include <string>

#include "config.h"
#include "telemetry.h"
#include "ws_server.h"

namespace {

std::atomic<bool> g_running{false};
HMODULE g_selfModule = nullptr;
HANDLE g_serverThread = nullptr;

volatile LONG g_dinputInitState = 0;  // 0 = uninit, 1 = loading, 2 = ready
HMODULE g_realDInput8 = nullptr;

using DirectInput8CreateFn = HRESULT(WINAPI*)(HINSTANCE, DWORD, REFIID, LPVOID*, void*);
using DllCanUnloadNowFn = HRESULT(WINAPI*)(void);
using DllGetClassObjectFn = HRESULT(WINAPI*)(REFCLSID, REFIID, LPVOID*);
using DllRegisterServerFn = HRESULT(WINAPI*)(void);
using DllUnregisterServerFn = HRESULT(WINAPI*)(void);
using GetdfDIJoystickFn = const void*(WINAPI*)(void);

DirectInput8CreateFn g_realDirectInput8Create = nullptr;
DllCanUnloadNowFn g_realDllCanUnloadNow = nullptr;
DllGetClassObjectFn g_realDllGetClassObject = nullptr;
DllRegisterServerFn g_realDllRegisterServer = nullptr;
DllUnregisterServerFn g_realDllUnregisterServer = nullptr;
GetdfDIJoystickFn g_realGetdfDIJoystick = nullptr;

void EnsureRealDInput8() {
  if (InterlockedCompareExchange(&g_dinputInitState, 0, 0) == 2) return;
  if (InterlockedCompareExchange(&g_dinputInitState, 1, 0) == 0) {
    char sysDir[MAX_PATH]{};
    UINT len = GetSystemDirectoryA(sysDir, MAX_PATH);
    if (len > 0 && len < MAX_PATH) {
      std::string path(sysDir, len);
      path += "\\dinput8.dll";

      g_realDInput8 = LoadLibraryA(path.c_str());
      if (g_realDInput8 == g_selfModule) {
        g_realDInput8 = nullptr;
      }
      if (g_realDInput8 != nullptr) {
        g_realDirectInput8Create = reinterpret_cast<DirectInput8CreateFn>(
            reinterpret_cast<uintptr_t>(GetProcAddress(g_realDInput8, "DirectInput8Create")));
        g_realDllCanUnloadNow = reinterpret_cast<DllCanUnloadNowFn>(
            reinterpret_cast<uintptr_t>(GetProcAddress(g_realDInput8, "DllCanUnloadNow")));
        g_realDllGetClassObject = reinterpret_cast<DllGetClassObjectFn>(
            reinterpret_cast<uintptr_t>(GetProcAddress(g_realDInput8, "DllGetClassObject")));
        g_realDllRegisterServer = reinterpret_cast<DllRegisterServerFn>(
            reinterpret_cast<uintptr_t>(GetProcAddress(g_realDInput8, "DllRegisterServer")));
        g_realDllUnregisterServer = reinterpret_cast<DllUnregisterServerFn>(
            reinterpret_cast<uintptr_t>(GetProcAddress(g_realDInput8, "DllUnregisterServer")));
        g_realGetdfDIJoystick = reinterpret_cast<GetdfDIJoystickFn>(
            reinterpret_cast<uintptr_t>(GetProcAddress(g_realDInput8, "GetdfDIJoystick")));
      }
    }
    InterlockedExchange(&g_dinputInitState, 2);
  } else {
    while (InterlockedCompareExchange(&g_dinputInitState, 0, 0) != 2) {
      Sleep(1);
    }
  }
}

DWORD WINAPI TelemetryThreadProc(LPVOID) {
  // Wait briefly until executable finishes early loader initialization
  Sleep(250);

  const pgps::ModConfig cfg = pgps::LoadModConfig(g_selfModule);
  pgps::TelemetryReader reader;
  reader.Init();

  pgps::TelemetryServer server;
  server.Run(cfg, reader, g_running);
  return 0;
}

}  // namespace

extern "C" {

HRESULT WINAPI DirectInput8Create(
    HINSTANCE hinst, DWORD dwVersion, REFIID riidltf, LPVOID* ppvOut, void* punkOuter) {
  EnsureRealDInput8();
  if (g_realDirectInput8Create != nullptr) {
    return g_realDirectInput8Create(hinst, dwVersion, riidltf, ppvOut, punkOuter);
  }
  return E_FAIL;
}

HRESULT WINAPI DllCanUnloadNow(void) {
  EnsureRealDInput8();
  if (g_realDllCanUnloadNow != nullptr) {
    return g_realDllCanUnloadNow();
  }
  return S_FALSE;
}

HRESULT WINAPI DllGetClassObject(REFCLSID rclsid, REFIID riid, LPVOID* ppv) {
  EnsureRealDInput8();
  if (g_realDllGetClassObject != nullptr) {
    return g_realDllGetClassObject(rclsid, riid, ppv);
  }
  return CLASS_E_CLASSNOTAVAILABLE;
}

HRESULT WINAPI DllRegisterServer(void) {
  EnsureRealDInput8();
  if (g_realDllRegisterServer != nullptr) {
    return g_realDllRegisterServer();
  }
  return E_FAIL;
}

HRESULT WINAPI DllUnregisterServer(void) {
  EnsureRealDInput8();
  if (g_realDllUnregisterServer != nullptr) {
    return g_realDllUnregisterServer();
  }
  return E_FAIL;
}

const void* WINAPI GetdfDIJoystick(void) {
  EnsureRealDInput8();
  if (g_realGetdfDIJoystick != nullptr) {
    return g_realGetdfDIJoystick();
  }
  return nullptr;
}

}  // extern "C"

BOOL WINAPI DllMain(HINSTANCE hinstDLL, DWORD fdwReason, LPVOID lpReserved) {
  if (fdwReason == DLL_PROCESS_ATTACH) {
    DisableThreadLibraryCalls(hinstDLL);
    g_selfModule = hinstDLL;
    g_running.store(true, std::memory_order_relaxed);
    g_serverThread = CreateThread(nullptr, 65536, TelemetryThreadProc, nullptr, 0, nullptr);
  } else if (fdwReason == DLL_PROCESS_DETACH) {
    g_running.store(false, std::memory_order_relaxed);
    if (lpReserved == nullptr && g_serverThread != nullptr) {
      WaitForSingleObject(g_serverThread, 500);
      CloseHandle(g_serverThread);
      g_serverThread = nullptr;
    }
    if (lpReserved == nullptr && g_realDInput8 != nullptr) {
      FreeLibrary(g_realDInput8);
      g_realDInput8 = nullptr;
    }
  }
  return TRUE;
}
