// 錄 Threads 宣傳影片：線上網站的「建立旅行」表單（不送出）＋ 範例旅行（?demo，只在瀏覽器裡跑）
const fs = require('fs');
const { setup, SITE } = require('./common');

const OVERLAY_CSS = `
#rec-cap{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483647;max-width:92vw;
  background:#FFE27A;color:#1d2a3a;font:800 17px/1.35 system-ui,'Microsoft JhengHei',sans-serif;padding:9px 16px;border-radius:14px;
  box-shadow:0 6px 18px rgba(0,0,0,.28);text-align:center;transition:opacity .25s;pointer-events:none;white-space:pre-line}
#rec-card{position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;
  background:linear-gradient(160deg,#16294a,#24497a);color:#fff;text-align:center;font-family:system-ui,'Microsoft JhengHei',sans-serif;padding:24px}
#rec-card .big{font-size:40px;font-weight:900}#rec-card .mid{font-size:21px;font-weight:800;line-height:1.5}
#rec-card .sm{font-size:16px;opacity:.85;line-height:1.6}#rec-card .pill{background:#FFE27A;color:#1d2a3a;border-radius:999px;padding:8px 18px;font-weight:800;font-size:17px}
.rec-hide{display:none!important}`;

(async () => {
  const { b, ctx, p } = await setup(true);
  const T0 = Date.now();
  const wait = (ms) => p.waitForTimeout(ms);
  // 範例旅行的黃色提示框（.demo-card）：影片裡不需要，藏起來留空間
  const inject = () => p.evaluate((css) => {
    if (!document.getElementById('rec-style')) { const s = document.createElement('style'); s.id = 'rec-style'; s.textContent = css + '.demo-card{display:none!important}'; document.head.append(s); }
  }, OVERLAY_CSS);
  const cap = async (text) => {
    await p.evaluate((t) => {
      let el = document.getElementById('rec-cap');
      if (!el) { el = document.createElement('div'); el.id = 'rec-cap'; document.body.append(el); }
      if (!t) { el.style.opacity = 0; return; }
      el.style.opacity = 0; setTimeout(() => { el.textContent = t; el.style.opacity = 1; }, 180);
    }, text);
    await wait(250);
  };
  const card = async (html, ms) => {
    await p.evaluate((h) => { const d = document.createElement('div'); d.id = 'rec-card'; d.innerHTML = h; document.body.append(d); }, html);
    await wait(ms);
    await p.evaluate(() => document.getElementById('rec-card')?.remove());
  };
  const scrollBy = async (y, ms = 900) => { await p.evaluate((y) => window.scrollBy({ top: y, behavior: 'smooth' }), y); await wait(ms); };
  const scrollTo = async (sel, offset = 90, ms = 900) => {
    await p.evaluate(([s, o]) => { const el = typeof s === 'string' ? document.querySelector(s) : null; if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - o, behavior: 'smooth' }); }, [sel, offset]);
    await wait(ms);
  };
  const scrollToText = async (tag, text, offset = 90, ms = 900) => {
    await p.evaluate(([tag, t, o]) => { const el = [...document.querySelectorAll(tag)].find((x) => x.textContent.includes(t)); if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - o, behavior: 'smooth' }); }, [tag, text, offset]);
    await wait(ms);
  };
  const tab = async (v) => { await p.tap(`nav button[data-view="${v}"]`); await wait(700); await p.evaluate(() => window.scrollTo(0, 0)); };
  const cdp = await ctx.newCDPSession(p);
  const swipe = async (loc, dx, ms = 450) => {
    const bb = await loc.boundingBox();
    const y = bb.y + bb.height / 2, x0 = bb.x + (dx > 0 ? 30 : bb.width - 30);
    const n = 14;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= n; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (dx * i) / n, y }] }); await wait(ms / n); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  // ---------- 0. 開場 ----------
  await p.goto(SITE + '?new', { waitUntil: 'networkidle' });
  await inject();
  console.log('INTRO_AT', (Date.now() - T0) / 1000);
  await card(`<div style="font-size:64px">🧳</div><div class="big">TripKit</div><div class="mid">全團共用的旅行 App</div>
    <div class="sm">記帳分攤・每日行程・美食景點・行李清單</div><div class="pill">免費・免註冊・不用下載</div>`, 2800);

  // ---------- 1. 建立旅行（只填表，不送出） ----------
  await cap('🚀 30 秒建好一趟旅行');
  await wait(900);
  await p.tap('input[name=region]');
  await p.type('input[name=region]', '京都市', { delay: 140 });
  await wait(500);
  await p.evaluate(() => document.activeElement.blur());
  await cap('填目的地、日期、成員、編輯密碼');
  await scrollTo('input[name=people]', 220, 700);
  await p.type('input[name=people]', '小明, 小華, 阿美', { delay: 90 });
  await p.type('input[name=password]', 'kyoto', { delay: 110 });
  await p.evaluate(() => document.activeElement.blur());
  await cap('外觀、建議行李清單也能先選好');
  await scrollTo('select[name=theme]', 200, 900);
  await wait(1300);
  await cap('按「建立」就拿到網址，丟到 LINE 群組 🎉');
  await scrollToText('button', '建立我的旅行', 300, 900);
  await wait(1400);

  // ---------- 2. 範例旅行：旅途中的「今天」 ----------
  await p.goto(SITE + '?demo', { waitUntil: 'networkidle' });
  await inject();
  await p.toTripDay2();
  await p.tap('nav button[data-view="plan"]');
  await p.tap('nav button[data-view="money"]');
  await wait(600);
  await cap('☀️ 旅途中打開：今天天氣、日出日落');
  await wait(1800);
  await scrollBy(330, 900);
  await cap('📍 下一站一鍵導航・今晚住宿');
  await wait(1500);

  // ---------- 3. 給司機看 ----------
  await cap('🚕 給司機看：當地語言大字地址');
  await p.locator('button.driver-btn').first().tap();
  await wait(2300);
  await p.tap('button.driver-close');
  await wait(400);

  // ---------- 4. 記帳 ----------
  await cap('💰 記帳：付日圓直接填，自動換台幣');
  await p.$eval('button.fab', (b) => b.click());
  await wait(700);
  await p.type('input[placeholder^="項目"]', '一蘭拉麵', { delay: 110 });
  await p.selectOption('select:has(option:text("小華 付"))', { label: '小華 付' });
  await p.type('input[placeholder^="金額"]', '4800', { delay: 140 });
  await wait(900);
  await p.tap('button.primary.wide');
  await wait(1200);
  await p.evaluate(() => window.scrollTo(0, 0));
  await scrollToText('select', '我是', 120, 900);
  await p.selectOption('select.me-select', { index: 1 });
  await cap('自動算好誰該給誰多少・一鍵分享結算');
  await wait(600);
  await scrollBy(260, 1200);
  await wait(1200);

  // ---------- 5. 行程 ----------
  await tab('plan');
  await cap('🗓️ 每日行程：點日期切換');
  for (const i of [3, 4, 2]) { await p.locator('button.chip').nth(i).tap(); await wait(650); }
  await scrollToText('h2', '今日計畫', 150, 900);
  await cap('👉 右滑完成・👈 左滑刪除・長按拖曳排序');
  await swipe(p.locator('.swipe-row').first(), 200);
  await wait(1100);
  await swipe(p.locator('.swipe-row').nth(1), -150);
  await wait(1200);
  await p.tap('nav button[data-view="plan"]').catch(() => {});
  await scrollToText('h2', '今日地圖', 120, 900);
  await cap('🗺️ 今日地圖照順序連成路線');
  await wait(1800);

  // ---------- 6. 美食景點 ----------
  await tab('places');
  await cap('🍜 美食景點：篩選・導航・一鍵排進行程');
  await wait(600);
  await p.locator('button.tag', { hasText: '美食' }).first().tap();
  await wait(1100);
  await p.locator('button.tag', { hasText: '全部' }).first().tap();
  await wait(500);
  await scrollBy(420, 1300);

  // ---------- 7. 行李 ----------
  await tab('pack');
  await cap('🧳 依目的地和季節建議行李\n✅ 出發前要辦也幫你列好');
  await wait(900);
  const boxes = p.locator('main input[type=checkbox]');
  for (const i of [0, 1, 7, 8, 9]) { await boxes.nth(i).tap().catch(() => {}); await wait(260); }
  await scrollToText('h2', '衣服', 120, 1000);
  await cap('每個人勾自己的，不會互相影響');
  for (const i of [12, 13, 14]) { await boxes.nth(i).tap().catch(() => {}); await wait(260); }
  await wait(900);

  // ---------- 8. 更多：日常用語、外觀 ----------
  await tab('notes');
  await scrollToText('h2', '日常用語', 100, 900);
  await cap('💬 日常用語：依目的地帶入，日韓泰附拼音');
  await wait(2000);
  await scrollToText('h2', '外觀', 100, 900);
  await cap('🎨 三種外觀：經典・繪本風・像素風');
  await p.locator('button', { hasText: '繪本風' }).first().tap();
  await wait(900);
  await tab('plan');
  await wait(1500);
  await tab('notes');
  await scrollToText('h2', '外觀', 100, 600);
  await p.locator('button', { hasText: '像素風' }).first().tap();
  await wait(700);
  await tab('plan');
  await wait(1700);

  // ---------- 9. 分享圖、列印 ----------
  await cap('📤 一鍵做成 IG 分享圖・🖨️ 列印 PDF');
  await p.locator('button.share-btn').first().tap();
  await wait(2600);
  await p.locator('button', { hasText: '貼文 4:5' }).first().tap().catch(() => {});
  await wait(1800);

  // ---------- 10. 結尾 ----------
  await cap('');
  await card(`<div style="font-size:56px">🧳</div><div class="big">TripKit</div>
    <div class="mid">揪團出國，一個網址搞定</div>
    <div class="sm">免費・沒有廣告・不用註冊<br>手機加到主畫面就像 App</div>
    <div class="pill">搜尋 TripKit 或看留言連結</div>`, 3200);

  await ctx.close();
  await b.close();
  const f = fs.readdirSync('video').filter((x) => x.endsWith('.webm')).map((x) => 'video/' + x).sort((a, c) => fs.statSync(c).mtimeMs - fs.statSync(a).mtimeMs)[0];
  console.log('VIDEO', f);
})().catch((e) => { console.error(e); process.exit(1); });

