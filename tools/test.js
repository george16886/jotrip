// 部署前的檢查（tools/deploy.js 會先跑這支）：node tools/test.js
//  - apps-script/ 的 .gs、網站的 .js 能被解析（語法正確），worker/src 的模組載入得了
//  - WebApi.gs 有 doGet / doPost；範本產生的試算表格式正確
//  - Apps Script 程式裡沒有寫死金鑰（金鑰、密碼放「指令碼屬性」）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
let failed = 0;
const check = (ok, msg) => { console.log((ok ? '  ✓ ' : '  ✗ ') + msg); if (!ok) failed++; };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

(async () => {
  const gsFiles = fs.readdirSync(path.join(ROOT, 'apps-script')).filter((f) => f.endsWith('.gs')).map((f) => 'apps-script/' + f);
  const jsFiles = ['config.js', 'demo.js', 'app.js', 'icons.js', 'scene.js', 'share.js', 'print.js', 'sw.js'].filter((f) => fs.existsSync(path.join(ROOT, f)));
  for (const file of [...gsFiles, ...jsFiles]) {
    let err = '';
    try { new vm.Script(read(file), { filename: file }); } catch (e) { err = e.message; }
    check(!err, `${file} 語法${err ? '錯誤：' + err : '正確'}`);
  }

  const mods = {};
  for (const m of ['ops', 'packlist', 'phrases', 'template', 'translate']) {
    let err = '';
    try { mods[m] = await import(pathToFileURL(path.join(ROOT, 'worker/src', m + '.js')).href); } catch (e) { err = e.message; }
    check(!err, `worker/src/${m}.js 載入${err ? '失敗：' + err : '正常'}`);
  }

  const api = read('apps-script/WebApi.gs');
  check(/function doGet\s*\(/.test(api) && /function doPost\s*\(/.test(api), 'WebApi.gs 有 doGet 和 doPost');
  for (const file of gsFiles) check(!/AIza[\w-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(read(file)), `${file} 沒有寫死金鑰`);

  if (mods.template) {
    const s = mods.template.buildTrip({ title: '測試', start: '2027-01-20', days: 5, people: ['甲', '乙'], region: '東京', sample: true, cc: 'JP' });
    check(mods.template.SHEETS.every((n) => s[n]?.rows), '範本有全部分頁');
    const pack = mods.template.buildTrip({ title: '測試', start: '2027-01-20', days: 7, people: ['甲'], region: '札幌', cc: 'JP' })['物品'].rows;
    check(pack[0]?.[6]?.v === '須採購' && pack.slice(1).every((r) => !r[6]), '行李清單沒有蓋到「須採購」那欄');
  }
  if (mods.ops && mods.template) {
    const s = mods.template.buildTrip({ title: '測試', start: '2027-01-20', days: 3, people: ['甲'], region: '首爾', cc: 'KR' });
    const r = mods.ops.applyOp(s, { op: 'set', sheet: '備註', row: 9, col: 1, v: 'hi', old: '' });
    check(r.ok && s['備註'].rows[8][0].v === 'hi', '修改（set）正常');
    check(mods.ops.applyOp(s, { op: 'setting', sheet: '設定', key: '主題', v: '亂填' }).ok === false, '設定只收認得的值');
  }

  // 改成員（Cloudflare 版）：欄位移動、分攤跟著改、晚到的舊帳換算到現在的欄位
  if (mods.ops && mods.template) {
    const s = mods.template.buildTrip({ title: '測試', start: '2027-01-20', days: 3, people: ['甲', '乙'], region: '首爾', cc: 'KR' });
    const M = s['記帳'], go = (op) => mods.ops.applyOp(s, { sheet: '記帳', ...op });
    const spend = (item, split, mv) => go({ op: 'insert', startRow: 8, endRow: 9, checkCols: [2], mv, cols: { 2: { v: item }, 3: { v: '100' }, ...(split ? { 5: { v: split } } : {}), 6: { v: '註' } } });
    const row = (item) => (M.rows.find((r) => r?.[1]?.v === item) || []).map((x) => x?.v || '').join('|');
    spend('早餐', '', 0);
    check(go({ op: 'member', act: 'add', names: ['甲', '乙'], name: '丙' }).ok && row('早餐') === '|早餐|100|||甲,乙|註', '加成員：舊帳維持原本的人平分');
    check(go({ op: 'member', act: 'rename', names: ['甲', '乙', '丙'], i: 0, name: '丁' }).ok && row('早餐') === '|早餐|100|||丁,乙|註', '改名字：分攤一起改');
    check(spend('午餐', '甲', 0).ok && row('午餐') === '|午餐|100|||丁|註', '改成員之前記的帳晚到，也會記到對的欄位');
    check(!go({ op: 'member', act: 'remove', names: ['丁', '乙', '丙'], i: 0 }).ok, '有帳的人不能移除');
    check(go({ op: 'member', act: 'remove', names: ['丁', '乙', '丙'], i: 2 }).ok && M.rows[0].map((x) => x?.v || '').join('|') === '||丁|乙||TOTAL', '移除成員：欄位收回來');
    check(!go({ op: 'member', act: 'add', names: ['甲', '乙'], name: '戊' }).ok, '成員被別人改過就不動');
  }

  if (mods.ops) {
    const t = mods.ops.titleOp;
    check(t('舊', { v: ' 新  名稱 ', old: '舊' }).title === '新 名稱' && !t('舊', { v: ' ', old: '舊' }).ok && !t('舊', { v: 'x'.repeat(61), old: '舊' }).ok && !t('別人改的', { v: '新', old: '舊' }).ok, '改旅行名稱：空白、太長、別人剛改過都不動');
  }

  // 改日期、加減天數（Cloudflare 版）
  if (mods.ops && mods.template) {
    const s = mods.template.buildTrip({ title: '測試', start: '2027-02-26', days: 3, people: ['甲'], region: '首爾', cc: 'KR' });
    const P = s['行程表'], dates = () => P.rows[0].slice(1).map((x) => x.v);
    const go = (start, days, d = dates()) => mods.ops.applyOp(s, { op: 'days', sheet: '行程表', dates: d, start, days });
    const add = (col) => mods.ops.applyOp(s, { op: 'append', sheet: '行程表', col, startRow: 23, v: '景福宮' });
    check(go('2027-02-27', 4).ok && dates().join() === '2027-02-27,2027-02-28,2027-03-01,2027-03-02' && P.rows[1][4].v === '首爾', '改出發日、加一天：日期接得上，區域照最後一天');
    add(5);
    check(!go('2027-02-27', 3).ok && dates().length === 4, '最後一天還有行程就不能拿掉');
    check(mods.ops.applyOp(s, { op: 'set', sheet: '行程表', row: 23, col: 5, v: '', old: '景福宮' }).ok && go('2027-02-27', 3).ok && dates().length === 3, '清空後可以拿掉最後一天');
    check(!add(5).ok, '那天拿掉了，晚到的修改不會寫到看不見的地方');
    check(!go('2027-02-27', 5, ['2027-01-01']).ok && !go('2027-02-30', 3).ok && !go('2027-02-27', 61).ok, '日期被別人改過、格式不對、超過 60 天都不動');
  }

  // 記帳貨幣：網頁的選單（app.js HOME_CODES）、Worker（ops.js）、Apps Script（WebApi.gs）三邊要一樣
  if (mods.ops) {
    const app = read('app.js');
    const m = /const HOME_CODES = \[([^\]]*)\]/.exec(app);
    const appCodes = m ? [...m[1].matchAll(/'([A-Z]{3})'/g)].map((x) => x[1]) : [];
    const workerCodes = mods.ops.SETTINGS.記帳貨幣.filter(Boolean);
    const g = /'記帳貨幣': \[([^\]]*)\]/.exec(api);
    const gasCodes = g ? [...g[1].matchAll(/'([A-Z]{3})'/g)].map((x) => x[1]) : [];
    check(appCodes.length > 0 && JSON.stringify(appCodes) === JSON.stringify(workerCodes) && JSON.stringify(appCodes) === JSON.stringify(gasCodes),
      '記帳貨幣的選項三邊一樣（app.js HOME_CODES、ops.js、WebApi.gs）');
    const t = mods.template.buildTrip({ title: '測試', start: '2027-01-20', days: 3, people: ['甲'], region: '雪梨', cc: 'AU' });
    check(mods.ops.applyOp(t, { op: 'setting', sheet: '設定', key: '記帳貨幣', v: 'AUD' }).ok, '可以設定記帳貨幣');
    check(mods.ops.applyOp(t, { op: 'setting', sheet: '設定', key: '記帳貨幣', v: 'XXX' }).ok === false, '記帳貨幣只收認得的');
  }

  // 建立旅行的選單：Google 試算表版（Setup.gs）要跟網站（app.js 的 createTripForm）一樣
  {
    const app = read('app.js').replace(/\r\n/g, '\n');
    const cut = (a, b) => { const i = app.indexOf(a); return app.slice(i, app.indexOf(b, i) + b.length); };
    let A = {}, G = {}, err = '';
    try {
      A = vm.runInNewContext(cut('const CURRENCIES = {', "'MXN'];") + '\n' + cut('const TZ_CUR = [', '\n];') + '\n({ CUR_BY_CODE, HOME_CODES, TZ_CUR })');
      vm.createContext(G);
      vm.runInContext(api + '\n' + read('apps-script/Setup.gs'), G);
    } catch (e) { err = e.message; }
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    check(!err && same(G.TK_CURRENCIES, A.HOME_CODES.map((c) => [c, A.CUR_BY_CODE[c].sym, A.CUR_BY_CODE[c].name])), 'Setup.gs 的記帳貨幣選單跟網站一樣' + (err ? '：' + err : ''));
    check(!err && same(G.TK_TZ_CUR.map(([re, c]) => [new RegExp(re).source, c]), A.TZ_CUR.map(([re, c]) => [re.source, c])), 'Setup.gs 依時區預設的貨幣跟網站一樣');
    const form = cut("name: 'theme' }", '記帳貨幣');
    check(!err && same(G.TK_THEMES, [...form.matchAll(/value: '([^']+)' \}, '([^']+)'/g)].map((m) => [m[1], m[2]])) && same(G.TK_THEMES.map((x) => x[0]), G.SETTINGS.主題.filter(Boolean)), 'Setup.gs 的外觀選單跟網站一樣');
  }

  // 日常用語自動翻譯：語言判斷、模型回答的整理（不會真的連 AI）
  if (mods.translate) {
    const { targetLang, parseCard } = mods.translate;
    check(targetLang('日文', '').key === 'ja' && targetLang('當地語言', 'JP').key === 'ja' && targetLang('', 'HK').key === 'yue' && targetLang('', 'US').key === 'en' && /Czechia/.test(targetLang('', 'CZ').name)
      && !targetLang('', 'TW') && !targetLang('', ''), '自動翻譯認得要翻成哪種語言');
    check(JSON.stringify(parseCard('```json\n{"local":"唔該","en":"Thanks","roman":"m4 goi1."}\n```', 'yue')) === JSON.stringify({ local: '唔該', en: 'Thanks', roman: 'm goi' })
      && parseCard('翻不出來', 'ja') === null && parseCard('{"local":1}', 'ja') === null, '自動翻譯的回答會整理，格式不對就不用');
  }

  // 日常用語：Apps Script 版（WebApi.gs 的 TPL_PHRASES，tools/sync_phrases.js 產生）要跟 phrases.js 一樣
  if (mods.phrases) {
    const ctx = {};
    vm.createContext(ctx);
    let err = '';
    try { vm.runInContext(api, ctx); } catch (e) { err = e.message; }
    const ccs = ['JP', 'KR', 'TH', 'VN', 'FR', 'DE', 'AT', 'ES', 'MX', 'IT', 'HK', 'US', 'GB', 'SG', 'TW', 'CN', 'BR', ''];
    const diff = err ? ccs : ccs.filter((cc) => JSON.stringify(ctx.tplPhraseList_(cc)) !== JSON.stringify(mods.phrases.phraseList(cc)));
    check(!diff.length, `WebApi.gs 的日常用語跟 phrases.js 一樣${diff.length ? `（不一樣：${diff.join(',') || '空白'}；跑 node tools/sync_phrases.js）` : ''}`);
    const D = mods.phrases.PHRASE_DATA;
    const lens = Object.values(D.langs).map((L) => L[1].length).concat(Object.values(D.roman).map((R) => R[0].length));
    check(lens.every((n) => n === D.base.length), '每種語言的句子數（含拼音）跟英文、中文對得上');
    check(Object.keys(D.roman).every((k) => !!D.langs[k][2] === !!D.roman[k][1]), '有「不要辣」的語言也有它的拼音');
  }

  // 行李清單：Apps Script 版（WebApi.gs 的 TPL_PACK，tools/sync_packlist.js 產生）要跟 packlist.js 一樣
  if (mods.packlist) {
    const ctx = {};
    vm.createContext(ctx);
    let err = '';
    try { vm.runInContext(api, ctx); } catch (e) { err = e.message; }
    const cases = [];
    for (const cc of ['JP', 'KR', 'TH', 'AU', 'GB', 'FR', 'US', 'BR', ''])
      for (const start of ['2027-01-20', '2027-04-10', '2027-07-05', '2027-12-24']) for (const days of [3, 7]) cases.push({ cc, start, days });
    const diff = err || !ctx.TPL_PACK ? cases : cases.filter((T) => JSON.stringify(ctx.TPL_PACK.packList(T)) !== JSON.stringify(mods.packlist.packList(T)));
    check(!diff.length, `WebApi.gs 的行李清單跟 packlist.js 一樣${diff.length ? `（${diff.length} 種情況不一樣；跑 node tools/sync_packlist.js）` : ''}`);
    if (!err && ctx.tplPackRows_) {
      const rows = ctx.tplPackRows_({ cc: 'JP', start: '2027-01-20', days: 7 });
      check(rows.length > 0 && rows.every((r) => !r[6]), 'Apps Script 版行李清單沒有蓋到「須採購」那欄');
      check(ctx.tplPackRows_({ cc: 'JP', start: '2027-01-20', days: 7, pack: false }).length === 0, 'Apps Script 版選「空白」就不放行李');
      // 出發前要辦：template.js、WebApi.gs（同步產生）、app.js 三份要一樣
      const prepOf = (f) => { const m = /^const PREP = (\{\n[\s\S]*?\n\});$/m.exec(read(f).replace(/\r\n/g, '\n')); return m && vm.runInNewContext('(' + m[1] + ')'); };
      const T1 = prepOf('worker/src/template.js'), A1 = prepOf('app.js'), G1 = ctx.TPL_PACK.PREP;
      const bad = !T1 || !A1 || !G1 ? ['找不到'] : [...new Set([T1, A1, G1].flatMap(Object.keys))].filter((k) => JSON.stringify(T1[k]) !== JSON.stringify(G1[k]) || JSON.stringify(T1[k]?.slice(1)) !== JSON.stringify(A1[k]?.[1]));
      check(!bad.length, `出發前要辦的清單三份一樣${bad.length ? `（${bad.join('、')}；WebApi.gs 跑 node tools/sync_packlist.js）` : ''}`);
      const p = ctx.tplPrepRow_({ cc: 'JP' });
      check(/出發前/.test(p[0]) && !p[6] && p.filter(Boolean).length === T1.JP.length, 'Apps Script 版第 1 列是出發前要辦，沒有蓋到「須採購」');
    }
    if (!err) {
      const text = ['7-11', '1/2', '50%', '10:30', '0912345678', '12345678901234567', '=1+1', 'TRUE', '1月2日', '$100', '7－11'];
      const raw = ['100', '-500', '12.5', '15,000', '2027-01-14', '晚餐', '✅ 散步', 'https://a.com/1', ''];
      const bad = [...text.filter((v) => !ctx.asText_(v)), ...raw.filter((v) => ctx.asText_(v))];
      check(!bad.length, `Apps Script 版寫入 7-11、1/2 這種字時不會變成日期${bad.length ? `（不對的：${bad.join('、')}）` : ''}`);
    }
  }

  if (failed) { console.error(`\n${failed} 項沒通過`); process.exit(1); }
  console.log('\n全部通過');
})();
