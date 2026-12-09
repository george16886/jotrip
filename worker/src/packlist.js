// 建議行李清單：依目的地國家、出發月份（季節）、天數產生。
// 伺服器建立新旅行（template.js）、網頁行李頁的「補上建議」、範例旅行（demo.js）都用這一份。
// 回傳 [[分類, 物品, 物品, ...], ...]，不含「出發前要辦」（那份在 PREP）。
// Google 試算表範本也用這一份：改了要跑 node tools/sync_packlist.js 寫進 apps-script/WebApi.gs（只能用 Apps Script 也有的語法）。

// 熱帶：一年四季都當夏天
const TROPICAL = new Set(['TH', 'SG', 'MY', 'ID', 'VN', 'PH', 'KH', 'LA', 'MM', 'LK', 'MV', 'IN', 'BN']);
// 南半球：季節跟台灣相反
const SOUTH = new Set(['AU', 'NZ', 'AR', 'CL', 'ZA', 'UY', 'PE', 'BR']);
// 插頭跟台灣一樣（A 型兩平腳，110V 左右）：不用轉接頭
const SAME_PLUG = new Set(['JP', 'US', 'CA', 'MX', 'TW']);
const PLUG = {
  G: ['GB', 'IE', 'HK', 'MO', 'SG', 'MY', 'MT', 'CY', 'AE', 'QA'],
  I: ['AU', 'NZ'],
  C: ['KR', 'DE', 'FR', 'ES', 'IT', 'NL', 'AT', 'BE', 'PT', 'CZ', 'PL', 'TR', 'GR', 'HU', 'SE', 'NO', 'FI', 'DK', 'IS', 'HR', 'SI', 'SK', 'ID', 'VN', 'RU'],
};

/** 'cold' | 'hot' | 'mild' */
export function seasonOf(cc, start) {
  if (TROPICAL.has(cc)) return 'hot';
  let m = Number(String(start || '').slice(5, 7)) || new Date().getMonth() + 1;
  if (SOUTH.has(cc)) m = ((m + 5) % 12) + 1;
  return m === 12 || m <= 2 ? 'cold' : m >= 6 && m <= 8 ? 'hot' : 'mild';
}

function adapter(cc) {
  if (SAME_PLUG.has(cc)) return null;
  if (PLUG.G.includes(cc)) return '轉接頭（英式三方腳 G 型）';
  if (PLUG.I.includes(cc)) return '轉接頭（八字型 I 型）';
  if (PLUG.C.includes(cc)) return '轉接頭（雙圓腳 C 型）';
  return '萬用轉接頭';
}

/** T = { cc, start: 'yyyy-MM-dd', days } */
export function packList(T = {}) {
  const cc = String(T.cc || '').toUpperCase();
  const days = Number(T.days) || 0;
  const s = seasonOf(cc, T.start);
  const pick = (...xs) => xs.filter(Boolean);
  return [
    ['證件', ...pick('護照', '機票／電子機票', '信用卡', '當地貨幣', cc === 'JP' ? '駕照日文譯本（要開車的話）' : '國際駕照（要開車的話）')],
    ['電器', ...pick('手機充電線', '行動電源（隨身帶，不能托運）', adapter(cc), '耳機')],
    ['衣服', ...pick('換洗衣物', '睡衣', '好走的鞋',
      s === 'cold' && '發熱衣', s === 'cold' && '保暖外套', s === 'cold' && '手套', s === 'cold' && '毛帽／圍巾', s === 'cold' && '防滑鞋（會下雪的地方）',
      s === 'hot' && '短袖', s === 'hot' && '薄外套（冷氣房）', s === 'hot' && '帽子／墨鏡',
      s === 'mild' && '外套')],
    ['盥洗用品', ...pick('牙刷牙膏', '保養品', '隱形眼鏡／眼鏡', s === 'hot' && '防曬乳', s === 'cold' && '護唇膏', s === 'cold' && '乳液')],
    ['藥品', ...pick('感冒藥', '腸胃藥', '個人常備藥', 'OK 繃', TROPICAL.has(cc) && '防蚊液')],
    ['其他', ...pick('雨傘', '環保購物袋', '面紙／濕紙巾', s === 'cold' && '暖暖包', days >= 5 && '洗衣袋')],
  ];
}

/** 比對用：去掉括號裡的說明和空白（「行動電源（隨身帶…）」跟「行動電源」算同一樣） */
export const packKey = (v) => String(v || '').replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '').trim();
