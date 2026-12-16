// JoTrip API（Cloudflare Worker + D1）：不用 Google 試算表的旅行。
// 回應格式跟 Apps Script 版（apps-script/WebApi.gs）一樣，網頁兩種都能讀。
//
//  POST /api/trips             建立旅行 {title, start, days, people, region, sample, theme?, currency?, pack?, password, turnstile?} → {ok, id}
//                              currency: 記帳貨幣（TWD、AUD…，預設台幣）
//                              pack: 'none' 行李清單空白（預設帶依目的地和季節的建議清單）
//  GET  /api/t/:id?b=…         讀取 {title, updated, source, kit, sheets, bookmark}
//                              讀取走最近的 D1 讀取副本；b 是上次拿到的 bookmark，保證至少讀到那時候的資料
//  GET  /api/t/:id?geocode=[…] 地名 → 座標（OpenStreetMap Nominatim，結果存在 D1）
//  POST /api/t/:id             修改 {token, ops:[…]} → 讀取的格式 + {ok, results, conflicts}
//                              刪除整趟旅行 {token, action:'delete'}
//                              換編輯密碼 {token: 舊密碼, action:'password', password: 新密碼} → {ok, changed}
//  POST /api/phrase            日常用語自動翻譯 {zh, lang（「日文」）, cc} → {ok, local, en, roman}（Workers AI，兩種旅行都用，不用密碼）
//  排程（每天）                 旅程最後一天過後 KEEP_DAYS 天自動刪除
import { buildTrip, SHEETS } from './template.js';
import { applyOp, SETTINGS, titleOp } from './ops.js';
import { targetLang, translatePhrase } from './translate.js';

const KIT_VERSION = 2; // 2：有「設定」分頁（整趟旅行的主題）
const KEEP_BATCHES = 200; // 記住最近幾次存檔的代號：重送之前可能有別人存過
const MAX_DATA = 1800 * 1000; // 位元組（UTF-8）：D1 一格最多 2 MB
const MAX_BODY = 200 * 1024;
const PW_FAILS_PER_IP = 20;    // 同一個 IP 10 分鐘內最多錯幾次密碼（所有旅行加起來）
const PW_FAILS_PER_TRIP = 100; // 同一趟旅行 10 分鐘內最多錯幾次（擋分散的猜測；比較高，免得被人故意鎖住）
const GEOCODE_PER_IP_PER_DAY = 600;
const PHRASE_PER_IP_PER_DAY = 60;
const PHRASE_PER_DAY = 1000; // 整個網站一天最多翻幾句：一句大約 3 neurons，最長的句子也不會超過每天的免費額度
const CREATE_PER_IP_PER_DAY = 20;
const CREATE_PER_DAY = 1000;
const KEEP_DAYS = 30; // 旅程結束後保留幾天

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
});
const fail = (error, status = 400, extra = {}) => {
  // 記一行原因到 Workers Logs（後台看得到每個 4xx 是為什麼）；不記 IP、密碼
  if (status < 500) console.log(JSON.stringify({ rejected: status, error }));
  return json({ ok: false, error, ...extra }, status);
};

export default {
  async scheduled(event, env) {
    const r = await cleanup(env);
    console.log('cleanup', JSON.stringify(r));
    await snapshot(env, r.deleted);
  },
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    try {
      // 防大量請求（wrangler.toml 的 RL）：IPv6 用前 64 位元算同一個來源
      if (env.RL) {
        let ip = req.headers.get('CF-Connecting-IP') || 'local';
        if (ip.includes(':')) ip = ip.split(':').slice(0, 4).join(':');
        const { success } = await env.RL.limit({ key: ip });
        if (!success) return fail('請求太頻繁，請稍後再試', 429);
      }
      if (url.pathname === '/api/trips' && req.method === 'POST') return await createTrip(req, env);
      if (url.pathname === '/api/phrase' && req.method === 'POST') return await phraseRoute(req, env);
      const m = /^\/api\/t\/([A-Za-z0-9]{12})$/.exec(url.pathname);
      if (m && req.method === 'GET') {
        const bm = url.searchParams.get('b') || '';
        if (url.searchParams.has('geocode')) return await geocodeRoute(req, env, m[1], url.searchParams.get('geocode'), bm);
        const res = await readTrip(env, m[1], bm);
        if (res.ok) ctx?.waitUntil(markSeen(env, m[1])); // 統計不拖慢回應
        return res;
      }
      if (m && req.method === 'POST') return await editTrip(req, env, m[1]);
      if (url.pathname === '/' || url.pathname === '/api') return json({ ok: true, name: 'JoTrip API', kit: KIT_VERSION });
      return fail('找不到', 404);
    } catch (e) {
      if (e instanceof ClientError) return fail(e.message, e.status);
      console.error(e);
      return fail('伺服器暫時有問題，請稍後再試', 500); // 不把內部錯誤訊息給外面看
    }
  },
};

/* ---------- 共用 ---------- */

/* D1 讀取副本：讀取從最近的副本拿（歐美打開比較快），寫入一律回主資料庫。
 * 副本可能晚一點點才更新，所以每次回應都附上 bookmark，網頁下次讀取帶回來（?b=），
 * 就一定讀得到自己剛改的、剛建立的。沒開讀取副本時全部都走主資料庫，一樣能用。 */
const BOOKMARK_RE = /^[\w.:-]{1,200}$/;
function readSession(env, bm) {
  try { return env.DB.withSession(BOOKMARK_RE.test(bm || '') ? bm : 'first-unconstrained'); }
  catch { return env.DB.withSession('first-unconstrained'); }
}
/** 讀一列；副本上找不到（例如朋友在旅行剛建好時就打開）再問一次主資料庫 */
async function readRow(env, bm, sql, id) {
  let db = readSession(env, bm), row = null;
  try { row = await db.prepare(sql).bind(id).first(); }
  catch (e) { if (!bm) throw e; } // bookmark 壞掉：當成沒帶，下面改問主資料庫
  if (!row) { db = env.DB.withSession('first-primary'); row = await db.prepare(sql).bind(id).first(); }
  return { row, bookmark: db.getBookmark() || '' };
}

function newId() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const b = crypto.getRandomValues(new Uint8Array(12));
  return [...b].map((x) => abc[x % abc.length]).join('');
}

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const hashPassword = (salt, pw) => sha256(salt + '\u0000' + String(pw).trim());

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

/** 給使用者看的錯誤（格式不對、太大…），其他錯誤一律只回「伺服器暫時有問題」 */
class ClientError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

async function readBody(req) {
  if (Number(req.headers.get('Content-Length') || 0) > MAX_BODY) throw new ClientError('請求太大', 413);
  const text = await req.text();
  if (text.length > MAX_BODY) throw new ClientError('請求太大', 413);
  let body;
  try { body = JSON.parse(text); } catch { throw new ClientError('無法解析請求內容'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ClientError('無法解析請求內容');
  return body;
}

/** 限制次數用的 IP 代號：不存原本的 IP（雜湊過）；IPv6 用前 64 位元（同一台機器很容易換後半段） */
async function ipKey(req) {
  let ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (ip.includes(':')) ip = ip.split(':').slice(0, 4).join(':');
  return (await sha256('jotrip-ip|' + ip)).slice(0, 16);
}

function payload(row, sheets) {
  const end = endDateOf(sheets, row.updated);
  return { title: row.title, updated: new Date(row.updated).toISOString(), source: 'live', backend: 'cf', kit: KIT_VERSION,
    end, expires: addDays(end, KEEP_DAYS), keepDays: KEEP_DAYS, sheets };
}

/* ---------- 自動刪除：旅程最後一天過後 KEEP_DAYS 天 ---------- */

const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (iso, n) => isoDay(Date.parse(iso + 'T00:00:00Z') + n * 864e5);

/** 行程表第 1 列最晚的日期；沒有日期的話用最後修改那天（沒在用的旅行一樣會被清掉） */
function endDateOf(sheets, updated) {
  let best = '';
  for (const x of sheets?.['行程表']?.rows?.[0] || []) {
    const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(x?.v || '');
    if (!m) continue;
    const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if (!isNaN(Date.parse(d)) && d > best) best = d;
  }
  return best || isoDay(updated || Date.now());
}

async function cleanup(env) {
  // 舊資料還沒記結束日的先補上
  const { results: missing } = await env.DB.prepare("SELECT id, data, updated FROM trips WHERE end_date = '' LIMIT 500").all();
  for (const r of missing) {
    await env.DB.prepare('UPDATE trips SET end_date = ? WHERE id = ?').bind(endDateOf(JSON.parse(r.data), r.updated), r.id).run();
  }
  const cutoff = addDays(isoDay(Date.now()), -KEEP_DAYS); // end_date 早於這天 → 已經過了保留期
  const del = await env.DB.prepare("DELETE FROM trips WHERE end_date != '' AND end_date < ?").bind(cutoff).run();
  // 次數限制的紀錄只留當天的（裡面是雜湊過的 IP 代號）
  await env.DB.prepare("DELETE FROM limits WHERE k LIKE 'pw:%' OR (k != 'all' AND k != 'osm' AND day < ?)").bind(isoDay(Date.now())).run();
  // 順便清掉半年沒用到的地點快取
  await env.DB.prepare('DELETE FROM geo WHERE ts < ?').bind(Date.now() - 180 * 864e5).run();
  return { backfilled: missing.length, deleted: del.meta.changes, cutoff };
}

/* ---------- 使用統計（只記每天的總數，不記是誰、哪趟旅行） ----------
 * stats 表一天一列一個項目：create 新建旅行、active 當天被打開的不同旅行數、save 存檔次數、
 * expense 新增的記帳筆數、trips 當天結束時還在的旅行總數、deleted 過期自動刪掉的。
 * 看統計：node tools/stats.js */

const twDay = (t = Date.now()) => new Date(t + 8 * 3600e3).toISOString().slice(0, 10); // 台灣的日期

async function stat(env, k, n = 1) {
  if (!n) return;
  try {
    await env.DB.prepare('INSERT INTO stats (day, k, n) VALUES (?1, ?2, ?3) ON CONFLICT(day, k) DO UPDATE SET n = n + ?3')
      .bind(twDay(), k, n).run();
  } catch (e) { console.error('stat', e.message); } // 統計壞了不影響正常使用
}

/** 一趟旅行一天只算一次「有人打開」：trips.seen 記最後打開的日期，同一天再打開不會寫入 */
async function markSeen(env, id) {
  try {
    const r = await env.DB.prepare('UPDATE trips SET seen = ?1 WHERE id = ?2 AND seen != ?1').bind(twDay(), id).run();
    if (r.meta.changes) await stat(env, 'active');
  } catch (e) { console.error('seen', e.message); }
}

/** 每天清理完記一次總數（排程在台灣凌晨 3 點跑，算前一天的） */
async function snapshot(env, deleted) {
  try {
    const day = twDay(Date.now() - 864e5);
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM trips').first();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO stats (day, k, n) VALUES (?1, ?2, ?3) ON CONFLICT(day, k) DO UPDATE SET n = ?3').bind(day, 'trips', n),
      env.DB.prepare('INSERT INTO stats (day, k, n) VALUES (?1, ?2, ?3) ON CONFLICT(day, k) DO UPDATE SET n = ?3').bind(day, 'deleted', deleted || 0),
    ]);
  } catch (e) { console.error('snapshot', e.message); }
}

/* ---------- 日常用語自動翻譯 ---------- */

async function phraseRoute(req, env) {
  const body = await readBody(req);
  const zh = String(body.zh || '').replace(/\s+/g, ' ').trim();
  if (!zh) return fail('請先填中文');
  if (zh.length > 60) return fail('句子太長了，請在 60 個字以內');
  const L = targetLang(String(body.lang || ''), body.cc);
  if (!L) return fail('認不出目的地的語言，請自己填');
  if (!env.AI) return fail('自動翻譯還沒開放', 503);
  if (!(await bump(env, 'ph:' + (await ipKey(req)), PHRASE_PER_IP_PER_DAY))) return fail('今天自動翻譯太多次了，請明天再試，或自己填', 429);
  if (!(await bump(env, 'ph-all', PHRASE_PER_DAY))) return fail('今天的自動翻譯用完了，請明天再試，或自己填', 429);
  let card = null;
  try { card = await translatePhrase(env, L, zh); } catch (e) { console.error('phrase', e.message); } // 不記句子內容
  return card ? json({ ok: true, ...card }) : fail('翻譯沒有成功，請再試一次，或自己填', 502);
}

/* ---------- 建立 ---------- */

async function bump(env, key, limit) {
  const day = new Date().toISOString().slice(0, 10);
  const r = await env.DB.prepare(
    `INSERT INTO limits (k, day, n) VALUES (?1, ?2, 1)
     ON CONFLICT(k) DO UPDATE SET n = CASE WHEN day = ?2 THEN n + 1 ELSE 1 END, day = ?2
     RETURNING n`).bind(key, day).first();
  return r.n <= limit;
}

async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true; // 沒設定就不檢查（本機開發）
  if (!token) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  const r = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(8000) })).json();
  return !!r.success;
}

async function createTrip(req, env) {
  const d = await readBody(req);
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const title = String(d.title || '').trim().slice(0, 60);
  const start = String(d.start || '').trim();
  const days = parseInt(d.days, 10);
  const region = String(d.region || '').trim().slice(0, 80);
  const people = (Array.isArray(d.people) ? d.people : String(d.people || '').split(/[,，、;；\s]+/))
    .map((x) => String(x).trim().slice(0, 20)).filter(Boolean);
  const password = String(d.password || '').trim();
  if (!title) return fail('請填旅行名稱');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || isNaN(new Date(start + 'T00:00:00Z'))) return fail('出發日格式不對');
  if (!(days >= 1 && days <= 60)) return fail('天數要在 1～60 之間');
  if (!region) return fail('請填要去哪裡');
  if (people.length < 1 || people.length > 8) return fail('成員要有 1～8 個人');
  if (new Set(people).size !== people.length) return fail('成員名字不能重複');
  if (password.length < 4 || password.length > 40) return fail('編輯密碼要 4～40 個字');
  if (!(await verifyTurnstile(env, d.turnstile, ip))) return fail('人機驗證沒有通過，請重新整理再試一次', 403);
  if (!(await bump(env, 'ip:' + (await ipKey(req)), CREATE_PER_IP_PER_DAY)) || !(await bump(env, 'all', CREATE_PER_DAY))) {
    return fail('今天建立的旅行太多了，請明天再試', 429);
  }

  // 用目的地判斷國家（範本的日常用語、之後查地址的語言）
  let cc = '';
  try { cc = (await geocode(env, [region.split(/->|→/).pop().trim()], ''))[region.split(/->|→/).pop().trim()]?.cc || ''; } catch {}
  const sheets = buildTrip({ title, start, days, people, region, sample: d.sample === true, cc, pack: d.pack !== 'none' }); // 預設不放範例，讓使用者自己填
  if (d.theme && d.theme !== '經典' && SETTINGS.主題.includes(d.theme)) applyOp(sheets, { op: 'setting', sheet: '設定', key: '主題', v: d.theme });
  if (d.currency && d.currency !== 'TWD' && SETTINGS.記帳貨幣.includes(d.currency)) applyOp(sheets, { op: 'setting', sheet: '設定', key: '記帳貨幣', v: d.currency });
  const id = newId();
  const salt = newId();
  const now = Date.now();
  const db = env.DB.withSession('first-primary');
  await db.prepare(
    'INSERT INTO trips (id, title, data, salt, pw, cc, version, created, updated, end_date) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)',
  ).bind(id, title, JSON.stringify(sheets), salt, await hashPassword(salt, password), cc, now, now, endDateOf(sheets, now)).run();
  await stat(env, 'create');
  return json({ ok: true, id, bookmark: db.getBookmark() || '' });
}

/* ---------- 讀取 ---------- */

async function readTrip(env, id, bm) {
  const { row, bookmark } = await readRow(env, bm, 'SELECT title, data, updated FROM trips WHERE id = ?', id);
  if (!row) return fail('找不到這趟旅行', 404);
  return json({ ...payload(row, JSON.parse(row.data)), bookmark });
}

/* ---------- 修改 ---------- */

/** 密碼檢查：先把這次算進「嘗試次數」（原子操作，同時送一堆請求也不會超過上限），對了再退回去。
 * 同一個 IP 10 分鐘最多錯 PW_FAILS_PER_IP 次；同一趟旅行最多 PW_FAILS_PER_TRIP 次。 */
async function checkPassword(req, env, id, token) {
  const db = env.DB.withSession('first-primary');
  const now = Date.now(), win = 10 * 60e3;
  const ipK = 'pw:' + (await ipKey(req)), bucket = 'pw' + Math.floor(now / win);
  const ipN = (await env.DB.prepare(
    `INSERT INTO limits (k, day, n) VALUES (?1, ?2, 1)
     ON CONFLICT(k) DO UPDATE SET n = CASE WHEN day = ?2 THEN n + 1 ELSE 1 END, day = ?2
     RETURNING n`).bind(ipK, bucket).first()).n;
  const row = await db.prepare(
    `UPDATE trips SET fails = CASE WHEN fail_ts > ?1 THEN fails + 1 ELSE 1 END, fail_ts = CASE WHEN fail_ts > ?1 THEN fail_ts ELSE ?2 END
     WHERE id = ?3 RETURNING salt, pw, fails`).bind(now - win, now, id).first();
  const refund = () => env.DB.batch([
    env.DB.prepare('UPDATE limits SET n = MAX(n - 1, 0) WHERE k = ? AND day = ?').bind(ipK, bucket),
    env.DB.prepare('UPDATE trips SET fails = MAX(fails - 1, 0) WHERE id = ?').bind(id),
  ]);
  if (!row) { await refund(); return fail('找不到這趟旅行', 404); }
  if (ipN > PW_FAILS_PER_IP || row.fails > PW_FAILS_PER_TRIP) { await refund(); return fail('密碼錯太多次，請 10 分鐘後再試', 429, { auth: false }); }
  if (!sameString(await hashPassword(row.salt, String(token || '')), row.pw)) return fail('編輯密碼錯誤', 403, { auth: false });
  await refund();
  return null;
}

/** 換編輯密碼（舊密碼已經檢查過）。條件帶上舊的 salt：兩個人同時換，只有先到的算數 */
async function changePassword(env, id, old, password) {
  if (password.length < 4 || password.length > 40) return fail('編輯密碼要 4～40 個字');
  const db = env.DB.withSession('first-primary');
  const row = await db.prepare('SELECT salt, pw FROM trips WHERE id = ?').bind(id).first();
  if (!row) return fail('找不到這趟旅行', 404);
  if (!sameString(await hashPassword(row.salt, old), row.pw)) return fail('編輯密碼錯誤', 403, { auth: false });
  const salt = newId();
  const upd = await db.prepare('UPDATE trips SET salt = ?, pw = ? WHERE id = ? AND salt = ?').bind(salt, await hashPassword(salt, password), id, row.salt).run();
  if (!upd.meta.changes) return fail('剛剛有人也在換密碼，請再試一次', 409);
  return json({ ok: true, changed: true });
}

async function editTrip(req, env, id) {
  const body = await readBody(req);
  const denied = await checkPassword(req, env, id, body.token);
  if (denied) return denied;
  if (body.action === 'password') return changePassword(env, id, String(body.token || ''), String(body.password || '').trim());
  const ops = Array.isArray(body.ops) ? body.ops.slice(0, 200) : [];
  const batch = typeof body.batch === 'string' && /^[\w-]{1,40}$/.test(body.batch) ? body.batch : '';
  for (let attempt = 0; attempt < 4; attempt++) {
    // 修改一律在主資料庫讀、寫；重試時開新的，才讀得到別人剛存的版本
    const db = env.DB.withSession('first-primary');
    const row = await db.prepare('SELECT * FROM trips WHERE id = ?').bind(id).first();
    if (!row) return fail('找不到這趟旅行', 404);
    const now = Date.now();
    if (body.action === 'delete') {
      await db.prepare('DELETE FROM trips WHERE id = ?').bind(id).run();
      return json({ ok: true, deleted: true });
    }
    // 同一批修改重送（上次網路斷掉、其實已經存到）：不再套用一次，免得記帳變兩筆
    const saved = String(row.last_batch || '').split(' ').filter(Boolean);
    if (batch && saved.includes(batch)) {
      return json({ ...payload(row, JSON.parse(row.data)), ok: true, results: [], conflicts: [], dup: true, bookmark: db.getBookmark() || '' });
    }
    const sheets = JSON.parse(row.data);
    const results = [], conflicts = [];
    let title = row.title;
    ops.forEach((op, i) => {
      if (op?.op === 'title') { const r = titleOp(title, op); if (r.ok) title = r.title; results.push({ i, ...r }); return; }
      // 「設定」分頁只能用 setting 改（只收認得的項目和值）
      if (op?.op === 'setting' ? op.sheet !== '設定' : !SHEETS.includes(op?.sheet)) { results.push({ i, ok: false, error: '不允許修改這個分頁' }); return; }
      let r;
      try { r = applyOp(sheets, op); } catch (e) { r = { ok: false, error: '有一項沒存到：' + e.message }; }
      if (r.conflict) conflicts.push({ i, current: r.current });
      results.push({ i, ...r });
    });
    const data = JSON.stringify(sheets);
    if (new TextEncoder().encode(data).length > MAX_DATA) return fail('這趟旅行的資料太多了，請刪掉一些舊資料');
    // 樂觀鎖：別人剛好同時存檔的話重來一次
    const upd = await db.prepare('UPDATE trips SET title = ?, data = ?, version = version + 1, updated = ?, end_date = ?, last_batch = ? WHERE id = ? AND version = ?')
      .bind(title, data, now, endDateOf(sheets, now), (batch ? [batch, ...saved] : saved).slice(0, KEEP_BATCHES).join(' '), id, row.version).run();
    if (!upd.meta.changes) continue;
    await stat(env, 'save');
    await stat(env, 'expense', ops.filter((op, i) => op?.sheet === '記帳' && (op.op === 'append' || op.op === 'insert') && results[i]?.ok).length);
    return json({ ...payload({ title, updated: now }, sheets), ok: true, results, conflicts, bookmark: db.getBookmark() || '' });
  }
  return fail('太多人同時在存檔，請再試一次', 409);
}

/* ---------- 地理編碼（OpenStreetMap Nominatim：每秒最多 1 次，結果存起來共用） ---------- */

const LANG = { JP: 'ja', KR: 'ko', TW: 'zh-TW', HK: 'zh-HK', MO: 'zh-HK', CN: 'zh-CN', TH: 'th', VN: 'vi', ID: 'id', MY: 'ms',
  FR: 'fr', DE: 'de', AT: 'de', CH: 'de', IT: 'it', ES: 'es', MX: 'es', PT: 'pt', BR: 'pt', NL: 'nl', CZ: 'cs', TR: 'tr', PL: 'pl' };
const BIG_TO_SMALL = new Set(['JP', 'KR', 'CN', 'TW', 'HK', 'MO']);
const GOOGLE_PER_REQUEST = 15;
const PER_REQUEST = 4; // 每個地點最多試幾種寫法，Cloudflare 免費版每個請求最多 50 次對外連線

async function geocodeRoute(req, env, id, raw, bm) {
  const { row } = await readRow(env, bm, 'SELECT cc, data FROM trips WHERE id = ?', id);
  if (!row) return fail('找不到這趟旅行', 404);
  if (!(await bump(env, 'geo:' + (await ipKey(req)), GEOCODE_PER_IP_PER_DAY))) return fail('今天查地點太多次了，請明天再試', 429);
  let qs;
  try { qs = JSON.parse(raw); } catch { return fail('geocode 格式不對'); }
  if (!Array.isArray(qs)) return fail('geocode 格式不對');
  const geo = await geocodeTrip(env, qs.slice(0, 25), row);
  const more = qs.slice(0, 25).some((q) => String(q || '').trim() && !(String(q).trim() in geo));
  return json({ geo, more, busy: !!geo.busy });
}

/** 行程表寫的區域（「東京都 -> 首爾特別市」拆成兩個） */
function regionsOf(sheets) {
  const row = (sheets?.['行程表']?.rows || []).find((r) => String(r?.[0]?.v || '').trim() === '區域') || [];
  return [...new Set(row.slice(1).flatMap((x) => String(x?.v || '').split(/->|→|➡️?|⇒|➝/)).map((x) => x.trim()).filter(Boolean))].slice(0, 12);
}

/**
 * 先在旅行的國家（建立時的目的地）找。找不到的，再看是不是跨國行程，或後來改了目的地：
 * 區域、機場不限國家；其他地點只找區域所在的那幾國，免得店名查不到時跑到不相干的國家。
 */
async function geocodeTrip(env, queries, row) {
  const cc = row.cc || '';
  const out = await geocode(env, queries, cc);
  let miss = Object.keys(out).filter((q) => out[q] === null);
  if (!cc || !miss.length) return out;
  const regions = regionsOf(JSON.parse(row.data));
  const opt = { googleOnly: !!(env.GOOGLE_GEO_URL && env.GOOGLE_GEO_KEY) }; // 備用的 OpenStreetMap 每秒只能查一次，這裡不再排隊
  const fill = async (qs, c) => {
    const g = await geocode(env, qs, c, opt);
    // 沒查成（不是查不到）的拿掉，網頁等一下再問
    for (const q of qs) if (g[q]) out[q] = g[q]; else if (g[q] === undefined) { delete out[q]; busy = true; } // busy：網頁隔幾秒再問，問幾次就停
    if (g.busy) busy = true;
    return g;
  };
  let busy = !!out.busy;
  const wide = (q) => regions.some((r) => r.includes(q)) || /機場|机场|空港|공항|airport/i.test(q);
  if (miss.some(wide)) await fill(miss.filter(wide), '');
  miss = miss.filter((q) => !wide(q));
  if (miss.length) {
    const at = await geocode(env, regions, cc, opt);
    const far = regions.filter((r) => !at[r]);
    if (far.length) Object.assign(at, await geocode(env, far, '', opt));
    const ccs = [...new Set(regions.map((r) => at[r]?.cc).filter((c) => c && c !== cc))].slice(0, 3);
    for (const c of ccs) {
      if (!miss.length) break;
      const g = await fill(miss, c);
      miss = miss.filter((q) => g[q] === null);
    }
  }
  if (busy && !out.busy) Object.defineProperty(out, 'busy', { value: true });
  return out;
}

/** 回傳 {q: {lat, lng, addr, cc} | null}；沒查到的（超過每次上限）不會出現在結果裡，網頁下次再問 */
async function geocode(env, queries, tripCc, { googleOnly = false } = {}) {
  const lang = LANG[tripCc] || (tripCc ? 'en' : 'zh-TW');
  const out = {};
  const gate = osmGate(env);
  let busy = false;
  let todo = [];
  const ck = (q) => `v3|${tripCc}|${lang}|${q}`; // v3：先用 Google 查
  const save = (q, res) => env.DB.prepare('INSERT OR REPLACE INTO geo (k, json, ts) VALUES (?, ?, ?)').bind(ck(q), JSON.stringify(res), Date.now()).run();
  const list = [...new Set(queries.map((q) => String(q || '').trim().slice(0, 200)).filter(Boolean))];
  // 快取一次查完（一個請求能做的資料庫查詢有上限）
  const hits = new Map();
  if (list.length) {
    const { results } = await env.DB.prepare(`SELECT k, json, ts FROM geo WHERE k IN (${list.map(() => '?').join(',')})`).bind(...list.map(ck)).all();
    for (const r of results) hits.set(r.k, r);
  }
  for (const q of list) {
    const hit = hits.get(ck(q));
    // 查不到的結果 7 天後再試
    if (hit && (hit.json !== 'null' || Date.now() - hit.ts < 7 * 864e5)) out[q] = JSON.parse(hit.json);
    else todo.push(q);
  }
  // 1. 先問網站擁有者的 Google 地點查詢服務（geocoder/Geocoder.gs），準很多
  if (todo.length && env.GOOGLE_GEO_URL && env.GOOGLE_GEO_KEY) {
    const batch = todo.slice(0, GOOGLE_PER_REQUEST);
    try {
      const u = `${env.GOOGLE_GEO_URL}?key=${encodeURIComponent(env.GOOGLE_GEO_KEY)}&lang=${encodeURIComponent(lang)}&cc=${tripCc}&q=${encodeURIComponent(JSON.stringify(batch))}`;
      const j = await (await fetch(u, { signal: AbortSignal.timeout(25000) })).json();
      if (j?.ok) {
        let refined = 0;
        for (const q of batch) {
          let g = j.geo?.[q];
          if (!g) { if (googleOnly) out[q] = null; continue; } // 只問了 Google：不記成「查不到」
          // Google 只給到城市／鄉鎮（店名常這樣）：在附近幾公里內用 OpenStreetMap 找這家店，找到就用它
          if (!precise(g) && !/^https?:\/\//i.test(q) && refined < 3 && !busy) {
            refined++;
            const near = await nominatimSearch(gate, q, lang, tripCc, g).catch((e) => { if (e instanceof OsmBusy) busy = true; return null; });
            if (near && precise(near)) g = near;
          }
          out[q] = g; await save(q, g);
        }
      }
    } catch (e) { console.warn('Google 地點查詢失敗', e?.message); }
    todo = todo.filter((q) => !(q in out));
  }
  // 2. Google 查不到（或額度用完）的，改用 OpenStreetMap
  if (googleOnly) todo = [];
  for (const q of todo.slice(0, PER_REQUEST)) {
    if (busy) break;
    let res = null;
    try { res = /^https?:\/\//i.test(q) ? await geocodeLink(gate, q, lang, tripCc) : await searchLoose(gate, q, lang, tripCc); }
    catch (e) { if (e instanceof OsmBusy) { busy = true; break; } } // 排不到隊：不存「查不到」，網頁等一下再問
    out[q] = res;
    await save(q, res);
  }
  if (busy) Object.defineProperty(out, 'busy', { value: true }); // 不會出現在 JSON 裡
  return out;
}

const NOMINATIM = 'https://nominatim.openstreetmap.org';
/* OpenStreetMap 的公用查詢規定整個網站每秒最多 1 次。Worker 同時有很多個在跑，彼此不知道對方，
 * 所以在 D1 的 limits 表放一列 osm：n 是「最後一個排到的時間」。每次要查先用一個原子的 upsert 排一個位子
 * （上一個位子 + 1.1 秒，或現在），再等到那個時間才送出。隊伍已經排超過 6 秒就不排了（不佔位子），
 * 回傳 busy，網頁等一下再問。 */
const OSM_GAP = 1100, OSM_MAX_WAIT = 6000, OSM_BUDGET = 20000;
class OsmBusy extends Error {}
function osmGate(env) {
  const deadline = Date.now() + OSM_BUDGET; // 一個請求最多排 20 秒，剩下的讓網頁下次再問
  return async () => {
    const now = Date.now();
    if (now > deadline) throw new OsmBusy();
    const r = await env.DB.prepare(
      `INSERT INTO limits (k, day, n) VALUES ('osm', '', ?1)
       ON CONFLICT(k) DO UPDATE SET n = MAX(n + ?2, ?1) WHERE n + ?2 <= ?1 + ?3
       RETURNING n`).bind(now, OSM_GAP, Math.min(OSM_MAX_WAIT, deadline - now)).first();
    if (!r) throw new OsmBusy();
    const wait = r.n - Date.now();
    if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
  };
}
const UA = { 'User-Agent': 'JoTrip/1.0 (travel planner)' };

/** 地址有沒有到路名、門牌這一級（沒有的話大概只到城市、鄉鎮） */
const precise = (g) => /[路街道號号巷弄段丁目番町通]|\d{2,}/.test(String(g?.addr || '').replace(/^\d{3,6}/, '').replace(/^〒?\d{3}-\d{4}/, ''));

async function nominatimSearch(gate, q, lang, onlyCc = '', near = null) {
  let only = onlyCc ? `&countrycodes=${onlyCc.toLowerCase()}` : ''; // 限定在旅行的國家，免得跑到別的國家去
  // near：只在這個點附近（約 ±8 公里）找
  if (near) only += `&bounded=1&viewbox=${near.lng - 0.08},${near.lat + 0.08},${near.lng + 0.08},${near.lat - 0.08}`;
  await gate();
  const r = await fetch(`${NOMINATIM}/search?format=jsonv2&limit=1&addressdetails=1&accept-language=${encodeURIComponent(lang)}${only}&q=${encodeURIComponent(q)}`, { headers: { ...UA, 'Accept-Language': lang }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const [g] = await r.json();
  if (!g) return null;
  const cc = String(g.address?.country_code || '').toUpperCase();
  return { lat: Number(g.lat), lng: Number(g.lon), addr: formatAddr(g, cc), cc };
}

async function nominatimReverse(gate, lat, lng, lang) {
  await gate();
  const r = await fetch(`${NOMINATIM}/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=${encodeURIComponent(lang)}&lat=${lat}&lon=${lng}`, { headers: { ...UA, 'Accept-Language': lang }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const g = await r.json();
  if (!g || g.error) return null;
  const cc = String(g.address?.country_code || '').toUpperCase();
  return { addr: formatAddr(g, cc), cc };
}

/**
 * Google 地圖連結 → 座標。短網址（maps.app.goo.gl）先跟著轉址拿到完整網址；
 * 網址裡有座標就用座標（!3d…!4d… 是地點本身，@… 是地圖中心），沒有就用網址裡的地名去查。
 */
async function geocodeLink(gate, url, lang, cc = '') {
  let u = url;
  for (let hop = 0; hop < 6; hop++) {
    let host = '';
    try { host = new URL(u).hostname; } catch { return null; }
    if (host === 'consent.google.com') { const c = new URL(u).searchParams.get('continue'); if (c) { u = c; continue; } }
    if (!/(^|\.)goo\.gl$|^g\.co$/.test(host)) break;
    const r = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
    const loc = r.headers.get('location');
    if (!loc) break;
    u = new URL(loc, u).toString();
  }
  let full = u;
  try { full = decodeURIComponent(u); } catch {}
  const num = '(-?\\d{1,3}(?:\\.\\d+)?)'; // 字串裡的反斜線要寫兩次
  const m = new RegExp(`!3d${num}!4d${num}`).exec(full)
    || new RegExp(`[?&](?:q|query|ll|center|destination|daddr|sll)=${num},\\s*${num}`).exec(full)
    || new RegExp(`@${num},${num}`).exec(full);
  const place = /\/place\/([^/@?]+)/.exec(full)?.[1]?.replace(/\+/g, ' ')
    || (() => { try { const p = new URL(u).searchParams; return p.get('q') || p.get('query') || p.get('destination') || ''; } catch { return ''; } })();
  if (m) {
    const lat = Number(m[1]), lng = Number(m[2]);
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const rev = await nominatimReverse(gate, lat, lng, lang).catch((e) => { if (e instanceof OsmBusy) throw e; return null; });
    return { lat, lng, addr: rev?.addr || place || '', cc: rev?.cc || '' };
  }
  if (place && !/^https?:/i.test(place)) return searchLoose(gate, place, lang, cc);
  return null;
}

/**
 * 地名、地址逐步放寬再查：OpenStreetMap 查不到完整的門牌（例如「305新竹縣新埔鎮新民里中正路533號錢都日式涮涮鍋」），
 * 就依序試：拿掉國名和郵遞區號 → 拿掉店名 → 拿掉村里 → 只到路名 → 只到鄉鎮區。
 */
function looseCandidates(q) {
  const out = [q];
  let a = q.replace(/^(日本|대한민국|韓國|台灣|臺灣|中國|中国|泰國|ประเทศไทย|Japan|Korea|Taiwan|Thailand)\s*(?=\S)/i, '').replace(/^〒?\d{3}-?\d{0,4}\s*/, '').trim();
  out.push(a);
  const words = a.split(/\s+/).filter(Boolean);
  if (words.length > 1) { out.push(`${words.at(-1)} ${words.slice(0, -1).join(' ')}`, words.at(-1)); a = words.join(''); }
  const hao = a.search(/[號号番](?!地)/);
  if (hao > 0) {
    const addr = a.slice(0, hao + 1);
    const shop = a.slice(hao + 1).trim();
    out.push(addr, addr.replace(/[^縣市區鎮鄉]{1,4}[里村](?=.*[路街道])/, ''));
    var shopTown = shop && /^(.*?[縣市]?.*?[區鎮鄉市])/.exec(addr)?.[1];
  }
  // 先試路名（至少在對的那條路上），店名放後面（容易配到同名的別家）
  const road = /^(.*?(?:路|街|大道|通り|通|筋)(?:[一二三四五六七八九十\d]+段)?)/.exec(a.replace(/[^縣市區鎮鄉]{1,4}[里村](?=.*[路街道])/, ''))?.[1];
  if (road) out.push(road);
  if (shopTown) out.push(`${a.slice(hao + 1).trim()} ${shopTown}`);
  const town2 = /^(.{2,}?[區鎮鄉区町])/.exec(a)?.[1];
  if (town2) out.push(town2);
  return [...new Set(out.map((x) => x.trim()).filter((x) => x.length >= 2))].slice(0, 6);
}

async function searchLoose(gate, q, lang, cc = '') {
  for (const t of looseCandidates(q)) {
    const res = await nominatimSearch(gate, t, lang, cc);
    if (res) return res;
  }
  return null;
}

/** Nominatim 的地址是「小 → 大」用逗號隔開；東亞習慣「大 → 小」連在一起寫 */
function formatAddr(g, cc) {
  const parts = String(g.display_name || '').split(/,\s*/).filter(Boolean);
  const country = g.address?.country;
  const body = parts.filter((p) => p !== country && !/^\d{3}-?\d{4}$|^\d{5,6}$/.test(p));
  return BIG_TO_SMALL.has(cc) ? body.reverse().join(' ') : body.join(', ');
}
