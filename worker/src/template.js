// 建立新旅行的範本：產生和 Apps Script 版 setupTemplate 一樣版面的「試算表格子」
// 格子格式：rows[r][c] = { v: 文字, l?: 連結 } 或 null；merges = [[r0, c0, r1, c1], ...]（都從 0 開始）

import { packList } from './packlist.js';
import { phraseList } from './phrases.js';

export const SHEETS = ['行程表', '記帳', '吃', '景點', '物品', '日常用語', '備註'];

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const mapLink = (q) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

/** 簡單的格子編輯器（row / col 從 1 開始，跟 Apps Script 一樣） */
function grid() {
  const rows = [];
  const merges = [];
  const set = (r, c, v, l) => {
    while (rows.length < r) rows.push([]);
    const row = rows[r - 1];
    while (row.length < c) row.push(null);
    v = v === null || v === undefined ? '' : String(v);
    row[c - 1] = v === '' ? null : l ? { v, l } : { v };
  };
  const setRow = (r, c, values) => values.forEach((v, i) => set(r, c + i, v));
  const merge = (r, c, nr, nc) => merges.push([r - 1, c - 1, r - 1 + nr - 1, c - 1 + nc - 1]);
  const done = () => {
    rows.forEach((row) => { while (row.length && row[row.length - 1] === null) row.pop(); });
    while (rows.length && !rows[rows.length - 1].length) rows.pop();
    return { rows, merges };
  };
  return { set, setRow, merge, done };
}


/**
 * T = { title, start: 'yyyy-MM-dd', days, people: [...], region, sample, cc, pack }（pack: false 不放建議行李）
 * 回傳 { 分頁名稱: { rows, merges } }
 */
// 出發前檢查清單（第一個是分類名稱）；網站上「加入出發前檢查清單」用的是 app.js 的 PREP，改這裡也要改那裡
const PREP = {
  JP: ['✅ 出發前要辦', 'Visit Japan Web 填好', '護照效期 6 個月以上', '網卡／eSIM', 'Suica／ICOCA 加進手機', '換日圓', '旅遊保險', '線上報到（起飛前 24 小時）'],
  KR: ['✅ 出發前要辦', '確認 K-ETA／入境卡規定', '護照效期 6 個月以上', '網卡／eSIM', 'T-money 交通卡', '下載 Naver Map', '換韓圓', '旅遊保險', '線上報到（起飛前 24 小時）'],
  TH: ['✅ 出發前要辦', 'TDAC 泰國數位入境卡（入境前 3 天內）', '護照效期 6 個月以上', '網卡／eSIM', '下載 Grab', '換泰銖', '旅遊保險', '線上報到（起飛前 24 小時）'],
  US: ['✅ 出發前要辦', 'ESTA（出發前 72 小時以上申請）', '護照效期 6 個月以上', '網卡／eSIM', '換美金', '旅遊保險（含醫療）', '線上報到（起飛前 24 小時）'],
  _: ['✅ 出發前要辦', '確認簽證／入境規定', '護照效期 6 個月以上', '網卡／eSIM', '換外幣', '信用卡開通海外刷卡', '旅遊保險', '線上報到（起飛前 24 小時）'],
};

export function buildTrip(T) {
  const start = new Date(T.start + 'T00:00:00Z');
  const day = (k) => { const d = new Date(start); d.setUTCDate(d.getUTCDate() + k); return d; };
  const tokyo = /東京/.test(T.region || '');
  const city = T.region || '';
  const sheets = {};

  // ---------- 行程表：第 1 列日期，A 欄是標籤 ----------
  {
    const g = grid();
    const n = T.days;
    const R = { region: 2, air: 4, ground: 10, groundPrice: 13, stay: 15, hotel: 17, addr: 18, people: 19, stayPrice: 20, plan: 22 };
    g.set(1, 1, '日期');
    for (let i = 0; i < n; i++) g.set(1, i + 2, iso(day(i)));
    [[R.region, '區域'], [R.air, '天上交通'], [R.ground, '路上交通'], [R.groundPrice, 'Price (NT$)'], [R.stay, '住宿'],
      [R.hotel, '酒店'], [R.addr, '地址'], [R.people, '人數'], [R.stayPrice, 'Price (NT$)'], [R.plan, '行程']].forEach(([r, t]) => g.set(r, 1, t));
    for (let i = 0; i < n; i++) g.set(R.region, i + 2, city);

    // 住宿：每一段住宿把那幾天合併（網頁靠合併範圍判斷住哪幾晚）
    const nights = Math.max(1, n - 1);
    const half = nights >= 2 ? Math.ceil(nights / 2) : nights;
    const stays = nights >= 2 ? [[2, half], [2 + half, nights - half]] : [[2, 1]];
    if (T.sample) stays.forEach(([c, w]) => { if (w > 1) for (let r = R.stay; r <= R.stayPrice; r++) g.merge(r, c, 1, w); });

    if (T.sample) {
      const dest = tokyo ? '成田 (NRT)' : '（目的地機場）';
      [['範例航空', 'XX123'], ['09:00', '13:00'], ['桃園 (TPE)', dest], ['T1', 'T2']].forEach((row, k) => g.setRow(R.air + 1 + k, 2, row));
      if (n >= 3) [['範例航空', 'XX456'], ['15:00', '18:00'], [dest, '桃園 (TPE)'], ['T2', 'T1']].forEach((row, k) => g.setRow(R.air + 1 + k, n + 1, row));
      if (tokyo && n >= 5) {
        // 東京範例（網站的範例旅行 ?demo）：一天好幾段、換飯店、最後兩天租車（合併兩天）去河口湖、成田機場還車
        // 每天三格：第一格是那天的那段，第二格是跨好幾天的（租車合併），第三格是補充（取車、還車資訊）
        const G = [
          ['JR 成田特快 N\'EX 成田機場 → 東京', '地鐵 銀座線 東京 → 淺草', '（一格寫一段交通；有寫起點和終點就能一鍵查路線）', 3000],
          ['步行 淺草 → 晴空塔', '地鐵 淺草線 押上 → 東銀座', '', 400],
          ['計程車 淺草 → 新宿（換飯店、放行李）', 'JR 山手線 新宿 → 原宿', '', 3200],
          ['開車 新宿 → 河口湖', '租車', '取車 新宿 08:30・預約編號 ABC123', 9800],
          ['開車 新宿 → 成田機場', '', '成田機場還車 12:00（還車前加滿油）', null],
        ];
        G.forEach(([a, b, c, price], i) => {
          if (a) g.set(R.ground, i + 2, a);
          if (b) g.set(R.ground + 1, i + 2, b);
          if (c) g.set(R.ground + 2, i + 2, c);
          if (price != null) g.set(R.groundPrice, i + 2, price);
        });
        g.merge(R.ground + 1, 5, 1, 2); // 租車：第 4、5 天
        g.merge(R.groundPrice, 5, 1, 2); // 租車費用算整段
      } else {
        g.set(R.ground, 2, tokyo ? '機場 → 飯店：成田特快' : '機場 → 飯店：機場快線');
        g.set(R.ground + 1, 2, '（一格寫一段交通）');
        g.set(R.groundPrice, 2, 1500);
      }
      const hotels = tokyo
        ? [['範例飯店 A（點兩下改名字，可以貼訂房連結）', '淺草', '東京都台東区浅草1丁目', 4, 12000], ['範例飯店 B', '新宿', '東京都新宿区西新宿1丁目', 4, 15000]]
        : [['範例飯店 A（點兩下改名字，可以貼訂房連結）', city, city, T.people.length, 12000], ['範例飯店 B', city, city, T.people.length, 15000]];
      stays.forEach(([c], i) => {
        const h = hotels[i] || hotels[0];
        g.set(R.stay, c, i === 0 ? '1 hour 20 mins' : '40 mins');
        g.set(R.stay + 1, c, h[0]);
        g.set(R.hotel, c, h[1]);
        g.set(R.addr, c, h[2]);
        g.set(R.people, c, h[3]);
        g.set(R.stayPrice, c, h[4]);
      });
      const themes = tokyo && n >= 5 ? ['抵達', '市區散步', '換飯店', '富士山自駕', '回家'] : ['抵達', '市區散步', '購物', '自由活動', '回家'];
      // 一站可以是 [顯示的名字, 查地圖用的字]（不在市區的景點）
      const items = tokyo
        ? [['15:00 Check-in', '淺草寺', '上野公園'], ['東京晴空塔', '築地場外市場'], ['明治神宮', '澀谷 Sky'],
          [['新倉山淺間公園', '新倉山浅間公園 富士吉田'], ['河口湖 大石公園', '大石公園 河口湖'], ['ほうとう不動（餺飥麵）', 'ほうとう不動 東恋路店']], []]
        : [['15:00 Check-in', '（範例）想去的景點'], ['（範例）點兩下改成景點名稱'], ['（範例）一格寫一站'], [], []];
      for (let c = 0; c < n; c++) {
        g.set(R.plan, c + 2, c === n - 1 ? themes[4] : themes[Math.min(c, 3)]);
        (c === n - 1 ? [] : items[c] || []).forEach((x, k) => {
          const [label, q] = Array.isArray(x) ? x : [x, x + ' ' + city];
          g.set(R.plan + 1 + k, c + 2, label, mapLink(q));
        });
      }
    }
    sheets['行程表'] = g.done();
  }

  // ---------- 記帳：第 1 列成員 + TOTAL，第 5 列標題，之後是分類和明細（金額由網頁自己算） ----------
  {
    const g = grid();
    const P = T.people, n = P.length;
    const p0 = 3, pN = p0 + n - 1, split = pN + 1, total = pN + 2;
    g.setRow(1, p0, P);
    g.set(1, total, 'TOTAL');
    g.set(5, 1, '日期'); g.set(5, 2, 'item'); g.set(5, split, '分攤'); g.set(5, total, '備註');
    // 東京範例（網站的範例旅行 ?demo）：一整趟的帳，有人代墊、只分給部分人、外幣換算
    // [分類, 第幾天, 項目, 誰付（成員序號）, 金額（日圓；null = 台幣）, 台幣, 分給誰（成員序號；空 = 大家平分）, 備註]
    const rich = T.sample && tokyo && n >= 4 && [
      ['住宿', null, '淺草飯店 2 晚（出發前刷卡）', 0, null, 12000, [], '分攤空白就是大家平分'],
      ['住宿', null, '新宿飯店 2 晚', 2, null, 15000, [], ''],
      ['交通', 0, '成田特快 N\'EX ×4', 2, 12280, 2579, [], ''],
      ['交通', 0, 'Suica 儲值 ×4', 1, 8000, 1680, [], ''],
      ['交通', 2, '計程車換飯店（淺草 → 新宿）', 3, 7600, 1596, [], ''],
      ['交通', 2, '計程車回飯店', 3, 3400, 714, [0, 3], '只有小明、阿強搭 → 分攤寫他們的名字'],
      ['交通', 3, '租車 2 天（含 ETC 卡、免責補償）', 0, 32000, 6720, [], '新宿取車、成田機場還車'],
      ['交通', 3, '中央道高速公路 ETC', 1, 5200, 1092, [], ''],
      ['交通', 4, '還車前加滿油', 2, 6300, 1323, [], ''],
      ['吃喝', 0, '一蘭拉麵', 1, 4560, 958, [], ''],
      ['吃喝', 1, '築地海鮮丼', 0, 9800, 2058, [], ''],
      ['吃喝', 1, '浪花家鯛魚燒', 2, 1200, 252, [1, 2], ''],
      ['吃喝', 2, '新宿居酒屋', 3, 18600, 3906, [], '阿強請客刷卡，之後大家平分'],
      ['吃喝', 3, '便利商店早餐', 1, 2100, 441, [], ''],
      ['吃喝', 3, 'ほうとう不動 餺飥麵', 2, 5600, 1176, [], ''],
      ['玩樂', 1, '晴空塔展望台 ×4', 0, 12400, 2604, [], ''],
      ['玩樂', 2, '澀谷 SKY ×3', 2, 7500, 1575, [0, 1, 2], '阿強沒去'],
      ['購物', 3, '唐吉訶德：幫阿美代買藥妝', 1, 6800, 1428, [2], '代買 → 分攤只寫阿美'],
      ['購物', 4, '機場伴手禮', 3, 5000, 1050, [0, 3], ''],
    ];
    let r = 7;
    for (const s of ['住宿', '交通', '吃喝', '購物', '玩樂', '其他']) { // 分類跟北海道網站一樣
      g.set(r++, 1, s);
      if (rich) {
        for (const [sec, d, item, who, jpy, twd, parts, memo] of rich) {
          if (sec !== s) continue;
          if (d != null) g.set(r, 1, iso(day(Math.min(d, T.days - 1))));
          g.set(r, 2, item); g.set(r, p0 + who, twd);
          if (parts.length) g.set(r, split, parts.map((i) => P[i]).join(','));
          const note = [jpy ? '¥' + jpy.toLocaleString('en-US') + '（匯率 0.21）' : '', memo].filter(Boolean).join('・');
          if (note) g.set(r, total, note);
          r++;
        }
      } else {
        if (T.sample && s === '住宿') {
          g.set(r, 2, '（範例）飯店訂金'); g.set(r, p0, 12000); g.set(r, total, '分攤空白就是大家平分'); r++;
        }
        if (T.sample && s === '吃喝') {
          g.set(r, 1, iso(day(0))); g.set(r, 2, '（範例）拉麵'); g.set(r, Math.min(p0 + 1, pN), 800);
          if (n >= 2) g.set(r, split, P.slice(0, 2).join(','));
          g.set(r, total, '只有前兩個人吃 → 分攤寫他們的名字'); r++;
        }
      }
      r++;
    }
    sheets['記帳'] = g.done();
  }

  // ---------- 吃 / 景點 ----------
  {
    const eat = grid(), spot = grid();
    eat.setRow(1, 1, ['地點', 'Google map link', '名稱 in 當地語言', 'Address']);
    spot.setRow(1, 1, ['地點', 'Google map link', '名稱 in 當地語言', '與飯店距離', '交通時間', 'Address']);
    if (T.sample && tokyo) {
      eat.set(3, 1, '拉麵'); eat.set(4, 1, city);
      eat.set(4, 2, '一蘭 新宿中央東口店', mapLink('一蘭 新宿中央東口店')); eat.setRow(4, 3, ['一蘭 新宿中央東口店', '東京都新宿区新宿3丁目34-11']);
      eat.set(5, 1, '海鮮'); eat.set(6, 1, city);
      eat.set(6, 2, '築地場外市場', mapLink('築地場外市場')); eat.setRow(6, 3, ['築地場外市場', '東京都中央区築地4丁目16-2']);
      eat.set(7, 1, '甜點'); eat.set(8, 1, city);
      eat.set(8, 2, '麻布十番 浪花家', mapLink('浪花家総本店')); eat.set(8, 3, '浪花家総本店');
      eat.set(9, 1, '居酒屋'); eat.set(10, 1, city);
      eat.set(10, 2, '新宿 思い出横丁', mapLink('思い出横丁')); eat.setRow(10, 3, ['思い出横丁', '東京都新宿区西新宿1丁目2']);
      eat.set(11, 1, '餺飥麵'); eat.set(12, 1, '河口湖');
      eat.set(12, 2, 'ほうとう不動 東恋路店', mapLink('ほうとう不動 東恋路店')); eat.setRow(12, 3, ['ほうとう不動 東恋路店', '山梨県南都留郡富士河口湖町船津東恋路2458']);
      spot.set(3, 1, '必去'); spot.set(4, 1, city);
      spot.set(4, 2, '東京鐵塔', mapLink('東京タワー')); spot.set(4, 3, '東京タワー'); spot.set(4, 6, '東京都港区芝公園4丁目2-8');
      spot.set(5, 1, '拜拜'); spot.set(6, 1, city);
      spot.set(6, 2, '淺草寺', mapLink('浅草寺')); spot.set(6, 3, '浅草寺'); spot.set(6, 6, '東京都台東区浅草2丁目3-1');
      spot.set(7, 1, '夜景'); spot.set(8, 1, city);
      spot.set(8, 2, '澀谷 SKY', mapLink('SHIBUYA SKY')); spot.set(8, 3, 'SHIBUYA SKY'); spot.set(8, 6, '東京都渋谷区渋谷2丁目24-12');
      spot.set(9, 1, '富士山'); spot.set(10, 1, '河口湖');
      spot.set(10, 2, '新倉山淺間公園（五重塔＋富士山）', mapLink('新倉山浅間公園 富士吉田')); spot.set(10, 3, '新倉山浅間公園'); spot.set(10, 6, '山梨県富士吉田市浅間2丁目4-1');
      spot.set(11, 1, '河口湖');
      spot.set(11, 2, '河口湖 大石公園', mapLink('大石公園 河口湖')); spot.set(11, 3, '大石公園'); spot.set(11, 6, '山梨県南都留郡富士河口湖町大石2585');
    } else if (T.sample) {
      eat.set(3, 1, '想吃的'); eat.set(4, 1, city);
      eat.set(4, 2, '（範例）改成店名，可以貼 Google 地圖連結', mapLink(city + ' 餐廳')); eat.set(4, 3, '（當地語言的店名，給司機看用）');
      spot.set(3, 1, '必去'); spot.set(4, 1, city);
      spot.set(4, 2, '（範例）改成景點名稱', mapLink(city + ' 景點'));
    }
    sheets['吃'] = eat.done();
    sheets['景點'] = spot.done();
  }

  // ---------- 物品：每一列 A 欄是分類；第 1 列「須採購」那欄往下是要買的 ----------
  {
    const g = grid();
    // 第 1 列是出發前要辦的事（依目的地國家），項目跳過第 7 欄（須採購）
    (PREP[T.cc] || PREP._).forEach((v, i) => g.set(1, i < 6 ? i + 1 : i + 2, v));
    // 第 2 列起是建議行李（依目的地和季節，packlist.js）；建立時選「空白」就不放
    // 物品一樣跳過第 7 欄（須採購）
    if (T.pack !== false) packList(T).forEach(([cat, ...items], i) => { g.set(i + 2, 1, cat); items.forEach((v, k) => g.set(i + 2, k < 5 ? k + 2 : k + 3, v)); });
    g.set(1, 7, '須採購');
    if (T.sample) g.set(2, 7, '旅行用分裝瓶');
    sheets['物品'] = g.done();
  }

  // ---------- 日常用語 ----------
  {
    const g = grid();
    // 依目的地帶入常用句子（phrases.js）；講中文的地方不帶
    const P = phraseList(T.cc);
    g.setRow(1, 1, P ? P[0] : ['當地語言', '英文', '中文']);
    if (P) P[1].forEach((row, i) => g.setRow(i + 2, 1, row));
    sheets['日常用語'] = g.done();
  }

  // ---------- 備註 ----------
  {
    const g = grid();
    if (T.sample) { g.setRow(1, 1, ['集合', '出發當天，起飛前 2 小時在機場集合']); g.setRow(2, 1, ['緊急聯絡', '駐外辦事處、保險公司電話可以寫在這']); }
    if (T.sample && tokyo) {
      g.setRow(3, 1, ['租車', '第 4 天 08:30 新宿取車、第 5 天 12:00 成田機場還車；預約編號 ABC123。開車的人帶駕照正本＋日文譯本、護照']);
      g.setRow(4, 1, ['交通卡', 'Suica 加進手機，地鐵、JR、便利商店都能刷']);
      g.setRow(5, 1, ['網路', '每人一張 eSIM，落地再開']);
    }
    sheets['備註'] = g.done();
  }
  return sheets;
}
