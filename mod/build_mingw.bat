@echo off
setlocal
echo Building 32-bit dinput8.dll for Burnout Paradise v1.1.0.0...

where i686-w64-mingw32-g++ >nul 2>nul
if %errorlevel%==0 (
    set CXX=i686-w64-mingw32-g++
) else (
    set CXX=g++
)

%CXX% -m32 -std=c++17 -Os -s -shared ^
    -D_WIN32_WINNT=0x0501 ^
    -fno-exceptions -fno-rtti ^
    -static -static-libgcc -static-libstdc++ ^
    -Wl,--kill-at -Wl,--enable-stdcall-fixup ^
    dinput8_proxy.cpp dinput8.def ^
    -lws2_32 -o dinput8.dll

if %errorlevel% neq 0 (
    echo Build failed. Make sure a 32-bit MinGW-w64 g++ toolchain is in PATH.
    exit /b 1
)

echo Built dinput8.dll successfully.
