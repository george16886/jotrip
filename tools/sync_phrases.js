// 把 worker/src/phrases.js 的日常用語寫進 apps-script/WebApi.gs（Google 試算表版的範本用）：node tools/sync_phrases.js
// 改了 phrases.js 就跑一次；tools/test.js 會檢查兩邊一樣。
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

(async () => {
  const { PHRASE_DATA } = await import(pathToFileURL(path.join(__dirname, '../worker/src/phrases.js')).href);
  const file = path.join(__dirname, '../apps-script/WebApi.gs');
  const src = fs.readFileSync(file, 'utf8');
  const start = '// phrases:start', end = '// phrases:end';
  const a = src.indexOf(start), b = src.indexOf(end);
  if (a < 0 || b < a) throw new Error('WebApi.gs 找不到 // phrases:start … // phrases:end');
  const block = start + '（tools/sync_phrases.js 從 worker/src/phrases.js 產生，不要手改）\n' +
    'var TPL_PHRASES = ' + JSON.stringify(PHRASE_DATA, null, 1).replace(/\n\s*/g, ' ') + ';\n';
  fs.writeFileSync(file, src.slice(0, a) + block + src.slice(b));
  console.log('已更新 apps-script/WebApi.gs 的 TPL_PHRASES');
})().catch((e) => { console.error(e.message); process.exit(1); });
