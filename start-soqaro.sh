#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "[Soqaro Lite] 未检测到 Node.js，请先安装 Node.js 22+ 后重试。"
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "[Soqaro Lite] 未检测到 pnpm，正在通过 corepack 启用..."
  corepack enable
fi

if [ ! -d "node_modules" ]; then
  echo "[Soqaro Lite] 首次运行，正在安装依赖..."
  pnpm install
fi

exec node scripts/start-local.mjs --open
