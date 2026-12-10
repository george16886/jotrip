// 廣告片的素材：一個功能錄一個鏡頭，存到 shots/<名稱>/（每幀 JPEG + frames.json）。
// node shoot.js           全部重錄
// node shoot.js money pack  只錄這幾個
// 只操作範例旅行（?demo，在瀏覽器裡跑、不存任何資料）和「建立旅行」表單（不送出，/api/trips 也擋掉了）。
const path = require('path');
const fs = require('fs');
const { setup, SITE, chromium } = require('../record/common');

const ONLY = process.argv.slice(2);
// 外觀：鏡頭名稱和「更多 → 外觀」裡按鈕上的字（compose.html 的外觀段落照這個順序排）
const THEMES = [['theme-classic', '經典'], ['theme-ehon', '繪本風'], ['theme-pixel', '像素風'], ['theme-sketch', '素描風'], ['theme-hand', '手繪風'], ['theme-gogh', '梵谷風']];
const OUT = path.join(__dirname, 'shots');

(async () => {
  const { b, ctx, p } = await setup();
  const wait = (ms) => p.waitForTimeout(ms);
  // 時間固定住的話 Leaflet 地圖圖塊的淡入動畫不會跑完（一直是灰的），直接顯示
  const hideDemo = () => p.addStyleTag({ content: '.demo-card{display:none!important} .leaflet-tile{opacity:1!important}' });
  const scrollBy = async (y, ms = 900) => { await p.evaluate((y) => window.scrollBy({ top: y, behavior: 'smooth' }), y); await wait(ms); };
  const scrollToText = async (tag, text, offset = 90, ms = 900, smooth = true) => {
    await p.evaluate(([tag, t, o, sm]) => {
      const el = [...document.querySelectorAll(tag)].find((x) => x.textContent.includes(t));
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - o, behavior: sm ? 'smooth' : 'instant' });
    }, [tag, text, offset, smooth]);
    await wait(ms);
  };
  const tab = async (v) => { await p.tap(`nav button[data-view="${v}"]`); await wait(700); await p.evaluate(() => window.scrollTo(0, 0)); await wait(200); };
  const cdp = await ctx.newCDPSession(p);
  const swipe = async (loc, dx, ms = 500) => {
    const bb = await loc.boundingBox();
    const y = bb.y + bb.height / 2, x0 = bb.x + (dx > 0 ? 30 : bb.width - 30);
    const n = 16;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= n; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (dx * i) / n, y }] }); await wait(ms / n); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const demo = async () => {
    await p.toToday();
    await p.goto(SITE + '?demo', { waitUntil: 'networkidle' });
    await hideDemo();
    await p.toTripDay2();
    // 切一下分頁讓「今天」卡片用調過的時間重畫
    await p.tap('nav button[data-view="plan"]');
    await p.tap('nav button[data-view="money"]');
    await wait(900);
  };
  const shot = async (name, fn) => {
    if (ONLY.length && !ONLY.includes(name)) return;
    console.log('🎬', name);
    await p.startRec(path.join(OUT, name));
    await wait(150);
    await fn();
    await p.stopRec();
  };
  const theme = async (label) => {
    await tab('notes');
    await scrollToText('h2', '外觀', 100, 300, false);
    // 「這支手機」那排、字完全一樣的按鈕（「跟著旅行（經典）」也含「經典」）
    await p.locator('.theme-seg').first().getByRole('button', { name: label, exact: true }).tap();
    await wait(500);
    await tab('plan');
    await wait(600);
  };

  // ---------- 建立旅行 ----------
  if (!ONLY.length || ONLY.includes('create')) {
    await p.goto(SITE + '?new', { waitUntil: 'networkidle' });
    await wait(500);
  }
  await shot('create', async () => {
    await wait(300);
    await p.tap('input[name=region]');
    await p.type('input[name=region]', '京都市', { delay: 120 });
    await p.evaluate(() => document.activeElement.blur());
    await p.evaluate(() => { const el = document.querySelector('input[name=people]'); window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 260, behavior: 'smooth' }); });
    await wait(600);
    await p.type('input[name=people]', '小明, 小華, 阿美', { delay: 70 });
    await p.evaluate(() => document.activeElement.blur());
    await scrollToText('button', '建立我的旅行', 330, 900);
    await wait(600);
  });

  // ---------- 旅途中：今天 ----------
  await demo();
  await shot('today', async () => {
    await wait(1200);
    await scrollBy(330, 1100);
    await wait(900);
  });

  // ---------- 給司機看 ----------
  await shot('driver', async () => {
    await p.locator('button.driver-btn').first().tap();
    await wait(2600);
  });
  await p.tap('button.driver-close').catch(() => {});
  await wait(300);

  // ---------- 記帳 ----------
  await shot('money', async () => {
    await p.$eval('button.fab', (b) => b.click());
    await wait(600);
    await p.type('input[placeholder^="項目"]', '一蘭拉麵', { delay: 90 });
    await p.selectOption('select:has(option:text("小華 付"))', { label: '小華 付' });
    await p.type('input[placeholder^="金額"]', '4800', { delay: 120 });
    await wait(700);
    await p.tap('button.primary.wide');
    await wait(900);
  });
  await p.evaluate(() => window.scrollTo(0, 0));
  await scrollToText('select', '我是', 120, 500, false);
  await p.selectOption('select.me-select', { index: 1 });
  await wait(500);
  await shot('settle', async () => {
    await wait(300);
    await scrollBy(260, 1200);
    await wait(1000);
  });

  // ---------- 行程：滑動手勢 ----------
  await tab('plan');
  await shot('days', async () => {
    for (const i of [3, 4, 2]) { await p.locator('button.chip').nth(i).tap(); await wait(600); }
    await wait(300);
  });
  await scrollToText('h2', '今日計畫', 150, 700, false);
  await shot('swipe', async () => {
    await wait(300);
    await swipe(p.locator('.swipe-row').first(), 200);
    await wait(1000);
    await swipe(p.locator('.swipe-row').nth(1), -150);
    await wait(1100);
  });
  // 整張地圖和「Google 地圖看整條路線」按鈕都在畫面裡
  await scrollToText('h2', '今日地圖', 110, 700, false);
  await wait(1500);
  let gmapsHref = null;
  await shot('map', async () => {
    await scrollBy(40, 900);
    await wait(700);
    const a = p.locator('a', { hasText: '看整條路線' }).first();
    gmapsHref = await a.getAttribute('href');
    // 按下去的樣子（不真的開新分頁；Google 地圖另外錄成 gmaps）
    await a.evaluate((el) => { el.style.transition = 'none'; el.style.transform = 'scale(.94)'; el.style.filter = 'brightness(.85)'; });
    await wait(300);
    await a.evaluate((el) => { el.style.transform = ''; el.style.filter = ''; });
    await wait(200);
  });
  // Google 地圖的整條路線：另開一個手機大小（360×640、3 倍）的視窗，用截圖錄（screencast 在 3 倍時只給 360 寬）
  if (!ONLY.length || ONLY.includes('gmaps')) {
    console.log('🎬 gmaps');
    const gb = await chromium.launch();
    const gctx = await gb.newContext({
      viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'zh-TW', timezoneId: 'Asia/Taipei',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    });
    const g = await gctx.newPage();
    if (!gmapsHref) {
      await p.goto(SITE + '?demo', { waitUntil: 'networkidle' });
      gmapsHref = await p.locator('a', { hasText: '看整條路線' }).first().getAttribute('href');
    }
    await g.goto(gmapsHref + '&hl=zh-TW', { waitUntil: 'commit' }).catch(() => {}); // Google 地圖的 load 常常等不到，畫面其實出來了
    await g.waitForTimeout(7000);
    // 「要開啟 Google 地圖應用程式嗎？」→ 繼續使用網頁版
    await g.getByText(/網頁版|網頁/).first().click({ timeout: 4000 }).catch(() => console.log('（沒有開啟 App 的對話框）'));
    await g.waitForTimeout(2500);
    const dir = path.join(OUT, 'gmaps');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const frames = [];
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) {
      const name = `f${String(frames.length).padStart(5, '0')}.jpg`;
      await g.screenshot({ path: path.join(dir, name), type: 'jpeg', quality: 92 });
      frames.push({ name, t: (Date.now() - t0) / 1000 });
    }
    fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify({ end: (Date.now() - t0) / 1000, frames }));
    console.log(`錄了 ${frames.length} 幀`);
    await gb.close();
  }

  // ---------- 大卡片：按住標題拖曳換位置（「今晚住宿」拖到「今日計畫」上面） ----------
  await scrollToText('h2', '今日計畫', 40, 700, false);
  await shot('cards', async () => {
    await wait(500);
    const from = await p.locator('h2', { hasText: '今晚住宿' }).first().boundingBox();
    const to = await p.locator('h2', { hasText: '今日計畫' }).first().boundingBox();
    const x = from.x + 90, y0 = from.y + from.height / 2, y1 = to.y - 30;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    await wait(600); // 按住 0.5 秒卡片浮起來
    const n = 14;
    for (let i = 1; i <= n; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / n }] }); await wait(30); }
    await wait(200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(1200);
  });
  // 拖曳放開後接下來的點擊會被吃掉，重新打開範例（卡片順序也會恢復）
  await demo();

  // ---------- 美食景點 ----------
  await tab('places');
  await shot('places', async () => {
    await wait(400);
    await p.locator('button.tag', { hasText: '美食' }).first().tap();
    await wait(1000);
    await scrollBy(360, 1200);
    await wait(400);
  });

  // ---------- 行李 ----------
  await tab('pack');
  await shot('pack', async () => {
    await wait(300);
    const boxes = p.locator('main input[type=checkbox]');
    for (const i of [0, 1, 2, 7, 8, 9]) { await boxes.nth(i).tap().catch(() => {}); await wait(230); }
    await wait(500);
  });

  // ---------- 日常用語 ----------
  await tab('notes');
  await scrollToText('h2', '日常用語', 100, 500, false);
  await shot('phrases', async () => {
    await wait(600);
    await scrollBy(300, 1300);
    await wait(500);
  });

  // ---------- 六種外觀（同一個動作錄六次，影片裡兩排並列） ----------
  for (const [name, label] of THEMES) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    await theme(label);
    await wait(1200); // 手繪風、梵谷風、素描風有自己的字型，等它載完
    await shot(name, async () => {
      await wait(500);
      await scrollBy(280, 1500);
      await wait(700);
    });
  }

  // ---------- 分享圖 ----------
  await theme('經典');
  await shot('share', async () => {
    await p.locator('button.share-btn').first().tap();
    await wait(2200);
    await p.locator('button', { hasText: '貼文 4:5' }).first().tap().catch(() => {});
    await wait(1600);
  });

  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
