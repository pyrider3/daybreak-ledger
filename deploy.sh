#!/usr/bin/env bash
# 发布晨报到服务器
#   ./deploy.sh            只同步网站页面（样式、版块、登录页……），最常用
#   ./deploy.sh --server   同时安装/更新服务器上的投稿接口、Nginx 配置（第一次部署也用它）
#
# 服务器地址写在 deploy.env 里（不提交到 Git），格式见 deploy.env.example。
# 每日内容由 bot 通过 /api/section 投稿，不经过这里。
set -euo pipefail
cd "$(dirname "$0")"
[ -f deploy.env ] && . ./deploy.env
: "${HOST:?请先在 deploy.env 里设置 HOST（例如 root@1.2.3.4），参考 deploy.env.example}"
PORT="${PORT:-22}"
DOMAIN="${DOMAIN:-news.qnjyxh.xyz}"
DIR="/var/www/$DOMAIN"

if [ "${1:-}" = "--server" ]; then
  echo "→ 更新服务器端（投稿接口、Nginx、开机服务）"
  ssh -p "$PORT" "$HOST" "mkdir -p /tmp/newsbot"
  scp -q -P "$PORT" server/newsbot_api.py server/news-lock server/newsbot.service server/nginx-site.conf server/install.sh "$HOST:/tmp/newsbot/"
  ssh -p "$PORT" "$HOST" "bash /tmp/newsbot/install.sh"
  echo
fi

echo "→ 同步网站页面"
ssh -p "$PORT" "$HOST" "mkdir -p '$DIR'"
# 排除不该公开的文件；被排除的文件不会从服务器删除（保护 bot 投稿的 editions/ 和 uploads/）
rsync -rltpz --delete --chmod=D755,F644 -e "ssh -p $PORT" \
  --exclude '/editions/' --exclude '/uploads/' --exclude '/.well-known/' \
  --exclude '.git' --exclude '.gitignore' --exclude '.claude' --exclude '__pycache__' \
  --exclude 'deploy.sh' --exclude 'deploy.env*' --exclude '*.md' --exclude '/server/' \
  --exclude '/bot/guide.md' --exclude '/docs/' \
  ./ "$HOST:$DIR/"
# 投稿指南：bot 用密钥从 /api/bot/guide 读取（网站本身仍受阅读密码保护）
scp -q -P "$PORT" CONTENT_GUIDE.md "$HOST:$DIR/bot/guide.md"
ssh -p "$PORT" "$HOST" "chmod 644 '$DIR/bot/guide.md'"
echo "已发布到 https://$DOMAIN"
