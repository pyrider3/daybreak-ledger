#!/usr/bin/env python3
"""
晨報 · 投稿接口（只依赖 Python 标准库）

  GET    /api/health                      健康检查（无需密钥）
  POST   /api/edition[?dry_run=1]         投稿（可含多个版面），按版面 id 合并进当天，不影响其他 bot 的版面
  POST   /api/section                     只投一个版面：{ section: {...}, tldr? }
  GET    /api/edition?date=YYYY-MM-DD     读取某天当前内容
  DELETE /api/section?date=..&id=..       撤下一个版面
  合并方式 mode：section（默认，同 id 版面整体替换）/ block（同版面内按版块 id 合并）/ replace（整天覆盖）
  投稿者：请求头 X-Bot: grok（或 JSON 里 "by": "grok"）

  GET    /api/recent?days=7               最近几天已发过的标题和链接（写稿前查重用）
  POST   /api/pool                        记者交稿到稿件池（页面上看不到）
  GET    /api/pool?date=..                读稿件池
  POST   /api/compose                     总编按稿件 id 编排并发布整期
  GET    /api/decisions?days=7            读者拍板的结果和还没定的事（只认总编密钥）
  GET    /api/tracking                    读者正在追踪的条目（写后续时把 follow 填成它的 id）
  GET    /api/feedback?days=30            读者反馈汇总：喜欢 / 不感兴趣 / 收藏，按版面、类型、标签统计
  GET    /api/history?date=..             某天的全部历史版本
  POST   /api/rollback?date=..&rev=..     回滚到某个历史版本
  投稿时会自动查重：与最近 7 天相似的标题会出现在 warnings 里；加 ?strict_dup=1 则直接拒稿

  读者端（页面调用，不用密钥）：
  POST   /api/reader/feedback             {date, block, action: like/dislike/unvote/save/unsave, title, type, section, tags}
  GET    /api/reader/state?date=..        某天各版块的反馈状态 + 剪报夹
  GET    /api/reader/search?q=..          往期搜索
  DELETE /api/edition?date=YYYY-MM-DD     撤下某一期
  GET    /api/editions                    往期列表
  POST   /api/media?name=xxx.jpg          上传图片/视频/音频（请求体为文件原始字节）

鉴权：请求头  Authorization: Bearer <密钥>
导出 JSON Schema：python3 newsbot_api.py --schema
"""
import argparse
import datetime as dt
import difflib
import fcntl
import hmac
import json
import os
import re
import secrets
import sys
import tempfile
import threading
import ipaddress
import socket
import ssl
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urljoin, urlparse
from zoneinfo import ZoneInfo

ROOT = os.environ.get("NEWS_ROOT", "/var/www/news.qnjyxh.xyz")
TOKEN_FILE = os.environ.get("NEWS_TOKEN_FILE", "/etc/newsbot/token")
REPORTER_TOKEN_FILE = os.environ.get("NEWS_REPORTER_TOKEN_FILE", "/etc/newsbot/reporter_token")  # 记者密钥：只能交稿，不能发布
DATA_DIR = os.environ.get("NEWS_DATA", "/var/lib/newsbot")  # 历史版本、读者反馈（不在网站目录里，外部看不到）
DEV_STATIC = None
PASS_FILE = os.environ.get("NEWS_PASS_FILE", "/etc/newsbot/reader_pass")      # 阅读密码（哈希），由 news-lock 写入
SESSION_KEY_FILE = os.environ.get("NEWS_SESSION_KEY", "/etc/newsbot/session_key")
COOKIE = "mr_s"
REMEMBER_DAYS = 365
# 不需要登录就能访问的路径（登录页本身、PWA 图标等）
PUBLIC_PATHS = ("/login", "/login.html", "/icons/", "/manifest.webmanifest", "/sw.js", "/.well-known/")
KEEP_HISTORY_DAYS = int(os.environ.get("NEWS_KEEP_HISTORY_DAYS", "365"))
TZ = ZoneInfo(os.environ.get("NEWS_TZ", "Asia/Shanghai"))
SITE = os.environ.get("NEWS_SITE", "https://news.qnjyxh.xyz").rstrip("/")
MAX_EDITION = 3 * 1024 * 1024
MAX_MEDIA = 50 * 1024 * 1024
MEDIA_TYPES = {
    "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/avif": ".avif",
    "video/mp4": ".mp4", "video/webm": ".webm",
    "audio/mpeg": ".mp3", "audio/mp4": ".m4a", "audio/ogg": ".ogg", "audio/wav": ".wav", "audio/x-wav": ".wav",
}
STATUSES = ("confirmed", "rumor", "unverified", "disputed")  # 已证实 / 网传 / 待核实 / 有争议
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")

S, L, O, A = "string", "array", "object", "any"
# 每种版块的必填字段（字段名 -> 类型）。前端可选字段见 CONTENT_GUIDE.md
BLOCKS = {
    # 基础
    "notice": {"text": S}, "lead": {"title": S, "body": A}, "story": {"title": S, "body": A},
    "brief": {"items": L}, "markets": {"items": L}, "weather": {"now": A, "high": A, "low": A, "cond": S},
    "quote": {"text": S}, "stat": {"value": A, "label": S}, "timeline": {"items": L}, "agenda": {"items": L},
    "table": {"columns": L, "rows": L}, "chart": {"items": L}, "opinion": {"title": S, "body": A},
    "list": {"items": L}, "word": {"term": S, "definition": S}, "countdown": {"items": L}, "photo": {},
    "trends": {"items": L}, "fact": {"title": S, "text": S}, "classifieds": {"items": L},
    # 扩展
    "comic": {"panels": L}, "versus": {"left": O, "right": O}, "memoriam": {"name": S}, "correction": {"items": L},
    "letters": {"items": L}, "map": {"points": L}, "heatmap": {"values": L}, "donut": {"items": L},
    "linechart": {"series": L}, "ranking": {"items": L}, "meter": {"items": L},
    "decide": {"title": S},
    "quiz": {"question": S, "options": L, "answer": A}, "poll": {"question": S, "options": L},
    "flashcard": {"cards": L}, "crossword": {"grid": L, "across": L, "down": L}, "sky": {"sunrise": S, "sunset": S},
    "recipe": {"title": S, "ingredients": L, "steps": L}, "review": {"items": L}, "watchlist": {"items": L},
    "transit": {"items": L}, "onthisday": {"items": L}, "poem": {"title": S, "lines": L},
    "vertical": {"title": S, "body": A}, "poster": {"text": S}, "clipping": {"items": L}, "telegram": {"text": S},
    # 影音
    "video": {}, "gallery": {"items": L}, "audio": {"src": S, "title": S},
    # 说明
    "infographic": {"steps": L}, "interview": {"qa": L}, "profile": {"name": S}, "glossary": {"items": L},
    "compare": {"left": O, "right": O, "rows": L},
}


# ---------------------------------------------------------------- 工具
def today():
    return dt.datetime.now(TZ).date().isoformat()


def is_str(v):
    return isinstance(v, (str, int, float)) and not isinstance(v, bool) and str(v).strip() != ""


def plain(s):
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", str(s or ""))
    return re.sub(r"\*\*|==", "", s).strip()


def ed_dir():
    return os.path.join(ROOT, "editions")


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def crossword_counts(grid):
    g = [list(str(r)) for r in grid]
    h, w = len(g), max((len(r) for r in g), default=0)

    def blk(r, c):
        return r < 0 or c < 0 or r >= h or c >= w or c >= len(g[r]) or g[r][c] == "#"

    across = down = 0
    for r in range(h):
        for c in range(w):
            if blk(r, c):
                continue
            if blk(r, c - 1) and not blk(r, c + 1):
                across += 1
            if blk(r - 1, c) and not blk(r + 1, c):
                down += 1
    return across, down


# ---------------------------------------------------------------- 校验
def validate(ed):
    errs, warns = [], []

    def err(path, msg):
        errs.append({"path": path, "error": msg})

    if not isinstance(ed, dict):
        err("$", "顶层必须是 JSON 对象")
        return errs, warns

    d = ed.get("date")
    if d is None:
        ed["date"] = today()
        warns.append(f"未提供 date，已按今天 {ed['date']} 处理")
    elif not (isinstance(d, str) and DATE_RE.match(d)):
        err("date", "日期格式必须是 YYYY-MM-DD")
    else:
        try:
            dt.date.fromisoformat(d)
        except ValueError:
            err("date", "不是有效日期")

    for key in ("tldr", "ticker"):
        if key in ed and not isinstance(ed[key], list):
            err(key, "必须是数组")
    if isinstance(ed.get("tldr"), list) and not all(is_str(x) for x in ed["tldr"]):
        err("tldr", "每一项必须是字符串")
    if "paper" in ed and not isinstance(ed["paper"], dict):
        err("paper", "必须是对象：{ name, en, motto, city }")

    secs = ed.get("sections")
    if not isinstance(secs, list) or not secs:
        err("sections", "必须是非空数组")
        return errs, warns

    sec_ids, n_blocks = set(), 0
    for i, s in enumerate(secs):
        p = f"sections[{i}]"
        if not isinstance(s, dict):
            err(p, "必须是对象")
            continue
        if not is_str(s.get("name")):
            err(p + ".name", "版面名称必填，如“头版”")
        sid = s.get("id")
        if not sid:
            err(p + ".id", "版面 id 必填（多个 bot 靠它区分版面），如 \"twitter\"、\"github\"")
        elif not ID_RE.match(str(sid)):
            err(p + ".id", "只能用字母、数字、- 和 _")
        elif sid in sec_ids:
            err(p + ".id", f"重复的版面 id：{sid}")
        sec_ids.add(sid)
        s["id"] = sid
        blocks = s.get("blocks")
        if not isinstance(blocks, list) or not blocks:
            err(p + ".blocks", "必须是非空数组")
            continue
        for j, b in enumerate(blocks):
            n_blocks += 1
            validate_block(b, f"{p}.blocks[{j}]", err, warns)
    if n_blocks > 120:
        warns.append(f"本期共 {n_blocks} 个版块，可能过长")
    return errs, warns


def validate_block(b, p, err, warns):
    if not isinstance(b, dict):
        err(p, "版块必须是对象")
        return
    t = b.get("type")
    if t not in BLOCKS:
        err(p + ".type", f"未知类型 {t!r}。可用：{', '.join(BLOCKS)}")
        return
    for field, kind in BLOCKS[t].items():
        v = b.get(field)
        if v is None:
            err(f"{p}.{field}", f"{t} 版块缺少必填字段 {field}")
        elif kind == S and not is_str(v):
            err(f"{p}.{field}", "必须是非空字符串")
        elif kind == L and (not isinstance(v, list) or not v):
            err(f"{p}.{field}", "必须是非空数组")
        elif kind == O and not isinstance(v, dict):
            err(f"{p}.{field}", "必须是对象")
    if "span" in b and not (isinstance(b["span"], int) and 1 <= b["span"] <= 12):
        err(p + ".span", "必须是 1–12 的整数")
    if t not in ("table", "compare") and "rows" in b and not (isinstance(b["rows"], int) and 1 <= b["rows"] <= 4):
        err(p + ".rows", "必须是 1–4 的整数")
    if "id" in b and not ID_RE.match(str(b["id"])):
        err(p + ".id", "只能用字母、数字、- 和 _")
    if "verify" in b and b["verify"] not in STATUSES:
        err(p + ".verify", "只能是 " + " / ".join(STATUSES))
    if "follow" in b and not ID_RE.match(str(b["follow"])):
        err(p + ".follow", "填你要跟进的条目 id（见 /api/tracking）")
    if isinstance(b.get("items"), list):
        for k, it in enumerate(b["items"]):
            if isinstance(it, dict):
                if "verify" in it and it["verify"] not in STATUSES:
                    err(f"{p}.items[{k}].verify", "只能是 " + " / ".join(STATUSES))
                if "follow" in it and not ID_RE.match(str(it["follow"])):
                    err(f"{p}.items[{k}].follow", "填你要跟进的条目 id（见 /api/tracking）")
                if "id" in it and not ID_RE.match(str(it["id"])):
                    err(f"{p}.items[{k}].id", "只能用字母、数字、- 和 _")
    # 类型专属检查
    if t == "decide":
        mode = b.get("mode", "single")
        if mode not in DECIDE_MODES:
            err(p + ".mode", "只能是 " + " / ".join(DECIDE_MODES))
        for key, need in (("options", mode in ("single", "multi")), ("items", mode in DECIDE_PER_ITEM or mode == "rank"), ("fields", mode == "form")):
            v = b.get(key)
            if need and (not isinstance(v, list) or not v):
                err(f"{p}.{key}", f"mode={mode} 时必须是非空数组")
        labels = [o.get("label") if isinstance(o, dict) else o for o in b.get("options") or []]
        if not all(is_str(x) and len(x) <= 80 for x in labels):
            err(p + ".options", "每个选项是字符串，或带 label 的对象（label 不超过 80 字）")
        if mode in DECIDE_PER_ITEM + ("rank",) and not all(isinstance(x, dict) and is_str(x.get("title") or x.get("text")) for x in b.get("items") or []):
            err(p + ".items", "每一项要有 title")
        if mode == "form" and not all(isinstance(x, dict) and is_str(x.get("label")) and x.get("type", "text") in ("text", "number", "date", "time", "select", "toggle")
                                      and (x.get("type") != "select" or isinstance(x.get("options"), list)) for x in b.get("fields") or []):
            err(p + ".fields", "每个字段要有 label；type 只能是 text / number / date / time / select / toggle（select 要有 options）")
        if mode in ("slider", "number"):
            for k in ("min", "max", "step", "value"):
                if k in b and (isinstance(b[k], bool) or not isinstance(b[k], (int, float))):
                    err(f"{p}.{k}", "必须是数字")
        if mode in DECIDE_PER_ITEM:
            ids = [str(x.get("id")) for x in b.get("items") or [] if isinstance(x, dict) and x.get("id")]
            if len(ids) != len(b.get("items") or []) or len(set(ids)) != len(ids):
                err(p + ".items", f"mode={mode} 时每一项要有不重复的 id")
        if not b.get("id"):
            warns.append(f"{p}: 决断版块建议写固定的 id，方便按 id 读回答")
    if t == "video" and not any(b.get(k) for k in ("src", "bilibili", "youtube", "embed")):
        err(p, "video 需要 src / bilibili / youtube / embed 其中之一")
    if t == "video" and b.get("embed") and not str(b["embed"]).startswith("https://"):
        err(p + ".embed", "embed 必须是 https:// 开头的地址")
    if t == "quiz" and isinstance(b.get("options"), list):
        a = b.get("answer")
        if not (isinstance(a, int) and 0 <= a < len(b["options"])):
            err(p + ".answer", f"必须是 0–{len(b['options']) - 1} 的整数（从 0 开始）")
    if t == "crossword" and isinstance(b.get("grid"), list):
        a, d = crossword_counts(b["grid"])
        if isinstance(b.get("across"), list) and len(b["across"]) != a:
            err(p + ".across", f"格子里有 {a} 个横向词，提示却有 {len(b['across'])} 条")
        if isinstance(b.get("down"), list) and len(b["down"]) != d:
            err(p + ".down", f"格子里有 {d} 个纵向词，提示却有 {len(b['down'])} 条")
    if t == "lead" and not b.get("image"):
        warns.append(f"{p}: 头条没有配图，将显示自动生成的网点画")


# ---------------------------------------------------------------- 存储
def list_dates():
    try:
        names = os.listdir(ed_dir())
    except FileNotFoundError:
        return []
    return sorted((n[:-5] for n in names if DATE_RE.match(n[:-5]) and n.endswith(".json")), reverse=True)


def headline(ed):
    for s in ed.get("sections", []):
        for b in s.get("blocks", []):
            if b.get("type") in ("lead", "story", "poster") and (b.get("title") or b.get("text")):
                return plain(b.get("title") or b.get("text"))[:60]
    t = ed.get("tldr") or []
    return plain(t[0])[:60] if t else ""


def rebuild_index():
    idx = []
    for d in list_dates():
        try:
            with open(os.path.join(ed_dir(), d + ".json"), encoding="utf-8") as f:
                ed = json.load(f)
            idx.append({"date": d, "issue": ed.get("issue"), "title": headline(ed)})
        except Exception:  # noqa: BLE001 — 坏文件跳过
            continue
    write_json(os.path.join(ed_dir(), "index.json"), idx)
    latest = os.path.join(ed_dir(), "latest.json")
    if idx:
        with open(os.path.join(ed_dir(), idx[0]["date"] + ".json"), encoding="utf-8") as f:
            write_json(latest, json.load(f))
    elif os.path.exists(latest):
        os.remove(latest)
    return idx


def save_edition(ed):
    if not ed.get("issue"):
        prev = [e.get("issue") for e in rebuild_index() if e["date"] != ed["date"] and isinstance(e.get("issue"), int)]
        ed["issue"] = (max(prev) + 1) if prev else 1
    ed.setdefault("updated", dt.datetime.now(TZ).strftime("%H:%M"))
    ed["_published_at"] = dt.datetime.now(TZ).isoformat(timespec="seconds")
    write_json(os.path.join(ed_dir(), ed["date"] + ".json"), ed)
    return rebuild_index()


# ---------------------------------------------------------------- 阅读密码 / 登录
import base64
import hashlib
import time
from http.cookies import SimpleCookie


def _read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""


def hash_password(pw, iters=310000):
    salt = secrets.token_bytes(16)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, iters)
    return f"pbkdf2_sha256${iters}${base64.b64encode(salt).decode()}${base64.b64encode(h).decode()}"


def check_password(pw, stored):
    try:
        algo, iters, salt, h = stored.split("$")
        got = hashlib.pbkdf2_hmac("sha256", pw.encode(), base64.b64decode(salt), int(iters))
        return algo == "pbkdf2_sha256" and hmac.compare_digest(got, base64.b64decode(h))
    except Exception:  # noqa: BLE001
        return False


def lock_on():
    return bool(_read(PASS_FILE))


def _sign(payload):
    # 改密码或运行 news-lock logout-all 都会让旧 cookie 全部失效
    key = (_read(SESSION_KEY_FILE) + "|" + _read(PASS_FILE)).encode()
    return hmac.new(key, payload.encode(), hashlib.sha256).hexdigest()[:40]


def make_session(days):
    exp = int(time.time()) + days * 86400
    payload = f"{exp}.{secrets.token_hex(6)}"
    return f"v1.{payload}.{_sign(payload)}"


def session_ok(cookie_header):
    if not lock_on():
        return True
    try:
        c = SimpleCookie(cookie_header or "")
        v = c[COOKIE].value if COOKIE in c else ""
        _, exp, nonce, sig = v.split(".")
        return int(exp) > time.time() and hmac.compare_digest(sig, _sign(f"{exp}.{nonce}"))
    except Exception:  # noqa: BLE001
        return False


_fails = {}  # ip -> [时间戳…]，防止暴力猜密码


def too_many_fails(ip):
    now = time.time()
    lst = [t for t in _fails.get(ip, []) if now - t < 900]
    _fails[ip] = lst
    return len(lst) >= 8


# ---------------------------------------------------------------- 历史版本
def hist_dir(date):
    return os.path.join(DATA_DIR, "history", date)


def snapshot(ed, by, action):
    """每次发布 / 撤下 / 回滚都留一份完整快照"""
    now = dt.datetime.now(TZ)
    rev = now.strftime("%H%M%S") + f"{now.microsecond // 1000:03d}-" + secrets.token_hex(2)  # 时间到毫秒，保证顺序
    write_json(os.path.join(hist_dir(ed["date"]), f"{rev}.json"), {"_rev": rev, "_at": now.isoformat(timespec="seconds"), "_by": by, "_action": action, "edition": ed})
    prune_history()
    return rev


def list_history(date):
    try:
        names = sorted((n for n in os.listdir(hist_dir(date)) if n.endswith(".json")), reverse=True)
    except FileNotFoundError:
        return []
    out = []
    for n in names:
        try:
            with open(os.path.join(hist_dir(date), n), encoding="utf-8") as f:
                h = json.load(f)
            e = h.get("edition") or {}
            out.append({"rev": h["_rev"], "at": h["_at"], "by": h.get("_by"), "action": h.get("_action"),
                        "sections": [x.get("id") for x in e.get("sections", [])],
                        "blocks": sum(len(x.get("blocks", [])) for x in e.get("sections", []))})
        except Exception:  # noqa: BLE001
            continue
    return out


_last_prune = [0.0]


def prune_history():
    import time
    if time.time() - _last_prune[0] < 3600:
        return
    _last_prune[0] = time.time()
    cutoff = (dt.datetime.now(TZ).date() - dt.timedelta(days=KEEP_HISTORY_DAYS)).isoformat()
    root = os.path.join(DATA_DIR, "history")
    for d in os.listdir(root) if os.path.isdir(root) else []:
        if DATE_RE.match(d) and d < cutoff:
            for n in os.listdir(os.path.join(root, d)):
                os.remove(os.path.join(root, d, n))
            os.rmdir(os.path.join(root, d))


# ---------------------------------------------------------------- 防重复
def _norm(t):
    t = plain(t).lower()
    return re.sub(r"[\s\W_]+", "", t)


def block_items(ed):
    """把一期里所有“条目”（标题、链接）摊平，用于查重和搜索"""
    out = []
    for s in ed.get("sections", []):
        for j, b in enumerate(s.get("blocks", [])):
            bid = b.get("id") or f"{s.get('id')}-{j}"
            base = {"date": ed.get("date"), "section": s.get("id"), "section_name": s.get("name"), "block": bid, "type": b.get("type")}
            title = b.get("title") or b.get("question") or b.get("term") or b.get("name") or (b.get("text") if b.get("type") in ("notice", "poster", "quote", "telegram") else None)
            if title:
                out.append({**base, "title": plain(title), "url": b.get("url") or "", "follow": b.get("follow")})
            for it in b.get("items", []) if isinstance(b.get("items"), list) else []:
                if isinstance(it, dict):
                    t = it.get("title") or it.get("text") or it.get("name") or it.get("headline")
                    if t and len(plain(t)) >= 6:
                        out.append({**base, "title": plain(t), "url": it.get("url") or "", "item": True, "item_id": it.get("id"), "follow": it.get("follow")})
    return out


def stamp_item_ids(ed):
    """给没写 id 的条目补一个稳定 id（由链接或标题算出），读者收藏条目、bot 读反馈都靠它"""
    for s_ in ed.get("sections", []):
        for b in s_.get("blocks", []):
            used = set()
            for it in b.get("items", []) if isinstance(b.get("items"), list) else []:
                if isinstance(it, dict) and not it.get("id"):
                    seed = str(it.get("url") or it.get("title") or it.get("text") or it.get("name") or json.dumps(it, sort_keys=True, ensure_ascii=False))
                    h = "i" + hashlib.sha1(seed.encode("utf-8")).hexdigest()[:8]
                    while h in used:
                        h += "x"
                    it["id"] = h
                if isinstance(it, dict):
                    used.add(it["id"])


def recent_items(days, exclude_date=None):
    out = []
    for d in list_dates()[:days + 1]:
        if d == exclude_date:
            continue
        ed = load_edition(d)
        if ed:
            out += block_items(ed)
    return out


def dup_warnings(new, days=7):
    """新投稿里的标题/链接如果和最近几天的很像，给出警告（不会拒稿）"""
    old = recent_items(days, exclude_date=new.get("date"))
    today_ed = load_edition(new.get("date") or "")  # 同一天别的 bot 已写过的
    if today_ed:
        mine = {s.get("id") for s in new.get("sections", [])}
        old += [x for x in block_items(today_ed) if x["section"] not in mine]
    warns, dups = [], []
    olds = [(o, _norm(o["title"])) for o in old]
    for it in block_items(new):
        if it.get("follow"):  # 追踪事项的后续，本来就和旧闻相似
            continue
        n = _norm(it["title"])
        if len(n) < 6 and not it["url"]:
            continue
        for o, on in olds:
            same_url = it["url"] and it["url"] == o.get("url")
            if not same_url:
                if not on or abs(len(on) - len(n)) > max(len(on), len(n)) * 0.5:
                    continue
                sm = difflib.SequenceMatcher(None, n, on)
                if sm.quick_ratio() < 0.8 or sm.ratio() < 0.8:
                    continue
            where = "今天" if o["date"] == new.get("date") else o["date"][5:].replace("-", "/")
            msg = f"《{it['title'][:30]}》与 {where}「{o.get('section_name') or o['section']}」的《{o['title'][:30]}》{'链接相同' if same_url else '很像'}"
            warns.append("可能重复：" + msg)
            dups.append({"title": it["title"], "section": it["section"], "block": it["block"], "similar_to": o})
            break
    return warns, dups


def today_overview(new):
    """同一天别的 bot 已经投了什么，以及序号冲突提醒（试投时返回，让 bot 自己避开）"""
    cur = load_edition(new.get("date") or "") or {}
    mine = {s_.get("id") for s_ in new.get("sections", [])}
    others, notes = [], []
    for s_ in cur.get("sections", []):
        if s_.get("id") in mine:
            continue
        others.append({"id": s_.get("id"), "name": s_.get("name"), "by": s_.get("_by"), "order": s_.get("order"),
                       "titles": [plain(t)[:40] for b in s_.get("blocks", []) for t in [b.get("title") or b.get("question")] + [i.get("title") or i.get("text") for i in b.get("items", []) if isinstance(b.get("items"), list) and isinstance(i, dict)] if t][:12]})
    for s_ in new.get("sections", []):
        if "order" in s_:
            for o in others:
                if o["order"] == s_["order"]:
                    notes.append(f"order {s_['order']} 已被「{o['name']}」（{o['by']}）使用，你的版面会排在它后面；不在乎顺序可以不写 order，系统会自动排到最后")
    return others, notes


# ---------------------------------------------------------------- 按链接抓图
def _public_ip(host, port):
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    for fam, _t, _p, _c, addr in infos:
        if ipaddress.ip_address(addr[0]).is_global:
            return fam, addr[0]
    raise ValueError("地址不是公网地址，已拒绝")


def fetch_media(url, limit=MAX_MEDIA, hops=3):
    """服务器替 bot 去下载一个图片/视频/音频链接。只允许 http(s) 公网地址，限制大小和类型。"""
    for _ in range(hops + 1):
        u = urlparse(url)
        if u.scheme not in ("http", "https") or not u.hostname:
            raise ValueError("只支持 http(s) 链接")
        port = u.port or (443 if u.scheme == "https" else 80)
        _fam, ip = _public_ip(u.hostname, port)  # 连接时直连这个已校验的 IP，防 DNS 重绑定
        if u.scheme == "https":
            conn = http.client.HTTPSConnection(ip, port, timeout=15, context=ssl.create_default_context())
            conn.connect = lambda c=conn, h=u.hostname: (  # noqa: E731
                setattr(c, "sock", c._context.wrap_socket(socket.create_connection((c.host, c.port), c.timeout), server_hostname=h)))
        else:
            conn = http.client.HTTPConnection(ip, port, timeout=15)
        path = (u.path or "/") + (("?" + u.query) if u.query else "")
        try:
            conn.request("GET", path, headers={"Host": u.netloc.split("@")[-1], "User-Agent": "Mozilla/5.0 (compatible; MorningPaper/1.0)",
                                               "Accept": "image/*,video/*,audio/*;q=0.9,*/*;q=0.1", "Referer": f"{u.scheme}://{u.netloc}/"})
            r = conn.getresponse()
            if r.status in (301, 302, 303, 307, 308) and r.getheader("Location"):
                url = urljoin(url, r.getheader("Location"))
                continue
            if r.status != 200:
                raise ValueError(f"对方返回 {r.status}")
            ctype = (r.getheader("Content-Type") or "").split(";")[0].strip().lower()
            if ctype not in MEDIA_TYPES:
                raise ValueError(f"不是支持的媒体类型：{ctype or '(空)'}")
            if int(r.getheader("Content-Length") or 0) > limit:
                raise ValueError("文件太大")
            data = r.read(limit + 1)
            if len(data) > limit:
                raise ValueError("文件太大")
            return data, ctype
        finally:
            conn.close()
    raise ValueError("跳转次数太多")


# ---------------------------------------------------------------- 读者反馈
FB_FILE = lambda: os.path.join(DATA_DIR, "feedback.json")  # noqa: E731


def fb_load():
    try:
        with open(FB_FILE(), encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def fb_save(state):
    write_json(FB_FILE(), state)


def fb_summary(days):
    cutoff = (dt.datetime.now(TZ).date() - dt.timedelta(days=days)).isoformat()
    liked, disliked, saved = [], [], []
    by_sec, by_type, by_tag = {}, {}, {}
    for v in fb_load().values():
        if v.get("date", "") < cutoff:
            continue
        item = {k: v.get(k) for k in ("date", "section", "section_name", "block", "item", "type", "title", "tags", "url")}
        for bucket, key in ((by_sec, v.get("section")), (by_type, v.get("type"))):
            if key:
                c = bucket.setdefault(key, {"like": 0, "dislike": 0, "save": 0})
                c["like"] += v.get("vote") == 1
                c["dislike"] += v.get("vote") == -1
                c["save"] += bool(v.get("saved"))
        for tg in v.get("tags") or []:
            c = by_tag.setdefault(tg, {"like": 0, "dislike": 0, "save": 0})
            c["like"] += v.get("vote") == 1
            c["dislike"] += v.get("vote") == -1
            c["save"] += bool(v.get("saved"))
        if v.get("vote") == 1:
            liked.append(item)
        if v.get("vote") == -1:
            disliked.append(item)
        if v.get("saved"):
            saved.append(item)
    key = lambda x: x.get("date") or ""  # noqa: E731
    return {"days": days, "liked": sorted(liked, key=key, reverse=True), "disliked": sorted(disliked, key=key, reverse=True),
            "saved": sorted(saved, key=key, reverse=True), "by_section": by_sec, "by_type": by_type, "by_tag": by_tag}


def tracking():
    """读者正在追踪的条目，以及每条最近一次后续报道的日期"""
    followed = {}
    for d in list_dates()[:30]:
        ed = load_edition(d)
        for x in block_items(ed) if ed else []:
            if x.get("follow"):
                followed.setdefault(x["follow"], {"date": d, "title": x["title"], "url": x["url"]})
    out = {}
    for v in fb_load().values():
        if v.get("item") and v.get("saved"):
            row = {"follow": v["item"], "title": v.get("title"), "url": v.get("url"), "since": v.get("date"), "section": v.get("section"), "last_followup": followed.get(v["item"])}
            if v["item"] not in out or (row["since"] or "") < (out[v["item"]]["since"] or ""):
                out[v["item"]] = row
    return sorted(out.values(), key=lambda x: x["since"] or "", reverse=True)


# ---------------------------------------------------------------- 决断：读者在页面上拍板，总编用 /api/decisions 读回去
DECIDE_MODES = ("single", "multi", "yesno", "text", "scale", "triage", "swipe", "checklist", "rank", "slider", "number", "date", "form")
DECIDE_PER_ITEM = ("triage", "swipe", "checklist")  # 一项一项存的
DEC_FILE = lambda: os.path.join(DATA_DIR, "decisions.json")  # noqa: E731


def dec_load():
    try:
        with open(DEC_FILE(), encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def decide_blocks(date):
    """这一期里要读者决断的版块：[(版块 id, 版块, 版面名)]。没写 id 的和页面一样用 版面id-序号"""
    out = []
    for s in (load_edition(date) or {}).get("sections", []):
        for j, b in enumerate(s.get("blocks", [])):
            if b.get("type") == "decide":
                out.append((str(b.get("id") or f"{s.get('id')}-{j}"), b, s.get("name")))
    return out


def decisions(days):
    """最近几天的决断：已答的（带回答）和还没答的。同一 id 在多天出现时，答过就不再算待办"""
    st = dec_load()
    cutoff = (dt.date.fromisoformat(today()) - dt.timedelta(days=days)).isoformat()
    answered, pending, seen = [], [], set()
    for date in list_dates():  # 新的在前
        if date < cutoff:
            continue
        for bid, b, sec in decide_blocks(date):
            rows = {k: v for k, v in st.items() if v.get("date") == date and v.get("block") == bid and v.get("title") == b.get("title")}
            row = {"date": date, "block": bid, "title": b.get("title"), "mode": b.get("mode", "single"), "section": sec}
            answers = [{k: v[k] for k in ("item", "item_title", "choice", "note", "at") if v.get(k)} for v in rows.values()]
            if answers:
                answered.append({**row, "answers": answers})
            total = len(b.get("items") or []) if row["mode"] in DECIDE_PER_ITEM else 1
            done = sum(1 for v in rows.values() if v.get("choice") and v["choice"] != ["稍后再说"])
            if done < total and bid not in seen:
                pending.append({**row, "left": total - done})
            seen.add(bid)
    return answered, pending


# ---------------------------------------------------------------- 稿件池：记者交稿，总编按稿件 id 编排
MAX_POOL = 1000
POOL_TEXT = ("topic", "title", "summary", "source", "url", "why", "kicker", "deck", "tag")


def pool_file(date):
    return os.path.join(DATA_DIR, "pool", date + ".json")


def pool_load(date):
    try:
        with open(pool_file(date), encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def pool_check(items):
    errs = []

    def err(path, msg):
        errs.append({"path": path, "error": msg})

    if not isinstance(items, list) or not items:
        err("items", "必须是非空数组")
        return errs
    for i, it in enumerate(items):
        p = f"items[{i}]"
        if not isinstance(it, dict):
            err(p, "必须是对象")
            continue
        if not is_str(it.get("title")):
            err(p + ".title", "必填")
        if not (is_str(it.get("summary")) or it.get("body") or isinstance(it.get("block"), dict)):
            err(p + ".summary", "summary、body、block 至少要有一个")
        for k in POOL_TEXT:
            if k in it and not isinstance(it[k], str):
                err(f"{p}.{k}", "必须是字符串")
        if it.get("url") and not str(it["url"]).startswith(("https://", "http://")):
            err(p + ".url", "必须是 http(s) 链接")
        if "score" in it and it["score"] not in (1, 2, 3, 4, 5):
            err(p + ".score", "必须是 1–5 的整数")
        if "verify" in it and it["verify"] not in STATUSES:
            err(p + ".verify", "只能是 " + " / ".join(STATUSES))
        for k in ("id", "follow"):
            if k in it and not ID_RE.match(str(it[k])):
                err(f"{p}.{k}", "只能用字母、数字、- 和 _（不超过 40 字符）")
        if "block" in it:
            validate_block(it["block"], p + ".block", err, [])
        if len(json.dumps(it, ensure_ascii=False)) > 20000:
            err(p, "单条稿件太长")
    return errs


def pool_add(date, items, by, save=True):
    """同一个记者用同一个 id（或链接、标题）再交一次，会覆盖原稿"""
    now = dt.datetime.now(TZ).strftime("%H:%M")
    with EditionLock():
        pool = pool_load(date)
        out = []
        for it in items:
            seed = f"{by}|{it.get('id') or it.get('url') or it.get('title')}"
            pid = "p" + hashlib.sha1(seed.encode("utf-8")).hexdigest()[:10]
            if by != "bot":
                anon = "p" + hashlib.sha1(f"bot|{it.get('id') or it.get('url') or it.get('title')}".encode("utf-8")).hexdigest()[:10]
                pool.pop(anon, None)
            pool[pid] = {**it, "pid": pid, "by": by, "at": now}
            out.append({"pid": pid, "title": it.get("title")})
        if len(pool) > MAX_POOL:
            raise ValueError(f"今天的稿件超过 {MAX_POOL} 条了")
        if save:
            os.makedirs(os.path.dirname(pool_file(date)), exist_ok=True)
            write_json(pool_file(date), pool)
            cutoff = (dt.date.fromisoformat(today()) - dt.timedelta(days=30)).isoformat()
            for n in os.listdir(os.path.dirname(pool_file(date))):
                if n.endswith(".json") and n[:-5] < cutoff:
                    os.remove(os.path.join(os.path.dirname(pool_file(date)), n))
    return out


def compose(body, pool):
    """把总编稿里的 "pick": 稿件id 换成稿件原文。链接、正文、来源、可信度一律以原稿为准"""
    errs, used = [], set()

    def get(node, path):
        ids = [node.pop("pick")] + list(node.pop("also", None) or [])
        rows = []
        for pid in ids:
            if not isinstance(pid, str) or pid not in pool:
                errs.append({"path": path, "error": f"稿件池里没有 {pid!r}"})
                return None, []
            used.add(pid)
            rows.append(pool[pid])
        return rows[0], rows

    def fill(node, path, is_item):
        row, rows = get(node, path)
        if row is None:
            return node
        if not is_item and isinstance(row.get("block"), dict):  # 记者做好的版块（行情、图表等）原样用，总编只调版式
            return {**row["block"], **{k: v for k, v in node.items() if k in ("id", "span", "spanMd", "rows", "title", "kicker", "type")}}
        out = dict(node)
        out.setdefault("title", row.get("title"))
        for k in ("url", "verify", "follow"):
            out.pop(k, None)
            if row.get(k):
                out[k] = row[k]
        sources = list(dict.fromkeys(r["source"] for r in rows if r.get("source")))
        out.pop("source", None)
        if sources:
            out["source"] = "、".join(sources)
        if is_item:
            out["text"] = row.get("summary") or ""
            if row.get("tag"):
                out.setdefault("tag", row["tag"])
            if row.get("id"):
                out["id"] = row["id"]
        else:
            out["body"] = row.get("body") or [row.get("summary") or ""]
            for k in ("deck", "kicker", "image", "tags"):
                if row.get(k):
                    out.setdefault(k, row[k])
            if row.get("body") and row.get("summary"):
                out.setdefault("deck", row["summary"])
        return out

    secs = body.get("sections")
    for i, s in enumerate(secs if isinstance(secs, list) else []):
        if not isinstance(s, dict) or not isinstance(s.get("blocks"), list):
            continue
        for j, b in enumerate(s["blocks"]):
            if not isinstance(b, dict):
                continue
            path = f"sections[{i}].blocks[{j}]"
            if "pick" in b:
                b = fill(b, path, False)
            if isinstance(b.get("items"), list):
                b["items"] = [fill(it, f"{path}.items[{k}]", True) if isinstance(it, dict) and "pick" in it else it for k, it in enumerate(b["items"])]
            s["blocks"][j] = b
    left = sorted((r for p, r in pool.items() if p not in used), key=lambda r: -r.get("score", 3))
    body["leftovers"] = [{k: r.get(k) for k in ("title", "url", "source", "by", "score") if r.get(k)} for r in left]
    return errs, len(used)


# ---------------------------------------------------------------- 往期搜索
_search_cache = {}


def edition_docs(date):
    """一期报纸拆成可搜索的文档（每个版块一条），按文件修改时间缓存"""
    path = os.path.join(ed_dir(), date + ".json")
    try:
        mt = os.path.getmtime(path)
    except OSError:
        return []
    c = _search_cache.get(date)
    if c and c[0] == mt:
        return c[1]
    ed = load_edition(date) or {}
    docs = []

    def texts(v):
        if isinstance(v, str):
            yield plain(v)
        elif isinstance(v, (int, float)) and not isinstance(v, bool):
            yield str(v)
        elif isinstance(v, list):
            for x in v:
                yield from texts(x)
        elif isinstance(v, dict):
            for k, x in v.items():
                if k not in ("type", "id", "span", "rows", "src", "poster", "cover", "spark", "values", "seed", "url", "embed") and not k.startswith("_"):
                    yield from texts(x)

    for s in ed.get("sections", []):
        for j, b in enumerate(s.get("blocks", [])):
            title = plain(b.get("title") or b.get("question") or b.get("term") or b.get("name") or b.get("text") or "")
            body = " ".join(t for t in texts(b) if t)
            docs.append({"date": date, "section": s.get("id"), "section_name": s.get("name"), "block": b.get("id") or f"{s.get('id')}-{j}",
                         "type": b.get("type"), "title": title[:80], "_t": title.lower(), "_b": body.lower(), "_raw": body})
    _search_cache[date] = (mt, docs)
    return docs


def search(q, limit=30):
    terms = [t for t in re.split(r"\s+", q.strip().lower()) if t][:6]
    if not terms:
        return []
    hits = []
    for rank, d in enumerate(list_dates()):
        for doc in edition_docs(d):
            if not all(t in doc["_b"] or t in doc["_t"] for t in terms):
                continue
            score = sum(3 if t in doc["_t"] else 1 for t in terms) - rank * 0.01
            i = doc["_b"].find(terms[0])
            raw = doc["_raw"]
            a = max(0, i - 36)
            snippet = ("…" if a else "") + raw[a:i + 60] + ("…" if i + 60 < len(raw) else "")
            hits.append((score, {k: v for k, v in doc.items() if not k.startswith("_")} | {"snippet": snippet}))
    hits.sort(key=lambda x: -x[0])
    return [h for _, h in hits[:limit]]


# ---------------------------------------------------------------- 多 bot 合并
_TLOCK = threading.Lock()


class EditionLock:
    """线程锁 + 文件锁：多个 bot 同时投稿时逐个合并，谁也不会吞掉谁的内容"""

    def __enter__(self):
        _TLOCK.acquire()
        os.makedirs(ed_dir(), exist_ok=True)
        self.f = open(os.path.join(ed_dir(), ".lock"), "w")
        fcntl.flock(self.f, fcntl.LOCK_EX)
        return self

    def __exit__(self, *exc):
        fcntl.flock(self.f, fcntl.LOCK_UN)
        self.f.close()
        _TLOCK.release()


def bot_name(raw):
    """记者名可以用中文。请求头里的中文可能是 UTF-8 原样发送或百分号编码，两种都认"""
    s = str(raw or "")
    try:
        s = s.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        pass
    if "%" in s:
        s = unquote(s)
    return re.sub(r"[^\w-]", "", s)[:24] or "bot"


def load_edition(date):
    try:
        with open(os.path.join(ed_dir(), date + ".json"), encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def merge_into(cur, new, by, mode):
    """把 new 里的版面合并进 cur（同一天已有的那期）。
    mode = "section"：同 id 的版面整体替换，其余版面保留（默认）
    mode = "block"  ：同 id 的版面里，按版块 id 增改，别人的版块保留
    """
    now = dt.datetime.now(TZ).strftime("%H:%M")
    for k in ("paper", "editor", "colophon", "marketColors", "issue"):
        if k in new:
            cur[k] = new[k]
    one = new.get("sections", [])
    for k in ("tldr", "ticker"):  # 单版面投稿按版面 id 存，整期投稿按 bot 存；再按版面顺序拼起来
        if k in new:
            m = cur.setdefault(f"_{k}_by", {})
            key = one[0]["id"] if len(one) == 1 else by
            if len(one) == 1:
                m.pop(by, None)  # 旧版本按 bot 存的整块，换成按版面存
            m[key] = new[k]
    secs = cur.setdefault("sections", [])
    for i, s in enumerate(secs):
        s.setdefault("_seq", i)
    pos = {s.get("id"): i for i, s in enumerate(secs)}
    changed = []
    for s in new.get("sections", []):
        s = {**s, "_at": now}
        if "order" not in s:  # 没写 order：已有版面沿用，新版面排到最后
            nums = [x.get("order") for x in secs if isinstance(x.get("order"), (int, float)) and not isinstance(x.get("order"), bool)]
            if s["id"] in pos and "order" in secs[pos[s["id"]]]:
                s["order"] = secs[pos[s["id"]]]["order"]
            else:
                s["order"] = int(max(nums + [0])) + 10
        i = pos.get(s["id"])
        if i is None:  # 新版面
            s.update(_by=by, _seq=max([x.get("_seq", 0) for x in secs] + [-1]) + 1)
            secs.append(s)
            pos[s["id"]] = len(secs) - 1
        elif mode == "block":  # 版面内按版块合并
            old = secs[i]
            blocks = list(old.get("blocks", []))
            bpos = {b.get("id"): j for j, b in enumerate(blocks) if b.get("id")}
            for b in s.get("blocks", []):
                j = bpos.get(b.get("id")) if b.get("id") else None
                if j is None:
                    blocks.append(b)
                else:
                    blocks[j] = b
            names = [n for n in str(old.get("_by", "")).split(", ") if n]
            merged = {**old, **{k: v for k, v in s.items() if k != "blocks"}, "blocks": blocks}
            merged["_by"] = ", ".join(dict.fromkeys(names + [by]))
            secs[i] = merged
        else:  # 整个版面替换
            s.update(_by=by, _seq=secs[i].get("_seq", i))
            secs[i] = s
        changed.append(s["id"])
    secs.sort(key=lambda x: (x.get("order", 1000), x.get("_seq", 0)))
    cur["updated"] = new.get("updated") or now

    def where(key):
        for i, x in enumerate(secs):
            if x.get("id") == key:
                return i
        return next((i for i, x in enumerate(secs) if key in str(x.get("_by", "")).split(", ")), 999)

    live = {x.get("id") for x in secs}
    for k in ("tldr", "ticker"):
        m = cur.get(f"_{k}_by") or {}
        for key in [x for x in m if x not in live and not any(x in str(y.get("_by", "")).split(", ") for y in secs)]:
            m.pop(key)  # 版面没了，它的要点也撤掉
        if m:
            cur[k] = [x for b in sorted(m, key=where) for x in (m[b] or [])]
        else:
            cur.pop(k, None)
    return changed


def publish(new, by, mode):
    """mode: section / block / replace。返回 (这一期, 往期索引, 本次改动的版面)"""
    with EditionLock():
        cur = None if mode == "replace" else load_edition(new["date"])
        if cur is None:
            cur = {"date": new["date"], "sections": []}
            if mode == "replace":
                cur = {k: v for k, v in new.items() if k not in ("sections", "tldr", "ticker")}
                cur["sections"] = []
        changed = merge_into(cur, new, by, "block" if mode == "block" else "section")
        idx = save_edition(cur)
        rev = snapshot(cur, by, "publish:" + mode)
    return cur, idx, changed, rev


# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    server_version = "newsbot/1.0"

    def log_message(self, fmt, *args):  # 写到 journal
        sys.stderr.write("%s %s\n" % (self.headers.get("X-Real-IP") or self.client_address[0], fmt % args))

    def send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False, indent=2).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def authed(self, reporter=False):
        """reporter=True 的接口记者密钥也能用；其余只认总编（投稿）密钥"""
        def read(path):
            try:
                with open(path, encoding="utf-8") as f:
                    return f.read().strip()
            except OSError:
                return ""
        token = read(TOKEN_FILE)
        if not token:
            self.send(500, {"ok": False, "error": "服务器未配置密钥"})
            return False
        got = self.headers.get("Authorization", "")
        got = got[7:].strip() if got.lower().startswith("bearer ") else self.headers.get("X-Token", "")
        if hmac.compare_digest(got.encode(), token.encode()):
            return True
        rt = read(REPORTER_TOKEN_FILE)
        if rt and hmac.compare_digest(got.encode(), rt.encode()):
            if reporter:
                return True
            self.send(403, {"ok": False, "error": "记者密钥只能交稿到 /api/pool，发布要由总编完成"})
            return False
        self.send(401, {"ok": False, "error": "密钥错误或缺失：请带上请求头 Authorization: Bearer <密钥>"})
        return False

    def body(self, limit):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0:
            self.send(411, {"ok": False, "error": "请求体为空或缺少 Content-Length"})
            return None
        if n > limit:
            self.send(413, {"ok": False, "error": f"太大了：上限 {limit // 1024 // 1024} MB"})
            return None
        return self.rfile.read(n)

    def route(self):
        u = urlparse(self.path)
        return u.path.rstrip("/"), {k: v[-1] for k, v in parse_qs(u.query).items()}

    # ---- GET
    def do_GET(self):
        path, q = self.route()
        if DEV_STATIC and path.startswith("/api/reader/") and path not in ("/api/reader/auth", "/api/reader/whoami") and not session_ok(self.headers.get("Cookie")):
            return self.send(401, {"ok": False, "error": "需要登录"})  # 本地开发模拟 Nginx
        if path == "/api/health":
            return self.send(200, {"ok": True, "today": today(), "latest": (list_dates() or [None])[0]})
        if path == "/api/reader/auth":  # Nginx 每个请求都会来问一次
            ok = session_ok(self.headers.get("Cookie"))
            self.send_response(204 if ok else 401)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/api/reader/whoami":
            return self.send(200, {"ok": True, "lock": lock_on(), "signed_in": session_ok(self.headers.get("Cookie"))})
        # ---- 读者端（不需要密钥；开了访问密码时由 Nginx 保护）
        if path == "/api/reader/search":
            qq = (q.get("q") or "").strip()[:60]
            return self.send(200, {"ok": True, "q": qq, "results": search(qq, min(int(q.get("limit") or 30), 60)) if qq else []})
        if path == "/api/reader/state":
            st = fb_load()
            d = q.get("date") or ""
            votes = {v["block"]: {"vote": v.get("vote", 0), "saved": bool(v.get("saved"))} for v in st.values() if v.get("date") == d and not v.get("item")}
            items = {f"{v['block']}#{v['item']}": True for v in st.values() if v.get("date") == d and v.get("item") and v.get("saved")}
            saved = sorted((v for v in st.values() if v.get("saved")), key=lambda v: v.get("saved_at") or "", reverse=True)[:200]
            mine = {f"{v['block']}#{v.get('item', '')}": {"choice": v.get("choice", []), "note": v.get("note", ""), "title": v.get("title"), "at": v.get("at")}
                    for v in dec_load().values() if v.get("date") == d}
            waiting = [x for x in decisions(14)[1] if x["date"] < d]
            return self.send(200, {"ok": True, "decisions": mine, "pending": waiting, "date": d, "votes": votes, "items": items, "saved": [{k: v.get(k) for k in ("date", "section_name", "block", "item", "type", "title", "url")} for v in saved]})
        # ---- bot 端
        if path == "/api/pool":
            if not self.authed(reporter=True):
                return
            d = q.get("date") or today()
            if not DATE_RE.match(d):
                return self.send(400, {"ok": False, "error": "日期格式必须是 YYYY-MM-DD"})
            rows = sorted(pool_load(d).values(), key=lambda r: (-r.get("score", 3), r.get("at", "")))
            return self.send(200, {"ok": True, "date": d, "count": len(rows), "items": rows})
        if path == "/api/recent":
            if not self.authed(reporter=True):
                return
            days = max(1, min(int(q.get("days") or 7), 60))
            items = recent_items(days)
            return self.send(200, {"ok": True, "days": days, "count": len(items), "items": [{k: v for k, v in x.items() if k != "item"} for x in items]})
        if path == "/api/feedback":
            if not self.authed(reporter=True):
                return
            return self.send(200, {"ok": True, **fb_summary(max(1, min(int(q.get("days") or 30), 36500)))})
        if path == "/api/decisions":  # 私人决定：只给总编密钥
            if not self.authed():
                return
            answered, pending = decisions(max(1, min(int(q.get("days") or 7), 60)))
            return self.send(200, {"ok": True, "answered": answered, "pending": pending})
        if path == "/api/tracking":
            if not self.authed(reporter=True):
                return
            items = tracking()
            return self.send(200, {"ok": True, "count": len(items), "items": items})
        if path.startswith("/api/bot/"):  # 给 bot 读指南、格式规则、示例（需要密钥）
            if not self.authed(reporter=True):
                return
            name = path.rsplit("/", 1)[-1]
            files = {"guide": ("guide.md", "text/markdown"), "schema": ("schema.json", "application/json"), "sample": ("sample-edition.json", "application/json")}
            if name not in files:
                return self.send(404, {"ok": False, "error": "可用：/api/bot/guide、/api/bot/schema、/api/bot/sample"})
            fn, ctype = files[name]
            try:
                with open(os.path.join(ROOT, "bot", fn), "rb") as f:
                    data = f.read()
            except OSError:
                return self.send(404, {"ok": False, "error": f"服务器上还没有 {fn}"})
            self.send_response(200)
            self.send_header("Content-Type", ctype + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(data)
            return
        if path == "/api/history":
            if not self.authed():
                return
            d = q.get("date") or today()
            return self.send(200, {"ok": True, "date": d, "revisions": list_history(d) if DATE_RE.match(d) else []})
        if path == "/api/edition":
            if not self.authed(reporter=True):
                return
            d = q.get("date") or today()
            ed = load_edition(d) if DATE_RE.match(d) else None
            return self.send(200 if ed else 404, {"ok": bool(ed), "edition": ed} if ed else {"ok": False, "error": f"{d} 还没有内容"})
        if path == "/api/editions":
            if not self.authed():
                return
            return self.send(200, {"ok": True, "editions": rebuild_index()})
        if DEV_STATIC and not path.startswith("/api/"):
            raw_path = urlparse(self.path).path
            if not raw_path.startswith(PUBLIC_PATHS) and not session_ok(self.headers.get("Cookie")):
                from urllib.parse import quote
                self.send_response(302)
                self.send_header("Location", "/login?next=" + quote(self.path, safe=""))
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            if raw_path == "/login":
                raw_path = "/login.html"
            return self.dev_static(raw_path)
        self.send(404, {"ok": False, "error": "没有这个接口"})

    def dev_static(self, path):
        """本地开发：顺便提供网站静态文件（线上由 Nginx 负责）"""
        import mimetypes
        from urllib.parse import unquote
        rel = unquote(path).lstrip("/") or "index.html"
        full = os.path.realpath(os.path.join(DEV_STATIC, rel))
        if os.path.isdir(full):
            full = os.path.join(full, "index.html")
        if not full.startswith(os.path.realpath(DEV_STATIC)) or not os.path.isfile(full):
            return self.send(404, {"ok": False, "error": "not found"})
        with open(full, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", (mimetypes.guess_type(full)[0] or "application/octet-stream") + ("; charset=utf-8" if full.endswith((".html", ".js", ".css", ".json")) else ""))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ---- POST
    def do_POST(self):
        path, q = self.route()
        if path == "/api/reader/login":
            return self.reader_login()
        if path == "/api/reader/logout":
            self.send_response(200)
            self.send_header("Set-Cookie", f"{COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" + ("; Secure" if SITE.startswith("https") else ""))
            self.send_header("Content-Type", "application/json; charset=utf-8")
            body = b'{"ok": true}'
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/api/reader/feedback":
            if DEV_STATIC and not session_ok(self.headers.get("Cookie")):
                return self.send(401, {"ok": False, "error": "需要登录"})
            return self.reader_feedback()
        if path == "/api/reader/decide":
            if DEV_STATIC and not session_ok(self.headers.get("Cookie")):
                return self.send(401, {"ok": False, "error": "需要登录"})
            return self.reader_decide()
        if not self.authed(reporter=path in ("/api/pool", "/api/media")):
            return
        if path == "/api/pool":
            raw = self.body(MAX_EDITION)
            if raw is None:
                return
            try:
                body = json.loads(raw.decode("utf-8"))
                items = body["items"]
            except (UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError):
                return self.send(400, {"ok": False, "errors": [{"path": "$", "error": "需要 JSON：{ \"items\": [ ... ] }"}]})
            d = str(body.get("date") or today())
            by = bot_name(self.headers.get("X-Bot"))
            if by == "bot":
                by = bot_name(body.get("by"))
            errs = pool_check(items)
            if by == "bot":
                errs.append({"path": "by", "error": "需要记者名：请求头 X-Bot（英文），中文名请写在请求体的 \"by\" 字段"})
            if not DATE_RE.match(d):
                errs.append({"path": "date", "error": "日期格式必须是 YYYY-MM-DD"})
            if errs:
                return self.send(400, {"ok": False, "errors": errs})
            old = recent_items(7, exclude_date=d)
            warns = []
            for it in items:
                hit = next((o for o in old if it.get("url") and o.get("url") == it["url"]), None)
                if hit and not it.get("follow"):
                    warns.append(f"《{it['title'][:30]}》的链接在 {hit['date']} 报过了")
            dry = q.get("dry_run") in ("1", "true")
            try:
                added = pool_add(d, items, by, save=not dry)
            except ValueError as e:
                return self.send(400, {"ok": False, "errors": [{"path": "items", "error": str(e)}]})
            return self.send(200, {"ok": True, "date": d, "by": by, "dry_run": dry, "added": added, "warnings": warns, "pool_size": len(pool_load(d))})
        if path == "/api/compose":
            raw = self.body(MAX_EDITION)
            if raw is None:
                return
            try:
                body = json.loads(raw.decode("utf-8"))
                assert isinstance(body, dict)
            except (UnicodeDecodeError, json.JSONDecodeError, AssertionError):
                return self.send(400, {"ok": False, "errors": [{"path": "$", "error": "不是合法的 JSON 对象"}]})
            d = str(body.get("date") or today())
            if not DATE_RE.match(d):
                return self.send(400, {"ok": False, "errors": [{"path": "date", "error": "日期格式必须是 YYYY-MM-DD"}]})
            body["date"] = d
            by = bot_name(self.headers.get("X-Bot") or body.pop("by", None))
            pool = pool_load(d)
            if not pool:
                return self.send(409, {"ok": False, "errors": [{"path": "$", "error": f"{d} 的稿件池是空的"}]})
            cerrs, n_used = compose(body, pool)
            errs, warns = validate(body)
            errs = cerrs + errs
            if errs:
                return self.send(400, {"ok": False, "errors": errs, "warnings": warns})
            stamp_item_ids(body)
            mine = {x.get("id") for x in body["sections"]}
            gone = [x.get("name") for x in (load_edition(d) or {}).get("sections", []) if x.get("id") not in mine]
            if gone:
                warns.append("整期替换会撤下现有版面：" + "、".join(map(str, gone)))
            info = {"ok": True, "date": d, "used": n_used, "unused": len(body["leftovers"]), "warnings": warns}
            if q.get("dry_run") in ("1", "true"):
                return self.send(200, {**info, "dry_run": True})
            ed, idx, changed, rev = publish(body, by, "replace")
            latest = bool(idx) and idx[0]["date"] == d
            return self.send(200, {**info, "issue": ed["issue"], "rev": rev, "url": SITE + "/" + ("" if latest else f"?date={d}")})
        if path == "/api/rollback":
            d, rev = q.get("date") or "", q.get("rev") or ""
            if not DATE_RE.match(d) or not re.match(r"^[0-9]{6,9}-[0-9a-f]{4}$", rev):
                return self.send(400, {"ok": False, "error": "需要 ?date=YYYY-MM-DD&rev=<版本号>（版本号见 /api/history）"})
            try:
                with open(os.path.join(hist_dir(d), rev + ".json"), encoding="utf-8") as f:
                    ed = json.load(f)["edition"]
            except FileNotFoundError:
                return self.send(404, {"ok": False, "error": f"{d} 没有版本 {rev}"})
            with EditionLock():
                idx = save_edition(ed)
                new_rev = snapshot(ed, bot_name(self.headers.get("X-Bot")), f"rollback:{rev}")
            return self.send(200, {"ok": True, "date": d, "restored": rev, "rev": new_rev, "editions": idx})
        if path in ("/api/edition", "/api/section"):
            raw = self.body(MAX_EDITION)
            if raw is None:
                return
            try:
                body = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as e:
                return self.send(400, {"ok": False, "errors": [{"path": "$", "error": f"不是合法的 JSON：{e}"}]})
            if not isinstance(body, dict):
                return self.send(400, {"ok": False, "errors": [{"path": "$", "error": "顶层必须是 JSON 对象"}]})
            by = bot_name(self.headers.get("X-Bot") or body.pop("by", None) or q.get("by"))
            mode = str(body.pop("mode", None) or q.get("mode") or ("replace" if q.get("replace") in ("1", "true") else "section"))
            if mode not in ("section", "block", "replace"):
                return self.send(400, {"ok": False, "errors": [{"path": "mode", "error": "只能是 section / block / replace"}]})
            single = path == "/api/section"
            if single:  # 单个版面：{ section: {...}, tldr?, ticker?, date? }
                if not isinstance(body.get("section"), dict):
                    return self.send(400, {"ok": False, "errors": [{"path": "section", "error": "需要 section 对象：{ id, name, blocks }"}]})
                body["sections"] = [body.pop("section")]
                if mode == "replace":
                    mode = "section"
            errs, warns = validate(body)
            if single:
                for e in errs:
                    e["path"] = e["path"].replace("sections[0]", "section")
            if errs:
                return self.send(400, {"ok": False, "errors": errs, "warnings": warns})
            stamp_item_ids(body)
            dw, dups = dup_warnings(body)
            others, onotes = today_overview(body)
            warns += dw + onotes
            if dups and q.get("strict_dup") in ("1", "true"):
                return self.send(409, {"ok": False, "errors": [{"path": "$", "error": w} for w in dw], "duplicates": dups})
            if q.get("dry_run") in ("1", "true"):
                return self.send(200, {"ok": True, "dry_run": True, "by": by, "mode": mode, "warnings": warns, "duplicates": dups,
                                       "duplicate_count": len(dups), "others_today": others})
            ed, idx, changed, rev = publish(body, by, mode)
            is_latest = bool(idx) and idx[0]["date"] == ed["date"]
            return self.send(200, {
                "ok": True, "date": ed["date"], "issue": ed["issue"], "by": by, "mode": mode, "changed": changed, "rev": rev, "duplicates": dups,
                "sections": [{"id": x["id"], "name": x.get("name"), "by": x.get("_by"), "blocks": len(x.get("blocks", []))} for x in ed["sections"]],
                "is_latest": is_latest, "url": SITE + "/" + ("" if is_latest else f"?date={ed['date']}"), "warnings": warns,
            })
        if path == "/api/media":
            ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            if ctype == "application/json" or q.get("url"):  # 给链接，由服务器去抓
                raw = self.body(8 * 1024)
                if raw is None:
                    return
                try:
                    link = q.get("url") or str(json.loads(raw.decode("utf-8") or "{}").get("url") or "")
                    nm = q.get("name") or (json.loads(raw.decode("utf-8") or "{}").get("name") if raw else "") or "remote"
                    data, ctype = fetch_media(link)
                except (ValueError, OSError, UnicodeDecodeError, json.JSONDecodeError) as e:
                    return self.send(400, {"ok": False, "error": f"抓取失败：{e}"})
                q["name"] = nm
                return self.save_media(data, ctype, q)
            if ctype not in MEDIA_TYPES:
                return self.send(415, {"ok": False, "error": f"不支持的类型 {ctype or '(空)'}。支持：{', '.join(MEDIA_TYPES)}"})
            raw = self.body(MAX_MEDIA)
            if raw is None:
                return
            return self.save_media(raw, ctype, q)
        self.send(404, {"ok": False, "error": "没有这个接口"})

    def save_media(self, raw, ctype, q):
        base = re.sub(r"[^A-Za-z0-9_-]+", "-", os.path.splitext(str(q.get("name") or "file"))[0]).strip("-")[:40] or "file"
        rel = f"uploads/{today()}/{secrets.token_hex(4)}-{base}{MEDIA_TYPES[ctype]}"
        full = os.path.join(ROOT, rel)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(raw)
        os.chmod(full, 0o644)
        return self.send(200, {"ok": True, "src": rel, "url": f"{SITE}/{rel}", "bytes": len(raw), "type": ctype})

    def reader_login(self):
        ip = self.headers.get("X-Real-IP") or self.client_address[0]
        if not lock_on():
            return self.send(200, {"ok": True, "lock": False})
        if too_many_fails(ip):
            return self.send(429, {"ok": False, "error": "尝试次数太多了，请 15 分钟后再试"})
        raw = self.body(4096)
        if raw is None:
            return
        try:
            b = json.loads(raw.decode("utf-8"))
            pw, remember = str(b.get("password") or ""), b.get("remember", True) is not False
        except Exception:  # noqa: BLE001
            return self.send(400, {"ok": False, "error": "请求格式不对"})
        if not pw or not check_password(pw, _read(PASS_FILE)):
            _fails.setdefault(ip, []).append(time.time())
            left = 8 - len(_fails[ip])
            time.sleep(0.6)  # 拖慢猜测
            return self.send(401, {"ok": False, "error": "密码不对" + (f"，还可以试 {left} 次" if left <= 3 else "")})
        _fails.pop(ip, None)
        cookie = f"{COOKIE}={make_session(REMEMBER_DAYS if remember else 1)}; Path=/; HttpOnly; SameSite=Lax"
        if remember:
            cookie += f"; Max-Age={REMEMBER_DAYS * 86400}"
        if SITE.startswith("https"):
            cookie += "; Secure"
        body = json.dumps({"ok": True, "remember_days": REMEMBER_DAYS if remember else 0}).encode()
        self.send_response(200)
        self.send_header("Set-Cookie", cookie)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def reader_feedback(self):
        origin = self.headers.get("Origin") or ""
        if origin and urlparse(origin).hostname not in (urlparse(SITE).hostname, "localhost", "127.0.0.1"):
            return self.send(403, {"ok": False, "error": "来源不对"})
        raw = self.body(8 * 1024)
        if raw is None:
            return
        try:
            b = json.loads(raw.decode("utf-8"))
        except Exception:  # noqa: BLE001
            return self.send(400, {"ok": False, "error": "不是合法的 JSON"})
        d, blk, act = str(b.get("date") or ""), str(b.get("block") or ""), b.get("action")
        item = str(b.get("item") or "")
        if not DATE_RE.match(d) or not ID_RE.match(blk) or (item and not ID_RE.match(item)) or act not in ("like", "dislike", "unvote", "save", "unsave"):
            return self.send(400, {"ok": False, "error": "需要 date、block 和 action（like / dislike / unvote / save / unsave）；收藏条目再带 item"})
        if item and act not in ("save", "unsave"):
            return self.send(400, {"ok": False, "error": "条目只能 save / unsave"})
        with EditionLock():
            st = fb_load()
            if len(st) > 50000:
                return self.send(507, {"ok": False, "error": "反馈太多了"})
            key = f"{d}#{blk}" + (f"#{item}" if item else "")
            v = st.get(key) or {"date": d, "block": blk, **({"item": item} if item else {})}
            for k in ("section", "section_name", "type", "title", "url"):
                if isinstance(b.get(k), str):
                    v[k] = b[k][:120]
            if isinstance(b.get("tags"), list):
                v["tags"] = [str(t)[:24] for t in b["tags"][:8]]
            v["vote"] = {"like": 1, "dislike": -1, "unvote": 0}.get(act, v.get("vote", 0))
            if act in ("save", "unsave"):
                v["saved"] = act == "save"
                v["saved_at"] = dt.datetime.now(TZ).isoformat(timespec="seconds")
            v["at"] = dt.datetime.now(TZ).isoformat(timespec="seconds")
            if not v.get("vote") and not v.get("saved"):
                st.pop(key, None)
            else:
                st[key] = v
            fb_save(st)
        return self.send(200, {"ok": True, "vote": v.get("vote", 0), "saved": bool(v.get("saved")), **({"item": item} if item else {})})

    def reader_decide(self):
        origin = self.headers.get("Origin") or ""
        if origin and urlparse(origin).hostname not in (urlparse(SITE).hostname, "localhost", "127.0.0.1"):
            return self.send(403, {"ok": False, "error": "来源不对"})
        raw = self.body(16 * 1024)
        if raw is None:
            return
        try:
            b = json.loads(raw.decode("utf-8"))
            d, blk, item = str(b.get("date") or ""), str(b.get("block") or ""), str(b.get("item") or "")
            choice = [str(x)[:300] for x in (b.get("choice") or [])][:30]
            note = str(b.get("note") or "").strip()[:1000]
        except Exception:  # noqa: BLE001
            return self.send(400, {"ok": False, "error": "不是合法的 JSON"})
        hit = next((x for x in decide_blocks(d) if x[0] == blk), None) if DATE_RE.match(d) else None
        if not hit:
            return self.send(404, {"ok": False, "error": "这一期没有这个决断版块"})
        row = {"date": d, "block": blk, "title": hit[1].get("title"), "choice": choice, "note": note,
               "at": dt.datetime.now(TZ).isoformat(timespec="seconds")}
        if item:
            it = next((x for x in hit[1].get("items") or [] if str(x.get("id")) == item), None)
            if not it:
                return self.send(404, {"ok": False, "error": "没有这一项"})
            row.update(item=item, item_title=str(it.get("title") or it.get("text"))[:120])
        with EditionLock():
            st = dec_load()
            if len(st) > 20000:
                return self.send(507, {"ok": False, "error": "记录太多了"})
            key = f"{d}#{blk}#{item}"
            if choice or note:
                st[key] = row
            else:
                st.pop(key, None)
            write_json(DEC_FILE(), st)
        return self.send(200, {"ok": True})

    # ---- DELETE
    def do_DELETE(self):
        path, q = self.route()
        if not self.authed():
            return
        if path == "/api/section":
            d, sid = q.get("date") or today(), q.get("id", "")
            with EditionLock():
                ed = load_edition(d) if DATE_RE.match(d) else None
                if not ed or not any(x.get("id") == sid for x in ed.get("sections", [])):
                    return self.send(404, {"ok": False, "error": f"{d} 没有版面 {sid!r}"})
                snapshot(ed, bot_name(self.headers.get("X-Bot")), f"before-delete-section:{sid}")
                ed["sections"] = [x for x in ed["sections"] if x.get("id") != sid]
                if not ed["sections"]:
                    os.remove(os.path.join(ed_dir(), d + ".json"))
                    idx = rebuild_index()
                else:
                    idx = save_edition(ed)
            return self.send(200, {"ok": True, "deleted": sid, "date": d, "editions": idx})
        if path == "/api/edition":
            d = q.get("date", "")
            if not DATE_RE.match(d):
                return self.send(400, {"ok": False, "error": "需要 ?date=YYYY-MM-DD"})
            f = os.path.join(ed_dir(), d + ".json")
            if not os.path.exists(f):
                return self.send(404, {"ok": False, "error": f"{d} 没有报纸"})
            with EditionLock():
                ed = load_edition(d)
                if ed:
                    snapshot(ed, bot_name(self.headers.get("X-Bot")), "before-delete-edition")
                os.remove(f)
                idx = rebuild_index()
            return self.send(200, {"ok": True, "deleted": d, "editions": idx, "note": "已留快照，可用 /api/rollback 恢复"})
        self.send(404, {"ok": False, "error": "没有这个接口"})


# ---------------------------------------------------------------- JSON Schema
def schema():
    kinds = {S: {"type": ["string", "number"]}, L: {"type": "array", "minItems": 1}, O: {"type": "object"}, A: {}}
    blocks = []
    for t, fields in BLOCKS.items():
        props = {"type": {"const": t}, "id": {"type": "string", "pattern": ID_RE.pattern},
                 "span": {"type": "integer", "minimum": 1, "maximum": 12}, "rows": {"type": "integer", "minimum": 1, "maximum": 4}}
        props.update({k: kinds[v] for k, v in fields.items()})
        blocks.append({"title": t, "type": "object", "required": ["type", *fields], "properties": props})
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "晨報 · 一期报纸",
        "description": "各版块的全部可选字段见 CONTENT_GUIDE.md",
        "type": "object",
        "required": ["sections"],
        "properties": {
            "date": {"type": "string", "pattern": DATE_RE.pattern},
            "issue": {"type": "integer"},
            "updated": {"type": "string"},
            "editor": {"type": "string"},
            "colophon": {"type": "string"},
            "marketColors": {"enum": ["cn", "us"]},
            "paper": {"type": "object", "properties": {k: {"type": "string"} for k in ("name", "en", "motto", "city")}},
            "tldr": {"type": "array", "items": {"type": "string"}},
            "ticker": {"type": "array", "items": {"type": "object"}},
            "sections": {"type": "array", "minItems": 1, "items": {
                "type": "object", "required": ["name", "blocks"],
                "properties": {"id": {"type": "string", "pattern": ID_RE.pattern}, "name": {"type": "string"},
                               "en": {"type": "string"}, "note": {"type": "string"},
                               "blocks": {"type": "array", "minItems": 1, "items": {"oneOf": blocks}}}}},
        },
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--schema", action="store_true", help="输出 JSON Schema 后退出")
    ap.add_argument("--check", metavar="FILE", help="校验一个本地 JSON 文件后退出")
    ap.add_argument("--dev", metavar="SITE_DIR", help="本地开发：同时提供网站静态文件")
    ap.add_argument("--hash-password", action="store_true", help="从标准输入读密码，输出哈希（news-lock 用）")
    a = ap.parse_args()
    if a.hash_password:
        print(hash_password(sys.stdin.readline().rstrip("\n")))
        return
    global DEV_STATIC
    DEV_STATIC = a.dev
    if a.schema:
        print(json.dumps(schema(), ensure_ascii=False, indent=2))
        return
    if a.check:
        with open(a.check, encoding="utf-8") as f:
            errs, warns = validate(json.load(f))
        print(json.dumps({"ok": not errs, "errors": errs, "warnings": warns}, ensure_ascii=False, indent=2))
        sys.exit(1 if errs else 0)
    os.makedirs(ed_dir(), exist_ok=True)
    os.makedirs(os.path.join(DATA_DIR, "history"), exist_ok=True)
    print(f"newsbot 接口启动：{a.host}:{a.port}  root={ROOT}", flush=True)
    ThreadingHTTPServer((a.host, a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
