// 更新短片（../update.mp4）的素材：日常用語單字卡、自動帶入、交通、一鍵記帳，存到 shots/u-*/。
//   LOCAL_SITE=../.. node shoot-update.js [鏡頭名稱…]
// 只操作範例旅行（?demo，不存任何資料）。「✨ 自動帶入」會真的呼叫一次線上翻譯。
// 錄影用的瀏覽器沒有日文語音，所以用假的 speechSynthesis 讓喇叭動 SPEAK_MS 毫秒；錄不到聲音。
const path = require('path');
const { setup, SITE } = require('../record/common');

const ONLY = process.argv.slice(2);
const OUT = path.join(__dirname, 'shots');
const ZH = '請不要放香菜';
const SPEAK_MS = 2400;

(async () => {
  const { b, p } = await setup();
  const wait = (ms) => p.waitForTimeout(ms);
  await p.addInitScript((ms) => {
    let cur = null;
    const fake = {
      getVoices: () => [{ lang: 'ja-JP', name: 'demo' }], addEventListener() {}, removeEventListener() {},
      speak(u) { cur = u; setTimeout(() => { if (cur === u) { cur = null; u.onend?.({}); } }, ms); },
      cancel() { cur = null; },
    };
    Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
    // 手指點的地方畫一個圈
    addEventListener('touchstart', (e) => {
      const t = e.touches[0], d = document.createElement('div');
      d.style.cssText = `position:fixed;z-index:99999;pointer-events:none;left:${t.clientX - 22}px;top:${t.clientY - 22}px;width:44px;height:44px;border-radius:50%;background:rgba(226,87,76,.35);border:2px solid rgba(226,87,76,.8)`;
      document.documentElement.append(d);
      d.animate([{ transform: 'scale(.5)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 480, easing: 'ease-out' }).onfinish = () => d.remove();
    }, { passive: true, capture: true });
  }, SPEAK_MS);
  const tab = async (v) => { await p.tap(`nav button[data-view="${v}"]`); await wait(700); };
  const top = async (loc, y) => { await loc.evaluate((el, y) => window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - y, behavior: 'instant' }), y); await wait(400); };
  const open = async () => {
    await p.toToday();
    await p.goto(SITE + '?demo', { waitUntil: 'networkidle' });
    await p.addStyleTag({ content: '*{-webkit-tap-highlight-color:transparent!important} .demo-card{display:none!important} .leaflet-tile{opacity:1!important}' });
    await p.toTripDay2();
    await tab('plan');
  };
  let t0 = 0;
  const mark = (s) => console.log('   ', ((Date.now() - t0) / 1000).toFixed(2), s);
  const shot = async (name, fn) => {
    console.log('🎬', name);
    await p.startRec(path.join(OUT, name));
    t0 = Date.now();
    await wait(150);
    await fn();
    await p.stopRec();
  };
  const want = (...n) => !ONLY.length || n.some((x) => ONLY.includes(x));

  if (want('u-ai', 'u-say', 'u-swipe')) {
    await open();
    await tab('notes');
    await p.evaluate(() => setEdit(true));
    await wait(500);
    await top(p.locator('.phrase-new'), 250);
    const inp = p.locator('.phrase-new input').first();
    await shot('u-ai', async () => {
      await wait(300);
      await inp.tap();
      await inp.pressSequentially(ZH, { delay: 130 });
      await wait(300); mark('按自動帶入');
      await p.locator('.phrase-new button', { hasText: '自動帶入' }).tap();
      await wait(900);
    });
    // 翻譯要等幾秒，每次不一樣：等待剪掉，翻好之後另外錄一個鏡頭
    await p.waitForFunction(() => document.querySelectorAll('.phrase-new input')[1].value, null, { timeout: 30000 });
    await shot('u-ai2', async () => {
      await wait(1900); mark('按新增');
      await p.locator('.phrase-new button.primary').tap();
      await wait(900);
    });
    await p.evaluate(() => setEdit(false));
    await wait(3500); // 等提示訊息消失
    const row = p.locator('table.phrases tr', { hasText: ZH }).first();
    await top(row, 260);
    await shot('u-say', async () => {
      await wait(500); mark('點句子');
      await row.locator('td').last().tap();
      await wait(1300); mark('按喇叭');
      await p.locator('.pcard-say').tap();
      await wait(SPEAK_MS + 600);
    });
    await shot('u-swipe', async () => {
      await wait(300);
      for (let i = 0; i < 3; i++) { mark('下一句'); await p.locator('.pcard-btns .primary-btn').tap(); await wait(850); }
      await wait(400);
    });
    await p.locator('.pcard .icon-close').tap();
  }

  if (want('u-route', 'u-book')) {
    await open();
    for (let i = 0; i < 9; i++) if (await p.locator('button.chip').nth(i).textContent().then((t) => /D4/.test(t)).catch(() => false)) { await p.locator('button.chip').nth(i).tap(); break; }
    await wait(900);
    const h2 = p.locator('h2', { hasText: '交通' }).first();
    await top(h2, 40);
    await shot('u-route', async () => {
      await wait(700);
      await p.locator('summary', { hasText: '自駕提醒' }).first().tap();
      await wait(1300);
      await p.evaluate(() => window.scrollBy({ top: 130, behavior: 'smooth' }));
      await wait(2200);
    });
    const book = p.locator('button.ground-expense').first();
    await top(book, 330);
    await shot('u-book', async () => {
      await wait(600); mark('記到帳上');
      await book.tap();
      await wait(1900);
    });
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
