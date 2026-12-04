#!/usr/bin/env bash
# 在服务器上安装/更新晨報投稿接口。由本地运行：
#   ./deploy.sh --server
set -euo pipefail
SRC=/tmp/newsbot
SITE=/var/www/news.qnjyxh.xyz

export DEBIAN_FRONTEND=noninteractive
need=""; for b in nginx certbot rsync python3 dig; do command -v $b >/dev/null || need=1; done
[ -n "$need" ] && apt-get update -qq && apt-get install -y -qq nginx certbot python3-certbot-nginx rsync python3 dnsutils >/dev/null
id newsbot >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin newsbot
mkdir -p /opt/newsbot "$SITE/editions" "$SITE/uploads" /etc/newsbot /etc/nginx/snippets
install -m 755 "$SRC/newsbot_api.py" /opt/newsbot/newsbot_api.py
install -m 755 "$SRC/news-lock" /usr/local/bin/news-lock
install -m 644 "$SRC/newsbot.service" /etc/systemd/system/newsbot.service
install -m 644 "$SRC/nginx-site.conf" /etc/nginx/snippets/newsbot-site.conf
mkdir -p /var/www/certbot
DOMAIN=news.qnjyxh.xyz
CERT=/etc/letsencrypt/live/$DOMAIN
ACME="location ^~ /.well-known/acme-challenge/ { root /var/www/certbot; auth_request off; }"
if [ -f "$CERT/fullchain.pem" ]; then
  # 有证书：80 只做跳转和续期验证，443 提供网站
  cat > /etc/nginx/sites-available/$DOMAIN <<CONF
# 由 install.sh 生成，请改 server/nginx-site.conf
server {
    listen 80; listen [::]:80;
    server_name $DOMAIN;
    $ACME
    location / { return 301 https://\$host\$request_uri; }
}
server {
    listen 443 ssl; listen [::]:443 ssl;
    http2 on;
    server_name $DOMAIN;
    ssl_certificate $CERT/fullchain.pem;
    ssl_certificate_key $CERT/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:newsbot:10m;
    add_header Strict-Transport-Security "max-age=31536000" always;
    $ACME
    include /etc/nginx/snippets/newsbot-site.conf;
}
CONF
else
  cat > /etc/nginx/sites-available/$DOMAIN <<CONF
# 由 install.sh 生成，请改 server/nginx-site.conf（还没有证书，只开 http）
server {
    listen 80; listen [::]:80;
    server_name $DOMAIN;
    $ACME
    include /etc/nginx/snippets/newsbot-site.conf;
}
CONF
fi
ln -sf /etc/nginx/sites-available/$DOMAIN /etc/nginx/sites-enabled/$DOMAIN
chown -R newsbot:newsbot "$SITE/editions" "$SITE/uploads"
chmod 755 "$SITE/editions" "$SITE/uploads"

# 投稿密钥：只在第一次生成，之后保持不变
if [ ! -s /etc/newsbot/token ]; then
  (umask 027; python3 -c 'import secrets; print(secrets.token_urlsafe(32))' > /etc/newsbot/token)
  echo "已生成新的投稿密钥 /etc/newsbot/token"
fi
chown root:newsbot /etc/newsbot/token; chmod 640 /etc/newsbot/token

# 记者密钥：只能交稿到稿件池，不能发布
if [ ! -s /etc/newsbot/reporter_token ]; then
  (umask 027; python3 -c 'import secrets; print(secrets.token_urlsafe(32))' > /etc/newsbot/reporter_token)
  echo "已生成记者密钥 /etc/newsbot/reporter_token"
fi
chown root:newsbot /etc/newsbot/reporter_token; chmod 640 /etc/newsbot/reporter_token

systemctl daemon-reload
systemctl enable newsbot >/dev/null 2>&1
systemctl restart newsbot
nginx -t -q && systemctl reload nginx
sleep 1
systemctl is-active newsbot
curl -s http://127.0.0.1:8787/api/health
