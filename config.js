// TripKit 共用設定（網站擁有者才需要改；一般使用者完全不用動）
window.TRIP_CONFIG = {
  // 範本試算表的「建立副本」連結：https://docs.google.com/spreadsheets/d/<範本 ID>/copy
  TEMPLATE_COPY_URL: 'https://docs.google.com/spreadsheets/d/10skWOV1EtpOV-quebhMIMwnrgTXvdBTGd9nTiXMSAdE/copy',

  // 首頁「看範例」用的旅行代號（某一份已部署的試算表的部署 ID），留空就不顯示
  DEMO_TRIP: '',

  // 網頁開著時每隔幾分鐘自動抓一次試算表（編輯中不會抓）
  REFRESH_MINUTES: 3,

  // 頁首場景：'auto' 依第一天的日期和地點自動選季節，也可以直接指定 'winter'、'spring'、'summer'、'autumn'
  SCENE: 'auto',
};

/* 每一趟旅行就是一份試算表的 Apps Script 網頁應用程式。
 * 網址帶 ?trip=<部署 ID>（或整個 …/exec 網址），沒帶就用這支手機上次開的那一趟。 */
(function (C) {
  var LAST = 'tk-last-trip';
  var raw = '';
  try { raw = new URLSearchParams(location.search).get('trip') || ''; } catch (e) {}
  raw = raw.trim();
  var fromUrl = !!raw;
  if (!raw) try { raw = localStorage.getItem(LAST) || ''; } catch (e) {}
  var api = '', id = '';
  // 完整網址：只接受 script.google.com 的 /exec（含 Google Workspace 的 /a/macros/網域/）
  var m = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/([\w-]{20,})\/exec\/?$/.exec(raw);
  if (m) { api = raw.replace(/\/$/, ''); id = m[1]; }
  else if (/^[\w-]{20,}$/.test(raw)) { id = raw; api = 'https://script.google.com/macros/s/' + id + '/exec'; }
  if (api) {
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
  C.APPS_SCRIPT_URL = api;
  // 每一趟旅行的手機暫存（快取、密碼、行李打勾…）分開放
  C.NS = 'tk:' + (id ? id.slice(-16) : 'none') + ':';
  C.forgetTrip = function () { try { localStorage.removeItem(LAST); } catch (e) {} };
  // 連到同網站其他頁面時帶著旅行代號
  C.withTrip = function (href) {
    if (!C.TRIP_PARAM) return href;
    var i = href.indexOf('#'), base = i < 0 ? href : href.slice(0, i), hash = i < 0 ? '' : href.slice(i);
    return base + (base.indexOf('?') < 0 ? '?' : '&') + 'trip=' + encodeURIComponent(C.TRIP_PARAM) + hash;
  };
})(window.TRIP_CONFIG);
