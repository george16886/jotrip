// 產生連結預覽圖 og.png（1200×630）：node tools/make_og.js
// 連結貼到 LINE、Threads、Facebook、X 時卡片上的大圖；畫面截自範例旅行（?demo），不含任何真實行程。
// 需要 playwright（NODE_PATH 指到裝了 playwright 的 node_modules；CHROME 可指定瀏覽器執行檔）。
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

(async () => {
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, name === '/' ? 'index.html' : name);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 3, serviceWorkers: 'block', locale: 'zh-TW', timezoneId: 'Asia/Taipei' });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.abort()); // 不抓天氣、匯率，每次產生的都一樣
    const card = async (view, selector, css) => {
      const p = await ctx.newPage();
      await p.goto(base + '?demo#' + view);
      const el = p.locator(selector).first();
      await el.waitFor();
      await p.addStyleTag({ content: '.tabbar, nav, .fab, .add-fab, .hero-actions, #toast { display: none !important } ' + css });
      return 'data:image/png;base64,' + (await el.screenshot({ animations: 'disabled' })).toString('base64');
    };
    const [money, plan] = await Promise.all([
      card('money', '.money-summary', '.money-summary > :first-child, .money-summary .settle { display: none !important }'),
      card('plan', 'section.card:has(h2:text-is("每日行程"))', ''),
    ]);
    const icon = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(ROOT, 'icon.svg')).toString('base64');
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.setContent(`<!DOCTYPE html><meta charset="UTF-8"><style>
      * { box-sizing: border-box; margin: 0 }
      body { width: 1200px; height: 630px; overflow: hidden; position: relative; color: #fff;
        font-family: "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif; background: linear-gradient(#0f5460, #4a8e84) }
      .left { position: absolute; left: 64px; top: 0; height: 630px; display: flex; flex-direction: column; justify-content: center; padding-bottom: 84px }
      .brand { display: flex; align-items: center; gap: 22px; font-size: 60px; font-weight: 800 }
      .brand img { width: 108px }
      h1 { font-size: 72px; line-height: 1.25; margin: 26px 0 18px; font-weight: 800 }
      h1 b { color: #ffdf94 }
      p { font-size: 32px; opacity: .94 }
      .tags { display: flex; gap: 12px; margin-top: 26px }
      .tags span { font-size: 26px; font-weight: 700; padding: 6px 20px; border: 2px solid rgba(255, 255, 255, .7); border-radius: 99px; background: rgba(255, 255, 255, .12) }
      .route { position: absolute; inset: 0 }
      .shot { position: absolute; border-radius: 22px; box-shadow: 0 18px 50px rgba(8, 24, 44, .4) }
      .plan { width: 400px; left: 590px; top: 50px; transform: rotate(-3deg) }
      .money { width: 400px; left: 764px; top: 212px; transform: rotate(2deg) }
    </style><svg class="route" viewBox="0 0 1200 630" fill="none">
      <g fill="#ffc45c"><circle cx="1120" cy="20" r="200" opacity=".3"/><circle cx="1120" cy="20" r="140" opacity=".3"/></g>
      <path d="M620 630 860 400 1090 630z" fill="#1f5a60"/><path d="M760 630 1120 430 1200 490V630z" fill="#0e3a45"/>
      <path d="M72 590Q600 470 1136 590" stroke="#fff" stroke-width="5" stroke-dasharray="26 20" stroke-linecap="round" opacity=".75"/>
      <g fill="#ffc45c" stroke="#fff" stroke-width="4"><circle cx="72" cy="590" r="12"/><circle cx="1136" cy="590" r="12"/></g>
      <g transform="translate(514 533) rotate(-5) scale(.56)">
        <path d="M-4-20-34-62h22l40 46z" fill="#b5d3f0"/>
        <path d="M-64-14-82-56h22l28 40z" fill="#ff8fa3"/>
        <path d="M-80 0c0-18 18-28 42-28h66c34 0 54 14 54 30s-22 28-54 28h-66c-24 0-42-12-42-30z" fill="#fff"/>
        <path d="M-70 17q8 13 32 13h66q28 0 42-12-20 5-42 5h-66q-20 0-32-6z" fill="#d9e9f8"/>
        <g fill="#7cb8f0"><circle cx="-46" cy="-6" r="7"/><circle cx="-24" cy="-6" r="7"/><circle cx="-2" cy="-6" r="7"/></g>
        <path d="M-12 12-46 58h24l46-46z" fill="#8cc6f0"/>
        <g fill="#22344a"><circle cx="34" cy="-4" r="5"/><circle cx="62" cy="-4" r="5"/></g>
        <g fill="#fff"><circle cx="36" cy="-6" r="1.8"/><circle cx="64" cy="-6" r="1.8"/></g>
        <g fill="#ff8fa3" opacity=".75"><ellipse cx="26" cy="6" rx="6" ry="4"/><ellipse cx="70" cy="6" rx="6" ry="4"/></g>
        <path d="M42 4q6 8 12 0" stroke="#22344a" stroke-width="3" stroke-linecap="round"/>
      </g></svg>
    <div class="left"><div class="brand"><img src="${icon}">JoTrip</div><h1>一起排行程<br><b>一起分帳</b></h1><p>朋友點連結就能用</p><div class="tags"><span>行程</span><span>分帳</span><span>行李清單</span></div></div>
    <img class="shot plan" src="${plan}"><img class="shot money" src="${money}">`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await page.screenshot({ path: path.join(ROOT, 'og.png') });
    console.log('og.png', Math.round(fs.statSync(path.join(ROOT, 'og.png')).size / 1024) + ' KB');
  } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
