# Soqaro Lite

跨平台多端协同听歌与音乐房应用（零 Docker 本地自用 / 局域网与虚拟局域网共用版）。

基于完整版 `soqaro` 改造，**无需云服务器、无需 Docker、无需安装 PostgreSQL、Redis 或 Coturn**：
- **本地 SQLite**：账号、房间、歌单与收藏自动存入本地 `soqaro.db`，支持一键备份下载。
- **内置内存存储**：单进程内存替代 Redis，支撑房间状态、租约与实时同步。
- **内置同源反代**：默认监听 `0.0.0.0:3000`，局域网与虚拟局域网设备打开 `http://<房主IP>:3000` 即可直接访问。
- **本机运维控制台**：仅监听 `127.0.0.1:3099`（局域网访客不可访问），提供服务启停、地址复制、端口与音源配置、数据库备份和实时日志。
- **WebRTC P2P + 多音源**：本地音频走设备间 P2P 直连传输，同时完整保留网易云 / QQ 音乐 / B 站 / 太合 / 咪咕等音源搜索、导入与音质切换。

---

## 一、房主使用方法（主机端）

### 方式 A：Windows 一键 `.exe`（目标电脑免装 Node.js / pnpm）

通过 `pnpm build:exe` 打包生成 `release/Soqaro-Lite.exe` 后：
1. 双击 `Soqaro-Lite.exe`（首次运行自动解压到 `%LOCALAPPDATA%\SoqaroLite\`，之后双击秒开；数据独立存放在 `%LOCALAPPDATA%\SoqaroLite\data\`，升级不丢数据）。
2. 程序无黑框运行并常驻右下角**系统托盘**，自动打开本机运维控制台 `http://127.0.0.1:3099`。
3. 顶部状态变为 **运行中** 后，点击「本机地址 → 打开」进入音乐房，注册账号并创建房间。
4. 在运维台「访问地址」中复制 **局域网地址**（如 `http://192.168.1.10:3000`）或虚拟局域网地址（如 `http://100.x.x.x:3000`）发给朋友。
5. 不用时右键系统托盘图标 → **退出 Soqaro Lite**（自动清理所有子进程）。

### 方式 B：源码直接运行

环境要求：Node.js `22+`、pnpm `10+`（或 `corepack enable`）。

- **Windows**：双击根目录 `启动-Soqaro.bat`
- **macOS / Linux**：终端执行 `./start-soqaro.sh`
- **命令行**：

```bash
# 安装依赖
pnpm install

# 一键启动服务与本地运维控制台（自动生成 .env 与 SQLite）
pnpm start:local -- --open

# 代码修改后重新构建并启动
pnpm start:local -- --build

# 开发模式（前后端热更新 + 运维控制台）
pnpm dev:local
```

---

## 二、听众使用方法（手机 / 电脑）

### 方式 A：浏览器免安装（全平台通用）
1. 接入同一 Wi-Fi / 路由器（跨外网时加入同一个虚拟局域网）。
2. 浏览器打开房主发来的地址（如 `http://192.168.1.10:3000`）。
3. 注册昵称账号后，在首页点击公开房间或输入房间码加入。
4. 首次进房若浏览器拦截自动播放，点击页面播放/解锁声音按钮即可同步出声。

### 方式 B：原生 Android APK（后台常驻播放 + 锁屏媒控）
1. 从本仓库 **GitHub Actions → Build Android APK → Artifacts**（或 **Releases**）下载 `Soqaro-Lite-*-android.apk` 并安装。
2. 打开 App，输入房主服务器地址（如 `192.168.1.10:3000` 或 Tailscale 地址 `100.x.x.x:3000`）点击 **连接**。
3. App 会自动记住最近连接过的服务器地址，下次打开自动探活直连，也可随时切换其他房主。

---

## 三、跨外网共用（免云服务器）

如果好友不在同一 Wi-Fi 下，推荐使用虚拟局域网工具组网（无需公网 IP、端口映射和 Coturn）：
- **Tailscale**（全平台体验佳；可在宿主机运行 `tailscale serve --bg http://127.0.0.1:3000` 获得正规 HTTPS，再在运维台开启 `HTTPS Cookie` 重启）。
- **EasyTier**（开源国产，国内跨运营商打洞与中继延迟低）。
- **ZeroTier**（老牌稳定）。

组网后，运维台会自动识别虚拟网卡 IP，复制该地址发给好友即可（浏览器与 Android APK 均支持）。

---

## 四、打包与 CI 自动构建

### 打包 Windows 一键 `.exe`

```bash
pnpm build:exe
```

构建完成后在 `release/` 生成：
- `release/Soqaro-Lite.exe`：单文件一键启动版（内嵌便携 `node.exe`、精简前后端、模板 SQLite 与托盘壳）。
- `release/soqaro-lite-win-x64/Soqaro-Lite.exe`：绿色便携目录版。

### 自动编译 Android APK（GitHub Actions）

工作流位于 `.github/workflows/build-android-apk.yml`：
- 修改 `apps/mobile/**` 并推送到 `main`、推送 `v*` 标签，或在 Actions 页面手动点击 **Run workflow** 时自动编译签名 APK。
- 默认无需额外配置即可自动签名并产出可直接安装的 `.apk`；如需固定签名密钥方便覆盖升级，可在仓库 Secrets 中配置 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。

---

## 五、常见问题

- **局域网其他设备打不开**：在房主电脑的 Windows 防火墙或 Linux UFW 中放行 TCP `3000` 端口（端口可在运维台修改）。
- **数据备份**：在运维控制台点击「备份数据库」可直接下载 `soqaro.db`；或手动备份 `apps/server/data/soqaro.db`（`.exe` 单文件版位于 `%LOCALAPPDATA%\SoqaroLite\data\soqaro.db`）。
- **房主电脑锁屏断线**：请在系统电源设置中关闭自动休眠。

## 协议

本项目基于 [MIT](LICENSE) 协议开源。
