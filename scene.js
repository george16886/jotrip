/* 頁首場景：依旅遊地點和季節換背景、飄落物、山丘、吉祥物（網站和使用說明頁共用）
 *
 * config.js 的 SCENE：
 *   'auto'（預設）→ 看第一天的日期和「區域」查到的座標決定季節
 *                   北半球 12–2 月冬、3–5 春、6–8 夏、9–11 秋；南半球相反；熱帶（緯度 23.5° 內）一律夏天
 *   'winter' / 'spring' / 'summer' / 'autumn' → 直接指定
 */
(function () {
  var SCENES = {
    winter: { mascot: 'snowman', color: '#16324f' },
    spring: { mascot: 'sakura', color: '#8f3d68' },
    summer: { mascot: 'kakigori', color: '#0d5f8f' },
    autumn: { mascot: 'momiji', color: '#7a2f14' },
  };
  var BY_MONTH = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

  function latOf(region, places) {
    region = String(region || '');
    var parts = region.split(/->|→/), last = parts[parts.length - 1], k;
    for (k in places) if (last.indexOf(k) >= 0) return places[k][0];
    for (k in places) if (region.indexOf(k) >= 0) return places[k][0];
    return null;
  }

  /** 從試算表資料找出第一天的日期，和第一個對得到座標的「區域」緯度 */
  function tripInfo(data) {
    var rows = (((data || {}).sheets || {})['行程表'] || {}).rows || [];
    var head = rows[0] || [], first = -1, date = null;
    for (var c = 1; c < head.length && first < 0; c++) {
      var m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec((head[c] && head[c].v) || '');
      if (m) { first = c; date = new Date(+m[1], +m[2] - 1, +m[3]); }
    }
    var lat = null, places = (window.TRIP_CONFIG || {}).PLACES || {};
    for (var r = 0; r < rows.length && lat === null; r++) {
      var row = rows[r];
      if (!row || !row[0] || String(row[0].v).trim() !== '區域') continue;
      for (var c2 = Math.max(first, 1); c2 < row.length && lat === null; c2++) {
        var v = row[c2] && row[c2].v;
        // 網站會用地理編碼查座標（window.tripLatOf）；沒有的話（例如使用說明頁）用 config.js 的 PLACES
        lat = window.tripLatOf ? window.tripLatOf(v) : latOf(v, places);
      }
    }
    return { date: date, lat: lat };
  }

  function pick(data) {
    var want = String((window.TRIP_CONFIG || {}).SCENE || 'auto').toLowerCase();
    if (SCENES[want]) return want;
    var t = tripInfo(data);
    if (!t.date) return document.documentElement.dataset.scene || 'winter';
    if (t.lat !== null && Math.abs(t.lat) < 23.5) return 'summer';
    var m = t.date.getMonth();
    if (t.lat !== null && t.lat < 0) m = (m + 6) % 12;
    return BY_MONTH[m];
  }

  /** 套用場景；資料還沒載入時傳 null，會先用冬天（或維持目前的場景） */
  window.applyScene = function (data) {
    var s = pick(data), root = document.documentElement;
    if (root.dataset.scene === s) return s;
    root.dataset.scene = s;
    root.dataset.sceneColor = SCENES[s].color;
    var meta = document.querySelector('meta[name="theme-color"]');
    // 經典以外的主題，網址列顏色交給 app.js 的 applyTheme
    if (meta && !document.body.matches('.theme-ehon, .theme-pixel, .theme-sketch, .theme-hand, .theme-gogh')) meta.setAttribute('content', SCENES[s].color);
    var icon = (window.ICONS || {})[SCENES[s].mascot] || '';
    document.querySelectorAll('[data-scene-mascot]').forEach(function (el) { el.innerHTML = icon; });
    // 分頁小圖示也跟著季節換（icon-spring.svg…，tools/make_icons.js 產生）；主畫面圖示固定用 icon.svg
    var fav = document.querySelector('link[rel="icon"]');
    if (fav) fav.setAttribute('href', 'icon-' + s + '.svg');
    return s;
  };
})();
