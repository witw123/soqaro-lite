# Soqaro Lite

纯 Rust + Tauri 2 独立桌面音乐播放器，内置可独立复用的多人同步播放组件（`@soqaro/sync-room` + `crates/sync-room-server`）与局域网 mDNS 自动发现。

## 核心特性

- **零 Node.js 运行时**：双击直接打开原生桌面窗口，不再启动本地 Web/NestJS 服务。
- **开箱即用**：无需注册或登录 Soqaro 账号；本地歌单、喜欢与播放历史使用内置 SQLite 持久化。
- **多音源支持**：哔哩哔哩（免登录 WBI 检索 + 多 P 选集 + 本地流代理）、网易云音乐与 QQ 音乐（纯 Rust 加密与按需扫码登录）。
- **视觉与歌词**：支持「默认」与 Glisse「柔光玻璃」界面风格、8 套 Radix UI Colors 配色主题、逐字卡拉 OK 歌词、翻译/罗马音与桌面悬浮歌词窗口。
- **可插拔「一起听」组件**：平时零后台端口占用；在「一起听」页点击开启后才按需启动局域网 WebSocket 同步服务，并通过 mDNS（`_soqaro-sync._tcp.local.`）自动广播。手机浏览器扫码或 Android 客户端自动发现即可同步听歌。
- **双分发形态**：同时提供 Tauri NSIS 标准安装版（数据存放在 `%APPDATA%\com.soqaro.lite`）与免安装便携版（同目录含 `portable.txt` 时数据存放在 `./data`）。

## 目录结构

- `packages/sync-room`（`@soqaro/sync-room`）：可独立复用的 TypeScript/React 多人同步客户端、时钟校准、无卡顿漂移控制器与 `<SyncRoomPanel />`。
- `crates/sync-room-server`：可独立复用的 Rust 局域网同步房间服务器与 mDNS 广播/发现库。
- `apps/player`（`@soqaro/player`）：独立 Vite + React 播放器界面（同时驱动桌面端 WebView 与局域网浏览器端）。
- `apps/desktop`（`@soqaro/desktop`）：Tauri 2 + Rust 桌面宿主。
- `apps/mobile`（`@soqaro/mobile`）：Android Capacitor 客户端，内置 `NsdManager` 局域网房间自动发现与 B 站 CDN 直连播放。

## 开发与构建

```bash
pnpm install
pnpm test:all
pnpm desktop:dev
pnpm build:windows
```

执行 `pnpm build:windows` 后将在 `release/` 下同时产出：
- `Soqaro-Lite-<version>-x64-Setup.exe`（Tauri NSIS 标准安装版）
- `soqaro-lite-portable/Soqaro-Lite.exe` 与 `Soqaro-Lite-<version>-Portable-win-x64.zip`（免安装便携版）
