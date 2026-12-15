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
