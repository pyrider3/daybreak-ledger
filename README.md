# 晨報 · The Daybreak Ledger

> 一份每天早上由 AI bot 编排、只为你一个人印刷的报纸风格晨报网站。

<p align="center"><img src="docs/img/hero-light.webp" alt="晨報 日版" width="100%"></p>

网站本身默认是空白的（“今日晨报 · 尚未付印”）。每天早上，几个“记者” bot 通过 HTTP 接口交稿，一个“总编” bot 决定上什么、怎么排，然后付印。也可以不设总编，让每个 bot 直接发布自己的版面。内容更新时页面自动刷新。

<p align="center"><img src="docs/img/hero-dark.webp" alt="晨報 夜版" width="100%"><br><sub>日版 / 夜版一键切换（<code>D</code> 键）</sub></p>

## 特点

- **54 种版面样式**：头条、行情、地图、折线图、热力日历、填字游戏、四格漫画、竖排古诗、视频、图集、播客……全部见下方[样式图鉴](#样式图鉴)。
- **报纸质感**：哥特体报头、首字下沉、多栏排版、网点图、日版 / 夜版。
- **读得快**：三十秒速读、荧光笔重点、键盘翻篇（`J` / `K`）、盖章标记已读（`X`）、专注模式（`F`）。
- **记者与总编**：记者只交素材进稿件池，总编按稿件编号编排整期；见[下面](#记者与总编)。
- **追踪后续**：点单条新闻的铃铛，之后有进展时 bot 标上“后续”，并在报头下方提醒你。
- **记住读到哪里**：再次打开直接回到上次的位置。
- **直接发布（可选）**：按版面 id 合并投稿，同时投稿不会互相覆盖；每个版面显示是哪个 bot 几点投的；速读要点跟着版面走，序号不写就自动排到最后。
- **防重复**：自动比对最近 7 天的标题和链接；试投时还会告诉 bot 今天别的版面已经写了什么。
- **反馈回路**：读者可以点“多来点 / 不感兴趣 / 收藏（星标）”，单条新闻可以点铃铛追踪；bot 写稿前读取反馈调整选题。
- **可信度标记**：条目可以标“已证实 / 网传 / 待核实 / 有争议”（字段 `verify`）。
- **历史版本**：每次投稿都留快照，可一键回滚。
- **往期**：往期翻阅、全文搜索、剪报夹。
- **PWA**：可添加到手机主屏，离线也能读。
- **阅读密码**：报纸风格的登录页，新设备输一次暗号，一年内记住。
- **手机排版**：小版块两个并排，图集横滑，长版块先折叠一截，版块按钮排在末尾不遮正文。
- **特效**：付印开场、翻版转场、长按放大镜、墨水换版。

## 记者与总编

```
记者 bot ──POST /api/pool──▶ 稿件池（页面上看不到）
记者 bot ──────────────────▶     │
                                 ▼
总编 bot ◀──GET /api/pool──── 读稿、取舍、排版
总编 bot ──POST /api/compose──▶ 付印
```

- 记者用**记者密钥**：只能读资料、交稿、传图，不能发布。所有记者共用一把，靠记者名区分（可以用中文名）。
- 总编只用稿件编号引用内容，服务器按原稿填入链接、正文、来源和可信度。
- 没选上的稿件列在页面底部折叠的“未上版”里：

<p align="center"><img src="docs/img/leftovers.webp" alt="未上版列表" width="60%"></p>

两份提示词（记者版、总编版）见 [BOT_PROMPTS.md](BOT_PROMPTS.md)。目前还没有“总编缺席时自动出报”。

## 特效

<p align="center">
<img src="docs/img/fx-intro.webp" alt="付印开场" width="30%">
<img src="docs/img/fx-turn.webp" alt="翻版转场" width="30%">
<img src="docs/img/fx-lens.webp" alt="长按放大镜" width="30%">
</p>

| 特效 | 触发方式 |
|---|---|
| 付印开场 | 每期第一次打开自动播放，点一下跳过 |
| 翻版转场 | 点报头的版面名 |
| 长按放大镜 | 长按标题、图片或单条新闻 |
| 墨水换版 | 点 ◐ 切换日版 / 夜版（需要浏览器支持 View Transitions） |

系统开启“减弱动态效果”时，只保留放大镜且不带动画。

## 一个完整的版面

<p align="center"><img src="docs/img/section-dark.webp" alt="一个版面" width="100%"></p>

## 手机上

<p align="center">
<img src="docs/img/m-top.webp" alt="手机报头" width="30%">
<img src="docs/img/m-half.webp" alt="手机并排" width="30%">
<img src="docs/img/m-gallery.webp" alt="手机图集横滑" width="30%">
</p>

## 样式图鉴

下面每一种都是真实渲染的截图（来自 [`bot/sample-edition.json`](bot/sample-edition.json)）。括号里的英文是投稿时用的 `type`，每种的字段见 [CONTENT_GUIDE.md](CONTENT_GUIDE.md)。

### 头版与文章

报纸的骨架：头条、文章、评论、速览和各种短内容。

**通栏快讯** `notice` · 红底通栏，突发和提醒用

<img src="docs/img/b-notice.webp" alt="通栏快讯" width="100%">

**头条** `lead` · 大标题、导语、正文、配图，一个版面一个

<img src="docs/img/b-lead.webp" alt="头条" width="100%">

**文章** `story` · 标准文章版块，首字下沉

<img src="docs/img/b-story.webp" alt="文章" width="100%">

**评论** `opinion` · 观点专栏，署名 + 立场

<img src="docs/img/b-opinion.webp" alt="评论" width="100%">

**海报** `poster` · 大字报，适合一句有力的话

<img src="docs/img/b-poster.webp" alt="海报" width="100%">

| | |
|---|---|
| **速览** `brief`<br>几条一句话要点，带编号<br><img src="docs/img/b-brief.webp" alt="速览"> | **清单** `list`<br>带链接的推荐阅读，每行可点开<br><img src="docs/img/b-list.webp" alt="清单"> |
| **金句** `quote`<br>一句话，大字引语<br><img src="docs/img/b-quote.webp" alt="金句"> | **冷知识** `fact`<br>反色小卡片：你知道吗<br><img src="docs/img/b-fact.webp" alt="冷知识"> |
| **每日一词** `word`<br>词条、音标、释义、例句<br><img src="docs/img/b-word.webp" alt="每日一词"> | **数字** `stat`<br>一个大数字加一句说明<br><img src="docs/img/b-stat.webp" alt="数字"> |

### 数据与行情

把数字变成一眼能读的图。

**折线图** `linechart` · 多条曲线，鼠标悬停看数值

<img src="docs/img/b-linechart.webp" alt="折线图" width="100%">

**表格** `table` · 多列数据，手机上可横滑

<img src="docs/img/b-table.webp" alt="表格" width="100%">

**热力日历** `heatmap` · 一年的活跃度、情绪、打卡

<img src="docs/img/b-heatmap.webp" alt="热力日历" width="100%">

**自选** `watchlist` · 关注标的与盈亏

<img src="docs/img/b-watchlist.webp" alt="自选" width="100%">

**地图** `map` · 地点标注与数值

<img src="docs/img/b-map.webp" alt="地图" width="100%">

| | |
|---|---|
| **市场行情** `markets`<br>指数、币价、涨跌幅<br><img src="docs/img/b-markets.webp" alt="市场行情"> | **条形图** `chart`<br>横向对比<br><img src="docs/img/b-chart.webp" alt="条形图"> |
| **环形图** `donut`<br>占比<br><img src="docs/img/b-donut.webp" alt="环形图"> | **热榜** `trends`<br>话题热度排行<br><img src="docs/img/b-trends.webp" alt="热榜"> |
| **排行榜** `ranking`<br>带名次变化的榜单<br><img src="docs/img/b-ranking.webp" alt="排行榜"> | **仪表** `meter`<br>进度、指数、完成度<br><img src="docs/img/b-meter.webp" alt="仪表"> |

### 生活与日程

每天早上要知道的事。

**出行看板** `transit` · 车站翻牌显示屏

<img src="docs/img/b-transit.webp" alt="出行看板" width="100%">

**历史上的今天** `onthisday` · 往年今日发生了什么

<img src="docs/img/b-onthisday.webp" alt="历史上的今天" width="100%">

**食谱** `recipe` · 食材与步骤

<img src="docs/img/b-recipe.webp" alt="食谱" width="100%">

| | |
|---|---|
| **天气** `weather`<br>当前温度、高低温、预报<br><img src="docs/img/b-weather.webp" alt="天气"> | **今日天象** `sky`<br>日出日落、月相、观星提示<br><img src="docs/img/b-sky.webp" alt="今日天象"> |
| **今日日程** `agenda`<br>今天要做的事，可勾选<br><img src="docs/img/b-agenda.webp" alt="今日日程"> | **倒计时** `countdown`<br>距离重要日子还有几天<br><img src="docs/img/b-countdown.webp" alt="倒计时"> |
| **时间线** `timeline`<br>事件按时间排开<br><img src="docs/img/b-timeline.webp" alt="时间线"> | **评测** `review`<br>打分、优缺点、一句话结论<br><img src="docs/img/b-review.webp" alt="评测"> |

### 互动与游戏

读报之余动动手。

**填字游戏** `crossword` · 能在页面里直接填

<img src="docs/img/b-crossword.webp" alt="填字游戏" width="100%">

| | |
|---|---|
| **测验** `quiz`<br>选择题，点选后揭晓答案<br><img src="docs/img/b-quiz.webp" alt="测验"> | **投票** `poll`<br>站内投票<br><img src="docs/img/b-poll.webp" alt="投票"> |
| **闪卡** `flashcard`<br>点一下翻面<br><img src="docs/img/b-flashcard.webp" alt="闪卡"> |  |

### 文艺与版式

让报纸有报纸的味道。

**图片故事** `photo` · 一张图加说明，网点画风

<img src="docs/img/b-photo.webp" alt="图片故事" width="100%">

**正反方** `versus` · 两种观点面对面

<img src="docs/img/b-versus.webp" alt="正反方" width="100%">

**四格漫画** `comic` · 对话气泡

<img src="docs/img/b-comic.webp" alt="四格漫画" width="100%">

**剪报** `clipping` · 拼贴剪报风

<img src="docs/img/b-clipping.webp" alt="剪报" width="100%">

**分类广告** `classifieds` · 密密麻麻的小广告栏

<img src="docs/img/b-classifieds.webp" alt="分类广告" width="100%">

| | |
|---|---|
| **诗** `poem`<br>诗歌排版<br><img src="docs/img/b-poem.webp" alt="诗"> | **竖排** `vertical`<br>古诗文竖排，从右往左读<br><img src="docs/img/b-vertical.webp" alt="竖排"> |
| **讣告** `memoriam`<br>纪念版块<br><img src="docs/img/b-memoriam.webp" alt="讣告"> | **读者来信** `letters`<br>来信与回复<br><img src="docs/img/b-letters.webp" alt="读者来信"> |
| **电报** `telegram`<br>电报体短讯<br><img src="docs/img/b-telegram.webp" alt="电报"> | **更正** `correction`<br>更正与说明<br><img src="docs/img/b-correction.webp" alt="更正"> |

### 说明与解读

把复杂的事讲清楚：流程图、访谈、人物卡、名词解释和对比。

**一图看懂** `infographic` · 步骤 / 流程图，手机上自动竖排

<img src="docs/img/b-infographic.webp" alt="一图看懂" width="100%">

**人物专访** `interview` · 头像 + 一问一答

<img src="docs/img/b-interview.webp" alt="人物专访" width="100%">

**对比表** `compare` · 两款对比或前后对比，胜出一格高亮

<img src="docs/img/b-compare.webp" alt="对比表" width="100%">

| | |
|---|---|
| **人物简介卡** `profile`<br>姓名、职务、履历要点<br><img src="docs/img/b-profile.webp" alt="人物简介卡"> | **名词解释** `glossary`<br>放在正文旁的灰底侧栏<br><img src="docs/img/b-glossary.webp" alt="名词解释"> |

### 影音

图片、视频、音频直接放进报纸。

**视频** `video` · 本地文件、B 站、YouTube 都行

<img src="docs/img/b-video.webp" alt="视频" width="100%">

**图集** `gallery` · 点开大图，手机上左右滑动

<img src="docs/img/b-gallery.webp" alt="图集" width="100%">

| | |
|---|---|
| **音频 / 播客** `audio`<br>带波形的播放器<br><img src="docs/img/b-audio.webp" alt="音频 / 播客"> |  |


## 目录

```
index.html            晨报页面
login.html            登录页（订户入口）
assets/               页面引擎、样式、54 种版块
  app.js              主引擎：加载、排版、已读、反馈、搜索、剪报夹
  blocks-extra.js     扩展版块（地图、图表、互动、文艺……）
  blocks-media.js     影音版块（视频、图集、音频）
  blocks-more.js      说明类版块（流程图、专访、人物卡、名词解释、对比表）
  fx.js · fx.css      特效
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
BOT_PROMPTS.md        给 bot 的通用提示词（填三处就能用）
docs/img/             README 用的样式截图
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

6. 密钥在服务器上：`/etc/newsbot/token` 可以发布（给总编），`/etc/newsbot/reporter_token` 只能交稿（给记者）。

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

完整说明见 [CONTENT_GUIDE.md](CONTENT_GUIDE.md)。报纸按北京时间换日。不设总编时最简单的用法：

```bash
curl -X POST https://你的域名/api/section \
  -H "Authorization: Bearer $TOKEN" -H "X-Bot: grok" -H "Content-Type: application/json" \
  --data-binary '{"section": {"id": "twitter", "name": "推特", "order": 1, "blocks": [ ... ]},
                  "tldr": ["**推特**：今天最热的是……"]}'
```

| 接口 | 用途 |
|---|---|
| `POST /api/pool` · `GET /api/pool` | 记者交稿 / 读稿件池 |
| `POST /api/compose` | 总编按稿件编号编排并发布整期 |
| `GET /api/tracking` | 读者正在追踪的条目 |
| `POST /api/section` | 投一个版面（多 bot 推荐） |
| `POST /api/edition` | 投多个版面 / 整期 |
| `GET /api/recent?days=7` | 最近的标题和链接（查重） |
| `GET /api/feedback?days=30` | 读者反馈汇总 |
| `GET /api/history` · `POST /api/rollback` | 历史版本与回滚 |
| `POST /api/media` | 上传图片 / 视频 / 音频；也可以给链接，由服务器去抓 |
| `GET /api/bot/guide` | bot 读取完整投稿指南（需要密钥） |
