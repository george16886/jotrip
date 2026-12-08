/**
 * TripKit：試算表上方的「🧳 旅行網頁」選單。
 *
 *  🚀 建立旅行網頁   填旅行名稱、日期、成員、城市、編輯密碼 → 建好分頁、自動發布成網頁、給分享網址
 *  🔗 取得分享網址   之後要再拿網址用
 *  更新網頁          改過程式碼後重新發布（網址不變）
 *  手動發布          自動發布不能用時，一步一步帶著按 Apps Script 的「部署」
 *
 * 自動發布用 Apps Script API：每個 Google 帳號第一次要到
 * https://script.google.com/home/usersettings 把「Google Apps Script API」打開（對話框會帶著做）。
 *
 * 網站擁有者：做範本時在編輯器執行一次 tkMakeTemplate，會建好「👋 開始」說明頁。
 */

// TripKit 網站的網址（大家共用的那個網站）
var TK_SITE = 'https://george16886.github.io/tripkit/';
var TK_USER_SETTINGS = 'https://script.google.com/home/usersettings';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🧳 旅行網頁')
    .addItem('🚀 建立旅行網頁', 'tkShowSetup')
    .addItem('🔗 取得分享網址', 'tkShowShare')
    .addSeparator()
    .addItem('更改編輯密碼', 'tkChangePassword')
    .addItem('更新網頁（改過程式碼後）', 'tkShowRedeploy')
    .addItem('手動發布（自動發布失敗時）', 'tkShowManual')
    .addToUi();
  var ss = SpreadsheetApp.getActive();
  if (!ss.getSheetByName('行程表')) ss.toast('點上方選單「🧳 旅行網頁 → 🚀 建立旅行網頁」', '👋 歡迎使用 TripKit', 20);
}

/* ---------- 共用：對話框外觀 ---------- */

function tkDialog_(body, title, height) {
  var html = '<!DOCTYPE html><html><head><base target="_blank"><meta charset="utf-8"><style>' +
    'body{font-family:-apple-system,"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#1c2b3a;font-size:14px;line-height:1.6;margin:0;padding:4px 2px}' +
    'label{display:block;font-weight:700;margin:10px 0 3px}label small{font-weight:400;color:#6b7c8f}' +
    'input,textarea{width:100%;box-sizing:border-box;border:1px solid #c9d6e3;border-radius:8px;padding:7px 9px;font:inherit}' +
    'textarea{height:52px;resize:vertical}.row{display:flex;gap:10px}.row>div{flex:1}' +
    '.btn{display:inline-block;background:#16324f;color:#fff;border:0;border-radius:999px;padding:9px 18px;font:inherit;font-weight:700;cursor:pointer;text-decoration:none}' +
    '.btn.red{background:#e2574c}.btn.ghost{background:#eef4fa;color:#16324f}.btn:disabled{opacity:.5}' +
    '.actions{margin-top:16px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}' +
    '.msg{margin-top:10px;padding:8px 10px;border-radius:8px;display:none}.msg.err{display:block;background:#fdeceb;color:#a32d22}.msg.ok{display:block;background:#e6f6ee;color:#16603e}' +
    'ol{padding-left:1.3em;margin:6px 0}li{margin:4px 0}.key{background:#eef4fa;border:1px solid #dce8f3;border-radius:6px;padding:0 6px;white-space:nowrap}' +
    '.tip{background:#fff8e1;border-radius:8px;padding:8px 10px;margin:10px 0}.link{word-break:break-all;background:#eef4fa;border-radius:8px;padding:8px 10px;font-weight:700}' +
    '.steps{list-style:none;padding:0}.steps li{color:#6b7c8f}.steps li.now{color:#1c2b3a;font-weight:700}.steps li.done{color:#16603e}' +
    '</style></head><body>' + body + '<script>(' + tkClient_.toString() + ')();</script></body></html>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(460).setHeight(height || 520), title);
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
  var run = function (fn, arg, ok, fail) {
    google.script.run.withSuccessHandler(ok).withFailureHandler(function (e) { fail(String((e && e.message) || e)); })[fn](arg);
  };
  function step(i) {
    document.querySelectorAll('.steps li').forEach(function (li, k) { li.className = k < i ? 'done' : k === i ? 'now' : ''; });
  }
  function showShare(url) {
    $('main').innerHTML = '<p>🎉 完成！把這個網址傳到 LINE 群組，大家就能一起看行程、記帳：</p>' +
      '<p class="link" id="l"></p>' +
      '<div class="actions"><button class="btn red" id="cp">複製網址</button><a class="btn ghost" id="open">打開看看 ↗</a><span id="c"></span></div>' +
      '<p class="tip">💡 編輯密碼記得私下告訴朋友（網頁上記帳、修改時要輸入一次）。<br>之後要再拿網址：選單「🧳 旅行網頁 → 🔗 取得分享網址」。</p>';
    $('l').textContent = url;
    $('open').href = url;
    $('cp').onclick = function () {
      var done = function () { $('c').textContent = '✓ 已複製'; };
      var fb = function () { var r = document.createRange(); r.selectNodeContents($('l')); var s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy'); done(); };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, fb); else fb();
    };
  }
  function deployFailed(msg) {
    var m = $('m');
    m.className = 'msg err';
    if (/^APIOFF/.test(msg)) {
      m.className = 'msg';
      $('main').innerHTML = '<p><b>還差一步（每個 Google 帳號只要做一次）：</b></p><ol>' +
        '<li><a class="btn ghost" href="https://script.google.com/home/usersettings">打開 Apps Script 設定 ↗</a></li>' +
        '<li>把「<b>Google Apps Script API</b>」切到<b>開啟</b></li>' +
        '<li>回到這裡按「再試一次」（剛打開可能要等幾十秒才生效）</li></ol>' +
        '<div class="actions"><button class="btn red" id="retry">再試一次</button><span id="w"></span></div>';
      $('retry').onclick = function () { $('retry').disabled = true; $('w').textContent = '發布中…'; deploy(); };
      return;
    }
    m.innerHTML = '自動發布失敗：' + msg.replace(/[<>&]/g, '') + '<div class="actions"><button class="btn" id="man">改用手動發布</button></div>';
    $('man').onclick = function () { google.script.host.close(); google.script.run.tkShowManual(); };
    if ($('retry')) { $('retry').disabled = false; $('w').textContent = ''; }
  }
  function deploy() {
    step(1);
    run('tkDeploy', null, function (url) { step(3); showShare(url); }, deployFailed);
  }
  window.tkDeployNow = deploy;
  var f = $('f');
  if (f) f.onsubmit = function (e) {
    e.preventDefault();
    var d = { title: f.title.value, start: f.start.value, days: f.days.value, region: f.region.value, people: f.people.value, password: f.password.value, sample: f.sample.checked };
    $('b').disabled = true;
    $('m').className = 'msg';
    f.style.display = 'none';
    $('prog').style.display = '';
    step(0);
    run('tkSetup', d, deploy, function (msg) {
      f.style.display = ''; $('prog').style.display = 'none'; $('b').disabled = false;
      $('m').className = 'msg err'; $('m').textContent = msg;
    });
  };
  var u = $('manual');
  if (u) u.onclick = function () {
    u.disabled = true;
    run('tkSaveUrl', $('u').value, function (url) { showShare(url); }, function (msg) { u.disabled = false; $('m').className = 'msg err'; $('m').textContent = msg; });
  };
  if (document.body.dataset.auto) deploy();
  if (document.body.dataset.share) showShare(document.body.dataset.share);
}

var TK_PROGRESS = '<div id="prog" style="display:none"><ul class="steps"><li>① 建立行程、記帳、美食景點…分頁</li><li>② 發布成網頁</li><li>③ 產生分享網址</li></ul><p class="muted">大約 30 秒，請不要關掉這個視窗…</p></div>';

/* ---------- 🚀 建立旅行網頁 ---------- */

function tkShowSetup() {
  var ss = SpreadsheetApp.getActive();
  var plan = ss.getSheetByName('行程表');
  if (plan && plan.getLastRow() > 0) {
    if (tkShareUrl_()) return tkShowShare();
    // 分頁建好了但還沒發布（例如上次自動發布失敗）→ 直接發布
    tkDialog_('<div id="main">' + TK_PROGRESS.replace('display:none', '') + '</div><div class="msg" id="m"></div><script>document.body.dataset.auto=1</script>', '🚀 建立旅行網頁', 360);
    return;
  }
  var start = new Date(); start.setDate(start.getDate() + 30);
  var startIso = Utilities.formatDate(start, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var name = ss.getName().replace(/^(的)?副本\s*[-–]?\s*|^Copy of\s*|\s*的副本$/gi, '');
  if (/範本|TripKit/i.test(name)) name = '';
  tkDialog_(
    '<div id="main"><form id="f">' +
    '<label>旅行名稱 <small>（也是網頁標題，可以加 emoji）</small></label><input name="title" required maxlength="60" value="' + tkEsc_(name) + '" placeholder="例如：🌸2027 京都賞櫻">' +
    '<div class="row"><div><label>出發日</label><input name="start" type="date" required value="' + startIso + '"></div>' +
    '<div><label>共幾天</label><input name="days" type="number" min="1" max="60" required value="5"></div></div>' +
    '<label>要去哪裡 <small>（城市名稱，查天氣、地圖、匯率用）</small></label><input name="region" required placeholder="例如：京都市、首爾、曼谷">' +
    '<label>成員 <small>（記帳用，用逗號或空白隔開，最多 8 人）</small></label><textarea name="people" required placeholder="例如：小明, 小華, 小美"></textarea>' +
    '<label>編輯密碼 <small>（朋友在網頁上記帳、修改時要輸入）</small></label><input name="password" required minlength="4" maxlength="40" placeholder="至少 4 個字">' +
    '<label style="font-weight:400"><input name="sample" type="checkbox" checked style="width:auto"> 放一些範例資料（看懂格式後可以刪掉）</label>' +
    '<div class="actions"><button class="btn red" id="b">🚀 建立我的旅行網頁</button></div></form>' + TK_PROGRESS + '</div>' +
    '<div class="msg" id="m"></div>',
    '🚀 建立旅行網頁', 610);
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
  setupTemplate({ title: title, start: start, days: days, people: people, region: region, sample: !!d.sample });
  PropertiesService.getScriptProperties().setProperty('EDIT_TOKEN', password);
  return true;
}

/* ---------- 自動發布（Apps Script API） ---------- */

function tkApi_(method, path, body) {
  var r = UrlFetchApp.fetch('https://script.googleapis.com/v1/projects/' + ScriptApp.getScriptId() + path, {
    method: method,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    payload: body ? JSON.stringify(body) : null,
    muteHttpExceptions: true,
  });
  var text = r.getContentText();
  var j = {};
  try { j = JSON.parse(text || '{}'); } catch (e) {}
  if (r.getResponseCode() >= 300) {
    var msg = (j.error && j.error.message) || ('HTTP ' + r.getResponseCode());
    if (/Apps Script API|has not been used|is disabled|SERVICE_DISABLED|usersettings/i.test(msg)) throw new Error('APIOFF ' + msg);
    throw new Error(msg);
  }
  return j;
}

/** 建新版本 → 新增（或更新）網頁應用程式部署 → 回傳分享網址。部署設定（以我執行、所有人）來自 appsscript.json */
function tkDeploy() {
  var props = PropertiesService.getScriptProperties();
  var ver = tkApi_('post', '/versions', { description: 'TripKit ' + new Date().toISOString().slice(0, 16) });
  var cfg = { versionNumber: ver.versionNumber, manifestFileName: 'appsscript', description: 'TripKit 旅行網頁' };
  var depId = props.getProperty('TK_DEPLOYMENT');
  var dep = null;
  if (depId) {
    try { dep = tkApi_('put', '/deployments/' + depId, { deploymentConfig: cfg }); } catch (e) { if (/^APIOFF/.test(e.message)) throw e; dep = null; }
  }
  if (!dep) dep = tkApi_('post', '/deployments', cfg);
  var url = '';
  (dep.entryPoints || []).forEach(function (p) { if (p.entryPointType === 'WEB_APP' && p.webApp) url = p.webApp.url; });
  if (!url) throw new Error('發布了但沒有拿到網頁網址，請確認 appsscript.json 有 webapp 設定');
  props.setProperty('TK_DEPLOYMENT', dep.deploymentId);
  props.setProperty('TK_URL', url.replace(/\/$/, ''));
  return tkShareUrl_();
}

function tkShowRedeploy() {
  tkDialog_('<div id="main"><p>用目前的程式碼重新發布，網址不變。</p>' + TK_PROGRESS.replace('display:none', '') + '</div><div class="msg" id="m"></div><script>document.body.dataset.auto=1</script>', '更新網頁', 360);
}

/* ---------- 手動發布（自動發布不能用時） ---------- */

function tkEditorUrl_() {
  return 'https://script.google.com/home/projects/' + ScriptApp.getScriptId() + '/edit';
}

function tkShowManual() {
  var saved = PropertiesService.getScriptProperties().getProperty('TK_URL') || '';
  tkDialog_(
    '<div id="main"><p>照著做一次就好：</p><ol>' +
    '<li><a class="btn ghost" href="' + tkEditorUrl_() + '">打開 Apps Script ↗</a>（會開新分頁）</li>' +
    '<li>右上角藍色 <span class="key">部署</span> → <span class="key">新增部署作業</span></li>' +
    '<li>左邊齒輪 ⚙️ 選 <span class="key">網頁應用程式</span></li>' +
    '<li>執行身分：<b>我</b>；誰可以存取：<b>所有人</b></li>' +
    '<li>按 <span class="key">部署</span>，授權後複製結尾是 <b>/exec</b> 的網址，貼到下面：</li></ol>' +
    '<input id="u" placeholder="https://script.google.com/macros/s/…/exec" value="' + tkEsc_(saved) + '">' +
    '<div class="actions"><button class="btn red" id="manual">完成，取得分享網址</button></div></div><div class="msg" id="m"></div>',
    '手動發布', 470);
}

/** 由手動發布對話框呼叫：檢查並記住 /exec 網址，回傳分享網址 */
function tkSaveUrl(u) {
  u = String(u || '').trim().replace(/\/$/, '');
  if (/\/dev$/.test(u)) throw new Error('這是測試用的 /dev 網址，請用「部署 → 新增部署作業」後出現的 /exec 網址');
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
  if (!share) {
    tkDialog_('<p>還沒建立旅行網頁。</p><div class="actions"><button class="btn red" onclick="google.script.host.close();google.script.run.tkShowSetup()">🚀 建立旅行網頁</button></div>', '🔗 取得分享網址', 200);
    return;
  }
  tkDialog_('<div id="main"></div><div class="msg" id="m"></div><script>document.body.dataset.share=' + JSON.stringify(share).replace(/</g, '\\u003c') + '</script>', '🔗 取得分享網址', 340);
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
    ['🧳 TripKit 旅行網頁'],
    [''],
    ['點上方選單「🧳 旅行網頁 → 🚀 建立旅行網頁」，填旅行名稱、日期、城市、成員、編輯密碼，就會拿到分享網址。'],
    ['    • 看不到選單：重新整理這一頁，等幾秒'],
    ['    • 第一次會要求授權：選帳號 → 進階 → 前往（不安全）→ 允許（這是你自己這份的程式）'],
    ['    • 第一次用的帳號，畫面會請你到 Apps Script 設定打開一個開關，照著按就好'],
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
  ss.rename('TripKit 旅行範本');
}
