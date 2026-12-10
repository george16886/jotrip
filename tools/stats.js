/* 看 JoTrip 的使用統計（D1 stats 表，每天的總數）。
 *   node tools/stats.js        最近 14 天
 *   node tools/stats.js 60     最近 60 天
 *   node tools/stats.js --local  本機開發的資料庫
 * 需要已經 npx wrangler login。 */
const { execSync } = require('child_process');
const path = require('path');

const args = process.argv.slice(2);
const days = parseInt(args.find((a) => /^\d+$/.test(a)) || '14', 10);
const where = args.includes('--local') ? '--local' : '--remote';
const since = new Date(Date.now() + 8 * 3600e3 - (days - 1) * 864e5).toISOString().slice(0, 10);

const out = execSync(
  `npx wrangler d1 execute tripkit ${where} --json --command "SELECT day, k, n FROM stats WHERE day >= '${since}' ORDER BY day"`,
  { cwd: path.join(__dirname, '..', 'worker'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
);
const rows = JSON.parse(out)[0].results;

const COLS = [['create', '新建'], ['active', '打開'], ['save', '存檔'], ['expense', '記帳'], ['trips', '總數'], ['deleted', '過期刪除']];
const byDay = {};
for (const r of rows) (byDay[r.day] ||= {})[r.k] = r.n;

const w = (s, n) => String(s).padStart(n);
console.log('日期        ' + COLS.map(([, t]) => w(t, 6)).join(''));
const sum = {};
for (const day of Object.keys(byDay).sort()) {
  console.log(day + '  ' + COLS.map(([k]) => w(byDay[day][k] ?? '·', 8)).join(''));
  for (const [k] of COLS) if (k !== 'trips') sum[k] = (sum[k] || 0) + (byDay[day][k] || 0);
}
if (!rows.length) console.log('（這段時間還沒有資料）');
else console.log('合計        ' + COLS.map(([k]) => w(k === 'trips' ? '' : sum[k], 8)).join(''));
console.log('\n打開＝當天被打開的不同旅行數（同一趟一天只算一次）；總數＝當天結束時還在的旅行，每天凌晨排程記一次。');
