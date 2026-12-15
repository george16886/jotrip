// 在「試算表格子」上做跟 Apps Script 版 applyOp_ 一樣的修改（row / col 從 1 開始）
//
//  {op:'set', sheet, row, col, v, l?, old?, clearLink?}       修改一格；old 跟目前內容不同 → 衝突、不寫入
//  {op:'append', sheet, col, startRow, v, l?}                從 startRow 往下找第一個空格寫入
//  {op:'insert', sheet, startRow, endRow?, cols:{col:{v,l}}, checkCols?}
//        在 startRow ~ endRow-1 找第一個 checkCols 都空的列；找不到就在 endRow 前插一列（沒有 endRow 就加在最後）
//  {op:'deleteRow', sheet, row, col, old}                     刪整列（col/old 確認刪的是同一筆）
//  {op:'addSection', sheet:'記帳', name}                      記帳新增分類
//  {op:'moveRow', sheet, row, col, old, startRow, endRow?, checkCols?}  整列搬到另一個範圍（記帳改分類）
//  {op:'setStay', sheet:'行程表', col, nights, r1, r2, label?}  住宿從 col 那天開始住 nights 晚：r1～r2 列（住宿那幾列）合併 col～col+nights-1
//        label：r1 那列 A 欄應該是什麼，對不上（剛有人插入列）就不動
//  {op:'setting', sheet:'設定', key, v}                      整趟旅行的設定（例如 主題=繪本風）：A 欄找 key，寫在 B 欄；沒有「設定」分頁就建一個
//  {op:'member', sheet:'記帳', act:'rename'|'add'|'remove', names, i?, name?, share?, cells?}  改成員（只有 Cloudflare 版）
//        names：畫面上看到的成員，跟現在的不同就不動；cells：改名時一起改的航班格子 [{row, col, old, v}]
//  記帳的操作可以帶 mv（畫面上那份資料是第幾版成員）：之後有人加減成員、欄位移動了，會先換算再套用（見 rebase）

const MAX_ROWS = 2000;
const MAX_COLS = 120;
const MAX_TEXT = 5000;

const cellV = (sh, r, c) => sh.rows[r - 1]?.[c - 1]?.v ?? '';
const lastRow = (sh) => sh.rows.length;

/** 數字照試算表的習慣存：去掉千分位、最多兩位小數。
 * 0 開頭（電話、郵遞區號）和超過 15 位數（訂位代號）不動，不然會變成別的數字 */
function normalize(v) {
  v = v === undefined || v === null ? '' : String(v);
  if (v.length > MAX_TEXT) throw new Error('文字太長了');
  if (/^-?[1-9]\d{0,2}(,\d{3}){1,4}(\.\d+)?$|^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v.trim())) {
    const n = Number(v.trim().replace(/,/g, ''));
    if (Number.isFinite(n)) return String(Math.round(n * 100) / 100);
  }
  return v;
}

function safeLink(l) {
  if (!l) return '';
  l = String(l);
  return /^https?:\/\//i.test(l) && l.length < 2000 ? l : '';
}

function write(sh, r, c, v, l) {
  if (r < 1 || c < 1 || r > MAX_ROWS || c > MAX_COLS) throw new Error('超出範圍');
  v = normalize(v);
  while (sh.rows.length < r) sh.rows.push([]);
  const row = sh.rows[r - 1] || (sh.rows[r - 1] = []);
  while (row.length < c) row.push(null);
  const link = safeLink(l);
  row[c - 1] = v === '' ? null : link ? { v, l: link } : { v };
  // 修剪尾巴的空格子、空列
  while (row.length && row[row.length - 1] === null) row.pop();
  while (sh.rows.length && !(sh.rows[sh.rows.length - 1] || []).length) sh.rows.pop();
}

function insertRowBefore(sh, r) {
  // r 從 1 開始；下面的列、合併範圍都往下移一列
  if (sh.rows.length >= MAX_ROWS || r > MAX_ROWS) throw new Error('超出範圍');
  while (sh.rows.length < r - 1) sh.rows.push([]);
  sh.rows.splice(r - 1, 0, []);
  sh.merges = (sh.merges || []).map(([r0, c0, r1, c1]) => (r0 >= r - 1 ? [r0 + 1, c0, r1 + 1, c1] : r1 >= r - 1 ? [r0, c0, r1 + 1, c1] : [r0, c0, r1, c1]));
}

function deleteRow(sh, r) {
  const i = r - 1;
  sh.rows.splice(i, 1);
  sh.merges = (sh.merges || []).flatMap(([r0, c0, r1, c1]) => {
    if (r0 === i && r1 === i) return [];
    if (r0 > i) return [[r0 - 1, c0, r1 - 1, c1]];
    if (r1 >= i) return [[r0, c0, r1 - 1, c1]];
    return [[r0, c0, r1, c1]];
  });
  while (sh.rows.length && !(sh.rows[sh.rows.length - 1] || []).length) sh.rows.pop();
}

function findTargetRow(sh, startRow, endRow, checkCols) {
  const end = endRow || lastRow(sh) + 1;
  for (let r = Math.max(1, startRow); r < end; r++) {
    if (checkCols.every((c) => cellV(sh, r, c) === '')) return { row: r, inserted: false };
  }
  if (endRow) { insertRowBefore(sh, endRow); return { row: endRow, inserted: true }; }
  return { row: lastRow(sh) + 1, inserted: false };
}

/** 記帳：「item」那一列的下一列開始是分類和明細 */
function expenseFirstRow(sh) {
  const i = sh.rows.findIndex((row) => String(row?.[1]?.v || '').toLowerCase() === 'item');
  return Math.max(2, i + 2);
}

/** 「設定」分頁能改的項目和可以填的值 */
// 記帳貨幣：總花費、結算用的貨幣（空白 = 台幣）；要跟 app.js 的 HOME_CODES 一樣（tools/test.js 會檢查）
export const SETTINGS = { 主題: ['', '經典', '繪本風', '像素風', '素描風', '手繪風', '梵谷風'],
  記帳貨幣: ['', 'TWD', 'HKD', 'MOP', 'CNY', 'SGD', 'MYR', 'JPY', 'KRW', 'THB', 'PHP', 'IDR', 'VND', 'INR', 'AUD', 'NZD', 'USD', 'CAD',
  'GBP', 'EUR', 'CHF', 'SEK', 'NOK', 'DKK', 'ISK', 'CZK', 'HUF', 'PLN', 'TRY', 'AED', 'MXN'] };

/* ---------- 記帳的成員（第 1 列 C 欄開始：成員…、分攤（空的）、TOTAL） ----------
 * 加減成員會移動後面的欄位。離線的手機可能晚一點才送出照舊欄位寫的帳，
 * 所以每次改成員都記在 sh.mlog（改之前的名字、做了什麼），sh.mver 是總次數，用來把舊的操作換算成現在的欄位。 */
const P0 = 3; // 第一位成員的欄
const MAX_PEOPLE = 8;
const KEEP_LOG = 50;
const splitColOf = (names) => P0 + names.length;

function moneyNames(sh) {
  const names = [];
  while (cellV(sh, 1, P0 + names.length) !== '' && names.length < MAX_COLS) names.push(cellV(sh, 1, P0 + names.length));
  const s = splitColOf(names), head = expenseFirstRow(sh) - 1;
  return names.length && cellV(sh, 1, s + 1).toUpperCase() === 'TOTAL' && cellV(sh, head, s).trim() === '分攤' ? names : null;
}

/** 分攤寫了誰（成員的編號），一個都對不到是空的；規則跟 app.js 的 parseSplit 一樣 */
function splitIdx(v, names) {
  const low = names.map((n) => n.toLowerCase());
  const toks = String(v || '').split(/[,，、/]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)
    .flatMap((t) => (low.includes(t) ? [t] : t.split(/\s+/)));
  return [...new Set(toks.map((t) => low.indexOf(t)).filter((i) => i >= 0))].sort((a, b) => a - b);
}

/** 分攤那格換成改成員之後的寫法。空白是「大家平分」：加了不分攤舊帳的人，就要寫出原本的名字 */
function splitAfter(v, e) {
  const idx = splitIdx(v, e.names);
  const all = !idx.length || idx.length === e.names.length;
  if (e.act === 'rename') return idx.map((i) => (i === e.i ? e.name : e.names[i])).join(',');
  if (e.act === 'add') return all ? (e.share ? '' : e.names.join(',')) : idx.map((i) => e.names[i]).join(',');
  return all ? '' : idx.filter((i) => i !== e.i).map((i) => e.names[i]).join(',');
}

/** 照舊成員欄位寫的操作 → 現在的欄位。回傳新的操作，或 { error } */
function rebase(sh, op) {
  const ver = sh.mver || 0, log = sh.mlog || [];
  const from = Number.isInteger(op.mv) && op.mv >= 0 && op.mv < ver ? op.mv : ver;
  if (from === ver || (op.op !== 'set' && op.op !== 'insert')) return op;
  if (ver - from > log.length) return { error: '成員改過很多次了，這筆沒有存，請重新記一次' };
  for (const e of log.slice(log.length - (ver - from))) {
    const s = splitColOf(e.names), gone = { error: `「${e.names[e.i]}」已經不在成員裡，這筆沒有存，請重新記一次` };
    const col = (c) => (e.act === 'add' ? (c >= s ? c + 1 : c) : e.act === 'remove' && c > P0 + e.i ? c - 1 : c);
    const isGone = (c) => e.act === 'remove' && c === P0 + e.i;
    // 只分給被移除的那個人：沒有人可以分
    const lost = (v) => { const x = splitIdx(v, e.names); return e.act === 'remove' && x.length === 1 && x[0] === e.i && e.names.length > 1; };
    if (op.op === 'set') {
      const c = Number(op.col);
      if (isGone(c)) return gone;
      if (c === s) {
        if (lost(op.v)) return gone;
        op = { ...op, v: splitAfter(op.v, e), ...(op.old != null ? { old: splitAfter(op.old, e) } : {}) };
      }
      op = { ...op, col: col(c) };
    } else {
      const cols = {};
      for (const [k, x] of Object.entries(op.cols || {})) {
        if (isGone(Number(k))) return gone;
        cols[col(Number(k))] = x;
      }
      if (cols[2]) { // 一筆支出
        const v = op.cols[s]?.v || '';
        if (lost(v)) return gone;
        const now = splitAfter(v, e);
        if (now) cols[col(s)] = { v: now }; else delete cols[col(s)];
      }
      op = { ...op, cols };
    }
  }
  return op;
}

function memberOp(sheets, sh, op) {
  const names = moneyNames(sh);
  if (!names) return { ok: false, error: '記帳分頁的欄位跟預期不一樣，不能改成員' };
  if (JSON.stringify(op.names) !== JSON.stringify(names)) return { ok: false, error: '成員剛被別人改過，請再試一次' };
  if (!['rename', 'add', 'remove'].includes(op.act)) return { ok: false, error: '未知的操作 member ' + op.act };
  const i = op.act === 'add' ? -1 : op.i;
  if (op.act !== 'add' && !(Number.isInteger(i) && i >= 0 && i < names.length)) return { ok: false, error: '找不到這位成員' };
  const name = String(op.name ?? '').trim().replace(/\s+/g, ' ');
  if (op.act !== 'remove') {
    if (!name || name.length > 20) return { ok: false, error: '名字要 1～20 個字' };
    if (/[,，、/;；()（）]/.test(name)) return { ok: false, error: '名字不能有逗號、頓號、斜線、分號、括號' };
    if (/^(total|分攤)$/i.test(name)) return { ok: false, error: '不能用「' + name + '」當名字' };
    if (names.some((n, k) => k !== i && n.toLowerCase() === name.toLowerCase())) return { ok: false, error: '已經有「' + name + '」了' };
  }
  if (op.act === 'add' && names.length >= MAX_PEOPLE) return { ok: false, error: `最多 ${MAX_PEOPLE} 位成員` };
  if (op.act === 'remove' && names.length < 2) return { ok: false, error: '至少要有一位成員' };

  const s = splitColOf(names), rows = [];
  for (let r = expenseFirstRow(sh); r <= lastRow(sh); r++) {
    const b = cellV(sh, r, 2);
    if (b !== '' && b !== 'Clear') rows.push(r);
  }
  if (op.act === 'remove') {
    for (const r of rows) {
      const paid = cellV(sh, r, P0 + i).trim(), idx = splitIdx(cellV(sh, r, s), names);
      if ((paid !== '' && Number(paid) !== 0) || (idx.includes(i) && idx.length < names.length)) {
        return { ok: false, error: `「${cellV(sh, r, 2)}」是「${names[i]}」付的或有分攤，請先改那筆` };
      }
    }
  }
  // 先檢查全部的格子，沒問題才開始改（要嘛全改，要嘛都不改）
  const cells = op.act === 'rename' && Array.isArray(op.cells) ? op.cells.slice(0, 200) : [];
  const plan = sheets['行程表'];
  for (const x of cells) {
    if (!plan || !Number.isInteger(x?.row) || !Number.isInteger(x?.col) || x.row < 1 || x.col < 2 || x.row > MAX_ROWS || x.col > MAX_COLS
      || !x.old || cellV(plan, x.row, x.col) !== x.old || typeof x.v !== 'string' || x.v.length > MAX_TEXT) return { ok: false, error: '航班剛被別人改過，請再試一次' };
  }

  const e = { act: op.act, names, ...(op.act !== 'add' ? { i } : {}), ...(op.act !== 'remove' ? { name } : {}), ...(op.act === 'add' && op.share === true ? { share: true } : {}) };
  for (const r of rows) {
    const v = splitAfter(cellV(sh, r, s), e);
    if (v !== cellV(sh, r, s)) write(sh, r, s, v);
  }
  if (op.act === 'add') {
    sh.rows.forEach((row) => { if (row && row.length >= s) row.splice(s - 1, 0, null); });
    sh.merges = sh.merges.map(([r0, c0, r1, c1]) => [r0, c0 >= s - 1 ? c0 + 1 : c0, r1, c1 >= s - 1 ? c1 + 1 : c1]);
  }
  if (op.act === 'remove') {
    const c = P0 + i - 1;
    sh.rows.forEach((row) => { if (row && row.length > c) { row.splice(c, 1); while (row.length && row[row.length - 1] === null) row.pop(); } });
    sh.merges = sh.merges.filter((m) => !(m[1] === c && m[3] === c)).map(([r0, c0, r1, c1]) => [r0, c0 > c ? c0 - 1 : c0, r1, c1 >= c ? c1 - 1 : c1]);
  } else {
    sh.rows[0][(op.act === 'add' ? s : P0 + i) - 1] = { v: name }; // 不經過 write：名字是數字也照原樣留著
  }
  for (const x of cells) write(plan, x.row, x.col, x.v, plan.rows[x.row - 1][x.col - 1]?.l);
  sh.mver = (sh.mver || 0) + 1;
  sh.mlog = [...(sh.mlog || []), e].slice(-KEEP_LOG);
  return { ok: true };
}

export function applyOp(sheets, op) {
  if (op.op === 'setting') {
    const key = String(op.key || ''), v = String(op.v ?? '');
    if (!SETTINGS[key]) return { ok: false, error: '不認得這個設定' };
    if (!SETTINGS[key].includes(v)) return { ok: false, error: '這個設定不能填「' + v + '」' };
    const s = (sheets['設定'] ||= { rows: [[{ v: '項目' }, { v: '設定' }]], merges: [] });
    let r = s.rows.findIndex((row, i) => i > 0 && String(row?.[0]?.v || '').trim() === key);
    if (r < 0) { r = s.rows.length; s.rows.push([{ v: key }]); }
    write(s, r + 1, 2, v, '');
    return { ok: true };
  }
  const sh = sheets[op.sheet];
  if (!sh) return { ok: false, error: '找不到分頁 ' + op.sheet };
  sh.merges = sh.merges || [];
  if (op.op === 'member') return op.sheet === '記帳' ? memberOp(sheets, sh, op) : { ok: false, error: '不允許修改這個分頁' };
  if (op.sheet === '記帳') {
    op = rebase(sh, op);
    if (op.error) return { ok: false, error: op.error };
  }
  const row = Number(op.row), col = Number(op.col);
  // 列、欄號碼一律要是範圍內的整數（不然一個操作就能塞出幾十萬列）
  const bad = (x, max) => x !== undefined && x !== null && x !== '' && !(Number.isInteger(Number(x)) && Number(x) >= 1 && Number(x) <= max);
  if (bad(op.row, MAX_ROWS) || bad(op.col, MAX_COLS) || bad(op.startRow, MAX_ROWS + 1) || bad(op.endRow, MAX_ROWS + 1) || bad(op.r1, MAX_ROWS) || bad(op.r2, MAX_ROWS)
    || Object.keys(op.cols || {}).some((c) => bad(c, MAX_COLS)) || (Array.isArray(op.checkCols) ? op.checkCols : []).some((c) => bad(c, MAX_COLS))) {
    return { ok: false, error: '超出範圍' };
  }
  if (op.endRow && Number(op.endRow) < (Number(op.startRow) || 1)) return { ok: false, error: '超出範圍' };

  if (op.op === 'set') {
    if (op.old !== undefined && op.old !== null) {
      const cur = cellV(sh, row, col);
      if (cur !== op.old) return { ok: false, conflict: true, current: cur };
    }
    write(sh, row, col, op.v, op.clearLink ? '' : op.l);
    return { ok: true };
  }
  if (op.op === 'append') {
    let r = Math.max(Number(op.startRow) || 1, 1);
    while (cellV(sh, r, col) !== '') r++;
    write(sh, r, col, op.v, op.l);
    return { ok: true, row: r };
  }
  if (op.op === 'insert') {
    const cols = Object.keys(op.cols || {}).map(Number);
    if (!cols.length) return { ok: false, error: '沒有要寫入的內容' };
    const check = op.checkCols?.length ? op.checkCols.map(Number) : cols;
    const t = findTargetRow(sh, Number(op.startRow) || 1, op.endRow ? Number(op.endRow) : 0, check);
    cols.forEach((c) => write(sh, t.row, c, op.cols[c]?.v, op.cols[c]?.l));
    return { ok: true, row: t.row };
  }
  if (op.op === 'addSection') {
    const name = String(op.name || '').trim();
    if (!name) return { ok: false, error: '分類名稱是空的' };
    const first = expenseFirstRow(sh);
    let clearAt = 0;
    for (let r = first; r <= lastRow(sh); r++) {
      const a = cellV(sh, r, 1).trim(), b = cellV(sh, r, 2);
      if (a === name && b === '') return { ok: false, error: '已經有「' + name + '」這個分類' };
      if (!clearAt && b.trim() === 'Clear') clearAt = r;
    }
    let at;
    if (clearAt) { insertRowBefore(sh, clearAt); insertRowBefore(sh, clearAt); at = clearAt + 1; }
    else at = Math.max(lastRow(sh) + 2, first);
    write(sh, at, 1, name);
    return { ok: true, row: at };
  }
  if (op.op === 'moveRow') {
    let src = row;
    const cur = cellV(sh, src, col);
    if (cur !== op.old) return { ok: false, conflict: true, current: cur };
    const t = findTargetRow(sh, Number(op.startRow) || 1, op.endRow ? Number(op.endRow) : 0, (op.checkCols || [col]).map(Number));
    if (t.inserted && t.row <= src) src++;
    const copy = JSON.parse(JSON.stringify(sh.rows[src - 1] || []));
    if (t.row > MAX_ROWS) return { ok: false, error: '超出範圍' };
    while (sh.rows.length < t.row) sh.rows.push([]);
    sh.rows[t.row - 1] = copy;
    deleteRow(sh, src);
    return { ok: true, row: t.row > src ? t.row - 1 : t.row };
  }
  if (op.op === 'setStay') {
    const r1 = Number(op.r1), r2 = Number(op.r2), n = Number(op.nights);
    if (!(r1 >= 1 && r2 >= r1 && r2 - r1 <= 10)) return { ok: false, error: '住宿列的範圍不對' };
    if (!(col >= 2 && n >= 1 && n <= 60)) return { ok: false, error: '住宿晚數要在 1～60 之間' };
    if (col + n - 1 > MAX_COLS) return { ok: false, error: '超出範圍' };
    if (op.label !== undefined && cellV(sh, r1, 1).trim() !== op.label) return { ok: false, error: '行程表剛被改過，請重新整理再試一次' };
    const c0 = col - 1, c1 = col - 1 + n - 1; // 從 0 開始的欄
    const inRows = (m) => m[0] >= r1 - 1 && m[0] <= r2 - 1;
    const anchorEmpty = (c) => { for (let r = r1; r <= r2; r++) if (cellV(sh, r, c + 1) !== '') return false; return true; };
    // 跟別段住宿重疊就不行；空的合併範圍（沒填資料的舊住宿）直接拿掉
    for (const m of sh.merges.filter(inRows)) {
      if (m[1] === c0 || m[3] < c0 || m[1] > c1) continue;
      if (!anchorEmpty(m[1])) return { ok: false, error: '跟其他住宿的日期重疊了' };
    }
    for (let c = c0 + 1; c <= c1; c++) {
      if (sh.merges.some((m) => inRows(m) && m[1] <= c && m[3] >= c)) continue; // 會被拿掉的空合併範圍
      if (!anchorEmpty(c)) return { ok: false, error: '跟其他住宿的日期重疊了' };
    }
    sh.merges = sh.merges.filter((m) => !(inRows(m) && m[1] <= c1 && m[3] >= c0));
    if (n > 1) for (let r = r1; r <= r2; r++) sh.merges.push([r - 1, c0, r - 1, c1]);
    return { ok: true };
  }
  if (op.op === 'deleteRow') {
    const cur = cellV(sh, row, col);
    if (cur !== op.old) return { ok: false, conflict: true, current: cur };
    deleteRow(sh, row);
    return { ok: true };
  }
  return { ok: false, error: '未知的操作 ' + op.op };
}
