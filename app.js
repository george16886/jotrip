'use strict';
/* JoTrip 旅遊行程網頁：資料來自每趟旅行自己的 Google 試算表（網址 ?trip= 指定的 Apps Script 即時讀寫）。
 * 所有欄位都記得它在試算表中的位置（分頁、列、欄），編輯時直接寫回那一格。 */

const CFG = window.TRIP_CONFIG || {};
const NS = CFG.NS || 'tk:';
const CACHE_KEY = NS + 'data';
const TOKEN_KEY = NS + 'edit-token';
// Cloudflare 版：伺服器每次回應附上的 D1 bookmark，下次讀取帶回去（讀取副本才不會讀到比自己剛改的還舊的資料）
const BM_KEY = NS + 'd1-bookmark';
const saveBookmark = (j) => { if (j?.bookmark) try { localStorage.setItem(BM_KEY, j.bookmark); } catch {} };
const withBookmark = (url) => {
  let b = '';
  try { b = CFG.BACKEND === 'cf' ? localStorage.getItem(BM_KEY) || '' : ''; } catch {}
  return b ? url + (url.includes('?') ? '&' : '?') + 'b=' + encodeURIComponent(b) : url;
};
const PACK_KEY = NS + 'pack-checked';
// Google 試算表版：試算表網址（只有密碼正確的回應才有，記在這支手機上）
const SHEET_URL_KEY = NS + 'sheet-url';
const saveSheetUrl = (u) => { if (typeof u === 'string' && /^https:\/\/docs\.google\.com\//.test(u)) try { localStorage.setItem(SHEET_URL_KEY, u); } catch {} };
const link = (href) => (CFG.withTrip ? CFG.withTrip(href) : href);
/** 依後端換說法：Google 版講「試算表」，Cloudflare 版沒有試算表 */
const say = (gas, cf) => (CFG.BACKEND === 'cf' ? cf : gas);
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
/** 往後 n 天（用年月日算，不加毫秒：有日光節約時間的地方加 24 小時會差一天） */
const addDay = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const state = {
  data: null,
  view: (location.hash.slice(1).split('/')[0] || 'money'), // 首頁是記帳；#plan/all 直接開行程總覽
  day: location.hash === '#plan/all' ? 'all' : null, // 目前選的日期欄（0 起算），'all' 表示總覽
  edit: false,
  placeFilter: { q: '', kind: 'all', region: 'all', day: 'all', onlyPlanned: false },
  weather: {},
  flightDraft: null, // 正在新增的航班 { c: 哪一欄, k: 第幾組天上交通 }
  needsRender: false,
  afterRender: [],
  geoOutdated: false,
};
// 剛從「複製某一天」加進來：打開那一天，說加到第幾天
try {
  const o = JSON.parse(sessionStorage.getItem('tk-open-day') || 'null');
  if (o && o.id === CFG.TRIP_ID) { state.view = 'plan'; state.day = o.c; setTimeout(() => toast(o.msg, 4500), 800); }
  sessionStorage.removeItem('tk-open-day');
} catch {}

/* ---------- 小工具 ---------- */

/** 可愛插圖圖示（icons.js） */
const ico = (n) => h('span', { class: 'ico ico-' + n, html: (window.ICONS || {})[n] || '' });

/** 可以放進 href / src 的網址：http(s)、站內相對路徑、#、mailto:、tel:、blob:（分享圖） */
const safeUrl = (u) => !/^\s*[a-z][\w+.-]*:/i.test(String(u)) || /^\s*(https?|mailto|tel|blob):/i.test(String(u));
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v; // 只用在固定字串
      else if ((k === 'href' || k === 'src') && !safeUrl(v)) continue; // 資料裡的連結只放 http(s)：擋掉 javascript: 這類
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const mapUrl = (q) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
const isMapLink = (l) => /^https?:\/\/[^/?#]*(maps\.app\.goo\.gl|google\.[a-z.]+\/maps|goo\.gl\/maps)/i.test(l || '') || /^https?:\/\/(www\.)?google\.[a-z.]+\/maps/i.test(l || '');
/** 查座標時優先用 Google 地圖連結（後端看得懂連結才用：Cloudflare 版，或更新過 WebApi.gs 的 Google 版） */
const linkGeo = () => CFG.BACKEND === 'cf' || (state.data?.kit || 0) >= 2;
const mapQ = (...links) => (linkGeo() && links.find(isMapLink)) || null;
/** 金額：台幣、日圓、韓元這類不用小數；澳幣、美元、歐元這類到分（code 不給就是這趟旅行的記帳貨幣） */
const fmtMoney = (n, code) => {
  const dec = centsOf(code || homeCur().code);
  const v = Math.round((+n || 0) * 10 ** dec) / 10 ** dec;
  return v.toLocaleString('zh-TW', { minimumFractionDigits: Number.isInteger(v) ? 0 : dec, maximumFractionDigits: dec });
};
/** 記帳貨幣的金額：「A$ 12.50」 */
const money = (n) => homeCur().sym + ' ' + fmtMoney(n);
const num = (s) => {
  const n = parseFloat(String(s || '').replace(/[^\d.-]/g, ''));
  return isNaN(n) ? 0 : n;
};
/** 使用者填的數字（15,000、NT$ 15000、4 人）→ '15000'；不是一個數字（2-3、兩萬）、後面還有單位（1.5萬、15k）→ null */
const plainNum = (s) => {
  const m = /^[^\d.-]*(\d[\d,]*(?:\.\d+)?)[^\d萬万千百kK]*$/.exec(String(s || '').replace(/\s/g, ''));
  return m ? String(num(m[1])) : null;
};
/** 同上，但可以是負數（退款），空白回 ''；不是一個數字回 null */
const numText = (s) => {
  const t = String(s || '').replace(/\s/g, '');
  const neg = /^[^\d.-]*-(?=\d)/.test(t), n = t && plainNum(neg ? t.replace('-', '') : t);
  return n && neg && n !== '0' ? '-' + n : n;
};
const NUM_HINT = '請填一個數字，例如 15000';
function parseDate(s) {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
const sameDay = (a, b) => a && b && a.toDateString() === b.toDateString();
/** 試算表公式還沒有結果：出錯，或還在算（Loading...、載入中） */
function isError(v) { return /^\s*(#(ERROR|REF|N\/A|VALUE|NAME)|loading|載入中|正在載入)/i.test(v || ''); }
function shortUrl(u) {
  try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + (x.pathname.length > 1 ? '/…' : ''); } catch { return u; }
}

function toast(msg, ms = 2600) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), ms);
}

/* ---------- 試算表模型 ---------- */

function sheet(name) { return state.data?.sheets?.[name] || { rows: [], merges: [] }; }
function cell(name, r, c) { return sheet(name).rows[r]?.[c] || null; }
function val(name, r, c) { return cell(name, r, c)?.v || ''; }
function setLocal(name, r, c, v, l) {
  const sh = state.data.sheets[name] || (state.data.sheets[name] = { rows: [], merges: [] });
  while (sh.rows.length <= r) sh.rows.push([]);
  const row = sh.rows[r];
  while (row.length <= c) row.push(null);
  const old = row[c];
  row[c] = v === '' ? null : { ...(old || {}), v, ...(l !== undefined ? { l } : {}) };
  if (row[c] && !row[c].l) delete row[c].l;
}
/** 存檔要等幾秒，先在畫面上加進去：這一欄從 r 列起第一個空格（跟 WebApi.gs 的 append 找的位置一樣） */
function appendLocal(name, r, c, v, l) {
  const rows = sheet(name).rows;
  while (rows[r]?.[c]?.v) r++;
  setLocal(name, r, c, v, l || undefined);
}
/** 新增一整列：畫面上馬上出現（標「儲存中」，存好前不能改），背景只寫一次試算表。
 * 位置照 WebApi.gs 的 findTargetRow_、worker/src/ops.js 的 findTargetRow 找，後面接著改別列時列號才對得上；存好後換成後端的內容 */
function insertNow(ops) {
  queueOps(ops, { now: true, reload: true });
  for (const o of ops) {
    if (o.op !== 'insert') { setLocal(o.sheet, o.row - 1, o.col - 1, o.v); continue; } // 記帳第一次用時補的欄位標題
    setLocal(o.sheet, 0, 0, val(o.sheet, 0, 0)); // 分頁還沒有資料時先建起來
    // 跟後端一樣：要寫的格子有東西就跳過；A 欄有字的（記帳、美食景點的分類標題）也跳過，物品分頁除外
    const rows = sheet(o.sheet).rows, check = [...new Set([...(o.checkCols || []), ...Object.keys(o.cols).map(Number), ...(o.sheet !== '物品' ? [1] : [])])];
    const end = o.endRow ? o.endRow - 1 : rows.length;
    let r = o.startRow - 1;
    while (r < end && check.some((c) => rows[r]?.[c - 1]?.v)) r++;
    if (r >= end) { r = end; if (o.endRow) rows.splice(r, 0, []); }
    for (const [c, x] of Object.entries(o.cols)) { setLocal(o.sheet, r, c - 1, x.v, x.l); rows[r][c - 1].tmp = 1; }
  }
}
const savingCard = (rf, el) => (cell(rf.sheet, rf.r, rf.c)?.tmp ? markSaving(el) : el);
const rowSaving = (name, r) => !!sheet(name).rows[r]?.some((x) => x?.tmp);
const savingTag = () => h('span', { class: 'pill saving-tag' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), '儲存中');
/** 還沒存好的那一項：淡一點、不能按 */
function markSaving(el) { el.classList.add('saving'); el.inert = true; return el; }
/** 刪掉整列（記帳、美食景點、備註、日常用語的 ✕）：畫面上馬上拿掉，上方的標籤顯示「已刪除，儲存中…」 */
function deleteRowNow(name, r, c, old) {
  queueOps([{ op: 'deleteRow', sheet: name, row: r + 1, col: c + 1, old }], { now: true, reload: true });
  sheet(name).rows.splice(r, 1);
  render();
}
function findRow(name, label, from = 0) {
  const rows = sheet(name).rows;
  for (let r = from; r < rows.length; r++) if ((rows[r]?.[0]?.v || '').trim() === label) return r;
  return -1;
}
/** 一個可編輯的欄位參照 */
function ref(name, r, c) { const x = cell(name, r, c); return { sheet: name, r, c, v: x?.v || '', l: x?.l || '', f: !!x?.f, ...(name === '記帳' ? memberVer() : {}) }; }
/** 這份資料是第幾版成員：記帳的修改都帶著，送出前有人加減成員、欄位移動了，伺服器會換算（ops.js 的 rebase、WebApi.gs 的 rebase_） */
const memberVer = () => (canMembers() ? { mv: state.data?.sheets?.['記帳']?.mver || 0 } : {});

/* ---------- 解析：行程表 ---------- */

function parsePlan() {
  const S = '行程表';
  const rows = sheet(S).rows;
  const days = [];
  (rows[0] || []).forEach((x, c) => {
    const d = c > 0 && parseDate(x?.v);
    if (d) days.push({ c, date: d });
  });
  const rRegion = findRow(S, '區域');
  const rAir = findRow(S, '天上交通');
  const rGround = findRow(S, '路上交通');
  const rStay = findRow(S, '住宿');
  // 路上交通可以有好幾段，每段到自己的「Price (NT$)」為止（例如先 JR、再租車）；住宿之前的都算。[from, to) 是那段的內容
  const groundLegs = [];
  if (rGround >= 0) {
    const stop = rStay > rGround ? rStay : rows.length;
    const label = (r) => (rows[r]?.[0]?.v || '').trim();
    let from = rGround;
    for (let r = rGround + 1; r < stop; r++) if (label(r) === 'Price (NT$)') { groundLegs.push({ from, to: r, price: r }); from = r + 1; }
    if (!groundLegs.length) groundLegs.push({ from, to: Math.min(from + 3, stop), price: -1 });
    else {
      // 最後一段忘了寫 Price 那列：有填東西就照樣算一段（範本在住宿前面的空白列不算）
      let to = from;
      while (to < stop && !label(to)) to++;
      const filled = (r) => days.some((d) => (rows[r]?.[d.c]?.v || '').trim());
      while (to > from && !filled(to - 1)) to--;
      if (to > from) groundLegs.push({ from, to, price: -1 });
    }
  }
  const rHotel = findRow(S, '酒店', rStay);
  const rAddr = findRow(S, '地址', rStay);
  const rPeople = findRow(S, '人數', rStay);
  const rStayPrice = rStay >= 0 ? findRow(S, 'Price (NT$)', rStay) : -1;
  const rPlan = findRow(S, '行程');

  // 航班：天上交通下面幾列，左右兩欄一組（出發 / 抵達）
  // 一班佔兩欄，同一天或前後兩天的兩班放不下：A 欄再寫一次「天上交通」就是另一組（下面一樣 4 列），組數不限
  const airBlocks = []; // 每組的 4 列（head 是標籤那列）
  if (rAir >= 0) {
    const end = rGround > rAir ? rGround : rows.length;
    const heads = [rAir];
    for (let r = rAir + 1; r < end; r++) if ((rows[r]?.[0]?.v || '').trim() === '天上交通') heads.push(r);
    heads.forEach((r0, k) => {
      const stop = Math.min(r0 + 5, heads[k + 1] ?? (rGround > rAir ? rGround : r0 + 5));
      airBlocks.push(Object.assign(Array.from({ length: Math.max(0, stop - r0 - 1) }, (_, i) => r0 + 1 + i), { head: r0 }));
    });
  }
  const flights = [];
  airBlocks.forEach((flightRows, k) => {
    const draft = state.flightDraft?.k === k ? state.flightDraft.c : null;
    const usedCols = new Set(draft === null ? [] : [draft]); // 正在新增的那班先佔住：先填抵達也不會配錯欄
    flightRows.forEach((r) => (rows[r] || []).forEach((x, c) => x && c > 0 && usedCols.add(c)));
    const cols = [...usedCols].sort((a, b) => a - b);
    for (let i = 0; i < cols.length; i++) {
      const a = cols[i], b = cols[i + 1] === a + 1 ? cols[++i] : a + 1;
      const dayCol = [a, b].find((c) => days.some((d) => d.c === c));
      // 誰搭這班：寫在航空公司上面那格（這組「天上交通」標籤那一列），出發或抵達那欄都可以
      const who = [a, b].map((c) => ref(S, flightRows.head, c));
      flights.push({ a, b, k, dayCol, who: who.find((x) => x.v) || who[0], dep: flightRows.map((r) => ref(S, r, a)), arr: flightRows.map((r) => ref(S, r, b)) });
    }
  });
  // 不同組的航班照日期、出發時間排
  const depTime = (f) => { const m = /(\d{1,2})[:：](\d{2})/.exec(f.dep[1]?.v || ''); return m ? +m[1] * 60 + +m[2] : 1440; };
  if (airBlocks.length > 1) flights.sort((x, y) => (x.dayCol ?? 999) - (y.dayCol ?? 999) || depTime(x) - depTime(y));

  // 住宿：用合併儲存格判斷每段住宿涵蓋哪幾天
  const stays = [];
  if (rStay >= 0) {
    const lastRow = rStayPrice >= 0 ? rStayPrice : rStay + 5;
    const spans = new Map();
    sheet(S).merges.forEach(([r1, c1, r2, c2]) => {
      if (r1 >= rStay && r1 <= lastRow && c1 > 0 && !spans.has(c1)) spans.set(c1, c2);
    });
    for (let r = rStay; r <= lastRow; r++) {
      (rows[r] || []).forEach((x, c) => {
        if (x && c > 0 && ![...spans].some(([s, e]) => c >= s && c <= e)) spans.set(c, c);
      });
    }
    [...spans].sort((a, b) => a[0] - b[0]).forEach(([s, e]) => {
      const st = {
        s, e,
        travel: ref(S, rStay, s),
        name: ref(S, rStay + 1, s),
        hotel: rHotel >= 0 ? ref(S, rHotel, s) : null,
        addr: rAddr >= 0 ? ref(S, rAddr, s) : null,
        people: rPeople >= 0 ? ref(S, rPeople, s) : null,
        price: rStayPrice >= 0 ? ref(S, rStayPrice, s) : null,
      };
      if (st.name.v || st.hotel?.v || st.addr?.v) stays.push(st);
    });
  }

  // 交通：橫向合併好幾天的格子（例如「租車」合併 12/29～12/31），每一天都讀合併範圍最左邊那格，
  // 編輯也改那一格；span 記下涵蓋的欄，畫面上標出是哪幾天
  const spanRef = (r, c) => {
    const m = (sheet(S).merges || []).find(([r1, c1, r2, c2]) => r >= r1 && r <= r2 && c >= c1 && c <= c2 && c2 > c1);
    const x = ref(S, m ? m[0] : r, m ? m[1] : c);
    if (m) x.span = [m[1], m[3]];
    return x;
  };
  days.forEach((d) => {
    d.region = rRegion >= 0 ? ref(S, rRegion, d.c) : null;
    d.legs = groundLegs.map(({ from, to, price }) => {
      const ground = [];
      for (let r = from; r < to; r++) ground.push(spanRef(r, d.c));
      return { ground, price: price >= 0 ? spanRef(price, d.c) : null };
    });
    // 全部段落合在一起（租車判斷、總覽、列印用）；還沒填的「起點」「終點」不算
    d.ground = d.legs.flatMap((l) => l.ground).filter((g) => !isBlankEnd(g.v));
    d.stay = stays.find((s) => d.c >= s.s && d.c <= s.e) || null;
    d.checkout = stays.find((s) => d.c === s.e + 1) || null;
    d.flights = flights.filter((f) => f.dayCol === d.c);
    d.theme = rPlan >= 0 ? ref(S, rPlan, d.c) : null;
    d.items = [];
    if (rPlan >= 0) for (let r = rPlan + 1; r < rows.length; r++) {
      const x = rows[r]?.[d.c];
      if (x) d.items.push(ref(S, r, d.c));
    }
  });
  // 住宿那幾列（從 0 開始），新增住宿、改晚數用
  const stayRows = rStay >= 0 ? [rStay, rStayPrice >= 0 ? rStayPrice : rStay + 5] : null;
  return { days, flights, stays, rPlan, airBlocks, stayRows, rHotel, rAddr, rPeople, rStayPrice, groundLegs };
}

/* ---------- 解析：吃 / 景點 ---------- */

function parsePlaces() {
  const out = [];
  const groups = {};
  ['吃', '景點'].forEach((S) => {
    const rows = sheet(S).rows;
    const head = (rows[0] || []).map((x) => x?.v || '');
    const col = (name) => head.findIndex((x) => x.trim() === name);
    const C = {
      region: col('地點'), name: col('Google map link'), local: col('名稱 in 當地語言'),
      addr: col('Address'), dist: col('與飯店距離'), time: col('交通時間'),
    };
    if (C.name < 0) C.name = 1;
    const g = (groups[S] = []);
    let cat = null;
    for (let r = 1; r < rows.length; r++) {
      const nameCell = rows[r]?.[C.name];
      const first = rows[r]?.[0];
      if (!nameCell && first && C.region === 0) {
        cat = { name: first.v, r };
        g.push(cat);
        continue;
      }
      if (!nameCell) continue;
      out.push({
        sheet: S, r, cat: cat?.name || '', C,
        name: ref(S, r, C.name),
        region: C.region >= 0 ? ref(S, r, C.region) : null,
        local: C.local >= 0 ? ref(S, r, C.local) : null,
        addr: C.addr >= 0 ? ref(S, r, C.addr) : null,
        dist: C.dist >= 0 ? ref(S, r, C.dist) : null,
        time: C.time >= 0 ? ref(S, r, C.time) : null,
      });
    }
    // 每個分類到下一個分類之前是它的範圍
    g.forEach((x, i) => (x.end = g[i + 1]?.r ?? null));
    g.C = C;
  });
  return { list: out, groups };
}

/* ---------- 解析：記帳 ---------- */

function parseMoney() {
  const S = '記帳';
  const rows = sheet(S).rows;
  const head = rows[0] || [];
  const totalCol = head.findIndex((x) => (x?.v || '').toUpperCase() === 'TOTAL');
  const people = [];
  head.forEach((x, c) => { if (x && c !== totalCol && c > 1 && (totalCol < 0 || c < totalCol)) people.push({ name: x.v, c }); });
  const noteCol = totalCol >= 0 ? totalCol : (people.at(-1)?.c ?? 5) + 2;

  // 「item」那一列是支出的標題列；日期放 A 欄，分攤對象放標題寫著「分攤」的欄（沒有就用備註右邊那欄）
  const headRow = rows.findIndex((row) => (row?.[1]?.v || '').toLowerCase() === 'item');
  const start = Math.max(1, headRow + 1);
  const hr = start - 1;
  const dateCol = 0;
  let splitCol = (rows[hr] || []).findIndex((x) => (x?.v || '').trim() === '分攤');
  // 分攤欄可能放在成員和 TOTAL 中間（例如 G 欄），不能被當成成員
  if (splitCol >= 0) { const k = people.findIndex((p) => p.c === splitCol); if (k >= 0) people.splice(k, 1); }
  const lastP = people.at(-1)?.c ?? 5;
  const defaultSplit = lastP + 1 < noteCol && !head[lastP + 1] ? lastP + 1 : noteCol + 1;
  const needHeaders = [];
  if (!rows[hr]?.[dateCol]) needHeaders.push({ op: 'set', sheet: S, row: hr + 1, col: dateCol + 1, v: '日期', old: '' });
  if (splitCol < 0) {
    splitCol = defaultSplit;
    needHeaders.push({ op: 'set', sheet: S, row: hr + 1, col: splitCol + 1, v: '分攤', old: rows[hr]?.[splitCol]?.v || '' });
  }

  const names = people.map((p) => p.name);
  const sections = [];
  const items = [];
  let sec = null;
  let clearRow = null;
  for (let r = start; r < rows.length; r++) {
    const a = rows[r]?.[0], b = rows[r]?.[1];
    if (b?.v === 'Clear') { clearRow = r; continue; }
    if (a && !b && !parseDate(a.v)) { sec = { name: a.v, r }; sections.push(sec); continue; }
    if (!b) continue;
    const paid = people.map((p) => ref(S, r, p.c));
    const split = ref(S, r, splitCol);
    const date = ref(S, r, dateCol);
    items.push({
      r, sec: sec?.name || '', secR: sec?.r ?? -1,
      item: ref(S, r, 1), paid, note: ref(S, r, noteCol), split, date,
      d: parseDate(date.v),
      total: paid.reduce((s, p) => s + num(p.v), 0),
      parts: parseSplit(split.v, names),
    });
  }
  // 分類範圍到下一個分類為止；最後一個分類如果下面有「Clear」列，就到 Clear 為止
  sections.forEach((s, i) => (s.end = sections[i + 1]?.r ?? (clearRow > s.r ? clearRow : null)));
  const paid = people.map((p, i) => items.reduce((sum, it) => sum + num(it.paid[i].v), 0));
  const owed = people.map(() => 0);
  items.forEach((it) => it.parts.forEach((i) => (owed[i] += it.total / it.parts.length)));
  const total = paid.reduce((a, b) => a + b, 0);
  return { ...memberVer(), people, names, items, sections, paid, owed, total, noteCol, splitCol, start, needHeaders };
}

/** 「Yong,Sophia」→ 成員的索引；空白或對不到人 = 所有人平分 */
function parseSplit(v, names) {
  // 先用逗號、頓號、斜線分；整段對不到名字才再用空白分（名字本身有空白，像「Mary Ann」，也認得出來）
  const low = names.map((n) => n.toLowerCase());
  const toks = String(v || '').split(/[,，、/]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)
    .flatMap((t) => (low.includes(t) ? [t] : t.split(/\s+/)));
  const idx = [...new Set(toks.map((t) => low.indexOf(t)).filter((i) => i >= 0))];
  return idx.length ? idx.sort((a, b) => a - b) : names.map((_, i) => i);
}
const splitText = (parts, names) => (parts.length === names.length ? '' : parts.map((i) => names[i]).join(','));

function settle(names, balances) {
  const cred = [], debt = [];
  const eps = centsOf(homeCur().code) ? 0.005 : 0.5;
  balances.forEach((b, i) => { if (b > eps) cred.push([i, b]); else if (b < -eps) debt.push([i, -b]); });
  const out = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i][1], cred[j][1]);
    out.push({ from: names[debt[i][0]], to: names[cred[j][0]], amount: x });
    debt[i][1] -= x; cred[j][1] -= x;
    if (debt[i][1] < eps) i++;
    if (cred[j][1] < eps) j++;
  }
  return out;
}

/* ---------- 讀取資料 ---------- */

async function load(force, quiet, auto) {
  if (!force) {
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (cached?.sheets) { state.data = cached; render(); }
    } catch {}
  }
  let data = null, err = '';
  const gen = queue.gen;
  try {
    const res = await fetch(withBookmark(CFG.APPS_SCRIPT_URL), { cache: 'no-store' });
    const text = await res.text();
    try { data = JSON.parse(text); } catch { err = /<html/i.test(text) ? 'notpublic' : 'bad'; }
    if (data && !data.sheets) { err = data.error || 'bad'; data = null; }
  } catch (e) { console.warn('Apps Script 讀取失敗', e); err = 'net'; }
  if (data && (queue.gen !== gen || queue.busy || queuePending())) {
    // 讀取期間又改了東西：這份資料比畫面舊，不用它（存檔完成後會拿到最新的）
    saveBookmark(data);
  } else if (data) {
    saveBookmark(data);
    state.syncedAt = Date.now(); // 這支手機最後一次成功跟伺服器同步的時間（左上角顯示）
    setData(data, { auto });
    if (force && !quiet) toast('已重新載入');
  } else if (!state.data) {
    document.getElementById('app').replaceChildren(loadError(err));
  } else {
    toast('離線中，顯示上次的資料');
  }
}

/** 新增、刪除住宿／交通／航班、改天數前先拿最新的資料（還沒存完的先存完），列號才不會錯。
 * 拿不到（沒網路、密碼要重打）回傳 false：這時不能改，不然照舊的列號寫，會寫到別列 */
async function freshData() {
  let ok = false;
  try { return (ok = await fetchFresh()); } finally {
    // 接下來就會存檔，標籤繼續轉；沒有要存（連不上、剛被別人改過）就收起來
    setTimeout(() => { if (!queue.busy && !queuePending()) setSaveState(''); }, ok ? 500 : 0);
  }
}
async function fetchFresh() {
  if (!queue.busy) await flush();
  while (queue.busy) await new Promise((r) => setTimeout(r, 200));
  if (queuePending()) return false;
  queue.what = ''; setSaveState('儲存中…'); // 從按下去就開始轉
  const at = state.syncedAt;
  await load(true, true).catch(() => {});
  return state.syncedAt !== at;
}
const OFFLINE_ADD = '現在連不上，還沒新增。打好的字都在，連上網路後再按一次「新增」';
const offlineToast = () => { render(); toast('現在連不上，還沒有改，請連上網路再試', 4500); };

function setData(data, { auto = false } = {}) {
  const changed = !state.data || JSON.stringify(state.data.sheets) !== JSON.stringify(data.sheets);
  state.data = data;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch {}
  rememberTrip(data.title);
  // 內容沒變只更新右上角時間，不重畫（避免畫面跳動）；上次天氣沒抓到（網路不穩）或已經舊了，這時補抓
  if (!changed) { renderHeader(); locateCities().then(loadWeather).catch(() => {}); return; }
  safeRender();
  if (auto) toast('🔄 行程已更新');
  locateCities().then(loadWeather).catch(() => {});
}

function safeRender() {
  const a = document.activeElement;
  if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && document.getElementById('app').contains(a)) {
    state.needsRender = true;
  } else {
    render();
  }
}
document.addEventListener('focusout', () => setTimeout(() => {
  if (state.needsRender && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) {
    state.needsRender = false; render();
  }
}, 50));

/* ---------- 天氣（Open-Meteo，免金鑰） ---------- */

const WMO = {
  0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️', 45: '🌫️', 48: '🌫️', 51: '🌦️', 53: '🌦️', 55: '🌧️', 56: '🌧️', 57: '🌧️',
  61: '🌧️', 63: '🌧️', 65: '🌧️', 66: '🌧️', 67: '🌧️', 71: '🌨️', 73: '🌨️', 75: '❄️', 77: '🌨️',
  80: '🌦️', 81: '🌧️', 82: '⛈️', 85: '🌨️', 86: '❄️', 95: '⛈️', 96: '⛈️', 99: '⛈️',
};
// 天氣代碼 → 可愛插圖（沒有插圖時退回 emoji）
const WICO = { 0: 'sun', 1: 'partly', 2: 'partly', 3: 'cloudy', 45: 'fog', 48: 'fog', 51: 'drizzle', 53: 'drizzle', 80: 'drizzle',
  55: 'rain', 56: 'rain', 57: 'rain', 61: 'rain', 63: 'rain', 65: 'rain', 66: 'rain', 67: 'rain', 81: 'rain',
  71: 'snow', 73: 'snow', 75: 'snow', 77: 'snow', 85: 'snow', 86: 'snow', 82: 'thunder', 95: 'thunder', 96: 'thunder', 99: 'thunder' };
const wIco = (code) => (window.ICONS?.['w-' + WICO[code]] ? ico('w-' + WICO[code]) : WMO[code] || '🌡️');
/** 區域文字 → [城市, [緯度, 經度]]：用 Apps Script 查 Google 地理編碼（查過的存在手機） */
function placeOf(region) {
  const city = cityOf(region);
  const g = city && geoCache[city];
  return g ? [city, [g.lat, g.lng]] : null;
}
// 頁首場景（scene.js）用來判斷南北半球、熱帶
window.tripLatOf = (region) => placeOf(region)?.[1][0] ?? null;
/** 行程裡出現的城市都查座標；查到新的就重畫（天氣、日出日落、幣別、場景都靠它） */
async function locateCities() {
  const cities = [...new Set(parsePlan().days.map((d) => cityOf(d.region?.v)).filter(Boolean))];
  const before = cities.filter((c) => geoCache[c]).length;
  if (cities.length) await geocodeAll(cities);
  if (cities.filter((c) => geoCache[c]).length !== before) { loadFx(); safeRender(); }
}
/** 抓行程城市的天氣：沒抓到的、超過 3 小時的才抓（每次拿到資料都會叫）。同時只跑一輪；跑的時候又被叫（例如剛加了城市），跑完再一輪 */
function loadWeather() {
  if (loadWeather.busy) { loadWeather.again = true; return loadWeather.busy; }
  return (loadWeather.busy = loadWeather_().finally(() => {
    loadWeather.busy = null;
    if (loadWeather.again) { loadWeather.again = false; loadWeather(); }
  }));
}
async function loadWeather_() {
  const { days } = parsePlan();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const soon = days.filter((d) => d.date >= today && (d.date - today) / 864e5 < 16);
  const places = new Map();
  soon.forEach((d) => { const p = placeOf(d.region?.v); if (p) places.set(p[0], p[1]); });
  loadTz(days);
  let changed = false;
  for (const [name, [lat, lon]] of places) {
    if (state.weather[name] && Date.now() - state.weather[name].at < 3 * 36e5) continue;
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,snowfall_sum&timezone=auto&forecast_days=16`;
      const j = await (await fetch(u)).json();
      const m = { at: Date.now() }; // 抓到的時間（不會跟日期撞到）
      j.daily.time.forEach((t, i) => (m[t] = {
        code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i],
        pop: j.daily.precipitation_probability_max[i], snow: j.daily.snowfall_sum[i],
      }));
      state.weather[name] = m;
      if (j.utc_offset_seconds != null) tzCache[name] = j.utc_offset_seconds;
      changed = true;
    } catch {}
  }
  if (changed) safeRender();
}
function weatherFor(d) {
  const p = placeOf(d.region?.v);
  if (!p) return null;
  const key = `${d.date.getFullYear()}-${String(d.date.getMonth() + 1).padStart(2, '0')}-${String(d.date.getDate()).padStart(2, '0')}`;
  const w = state.weather[p[0]]?.[key];
  return w ? { ...w, place: p[0] } : null;
}

/* ---------- 編輯：寫回 Google 試算表 ---------- */

/* 存檔佇列：ops 是還沒送的；retry 是上次網路斷掉、不確定有沒有存到的那一批（帶同一個 batch 代號重送，
 * 伺服器看到同一個代號就知道已經存過，不會重複新增）。還沒存到的都記在手機裡，關掉 App 再打開會補送。 */
const queue = { ops: [], timer: null, busy: false, retry: null, inflight: null, gen: 0, hold: false, busyTries: 0 }; // hold：密碼不對，等使用者輸入新的
const PENDING_KEY = NS + 'pending';
const queuePending = () => queue.ops.length > 0 || !!queue.retry;
const newBatchId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
function persistQueue() {
  try {
    const p = { retry: queue.inflight || queue.retry, ops: queue.ops };
    if (p.retry || p.ops.length) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else localStorage.removeItem(PENDING_KEY);
  } catch {}
}
/** 上次關掉 App 時還沒存到的修改：載入後補送 */
function restoreQueue() {
  if (CFG.IS_DEMO) return;
  let p = null;
  try { p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch {}
  if (!p || !(p.retry?.ops?.length || p.ops?.length)) return;
  queue.retry = p.retry?.ops?.length ? p.retry : null;
  queue.ops.push(...(p.ops || []));
  queue.reload = true;
  toast('補存上次沒存到的修改…');
  clearTimeout(queue.timer);
  queue.timer = setTimeout(flush, 0);
}

function canEdit() { return !!CFG.APPS_SCRIPT_URL; }

function queueOps(ops, { now = false, reload = false } = {}) {
  ops.forEach((op) => { if (op.sheet === '記帳' && op.op !== 'member' && op.mv === undefined) Object.assign(op, memberVer()); });
  queue.ops.push(...ops);
  queue.gen++;
  persistQueue();
  queue.reload = queue.reload || reload;
  // 告訴使用者剛剛按的有反應：刪除、新增、其他修改
  if (!queue.busy || reload) queue.what = !reload ? '' : ops.every((o) => o.op === 'deleteRow' || o.del || (o.op === 'set' && o.v === '')) ? '已刪除' : ops.some((o) => o.op === 'append' || o.op === 'insert') ? '已新增' : '';
  setSaveState('待儲存…');
  clearTimeout(queue.timer);
  queue.timer = setTimeout(flush, now ? 0 : 700);
}

async function flush() {
  if (queue.busy || queue.hold || !queuePending()) return;
  if (!localStorage.getItem(TOKEN_KEY)) return askNewToken('還沒輸入編輯密碼'); // 例如密碼被換掉後，關掉網頁再打開
  queue.busy = true;
  // 上次沒確定存到的那批先單獨重送（同一個代號），新的修改下一次再送
  const batch = queue.retry || { id: newBatchId(), ops: queue.ops.splice(0) };
  const ops = batch.ops;
  queue.retry = null;
  queue.inflight = batch;
  persistQueue();
  const reload = queue.reload; queue.reload = false;
  setSaveState('儲存中…');
  try {
    const res = await fetch(CFG.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // 避免 CORS preflight
      body: JSON.stringify({ token: localStorage.getItem(TOKEN_KEY) || '', ops, batch: batch.id }),
    });
    const j = await res.json();
    if (!j.ok) {
      if (j.auth === false) {
        localStorage.removeItem(TOKEN_KEY);
        setEdit(false);
      }
      const err = new Error(j.error || '儲存失敗');
      err.auth = j.auth === false; // 密碼不對（可能有人換過）：修改留著，輸入新密碼後補存
      err.busy = !err.auth && (res.status >= 500 || res.status === 429 || res.status === 409); // 伺服器暫時有問題、太忙：修改留著，等一下重送
      err.rejected = !err.auth && !err.busy; // 伺服器拒絕：重送也沒用
      throw err;
    }
    const conflicts = j.conflicts || [];
    const errs = (j.results || []).filter((x) => !x.ok && !x.conflict);
    if (conflicts.length) toast(`有 ${conflicts.length} 格已被別人改過，已改成${say('試算表上', '')}的最新內容`, 4000);
    else if (errs.length) toast(errs[0].error, 4000);
    setSaveState(conflicts.length || errs.length ? '' : '✓ 已儲存');
    queue.busyTries = 0;
    saveBookmark(j);
    saveSheetUrl(j.sheetUrl);
    delete j.ok; delete j.results; delete j.conflicts; delete j.dup; delete j.sheetUrl;
    // 舊版 WebApi.gs 的存檔回應沒有 kit：沿用讀取時的，不然存一次就以為試算表沒更新（外觀、記帳貨幣不能設定）
    if (j.kit == null && state.data?.kit != null) j.kit = state.data.kit;
    state.syncedAt = Date.now();
    if (queuePending()) {
      // 送出後又改了東西（畫面上已經有）：先留著畫面上的版本，下一次存檔會拿到全部
      queue.reload = queue.reload || reload || conflicts.length > 0 || errs.length > 0;
      renderHeader();
    } else {
      const changed = !state.data || JSON.stringify(state.data.sheets) !== JSON.stringify(j.sheets);
      state.data = j;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(j)); } catch {}
      renderHeader();
      if (reload || conflicts.length || errs.length || changed) safeRender();
      if (ops.some((op) => op.op === 'days')) locateCities().then(loadWeather).catch(() => {}); // 日期變了，天氣可能要重查
    }
  } catch (e) {
    setSaveState(e.auth || e.rejected ? '' : '⚠ 儲存失敗');
    if (e.busy) { if (!queue.busyTries++) toast('伺服器暫時忙不過來，剛才的修改還留著，會自動再存', 5000); } // 重送時不一直跳
    else if (!e.auth) toast('儲存失敗：' + e.message, 5000);
    if (e.auth) {
      queue.retry = batch;
      queue.reload = queue.reload || reload;
      askNewToken(e.message);
    } else if (e.rejected) {
      // 被拒絕的修改不重送，重新載入試算表，把畫面改回真正的內容
      load(true, true).catch(() => {});
    } else {
      // 網路問題、伺服器暫時有問題：不確定有沒有存到，同一批（同一個代號）稍後重送
      queue.retry = batch;
      queue.reload = queue.reload || reload;
    }
  } finally {
    queue.busy = false;
    queue.inflight = null;
    persistQueue();
    if (queuePending() && !queue.hold) queue.timer = setTimeout(flush, queue.busyTries ? Math.min(3000 * 2 ** (queue.busyTries - 1), 30000) : 3000); // 伺服器忙的話，越等越久（最多 30 秒）
  }
}

/** 密碼不對（多半是有人換過）：請使用者輸入新的，剛才的修改留著補存；不輸入就問要不要放棄 */
async function askNewToken(msg) {
  queue.hold = true;
  for (;;) {
    const t = await askText('請重新輸入編輯密碼', { text: `${msg}。如果有人換過密碼，跟揪團的人拿新的。剛才的修改還留著，輸入後會自動補存。`, type: 'password', placeholder: '編輯密碼', ok: '補存' });
    if (t && t.trim()) { localStorage.setItem(TOKEN_KEY, t.trim()); break; }
    if (t === null && await askOk('放棄剛才的修改？', { text: '剛才記的帳、改的內容不會存進去。\n\n手邊沒有密碼的話，可以先關掉網頁：修改會留在這支手機，下次打開再輸入密碼補存。', ok: '放棄', cancel: '回去輸入密碼', danger: true })) {
      queue.retry = null; queue.ops = []; queue.reload = false;
      persistQueue();
      setSaveState('');
      break;
    }
  }
  queue.hold = false;
  if (queuePending()) flush(); else load(true, true).catch(() => {});
}

/** 存檔狀態：畫面上方的小標籤，捲到哪裡、有沒有在編輯模式都看得到 */
function setSaveState(s) {
  if (CFG.IS_DEMO) return; // 範例旅行不會真的存
  const el = document.getElementById('savePill'), saving = /待儲存|儲存中/.test(s);
  if (saving && el.dataset.failed) return; // 沒網路時每 3 秒會再試一次：標籤維持「還沒存到」，不要一直閃
  if (s[0] === '⚠') el.dataset.failed = '1'; else delete el.dataset.failed;
  const show = (text) => el.replaceChildren(...(saving ? [h('span', { class: 'spin', 'aria-hidden': 'true' })] : []), text);
  const pre = queue.what ? queue.what + '，' : '';
  if (s && !(saving && el.dataset.saving && el.textContent.startsWith(pre))) show(saving ? pre + '儲存中…' : s[0] === '✓' ? '✓ 已存好' : '⚠ 還沒存到，會自動再試');
  el.hidden = !s;
  if (saving && el.dataset.saving) return; // 已經在轉了，不用重新計時
  clearTimeout(setSaveState._t);
  if (saving) { el.dataset.saving = '1'; setSaveState._t = setTimeout(() => show('還在儲存，請再等一下…'), 8000); return; }
  delete el.dataset.saving;
  if (s[0] === '✓') {
    if (queuePending()) return setSaveState('儲存中…'); // 送出後又改了東西，下一批接著存
    queue.what = '';
    setSaveState._t = setTimeout(() => (el.hidden = true), 1800);
  }
}

/** 修改一格 */
function saveCell(rf, v, l) {
  v = v.trim();
  const link = l === undefined ? rf.l : l;
  if (v === rf.v && link === rf.l) return;
  const pre = rf.prefix || '';
  const full = v ? pre + v : '';
  const op = { op: 'set', sheet: rf.sheet, row: rf.r + 1, col: rf.c + 1, v: full, old: pre + rf.v, ...(rf.mv !== undefined ? { mv: rf.mv } : {}) };
  if (link && v) op.l = link;
  else if (rf.l && v) op.clearLink = true; // 拿掉連結：要講清楚，不然試算表可能留著原本的
  setLocal(rf.sheet, rf.r, rf.c, full, link || undefined);
  rf.v = v; rf.l = link;
  queueOps([op]);
}

/* 行程打勾：在試算表那一格的文字前面加上「✅ 」，所有人都看得到 */
const DONE_RE = /^✅\s*/;
const isDone = (v) => DONE_RE.test(v || '');
const stripDone = (v) => (v || '').replace(DONE_RE, '');

/* ---------- 網頁自己的對話框（取代 prompt / confirm：手機瀏覽器連續跳幾次系統對話框，
   會出現「Suppress dialogs」，按了之後網頁就再也跳不出對話框） ---------- */

/** 表單裡的小提示：貼 Google 地圖連結，地圖位置最準 */
const linkTip = () => h('span', { class: 'link-tip' }, '📍 地圖要準：在 Google 地圖找到地點 →「分享」→ 複製連結貼上（短網址也可以），會精準到門牌；只打店名，小店常常只查到鄉鎮。');

/* 注音等輸入法選字中的 Enter、Esc 不算：整個網頁的視窗、表單都不會收到，不會誤送出或關掉（輸入法本身照常）。
   Safari 選完字的那下 Enter，isComposing 已經是 false，只能看 keyCode 229 */
window.addEventListener('keydown', (e) => {
  if ((e.isComposing || e.keyCode === 229) && (e.key === 'Enter' || e.key === 'Escape')) e.stopImmediatePropagation();
}, true);

/** 回傳 Promise：有輸入框 → 輸入的文字（取消是 null）；沒有 → true / null */
function uiDialog({ title, text, input = false, value = '', placeholder = '', type = 'text', multiline = false, readonly = false,
  ok = '確定', cancel = '取消', danger = false, fields = null, body = null, check = null } = {}) { // body：放在說明文字下面的元素（例如勾選清單）；給函式的話會拿到 close(值)，裡面的按鈕可以直接結束對話框
  return new Promise((resolve) => {
    // fields：[{ name, label, value, placeholder, type, mode, hint, options }] → 回傳 { name: 值 }；有 options（[{ value, label }]）就是選單
    // check(值)：按確定時先檢查（可以是 async）。回傳 { msg, at } 就不關掉，寫出原因、游標停在 at 那格，打好的字都留著；沒回傳才關
    const fieldEls = fields ? fields.map((f) => {
      const el = f.options ? h('select', { class: 'in' }, f.options.map((o) => h('option', { value: o.value }, o.label)))
        : h('input', { class: 'in', type: f.type || 'text', inputmode: f.mode || null, placeholder: f.placeholder || '', autocomplete: 'off' });
      el.value = f.value || f.options?.[0].value || '';
      return { f, el, wrap: h('label', { class: 'ui-field' }, h('span', null, f.label, f.hint ? h('small', null, f.hint) : null), el, f.tip ? linkTip() : null) };
    }) : null;
    const inp = !input ? null : multiline
      ? h('textarea', { class: 'in', rows: 4, placeholder, readonly: readonly || null })
      : h('input', { class: 'in', type, placeholder, readonly: readonly || null, autocomplete: 'off' });
    if (inp) inp.value = value || '';
    let done = false;
    const close = (v) => { if (done) return; done = true; wrap.remove(); document.removeEventListener('keydown', key); resolve(v); };
    const errEl = check ? h('p', { class: 'ui-err', role: 'alert', hidden: true }) : null;
    const submit = async () => {
      const v = fieldEls ? Object.fromEntries(fieldEls.map((x) => [x.f.name, x.el.value])) : inp && !readonly ? inp.value : true;
      if (!check) return close(v);
      if (okBtn.disabled) return; // 還在檢查，不重複送
      okBtn.disabled = true; okBtn.textContent = '請稍候…'; errEl.hidden = true;
      let bad;
      try { bad = await check(v); } catch (e) { bad = { msg: e.message }; }
      if (!bad) return close(v);
      okBtn.disabled = false; okBtn.textContent = ok;
      if (done) return toast(bad.msg, 4000); // 檢查到一半就按了取消
      const at = fieldEls?.find((x) => x.f.name === bad.at);
      errEl.textContent = '⚠️ ' + bad.msg; errEl.hidden = false;
      // 原因寫在那格下面：欄位多要捲動時，寫在最下面會看不到
      if (at) at.wrap.after(errEl); else btns.before(errEl);
      (at?.el || inp || okBtn).focus();
      errEl.scrollIntoView({ block: 'nearest' });
    };
    const key = (e) => {
      if (e.key === 'Escape') close(null);
      else if (e.key === 'Enter' && !multiline && e.target.tagName !== 'BUTTON') { e.preventDefault(); submit(); } // 停在按鈕上就按那顆按鈕
    };
    const okBtn = h('button', { type: 'button', class: 'btn primary-btn' + (danger ? ' danger' : ''), onclick: submit }, ok);
    const btns = h('div', { class: 'ui-dialog-btns' },
      cancel ? h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, cancel) : null, okBtn);
    const wrap = h('div', { class: 'ui-dialog', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'ui-dialog-box' },
        title ? h('h3', null, title) : null,
        text ? h('p', null, text) : null,
        typeof body === 'function' ? body(close) : body, inp, fieldEls ? fieldEls.map((x) => x.wrap) : null, errEl, btns));
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(null); });
    document.body.append(wrap);
    document.addEventListener('keydown', key);
    // 在點擊事件裡直接 focus，手機才會跳出鍵盤
    if (fieldEls) fieldEls[0].el.focus();
    else if (inp) { inp.focus(); if (readonly) inp.select(); } else okBtn.focus();
  });
}
const askText = (title, opts = {}) => uiDialog({ title, input: true, ...opts }).then((v) => (v === null ? null : String(v)));
const askOk = (title, opts = {}) => uiDialog({ title, ...opts }).then((v) => v === true);
const showCopy = (title, value) => uiDialog({ title, input: true, value, multiline: value.length > 60, readonly: true, ok: '關閉', cancel: '' });

/** 有編輯密碼才往下做；沒有就跳出對話框問，存好後再做一次 again（沒給 again 就請使用者再按一次） */
function ensureToken(again) {
  if (!canEdit()) { toast('還沒設定 Apps Script 網址，請依 README 部署後再編輯', 4500); return false; }
  if (localStorage.getItem(TOKEN_KEY)) return true;
  askText('請輸入編輯密碼', { text: '跟揪團的人拿，輸入一次手機就會記住', type: 'password', placeholder: '編輯密碼' }).then((t) => {
    if (!t || !t.trim()) return;
    localStorage.setItem(TOKEN_KEY, t.trim());
    if (again) again(); else toast('已記住密碼，請再按一次剛剛的按鈕');
  });
  return false;
}

function toggleDone(it) {
  if (!ensureToken()) return render();
  const v = isDone(it.v) ? stripDone(it.v) : '✅ ' + it.v;
  queueOps([{ op: 'set', sheet: it.sheet, row: it.r + 1, col: it.c + 1, v, old: it.v, ...(it.l ? { l: it.l } : {}) }], { now: true });
  setLocal(it.sheet, it.r, it.c, v);
  render();
}

// 刪除一項行程，跳出「復原」可以救回來（不用先確認）
function deleteItemUndo(it, label) {
  if (!ensureToken()) return closeSwipe();
  const old = it.v, l = it.l;
  queueOps([{ op: 'set', sheet: it.sheet, row: it.r + 1, col: it.c + 1, v: '', old }], { now: true, reload: true });
  setLocal(it.sheet, it.r, it.c, ''); openSwipe = null; render();
  undoToast(`已刪除「${label.length > 14 ? label.slice(0, 14) + '…' : label}」`, () => {
    queueOps([{ op: 'set', sheet: it.sheet, row: it.r + 1, col: it.c + 1, v: old, old: '', ...(l ? { l } : {}) }], { now: true, reload: true });
    setLocal(it.sheet, it.r, it.c, old, l || undefined); render(); toast('已復原');
  });
}

// 長按卡片跳出的編輯視窗：改文字和地點連結；文字清空就當成刪除（一樣可以復原）
function editItemDialog(rf, it) {
  if (!ensureToken(() => editItemDialog(rf, it))) return;
  const ta = h('textarea', { class: 'in', rows: 3, placeholder: '行程內容' });
  ta.value = rf.v;
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, window.innerHeight * 0.4) + 'px'; };
  ta.addEventListener('input', grow);
  const ln = h('input', { class: 'in', type: 'url', placeholder: 'https://…', autocomplete: 'off' });
  ln.value = rf.l || '';
  let wrap = null;
  const key = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { wrap.remove(); document.removeEventListener('keydown', key); };
  const save = () => {
    const v = ta.value.trim(), l = ln.value.trim();
    close();
    if (!v) return deleteItemUndo(it, rf.v);
    if (v === rf.v && l === (rf.l || '')) return;
    saveCell(rf, v, l); render(); toast('已儲存');
  };
  wrap = h('div', { class: 'ui-dialog', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'ui-dialog-box' },
      h('h3', null, '編輯行程'),
      ta,
      h('label', { class: 'ui-field' }, h('span', null, '地點連結', h('small', null, '選填')), ln, linkTip()),
      h('div', { class: 'ui-dialog-btns' },
        h('button', { type: 'button', class: 'btn', onclick: close }, '取消'),
        h('button', { type: 'button', class: 'btn primary-btn', onclick: save }, '儲存'))));
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  document.body.append(wrap);
  document.addEventListener('keydown', key);
  requestAnimationFrame(grow);
}

function undoToast(msg, onUndo, ms = 6000) {
  const t = document.getElementById('toast');
  t.textContent = '';
  t.append(h('span', null, msg), h('button', { class: 'toast-undo', onclick: () => { clearTimeout(toast._t); t.hidden = true; onUndo(); } }, '復原'));
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), ms);
}

// 卡片左右滑：只處理手指（滑鼠不動作）；上下捲動、螢幕邊緣的返回手勢都讓給瀏覽器
let openSwipe = null;
function closeSwipe() {
  if (!openSwipe) return;
  const { row, fg } = openSwipe; openSwipe = null;
  row.classList.remove('open'); fg.style.transition = 'transform .2s ease'; fg.style.transform = '';
}
// 有卡片露出刪除時，點其他地方只把它收回，不會順便按到點的東西
let eatTapUntil = 0;
document.addEventListener('pointerdown', (e) => { if (openSwipe && !openSwipe.row.contains(e.target)) { closeSwipe(); eatTapUntil = Date.now() + 600; } }, true);
document.addEventListener('click', (e) => { if (Date.now() < eatTapUntil) { eatTapUntil = 0; e.preventDefault(); e.stopPropagation(); } }, true);
window.addEventListener('scroll', closeSwipe, { passive: true });

function swipeRow(row, fg, onDone, onLong, onReorder) {
  const DEL = 92, TRIG = 72, EDGE = 24, HOLD = 500;
  let s = null, holdT = 0, pressT = 0;
  const unpress = () => { clearTimeout(holdT); clearTimeout(pressT); row.classList.remove('pressing'); };
  const move = (x, anim) => { fg.style.transition = anim ? 'transform .2s ease' : 'none'; fg.style.transform = x ? `translateX(${x}px)` : ''; };
  const eat = () => { row._eat = true; clearTimeout(row._eatT); row._eatT = setTimeout(() => (row._eat = false), 450); };
  row.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || state.edit || e.target.closest('.swipe-del')) return;
    if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
    s = { x0: e.clientX, y0: e.clientY, id: e.pointerId, lock: false, base: openSwipe?.row === row ? -DEL : 0, x: 0, long: false };
    // 長按：按住不動 0.5 秒卡片會浮起來；直接放開＝編輯，按著移動＝拖曳排序
    unpress();
    if (onLong && !s.base) {
      const mine = s;
      pressT = setTimeout(() => { if (s === mine && !s.lock) row.classList.add('pressing'); }, 150);
      holdT = setTimeout(() => {
        if (s !== mine || s.lock) return;
        s.long = true; row.classList.remove('pressing'); row.classList.add('lifted'); eat();
        if (navigator.vibrate) navigator.vibrate(12);
      }, HOLD);
    }
  });
  row.addEventListener('contextmenu', (e) => { if (s || row._eat) e.preventDefault(); });
  // 浮起來之後，手指上下移動是在拖卡片，不要讓畫面捲動
  row.addEventListener('touchmove', (e) => { if (s?.long && e.cancelable) e.preventDefault(); }, { passive: false });
  row.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    if (s.long) { if (onReorder) dragMove(e.clientY); return; }
    const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) unpress();
    if (!s.lock) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      s.lock = true; row.classList.add('swiping');
      try { row.setPointerCapture(e.pointerId); } catch {}
      if (openSwipe && openSwipe.row !== row) closeSwipe();
    }
    let x = s.base + dx;
    if (x > TRIG) x = TRIG + (x - TRIG) * 0.35;
    if (x < -DEL) x = -DEL + (x + DEL) * 0.35;
    s.x = x; row.dataset.dir = x > 0 ? 'r' : 'l';
    row.classList.toggle('armed', x > TRIG);
    move(x);
  });

  const sorter = onReorder ? makeSorter(row, () => [...row.parentNode.children], onReorder) : null;
  const dragMove = (y) => {
    if (!sorter.on) { if (s.noSort || Math.abs(y - s.y0) < 6) return; if (!sorter.start(s.y0)) { s.noSort = true; return; } }
    sorter.move(y);
  };

  const end = (e) => {
    if (!s || e.pointerId !== s.id) return;
    unpress();
    if (s.long) {
      // 放開時瀏覽器可能再補一個「點一下」，會點到剛打開的編輯視窗背景把它關掉，先吃掉
      eat(); eatTapUntil = Date.now() + 500;
      if (sorter?.on) sorter.end(e.type === 'pointerup');
      else { row.classList.remove('lifted'); if (e.type === 'pointerup' && !s.noSort) onLong(); }
      s = null; return;
    }
    const st = s; s = null;
    if (!st.lock) { if (st.base && e.type === 'pointerup') { eat(); closeSwipe(); } return; }
    eat(); row.classList.remove('swiping', 'armed');
    if (st.x > TRIG) { move(0, true); if (openSwipe?.row === row) openSwipe = null; onDone(); return; }
    if (st.x < -DEL / 2) { move(-DEL, true); row.classList.add('open'); openSwipe = { row, fg }; return; }
    move(0, true); row.classList.remove('open'); if (openSwipe?.row === row) openSwipe = null;
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
  row.addEventListener('click', (e) => {
    if (row._eat && !e.target.closest('.swipe-del')) { e.preventDefault(); e.stopPropagation(); }
  }, true);
}

/** 把第 from 項移到第 to 項：中間每一格依新順序重寫（文字和連結一起搬） */
function moveItem(items, from, to) {
  if (!ensureToken()) return render();
  const order = items.map((x) => ({ v: x.v, l: x.l }));
  const [m] = order.splice(from, 1); order.splice(to, 0, m);
  const ops = [];
  items.forEach((it, k) => {
    const n = order[k];
    if (n.v === it.v && (n.l || '') === (it.l || '')) return;
    ops.push({ op: 'set', sheet: it.sheet, row: it.r + 1, col: it.c + 1, v: n.v, old: it.v, ...(n.l ? { l: n.l } : { clearLink: true }) });
    setLocal(it.sheet, it.r, it.c, n.v, n.l || '');
  });
  if (ops.length) queueOps(ops, { now: true });
  render();
}

/**
 * 整列搬：把 rs（試算表的列，照畫面順序）裡第 from 列移到第 to 列，每一欄的文字和連結跟著走。
 * 整欄都是計算公式（例如距離）的那欄不動，搬完會照新的內容重算；有的有公式有的沒有就不搬，請到試算表調整。
 */
function moveRows(S, rs, from, to) {
  if (!ensureToken()) return render();
  const width = Math.max(1, ...rs.map((r) => (sheet(S).rows[r] || []).length));
  const snap = rs.map((r) => Array.from({ length: width }, (_, c) => ref(S, r, c)));
  const calc = (x) => x.f && !x.l; // 有連結的公式（=HYPERLINK）當一般資料搬
  const keep = new Set();
  for (let c = 0; c < width; c++) {
    const n = snap.filter((row) => calc(row[c])).length;
    if (n === snap.length) keep.add(c);
    else if (n) { toast('這幾列有公式，請直接在試算表調整順序'); return render(); }
  }
  const order = [...snap];
  const [m] = order.splice(from, 1); order.splice(to, 0, m);
  const ops = [];
  rs.forEach((r, k) => {
    for (let c = 0; c < width; c++) {
      const cur = snap[k][c], n = order[k][c];
      if (keep.has(c) || (cur.v === n.v && cur.l === n.l)) continue;
      ops.push({ op: 'set', sheet: S, row: r + 1, col: c + 1, v: n.v, old: cur.v, ...(n.l ? { l: n.l } : { clearLink: true }) });
      setLocal(S, r, c, n.v, n.l || '');
    }
  });
  if (ops.length) queueOps(ops, { now: true });
  render();
}

/**
 * 拖曳排序（手機）：row 跟著手指上下移，同一組的其他卡片自動讓位，放開時 onReorder(原本第幾個, 新的第幾個)。
 * 拖到畫面上下邊緣會自動捲動，清單頭尾已經在畫面裡就停。
 */
function makeSorter(row, getSibs, onReorder) {
  let d = null;
  const api = {
    get on() { return !!d; },
    start(y0) {
      const sibs = getSibs();
      const idx = sibs.indexOf(row);
      if (idx < 0 || sibs.length < 2) return false;
      const rects = sibs.map((el) => el.getBoundingClientRect());
      // 排成好幾欄（平板橫放、電腦）時上下拖會亂掉，只在排成一欄時能拖
      // （浮起來的卡片放大了一點，用中心點比，高度用放大前的）
      const mid = (r) => r.left + r.width / 2;
      if (rects.some((r) => Math.abs(mid(r) - mid(rects[idx])) > 2)) { toast('畫面太寬了，手機直向才能拖曳排序'); return false; }
      const sy = window.scrollY;
      const box = rects.map((r, j) => (sibs[j] === row && row.offsetHeight
        ? { top: r.top + r.height / 2 - row.offsetHeight / 2 + sy, h: row.offsetHeight }
        : { top: r.top + sy, h: r.height }));
      const gap = Math.max(0, idx > 0 ? box[idx].top - box[idx - 1].top - box[idx - 1].h : box[1].top - box[0].top - box[0].h);
      d = { sibs, box, idx, to: idx, gap, y0, scroll0: sy, lastY: y0, raf: 0 };
      row.classList.add('dragging');
      sibs.forEach((el) => { if (el !== row) el.style.transition = 'transform .18s ease'; });
      const tick = () => {
        if (!d) return;
        const y = d.lastY, top = 70, bottom = window.innerHeight - 110;
        // 清單的頭尾已經在畫面裡就不用再捲
        const head = d.box[0].top - window.scrollY, tail = last(d.box).top + last(d.box).h - window.scrollY;
        let v = y < top ? -Math.ceil((top - y) / 6) : y > bottom ? Math.ceil((y - bottom) / 6) : 0;
        if ((v < 0 && head > top) || (v > 0 && tail < bottom)) v = 0;
        if (v) { window.scrollBy(0, Math.max(-18, Math.min(18, v))); api.move(y, true); }
        d.raf = requestAnimationFrame(tick);
      };
      const last = (a) => a[a.length - 1];
      d.raf = requestAnimationFrame(tick);
      return true;
    },
    move(y, fromTick) {
      if (!d) return;
      if (!fromTick) d.lastY = y;
      const me = d.box[d.idx], last = d.box[d.box.length - 1];
      let off = (y - d.y0) + (window.scrollY - d.scroll0);
      off = Math.max(d.box[0].top - me.top, Math.min(last.top + last.h - (me.top + me.h), off));
      row.style.transform = `translateY(${off}px)`;
      let to = d.idx;
      // 往上拖：卡片上緣過了別張的中線就換位；往下拖：下緣過了中線就換位
      const topEdge = me.top + off, botEdge = me.top + me.h + off;
      d.box.forEach((b, j) => {
        if (j < d.idx && topEdge < b.top + b.h / 2) to = Math.min(to, j);
        if (j > d.idx && botEdge > b.top + b.h / 2) to = Math.max(to, j);
      });
      if (to !== d.to) { d.to = to; if (navigator.vibrate) navigator.vibrate(6); }
      const shift = me.h + d.gap;
      d.sibs.forEach((el, j) => {
        if (el === row) return;
        el.style.transform = j > d.idx && j <= to ? `translateY(${-shift}px)` : j < d.idx && j >= to ? `translateY(${shift}px)` : '';
      });
    },
    end(commit) {
      const x = d; if (!x) return;
      d = null;
      cancelAnimationFrame(x.raf);
      const done = () => { x.sibs.forEach((el) => { el.style.transition = ''; el.style.transform = ''; }); row.classList.remove('dragging', 'lifted'); };
      if (commit && x.to !== x.idx) { done(); onReorder(x.idx, x.to); return; }
      row.style.transition = 'transform .18s ease'; row.style.transform = '';
      x.sibs.forEach((el) => { if (el !== row) el.style.transform = ''; });
      setTimeout(() => { row.style.transition = ''; done(); }, 200);
    },
  };
  return api;
}

/**
 * 手機長按拖曳（沒有左右滑的卡片：行李、備註、美食景點、各頁的大卡片）。
 * handle：只有按在這個元素上才算（大卡片按標題）；ignore：按在這些東西上不算（按鈕、勾選框…）
 */
function holdSort(row, { onReorder, getSibs, handle, ignore }) {
  const HOLD = 500, EDGE = 24;
  let s = null, holdT = 0, pressT = 0;
  const sorter = makeSorter(row, getSibs || (() => [...row.parentNode.children]), onReorder);
  const unpress = () => { clearTimeout(holdT); clearTimeout(pressT); row.classList.remove('pressing'); };
  const eat = () => { row._eat = true; clearTimeout(row._eatT); row._eatT = setTimeout(() => (row._eat = false), 450); };
  row.classList.add('hold-row');
  if (handle) handle.classList.add('hold-handle');
  row.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || state.edit || s) return;
    if (handle && !handle.contains(e.target)) return;
    if (ignore && e.target.closest(ignore)) return;
    // 裡面還有自己能拖的東西（例如大卡片裡的行李）時交給裡面那個
    const inner = e.target.closest('.hold-row, .swipe-row');
    if (inner && inner !== row) return;
    if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
    const mine = (s = { y0: e.clientY, x0: e.clientX, id: e.pointerId, long: false });
    unpress();
    pressT = setTimeout(() => { if (s === mine) row.classList.add('pressing'); }, 150);
    holdT = setTimeout(() => {
      if (s !== mine) return;
      s.long = true; row.classList.remove('pressing'); row.classList.add('lifted'); eat();
      if (navigator.vibrate) navigator.vibrate(12);
    }, HOLD);
  });
  row.addEventListener('contextmenu', (e) => { if (s || row._eat) e.preventDefault(); });
  // 浮起來之後，手指上下移動是在拖卡片，不要讓畫面捲動
  row.addEventListener('touchmove', (e) => { if (s?.long && e.cancelable) e.preventDefault(); }, { passive: false });
  row.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    if (!s.long) {
      if (Math.abs(e.clientX - s.x0) > 8 || Math.abs(e.clientY - s.y0) > 8) { unpress(); s = null; }
      return;
    }
    if (!sorter.on) {
      if (s.noSort || Math.abs(e.clientY - s.y0) < 6) return;
      if (!sorter.start(s.y0)) { s.noSort = true; return; }
    }
    sorter.move(e.clientY);
  });
  const end = (e) => {
    if (!s || e.pointerId !== s.id) return;
    unpress();
    if (s.long) {
      // 放開時瀏覽器會再補一個「點一下」，不要讓它勾到行李或打開連結
      eat(); eatTapUntil = Date.now() + 500;
      if (sorter.on) sorter.end(e.type === 'pointerup');
      else row.classList.remove('lifted');
    }
    s = null;
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
  row.addEventListener('click', (e) => { if (row._eat) { e.preventDefault(); e.stopPropagation(); } }, true);
}

/* ---------- 各頁大卡片的順序（只記在這支手機上） ---------- */

const CARD_KEY = NS + 'card-order';
function cardOrder(page) {
  try { return JSON.parse(localStorage.getItem(CARD_KEY) || '{}')[page] || []; } catch { return []; }
}
/** 照這支手機記住的順序排；沒排過的卡片留在它原本前一張的後面 */
function sortCards(page, els) {
  const saved = cardOrder(page);
  let prev = -1;
  return els.filter(Boolean).map((el, i) => {
    const r = saved.indexOf(el.dataset.card);
    prev = r >= 0 ? r : prev + 0.001;
    return { el, r: prev, i };
  }).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.el);
}
function saveCardOrder(page, keys) {
  const old = cardOrder(page);
  const out = [...keys];
  // 這次畫面上沒有的卡片（例如那天沒有航班）照舊排在原本前一張的後面
  old.forEach((k, i) => {
    if (out.includes(k)) return;
    let j = i - 1;
    while (j >= 0 && !out.includes(old[j])) j--;
    out.splice(j >= 0 ? out.indexOf(old[j]) + 1 : 0, 0, k);
  });
  let all = {};
  try { all = JSON.parse(localStorage.getItem(CARD_KEY) || '{}'); } catch {}
  all[page] = out;
  try { localStorage.setItem(CARD_KEY, JSON.stringify(all)); } catch {}
}
/** 讓大卡片可以按住標題拖曳換位置（同一個容器裡有 data-card 的卡片互換） */
function sortCard(page, key, el) {
  if (!el) return null;
  el.dataset.card = key;
  const handle = el.querySelector(':scope > h2, :scope > .today-head, :scope > .summary-top');
  if (!handle || state.edit) return el;
  const sibs = () => [...el.parentNode.children].filter((x) => x.dataset.card);
  holdSort(el, {
    handle, ignore: 'button, select, input, textarea, a, label', getSibs: sibs,
    onReorder: (from, to) => {
      const keys = sibs().map((x) => x.dataset.card);
      const [m] = keys.splice(from, 1); keys.splice(to, 0, m);
      saveCardOrder(page, keys);
      render();
    },
  });
  return el;
}
/* ---------- 主題：經典 / 繪本風 / 像素風 / 素描風 / 手繪風 / 梵谷風 ---------- */
// 整趟旅行的預設寫在「設定」分頁（揪團的人選）；每支手機也可以自己另外選（只記在這支手機）
const THEMES = ['經典', '繪本風', '像素風', '素描風', '手繪風', '梵谷風'];
// 各主題的 body class、網址列顏色（經典跟著頁首場景）
const THEME_CLASS = { 繪本風: ['theme-ehon', '#FFFCF6'], 像素風: ['theme-pixel', '#000033'], 素描風: ['theme-sketch', '#f1efe8'], 手繪風: ['theme-hand', '#5fb0e0'], 梵谷風: ['theme-gogh', '#1b2f6b'] };
// 各主題的字型（選到才下載）：繪本風 Huninn 圓體、素描風霞鶩漫黑（麥克筆字）、手繪風 Chiron GoRound TC 圓體、梵谷風標題用 WDXL Lubrifont TC；像素風的俐方體寫在 pixel.css 的 @font-face
const THEME_FONT = { 繪本風: 'Huninn', 素描風: 'LXGW+Marker+Gothic', 手繪風: 'Chiron+GoRound+TC:wght@400;700', 梵谷風: 'WDXL+Lubrifont+TC' };
const THEME_KEY = NS + 'theme';
const tripTheme = () => {
  const r = sheet('設定').rows.find((x, i) => i > 0 && String(x?.[0]?.v || '').trim() === '主題');
  return THEMES.includes(r?.[1]?.v) ? r[1].v : '經典';
};
const myTheme = () => { try { const v = localStorage.getItem(THEME_KEY) || ''; return THEMES.includes(v) ? v : ''; } catch { return ''; } };
/** 後端看得懂「設定」：Cloudflare 版，或更新過 WebApi.gs 的 Google 版 */
const canTripTheme = () => CFG.BACKEND === 'cf' || (state.data?.kit || 0) >= 3;
/** 後端能在網頁上合併儲存格、加列（住幾晚、租車幾天、加交通和航班）：Cloudflare 版，或更新過 WebApi.gs 的 Google 版 */
const canShape = () => CFG.BACKEND === 'cf' || (state.data?.kit || 0) >= 4;
let lastPage = '';
function applyTheme() {
  let t = myTheme();
  if (!t) { if (state.data) t = tripTheme(); else try { t = localStorage.getItem(THEME_KEY + '-last') || '經典'; } catch { t = '經典'; } }
  for (const [k, [cls]] of Object.entries(THEME_CLASS)) document.body.classList.toggle(cls, k === t);
  const font = THEME_FONT[t], fid = 'font-' + THEME_CLASS[t]?.[0];
  if (font && !document.getElementById(fid)) document.head.append(h('link', { id: fid, rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${font}&display=swap` }));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_CLASS[t]?.[1] || document.documentElement.dataset.sceneColor || '#16324f');
  try { if (state.data) localStorage.setItem(THEME_KEY + '-last', t); } catch {}
}
/** 經典以外的主題：換分頁、換日期時卡片彈一下（render 每次都會重畫，只有真的換頁才彈）；像素風的咪幾也開心一下 */
function themePop(app) {
  const page = state.view + '|' + state.day;
  if (page === lastPage) return;
  const first = !lastPage;
  lastPage = page;
  const b = document.body;
  if (first || !Object.values(THEME_CLASS).some(([cls]) => b.classList.contains(cls))) return;
  app.classList.remove('pop'); void app.offsetWidth; app.classList.add('pop');
  clearTimeout(app._popT); app._popT = setTimeout(() => app.classList.remove('pop'), 900);
  b.classList.add('px-happy');
  clearTimeout(b._happyT); b._happyT = setTimeout(() => b.classList.remove('px-happy'), 1300);
}
function setTripTheme(v) {
  if (v === tripTheme()) return;
  if (!ensureToken(() => setTripTheme(v))) return;
  queueOps([{ op: 'setting', sheet: '設定', key: '主題', v }], { now: true, reload: true });
  const S = (state.data.sheets['設定'] ||= { rows: [[{ v: '項目' }, { v: '設定' }]], merges: [] });
  let r = S.rows.findIndex((x, i) => i > 0 && String(x?.[0]?.v || '').trim() === '主題');
  if (r < 0) { r = S.rows.length; S.rows.push([{ v: '主題' }]); }
  S.rows[r][1] = { v };
  toast(`整趟旅行的預設改成「${v}」`);
  render();
}
function setMyTheme(v) {
  try { if (v) localStorage.setItem(THEME_KEY, v); else localStorage.removeItem(THEME_KEY); } catch {}
  render();
}
/** 「更多」頁（分頁代號 notes）的「外觀」卡片 */
/* 更多頁「📊 打開 Google 試算表」（只有 Google 試算表版）：網址記在手機上就直接開；
 * 還沒有就用編輯密碼問一次（WebApi.gs 只把網址給密碼正確的人）。舊版 WebApi.gs 不會給，提醒先更新 */
function sheetLinkBtn() {
  if (CFG.BACKEND === 'cf' || CFG.IS_DEMO || !canEdit()) return null;
  let url = '';
  try { url = localStorage.getItem(SHEET_URL_KEY) || ''; } catch {}
  return url ? footTool('📊', '打開 Google 試算表', url) : footTool('📊', '打開 Google 試算表', () => openSheet(true));
}
async function openSheet(tapped) {
  if (!ensureToken(() => openSheet(false))) return;
  // 先開一個空白分頁（要在按下去的當下開，不然會被擋），拿到網址再換過去
  const w = tapped ? window.open('', '_blank') : null;
  try {
    const res = await fetch(CFG.APPS_SCRIPT_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: localStorage.getItem(TOKEN_KEY) || '', action: 'sheetUrl', ops: [] }),
    });
    const j = await res.json();
    if (!j.ok) {
      if (j.auth === false) { localStorage.removeItem(TOKEN_KEY); setEdit(false); }
      throw new Error(j.error || '拿不到試算表網址');
    }
    saveSheetUrl(j.sheetUrl);
    const url = localStorage.getItem(SHEET_URL_KEY);
    if (!url) throw new Error('要先更新試算表裡的 WebApi.gs，才能從這裡打開試算表（見使用說明）');
    render();
    if (w) { w.opener = null; w.location.href = url; } else toast('拿到試算表網址了，再按一次「📊 打開 Google 試算表」');
  } catch (e) {
    if (w) w.close();
    toast(e.message, 4500);
  }
}

function themeCard() {
  const mine = myTheme(), trip = tripTheme();
  const seg = (items) => h('div', { class: 'seg theme-seg' }, items.map(([v, label, active, fn]) => h('button', { class: active ? 'active' : '', onclick: () => fn(v) }, label)));
  return h('section', { class: 'card theme-card' }, h('h2', null, '🎨 外觀'),
    h('div', { class: 'theme-row' }, h('b', null, '這支手機'),
      seg([['', `跟著旅行（${trip}）`, !mine, setMyTheme], ...THEMES.map((v) => [v, v, mine === v, setMyTheme])])),
    h('div', { class: 'theme-row' }, h('b', null, '整趟旅行的預設'),
      canTripTheme()
        ? seg(THEMES.map((v) => [v, v, trip === v, setTripTheme]))
        : h('small', { class: 'muted' }, '要先更新試算表的 WebApi.gs 才能設定整趟旅行的預設（見使用說明）')),
    h('small', { class: 'muted' }, '整趟旅行的預設要輸入編輯密碼，大家打開都會是這個樣子；每個人也可以在自己的手機另外選，只記在那支手機上。'));
}

/** 更多頁「記帳貨幣」：整趟旅行一起用，改要編輯密碼；已經記的帳不會換算 */
function currencyCard() {
  const H = homeCur();
  const sel = h('select', { class: 'in', 'aria-label': '記帳貨幣', disabled: !canTripTheme() },
    HOME_CODES.map((c) => h('option', { value: c }, `${CUR_BY_CODE[c].sym} ${CUR_BY_CODE[c].name}（${c}）`)));
  sel.value = H.code;
  sel.addEventListener('change', () => setHomeCur(sel.value).then((ok) => { if (!ok) sel.value = homeCur().code; }));
  const L = localCur();
  return h('section', { class: 'card currency-card' }, h('h2', null, ico('coin'), '記帳貨幣'),
    sel,
    h('small', { class: 'muted' }, canTripTheme()
      ? `總花費、每人應付、結算都用${H.name}。` + (L ? `記一筆時也可以選${L.name}，會用匯率換成${H.name}。` : '') + '改這個要輸入編輯密碼，大家看到的都會換。'
      : '要先更新試算表的 WebApi.gs 才能換記帳貨幣（見使用說明），現在用台幣。'));
}
async function setHomeCur(code) {
  if (code === homeCur().code || !CUR_BY_CODE[code]) return true;
  if (!ensureToken(() => setHomeCur(code))) return false;
  const M = parseMoney();
  if (M.total && !(await askOk(`記帳貨幣改成${CUR_BY_CODE[code].name}？`, {
    text: `已經記的 ${M.items.length} 筆帳不會換算：原本的 ${fmtMoney(M.total)} 會直接當成 ${CUR_BY_CODE[code].sym} ${fmtMoney(M.total, code)}。通常是剛建立旅行、還沒記帳時才改。`, ok: '還是要改' }))) return false;
  queueOps([{ op: 'setting', sheet: '設定', key: '記帳貨幣', v: code }], { now: true, reload: true });
  const S = (state.data.sheets['設定'] ||= { rows: [[{ v: '項目' }, { v: '設定' }]], merges: [] });
  let r = S.rows.findIndex((x, i) => i > 0 && String(x?.[0]?.v || '').trim() === '記帳貨幣');
  if (r < 0) { r = S.rows.length; S.rows.push([{ v: '記帳貨幣' }]); }
  S.rows[r][1] = { v: code };
  toast(`記帳貨幣改成${CUR_BY_CODE[code].name}`);
  loadFx();
  render();
  return true;
}

const narrow = matchMedia('(max-width: 899px)');
narrow.addEventListener?.('change', () => { if (state.data) render(); });

function setEdit(on) {
  if (on && !ensureToken()) return;
  state.edit = on;
  document.body.classList.toggle('editing', on);
  document.getElementById('editBar').hidden = !on;
  if (!on) { state.flightDraft = null; flush(); }
  render();
}

/* ---------- 欄位元件 ---------- */

/** 顯示模式：文字（有連結就變成連結）；編輯模式：輸入框 + 連結按鈕 */
function field(rf, opts = {}) {
  if (!rf) return null;
  const { placeholder = '', multiline = false, cls = '', display } = opts;
  if (!state.edit || rf.f || rowSaving(rf.sheet, rf.r)) { // 還沒存好的那一列先不能改
    if (!rf.v) return opts.empty ?? null;
    const text = display ? display(rf.v) : rf.v;
    return rf.l
      ? h('a', { class: 'f ' + cls, href: rf.l, target: '_blank', rel: 'noopener' }, text)
      : h('span', { class: 'f ' + cls }, text);
  }
  const input = multiline
    ? h('textarea', { class: 'in ' + cls, rows: Math.min(4, Math.max(1, rf.v.split('\n').length)), placeholder })
    : h('input', { class: 'in ' + cls, placeholder, inputmode: opts.numeric ? 'decimal' : null });
  input.value = rf.v;
  if (multiline) {
    // 輸入框跟著內容長高，長行程（訂位編號、網址）不會被切掉看不到
    const grow = () => { if (!input.isConnected || !input.offsetWidth) return; input.style.height = 'auto'; input.style.height = input.scrollHeight + 2 + 'px'; };
    input.addEventListener('input', grow);
    requestAnimationFrame(grow);
  }
  input.addEventListener('change', () => {
    if (opts.numeric) {
      const n = numText(input.value);
      if (n === null) { toast(`「${input.value.trim()}」沒有存，${NUM_HINT}`, 4500); input.value = rf.v; return; }
      input.value = n; // NT$ 15000 → 15000：試算表的公式才加得起來
    }
    saveCell(rf, input.value);
  });
  const linkBtn = h('button', {
    class: 'link-btn' + (rf.l ? ' on' : ''), type: 'button', title: rf.l ? '連結：' + rf.l : '加上連結',
    onclick: () => askText('連結網址', { text: '可以貼 Google 地圖連結；留空表示移除連結', value: rf.l || '', type: 'url', placeholder: 'https://…' }).then((l) => {
      if (l === null) return;
      saveCell(rf, input.value, l.trim());
      linkBtn.classList.toggle('on', !!l.trim());
    }),
  }, '🔗');
  return h('span', { class: 'edit-field' }, input, opts.noLink ? null : linkBtn);
}

function mapBtn(text, link) {
  if (!text && !link) return null;
  const href = isMapLink(link) ? link : mapUrl(text);
  return h('a', { class: 'map-btn', href, target: '_blank', rel: 'noopener', title: '在 Google 地圖開啟' }, '📍');
}

// 住宿的 📍：有 Google 地圖連結就用連結（掛在簡稱或名稱上都可以），沒有才查地址、名稱
const stayMapBtn = (s, text) => mapBtn(text, [s.hotel?.l, s.name.l].find(isMapLink));

function emptyHint(text) { return h('p', { class: 'empty' }, text); }

/* ---------- 匯率（open.er-api.com，免金鑰） ---------- */

/* 記帳貨幣：每趟旅行「設定」分頁的「記帳貨幣」（沒設定就是台幣）；總花費、應付、結算都用它。
 * 當地貨幣：看行程第一個查得到的城市在哪個國家；跟記帳貨幣不一樣時，記一筆可以選當地貨幣，用匯率換成記帳貨幣存 */
const CURRENCIES = {
  TW: ['TWD', 'NT$', '台幣'],
  JP: ['JPY', '¥', '日圓'], KR: ['KRW', '₩', '韓元'], TH: ['THB', '฿', '泰銖'], VN: ['VND', '₫', '越南盾'],
  CN: ['CNY', '¥', '人民幣'], HK: ['HKD', 'HK$', '港幣'], MO: ['MOP', 'MOP$', '澳門幣'], SG: ['SGD', 'S$', '新幣'],
  MY: ['MYR', 'RM', '令吉'], ID: ['IDR', 'Rp', '印尼盾'], PH: ['PHP', '₱', '披索'], IN: ['INR', '₹', '盧比'],
  US: ['USD', 'US$', '美元'], CA: ['CAD', 'C$', '加幣'], AU: ['AUD', 'A$', '澳幣'], NZ: ['NZD', 'NZ$', '紐幣'],
  GB: ['GBP', '£', '英鎊'], CH: ['CHF', 'CHF', '瑞士法郎'], CZ: ['CZK', 'Kč', '克朗'], TR: ['TRY', '₺', '里拉'],
  AE: ['AED', 'AED', '迪拉姆'], SE: ['SEK', 'kr', '瑞典克朗'], NO: ['NOK', 'kr', '挪威克朗'], DK: ['DKK', 'kr', '丹麥克朗'],
  IS: ['ISK', 'kr', '冰島克朗'], HU: ['HUF', 'Ft', '福林'], PL: ['PLN', 'zł', '茲羅提'], MX: ['MXN', 'MX$', '披索'],
};
'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ').forEach((c) => (CURRENCIES[c] = ['EUR', '€', '歐元']));
function tripCountry() {
  for (const d of parsePlan().days) { const g = geoCache[cityOf(d.region?.v)]; if (g?.cc) return g.cc; }
  return '';
}
const CUR_BY_CODE = {};
for (const [code, sym, name] of Object.values(CURRENCIES)) CUR_BY_CODE[code] ||= { code, sym, name };
// 記帳貨幣可以選的（選單順序；要跟 worker/src/ops.js 的 SETTINGS.記帳貨幣 一樣，tools/test.js 會檢查）
const HOME_CODES = ['TWD', 'HKD', 'MOP', 'CNY', 'SGD', 'MYR', 'JPY', 'KRW', 'THB', 'PHP', 'IDR', 'VND', 'INR', 'AUD', 'NZD', 'USD', 'CAD',
  'GBP', 'EUR', 'CHF', 'SEK', 'NOK', 'DKK', 'ISK', 'CZK', 'HUF', 'PLN', 'TRY', 'AED', 'MXN'];
// 平常不用小數的貨幣
const NO_CENTS = new Set(['TWD', 'JPY', 'KRW', 'VND', 'IDR', 'ISK', 'HUF']);
const centsOf = (code) => (NO_CENTS.has(code) ? 0 : 2);
const settingOf = (key) => {
  const r = sheet('設定').rows.find((x, i) => i > 0 && String(x?.[0]?.v || '').trim() === key);
  return String(r?.[1]?.v || '').trim();
};
/** 這趟旅行的記帳貨幣 { code, sym, name } */
function homeCur() {
  return (state.data && CUR_BY_CODE[settingOf('記帳貨幣')]) || CUR_BY_CODE.TWD;
}
/** 當地貨幣 { code, sym, name }；跟記帳貨幣一樣（國內旅行）或認不出國家時是 null（只用記帳貨幣） */
function localCur() {
  const c = CURRENCIES[tripCountry()];
  return c && c[0] !== homeCur().code ? { code: c[0], sym: c[1], name: c[2] } : null;
}

const FX_KEY = NS + 'fx';
const fx = { rate: 0, ts: 0, custom: false, cur: 'LOCAL', base: '', home: 'TWD' };
try { Object.assign(fx, JSON.parse(localStorage.getItem(FX_KEY) || '{}')); } catch {}
const saveFx = () => localStorage.setItem(FX_KEY, JSON.stringify(fx));

async function loadFx(force) {
  const L = localCur(), H = homeCur();
  if (!L) return;
  if (fx.base !== L.code || (fx.home || 'TWD') !== H.code) Object.assign(fx, { base: L.code, home: H.code, rate: 0, ts: 0, custom: false }); // 換了國家或記帳貨幣，舊匯率作廢
  if (fx.custom && !force) return;
  if (!force && fx.rate && Date.now() - fx.ts < 6 * 3600e3) return;
  try {
    const j = await (await fetch('https://open.er-api.com/v6/latest/' + L.code)).json();
    const r = j?.rates?.[H.code];
    if (!r) throw new Error('no rate');
    Object.assign(fx, { rate: r, ts: Date.now(), custom: false });
    saveFx();
    if (state.view === 'money') safeRender();
  } catch (e) {
    if (force) toast('抓不到即時匯率，請手動輸入');
  }
}
const fmtRate = (r) => (r ? (r < 0.01 ? r.toPrecision(3) : r.toFixed(4)) : '—');

/** 匯率那一行：顯示來源，點「改匯率」可以手動輸入（例如信用卡實際匯率） */
function rateLine() {
  const when = fx.ts ? new Date(fx.ts) : null;
  const L = localCur() || { sym: '', name: '當地貨幣' };
  return h('div', { class: 'rate-line muted' },
    `1 ${L.sym} = ${fmtRate(fx.rate)} ${homeCur().sym}`,
    h('small', null, fx.custom ? '（自訂匯率）' : when ? `（即時匯率・${md(when)} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}）` : '（讀取中…）'),
    h('button', { class: 'link', onclick: () => {
      askText(`1 ${L.name} = 多少${homeCur().name}？`, { text: '例如信用卡帳單上的匯率；留空改回即時匯率', value: fx.rate ? fmtRate(fx.rate) : '', type: 'text', placeholder: '例如 0.21' }).then((v) => {
      if (v === null) return;
      if (!v.trim()) { fx.custom = false; saveFx(); loadFx(true); return; }
      const r = num(numText(v));
      if (!(r > 0 && r < 1e6)) return toast('匯率格式不對');
      Object.assign(fx, { rate: r, custom: true }); saveFx(); render(); });
    } }, '改匯率'),
    fx.custom ? h('button', { class: 'link', onclick: () => { fx.custom = false; saveFx(); loadFx(true); } }, '用即時匯率') : null);
}

function converterCard() {
  const L = localCur();
  if (!L) return null;
  const jpy = h('input', { class: 'in big', placeholder: `${L.sym} ${L.name}`, inputmode: 'decimal' });
  const out = h('b', { class: 'conv-out' }, money(0));
  const upd = () => { out.textContent = numText(jpy.value) === null ? '⚠️ ' + NUM_HINT : money(num(jpy.value) * fx.rate); };
  jpy.addEventListener('input', upd);
  return h('section', { class: 'card converter' }, h('h2', null, ico('coin'), `${L.name}換算`),
    h('div', { class: 'conv-row' }, jpy, h('span', { class: 'muted' }, '≈'), out), rateLine());
}

/* ---------- 今日地圖（Leaflet + OpenStreetMap，座標由 Apps Script 查 Google 地理編碼） ---------- */

const GEO_KEY = NS + 'geo3'; // geo3：後端改用 Google 查地點，舊的（OpenStreetMap 查的）座標不用
let geoCache = {};
try { geoCache = JSON.parse(localStorage.getItem(GEO_KEY) || '{}'); } catch {}

function cityOf(region) {
  const parts = String(region || '').split(/->|→/);
  return parts[parts.length - 1].trim();
}
/** 行程文字 → 查地點用的字串：去掉 ✅ 和開頭的時間，對得到美食景點就用地址 */
function itemQuery(text, city, placesByName) {
  const t = stripDone(text).replace(/^\d{1,2}[:：]\d{2}\s*[-~～]?\s*(\d{1,2}[:：]\d{2})?\s*/, '').trim();
  const p = placesByName.get(stripDone(text)) || placesByName.get(t);
  if (p) return p.addr?.v || p.local?.v || p.name.v;
  return city && !t.includes(city) ? `${t} ${city}` : t;
}

const geoInflight = new Map();
function geocodeAll(queries) {
  // 同時有好幾次重畫時，同一批地點只查一次
  const key = JSON.stringify([...new Set(queries)].sort());
  if (!geoInflight.has(key)) geoInflight.set(key, geocodeFetch(queries).finally(() => geoInflight.delete(key)));
  return geoInflight.get(key);
}
/* 查座標失敗（連不上、伺服器回錯誤、被擋下）時先停 30 分鐘：網頁每 3 分鐘自動更新都會補查，
 * 不停的話每個開著網頁的人都會每 3 分鐘打一次。按右上角 ⟳ 會馬上再試 */
const GEO_PAUSE = 30 * 60e3;
let geoPauseUntil = 0;
const geoPause = () => { geoPauseUntil = Date.now() + GEO_PAUSE; };
async function geocodeFetch(queries, tries = 0) {
  // 沒查過的要查；查不到的隔一天再試
  const need = [...new Set(queries)].filter((q) => q && (geoCache[q] === undefined || (geoCache[q] === null && Date.now() - (geoCache['miss:' + q] || 0) > 864e5)));
  if (!need.length || !CFG.APPS_SCRIPT_URL || Date.now() < geoPauseUntil) return;
  // 一次最多 25 個、網址不要太長（地點一多，整串放進網址會超過伺服器的上限）
  const batch = [];
  for (let i = 0, len = 0; i < need.length && batch.length < 25; i++) {
    const l = encodeURIComponent(JSON.stringify(need[i])).length + 3;
    if (batch.length && len + l > 6000) break;
    batch.push(need[i]); len += l;
  }
  let j;
  try {
    const res = await fetch(withBookmark(CFG.APPS_SCRIPT_URL + '?geocode=' + encodeURIComponent(JSON.stringify(batch))));
    if (!res.ok) return geoPause(); // 查太多次、伺服器忙
    j = await res.json();
  } catch { return geoPause(); } // 連不上、回來的不是 JSON
  if (!j || typeof j !== 'object') return geoPause();
  if (!j.geo) { state.geoOutdated = true; return geoPause(); } // 舊版 Apps Script 不會查座標，更新前不用一直問
  geoPauseUntil = 0;
  if (batch.length < need.length) j.more = true;
  let got = 0;
  for (const q of batch) {
    if (!(q in j.geo)) continue; // 這次沒查（後端每次有上限），下面再問
    got++;
    geoCache[q] = j.geo[q] || null;
    if (!j.geo[q]) geoCache['miss:' + q] = Date.now();
  }
  try { localStorage.setItem(GEO_KEY, JSON.stringify(geoCache)); } catch {}
  if (j.more) {
    // 後端在排隊（大家共用 OpenStreetMap 每秒 1 次）而且這次一個都沒查到：等一下再問，越等越久，最多再問 5 次
    if (!got && tries >= 5) return; // 一直沒查到：這次先停（不論後端說不說在排隊）
    if (j.busy && !got) await new Promise((ok) => setTimeout(ok, 4000 * (tries + 1)));
    await geocodeFetch(need.filter((q) => !batch.includes(q) || geoCache[q] === undefined), got ? 0 : tries + 1);
    safeRender();
  }
}

let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return (leafletP ||= new Promise((ok, fail) => {
    document.head.append(h('link', { rel: 'stylesheet', href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css' }));
    const s = h('script', { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js' });
    s.onload = ok; s.onerror = () => { leafletP = null; fail(new Error('地圖元件載入失敗')); };
    document.head.append(s);
  }));
}

/** 一天的路線：早上住的地方 → 行程（依試算表順序）→ 今晚住的地方 */
function dayStops(d, P, placesByName) {
  const city = cityOf(d.region?.v);
  const morning = P.stays.find((s) => d.c - 1 >= s.s && d.c - 1 <= s.e) || null;
  const night = d.stay;
  const hotelStop = (s, label) => s && { kind: 'hotel', label, name: s.hotel?.v || s.name.v, q: mapQ(s.name.l, s.hotel?.l) || s.addr?.v || s.name.v, link: s.hotel?.l || s.name.l };
  const items = d.items.map((it, i) => {
    const pl = placesByName.get(stripDone(it.v))?.name.l;
    return { kind: 'item', n: i + 1, name: stripDone(it.v), done: isDone(it.v), q: mapQ(it.l, pl) || itemQuery(it.v, city, placesByName), link: isMapLink(it.l) ? it.l : pl };
  });
  // 當天有航班：前一晚沒住宿 → 從抵達機場出發；當晚沒住宿 → 終點是出發機場（回程）
  const fl = d.flights[0];
  // 當天轉機（前一班的抵達就是後一班的出發）：從最後一班的抵達機場開始
  const last = d.flights.at(-1);
  const land = fl && last !== fl && sameAirport(fl.arr[2]?.v || '', last.dep[2]?.v || '') ? last : fl;
  const airportStop = (rf, label) => rf?.v && { kind: 'airport', label, name: rf.v, q: airportQuery(rf.v), link: isMapLink(rf.l) ? rf.l : null };
  const start = morning ? hotelStop(morning, morning === night ? '住宿' : '早上出發') : airportStop(land?.arr[2], '抵達機場');
  const end = night ? (morning === night ? null : hotelStop(night, '今晚住宿')) : airportStop(fl?.dep[2], '出發機場');
  return { start, items, end };
}

/** 「新千歲 (CTS)」→「CTS Airport」：用機場代碼查最準 */
function airportQuery(text) {
  const m = /\(([A-Z]{3})\)/.exec(text || '');
  return m ? `${m[1]} Airport` : `${text} 空港`;
}

/** 導航用的地點：查詢字串是 Google 地圖連結的話，換成查到的座標（連結不能放進導航網址） */
// 導航用的地點：一般文字直接用；Google 地圖連結換成座標（查過的話），
// 不然從連結裡拿出地名（search/?query=、/place/<名稱>）。整條路線的中途點不能放連結，Google 會說找不到
function navPt(q, name) {
  if (!isMapLink(q)) return q;
  const g = geoCache[q];
  if (g) return `${g.lat},${g.lng}`;
  try {
    const u = new URL(q);
    const s = u.searchParams.get('query') || u.searchParams.get('q') || u.searchParams.get('destination');
    if (s) return s;
    const m = /\/maps\/(?:place|search)\/([^/@]+)/.exec(u.pathname);
    if (m) return decodeURIComponent(m[1]).replace(/\+/g, ' ');
  } catch {}
  return name || q;
}

function directionsUrl(stops) {
  const todo = stops.items.filter((x) => !x.done);
  const pts = [stops.start, ...todo, stops.end || stops.start].filter(Boolean).map((x) => navPt(x.q, x.name));
  if (pts.length < 2) return pts.length ? mapUrl(pts[0]) : null;
  const u = new URL('https://www.google.com/maps/dir/');
  u.searchParams.set('api', '1');
  u.searchParams.set('origin', pts[0]);
  u.searchParams.set('destination', pts[pts.length - 1]);
  const mid = pts.slice(1, -1).slice(0, 9); // Google 網址最多 9 個中途點
  if (mid.length) u.searchParams.set('waypoints', mid.join('|'));
  return u.toString();
}

/* ---------- 總覽地圖：所有天的路線，一天一個顏色 ---------- */

// 水滴形地圖標記：彩色水滴 + 白邊，裡面放數字或小圖示
const PIN_COLORS = { item: '#4a90d9', done: '#b3bfcb', hotel: '#ff7f8e', airport: '#7a86e0', food: '#ff9f43', spot: '#3cc08a' };
const dropIcon = (color, inner, cls = '') => L.divIcon({
  className: 'pin-plain',
  html: `<span class="drop ${cls}" style="--c:${color}"><b>${inner}</b></span>`,
  iconSize: [32, 38], iconAnchor: [16, 35], popupAnchor: [0, -32],
});
const DAY_COLORS = ['#2f80c9', '#e2574c', '#1f9d6b', '#e8930c', '#8e6cc9', '#d6539a', '#159aa8', '#9c6b3f', '#4f63d8', '#6c7a89'];
const dayColor = (i) => DAY_COLORS[i % DAY_COLORS.length];

function overviewMapCard(P) {
  const placesByName = new Map(parsePlaces().list.map((p) => [p.name.v, p]));
  const days = P.days.map((d, i) => ({ d, i, color: dayColor(i), stops: dayStops(d, P, placesByName) }));
  const routes = days.filter((x) => x.stops.items.length || x.stops.start || x.stops.end);
  if (!routes.length) return null;
  const box = h('div', { class: 'day-map overview-map' }, h('p', { class: 'muted map-msg' }, '地圖載入中…'));
  const missing = h('div', { class: 'map-missing muted' });
  const goDay = (d) => { state.day = d.c; render(); window.scrollTo({ top: 0 }); };
  // 圖例列出每一天；地圖上看不到東西的天（沒有行程、也沒有移動）用灰色標「沒有地點」，畫完地圖再依查到的座標更新
  const legendBtn = ({ d, i, color }) => h('button', { class: 'legend-item', 'data-i': i, onclick: () => goDay(d) },
    h('span', { class: 'dot', style: `background:${color}` }), `${md(d.date)} D${i + 1}`);
  const legend = h('div', { class: 'legend' }, days.map(legendBtn));
  const markEmpty = (shown) => legend.querySelectorAll('.legend-item').forEach((b) => {
    const empty = !shown.has(+b.dataset.i);
    b.classList.toggle('empty', empty);
    b.querySelector('.legend-none')?.remove();
    if (empty) b.append(h('small', { class: 'legend-none' }, '沒有地點'));
  });
  markEmpty(new Set(routes.map((r) => r.i)));
  state.afterRender.push(() => drawOverviewMap(box, missing, routes).then((shown) => shown && markEmpty(shown)));
  return h('section', { class: 'card' },
    h('h2', null, ico('map'), '全部行程地圖'),
    box, missing, legend);
}

async function drawOverviewMap(box, missing, routes) {
  const all = routes.flatMap((r) => [r.stops.start, ...r.stops.items, r.stops.end].filter(Boolean));
  try {
    await Promise.all([loadLeaflet(), geocodeAll(all.map((x) => x.q))]);
  } catch (e) {
    box.replaceChildren(h('p', { class: 'muted map-msg' }, '地圖載入失敗：' + e.message));
    return;
  }
  if (!box.isConnected) return;
  if (state.geoOutdated) { box.replaceChildren(h('p', { class: 'muted map-msg' }, '要先更新 Apps Script 才能顯示地圖')); return; }
  const miss = [...new Set(all.filter((x) => x.kind === 'item' && !geoCache[x.q]).map((x) => x.name))];
  missing.replaceChildren(...(miss.length ? [h('small', null, '📍 找不到位置：' + miss.join('、'))] : []));
  const pts = all.filter((x) => geoCache[x.q]);
  if (!pts.length) { box.replaceChildren(h('p', { class: 'muted map-msg' }, '行程裡的地點都找不到位置')); return; }
  box.replaceChildren();
  const map = L.map(box, { scrollWheelZoom: false });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const bounds = [];
  const placed = new Set(); // 住宿、機場每個地方只放一次
  const shown = new Set(); // 地圖上看得到的天：有行程的圖釘，或從一個地方移動到另一個地方（線有長度）
  routes.forEach(({ d, i, color, stops }) => {
    const line = [];
    const spots = [stops.start, ...stops.items, stops.end].filter((x) => x && geoCache[x.q]);
    if (spots.some((x) => x.kind === 'item') || new Set(spots.map((x) => geoCache[x.q].lat + ',' + geoCache[x.q].lng)).size > 1) shown.add(i);
    [stops.start, ...stops.items, stops.end].filter(Boolean).forEach((x) => {
      const g = geoCache[x.q];
      if (!g) return;
      const ll = [g.lat, g.lng];
      line.push(ll);
      bounds.push(ll);
      if (x.kind !== 'item') {
        if (placed.has(x.q)) return;
        placed.add(x.q);
      }
      const isItem = x.kind === 'item';
      // 行程點用當天的顏色（已打勾的變灰）；住宿、機場沿用固定樣式
      const icon = isItem
        ? dropIcon(x.done ? PIN_COLORS.done : color, i + 1)
        : dropIcon(PIN_COLORS[x.kind === 'airport' ? 'airport' : 'hotel'], x.kind === 'airport' ? '✈️' : '🏠', 'emoji');
      const m = L.marker(ll, { icon, zIndexOffset: isItem ? 100 : 0 }).addTo(map);
      m.bindPopup(h('div', { class: 'pop' },
        h('b', null, isItem ? `${md(d.date)} D${i + 1}・${x.name}` : `${x.label === '抵達機場' || x.label === '出發機場' ? '' : '住宿：'}${x.name}`),
        h('div', { class: 'pop-links' },
          h('a', { href: x.link || mapUrl(x.q), target: '_blank', rel: 'noopener' }, 'Google 地圖'),
          isItem ? h('a', { href: '#plan', onclick: (e) => { e.preventDefault(); state.day = d.c; render(); window.scrollTo({ top: 0 }); } }, `看 ${md(d.date)} 行程 →`) : null)));
    });
    if (line.length > 1) L.polyline(line, { color, weight: 3, opacity: 0.75, dashArray: '6 6' }).addTo(map);
  });
  if (bounds.length === 1) map.setView(bounds[0], 13);
  else map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
  return shown;
}

function dayMapCard(d, P, placesByName) {
  const stops = dayStops(d, P, placesByName);
  if (!stops.items.length && !stops.start && !stops.end) return null;
  const box = h('div', { class: 'day-map' }, h('p', { class: 'muted map-msg' }, '地圖載入中…'));
  const missing = h('div', { class: 'map-missing muted' });
  const dir = directionsUrl(stops);
  state.afterRender.push(() => drawDayMap(box, missing, stops));
  return h('section', { class: 'card' },
    h('h2', null, ico('map'), '今日地圖'),
    box, missing,
    h('div', { class: 'map-actions' },
      dir ? h('a', { class: 'btn primary-btn', href: dir, target: '_blank', rel: 'noopener' }, '🧭 Google 地圖看整條路線') : null,
      state.edit ? null : h('small', { class: 'muted' }, say('順序依試算表；按 ✏️ 可以用 ↑↓ 調整', '按 ✏️ 可以用 ↑↓ 調整順序'))));
}

async function drawDayMap(box, missing, stops) {
  const all = [stops.start, ...stops.items, stops.end].filter(Boolean);
  try {
    await Promise.all([loadLeaflet(), geocodeAll(all.map((x) => x.q))]);
  } catch (e) {
    box.replaceChildren(h('p', { class: 'muted map-msg' }, '地圖載入失敗：' + e.message));
    return;
  }
  if (!box.isConnected) return; // 畫面已經換掉了
  if (state.geoOutdated) {
    box.replaceChildren(h('p', { class: 'muted map-msg' }, '要先更新 Apps Script 才能顯示地圖（請看 README「更新 Apps Script」）'));
    return;
  }
  const pts = all.map((x) => ({ ...x, g: geoCache[x.q] })).filter((x) => x.g);
  const miss = all.filter((x) => !geoCache[x.q]);
  missing.replaceChildren(...(miss.length ? [h('small', null, '📍 找不到位置：' + miss.map((x) => x.name).join('、') + say('（在試算表加上地址或地圖連結會比較準）', '（加上地址或地圖連結會比較準）'))] : []));
  if (!pts.length) { box.replaceChildren(h('p', { class: 'muted map-msg' }, '這天的行程都找不到位置')); return; }
  box.replaceChildren();
  const map = L.map(box, { scrollWheelZoom: false, tap: true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const latlngs = [];
  pts.forEach((x) => {
    const ll = [x.g.lat, x.g.lng];
    latlngs.push(ll);
    const emoji = { hotel: '🏠', airport: '✈️' }[x.kind];
    const icon = dropIcon(PIN_COLORS[x.kind === 'item' ? (x.done ? 'done' : 'item') : x.kind], emoji || x.n, emoji ? 'emoji' : '');
    const pop = h('div', { class: 'pop' }, h('b', null, x.kind === 'item' ? `${x.n}. ${x.name}` : `${x.label}：${x.name}`),
      h('div', null, h('a', { href: x.link || mapUrl(x.q), target: '_blank', rel: 'noopener' }, '在 Google 地圖開啟')));
    L.marker(ll, { icon }).addTo(map).bindPopup(pop);
  });
  if (latlngs.length > 1) L.polyline(latlngs, { color: '#2f80c9', weight: 3, opacity: 0.7, dashArray: '6 6' }).addTo(map);
  if (latlngs.length === 1) map.setView(latlngs[0], 15);
  else map.fitBounds(latlngs, { padding: [30, 30], maxZoom: 16 });
}

/** 編輯模式：和上一個 / 下一個行程對調（兩格內容互換，連結跟著走） */
function swapItems(a, b) {
  queueOps([
    { op: 'set', sheet: a.sheet, row: a.r + 1, col: a.c + 1, v: b.v, old: a.v, ...(b.l ? { l: b.l } : { clearLink: true }) },
    { op: 'set', sheet: b.sheet, row: b.r + 1, col: b.c + 1, v: a.v, old: b.v, ...(a.l ? { l: a.l } : { clearLink: true }) },
  ], { now: true });
  setLocal(a.sheet, a.r, a.c, b.v, b.l || '');
  setLocal(b.sheet, b.r, b.c, a.v, a.l || '');
  render();
}

/* ---------- 日出日落（NOAA 簡化公式，直接用座標計算，不需要網路） ---------- */

/** 當地時區（和 UTC 差幾秒）：從 Open-Meteo 拿，存在手機；還沒拿到時用經度估 */
const TZ_KEY = NS + 'tz';
let tzCache = {};
try { tzCache = JSON.parse(localStorage.getItem(TZ_KEY) || '{}'); } catch {}
let tzLoading = false;
async function loadTz(days) {
  if (tzLoading) return;
  const need = new Map();
  days.forEach((d) => { const p = placeOf(d.region?.v); if (p && tzCache[p[0]] == null) need.set(p[0], p[1]); });
  if (!need.size) return;
  tzLoading = true;
  let changed = false;
  for (const [name, [lat, lon]] of need) {
    try {
      const j = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1`)).json();
      if (j.utc_offset_seconds != null) { tzCache[name] = j.utc_offset_seconds; changed = true; }
    } catch {}
  }
  tzLoading = false;
  if (changed) { try { localStorage.setItem(TZ_KEY, JSON.stringify(tzCache)); } catch {} safeRender(); }
}

function sunTimes(date, lat, lng, offSec = Math.round(lng / 15) * 3600) {
  const rad = Math.PI / 180;
  const jd0 = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5 + 2440587.5;
  const n = Math.ceil(jd0 - 2451545.0 + 0.0008);
  const Js = n - lng / 360;
  const M = (357.5291 + 0.98560028 * Js) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const lam = (M + C + 180 + 102.9372) % 360;
  const Jt = 2451545.0 + Js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
  const sd = Math.sin(lam * rad) * Math.sin(23.4397 * rad);
  const cd = Math.cos(Math.asin(sd));
  const cw = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * sd) / (Math.cos(lat * rad) * cd);
  if (cw < -1 || cw > 1) return null;
  const w = Math.acos(cw) / rad / 360;
  // 換成當地時間（夏令時間以 Open-Meteo 回傳的目前時差為準）
  const fmt = (J) => { const t = new Date((J - 2440587.5) * 864e5 + offSec * 1e3); return `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`; };
  const mins = Math.round(w * 2 * 1440);
  return { rise: fmt(Jt - w), set: fmt(Jt + w), day: `${Math.floor(mins / 60)} 小時 ${mins % 60} 分` };
}
function sunFor(d) {
  const p = placeOf(d.region?.v);
  return p ? sunTimes(d.date, p[1][0], p[1][1], tzCache[p[0]] ?? undefined) : null;
}
const sunChip = (cls, icon, label, val) => h('span', { class: `sun-chip ${cls}` },
  h('span', { class: 'sun-ic' }, ico(icon)), h('span', { class: 'sun-tx' }, h('small', null, label), h('b', null, val)));
function sunChips(s, extra) {
  return s ? h('div', { class: 'sun-chips' },
    sunChip('rise', 'sunrise', '日出', s.rise), sunChip('set', 'sunset', '日落', s.set), sunChip('len', 'sun', '白天', s.day), extra || null) : null;
}

/* ---------- 我是誰（存在這支手機上） ---------- */

const ME_KEY = NS + 'me';
/** 我是誰。名字被改過的話（別人在自己手機上改的也算）照成員的修改紀錄換成新名字 */
function getMe() {
  const me = localStorage.getItem(ME_KEY) || '';
  const log = state.data?.sheets?.['記帳']?.mlog;
  if (!me || !log?.length || cellRowHas(me)) return me;
  let now = me;
  for (const e of log) if (e.act === 'rename' && e.names[e.i] === now) now = e.name;
  if (now === me || !cellRowHas(now)) return me;
  localStorage.setItem(ME_KEY, now);
  return now;
}
const cellRowHas = (name) => (sheet('記帳').rows[0] || []).some((x, c) => c > 1 && x?.v === name);
function meSelect(names) {
  const sel = h('select', { class: 'mini me-select', 'aria-label': '我是誰' },
    h('option', { value: '' }, '我是…'), names.map((n) => h('option', { value: n }, `🙋 ${n}`)));
  sel.value = names.includes(getMe()) ? getMe() : '';
  sel.addEventListener('change', () => {
    localStorage.setItem(ME_KEY, sel.value);
    if (state.expenseDraft) delete state.expenseDraft.payer;
    render();
  });
  return sel;
}

/* ---------- 分享結算 ---------- */

async function shareSettlement(M, bal, plan) {
  const title = (state.data?.title || '旅行') + ' 記帳結算';
  const lines = [
    title,
    `總花費 ${money(M.total)}（${M.names.length} 人）`,
    '',
    ...M.people.map((p, i) => `${p.name}：已付 ${fmtMoney(M.paid[i])}／應付 ${fmtMoney(M.owed[i])}／${bal[i] >= 0 ? '+' : ''}${fmtMoney(bal[i])}`),
    '',
    plan.length ? '💸 轉帳' : '✅ 不用轉帳，大家剛好打平',
    ...plan.map((x) => `${x.from} → ${x.to}  ${money(x.amount)}`),
  ];
  const secs = M.sections.map((s) => [s.name, M.items.filter((it) => it.secR === s.r).reduce((a, it) => a + it.total, 0)]).filter((x) => x[1]);
  if (secs.length) lines.push('', '📊 ' + secs.map(([n, v]) => `${n} ${fmtMoney(v)}`).join('、'));
  lines.push('', location.href.split('#')[0]);
  const text = lines.join('\n');
  try {
    if (navigator.share) { await navigator.share({ title, text }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('結算已複製，可以貼到 LINE'); }
  catch { showCopy('長按下面的文字複製', text); }
}

/* ---------- 給司機看（全螢幕大字） ---------- */

/** target: { name, local, addr, q } */
function openDriver(target) {
  state.driver = target;
  document.body.classList.add('sheet-open');
  render();
  if (target.q && geoCache[target.q] === undefined) geocodeAll([target.q]).then(() => state.driver === target && render()).catch(() => {});
}
function closeDriver() { state.driver = null; document.body.classList.remove('sheet-open'); render(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.driver) closeDriver(); });

/** 查到的地址去掉開頭的國名 */
const noCountry = (a) => String(a || '').replace(/^(日本|대한민국|中華民國|台灣|中国|中國)[、,\s]*/, '').trim();

function driverOverlay() {
  const t = state.driver;
  const g = geoCache[t.q];
  const ja = noCountry(g?.addr);
  const ask = DRIVER_ASK[g?.cc || tripCountry()] || DRIVER_ASK._;
  const big = t.local || t.name;
  return h('div', { class: 'driver', role: 'dialog', 'aria-modal': 'true', 'aria-label': '給司機看' },
    h('button', { class: 'icon-close driver-close', onclick: closeDriver, 'aria-label': '關閉' }, '✕'),
    h('div', { class: 'driver-body' },
      h('p', { class: 'driver-ask', translate: 'no' }, ask),
      h('h2', { class: 'driver-name', translate: 'no' }, big),
      t.local && t.name !== t.local ? h('p', { class: 'driver-sub', translate: 'no' }, t.name) : null,
      ja ? h('p', { class: 'driver-addr', translate: 'no' }, ja) : null,
      t.addr && t.addr !== ja ? h('p', { class: 'driver-sub', translate: 'no' }, t.addr) : null,
      h('p', { class: 'driver-hint' }, '（請載我到這裡）'),
      h('a', { class: 'btn primary-btn', href: isMapLink(t.q) && !geoCache[t.q] ? t.q : 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(navPt(t.q) || t.addr || big), target: '_blank', rel: 'noopener' }, '🧭 Google 地圖導航')));
}
const DRIVER_ASK = {
  JP: 'ここまでお願いします', KR: '여기로 가 주세요', TW: '麻煩載我到這裡', HK: '唔該送我去呢度', MO: '唔該送我去呢度', CN: '请送我到这里',
  TH: 'ช่วยไปส่งที่นี่ด้วย', VN: 'Làm ơn chở tôi đến đây', ID: 'Tolong antar saya ke sini', MY: 'Tolong hantar saya ke sini',
  FR: 'Emmenez-moi ici, s’il vous plaît', DE: 'Bitte bringen Sie mich hierhin', IT: 'Mi porti qui, per favore', ES: 'Lléveme aquí, por favor',
  PT: 'Leve-me aqui, por favor', _: 'Please take me here',
};
const driverBtn = (target, label = '🚕') => h('button', { class: 'btn driver-btn', title: '給司機看', onclick: () => openDriver(target) }, label);
// 住宿：民宿名稱司機通常不認得，重點是當地語言的地址
const stayTarget = (s) => s && { name: s.hotel?.v || s.name.v, local: '', addr: s.addr?.v || '', q: mapQ(s.name.l, s.hotel?.l) || s.addr?.v || s.name.v };

/* ---------- 住宿：新增、設定住幾晚、刪除（還沒更新 WebApi.gs 的 Google 版在試算表合併儲存格） ---------- */

const canEditStays = (P) => canShape() && state.edit && P.stayRows;
const stayOp = (P, col, nights) => ({ op: 'setStay', sheet: '行程表', col: col + 1, nights, r1: P.stayRows[0] + 1, r2: P.stayRows[1] + 1, label: '住宿' });
/** 改之前先拿最新的：別人可能剛加了一段交通或航班，列會往下移；這段住宿變了就請使用者再試一次 */
async function freshStay(s) {
  if (!(await freshData())) { offlineToast(); return null; }
  const P = parsePlan(), now = P.stays.find((x) => x.s === s.s);
  if (now && now.e === s.e && now.name.v === s.name.v && P.stayRows) return [P, now];
  render(); toast('這段住宿剛被別人改過，請再試一次');
  return null;
}

const nextStay = (s0, P) => P.stays.filter((x) => x.s > s0).sort((a, b) => a.s - b.s)[0];
/** 從這天起空著幾晚：到下一段住宿前，或到回程日前一晚（最後一天是回程日） */
const freeNights = (s0, P) => Math.max(1, (nextStay(s0, P)?.s ?? P.days.at(-1)?.c ?? s0) - s0);
/** 選幾晚的選項；會佔到下一段住宿的，標出下一間要延後 */
function nightOptions(s0, max, P) {
  const free = freeNights(s0, P);
  return Array.from({ length: max }, (_, i) => {
    const out = P.days.find((d) => d.c === s0 + i + 1)?.date;
    return { value: String(i + 1), label: `${i + 1} 晚${out ? `（${md(out)} 退房）` : ''}${i + 1 > free ? '・下一間延後' : ''}` };
  });
}
/** 延長時佔到下一段住宿：下一段改成從 to 那欄入住（退房日不變），文字和連結整段搬過去 */
function shiftStayOps(P, nx, to) {
  const cells = [];
  for (let r = P.stayRows[0]; r <= P.stayRows[1]; r++) { const x = cell('行程表', r, nx.s); if (x?.v && !x.f) cells.push({ r, v: x.v, l: x.l }); }
  const set = (r, c, v, old, l) => ({ op: 'set', sheet: '行程表', row: r + 1, col: c + 1, v, old, ...(l ? { l } : {}) });
  return [{ ...stayOp(P, nx.s, 1), del: true }, // 先拆開，交通時間的公式也清掉（後端會在新的位置重加）
    ...cells.map((x) => set(x.r, nx.s, '', x.v)), ...cells.map((x) => set(x.r, to, x.v, '', x.l)), stayOp(P, to, nx.e - to + 1)];
}

function stayNightsEditor(s, P) {
  if (!canEditStays(P)) return null;
  const n = s.e - s.s + 1, nx = nextStay(s.s, P);
  const max = Math.max(n, nx ? nx.e - s.s : freeNights(s.s, P)); // 下一段至少留一晚
  const sel = h('select', { class: 'mini', 'aria-label': '住幾晚' }, nightOptions(s.s, max, P).map((o) => h('option', { value: o.value }, o.label)));
  sel.value = String(n);
  const back = () => { sel.value = String(n); };
  sel.addEventListener('change', async () => {
    const nights = +sel.value, to = s.s + nights, shift = nx && to > nx.s;
    if (!ensureToken()) return back();
    const dateOf = (c) => md(P.days.find((d) => d.c === c).date);
    if (shift && !(await askOk('下一間住宿要延後嗎？', { ok: '延後', text:
      `「${nx.name.v || nx.hotel?.v || '下一間'}」原本 ${dateOf(nx.s)} 入住、${nx.e - nx.s + 1} 晚，會改成 ${dateOf(to)} 入住、${nx.e - to + 1} 晚，退房日不變。\n\n這裡只改行程，訂房要自己改${nx.price?.v ? `；價格 ${money(num(nx.price.v))} 也不會自動重算` : ''}。` }))) return back();
    toast(`改成住 ${nights} 晚…`);
    const f = await freshStay(s);
    if (!f) return;
    const P2 = f[0], nx2 = nextStay(s.s, P2), ops = [];
    if (nx2 && to > nx2.s) {
      const same = (a, b) => a.s === b.s && a.e === b.e && a.name.v === b.name.v;
      if (!shift || !same(nx, nx2)) { render(); return toast('下一間住宿剛被別人改過，請再試一次'); }
      for (let r = P2.stayRows[0] + 1; r <= P2.stayRows[1]; r++) if (cell('行程表', r, nx2.s)?.f) { render(); return toast('下一間住宿有自己寫的公式，請在試算表改', 4500); }
      ops.push(...shiftStayOps(P2, nx2, to));
    }
    queueOps([...ops, stayOp(P2, s.s, nights)], { now: true, reload: true });
  });
  const del = h('button', { class: 'link danger', onclick: async () => {
    if (!(await askOk(`刪除「${s.name.v || s.hotel?.v || '這段住宿'}」？`, { ok: '刪除', danger: true }))) return;
    if (!ensureToken()) return;
    const f = await freshStay(s);
    if (!f) return;
    const [P2] = f, clears = [];
    for (let r = P2.stayRows[0]; r <= P2.stayRows[1]; r++) {
      const x = cell('行程表', r, s.s);
      if (x?.v && !x.f) clears.push({ op: 'set', sheet: '行程表', row: r + 1, col: s.s + 1, v: '', old: x.v }); // 公式由後端清（del）
    }
    queueOps([{ ...stayOp(P2, s.s, 1), del: true }, ...clears], { now: true, reload: true });
  } }, '刪除這段住宿');
  return h('div', { class: 'stay-nights' }, h('span', null, '住'), sel, del);
}

/** 這晚還沒有住宿：新增一段，從今晚開始住幾晚。沒開編輯模式也看得到（回程日除外） */
function addStayButton(d, P) {
  if (!canShape() || !P.stayRows || (!state.edit && d === P.days.at(-1))) return null;
  const add = async () => {
    if (!ensureToken(add)) return;
    // 人數先填那晚還在的人（有人先回家就不算），可以改
    const people = String(partsFor(d.c, true)?.length || parseMoney().names.length || '');
    const isUrl = (x) => /^https?:\/\//i.test(x);
    const trim = (r) => Object.fromEntries(Object.entries(r).map(([k, x]) => [k, x.trim()]));
    const r = await uiDialog({ title: '新增住宿（從今晚開始）', ok: '新增', fields: [
      { name: 'name', label: '住宿名稱', placeholder: '例如：京都車站前飯店' },
      { name: 'nights', label: '住幾晚', options: nightOptions(d.c, freeNights(d.c, P), P) },
      { name: 'book', label: '訂房網址', hint: '選填', placeholder: '貼上 Airbnb、Booking…的連結', mode: 'url' },
      { name: 'addr', label: '地址或 Google 地圖連結', hint: '選填，地圖和給司機看會比較準。貼連結會自動帶出地址', placeholder: '貼上地址或 maps.app.goo.gl/…', tip: true },
      P.rHotel >= 0 && { name: 'hotel', label: '簡稱', hint: '選填，行程和地圖上顯示的短名', placeholder: '例如：京都飯店' },
      P.rPeople >= 0 && { name: 'people', label: '人數', hint: '選填', value: people, mode: 'numeric' },
      P.rStayPrice >= 0 && { name: 'price', label: `總價（${homeCur().name}）`, hint: '選填，填了就能一鍵記帳', placeholder: '例如：15000', mode: 'decimal' }].filter(Boolean),
    check: async (raw) => {
      const v = trim(raw), link = v.addr;
      if (!v.name) return { msg: '請填住宿名稱', at: 'name' };
      if (v.book && !isUrl(v.book)) return { msg: '訂房網址要是 https:// 開頭的連結', at: 'book' };
      if (v.book && isUrl(link) && !isMapLink(link)) return { msg: '這格請填地址，或貼 Google 地圖的連結', at: 'addr' };
      if (v.people && plainNum(v.people) == null) return { msg: '人數請填一個數字', at: 'people' };
      if (v.price && plainNum(v.price) == null) return { msg: '總價' + NUM_HINT, at: 'price' };
      // 只貼了地圖連結：順便查出地址填進去，給司機看、算「從上一站約多久」都要用（查太久或查不到就不填）
      if (isMapLink(link) && linkGeo()) await Promise.race([geocodeAll([link]).catch(() => {}), new Promise((done) => setTimeout(done, 12000))]);
      if (!(await freshData())) return { msg: OFFLINE_ADD }; // 先拿最新的：列可能往下移，這晚也可能剛被別人填了
      const P2 = parsePlan(), free = freeNights(d.c, P2);
      if (!P2.days.find((x) => x.c === d.c)?.stay && +v.nights > free) return { msg: `後面剛被別人填了住宿，最多只能住 ${free} 晚`, at: 'nights' };
    } });
    if (!r) return;
    const v = trim(r), { name, addr } = v;
    toast('新增住宿中…');
    const P2 = parsePlan();
    if (!P2.stayRows || P2.days.find((x) => x.c === d.c)?.stay) { render(); return toast('這晚剛被別人填了住宿'); }
    // Google 地圖連結掛在「酒店」（簡稱）那格，📍 才會用它；名稱留給訂房網址。地址欄貼了別的網址，就當成訂房網址
    const map = isMapLink(addr) && P2.rHotel >= 0 ? addr : '';
    const book = v.book || (!map && isUrl(addr) ? addr : '');
    const text = isMapLink(addr) ? noCountry(geoCache[addr]?.addr) : isUrl(addr) ? '' : addr;
    const put = (row, t, l) => (row >= 0 && t ? [{ op: 'set', sheet: '行程表', row: row + 1, col: d.c + 1, v: t, old: cell('行程表', row, d.c)?.v || '', ...(l ? { l } : {}) }] : []);
    queueOps([stayOp(P2, d.c, +v.nights), ...put(P2.stayRows[0] + 1, name, book), ...put(P2.rHotel, v.hotel || (map ? name : ''), map),
      ...put(P2.rAddr, text), ...put(P2.rPeople, plainNum(v.people)), ...put(P2.rStayPrice, plainNum(v.price))], { now: true, reload: true });
  };
  return h('button', { class: 'btn add-day', onclick: add }, '＋ 新增住宿（從今晚開始）');
}

/* ---------- 路上交通：一天加第二段、第三段（還沒更新 WebApi.gs 的 Google 版在試算表插入列） ---------- */

const canEditLegs = (P) => canShape() && state.edit && P.groundLegs.length > 0;
const legEmpty = (l) => !l.price?.v && l.ground.every((g) => !g.v || isBlankEnd(g.v)); // 只剩「起點」「終點」也算空的

/** 在這天加一段交通：有現成的空段落（別天加過的）就填進去，沒有才在最後一段下面插入 4 列（3 列內容＋Price） */
function addLegOps(P, d, { name, note, price }) {
  const S = '行程表', col = d.c + 1;
  const lastFilled = d.legs.findLastIndex((l) => !legEmpty(l));
  const free = d.legs.find((l, i) => i > lastFilled && legEmpty(l) && l.price && l.ground.length >= 2 && !l.price.span && l.ground.every((g) => !g.span));
  if (free) {
    return [[free.ground[0], name], [free.ground[1], note], [free.price, price]].filter(([g, v]) => v || g.v)
      .map(([g, v]) => ({ op: 'set', sheet: S, row: g.r + 1, col: g.c + 1, v, old: g.v }));
  }
  const last = P.groundLegs.at(-1);
  const at = (last.price >= 0 ? last.price : last.to - 1) + 2; // 最後一段的下一列（從 1 開始）
  // 每次都插在同一列前面，所以從最下面那列開始
  const ins = (cols) => ({ op: 'insert', sheet: S, startRow: at, endRow: at, cols });
  const PRICE = { 1: { v: 'Price (NT$)' } };
  return [ins({ ...PRICE, ...(price ? { [col]: { v: price } } : {}) }), ins({ [col]: { v: '' } }), ins({ [col]: { v: note } }), ins({ [col]: { v: name } }),
    ...(last.price < 0 ? [ins(PRICE)] : [])]; // 上一段沒有 Price 那列：補上，不然兩段會連在一起
}

function addLegButton(d, P) {
  if (!canEditLegs(P)) return null;
  return h('button', { class: 'btn add-day', onclick: async () => {
    if (!ensureToken()) return;
    const r = await uiDialog({ title: `新增一段交通（${md(d.date)}）`, ok: '新增', fields: [
      { name: 'name', label: '怎麼去', placeholder: '例如：租車 札幌 → 小樽', hint: '寫「起點 → 終點」就能一鍵查路線' },
      { name: 'note', label: '補充', hint: '選填', placeholder: '例如：取車 10:00・預約編號 ABC123' },
      { name: 'price', label: `交通費（${homeCur().name}）`, hint: '選填', placeholder: '例如：3200' }],
    check: async (v) => {
      if (!v.name.trim()) return { msg: '請填怎麼去', at: 'name' };
      if (numText(v.price) === null) return { msg: '交通費' + NUM_HINT, at: 'price' };
      return (await freshData()) ? null : { msg: OFFLINE_ADD }; // 先拿最新的：別人可能剛好也加了一段
    } });
    if (!r) return;
    const v = { name: r.name.trim(), note: r.note.trim(), price: numText(r.price) };
    toast('新增交通中…');
    const P2 = parsePlan(), d2 = P2.days.find((x) => x.c === d.c);
    if (d2) queueOps(addLegOps(P2, d2, v), { now: true, reload: true });
  } }, '＋ 新增一段交通');
}

/* 租車用幾天：把那格橫向合併（跟試算表版合併「租車」一樣），每天都看得到，最後一天是還車 */
const isRental = (t) => /租車|レンタカー|自駕|rent.?a.?car|car rental/i.test(t || '');
// 合併一列的 n 欄；n = 1 是取消合併（後端跟「住幾晚」是同一個操作）。
// old：那格現在的文字，後端對不上就不動（送出時才斷線、之後才補送，列可能已經移動了）
const mergeOp = (r, c, n, old) => ({ op: 'setStay', sheet: '行程表', col: c + 1, nights: n, r1: r + 1, r2: r + 1, old });

/** 交通費要不要跟著合併：這一段只有租車（別的格子都空著，或只是取車資訊），或原本就跟租車合併同樣幾天 */
function carPriceOps(g, n, P) {
  const d0 = P.days.find((d) => d.c === g.c);
  const li = d0 ? d0.legs.findIndex((l) => l.ground.some((x) => x.r === g.r && x.c === g.c)) : -1;
  const p = li >= 0 && d0.legs[li].price;
  if (!p || (n === 1 && !p.span)) return [];
  const range = P.days.filter((d) => d.c >= g.c && d.c < g.c + n);
  const linked = p.span && g.span && p.span[0] === g.span[0] && p.span[1] === g.span[1];
  const onlyCar = !p.span && range.every((d) => d.legs[li].ground.every((x) => !x.v || (x.r === g.r && x.c === g.c) || (d === d0 && !transportIcon(x.v))));
  const free = range.every((d) => { const x = d.legs[li].price; return x.c === p.c || (!x.v && !x.span); });
  return (linked || onlyCar) && free ? [mergeOp(p.r, p.c, n, p.v)] : [];
}

function carDaysOps(g, n, P) {
  const price = carPriceOps(g, n, P); // 放最前面：後面插入列會讓列號往下移
  const own = g.span ? g.span[1] - g.span[0] + 1 : 1;
  let taken = false;
  for (let c = g.c + own; c < g.c + n; c++) if (cell('行程表', g.r, c)?.v) taken = true;
  if (!taken) return [...price, mergeOp(g.r, g.c, n, g.v)];
  // 後面幾天同一列已經寫了別的交通：在下面插入一列，租車移過去再合併
  return [...price,
    ...(g.span ? [mergeOp(g.r, g.c, 1, g.v)] : []), // 先取消合併再清文字，不然 old 對不上
    { op: 'insert', sheet: '行程表', startRow: g.r + 2, endRow: g.r + 2, cols: { [g.c + 1]: { v: g.v, ...(g.l ? { l: g.l } : {}) } } },
    { op: 'set', sheet: '行程表', row: g.r + 1, col: g.c + 1, v: '', old: g.v },
    mergeOp(g.r + 1, g.c, n, g.v),
  ];
}

/** 編輯模式，寫了租車（或已經合併好幾天）的那格下面：用幾天 */
function carDaysEditor(g, P) {
  if (!canEditLegs(P) || !(isRental(g.v) || g.span)) return null;
  const dateOf = (c) => P.days.find((d) => d.c === c)?.date;
  const max = P.days.at(-1).c - g.c + 1, n = g.span ? g.span[1] - g.span[0] + 1 : 1;
  if (max < 2 && n < 2) return null; // 最後一天才租：只有一天
  const sel = h('select', { class: 'mini', 'aria-label': '用幾天' }, Array.from({ length: Math.max(max, n) }, (_, i) => {
    const end = dateOf(g.c + i);
    return h('option', { value: i + 1 }, `${i + 1} 天${end ? `（${md(end)} ${isRental(g.v) ? '還車' : '止'}）` : ''}`);
  }));
  sel.value = String(n);
  sel.addEventListener('change', async () => {
    if (!ensureToken()) { sel.value = String(n); return; }
    const days = +sel.value;
    toast(`改成用 ${days} 天…`);
    if (!(await freshData())) return offlineToast(); // 先拿最新的：別人可能剛好加了一段，列會往下移
    const P2 = parsePlan();
    const now = P2.days.flatMap((d) => d.ground).find((x) => x.r === g.r && x.c === g.c);
    if ((now?.v || '') !== g.v) { render(); return toast('這格剛被別人改過，請再選一次'); }
    queueOps(carDaysOps(now || g, days, P2), { now: true, reload: true });
  });
  return h('span', { class: 'car-days' }, `從 ${dateOf(g.c) ? md(dateOf(g.c)) : '這天'} 用`, sel);
}

/** 清掉這天的這一段（列留著，別天可能有用；空的段落不會顯示，第一段留著給人填） */
function delLegButton(leg, i, d, P) {
  if (!canEditLegs(P) || legEmpty(leg)) return null;
  const own = (l) => [...l.ground, l.price].filter((g) => g?.v || g?.span);
  // 租車橫跨好幾天：別天同一段裡的補充（還車時間、預約編號）也一起刪；別天自己的交通（看得出是巴士、JR…）留著
  const notes = (l, days) => {
    const s = l.ground.find((g) => g.span && isRental(g.v))?.span;
    if (!s) return [];
    return days.filter((x) => x.c !== d.c && x.c >= s[0] && x.c <= s[1]).flatMap((x) => x.legs[i].ground)
      .filter((g) => g.v && !g.span && (/取車|還車|預約/.test(g.v) || !transportIcon(g.v)));
  };
  // 比內容、不比列號：別人加了別段，列會往下移，但還是同一段
  const sig = (l, days) => JSON.stringify([own(l), notes(l, days)].map((a) => a.map((g) => [g.c, g.v, g.span])));
  return h('button', { class: 'link danger del-leg', onclick: async () => {
    const spans = own(leg).some((g) => g.span), more = notes(leg, P.days).filter((g) => !isBlankEnd(g.v));
    const dateOf = (c) => md(P.days.find((x) => x.c === c).date);
    const text = [spans ? '這段橫跨好幾天，會整段一起刪掉。' : '', more.length ? '這些說明也會一起刪：\n' + more.map((g) => `${dateOf(g.c)} ${g.v}`).join('\n') : ''].filter(Boolean).join('\n');
    if (!(await askOk(`刪除「${groundItem(leg)}」這段交通？`, { ok: '刪除', danger: true, text }))) return;
    if (!ensureToken()) return;
    const before = sig(leg, P.days);
    toast('刪除交通中…');
    if (!(await freshData())) return offlineToast(); // 先拿最新的：別人可能剛加了一段，列會往下移
    const { days } = parsePlan(), now = days.find((x) => x.c === d.c)?.legs[i];
    if (!now || sig(now, days) !== before) { render(); return toast('這段交通剛被別人改過，請再試一次'); }
    // 先拿掉合併（不然別天填這一列會跑到這天），再清文字
    queueOps([...own(now).filter((g) => g.span).map((g) => mergeOp(g.r, g.c, 1, g.v)),
      ...[...own(now), ...notes(now, days)].filter((g) => g.v).map((g) => ({ op: 'set', sheet: g.sheet, row: g.r + 1, col: g.c + 1, v: '', old: g.v }))], { now: true, reload: true });
  } }, '刪除這段交通');
}

/* ---------- 今天卡片（記帳首頁最上面） ---------- */

/** 倒數卡片裡的出發前清單進度，點了到行李頁 */
function prepLine() {
  const p = prepStatus();
  const go = () => { state.view = 'pack'; history.replaceState(null, '', '#pack'); render(); window.scrollTo({ top: 0 }); };
  if (!p) return h('button', { class: 'link prep-line', onclick: go }, '✅ 出發前檢查清單 →');
  const ok = p.done >= p.total;
  return h('button', { class: 'link prep-line' + (ok ? ' ok' : ''), onclick: go }, ok ? `✅ 出發前要辦的都完成了（${p.total} 項）` : `✅ 出發前要辦 ${p.done} / ${p.total} →`);
}

function todayCard() {
  const P = parsePlan();
  if (!P.days.length) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const idx = P.days.findIndex((d) => sameDay(d.date, today));
  const goDay = (c) => { state.view = 'plan'; state.day = c; history.replaceState(null, '', '#plan'); render(); window.scrollTo({ top: 0 }); };
  if (idx < 0) {
    const first = P.days[0];
    const left = Math.round((first.date - today) / 864e5);
    if (left <= 0) return null; // 旅程結束
    return h('section', { class: 'card today pre' },
      h('div', { class: 'today-head' }, h('b', null, ico('plane'), `倒數 ${left} 天`),
        h('span', { class: 'muted' }, `${md(first.date)}（${WEEK[first.date.getDay()]}）出發`)),
      h('button', { class: 'link', onclick: () => goDay(first.c) }, '看第一天行程 →'),
      prepLine());
  }
  const d = P.days[idx];
  const placesByName = new Map(parsePlaces().list.map((p) => [p.name.v, p]));
  const city = cityOf(d.region?.v);
  const w = weatherFor(d);
  const sun = sunFor(d);
  const todo = d.items.filter((x) => !isDone(x.v));
  const next = todo[0];
  const nextP = next && (placesByName.get(stripDone(next.v)));
  const nextTarget = next && { name: stripDone(next.v), local: nextP?.local?.v || '', addr: nextP?.addr?.v || '', q: mapQ(next.l, nextP?.name.l) || itemQuery(next.v, city, placesByName) };
  const night = d.stay;
  const nightT = stayTarget(night);
  const dir = (q) => (isMapLink(q) && !geoCache[q] ? q : 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(navPt(q)));
  return h('section', { class: 'card today' },
    h('div', { class: 'today-head' },
      h('div', null, h('b', null, ico('cal'), `今天 ${md(d.date)}（${WEEK[d.date.getDay()]}）Day ${idx + 1}`),
        h('div', { class: 'muted' }, [d.theme?.v ? themeIcon(d.theme.v) + ' ' + d.theme.v : '', d.region?.v ? shortRegion(d.region.v) : ''].filter(Boolean).join('・'))),
      w ? h('div', { class: 'today-w' }, h('span', { class: 'w-ico' }, wIco(w.code)), h('b', null, `${Math.round(w.min)}°/${Math.round(w.max)}°`)) : null),
    sunChips(sun, w?.snow ? sunChip('snow', 'snow', '降雪', `${w.snow} cm`) : null),
    next ? h('div', { class: 'today-next' },
      h('small', { class: 'muted' }, ico('pin'), `下一站（還有 ${todo.length} 個）`),
      h('div', { class: 'today-row' }, h('b', null, nextTarget.name),
        h('a', { class: 'btn primary-btn', href: dir(nextTarget.q), target: '_blank', rel: 'noopener' }, '🧭 導航'), driverBtn(nextTarget))) :
      d.items.length ? h('p', { class: 'today-next' }, '🎉 今天的行程都完成了') : null,
    d.items.length ? h('ul', { class: 'today-items' }, d.items.map((it) => h('li', { class: isDone(it.v) ? 'done' : null },
      h('label', null, h('input', { type: 'checkbox', checked: isDone(it.v), onchange: () => toggleDone(it) }), stripDone(it.v))))) : null,
    night ? h('div', { class: 'today-row today-stay' },
      h('div', null, h('small', { class: 'muted' }, '今晚住宿'), h('div', null, h('b', null, ico('house'), night.hotel?.v || night.name.v))),
      h('a', { class: 'btn', href: dir(nightT.q), target: '_blank', rel: 'noopener' }, '🏠 回住宿'), driverBtn(nightT)) : null,
    h('button', { class: 'link', onclick: () => goDay(d.c) }, '看今天完整行程 →'));
}

/* ---------- 頁面：行程 ---------- */

function themeIcon(t) {
  if (!t) return '';
  if (/滑雪|雪/.test(t)) return '⛷️';
  if (/生日|慶生/.test(t)) return '🎂';
  if (/購物|shopping/i.test(t)) return '🛍️';
  if (/溫泉|湯/.test(t)) return '♨️';
  return '✨';
}

/** 重畫後日期列會回到最左邊：換了一天就把選中的那天捲到中間，同一天（例如自動更新）就留在原本的位置 */
function keepChips(row, sel, day) {
  const old = document.querySelector(sel), keep = old && keepChips[sel] === day ? old.scrollLeft : null;
  keepChips[sel] = day;
  state.afterRender.push(() => {
    const a = row.querySelector('.active');
    if (keep !== null) row.scrollLeft = keep;
    else if (a) row.scrollLeft += a.getBoundingClientRect().left + a.offsetWidth / 2 - row.getBoundingClientRect().left - row.clientWidth / 2;
  });
}

function renderPlan() {
  const P = parsePlan();
  const { days } = P;
  if (!days.length) return [emptyHint('行程表第一列沒有日期。')];
  const today = new Date();
  if (state.day === null) {
    const t = days.find((d) => sameDay(d.date, today));
    state.day = t ? t.c : 'all';
  }
  if (state.day !== 'all' && !days.some((d) => d.c === state.day)) state.day = 'all'; // 那天剛被拿掉
  const chips = h('div', { class: 'day-chips', role: 'tablist' },
    h('button', { class: 'chip' + (state.day === 'all' ? ' active' : ''), onclick: () => { state.day = 'all'; render(); } }, h('b', null, '總覽'), h('small', null, `${days.length} 天`)),
    days.map((d, i) => h('button', {
      class: 'chip' + (state.day === d.c ? ' active' : '') + (sameDay(d.date, today) ? ' today' : ''),
      onclick: () => { state.day = d.c; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    }, h('b', null, md(d.date)), h('small', null, `${themeIcon(d.theme?.v)}D${i + 1} ${WEEK[d.date.getDay()]}`),
      d.region?.v ? h('small', { class: 'chip-city' }, chipCity(d.region.v)) : null)));

  keepChips(chips, '.day-chips', state.day);

  const go = (c) => () => { state.day = c; render(); jumpTo(document.querySelector('.day-chips')); };
  const dayBtns = days.map((x) => [`${md(x.date)} ${WEEK[x.date.getDay()]}`, go(x.c), state.day === x.c]);
  // 總覽：現在最需要知道的一句話（出發前倒數、旅行中今天在哪、回來後玩完了），按了跳到航班、住宿…；每一天：主題、天氣，按了可以換日期
  if (state.day === 'all') return [overviewMini(P), chips, canDays() && state.edit ? h('button', { class: 'add-sec', onclick: editDays }, '📅 改日期、加減天數') : null, renderOverview(P)];
  const d = days.find((x) => x.c === state.day) || days[0];
  const idx = days.indexOf(d), w = weatherFor(d), theme = stripDone(d.theme?.v || '');
  const text = [`📅 ${md(d.date)} ${WEEK[d.date.getDay()]}`, theme ? `${themeIcon(theme)} ${theme}` : d.region?.v ? chipCity(d.region.v) : ''].filter(Boolean).join('・');
  return [miniBar([text, w ? h('span', { class: 'mini-wx' }, wIco(w.code), ` ${Math.round(w.min)}°/${Math.round(w.max)}°`) : null], '換日期', [['總覽', go('all')], ...dayBtns]), chips, renderDay(d, idx, P)];
}

/** 「做成分享圖」按鈕（share.js 畫圖）；編輯模式不顯示 */
function shareBtn(kind, d) {
  if (state.edit || !window.openShare) return null;
  return h('div', { class: 'share-row' },
    kind === 'trip' && window.openPrint ? h('button', { class: 'btn print-btn', onclick: () => window.openPrint() }, '🖨️ 列印 / 存 PDF') : null,
    h('button', { class: 'btn share-btn', onclick: () => window.openShare(kind, d) }, kind === 'day' ? '📤 這天做成分享圖' : '📤 整趟做成分享圖'));
}

function renderOverview(P) {
  const { days, flights, stays } = P;
  const cards = [];
  if (flights.length || state.edit) cards.push(sortCard('overview', 'flights', h('section', { class: 'card' },
    h('h2', null, ico('plane'), '航班'),
    flights.map((f) => flightCard(f, days)),
    homeHint(P),
    state.edit ? addFlightButton(days) : null)));
  if (stays.length) cards.push(sortCard('overview', 'stays', h('section', { class: 'card' },
    h('h2', null, ico('house'), '住宿'),
    stays.map((s) => {
      const from = days.find((d) => d.c === s.s), to = days.find((d) => d.c === s.e);
      const nights = s.e - s.s + 1;
      return h('div', { class: 'stay-row' },
        h('div', { class: 'stay-dates' }, from && to ? h('span', null, md(from.date) + '–', h('wbr'), md(addDay(to.date, 1))) : '', h('small', null, `${nights} 晚`)),
        h('div', { class: 'stay-main' }, field(s.name, { cls: 'strong' }), h('div', { class: 'muted', translate: 'no' }, field(s.addr)), s.price?.v ? h('div', { class: 'muted' }, money(num(s.price.v)), stayExpenseBtn(s)) : null),
        stayMapBtn(s, s.addr?.v || s.name.v));
    }))));
  const tr = transportCard(P);
  if (tr) cards.push(sortCard('overview', 'transport', tr));
  cards.push(sortCard('overview', 'days', h('section', { class: 'card' },
    h('h2', null, ico('cal'), '每日行程'),
    h('ol', { class: 'timeline' }, days.map((d, i) => {
      const w = weatherFor(d);
      return h('li', { onclick: () => { state.day = d.c; render(); window.scrollTo({ top: 0 }); } },
        h('div', { class: 'tl-date' }, h('b', null, md(d.date)), h('small', null, `D${i + 1}・${WEEK[d.date.getDay()]}`)),
        h('div', { class: 'tl-body' },
          h('div', { class: 'tl-title' }, d.theme?.v ? h('span', { class: 'theme' }, themeIcon(d.theme.v) + ' ' + d.theme.v) : null, d.region?.v || h('span', { class: 'muted' }, '未定')),
          d.items.length ? h('div', { class: 'muted tl-items' },
            d.items.every((x) => isDone(x.v)) ? '✅ ' : `${d.items.filter((x) => isDone(x.v)).length}/${d.items.length}・`,
            d.items.map((x) => stripDone(x.v)).join('・')) : null,
          d.stay ? h('div', { class: 'tl-stay' }, '🏠 ' + (d.stay.hotel?.v || d.stay.name.v)) : null),
        w ? h('div', { class: 'tl-weather' }, wIco(w.code), h('small', null, `${Math.round(w.min)}°/${Math.round(w.max)}°`)) : null);
    })))));
  cards.push(sortCard('overview', 'map', overviewMapCard(P))); // 地圖排最後；一個地點都沒有時是 null
  // 列印、整趟做成分享圖放最前面（不跟著卡片拖曳）
  return h('div', { class: 'overview' }, shareBtn('trip'), sortCards('overview', cards));
}

function flightCard(f, days) {
  const day = days.find((d) => d.c === f.dayCol);
  const side = (arr, title) => h('div', { class: 'fl-side' },
    h('small', { class: 'muted' }, title),
    h('div', { class: 'fl-time' }, field(arr[1], { placeholder: '時間 12:15', noLink: true })),
    h('div', { class: 'fl-place' }, field(arr[2], { placeholder: '機場' })),
    h('div', { class: 'muted' }, field(arr[3], { placeholder: '航廈', noLink: true })));
  return h('div', { class: 'flight' },
    h('div', { class: 'fl-head' },
      day ? h('span', { class: 'pill' }, `${md(day.date)} (${WEEK[day.date.getDay()]})`) : null,
      state.edit
        ? h('span', { class: 'fl-no' }, field(f.dep[0], { placeholder: '航空公司', noLink: true }), field(f.arr[0], { placeholder: '航班號碼', noLink: true }))
        : h('b', { class: 'fl-no' }, [f.dep[0]?.v, f.arr[0]?.v].filter(Boolean).join(' ')),
      f.who.v || state.edit ? h('span', { class: 'fl-who' }, '👤 ', field(f.who, { placeholder: `誰搭這班，例如${parseMoney().names.slice(0, 2).join('、') || '小明、小華'}`, noLink: true })) : null),
    h('div', { class: 'fl-body' }, side(f.dep, '出發'), h('div', { class: 'fl-arrow' }, '✈'), side(f.arr, '抵達')),
    state.edit ? h('button', { class: 'link danger del-flight', onclick: () => delFlight(f) }, '刪除這班') : null);
}

/** 這班航班寫在哪些格子：出發、抵達各 4 格，加上面「誰搭這班」（A 欄那格是「天上交通」標籤，不動） */
const airCells = (f) => [...f.dep, ...f.arr, ...[f.a, f.b].filter((c) => c > 0).map((c) => ref('行程表', f.who.r, c))].filter((x) => x.v);
async function delFlight(f) {
  // 用畫面上最新的內容：剛打的字已經在 state.data，f 可能是打字前的
  const find = (list, want) => list.find((x) => x.a === f.a && (want === undefined ? x.k === f.k : sig(x) === want));
  const sig = (x) => JSON.stringify(airCells(x).map((y) => [y.c, y.v])); // 比內容、不比列號：別人加了別班，列會往下移
  const cur = find(parsePlan().flights) || f;
  if (!airCells(cur).length) { state.flightDraft = null; return render(); } // 剛按新增、還沒填
  const no = [cur.dep[0]?.v, cur.arr[0]?.v].map((v) => (v || '').trim()).filter(Boolean).join(' ');
  if (!(await askOk(`刪除${no ? `「${no}」這班` : '這班'}航班？`, { ok: '刪除', danger: true }))) return;
  if (!ensureToken()) return;
  const before = sig(cur);
  toast('刪除航班中…');
  if (!(await freshData())) return offlineToast();
  const now = find(parsePlan().flights, before);
  if (!now) { render(); return toast('這班航班剛被別人改過，請再試一次'); }
  state.flightDraft = null;
  queueOps(airCells(now).map((x) => ({ op: 'set', sheet: x.sheet, row: x.r + 1, col: x.c + 1, v: '', old: x.v })), { now: true, reload: true });
}

/* ---------- 誰先回家：大家搭不同天的飛機回家 ---------- */
/** 文字裡寫了哪些成員（例如「Dolly、小明」）。長的名字先比，短名字不會對到長名字裡面 */
function namesIn(text, names) {
  let t = String(text || '');
  const edge = '[\\p{Script=Latin}\\d]';
  return names.map((n, i) => [String(n || '').trim(), i]).filter(([n]) => n).sort((a, b) => b[0].length - a[0].length).filter(([n]) => {
    const body = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 英文名字前後不能還有英文字母或數字（中文名字旁邊沒有空格也可以）
    const re = new RegExp((/^[\p{Script=Latin}\d]/u.test(n) ? `(^|(?!${edge}).)` : '()') + body + (/[\p{Script=Latin}\d]$/u.test(n) ? `(?!${edge})` : ''), 'giu');
    const next = t.replace(re, '$1 / ');
    const hit = next !== t;
    t = next;
    return hit;
  }).map(([, i]) => i).sort((a, b) => a - b);
}
/** 誰搭這班（成員的編號）：先看航空公司上面那格；沒寫才看航空公司、航班號碼的括號裡（舊寫法「AirAsia (Dolly)」）。
 * 舊寫法一定要括號：名字可能跟航空公司一樣（Eva 和 EVA Air） */
function whoOn(f, names) {
  const who = namesIn(f.who.v, names);
  if (who.length) return who;
  const inner = [...[f.dep[0]?.v, f.arr[0]?.v].join(' / ').matchAll(/[（(]([^（()）]*)[)）]/g)].map((m) => m[1]).join(' / ');
  return namesIn(inner, names);
}
/** 兩格機場是不是同一個：有代碼比代碼，沒有就比名字；台灣的機場互通（桃園出發、松山或高雄回來都算回家） */
function sameAirport(a, b) {
  const TW = /\b(TPE|TSA|KHH|RMQ)\b|台北|臺北|桃園|松山機場|高雄|台中|臺中/i;
  if (TW.test(a) && TW.test(b)) return true;
  const code = (s) => /(?:^|[^A-Za-z])([A-Z]{3})(?![A-Za-z])/.exec(s)?.[1];
  const ca = code(a), cb = code(b);
  if (ca && cb) return ca === cb;
  const name = (s) => s.replace(/[（(][^）)]*[）)]/g, '').replace(/國際|国際|機場|空港|airport|international|\s/gi, '').toLowerCase();
  return !!name(a) && name(a) === name(b);
}
/** 每個人哪一天飛回家。回程＝抵達「第一天的出發機場」的航班（第一天轉機經過的機場不算）。
 * 只剩一班沒寫名字，其他人就算搭那一班。leave[i] 是行程表的欄，不知道是 null；全部知道（ok）才判斷誰還在。
 * 回程少於兩班就回 null：大家一起回家，不用分 */
function homeFlights(P) {
  const fl = P.flights.filter((f) => f.dayCol != null);
  const at = (side) => side[2]?.v || '';
  const day1 = Math.min(...fl.map((f) => f.dayCol));
  const first = fl.filter((f) => f.dayCol === day1);
  const from = first.map((f) => at(f.dep)).filter((x) => x && !first.some((f) => at(f.arr) && sameAirport(x, at(f.arr))));
  const homes = fl.filter((f) => f.dayCol !== day1 && at(f.arr) && from.some((x) => sameAirport(x, at(f.arr))));
  if (homes.length < 2) return null;
  const { names } = parseMoney();
  if (names.length < 2) return null;
  const leave = names.map(() => null);
  const unnamed = homes.filter((f) => {
    const who = whoOn(f, names);
    who.forEach((i) => (leave[i] = f.dayCol));
    return !who.length;
  });
  if (unnamed.length === 1) leave.forEach((v, i) => { if (v == null) leave[i] = unnamed[0].dayCol; });
  return { names, leave, ok: leave.every((v) => v != null) };
}
/** 這天誰回家、誰還在（每天最上面的卡片） */
function homeNote(d, P) {
  const H = homeFlights(P);
  if (!H) return null;
  const list = (f) => H.names.filter((_, i) => H.leave[i] != null && f(H.leave[i])).join('、');
  const going = list((c) => c === d.c), still = H.ok ? list((c) => c > d.c) : '';
  const started = H.leave.some((c) => c != null && c <= d.c);
  if (!going && !(started && H.ok)) return null;
  return h('div', { class: 'home-note' },
    going ? h('div', null, '🛫 今天回家：', h('b', null, going)) : null,
    still ? h('div', null, '🧳 還在旅行：', h('b', null, still)) : !going ? h('div', null, '🏠 大家都回家了') : null);
}
/** 一鍵記帳預設分給誰：from 那天還在的人；大家都在（或不知道誰搭哪班）就不設，照平常大家平分。
 * night：住宿算晚上，當天回家的人不住那一晚 */
function partsFor(from, night) {
  const H = homeFlights(parsePlan());
  if (!H?.ok) return undefined;
  const parts = H.names.map((_, i) => i).filter((i) => (night ? H.leave[i] > from : H.leave[i] >= from));
  return parts.length && parts.length < H.names.length ? parts : undefined;
}
/** 總覽航班卡片的提醒：有兩班以上回程，還看不出誰搭哪一班 */
function homeHint(P) {
  const H = homeFlights(P);
  if (!H || H.ok) return null;
  const miss = H.names.filter((_, i) => H.leave[i] == null).join('、');
  return h('p', { class: 'muted home-hint' }, `✏️ 還不知道${miss}搭哪一班回家：${state.edit ? '在回程航班的 👤 那格' : '按 ✏️，在回程航班的 👤 那格'}填名字就好，例如「${H.names.slice(0, 2).join('、')}」`);
}

function addFlightButton(days) {
  const sel = h('select', null, h('option', { value: '' }, '新增航班：選擇日期…'),
    days.map((d) => h('option', { value: d.c }, `${md(d.date)} (${WEEK[d.date.getDay()]})`)));
  sel.addEventListener('change', () => {
    if (!sel.value) return;
    startFlight(+sel.value);
  });
  return h('div', { class: 'add-row' }, sel, h('small', { class: 'muted' }, canShape() ? '同一天或前後兩天有好幾班也可以' : '會寫在行程表「天上交通」那天和下一欄'));
}
/** 新增航班：找這天和下一欄都空著的那組「天上交通」；都有航班了就加一組（還沒更新 WebApi.gs 的 Google 版請使用者在試算表加） */
async function startFlight(c) {
  if (!ensureToken()) return render();
  const pick = () => {
    state.flightDraft = null;
    const P = parsePlan();
    return [P, P.airBlocks.findIndex((rs, k) => rs.length >= 4 && !P.flights.some((f) => f.k === k && f.a <= c + 1 && f.b >= c))];
  };
  let [P, k] = pick();
  if (k < 0 && P.airBlocks.length) {
    if (!canShape()) {
      render();
      return uiDialog({ title: '這天放不下第二班', cancel: '', text: '一班飛機佔兩欄，這天或隔天已經有航班了。\n請在試算表「路上交通」上面插入 6 列：第 2 列的 A 欄寫「天上交通」，下面 4 列留給航班。再回來重新整理、新增一次。\n\n或是先更新試算表的 WebApi.gs（見使用說明），之後網頁會自動加。' });
    }
    if (!(await freshData())) return offlineToast(); // 先拿最新的：別人可能剛好也加了一組
    [P, k] = pick();
    if (k < 0) {
      k = P.airBlocks.length;
      const at = (P.airBlocks.at(-1).at(-1) ?? P.airBlocks.at(-1).head) + 2; // 最後一組的下一列（從 1 開始）；每次都插在同一列前面，所以從最下面開始
      const ins = (cols) => ({ op: 'insert', sheet: '行程表', startRow: at, endRow: at, cols });
      const blank = () => ins({ 1: { v: '' } });
      queueOps([blank(), blank(), blank(), blank(), ins({ 1: { v: '天上交通' } }), blank()], { now: true, reload: true });
    }
  }
  state.flightDraft = { c, k };
  render();
}

/* ---------- 交通：圖示、查路線、租車、交通費記帳 ---------- */
const TRANSPORT_ICONS = [
  [/租車|レンタカー|自駕|開車|rent.?a.?car|car rental/i, '🚗'], [/計程車|タクシー|taxi|uber|grab/i, '🚕'],
  [/巴士|公車|客運|接駁|バス|bus/i, '🚌'], [/新幹線|高鐵|KTX|TGV|ICE\b/, '🚄'], [/船|フェリー|ferry/i, '⛴️'],
  [/走路|步行|徒步|walk/i, '🚶'], [/飛機|航班|flight/i, '✈️'],
  [/JR|電車|列車|火車|地鐵|地下鉄|捷運|快速|特急|train|metro|subway/i, '🚆'],
];
/** 依文字猜交通方式的圖示；猜不到時：有「A → B」是 🚆，其他（例如「取車 10:00・預約編號」這種補充）不加圖示 */
const transportIcon = (t) => (TRANSPORT_ICONS.find(([re]) => re.test(t || '')) || [null, routeEnds(t) ? '🚆' : ''])[1];
const isCar = (t) => /租車|レンタカー|自駕|開車|rent.?a.?car|car rental/i.test(t || '');
/** 這段要查開車還是大眾運輸：有寫交通方式就照寫的（租車、計程車＝開車；JR、巴士…＝大眾運輸），沒寫才看這天有沒有租車 */
const driveFor = (t, carDay) => {
  const m = TRANSPORT_ICONS.find(([re]) => re.test(t || ''));
  return m ? m[1] === '🚗' || m[1] === '🚕' : carDay;
};
// 只寫了「起點」「終點」、後面還沒填的格子
const isBlankEnd = (t) => /^\s*(起點|終點)\s*[:：]?\s*$/.test(t || '');
// 「??」是還沒決定；整格包在全形括號裡的是範本的說明（例如「（一格寫一段交通）」）：都不配圖示、不列進總覽
const isUnsure = (t) => /^[?？\s]+$/.test(t || '') || /^\s*（[^（）]*）\s*$/.test(t || '');
/** 「JR 快速 新千歲→小樽」「東京都 -> 京都市」→ ['新千歲', '小樽']：箭頭前面最後一個詞、後面第一個詞 */
function routeEnds(t) {
  const p = String(t || '').split(/\s*(?:→|->|➡️?|⇒|➝)\s*/).map((s) => s.trim()).filter(Boolean);
  if (p.length < 2) return null;
  // 終點後面的括號是補充（例如「新宿（換飯店、放行李）」），不算地名
  const from = p[0].split(/\s+/).at(-1), to = p.at(-1).split(/\s+/)[0].replace(/[（(].*$/, '');
  return from && to && from !== to ? [from, to] : null;
}
/** 合併好幾天的交通（例如「租車 札幌 → 洞爺湖」合併 12/29～1/3）：第二天以後拿掉「A → B」那段，
 * 不然每天看起來都像要從札幌開到洞爺湖；只剩路線的話照原文。編輯模式、第一天都是原文 */
function spanText(g, d) {
  if (!g?.v || !g.span || g.span[0] === d.c || !routeEnds(g.v)) return g?.v || '';
  const t = g.v.replace(/\S+(?:\s*(?:→|->|➡️?|⇒|➝)\s*\S+)+/, '').replace(/\s+/g, ' ').trim();
  return t || g.v;
}
const routeUrl = ([from, to], mode) => 'https://www.google.com/maps/dir/?api=1&origin=' + encodeURIComponent(from) +
  '&destination=' + encodeURIComponent(to) + '&travelmode=' + mode;
function routeBtn(ends, car) {
  if (!ends || state.edit) return null;
  return h('a', { class: 'btn route-btn', href: routeUrl(ends, car ? 'driving' : 'transit'), target: '_blank', rel: 'noopener' },
    `🧭 ${ends[0]} → ${ends[1]} ${car ? '開車' : '大眾運輸'}路線`);
}
/** 這天在不在租車的期間（試算表把「租車」橫向合併好幾天，或只寫在這一天） */
/** 住宿上面那格的交通時間（Google 地圖的英文寫法）換成中文：「2 hours 5 mins」→「2 小時 5 分」 */
const travelText = (v) => String(v).replace(/\s*days?\b/g, ' 天').replace(/\s*hours?\b/g, ' 小時').replace(/\s*mins?\b/g, ' 分').replace(/\s+/g, ' ').trim();
function carSpan(d) {
  // 同一天可能有「開車 新宿 → 成田機場」和合併好幾天的「租車」：先看合併的，再看寫了租車的，才看其他開車的
  const cars = d.ground.filter((x) => isCar(x.v));
  const g = cars.find((x) => x.span) || cars.find((x) => /租車|レンタカー|rent/i.test(x.v)) || cars[0];
  return g ? (g.span || [g.c, g.c]) : null;
}
/** 交通費一鍵記帳：打開記一筆，帶入日期、項目、金額（行程表的交通費是記帳貨幣）和交通分類 */
// 記帳的分類：現在的範本叫「住宿」「交通」「吃喝」「玩樂」「購物」（跟北海道網站一樣），舊的旅行是「住」「行」「吃」「玩」「買」，都當同一個
const SEC_ALIAS = [['住宿', '住'], ['交通', '行'], ['吃喝', '吃'], ['玩樂', '玩'], ['購物', '買']];
const sameSec = (a, b) => a === b || SEC_ALIAS.some((g) => g.includes(a) && g.includes(b));
/** 記帳裡是不是已經記過：同一個分類有一樣的金額（行程表的價格和記帳都是記帳貨幣），或項目／備註寫了這個名字 */
function alreadyLogged(sec, amount, words) {
  const amt = num(amount);
  const ws = words.map((w) => String(w || '').trim()).filter((w) => w.length >= 2);
  return parseMoney().items.some((it) => (sameSec(it.sec, sec) && amt && Math.abs(it.total - amt) < 0.5) ||
    ws.some((w) => `${it.item.v || ''} ${it.note.v || ''}`.includes(w)));
}
/** 交通費記帳的項目：先取有交通圖示的那行（補充說明不算），沒有才取第一行 */
// leg：一段交通（parsePlan 的 d.legs）
const groundCell = (leg) => leg.ground.find((g) => g.v && !isUnsure(g.v) && transportIcon(g.v)) || leg.ground.find((g) => g.v && !isUnsure(g.v) && !isBlankEnd(g.v));
const groundItem = (leg) => (groundCell(leg)?.v || '交通').trim();
// 記帳項目可以帶的連結：只收 http(s)（Google 地圖、訂房、車票網站…）
const webLink = (...ls) => ls.find((l) => /^https?:\/\//i.test(l || '')) || '';
const groundLogged = (leg) => alreadyLogged('交通', leg.price.v, [groundCell(leg)?.v]);
function groundExpense(d, leg) {
  const { price } = leg;
  const day = price.span ? parsePlan().days.find((x) => x.c === price.span[0]) || d : d;
  // 交通那一行有超連結（訂票、時刻表）就一起帶到記帳；沒有就用交通費那格的
  openExpenseDraft({ date: todayIso(day.date), item: groundItem(leg), link: webLink(groundCell(leg)?.l, price.l), parts: partsFor(day.c), amt: String(num(price.v)), cur: 'HOME', sec: '交通' });
}
/* 住宿：項目寫「住宿淺草」（住宿的簡稱；沒有就用入住那天的區域），備註放住宿全名和幾晚，之後靠名字或金額認出已經記過 */
function stayPlace(s) {
  if (s.hotel?.v && s.hotel.v.length <= 12) return s.hotel.v.trim();
  const d = parsePlan().days.find((x) => x.c === s.s);
  return cityOf(String(d?.region?.v || '').split(/\s*(?:→|->|➡️?|⇒|➝)\s*/).at(-1)) || '';
}
// 比對用住宿全名和一鍵記帳寫的「住宿＋地名」；不用簡稱（常常就是地名，像「新宿」，別的帳也會寫到）
const stayLogged = (s) => alreadyLogged('住宿', s.price?.v, [s.name.v, '住宿' + stayPlace(s)]);
function stayExpense(s) {
  const d = parsePlan().days.find((x) => x.c === s.s);
  // 住宿名稱的連結（訂房、Airbnb）優先，沒有再用簡稱、地址、價格那格的（常是 Google 地圖）
  // 跟手動記的一樣：項目「住宿＋地名・幾晚」，備註放住宿全名，訂房連結掛在備註
  openExpenseDraft({ date: d ? todayIso(d.date) : undefined, item: `住宿${stayPlace(s)}・${s.e - s.s + 1} 晚`, link: webLink(s.name.l, s.hotel?.l, s.addr?.l, s.price?.l), linkTo: 'note',
    parts: partsFor(s.s, true), amt: String(num(s.price.v)), cur: 'HOME', sec: '住宿', note: s.name.v || '' });
}
const stayExpenseBtn = (s) => (s.price?.v && num(s.price.v) && !state.edit && !stayLogged(s)
  ? h('button', { class: 'link ground-expense', onclick: () => stayExpense(s) }, '💰 記到帳上') : null);
/** 打開記一筆，帶入草稿（日期、項目、金額、貨幣、分類、備註） */
function openExpenseDraft(draft) {
  state.expenseDraft = draft;
  state.view = 'money'; history.replaceState(null, '', '#money');
  openExpense(true);
  window.scrollTo({ top: 0 });
}
// 靠左行駛的國家（台灣、美國、歐陸多半靠右）
const LEFT_DRIVE = new Set(['JP', 'GB', 'IE', 'AU', 'NZ', 'TH', 'SG', 'MY', 'HK', 'MO', 'ID', 'IN', 'LK', 'ZA', 'CY', 'MT', 'MU', 'BN', 'NP', 'BD', 'PK', 'MV', 'FJ']);
/** 自駕提醒：依目的地國家，日本有專門的提醒，其他國家是通用的 */
function carTips(cc, month) {
  if (cc === 'JP') return ['日本自駕提醒', [
    '台灣、德國、法國、瑞士、比利時、摩納哥的駕照：帶正本＋日文譯本（台灣在監理站申請）；其他國家多半要國際駕照。護照也要帶',
    ...(month === 11 || month <= 2 ? ['冬天確認是雪胎（スタッドレス），北海道、東北、山區可以的話選四輪傳動；路面結冰慢慢開、車距拉長'] : []),
    '日本靠左行駛，右駕車；轉彎和進圓環時多看一眼',
    'ETC 卡可以跟租車公司借，走高速公路不用停下來繳費',
    '還車前加滿油（満タン返し），留著加油收據',
    '導航輸入 MAPCODE 或電話號碼最準',
    '先確認住宿有沒有停車場、要不要另外付費',
  ]];
  return ['自駕提醒', [
    ...(cc && cc !== 'TW' ? ['帶駕照正本和護照，出發前問租車公司需不需要國際駕照或駕照譯本'] : []),
    ...(LEFT_DRIVE.has(cc) ? ['這裡靠左行駛；轉彎和進圓環時多看一眼'] : []),
    '取車時繞車拍照，記下原本的刮痕和油量',
    '確認保險包含哪些（車體、第三責任險、免責額）',
    '還車前照約定加油，留著加油收據',
    '先確認住宿有沒有停車場、要不要另外付費',
  ]];
}
/** 租車那幾天的提示：今天取車／還車、自駕提醒（期間標在交通那行旁邊） */
function carCard(d, span) {
  const today = d.c === span[0] ? '🔑 今天取車' : d.c === span[1] ? '🔙 今天還車（記得加油）' : '🚗 租車中';
  const [title, tips] = carTips(tripCountry(), d.date.getMonth());
  return h('div', { class: 'car-box' },
    h('div', { class: 'car-head' }, h('b', null, today)),
    h('details', { class: 'car-tips' }, h('summary', null, title), h('ul', null, tips.map((t) => h('li', null, t)))));
}
/** 總覽「交通」：整趟的航班和路上交通照日期排，合併好幾天的只列一次 */
function transportCard(P) {
  const { days, flights } = P;
  const rows = [], seen = new Set();
  const dayOf = (c) => days.find((x) => x.c === c);
  for (const d of days) {
    // 航班：最後一天（回程）先去機場再搭飛機，排在路上交通後面；其他天先搭飛機
    const fl = flights.filter((x) => x.dayCol === d.c).map((f) => {
      const no = [f.dep[0]?.v, f.arr[0]?.v].filter(Boolean).join(' ');
      const where = [f.dep[2]?.v, f.arr[2]?.v].filter(Boolean).join(' → ');
      return { d, when: md(d.date), icon: '✈️', text: [no, where, f.dep[1]?.v, f.who.v].filter(Boolean).join('・') };
    });
    const flLast = days.length > 1 && d === days.at(-1);
    if (!flLast) rows.push(...fl);
    let moved = false;
    for (const g of d.ground) {
      if (!g.v || isUnsure(g.v) || !transportIcon(g.v)) continue; // 看不出交通方式、也沒有「A → B」的是補充說明（取車時間、預約編號）：不列
      const key = g.r + ':' + g.c;
      if (seen.has(key)) { moved = true; continue; }
      seen.add(key);
      const a = g.span && dayOf(g.span[0]), b = g.span && dayOf(g.span[1]);
      rows.push({ d, when: a && b ? `${md(a.date)}–${md(b.date)}` : md(d.date), icon: transportIcon(g.v), text: g.v });
      moved = true;
    }
    const ends = routeEnds(d.region?.v);
    if (ends && !moved) rows.push({ d, when: md(d.date), icon: '🗺️', text: `${ends[0]} → ${ends[1]}`, muted: true });
    if (flLast) rows.push(...fl);
  }
  if (!rows.length) return null;
  return h('section', { class: 'card' },
    h('h2', null, ico('train'), '交通'),
    h('ul', { class: 'plain transport-list' }, rows.map((x) => h('li', { onclick: () => { state.day = x.d.c; render(); window.scrollTo({ top: 0 }); } },
      h('span', { class: 'tr-when' }, x.when), h('span', { class: 'tr-icon' }, x.icon), h('span', { class: x.muted ? 'muted' : null }, x.text)))));
}

/** 天氣的小字：地點・降水・雪，每一段不從中間斷行（窄螢幕在「・」之間換行）；雪量 1 cm 以上取整數，以下留一位小數 */
function wMeta(w) {
  const cm = w.snow >= 1 ? Math.round(w.snow) : Math.round(w.snow * 10) / 10;
  const parts = [w.place, `降水 ${w.pop ?? '-'}%`, w.snow && cm ? `雪 ${cm} cm` : ''].filter(Boolean);
  return parts.flatMap((t, i) => [i ? '・' : null, h('span', { class: 'nw' }, t)]).filter(Boolean);
}
function renderDay(d, idx, P) {
  const w = weatherFor(d);
  const head = h('section', { class: 'card day-head' },
    h('div', { class: 'day-title' },
      h('div', { class: 'big-date' }, h('b', null, md(d.date)), h('span', null, `星期${WEEK[d.date.getDay()]}・Day ${idx + 1}`)),
      w ? h('div', { class: 'weather', title: `${w.place} 天氣預報` }, h('span', { class: 'w-icon' }, wIco(w.code)),
        h('div', null, h('b', null, `${Math.round(w.min)}° / ${Math.round(w.max)}°`), h('small', null, wMeta(w)))) : null),
    homeNote(d, P),
    sunChips(sunFor(d)),
    h('div', { class: 'day-meta' },
      h('div', null, h('small', { class: 'muted' }, '主題'), field(d.theme, { placeholder: '例如：滑雪day', cls: 'theme', empty: h('span', { class: 'muted' }, '—') })),
      h('div', null, h('small', { class: 'muted' }, '區域'), field(d.region, { placeholder: '例如：東京都、大阪市 -> 京都市', empty: h('span', { class: 'muted' }, '—') }))),
    shareBtn('day', d));

  const flights = d.flights.length || (state.edit && P.airBlocks.length) ? h('section', { class: 'card' }, h('h2', null, ico('plane'), '航班'), d.flights.map((f) => flightCard(f, P.days)),
    state.edit ? h('button', { class: 'btn add-day', onclick: () => startFlight(d.c) }, '＋ 新增航班') : null) : null;

  const s = d.stay;
  const stay = h('section', { class: 'card' },
    h('h2', null, ico('house'), '今晚住宿'),
    d.checkout && d.checkout !== s ? h('p', { class: 'checkout' }, '🧳 今天退房：', field(d.checkout.hotel?.v ? d.checkout.hotel : d.checkout.name)) : null,
    s ? h('div', { class: 'stay' },
      s.s !== d.c && !state.edit ? h('small', { class: 'muted' }, `續住第 ${d.c - s.s + 1} 晚`) : null,
      h('div', { class: 'stay-name' }, field(s.name, { cls: 'strong', placeholder: '住宿名稱（可加 Airbnb 連結）' })),
      h('dl', { class: 'kv' },
        s.hotel ? [h('dt', null, '簡稱'), h('dd', null, field(s.hotel, { placeholder: '例如：2 Chome-9-9 Ironai', empty: '—' }))] : null,
        s.addr ? [h('dt', null, '地址'), h('dd', null, field(s.addr, { placeholder: '地址', empty: '—' }), h('span', { class: 'kv-btns' }, state.edit ? null : driverBtn(stayTarget(s)), stayMapBtn(s, s.addr.v)))] : null,
        s.people ? [h('dt', null, '人數'), h('dd', null, field(s.people, { numeric: true, noLink: true, empty: '—' }))] : null,
        s.price ? [h('dt', null, '價格'), h('dd', null, field(s.price, { numeric: true, noLink: true, display: (v) => money(num(v)), empty: '—' }), stayExpenseBtn(s))] : null,
        s.travel?.v && !isError(s.travel.v) && s.s === d.c ? [h('dt', null, '交通'), h('dd', null, `${carSpan(d) ? '🚗' : '🚆'} 從上一站約 ${travelText(s.travel.v)}`)] : null),
      stayNightsEditor(s, P),
    ) : h('p', { class: 'muted' }, state.edit ? (canShape() ? '這天還沒有住宿資料' : '這天還沒有住宿資料（請在試算表合併儲存格設定住宿天數，或先更新 WebApi.gs，見使用說明）') : '這天沒有住宿資料'),
    !s ? addStayButton(d, P) : null);

  const legFilled = (l) => l.ground.some((g) => g.v && !isBlankEnd(g.v)) || l.price?.v;
  const groundFilled = d.legs.some(legFilled);
  // 試算表合併好幾天的交通（例如租車 12/29～12/31）：標出涵蓋哪幾天
  const spanNote = (g) => {
    if (!g?.span || !g.v) return null;
    const a = P.days.find((x) => x.c === g.span[0]), b = P.days.find((x) => x.c === g.span[1]);
    if (!a || !b) return null;
    const n = g.span[1] - g.span[0] + 1;
    // 第一天寫共幾天；之後幾天寫是第幾天
    return h('small', { class: 'muted span-note' }, ` ${md(a.date)}–${md(b.date)}・${g.span[0] === d.c ? `${n} 天` : `第 ${d.c - g.span[0] + 1} / ${n} 天`}`);
  };
  const car = carSpan(d);
  // 交通格子沒寫箭頭、但這天區域是「A -> B」（換地方住）：用區域查路線；租車那幾天查開車路線
  // 合併好幾天的交通（例如「租車 札幌 → 洞爺湖」合併 12/29～1/2）只在第一天放路線按鈕；其他天沒有自己的那段，就改用當天區域
  const legEnds = (g) => (isUnsure(g.v) || (g.span && g.span[0] !== d.c) ? null : routeEnds(g.v));
  const regionEnds = !d.ground.some(legEnds) ? routeEnds(d.region?.v) : null;
  const ground = groundFilled || state.edit || regionEnds ? h('section', { class: 'card' },
    h('h2', null, ico('train'), '交通'),
    d.legs.map((l, li) => (legFilled(l) || (state.edit && (li === 0 || !canEditLegs(P) || !legEmpty(l)))) ? h('div', { class: 'ground-leg' },
      h('ul', { class: 'plain ground-list' }, l.ground.map((g, i) => {
        if (!state.edit && (!g.v || isBlankEnd(g.v))) return null;
        const daysBox = h('span', { class: 'car-days-box' }, carDaysEditor(g, P));
        // 改了文字（例如剛寫上「租車」）：選單馬上出現或消失
        return h('li', { onchange: (e) => { if (e.target.tagName !== 'SELECT') daysBox.replaceChildren(...[carDaysEditor(g, P)].filter(Boolean)); } },
        g.v && !state.edit ? h('span', { class: 'tr-icon' }, isUnsure(g.v) ? '' : transportIcon(g.v)) : null,
        field(g, { display: () => spanText(g, d), placeholder: i === 0 ? '例如：JR 快速 エアポート 新千歲→小樽' : car ? '例如：取車 新千歲機場 10:00・預約編號 ABC123' : '' }), spanNote(g),
        routeBtn(legEnds(g), driveFor(g.v, !!car)), state.edit ? daysBox : null);
      })),
      l.price && (l.price.v || state.edit) ? h('p', { class: 'muted' }, `交通費 ${homeCur().sym} `, field(l.price, { numeric: true, noLink: true }), l.price.span && l.price.v ? '（整段）' : null,
        num(l.price.v) && !state.edit && !groundLogged(l) ? h('button', { class: 'link ground-expense', onclick: () => groundExpense(d, l) }, '💰 記到帳上') : null) : null,
      delLegButton(l, li, d, P)) : null),
    addLegButton(d, P),
    regionEnds ? routeBtn(regionEnds, !!car) : null,
    car && !state.edit ? carCard(d, car) : null) : null;

  const placesByName = new Map(parsePlaces().list.map((p) => [p.name.v, p]));
  const doneCount = d.items.filter((x) => isDone(x.v)).length;
  const items = h('section', { class: 'card' },
    h('h2', null, ico('pin'), '今日計畫', d.items.length ? h('small', { class: 'muted' }, `  ${doneCount} / ${d.items.length} 完成`) : null),
    d.items.length ? h('ul', { class: 'items' }, d.items.map((it, i) => {
      const done = isDone(it.v);
      const text = { ...it, v: stripDone(it.v), prefix: done ? '✅ ' : '' };
      const p = placesByName.get(text.v);
      const cells = [
        h('input', { type: 'checkbox', class: 'item-check', checked: done, title: done ? '標記為未完成' : '標記為完成', 'aria-label': '完成', onchange: () => toggleDone(it) }),
        h('div', { class: 'item-main' }, field(text, { multiline: true, placeholder: '行程內容' }),
          p && !state.edit ? h('small', { class: 'muted' }, [p.local?.v, p.addr?.v].filter(Boolean).join('・')) : null),
        state.edit ? h('span', { class: 'order' },
          h('button', { title: '往上移', disabled: i === 0, onclick: () => swapItems(it, d.items[i - 1]) }, '↑'),
          h('button', { title: '往下移', disabled: i === d.items.length - 1, onclick: () => swapItems(it, d.items[i + 1]) }, '↓')) : null,
        state.edit ? h('button', { class: 'del', title: '刪除', onclick: async () => {
          if (!(await askOk(`刪除「${text.v}」？`, { ok: '刪除', danger: true }))) return;
          queueOps([{ op: 'set', sheet: it.sheet, row: it.r + 1, col: it.c + 1, v: '', old: it.v }], { now: true, reload: true });
          setLocal(it.sheet, it.r, it.c, ''); render();
        } }, '✕') : mapBtn(p?.addr?.v || text.v, p?.name.l || it.l)];
      if (state.edit) return h('li', { class: done ? 'done' : null }, cells);
      // 手機手勢：右滑完成（再右滑取消）、左滑露出刪除；原本的勾選框和編輯模式的按鈕照樣可以用
      const fg = h('div', { class: 'item-row' + (done ? ' done' : '') }, cells);
      const row = h('li', { class: 'swipe-row' },
        h('div', { class: 'swipe-under', 'aria-hidden': 'true' },
          h('span', { class: 'swipe-done' }, done ? '↩ 未完成' : '✅ 完成'),
          h('button', { class: 'swipe-del', tabindex: '-1', onclick: () => deleteItemUndo(it, text.v) }, '🗑️ 刪除')),
        fg);
      swipeRow(row, fg, () => toggleDone(it), () => editItemDialog(text, it), (from, to) => moveItem(d.items, from, to));
      return row;
    })) : h('p', { class: 'muted' }, '還沒有安排，自由行動 🙌'),
    state.edit && P.rPlan >= 0 ? addItemForm('plan:' + d.c, (v, l) => {
      queueOps([{ op: 'append', sheet: '行程表', col: d.c + 1, startRow: P.rPlan + 2, v, l }], { now: true, reload: true });
      appendLocal('行程表', P.rPlan + 1, d.c, v, l);
    }) : null);

  const nav = h('div', { class: 'day-nav' },
    idx > 0 ? h('button', { onclick: () => { state.day = P.days[idx - 1].c; render(); } }, `‹ ${md(P.days[idx - 1].date)}`) : h('span'),
    idx < P.days.length - 1 ? h('button', { onclick: () => { state.day = P.days[idx + 1].c; render(); } }, `${md(P.days[idx + 1].date)} ›`) : h('span'));

  // 中間的大卡片可以按住標題拖曳換順序（記在這支手機上）；手機排成一欄，電腦左右兩欄各自排
  const C = (key, el) => sortCard('day', key, el);
  const map = C('map', dayMapCard(d, P, placesByName));
  const left = [C('items', items), map];
  const right = [C('flights', flights), C('stay', stay), C('nearby', nearbyCard(d, P)), C('ground', ground)];
  if (narrow.matches) return h('div', { class: 'day' }, h('div', { class: 'col' }, head, sortCards('day', [left[0], ...right, map]), nav));
  return h('div', { class: 'day' }, h('div', { class: 'col' }, head, sortCards('day', left), nav), h('div', { class: 'col' }, sortCards('day', right)));
}

/** 日期列的城市：「北海道小樽市」→「小樽市」，換城市那天「→札幌市」 */
function chipCity(region) {
  const parts = region.split(/->|→/).map((x) => x.trim()).filter(Boolean);
  return parts.length > 1 ? '→' + parts[parts.length - 1] : parts[0] || '';
}

/** 單日頁：那天所在區域、還沒排入行程的美食景點 */
function nearbyCard(d, P) {
  if (!d.region?.v) return null;
  const list = parsePlaces().list.filter((p) => !plannedOn(p, d) && inDayRegion(p, d));
  if (!list.length) return null;
  const canAdd = P.rPlan >= 0 && !state.edit;
  return h('section', { class: 'card nearby' },
    h('h2', null, ico('onigiri'), '附近的美食景點', h('small', { class: 'muted' }, `  ${shortRegion(d.region.v)}`)),
    h('ul', { class: 'nearby-list' }, list.map((p) => h('li', null,
      h('span', { class: 'pill ' + (p.sheet === '吃' ? 'food' : 'spot') }, p.cat || (p.sheet === '吃' ? '美食' : p.sheet)),
      h('div', { class: 'nearby-main' }, field(p.name), p.local?.v ? h('small', { class: 'muted' }, p.local.v) : null),
      mapBtn(p.addr?.v || p.local?.v || p.name.v, p.name.l),
      canAdd ? h('button', { class: 'btn add-day', onclick: () => {
        if (!ensureToken()) return;
        queueOps([{ op: 'append', sheet: '行程表', col: d.c + 1, startRow: P.rPlan + 2, v: p.name.v, l: p.name.l || undefined }], { now: true, reload: true });
        appendLocal('行程表', P.rPlan + 1, d.c, p.name.v, p.name.l);
        render(); toast(`已把「${p.name.v}」排進 ${md(d.date)}`);
      } }, '＋ 排入') : null))),
    h('button', { class: 'link', onclick: () => {
      Object.assign(state.placeFilter, { day: d.c, onlyPlanned: false });
      state.view = 'places';
      history.replaceState(null, '', '#places');
      render();
      window.scrollTo({ top: 0 });
    } }, `在美食景點頁看 ${md(d.date)} 的地圖 →`));
}

/* 新增表單打到一半的內容：資料、匯率、地點載入完會重畫整頁，表單是新的，要把還沒送出的字放回去。
   key 說明是哪個表單（例如哪一天、哪個行李分類），送出或關掉時 drafts.delete(key) */
const drafts = new Map();
function keepDraft(key, els) {
  const d = drafts.get(key);
  if (d) els.forEach((el, i) => { el.value = d[i]; });
  els.forEach((el) => el.addEventListener('input', () => drafts.set(key, els.map((x) => x.value))));
}

function addItemForm(key, onAdd, placeholder = '新增行程，例如：14:00 小樽運河') {
  const input = h('input', { class: 'in', placeholder });
  keepDraft(key, [input]);
  input.dataset.add = key;
  const submit = (again) => {
    const v = input.value.trim();
    if (!v) return;
    const m = v.match(/https?:\/\/\S+/);
    const l = m ? m[0] : '';
    const kept = drafts.get(key);
    drafts.delete(key); // onAdd 裡可能就重畫了，要先清
    if (onAdd(l && v !== l ? v.replace(l, '').trim() : v, l) === false) { if (kept) drafts.set(key, kept); return; } // 例如沒輸入密碼：保留文字
    input.value = '';
    render(); // 馬上看得到。不能用 safeRender：手機按「新增」時游標還在輸入框裡，會等到離開那一格才更新
    if (again) document.querySelector(`[data-add="${CSS.escape(key)}"]`)?.focus({ preventScroll: true }); // 按 Enter：接著打下一個
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) submit(true); });
  return h('div', { class: 'add-row' }, input, h('button', { class: 'primary', onclick: () => submit() }, '＋ 新增'));
}

/* ---------- 頁面：美食景點 ---------- */

/* 美食景點地圖：同一個 Leaflet 地圖跨重畫沿用，搜尋時只更新標記，不會一直閃 */
const PM = { el: null, map: null, layer: null, markers: new Map(), sig: '' };
const placeQuery = (p) => mapQ(p.name.l) || p.addr?.v || p.local?.v || `${p.name.v} ${p.region?.v || ''}`.trim();
const placeKey = (p) => `${p.sheet}:${p.r}`;

function placesMapCard(shown, P, sel) {
  if (!PM.el) PM.el = h('div', { class: 'day-map places-map' }, h('p', { class: 'muted map-msg' }, '地圖載入中…'));
  const missing = h('div', { class: 'map-missing muted' });
  state.afterRender.push(() => updatePlacesMap(shown, P, missing, sel));
  return h('section', { class: 'card', id: 'placesMapCard' },
    h('h2', null, ico('map'), '地圖', h('small', { class: 'muted' }, `  ${shown.length} 個地點・🍜 美食 📍 景點 🏠 住宿`)),
    PM.el, missing);
}

async function updatePlacesMap(shown, P, missing, sel) {
  // 選了日期：只放那天早上出發和晚上要住的地方
  const dayStays = sel ? P.stays.filter((s) => (sel.c - 1 >= s.s && sel.c - 1 <= s.e) || (sel.c >= s.s && sel.c <= s.e)) : P.stays;
  const stays = dayStays.map((s) => ({ kind: 'hotel', name: s.hotel?.v || s.name.v, sub: s.name.v, q: mapQ(s.name.l, s.hotel?.l) || s.addr?.v || s.name.v, link: s.hotel?.l || s.name.l }));
  const pts = shown.map((p) => ({
    kind: p.sheet === '吃' ? 'food' : 'spot', key: placeKey(p), name: p.name.v,
    sub: [p.cat, p.local?.v, p.addr?.v].filter(Boolean).join('・'), q: placeQuery(p), link: isMapLink(p.name.l) ? p.name.l : null,
  }));
  const all = [...stays, ...pts];
  try {
    await Promise.all([loadLeaflet(), geocodeAll(all.map((x) => x.q))]);
  } catch (e) {
    if (!PM.map) PM.el.replaceChildren(h('p', { class: 'muted map-msg' }, '地圖載入失敗：' + e.message));
    return;
  }
  if (!PM.el.isConnected) return;
  if (state.geoOutdated) { PM.el.replaceChildren(h('p', { class: 'muted map-msg' }, '要先更新 Apps Script 才能顯示地圖')); return; }
  const miss = pts.filter((x) => !geoCache[x.q]);
  missing.replaceChildren(...(miss.length ? [h('small', null, '📍 找不到位置：' + miss.map((x) => x.name).join('、') + say('（在試算表補上地址會比較準）', '（補上地址會比較準）'))] : []));
  if (!PM.map) {
    PM.el.replaceChildren();
    PM.map = L.map(PM.el, { scrollWheelZoom: false });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(PM.map);
    PM.layer = L.layerGroup().addTo(PM.map);
  } else {
    PM.map.invalidateSize(); // 重畫後地圖容器被搬回畫面，要重新量大小
  }
  const sig = all.map((x) => x.q).join('|');
  if (sig === PM.sig) return; // 地點沒變就不用重放標記
  PM.sig = sig;
  PM.layer.clearLayers();
  PM.markers.clear();
  const focus = [], every = [];
  all.forEach((x) => {
    const g = geoCache[x.q];
    if (!g) return;
    const ll = [g.lat, g.lng];
    const icon = dropIcon(PIN_COLORS[x.kind] || PIN_COLORS.item, { hotel: '🏠', food: '🍜', spot: '📸' }[x.kind] || '📍', 'emoji');
    const pop = h('div', { class: 'pop' }, h('b', null, x.name), x.sub ? h('div', { class: 'muted' }, x.sub) : null,
      h('div', { class: 'pop-links' },
        h('a', { href: x.link || mapUrl(x.q), target: '_blank', rel: 'noopener' }, 'Google 地圖'),
        h('a', { href: 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(navPt(x.q)), target: '_blank', rel: 'noopener' }, '導航')));
    const m = L.marker(ll, { icon, zIndexOffset: x.kind === 'hotel' ? -100 : 0 }).addTo(PM.layer).bindPopup(pop);
    if (x.key) { PM.markers.set(x.key, m); focus.push(ll); }
    every.push(ll);
  });
  const fit = focus.length ? focus : every;
  if (fit.length === 1) PM.map.setView(fit[0], 15);
  else if (fit.length) PM.map.fitBounds(fit, { padding: [30, 30], maxZoom: 15 });
  else PM.map.setView([43.06, 141.35], 10);
}

function showOnMap(p) {
  const m = PM.markers.get(placeKey(p));
  if (!m || !PM.map) return toast('地圖上找不到這個地點');
  document.getElementById('placesMapCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  PM.map.setView(m.getLatLng(), 16);
  m.openPopup();
}

function overviewMini(P) {
  const { days } = P;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const first = days[0].date, lastD = days.at(-1).date;
  const left = Math.round((first - today) / 864e5);
  const td = days.find((d) => sameDay(d.date, today));
  const range = `${md(first)}–${md(lastD)}`;
  let text = `📅 ${range}・${days.length} 天`, wx = null;
  if (left > 0) text = `📅 倒數 ${left} 天・${range}・${days.length} 天`; // 手機放不下時截掉後面，倒數最重要放前面
  else if (today > lastD) text = `✓ ${days.length} 天玩完了・${range}`;
  else if (td) {
    const w = weatherFor(td), theme = stripDone(td.theme?.v || '');
    text = [`📍 今天 Day ${days.indexOf(td) + 1}`, td.region?.v ? chipCity(td.region.v) : theme ? `${themeIcon(theme)} ${theme}` : ''].filter(Boolean).join('・');
    if (w) wx = h('span', { class: 'mini-wx' }, wIco(w.code), ` ${Math.round(w.min)}°/${Math.round(w.max)}°`);
  } else text = `📍 旅途第 ${Math.round((today - first) / 864e5) + 1} 天・${range}`;
  const card = (k) => () => jumpTo(document.querySelector(`.overview [data-card="${k}"]`));
  const has = (k) => () => document.querySelector(`.overview [data-card="${k}"]`);
  // 跳到哪些卡片要等畫好才知道有沒有（沒有航班、住宿就不列）；先全部列，畫完把沒有的藏起來
  state.afterRender.push(() => document.querySelectorAll('.mini-panel [data-to]').forEach((b) => { b.hidden = !has(b.dataset.to)(); }));
  const J = [td && ['📍 今天', () => { state.day = td.c; render(); jumpTo(document.querySelector('.day-chips')); }],
    ...[['✈️ 航班', 'flights'], ['🏠 住宿', 'stays'], ['🚃 交通', 'transport'], ['📅 每日行程', 'days'], ['🗺️ 大地圖', 'map']].map(([l, k]) => [l, card(k), false, k])].filter(Boolean);
  const bar = miniBar([text, wx], '跳到', J);
  bar.querySelectorAll('.mini-panel button').forEach((b, i) => { if (J[i][3]) b.dataset.to = J[i][3]; });
  return bar;
}

/* 手機的篩選卡片：不再整張黏在畫面上方（會佔掉三分之一），滑過去後縮成一小條。
 * 展開用 position: sticky，卡片在頁面上佔的位置不變，下面的清單不會跳 */
const FILTERS = {
  y: 0,
  sync() {
    const el = document.querySelector('.filters'), first = document.querySelector('.filter-mini-wrap')?.nextElementSibling, c = document.body.classList;
    let past = false;
    if (first) {
      // 篩選卡片看下一個東西的位置（展開時自己是黏著的，量不準）；其他分頁：第一張卡片滑過去了，或它很長、已經滑了一段
      const r = (el ? el.nextElementSibling : first).getBoundingClientRect();
      past = el ? r.top < 110 : r.bottom < 90 || r.top < -300;
    }
    c.toggle('filters-past', past);
    if (!past || (Math.abs(scrollY - this.y) > 60 && !el?.contains(document.activeElement))) c.remove('filters-open');
  },
  open() { this.y = scrollY; document.body.classList.toggle('filters-open'); },
};
/** 其他分頁的小條：寫出現在看的是什麼，按下去可以跳到別的日期、分類。jumps：[名稱, 要跳去的卡片或要做的事, 是不是現在這個] */
function miniBar(text, side, jumps) {
  return h('div', { class: 'filter-mini-wrap' },
    h('button', { class: 'card filter-mini jump', onclick: () => FILTERS.open() }, h('span', { class: 'fm-text' }, [text].flat()[0]), [text].flat()[1], h('small', { class: 'muted' }, side + ' ▾')),
    h('div', { class: 'card mini-panel' }, jumps.filter(Boolean).map(([label, to, on]) =>
      h('button', { class: 'tag' + (on ? ' active' : ''), onclick: () => { document.body.classList.remove('filters-open'); if (typeof to === 'function') to(); else jumpTo(to); } }, label))));
}
function jumpTo(el) { el?.classList.add('jump-to'); el?.scrollIntoView(); }
window.addEventListener('scroll', () => FILTERS.sync(), { passive: true });
document.addEventListener('click', (e) => { if (e.target.isConnected && !e.target.closest('.filter-mini-wrap, .filters')) document.body.classList.remove('filters-open'); });
/** 換了篩選條件：重畫；清單已經滑到中間的話回到最前面，從第一個結果看起 */
function refilter() {
  const back = document.body.classList.contains('filters-past');
  render();
  if (!back) return;
  document.body.classList.remove('filters-open');
  const gap = parseFloat(getComputedStyle(document.querySelector('.filter-mini-wrap')).top) || 0;
  window.scrollTo(0, document.querySelector('.filters').getBoundingClientRect().top + scrollY - gap);
  FILTERS.sync();
}

function renderPlaces() {
  const { list, groups } = parsePlaces();
  const F = state.placeFilter;
  const regions = [...new Set(list.map((p) => p.region?.v).filter(Boolean))];
  const cats = [...new Set(list.map((p) => p.cat).filter(Boolean))];
  const q = F.q.toLowerCase();
  const P = parsePlan();
  const { days, rPlan } = P;
  const sel = F.day === 'all' ? null : days.find((d) => d.c === F.day) || null;
  const shown = list.filter((p) =>
    (F.kind === 'all' || p.sheet === F.kind || p.cat === F.kind) &&
    (F.region === 'all' || p.region?.v === F.region) &&
    (!sel || plannedOn(p, sel) || (!F.onlyPlanned && inDayRegion(p, sel))) &&
    (!q || [p.name.v, p.local?.v, p.addr?.v, p.cat, p.region?.v].some((x) => (x || '').toLowerCase().includes(q))));
  // 已排入行程的排前面
  if (sel) shown.sort((a, b) => plannedOn(b, sel) - plannedOn(a, sel));

  const search = h('input', { class: 'search', type: 'search', placeholder: '搜尋名稱、地址…', value: F.q });
  search.addEventListener('input', () => { F.q = search.value; const pos = search.selectionStart; refilter(); const s = document.querySelector('.search'); s.focus({ preventScroll: true }); s.setSelectionRange(pos, pos); });
  const chip = (key, v, label) => h('button', { class: 'tag' + (F[key] === v ? ' active' : ''), onclick: () => { F[key] = v; refilter(); } }, label);

  // 長按拖曳：同一個分類裡上下換順序（整列搬，寫回試算表）；有搜尋或篩日期、地區時畫面順序不是試算表的順序，不能拖
  const canSort = !state.edit && !q && F.region === 'all' && !sel;
  const grpOf = (p) => p.sheet + '|' + p.cat;
  const placeSort = (p, el) => {
    const same = shown.filter((x) => grpOf(x) === grpOf(p));
    if (!canSort || same.length < 2) return el;
    el.dataset.grp = grpOf(p);
    holdSort(el, {
      ignore: 'button, input, select, .place-actions',
      getSibs: () => [...el.parentNode.children].filter((x) => x.dataset.grp === el.dataset.grp),
      onReorder: (from, to) => moveRows(p.sheet, same.map((x) => x.r), from, to),
    });
    return el;
  };
  const dayChip = (v, label, extra) => h('button', { class: 'tag' + (F.day === v ? ' active' : ''), onclick: () => { F.day = v; refilter(); } }, label, extra);
  const dayRow = h('div', { class: 'tags day-tags' }, dayChip('all', '📅 所有日期'),
    days.map((d) => dayChip(d.c, `${md(d.date)} ${WEEK[d.date.getDay()]}`, d.region?.v ? h('small', null, ' ' + shortRegion(d.region.v)) : null)));
  keepChips(dayRow, '.day-tags', F.day);
  const kindName = { all: '', 吃: '美食' }[F.kind] ?? F.kind;
  const picked = [F.q && `「${F.q}」`, sel && `${md(sel.date)} ${WEEK[sel.date.getDay()]}`, kindName, F.region === 'all' ? '' : F.region].filter(Boolean).join('・');
  return [
    // 手機往下滑過篩選卡片後，只留這一小條；按了才把整張篩選叫回來（FILTERS）
    h('div', { class: 'filter-mini-wrap' }, h('button', { class: 'card filter-mini', onclick: () => FILTERS.open() },
      h('span', { class: 'fm-text' }, '🔍 ' + (picked || '搜尋、篩選')), h('small', { class: 'muted' }, `${shown.length} 個 ▾`))),
    h('div', { class: 'filters card' },
      search,
      dayRow,
      sel ? h('label', { class: 'only-planned' }, h('input', { type: 'checkbox', checked: F.onlyPlanned, onchange: (e) => { F.onlyPlanned = e.target.checked; refilter(); } }),
        ` 只看已排入 ${md(sel.date)} 行程的`) : null,
      h('div', { class: 'tags' }, chip('kind', 'all', '全部'), chip('kind', '吃', [ico('onigiri'), '美食']), chip('kind', '景點', [ico('mountain'), '景點']), cats.map((c) => chip('kind', c, c))),
      regions.length > 1 ? h('div', { class: 'tags' }, chip('region', 'all', '所有地區'), regions.map((r) => chip('region', r, r))) : null),
    shown.length ? h('div', { class: 'place-grid' }, shown.map((p) => placeSort(p, savingCard(p.name, h('article', { class: 'card place' },
      h('div', { class: 'place-head' }, h('div', { class: 'place-tags' },
        cell(p.sheet, p.r, p.name.c)?.tmp ? savingTag() : null,
        h('span', { class: 'pill ' + (p.sheet === '吃' ? 'food' : 'spot') }, p.sheet === '吃' ? (p.cat || '美食') : (p.cat || '景點')),
        p.region?.v && !state.edit ? h('span', { class: 'pill' }, p.region.v) : null,
        days.filter((d) => plannedOn(p, d)).map((d) => h('span', { class: 'pill planned' }, `📌 ${md(d.date)}`))),
        state.edit ? h('button', { class: 'del', 'aria-label': '刪除這筆', title: '刪除這筆', onclick: async () => {
          if (!(await askOk(`從「${p.sheet}」刪除「${p.name.v}」？`, { ok: '刪除', danger: true }))) return;
          deleteRowNow(p.sheet, p.r, p.C.name, p.name.v);
        } }, '✕') : null),
      h('h3', null, field(p.name, { placeholder: '名稱' })),
      p.local ? h('div', { class: 'jp', translate: 'no' }, field(p.local, { placeholder: '當地語言名稱', noLink: true })) : null,
      state.edit && p.region ? h('div', null, field(p.region, { placeholder: '地區，例如：小樽市', noLink: true })) : null,
      p.addr ? h('div', { class: 'muted addr', translate: 'no' }, field(p.addr, { placeholder: '地址', noLink: true })) : null,
      (p.dist?.v || p.time?.v) && !state.edit ? h('div', { class: 'muted' }, [p.dist?.v, p.time?.v].filter(Boolean).join('・')) : null,
      h('div', { class: 'place-actions' },
        h('a', { class: 'btn', href: isMapLink(p.name.l) ? p.name.l : mapUrl(p.addr?.v || p.local?.v || p.name.v), target: '_blank', rel: 'noopener' }, '📍 地圖'),
        h('a', { class: 'btn', href: 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(p.addr?.v || p.local?.v || p.name.v), target: '_blank', rel: 'noopener' }, '🧭 導航'),
        h('button', { class: 'btn', onclick: () => showOnMap(p) }, '🗺️ 地圖上看'),
        driverBtn({ name: p.name.v, local: p.local?.v || '', addr: p.addr?.v || '', q: placeQuery(p) }, '🚕 給司機看'),
        rPlan >= 0 ? h('button', { class: 'btn add-day', onclick: () => { state.addPlace = placeKey(p); render(); } }, '＋ 加入行程') : null)))))) : emptyHint('找不到符合的美食或景點 😭'),
    state.edit ? addPlaceForm(groups) : null,
    placesMapCard(shown, P, sel), // 地圖排最後
    state.addPlace ? addToPlanSheet(list.find((p) => placeKey(p) === state.addPlace), P, sel) : null,
  ];
}

/** 這個地點是否已排入某天的行程（行程文字去掉 ✅ 和開頭時間後，跟名稱或當地名稱相同） */
function plannedOn(p, d) {
  const names = [p.name.v, p.local?.v].filter(Boolean);
  return d.items.some((it) => {
    const t = stripDone(it.v).trim();
    const t2 = t.replace(/^\d{1,2}[:：]\d{2}\s*[-~～]?\s*(\d{1,2}[:：]\d{2})?\s*/, '').trim();
    return names.includes(t) || names.includes(t2);
  });
}
/** 地點的地區（例如「小樽市」）是否出現在那天的區域文字裡（例如「北海道 札幌市 -> 小樽市」） */
function inDayRegion(p, d) {
  const r = (p.region?.v || '').trim();
  return !!r && (d.region?.v || '').includes(r);
}
const shortRegion = (v) => v.replace(/\s*->\s*/g, '→');

/** 「＋ 加入行程」：從下方彈出日期清單，點一天就把這個地點加進那天的行程 */
function addToPlanSheet(p, P, sel) {
  const close = () => { state.addPlace = null; document.body.classList.remove('sheet-open'); render(); };
  if (!p) { state.addPlace = null; return null; }
  document.body.classList.add('sheet-open');
  const days = sel ? [sel, ...P.days.filter((d) => d !== sel)] : P.days;
  return h('div', { class: 'sheet-backdrop', onclick: (e) => { if (e.target === e.currentTarget) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '加入行程' },
      h('div', { class: 'sheet-head' }, h('h2', null, `把「${p.name.v}」加入行程`), h('button', { class: 'icon-close', onclick: close, 'aria-label': '關閉' }, '✕')),
      h('ul', { class: 'day-pick' }, days.map((d) => {
        const done = plannedOn(p, d);
        const near = inDayRegion(p, d);
        return h('li', null, h('button', { class: 'day-pick-btn' + (done ? ' done' : '') + (near ? ' near' : ''), disabled: done, onclick: () => {
          if (!ensureToken()) return;
          queueOps([{ op: 'append', sheet: '行程表', col: d.c + 1, startRow: P.rPlan + 2, v: p.name.v, l: p.name.l || undefined }], { now: true, reload: true });
          appendLocal('行程表', P.rPlan + 1, d.c, p.name.v, p.name.l);
          toast(`已把「${p.name.v}」排進 ${md(d.date)}`);
          close();
        } },
          h('b', null, `${md(d.date)}（${WEEK[d.date.getDay()]}）`),
          h('span', { class: 'muted' }, [d.region?.v ? shortRegion(d.region.v) : '', d.theme?.v ? themeIcon(stripDone(d.theme.v)) + ' ' + d.theme.v : ''].filter(Boolean).join('・')),
          done ? h('span', { class: 'pill planned' }, '✓ 已排入') : near ? h('span', { class: 'pill' }, '📍 同區域') : null));
      }))));
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.addPlace) { state.addPlace = null; document.body.classList.remove('sheet-open'); render(); } });

function addPlaceForm(groups) {
  // 分頁名稱還是「吃」，畫面上顯示「美食」
  const kind = h('select', { 'aria-label': '美食或景點' }, [['吃', '美食'], ['景點', '景點']].map(([v, t]) => h('option', { value: v }, t)));
  const cat = h('select', { 'aria-label': '分類' });
  let newCat = ''; // 使用者剛新增、還沒存進試算表的分類
  const fillCats = () => {
    const g = groups[kind.value] || [];
    cat.replaceChildren(...g.map((x, i) => h('option', { value: i }, x.name)),
      ...(newCat ? [h('option', { value: 'new' }, newCat)] : []),
      h('option', { value: '' }, g.length ? '（不分類，放最後）' : '（不分類）'),
      h('option', { value: 'add' }, '＋ 新增分類…'));
    if (newCat) cat.value = 'new';
  };
  const keepCat = () => drafts.set('place:cat', { kind: kind.value, newCat, cat: cat.value === '' ? null : cat.selectedOptions[0]?.textContent });
  const kept = drafts.get('place:cat');
  if (kept) { kind.value = kept.kind; newCat = kept.newCat; }
  fillCats();
  if (kept && !(newCat && kept.cat === newCat)) { // 用名稱找：別人可能剛加了分類，編號會變
    const i = (groups[kind.value] || []).findIndex((x) => x.name === kept.cat);
    cat.value = i >= 0 ? String(i) : '';
  }
  kind.addEventListener('change', () => { newCat = ''; fillCats(); lastCat = cat.value; keepCat(); });
  let lastCat = cat.value;
  cat.addEventListener('change', async () => {
    if (cat.value !== 'add') { lastCat = cat.value; keepCat(); return; }
    cat.value = lastCat;
    const g = groups[kind.value] || [];
    const name = ((await askText(`新增${kind.value === '吃' ? '美食' : '景點'}分類`, { placeholder: kind.value === '吃' ? '例如：拉麵、甜點、居酒屋' : '例如：必去、雨天備案' })) || '').trim();
    if (!name) return;
    const i = g.findIndex((x) => x.name === name);
    if (i >= 0) cat.value = String(i); else { newCat = name; fillCats(); }
    lastCat = cat.value; keepCat();
    if (!cat.isConnected) render(); // 輸入名稱時剛好重畫過：換成新的表單
  });
  const name = h('input', { class: 'in', placeholder: '名稱' });
  const link = h('input', { class: 'in', placeholder: 'Google 地圖連結（選填）', inputmode: 'url' });
  const local = h('input', { class: 'in', placeholder: '當地語言名稱（選填）' });
  const region = h('input', { class: 'in', placeholder: '地區，例如：札幌市（選填）' });
  const addr = h('input', { class: 'in', placeholder: '地址（選填）' });
  keepDraft('place', [name, link, local, region, addr]);
  const submit = () => {
    if (!name.value.trim()) return toast('請填名稱');
    if (!ensureToken(submit)) return;
    const S = kind.value, g = groups[S] || [], C = g.C || { name: 1, region: 0, local: 2, addr: 3 };
    const grp = cat.value === '' || cat.value === 'new' ? null : g[+cat.value];
    const cols = {};
    const put = (c, v, l) => { if (c >= 0 && v.trim()) cols[c + 1] = { v: v.trim(), ...(l ? { l } : {}) }; };
    put(C.name, name.value, link.value.trim());
    put(C.region, region.value); put(C.local, local.value); put(C.addr, addr.value);
    if (cat.value === 'new' && newCat) {
      // 新分類：在最後面加一列分類標題（只有 A 欄有字），下一列放這個地點
      const last = sheet(S).rows.length;
      insertNow([
        { op: 'insert', sheet: S, startRow: last + 2, cols: { 1: { v: newCat } } },
        { op: 'insert', sheet: S, startRow: last + 3, cols },
      ]);
      newCat = '';
    } else {
      // A 欄有字、名稱空白的是分類標題，不能當成空位
      insertNow([{ op: 'insert', sheet: S, startRow: grp ? grp.r + 2 : 2, endRow: grp?.end != null ? grp.end + 1 : undefined, cols, checkCols: [C.name + 1, 1] }]);
    }
    const added = name.value.trim();
    [name, link, local, region, addr].forEach((x) => (x.value = ''));
    drafts.delete('place'); drafts.delete('place:cat');
    document.activeElement?.blur?.(); // 游標還在輸入框的話，存好後畫面不會更新
    toast(`已新增「${added}」`);
    if (state.addOpen) openAdd(null); else render();
  };
  return h('section', { class: 'card add-form' }, h('h2', null, '＋ 新增美食 / 景點'),
    h('div', { class: 'form-grid' }, kind, cat, name, link, local, region, addr), linkTip(), h('button', { class: 'primary', onclick: submit }, say('新增到試算表', '新增')));
}

/* ---------- 頁面：記帳 ---------- */

/* 試算表沒有記每一筆是什麼時候輸入的：每次拿到資料就比對，新出現的那筆記下這支手機第一次看到的時間。
 * 誰記的都算（直接在試算表加的也算）；第一次打開網頁時全部當成舊的 */
const SEEN_KEY = NS + 'expense-seen';
/** 每一筆的代號：項目|日期|同名同日期的第幾筆（不含金額：改金額不算新的一筆；同一天記第二碗拉麵算新的） */
function expSigs(items) {
  const n = {};
  return items.map((it) => { const k = `${it.item.v}|${it.date.v}`; n[k] = (n[k] || 0) + 1; return k + '|' + n[k]; });
}
function expSeen(sigs) {
  let m = null;
  try { m = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null'); } catch {}
  if (!m || typeof m !== 'object' || Array.isArray(m)) m = null; // 壞掉的資料（不是物件、是陣列）當成第一次打開
  const first = !m, now = Date.now(), out = {};
  for (const k of sigs) out[k] = first ? 0 : m[k] ?? now;
  if (first || sigs.some((k) => !(k in m)) || Object.keys(m).length !== Object.keys(out).length) {
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(out)); } catch {}
  }
  return out;
}
function renderMoney() {
  const M = parseMoney();
  if (!M.people.length) return [emptyHint('記帳分頁第一列找不到成員名字。')];
  const { names } = M;
  const bal = M.paid.map((p, i) => p - M.owed[i]);
  const plan = settle(names, bal);
  const me = names.indexOf(getMe());
  const myLine = me >= 0 ? h('div', { class: 'my-balance ' + (bal[me] >= 0 ? 'pos' : 'neg') },
    `${names[me]}：已付 ${money(M.paid[me])}・應付 ${money(M.owed[me])}・`,
    h('b', null, Math.abs(bal[me]) < (centsOf(homeCur().code) ? 0.01 : 1) ? '剛好打平' : bal[me] > 0 ? `要收 ${money(bal[me])}` : `要付 ${money(-bal[me])}`)) : null;
  const summary = h('section', { class: 'card money-summary' },
    h('div', { class: 'summary-top' }, meSelect(names),
      canMembers() && state.edit ? h('button', { class: 'btn', onclick: editMembers }, '👥 改成員') : null,
      h('button', { class: 'btn', onclick: () => shareSettlement(M, bal, plan) }, '📤 分享結算')),
    myLine,
    h('div', { class: 'stat-row' },
      h('div', { class: 'stat' }, h('small', null, '總花費'), h('b', null, money(M.total))),
      h('div', { class: 'stat' }, h('small', null, `平均每人（${names.length} 人）`), h('b', null, money(M.total / names.length)))),
    h('div', { class: 'table-scroll' }, h('table', { class: 'people' },
      h('thead', null, h('tr', null, h('th', null, ''), h('th', null, '已付'), h('th', null, '應付'), h('th', null, '差額'))),
      h('tbody', null, M.people.map((p, i) => h('tr', { class: i === me ? 'me' : null }, h('td', null, p.name), h('td', null, fmtMoney(M.paid[i])), h('td', null, fmtMoney(M.owed[i])),
        h('td', { class: bal[i] >= 0 ? 'pos' : 'neg' }, (bal[i] >= 0 ? '+' : '') + fmtMoney(bal[i]))))))),
    plan.length ? h('div', { class: 'settle' }, h('div', { class: 'settle-head' }, h('b', null, '結算建議'), h('small', { class: 'muted' }, `轉 ${plan.length} 筆就結清`)),
      plan.map((x) => {
        const mine = me < 0 ? null : x.from === names[me] ? 'me pay' : x.to === names[me] ? 'me get' : null; // 選了「我是…」：我要付的、會收到的標出來
        return h('div', { class: 'settle-row' + (mine ? ' ' + mine : '') },
          h('span', { class: 'pair' }, h('span', { class: 'who' }, x.from), h('span', { class: 'to', role: 'img', 'aria-label': '付給' }, '→'), h('span', { class: 'who' }, x.to)),
          h('span', { class: 'amt' }, money(x.amount)));
      })) : null);

  // 細項：預設依消費日期排列（沒填日期的放最前面，通常是行前就付的機票住宿）
  const mode = state.moneyView || 'date';
  const toggle = h('div', { class: 'seg' },
    h('button', { class: mode === 'date' ? 'active' : '', onclick: () => { state.moneyView = 'date'; render(); } }, '📅 依日期'),
    h('button', { class: mode === 'cat' ? 'active' : '', onclick: () => { state.moneyView = 'cat'; render(); } }, '🏷️ 依分類'));
  let groups;
  if (mode === 'date') {
    const keyOf = (it) => (it.d ? it.d.getTime() : -Infinity);
    const keys = [...new Set(M.items.map(keyOf))].sort((a, b) => a - b);
    groups = keys.map((k) => ({
      title: k === -Infinity ? '行前 / 未填日期' : `${md(new Date(k))}（${WEEK[new Date(k).getDay()]}）`,
      items: M.items.filter((it) => keyOf(it) === k),
    }));
  } else {
    const secs = M.sections.length ? M.sections : [{ name: '' }];
    groups = secs.map((s) => ({ title: s.name || '支出', sec: s.r !== undefined ? s : null, items: M.items.filter((it) => it.secR === (s.r ?? -1)).sort((a, b) => (a.d || 0) - (b.d || 0)) }));
  }
  const addSecBtn = mode === 'cat' ? h('button', { class: 'add-sec', onclick: () => addSectionPrompt(M.sections) }, '＋ 新增分類') : null;
  const lists = groups.map((g) => h('section', { class: 'card' },
    h('h2', { class: 'group-title' }, state.edit && g.sec ? sectionNameInput(g.sec, M) : g.title,
      h('small', { class: 'muted' }, `  ${money(g.items.reduce((s, it) => s + it.total, 0))}`)),
    g.items.length ? h('ul', { class: 'expenses' }, g.items.map((it) => expenseRow(it, M, mode))) : h('p', { class: 'muted' }, '還沒有支出')));
  if (addSecBtn) lists.push(addSecBtn);

  const bySec = M.sections.length ? M.sections : [{ name: '', r: M.start - 1, end: null }];
  const fab = h('button', { class: 'fab', onclick: () => openExpense(true), 'aria-label': '新增記帳' }, '＋ 記一筆');
  const hint = state.edit && mode === 'date' ? h('p', { class: 'muted edit-hint' }, '💡 切到「🏷️ 依分類」可以改分類名稱') : null;
  const top = sortCards('money', [sortCard('money', 'today', todayCard()), sortCard('money', 'summary', summary), sortCard('money', 'fx', converterCard())]);
  // 小條：大家最新輸入的那一筆（這支手機第一次看到它的時間最晚）；分不出來時用日期最晚的，同一天取試算表裡最下面的
  const sigs = expSigs(M.items), seen = expSeen(sigs);
  const newest = M.items.reduce((a, it, i) => ((seen[sigs[i]] || 0) > (a ? seen[sigs[a.i]] || 0 : 0) ? { it, i } : a), null)?.it;
  const last = newest || M.items.reduce((a, it) => (!a || (it.d || 0) - (a.d || 0) > 0 || ((it.d || 0) - (a.d || 0) === 0 && it.r > a.r) ? it : a), null);
  const mini = miniBar(last ? `💰 最新：${last.item.v}・${money(last.total)}${last.d ? '・' + md(last.d) : ''}` : `💰 總花費 ${money(M.total)}`, '跳到',
    [['結算', summary], ...groups.map((g, i) => [g.title, lists[i]])]);
  return [mini, ...top, h('div', { class: 'list-head' }, h('b', null, ico('coin'), '支出明細'), toggle), hint, ...lists, fab,
    state.expenseOpen ? expenseSheet(addExpenseForm(M, bySec)) : null];
}

/** 欄位標題（日期 / 分攤）還沒有時，第一次寫入前先補上 */
function headerOpsOnce(M) {
  if (!M.needHeaders.length || state.moneyHeadersSent) return [];
  state.moneyHeadersSent = true;
  return M.needHeaders;
}

function expenseRow(it, M, mode) {
  const { names } = M, saving = rowSaving('記帳', it.r);
  const payers = it.paid.map((p, i) => ({ p, name: names[i] })).filter((x) => x.p.v);
  const shared = it.parts.length < names.length ? '👥 ' + it.parts.map((i) => names[i]).join('、') + ' 分攤' : '';
  if (!state.edit || saving) {
    const li = h('li', null,
      h('div', { class: 'exp-main' },
        h('div', null, field(it.item)),
        h('div', { class: 'exp-meta' },
          saving ? savingTag() : null,
          mode === 'date' && it.sec ? h('span', { class: 'pill' }, it.sec) : null,
          mode === 'cat' && it.d ? h('span', { class: 'pill' }, md(it.d)) : null,
          shared ? h('span', { class: 'pill split' }, shared) : null),
        it.note.v ? h('small', { class: 'muted' }, field(it.note, { display: (v) => (v.length > 40 ? v.slice(0, 40) + '…' : v) })) : null),
      h('div', { class: 'exp-amt' }, payers.map((x) => h('div', null, h('small', { class: 'muted' }, x.name + ' '), fmtMoney(num(x.p.v))))));
    return saving ? markSaving(li) : li;
  }
  // 編輯模式：日期、分攤對象、每人付的金額都可以改
  const dateIn = h('input', { type: 'date', class: 'in date-in', 'aria-label': '消費日期' });
  dateIn.value = it.d ? it.date.v.slice(0, 10) : '';
  dateIn.addEventListener('change', () => {
    const hdr = headerOpsOnce(M);
    if (hdr.length) queueOps(hdr);
    saveCell(it.date, dateIn.value);
  });
  return h('li', { class: 'exp-edit' },
    h('div', { class: 'exp-main' },
      h('div', { class: 'exp-top' }, field(it.item, { placeholder: '項目' }),
        h('button', { class: 'del', title: '刪除這筆', 'aria-label': '刪除這筆', onclick: async () => {
          if (!(await askOk(`刪除「${it.item.v}」？`, { ok: '刪除', danger: true }))) return;
          deleteRowNow('記帳', it.r, 1, it.item.v);
        } }, '✕')),
      h('div', { class: 'exp-meta' }, dateIn, sectionSelect(it, M)),
      splitPicker(names, it.parts, (parts) => {
        const hdr = headerOpsOnce(M);
        if (hdr.length) queueOps(hdr);
        saveCell(it.split, splitText(parts, names), '');
        render();
      }),
      h('small', { class: 'muted' }, field(it.note, { placeholder: '備註 / 連結' }))),
    h('div', { class: 'exp-paid' }, it.paid.map((p, i) => h('label', null, h('small', null, names[i] + ' 付'), field(p, { numeric: true, noLink: true, placeholder: '0' })))));
}

/** 分攤對象：點名字切換，至少要留一個人 */
function splitPicker(names, parts, onChange) {
  const sel = new Set(parts);
  const wrap = h('div', { class: 'split-picker' }, h('small', { class: 'muted' }, '分攤：'));
  const draw = () => wrap.replaceChildren(...[h('small', { class: 'muted' }, '分攤：'),
    ...names.map((n, i) => h('button', { type: 'button', class: 'tag' + (sel.has(i) ? ' active' : ''), onclick: () => {
      if (sel.has(i)) { if (sel.size === 1) return toast('至少要有一個人分攤'); sel.delete(i); } else sel.add(i);
      draw(); onChange([...sel].sort((a, b) => a - b));
    } }, n)),
    sel.size < names.length ? h('button', { type: 'button', class: 'link', onclick: () => { names.forEach((_, i) => sel.add(i)); draw(); onChange([...sel]); } }, '全部') : null].filter(Boolean));
  draw();
  return wrap;
}

const todayIso = (d = new Date()) => { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function addExpenseForm(M, secs) {
  const { names } = M;
  // 草稿：表單開著時畫面重畫（例如新增分類後重新載入），已經填的內容不會不見
  const D = (state.expenseDraft ||= {});
  // 草稿裡的付款人、分攤是成員的編號：表單開著時有人被移除，編號就對不上，重選；加了人不影響
  if (D.mv !== undefined && D.mv !== M.mv) {
    const log = sheet('記帳').mlog || [];
    if (M.mv - D.mv > log.length || log.slice(log.length - (M.mv - D.mv)).some((e) => e.act === 'remove')) {
      if (D.payer !== undefined || D.parts) toast('成員剛改過，請再確認一次誰付的、分給誰', 4000);
      delete D.payer; delete D.parts;
    }
  }
  D.mv = M.mv;
  const sec = h('select', null, secs.map((s, i) => h('option', { value: i }, s.name || '支出')), h('option', { value: 'new' }, '＋ 新增分類…'));
  let si = secs.findIndex((s) => s.name === D.sec);
  if (si < 0 && D.sec) si = secs.findIndex((s) => sameSec(s.name, D.sec)); // 一鍵記帳：新舊分類名稱（交通／行、住宿／住）都可以
  if (si >= 0) D.sec = secs[si].name;
  sec.value = String(si >= 0 ? si : 0);
  sec.addEventListener('change', () => {
    if (sec.value !== 'new') { D.sec = secs[+sec.value]?.name; return; }
    // 先跳回原本的分類，輸入完新分類再換過去
    const back0 = secs.findIndex((s) => s.name === D.sec);
    sec.value = String(back0 >= 0 ? back0 : 0);
    addSectionPrompt(secs).then((name) => {
      if (!name) return;
      D.sec = name;
      const back = secs.findIndex((s) => s.name === D.sec);
      if (back >= 0) sec.value = String(back);
    });
  });
  const date = h('input', { type: 'date', class: 'in', 'aria-label': '消費日期' });
  date.value = D.date ?? todayIso();
  const item = h('input', { class: 'in', placeholder: '項目，例如：拉麵' });
  // 一鍵記帳帶過來的連結（交通、住宿的超連結）：存在項目那格，表單上可以拿掉
  const linkNote = () => (D.link ? h('div', { class: 'draft-link muted' }, D.linkTo === 'note' ? '🔗 備註會附上連結：' : '🔗 項目會附上連結：',
    h('a', { href: D.link, target: '_blank', rel: 'noopener' }, (() => { try { return new URL(D.link).hostname.replace(/^www\./, ''); } catch { return D.link; } })()),
    h('button', { type: 'button', class: 'link', 'aria-label': '不要附上連結', onclick: () => { D.link = ''; linkBox.replaceChildren(); } }, '✕')) : null);
  const linkBox = h('div', null, linkNote());
  item.value = D.item || '';
  const payer = h('select', null, M.people.map((p, i) => h('option', { value: i }, `${p.name} 付`)));
  const meIdx = names.indexOf(getMe());
  payer.value = D.payer || String(meIdx >= 0 ? meIdx : 0);
  const L = localCur();
  const H = homeCur();
  const cur = h('select', { class: 'cur' }, L ? h('option', { value: 'LOCAL' }, `${L.sym} ${L.name}`) : null, h('option', { value: 'HOME' }, `${H.sym} ${H.name}`));
  cur.value = !L || D.cur === 'HOME' || (!D.cur && (fx.cur === 'TWD' || fx.cur === 'HOME')) ? 'HOME' : 'LOCAL'; // 舊版存的 'TWD' 就是記帳貨幣；草稿的 cur 優先（交通費一鍵記帳是記帳貨幣）
  const isLocal = () => cur.value === 'LOCAL';
  const amt = h('input', { class: 'in', inputmode: 'decimal' });
  amt.value = D.amt || '';
  const preview = h('div', { class: 'fx-preview' });
  const note = h('input', { class: 'in', placeholder: '備註（選填）' });
  note.value = D.note || '';
  [[date, 'date'], [item, 'item'], [payer, 'payer'], [amt, 'amt'], [note, 'note'], [cur, 'cur']].forEach(([el, k]) =>
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => (D[k] = el.value)));
  let parts = D.parts || names.map((_, i) => i);
  // 換成記帳貨幣的金額（台幣、日圓到元；澳幣、美元到分）
  const dec = centsOf(H.code);
  const twd = () => Math.round((isLocal() ? num(amt.value) * fx.rate : num(amt.value)) * 10 ** dec) / 10 ** dec;
  const upd = () => {
    amt.placeholder = isLocal() ? `金額 ${L.sym}` : `金額 ${H.sym}`;
    const each = parts.length ? twd() / parts.length : 0;
    preview.replaceChildren(
      numText(amt.value) === null ? h('span', null, '⚠️ 金額' + NUM_HINT) : num(amt.value) ? h('b', null, (isLocal() ? `≈ ${money(twd())}・` : '') + `${parts.length} 人分，每人 ${money(each)}`) : '',
      isLocal() ? rateLine() : '');
  };
  amt.addEventListener('input', upd);
  cur.addEventListener('change', () => { fx.cur = cur.value; saveFx(); upd(); });
  const picker = splitPicker(names, parts, (p) => { parts = p; D.parts = p; upd(); });
  upd();
  const submit = () => {
    if (numText(amt.value) === null) { amt.focus(); return toast('金額' + NUM_HINT, 4000); }
    if (!item.value.trim() || !num(amt.value)) return toast('請填項目和金額');
    if (isLocal() && !fx.rate) return toast('還沒有匯率，請按「改匯率」手動輸入');
    if (!ensureToken()) return;
    const s = secs[+sec.value];
    const link = /^https?:\/\//i.test(D.link || '') ? D.link : '';
    const cols = { 2: { v: item.value.trim() } };
    if (date.value) cols[1] = { v: date.value };
    cols[M.people[+payer.value].c + 1] = { v: String(twd()) };
    const memo = [isLocal() ? `${L.sym}${fmtMoney(num(amt.value), L.code)}（匯率 ${fmtRate(fx.rate)}）` : '', note.value.trim()].filter(Boolean).join('・');
    if (memo) cols[M.noteCol + 1] = { v: memo };
    // 住宿連結掛在備註（備註被清空就掛在項目），交通連結掛在項目
    if (link) Object.assign(D.linkTo === 'note' && memo ? cols[M.noteCol + 1] : cols[2], { l: link });
    const st = splitText(parts, names);
    if (st) cols[M.splitCol + 1] = { v: st };
    const total = money(twd());
    insertNow([...headerOpsOnce(M), { op: 'insert', sheet: '記帳', startRow: s.r + 2, endRow: s.end != null ? s.end + 1 : undefined, cols, checkCols: [2], section: s.name, ...(M.mv !== undefined ? { mv: M.mv } : {}) }]);
    toast(`已記一筆 ${total}`);
    state.expenseOpen = false; document.body.classList.remove('sheet-open');
    state.expenseDraft = { sec: D.sec, payer: D.payer, date: D.date, mv: D.mv }; // 下一筆沿用分類、付款人、日期
    render();
  };
  if (!item.value) state.afterRender.push(() => item.focus());
  return h('section', { class: 'add-form' },
    h('div', { class: 'sheet-head' }, h('h2', null, '＋ 記一筆'), h('button', { class: 'icon-close', onclick: () => openExpense(false), 'aria-label': '關閉' }, '✕')),
    h('div', { class: 'form-grid' }, date, sec, item, payer, h('div', { class: 'amt-row' }, cur, amt), note),
    linkBox,
    picker, preview,
    h('button', { class: 'primary wide', onclick: submit }, say('新增到試算表', '新增')));
}

/** 編輯模式：改某一筆支出的分類（Apps Script 會把整列搬到那個分類底下） */
function sectionSelect(it, M) {
  if (!M.sections.length) return null;
  const sel = h('select', { class: 'mini', 'aria-label': '分類' }, M.sections.map((s, i) => h('option', { value: i }, '🏷️ ' + s.name)));
  const cur = M.sections.findIndex((s) => s.r === it.secR);
  sel.value = String(cur);
  sel.addEventListener('change', () => {
    const s = M.sections[+sel.value];
    if (!s || s.r === it.secR) return;
    queueOps([{ op: 'moveRow', sheet: '記帳', row: it.r + 1, col: 2, old: it.item.v,
      startRow: s.r + 2, endRow: s.end != null ? s.end + 1 : undefined, checkCols: [2], section: s.name }], { now: true, reload: true });
    toast(`「${it.item.v}」移到「${s.name}」中…`);
  });
  return sel;
}

/** 編輯模式：改分類名稱（就是試算表 A 欄那格標題，小計公式照位置算，不受影響） */
function sectionNameInput(sec, M) {
  const rf = ref('記帳', sec.r, 0);
  const input = h('input', { class: 'in sec-name', 'aria-label': '分類名稱' });
  input.value = rf.v;
  input.addEventListener('change', () => {
    const v = input.value.trim();
    if (!v) { toast('分類名稱不能是空的'); input.value = rf.v; return; }
    if (parseDate(v)) { toast('分類名稱不能是日期'); input.value = rf.v; return; }
    if (v !== rf.v && M.sections.some((s) => s !== sec && s.name === v)) { toast(`已經有「${v}」這個分類`); input.value = rf.v; return; }
    if (!ensureToken()) { input.value = rf.v; return; }
    saveCell(rf, v);
    if (state.expenseDraft?.sec === sec.name) state.expenseDraft.sec = v;
    safeRender();
  });
  return input;
}

/** 新增記帳分類：寫進試算表最後面，Apps Script 會一併更新各分類的小計公式 */
async function addSectionPrompt(sections) {
  if (!ensureToken()) return null;
  const name = ((await askText('新增記帳分類', { placeholder: '例如：門票、伴手禮、保險' })) || '').trim();
  if (!name) return null;
  if (sections.some((s) => s.name === name)) { toast(`已經有「${name}」這個分類`); return name; }
  queueOps([{ op: 'addSection', sheet: '記帳', name }], { now: true, reload: true });
  toast(`新增分類「${name}」中…`);
  return name;
}

/* ---------- 不在編輯模式也能新增：行程、美食景點、備註、日常用語（像記帳的「＋ 記一筆」） ---------- */

function openAdd(kind) {
  ['place', 'place:cat', 'add-plan', 'add-note'].forEach((k) => drafts.delete(k)); // 每次打開都是空的
  if (kind === 'phrase' || state.addOpen === 'phrase') phraseForm = null;
  state.addOpen = kind;
  document.body.classList.toggle('sheet-open', !!kind);
  render();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.addOpen) openAdd(null); });

function addFab() {
  if (state.edit || state.driver) return null;
  if (state.view === 'plan' && parsePlan().rPlan >= 0 && parsePlan().days.length)
    return h('button', { class: 'fab', onclick: () => openAdd('plan'), 'aria-label': '新增行程' }, '＋ 新增行程');
  if (state.view === 'places') return h('button', { class: 'fab', onclick: () => openAdd('place'), 'aria-label': '新增美食景點' }, '＋ 新增美食景點');
  return null;
}

const ADD_TITLE = { plan: '＋ 新增行程', place: '＋ 新增美食 / 景點', note: '＋ 新增備註', phrase: '＋ 新增日常用語' };
function addSheet() {
  if (!state.addOpen) return null;
  const close = () => openAdd(null);
  let body;
  if (state.addOpen === 'plan') body = addPlanItemForm(close);
  else if (state.addOpen === 'place') {
    body = addPlaceForm(parsePlaces().groups);
    body.classList.remove('card');
    body.querySelector('h2')?.remove(); // 標題已經在上面
  } else if (state.addOpen === 'note') body = addNoteForm(close);
  else if (state.addOpen === 'phrase') body = addPhraseForm();
  if (!body) return null;
  return h('div', { class: 'sheet-backdrop', onclick: (e) => { if (e.target === e.currentTarget) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'sheet-head' }, h('h2', null, ADD_TITLE[state.addOpen]),
        h('button', { class: 'icon-close', onclick: close, 'aria-label': '關閉' }, '✕')),
      body));
}

/** 備註加一則（「＋ 新增」和編輯模式下面的新增都用這個）：馬上看得到，沒網路時也是 */
function saveNote(v, l) {
  queueOps([{ op: 'append', sheet: '備註', col: 1, startRow: 1, v: v || l, ...(l ? { l } : {}) }], { now: true, reload: true });
  appendLocal('備註', 0, 0, v || l, l);
}

/** 新增備註：內容、連結（選填）；只貼網址也可以 */
function addNoteForm(close) {
  const text = h('textarea', { class: 'in', rows: 3, placeholder: '例如：門票在櫃台換，要帶護照' });
  const link = h('input', { class: 'in', placeholder: 'https://…', inputmode: 'url' });
  keepDraft('add-note', [text, link]);
  const submit = () => {
    let v = text.value.trim(), l = link.value.trim();
    const m = v.match(/https?:\/\/\S+/);
    if (m && !l) { l = m[0]; v = v.replace(l, '').trim(); }
    if (!v && !l) { toast('請填備註內容'); return text.focus(); }
    if (l && !/^https?:\/\//i.test(l)) { toast('連結要是 https:// 開頭的網址'); return link.focus(); }
    if (!ensureToken(submit)) return;
    saveNote(v, l);
    toast('已加到備註');
    close();
  };
  return h('div', { class: 'add-form plan-add' },
    h('label', { class: 'cf-field' }, h('span', null, '內容'), text),
    h('label', { class: 'cf-field' }, h('span', null, '連結', h('small', null, '選填')), link),
    h('button', { class: 'primary wide', onclick: submit }, '＋ 新增'));
}

/** 新增行程：選哪一天、做什麼、Google 地圖連結（選填） */
function addPlanItemForm(close) {
  const P = parsePlan();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const cur = typeof state.day === 'number' ? state.day : (P.days.find((d) => sameDay(d.date, today)) || P.days[0]).c;
  const day = h('select', { class: 'in', 'aria-label': '哪一天' }, P.days.map((d, i) =>
    h('option', { value: d.c }, `${md(d.date)}（${WEEK[d.date.getDay()]}）D${i + 1}${d.theme?.v ? '・' + d.theme.v : ''}`)));
  day.value = String(cur);
  const text = h('input', { class: 'in', placeholder: '例如：14:00 金閣寺' });
  const link = h('input', { class: 'in', placeholder: 'Google 地圖連結（選填，地圖會比較準）', inputmode: 'url' });
  keepDraft('add-plan', [day, text, link]);
  if (!day.value) day.value = String(cur); // 打到一半那天被拿掉了
  const submit = () => {
    let v = text.value.trim(), l = link.value.trim();
    const m = v.match(/https?:\/\/\S+/);
    if (m && !l) { l = m[0]; v = v.replace(l, '').trim(); }
    if (!v) return toast('請填行程內容');
    if (!ensureToken(submit)) return;
    const c = +day.value;
    queueOps([{ op: 'append', sheet: '行程表', col: c + 1, startRow: P.rPlan + 2, v, ...(l ? { l } : {}) }], { now: true, reload: true });
    appendLocal('行程表', P.rPlan + 1, c, v, l);
    toast(`已加到 ${md(P.days.find((d) => d.c === c).date)}`);
    close();
  };
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  return h('div', { class: 'add-form plan-add' },
    h('label', { class: 'cf-field' }, h('span', null, '哪一天'), day),
    h('label', { class: 'cf-field' }, h('span', null, '要做什麼'), text),
    h('label', { class: 'cf-field' }, h('span', null, '地點連結', h('small', null, '選填')), link, linkTip()),
    h('button', { class: 'primary wide', onclick: submit }, '＋ 新增'));
}

/* 記一筆：從畫面下方彈出的表單 */
function openExpense(on) {
  state.expenseOpen = on;
  if (!on) state.expenseDraft = null;
  document.body.classList.toggle('sheet-open', on);
  render();
}
function expenseSheet(form) {
  return h('div', { class: 'sheet-backdrop', onclick: (e) => { if (e.target === e.currentTarget) openExpense(false); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '記一筆' }, form));
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.expenseOpen) openExpense(false); });
/* 手機鍵盤：visualViewport 是鍵盤以外看得到的範圍；算出鍵盤高度給 CSS，底部表單就會貼在鍵盤上面（styles.css 的 .sheet-backdrop） */
if (window.visualViewport) {
  const vv = window.visualViewport, root = document.documentElement.style;
  const syncKb = () => {
    root.setProperty('--kb', Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) + 'px');
    root.setProperty('--vvh', Math.round(vv.height) + 'px');
    root.setProperty('--vvt', Math.max(0, Math.round(vv.offsetTop)) + 'px'); // iOS 會把畫面往上推：看得到的範圍從這裡開始
  };
  vv.addEventListener('resize', syncKb);
  vv.addEventListener('scroll', syncKb);
  syncKb();
  // 鍵盤升起後，把正在輸入的欄位捲到表單裡看得到的地方
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (el?.closest?.('.sheet')) setTimeout(() => { if (document.activeElement === el) el.scrollIntoView({ block: 'nearest' }); }, 350);
  });
}

/* 手機在頁面上打字時收起分頁列（styles.css 的 body.typing）。Android 收鍵盤後游標還留在欄位裡，所以也看鍵盤是不是真的開著 */
{
  const vv = window.visualViewport, seen = () => (vv ? vv.height * vv.scale : innerHeight), full = {};
  const isText = (el) => !!el?.matches?.('textarea, input:not([type=checkbox], [type=radio], [type=date], [type=file], [type=button])') && !el.readOnly;
  let timer;
  const check = () => {
    full[innerWidth] = Math.max(full[innerWidth] || 0, seen());
    document.body.classList.toggle('typing', isText(document.activeElement) && full[innerWidth] - seen() > 150);
  };
  const later = (ms) => { clearTimeout(timer); timer = setTimeout(check, ms); };
  check();
  document.addEventListener('focusin', (e) => {
    if (!isText(e.target) || !matchMedia('(pointer: coarse)').matches) return;
    document.body.classList.add('typing'); // 鍵盤升起前就先收，不會閃一下
    later(900);
  });
  document.addEventListener('focusout', () => later(150));
  vv?.addEventListener('resize', () => later(150));
}

/* ---------- 頁面：行李 ---------- */

/* 出發前檢查清單：行李的一個分類（名字有「出發前」），依目的地國家給建議項目
 * 新旅行的預設在 worker/src/template.js 的 PREP，改這裡也要改那裡 */
const PREP_NAME = '✅ 出發前要辦';
const PREP = {
  JP: ['日本', ['Visit Japan Web 填好', '護照效期 6 個月以上', '網卡／eSIM', 'Suica／ICOCA 加進手機', '換日圓', '旅遊保險', '線上報到（起飛前 24 小時）']],
  KR: ['韓國', ['確認 K-ETA／入境卡規定', '護照效期 6 個月以上', '網卡／eSIM', 'T-money 交通卡', '下載 Naver Map', '換韓圓', '旅遊保險', '線上報到（起飛前 24 小時）']],
  TH: ['泰國', ['TDAC 泰國數位入境卡（入境前 3 天內）', '護照效期 6 個月以上', '網卡／eSIM', '下載 Grab', '換泰銖', '旅遊保險', '線上報到（起飛前 24 小時）']],
  US: ['美國', ['ESTA（出發前 72 小時以上申請）', '護照效期 6 個月以上', '網卡／eSIM', '換美金', '旅遊保險（含醫療）', '線上報到（起飛前 24 小時）']],
  _: ['', ['確認簽證／入境規定', '護照效期 6 個月以上', '網卡／eSIM', '換外幣', '信用卡開通海外刷卡', '旅遊保險', '線上報到（起飛前 24 小時）']],
};
const isPrep = (name) => /出發前/.test(String(name || ''));
const packChecked = () => { try { return JSON.parse(localStorage.getItem(PACK_KEY) || '{}'); } catch { return {}; } };
/** 出發前清單那一列和完成數（沒有就 null） */
function prepStatus() {
  const rows = sheet('物品').rows;
  const buyCol = (rows[0] || []).findIndex((x) => x?.v === '須採購');
  const r = rows.findIndex((row) => isPrep(row?.[0]?.v));
  if (r < 0) return null;
  const items = rows[r].slice(1).filter((x, i) => x?.v && i + 1 !== buyCol).map((x) => x.v);
  const car = carPrepItem(items);
  if (car) items.push(car);
  const checked = packChecked();
  return { total: items.length, done: items.filter((v) => checked[v]).length };
}
/* 有租車（行程表交通寫了「租車」）：「出發前要辦」自動多一項駕照，不寫進試算表，勾選跟其他項一樣只記在這支手機。
 * 依目的地：日本看發照國家，台灣、德國、法國、瑞士、比利時、摩納哥要正本＋日文譯本，其他國家多半是國際駕照（1949 日內瓦公約）；
 * 台灣沒有加入日內瓦公約，台灣發的國際駕照日本不承認。其他國家用國際駕照。
 * 記帳貨幣是台幣才當作台灣人，寫「監理站辦」；國內旅行、認不出國家就不加 */
const tripHasCar = () => parsePlan().days.some((d) => carSpan(d));
function carPrepItem(prepItems) {
  const cc = tripCountry();
  if (!cc || cc === 'TW' || !tripHasCar()) return null;
  const tw = homeCur().code === 'TWD', jp = cc === 'JP';
  const dup = jp ? (tw ? /日文譯本/ : /日文譯本|國際駕照/) : /國際駕照/;
  if (prepItems.some((v) => dup.test(v))) return null; // 清單自己寫了就不重複
  if (jp) return tw ? '監理站辦日文譯本' : '辦好駕照日文譯本或國際駕照（看駕照是哪國發的）';
  return tw ? '監理站辦國際駕照' : '確認要不要國際駕照，要的話先辦好';
}
/** 依目的地加一個「出發前要辦」分類（寫在 A 欄第一個空的列，跳過「須採購」那欄） */
function addPrep() {
  if (!ensureToken(addPrep)) return;
  const rows = sheet('物品').rows;
  const buyCol = (rows[0] || []).findIndex((x) => x?.v === '須採購');
  const [, items] = PREP[tripCountry()] || PREP._;
  const cols = { 1: { v: PREP_NAME } };
  let c = 1;
  for (const v of items) { c++; if (c - 1 === buyCol) c++; cols[c] = { v }; }
  const keys = Object.keys(cols).map(Number);
  insertNow([{ op: 'insert', sheet: '物品', startRow: 1, cols, checkCols: keys }]);
  render(); toast('已加入出發前檢查清單');
}

/* 建議行李跟自己寫的清單比對：寫法不一樣、意思一樣的也算有了 */
const PACK_ALIAS = { 駕照日文譯本: /日文譯本/, 國際駕照: /國際駕照/, 手機充電線: /充電線/, 行動電源: /行動電源|行充/, 轉接頭: /轉接頭/, 萬用轉接頭: /轉接頭/,
  腸胃藥: /胃藥/, '面紙／濕紙巾': /面紙|紙巾|衛生紙/ };
// 兩樣都要帶的：只有其中一樣時，建議另外那樣（「機票／電子機票」這種則是有一樣就好）
const PACK_BOTH = { 牙刷牙膏: ['牙刷', '牙膏'], '帽子／墨鏡': ['帽子', '墨鏡'], '毛帽／圍巾': ['毛帽', '圍巾'] };
// 「當地貨幣」：清單裡寫了這個國家的錢（例如出發前要辦的「換日圓」）就算有
const CASH_NAMES = { JPY: '日圓|日幣|日元', KRW: '韓元|韓圓|韓幣', USD: '美元|美金', THB: '泰銖|泰幣', EUR: '歐元', CNY: '人民幣' };
const cashRe = () => { const L = localCur(); return new RegExp(['現金', '外幣', ...(L ? [CASH_NAMES[L.code] || L.name] : [])].join('|')); };

/** 依目的地和季節補上建議行李（清單在 worker/src/packlist.js，跟建立新旅行同一份）：只列清單裡還沒有的，勾選要補哪些 */
async function suggestPack() {
  // 防止連按：送出後到畫面更新前再按，不會重複補
  if (suggestPack.busy || !ensureToken(suggestPack)) return;
  suggestPack.busy = true;
  let sent = false;
  try { sent = await suggestPackRun(); } finally { setTimeout(() => { suggestPack.busy = false; }, sent ? 15000 : 0); }
}
async function suggestPackRun() {
  let mod;
  try { mod = await import('./worker/src/packlist.js'); } catch { toast('建議清單載入失敗，請檢查網路'); return false; }
  const { packList, packKey, seasonOf } = mod;
  const days = parsePlan().days, cc = tripCountry(), start = days[0]?.date ? todayIso(days[0].date) : '';
  // k 是建議清單裡原本的名字：「毛帽／圍巾」只缺一樣時 v 會變成「圍巾」，k 不變
  // 還沒有的建議物品（用目前的清單算；分類名稱也算，有「保養品」這一類就不用再補保養品）
  const missing = () => {
    const parts = (v) => [packKey(v), ...packKey(v).split(/[／/]/)].filter(Boolean);
    const texts = sheet('物品').rows.flatMap((row) => (row || []).map((x) => packKey(x?.v))).filter(Boolean);
    const have = new Set(texts.flatMap(parts));
    const out = [];
    for (const [cat, ...items] of packList({ cc, start, days: days.length })) for (const v of items) {
      const k = packKey(v), both = PACK_BOTH[k], alias = k === '當地貨幣' ? cashRe() : PACK_ALIAS[k];
      if (have.has(k) || (alias && texts.some((x) => alias.test(x)))) continue;
      if (both) { const need = both.filter((x) => !have.has(x)); if (need.length) out.push({ cat, k, v: need.length === both.length ? v : need[0] }); } else if (!parts(v).some((x) => have.has(x))) out.push({ cat, k, v });
    }
    return out;
  };
  const picks = missing().map((p) => ({ ...p, on: true }));
  if (!picks.length) { toast('建議的東西都已經在清單裡了 👍'); return false; }
  const season = { cold: '冬天', hot: '夏天', mild: '春秋' }[seasonOf(cc, start)];
  const [country] = PREP[cc] || PREP._;
  const boxes = picks.map((p) => h('input', { type: 'checkbox', checked: true, onchange: (e) => { p.on = e.target.checked; sync(); } }));
  const all = h('button', { type: 'button', class: 'link', onclick: () => { const on = !picks.every((p) => p.on); picks.forEach((p, i) => { p.on = boxes[i].checked = on; }); sync(); } });
  const sync = () => { all.textContent = picks.every((p) => p.on) ? '全部取消' : '全選'; };
  sync();
  const body = h('div', null, all, h('div', { class: 'pack-picks' }, picks.map((p, i) => h('label', { class: 'check' }, boxes[i], p.v))));
  if (!(await askOk('補上建議的行李？', { text: `依${country || '目的地'}、${season}，清單裡還沒有這些。不用帶的取消勾選：`, body, ok: '補上' }))) return false;
  // 對話框開著的時候清單可能更新過：剛被別人加上的不重複，位置也用最新的算
  const on = new Set(picks.filter((p) => p.on).map((p) => p.k));
  const chosen = missing().filter((p) => on.has(p.k));
  if (!chosen.length) { toast(on.size ? '這些剛剛已經有人加上了' : '沒有勾選，清單沒有改'); return false; }
  const rows = sheet('物品').rows;
  const buyCol = (rows[0] || []).findIndex((x) => x?.v === '須採購');
  const name = (row) => String(row?.[0]?.v || '').trim();
  const ops = [];
  for (const cat of new Set(chosen.map((p) => p.cat))) {
    const need = chosen.filter((p) => p.cat === cat).map((p) => p.v);
    let r = rows.findIndex((row) => name(row) === cat);
    if (r < 0) r = rows.findIndex((row) => name(row) === cat + '類'); // 「藥品」補進自己取名的「藥品類」
    if (r >= 0) {
      // 已經有這個分類：接在後面的空格（跳過「須採購」那欄）
      let c = 1;
      for (const v of need) { while (rows[r][c] || c === buyCol) c++; ops.push({ op: 'set', sheet: '物品', row: r + 1, col: c + 1, v, old: '' }); c++; }
    } else {
      const cols = { 1: { v: cat } };
      let c = 1;
      for (const v of need) { c++; if (c - 1 === buyCol) c++; cols[c] = { v }; }
      ops.push({ op: 'insert', sheet: '物品', startRow: 1, cols, checkCols: Object.keys(cols).map(Number) });
    }
  }
  queueOps(ops, { now: true, reload: true });
  toast(`補上 ${chosen.length} 樣行李中…`);
  return true;
}

function renderPack() {
  const S = '物品';
  const rows = sheet(S).rows;
  const checked = packChecked();
  // 第一列中「須採購」那一欄是另外一張清單
  const buyCol = (rows[0] || []).findIndex((x) => x?.v === '須採購');
  const cats = [];
  const buy = { name: '🛒 須採購', items: [], col: buyCol };
  rows.forEach((row, r) => {
    if (!row?.[0]) return;
    const items = [];
    for (let c = 1; c < row.length; c++) {
      if (c === buyCol) continue;
      if (row[c]) items.push(ref(S, r, c));
    }
    cats.push({ name: row[0].v, r, items, row });
  });
  if (buyCol >= 0) rows.forEach((row, r) => { if (r > 0 && row?.[buyCol]) buy.items.push(ref(S, r, buyCol)); });

  // 出發前要辦的事另外算，不算在「已打包」裡，卡片排最前面
  const prep = cats.find((c) => isPrep(c.name));
  if (prep) { cats.splice(cats.indexOf(prep), 1); cats.unshift(prep); }
  const all = cats.filter((c) => c !== prep).flatMap((c) => c.items).concat(buy.items);
  const done = all.filter((x) => checked[x.v]).length;
  const started = (() => { const d = parsePlan().days[0]?.date; if (!d) return false; const t = new Date(); t.setHours(0, 0, 0, 0); return d <= t; })();
  const [country] = PREP[tripCountry()] || PREP._;
  const item = (x, i, list) => {
    const li = h('li', null,
    state.edit
      ? [field(x, { noLink: true }), h('button', { class: 'del', title: '刪除', 'aria-label': `刪除「${x.v}」`, onclick: () => deleteItemUndo(x, x.v) }, '✕')]
      : h('label', { class: 'check' + (checked[x.v] ? ' done' : '') },
        h('input', { type: 'checkbox', checked: !!checked[x.v], onchange: (e) => { checked[x.v] = e.target.checked; localStorage.setItem(PACK_KEY, JSON.stringify(checked)); render(); } }),
        x.v));
    // 長按拖曳調整順序（寫回試算表）
    if (!state.edit) holdSort(li, { ignore: 'input', onReorder: (from, to) => moveItem(list, from, to) });
    return li;
  };
  const nextEmpty = (row, skip) => { let c = 1; while (row[c] || c === skip) c++; return c; };
  // 有租車：出發前要辦自動多一項駕照（carPrepItem），打勾一樣記在這支手機
  const carItem = prep && !state.edit ? carPrepItem(prep.items.map((x) => x.v)) : null;
  const autoLi = (v) => h('li', { class: 'auto-item' }, h('label', { class: 'check' + (checked[v] ? ' done' : '') },
    h('input', { type: 'checkbox', checked: !!checked[v], onchange: (e) => { checked[v] = e.target.checked; localStorage.setItem(PACK_KEY, JSON.stringify(checked)); render(); } }),
    v, h('small', { class: 'muted' }, ' 🚗 有租車')));
  // 台灣人去日本又有租車，清單卻寫了「國際駕照」：提醒它在日本不能用
  const intl = homeCur().code === 'TWD' && tripCountry() === 'JP' && tripHasCar() ? cats.flatMap((c) => c.items).find((x) => /國際駕照/.test(x.v)) : null;
  const carTip = intl && !state.edit ? h('section', { class: 'card car-prep' },
    h('p', { class: 'warn' }, `⚠️ 清單裡的「${intl.v}」在日本不能用：台灣沒有加入日內瓦公約，台灣發的國際駕照日本不承認，要到監理站辦日文譯本，開車時跟駕照正本、護照一起帶著。`)) : null;
  const to = (key) => () => jumpTo(document.querySelector(`[data-card="${CSS.escape(key)}"]`));
  const count = (items) => (state.edit ? '' : ` ${items.filter((x) => checked[x.v]).length}/${items.length}`);
  return [
    miniBar(`🧳 已打包 ${done} / ${all.length}`, '跳到', [...cats.map((c) => [c.name + count(c.items), to('cat:' + c.name)]), buyCol >= 0 && [buy.name + count(buy.items), to('buy')]]),
    h('section', { class: 'card' },
      h('div', { class: 'progress-head' }, h('b', null, `已打包 ${done} / ${all.length}`),
        done ? h('button', { class: 'link', onclick: () => { localStorage.removeItem(PACK_KEY); render(); } }, '全部重置') : null),
      h('div', { class: 'progress' }, h('div', { style: `width:${all.length ? (done / all.length) * 100 : 0}%` })),
      h('small', { class: 'muted' }, say('勾選只存在這支手機上，不會改到試算表。', '勾選只存在這支手機上，不會影響其他人。'))),
    h('div', { class: 'pack-grid' },
      carTip,
      !prep && !started ? h('button', { class: 'add-sec prep-add', onclick: addPrep }, `＋ 加入出發前檢查清單${country ? `（${country}）` : ''}`, h('small', null, 'eSIM、入境登記、換錢、保險…')) : null,
      sortCards('pack', [...cats.map((c) => sortCard('pack', 'cat:' + c.name, savingCard(ref(S, c.r, 0), h('section', { class: 'card' + (c === prep ? ' prep-card' : '') }, h('h2', null, state.edit ? packCatInput(c, cats) : c.name, c.row[0].tmp ? savingTag() : null,
          c === prep && !state.edit ? h('small', { class: 'muted' }, ` ${c.items.filter((x) => checked[x.v]).length + (carItem && checked[carItem] ? 1 : 0)} / ${c.items.length + (carItem ? 1 : 0)}`) : null),
        h('ul', { class: 'checklist' }, c.items.map(item), c === prep && carItem ? autoLi(carItem) : null),
        addItemForm('pack:' + c.name, (v) => {
          if (!ensureToken()) return false;
          const col = nextEmpty(c.row, buyCol);
          queueOps([{ op: 'set', sheet: S, row: c.r + 1, col: col + 1, v, old: '' }], { now: true, reload: true });
          queue.what = '已新增'; setSaveState('儲存中…');
          setLocal(S, c.r, col, v);
        }, c === prep ? '新增要辦的事' : '新增物品'))))),
      buyCol >= 0 ? sortCard('pack', 'buy', h('section', { class: 'card' }, h('h2', null, buy.name), h('ul', { class: 'checklist' }, buy.items.map(item)),
        addItemForm('buy', (v) => {
          if (!ensureToken()) return false;
          queueOps([{ op: 'append', sheet: S, col: buyCol + 1, startRow: 2, v }], { now: true, reload: true });
          appendLocal(S, 1, buyCol, v);
        }, '新增要買的東西'))) : null]),
      !started ? h('button', { class: 'add-sec pack-suggest', onclick: suggestPack }, '✨ 依目的地和季節補上建議行李', h('small', null, '只補還沒有的，例如冬天的發熱衣、手套')) : null,
      h('button', { class: 'add-sec', onclick: async () => {
        if (!ensureToken()) return;
        const name = ((await askText('新增行李分類', { placeholder: '例如：滑雪裝備、3C' })) || '').trim();
        if (!name) return;
        if (cats.some((c) => c.name === name)) return toast(`已經有「${name}」這個分類`);
        // 寫在 A 欄第一個空的列（接在現有分類後面）
        insertNow([{ op: 'insert', sheet: S, startRow: 1, cols: { 1: { v: name } }, checkCols: [1] }]);
        render(); toast(`已新增分類「${name}」`);
        document.querySelector('.card.saving')?.scrollIntoView({ block: 'center' });
      } }, '＋ 新增分類')),
  ];
}

/** 編輯模式：改行李分類名稱（試算表 A 欄） */
function packCatInput(c, cats) {
  const rf = ref('物品', c.r, 0);
  const input = h('input', { class: 'in sec-name', 'aria-label': '分類名稱' });
  input.value = rf.v;
  input.addEventListener('change', () => {
    const v = input.value.trim();
    if (!v) { toast('分類名稱不能是空的'); input.value = rf.v; return; }
    if (v !== rf.v && cats.some((x) => x !== c && x.name === v)) { toast(`已經有「${v}」這個分類`); input.value = rf.v; return; }
    saveCell(rf, v);
  });
  return input;
}

/* ---------- 「更多」頁最下面的按鈕：分組的小卡片 ---------- */

/** 一個小卡片；to 是網址或按下去要做的事。外框沿用 .help-link，會跟著外觀變 */
function footTool(icon, label, to, cls = '') {
  const url = typeof to === 'string';
  return h(url ? 'a' : 'button', { class: 'help-link foot-tool ' + cls, ...(url ? { href: to, target: '_blank', rel: 'noopener' } : { onclick: to }) },
    h('span', { class: 'foot-ico', 'aria-hidden': 'true' }, icon), h('span', null, label));
}
function footTools() {
  const group = (title, list) => {
    const on = list.filter(Boolean);
    return on.length ? h('section', { class: 'foot-group' }, h('h3', null, title), h('div', { class: 'foot-tools n' + on.length }, on)) : null;
  };
  return [
    group('分享和備份', [
      footTool('🔗', '複製這趟旅行的網址', shareTripLink),
      footTool('⬇️', '下載備份', downloadBackup),
      window.openPrint ? footTool('🖨️', '列印 / 存 PDF', () => window.openPrint()) : null,
      sheetLinkBtn()]),
    canShare() ? group('公開行程', [footTool('🌏', shareSaved() ? '平台上的行程（更新、下架）' : '分享到 createjotrip.com', shareToPlatform)]) : null,
    group('旅行設定', [
      canRename() ? footTool('🏷️', '改旅行名稱', renameTrip) : null,
      canDays() ? footTool('📅', '改日期、加減天數', editDays) : null,
      canMembers() ? footTool('👥', '改名字、加減成員', editMembers) : null,
      canPassword() ? footTool('🔑', '更改編輯密碼', changePassword) : null]),
    group('其他', [
      footTool('🔁', '開別的旅行', switchTrip),
      CFG.BACKEND === 'cf' && !CFG.IS_DEMO ? footTool('🗑️', '刪除這趟旅行', deleteTrip, 'danger') : null]),
  ];
}

/* ---------- 頁面：備註 ---------- */

function renderNotes() {
  const S = '備註';
  const rows = sheet(S).rows;
  const notes = rows.map((row, r) => ({ r, cells: (row || []).map((x, c) => x ? ref(S, r, c) : null).filter(Boolean) })).filter((x) => x.cells.length);
  const phrases = sheet('日常用語').rows;
  // r 是試算表的列（中間有空列也對得上）；第 4 欄是拼音
  const ph = phrases.map((row, r) => ({ row, r })).filter((x) => x.r > 0 && x.row?.some(Boolean));
  // 編輯模式每一則的 ✕：刪掉那一列。拿第一個有字的格子核對，列移動過就不會刪錯
  const delRow = (name, r, what) => h('button', { class: 'del', title: `刪除這${what}`, 'aria-label': `刪除這${what}`, onclick: async () => {
    const cells = sheet(name).rows[r] || [], c = cells.findIndex((x) => x?.v); // 按的時候才讀：可能剛改過字
    if (c < 0) return render();
    const old = cells[c].v, text = (name === S ? '' : val(name, r, 2)) || old;
    const more = name === S && cells.filter((x) => x?.v).length > 1;
    if (!(await askOk(`刪除「${text.length > 40 ? text.slice(0, 40) + '…' : text}」？`, { ok: '刪除', danger: true, text: more ? '這一則的內容和連結會一起刪掉。' : '' }))) return;
    if (!ensureToken()) return;
    deleteRowNow(name, r, c, old);
  } }, '✕');
  const noteRow = (n) => {
    const li = h('li', state.edit ? { class: 'note-edit' } : null, n.cells.map((x) => {
      if (!state.edit && /^https?:\/\//.test(x.v)) return h('a', { href: x.l || x.v, target: '_blank', rel: 'noopener', class: 'f' }, '🔗 ' + shortUrl(x.v));
      return field(x, { multiline: true });
    }), state.edit ? delRow(S, n.r, '則') : null);
    // 長按拖曳調整順序（整列搬，寫回試算表）
    if (!state.edit) holdSort(li, { onReorder: (from, to) => moveRows(S, notes.map((x) => x.r), from, to) });
    return li;
  };
  // 閱讀時卡片右上角的「＋ 新增」；編輯模式的新增在卡片最下面
  const addBtn = (kind, what) => (state.edit || !canEdit() ? null : h('button', { class: 'btn h2-add', 'aria-label': `新增${what}`, onclick: () => openAdd(kind) }, '＋ 新增'));
  const to = (key) => () => jumpTo(document.querySelector(`[data-card="${key}"]`));
  return [
    miniBar('📝 備註、日常用語、外觀', '跳到', [['備註', to('notes')], ['日常用語', to('phrases')], ['外觀', to('theme')], ['記帳貨幣', to('currency')], ['使用說明、分享、旅行設定', () => jumpTo(document.querySelector('.help-link'))]]),
    ...sortCards('notes', [sortCard('notes', 'notes', h('section', { class: 'card' }, h('h2', null, ico('memo'), '備註', addBtn('note', '備註')),
      notes.length ? h('ul', { class: 'notes' }, notes.map(noteRow)) : emptyHint('沒有備註'),
      state.edit ? addItemForm('note', (v, l) => { saveNote(v, l); }, '新增備註') : null)),
    sortCard('notes', 'phrases', h('section', { class: 'card' }, h('h2', null, ico('chat'), '日常用語', addBtn('phrase', '日常用語')),
      ph.length ? h('table', { class: 'phrases' }, h('tbody', null, ph.map(({ r }, i) => rowSaving('日常用語', r) ? markSaving(h('tr', null, h('td', { translate: 'no' }, val('日常用語', r, 0), h('div', null, savingTag())), h('td', null, val('日常用語', r, 1)), h('td', null, val('日常用語', r, 2)), state.edit ? h('td') : null)) : h('tr', state.edit ? { class: 'phrase-edit' } : { class: 'tap', onclick: (e) => { if (!e.target.closest('a') && !String(getSelection())) openPhraseCard(ph.map((x) => x.r), i); } },
        h('td', { translate: 'no' }, field(ref('日常用語', r, 0), { noLink: true, placeholder: '當地語言' }),
          state.edit ? h('div', { class: 'phrase-roman-edit' }, field(ref('日常用語', r, 3), { noLink: true, placeholder: '拼音' }))
            : cell('日常用語', r, 3)?.v ? h('small', { class: 'phrase-roman' }, cell('日常用語', r, 3).v) : null),
        [1, 2].map((c) => h('td', null, field(ref('日常用語', r, c), { noLink: true, placeholder: c === 1 ? '英文' : '中文' }))),
        state.edit ? h('td', { class: 'phrase-del' }, delRow('日常用語', r, '句')) : null)))) : emptyHint(say('試算表的「日常用語」分頁還是空的。', '還沒有日常用語，按「＋ 新增」加一句。')),
      ph.length && !state.edit ? h('button', { class: 'link phrase-more', onclick: () => openPhraseCard(ph.map((x) => x.r), 0) }, '🃏 用單字卡看', h('small', null, '（點句子也可以打開）')) : null,
      ['TW', 'CN'].includes(tripCountry()) ? null
        : !ph.length ? h('button', { class: 'add-sec phrase-add', onclick: suggestPhrases }, '＋ 依目的地帶入常用語', h('small', null, '打招呼、點餐、結帳、廁所、給司機看的地址…'))
          : state.edit ? h('button', { class: 'link phrase-more', onclick: suggestPhrases }, '✨ 補上常用語／拼音') : null,
      state.edit ? addPhraseForm() : null)), sortCard('notes', 'theme', themeCard()), sortCard('notes', 'currency', currencyCard())]),
    h('a', { class: 'help-link', href: link('help.html') }, ico('chat'), '使用說明：記帳、導航、給司機看 →'),
    footTools(),
    expiryNote(),
  ];
}

/* 唸日常用語：用手機、電腦內建的語音（speechSynthesis），不用另外的服務 */
const SPEAK_LANG = { 日文: 'ja-JP', 韓文: 'ko-KR', 泰文: 'th-TH', 越南文: 'vi-VN', 法文: 'fr-FR', 德文: 'de-DE', 西班牙文: 'es-ES', 義大利文: 'it-IT', 廣東話: 'zh-HK', 英文: 'en-US' };
/** 這句是什麼語言（回傳「日文」這種名稱）：有特別文字的看文字，其他看第 1 列的標題；認不出來是空白 */
function phraseLang(text) {
  if (/[\u3040-\u30ff]/.test(text)) return '日文';
  if (/[\uac00-\ud7af]/.test(text)) return '韓文';
  if (/[\u0e00-\u0e7f]/.test(text)) return '泰文';
  const head = val('日常用語', 0, 0).trim();
  return SPEAK_LANG[head] ? head : '';
}
/** done(原因)：唸完、中斷或唸不出來時呼叫，唸不出來才有原因 */
function speak(text, name, done) {
  const S = window.speechSynthesis, want = SPEAK_LANG[name], norm = (l) => String(l).replace('_', '-').toLowerCase(); // Android 是 ja_JP
  const all = S.getVoices().map((v) => v.lang);
  const fit = all.filter((l) => (want === 'zh-HK' ? /^(zh-hk|yue)/ : new RegExp('^' + want.slice(0, 2) + '\\b')).test(norm(l)));
  const none = `這支裝置沒有${name}語音，可以到系統設定的文字轉語音下載`;
  if (all.length && !fit.length) return done(none); // 清單是空的可能只是還沒載入，照樣試
  const u = speak.now = new SpeechSynthesisUtterance(text.replace(/ครับ\/(ค่ะ|คะ)/g, 'ครับ')); // 泰文的男／女語尾只唸一種；留著 u，不然 Chrome 可能不會通知唸完
  u.lang = fit.find((l) => norm(l) === want.toLowerCase()) || fit[0] || want;
  u.rate = 0.85;
  u.onend = () => done();
  u.onerror = (e) => done(['interrupted', 'canceled'].includes(e.error) ? '' : /unavailable/.test(e.error) ? none : '唸不出來，請再試一次');
  S.cancel(); S.speak(u);
}

/* 喇叭：.w1 .w2 是聲波，唸的時候會動（styles.css 的 .pcard-say.on） */
const SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 9.5v5h3.2l4.8 4V5.5l-4.8 4z" fill="currentColor"/><path class="w1" d="M15 9.3a4 4 0 0 1 0 5.4"/><path class="w2" d="M17.8 6.5a8 8 0 0 1 0 11"/></svg>';

/** 日常用語的單字卡：一次一句大字，給店員看或照著唸；左右滑、← → 鍵換句子。list：日常用語分頁的列 */
function openPhraseCard(list, at) {
  const cards = list.map((r) => [0, 3, 1, 2].map((c) => val('日常用語', r, c))); // 當地語言、拼音、英文、中文
  const before = document.activeElement;
  let i = at;
  const body = h('div', { class: 'pcard-body', 'aria-live': 'polite' }), count = h('span', { class: 'pcard-count' });
  let talking = 0; // 正在唸的是第幾次（0 是沒在唸）；換句子後，上一句晚到的「唸完」不算
  const sayBtn = window.speechSynthesis && window.SpeechSynthesisUtterance ? h('button', { type: 'button', class: 'btn primary-btn pcard-say', html: SPEAKER, onclick: () => {
    if (talking) return hush();
    const [local, , en] = cards[i], text = local || en, me = talking = ++openPhraseCard.n;
    sayMsg.hidden = true;
    speak(text, local ? phraseLang(local) : '英文', (bad) => {
      if (talking !== me) return;
      talking = 0; sayLabel();
      if (bad) { sayMsg.textContent = '⚠️ ' + bad; sayMsg.hidden = false; }
    });
    sayLabel();
  } }) : null;
  const sayMsg = h('p', { class: 'pcard-msg', role: 'alert', hidden: true }); // 寫在卡片裡：toast 會被卡片蓋住
  const sayLabel = () => { if (!sayBtn) return; sayBtn.classList.toggle('on', !!talking); sayBtn.title = talking ? '停止' : '唸出來'; sayBtn.setAttribute('aria-label', sayBtn.title); };
  const hush = () => { if (talking) { talking = 0; window.speechSynthesis.cancel(); } sayLabel(); };
  if (sayBtn) window.speechSynthesis.getVoices(); // 先叫瀏覽器載入語音清單
  const show = () => {
    hush(); sayMsg.hidden = true;
    const [local, roman, en, zh] = cards[i];
    if (sayBtn) sayBtn.hidden = !(local ? phraseLang(local) : en); // 只有中文、或認不出是什麼語言，就不唸
    const big = local || en || zh; // 不認得的國家沒有當地語言，先用英文
    body.replaceChildren(...[
      h('p', { class: 'pcard-big' + (big.length > 24 ? ' long' : ''), translate: 'no' }, big),
      roman ? h('p', { class: 'pcard-roman', translate: 'no' }, roman) : null,
      zh && zh !== big ? h('p', { class: 'pcard-zh' }, zh) : null,
      en && en !== big ? h('p', { class: 'pcard-en', translate: 'no' }, en) : null].filter(Boolean));
    count.textContent = `${i + 1} / ${cards.length}`;
  };
  const go = (d) => { i = (i + d + cards.length) % cards.length; show(); };
  const close = () => { hush(); wrap.remove(); document.removeEventListener('keydown', key); if (before?.isConnected) before.focus(); };
  const key = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
  const next = h('button', { type: 'button', class: 'btn primary-btn', onclick: () => go(1) }, '下一句 →');
  const box = h('div', { class: 'ui-dialog-box pcard' },
    h('div', { class: 'sheet-head' }, count, h('button', { type: 'button', class: 'icon-close', onclick: () => close(), 'aria-label': '關閉' }, '✕')),
    body, sayBtn, sayMsg,
    cards.length > 1 ? h('div', { class: 'pcard-btns' }, h('button', { type: 'button', class: 'btn', onclick: () => go(-1) }, '← 上一句'), next) : null);
  const wrap = h('div', { class: 'ui-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': '日常用語單字卡' }, box);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  let from = null; // 左右滑換句子；兩指縮放不算
  box.addEventListener('touchstart', (e) => { from = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (!from || cards.length < 2) return;
    const dx = e.changedTouches[0].clientX - from.clientX, dy = e.changedTouches[0].clientY - from.clientY;
    from = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  });
  show();
  document.body.append(wrap);
  document.addEventListener('keydown', key);
  (cards.length > 1 ? next : box.querySelector('.icon-close')).focus();
}
openPhraseCard.n = 0;

/** 依目的地帶入常用的日常用語（句子在 worker/src/phrases.js，跟建立新旅行同一份）：只補還沒有的（用中文那欄比對） */
async function suggestPhrases() {
  // 防止連按：送出後到畫面更新前（Google 試算表版可能要好幾秒）再按不會重複帶入
  if (suggestPhrases.busy || !ensureToken(suggestPhrases)) return;
  suggestPhrases.busy = true;
  let sent = false;
  try { sent = await suggestPhrasesRun(); } finally { setTimeout(() => { suggestPhrases.busy = false; }, sent ? 15000 : 0); }
}
async function suggestPhrasesRun() {
  let mod;
  try { mod = await import('./worker/src/phrases.js'); } catch { return toast('常用語載入失敗，請檢查網路'), false; }
  const P = mod.phraseList(tripCountry());
  if (!P) return toast('目的地講中文，不用帶日常用語 😄'), false;
  const S = '日常用語';
  const rows = sheet(S).rows;
  const have = new Set(rows.slice(1).map((r) => mod.phraseKey(r?.[2]?.v)).filter(Boolean));
  const need = P[1].filter((r) => !have.has(mod.phraseKey(r[2])));
  // 完全一樣的重複句子（當地語言、英文、中文都一樣）：留第一句，其他刪掉
  const seen = new Set(), dups = [];
  rows.forEach((row, r) => {
    const cells = [0, 1, 2].map((c) => String(row?.[c]?.v || '').trim());
    const k = JSON.stringify(cells);
    if (!r || !cells.some(Boolean)) return;
    if (seen.has(k)) dups.push({ r, old: row?.[0]?.v || '', zh: row?.[2]?.v || '' }); else seen.add(k);
  });
  const isDup = new Set(dups.map((x) => x.r));
  // 已經有的句子：當地語言一字不差、拼音那欄空著，就補上拼音
  const fill = P[0].length > 3 ? rows.map((row, r) => {
    if (!r || isDup.has(r) || row?.[3]?.v) return null;
    const m = P[1].find((p) => p[0] === String(row?.[0]?.v || '').trim());
    return m?.[3] ? { r, v: m[3], zh: m[2] } : null;
  }).filter(Boolean) : [];
  if (!need.length && !fill.length && !dups.length) return toast('常用的句子和拼音都已經有了 👍'), false;
  const lang = P[0][0];
  const title = [need.length ? `帶入 ${need.length} 句${lang === '當地語言' ? '常用語' : lang + '常用語'}${P[0].length > 3 ? '（含拼音）' : ''}` : '',
    fill.length ? `補上 ${fill.length} 句拼音` : '', dups.length ? `刪掉 ${dups.length} 句重複的` : ''].filter(Boolean).join('，');
  if (!(await askOk(title + '？', {
    text: [need.length ? need.map((r) => r[2]).join('、') + (lang === '當地語言' ? '（先放英文，當地語言可以自己補）' : '') : '',
      fill.length ? '補拼音：' + fill.map((x) => x.zh).join('、') : '',
      dups.length ? '刪掉重複：' + dups.map((x) => x.zh).join('、') : ''].filter(Boolean).join('\n'), ok: '好' }))) return false;
  const ops = [];
  // 表頭：空的就寫上；原本是「當地語言」而現在知道是哪種語言，就改成那種語言
  P[0].forEach((v, c) => {
    const cur = rows[0]?.[c]?.v || '';
    if (v && (!cur || (c === 0 && cur === '當地語言' && v !== cur))) ops.push({ op: 'set', sheet: S, row: 1, col: c + 1, v, old: cur });
  });
  for (const r of need) {
    const cols = {};
    r.forEach((v, i) => { if (v) cols[i + 1] = { v }; });
    ops.push({ op: 'insert', sheet: S, startRow: 2, cols, checkCols: [1, 2, 3] });
  }
  fill.forEach((x) => ops.push({ op: 'set', sheet: S, row: x.r + 1, col: 4, v: x.v, old: '' }));
  // 重複的最後才刪，從下面往上刪，前面的列號才不會跑掉
  dups.sort((a, b) => b.r - a.r).forEach((x) => ops.push({ op: 'deleteRow', sheet: S, row: x.r + 1, col: 1, old: x.old }));
  queueOps(ops, { now: true, reload: true });
  toast(need.length ? `帶入 ${need.length} 句常用語中…` : fill.length ? `補上 ${fill.length} 句拼音中…` : `刪掉 ${dups.length} 句重複的中…`);
  return true;
}

/** 新增日常用語：只填中文按「✨ 自動帶入」，其他欄會翻好填上，看過再按新增（翻譯在 worker/src/translate.js，兩種旅行都用） */
let phraseForm = null; // { key, el, all }：標題沒變就沿用同一個表單，打好的字、翻譯到一半都還在
function addPhraseForm() {
  const head = [0, 1, 2, 3].map((c) => val('日常用語', 0, c).trim());
  const english = head[0] === '英文'; // 講英文的國家：英文就是當地語言，第 2 欄空著
  const box = (c, p) => h('input', { class: 'in', placeholder: head[c] || p, 'aria-label': head[c] || p });
  const zh = box(2, '中文'), local = box(0, '當地語言'), en = english ? null : box(1, '英文'), roman = head[3] ? box(3, '拼音') : null; // 有「拼音」欄才多一格
  const all = [local, en, zh, roman], auto = new Map(); // auto：上次自動填的字，沒改過才會被新的蓋掉
  const cc = tripCountry();
  const canAuto = CFG.CF_API && !['TW', 'CN'].includes(cc) && (SPEAK_LANG[head[0]] || cc);
  const key = JSON.stringify([head, !!canAuto]);
  if (phraseForm?.key === key) return phraseForm.el;
  const fill = async () => {
    const text = zh.value.trim();
    if (autoBtn.disabled) return;
    if (!text) { toast('請先填中文'); return zh.focus(); }
    autoBtn.disabled = true; autoBtn.textContent = '翻譯中…'; zh.readOnly = true;
    let j;
    try {
      j = await (await fetch(CFG.CF_API.replace(/\/$/, '') + '/api/phrase', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ zh: text, lang: head[0], cc: tripCountry() }) })).json();
    } catch { j = { error: '連不上翻譯，請檢查網路，或自己填' }; }
    autoBtn.disabled = false; autoBtn.textContent = '✨ 自動帶入'; zh.readOnly = false;
    if (phraseForm?.el !== el) return; // 翻到一半關掉了
    if (!j.ok) return toast(j.error || '翻譯沒有成功，請再試一次，或自己填', 4000);
    for (const [el, v] of [[local, j.local], [en, j.en], [roman, j.roman]]) {
      if (!el || (el.value.trim() && el.value !== auto.get(el))) continue; // 自己填的不蓋掉
      el.value = v || ''; auto.set(el, el.value);
    }
    toast('翻好了，看一下再按「新增」');
  };
  const autoBtn = canAuto ? h('button', { type: 'button', class: 'btn', onclick: fill }, '✨ 自動帶入') : null;
  if (autoBtn) zh.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fill(); } });
  const add = () => {
    if (autoBtn?.disabled) return;
    if (!all.some((x) => x?.value.trim())) { toast('請先填一句'); return zh.focus(); }
    if (!ensureToken(add)) return;
    const cols = {};
    all.forEach((x, c) => { if (x?.value.trim()) cols[c + 1] = { v: x.value.trim() }; });
    insertNow([{ op: 'insert', sheet: '日常用語', startRow: 2, cols, checkCols: [1, 2, 3] }]);
    all.forEach((x) => { if (x) x.value = ''; });
    auto.clear();
    document.activeElement?.blur?.(); // 游標還在輸入框的話，存好後畫面不會更新
    toast('已加到日常用語');
    if (state.addOpen === 'phrase') openAdd(null); else render();
  };
  phraseForm?.all.forEach((x, c) => { if (x?.value && all[c]) all[c].value = x.value; }); // 標題或國家剛載入完：字搬過來
  const el = h('div', { class: 'phrase-new' },
    h('div', { class: 'add-row' }, zh, autoBtn),
    h('div', { class: 'add-row phrase-out' }, local, roman, en),
    autoBtn ? h('small', { class: 'muted' }, '只填中文，按「✨ 自動帶入」就會用 AI 翻好其他欄。可能翻錯，請看過再新增；不要填個人資料。') : null,
    h('button', { type: 'button', class: 'primary', onclick: add }, '＋ 新增'));
  phraseForm = { key, el, all };
  return el;
}

/* ---------- 版面 ---------- */

/* ---------- 加到主畫面 ---------- */

let installEvt = null; // Android / 電腦版 Chrome 的安裝事件（按按鈕時跳出系統安裝視窗）
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (state.data) renderHeader(); });
window.addEventListener('appinstalled', () => { installEvt = null; if (state.data) renderHeader(); });
const UA = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(UA);
const inAppBrowser = /Line\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(UA);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function installBtn() {
  if (isStandalone()) return null;
  if (!installEvt && !isIOS && !isAndroid) return null; // 電腦版只有能安裝時才顯示
  return h('button', { class: 'help-btn install-btn', onclick: install }, '📲 加到主畫面');
}

async function install() {
  if (installEvt) {
    // Android / 電腦版 Chrome：直接跳出系統安裝視窗；被瀏覽器拒絕就改顯示步驟說明
    try {
      await installEvt.prompt();
      await installEvt.userChoice.catch(() => null);
      installEvt = null;
      renderHeader();
      return;
    } catch { installEvt = null; }
  }
  let text;
  if (inAppBrowser) text = '這個 App 裡的瀏覽器不能加到主畫面。\n\n① 按右下角（或右上角）的「⋯」\n② 選「用預設瀏覽器開啟」\n③ 打開後再按一次「📲 加到主畫面」';
  else if (isIOS && /CriOS|FxiOS|EdgiOS/.test(UA)) text = '① 按網址列右邊的「分享」按鈕\n② 往下滑，選「加入主畫面」\n③ 按「新增」';
  else if (isIOS) text = '① 按畫面下方（或網址列旁）的「分享」按鈕 ⬆️\n② 往下滑，選「加入主畫面」➕\n③ 按右上角「新增」';
  else text = '① 按右上角的「⋮」\n② 選「加到主畫面」或「安裝應用程式」\n③ 按「新增」或「安裝」';
  await uiDialog({ title: '📲 加到主畫面', text: text + '\n\n之後從主畫面打開，用起來就像 App。', ok: '知道了', cancel: '' });
}

/**
 * 主畫面圖示要打開「這一趟旅行」：iPhone 主畫面的網頁和 Safari 分開存資料，不帶 ?trip= 會找不到旅行。
 * 所以動態產生 manifest（開始網址帶旅行代號、名稱用旅行名稱）。
 */
let manifestFor = '';
function updateManifest(title) {
  if (!CFG.TRIP_PARAM || manifestFor === title) return;
  manifestFor = title;
  const base = location.origin + location.pathname.replace(/[^/]*$/, '');
  const short = title.replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 12) || '旅遊規劃';
  const m = {
    name: title, short_name: short, start_url: base + '?trip=' + encodeURIComponent(CFG.TRIP_PARAM), scope: base,
    display: 'standalone', background_color: '#eef4fa', theme_color: '#16324f',
    icons: [{ src: base + 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
      { src: base + 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
  };
  const link = document.querySelector('link[rel="manifest"]');
  if (link) link.href = 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify(m));
  let meta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'apple-mobile-web-app-title'; document.head.append(meta); }
  meta.content = short;
}

const helpBtn = () => h('a', { class: 'help-btn', href: link('help.html') }, '📖 使用說明');

function renderHeader() {
  const d = state.data;
  window.applyScene?.(d); // 依旅遊地點和季節換頁首場景
  const title = d.title || '我的旅行';
  updateManifest(title);
  // 標題裡的 ❄️、⛄ 換成插圖
  document.getElementById('title').replaceChildren(...title.split(/(❄️?|⛄️?)/u).filter(Boolean).map((t) => (/^❄/.test(t) ? ico('snow') : /^⛄/.test(t) ? ico('snowman') : t)));
  document.title = title;
  const { days } = parsePlan();
  const sub = document.getElementById('subtitle');
  if (days.length) {
    const first = days[0].date, last = days.at(-1).date;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const left = Math.round((first - today) / 864e5);
    const n = Math.round((today - first) / 864e5) + 1;
    const badge = left > 0 ? `倒數 ${left} 天` : n <= days.length ? `旅途第 ${n} 天` : '旅程結束，下次見 👋';
    // 日期一行；倒數和使用說明按鈕一起放在下一行
    // 日期範圍按鈕（點了看行程總覽）、倒數、使用說明排成一列，放不下會自動換行
    const range = h('button', { class: 'badge range-btn', title: '看行程總覽', onclick: () => {
      state.view = 'plan'; state.day = 'all'; history.replaceState(null, '', '#plan'); render(); window.scrollTo({ top: 0 });
    } }, ico('cal'), `${first.getFullYear()}/${md(first)} – ${md(last)}・${days.length} 天`);
    // 倒數按鈕：回首頁（記帳）最上面的今天卡片
    const count = h('button', { class: 'badge range-btn', title: '看今天卡片', onclick: () => {
      state.view = 'money'; history.replaceState(null, '', '#money'); render(); window.scrollTo({ top: 0, behavior: 'smooth' });
    } }, left > 0 ? ico('plane') : null, badge);
    sub.replaceChildren(h('span', { class: 'sub-row' }, range, count, helpBtn(), installBtn()));
  } else sub.replaceChildren(h('span', { class: 'sub-row' }, helpBtn(), installBtn()));
  const st = document.getElementById('status');
  const t = new Date(state.syncedAt || d.updated);
  const when = isNaN(t) ? '' : `${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  st.textContent = CFG.IS_DEMO ? '● 範例旅行・改了不會存' : `● 即時同步 ${when}`;
  st.className = 'status live';
  st.title = say('直接讀取 Google 試算表', '直接讀取雲端資料');
}

function render() {
  if (!state.data) return;
  renderHeader();
  applyTheme();
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
  const views = { plan: renderPlan, places: renderPlaces, money: renderMoney, pack: renderPack, notes: renderNotes };
  const fn = views[state.view] || renderMoney;
  const y = window.scrollY;
  state.afterRender = [];
  document.getElementById('app').replaceChildren(...[demoCard(), newTripCard(), expiryCard(), fn(), addFab(), sponsorFooter(), addSheet(), state.driver ? driverOverlay() : null].flat(Infinity).filter(Boolean));
  themePop(document.getElementById('app'));
  window.scrollTo(0, y);
  state.afterRender.splice(0).forEach((fn) => fn());
  FILTERS.sync();
}

/* ---------- 沒有旅行代號：首頁介紹 / 讀取失敗 ---------- */

async function switchTrip() {
  if (!(await askOk('要離開這趟旅行，回到 JoTrip 首頁嗎？', { text: '之後用朋友給的網址就能再打開', ok: '離開' }))) return;
  CFG.forgetTrip?.();
  location.href = './';
}
async function shareTripLink() {
  const url = location.origin + location.pathname + (CFG.IS_DEMO ? '?demo' : '?trip=' + encodeURIComponent(CFG.TRIP_PARAM || ''));
  const title = state.data?.title || '旅行網頁';
  try {
    if (navigator.share) await navigator.share({ title, url });
    else { await navigator.clipboard.writeText(url); toast('已複製網址，貼到 LINE 群組就好'); }
  } catch (e) { if (e?.name !== 'AbortError') showCopy('複製這個網址分享給朋友', url); }
}

/* ---------- 分享到平台（createjotrip.com）：整理成公開的行程快照，預覽後發布 ----------
 * 只送每天的區域、主題、行程、交通，住宿是第幾天到第幾天，和美食景點；行李、日常用語、備註要使用者勾選才送。
 * 成員、記帳、航班、價格、住宿地址、確切日期、旅行代號、密碼都不送。
 * 伺服器會再整理一次（只留 Google 地圖地點連結，拿掉電話、email、訂位代號），但它不知道成員叫什麼、住哪間飯店，所以這裡先拿掉。
 * 公開代號和管理密碼只記在這支手機（不寫進旅行資料，不然同行的人都看得到管理密碼） */
const SHARE_KEY = NS + 'share';
const SHARE_AUTHOR_KEY = 'tk-share-author';
const canShare = () => !!CFG.SHARE_API && !CFG.IS_DEMO && canEdit();
const shareSaved = () => { try { const x = JSON.parse(localStorage.getItem(SHARE_KEY) || 'null'); return x?.id && x?.manage ? x : null; } catch { return null; } };
/** 公開行程頁：API 網址去掉 /api，加上 /t/代號 */
const shareSite = () => CFG.SHARE_API.replace(/\/$/, '').replace(/\/api$/, '');
const shareUrl = (id) => shareSite() + '/t/' + encodeURIComponent(id);
const isGmapLink = (l) => /^https?:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps\/|(?:www\.|maps\.)?google\.(?:com|[a-z]{2}|com?\.[a-z]{2})\/maps(?!\/dir))/i.test(l || '');

/** 拿掉成員名字和飯店（名稱、簡稱、地址、飯店的地圖連結）；count 記拿掉幾處，預覽時提醒 */
function shareScrubber(hotels) {
  const P = parsePlan();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const len = (s) => [...s].length;
  // 英文名字要整個字才算（Al 不會拿掉 Albert 的 Al）
  const pat = (s) => (/^[\x20-\x7e]+$/.test(s) ? `(?<![A-Za-z0-9])${esc(s)}(?![A-Za-z0-9])` : esc(s));
  const mk = (list) => (list.length ? new RegExp([...list].sort((a, b) => b.length - a.length).map(pat).join('|'), 'gi') : null);
  const names = [...new Set(parseMoney().names.map((n) => String(n || '').trim()).filter(Boolean))];
  const regions = P.days.map((d) => d.region?.v || '').join('\n');
  // 簡稱常常只寫地名（「淺草」「新宿」）：4 個字以內的不拿掉，區域裡有的字也不拿掉，不然「淺草寺」會變成「寺」
  const hotelTexts = hotels ? [] : [...new Set(P.stays.flatMap((s) => [s.name?.v, s.addr?.v, len(String(s.hotel?.v || '').trim()) > 4 ? s.hotel.v : ''])
    .map((x) => String(x || '').trim()).filter((x) => len(x) >= 2 && !regions.includes(x)))];
  const hotelLinks = new Set(hotels ? [] : P.stays.flatMap((s) => [s.name?.l, s.hotel?.l, s.addr?.l]).filter(Boolean));
  const reN = mk(names.filter((n) => len(n) >= 2)), reH = mk(hotelTexts);
  const count = { names: 0, hotels: 0 };
  const clean = (s) => {
    s = String(s ?? '');
    // 換成「飯店」「旅伴」，句子還讀得通（「晚上回飯店休息」「和旅伴吃早餐」）
    if (reH) s = s.replace(reH, () => (count.hotels++, '飯店'));
    if (reN) s = s.replace(reN, () => (count.names++, '旅伴'));
    return s.replace(/[ \t\u3000]{2,}/g, ' ').trim();
  };
  const link = (l) => {
    if (!l) return '';
    if (hotelLinks.has(l)) { count.hotels++; return ''; }
    return isGmapLink(l) ? l : '';
  };
  // 預設的行程名稱：名字直接拿掉（「小明家」不要變成「旅伴家」）
  const strip = (s) => (reN ? String(s ?? '').replace(reN, ' ') : String(s ?? '')).replace(/[ \t\u3000]{2,}/g, ' ').trim();
  return { clean, strip, link, count, short: names.filter((n) => len(n) < 2) };
}

/** 備註裡可以勾選的每一則：第一格當標題（有兩格以上時），其他文字是內容；連結伺服器會拿掉 */
function shareNotes() {
  return sheet('備註').rows.map((row) => (row || []).map((x) => String(x?.v || '').trim()).filter((v) => v && !/^https?:\/\/\S+$/.test(v)))
    .filter((cells) => cells.length)
    .map((cells) => ({ key: cells.join('\n'), title: cells.length > 1 ? cells[0] : '', text: (cells.length > 1 ? cells.slice(1) : cells).join('\n') }));
}
const sharePacking = () => {
  const rows = sheet('物品').rows;
  const buyCol = (rows[0] || []).findIndex((x) => x?.v === '須採購');
  return rows.map((row) => ({ cat: String(row?.[0]?.v || '').trim(), items: (row || []).slice(1).filter((x, i) => x?.v && i + 1 !== buyCol).map((x) => String(x.v)) }))
    .filter((x) => x.cat && x.items.length);
};
const sharePhrases = () => sheet('日常用語').rows.slice(1).map((row) => ({ local: row?.[0]?.v || '', en: row?.[1]?.v || '', zh: row?.[2]?.v || '', rom: row?.[3]?.v || '' }))
  .filter((p) => String(p.local).trim() || String(p.en).trim() || String(p.zh).trim());

/** 整理成平台的快照格式（v1，見 createjotrip.com README 第 6 節） */
function buildShareSnapshot(opt) {
  const P = parsePlan(), X = shareScrubber(opt.hotels);
  const stop = (x) => {
    const raw = stripDone(x?.v).trim();
    if (!raw || isUnsure(raw) || isBlankEnd(raw)) return null; // 範本的提示格（「？」「（例如…）」「起點：」）不算
    const t = X.clean(raw);
    if (!t) return null;
    const map = X.link(x.l);
    return map ? { t, map } : { t };
  };
  const days = P.days.map((d) => {
    const theme = stripDone(d.theme?.v).trim();
    return {
      region: X.clean(d.region?.v),
      theme: isUnsure(theme) ? '' : X.clean(theme),
      items: d.items.map(stop).filter(Boolean).slice(0, 60),
      // 合併好幾天的交通格（例如租車）每一天都會讀到，平台上每天都看得到
      transport: d.legs.flatMap((l) => l.ground).map((g) => (g.v ? { ...g, v: spanText(g, d) } : g)).map(stop).filter(Boolean).slice(0, 30),
    };
  });
  const stays = [];
  for (const s of P.stays) {
    let a = -1, b = -1;
    P.days.forEach((d, i) => { if (d.c >= s.s && d.c <= s.e) { if (a < 0) a = i; b = i; } });
    if (a < 0) continue;
    const o = { from: a + 1, to: b + 1 };
    const name = opt.hotels ? X.clean(s.name?.v || s.hotel?.v) : '';
    if (name) o.name = name;
    stays.push(o);
  }
  const place = (p) => {
    const o = { cat: X.clean(p.cat), region: X.clean(p.region?.v), name: X.clean(stripDone(p.name.v)), local: X.clean(p.local?.v), addr: X.clean(p.addr?.v) };
    const map = X.link(p.name.l);
    if (map) o.map = map;
    return o;
  };
  const places = parsePlaces().list;
  const snap = {
    v: 1,
    title: String(opt.title || '').trim(),
    author: String(opt.author || '').trim(),
    country: tripCountry() || '',
    month: P.days[0]?.date ? P.days[0].date.getMonth() + 1 : null,
    days, stays,
    food: places.filter((p) => p.sheet === '吃').map(place).filter((p) => p.name).slice(0, 300),
    spots: places.filter((p) => p.sheet === '景點').map(place).filter((p) => p.name).slice(0, 300),
  };
  if (opt.packing) snap.packing = sharePacking().map((c) => ({ cat: X.clean(c.cat), items: c.items.map(X.clean).filter(Boolean) })).filter((c) => c.items.length).slice(0, 40);
  if (opt.phrases) snap.phrases = sharePhrases().map((p) => ({ local: X.clean(p.local), en: X.clean(p.en), zh: X.clean(p.zh), rom: X.clean(p.rom) })).slice(0, 200);
  const picked = new Set(opt.notes || []);
  const notes = shareNotes().filter((n) => picked.has(n.key)).map((n) => ({ title: X.clean(n.title), text: X.clean(n.text) })).filter((n) => n.title || n.text);
  if (notes.length) snap.notes = notes.slice(0, 50);
  return { snap, count: X.count, short: X.short };
}

/** 呼叫平台的 API；失敗丟出可以直接給使用者看的錯誤（平台回的中文） */
async function shareApi(method, path, body, manage) {
  let res, j = null;
  try {
    res = await fetch(CFG.SHARE_API.replace(/\/$/, '') + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(manage ? { Authorization: 'Bearer ' + manage } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw Object.assign(new Error('連不上分享平台，請檢查網路再試'), { status: 0, code: 'network' }); }
  try { j = await res.json(); } catch {}
  if (!res.ok || !j?.ok) throw Object.assign(new Error(j?.error || `分享平台出了問題（${res.status}），請稍後再試`), { status: res.status, code: j?.code || '' });
  return j;
}

/** 管理碼：「代號.管理密碼」，換手機時貼上就能更新、下架 */
const shareCode = (cur) => cur.id + '.' + cur.manage;
/** 存到平台帳號：代號和密碼放在 # 後面，不會送到伺服器；平台會請使用者登入、確認 */
const shareClaimLink = (cur, cls = 'btn') => h('a', { class: cls, href: shareSite() + '/mine#claim=' + shareCode(cur), target: '_blank', rel: 'noopener noreferrer' }, '🔐 存到我的帳號');
const SHARE_CLAIM_TIP = '存到帳號之後，換手機也能下架、更新，不用記管理密碼。';

/** 貼上的管理碼（或只有管理密碼＋公開網址）→ { id, manage }；對不上回傳 null */
function parseShareCode(code, url) {
  const c = String(code || '').replace(/\s+/g, ''), u = String(url || '').trim();
  const full = /(?:^|[^A-Za-z0-9])([A-Za-z0-9]{12})\.([A-Za-z0-9]{16})(?![A-Za-z0-9])/.exec(' ' + c + ' ' + u);
  if (full) return { id: full[1], manage: full[2] };
  const pass = /^[A-Za-z0-9]{16}$/.test(c) ? c : '';
  const id = /\/t\/([A-Za-z0-9]{12})(?![A-Za-z0-9])/.exec(u)?.[1] || (/^[A-Za-z0-9]{12}$/.test(u) ? u : '');
  return pass && id ? { id, manage: pass } : null;
}

/** 「已經分享過？貼上管理碼」：跟平台確認密碼對，看過公開行程的名稱，再記在這台裝置（不會自動更新）。管理碼只記在這台裝置，不寫進旅行資料 */
async function sharePaste(why = '') {
  let got = null;
  const v = await uiDialog({
    title: '貼上管理碼',
    text: why || '發布時拿到的管理碼（代號.管理密碼）。以前只抄了管理密碼的話，下面再貼公開網址。',
    fields: [
      { name: 'code', label: '管理碼', placeholder: '代號.管理密碼' },
      { name: 'url', label: '公開網址', hint: '只有管理密碼時才要填', placeholder: shareSite() + '/t/…' },
    ],
    ok: '下一步',
    check: async (x) => {
      const k = parseShareCode(x.code, x.url);
      if (!k) return /^[A-Za-z0-9]{16}$/.test(String(x.code || '').replace(/\s+/g, '')) ? { msg: '只有管理密碼的話，請再貼公開網址', at: 'url' } : { msg: '管理碼的格式不對，請整段複製貼上', at: 'code' };
      try { got = { ...(await shareApi('GET', '/shares/' + k.id, null, k.manage)), ...k }; } catch (e) {
        if (e.code === 'bad_manage') return { msg: '管理密碼不對，或已經在平台換過新的', at: 'code' };
        if (e.code === 'not_found') return { msg: '平台上找不到這個行程，可能已經下架了', at: 'code' };
        return { msg: e.message };
      }
    },
  });
  if (!v || !got) return false;
  const sn = got.snapshot || {};
  const title = String(sn.title || '').trim() || '（沒有名稱）';
  const meta = [sn.author ? `by ${sn.author}` : '匿名', Array.isArray(sn.days) ? `${sn.days.length} 天` : ''].filter(Boolean).join(' · ');
  if (!(await askOk('是這個行程嗎？', {
    body: h('div', { class: 'share-claim' }, h('p', null, h('b', null, `「${title}」`), meta ? h('span', { class: 'muted' }, ' ' + meta) : null),
      h('p', { class: 'muted' }, '確定後記在這台裝置，之後可以更新、下架。按「更新」時，平台上的內容會整個換成這趟旅行，貼錯旅行的話請按取消。')),
    ok: '是，記下來',
  }))) return false;
  const opt = { title, author: String(sn.author || ''), hotels: false, packing: !!sn.packing?.length, phrases: !!sn.phrases?.length, notes: [] };
  localStorage.setItem(SHARE_KEY, JSON.stringify({ id: got.id, manage: got.manage, title, at: Date.now(), opt }));
  toast('已經記下平台上的行程，要更新再按「更新成現在的行程」');
  return true;
}

/** 管理密碼在平台換過了：請使用者貼新的（不刪掉這台裝置記的） */
const shareBadManage = () => sharePaste('管理密碼已經在平台換過了，請貼上新的管理碼。').then((ok) => ok && shareToPlatform());

/** 「🌏 分享到平台」：分享過就可以更新、下架 */
async function shareToPlatform() {
  if (!ensureToken(shareToPlatform)) return;
  const cur = shareSaved();
  if (cur) {
    const act = await uiDialog({
      title: '這趟旅行已經分享到平台',
      text: `「${cur.title}」`,
      body: (close) => h('div', { class: 'share-acts' },
        h('a', { class: 'btn', href: shareUrl(cur.id), target: '_blank', rel: 'noopener' }, '👀 打開公開頁'),
        h('button', { type: 'button', class: 'btn primary-btn', onclick: () => close('update') }, '🔄 更新成現在的行程'),
        shareClaimLink(cur),
        h('button', { type: 'button', class: 'btn', onclick: () => close('pass') }, '🔑 看管理碼'),
        h('button', { type: 'button', class: 'btn danger', onclick: () => close('delete') }, '🗑️ 從平台下架'),
        h('p', { class: 'muted share-tip' }, SHARE_CLAIM_TIP)),
      ok: '關閉', cancel: '',
    });
    if (act === 'pass') return showCopy('管理碼（換手機時貼上，就能更新、下架）', shareCode(cur));
    if (act === 'delete') return shareDelete(cur);
    if (act !== 'update') return;
  }
  const notes = shareNotes();
  const keep = new Set(cur?.opt?.notes || []);
  let opt = {
    title: cur?.title || shareScrubber(true).strip(state.data?.title || ''),
    author: cur ? cur.opt?.author || '' : localStorage.getItem(SHARE_AUTHOR_KEY) || '',
    hotels: !!cur?.opt?.hotels,
    packing: cur?.opt ? !!cur.opt.packing : true,
    phrases: cur?.opt ? !!cur.opt.phrases : true,
    notes: notes.filter((n) => keep.has(n.key)).map((n) => n.key),
  };
  for (;;) {
    let built = null, preview = null;
    const form = shareForm(opt, notes);
    const go = await uiDialog({
      title: cur ? '更新平台上的行程' : '分享到 createjotrip.com',
      text: '其他人可以看、收藏，也能複製到自己的旅行。',
      // 這台裝置沒記過：可能是換了手機、清了資料，給貼管理碼的入口
      body: cur ? form.el : (close) => [h('button', { type: 'button', class: 'share-paste', onclick: () => close('paste') }, '已經分享過？貼上管理碼'), form.el],
      ok: '下一步：預覽',
      check: async () => {
        opt = form.read();
        if (!opt.title) return { msg: '請填行程名稱' };
        built = buildShareSnapshot(opt);
        try { preview = (await shareApi('POST', '/shares/preview', { snapshot: built.snap })).snapshot; } catch (e) { return { msg: e.message }; }
      },
    });
    if (go === 'paste') { if (await sharePaste()) return shareToPlatform(); continue; }
    if (!go) return;
    localStorage.setItem(SHARE_AUTHOR_KEY, opt.author);
    let res = null, badManage = false;
    const ok = await uiDialog({
      title: '預覽：發布後任何人都看得到',
      // 發布按鈕上面：同意平台的條款（新分頁開，預覽不會不見）
      body: [sharePreview(preview, built), h('p', { class: 'share-terms' }, (cur ? '更新' : '發布') + '就表示同意',
        h('a', { href: shareSite() + '/terms', target: '_blank', rel: 'noopener' }, '使用條款'), '和',
        h('a', { href: shareSite() + '/privacy', target: '_blank', rel: 'noopener' }, '隱私說明'))],
      ok: cur ? '更新' : '發布', cancel: '回去修改',
      check: async () => {
        try {
          res = cur ? await shareApi('PUT', '/shares/' + cur.id, { snapshot: built.snap }, cur.manage)
            : await shareApi('POST', '/shares', { snapshot: built.snap });
        } catch (e) {
          if (cur && e.code === 'not_found') { localStorage.removeItem(SHARE_KEY); return { msg: '平台上已經沒有這份行程了（可能已經下架），請關掉再按一次「分享到平台」重新發布' }; }
          if (cur && e.code === 'bad_manage') { badManage = true; return; } // 關掉預覽，請使用者貼新的管理碼
          return { msg: e.message };
        }
      },
    });
    if (badManage) return shareBadManage();
    if (!ok) continue; // 回去修改：剛才填的都留著
    const saved = { id: cur?.id || res.id, manage: cur?.manage || res.manage, title: preview.title, at: Date.now(), opt };
    localStorage.setItem(SHARE_KEY, JSON.stringify(saved));
    if (cur) return toast('已更新平台上的行程');
    await uiDialog({
      title: '🎉 已經分享到平台',
      body: h('div', { class: 'share-done' },
        h('a', { class: 'btn primary-btn', href: shareUrl(saved.id), target: '_blank', rel: 'noopener' }, '👀 打開公開頁'),
        shareClaimLink(saved),
        h('p', { class: 'muted share-tip' }, SHARE_CLAIM_TIP),
        h('p', null, '不想登入的話，請把下面的管理碼另外存起來。已經記在這支手機，但換手機、清掉瀏覽器資料就不見了，也沒辦法找回；換手機時在「分享到 createjotrip.com」貼上，就能更新、下架。')),
      input: true, value: shareCode(saved), readonly: true, ok: '我存好了', cancel: '',
    });
    return;
  }
}

/** 第一步：名稱、暱稱、要一起公開哪些 */
function shareForm(opt, notes) {
  const title = h('input', { class: 'in', maxlength: 60, autocomplete: 'off' });
  const author = h('input', { class: 'in', maxlength: 20, autocomplete: 'off', placeholder: '不填就是匿名' });
  title.value = opt.title; author.value = opt.author;
  const box = (on, label, hint) => {
    const el = h('input', { type: 'checkbox' });
    el.checked = !!on;
    return { el, wrap: h('label', { class: 'check' }, el, h('span', null, label, hint ? h('small', { class: 'muted' }, ' ' + hint) : null)) };
  };
  const hasPack = sharePacking().length, hasPhr = sharePhrases().length;
  const hotels = box(opt.hotels, '飯店名稱', '（預設不公開）');
  const packing = hasPack ? box(opt.packing, '行李清單') : null;
  const phrases = hasPhr ? box(opt.phrases, '日常用語') : null;
  const picked = new Set(opt.notes);
  const noteBoxes = notes.map((n) => ({ n, ...box(picked.has(n.key), n.key.replace(/\n/g, '：').slice(0, 40) + (n.key.length > 40 ? '…' : '')) }));
  const el = h('div', { class: 'share-form' },
    h('label', { class: 'ui-field' }, h('span', null, '行程名稱', h('small', null, '會公開，別寫成員名字')), title),
    h('label', { class: 'ui-field' }, h('span', null, '你的暱稱', h('small', null, '選填')), author),
    h('div', { class: 'share-picks' }, h('b', null, '一起公開：'), hotels.wrap, packing?.wrap, phrases?.wrap),
    noteBoxes.length ? h('div', { class: 'share-picks' }, h('b', null, '備註（勾選要公開的）：'), noteBoxes.map((x) => x.wrap)) : null,
    h('p', { class: 'muted share-no' }, '不會公開：成員名字、記帳、航班、價格、住宿地址、確切日期和這趟旅行的網址。'));
  // 打開時從最上面看起（對話框會先把游標放在按鈕上、捲到最下面）；不自動跳鍵盤，名稱多半不用改
  setTimeout(() => { const box = el.closest('.ui-dialog-box'); if (box) box.scrollTop = 0; });
  return {
    el,
    read: () => ({
      title: title.value.trim(), author: author.value.trim(), hotels: hotels.el.checked,
      packing: !!packing?.el.checked, phrases: !!phrases?.el.checked,
      notes: noteBoxes.filter((x) => x.el.checked).map((x) => x.n.key),
    }),
  };
}

/** 第二步：平台整理過的樣子（伺服器回傳的那份），加上自動拿掉了什麼 */
function sharePreview(s, built) {
  const { count, short } = built;
  const warn = ['請從頭到尾看一次，有不想公開的內容就「回去修改」，或先在行程裡改掉。'];
  if (count.names) warn.push(`${count.names} 處成員名字換成了「旅伴」。`);
  if (count.hotels) warn.push(`${count.hotels} 處飯店名稱、地址換成了「飯店」，或拿掉了飯店的地圖連結。`);
  if (short.length) warn.push(`成員「${short.join('」「')}」的名字只有一個字，沒辦法自動拿掉，請自己檢查。`);
  const pin = (x) => (x.map ? h('a', { href: x.map, target: '_blank', rel: 'noopener' }, x.t) : x.t);
  const meta = [s.author ? `by ${s.author}` : '匿名', `${s.days.length} 天`, s.month ? `${s.month} 月出發` : '', s.country ? (PREP[s.country]?.[0] || s.country) : ''].filter(Boolean).join(' · ');
  const more = (label, n, list) => (n ? h('details', { class: 'share-more' }, h('summary', null, `${label}（${n}）`), list) : null);
  const stayText = (x) => `${x.from === x.to ? `Day ${x.from}` : `Day ${x.from}–${x.to}`}　${x.area || ''}${x.name ? '　' + x.name : ''}`;
  return h('div', { class: 'share-preview' },
    h('div', { class: 'share-warn' }, warn.map((t) => h('p', null, t))),
    h('h4', null, s.title), h('p', { class: 'muted' }, meta),
    s.days.map((d, i) => h('section', { class: 'share-day' },
      h('h5', null, `Day ${i + 1}`, d.region ? h('span', null, d.region) : null),
      d.theme ? h('p', { class: 'share-theme' }, d.theme) : null,
      d.transport.length ? h('ul', { class: 'share-tr' }, d.transport.map((x) => h('li', null, pin(x)))) : null,
      d.items.length ? h('ul', null, d.items.map((x) => h('li', null, pin(x)))) : null)),
    s.stays.length ? h('section', { class: 'share-day' }, h('h5', null, '🏨 住宿'), h('ul', null, s.stays.map((x) => h('li', null, stayText(x))))) : null,
    more('🍜 美食', s.food.length, h('ul', null, s.food.map((p) => h('li', null, pin({ t: p.name, map: p.map }), p.region ? h('small', { class: 'muted' }, ' ' + p.region) : null)))),
    more('📍 景點', s.spots.length, h('ul', null, s.spots.map((p) => h('li', null, pin({ t: p.name, map: p.map }), p.region ? h('small', { class: 'muted' }, ' ' + p.region) : null)))),
    more('🧳 行李清單', s.packing?.length || 0, h('ul', null, (s.packing || []).map((c) => h('li', null, h('b', null, c.cat), '：', c.items.join('、'))))),
    more('💬 日常用語', s.phrases?.length || 0, h('ul', null, (s.phrases || []).map((p) => h('li', null, [p.zh, p.local, p.rom, p.en].filter(Boolean).join('｜'))))),
    more('📝 備註', s.notes?.length || 0, h('ul', null, (s.notes || []).map((n) => h('li', null, n.title ? h('b', null, n.title + '：') : null, n.text)))));
}

async function shareDelete(cur) {
  if (!(await askOk('從平台下架？', { text: `「${cur.title}」會從平台上刪掉，收藏的人也看不到了，救不回來。你自己的旅行不會受影響。`, ok: '下架', danger: true }))) return;
  try { await shareApi('DELETE', '/shares/' + cur.id, null, cur.manage); } catch (e) {
    if (e.code === 'bad_manage') return shareBadManage();
    if (e.code !== 'not_found') return toast(e.message, 5000);
  }
  localStorage.removeItem(SHARE_KEY);
  toast('已經從平台下架');
}

/** 貼上的東西 → 旅行代號：可以是整個網站網址（?trip=）、/exec 網址，或部署 ID */
function parseTripInput(v) {
  v = String(v || '').trim();
  try { const u = new URL(v); if (u.searchParams.get('trip')) return u.searchParams.get('trip'); } catch {}
  if (/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,}\/exec\/?$/.test(v)) return v.replace(/\/$/, '');
  if (/^[\w-]{20,}$/.test(v)) return v;
  return '';
}
const openTrip = (t) => { location.href = './?trip=' + encodeURIComponent(t); };

/** 每一頁最下方的贊助連結（config.js 的 SPONSOR_URL 有填才顯示） */
function sponsorFooter() {
  if (!/^https:\/\//.test(CFG.SPONSOR_URL || '')) return null;
  return h('footer', { class: 'sponsor' },
    h('a', { href: CFG.SPONSOR_URL, target: '_blank', rel: 'noopener' }, CFG.SPONSOR_TEXT || '☕ 贊助 JoTrip'));
}

/** 範例旅行（?demo）：每一頁最上面提醒改了不會存 */
function demoCard() {
  if (!CFG.IS_DEMO) return null;
  return h('section', { class: 'demo-card' },
    h('span', null, '👀 這是範例旅行：隨便改、打勾、記帳都可以，重新整理就恢復原狀'),
    h('a', { href: './?new' }, '建立自己的旅行 →'));
}

/** 剛建好的旅行：最上面顯示分享卡片，直到按關閉 */
function newTripCard() {
  let flag = '';
  try { flag = sessionStorage.getItem('tk-new'); } catch {}
  if (!flag || flag !== CFG.TRIP_ID) return null;
  const close = () => { try { sessionStorage.removeItem('tk-new'); } catch {} render(); };
  return h('section', { class: 'card new-trip' },
    h('h2', null, '🎉 旅行建好了！'),
    h('p', null, '把網址傳到 LINE 群組，大家就能一起看行程、記帳。編輯密碼記得私下告訴朋友。'),
    h('p', { class: 'muted' }, '按右上角 ✏️ 就能開始填行程、住宿、美食景點、交通方式；記帳直接按「＋ 記一筆」。'),
    h('div', { class: 'land-row' },
      h('button', { class: 'btn primary-btn', onclick: shareTripLink }, '🔗 分享網址'),
      h('button', { class: 'btn', onclick: close }, '知道了')));
}

/* ---------- Cloudflare 版：旅程結束後自動刪除的提醒 ---------- */

const ymd = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d); };
function expiryInfo() {
  const x = state.data;
  if (CFG.BACKEND !== 'cf' || !x?.expires) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const del = ymd(x.expires);
  return { del, left: Math.round((del - today) / 864e5), ended: today > ymd(x.end), keep: x.keepDays || 30 };
}
/** 「更多」頁最下面：一直顯示會在哪天刪除 */
function expiryNote() {
  const e = expiryInfo();
  if (!e) return null;
  return h('p', { class: 'expiry-note muted' }, `🗓️ 這趟旅行會在 ${e.del.getFullYear()}/${md(e.del)} 自動刪除（旅程最後一天過後 ${e.keep} 天）。改了旅行日期，刪除日也會跟著改。`);
}
/** 旅程結束後：每一頁最上面提醒下載備份 */
function expiryCard() {
  const e = expiryInfo();
  if (!e || !e.ended) return null;
  let hidden = '';
  try { hidden = sessionStorage.getItem(NS + 'expiry-hide'); } catch {}
  if (hidden) return null;
  return h('section', { class: 'card new-trip expiry' },
    h('h2', null, '👋 旅程結束了'),
    h('p', null, e.left > 0 ? `這趟旅行會在 ${md(e.del)} 自動刪除（還有 ${e.left} 天）。想留著記帳和行程，記得先下載備份。` : '這趟旅行今天會被自動刪除，想留著請馬上下載備份。'),
    h('div', { class: 'land-row' },
      h('button', { class: 'btn primary-btn', onclick: downloadBackup }, '⬇️ 下載備份'),
      h('button', { class: 'btn', onclick: () => { try { sessionStorage.setItem(NS + 'expiry-hide', '1'); } catch {} render(); } }, '知道了')));
}

function downloadBackup() {
  if (!state.data) return;
  const blob = new Blob([JSON.stringify(state.data, null, 1)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${(state.data.title || 'trip').replace(/[\\/:*?"<>|]/g, '')}-${todayIso()}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** 改旅行名稱（Google 版是改試算表的檔名；舊的 WebApi.gs 不支援，kit 5 才有） */
const canRename = () => CFG.BACKEND === 'cf' || (state.data?.kit || 0) >= 5;
async function renameTrip() {
  if (!ensureToken(renameTrip)) return;
  await load(true, true).catch(() => {}); // 先拿最新的：別人可能剛改過
  const old = state.data?.title || '';
  const v = await askText('改旅行名稱', { value: old, ok: '更改', text: '大家打開都會看到新的名稱，網址不會變。' + say('試算表的檔名也會一起改。', '') });
  if (v === null) return;
  const name = v.trim().replace(/\s+/g, ' ');
  if (name === old) return;
  if (!name || name.length > 60) return toast('旅行名稱要 1～60 個字，沒有更改', 4000);
  queueOps([{ op: 'title', v: name, old }], { now: true, reload: true });
  toast('更改名稱中…');
}

/* ---------- 改日期、加減天數（Google 版要 kit 6；舊的直接改試算表第 1 列） ---------- */

const canDays = () => CFG.BACKEND === 'cf' || (state.data?.kit || 0) >= 6;

/** 這天還有什麼（拿掉之前要先清空）；區域不算。伺服器也會檢查一次（ops.js 的 daysOp） */
function dayLeft(P, d) {
  const out = [];
  P.flights.filter((f) => f.a === d.c).forEach((f) => out.push('航班 ' + (f.dep[0]?.v || '')));
  d.legs.forEach((l) => [...l.ground, l.price].forEach((x) => { if (x?.v && x.c === d.c) out.push('交通 ' + x.v); }));
  if (d.stay?.s === d.c) out.push('住宿 ' + (d.stay.name.v || ''));
  if (d.theme?.v) out.push('主題 ' + d.theme.v);
  d.items.forEach((x) => out.push(stripDone(x.v)));
  return out;
}

async function editDays() {
  if (!ensureToken(editDays)) return;
  await load(true, true).catch(() => {}); // 先拿最新的：別人可能剛改過
  const P = parsePlan();
  if (!P.days.length) return toast('行程表第 1 列找不到日期');
  // 試算表裡可能自己改過：日期不連續就不知道要怎麼移
  if (P.days.some((d, i) => d.c !== i + 1 || !sameDay(d.date, addDay(P.days[0].date, i)))) return askOk('日期不是連續的', { ok: '知道了', cancel: '', text: '行程表第 1 列的日期要從 B 欄開始、一天一欄連續排，才能在網頁上改。請先在試算表改好。' });
  const n0 = P.days.length, s0 = todayIso(P.days[0].date);
  const start = h('input', { type: 'date', class: 'in', 'aria-label': '出發日', min: '2000-01-01', max: '2099-12-31' });
  start.value = s0;
  const days = h('select', { class: 'in', 'aria-label': '天數' }, Array.from({ length: 60 }, (_, i) => h('option', { value: i + 1 }, `${i + 1} 天${i ? ` ${i} 夜` : ''}`)));
  days.value = String(n0);
  const info = h('p', { class: 'days-info' });
  const label = (d) => `${d.getFullYear()}/${md(d)}（${WEEK[d.getDay()]}）`;
  const upd = () => {
    const a = ymd(start.value), n = +days.value;
    if (isNaN(a)) return info.replaceChildren('請選出發日');
    const notes = [];
    if (start.value !== s0) notes.push('每天的行程、住宿、航班會跟著整趟一起移動。航班時間、訂房日期記得自己確認；記帳的日期不會動。');
    const y0 = String(P.days[0].date.getFullYear());
    if (String(a.getFullYear()) !== y0 && (state.data.title || '').includes(y0)) notes.push(`旅行名稱裡的「${y0}」不會跟著改，要自己改。`);
    if (n > n0) notes.push(`最後面加 ${n - n0} 天。` + (P.flights.some((f) => f.a === P.days.at(-1).c) ? '回程航班會留在原本那天，要自己改到新的最後一天。' : ''));
    if (n < n0) {
      const cut = P.days[n].c, last = P.days[n - 1].c;
      notes.push(`拿掉最後 ${n0 - n} 天。`);
      P.stays.filter((s) => s.s < cut && s.e >= last && s.e > s.s).forEach((s) => notes.push(`「${s.name.v || '住宿'}」會改成住 ${Math.max(1, last - s.s)} 晚。`));
    }
    info.replaceChildren(h('b', null, `${label(a)} ～ ${label(addDay(a, n - 1))}`), ...notes.flatMap((x) => [h('br'), x]));
  };
  start.addEventListener('input', upd); days.addEventListener('change', upd); upd();
  const ok = await uiDialog({ title: '改日期、加減天數', ok: '更改', body: h('div', { class: 'members' },
    h('label', { class: 'ui-field' }, h('span', null, '出發日'), start), h('label', { class: 'ui-field' }, h('span', null, '天數', h('small', null, '從最後面加減')), days), info) });
  if (ok !== true) return;
  const n = +days.value;
  if (isNaN(ymd(start.value))) return toast('請選出發日，沒有更改');
  if (start.value === s0 && n === n0) return;
  const left = P.days.slice(n).map((d) => [d, dayLeft(P, d)]).filter(([, l]) => l.length);
  if (left.length) {
    return askOk('還不能減天數', { ok: '知道了', cancel: '', text: '要拿掉的日子還有內容，請先移走或刪掉：\n' + left.slice(0, 5).map(([d, l]) => `・${md(d.date)}：${l.slice(0, 3).join('、')}${l.length > 3 ? `…共 ${l.length} 項` : ''}`).join('\n') + (left.length > 5 ? `\n…共 ${left.length} 天` : '') });
  }
  queueOps([{ op: 'days', sheet: '行程表', dates: P.days.map((d) => todayIso(d.date)), start: start.value, days: n }], { now: true, reload: true });
  toast('更改日期中…');
}

/* ---------- 改成員名字、加減成員（Google 版要 kit 6；舊的直接在試算表的「記帳」分頁改） ---------- */

const canMembers = () => CFG.BACKEND === 'cf' || (state.data?.kit || 0) >= 6;

/** 把文字裡的某位成員換成新名字（航班的 👤）。比對規則跟 namesIn 一樣，長的名字先比 */
function renameIn(text, names, i, to) {
  const edge = '[\\p{Script=Latin}\\d]';
  const order = names.map((n, k) => [String(n).trim(), k]).filter(([n]) => n).sort((a, b) => b[0].length - a[0].length);
  const re = new RegExp(order.map(([n]) => (/^[\p{Script=Latin}\d]/u.test(n) ? `(^|(?!${edge}).)` : '()')
    + '(' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')' + (/[\p{Script=Latin}\d]$/u.test(n) ? `(?!${edge})` : '')).join('|'), 'giu');
  return String(text).replace(re, (m, ...g) => {
    const k = order.findIndex((_, j) => g[j * 2 + 1] !== undefined);
    return order[k][1] === i ? g[k * 2] + to : m;
  });
}
/** 航班裡寫了這個人的格子：👤 那格，和舊寫法（航空公司、航班號碼的括號裡） */
function flightCells(names, i) {
  const out = new Map();
  for (const f of parsePlan().flights) {
    if (f.who?.v && namesIn(f.who.v, names).includes(i)) out.set(f.who.r + ',' + f.who.c, [f.who, (to) => renameIn(f.who.v, names, i, to)]);
    for (const x of [f.dep[0], f.arr[0]]) {
      const IN = /([（(])([^（()）]*)([)）])/g;
      if (x?.v && [...x.v.matchAll(IN)].some((m) => namesIn(m[2], names).includes(i))) {
        out.set(x.r + ',' + x.c, [x, (to) => x.v.replace(IN, (_, a, b, c) => a + renameIn(b, names, i, to) + c)]);
      }
    }
  }
  return [...out.values()];
}

async function editMembers() {
  if (!ensureToken(editMembers)) return;
  await load(true, true).catch(() => {}); // 先拿最新的：別人可能剛改過成員
  const { names } = parseMoney();
  const pick = await uiDialog({ title: '成員', ok: '關閉', cancel: '', text: '有人換成別人的話，直接改名字就好，記過的帳會跟著換。',
    body: (close) => h('div', { class: 'members' },
      names.map((n, i) => h('div', { class: 'member' }, h('b', { translate: 'no' }, n),
        h('button', { type: 'button', class: 'btn', 'aria-label': `改「${n}」的名字`, onclick: () => close({ act: 'rename', i }) }, '改名字'),
        names.length > 1 ? h('button', { type: 'button', class: 'btn', 'aria-label': `移除「${n}」`, onclick: () => close({ act: 'remove', i }) }, '移除') : null)),
      names.length < 8 ? h('button', { type: 'button', class: 'add-sec', onclick: () => close({ act: 'add' }) }, '＋ 加一位成員') : h('small', { class: 'muted' }, '最多 8 位成員')) });
  if (pick?.act === 'rename') return renameMember(names, pick.i);
  if (pick?.act === 'remove') return removeMember(names, pick.i);
  if (pick?.act === 'add') return addMember(names);
}

const memberOp = (op) => {
  queueOps([{ op: 'member', sheet: '記帳', ...op }], { now: true, reload: true });
  toast('更新成員中…');
};
/** 名字可不可以用（伺服器也會檢查一次，規則在 ops.js 的 memberOp） */
function memberNameError(name, names, i = -1) {
  if (!name) return '請填名字';
  if (name.length > 20) return '名字最多 20 個字';
  if (/[,，、/;；()（）]/.test(name)) return '名字不能有逗號、頓號、斜線、分號、括號';
  if (CFG.BACKEND !== 'cf' && /\s/.test(name)) return '名字中間不能有空白'; // 試算表的分攤公式用空白分開名字
  if (/^(total|分攤)$/i.test(name)) return `不能用「${name}」當名字`;
  if (names.some((n, k) => k !== i && n.toLowerCase() === name.toLowerCase())) return `已經有「${name}」了`;
  return '';
}
const cleanName = (v) => v.trim().replace(/\s+/g, ' ');

async function renameMember(names, i) {
  const v = await askText(`「${names[i]}」改成`, { value: names[i], ok: '改名字', text: '記過的帳、分攤、航班的 👤 會一起改。' });
  if (v === null) return;
  const name = cleanName(v);
  if (name === names[i]) return;
  const err = memberNameError(name, names, i);
  if (err) return toast(err + '，沒有更改', 4000);
  memberOp({ act: 'rename', names, i, name, cells: flightCells(names, i).map(([x, to]) => ({ row: x.r + 1, col: x.c + 1, old: x.v, v: to(name) })) });
}

async function addMember(names) {
  const inp = h('input', { class: 'in', placeholder: '名字', 'aria-label': '新成員的名字', autocomplete: 'off' });
  const M = parseMoney();
  const old = M.items.filter((it) => it.parts.length === names.length);
  const radio = (v, label, small) => h('label', { class: 'member-opt' }, h('input', { type: 'radio', name: 'member-share', value: v, checked: v === 'no' || null }), h('span', null, label, h('small', null, small)));
  const body = h('div', { class: 'members' }, inp, old.length ? [h('p', null, `之前有 ${old.length} 筆大家平分的帳，新成員要分攤嗎？`),
    radio('no', '不用', '維持原本的人平分，從現在開始記的帳才分'), radio('yes', '一起分', '每個人要付的會重新算')] : null);
  const done = uiDialog({ title: '加一位成員', ok: '加入', body });
  inp.focus();
  if ((await done) !== true) return;
  const name = cleanName(inp.value), err = memberNameError(name, names);
  if (err) return toast(err + '，沒有加入', 4000);
  memberOp({ act: 'add', names, name, share: body.querySelector('[name=member-share]:checked')?.value === 'yes' });
}

async function removeMember(names, i) {
  const n = names[i], M = parseMoney();
  const used = M.items.filter((it) => it.paid[i].v.trim() && num(it.paid[i].v) !== 0 || (it.parts.length < names.length && it.parts.includes(i)));
  const fl = flightCells(names, i);
  if (used.length || fl.length) {
    const list = [...used.slice(0, 5).map((it) => '・' + it.item.v), used.length > 5 ? `…共 ${used.length} 筆` : '', fl.length ? '・航班的 👤' : ''].filter(Boolean).join('\n');
    return askOk(`還不能移除「${n}」`, { ok: '知道了', cancel: '', text: `這些還寫著「${n}」，要先改掉或刪除：\n${list}\n\n如果是換別人去，用「改名字」就好。` });
  }
  const all = M.items.filter((it) => it.parts.length === names.length && it.total);
  if (!(await askOk(`移除「${n}」？`, { ok: '移除', danger: true, text: all.length ? `有 ${all.length} 筆大家平分的帳，會改成剩下的 ${names.length - 1} 個人平分。` : '沒有任何帳寫到這個人。' }))) return;
  memberOp({ act: 'remove', names, i });
}

/** 換編輯密碼（Google 版要 WebApi.gs KIT 7；忘記舊密碼可以從試算表選單「🧳 旅行網頁 → 更改編輯密碼」改） */
const canPassword = () => !CFG.IS_DEMO && (CFG.BACKEND === 'cf' || (state.data?.kit || 0) >= 7);
async function changePassword() {
  await uiDialog({ title: '更改編輯密碼', ok: '更改', text: '改了之後，朋友下次記帳或修改時要輸入新密碼。' + say('忘記現在的密碼，可以從試算表上方選單「🧳 旅行網頁 → 更改編輯密碼」改。', ''), fields: [
    { name: 'old', label: '現在的密碼', type: 'password' },
    { name: 'pw', label: '新密碼', type: 'password', hint: '4～40 個字' },
    { name: 'again', label: '再輸入一次新密碼', type: 'password' }], check: sendPassword });
}
async function sendPassword(r) {
  const old = r.old.trim(), pw = r.pw.trim();
  if (!old) return { msg: '請輸入現在的密碼', at: 'old' };
  if (pw.length < 4 || pw.length > 40) return { msg: '新密碼要 4～40 個字', at: 'pw' };
  if (pw !== r.again.trim()) return { msg: '兩次輸入的新密碼不一樣', at: 'again' };
  try {
    const j = await (await fetch(CFG.APPS_SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: old, action: 'password', password: pw }) })).json();
    if (!j.changed) return { msg: j.auth === false && /錯誤/.test(j.error) ? '現在的密碼不對，沒有更改' : j.error || '更改失敗', at: 'old' };
    localStorage.setItem(TOKEN_KEY, pw);
    toast('✅ 編輯密碼改好了，記得告訴朋友', 4000);
  } catch (e) { toast('不確定有沒有改成功，請用新密碼試試看（' + e.message + '）', 6000); }
}

async function deleteTrip() {
  // 分享到平台過（這台裝置有記）：問要不要一起下架。刪除成功後 NS 開頭的都會清掉，管理碼也會不見
  const share = shareSaved();
  const off = share ? h('input', { type: 'checkbox', checked: true }) : null;
  if (!(await askOk('確定要刪除整趟旅行嗎？', {
    text: '行程、記帳全部會不見，所有人都打不開，而且救不回來。建議先按「下載備份」。',
    body: share
      ? h('div', { class: 'share-claim' }, h('p', null, `這趟旅行也公開在 createjotrip.com（「${share.title}」）。`),
        h('label', { class: 'check' }, off, h('span', null, '一起從 createjotrip.com 下架')))
      : CFG.SHARE_API ? h('p', { class: 'muted' }, '分享到 createjotrip.com 過的話，平台上的行程不會跟著刪，要另外下架。') : null,
    ok: '刪除', danger: true,
  }))) return;
  const takeDown = !!off?.checked;
  const pw = await askText('請輸入編輯密碼確認刪除', { type: 'password', placeholder: '編輯密碼', ok: '刪除', danger: true });
  if (!pw) return;
  let j;
  try {
    j = await (await fetch(CFG.APPS_SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: pw, action: 'delete' }) })).json();
  } catch (e) { return toast('刪除失敗：' + e.message); }
  if (!j.deleted) return toast(j.error || '刪除失敗'); // 旅行沒刪成：平台上的也不動
  // 旅行真的刪了，才從平台下架
  let left = share && !takeDown ? 'keep' : '';
  if (share && takeDown) {
    try { await shareApi('DELETE', '/shares/' + share.id, null, share.manage); } catch (e) { if (e.code !== 'not_found') left = e.message; }
  }
  Object.keys(localStorage).filter((k) => k.startsWith(NS)).forEach((k) => localStorage.removeItem(k));
  CFG.forgetTrip?.();
  if (left) {
    // 平台上還有：管理碼給使用者存起來，關掉才回首頁
    await uiDialog({
      title: left === 'keep' ? '已刪除這趟旅行，平台上的還在' : '已刪除這趟旅行，但平台上的還沒下架',
      body: h('div', { class: 'share-done' },
        h('p', null, left === 'keep' ? '平台上的行程留著。之後要更新或下架，需要下面的管理碼（這台裝置不會再記得），或先存到帳號。'
          : `從 createjotrip.com 下架沒成功（${left}）。請複製下面的管理碼，到 createjotrip.com 的「我的行程」登入後貼上再下架。`),
        shareClaimLink(share)),
      input: true, value: shareCode(share), readonly: true, ok: '我存好了', cancel: '',
    });
    location.href = './';
    return;
  }
  toast(share ? '已刪除這趟旅行，也從 createjotrip.com 下架了' : '已刪除這趟旅行');
  setTimeout(() => { location.href = './'; }, 1200);
}

/** 自動產生旅行名稱：「京都市」+ 2027/4/3 →「🌸2027 京都之旅」（季節符號看出發月份） */
function autoTitle(region, startIso) {
  const short = (p) => p.replace(/^(日本|韓國|南韓|泰國|中國|台灣|臺灣)\s*(?=\S)/, '').replace(/^北海道\s*(?=\S)/, '')
    .replace(/^東京都$/, '東京').replace(/^(.{2,})[市縣县]$/, '$1');
  const parts = [...new Set(String(region || '').split(/->|→|、|,|，|\//).map((x) => short(x.trim())).filter(Boolean))];
  if (!parts.length) return '';
  const d = new Date(startIso + 'T00:00');
  if (isNaN(d)) return `${parts.join('・')}之旅`;
  const m = d.getMonth() + 1;
  const emoji = m >= 3 && m <= 5 ? '🌸' : m >= 6 && m <= 8 ? '🏖️' : m >= 9 && m <= 11 ? '🍁' : '❄️';
  return `${emoji}${d.getFullYear()} ${parts.join('・')}之旅`;
}

/** 首頁的「建立旅行」表單（Cloudflare 版） */
/** 建立旅行的記帳貨幣預設：看手機的時區（人在哪裡；瀏覽器語言不準，很多台灣人用英文介面），認不出來就是台幣 */
const TZ_CUR = [
  [/^Asia\/(Taipei)$/, 'TWD'], [/^Asia\/Hong_Kong$/, 'HKD'], [/^Asia\/Macau$/, 'MOP'], [/^Asia\/(Shanghai|Chongqing|Harbin|Urumqi)$/, 'CNY'],
  [/^Asia\/Singapore$/, 'SGD'], [/^Asia\/(Kuala_Lumpur|Kuching)$/, 'MYR'], [/^Asia\/Tokyo$/, 'JPY'], [/^Asia\/Seoul$/, 'KRW'],
  [/^Asia\/Bangkok$/, 'THB'], [/^Asia\/Manila$/, 'PHP'], [/^Asia\/(Jakarta|Makassar|Jayapura|Pontianak)$/, 'IDR'], [/^Asia\/(Ho_Chi_Minh|Saigon)$/, 'VND'],
  [/^Asia\/(Kolkata|Calcutta)$/, 'INR'], [/^Australia\//, 'AUD'], [/^Pacific\/(Auckland|Chatham)$/, 'NZD'],
  [/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Montreal)$/, 'CAD'], [/^America\/(Mexico_City|Cancun|Tijuana|Monterrey)$/, 'MXN'],
  [/^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana\/.*|Kentucky\/.*)|Pacific\/Honolulu)$/, 'USD'],
  [/^Europe\/(London|Belfast)$/, 'GBP'], [/^Europe\/(Zurich)$/, 'CHF'], [/^Europe\/Stockholm$/, 'SEK'], [/^Europe\/Oslo$/, 'NOK'],
  [/^Europe\/Copenhagen$/, 'DKK'], [/^Atlantic\/Reykjavik$/, 'ISK'], [/^Europe\/Prague$/, 'CZK'], [/^Europe\/Budapest$/, 'HUF'],
  [/^Europe\/Warsaw$/, 'PLN'], [/^Europe\/Istanbul$/, 'TRY'], [/^Asia\/Dubai$/, 'AED'],
  [/^Europe\/(Paris|Berlin|Madrid|Rome|Amsterdam|Brussels|Vienna|Dublin|Lisbon|Athens|Helsinki|Luxembourg|Bratislava|Ljubljana|Tallinn|Riga|Vilnius|Valletta|Zagreb)$/, 'EUR'],
];
function guessHomeCode() {
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {}
  return TZ_CUR.find(([re]) => re.test(tz))?.[1] || 'TWD';
}

function createTripForm() {
  const start = new Date(); start.setDate(start.getDate() + 30);
  const f = (name, label, attrs = {}, hint) => h('label', { class: 'cf-field' }, h('span', null, label, hint ? h('small', null, hint) : null),
    h(attrs.tag || 'input', { class: 'in', name, ...attrs, tag: undefined }));
  const form = h('form', { class: 'cf-form' },
    f('region', '要去哪裡', { required: true, maxlength: 80, placeholder: '例如：京都市、首爾、曼谷' }, '城市名稱，查天氣、地圖、匯率用'),
    h('span', { class: 'cf-label' }, '旅行日期'),
    // 日期：自己畫的日曆，先點出發日、再點回程日，點完自動收起來（不用按系統日曆的「完成」）
    h('input', { type: 'hidden', name: 'start', value: todayIso(start) }),
    h('input', { type: 'hidden', name: 'end', value: todayIso(addDay(start, 4)) }),
    h('div', { class: 'cf-dates' },
      h('button', { type: 'button', class: 'cf-date', 'data-pick': 'start' }, h('small', null, '出發日'), h('b')),
      h('span', { class: 'cf-arrow' }, '→'),
      h('button', { type: 'button', class: 'cf-date', 'data-pick': 'end' }, h('small', null, '回程日'), h('b'))),
    h('div', { class: 'cal', hidden: true }),
    h('p', { class: 'cf-days' }),
    f('title', '旅行名稱', { required: true, maxlength: 60, placeholder: '填好目的地和日期會自動產生' }, '自動產生，可以自己改'),
    f('people', '成員', { required: true, placeholder: '例如：小明, 小華, 小美' }, '記帳用，用逗號或空白隔開，最多 8 人'),
    f('password', '編輯密碼', { required: true, minlength: 4, maxlength: 40, placeholder: '至少 4 個字', autocomplete: 'off' }, '朋友記帳、修改時要輸入'),
    h('label', { class: 'cf-field' }, h('span', null, '外觀', h('small', null, '之後在「更多」頁可以改，每個人也能自己選')),
      h('select', { class: 'in', name: 'theme' }, h('option', { value: '經典' }, '經典（藍色）'), h('option', { value: '繪本風' }, '繪本風（粉彩、圓體字）'), h('option', { value: '像素風' }, '像素風（深藍夜空、像素字）'),
        h('option', { value: '素描風' }, '素描風（鉛筆線條、黑白、麥克筆字）'), h('option', { value: '手繪風' }, '手繪風（藍天白雲、水彩、圓體字）'), h('option', { value: '梵谷風' }, '梵谷風（星空漩渦、鈷藍和鉻黃）'))),
    h('label', { class: 'cf-field' }, h('span', null, '記帳貨幣', h('small', null, '總花費、結算用這個；付當地貨幣時會自動換算')),
      h('select', { class: 'in', name: 'currency' }, HOME_CODES.map((c) => h('option', { value: c, selected: c === guessHomeCode() }, `${CUR_BY_CODE[c].sym} ${CUR_BY_CODE[c].name}（${c}）`)))),
    h('label', { class: 'cf-field' }, h('span', null, '行李清單', h('small', null, '建議清單會依目的地和季節調整，之後可以自己增刪')),
      h('select', { class: 'in', name: 'pack' }, h('option', { value: 'suggest' }, '帶一份建議清單（證件、電器、衣服…）'), h('option', { value: 'none' }, '空白，自己填'))),
    h('p', { class: 'cf-note muted' }, '🗓️ 旅程結束 30 天後會自動刪除，之前可以隨時下載備份。'),
    CFG.TURNSTILE_SITEKEY ? h('div', { class: 'ts-box' }) : null,
    h('button', { class: 'land-go', type: 'submit' }, '🚀 建立我的旅行'));
  // 天數：出發日和回程日自動算（含頭尾）
  const daysOf = () => {
    const a = new Date(form.elements.start.value + 'T00:00'), b = new Date(form.elements.end.value + 'T00:00');
    return isNaN(a) || isNaN(b) ? 0 : Math.round((b - a) / 864e5) + 1;
  };
  const cal = form.querySelector('.cal');
  const dateLabel = (iso) => { const d = new Date(iso + 'T00:00'); return `${d.getFullYear()}/${md(d)}（${WEEK[d.getDay()]}）`; };
  let picking = null; // 'start' | 'end' | null（日曆收起來）
  let month = null;   // 日曆目前顯示的那個月（1 號）
  const showDays = () => {
    const n = daysOf(), out = form.querySelector('.cf-days');
    out.className = 'cf-days' + (n >= 1 && n <= 60 ? '' : ' bad');
    out.textContent = n >= 1 && n <= 60 ? `🗓️ 共 ${n} 天${n > 1 ? ` ${n - 1} 夜` : '（當天來回）'}` : n > 60 ? '最多 60 天' : '回程日要在出發日之後';
    form.querySelectorAll('.cf-date').forEach((b) => {
      b.querySelector('b').textContent = dateLabel(form.elements[b.dataset.pick].value);
      b.classList.toggle('active', picking === b.dataset.pick);
    });
  };
  const drawCal = () => {
    cal.hidden = !picking;
    if (!picking) return;
    const s0 = form.elements.start.value, e0 = form.elements.end.value;
    const y = month.getFullYear(), m = month.getMonth();
    const first = new Date(y, m, 1).getDay(), last = new Date(y, m + 1, 0).getDate();
    const todayS = todayIso();
    const cells = [];
    for (let i = 0; i < first; i++) cells.push(h('span'));
    for (let d = 1; d <= last; d++) {
      const iso = todayIso(new Date(y, m, d));
      const cls = ['cal-day', iso === s0 ? 'sel-start' : '', iso === e0 ? 'sel-end' : '', iso > s0 && iso < e0 ? 'in-range' : '', iso === todayS ? 'today' : ''].filter(Boolean).join(' ');
      cells.push(h('button', { type: 'button', class: cls, onclick: () => pickDay(iso) }, d));
    }
    const nav = (k) => () => { month = new Date(y, m + k, 1); drawCal(); };
    cal.replaceChildren(
      h('div', { class: 'cal-head' },
        h('button', { type: 'button', class: 'cal-nav', onclick: nav(-1), 'aria-label': '上個月' }, '‹'),
        h('b', null, `${y} 年 ${m + 1} 月`),
        h('button', { type: 'button', class: 'cal-nav', onclick: nav(1), 'aria-label': '下個月' }, '›')),
      h('p', { class: 'cal-hint' },
        h('span', { class: 'cal-step' + (picking === 'start' ? ' on' : ' done') }, h('i', null, '1'), '出發日'),
        h('span', { class: 'cal-step-line' }),
        h('span', { class: 'cal-step' + (picking === 'end' ? ' on' : '') }, h('i', null, '2'), '回程日')),
      h('div', { class: 'cal-grid' }, WEEK.map((w) => h('span', { class: 'cal-w' }, w)), cells));
  };
  const open = (which) => {
    picking = which;
    const d = new Date(form.elements[which].value + 'T00:00');
    month = new Date(d.getFullYear(), d.getMonth(), 1);
    showDays(); drawCal();
  };
  let lastDays = 5;
  const pickDay = (iso) => {
    if (picking === 'start') {
      // 選好出發日：回程日先照原本的天數往後排，接著選回程日
      form.elements.start.value = iso;
      form.elements.end.value = todayIso(addDay(new Date(iso + 'T00:00'), lastDays - 1));
      picking = 'end';
    } else if (iso < form.elements.start.value) {
      // 回程日點到出發日之前：當成重新選出發日
      form.elements.start.value = iso;
      form.elements.end.value = todayIso(addDay(new Date(iso + 'T00:00'), lastDays - 1));
    } else {
      form.elements.end.value = iso;
      lastDays = daysOf();
      picking = null; // 兩個都選好了，收起來
    }
    showDays(); drawCal(); fillTitle();
  };
  // 旅行名稱：依目的地和日期自動產生；使用者自己改過就不再覆蓋（清空會恢復自動）
  let titleDirty = false;
  const fillTitle = () => { if (!titleDirty) form.elements.title.value = autoTitle(form.elements.region.value, form.elements.start.value); };
  form.elements.title.addEventListener('input', () => { titleDirty = !!form.elements.title.value.trim(); if (!titleDirty) fillTitle(); });
  form.elements.region.addEventListener('input', fillTitle);
  form.querySelectorAll('.cf-date').forEach((b) => b.addEventListener('click', () => (picking === b.dataset.pick ? (picking = null, showDays(), drawCal()) : open(b.dataset.pick))));
  showDays();
  const ts = form.querySelector?.('.ts-box');
  if (ts) {
    window.tkTurnstileReady = () => window.turnstile.render(ts, { sitekey: CFG.TURNSTILE_SITEKEY, theme: 'light', language: 'zh-tw', callback: (t) => (form.dataset.ts = t),
      // 驗證過期（放著超過 5 分鐘）或出錯：清掉舊的，送出時會提醒重新驗證
      'expired-callback': () => delete form.dataset.ts, 'error-callback': () => delete form.dataset.ts });
    document.head.append(h('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=tkTurnstileReady', async: true }));
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const v = (n) => form.elements[n].value.trim();
    const days = daysOf();
    if (!(days >= 1 && days <= 60)) return toast(days > 60 ? '旅行最多 60 天' : '回程日要在出發日之後');
    if (CFG.TURNSTILE_SITEKEY && !form.dataset.ts) return toast('請先完成人機驗證');
    btn.disabled = true; btn.textContent = '建立中…';
    try {
      const body = { title: v('title'), start: v('start'), days, region: v('region'), people: v('people'),
        password: v('password'), sample: false, theme: v('theme'), pack: v('pack'), currency: v('currency'), turnstile: form.dataset.ts || '' };
      const j = await (await fetch(CFG.CF_API.replace(/\/$/, '') + '/api/trips', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })).json();
      if (!j.ok) throw new Error(j.error || '建立失敗');
      // 建立的人不用再輸入一次密碼
      try {
        localStorage.setItem('tk:' + j.id.slice(-16) + ':edit-token', body.password);
        if (j.bookmark) localStorage.setItem('tk:' + j.id.slice(-16) + ':d1-bookmark', j.bookmark);
        sessionStorage.setItem('tk-new', j.id);
      } catch {}
      location.href = './?trip=' + j.id;
    } catch (err) {
      toast(err.message || '建立失敗，請再試一次', 4000);
      btn.disabled = false; btn.textContent = '🚀 建立我的旅行';
      if (window.turnstile && ts) { window.turnstile.reset(ts); delete form.dataset.ts; }
    }
  });
  return form;
}

/* ---------- 打開過的旅行（「複製某一天」選要放進哪一趟用） ----------
 * 每次打開成功就記一筆（代號、名稱、時間）。以前打開過的 Cloudflare 版旅行，從手機暫存（tk:<12 碼>:data）找回來；
 * Google 版的暫存名稱被截短，找不回原本的網址 */
const TRIPS_KEY = 'tk-trips';
function rememberTrip(title) {
  if (!CFG.TRIP_PARAM || CFG.IS_DEMO) return;
  try {
    const list = JSON.parse(localStorage.getItem(TRIPS_KEY) || '[]').filter((x) => x?.p && x.p !== CFG.TRIP_PARAM);
    list.unshift({ p: CFG.TRIP_PARAM, id: CFG.TRIP_ID, b: CFG.BACKEND, t: String(title || '').slice(0, 60), at: Date.now() });
    localStorage.setItem(TRIPS_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {}
}
function knownTrips() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(TRIPS_KEY) || '[]').filter((x) => x?.p); } catch {}
  const have = new Set(list.map((x) => x.id));
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const m = /^tk:([A-Za-z0-9]{12}):data$/.exec(localStorage.key(i) || '');
      if (!m || have.has(m[1])) continue;
      let t = '';
      try { t = JSON.parse(localStorage.getItem(m[0]) || 'null')?.title || ''; } catch {}
      list.push({ p: m[1], id: m[1], b: 'cf', t, at: 0 });
      have.add(m[1]);
    }
  } catch {}
  return list;
}

/* ---------- 複製某一天：createjotrip.com 公開行程的某一天放進自己的旅行（?import=代號&day=第幾天） ----------
 * Cloudflare 版和 Google 試算表版都可以。寫入前在瀏覽器用 Worker 同一份 ops.js 模擬一次，算出每一格的位置（WebApi.gs 的規則一樣）：
 * 行程表的格子一律用 set 帶 old:''（別人剛寫了就不蓋掉）；加一天失敗的話，沒有日期的欄 Worker／WebApi.gs 會擋下（dayGone），不會寫到看不到的地方。
 * 交通不夠格子時插入的是空白列，加一天失敗也不會留下內容。快照是別人寫的，只當文字顯示。
 * Google 版的舊試算表（kit 6 以前）不認得 days、沒有 dayGone_：不能加一天，只能放進現有的某一天（送出前就擋下） */
const importSite = () => (CFG.SHARE_API || 'https://createjotrip.com/api').replace(/\/$/, '').replace(/\/api$/, '');
const tripKey = (id, k) => 'tk:' + String(id).slice(-16) + ':' + k;
/** 旅行代號（網址的 trip=）→ { p, id, gas, url }；跟 config.js 一樣只認這三種，編輯密碼只會送到這些網址 */
function impTrip(p) {
  p = String(p || '').trim();
  const m = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/([\w-]{20,})\/exec\/?$/.exec(p);
  if (m) return { p: p.replace(/\/$/, ''), id: m[1], gas: true, url: p.replace(/\/$/, '') };
  if (/^[\w-]{20,}$/.test(p)) return { p, id: p, gas: true, url: 'https://script.google.com/macros/s/' + p + '/exec' };
  if (/^[A-Za-z0-9]{12}$/.test(p) && CFG.CF_API) return { p, id: p, gas: false, url: CFG.CF_API.replace(/\/$/, '') + '/api/t/' + p };
  return null;
}
/** Google 版的試算表能不能加一天（kit 6 起才有 days） */
const impOldSheet = (T, data) => T?.gas && !(Number(data?.kit) >= 6);
const impNameKey = (s) => stripDone(String(s || '')).trim().toLowerCase().replace(/\s+/g, ' ');

/** 用另一份資料跑 parsePlan / parsePlaces（接收畫面沒有打開的旅行） */
function withSheets(sheets, fn) {
  const keep = state.data;
  state.data = { sheets };
  try { return fn(); } finally { state.data = keep; }
}
/** 讀（沒有 body）或寫一趟旅行。錯誤：net（沒收到回應，不知道有沒有存到）、auth（密碼不對）、locked（密碼錯太多次） */
async function tripApi(T, body) {
  const GAS_HINT = '打不開這份試算表：可能部署已經封存，或是公司帳號（Google Workspace）設定只有公司的人能開。請跟揪團的人確認旅行網址。';
  let res, text = '', j = null;
  try {
    if (body) res = await fetch(T.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    else {
      const b = T.gas ? '' : localStorage.getItem(tripKey(T.id, 'd1-bookmark')) || '';
      res = await fetch(T.url + (b ? '?b=' + encodeURIComponent(b) : ''), { cache: 'no-store' });
    }
    text = await res.text();
  } catch { throw Object.assign(new Error(T.gas && !body ? GAS_HINT : '連不上網路，請檢查網路再試'), { net: true }); }
  try { j = JSON.parse(text); } catch {}
  if (res.status === 404 && !T.gas) throw new Error('找不到這趟旅行，可能已經被刪除');
  if (!j) {
    if (T.gas && /<html/i.test(text)) throw new Error(GAS_HINT);
    throw Object.assign(new Error(body ? '伺服器沒有好好回應，不確定有沒有寫進去' : '讀取失敗，請再試一次'), { net: !!body });
  }
  if (j.ok === false || (!body && !j.sheets)) {
    const auth = j.auth === false, locked = auth && (res.status === 429 || /太多次/.test(j.error || ''));
    throw Object.assign(new Error(j.error || '讀取失敗，請再試一次'), { auth: auth && !locked, locked });
  }
  if (j.bookmark) try { localStorage.setItem(tripKey(T.id, 'd1-bookmark'), j.bookmark); } catch {}
  return j;
}

/** 算出要送的操作：dayOps 一批（加一天＋行程表），placeOps 是美食景點（可能要分好幾批） */
async function importOps(sheets, sday, target, picks) {
  const { applyOp } = await import('./worker/src/ops.js');
  const S = JSON.parse(JSON.stringify(sheets));
  const T = '行程表';
  const out = [];
  const run = (op) => { const r = applyOp(S, op); if (!r.ok) throw new Error(r.error || '行程表的格式跟預期不一樣'); out.push(op); return r; };
  const plan = () => withSheets(S, parsePlan);
  const cellV = (sh, r, c) => S[sh]?.rows[r]?.[c]?.v ?? '';
  // 被跨天合併蓋住、或合併好幾天的格子（租車）不能寫
  const merged = (r, c) => (S[T].merges || []).some(([r1, c1, r2, c2]) => r >= r1 && r <= r2 && c >= c1 && c <= c2 && (c2 > c1 || r2 > r1));
  const free = (r, c) => cellV(T, r, c) === '' && !S[T].rows[r]?.[c]?.f && !merged(r, c); // f：Google 版的公式格，不能寫
  const skipped = { transport: 0 };
  let P = plan(), c;
  if (target === 'new') {
    if (P.days.length >= 60) throw new Error('這趟旅行已經 60 天了，不能再加');
    c = P.days.at(-1).c + 1;
    run({ op: 'days', sheet: T, dates: P.days.map((d) => todayIso(d.date)), start: todayIso(P.days[0].date), days: P.days.length + 1 });
    P = plan();
  } else c = target;
  const day = P.days.find((d) => d.c === c);
  if (!day) throw new Error('那一天已經不在行程裡了，請重新選');
  const isNew = target === 'new';
  // 區域、主題：新加的那天直接寫（區域先沿用了最後一天的，要換掉）；現有的那天原本空白才寫
  const rRegion = day.region ? day.region.r : -1, rPlan = P.rPlan;
  if (rRegion >= 0 && sday.region) {
    const now = cellV(T, rRegion, c);
    if (isNew ? now !== sday.region : now === '') run({ op: 'set', sheet: T, row: rRegion + 1, col: c + 1, v: sday.region, old: now });
  }
  if (rPlan >= 0 && sday.theme && cellV(T, rPlan, c) === '') run({ op: 'set', sheet: T, row: rPlan + 1, col: c + 1, v: sday.theme, old: '' });
  // 行程：接在這天最後一項的後面，照順序，保留地圖連結
  if (rPlan >= 0) {
    let r = rPlan + 1;
    for (let k = S[T].rows.length - 1; k > rPlan; k--) if (cellV(T, k, c) !== '') { r = k + 1; break; }
    for (const it of sday.items || []) {
      while (!free(r, c)) r++;
      run({ op: 'set', sheet: T, row: r + 1, col: c + 1, v: it.t, ...(it.map ? { l: it.map } : {}), old: '' });
      r++;
    }
  }
  // 交通：只寫進空的格子；不夠就在最後一段的 Price 前插入空白列
  for (const it of sday.transport || []) {
    const legs = plan().groundLegs;
    if (!legs.length) { skipped.transport++; continue; }
    let at = -1;
    for (const L of legs) { for (let r = L.from; r < L.to; r++) if (free(r, c)) { at = r; break; } if (at >= 0) break; }
    if (at < 0) {
      const L = legs.at(-1), R = (L.price >= 0 ? L.price : L.to) + 1; // 從 1 開始
      run({ op: 'insert', sheet: T, startRow: R, endRow: R, cols: { 1: { v: '' } } });
      at = R - 1;
    }
    run({ op: 'set', sheet: T, row: at + 1, col: c + 1, v: it.t, ...(it.map ? { l: it.map } : {}), old: '' });
  }
  const dayOps = out.splice(0);
  // 美食景點：有同名的分類就放進去，沒有就在最後新增；沒有分類的放「其他」
  for (const [name, list] of [['吃', picks.food], ['景點', picks.spots]]) {
    if (!list.length || !S[name]) continue;
    for (const p of list) {
      const { groups } = withSheets(S, parsePlaces);
      const g = groups[name], C = g.C;
      const cols = { [C.name + 1]: { v: p.name, ...(p.map ? { l: p.map } : {}) } };
      if (C.region >= 0 && p.region) cols[C.region + 1] = { v: p.region };
      if (C.local >= 0 && p.local) cols[C.local + 1] = { v: p.local };
      if (C.addr >= 0 && p.addr) cols[C.addr + 1] = { v: p.addr };
      if (C.region !== 0) { run({ op: 'insert', sheet: name, startRow: 2, cols, checkCols: [C.name + 1, 1] }); continue; }
      const cat = (p.cat || '其他').trim();
      let gi = g.find((x) => String(x.name || '').trim() === cat);
      if (!gi) {
        const last = S[name].rows.length;
        run({ op: 'set', sheet: name, row: last > 1 ? last + 2 : last + 1, col: 1, v: cat, old: '' });
        gi = withSheets(S, parsePlaces).groups[name].find((x) => String(x.name || '').trim() === cat);
      }
      // checkCols 帶 A 欄：分類標題（A 欄有字、名稱空白）不會被當成空位，還沒更新程式的試算表也一樣
      run({ op: 'insert', sheet: name, startRow: gi.r + 2, ...(gi.end != null ? { endRow: gi.end + 1 } : {}), cols, checkCols: [C.name + 1, 1] });
    }
  }
  const placeOps = [];
  for (let i = 0; i < out.length; i += 200) placeOps.push(out.slice(i, i + 200));
  return { dayOps, placeOps, c, skipped };
}

/** 接收畫面 */
async function showImport() {
  const I = CFG.IMPORT || {};
  document.body.classList.add('landing');
  document.getElementById('tabs').hidden = true;
  document.querySelector('.hero-actions').hidden = true;
  document.getElementById('title').replaceChildren('加到我的旅行', ico('suitcase'));
  document.title = '加到我的旅行 - JoTrip';
  document.getElementById('subtitle').replaceChildren(h('span', { class: 'sub-row' }, h('span', { class: 'badge' }, '從 createjotrip.com 複製一天的行程')));
  window.applyScene?.(null);
  const app = document.getElementById('app');
  const back = I.id ? importSite() + '/t/' + encodeURIComponent(I.id) : importSite();
  const fail = (title, text) => app.replaceChildren(h('section', { class: 'card landing-card' },
    h('h2', null, '😢 ', title), h('p', null, text),
    h('div', { class: 'land-row' },
      h('a', { class: 'btn primary-btn', href: back }, '回 createjotrip.com'),
      h('a', { class: 'btn', href: './?new' }, '回 JoTrip 首頁'))));
  if (!I.id) return fail('找不到這個行程', '網址可能少複製了一段。請回到 createjotrip.com 再按一次「加到我的旅行」。');
  app.replaceChildren(h('section', { class: 'card landing-card' }, h('p', { class: 'muted' }, '讀取行程中…')));
  let share;
  try {
    const res = await fetch(importSite() + '/api/shares/' + encodeURIComponent(I.id), { cache: 'no-store' });
    if (res.status === 404) return fail('找不到這個行程', '可能已經被作者下架了。');
    share = await res.json();
    if (!share?.ok) throw new Error(share?.error);
  } catch { return fail('讀不到這個行程', '請檢查網路，再重新整理一次。'); }
  const snap = share.snapshot || {}, sday = snap.days?.[I.day - 1];
  if (!sday) return fail('找不到這一天', `這個行程現在只有 ${snap.days?.length || 0} 天，可能被作者改過了。請回到行程頁重新選。`);

  // pending：送出後沒收到回應的那幾批（同一批、同一個代號再送一次，不會多加一天）
  const st = { T: null, tripId: '', data: null, target: 'new', loading: false, err: '', picks: new Map(), pending: null };
  const pin = (x) => (x.map && isGmapLink(x.map) ? h('a', { href: x.map, target: '_blank', rel: 'noopener' }, x.t) : x.t);
  const regions = String(sday.region || '').split(/->|→/).map((x) => x.trim()).filter(Boolean);
  // 開頭一樣才算同地區（「京都」和「京都市」）；只看包含的話「東京都」也會算成京都
  const sameArea = (p) => { const r = String(p.region || '').trim(); return !!r && regions.some((x) => x.startsWith(r) || r.startsWith(x)); };
  const allPlaces = [...(snap.food || []).map((p) => ({ ...p, sheet: '吃' })), ...(snap.spots || []).map((p) => ({ ...p, sheet: '景點' }))];
  allPlaces.forEach((p, i) => { p.i = i; p.near = sameArea(p); });

  const dayCard = () => h('section', { class: 'card landing-card imp-day' },
    h('h2', null, '📅 ', `Day ${I.day}`, sday.region ? h('span', { class: 'imp-region' }, sday.region) : null),
    h('p', { class: 'muted' }, `「${snap.title || ''}」`, snap.author ? ` by ${snap.author}` : ' · 匿名'),
    sday.theme ? h('p', { class: 'imp-theme' }, sday.theme) : null,
    sday.transport?.length ? h('ul', { class: 'share-tr' }, sday.transport.map((x) => h('li', null, pin(x)))) : null,
    sday.items?.length ? h('ul', null, sday.items.map((x) => h('li', null, pin(x)))) : null,
    h('p', { class: 'imp-note muted' }, '住宿、備註、行李不會複製。'));

  const tripCard = () => {
    const list = knownTrips();
    const input = h('input', { class: 'in', placeholder: '或貼上旅行網址', 'aria-label': '旅行網址' });
    const pick = (p) => {
      const T = impTrip(p);
      if (!T) { st.err = '這不像旅行網址，請貼完整的網址（…?trip=…）。'; return draw(); }
      selectTrip(T);
    };
    const paste = () => {
      const v = input.value.trim(), t = /^[A-Za-z0-9]{12}$/.test(v) ? v : parseTripInput(v);
      if (!t) { st.err = '這不像旅行網址，請貼完整的網址（…?trip=…）。'; return draw(); }
      pick(t);
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && paste());
    return h('section', { class: 'card landing-card imp-trips' },
      h('h2', null, '🧳 放進哪一趟旅行？'),
      list.length ? h('div', { class: 'imp-list' }, list.map((x) => {
        const T = impTrip(x.p);
        return h('button', { type: 'button', class: 'imp-trip' + (st.tripId === x.p ? ' on' : ''), disabled: !T || null, onclick: () => pick(x.p) },
          h('b', null, x.t || '（沒有名稱的旅行）'),
          h('small', { class: 'muted' }, [T?.gas ? 'Google 試算表' : '', x.at ? '上次打開 ' + md(new Date(x.at)) : '這支手機打開過'].filter(Boolean).join('・')));
      })) : h('p', { class: 'muted' }, '這支手機還沒打開過旅行（從 LINE 裡打開的話看不到平常的資料）。可以貼上旅行網址：'),
      h('div', { class: 'land-row' }, input, h('button', { class: 'btn', onclick: paste }, '用這趟')),
      h('p', { class: 'muted imp-or' }, '還沒有旅行？', h('a', { href: importSite() + '/t/' + encodeURIComponent(I.id) + '/copy' }, '把整個行程複製成新旅行 →')));
  };

  const targetCard = () => {
    if (!st.data) return null;
    const P = withSheets(st.data.sheets, parsePlan);
    if (!P.days.length) return h('section', { class: 'card landing-card' }, h('p', null, '這趟旅行的行程表找不到日期，不能接收。'));
    const full = P.days.length >= 60, old = impOldSheet(st.T, st.data);
    if ((full || old) && st.target === 'new') st.target = P.days.at(-1).c;
    const next = new Date(P.days.at(-1).date.getTime() + 864e5);
    const opt = (value, label, sub, dis) => h('label', { class: 'check imp-opt' + (dis ? ' off' : '') },
      h('input', { type: 'radio', name: 'imp-target', checked: st.target === value || null, disabled: dis || null, onchange: () => { st.target = value; } }),
      h('span', null, label, sub ? h('small', { class: 'muted' }, ' ' + sub) : null));
    return h('section', { class: 'card landing-card imp-target' },
      h('h2', null, '📍 放在哪一天？', h('small', { class: 'muted' }, '  ' + (st.data.title || ''))),
      opt('new', `在最後面加一天（${md(next)} ${WEEK[next.getDay()]}）`, full ? '已經 60 天，不能再加' : old ? '這份試算表的程式比較舊，不能加天數' : '', full || old),
      old ? h('p', { class: 'muted imp-note' }, '想加一天的話，先', h('a', { href: 'help.html#update-sheet', target: '_blank', rel: 'noopener' }, '更新試算表裡的程式'), '，或在試算表「行程表」第 1 列多填一天的日期，再回來重新整理。') : null,
      h('details', { class: 'imp-days', open: st.target !== 'new' || null }, h('summary', null, '放進現有的某一天'),
        P.days.map((d, i) => opt(d.c, `Day ${i + 1}　${md(d.date)} ${WEEK[d.date.getDay()]}`, [d.region?.v, stripDone(d.theme?.v)].filter(Boolean).join('・'), false))),
      h('p', { class: 'muted imp-note' }, '放進現有的那天：行程接在後面，交通只寫進空格，主題、區域原本空白才寫，不會蓋掉原本的內容。'));
  };

  const placesCard = () => {
    if (!st.data || !allPlaces.length) return null;
    const have = { 吃: new Set(), 景點: new Set() };
    withSheets(st.data.sheets, parsePlaces).list.forEach((p) => have[p.sheet]?.add(impNameKey(p.name.v)));
    const row = (p) => {
      const dup = have[p.sheet].has(impNameKey(p.name));
      if (!st.picks.has(p.i)) st.picks.set(p.i, p.near && !dup);
      return h('label', { class: 'check imp-place' + (dup ? ' off' : '') },
        h('input', { type: 'checkbox', checked: (!dup && st.picks.get(p.i)) || null, disabled: dup || null, onchange: (e) => st.picks.set(p.i, e.target.checked) }),
        h('span', null, p.name, h('small', { class: 'muted' }, ' ' + [p.cat, p.region].filter(Boolean).join('・')), dup ? h('small', { class: 'imp-dup' }, ' 已經有了') : null));
    };
    const group = (sheetName, label) => {
      const ps = allPlaces.filter((p) => p.sheet === sheetName);
      if (!ps.length) return null;
      const near = ps.filter((p) => p.near), far = ps.filter((p) => !p.near);
      return h('div', { class: 'imp-group' }, h('h3', null, label),
        near.length ? near.map(row) : h('p', { class: 'muted' }, '沒有跟這天同地區的。'),
        far.length ? h('details', null, h('summary', null, `其他地區（${far.length}）`), far.map(row)) : null);
    };
    return h('section', { class: 'card landing-card imp-places' },
      h('h2', null, '🍜 一起加美食景點？'),
      h('p', { class: 'muted' }, '跟這天同地區的先勾好了，會加進「美食景點」的清單。'),
      group('吃', '美食'), group('景點', '景點'));
  };

  const go = () => (st.data ? h('section', { class: 'card landing-card' },
    st.err ? h('p', { class: 'ui-err' }, '⚠️ ' + st.err) : null,
    h('button', { class: 'land-go imp-go', disabled: st.loading || null, onclick: submit }, st.loading ? '寫入中…' : st.pending ? '🔁 再送一次' : '✅ 加進這趟旅行'),
    st.loading && st.T?.gas ? h('p', { class: 'muted imp-note' }, '寫入試算表中，可能要等一下，請不要關掉。') : null) : null);

  function draw() {
    app.replaceChildren(...[dayCard(), tripCard(), !st.data && st.err ? h('section', { class: 'card landing-card' }, h('p', { class: 'ui-err' }, '⚠️ ' + st.err)) : null,
      st.loading && !st.data ? h('section', { class: 'card landing-card' }, h('p', { class: 'muted' }, '讀取旅行中…')) : null,
      targetCard(), placesCard(), go(), sponsorFooter()].filter(Boolean));
  }
  async function selectTrip(T) {
    st.T = T; st.tripId = T.p; st.data = null; st.err = ''; st.loading = true; st.target = 'new'; st.picks.clear(); st.pending = null; st.token = '';
    draw();
    try { st.data = await tripApi(T); } catch (e) { st.err = e.message; }
    st.loading = false;
    draw();
    document.querySelector('.imp-target')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function submit() {
    if (st.loading) return;
    const T = st.T, id = T.id;
    if (!st.pending && impOldSheet(T, st.data) && st.target === 'new') { st.err = '這份試算表的程式比較舊，不能加天數，請選現有的某一天。'; return draw(); }
    // st.token：剛輸入、還沒確定對不對的密碼（沒收到回應時「再送一次」不用再問）
    let token = (st.pending && st.token) || localStorage.getItem(tripKey(id, 'edit-token')) || '';
    if (!token) {
      token = (await askText('請輸入這趟旅行的編輯密碼', { text: '跟揪團的人拿，輸入一次這支手機就會記住', type: 'password', placeholder: '編輯密碼' }) || '').trim();
      if (!token) return;
    }
    st.token = token;
    st.loading = true; st.err = ''; draw();
    try {
      let P = st.pending;
      if (!P) {
        const picks = { food: [], spots: [] };
        allPlaces.forEach((p) => { if (st.picks.get(p.i)) (p.sheet === '吃' ? picks.food : picks.spots).push(p); });
        // 寫入前拿最新的資料再算位置
        const fresh = await tripApi(T);
        if (impOldSheet(T, fresh) && st.target === 'new') throw new Error('這份試算表的程式比較舊，不能加天數，請選現有的某一天。');
        const have = { 吃: new Set(), 景點: new Set() };
        withSheets(fresh.sheets, parsePlaces).list.forEach((p) => have[p.sheet]?.add(impNameKey(p.name.v)));
        const seen = new Set();
        const keep = (p) => { const k = p.sheet + '|' + impNameKey(p.name); if (have[p.sheet].has(impNameKey(p.name)) || seen.has(k)) return false; seen.add(k); return true; };
        picks.food = picks.food.filter(keep); picks.spots = picks.spots.filter(keep);
        const { dayOps, placeOps, c, skipped } = await importOps(fresh.sheets, sday, st.target, picks);
        // 每一批先決定好代號：沒收到回應時，用同一批、同一個代號再送，存過的不會再寫一次
        P = { c, skipped, isNew: st.target === 'new', fresh, kit: fresh.kit ?? st.data.kit, last: null, bad: [], batches: [dayOps, ...placeOps].filter((x) => x.length).map((ops, k) => ({ ops, id: newBatchId(), day: k === 0 && dayOps.length > 0 })) };
        // 第一批不是行程（這天沒有要寫的）：不算加一天那批
        if (!dayOps.length) P.batches.forEach((x) => (x.day = false));
      }
      for (const B of P.batches) {
        if (B.done) continue;
        let j;
        for (;;) {
          try { j = await tripApi(T, { token, ops: B.ops, batch: B.id }); break; } catch (e) {
            if (e.net) {
              // 不知道有沒有存到。Google 版的舊試算表可能不認得 batch，重送會重複：重新讀取，請使用者先看一下
              if (T.gas && !(Number(P.kit) >= 6)) {
                st.pending = null;
                try { st.data = await tripApi(T); } catch {}
                throw new Error('沒收到試算表的回應，不確定有沒有寫進去。請先打開那趟旅行看看，沒有的話再加一次。');
              }
              st.pending = P;
              throw new Error('沒收到回應，不確定有沒有寫進去。按「再送一次」會用同一批再送，已經寫進去的不會重複。');
            }
            if (!e.auth) throw e; // 密碼錯太多次（locked）或伺服器拒絕：照它說的顯示
            localStorage.removeItem(tripKey(id, 'edit-token'));
            token = st.token = (await askText('編輯密碼不對', { text: '請重新輸入這趟旅行的編輯密碼（有人換過的話，跟揪團的人拿新的）。', type: 'password', placeholder: '編輯密碼' }) || '').trim();
            if (!token) { st.pending = P.batches.some((x) => x.done) ? P : null; throw new Error(P.batches.some((x) => x.done) ? '美食景點還沒加完，行程已經加好了；按「再送一次」繼續' : '沒有輸入編輯密碼，沒有加進去'); }
          }
        }
        localStorage.setItem(tripKey(id, 'edit-token'), token);
        // 加一天沒成功（日期剛被改過）：後面的不送。重送時伺服器說「這批存過了」（dup）算成功
        if (B.day && P.isNew && !j.dup && !j.results?.[0]?.ok) { st.pending = null; throw new Error(j.results?.[0]?.error || '沒有加成功，請再試一次'); }
        for (const x of j.results || []) if (!x.ok) P.bad.push(x.conflict ? '剛好有人改到同一格' : String(x.error || '寫不進去').replace(/^有一項沒存到：/, ''));
        B.done = true;
        if (j.sheets) P.last = j;
      }
      st.pending = null;
      const j = P.last;
      if (j) {
        const data = { ...j };
        delete data.ok; delete data.results; delete data.conflicts; delete data.dup; delete data.bookmark; delete data.sheetUrl;
        if (data.kit == null && P.kit != null) data.kit = P.kit; // 舊的試算表存檔回應沒有 kit：沿用讀取時的
        try { localStorage.setItem(tripKey(id, 'data'), JSON.stringify(data)); } catch {}
      }
      const n = withSheets(j ? j.sheets : P.fresh.sheets, () => parsePlan().days.findIndex((d) => d.c === P.c)) + 1;
      const why = [...new Set(P.bad)].slice(0, 2).join('；');
      const msg = `已經加到 Day ${n}` + (P.bad.length ? `，有 ${P.bad.length} 項沒寫進去（${why}）` : '') + (P.skipped.transport ? `；這趟旅行沒有「路上交通」，交通沒有複製` : '');
      try { sessionStorage.setItem('tk-open-day', JSON.stringify({ id, c: P.c, msg })); } catch {}
      location.replace('./?trip=' + encodeURIComponent(T.p) + '#plan');
    } catch (e) {
      st.loading = false; st.err = e.message || '沒有加成功，請再試一次'; draw();
    }
  }
  draw();
}

function showLanding() {
  document.body.classList.add('landing');
  document.getElementById('tabs').hidden = true;
  document.querySelector('.hero-actions').hidden = true;
  document.getElementById('title').replaceChildren('JoTrip 旅遊規劃', ico('suitcase'));
  document.title = 'JoTrip 旅遊規劃';
  document.getElementById('subtitle').replaceChildren(h('span', { class: 'sub-row' },
    h('span', { class: 'badge' }, '全團共用的旅行 App，30 秒建好')));
  const input = h('input', { class: 'in', placeholder: '貼上朋友給的旅行網址', 'aria-label': '旅行網址' });
  const go = () => { const t = parseTripInput(input.value); t ? openTrip(t) : toast('這不像旅行網址，請貼朋友給你的完整網址'); };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  const copy = CFG.TEMPLATE_COPY_URL;
  const googleSteps = [
    h('p', null, '資料存在你自己的 Google 雲端硬碟，也可以直接用試算表編輯。大約 3 分鐘。'),
    h('ol', { class: 'land-steps' },
      h('li', null, h('b', null, '複製範本試算表'), '（按下面的按鈕，選「建立副本」）'),
      h('li', null, '試算表上方選單 ', h('b', null, '🧳 旅行網頁 → 🚀 建立旅行網頁'), '，填目的地、日期、成員'),
      h('li', null, '照畫面到 Apps Script 按一次「部署」，把網址貼回來'),
      h('li', null, '拿到分享網址，傳到 LINE 群組 🎉')),
    copy ? h('a', { class: 'land-go ghost', href: copy, target: '_blank', rel: 'noopener' }, '📄 複製範本試算表') : null,
    h('a', { class: 'help-link', href: 'help.html#own' }, ico('chat'), '看圖文詳細步驟 →')];
  document.getElementById('app').replaceChildren(...[
    CFG.CF_API ? h('section', { class: 'card landing-card' },
      h('h2', null, ico('map'), '建立新旅行'),
      h('p', { class: 'muted' }, '不用註冊、不用 Google 帳號。建好就拿到分享網址。'),
      createTripForm()) : null,
    h('section', { class: 'card landing-card' },
      h('h2', null, ico('plane'), '有朋友給的旅行網址？'),
      h('p', { class: 'muted' }, '直接點朋友傳給你的連結就好。手機會記住，下次打開網站會直接進去。'),
      h('div', { class: 'land-row' }, input, h('button', { class: 'btn primary-btn', onclick: go }, '打開'))),
    // 行程共享平台：同一個分頁打開（平台的「複製整套」「加到我的旅行」會再連回來，LINE 裡也不會跳出去）
    CFG.SHARE_API ? h('section', { class: 'card landing-card' },
      h('h2', null, ico('mountain'), '還沒想好去哪裡？'),
      h('p', { class: 'muted' }, '看看別人排好的行程，喜歡的可以整份帶走，日期改成你的就好。'),
      h('a', { class: 'land-go ghost', href: shareSite() + '/' }, '🌏 去逛逛大家的行程')) : null,
    CFG.CF_API
      ? h('details', { class: 'card landing-card land-google' }, h('summary', null, ico('memo'), '想用自己的 Google 試算表？'), ...googleSteps)
      : h('section', { class: 'card landing-card' }, h('h2', null, ico('map'), '幫自己的旅行做一個'), ...googleSteps),
    CFG.DEMO !== false ? h('section', { class: 'card landing-card' },
      h('h2', null, ico('sakura'), '先看範例旅行'),
      h('p', { class: 'muted' }, '東京 5 天的範例：記帳、打勾、改行程都可以試，重新整理就恢復原狀，不會存。'),
      h('a', { class: 'land-go ghost', href: './?demo' }, '👀 打開範例旅行')) : null,
    h('section', { class: 'card landing-card' },
      h('h2', null, ico('memo'), '能做什麼'),
      h('ul', { class: 'land-feat' },
        h('li', null, '💰 記帳、自動換匯、算好誰該給誰多少'),
        h('li', null, '🗓️ 每天行程、地圖路線、天氣、日出日落'),
        h('li', null, '🚆 交通、航班、租車：一鍵查路線，誰先回家也看得到'),
        h('li', null, '🏠 住宿和交通費一鍵記到帳上'),
        h('li', null, '🍙 美食景點清單，一鍵排進行程或導航'),
        h('li', null, '🚕 給司機看：當地語言大字地址'),
        h('li', null, '🧳 行李清單，每個人勾自己的'),
        h('li', null, '✏️ 全團一起改，即時同步'))),
    sponsorFooter()].filter(Boolean));
  window.applyScene?.(null);
}

function loadError(err) {
  const msg = {
    net: ['連不上網路', '請確認手機有網路，再按右上角 ⟳ 重新整理。'],
    notpublic: ['這趟旅行還沒開放', '試算表的主人需要在 Apps Script「部署」時把「誰可以存取」設成「所有人」。如果剛剛才部署，請等一分鐘再試。'],
  }[err] || ['找不到這趟旅行', CFG.BACKEND === 'cf'
    ? '網址可能少複製了一段，或是這趟旅行已經被刪除（旅程結束 30 天後會自動刪除）。請跟揪團的人確認網址。'
    : '網址可能少複製了一段，或是試算表已經刪除／重新部署。請跟揪團的人再要一次網址。'];
  document.body.classList.add('no-data');
  return h('section', { class: 'card landing-card' },
    h('h2', null, '😢 ', msg[0]),
    h('p', null, msg[1]),
    h('div', { class: 'land-row' },
      h('button', { class: 'btn primary-btn', onclick: () => location.reload() }, '⟳ 再試一次'),
      h('button', { class: 'btn', onclick: () => { CFG.forgetTrip?.(); location.href = './'; } }, '回 JoTrip 首頁')));
}

/* ---------- 啟動 ---------- */

document.getElementById('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) goTab(b.dataset.view);
});
const tabY = {}; // 每個分頁滑到哪裡（關掉網頁就重來）
function goTab(view) {
  const same = view === state.view; // 再點一次目前的分頁：回到最上面
  tabY[state.view] = window.scrollY;
  state.view = view;
  if (state.expenseOpen || state.addPlace || state.driver || state.addOpen) { state.expenseOpen = false; state.addPlace = null; state.driver = null; state.addOpen = null; document.body.classList.remove('sheet-open'); }
  history.replaceState(null, '', '#' + state.view);
  render();
  window.scrollTo(0, same ? 0 : tabY[view] || 0);
}
/* 手機左右滑換分頁：往左滑到下一頁，往右滑回上一頁。
 * 自己會左右滑的東西（行程項目的打勾／刪除、日期列、地圖、表格）、輸入框、彈出的表單和編輯模式都不算；螢幕邊緣留給手機的返回手勢 */
(() => {
  const app = document.getElementById('app'), EDGE = 24;
  const SKIP = 'input, textarea, select, .swipe-row, .leaflet-container, .day-map, .sheet-backdrop, .driver, .filter-mini-wrap';
  let s = null;
  const shift = (x) => app.style.setProperty('--sx', x + 'px');
  const settle = () => { app.classList.add('sliding'); shift(0); clearTimeout(settle._t); settle._t = setTimeout(() => app.classList.remove('sliding', 'swiping-tab'), 240); };
  const canScrollX = (el) => { for (; el && el !== app; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; return false; };
  const cancel = () => { if (s?.lock) settle(); s = null; };
  app.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) return cancel();
    if (app.classList.contains('swiping-tab')) settle();
    const t = e.touches[0];
    if (state.edit || t.clientX < EDGE || t.clientX > innerWidth - EDGE || (window.visualViewport?.scale || 1) > 1.05 || document.body.classList.contains('typing')
      || getComputedStyle(document.getElementById('tabs')).display === 'none' /* 首頁、打不開旅行時沒有分頁 */ || document.body.classList.contains('sheet-open') || e.target.closest(SKIP) || canScrollX(e.target)) return (s = null);
    s = { x: t.clientX, y: t.clientY, t: e.timeStamp, dx: 0, lock: false };
    // 滑到一半畫面重畫（資料剛好到）：手指按著的東西已經不在頁面上，事件只會送到它身上，要自己接，不然畫面會歪在一邊
    const el = e.target, on = { touchmove: move, touchend: end, touchcancel: cancel };
    const relay = (ev) => {
      if (!app.contains(el)) on[ev.type](ev);
      if (ev.type !== 'touchmove') for (const k in on) el.removeEventListener(k, relay);
    };
    for (const k in on) el.addEventListener(k, relay, { passive: false });
  }, { passive: true });
  const move = (e) => {
    if (!s) return;
    const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.lock) {
      if (Math.abs(dy) > 10 && Math.abs(dy) * 1.8 > Math.abs(dx) || document.querySelector('.lifted')) return (s = null); // 在上下捲動，或長按拖卡片
      if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
      if (!e.cancelable) return (s = null);
      s.lock = true;
      app.classList.remove('sliding'); app.classList.add('swiping-tab');
    }
    if (e.cancelable) e.preventDefault(); // 換頁時不要同時上下捲
    s.dx = dx;
    shift(Math.round(nextTab(dx) ? dx * 0.6 : dx * 0.15)); // 第一頁、最後一頁再滑：只動一點點
  };
  const nextTab = (dx) => {
    const all = [...document.querySelectorAll('#tabs button')].map((b) => b.dataset.view);
    return all[all.indexOf(state.view) + (dx < 0 ? 1 : -1)];
  };
  const end = (e) => {
    if (!s?.lock) return (s = null);
    const { dx, t } = s, to = nextTab(dx), fast = Math.abs(dx) / Math.max(1, e.timeStamp - t) > 0.5;
    s = null;
    if (!to || Math.abs(dx) < (fast ? 40 : 90)) return settle();
    goTab(to);
    shift(dx < 0 ? 70 : -70); // 新的一頁從滑過來的那一邊進來
    void app.offsetWidth;
    settle();
  };
  app.addEventListener('touchmove', move, { passive: false });
  app.addEventListener('touchend', end);
  app.addEventListener('touchcancel', cancel);
})();
document.getElementById('editBtn').addEventListener('click', () => setEdit(!state.edit));
document.getElementById('editDone').addEventListener('click', () => setEdit(false));
document.getElementById('refreshBtn').addEventListener('click', () => {
  if (queuePending() || queue.busy) return toast('還在儲存，存好後畫面會自動更新');
  load._last = Date.now();
  geoPauseUntil = 0; // 查座標失敗後停的 30 分鐘：自己按重新整理就馬上再試
  const btn = document.getElementById('refreshBtn');
  btn.classList.add('spinning');
  Promise.resolve(load(true)).catch(() => {}).finally(() => setTimeout(() => btn.classList.remove('spinning'), 400));
});
// 捲過封面後，右上角按鈕改成頂端細條（樣式在 styles.css）；往下捲時細條和右下角新增按鈕藏起來，往上捲或捲到底就出現
(() => {
  const hero = document.querySelector('.hero');
  let lastY = window.scrollY;
  const onScroll = () => {
    const y = window.scrollY;
    const past = !!hero && y > hero.offsetTop + hero.offsetHeight - 60;
    document.body.classList.toggle('scrolled', past);
    if (!past) document.body.classList.remove('bar-hide');
    else if (Math.abs(y - lastY) > 8) document.body.classList.toggle('bar-hide', y > lastY);
    if (!past || Math.abs(y - lastY) > 8) lastY = y;
    if (y + window.innerHeight >= document.documentElement.scrollHeight - 8) document.body.classList.remove('bar-hide');
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();
window.addEventListener('beforeunload', (e) => { if (queuePending() || queue.busy) { e.preventDefault(); e.returnValue = ''; } });
// iPhone 關掉 App 不會觸發 beforeunload：切到背景時先把還沒存的記在手機裡（下次打開補送），也試著馬上送
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && queuePending()) { persistQueue(); clearTimeout(queue.timer); flush(); } });
// 自動更新：畫面開著時每隔 REFRESH_MINUTES 分鐘抓一次；切回這個分頁時超過 1 分鐘也會抓。
// 編輯中、還有修改沒存完、或網頁在背景時都不抓。
function autoRefresh(minMs) {
  if (document.visibilityState !== 'visible' || state.edit || state.expenseOpen || state.addPlace || state.addOpen || state.driver || queuePending() || queue.busy || !state.data) return;
  if (Date.now() - (load._last || 0) < minMs) return;
  load._last = Date.now();
  load(true, true, true).catch(() => {});
  loadFx(); // 匯率超過 6 小時才會真的重抓
}
const REFRESH_MS = Math.max(1, Number(CFG.REFRESH_MINUTES) || 3) * 60000;
setInterval(() => autoRefresh(REFRESH_MS), 20000);
document.addEventListener('visibilitychange', () => autoRefresh(60000));

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
// 分頁列和頁首的插圖
if (window.ICONS) {
  const TAB_ICONS = { money: 'piggy', plan: 'cal', places: 'onigiri', pack: 'suitcase', notes: 'memo' };
  document.querySelectorAll('#tabs [data-view] .ti').forEach((el) => { el.innerHTML = ICONS[TAB_ICONS[el.parentElement.dataset.view]] || ''; });
}
// 頁首場景：先用上次存的資料，載入後 renderHeader 會再依行程更新
try { window.applyScene?.(JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')); } catch { window.applyScene?.(null); }
applyTheme(); // 主題：先用這支手機上次的，資料載入後再依旅行設定更新
// Cloudflare 版沒有試算表：編輯列、重新整理按鈕的說法跟著換
if (CFG.BACKEND === 'cf') {
  document.querySelector('.eb-long').textContent = '：修改會自動存到雲端，大家都看得到';
  document.querySelector('.eb-short').textContent = '・自動存到雲端';
  document.getElementById('refreshBtn').title = '重新載入';
}
if (CFG.APPS_SCRIPT_URL) {
  load._last = Date.now();
  Promise.resolve(load(false)).finally(restoreQueue);
  loadFx();
} else if (CFG.IMPORT) showImport();
else showLanding();
