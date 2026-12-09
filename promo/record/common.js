const { chromium } = require('playwright');
// 用 Playwright 自己下載的 Chromium；要用別的瀏覽器就設環境變數 CHROME=<chrome.exe 路徑>
const EXE = process.env.CHROME || undefined;
const SITE = 'https://george16886.github.io/tripkit/';
const DAY = 864e5;
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// 東京 12 月常見的天氣（範例旅行的日期在真實天氣預報範圍外，錄影時用這份）
const WX = [[0, 11, 4, 0], [2, 10, 3, 10], [1, 12, 5, 0], [61, 9, 5, 70], [0, 11, 3, 0]];

async function setup(record) {
  const b = await chromium.launch({ executablePath: EXE });
  const ctx = await b.newContext({
    viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    locale: 'zh-TW', timezoneId: 'Asia/Taipei',
    ...(record ? { recordVideo: { dir: 'video', size: { width: 1080, height: 1920 } } } : {}),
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
  // 載入後把時間調到旅行第 2 天早上（今天卡片、下一站）
  p.toTripDay2 = () => p.clock.setFixedTime(new Date(iso(new Date(start.getTime() + DAY)) + 'T10:00:00+08:00').getTime());
  return { b, ctx, p };
}
module.exports = { setup, SITE };
