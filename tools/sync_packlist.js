// 把 worker/src/packlist.js 的建議行李清單寫進 apps-script/WebApi.gs（Google 試算表版的範本用）：node tools/sync_packlist.js
// 「出發前要辦」（worker/src/template.js 的 PREP）也一起寫進去。
// 改了 packlist.js 或 PREP 就跑一次；tools/test.js 會檢查兩邊產生的清單一樣。
// 做法：拿掉 export，整段包進一個函式（避免名稱跟其他 .gs 撞到），WebApi.gs 用 TPL_PACK.packList(T)。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const lib = fs.readFileSync(path.join(ROOT, 'worker/src/packlist.js'), 'utf8')
  .replace(/^export\s+/gm, '')
  .trim();
const prep = /^const PREP = \{\n[\s\S]*?\n\};$/m.exec(fs.readFileSync(path.join(ROOT, 'worker/src/template.js'), 'utf8').replace(/\r\n/g, '\n'))?.[0];
if (!prep) throw new Error('template.js 找不到 PREP');
const exported = ['packList', 'packKey', 'seasonOf'];
for (const name of exported) if (!new RegExp(`\\b(function|const)\\s+${name}\\b`).test(lib)) throw new Error(`packlist.js 找不到 ${name}`);

const file = path.join(ROOT, 'apps-script/WebApi.gs');
const src = fs.readFileSync(file, 'utf8');
const start = '// packlist:start', end = '// packlist:end';
const a = src.indexOf(start), b = src.indexOf(end);
if (a < 0 || b < a) { console.error('WebApi.gs 找不到 // packlist:start … // packlist:end'); process.exit(1); }
const block = start + '（tools/sync_packlist.js 從 worker/src/packlist.js 和 template.js 的 PREP 產生，不要手改）\n' +
  'var TPL_PACK = (function () {\n' + lib + '\n\n/** 出發前要辦的事：[分類, 項目…]，依國家；_ 是其他國家 */\n' + prep + '\nreturn { ' + exported.join(', ') + ', PREP };\n})();\n';
fs.writeFileSync(file, src.slice(0, a) + block + src.slice(b));
console.log('已更新 apps-script/WebApi.gs 的 TPL_PACK');
