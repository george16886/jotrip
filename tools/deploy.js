// 用 clasp 把 apps-script/ 的程式部署到 Google Apps Script 專案（做法參考 Telegram-Stock-Bot/tools/deploy.js；TripKit 和 Travel-Plan 用同一份）。
//
// 只要做一次：
//   1. 到 https://script.google.com/home/usersettings 開啟「Google Apps Script API」
//   2. npx @google/clasp@2.4.2 login（憑證存在家目錄的 .clasprc.json，不要 commit）
//   3. 把 deploy.example.json 複製成 deploy.json，填 Script ID（Apps Script →「專案設定」→ ID）
//
// 用法：node tools/deploy.js [目標...] [--force]
//
// 每個目標：先跑測試；把線上的專案拉到 .deploy/<目標>/（保留線上的 appsscript.json：時區、權限、網頁應用程式設定），
// 換成 repo 裡的程式檔後 push。
//   - clasp push 會刪掉線上有、但這次沒推上去的檔案。"keep" 列的線上檔案（例如 Code.gs，行程表的
//     =GOOGLEMAPS_DURATION() 要靠它）會原封不動一起推回去；其他多出來的檔案會先停下來列出，確認可以刪再加 --force。
//   - 有 "webappDeploymentId" 的話，把網頁應用程式換到剛推上去的新版本，網址不變（就是網站 config.js 的 …/s/<ID>/exec）。
// 不會動到觸發條件、指令碼屬性（EDIT_TOKEN、金鑰）和試算表內容。新的 OAuth 權限要到網頁上第一次執行時手動同意。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CLASP = process.env.CLASP || 'npx --yes @google/clasp@2.4.2'; // 2.x 的指令格式，3.x 不相容

function run(command, cwd) {
  const result = spawnSync(command, { cwd, shell: true, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`指令失敗（${result.status}）：${command}`);
}

const codeFiles = (dir) => fs.readdirSync(dir).filter((name) => /\.(js|gs|html)$/.test(name));
// Apps Script 裡的檔名（不含副檔名）：apps-script/WebApi.gs → WebApi
const scriptName = (file) => path.basename(file).replace(/\.(js|gs)$/, '');
const isPlaceholder = (v) => !v || /^PASTE/.test(v);

function deploy(name, target, force) {
  const dir = path.join(ROOT, '.deploy', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '.clasp.json'), JSON.stringify({ scriptId: target.scriptId, rootDir: '.' }));

  console.log(`\n=== ${name}：抓線上的專案 ===`);
  run(`${CLASP} pull`, dir);

  const wanted = target.files.map(scriptName);
  const keep = target.keep || [];
  const live = codeFiles(dir);
  const extra = live.filter((file) => {
    const n = file.replace(/\.(js|gs|html)$/, '');
    return !wanted.includes(n) && !keep.includes(n);
  });
  if (extra.length && !force) {
    throw new Error(`${name}：線上專案有 repo 沒有的檔案，push 會把它們刪掉：\n  ` + extra.join('\n  ') +
      '\n要留著的話加進 deploy.json 的 "keep"；確認可以刪的話加 --force 再跑一次。');
  }
  const missingKeep = keep.filter((n) => !live.some((file) => file.replace(/\.(js|gs|html)$/, '') === n));
  if (missingKeep.length) console.warn(`注意：${name} 線上沒有 keep 列的檔案：${missingKeep.join('、')}`);

  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'appsscript.json'), 'utf8'));
  if (manifest.timeZone !== 'Asia/Taipei') console.warn(`注意：${name} 專案時區是 ${manifest.timeZone}（觸發條件照這個時區跑）`);
  // repo 也有 appsscript.json 的話（TripKit 範本），跟線上的不一樣就提醒：部署保留線上的，要改請到 Apps Script 網頁上改
  const repoManifest = path.join(ROOT, 'apps-script', 'appsscript.json');
  if (fs.existsSync(repoManifest)) {
    const norm = (o) => JSON.stringify(o, Object.keys(o).sort());
    const mine = JSON.parse(fs.readFileSync(repoManifest, 'utf8'));
    if (norm(mine) !== norm(manifest) || JSON.stringify(mine.webapp) !== JSON.stringify(manifest.webapp)) {
      console.warn(`注意：${name} 線上的 appsscript.json 跟 repo 的 apps-script/appsscript.json 不一樣，這次保留線上的：
` + JSON.stringify(manifest, null, 2));
    }
  }
  if (manifest.runtimeVersion !== 'V8') throw new Error(`${name}：專案要用 V8 執行環境（專案設定 → 勾選「啟用 Chrome V8 執行階段支援」）`);
  const webapp = !isPlaceholder(target.webappDeploymentId);
  // clasp deploy 依 appsscript.json 的 webapp 設定更新部署；沒有這段的話網頁應用程式可能被改壞，先停下來
  if (webapp && !manifest.webapp) {
    throw new Error(`${name}：線上的 appsscript.json 沒有 "webapp" 設定，自動更新網頁應用程式可能會改掉存取權限。\n` +
      '請先在 Apps Script 網頁上用「部署 → 管理部署作業 → 編輯 → 新版本」部署一次，或把 webappDeploymentId 拿掉只推程式。');
  }
  if (webapp && manifest.webapp.access !== 'ANYONE_ANONYMOUS') {
    console.warn(`注意：${name} 網頁應用程式的存取權限是 ${manifest.webapp.access}，網站需要「所有人」（ANYONE_ANONYMOUS）才讀得到`);
  }

  // 換成 repo 的程式檔（keep 的線上檔案留著一起推回去）
  live.filter((file) => !keep.includes(file.replace(/\.(js|gs|html)$/, ''))).forEach((file) => fs.unlinkSync(path.join(dir, file)));
  target.files.forEach((file) => fs.copyFileSync(path.join(ROOT, file), path.join(dir, scriptName(file) + '.js')));

  console.log(`=== ${name}：推上 ${wanted.join('、')}${keep.length ? `（保留 ${keep.join('、')}）` : ''} ===`);
  run(`${CLASP} push --force`, dir);

  // 網頁應用程式跑的是固定版本：建立新版本，把原本的部署換過去（網址不變）
  if (webapp) {
    console.log(`=== ${name}：更新網頁應用程式 ===`);
    run(`${CLASP} deploy --deploymentId ${target.webappDeploymentId} --description "tools/deploy.js"`, dir);
  }
}

function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const configFile = path.join(ROOT, 'deploy.json');
  if (!fs.existsSync(configFile)) throw new Error('找不到 deploy.json：把 deploy.example.json 複製成 deploy.json，填好 Script ID。');
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  const names = args.filter((a) => !a.startsWith('--'));
  const targets = names.length ? names : Object.keys(config);
  targets.forEach((name) => {
    if (!config[name] || isPlaceholder(config[name].scriptId)) throw new Error(`deploy.json 沒有「${name}」的 Script ID。`);
  });

  console.log('=== 跑測試 ===');
  run('node tools/test.js', ROOT);
  targets.forEach((name) => deploy(name, config[name], force));
  console.log('\n部署完成：' + targets.join('、'));
}

try {
  main();
} catch (e) {
  console.error('\n' + e.message);
  process.exit(1);
}
