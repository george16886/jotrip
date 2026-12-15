/* 範例旅行（網址 ?demo）：不連任何後端，在瀏覽器裡用 Cloudflare 版同一份範本和修改邏輯
 * （worker/src/template.js、ops.js）假裝成伺服器。大家都能隨便改、打勾、記帳，
 * 修改只存在這個分頁裡，重新整理就回到原本的範例。 */
(function () {
  const C = window.TRIP_CONFIG;
  if (!C || !C.IS_DEMO) return;
  const NS = C.NS;

  // 每次打開都是全新的範例：清掉上次留下的資料、打勾、卡片順序（地點座標、匯率這些查詢結果留著）
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(NS) && !/(geo3|fx|tz)$/.test(k)) localStorage.removeItem(k);
    }
    localStorage.setItem(NS + 'edit-token', 'demo'); // 不用問編輯密碼
  } catch (e) {}

  const pad = (n) => String(n).padStart(2, '0');
  const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // 出發日：兩週後（天氣預報看得到最後幾天）
  const start = new Date(); start.setDate(start.getDate() + 14);

  let sheetsP = null, applyOp = null, titleOp = null, title = '範例：東京 5 天';
  const ready = () => (sheetsP ||= Promise.all([import('./worker/src/template.js'), import('./worker/src/ops.js')]).then(([T, O]) => {
    applyOp = O.applyOp; titleOp = O.titleOp;
    return T.buildTrip({ title: '範例：東京 5 天', start: isoDay(start), days: 5, people: ['小明', '小華', '阿美', '阿強'], region: '東京', sample: true, cc: 'JP' });
  }));

  let updated = Date.now();
  const payload = (sheets) => ({ title, updated: new Date(updated).toISOString(), source: 'live', backend: 'cf', kit: 2, demo: true, sheets });
  const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

  // 範例會查到的地名（區域、地址、地圖連結）：直接給座標，不用連地理編碼服務
  const GEO = [
    [['淺草寺'], 35.7148, 139.7967], [['晴空塔'], 35.7101, 139.8107], [['築地'], 35.6655, 139.7707],
    [['澀谷 Sky', '澀谷 SKY', 'SHIBUYA SKY'], 35.6585, 139.7022], [['思い出横丁'], 35.6930, 139.6995], [['浅草寺'], 35.7148, 139.7967], [['明治神宮'], 35.6764, 139.6993], [['上野公園'], 35.7156, 139.7745],
    [['一蘭'], 35.6905, 139.7036], [['浪花家'], 35.6556, 139.7365], [['東京タワー', '東京鐵塔', '芝公園'], 35.6586, 139.7454],
    [['新倉山', '浅間公園', '淺間公園'], 35.5013, 138.8018], [['大石公園'], 35.5235, 138.7385], [['ほうとう不動', '餺飥'], 35.5121, 138.7660], [['河口湖'], 35.5170, 138.7520],
    [['NRT', '成田'], 35.7720, 140.3929], [['浅草1丁目', '淺草'], 35.7119, 139.7966], [['西新宿1丁目', '新宿'], 35.6909, 139.6983],
  ];
  const geo = (qs) => {
    const out = {};
    for (const q0 of qs) {
      const q = String(q0 || '').trim();
      let text = q;
      try { text = new URL(q).searchParams.get('query') || q; } catch (e) {}
      const hit = text === '東京' ? [0, 35.6812, 139.7671] : GEO.find(([keys]) => keys.some((k) => text.includes(k)));
      out[q] = hit ? { lat: hit[1], lng: hit[2], addr: '', cc: 'JP' } : null;
    }
    return out;
  };

  const realFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (!url.startsWith('demo:')) return realFetch(input, init);
    const sheets = await ready();
    const q = url.indexOf('?geocode=');
    if (q >= 0) {
      let qs = [];
      try { qs = JSON.parse(decodeURIComponent(url.slice(q + 9))); } catch (e) {}
      return reply({ geo: geo(qs), more: false });
    }
    if ((init?.method || 'GET').toUpperCase() !== 'POST') return reply(payload(sheets));
    let body = {};
    try { body = JSON.parse(init.body || '{}'); } catch (e) {}
    if (body.action === 'delete') return reply({ ok: false, error: '範例旅行不能刪除，重新整理就會恢復原狀' });
    if (body.action === 'password') return reply({ ok: false, error: '範例旅行不能改密碼' });
    const results = [], conflicts = [];
    (Array.isArray(body.ops) ? body.ops : []).forEach((op, i) => {
      let r;
      try { r = op.op === 'title' ? titleOp(title, op) : applyOp(sheets, op); if (op.op === 'title' && r.ok) title = r.title; } catch (e) { r = { ok: false, error: e.message }; }
      if (r.conflict) conflicts.push({ i, current: r.current });
      results.push({ i, ...r });
    });
    updated = Date.now();
    return reply({ ...payload(sheets), ok: true, results, conflicts });
  };

})();
