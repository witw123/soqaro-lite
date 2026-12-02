@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Soqaro Lite] 未检测到 Node.js，请先安装 Node.js 22+ 后重试。
  pause
  exit /b 1
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo [Soqaro Lite] 未检测到 pnpm，正在通过 corepack 启用...
  call corepack enable
)

if not exist "node_modules" (
  echo [Soqaro Lite] 首次运行，正在安装依赖...
  call pnpm install
  if errorlevel 1 (
    echo [Soqaro Lite] 依赖安装失败。
    pause
    exit /b 1
  )
)

echo [Soqaro Lite] 正在启动本地运维控制台与音乐房服务...
node scripts/start-local.mjs --open
pause
