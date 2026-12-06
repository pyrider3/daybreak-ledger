/* 晨報 · Service Worker：离线也能读最近看过的报纸 */
const CACHE = "morning-v11";
const PRECACHE = ["./", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// 被跳转到登录页的响应（没登录 / 登录过期）不缓存
const put = (req, res) => { if (res && !res.redirected && (res.ok || res.type === "opaque")) caches.open(CACHE).then((c) => c.put(req, res)); };

// 网络优先：报纸内容、页面本身——有网拿最新，没网用缓存
const networkFirst = async (req, opts) => {
  try { const res = await fetch(req); put(req, res.clone()); return res; }
  catch { return (await caches.match(req, opts)) || (await caches.match("./")) || Response.error(); }
};
// 先用缓存、后台更新：样式、脚本、图片、字体
const staleWhileRevalidate = async (req) => {
  const hit = await caches.match(req);
  const net = fetch(req).then((res) => { put(req, res.clone()); return res; }).catch(() => hit);
  return hit || net;
};

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.includes("/api/") || url.pathname.endsWith("/login")) return; // 接口和登录页永远走网络
    if (req.mode === "navigate") return e.respondWith(networkFirst(req, { ignoreSearch: true }));
    if (url.pathname.includes("/editions/")) return e.respondWith(networkFirst(req));
    if (/\.(mp4|webm|mp3|m4a|ogg|wav)$/.test(url.pathname)) return; // 音视频需要分段加载，交给浏览器
    return e.respondWith(staleWhileRevalidate(req));
  }
  if (/fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net/.test(url.host)) e.respondWith(staleWhileRevalidate(req));
});
