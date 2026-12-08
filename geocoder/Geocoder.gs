/**
 * TripKit 地點查詢服務（網站擁有者部署一次，給 Cloudflare 版用）
 *
 * Cloudflare 版的旅行沒有自己的 Google 試算表，地點座標原本用 OpenStreetMap 查，台灣的中文地名常常查錯。
 * 這個 Apps Script 用 Google 地圖服務（免費）幫它查，Worker 先問這裡，查不到或額度用完才改用 OpenStreetMap。
 *
 * 部署方式：
 *  1. 到 https://script.google.com 新增專案，命名為「TripKit 地點查詢」，把這個檔案整份貼上、儲存
 *  2. 左邊「專案設定」→ 指令碼屬性 → 新增屬性 KEY，值填 TripKit 給你的密鑰
 *  3. 上方函式選單選 testGeocoder → 執行，照畫面授權（要允許「連線到外部服務」，展開短網址用）
 *  4. 部署 → 新增部署作業 → 網頁應用程式：執行身分「我」、誰可以存取「所有人」→ 部署
 *  5. 把 /exec 網址交給 TripKit（存成 Worker 的 GOOGLE_GEO_URL）
 *
 * 請求：GET …/exec?key=密鑰&lang=ja&cc=JP&q=["地名或 Google 地圖連結", …]
 * 回應：{ ok: true, geo: { "查詢": { lat, lng, addr, cc } 或 null } }
 */

var MAX_PER_REQUEST = 15;

function doGet(e) {
  var p = (e && e.parameter) || {};
  var key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || p.key !== key) return out_({ ok: false, error: 'bad key' });
  var queries;
  try { queries = JSON.parse(p.q || '[]'); } catch (err) { return out_({ ok: false, error: 'bad q' }); }
  var lang = String(p.lang || 'zh-TW').slice(0, 10);
  var cc = String(p.cc || '').slice(0, 2).toLowerCase();
  var geo = {};
  (queries || []).slice(0, MAX_PER_REQUEST).forEach(function (q) {
    q = String(q || '').trim().slice(0, 500);
    if (!q || geo.hasOwnProperty(q)) return;
    try { geo[q] = /^https?:\/\//i.test(q) ? lookupLink_(q, lang, cc) : lookupText_(q, lang, cc); }
    catch (err) { geo[q] = null; }
  });
  return out_({ ok: true, geo: geo });
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function geocoder_(lang, cc) {
  var g = Maps.newGeocoder().setLanguage(lang || 'zh-TW');
  if (cc) g.setRegion(cc); // 偏向旅行所在的國家
  return g;
}

function pack_(r) {
  var cc = '';
  (r.address_components || []).forEach(function (c) { if ((c.types || []).indexOf('country') >= 0) cc = c.short_name; });
  return { lat: r.geometry.location.lat, lng: r.geometry.location.lng, addr: r.formatted_address, cc: cc };
}

/** 地名、地址 → 座標 */
function lookupText_(q, lang, cc) {
  var r = geocoder_(lang, cc).geocode(q);
  if (r.status !== 'OK' || !r.results.length) return null;
  var res = pack_(r.results[0]);
  // 指定了國家但結果跑到別國，當作沒查到（讓 Worker 改用別的方法）
  if (cc && res.cc && res.cc.toLowerCase() !== cc) return null;
  return res;
}

/** Google 地圖連結 → 座標：短網址先展開；網址裡有座標就反查地址，沒有就用網址裡的地名查 */
function lookupLink_(url, lang, cc) {
  var u = url;
  for (var hop = 0; hop < 6; hop++) {
    var host = (/^https?:\/\/([^/?#]+)/i.exec(u) || [])[1] || '';
    if (host === 'consent.google.com') { var c = /[?&]continue=([^&]+)/.exec(u); if (c) { u = decodeURIComponent(c[1]); continue; } }
    if (!/(^|\.)goo\.gl$|^g\.co$/.test(host)) break;
    var resp = UrlFetchApp.fetch(u, { followRedirects: false, muteHttpExceptions: true });
    var loc = resp.getHeaders()['Location'] || resp.getHeaders()['location'];
    if (!loc) break;
    u = loc;
  }
  var full = u;
  try { full = decodeURIComponent(u.replace(/\+/g, ' ')); } catch (err) {}
  var n = '(-?\\d{1,3}(?:\\.\\d+)?)';
  var m = new RegExp('!3d' + n + '!4d' + n).exec(full)
    || new RegExp('[?&](?:q|query|ll|center|destination|daddr|sll)=' + n + ',\\s*' + n).exec(full)
    || new RegExp('@' + n + ',' + n).exec(full);
  var place = ((/\/place\/([^/@?]+)/.exec(full) || [])[1]) || ((/[?&](?:q|query|destination)=([^&]+)/.exec(full) || [])[1]) || '';
  if (m) {
    var lat = Number(m[1]), lng = Number(m[2]);
    var res = { lat: lat, lng: lng, addr: place, cc: '' };
    var g = geocoder_(lang, '').reverseGeocode(lat, lng);
    if (g.status === 'OK' && g.results.length) { var p = pack_(g.results[0]); res.addr = p.addr; res.cc = p.cc; }
    return res;
  }
  if (place && !/^https?:/i.test(place)) return lookupText_(place, lang, cc) || lookupText_(place, lang, '');
  return null;
}

/** 部署前先在編輯器執行一次：完成授權（含「連線到外部服務」），也確認查得到 */
function testGeocoder() {
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, ['https://www.googleapis.com/auth/script.external_request']);
  Logger.log('密鑰：' + (PropertiesService.getScriptProperties().getProperty('KEY') ? '已設定' : '⚠️ 還沒設定 KEY'));
  Logger.log('文字：' + JSON.stringify(lookupText_('內灣老街', 'zh-TW', 'tw')));
  Logger.log('短網址：' + JSON.stringify(lookupLink_('https://maps.app.goo.gl/JpKWGKEtDpNhBCNy8?g_st=ic', 'zh-TW', 'tw')));
}
