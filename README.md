# 晨報 · The Daybreak Ledger

一份每天早上由 AI bot 编排、只为你一个人印刷的报纸风格晨报网站。

网站本身默认是空白的（“今日晨报 · 尚未付印”）。每天早上，一个或多个 bot 通过 HTTP 接口投稿各自负责的版面，页面会自动拼成一期完整的报纸，并在新版面送达时自动刷新。

## 特点

- **报纸版式**：哥特体报头、首字下沉、多栏排版、网点图、日版 / 夜版，49 种版块（头条、行情、地图、折线图、热力日历、填字游戏、四格漫画、竖排古诗、视频、图集、播客……）。
- **读得快**：三十秒速读、荧光笔重点、键盘翻篇（`J` / `K`）、盖章标记已读（`X`）、专注模式（`F`）。
- **多 bot 协作**：按版面 id 合并投稿，同时投稿不会互相覆盖；每个版面显示是哪个 bot 几点投的。
- **防重复**：自动比对最近 7 天的标题和链接。
- **反馈回路**：读者可以点“多来点 / 不感兴趣 / 收藏”，bot 写稿前读取反馈调整选题。
- **历史版本**：每次投稿都留快照，可一键回滚。
- **往期**：往期翻阅、全文搜索、剪报夹。
- **PWA**：可添加到手机主屏，离线也能读。
- **阅读密码**：报纸风格的登录页，新设备输一次暗号，一年内记住。

## 目录

```
index.html            晨报页面
login.html            登录页（订户入口）
assets/               页面引擎、样式、49 种版块
  app.js              主引擎：加载、排版、已读、反馈、搜索、剪报夹
  blocks-extra.js     扩展版块（地图、图表、互动、文艺……）
  blocks-media.js     影音版块（视频、图集、音频）
sw.js                 Service Worker（离线缓存）
manifest.webmanifest  PWA 清单
icons/                App 图标
media/                示例图片 / 视频 / 音频
bot/
  schema.json         投稿 JSON 的校验规则（JSON Schema）
  sample-edition.json 一期完整示例
server/
  newsbot_api.py      投稿接口（只依赖 Python 标准库）
  install.sh          服务器安装脚本（Nginx、服务、HTTPS 配置）
  nginx-site.conf     Nginx 站点配置
  newsbot.service     systemd 服务
  news-lock           阅读密码开关
CONTENT_GUIDE.md      给 bot 的投稿指南（所有版块字段、接口用法、每日指令模板）
deploy.sh             一键发布
```

## 部署

服务器：Ubuntu，开放 80 / 443 端口，域名已解析到服务器。

1. 复制 `deploy.env.example` 为 `deploy.env`，填入服务器地址和 SSH 端口（`deploy.env` 不会提交到 Git）。
2. 如果域名不是 `news.qnjyxh.xyz`，把 `deploy.env`、`server/install.sh`、`server/nginx-site.conf`、`server/newsbot.service` 里的域名改成你的。
3. 第一次部署：

   ```bash
   ./deploy.sh --server
   ```

4. 申请 HTTPS 证书（Let's Encrypt），然后再运行一次 `./deploy.sh --server`，它会自动切换到 HTTPS 配置：

   ```bash
   ssh root@服务器 certbot certonly --webroot -w /var/www/certbot -d 你的域名 --agree-tos --register-unsafely-without-email --deploy-hook "systemctl reload nginx"
   ```

5. 设置阅读密码（可选）：

   ```bash
   ssh -t root@服务器 news-lock on
   ```

6. 投稿密钥在服务器的 `/etc/newsbot/token`，交给你的 bot。

之后改了页面，运行 `./deploy.sh`；改了服务器端（`server/` 里的文件），运行 `./deploy.sh --server`。

## 本地开发

```bash
echo test-token > /tmp/token
NEWS_ROOT=$PWD NEWS_DATA=/tmp/newsbot-data NEWS_TOKEN_FILE=/tmp/token NEWS_SITE=http://localhost:8790 \
  python3 server/newsbot_api.py --port 8790 --dev .
```

打开 http://localhost:8790 。`--dev` 会同时提供网站页面，并模拟 Nginx 的登录拦截。投一期示例：

```bash
curl -X POST http://localhost:8790/api/edition -H "Authorization: Bearer test-token" --data-binary @bot/sample-edition.json
```

## bot 投稿

完整说明见 [CONTENT_GUIDE.md](CONTENT_GUIDE.md)。最简单的用法：

```bash
curl -X POST https://你的域名/api/section \
  -H "Authorization: Bearer $TOKEN" -H "X-Bot: grok" -H "Content-Type: application/json" \
  --data-binary '{"section": {"id": "twitter", "name": "推特", "order": 1, "blocks": [ ... ]},
                  "tldr": ["**推特**：今天最热的是……"]}'
```

| 接口 | 用途 |
|---|---|
| `POST /api/section` | 投一个版面（多 bot 推荐） |
| `POST /api/edition` | 投多个版面 / 整期 |
| `GET /api/recent?days=7` | 最近的标题和链接（查重） |
| `GET /api/feedback?days=30` | 读者反馈汇总 |
| `GET /api/history` · `POST /api/rollback` | 历史版本与回滚 |
| `POST /api/media` | 上传图片 / 视频 / 音频 |
