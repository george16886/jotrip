/**
 * TripKit：試算表上方的「🧳 旅行網頁」選單。
 *
 *  ① 開始設定      填旅行名稱、日期、成員、城市、編輯密碼 → 自動建好 7 個分頁
 *  ② 發布成網頁    一步一步帶著按 Apps Script 的「部署」，貼回 /exec 網址
 *  ③ 取得分享網址  給朋友的網址（TripKit 網站 + ?trip=…）
 *
 * 網站擁有者：做範本時在編輯器執行一次 tkMakeTemplate，會建好「👋 開始」說明頁。
 */

// TripKit 網站的網址（大家共用的那個網站）
var TK_SITE = 'https://george16886.github.io/tripkit/';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🧳 旅行網頁')
    .addItem('① 開始設定', 'tkShowSetup')
    .addItem('② 發布成網頁', 'tkShowDeploy')
    .addItem('③ 取得分享網址', 'tkShowShare')
    .addSeparator()
    .addItem('更改編輯密碼', 'tkChangePassword')
    .addToUi();
  var ss = SpreadsheetApp.getActive();
  if (!ss.getSheetByName('行程表')) ss.toast('從上方選單「🧳 旅行網頁 → ① 開始設定」開始', '👋 歡迎使用 TripKit', 15);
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
    '</style></head><body>' + body + '</body></html>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(460).setHeight(height || 520), title);
}

function tkEsc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

/* ---------- ① 開始設定 ---------- */

function tkShowSetup() {
  var ss = SpreadsheetApp.getActive();
  var plan = ss.getSheetByName('行程表');
  if (plan && plan.getLastRow() > 0) {
    tkDialog_('<p>✅ 這份試算表已經設定好了。</p><p>行程、成員、日期都可以直接在試算表或網頁上改。要重新來過的話，請重新複製一份範本。</p>' +
      '<div class="actions"><button class="btn" onclick="google.script.host.close();google.script.run.tkShowDeploy()">下一步：② 發布成網頁</button></div>', '① 開始設定', 260);
    return;
  }
  var start = new Date(); start.setDate(start.getDate() + 30);
  var startIso = Utilities.formatDate(start, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  var name = ss.getName().replace(/^(的)?副本\s*[-–]?\s*|^Copy of\s*/i, '');
  if (/範本|TripKit/i.test(name)) name = '';
  tkDialog_(
    '<form id="f" onsubmit="go(event)">' +
    '<label>旅行名稱 <small>（也是網頁標題，可以加 emoji）</small></label><input name="title" required maxlength="60" value="' + tkEsc_(name) + '" placeholder="例如：🌸2027 京都賞櫻">' +
    '<div class="row"><div><label>出發日</label><input name="start" type="date" required value="' + startIso + '"></div>' +
    '<div><label>共幾天</label><input name="days" type="number" min="1" max="60" required value="5"></div></div>' +
    '<label>要去哪裡 <small>（城市名稱，查天氣、地圖、匯率用）</small></label><input name="region" required placeholder="例如：京都市、首爾、曼谷">' +
    '<label>成員 <small>（記帳用，用逗號或空白隔開，最多 8 人）</small></label><textarea name="people" required placeholder="例如：小明, 小華, 小美"></textarea>' +
    '<label>編輯密碼 <small>（朋友在網頁上記帳、修改時要輸入）</small></label><input name="password" required minlength="4" maxlength="40" placeholder="至少 4 個字">' +
    '<label style="font-weight:400"><input name="sample" type="checkbox" checked style="width:auto"> 放一些範例資料（看懂格式後可以刪掉）</label>' +
    '<div class="actions"><button class="btn red" id="b">建立我的旅行</button><span id="w"></span></div><div class="msg" id="m"></div></form>' +
    '<script>function go(e){e.preventDefault();var f=document.getElementById("f"),b=document.getElementById("b"),m=document.getElementById("m");' +
    'var d={title:f.title.value,start:f.start.value,days:f.days.value,region:f.region.value,people:f.people.value,password:f.password.value,sample:f.sample.checked};' +
    'b.disabled=true;document.getElementById("w").textContent="建立中，大約 20 秒…";m.className="msg";' +
    'google.script.run.withSuccessHandler(function(){document.getElementById("w").textContent="";m.className="msg ok";' +
    'm.innerHTML="✅ 建好了！<br>下一步：<b>② 發布成網頁</b>，讓朋友可以打開。<div class=actions><button class=btn onclick=\\"google.script.host.close();google.script.run.tkShowDeploy()\\">下一步 →</button></div>";})' +
    '.withFailureHandler(function(err){b.disabled=false;document.getElementById("w").textContent="";m.className="msg err";m.textContent=err.message||err;}).tkSetup(d);}</script>',
    '① 開始設定', 600);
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

/* ---------- ② 發布成網頁 ---------- */

function tkEditorUrl_() {
  return 'https://script.google.com/home/projects/' + ScriptApp.getScriptId() + '/edit';
}

/** 已經部署過的話，Google 有時候會直接告訴我們網址 */
function tkGuessUrl_() {
  var saved = PropertiesService.getScriptProperties().getProperty('TK_URL');
  if (saved) return saved;
  try {
    var u = ScriptApp.getService().getUrl();
    if (u && /\/exec$/.test(u)) return u;
  } catch (e) {}
  return '';
}

function tkShowDeploy() {
  var guess = tkGuessUrl_();
  tkDialog_(
    '<p>讓朋友打開這份行程，要把它「發布成網頁」，只要做一次：</p><ol>' +
    '<li><a class="btn ghost" href="' + tkEditorUrl_() + '">打開 Apps Script ↗</a>（會開新分頁）</li>' +
    '<li>右上角藍色 <span class="key">部署</span> → <span class="key">新增部署作業</span></li>' +
    '<li>左邊齒輪 ⚙️ 選 <span class="key">網頁應用程式</span></li>' +
    '<li>執行身分：<b>我</b>；誰可以存取：<b>所有人</b>（不是「擁有 Google 帳戶的所有人」）</li>' +
    '<li>按 <span class="key">部署</span>。第一次會要求授權：選你的帳號 → <span class="key">進階</span> → <span class="key">前往…（不安全）</span> → <span class="key">允許</span></li>' +
    '<li>複製「網頁應用程式」的網址（結尾是 <b>/exec</b>），貼到下面：</li></ol>' +
    '<input id="u" placeholder="https://script.google.com/macros/s/…/exec" value="' + tkEsc_(guess) + '">' +
    '<p class="tip">🔒 「所有人」是指知道網址的人才看得到內容；要修改還需要編輯密碼。授權畫面寫「不安全」是因為這是你自己的程式，Google 沒審核過，沒關係。</p>' +
    '<div class="actions"><button class="btn red" id="b" onclick="go()">完成，取得分享網址</button></div><div class="msg" id="m"></div>' +
    '<script>function go(){var m=document.getElementById("m"),b=document.getElementById("b");b.disabled=true;' +
    'google.script.run.withSuccessHandler(function(){google.script.host.close();google.script.run.tkShowShare();})' +
    '.withFailureHandler(function(e){b.disabled=false;m.className="msg err";m.textContent=e.message||e;}).tkSaveUrl(document.getElementById("u").value);}</script>',
    '② 發布成網頁', 560);
}

/** 由發布對話框呼叫：檢查並記住 /exec 網址 */
function tkSaveUrl(u) {
  u = String(u || '').trim().replace(/\/$/, '');
  if (/\/dev$/.test(u)) throw new Error('這是測試用的 /dev 網址，請用「部署 → 新增部署作業」後出現的 /exec 網址');
  if (!/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,}\/exec$/.test(u)) {
    throw new Error('網址格式不對：要像 https://script.google.com/macros/s/……/exec');
  }
  PropertiesService.getScriptProperties().setProperty('TK_URL', u);
  return true;
}

/* ---------- ③ 取得分享網址 ---------- */

function tkShareUrl_() {
  var u = PropertiesService.getScriptProperties().getProperty('TK_URL');
  if (!u) return '';
  var m = /^https:\/\/script\.google\.com\/macros\/s\/([\w-]+)\/exec$/.exec(u);
  return TK_SITE + '?trip=' + encodeURIComponent(m ? m[1] : u);
}

function tkShowShare() {
  var share = tkShareUrl_();
  if (!share) {
    tkDialog_('<p>還沒發布成網頁。</p><div class="actions"><button class="btn" onclick="google.script.host.close();google.script.run.tkShowDeploy()">去 ② 發布成網頁</button></div>', '③ 取得分享網址', 200);
    return;
  }
  tkDialog_(
    '<p>🎉 把這個網址傳到 LINE 群組，大家就能一起看行程、記帳：</p>' +
    '<p class="link" id="l">' + tkEsc_(share) + '</p>' +
    '<div class="actions"><button class="btn red" onclick="cp()">複製網址</button><a class="btn ghost" href="' + tkEsc_(share) + '">打開看看 ↗</a><span id="c"></span></div>' +
    '<p class="tip">💡 編輯密碼記得私下告訴朋友（網頁上記帳、修改時要輸入一次）。<br>手機用瀏覽器打開後可以「加到主畫面」，用起來像 App。</p>' +
    '<script>function cp(){var t=document.getElementById("l").textContent;' +
    'function done(){document.getElementById("c").textContent="✓ 已複製";}' +
    'if(navigator.clipboard)navigator.clipboard.writeText(t).then(done,fb);else fb();' +
    'function fb(){var r=document.createRange();r.selectNodeContents(document.getElementById("l"));var s=getSelection();s.removeAllRanges();s.addRange(r);document.execCommand("copy");done();}}</script>',
    '③ 取得分享網址', 340);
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

/** 在範本試算表執行一次：建「👋 開始」說明頁（使用者按 ① 開始設定後會自動刪掉） */
function tkMakeTemplate() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName('👋 開始') || ss.insertSheet('👋 開始', 0);
  sh.clear();
  var rows = [
    ['🧳 TripKit 旅行網頁'],
    [''],
    ['1. 上方選單「🧳 旅行網頁 → ① 開始設定」，填旅行名稱、日期、成員、城市、編輯密碼'],
    ['    （看不到選單的話，重新整理這一頁；第一次按會要求授權：選帳號 → 進階 → 前往（不安全）→ 允許）'],
    ['2. 「🧳 旅行網頁 → ② 發布成網頁」，照畫面按「部署」，把 /exec 網址貼回來'],
    ['3. 「🧳 旅行網頁 → ③ 取得分享網址」，傳到 LINE 群組 🎉'],
    [''],
    ['之後行程、記帳都可以在網頁上改，也可以直接改這份試算表。'],
    ['詳細說明：' + TK_SITE + 'help.html#own'],
  ];
  sh.getRange(1, 1, rows.length, 1).setValues(rows);
  sh.getRange(1, 1).setFontSize(18).setFontWeight('bold');
  sh.getRange(3, 1, 4, 1).setFontSize(12);
  sh.setColumnWidth(1, 760);
  sh.setHiddenGridlines(true);
  ss.getSheets().forEach(function (s) { if (s.getName() !== '👋 開始' && s.getLastRow() === 0) ss.deleteSheet(s); });
  ss.rename('TripKit 旅行範本');
}
