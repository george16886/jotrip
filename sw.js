// 離線用：先走網路，失敗才拿快取（所以每次部署後都會拿到最新版）
// 只刪自己的舊快取：同一個網域（george16886.github.io）還有別的網站，不能動到它們的快取
const CACHE = 'jotrip-shell-v1';
const SHELL = ['./', 'index.html', 'help.html', 'styles.css', 'app.js', 'demo.js', 'worker/src/template.js', 'worker/src/ops.js', 'worker/src/packlist.js', 'worker/src/phrases.js', 'share.js', 'print.js', 'icons.js', 'scene.js', 'scene.css', 'ehon.css', 'pixel.css', 'sketch.css', 'hand.css', 'gogh.css', 'config.js', 'icon.svg', 'icon-spring.svg', 'icon-summer.svg', 'icon-autumn.svg', 'icon-winter.svg', 'apple-touch-icon.png', 'icon-512.png', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && /^(tripkit|jotrip)-shell-/.test(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Apps Script、天氣等外部請求不處理
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }) // 一律跟伺服器確認，避免瀏覽器快取拿到舊檔
      .then((res) => {
        // ?trip= 不同但檔案相同，用不含查詢字串的網址存一份就好
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(url.origin + url.pathname, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
