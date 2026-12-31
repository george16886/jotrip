/**
 * JoTrip：讓 JoTrip 網站讀寫這份試算表的 API（網頁應用程式）。
 *
 * 一般使用者不用打開這裡：用試算表上方選單「🧳 旅行網頁」就能完成設定（見 Setup.gs）。
 *
 * 修改這段程式碼後，要用「部署 → 管理部署作業 → 編輯 → 版本：新版本」才會生效，網址不會變。
 */

// 回給網頁的 API 版本（網頁可以用它判斷這份試算表的程式碼新舊）
var KIT_VERSION = 7; // 2：地理編碼看得懂 Google 地圖連結；3：有「設定」分頁（整趟旅行的主題）；4：有 setStay（網頁上設定住幾晚、租車幾天，加交通、航班）；5：可以改旅行名稱（試算表檔名）；6：可以改日期、加減天數、改成員；7：可以換編輯密碼

// 網頁會讀取的分頁
var SHEETS = ['行程表', '記帳', '吃', '景點', '物品', '日常用語', '備註'];
// 有的話也一起讀：「設定」分頁（整趟旅行的設定，例如網頁主題）。沒有這個分頁時，網頁第一次存設定會自動建立
var EXTRA_SHEETS = ['設定'];
// 「設定」分頁能改的項目和可以填的值
var SETTINGS = { '主題': ['', '經典', '繪本風', '像素風', '素描風', '手繪風', '梵谷風'],
  // 記帳貨幣：總花費、結算用的貨幣（空白 = 台幣）
  '記帳貨幣': ['', 'TWD', 'HKD', 'MOP', 'CNY', 'SGD', 'MYR', 'JPY', 'KRW', 'THB', 'PHP', 'IDR', 'VND', 'INR', 'AUD', 'NZD', 'USD', 'CAD',
  'GBP', 'EUR', 'CHF', 'SEK', 'NOK', 'DKK', 'ISK', 'CZK', 'HUF', 'PLN', 'TRY', 'AED', 'MXN'] };

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.geocode) {
    var qs;
    try { qs = JSON.parse(p.geocode); } catch (err) { return json_({ geo: {} }); }
    return json_({ geo: geocode_(Array.isArray(qs) ? qs : []) });
  }
  var out = readAll_(p.sheets ? String(p.sheets).split(',') : null); // ?sheets=記帳,設定：只讀這幾個分頁，比較快；網站不帶，照樣全部讀
  out.kit = KIT_VERSION;
  return json_(out);
}

/**
 * 把地名 / 地址換成座標，給網頁的地圖、天氣、日出日落、幣別用。
 * 先查一次知道在哪個國家，再用當地語言查地址（「給司機看」顯示當地語言）。
 * 查過的結果存在指令碼屬性裡，同一個地點不會重複查。
 */
var GEO_LANG = { JP: 'ja', KR: 'ko', TW: 'zh-TW', HK: 'zh-HK', MO: 'zh-HK', CN: 'zh-CN', TH: 'th', VN: 'vi', ID: 'id', MY: 'ms',
  FR: 'fr', DE: 'de', AT: 'de', CH: 'de', IT: 'it', ES: 'es', MX: 'es', PT: 'pt', BR: 'pt', NL: 'nl', CZ: 'cs', TR: 'tr', PL: 'pl' };

function geocode_(queries) {
  var props = PropertiesService.getScriptProperties();
  var out = {}, cc = null;
  (queries || []).slice(0, 25).forEach(function (q) {
    q = String(q || '').trim();
    if (!q || out.hasOwnProperty(q)) return;
    var hash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, q, Utilities.Charset.UTF_8));
    var isLink = /^https?:\/\//i.test(q), key = (isLink ? 'geo2:' : 'geo3:') + hash; // geo3：查的時候會偏向旅行的國家
    var cached = props.getProperty(key);
    if (cached) { out[q] = JSON.parse(cached); return; }
    if (cc === null) cc = tripCountry_(props);
    var res = geocodeOne_(q, cc);
    if (res) try {
      if (!isLink) props.deleteProperty('geo2:' + hash); // 舊的查詢結果，換成新的
      props.setProperty(key, JSON.stringify(res));
    } catch (err) {} // 指令碼屬性滿了就不存，照樣回傳
    out[q] = res;
  });
  return out;
}

/** 這趟旅行在哪個國家（行程表第一個有填的區域）；查過記在指令碼屬性，區域改了才重查。查不到回空字串 */
function tripCountry_(props) {
  try {
    var sh = SpreadsheetApp.getActive().getSheetByName('行程表');
    if (!sh || sh.getLastColumn() < 2) return '';
    var A = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues(), region = '';
    for (var r = 0; r < A.length && A[r][0].trim() !== '區域'; r++);
    if (r >= A.length) return '';
    sh.getRange(r + 1, 2, 1, sh.getLastColumn() - 1).getDisplayValues()[0].some(function (v) { return (region = v.trim()); });
    if (!region) return '';
    var saved = JSON.parse(props.getProperty('geo-cc') || '{}');
    if (saved.region === region) return saved.cc;
    var cc = regionCountry_(region);
    if (cc) props.setProperty('geo-cc', JSON.stringify({ region: region, cc: cc }));
    return cc;
  } catch (err) { return ''; }
}

/** cc：偏向哪個國家（同名的地方先選這一國的）。只是偏向，不是限定：跨國的行程、出發的機場照樣查得到 */
function geocoder_(lang, cc) {
  var g = Maps.newGeocoder().setLanguage(lang);
  if (cc) g.setRegion(cc === 'GB' ? 'uk' : cc.toLowerCase());
  return g;
}

function geocodeOne_(q, biasCc) {
  if (/^https?:\/\//i.test(q)) return geocodeLink_(q, biasCc);
  try {
    var r = geocoder_('zh-TW', biasCc).geocode(q);
    if (r.status !== 'OK' || !r.results.length) return null;
    var g = r.results[0], cc = '';
    (g.address_components || []).forEach(function (c) { if ((c.types || []).indexOf('country') >= 0) cc = c.short_name; });
    var res = { lat: g.geometry.location.lat, lng: g.geometry.location.lng, addr: g.formatted_address, cc: cc };
    var lang = GEO_LANG[cc] || 'en';
    if (lang !== 'zh-TW') {
      try {
        var r2 = geocoder_(lang, biasCc).geocode(q);
        if (r2.status === 'OK' && r2.results.length) res.addr = r2.results[0].formatted_address;
      } catch (err) {}
    }
    return res;
  } catch (err) {
    return null;
  }
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: '無法解析請求內容' });
  }
  var token = PropertiesService.getScriptProperties().getProperty('EDIT_TOKEN');
  if (!token) return json_({ ok: false, error: '尚未在指令碼屬性設定 EDIT_TOKEN' });
  // 密碼錯太多次：10 分鐘內最多 20 次（不然短密碼可以一直猜）
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('pw-fails') || 0);
  if (fails >= 20) return json_({ ok: false, error: '密碼錯太多次，請 10 分鐘後再試', auth: false });
  if (body.token !== token) {
    cache.put('pw-fails', String(fails + 1), 600);
    return json_({ ok: false, error: '編輯密碼錯誤', auth: false });
  }
  // 試算表網址只給有編輯密碼的人（一般讀取不給：試算表如果設成知道連結就能編輯，拿到旅行連結的人就能繞過密碼）
  if (body.action === 'sheetUrl') return json_({ ok: true, sheetUrl: SpreadsheetApp.getActive().getUrl() });
  if (body.action === 'password') return json_(password_(token, body.password));

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActive();
    // 同一批修改重送（上次網路斷掉、其實已經存到）：不再寫一次
    var batchKey = typeof body.batch === 'string' && body.batch.length <= 40 ? 'batch:' + body.batch : '';
    if (batchKey && cache.get(batchKey)) {
      var same = readAll_(body.sheets);
      same.ok = true; same.results = []; same.conflicts = []; same.dup = true; same.kit = KIT_VERSION; same.sheetUrl = ss.getUrl();
      return json_(same);
    }
    var results = [];
    var conflicts = [];
    (Array.isArray(body.ops) ? body.ops.slice(0, 200) : []).forEach(function (op, i) {
      // 一個寫不進去（例如試算表設了資料驗證）只回報那一個：整批出錯的話，網頁會整批重送，前面存好的就變兩筆
      var r;
      try {
        r = oneOp_(ss, op);
        SpreadsheetApp.flush(); // 試算表的錯誤有時到這時候才出現
      } catch (err) { r = { ok: false, error: '有一項沒存到：' + err.message }; } // 跟會自動重送的「儲存失敗」分開
      if (r.conflict) conflicts.push({ i: i, current: r.current });
      results.push(Object.assign({ i: i }, r));
    });
    // 交通時間只是附加的：公式沒更新成功，剛才的修改一樣算存好
    try { travelFormulas_(ss.getSheetByName('行程表'), body.ops, results); } catch (err) { Logger.log('交通時間公式沒更新：' + err.message); }
    SpreadsheetApp.flush();
    if (batchKey) cache.put(batchKey, '1', 21600);
    var data = readAll_(body.sheets);
    data.ok = true;
    data.kit = KIT_VERSION; // 跟讀取一樣附上版本，網頁才知道這份試算表支援哪些功能
    data.sheetUrl = ss.getUrl(); // 存檔要密碼，順便給試算表網址（網頁「更多」頁的打開試算表按鈕）
    data.results = results;
    data.conflicts = conflicts;
    return json_(data);
  } finally {
    lock.releaseLock();
  }
}

function oneOp_(ss, op) {
  if (op.op === 'title') return title_(ss, op);
  if (op.op === 'setting') return setting_(ss, op);
  var sh = ss.getSheetByName(op.sheet);
  if (!sh) return { ok: false, error: '找不到分頁 ' + op.sheet };
  if (SHEETS.indexOf(op.sheet) < 0) return { ok: false, error: '不允許修改這個分頁' };
  return applyOp_(sh, op);
}

/** 換編輯密碼 {token: 舊密碼, action:'password', password: 新密碼} → {ok, changed}。舊密碼在 doPost 核對過了，跟 worker/src/index.js 的 changePassword 一樣 */
function password_(old, v) {
  var p = String(v === undefined || v === null ? '' : v).trim();
  if (p.length < 4 || p.length > 40) return { ok: false, error: '編輯密碼要 4～40 個字' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties();
    // 兩個人同時換：後到的舊密碼已經不對了，不蓋掉先換好的
    if (props.getProperty('EDIT_TOKEN') !== old) return { ok: false, error: '編輯密碼錯誤', auth: false };
    props.setProperty('EDIT_TOKEN', p);
    return { ok: true, changed: true };
  } finally {
    lock.releaseLock();
  }
}

/** 改旅行名稱 {op:'title', v, old}：旅行名稱就是試算表的檔名。規則跟 worker/src/ops.js 的 titleOp 一樣 */
function title_(ss, op) {
  var v = String(op.v === undefined || op.v === null ? '' : op.v).trim().replace(/\s+/g, ' ');
  if (!v || v.length > 60) return { ok: false, error: '旅行名稱要 1～60 個字' };
  if (op.old !== undefined && op.old !== ss.getName()) return { ok: false, error: '旅行名稱剛被別人改過，請再試一次' };
  ss.rename(v);
  return { ok: true, title: v };
}

/**
 * 支援的操作（row / col 都從 1 開始）：
 *  {op:'set', sheet, row, col, v, l?, old?, clearLink?} 修改一格；old 與目前內容不同時視為衝突、不寫入
 *  {op:'append', sheet, col, startRow, v, l?}         在某一欄從 startRow 往下找第一個空格寫入
 *  {op:'insert', sheet, startRow, endRow?, cols:{col:{v,l}}, checkCols:[...], section?}
 *        在 startRow ~ endRow-1 之間找第一個 checkCols 都是空的列寫入；
 *        找不到就在 endRow 前插入一列（沒有 endRow 就加在最後）
 *        要寫的格子有東西的列一律跳過（不蓋掉任何資料）；A 欄有字的列（記帳、美食景點的分類標題）也跳過，物品分頁除外。
 *        記帳有給 section（分類名稱）時，用現在試算表裡那個分類的位置，不用網頁算的列號：
 *        別人剛在上面加了一列、這支手機還沒更新時，列號會差一列，以前會寫到下一個分類的標題上把它蓋掉
 *  {op:'deleteRow', sheet, row, col, old}             刪除整列（col/old 用來確認刪的是同一筆）
 *  {op:'addSection', sheet:'記帳', name}              記帳新增分類，並更新各分類小計公式
 *  {op:'sectionTotals', sheet:'記帳'}                  重新放各分類小計公式（補回被蓋掉的分類標題之後用）
 *  {op:'moveRow', sheet, row, col, old, startRow, endRow?, checkCols?, section?} 整列搬到另一個範圍（記帳改分類；section 同上）
 *  {op:'setStay', sheet:'行程表', col, nights, r1, r2, label?, old?, del?}  r1～r2 列，從 col 起橫向合併 nights 欄（住幾晚、租車幾天；1 是取消合併）
 *        label：r1 那列 A 欄應該是什麼，對不上就不動；del：這段住宿要刪掉，公式一起清掉
 *  {op:'days', sheet:'行程表', dates, start, days}      改出發日、加減天數（見 daysOp_）
 *  {op:'member', sheet:'記帳', act, names, i?, name?, share?, cells?} 改成員（見 memberOp_）
 *  記帳的 set、insert 可以帶 mv（畫面上是第幾版成員）：之後有人加減成員、欄位移動了，會先換算（見 rebase_）
 */
function applyOp_(sh, op) {
  if (op.op === 'days') return op.sheet === '行程表' ? daysOp_(sh, op) : { ok: false, error: '不允許修改這個分頁' };
  if (op.op === 'member') return op.sheet === '記帳' ? memberOp_(sh, op) : { ok: false, error: '不允許修改這個分頁' };
  if (op.sheet === '行程表' && dayGone_(sh, op)) return { ok: false, error: '這天已經不在行程裡了，剛才的修改沒有存' };
  if (op.sheet === '記帳' && op.mv !== undefined) {
    op = rebase_(op);
    if (op.error) return { ok: false, error: op.error };
  }
  if (op.op === 'set') {
    var range = sh.getRange(op.row, op.col);
    if (op.old !== undefined && op.old !== null) {
      var cur = cellJson_(range);
      var curV = cur ? cur.v : '';
      if (curV !== op.old) return { ok: false, conflict: true, current: curV };
    }
    if (range.getFormula()) return { ok: false, error: '這格是公式，不能從網頁修改' };
    write_(range, op.v, op.l, op.clearLink);
    return { ok: true };
  }
  if (op.op === 'append') {
    var row = Math.max(op.startRow, 1);
    var last = Math.max(sh.getLastRow(), row);
    var vals = sh.getRange(row, op.col, last - row + 1, 1).getDisplayValues();
    var k = 0;
    while (k < vals.length && vals[k][0] !== '') k++;
    write_(sh.getRange(row + k, op.col), op.v, op.l);
    return { ok: true, row: row + k };
  }
  if (op.op === 'insert') {
    var cols = Object.keys(op.cols).map(Number);
    sectionRange_(sh, op);
    var found = findTargetRow_(sh, op.startRow, op.endRow, guardCols_(sh, (op.checkCols && op.checkCols.length ? op.checkCols : []).concat(cols)));
    var target = found.row;
    if (found.inserted && sh.getName() === '行程表') planRowStyle_(sh, target, op.cols[1] && op.cols[1].v);
    cols.forEach(function (c) {
      var cell = op.cols[c];
      write_(sh.getRange(target, c), cell.v, cell.l);
    });
    return { ok: true, row: target };
  }
  if (op.op === 'addSection') {
    // 記帳：在最後面新增一個分類（空一列再放標題），並重新整理所有分類小計
    var lay = expenseLayout_(sh);
    var name = String(op.name || '').trim();
    if (!name) return { ok: false, error: '分類名稱是空的' };
    var existing = sh.getRange(lay.first, 1, Math.max(sh.getLastRow() - lay.first + 1, 1), 2).getDisplayValues();
    if (existing.some(function (r) { return r[0].trim() === name && r[1] === ''; })) return { ok: false, error: '已經有「' + name + '」這個分類' };
    // 如果下面有「Clear」那一列，新分類插在它上面；否則加在最後面（中間空一列）
    var clearAt = 0;
    existing.forEach(function (r, i) { if (!clearAt && r[1].trim() === 'Clear') clearAt = lay.first + i; });
    var at;
    if (clearAt) {
      sh.insertRowsBefore(clearAt, 2);
      at = clearAt + 1;
    } else {
      at = Math.max(sh.getLastRow() + 2, lay.first);
    }
    write_(sh.getRange(at, 1), name);
    sectionTotals_(sh, lay.first, lay.people, lay.totalCol);
    return { ok: true, row: at };
  }
  if (op.op === 'sectionTotals') {
    if (sh.getName() !== '記帳') return { ok: false, error: '只有記帳有分類小計' };
    var lay2 = expenseLayout_(sh);
    return { ok: true, rows: sectionTotals_(sh, lay2.first, lay2.people, lay2.totalCol) };
  }
  if (op.op === 'moveRow') {
    // 記帳改分類：把整列（值、連結、格式）搬到目標分類，再刪掉原本那列
    var src = op.row;
    var cur3 = cellJson_(sh.getRange(src, op.col));
    if ((cur3 ? cur3.v : '') !== op.old) return { ok: false, conflict: true, current: cur3 ? cur3.v : '' };
    sectionRange_(sh, op);
    var t = findTargetRow_(sh, op.startRow, op.endRow, guardCols_(sh, op.checkCols || [op.col]));
    if (t.inserted && t.row <= src) src++; // 在上面插了一列，原本那列往下移
    var width = sh.getLastColumn();
    sh.getRange(src, 1, 1, width).copyTo(sh.getRange(t.row, 1, 1, width));
    sh.deleteRow(src);
    return { ok: true, row: t.row > src ? t.row - 1 : t.row };
  }
  if (op.op === 'setStay') return setStay_(sh, op);
  if (op.op === 'deleteRow') {
    var cur2 = cellJson_(sh.getRange(op.row, op.col));
    var v2 = cur2 ? cur2.v : '';
    if (v2 !== op.old) return { ok: false, conflict: true, current: v2 };
    sh.deleteRow(op.row);
    return { ok: true };
  }
  return { ok: false, error: '未知的操作 ' + op.op };
}

/* ---------- 改日期、加減天數：規則跟 worker/src/ops.js 的 daysOp 一樣 ---------- */

/** 分頁的欄數不夠就補（新分頁只有 26 欄） */
function ensureCols_(sh, n) {
  var max = sh.getMaxColumns();
  if (n > max) sh.insertColumnsAfter(max, n - max);
}
function isoOf_(v) {
  var m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(v || '');
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}
/** 第 1 列 B 欄開始連續的日期（yyyy-MM-dd） */
function planDates_(sh) {
  var n = Math.max(sh.getLastColumn(), 2), tz = sh.getParent().getSpreadsheetTimeZone();
  var rg = sh.getRange(1, 1, 1, n), vals = rg.getValues()[0], show = rg.getDisplayValues()[0], out = [];
  for (var c = 1; c < n; c++) {
    var x = toCell_(vals[c], show[c], '', null, tz), iso = isoOf_(x && x.v);
    if (!iso) break;
    out.push(iso);
  }
  return out;
}

/** 航班的格子屬於從哪一欄出發的那班（一班佔兩欄）；不是航班的格子回 0。vals、A 從 0 開始，r、c 從 1 開始 */
function flightStart_(vals, A, r, c) {
  var air = A.indexOf('天上交通') + 1, ground = A.indexOf('路上交通', air) + 1;
  if (!air || r < air || (ground && r >= ground)) return 0;
  var head = air;
  for (var k = air; k <= r; k++) if (A[k - 1] === '天上交通') head = k;
  if (r > head + 4) return 0;
  var cols = [];
  for (k = head + 1; k <= head + 4 && k <= vals.length && (!ground || k < ground) && (k === head + 1 || A[k - 1] !== '天上交通'); k++) {
    vals[k - 1].forEach(function (x, i) { if (x !== '' && i > 0 && cols.indexOf(i + 1) < 0) cols.push(i + 1); });
  }
  cols.sort(function (a, b) { return a - b; });
  for (var i = 0; i < cols.length; i++) {
    var a = cols[i];
    if (cols[i + 1] === a + 1) i++;
    if (c === a || c === a + 1) return a;
  }
  return 0;
}

/** 第一天改成 op.start、總共 op.days 天；天數從最後面加減，要拿掉的那幾天還有內容就不動 */
function daysOp_(sh, op) {
  var now = planDates_(sh), n = op.days, tz = sh.getParent().getSpreadsheetTimeZone();
  if (!now.length) return { ok: false, error: '行程表第 1 列找不到日期' };
  if (JSON.stringify(op.dates) !== JSON.stringify(now)) return { ok: false, error: '日期剛被別人改過，請再試一次' };
  var t0 = /^20\d{2}-\d{2}-\d{2}$/.test(op.start || '') ? Date.parse(op.start + 'T00:00:00Z') : NaN;
  if (isNaN(t0) || new Date(t0).toISOString().slice(0, 10) !== op.start) return { ok: false, error: '出發日格式不對' };
  if (!(typeof n === 'number' && Math.floor(n) === n && n >= 1 && n <= 60)) return { ok: false, error: '天數要在 1～60 之間' };

  var last = n + 1, was = now.length + 1; // 改完、現在的最後一天在哪一欄
  var nr = sh.getLastRow(), nc = Math.max(sh.getLastColumn(), was);
  var area = sh.getRange(1, 1, nr, nc), vals = area.getDisplayValues(), fx = area.getFormulas();
  var A = vals.map(function (r) { return r[0].trim(); });
  var region = A.indexOf('區域') + 1, air = A.indexOf('天上交通') + 1, ground = A.indexOf('路上交通') + 1;
  var label = function (v) { return '「' + String(v).slice(0, 20) + '」'; };
  // 自動算交通時間的公式不算內容
  var filled = function (r, c) { return c <= nc && vals[r - 1][c - 1] !== '' && !TRAVEL_RE_.test(fx[r - 1][c - 1]); };
  for (var c = last + 1; c <= was; c++) for (var r = 2; r <= nr; r++) {
    if (r === region || !filled(r, c)) continue;
    var a = flightStart_(vals, A, r, c);
    if (a && a <= last) continue; // 前一天出發的航班，抵達寫在這一欄
    return { ok: false, error: now[c - 2].slice(5).replace('-', '/') + ' 還有' + label(vals[r - 1][c - 1]) + '，請先移走或刪掉' };
  }
  // 要加的那幾欄，試算表裡可能已經寫了別的東西（航班的抵達本來就會多用一欄）
  for (c = was + 1; c <= last; c++) for (r = 1; r <= nr; r++) {
    if (filled(r, c) && !(air && r >= air && (!ground || r < ground))) return { ok: false, error: '試算表最後一天右邊還有' + label(vals[r - 1][c - 1]) + '，請先移走' };
  }
  // 橫跨到拿掉那幾天的住宿、租車要縮短；住宿最多住到最後一天的前一晚
  var cut = [];
  if (last < was) {
    var stay = A.indexOf('住宿') + 1, end = stay ? A.indexOf('Price (NT$)', stay) + 1 || stay + 5 : 0;
    sh.getRange(1, 1, nr, sh.getMaxColumns()).getMergedRanges().forEach(function (m) {
      var s = m.getColumn(), r0 = m.getRow();
      var lim = stay && r0 >= stay && r0 <= end ? Math.max(s, last - 1) : last;
      if (s >= 2 && m.getLastColumn() > lim) cut.push([m, r0, s, m.getNumRows(), s > last ? 0 : lim - s + 1]);
    });
  }

  ensureCols_(sh, last + 1); // 最後一天的航班抵達會多用一欄
  if (last > was) {
    // 日期的格式、欄寬跟最後一天一樣
    try {
      sh.getRange(1, was).copyTo(sh.getRange(1, was + 1, 1, last - was), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
      sh.setColumnWidths(was + 1, last - was, sh.getColumnWidth(was));
    } catch (e) { Logger.log('新的日期格式沒套用：' + e.message); }
  }
  var dates = [];
  for (var i = 0; i < n; i++) dates.push(Utilities.parseDate(new Date(t0 + i * 864e5).toISOString().slice(0, 10), tz, 'yyyy-MM-dd'));
  sh.getRange(1, 2, 1, n).setValues([dates]);
  if (region && last > was) for (c = was + 1; c <= last; c++) sh.getRange(region, c).setValue(vals[region - 1][was - 1]);
  cut.forEach(function (x) {
    x[0].breakApart();
    if (x[4] > 1 || (x[4] === 1 && x[3] > 1)) sh.getRange(x[1], x[2], x[3], x[4]).merge();
  });
  for (c = last + 1; c <= was; c++) {
    sh.getRange(1, c).clearContent();
    if (region) sh.getRange(region, c).clearContent();
    for (r = 2; r <= nr; r++) if (c <= nc && TRAVEL_RE_.test(fx[r - 1][c - 1])) sh.getRange(r, c).clearContent();
  }
  return { ok: true };
}

/** 離線的手機晚一點才送出、但那天已經被拿掉了：寫進去會看不到，所以不寫（航班的抵達本來就會多用一欄） */
function dayGone_(sh, op) {
  var c = Number(op.col);
  if (!(c >= 2) || !(op.op === 'append' || op.op === 'setStay' || (op.op === 'set' && op.v))) return false;
  var n = planDates_(sh).length;
  if (!n || c <= n + 1) return false;
  if (op.op === 'set' && c === n + 2) {
    var A = sh.getRange(1, 1, sh.getLastRow(), 1).getDisplayValues().map(function (x) { return x[0].trim(); });
    var air = A.indexOf('天上交通') + 1, ground = A.indexOf('路上交通') + 1;
    if (air && op.row >= air && (!ground || op.row < ground)) return false;
  }
  return true;
}

/* ---------- 改成員：規則跟 worker/src/ops.js 的 memberOp、rebase 一樣 ----------
 * 加減成員會移動「記帳」後面的欄位。離線的手機可能晚一點才送出照舊欄位寫的帳，
 * 所以每次在網頁改成員都記在指令碼屬性 MEMBER_LOG（改之前的名字、做了什麼），用來換算成現在的欄位。 */

function memberLog_() {
  try {
    var x = JSON.parse(PropertiesService.getScriptProperties().getProperty('MEMBER_LOG') || 'null');
    if (x && x.log) return x;
  } catch (e) {}
  return { ver: 0, log: [] };
}

/** 分攤寫了誰（成員的編號），一個都對不到是空的 */
function splitIdx_(v, names) {
  var low = names.map(function (n) { return n.toLowerCase(); }), out = [];
  String(v || '').split(/[,，、/]+/).forEach(function (t) {
    t = t.trim().toLowerCase();
    (low.indexOf(t) >= 0 ? [t] : t.split(/\s+/)).forEach(function (x) {
      var i = x ? low.indexOf(x) : -1;
      if (i >= 0 && out.indexOf(i) < 0) out.push(i);
    });
  });
  return out.sort(function (a, b) { return a - b; });
}

/** 分攤那格換成改成員之後的寫法。空白是「大家平分」：加了不分攤舊帳的人，就要寫出原本的名字 */
function splitAfter_(v, e) {
  var idx = splitIdx_(v, e.names), all = !idx.length || idx.length === e.names.length;
  if (e.act === 'rename') return idx.map(function (i) { return i === e.i ? e.name : e.names[i]; }).join(',');
  if (e.act === 'add') return all ? (e.share ? '' : e.names.join(',')) : idx.map(function (i) { return e.names[i]; }).join(',');
  return all ? '' : idx.filter(function (i) { return i !== e.i; }).map(function (i) { return e.names[i]; }).join(',');
}

/** 照舊成員欄位寫的操作 → 現在的欄位。回傳新的操作，或 { error } */
function rebase_(op) {
  if (op.op !== 'set' && op.op !== 'insert') return op;
  var L = memberLog_(), back = L.ver - op.mv;
  if (!(typeof op.mv === 'number' && op.mv >= 0 && back > 0)) return op;
  if (back > L.log.length) return { error: '成員改過很多次了，這筆沒有存，請重新記一次' };
  var list = L.log.slice(L.log.length - back);
  for (var k = 0; k < list.length; k++) {
    var e = list[k], s = 3 + e.names.length, next = Object.assign({}, op);
    var gone = { error: '「' + e.names[e.i] + '」已經不在成員裡，這筆沒有存，請重新記一次' };
    var col = function (c) { return e.act === 'add' ? (c >= s ? c + 1 : c) : e.act === 'remove' && c > 3 + e.i ? c - 1 : c; };
    var isGone = function (c) { return e.act === 'remove' && c === 3 + e.i; };
    // 只分給被移除的那個人：沒有人可以分
    var lost = function (v) { var x = splitIdx_(v, e.names); return e.act === 'remove' && x.length === 1 && x[0] === e.i && e.names.length > 1; };
    if (op.op === 'set') {
      var c0 = Number(op.col);
      if (isGone(c0)) return gone;
      if (c0 === s) {
        if (lost(op.v)) return gone;
        next.v = splitAfter_(op.v, e);
        if (op.old !== undefined && op.old !== null) next.old = splitAfter_(op.old, e);
      }
      next.col = col(c0);
    } else {
      var keys = Object.keys(op.cols || {}), cols = {};
      if (keys.some(function (x) { return isGone(Number(x)); })) return gone;
      keys.forEach(function (x) { cols[col(Number(x))] = op.cols[x]; });
      if (cols[2]) { // 一筆支出
        var v = (op.cols[s] && op.cols[s].v) || '';
        if (lost(v)) return gone;
        var to = splitAfter_(v, e);
        if (to) cols[col(s)] = { v: to }; else delete cols[col(s)];
      }
      next.cols = cols;
      if (op.checkCols) next.checkCols = op.checkCols.map(function (x) { return col(Number(x)); });
    }
    op = next;
  }
  return op;
}

/** 名字、分攤寫進格子：一律當文字，不要變成數字、日期、公式 */
function writeName_(range, v) {
  if (v === '') range.clearContent(); else range.setValue("'" + v);
}

function memberOp_(sh, op) {
  var lay;
  try { lay = expenseLayout_(sh); } catch (e) { return { ok: false, error: e.message }; }
  var nr = sh.getLastRow(), nc = sh.getLastColumn(), vals = sh.getRange(1, 1, nr, nc).getDisplayValues();
  var names = lay.people.map(function (c) { return vals[0][c - 1]; }), n = names.length, s = 3 + n;
  // 要跟範本一樣：成員從 C 欄連續排，接著是分攤、TOTAL
  if (!n || lay.people[n - 1] !== 2 + n || lay.totalCol !== s + 1 || vals[lay.headRow - 1][s - 1].trim() !== '分攤') {
    return { ok: false, error: '記帳分頁的欄位跟範本不一樣，請直接在試算表改成員' };
  }
  if (JSON.stringify(op.names) !== JSON.stringify(names)) return { ok: false, error: '成員剛被別人改過，請再試一次' };
  if (['rename', 'add', 'remove'].indexOf(op.act) < 0) return { ok: false, error: '未知的操作 member ' + op.act };
  var i = op.act === 'add' ? -1 : op.i;
  if (op.act !== 'add' && !(typeof i === 'number' && Math.floor(i) === i && i >= 0 && i < n)) return { ok: false, error: '找不到這位成員' };
  var name = String(op.name === undefined || op.name === null ? '' : op.name).trim().replace(/\s+/g, ' ');
  if (op.act !== 'remove') {
    if (!name || name.length > 20) return { ok: false, error: '名字要 1～20 個字' };
    if (/[,，、/;；()（）]/.test(name)) return { ok: false, error: '名字不能有逗號、頓號、斜線、分號、括號' };
    if (/\s/.test(name)) return { ok: false, error: '名字中間不能有空白' }; // 記帳第 2 列的公式用空白分開名字
    if (/^(total|分攤)$/i.test(name)) return { ok: false, error: '不能用「' + name + '」當名字' };
    if (names.some(function (x, k) { return k !== i && x.toLowerCase() === name.toLowerCase(); })) return { ok: false, error: '已經有「' + name + '」了' };
  }
  if (op.act === 'add' && n >= 8) return { ok: false, error: '最多 8 位成員' };
  if (op.act === 'remove' && n < 2) return { ok: false, error: '至少要有一位成員' };

  var rows = [];
  for (var r = lay.first; r <= nr; r++) if (vals[r - 1][1] !== '' && vals[r - 1][1] !== 'Clear') rows.push(r);
  if (op.act === 'remove') {
    var paid = sh.getRange(1, 3 + i, nr, 1).getValues();
    for (var k = 0; k < rows.length; k++) {
      var p = paid[rows[k] - 1][0], idx = splitIdx_(vals[rows[k] - 1][s - 1], names);
      if ((String(p).trim() !== '' && Number(p) !== 0) || (idx.indexOf(i) >= 0 && idx.length < n)) {
        return { ok: false, error: '「' + vals[rows[k] - 1][1] + '」是「' + names[i] + '」付的或有分攤，請先改那筆' };
      }
    }
  }
  // 先檢查全部的格子，沒問題才開始改
  var cells = op.act === 'rename' && Array.isArray(op.cells) ? op.cells.slice(0, 200) : [], plan = sh.getParent().getSheetByName('行程表'), links = [];
  for (k = 0; k < cells.length; k++) {
    var x = cells[k] || {}, cur = null;
    if (plan && x.row >= 1 && x.row <= plan.getLastRow() && x.col >= 2 && x.col <= plan.getLastColumn()) cur = cellJson_(plan.getRange(x.row, x.col));
    if (!cur || !x.old || cur.f || cur.v !== x.old || typeof x.v !== 'string' || x.v.length > 5000) return { ok: false, error: '航班剛被別人改過，請再試一次' };
    links.push(cur.l);
  }

  var e = { act: op.act, names: names };
  if (op.act !== 'add') e.i = i;
  if (op.act !== 'remove') e.name = name;
  if (op.act === 'add' && op.share === true) e.share = true;
  // 紀錄先寫：寫不進去（指令碼屬性滿了）就整個不改。一個屬性最多 9 KB，太長就丟掉最舊的
  var props = PropertiesService.getScriptProperties(), old = memberLog_(), log = old.log.concat([e]).slice(-50);
  while (log.length > 1 && unescape(encodeURIComponent(JSON.stringify(log))).length > 8000) log.shift();
  props.setProperty('MEMBER_LOG', JSON.stringify({ ver: old.ver + 1, log: log }));
  try {
    if (op.act === 'add') sh.insertColumnAfter(s - 1);
    if (op.act === 'remove') sh.deleteColumn(3 + i);
  } catch (err) {
    props.setProperty('MEMBER_LOG', JSON.stringify(old));
    return { ok: false, error: '試算表不能加減欄位（可能有保護的範圍），請在試算表改成員' };
  }
  var s2 = op.act === 'add' ? s + 1 : op.act === 'remove' ? s - 1 : s; // 現在的分攤欄
  if (op.act === 'add') {
    try {
      sh.getRange(1, s - 1, sh.getMaxRows(), 1).copyTo(sh.getRange(1, s, sh.getMaxRows(), 1), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
      sh.setColumnWidth(s, sh.getColumnWidth(s - 1));
    } catch (err) { Logger.log('新成員那欄的格式沒套用：' + err.message); }
  }
  if (op.act !== 'remove') writeName_(sh.getRange(1, op.act === 'add' ? s : 3 + i), name);
  rows.forEach(function (r) {
    var v = vals[r - 1][s - 1], to = splitAfter_(v, e);
    if (to !== v) writeName_(sh.getRange(r, s2), to);
  });
  cells.forEach(function (x, k) { write_(plan.getRange(x.row, x.col), x.v, links[k]); });

  // 試算表裡的應付、已付、差額、分類小計（網頁自己會算，公式沒更新成功不影響網頁）
  if (op.act !== 'rename') try {
    var people = [], L = columnLetter_;
    for (var c = 3; c < s2; c++) people.push(c);
    var head = sh.getRange(2, 1, 3, s2 + 1).getFormulas(); // 第 2～4 列
    if (people.some(function (c) { return head[0][c - 1]; })) splitFormulas_(sh, people, s2, s2 + 1, lay.first);
    if (op.act === 'add' && head[1][s - 2]) sh.getRange(3, s).setFormula('=SUM(' + L(s) + lay.first + ':' + L(s) + ')');
    if (/^=SUM\(/i.test(head[1][s2])) sh.getRange(3, s2 + 1).setFormula('=SUM(' + L(3) + '3:' + L(s2 - 1) + '3)');
    sectionTotals_(sh, lay.first, people, s2 + 1);
  } catch (err) { Logger.log('記帳的公式沒更新：' + err.message); }
  return { ok: true };
}

/** 行程表剛插入的列：不沿用隔壁列的合併；A 欄有標籤（天上交通、Price）才用標籤的樣式 */
function planRowStyle_(sh, r, label) {
  try { sh.getRange(r, 1, 1, sh.getMaxColumns()).breakApart(); } catch (e) {} // 有直向合併跨過這列就算了
  sh.getRange(r, 1).setFontWeight(label ? 'bold' : 'normal').setBackground(label ? '#eef4fa' : null);
}

/** 行程表：r1～r2 列，從 col 起橫向合併 nights 欄；跟別段重疊就不動（跟 worker/src/ops.js 的 setStay 一樣） */
function setStay_(sh, op) {
  if (sh.getName() !== '行程表') return { ok: false, error: '只有行程表可以合併' };
  var col = Number(op.col), n = Number(op.nights), r1 = Number(op.r1), r2 = Number(op.r2);
  var whole = [col, n, r1, r2].every(function (x) { return Math.floor(x) === x; });
  if (!(whole && r1 >= 1 && r2 >= r1 && r2 - r1 <= 10)) return { ok: false, error: '住宿列的範圍不對' };
  if (!(col >= 2 && n >= 1 && n <= 60)) return { ok: false, error: '住宿晚數要在 1～60 之間' };
  var c1 = col + n - 1, rows = r2 - r1 + 1;
  if (r2 > sh.getMaxRows() || c1 > sh.getMaxColumns()) return { ok: false, error: '超出範圍' };
  if (op.label !== undefined && sh.getRange(r1, 1).getDisplayValue().trim() !== op.label) return { ok: false, error: '行程表剛被改過，請重新整理再試一次' };

  // 租車那格的文字對不上（列移動過）：不動，免得拆到別段。舊網頁沒帶 old 就不比
  if (op.old !== undefined && op.old !== null) {
    var now = cellJson_(sh.getRange(r1, col)), nowV = now ? now.v : '';
    if (nowV !== op.old) return { ok: false, conflict: true, current: nowV };
  }

  var merges = sh.getRange(r1, 1, rows, sh.getMaxColumns()).getMergedRanges();
  if (merges.some(function (m) { return m.getNumRows() > 1; })) return { ok: false, error: '這裡有直向合併的儲存格，請在試算表調整' };
  var width = Math.max(sh.getLastColumn(), c1);
  var area = sh.getRange(r1, 1, rows, width), vals = area.getDisplayValues(), fx = area.getFormulas();
  // 自動算交通時間的公式不算「有資料」
  var empty = function (c) {
    if (c > width) return true;
    for (var i = 0; i < rows; i++) if (vals[i][c - 1] !== '' && !TRAVEL_RE_.test(fx[i][c - 1])) return false;
    return true;
  };
  var hit = merges.filter(function (m) { return m.getColumn() <= c1 && m.getLastColumn() >= col; });
  var taken = hit.some(function (m) { return m.getColumn() !== col && !empty(m.getColumn()); });
  for (var c = col + 1; c <= c1 && !taken; c++) {
    var c0 = c;
    if (!hit.some(function (m) { return m.getColumn() <= c0 && m.getLastColumn() >= c0; }) && !empty(c)) taken = true;
  }
  if (taken) return { ok: false, error: '跟其他住宿的日期重疊了' };

  hit.forEach(function (m) {
    var s = m.getColumn();
    m.breakApart();
    // 沒填資料的舊住宿拿掉了，它的交通時間公式也不要留著
    if (s !== col && s <= width && TRAVEL_RE_.test(fx[m.getRow() - r1][s - 1])) sh.getRange(m.getRow(), s).clearContent();
  });
  if (n > 1) {
    sh.getRange(r1, col + 1, rows, n - 1).clearContent(); // 上面確認過是空的，只可能有公式
    sh.getRange(r1, col, rows, n).mergeAcross();
  }
  if (op.del) for (var i = 0; i < rows; i++) if (fx[i][col - 1]) sh.getRange(r1 + i, col).clearContent();
  return { ok: true };
}

/**
 * 整批改完後，住宿或住宿的地址有變就更新「從上一站約多久」的公式：第一間從抵達機場算，後面每間從上一間有填地址的算。
 * 只動範本那種（有 "auto"）的公式，和剛新增那間的空格；自己改過起點的、自己打的字都不動。
 */
var TRAVEL_RE_ = /^=GOOGLEMAPS_DURATION\(/i;
function travelFormulas_(sh, ops, results) {
  if (!sh || typeof GOOGLEMAPS_DURATION !== 'function' || typeof groundBlock_ !== 'function') return; // 沒有 Travel.gs，或是舊版
  var edits = (Array.isArray(ops) ? ops : []).filter(function (op, i) {
    return op.sheet === '行程表' && (op.op === 'setStay' || op.op === 'set') && results[i] && results[i].ok;
  });
  if (!edits.length) return;
  var last = sh.getLastRow(), width = sh.getLastColumn();
  var A = sh.getRange(1, 1, last, 1).getDisplayValues().map(function (x) { return x[0].trim(); });
  var rStay = A.indexOf('住宿') + 1;
  if (!rStay) return;
  var rAddr = A.indexOf('地址', rStay) + 1, rAir = A.indexOf('天上交通') + 1, rHotel = A.indexOf('酒店', rStay) + 1;
  var ground = groundBlock_(sh);
  if (!rAddr || !rAir || !ground) return;
  var fresh = {}, changed = false; // fresh：剛設定住幾晚的那幾欄（新增的住宿）
  edits.forEach(function (op) {
    if (op.op === 'setStay' ? op.label === '住宿' : Number(op.row) === rAddr) changed = true; // 租車也用 setStay，跟住宿無關
    if (op.op === 'setStay' && op.label === '住宿' && !op.del) fresh[op.col] = true;
  });
  if (!changed) return;
  var row = function (r) { return r ? sh.getRange(r, 1, 1, width).getDisplayValues()[0] : []; };
  var days = row(1), name = row(rStay + 1), hotel = row(rHotel), addr = row(rAddr), travel = row(rStay);
  var fx = sh.getRange(rStay, 1, 1, width).getFormulas()[0];
  var lastDay = 1;
  days.forEach(function (d, i) { if (i > 0 && d !== '') lastDay = i + 1; });
  var spans = {};
  sh.getRange(rStay, 1, 1, sh.getMaxColumns()).getMergedRanges().forEach(function (m) { spans[m.getColumn()] = m.getLastColumn(); });
  var auto = /^=GOOGLEMAPS_DURATION\(\s*([^,]+?)\s*,[\s\S]*"auto"/i;
  var plain = function (a) { return a.replace(/\$/g, '').toUpperCase(); };
  var airport = '$C$' + (rAir + 3);
  var prev = '';
  for (var c = 2; c <= lastDay; c++) {
    var isNew = !!fresh[c], m = auto.exec(fx[c - 1] || '');
    var stay = isNew || spans[c] || m || name[c - 1] || hotel[c - 1] || addr[c - 1];
    if (!stay) continue;
    var from = prev || airport;
    var old = m ? plain(m[1]) : '';
    var ours = old === plain(airport) || new RegExp('^[A-Z]+' + rAddr + '$').test(old); // 起點是機場或別間的地址，才是自動帶的
    if (m ? ours && old !== plain(from) && !(!prev && old === plain(airport)) : isNew && !fx[c - 1] && !travel[c - 1]) {
      sh.getRange(rStay, c).setFormula('=GOOGLEMAPS_DURATION(' + from + ', ' + columnLetter_(c) + rAddr + ', "auto", $B$' + ground[0] + ':$' + columnLetter_(lastDay + 1) + '$' + ground[1] + ', ' + c + ')');
    }
    if (addr[c - 1].trim()) prev = columnLetter_(c) + rAddr; // 沒填地址的算不出來，不拿來當下一間的起點
    if (spans[c]) c = spans[c];
  }
}

/** 找空位時要是空的欄：再加 A 欄——記帳、美食景點的分類標題只有 A 欄有字，不能當成空位。
 * 物品分頁例外：每一欄是一個分類，A 欄有東西的列，別欄照樣可以寫。跟 worker/src/ops.js 的 guardCols 一樣 */
function guardCols_(sh, cols) {
  var out = cols.map(Number).filter(function (c, i, a) { return c >= 1 && a.indexOf(c) === i; });
  if (sh.getName() !== '物品' && out.indexOf(1) < 0) out.push(1);
  return out;
}

/** 記帳：op.section（分類名稱）→ 用現在試算表裡的位置改掉 op.startRow／op.endRow（跟網頁 parseMoney 的分法一樣）；
 * 找不到那個分類就照網頁給的列號。跟 worker/src/ops.js 的 sectionRange 一樣 */
function sectionRange_(sh, op) {
  if (sh.getName() !== '記帳' || !op.section) return;
  var lay = expenseLayout_(sh), last = sh.getLastRow();
  if (last < lay.first) return;
  var n = last - lay.first + 1;
  var v = sh.getRange(lay.first, 1, n, 2).getValues(), d = sh.getRange(lay.first, 1, n, 2).getDisplayValues();
  var heads = [], clear = 0;
  for (var i = 0; i < n; i++) {
    if (d[i][1].trim() === 'Clear') { clear = lay.first + i; continue; }
    if (d[i][0].trim() !== '' && d[i][1] === '' && !(v[i][0] instanceof Date) && !/^\d{1,4}[-\/.]\d{1,2}([-\/.]\d{1,4})?$/.test(d[i][0].trim())) heads.push({ name: d[i][0].trim(), r: lay.first + i });
  }
  var name = String(op.section).trim();
  for (var k = 0; k < heads.length; k++) {
    if (heads[k].name !== name) continue;
    op.startRow = heads[k].r + 1;
    op.endRow = heads[k + 1] ? heads[k + 1].r : clear > heads[k].r ? clear : undefined;
    return;
  }
}

/** 在 startRow ~ endRow-1 找第一個 checkCols 都空白的列；找不到就在 endRow 前插入一列（沒有 endRow 就用最後面） */
function findTargetRow_(sh, startRow, endRow, checkCols) {
  var end = endRow || sh.getLastRow() + 1;
  for (var r = startRow; r < end; r++) {
    var empty = checkCols.every(function (c) { return sh.getRange(r, c).getDisplayValue() === ''; });
    if (empty) return { row: r, inserted: false };
  }
  if (endRow) {
    sh.insertRowBefore(endRow);
    return { row: endRow, inserted: true };
  }
  return { row: sh.getLastRow() + 1, inserted: false };
}

function write_(range, v, l, clearLink) {
  v = v === undefined || v === null ? '' : String(v);
  if (l && !/^https?:\/\//i.test(String(l))) l = ''; // 連結只收 http(s)
  if (l && v !== '') {
    range.setRichTextValue(SpreadsheetApp.newRichTextValue().setText(v).setLinkUrl(l).build());
  } else if (clearLink && v !== '') {
    // 調換行程順序時，確保原本那格的連結不會留下來
    range.setRichTextValue(SpreadsheetApp.newRichTextValue().setText(v).build());
  } else if (v === '') {
    range.clearContent();
  } else {
    range.setValue(asText_(v) && (v.charAt(0) === '=' || range.getNumberFormat() !== '@') ? "'" + v : v); // 已經設成純文字的格子不會被轉換，不用加 '
  }
}

/**
 * 這些字前面要加 '，試算表才會照原文存：= 開頭的公式，還有會被當成日期、百分比、金額、數字的
 * （7-11、1/2、50%、0 開頭的電話、超過 15 位數的訂位代號、TRUE）。
 * 照舊交給試算表：一般的數字（跟 worker/src/ops.js 的 normalize 一樣）、完整的日期 yyyy-mm-dd；網址、沒有數字的字、長句子本來就不會被轉換
 */
function asText_(v) {
  if (v.charAt(0) === '=') return true;
  if (/^-?[1-9]\d{0,2}(,\d{3}){1,4}(\.\d+)?$|^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v.trim())) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  return /^\s*(true|false)\s*$/i.test(v) || (v.length <= 60 && /[\d０-９]/.test(v) && !/https?:\/\//i.test(v));
}

/** {op:'setting', sheet:'設定', key, v}：「設定」分頁 A 欄找 key，寫在 B 欄 */
function setting_(ss, op) {
  var key = String(op.key || ''), v = String(op.v == null ? '' : op.v);
  if (!SETTINGS[key]) return { ok: false, error: '不認得這個設定' };
  if (SETTINGS[key].indexOf(v) < 0) return { ok: false, error: '這個設定不能填「' + v + '」' };
  var sh = ss.getSheetByName('設定');
  if (!sh) {
    sh = ss.insertSheet('設定', ss.getSheets().length);
    sh.getRange(1, 1, 1, 2).setValues([['項目', '設定']]);
  }
  var keys = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 1).getDisplayValues();
  var r = -1;
  for (var k = 1; k < keys.length; k++) if (String(keys[k][0]).trim() === key) { r = k + 1; break; }
  if (r < 0) { r = Math.max(sh.getLastRow(), 1) + 1; sh.getRange(r, 1).setValue(key); }
  sh.getRange(r, 2).setValue(v);
  return { ok: true };
}

/** only：只讀這些分頁（陣列）；沒給就全部讀 */
function readAll_(only) {
  var ss = SpreadsheetApp.getActive();
  var tz = ss.getSpreadsheetTimeZone();
  var out = { title: ss.getName(), updated: new Date().toISOString(), source: 'live', sheets: {} };
  SHEETS.concat(EXTRA_SHEETS).forEach(function (name) {
    if (Array.isArray(only) && only.length && only.indexOf(name) < 0) return;
    var sh = ss.getSheetByName(name);
    if (!sh) return;
    var nr = sh.getLastRow(), nc = sh.getLastColumn();
    var rows = [], merges = [];
    if (nr > 0 && nc > 0) {
      var range = sh.getRange(1, 1, nr, nc);
      var values = range.getValues();
      var display = range.getDisplayValues();
      var formulas = range.getFormulas();
      var rich = range.getRichTextValues();
      for (var r = 0; r < nr; r++) {
        var row = [];
        for (var c = 0; c < nc; c++) {
          row.push(toCell_(values[r][c], display[r][c], formulas[r][c], rich[r][c], tz));
        }
        while (row.length && row[row.length - 1] === null) row.pop();
        rows.push(row);
      }
      while (rows.length && rows[rows.length - 1].length === 0) rows.pop();
      range.getMergedRanges().forEach(function (m) {
        merges.push([m.getRow() - 1, m.getColumn() - 1, m.getLastRow() - 1, m.getLastColumn() - 1]);
      });
    }
    out.sheets[name] = { rows: rows, merges: merges };
    if (name === '記帳') {
      var ml = memberLog_(); // 在網頁改過成員的紀錄（見 rebase_）
      if (ml.ver) { out.sheets[name].mver = ml.ver; out.sheets[name].mlog = ml.log; }
    }
  });
  return out;
}

function cellJson_(range) {
  var tz = range.getSheet().getParent().getSpreadsheetTimeZone();
  return toCell_(range.getValue(), range.getDisplayValue(), range.getFormula(), range.getRichTextValue(), tz);
}

// 與 scripts/build_snapshot.py 的輸出格式一致：{v: 文字, l?: 連結, f?: 1 表示公式}
function toCell_(value, display, formula, rich, tz) {
  var v;
  if (value instanceof Date) {
    if (value.getFullYear() < 1900) {
      // 只有時間的格子：1899 年的時區換算會差幾分鐘，直接用顯示文字
      v = display;
    } else {
      var hm = Utilities.formatDate(value, tz, 'HH:mm');
      v = Utilities.formatDate(value, tz, 'yyyy-MM-dd') + (hm !== '00:00' ? ' ' + hm : '');
    }
  } else if (typeof value === 'number') {
    v = String(Math.round(value * 100) / 100);
  } else {
    v = display;
  }
  if (v === '' || v === null || v === undefined) return null;
  var cell = { v: String(v) };
  var link = null;
  if (rich) {
    link = rich.getLinkUrl();
    if (!link) {
      var runs = rich.getRuns();
      for (var i = 0; i < runs.length && !link; i++) link = runs[i].getLinkUrl();
    }
  }
  if (!link && formula) {
    var m = formula.match(/^=HYPERLINK\(\s*"([^"]+)"/i);
    if (m) link = m[1];
  }
  if (link && /^https?:\/\//i.test(link)) cell.l = link; // 只回傳 http(s) 連結
  if (formula) cell.f = 1;
  return cell;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * 【只需執行一次】把「記帳」分頁第 2～4 列的公式改成依實際分攤計算。
 * 在 Apps Script 編輯器上方的函式選單選 setupExpenseSplit，按「執行」。
 *
 *  第 2 列（應付）：每個人依「分攤」欄（最後一位成員右邊，例如 G 欄）計算該付多少；空白 = 全員平分
 *  分攤欄如果還在別的地方（例如 I 欄），會自動搬過來。之後移動了標題列，再執行一次即可。
 *  第 3 列（已付）：不變
 *  第 4 列（差額）：已付 − 自己的應付
 * 執行完會在「執行記錄」顯示驗算結果。
 */
function setupExpenseSplit() {
  var sh = SpreadsheetApp.getActive().getSheetByName('記帳');
  if (!sh) throw new Error('找不到「記帳」分頁');
  var lastCol = sh.getLastColumn();
  var head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  var totalCol = head.findIndex(function (x) { return x.trim().toUpperCase() === 'TOTAL'; }) + 1; // 1 起算
  if (!totalCol) throw new Error('第 1 列找不到 TOTAL');
  var people = [];
  for (var c = 3; c < totalCol; c++) if (head[c - 1].trim()) people.push(c);
  if (!people.length) throw new Error('第 1 列找不到成員名字');

  // 「item」標題列、分攤欄
  var colB = sh.getRange(1, 2, sh.getLastRow(), 1).getDisplayValues();
  var headRow = 0;
  for (var r = 0; r < colB.length; r++) if (colB[r][0].trim().toLowerCase() === 'item') { headRow = r + 1; break; }
  if (!headRow) throw new Error('B 欄找不到 item 標題列');
  var hdr = sh.getRange(headRow, 1, 1, Math.max(lastCol, totalCol + 1)).getDisplayValues()[0];
  // 分攤欄放在最後一位成員右邊（例如 G 欄）；那欄被占用時才放 TOTAL 右邊
  var lastRow = sh.getLastRow();
  var want = people[people.length - 1] + 1;
  var wantFree = want < totalCol && !head[want - 1].trim();
  var splitCol = hdr.findIndex(function (x) { return x.trim() === '分攤'; }) + 1;
  if (wantFree && splitCol && splitCol !== want) {
    var target = sh.getRange(headRow, want, lastRow - headRow + 1, 1);
    var empty = target.getDisplayValues().every(function (r) { return r[0] === ''; });
    if (empty) {
      // 和「剪下 → 貼上」一樣，引用這一欄的公式會自動跟著改
      sh.getRange(headRow, splitCol, lastRow - headRow + 1, 1).moveTo(target);
      Logger.log('分攤欄已從 ' + columnLetter_(splitCol) + ' 欄移到 ' + columnLetter_(want) + ' 欄');
      splitCol = want;
    } else {
      Logger.log('⚠️ ' + columnLetter_(want) + ' 欄已經有資料，分攤欄留在 ' + columnLetter_(splitCol) + ' 欄');
    }
  }
  if (!splitCol) splitCol = wantFree ? want : totalCol + 1;
  if (!sh.getRange(headRow, 1).getDisplayValue()) sh.getRange(headRow, 1).setValue('日期');
  if (!sh.getRange(headRow, splitCol).getDisplayValue()) sh.getRange(headRow, splitCol).setValue('分攤');

  var first = headRow + 1;
  splitFormulas_(sh, people, splitCol, totalCol, first);
  sh.getRange(2, 2).setValue('應付（依分攤）');

  sectionTotals_(sh, first, people, totalCol);
  SpreadsheetApp.flush();

  // 驗算：用程式算一次，和公式結果比對
  var n = lastRow - first + 1;
  var vals = sh.getRange(first, 1, n, Math.max(lastCol, splitCol)).getValues();
  var names = people.map(function (c) { return head[c - 1].trim().toLowerCase(); });
  var owed = people.map(function () { return 0; });
  vals.forEach(function (row) {
    var t = people.reduce(function (s, c) { return s + (typeof row[c - 1] === 'number' ? row[c - 1] : 0); }, 0);
    if (!t) return;
    var toks = String(row[splitCol - 1] || '').toLowerCase().split(/[,，、\/\s]+/).filter(String);
    var idx = names.map(function (nm, i) { return toks.indexOf(nm) >= 0 ? i : -1; }).filter(function (i) { return i >= 0; });
    if (!idx.length) idx = names.map(function (_, i) { return i; });
    idx.forEach(function (i) { owed[i] += t / idx.length; });
  });
  var got = people.map(function (c) { return sh.getRange(2, c).getValue(); });
  var ok = got.every(function (g, i) { return typeof g === 'number' && Math.abs(g - owed[i]) < 0.5; });
  Logger.log('公式結果：' + JSON.stringify(got));
  Logger.log('程式驗算：' + JSON.stringify(owed.map(function (x) { return Math.round(x * 100) / 100; })));
  Logger.log(ok ? '✅ 公式已更新，結果與驗算一致' : '⚠️ 公式結果與驗算不一致，請把這段執行記錄貼給 Claude');
}

/** 記帳第 2 列（應付，依分攤欄計算）和第 4 列（差額）的公式；first 是明細的第一列 */
function splitFormulas_(sh, people, splitCol, totalCol, first) {
  var L = columnLetter_;
  var rng = function (col) { return L(col) + '$' + first + ':' + L(col); };
  var tot = people.map(rng).join('+');
  var sp = '","&REGEXREPLACE(LOWER(TRIM(' + rng(splitCol) + ')),"[,，、/ ]+",",")&","';
  var has = function (nameCell) { return 'ISNUMBER(SEARCH(","&LOWER(' + nameCell + ')&",",sp))'; };
  var cnt = people.map(function (c) { return has(L(c) + '$1'); }).join('+');

  // 第 2 列先取消合併，再每人一格公式
  sh.getRange(2, people[0], 1, people[people.length - 1] - people[0] + 1).breakApart();
  people.forEach(function (c) {
    var me = has(L(c) + '$1');
    sh.getRange(2, c).setFormula(
      '=ARRAYFORMULA(LET(tot,IFERROR(' + tot + ',0),sp,' + sp + ',cnt,' + cnt + ',' +
      'SUM(IF(cnt=0,tot/' + people.length + ',IFERROR(' + me + '*tot/cnt,0)))))');
    sh.getRange(4, c).setFormula('=' + L(c) + '3-' + L(c) + '2');
  });
  sh.getRange(2, totalCol).setFormula('=SUM(' + L(people[0]) + '2:' + L(people[people.length - 1]) + '2)');
}

/**
 * 每個分類的標題列（A 欄有字、B 欄空白），在 TOTAL 欄顯示這個分類的總花費。
 * 範圍一路算到下一個分類的標題列：網頁在分類最後面插入新列時，範圍會自動跟著變大。
 */
function sectionTotals_(sh, first, people, totalCol) {
  var lastRow = sh.getLastRow();
  if (lastRow < first) return [];
  var ab = sh.getRange(first, 1, lastRow - first + 1, 2).getValues();
  var heads = [];
  ab.forEach(function (r, i) { if (r[0] !== '' && r[1] === '' && !(r[0] instanceof Date)) heads.push(first + i); });
  var p0 = columnLetter_(people[0]), p1 = columnLetter_(people[people.length - 1]);
  var done = [];
  heads.forEach(function (hr, i) {
    var cell = sh.getRange(hr, totalCol);
    if (cell.getDisplayValue() !== '' && !cell.getFormula()) {
      Logger.log('⚠️ ' + columnLetter_(totalCol) + hr + ' 已經有內容，沒有放分類小計');
      return;
    }
    var next = heads[i + 1];
    cell.setFormula('=SUM(' + p0 + (hr + 1) + ':' + p1 + (next ? next : '') + ')');
    done.push(hr);
  });
  SpreadsheetApp.flush();
  Logger.log('分類小計：' + done.map(function (hr) {
    return sh.getRange(hr, 1).getDisplayValue() + ' ' + sh.getRange(hr, totalCol).getDisplayValue();
  }).join('、'));
  return done;
}

/** 記帳分頁的版面：成員欄、TOTAL 欄、item 標題列 */
function expenseLayout_(sh) {
  var lastCol = sh.getLastColumn();
  var head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  var totalCol = head.findIndex(function (x) { return x.trim().toUpperCase() === 'TOTAL'; }) + 1;
  if (!totalCol) throw new Error('記帳第 1 列找不到 TOTAL');
  var people = [];
  for (var c = 3; c < totalCol; c++) if (head[c - 1].trim()) people.push(c);
  var colB = sh.getRange(1, 2, sh.getLastRow(), 1).getDisplayValues();
  var headRow = 0;
  for (var r = 0; r < colB.length; r++) if (colB[r][0].trim().toLowerCase() === 'item') { headRow = r + 1; break; }
  if (!headRow) throw new Error('記帳 B 欄找不到 item 標題列');
  return { people: people, totalCol: totalCol, headRow: headRow, first: headRow + 1 };
}

function columnLetter_(col) {
  var s = '';
  while (col > 0) { var m = (col - 1) % 26; s = String.fromCharCode(65 + m) + s; col = Math.floor((col - 1) / 26); }
  return s;
}

/* =====================================================================
 * 產生範本試算表
 *
 * 平常由選單「🧳 旅行網頁 → 🚀 建立旅行網頁」呼叫（Setup.gs 會把表單內容傳進來）。
 * 也可以在編輯器直接執行 setupTemplate，這時用下面 TEMPLATE 的設定。
 *
 * 已經有資料的分頁不會被覆蓋：同名分頁裡有東西時會直接停下來。
 * ===================================================================== */
var TEMPLATE = {
  title: '我的旅行',                       // 試算表名稱，也是網頁標題
  start: '2027-03-01',                      // 出發日（yyyy-MM-dd）
  days: 5,                                  // 共幾天
  people: ['小明', '小華', '小美', '阿強'],  // 成員（記帳用，2～8 人）
  region: '東京都',                          // 每天預設的「區域」（網頁靠這裡查地圖、天氣、當地貨幣）
  sample: true,                             // 要不要放範例資料（看懂格式後可以刪掉）
};

function setupTemplate(opts) {
  var T = opts && opts.days ? opts : TEMPLATE;
  var ss = SpreadsheetApp.getActive();
  if (!ss) throw new Error('請從試算表的「擴充功能 → Apps Script」打開這個專案再執行');
  if (!(T.days >= 1 && T.days <= 60)) throw new Error('TEMPLATE.days 要在 1～60 之間');
  if (!(T.people && T.people.length >= 1 && T.people.length <= 8)) throw new Error('TEMPLATE.people 要有 1～8 個人');
  var start = new Date(T.start + 'T00:00:00');
  if (isNaN(start)) throw new Error('TEMPLATE.start 的日期格式要像 2027-03-01');

  // 先檢查，全部沒問題才開始建，避免建到一半
  SHEETS.forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (sh && sh.getLastRow() > 0) throw new Error('「' + name + '」分頁已經有資料，為了不覆蓋，已停止。請用空白試算表，或先刪掉這個分頁。');
  });
  // 原本空白的「工作表1」和範本的「👋 開始」說明頁，建好後刪掉
  var blanks = ss.getSheets().filter(function (sh) { return SHEETS.indexOf(sh.getName()) < 0 && (sh.getLastRow() === 0 || sh.getName().indexOf('👋') === 0); });
  T.cc = T.cc || regionCountry_(T.region);

  var get = function (name) { return ss.getSheetByName(name) || ss.insertSheet(name); };
  tplPlan_(get('行程表'), T, start);
  tplMoney_(get('記帳'), T, start);
  tplPlaces_(get('吃'), get('景點'), T);
  tplPack_(get('物品'), T);
  tplPhrases_(get('日常用語'), T);
  tplNotes_(get('備註'), T);

  // 分頁照網頁的順序排，刪掉原本空白的「工作表1」
  SHEETS.forEach(function (name, i) { ss.setActiveSheet(ss.getSheetByName(name)); ss.moveActiveSheet(i + 1); });
  blanks.forEach(function (sh) { if (ss.getSheets().length > 1) ss.deleteSheet(sh); });
  ss.setActiveSheet(ss.getSheetByName('行程表'));
  if (T.title) ss.rename(T.title);
  SpreadsheetApp.flush();

  // 記帳的分攤公式、分類小計（和舊試算表升級用的是同一個函式）
  setupExpenseSplit();
  Logger.log('✅ 範本建好了：' + SHEETS.join('、'));
  Logger.log('下一步：試算表上方選單「🧳 旅行網頁 → 🚀 建立旅行網頁」會自動發布');
}

function tplLink_(text, query) {
  return SpreadsheetApp.newRichTextValue().setText(text)
    .setLinkUrl('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query || text)).build();
}

function tplLabels_(sh, rows) {
  rows.forEach(function (r) { sh.getRange(r, 1).setFontWeight('bold').setBackground('#eef4fa'); });
}

/** 行程表：第 1 列日期，A 欄是標籤（區域、天上交通、路上交通、住宿…、行程） */
function tplPlan_(sh, T, start) {
  var n = T.days;
  var R = { region: 2, air: 4, ground: 10, groundPrice: 13, stay: 15, hotel: 17, addr: 18, people: 19, stayPrice: 20, plan: 22 };
  ensureCols_(sh, n + 2); // 超過 25 天，新分頁的 26 欄不夠
  var dates = [];
  for (var i = 0; i < n; i++) { var d = new Date(start); d.setDate(d.getDate() + i); dates.push(d); }
  sh.getRange(1, 2, 1, n).setValues([dates]).setNumberFormat('m/d (ddd)').setFontWeight('bold');
  sh.getRange(1, 1).setValue('日期').setFontWeight('bold');
  var labels = [[R.region, '區域'], [R.air, '天上交通'], [R.ground, '路上交通'], [R.groundPrice, 'Price (NT$)'],
    [R.stay, '住宿'], [R.hotel, '酒店'], [R.addr, '地址'], [R.people, '人數'], [R.stayPrice, 'Price (NT$)'], [R.plan, '行程']];
  labels.forEach(function (x) { sh.getRange(x[0], 1).setValue(x[1]); });
  tplLabels_(sh, labels.map(function (x) { return x[0]; }));
  sh.getRange(R.region, 2, 1, n).setValues([dates.map(function () { return T.region || ''; })]);

  // 住宿：每一段住宿把那幾天的儲存格合併（網頁靠合併範圍判斷住哪幾晚）
  var nights = Math.max(1, n - 1);
  var half = nights >= 2 ? Math.ceil(nights / 2) : nights;
  var stays = nights >= 2 ? [[2, half], [2 + half, nights - half]] : [[2, 1]];
  stays.forEach(function (s) {
    for (var r = R.stay; r <= R.stayPrice; r++) if (s[1] > 1) sh.getRange(r, s[0], 1, s[1]).merge();
  });
  // 從上一站到這間住宿的交通時間（Travel.gs 的 GOOGLEMAPS_DURATION，網頁顯示「從上一站約…」）：
  // 第一間從去程的抵達機場（第一天航班的抵達那欄）算，後面每間從上一間的地址算；
  // "auto"：這天路上交通有租車、開車就算開車，不然算大眾運輸
  var L = columnLetter_;
  // 範圍到住宿前一列：路上交通可以加好幾段，改了公式會重算
  var ground = '$B$' + R.ground + ':$' + L(n + 2) + '$' + (R.stay - 1);
  stays.forEach(function (s, i) {
    var from = i === 0 ? '$C$' + (R.air + 3) : L(stays[i - 1][0]) + R.addr;
    sh.getRange(R.stay, s[0]).setFormula('=GOOGLEMAPS_DURATION(' + from + ', ' + L(s[0]) + R.addr + ', "auto", ' + ground + ', ' + s[0] + ')');
  });

  if (T.sample) {
    // 去程：出發 / 抵達兩欄一組，放在第一天；回程放在最後一天和它右邊那欄（3 天以上才放，否則會和去程撞欄）
    var dest = /東京/.test(T.region || '') ? '成田 (NRT)' : '（目的地機場）';
    var fl = [['範例航空', 'XX123'], ['09:00', '13:00'], ['桃園 (TPE)', dest], ['T1', 'T2']];
    sh.getRange(R.air + 1, 2, 4, 2).setValues(fl);
    if (n >= 3) sh.getRange(R.air + 1, n + 1, 4, 2).setValues([['範例航空', 'XX456'], ['15:00', '18:00'], [dest, '桃園 (TPE)'], ['T2', 'T1']]);
    sh.getRange(R.ground, 2, 2, 1).setValues([[/東京/.test(T.region || '') ? '機場 → 飯店：成田特快' : '機場 → 飯店：機場快線'], ['（一格寫一段交通）']]);
    sh.getRange(R.groundPrice, 2).setValue(1500);
    var tokyo = /東京/.test(T.region || '');
    var city = T.region || '';
    var hotels = tokyo ? [['範例飯店 A（點兩下改名字，可以貼訂房連結）', '淺草', '東京都台東区浅草1丁目', 4, 12000],
      ['範例飯店 B', '新宿', '東京都新宿区西新宿1丁目', 4, 15000]]
      : [['範例飯店 A（點兩下改名字，可以貼訂房連結）', city, city, T.people.length, 12000],
        ['範例飯店 B', city, city, T.people.length, 15000]];
    stays.forEach(function (s, i) {
      var h = hotels[i] || hotels[0];
      sh.getRange(R.stay + 1, s[0]).setValue(h[0]);
      sh.getRange(R.hotel, s[0]).setValue(h[1]);
      sh.getRange(R.addr, s[0]).setValue(h[2]);
      sh.getRange(R.people, s[0]).setValue(h[3]);
      sh.getRange(R.stayPrice, s[0]).setValue(h[4]);
    });
    var themes = ['抵達', '市區散步', '購物', '自由活動', '回家'];
    var items = tokyo ? [['15:00 Check-in', '淺草寺'], ['東京晴空塔', '築地場外市場'], ['澀谷 Sky', '明治神宮'], ['上野公園'], []]
      : [['15:00 Check-in', '（範例）想去的景點'], ['（範例）點兩下改成景點名稱'], ['（範例）一格寫一站'], [], []];
    for (var c = 0; c < n; c++) {
      var t = c === n - 1 ? themes[4] : themes[Math.min(c, 3)];
      sh.getRange(R.plan, c + 2).setValue(t);
      var its = c === n - 1 ? [] : (items[c] || []);
      its.forEach(function (x, k) { sh.getRange(R.plan + 1 + k, c + 2).setRichTextValue(tplLink_(x, x + ' ' + (T.region || ''))); });
    }
  }
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);
  sh.setColumnWidth(1, 110);
  sh.setColumnWidths(2, n + 1, 170);
}

/** 記帳：第 1 列成員 + TOTAL，第 2～4 列應付 / 已付 / 差額，第 5 列標題，之後是分類和明細 */
function tplMoney_(sh, T, start) {
  var P = T.people, n = P.length;
  var p0 = 3, pN = p0 + n - 1, split = pN + 1, total = pN + 2;
  var L = columnLetter_;
  sh.getRange(1, p0, 1, n).setValues([P]).setFontWeight('bold');
  sh.getRange(1, total).setValue('TOTAL').setFontWeight('bold');
  sh.getRange(2, 2, 3, 1).setValues([['應付（依分攤）'], ['total spent'], ['balance']]);
  for (var c = p0; c <= pN; c++) sh.getRange(3, c).setFormula('=SUM(' + L(c) + '6:' + L(c) + ')');
  sh.getRange(3, total).setFormula('=SUM(' + L(p0) + '3:' + L(pN) + '3)');
  sh.getRange(4, total).setFormula('=' + L(total) + '3-' + L(total) + '2');
  sh.getRange(5, 1, 1, 2).setValues([['日期', 'item']]);
  sh.getRange(5, split).setValue('分攤');
  sh.getRange(5, total).setValue('備註');
  sh.getRange(5, 1, 1, total).setFontWeight('bold').setBackground('#eef4fa');
  sh.getRange(2, p0, 3, n + 2).setNumberFormat('#,##0');

  var secs = ['住宿', '交通', '吃喝', '購物', '玩樂', '其他']; // 跟 worker/src/template.js 一樣
  var r = 7;
  var day = function (k) { var d = new Date(start); d.setDate(d.getDate() + k); return d; };
  secs.forEach(function (s) {
    sh.getRange(r, 1).setValue(s).setFontWeight('bold');
    r++;
    if (T.sample && s === '住宿') {
      // 沒填日期 = 行前就付的；分攤空白 = 所有人平分
      sh.getRange(r, 2).setValue('（範例）飯店訂金');
      sh.getRange(r, p0).setValue(12000);
      sh.getRange(r, total).setValue('分攤空白就是大家平分');
      r++;
    }
    if (T.sample && s === '吃喝') {
      sh.getRange(r, 1).setValue(day(0));
      sh.getRange(r, 2).setValue('（範例）拉麵');
      sh.getRange(r, Math.min(p0 + 1, pN)).setValue(800);
      if (n >= 2) sh.getRange(r, split).setValue(P.slice(0, 2).join(','));
      sh.getRange(r, total).setValue('只有前兩個人吃 → 分攤寫他們的名字');
      r++;
    }
    r++; // 每個分類下面留一列空白
  });
  sh.getRange(6, 1, Math.max(1, r - 6), 1).setNumberFormat('yyyy-mm-dd');
  sh.getRange(6, p0, Math.max(1, r - 6), n).setNumberFormat('#,##0');
  sh.setFrozenRows(5);
  sh.setColumnWidth(2, 160);
  sh.setColumnWidth(total, 220);
}

/** 吃 / 景點：第 1 列標題；A 欄有字、其他空白的列是分類；名稱放「Google map link」欄，可以加連結 */
function tplPlaces_(eat, spot, T) {
  eat.getRange(1, 1, 1, 4).setValues([['地點', 'Google map link', '名稱 in 當地語言', 'Address']]);
  spot.getRange(1, 1, 1, 6).setValues([['地點', 'Google map link', '名稱 in 當地語言', '與飯店距離', '交通時間', 'Address']]);
  [eat, spot].forEach(function (sh) {
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#eef4fa');
    sh.setFrozenRows(1);
    sh.setColumnWidth(2, 220);
  });
  if (!T.sample) return;
  var city = T.region || '';
  if (/東京/.test(city)) {
    eat.getRange(3, 1).setValue('拉麵').setFontWeight('bold');
    eat.getRange(4, 1).setValue(city);
    eat.getRange(4, 2).setRichTextValue(tplLink_('一蘭 新宿中央東口店', '一蘭 新宿中央東口店'));
    eat.getRange(4, 3, 1, 2).setValues([['一蘭 新宿中央東口店', '東京都新宿区新宿3丁目34-11']]);
    eat.getRange(5, 1).setValue('甜點').setFontWeight('bold');
    eat.getRange(6, 1).setValue(city);
    eat.getRange(6, 2).setRichTextValue(tplLink_('淺草 浪花家', '浪花家総本店'));
    eat.getRange(6, 3).setValue('浪花家総本店');
    spot.getRange(3, 1).setValue('必去').setFontWeight('bold');
    spot.getRange(4, 1).setValue(city);
    spot.getRange(4, 2).setRichTextValue(tplLink_('東京鐵塔', '東京タワー'));
    spot.getRange(4, 3).setValue('東京タワー');
    spot.getRange(4, 6).setValue('東京都港区芝公園4丁目2-8');
    return;
  }
  // 其他城市：放「怎麼填」的示範列，名稱改成真的店名或景點就好
  eat.getRange(3, 1).setValue('想吃的').setFontWeight('bold');
  eat.getRange(4, 1).setValue(city);
  eat.getRange(4, 2).setRichTextValue(tplLink_('（範例）改成店名，可以貼 Google 地圖連結', city + ' 餐廳'));
  eat.getRange(4, 3).setValue('（當地語言的店名，給司機看用）');
  spot.getRange(3, 1).setValue('必去').setFontWeight('bold');
  spot.getRange(4, 1).setValue(city);
  spot.getRange(4, 2).setRichTextValue(tplLink_('（範例）改成景點名稱', city + ' 景點'));
}

/**
 * 物品：每一列 A 欄是分類，右邊一格一個物品；第 1 列某一欄寫「須採購」，那欄往下是要買的東西
 * 第 1 列是出發前要辦的事；清單依目的地和季節（TPL_PACK，跟 Cloudflare 版同一份 packlist.js），T.pack === false 就不放
 */
function tplPack_(sh, T) {
  var buyCol = 7;
  var rows = [tplPrepRow_(T)].concat(tplPackRows_(T)); // 選「空白」也帶出發前要辦的事，跟 Cloudflare 版一樣
  rows.forEach(function (row, i) { sh.getRange(i + 1, 1, 1, row.length).setValues([row]); });
  sh.getRange(1, 1, rows.length, 1).setFontWeight('bold');
  sh.getRange(1, buyCol).setValue('須採購').setFontWeight('bold');
  if (T.sample) sh.getRange(2, buyCol).setValue('旅行用分裝瓶');
}

/** 物品分頁每一列的內容：[分類, 物品…]，物品跳過第 7 欄（須採購），那格留空 */
function tplSkipBuy_(r) { return r.length > 6 ? r.slice(0, 6).concat([''], r.slice(6)) : r; }
function tplPackRows_(T) {
  if (T.pack === false) return [];
  return TPL_PACK.packList({ cc: T.cc, start: T.start, days: T.days }).map(tplSkipBuy_);
}
/** 第 1 列：出發前要辦的事（依目的地國家） */
function tplPrepRow_(T) { return tplSkipBuy_(TPL_PACK.PREP[T.cc] || TPL_PACK.PREP._); }

// packlist:start（tools/sync_packlist.js 從 worker/src/packlist.js 和 template.js 的 PREP 產生，不要手改）
var TPL_PACK = (function () {
// 建議行李清單：依目的地國家、出發月份（季節）、天數產生。
// 伺服器建立新旅行（template.js）、網頁行李頁的「補上建議」、範例旅行（demo.js）都用這一份。
// 回傳 [[分類, 物品, 物品, ...], ...]，不含「出發前要辦」（那份在 PREP）。
// Google 試算表範本也用這一份：改了要跑 node tools/sync_packlist.js 寫進 apps-script/WebApi.gs（只能用 Apps Script 也有的語法）。

// 熱帶：一年四季都當夏天
const TROPICAL = new Set(['TH', 'SG', 'MY', 'ID', 'VN', 'PH', 'KH', 'LA', 'MM', 'LK', 'MV', 'IN', 'BN']);
// 南半球：季節跟台灣相反
const SOUTH = new Set(['AU', 'NZ', 'AR', 'CL', 'ZA', 'UY', 'PE', 'BR']);
// 插頭跟台灣一樣（A 型兩平腳，110V 左右）：不用轉接頭
const SAME_PLUG = new Set(['JP', 'US', 'CA', 'MX', 'TW']);
const PLUG = {
  G: ['GB', 'IE', 'HK', 'MO', 'SG', 'MY', 'MT', 'CY', 'AE', 'QA'],
  I: ['AU', 'NZ'],
  C: ['KR', 'DE', 'FR', 'ES', 'IT', 'NL', 'AT', 'BE', 'PT', 'CZ', 'PL', 'TR', 'GR', 'HU', 'SE', 'NO', 'FI', 'DK', 'IS', 'HR', 'SI', 'SK', 'ID', 'VN', 'RU'],
};

/** 'cold' | 'hot' | 'mild' */
function seasonOf(cc, start) {
  if (TROPICAL.has(cc)) return 'hot';
  let m = Number(String(start || '').slice(5, 7)) || new Date().getMonth() + 1;
  if (SOUTH.has(cc)) m = ((m + 5) % 12) + 1;
  return m === 12 || m <= 2 ? 'cold' : m >= 6 && m <= 8 ? 'hot' : 'mild';
}

function adapter(cc) {
  if (SAME_PLUG.has(cc)) return null;
  if (PLUG.G.includes(cc)) return '轉接頭（英式三方腳 G 型）';
  if (PLUG.I.includes(cc)) return '轉接頭（八字型 I 型）';
  if (PLUG.C.includes(cc)) return '轉接頭（雙圓腳 C 型）';
  return '萬用轉接頭';
}

/** T = { cc, start: 'yyyy-MM-dd', days } */
function packList(T = {}) {
  const cc = String(T.cc || '').toUpperCase();
  const days = Number(T.days) || 0;
  const s = seasonOf(cc, T.start);
  const pick = (...xs) => xs.filter(Boolean);
  return [
    ['證件', ...pick('護照', '機票／電子機票', '信用卡', '當地貨幣', cc === 'JP' ? '駕照日文譯本（要開車的話）' : '國際駕照（要開車的話）')],
    ['電器', ...pick('手機充電線', '行動電源（隨身帶，不能托運）', adapter(cc), '耳機')],
    ['衣服', ...pick('換洗衣物', '睡衣', '好走的鞋',
      s === 'cold' && '發熱衣', s === 'cold' && '保暖外套', s === 'cold' && '手套', s === 'cold' && '毛帽／圍巾', s === 'cold' && '防滑鞋（會下雪的地方）',
      s === 'hot' && '短袖', s === 'hot' && '薄外套（冷氣房）', s === 'hot' && '帽子／墨鏡',
      s === 'mild' && '外套')],
    ['盥洗用品', ...pick('牙刷牙膏', '保養品', '隱形眼鏡／眼鏡', s === 'hot' && '防曬乳', s === 'cold' && '護唇膏', s === 'cold' && '乳液')],
    ['藥品', ...pick('感冒藥', '腸胃藥', '個人常備藥', 'OK 繃', TROPICAL.has(cc) && '防蚊液')],
    ['其他', ...pick('雨傘', '環保購物袋', '面紙／濕紙巾', s === 'cold' && '暖暖包', days >= 5 && '洗衣袋')],
  ];
}

/** 比對用：去掉括號裡的說明和空白（「行動電源（隨身帶…）」跟「行動電源」算同一樣） */
const packKey = (v) => String(v || '').replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '').trim();

/** 出發前要辦的事：[分類, 項目…]，依國家；_ 是其他國家 */
const PREP = {
  JP: ['✅ 出發前要辦', 'Visit Japan Web 填好', '護照效期 6 個月以上', '網卡／eSIM', 'Suica／ICOCA 加進手機', '換日圓', '旅遊保險', '線上報到（起飛前 24 小時）'],
  KR: ['✅ 出發前要辦', '確認 K-ETA／入境卡規定', '護照效期 6 個月以上', '網卡／eSIM', 'T-money 交通卡', '下載 Naver Map', '換韓圓', '旅遊保險', '線上報到（起飛前 24 小時）'],
  TH: ['✅ 出發前要辦', 'TDAC 泰國數位入境卡（入境前 3 天內）', '護照效期 6 個月以上', '網卡／eSIM', '下載 Grab', '換泰銖', '旅遊保險', '線上報到（起飛前 24 小時）'],
  US: ['✅ 出發前要辦', 'ESTA（出發前 72 小時以上申請）', '護照效期 6 個月以上', '網卡／eSIM', '換美金', '旅遊保險（含醫療）', '線上報到（起飛前 24 小時）'],
  _: ['✅ 出發前要辦', '確認簽證／入境規定', '護照效期 6 個月以上', '網卡／eSIM', '換外幣', '信用卡開通海外刷卡', '旅遊保險', '線上報到（起飛前 24 小時）'],
};
return { packList, packKey, seasonOf, PREP };
})();
// packlist:end

// phrases:start（tools/sync_phrases.js 從 worker/src/phrases.js 產生，不要手改）
var TPL_PHRASES = { "base": [ [ "Hello", "你好" ], [ "Thank you", "謝謝" ], [ "Excuse me", "不好意思（叫人、借過）" ], [ "I'll take this", "我要這個" ], [ "How much is it?", "多少錢？" ], [ "Can I pay by card?", "可以刷卡嗎？" ], [ "Where is the restroom?", "廁所在哪裡？" ], [ "Check, please", "請結帳" ], [ "Please take me to this address", "請載我到這個地址" ], [ "Do you have an English menu?", "有英文菜單嗎？" ], [ "Please call an ambulance", "請幫我叫救護車" ] ], "notSpicy": [ "Not spicy, please", "不要辣" ], "langs": { "ja": [ "日文", [ "こんにちは", "ありがとうございます", "すみません", "これをください", "いくらですか？", "カードは使えますか？", "トイレはどこですか？", "お会計お願いします", "この住所までお願いします", "英語のメニューはありますか？", "救急車を呼んでください" ] ], "ko": [ "韓文", [ "안녕하세요", "감사합니다", "저기요", "이거 주세요", "얼마예요?", "카드 돼요?", "화장실이 어디예요?", "계산해 주세요", "이 주소로 가 주세요", "영어 메뉴 있어요?", "구급차 불러 주세요" ] ], "th": [ "泰文", [ "สวัสดีครับ/ค่ะ", "ขอบคุณครับ/ค่ะ", "ขอโทษครับ/ค่ะ", "เอาอันนี้ครับ/ค่ะ", "เท่าไหร่ครับ/คะ", "จ่ายบัตรได้ไหมครับ/คะ", "ห้องน้ำอยู่ที่ไหนครับ/คะ", "เช็คบิลครับ/ค่ะ", "ไปที่อยู่นี้ครับ/ค่ะ", "มีเมนูภาษาอังกฤษไหมครับ/คะ", "ช่วยเรียกรถพยาบาลด้วยครับ/ค่ะ" ], "ไม่เผ็ดครับ/ค่ะ" ], "vi": [ "越南文", [ "Xin chào", "Cảm ơn", "Xin lỗi", "Cho tôi cái này", "Bao nhiêu tiền?", "Trả bằng thẻ được không?", "Nhà vệ sinh ở đâu?", "Tính tiền", "Cho tôi đến địa chỉ này", "Có thực đơn tiếng Anh không?", "Gọi xe cấp cứu giúp tôi" ], "Không cay" ], "fr": [ "法文", [ "Bonjour", "Merci", "Excusez-moi", "Je voudrais ceci", "C'est combien ?", "Je peux payer par carte ?", "Où sont les toilettes ?", "L'addition, s'il vous plaît", "À cette adresse, s'il vous plaît", "Vous avez un menu en anglais ?", "Appelez une ambulance, s'il vous plaît" ] ], "de": [ "德文", [ "Hallo", "Danke", "Entschuldigung", "Ich hätte gern das hier", "Wie viel kostet das?", "Kann ich mit Karte zahlen?", "Wo ist die Toilette?", "Die Rechnung, bitte", "Bitte zu dieser Adresse", "Haben Sie eine englische Speisekarte?", "Bitte rufen Sie einen Krankenwagen" ] ], "es": [ "西班牙文", [ "Hola", "Gracias", "Disculpe", "Quiero esto", "¿Cuánto cuesta?", "¿Puedo pagar con tarjeta?", "¿Dónde está el baño?", "La cuenta, por favor", "A esta dirección, por favor", "¿Tienen menú en inglés?", "Llame a una ambulancia, por favor" ] ], "it": [ "義大利文", [ "Buongiorno", "Grazie", "Mi scusi", "Vorrei questo", "Quanto costa?", "Posso pagare con la carta?", "Dov'è il bagno?", "Il conto, per favore", "A questo indirizzo, per favore", "Avete un menù in inglese?", "Chiami un'ambulanza, per favore" ] ], "yue": [ "廣東話", [ "你好", "唔該", "唔好意思", "我要呢個", "幾多錢？", "可唔可以碌卡？", "洗手間喺邊度？", "唔該埋單", "唔該去呢個地址", "有冇英文餐牌？", "唔該幫我叫白車" ] ] }, "roman": { "ja": [ [ "konnichiwa", "arigatou gozaimasu", "sumimasen", "kore o kudasai", "ikura desu ka?", "kaado wa tsukaemasu ka?", "toire wa doko desu ka?", "okaikei onegaishimasu", "kono juusho made onegaishimasu", "eigo no menyuu wa arimasu ka?", "kyuukyuusha o yonde kudasai" ] ], "ko": [ [ "annyeonghaseyo", "gamsahamnida", "jeogiyo", "igeo juseyo", "eolmayeyo?", "kadeu dwaeyo?", "hwajangsiri eodiyeyo?", "gyesanhae juseyo", "i jusoro ga juseyo", "yeongeo menyu isseoyo?", "gugeupcha bulleo juseyo" ] ], "th": [ [ "sawatdee khrap/kha", "khop khun khrap/kha", "kho thot khrap/kha", "ao an nee khrap/kha", "thao rai khrap/kha", "jai bat dai mai khrap/kha", "hong nam yu thee nai khrap/kha", "chek bin khrap/kha", "pai thee yu nee khrap/kha", "mee menu phasa angkrit mai khrap/kha", "chuay riak rot phayaban duay khrap/kha" ], "mai phet khrap/kha" ], "yue": [ [ "nei hou", "m goi", "m hou ji si", "ngo jiu ni go", "gei do cin?", "ho m ho ji luk kaat?", "sai sau gaan hai bin dou?", "m goi maai daan", "m goi heoi ni go dei zi", "jau mou jing man caan paai?", "m goi bong ngo giu baak ce" ] ] }, "countryLang": { "JP": "ja", "KR": "ko", "TH": "th", "VN": "vi", "FR": "fr", "BE": "fr", "MC": "fr", "DE": "de", "AT": "de", "CH": "de", "ES": "es", "MX": "es", "AR": "es", "CL": "es", "PE": "es", "CO": "es", "IT": "it", "HK": "yue", "MO": "yue" }, "english": [ "US", "GB", "IE", "AU", "NZ", "CA", "SG" ], "chinese": [ "TW", "CN" ] };
// phrases:end

/** 依目的地國家的日常用語：[表頭, [[當地, 英文, 中文(, 拼音)], ...]]；講中文的地方回傳 null（跟 worker/src/phrases.js 的 phraseList 一樣） */
function tplPhraseList_(cc) {
  var D = TPL_PHRASES;
  cc = String(cc || '').toUpperCase();
  if (D.chinese.indexOf(cc) >= 0) return null;
  if (D.english.indexOf(cc) >= 0) return [['英文', '', '中文'], D.base.map(function (b) { return [b[0], '', b[1]]; })];
  var L = D.langs[D.countryLang[cc]];
  if (!L) return [['當地語言', '英文', '中文'], D.base.map(function (b) { return ['', b[0], b[1]]; })];
  var R = D.roman[D.countryLang[cc]];
  var rows = D.base.map(function (b, i) { return [L[1][i], b[0], b[1]].concat(R ? [R[0][i]] : []); });
  if (L[2]) rows.push([L[2]].concat(D.notSpicy, R ? [R[1]] : []));
  return [[L[0], '英文', '中文'].concat(R ? ['拼音'] : []), rows];
}

/** 日常用語：依目的地帶入常用句子（建立時一律帶，不用勾範例） */
function tplPhrases_(sh, T) {
  var P = tplPhraseList_(T.cc);
  var head = P ? P[0] : ['當地語言', '英文', '中文'];
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
  if (P) sh.getRange(2, 1, P[1].length, head.length).setValues(P[1]);
  sh.setColumnWidths(1, head.length, 180);
}

/**
 * Google 地圖連結 → 座標：短網址（maps.app.goo.gl）先跟著轉址，網址裡有座標就用座標反查地址，
 * 沒有座標就用網址裡的地名去查。
 */
function geocodeLink_(url, biasCc) {
  var u = url;
  for (var hop = 0; hop < 6; hop++) {
    var host = (/^https?:\/\/([^/?#]+)/i.exec(u) || [])[1] || '';
    if (host === 'consent.google.com') { var c = /[?&]continue=([^&]+)/.exec(u); if (c) { u = decodeURIComponent(c[1]); continue; } }
    if (!/(^|\.)goo\.gl$|^g\.co$/.test(host)) break;
    try {
      var r = UrlFetchApp.fetch(u, { followRedirects: false, muteHttpExceptions: true });
      var loc = r.getHeaders()['Location'] || r.getHeaders()['location'];
      if (!loc) break;
      u = loc;
    } catch (err) { break; }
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
    try {
      var g = Maps.newGeocoder().setLanguage('zh-TW').reverseGeocode(lat, lng);
      if (g.status === 'OK' && g.results.length) {
        (g.results[0].address_components || []).forEach(function (c) { if ((c.types || []).indexOf('country') >= 0) res.cc = c.short_name; });
        var lang = GEO_LANG[res.cc] || 'en';
        var g2 = lang === 'zh-TW' ? g : Maps.newGeocoder().setLanguage(lang).reverseGeocode(lat, lng);
        if (g2.status === 'OK' && g2.results.length) res.addr = g2.results[0].formatted_address;
      }
    } catch (err) {}
    return res;
  }
  if (place && !/^https?:/i.test(place)) return geocodeOne_(place, biasCc);
  return null;
}

/** 區域文字 → 國家代碼（JP、KR…），查不到回傳空字串 */
function regionCountry_(region) {
  var g = region ? geocodeOne_(String(region).split(/->|→/).pop().trim()) : null;
  return (g && g.cc) || '';
}

function tplNotes_(sh, T) {
  // 每一列是一則備註：A 欄標題，右邊是內容或連結
  if (T.sample) sh.getRange(1, 1, 2, 2).setValues([['集合', '出發當天，起飛前 2 小時在機場集合'], ['緊急聯絡', '駐外辦事處、保險公司電話可以寫在這']]);
  else sh.getRange(1, 1).setValue('（備註寫在這裡）');
  sh.setColumnWidth(1, 140);
  sh.setColumnWidth(2, 320);
}
