// 建立新旅行的範本：產生和 Apps Script 版 setupTemplate 一樣版面的「試算表格子」
// 格子格式：rows[r][c] = { v: 文字, l?: 連結 } 或 null；merges = [[r0, c0, r1, c1], ...]（都從 0 開始）

import { packList } from './packlist.js';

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

const PHRASES = {
  JP: ['日文', [['ありがとうございます', 'Thank you', '謝謝'], ['すみません', 'Excuse me', '不好意思'], ['これをください', "I'll take this", '我要這個'], ['いくらですか', 'How much is it?', '多少錢？']]],
  KR: ['韓文', [['감사합니다', 'Thank you', '謝謝'], ['저기요', 'Excuse me', '不好意思'], ['이거 주세요', "I'll take this", '我要這個'], ['얼마예요?', 'How much is it?', '多少錢？']]],
  TH: ['泰文', [['ขอบคุณครับ/ค่ะ', 'Thank you', '謝謝'], ['ขอโทษครับ/ค่ะ', 'Excuse me', '不好意思'], ['เอาอันนี้', "I'll take this", '我要這個'], ['เท่าไหร่', 'How much is it?', '多少錢？']]],
  _: ['當地語言', [['', 'Thank you', '謝謝'], ['', 'Excuse me', '不好意思'], ['', "I'll take this", '我要這個'], ['', 'How much is it?', '多少錢？']]],
};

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
      g.set(R.ground, 2, tokyo ? '機場 → 飯店：成田特快' : '機場 → 飯店：機場快線');
      g.set(R.ground + 1, 2, '（一格寫一段交通）');
      g.set(R.groundPrice, 2, 1500);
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
      const themes = ['抵達', '市區散步', '購物', '自由活動', '回家'];
      const items = tokyo
        ? [['15:00 Check-in', '淺草寺'], ['東京晴空塔', '築地場外市場'], ['澀谷 Sky', '明治神宮'], ['上野公園'], []]
        : [['15:00 Check-in', '（範例）想去的景點'], ['（範例）點兩下改成景點名稱'], ['（範例）一格寫一站'], [], []];
      for (let c = 0; c < n; c++) {
        g.set(R.plan, c + 2, c === n - 1 ? themes[4] : themes[Math.min(c, 3)]);
        (c === n - 1 ? [] : items[c] || []).forEach((x, k) => g.set(R.plan + 1 + k, c + 2, x, mapLink(x + ' ' + city)));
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
    let r = 7;
    for (const s of ['住', '行', '吃', '玩', '買']) {
      g.set(r++, 1, s);
      if (T.sample && s === '住') {
        g.set(r, 2, '（範例）飯店訂金'); g.set(r, p0, 12000); g.set(r, total, '分攤空白就是大家平分'); r++;
      }
      if (T.sample && s === '吃') {
        g.set(r, 1, iso(day(0))); g.set(r, 2, '（範例）拉麵'); g.set(r, Math.min(p0 + 1, pN), 800);
        if (n >= 2) g.set(r, split, P.slice(0, 2).join(','));
        g.set(r, total, '只有前兩個人吃 → 分攤寫他們的名字'); r++;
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
      eat.set(5, 1, '甜點'); eat.set(6, 1, city);
      eat.set(6, 2, '淺草 浪花家', mapLink('浪花家総本店')); eat.set(6, 3, '浪花家総本店');
      spot.set(3, 1, '必去'); spot.set(4, 1, city);
      spot.set(4, 2, '東京鐵塔', mapLink('東京タワー')); spot.set(4, 3, '東京タワー'); spot.set(4, 6, '東京都港区芝公園4丁目2-8');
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
    const P = PHRASES[T.cc] || PHRASES._;
    g.setRow(1, 1, [P[0], '英文', '中文']);
    if (T.sample) P[1].forEach((row, i) => g.setRow(i + 2, 1, row));
    sheets['日常用語'] = g.done();
  }

  // ---------- 備註 ----------
  {
    const g = grid();
    if (T.sample) { g.setRow(1, 1, ['集合', '出發當天，起飛前 2 小時在機場集合']); g.setRow(2, 1, ['緊急聯絡', '駐外辦事處、保險公司電話可以寫在這']); }
    sheets['備註'] = g.done();
  }
  return sheets;
}
