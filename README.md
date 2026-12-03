# Soqaro Lite

跨平台多端协同听歌与音乐房应用（零 Docker 本地自用 / 局域网共用版）。

基于完整版 `soqaro` 改造，**无需 Docker、无需安装 PostgreSQL、Redis 或 Coturn**：
- **本地 SQLite**：数据保存在 `apps/server/data/soqaro.db`，启动自动建表，支持一键备份下载
- **内置内存存储**：替代 Redis 实现房间状态、租约与实时同步
- **内置同源反代**：默认监听 `0.0.0.0:3000`，局域网设备打开 `http://<本机局域网IP>:3000` 即可直接访问
- **本地运维控制台**：仅本机可访问（`http://127.0.0.1:3099`），提供启停重启、地址复制、音源与端口配置、数据库备份及实时日志

## 环境要求

- Node.js `22+`
- pnpm `10+`（或 `corepack enable`）

## 最简启动方式

- **Windows**：直接双击根目录的 `启动-Soqaro.bat`
- **macOS / Linux**：终端执行 `./start-soqaro.sh`

首次运行会自动安装依赖、生成 `.env` 随机密钥、构建前后端并自动打开本机运维控制台 `http://127.0.0.1:3099`。

### 命令行启动

```bash
# 安装依赖
pnpm install

# 一键启动服务与本地运维控制台
pnpm start:local

# 自动打开运维控制台浏览器页面
pnpm start:local -- --open

# 代码修改后重新构建并启动
pnpm start:local -- --build

# 开发模式（热更新 + 运维控制台）
pnpm dev:local

# 打包 Windows 单文件一键启动 .exe 与绿色便携目录（目标电脑免装 Node.js / pnpm）
pnpm build:exe
```

## 局域网共用

1. 在本地运维控制台「访问地址」中复制局域网地址（如 `http://192.168.x.x:3000`）发给同一 Wi-Fi 下的手机或电脑。
2. 若局域网设备无法访问，请在 Windows 防火墙或 Linux UFW 放行 TCP `3000` 端口（端口可在运维控制台修改）。
3. 运维控制台（`127.0.0.1:3099`）仅监听本机回环地址，局域网访客无法访问。

## 协议

本项目基于 [MIT](LICENSE) 协议开源。
