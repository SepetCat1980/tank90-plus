#!/usr/bin/env bash
set -e

cd "$(dirname "$0")"

echo "🔨 正在编译《单眼皮猫定制版》90坦克PLUS 前端 3D 资源..."
npm run build

echo "🚀 正在后台启动 Node.js 权威房间服务器 (端口 3090)..."
npx tsx src/server/index.ts &
SRV_PID=$!
trap "kill $SRV_PID 2>/dev/null || true" EXIT

sleep 1.5

echo "🌐 正在生成临时公网 HTTPS/WSS 异地联机链接 (供 vivo X200 4G/5G 及外地好友直接点开)..."
if [ -x "./.bin/cloudflared" ]; then
  ./.bin/cloudflared tunnel --no-autoupdate --protocol http2 --url http://localhost:3090 || \
    ssh -T -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:localhost:3090 nokey@localhost.run
elif command -v cloudflared >/dev/null 2>&1; then
  cloudflared tunnel --no-autoupdate --protocol http2 --url http://localhost:3090 || \
    ssh -T -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:localhost:3090 nokey@localhost.run
else
  ssh -T -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:localhost:3090 nokey@localhost.run
fi
