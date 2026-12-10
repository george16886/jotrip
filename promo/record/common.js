const { chromium } = require('playwright');
// 用 Playwright 自己下載的 Chromium；要用別的瀏覽器就設環境變數 CHROME=<chrome.exe 路徑>
const EXE = process.env.CHROME || undefined;
const SITE = 'https://george16886.github.io/tripkit/';
const DAY = 864e5;
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// 東京 12 月常見的天氣（範例旅行的日期在真實天氣預報範圍外，錄影時用這份）
const WX = [[0, 11, 4, 0], [2, 10, 3, 10], [1, 12, 5, 0], [61, 9, 5, 70], [0, 11, 3, 0]];

// 影片 1080×1920，網頁照 360 寬的手機版面排、放大 3 倍顯示。
// - 不用 Playwright 的 recordVideo：它不會把畫面放大，只會貼在影片左上角、其他地方填灰色。
// - 不用 deviceScaleFactor: 3：擷取畫面（CDP screencast）只會拿到 360×640，放大後字會糊。
// 做法：視窗開 1080×1920，把網頁的 <meta name="viewport"> 換成 width=360、initial-scale=3，
// 再向瀏覽器要每一幀（frames/*.jpg 和 frames/frames.json），用 build.js 組成影片。
const SCALE = 3;
const fs = require('fs');
const path = require('path');
const LOCAL = process.env.LOCAL_SITE ? path.resolve(process.env.LOCAL_SITE) : null;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
async function setup() {
  const b = await chromium.launch({ executablePath: EXE, args: ['--overscroll-history-navigation=0'] }) // 橫向滑動不要被當成「上一頁」;
  const ctx = await b.newContext({
    viewport: { width: 360 * SCALE, height: 640 * SCALE }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    locale: 'zh-TW', timezoneId: 'Asia/Taipei',
    serviceWorkers: 'block', // 網站的離線快取會直接回應頁面，就改不到 <meta viewport>
  });
  const zoom = (html) => html.replace('width=device-width, initial-scale=1', `width=360, initial-scale=${SCALE}, maximum-scale=${SCALE}, user-scalable=no`);
  await ctx.route(SITE + '**', async (r) => {
    const isDoc = r.request().resourceType() === 'document';
    // LOCAL_SITE=<資料夾>：網站的檔案改從本機讀（還沒部署的改動也錄得到）；其他服務（匯率、地點…）照樣連線上
    if (LOCAL) {
      const rel = decodeURIComponent(new URL(r.request().url()).pathname.slice(new URL(SITE).pathname.length)) || 'index.html';
      const file = path.join(LOCAL, rel.endsWith('/') ? rel + 'index.html' : rel);
      if (!fs.existsSync(file)) return r.fulfill({ status: 404, body: '' });
      const body = isDoc ? zoom(fs.readFileSync(file, 'utf8')) : fs.readFileSync(file);
      return r.fulfill({ body, contentType: MIME[path.extname(file)] || 'application/octet-stream' });
    }
    if (!isDoc) return r.continue();
    const res = await r.fetch();
    r.fulfill({ response: res, body: zoom(await res.text()) });
  });
  // 安全：不讓錄影時建立真的旅行
  await ctx.route('**/api/trips**', (r) => r.abort());
  const now = Date.now();
  const start = new Date(now + 14 * DAY);
  await ctx.route('https://api.open-meteo.com/**', (r) => {
    const u = new URL(r.request().url());
    const body = { utc_offset_seconds: 32400, timezone: 'Asia/Tokyo' };
    if (u.searchParams.get('daily')) {
      const time = [], code = [], max = [], min = [], pop = [], snow = [];
      WX.forEach((w, i) => { time.push(iso(new Date(start.getTime() + i * DAY))); code.push(w[0]); max.push(w[1]); min.push(w[2]); pop.push(w[3]); snow.push(0); });
      body.daily = { time, weather_code: code, temperature_2m_max: max, temperature_2m_min: min, precipitation_probability_max: pop, snowfall_sum: snow };
    }
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { if (!/Turnstile/.test(e.message)) console.log('PAGEERR', e.message); });
  await p.clock.setFixedTime(now);
  // 重新載入範例前調回「今天」，範例的出發日才會跟第一次一樣（今天＋14 天）
  p.toToday = () => p.clock.setFixedTime(now);
  // 載入後把時間調到旅行第 2 天早上（今天卡片、下一站）
  p.toTripDay2 = () => p.clock.setFixedTime(new Date(iso(new Date(start.getTime() + DAY)) + 'T10:00:00+08:00').getTime());

  // 錄影：startRec() 開始存每一幀，stopRec() 結束並寫出 frames.json（每幀的時間）
  let dir = path.join(__dirname, 'frames');
  let cdp = null, frames = [], t0 = 0;
  // outDir：存到別的資料夾（廣告片一個鏡頭一個資料夾，見 promo/ad/shoot.js）；不給就存 frames/
  p.startRec = async (outDir) => {
    dir = outDir || path.join(__dirname, 'frames');
    frames = [];
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    cdp = await ctx.newCDPSession(p);
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const name = `f${String(frames.length).padStart(5, '0')}.jpg`;
      fs.writeFileSync(path.join(dir, name), Buffer.from(data, 'base64'));
      frames.push({ name, t: metadata.timestamp });
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    t0 = Date.now() / 1000;
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });
  };
  p.stopRec = async () => {
    const end = Date.now() / 1000;
    await cdp.send('Page.stopScreencast');
    await cdp.detach().catch(() => {});
    fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify({ end, frames }, null, 0));
    console.log(`錄了 ${frames.length} 幀，${(end - (frames[0]?.t || t0)).toFixed(1)} 秒`);
  };
  return { b, ctx, p };
}
module.exports = { setup, SITE, SCALE, chromium };
