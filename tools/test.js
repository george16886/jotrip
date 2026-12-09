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
  for (const m of ['ops', 'packlist', 'phrases', 'template']) {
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

  if (failed) { console.error(`\n${failed} 項沒通過`); process.exit(1); }
  console.log('\n全部通過');
})();
