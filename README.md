# Paradise GPS — Vector Map & Wi-Fi Telemetry Mod

Interactive, game-accurate vector map and real-time local Wi-Fi GPS companion for **Burnout Paradise: The Ultimate Box (`BurnoutParadise.exe` v1.1.0.0)**.

The project combines two parts into a single self-hosted companion:
1. **Vector GPS Web App (`src/` & `mod/paradise_gps_web/`)** — Full-bleed HTML5 Canvas vector map of Paradise City with location search, collectibles layers, Light/Dark drive themes, North-Up / Heading-Up navigation camera, and an automatic WebSocket GPS receiver.
2. **Game Telemetry Mod (`mod/dinput8.dll`)** — Lightweight, zero-dependency 32-bit `dinput8.dll` proxy plugin that reads live local-player vehicle telemetry directly from game memory and serves both the web map (`/`), raw JSON snapshots (`/telemetry`), and a live RFC 6455 WebSocket stream (`/ws`) over your local network.

---

## Project Layout

- `src/` — React + TypeScript + Vite vector map application & telemetry hook (`src/hooks/useGpsTelemetry.ts`)
- `mod/` — 32-bit C++17 `dinput8.dll` proxy source, built-in HTTP/WebSocket server, and `paradise_gps.ini`
- `mod/paradise_gps_web/` — Pre-built static web map bundle ready to copy directly alongside `dinput8.dll`
- `.github/workflows/` — CI workflows that compile `dinput8.dll`, build the web app, and package complete release bundles (`build-mod.yml`, `release.yml`)

---

## Quick Start (Recommended)

1. Download the `dinput8-mod` artifact from GitHub Actions (or `BurnoutParadiseGPS-*.zip` from Releases, or compile locally).
2. Extract / copy **all files and folders** from the zip directly into your **Burnout Paradise: The Ultimate Box** installation directory (so they sit right next to `BurnoutParadise.exe`):
   - `dinput8.dll`
   - `paradise_gps.ini`
   - `paradise_gps_web/` *(the entire folder)*
3. Launch `BurnoutParadise.exe` normally. Allow `BurnoutParadise.exe` through Windows Firewall on your **Private** Wi-Fi network if prompted.
4. Find your PC's local Wi-Fi IPv4 address (for example `192.168.1.42` via `ipconfig` in Command Prompt).
5. On a phone, tablet, second monitor, or another device on the same Wi-Fi network, open:
   ```text
   http://<PC-LAN-IP>:8765/
   ```
   The Paradise City vector map loads directly from the game's built-in HTTP server and **automatically connects** to the live WebSocket stream (`ws://<PC-LAN-IP>:8765/ws`).

> **GitHub Pages (Interactive Map Only):** `.github/workflows/pages.yml` is included to deploy the standalone vector map (`dist/`) to GitHub Pages (enable **Settings → Pages → Source: GitHub Actions**). Because GitHub Pages is served over `https://`, browsers block insecure `ws://` LAN WebSockets from that page—use the GitHub Pages link for browsing landmarks/collectibles/streets, and use `http://<PC-LAN-IP>:8765/` on Wi-Fi for live in-game GPS.

---

## Telemetry Endpoints & Verification

You can inspect the raw telemetry feed at any time in a browser or script:

- **Live WebSocket Stream**: `ws://<PC-LAN-IP>:8765/ws`
- **Instant JSON Snapshot**: `http://<PC-LAN-IP>:8765/telemetry`

Example payload:

```json
{"x":1389.00,"y":12.00,"z":-1220.00,"headingDeg":0.0,"speedMps":0.00,"inGame":false}
```

- When you are in menus or loading screens, `inGame` is `false` and the HUD displays **In Menu · Standby**.
- As soon as you spawn and drive in Paradise City, `inGame` becomes `true` and your position, heading, speed, street name, and district update in real time.

---

## Map Controls & Features

- **Location Search**: Search landmarks, Junkyards, Auto Repair shops, Gas Stations, Paint Shops, Car Parks, streets, and districts to fly directly to any destination.
- **Map Inspector**: Tap/click anywhere on the map to view street, district, and `(X, Y, Z)` coordinates. While in Standby (disconnected from live telemetry), click **Move GPS** to preview any spot.
- **Layers & Units**: Toggle landmarks/services, traffic lanes, alleys & shortcuts, street labels, 400 Smashes & 120 Billboards, Light/Dark themes, and **MPH / KM/H** units.
- **Navigation Camera**: Switch between **North-Up** and **Heading-Up** via the toolbar or canvas compass bezel.

---

## Building from Source

### 1. Rebuild the Web Map & Sync `mod/paradise_gps_web/`

```bash
npm install
npm run dev    # Local UI development at http://localhost:3000/
npm run build  # Outputs static bundle to dist/
```

To update the bundled map hosted by the mod after editing `src/`:

```bash
npm run build
rm -rf mod/paradise_gps_web
cp -r dist mod/paradise_gps_web
```

*(On Windows PowerShell: `Remove-Item -Recurse -Force mod\paradise_gps_web; Copy-Item -Recurse dist mod\paradise_gps_web`)*

### 2. Compile `dinput8.dll` (32-bit / x86 Required)

`BurnoutParadise.exe` is a 32-bit process, so `dinput8.dll` **must** be compiled as 32-bit (x86):

- **Linux / WSL (MinGW-w64)**: `make -C mod`
- **Windows MSYS2 (MINGW32)**: run `mod/build_mingw.bat`
- **Visual Studio (MSVC)**: open **x86 Native Tools Command Prompt for VS** and run `mod/build_msvc.bat`
- **GitHub Actions**: push changes or trigger **Build Telemetry Mod & Web Bundle** in the **Actions** tab to download the ready-to-use `dinput8-mod` archive.

---

## Configuration (`mod/paradise_gps.ini`)

```ini
[network]
port=8765
hz=25
web_root=paradise_gps_web
```

- `port` — TCP port for HTTP web hosting, `/telemetry`, and `/ws` (`1024–65535`).
- `hz` — Telemetry broadcast rate in updates per second (`1–60`). Lowering to `15`–`20` reduces Wi-Fi traffic on crowded networks.
- `web_root` — Relative or absolute folder containing the built web app (`index.html`, `assets/`, etc.).

### Troubleshooting

- **Page does not load from phone/tablet**: Verify both devices are on the same Wi-Fi subnet, confirm Windows Firewall allows incoming TCP on port `8765` for `BurnoutParadise.exe` on Private networks, and test `http://127.0.0.1:8765/telemetry` on the host PC first.
- **Connected but marker stays stationary**: Drive out of the title screen/menus into Paradise City so `inGame` turns `true`. Note the verified memory offsets target **`BurnoutParadise.exe` v1.1.0.0** (The Ultimate Box).

---

## AI Usage & Attribution Note

Portions of this project were developed with AI coding assistance, including:
- Memory structure & offset analysis for `BurnoutParadise.exe` v1.1.0.0 telemetry extraction
- Vector road/traffic geometry conversion tooling and the HTML5 Canvas map renderer
- React + Tailwind companion UI components, mobile touch layout, and PWA setup
- C++17 `dinput8.dll` proxy scaffolding and lightweight WinSock HTTP/WebSocket server implementation

All game-side telemetry behavior and live in-game functionality were tested and verified directly against the target game build.
