// 廣告片的素材：一個功能錄一個鏡頭，存到 shots/<名稱>/（每幀 JPEG + frames.json）。
// node shoot.js           全部重錄
// node shoot.js money pack  只錄這幾個
// 只操作範例旅行（?demo，在瀏覽器裡跑、不存任何資料）和「建立旅行」表單（不送出，/api/trips 也擋掉了）。
const path = require('path');
const { setup, SITE } = require('../record/common');

const ONLY = process.argv.slice(2);
const OUT = path.join(__dirname, 'shots');

(async () => {
  const { b, ctx, p } = await setup();
  const wait = (ms) => p.waitForTimeout(ms);
  const hideDemo = () => p.addStyleTag({ content: '.demo-card{display:none!important}' });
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
    await p.locator('button', { hasText: label }).first().tap();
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
  await scrollToText('h2', '今日地圖', 120, 700, false);
  await shot('map', async () => {
    await wait(2600);
  });

  // ---------- 大卡片：按住標題拖曳換位置（「今晚住宿」拖到「今日計畫」上面） ----------
  await scrollToText('h2', '今日計畫', 40, 700, false);
  await shot('cards', async () => {
    await wait(500);
    const from = await p.locator('h2', { hasText: '今晚住宿' }).first().boundingBox();
    const to = await p.locator('h2', { hasText: '今日計畫' }).first().boundingBox();
    const x = from.x + 90, y0 = from.y + from.height / 2, y1 = to.y - 30;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    await wait(750); // 按住 0.5 秒卡片浮起來
    const n = 30;
    for (let i = 1; i <= n; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / n }] }); await wait(35); }
    await wait(350);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await wait(1400);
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

  // ---------- 三種外觀（同一個動作錄三次，影片裡並排） ----------
  for (const [name, label] of [['theme-classic', '經典'], ['theme-ehon', '繪本風'], ['theme-pixel', '像素風']]) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    await theme(label);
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
