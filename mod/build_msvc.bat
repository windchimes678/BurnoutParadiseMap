@echo off
setlocal
echo Building 32-bit dinput8.dll with MSVC (use x86 Native Tools Command Prompt)...

cl /nologo /std:c++17 /O1 /MT /LD /EHsc ^
   /D_WIN32_WINNT=0x0501 ^
   dinput8_proxy.cpp ^
   /link /DEF:dinput8.def ws2_32.lib user32.lib /OUT:dinput8.dll

if %errorlevel% neq 0 (
    echo Build failed. Run from "x86 Native Tools Command Prompt for VS".
    exit /b 1
)

echo Built dinput8.dll successfully.
