// JoTrip 共用設定（網站擁有者才需要改；一般使用者完全不用動）

// iOS 15.0～15.3 沒有 Array.prototype.at（網頁用到 .at(-1)）
if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', { configurable: true, writable: true, value: function (i) {
    i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this[i];
  } });
}
window.TRIP_CONFIG = {
  // 範本試算表的「建立副本」連結：https://docs.google.com/spreadsheets/d/<範本 ID>/copy
  TEMPLATE_COPY_URL: 'https://docs.google.com/spreadsheets/d/10skWOV1EtpOV-quebhMIMwnrgTXvdBTGd9nTiXMSAdE/copy',

  // Cloudflare 版後端（worker/）的網址：網站上直接建立旅行，不用 Google 試算表。留空就只能用 Google 試算表
  CF_API: 'https://tripkit-api.tripkit.workers.dev',

  // Cloudflare Turnstile 人機驗證的 site key（選用；Worker 要設 TURNSTILE_SECRET）
  TURNSTILE_SITEKEY: '0x4AAAAAAGmdXrrguITO9aRu',

  // 首頁「先看範例旅行」：false 就不顯示（範例旅行完全在瀏覽器裡跑，網址是 ?demo，不需要後端）
  DEMO: true,

  // Cloudflare Web Analytics 的 token（看首頁、說明頁有多少人來），留空就不載入。
  // 只在網址沒有旅行代號的頁面載入（首頁、說明頁、範例旅行），旅行代號不會送出去
  CF_BEACON: 'a33c2ca0280246a8b47e3b6a3cb4d854',

  // 網頁最下方的贊助連結（Buy Me a Coffee、Ko-fi、Portaly…），留空就不顯示
  SPONSOR_URL: 'https://portaly.cc/george16886/support',
  SPONSOR_TEXT: '☕ 喜歡 JoTrip 嗎？請作者喝杯咖啡',

  // 行程共享平台的 API（createjotrip.com）：「更多」頁出現「分享到 createjotrip.com」。留空就不顯示（範例旅行也不顯示）
  SHARE_API: 'https://createjotrip.com/api',

  // 網頁開著時每隔幾分鐘自動抓一次試算表（編輯中不會抓）
  REFRESH_MINUTES: 3,

  // 頁首場景：'auto' 依第一天的日期和地點自動選季節，也可以直接指定 'winter'、'spring'、'summer'、'autumn'
  SCENE: 'auto',
};

/* 每一趟旅行有自己的旅行代號，網址帶 ?trip=…，沒帶就用這支手機上次開的那一趟：
 *   12 碼英數字           → Cloudflare 版（CF_API/api/t/<代號>）
 *   20 碼以上（AKfy…）     → Google 試算表的 Apps Script 部署 ID
 *   整個 …/exec 網址       → Google 試算表（Google Workspace 帳號會用到） */
(function (C) {
  var LAST = 'tk-last-trip';
  var raw = '';
  try { raw = new URLSearchParams(location.search).get('trip') || ''; } catch (e) {}
  raw = raw.trim();
  var fromUrl = !!raw;
  // ?new：打開首頁（建立新旅行），不要自動進上次那一趟
  var wantNew = false;
  try { wantNew = new URLSearchParams(location.search).has('new'); } catch (e) {}
  // ?import=公開行程代號&day=第幾天：從 createjotrip.com 複製一天，顯示接收畫面，不打開上次那趟
  var imp = null;
  try {
    var q = new URLSearchParams(location.search);
    if (q.has('import')) {
      var iid = q.get('import') || '', iday = Number(q.get('day'));
      imp = /^[A-Za-z0-9]{12}$/.test(iid) && Number.isInteger(iday) && iday >= 1 && iday <= 60 ? { id: iid, day: iday } : { bad: true };
      wantNew = true; raw = '';
    }
  } catch (e) {}
  C.IMPORT = imp;
  if (!raw && !wantNew) try { raw = localStorage.getItem(LAST) || ''; } catch (e) {}
  // ?demo：範例旅行（demo.js 在瀏覽器裡假裝成 Cloudflare 後端，改了不會存）
  var demo = false;
  try { demo = C.DEMO !== false && new URLSearchParams(location.search).has('demo'); } catch (e) {}
  if (demo) { raw = ''; fromUrl = true; }
  var api = '', id = '';
  // 完整網址：只接受 script.google.com 的 /exec（含 Google Workspace 的 /a/macros/網域/）
  var m = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/([\w-]{20,})\/exec\/?$/.exec(raw);
  var backend = '';
  if (m) { api = raw.replace(/\/$/, ''); id = m[1]; backend = 'gas'; }
  else if (/^[\w-]{20,}$/.test(raw)) { id = raw; api = 'https://script.google.com/macros/s/' + id + '/exec'; backend = 'gas'; }
  else if (/^[A-Za-z0-9]{12}$/.test(raw) && C.CF_API) { id = raw; api = C.CF_API.replace(/\/$/, '') + '/api/t/' + id; backend = 'cf'; }
  if (demo) { api = 'demo:trip'; id = 'demo'; backend = 'cf'; }
  if (api && !demo) {
    try { localStorage.setItem(LAST, raw); } catch (e) {}
    // 網址列一律帶著旅行代號，直接複製網址列分享給朋友也能用
    if (!fromUrl) try {
      var u = new URL(location.href);
      u.searchParams.set('trip', raw);
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    } catch (e) {}
  }
  C.TRIP_ID = id;
  C.TRIP_PARAM = api ? raw : '';
  C.APPS_SCRIPT_URL = api; // 兩種後端的讀寫格式一樣，沿用這個名字
  C.BACKEND = backend;
  C.IS_DEMO = demo;
  // 每一趟旅行的手機暫存（快取、密碼、行李打勾…）分開放
  C.NS = 'tk:' + (id ? id.slice(-16) : 'none') + ':';
  C.forgetTrip = function () { try { localStorage.removeItem(LAST); } catch (e) {} };
  // 連到同網站其他頁面時帶著旅行代號
  C.withTrip = function (href) {
    if (!C.TRIP_PARAM && !demo) return href;
    var i = href.indexOf('#'), base = i < 0 ? href : href.slice(0, i), hash = i < 0 ? '' : href.slice(i);
    return base + (base.indexOf('?') < 0 ? '?' : '&') + (demo ? 'demo' : 'trip=' + encodeURIComponent(C.TRIP_PARAM)) + hash;
  };
})(window.TRIP_CONFIG);

/* 流量統計：只在沒有旅行代號的頁面、而且是正式網站才載入。
 * 打開旅行一定是整頁換網址（./?trip=…），所以載入過的頁面之後也不會出現旅行代號 */
(function (C) {
  if (!C.CF_BEACON || C.TRIP_PARAM || !/\.github\.io$/.test(location.hostname)) return;
  var s = document.createElement('script');
  s.defer = true;
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.setAttribute('data-cf-beacon', JSON.stringify({ token: C.CF_BEACON, spa: false }));
  document.head.appendChild(s);
})(window.TRIP_CONFIG);
