/**
 * JoTrip：試算表上方的「🧳 旅行網頁」選單。
 *
 *  🚀 建立旅行網頁   填旅行名稱、日期、成員、城市、編輯密碼 → 建好分頁 → 同一個視窗帶著發布 → 給分享網址
 *  🔗 取得分享網址   之後要再拿網址用
 *
 * 為什麼發布要手動：從試算表裡呼叫 Apps Script API 自動部署，需要在這個程式的 Google Cloud 專案啟用 API，
 * 但複製試算表時 Google 自動建立的預設專案，一般使用者沒辦法啟用（會出現 "Apps Script API has not been used in project…"）。
 *
 * 網站擁有者：做範本時在編輯器執行一次 tkMakeTemplate，會建好「👋 開始」說明頁。
 */

// JoTrip 網站的網址（大家共用的那個網站）
var TK_SITE = 'https://george16886.github.io/jotrip/';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🧳 旅行網頁')
    .addItem('🚀 建立旅行網頁', 'tkShowSetup')
    .addItem('🔗 取得分享網址', 'tkShowShare')
    .addSeparator()
    .addItem('更改編輯密碼', 'tkChangePassword')
    .addItem('重新發布（網址失效時）', 'tkShowManual')
    .addToUi();
  var ss = SpreadsheetApp.getActive();
  if (!ss.getSheetByName('行程表')) ss.toast('點上方選單「🧳 旅行網頁 → 🚀 建立旅行網頁」', '👋 歡迎使用 JoTrip', 20);
}

/* ---------- 共用：對話框外觀 ---------- */

function tkDialog_(body, title, height, data) {
  var html = '<!DOCTYPE html><html><head><base target="_blank"><meta charset="utf-8"><style>' +
    'body{font-family:-apple-system,"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#1c2b3a;font-size:14px;line-height:1.6;margin:0;padding:4px 2px}' +
    'label{display:block;font-weight:700;margin:10px 0 3px}label small{font-weight:400;color:#6b7c8f}' +
    'input,textarea,select{width:100%;box-sizing:border-box;border:1px solid #c9d6e3;border-radius:8px;padding:7px 9px;font:inherit}' +
    'textarea{height:52px;resize:vertical}.row{display:flex;gap:10px}.row>div{flex:1}' +
    '.btn{display:inline-block;background:#16324f;color:#fff;border:0;border-radius:999px;padding:9px 18px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none}' +
    '.btn.red{background:#e2574c}.btn.ghost{background:#eef4fa;color:#16324f}.btn:disabled{opacity:.5}' +
    '.actions{margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}' +
    '.msg{margin-top:10px;padding:8px 10px;border-radius:8px;display:none}.msg.err{display:block;background:#fdeceb;color:#a32d22}.msg.ok{display:block;background:#e6f6ee;color:#16603e}' +
    'ol{padding-left:1.3em;margin:6px 0}li{margin:5px 0}.key{background:#eef4fa;border:1px solid #dce8f3;border-radius:6px;padding:0 6px;white-space:nowrap}' +
    '.tip{background:#fff8e1;border-radius:8px;padding:8px 10px;margin:10px 0;font-size:13px}.link{word-break:break-all;background:#eef4fa;border-radius:8px;padding:8px 10px;font-weight:700}' +
    '.done{background:#e6f6ee;color:#16603e;border-radius:8px;padding:6px 10px;margin:0 0 8px;font-weight:700}' +
    '.cf-dates{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center}.cf-arrow{color:#6b7c8f}' +
    '.cf-date{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;border:1px solid #c9d6e3;background:#fff;border-radius:10px;padding:6px 10px;font:inherit;color:#16324f;cursor:pointer}' +
    '.cf-date small{color:#6b7c8f;font-size:12px}.cf-date b{white-space:nowrap}.cf-date.active{outline:2px solid #2f80c9}' +
    '.cal{border:1px solid #dde6ef;border-radius:12px;padding:8px;margin-top:8px}.cal[hidden]{display:none}' +
    '.cal-head{display:flex;align-items:center;justify-content:space-between}.cal-nav{width:32px;height:32px;border-radius:50%;background:#eef4fa;color:#16324f;border:0;font-size:18px;cursor:pointer}' +
    '.cal-hint{margin:4px 0 6px;display:flex;align-items:center;justify-content:center;gap:6px}' +
    '.cal-step{display:inline-flex;align-items:center;gap:5px;padding:2px 9px 2px 3px;border-radius:999px;background:#eef4fa;color:#6b7c8f;font-size:12px;font-weight:700}' +
    '.cal-step i{width:17px;height:17px;border-radius:50%;background:#c9d6e3;color:#fff;font-style:normal;font-size:11px;display:inline-flex;align-items:center;justify-content:center}' +
    '.cal-step.on{background:#16324f;color:#fff}.cal-step.on i{background:#f6c453;color:#16324f}.cal-step.done i{background:#6fbf8e}' +
    '.cal-step-line{width:14px;height:2px;border-radius:1px;background:#c9d6e3}' +
    '.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);row-gap:2px;text-align:center}.cal-w{font-size:12px;color:#6b7c8f}' +
    '.cal-day{height:32px;border:0;background:none;font:inherit;color:#1c2b3a;cursor:pointer;border-radius:8px}.cal-day:hover{background:#eef4fa}' +
    '.cal-day.today{font-weight:800;text-decoration:underline}.cal-day.in-range{background:#e3f0fb;border-radius:0}' +
    '.cal-day.sel-start,.cal-day.sel-end{background:#16324f;color:#fff;font-weight:700}.cal-day.sel-start{border-radius:8px 0 0 8px}.cal-day.sel-end{border-radius:0 8px 8px 0}.cal-day.sel-start.sel-end{border-radius:8px}' +
    '.more{margin-top:12px;border:1px solid #dde6ef;border-radius:12px;padding:8px 12px}.more summary{cursor:pointer;font-weight:700;color:#16324f}.more select{background:#fff}' +
    '</style></head><body>' + body +
    '<script>window.TK=' + JSON.stringify(data || {}).replace(/</g, '\\u003c') + ';(' + tkClient_.toString() + ')();</script></body></html>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(470).setHeight(height || 520), title);
}

function tkEsc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

/**
 * 對話框裡（瀏覽器端）執行的程式。寫成一般函式再用 toString() 放進對話框，不用處理字串跳脫。
 * 這個函式不會在伺服器端執行。
 */
function tkClient_() {
  var $ = function (id) { return document.getElementById(id); };
  var TK = window.TK || {};
  var run = function (fn, arg, ok, fail) {
    google.script.run.withSuccessHandler(ok).withFailureHandler(function (e) { fail(String((e && e.message) || e).replace(/^Error:\s*/, '')); })[fn](arg);
  };
  var err = function (msg) { $('m').className = 'msg err'; $('m').textContent = msg; };
  function showShare(url) {
    $('main').innerHTML = '<p>🎉 完成！把這個網址傳到 LINE 群組，大家就能一起看行程、記帳：</p>' +
      '<p class="link" id="l"></p>' +
      '<div class="actions"><button class="btn red" id="cp">複製網址</button><a class="btn ghost" id="open">打開看看 ↗</a><span id="c"></span></div>' +
      '<p class="tip">💡 編輯密碼記得私下告訴朋友（網頁上記帳、修改時要輸入一次）。<br>之後要再拿網址：選單「🧳 旅行網頁 → 🔗 取得分享網址」。</p>';
    $('m').className = 'msg';
    $('l').textContent = url;
    $('open').href = url;
    $('cp').onclick = function () {
      var done = function () { $('c').textContent = '✓ 已複製'; };
      var fb = function () { var r = document.createRange(); r.selectNodeContents($('l')); var s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy'); done(); };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, fb); else fb();
    };
  }
  // 發布步驟：在 Apps Script 按「部署」，把 /exec 網址貼回來
  function showDeploy(justCreated) {
    $('main').innerHTML = (justCreated ? '<p class="done">✅ 行程、記帳、美食景點…分頁都建好了</p>' : '') +
      '<p><b>最後一步：發布成網頁</b>（只要做一次，大約 1 分鐘）</p><ol>' +
      '<li><a class="btn ghost" id="ed">打開 Apps Script ↗</a></li>' +
      '<li>右上角藍色 <span class="key">部署</span> → <span class="key">新增部署作業</span></li>' +
      '<li>「選取類型」旁的齒輪 ⚙️ → <span class="key">網頁應用程式</span></li>' +
      '<li>確認 執行身分：<b>我</b>、誰可以存取：<b>所有人</b> → <span class="key">部署</span></li>' +
      '<li>要求授權就按 <span class="key">授予存取權</span> → 選帳號 → <span class="key">進階</span> → <span class="key">前往（不安全）</span> → <span class="key">允許</span></li>' +
      '<li>按網頁應用程式網址下面的 <span class="key">複製</span>，貼到這裡：</li></ol>' +
      '<input id="u" placeholder="https://script.google.com/macros/s/…/exec">' +
      '<div class="actions"><button class="btn red" id="save">完成，取得分享網址</button></div>';
    $('ed').href = TK.editor;
    $('u').value = TK.guess || '';
    var u = $('u'), save = $('save');
    var go = function () {
      save.disabled = true;
      run('tkSaveUrl', u.value, showShare, function (msg) { save.disabled = false; err(msg); });
    };
    save.onclick = go;
    // 貼上就直接送出
    u.addEventListener('paste', function () { setTimeout(function () { if (/\/exec\/?\s*$/.test(u.value)) go(); }, 50); });
  }
  var f = $('f');
  // 天數：出發日和回程日自動算（含頭尾），顯示「共 5 天 4 夜」
  var iso = function (t) { var d = new Date(t); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
  function daysOf() {
    var a = new Date(f.start.value + 'T00:00'), b = new Date(f.end.value + 'T00:00');
    return isNaN(a) || isNaN(b) ? 0 : Math.round((b - a) / 864e5) + 1;
  }
  // 日期：自己畫的日曆，先點出發日、再點回程日，點完自動收起來（跟 JoTrip 網站的建立表單一樣）
  var WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  var picking = null, month = null, lastDays = 5;
  function label(v) { var d = new Date(v + 'T00:00'); return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + '（' + WEEK[d.getDay()] + '）'; }
  function showDays() {
    var n = daysOf(), out = $('days');
    out.style.color = n >= 1 && n <= 60 ? '#16324f' : '#c0392b';
    out.textContent = n >= 1 && n <= 60 ? '🗓️ 共 ' + n + ' 天' + (n > 1 ? ' ' + (n - 1) + ' 夜' : '（當天來回）') : n > 60 ? '最多 60 天' : '回程日要在出發日之後';
    document.querySelectorAll('.cf-date').forEach(function (b) {
      b.querySelector('b').textContent = label(f[b.dataset.pick].value);
      b.classList.toggle('active', picking === b.dataset.pick);
    });
  }
  function drawCal() {
    var cal = $('cal');
    cal.hidden = !picking;
    if (!picking) return;
    var s0 = f.start.value, e0 = f.end.value, y = month.getFullYear(), m = month.getMonth();
    var first = new Date(y, m, 1).getDay(), last = new Date(y, m + 1, 0).getDate(), today = iso(Date.now());
    var html = '<div class="cal-head"><button type="button" class="cal-nav" data-k="-1">‹</button><b>' + y + ' 年 ' + (m + 1) + ' 月</b><button type="button" class="cal-nav" data-k="1">›</button></div>' +
      '<p class="cal-hint"><span class="cal-step ' + (picking === 'start' ? 'on' : 'done') + '"><i>1</i>出發日</span><span class="cal-step-line"></span>' +
      '<span class="cal-step ' + (picking === 'end' ? 'on' : '') + '"><i>2</i>回程日</span></p><div class="cal-grid">' +
      WEEK.map(function (w) { return '<span class="cal-w">' + w + '</span>'; }).join('');
    for (var i = 0; i < first; i++) html += '<span></span>';
    for (var d = 1; d <= last; d++) {
      var v = iso(new Date(y, m, d).getTime());
      var cls = ['cal-day', v === s0 ? 'sel-start' : '', v === e0 ? 'sel-end' : '', v > s0 && v < e0 ? 'in-range' : '', v === today ? 'today' : ''].join(' ');
      html += '<button type="button" class="' + cls + '" data-d="' + v + '">' + d + '</button>';
    }
    cal.innerHTML = html + '</div>';
    cal.querySelectorAll('.cal-nav').forEach(function (b) { b.onclick = function () { month = new Date(y, m + Number(b.dataset.k), 1); drawCal(); }; });
    cal.querySelectorAll('.cal-day').forEach(function (b) { b.onclick = function () { pickDay(b.dataset.d); }; });
  }
  function shift(v) { return iso(new Date(v + 'T00:00').getTime() + (lastDays - 1) * 864e5); }
  function pickDay(v) {
    if (picking === 'start' || v < f.start.value) {
      // 選出發日（或回程點到出發日之前）：回程日先照原本的天數往後排，接著選回程日
      f.start.value = v; f.end.value = shift(v); picking = 'end';
    } else {
      f.end.value = v; lastDays = daysOf(); picking = null; // 兩個都選好了，收起來
    }
    showDays(); drawCal(); fillTitle();
  }
  // 旅行名稱：依目的地和日期自動產生（跟網站一樣）；自己改過就不再覆蓋，清空會恢復自動
  function autoTitle(region, startIso) {
    var short = function (p) {
      return p.replace(/^(日本|韓國|南韓|泰國|中國|台灣|臺灣)\s*(?=\S)/, '').replace(/^北海道\s*(?=\S)/, '').replace(/^東京都$/, '東京').replace(/^(.{2,})[市縣县]$/, '$1');
    };
    var parts = String(region || '').split(/->|→|、|,|，|\//).map(function (x) { return short(x.trim()); }).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    if (!parts.length) return '';
    var d = new Date(startIso + 'T00:00');
    if (isNaN(d)) return parts.join('・') + '之旅';
    var m = d.getMonth() + 1;
    var emoji = m >= 3 && m <= 5 ? '🌸' : m >= 6 && m <= 8 ? '🏖️' : m >= 9 && m <= 11 ? '🍁' : '❄️';
    return emoji + d.getFullYear() + ' ' + parts.join('・') + '之旅';
  }
  function fillTitle() { if (f && !f.title.dataset.dirty) f.title.value = autoTitle(f.region.value, f.start.value); }
  if (f) {
    // 記帳貨幣預設：看電腦的時區（跟網站一樣）
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (x) {}
    var hit = (TK.tzCur || []).filter(function (x) { return new RegExp(x[0]).test(tz); })[0];
    f.currency.value = hit ? hit[1] : 'TWD';
    f.title.addEventListener('input', function () { if (f.title.value.trim()) f.title.dataset.dirty = '1'; else { delete f.title.dataset.dirty; fillTitle(); } });
    f.region.addEventListener('input', fillTitle);
    document.querySelectorAll('.cf-date').forEach(function (b) {
      b.onclick = function () {
        if (picking === b.dataset.pick) { picking = null; } else {
          picking = b.dataset.pick;
          var d = new Date(f[picking].value + 'T00:00');
          month = new Date(d.getFullYear(), d.getMonth(), 1);
        }
        showDays(); drawCal();
      };
    });
    showDays();
  }
  if (f) f.onsubmit = function (e) {
    e.preventDefault();
    var n = daysOf();
    if (!(n >= 1 && n <= 60)) { err(n > 60 ? '旅行最多 60 天' : '回程日要在出發日之後'); return; }
    var d = { title: f.title.value, start: f.start.value, days: n, region: f.region.value, people: f.people.value, password: f.password.value, sample: f.sample.checked,
      theme: f.theme.value, currency: f.currency.value, pack: f.pack.value };
    $('b').disabled = true;
    $('w').textContent = '建立中，大約 20 秒…';
    $('m').className = 'msg';
    run('tkSetup', d, function () { showDeploy(true); }, function (msg) { $('b').disabled = false; $('w').textContent = ''; err(msg); });
  };
  if (TK.mode === 'deploy') showDeploy(false);
  if (TK.mode === 'share') showShare(TK.share);
}

/* ---------- 🚀 建立旅行網頁 ---------- */

// 「更多選項」的選單，跟網站的建立表單（app.js 的 createTripForm）一樣；tools/test.js 會檢查兩邊有沒有對上
var TK_THEMES = [['經典', '經典（藍色）'], ['繪本風', '繪本風（粉彩、圓體字）'], ['像素風', '像素風（深藍夜空、像素字）'],
  ['素描風', '素描風（鉛筆線條、黑白、麥克筆字）'], ['手繪風', '手繪風（藍天白雲、水彩、圓體字）'], ['梵谷風', '梵谷風（星空漩渦、鈷藍和鉻黃）']];
// 記帳貨幣：[代碼, 符號, 名稱]
var TK_CURRENCIES = [
  ['TWD', 'NT$', '台幣'], ['HKD', 'HK$', '港幣'], ['MOP', 'MOP$', '澳門幣'], ['CNY', '¥', '人民幣'], ['SGD', 'S$', '新幣'],
  ['MYR', 'RM', '令吉'], ['JPY', '¥', '日圓'], ['KRW', '₩', '韓元'], ['THB', '฿', '泰銖'], ['PHP', '₱', '披索'],
  ['IDR', 'Rp', '印尼盾'], ['VND', '₫', '越南盾'], ['INR', '₹', '盧比'], ['AUD', 'A$', '澳幣'], ['NZD', 'NZ$', '紐幣'],
  ['USD', 'US$', '美元'], ['CAD', 'C$', '加幣'], ['GBP', '£', '英鎊'], ['EUR', '€', '歐元'], ['CHF', 'CHF', '瑞士法郎'],
  ['SEK', 'kr', '瑞典克朗'], ['NOK', 'kr', '挪威克朗'], ['DKK', 'kr', '丹麥克朗'], ['ISK', 'kr', '冰島克朗'], ['CZK', 'Kč', '克朗'],
  ['HUF', 'Ft', '福林'], ['PLN', 'zł', '茲羅提'], ['TRY', '₺', '里拉'], ['AED', 'AED', '迪拉姆'], ['MXN', 'MX$', '披索']];
// 記帳貨幣的預設：看電腦的時區，認不出來就是台幣
var TK_TZ_CUR = [
  ['^Asia/(Taipei)$', 'TWD'],
  ['^Asia/Hong_Kong$', 'HKD'],
  ['^Asia/Macau$', 'MOP'],
  ['^Asia/(Shanghai|Chongqing|Harbin|Urumqi)$', 'CNY'],
  ['^Asia/Singapore$', 'SGD'],
  ['^Asia/(Kuala_Lumpur|Kuching)$', 'MYR'],
  ['^Asia/Tokyo$', 'JPY'],
  ['^Asia/Seoul$', 'KRW'],
  ['^Asia/Bangkok$', 'THB'],
  ['^Asia/Manila$', 'PHP'],
  ['^Asia/(Jakarta|Makassar|Jayapura|Pontianak)$', 'IDR'],
  ['^Asia/(Ho_Chi_Minh|Saigon)$', 'VND'],
  ['^Asia/(Kolkata|Calcutta)$', 'INR'],
  ['^Australia/', 'AUD'],
  ['^Pacific/(Auckland|Chatham)$', 'NZD'],
  ['^America/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Montreal)$', 'CAD'],
  ['^America/(Mexico_City|Cancun|Tijuana|Monterrey)$', 'MXN'],
  ['^(America/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana/.*|Kentucky/.*)|Pacific/Honolulu)$', 'USD'],
  ['^Europe/(London|Belfast)$', 'GBP'],
  ['^Europe/(Zurich)$', 'CHF'],
  ['^Europe/Stockholm$', 'SEK'],
  ['^Europe/Oslo$', 'NOK'],
  ['^Europe/Copenhagen$', 'DKK'],
  ['^Atlantic/Reykjavik$', 'ISK'],
  ['^Europe/Prague$', 'CZK'],
  ['^Europe/Budapest$', 'HUF'],
  ['^Europe/Warsaw$', 'PLN'],
  ['^Europe/Istanbul$', 'TRY'],
  ['^Asia/Dubai$', 'AED'],
  ['^Europe/(Paris|Berlin|Madrid|Rome|Amsterdam|Brussels|Vienna|Dublin|Lisbon|Athens|Helsinki|Luxembourg|Bratislava|Ljubljana|Tallinn|Riga|Vilnius|Valletta|Zagreb)$', 'EUR']];

function tkOptions_(list) {
  return list.map(function (x) { return '<option value="' + tkEsc_(x[0]) + '">' + tkEsc_(x[1]) + '</option>'; }).join('');
}

function tkDeployData_(mode) {
  return { mode: mode, editor: 'https://script.google.com/home/projects/' + ScriptApp.getScriptId() + '/edit', guess: tkGuessUrl_() };
}

function tkShowSetup() {
  var ss = SpreadsheetApp.getActive();
  var plan = ss.getSheetByName('行程表');
  if (plan && plan.getLastRow() > 0) {
    // 分頁建好了：有網址就給網址，沒有就接著發布
    if (tkShareUrl_()) return tkShowShare();
    return tkShowManual();
  }
  var start = new Date(); start.setDate(start.getDate() + 30);
  var startIso = Utilities.formatDate(start, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var endIso = Utilities.formatDate(new Date(start.getTime() + 4 * 864e5), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var name = ss.getName().replace(/^(的)?副本\s*[-–]?\s*|^Copy of\s*|\s*的副本$/gi, '');
  if (/範本|TripKit|JoTrip/i.test(name)) name = '';
  var data = tkDeployData_('form');
  data.tzCur = TK_TZ_CUR;
  tkDialog_(
    '<div id="main"><form id="f">' +
    '<label>要去哪裡 <small>（城市名稱，查天氣、地圖、匯率用）</small></label><input name="region" required placeholder="例如：京都市、首爾、曼谷">' +
    '<input type="hidden" name="start" value="' + startIso + '"><input type="hidden" name="end" value="' + endIso + '">' +
    '<label>旅行日期</label><div class="cf-dates"><button type="button" class="cf-date" data-pick="start"><small>出發日</small><b></b></button>' +
    '<span class="cf-arrow">→</span><button type="button" class="cf-date" data-pick="end"><small>回程日</small><b></b></button></div>' +
    '<div id="cal" class="cal" hidden></div>' +
    '<div id="days" style="font-weight:700;margin-top:6px"></div>' +
    '<label>旅行名稱 <small>（自動產生，可以自己改；也是網頁標題）</small></label><input name="title" required maxlength="60" value="' + tkEsc_(name) + '" placeholder="填好目的地和日期會自動產生"' + (name ? ' data-dirty="1"' : '') + '>' +
    '<label>成員 <small>（記帳用，用逗號或空白隔開，最多 8 人）</small></label><textarea name="people" required placeholder="例如：小明, 小華, 小美"></textarea>' +
    '<label>編輯密碼 <small>（朋友在網頁上記帳、修改時要輸入）</small></label><input name="password" required minlength="4" maxlength="40" placeholder="至少 4 個字">' +
    '<label style="font-weight:400"><input name="sample" type="checkbox" checked style="width:auto"> 放一些範例資料（看懂格式後可以刪掉）</label>' +
    '<details class="more"><summary>更多選項：外觀、記帳貨幣、行李清單</summary>' +
    '<label>外觀 <small>（之後在網頁的「更多」頁可以改，每個人也能自己選）</small></label><select name="theme">' + tkOptions_(TK_THEMES) + '</select>' +
    '<label>記帳貨幣 <small>（總花費、結算用這個；付當地貨幣時會自動換算）</small></label><select name="currency">' +
    tkOptions_(TK_CURRENCIES.map(function (c) { return [c[0], c[1] + ' ' + c[2] + '（' + c[0] + '）']; })) + '</select>' +
    '<label>行李清單 <small>（建議清單會依目的地和季節調整，之後可以自己增刪）</small></label><select name="pack">' +
    tkOptions_([['suggest', '帶一份建議清單（證件、電器、衣服…）'], ['none', '空白，自己填']]) + '</select></details>' +
    '<div class="actions"><button class="btn red" id="b">🚀 建立我的旅行網頁</button><span id="w"></span></div></form></div>' +
    '<div class="msg" id="m"></div>',
    '🚀 建立旅行網頁', 650, data);
}

/** 由設定表單呼叫 */
function tkSetup(d) {
  var title = String(d.title || '').trim();
  var start = String(d.start || '').trim();
  var days = parseInt(d.days, 10);
  var region = String(d.region || '').trim();
  var people = String(d.people || '').split(/[,，、;；\s]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  var password = String(d.password || '').trim();
  if (!title) throw new Error('請填旅行名稱');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('出發日格式不對');
  if (!(days >= 1 && days <= 60)) throw new Error('天數要在 1～60 之間');
  if (!region) throw new Error('請填要去哪裡');
  if (people.length < 1 || people.length > 8) throw new Error('成員要有 1～8 個人');
  if (new Set(people).size !== people.length) throw new Error('成員名字不能重複');
  if (password.length < 4) throw new Error('編輯密碼至少 4 個字');
  setupTemplate({ title: title, start: start, days: days, people: people, region: region, sample: !!d.sample, pack: d.pack !== 'none' });
  PropertiesService.getScriptProperties().setProperty('EDIT_TOKEN', password);
  // 外觀、記帳貨幣寫進「設定」分頁（預設值不用寫）；沒寫成也不擋，之後在網頁的「更多」頁可以改
  try {
    var ss = SpreadsheetApp.getActive();
    if (d.theme && d.theme !== '經典') setting_(ss, { key: '主題', v: d.theme });
    if (d.currency && d.currency !== 'TWD') setting_(ss, { key: '記帳貨幣', v: d.currency });
    ss.setActiveSheet(ss.getSheetByName('行程表'));
  } catch (e) { Logger.log('設定沒寫成：' + e.message); }
  return true;
}

/* ---------- 發布 ---------- */

/** 已經部署過的話，Google 有時候會直接告訴我們網址 */
function tkGuessUrl_() {
  try {
    var u = ScriptApp.getService().getUrl();
    if (u && /\/exec$/.test(u)) return u;
  } catch (e) {}
  return '';
}

function tkShowManual() {
  tkDialog_('<div id="main"></div><div class="msg" id="m"></div>', '🚀 發布成網頁', 540, tkDeployData_('deploy'));
}

/** 由發布步驟呼叫：檢查並記住 /exec 網址，回傳分享網址 */
function tkSaveUrl(u) {
  u = String(u || '').trim().replace(/\/$/, '');
  if (/\/dev$/.test(u)) throw new Error('這是測試用的 /dev 網址，請用「部署 → 新增部署作業」後出現的 /exec 網址');
  if (/^https:\/\/script\.google\.com\/.*\/edit/.test(u)) throw new Error('這是編輯器的網址。請在「部署」完成的視窗裡，複製「網頁應用程式」下面那個 /exec 網址');
  if (!/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,}\/exec$/.test(u)) {
    throw new Error('網址格式不對：要像 https://script.google.com/macros/s/……/exec');
  }
  PropertiesService.getScriptProperties().setProperty('TK_URL', u);
  return tkShareUrl_();
}

/* ---------- 🔗 取得分享網址 ---------- */

function tkShareUrl_() {
  var u = PropertiesService.getScriptProperties().getProperty('TK_URL');
  if (!u) return '';
  var m = /^https:\/\/script\.google\.com\/macros\/s\/([\w-]+)\/exec$/.exec(u);
  return TK_SITE + '?trip=' + encodeURIComponent(m ? m[1] : u);
}

function tkShowShare() {
  var share = tkShareUrl_();
  if (!share) return tkShowSetup();
  tkDialog_('<div id="main"></div><div class="msg" id="m"></div>', '🔗 取得分享網址', 340, { mode: 'share', share: share });
}

/* ---------- 更改編輯密碼 ---------- */

function tkChangePassword() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('更改編輯密碼', '新的編輯密碼（至少 4 個字）。改了之後，朋友要重新輸入新密碼。', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var p = r.getResponseText().trim();
  if (p.length < 4) { ui.alert('密碼至少 4 個字，沒有更改。'); return; }
  PropertiesService.getScriptProperties().setProperty('EDIT_TOKEN', p);
  ui.alert('✅ 編輯密碼改好了。');
}

/* ---------- 網站擁有者：做範本 ---------- */

/** 在範本試算表執行一次：建「👋 開始」說明頁（使用者建立旅行後會自動刪掉） */
function tkMakeTemplate() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName('👋 開始') || ss.insertSheet('👋 開始', 0);
  sh.clear();
  var rows = [
    ['🧳 JoTrip 旅遊規劃'],
    [''],
    ['點上方選單「🧳 旅行網頁 → 🚀 建立旅行網頁」，填旅行名稱、日期、城市、成員、編輯密碼，就會拿到分享網址。'],
    ['    • 看不到選單：重新整理這一頁，等幾秒'],
    ['    • 第一次會要求授權：選帳號 → 進階 → 前往（不安全）→ 允許（這是你自己這份的程式）'],
    ['    • 最後會帶你到 Apps Script 按一次「部署」，把網址貼回來就完成了'],
    [''],
    ['之後行程、記帳都可以在網頁上改，也可以直接改這份試算表。'],
    ['詳細說明：' + TK_SITE + 'help.html#own'],
  ];
  sh.getRange(1, 1, rows.length, 1).setValues(rows);
  sh.getRange(1, 1).setFontSize(18).setFontWeight('bold');
  sh.getRange(3, 1).setFontSize(13).setFontWeight('bold');
  sh.setColumnWidth(1, 860);
  sh.setHiddenGridlines(true);
  ss.getSheets().forEach(function (s) { if (s.getName() !== '👋 開始' && s.getLastRow() === 0) ss.deleteSheet(s); });
  ss.rename('JoTrip 旅行範本');
}
