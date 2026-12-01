ifeq ($(origin CXX),default)
CXX := i686-w64-mingw32-g++
endif

CXXFLAGS := -m32 -std=c++17 -Os -s -D_WIN32_WINNT=0x0501 -Wall -Wextra -fno-exceptions -fno-rtti
LDFLAGS  := -shared -static -static-libgcc -static-libstdc++ -Wl,--kill-at -Wl,--enable-stdcall-fixup
LIBS     := -lws2_32

all: dinput8.dll

dinput8.dll: dinput8_proxy.cpp dinput8.def config.h telemetry.h ws_protocol.h ws_server.h
	$(CXX) $(CXXFLAGS) $(LDFLAGS) dinput8_proxy.cpp dinput8.def $(LIBS) -o $@

clean:
	rm -f dinput8.dll

.PHONY: all clean
