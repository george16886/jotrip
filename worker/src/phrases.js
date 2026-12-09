// 日常用語：依目的地國家帶入的常用句子（[當地語言, 英文, 中文]）。
// 建立新旅行（template.js）、網頁備註頁的「帶入常用語」、範例旅行都用這一份。
// Google 試算表版的範本在 apps-script/WebApi.gs 的 TPL_PHRASES，內容要跟這裡一樣（tools/test.js 會檢查）。

// 每一句的英文和中文（當地語言放在下面各語言裡，順序對應）
const BASE = [
  ['Hello', '你好'],
  ['Thank you', '謝謝'],
  ['Excuse me', '不好意思（叫人、借過）'],
  ["I'll take this", '我要這個'],
  ['How much is it?', '多少錢？'],
  ['Can I pay by card?', '可以刷卡嗎？'],
  ['Where is the restroom?', '廁所在哪裡？'],
  ['Check, please', '請結帳'],
  ['Please take me to this address', '請載我到這個地址'],
  ['Do you have an English menu?', '有英文菜單嗎？'],
  ['Please call an ambulance', '請幫我叫救護車'],
];
const NOT_SPICY = ['Not spicy, please', '不要辣'];

const LANGS = {
  ja: ['日文', ['こんにちは', 'ありがとうございます', 'すみません', 'これをください', 'いくらですか？', 'カードは使えますか？',
    'トイレはどこですか？', 'お会計お願いします', 'この住所までお願いします', '英語のメニューはありますか？', '救急車を呼んでください']],
  ko: ['韓文', ['안녕하세요', '감사합니다', '저기요', '이거 주세요', '얼마예요?', '카드 돼요?',
    '화장실이 어디예요?', '계산해 주세요', '이 주소로 가 주세요', '영어 메뉴 있어요?', '구급차 불러 주세요']],
  th: ['泰文', ['สวัสดีครับ/ค่ะ', 'ขอบคุณครับ/ค่ะ', 'ขอโทษครับ/ค่ะ', 'เอาอันนี้ครับ/ค่ะ', 'เท่าไหร่ครับ/คะ', 'จ่ายบัตรได้ไหมครับ/คะ',
    'ห้องน้ำอยู่ที่ไหนครับ/คะ', 'เช็คบิลครับ/ค่ะ', 'ไปที่อยู่นี้ครับ/ค่ะ', 'มีเมนูภาษาอังกฤษไหมครับ/คะ', 'ช่วยเรียกรถพยาบาลด้วยครับ/ค่ะ'], 'ไม่เผ็ดครับ/ค่ะ'],
  vi: ['越南文', ['Xin chào', 'Cảm ơn', 'Xin lỗi', 'Cho tôi cái này', 'Bao nhiêu tiền?', 'Trả bằng thẻ được không?',
    'Nhà vệ sinh ở đâu?', 'Tính tiền', 'Cho tôi đến địa chỉ này', 'Có thực đơn tiếng Anh không?', 'Gọi xe cấp cứu giúp tôi'], 'Không cay'],
  fr: ['法文', ['Bonjour', 'Merci', 'Excusez-moi', 'Je voudrais ceci', "C'est combien ?", 'Je peux payer par carte ?',
    'Où sont les toilettes ?', "L'addition, s'il vous plaît", "À cette adresse, s'il vous plaît", 'Vous avez un menu en anglais ?', "Appelez une ambulance, s'il vous plaît"]],
  de: ['德文', ['Hallo', 'Danke', 'Entschuldigung', 'Ich hätte gern das hier', 'Wie viel kostet das?', 'Kann ich mit Karte zahlen?',
    'Wo ist die Toilette?', 'Die Rechnung, bitte', 'Bitte zu dieser Adresse', 'Haben Sie eine englische Speisekarte?', 'Bitte rufen Sie einen Krankenwagen']],
  es: ['西班牙文', ['Hola', 'Gracias', 'Disculpe', 'Quiero esto', '¿Cuánto cuesta?', '¿Puedo pagar con tarjeta?',
    '¿Dónde está el baño?', 'La cuenta, por favor', 'A esta dirección, por favor', '¿Tienen menú en inglés?', 'Llame a una ambulancia, por favor']],
  it: ['義大利文', ['Buongiorno', 'Grazie', 'Mi scusi', 'Vorrei questo', 'Quanto costa?', 'Posso pagare con la carta?',
    "Dov'è il bagno?", 'Il conto, per favore', 'A questo indirizzo, per favore', 'Avete un menù in inglese?', "Chiami un'ambulanza, per favore"]],
  yue: ['廣東話', ['你好', '唔該', '唔好意思', '我要呢個', '幾多錢？', '可唔可以碌卡？',
    '洗手間喺邊度？', '唔該埋單', '唔該去呢個地址', '有冇英文餐牌？', '唔該幫我叫白車']],
};
const COUNTRY_LANG = {
  JP: 'ja', KR: 'ko', TH: 'th', VN: 'vi', FR: 'fr', BE: 'fr', MC: 'fr', DE: 'de', AT: 'de', CH: 'de',
  ES: 'es', MX: 'es', AR: 'es', CL: 'es', PE: 'es', CO: 'es', IT: 'it', HK: 'yue', MO: 'yue',
};
// 講英文的國家：英文就是當地語言，中間那欄空著
const ENGLISH = new Set(['US', 'GB', 'IE', 'AU', 'NZ', 'CA', 'SG']);
// 講中文的地方不用帶
const CHINESE = new Set(['TW', 'CN']);

/** 回傳 [表頭 3 欄, [[當地, 英文, 中文], ...]]；講中文的地方回傳 null */
export function phraseList(cc) {
  cc = String(cc || '').toUpperCase();
  if (CHINESE.has(cc)) return null;
  if (ENGLISH.has(cc)) return [['英文', '', '中文'], BASE.map(([en, zh]) => [en, '', zh])];
  const L = LANGS[COUNTRY_LANG[cc]];
  if (!L) return [['當地語言', '英文', '中文'], BASE.map(([en, zh]) => ['', en, zh])]; // 不認得的國家：先放英文，當地語言自己填
  const rows = BASE.map(([en, zh], i) => [L[1][i], en, zh]);
  if (L[2]) rows.push([L[2], ...NOT_SPICY]);
  return [[L[0], '英文', '中文'], rows];
}

/** 比對用：用中文那欄（去掉括號說明和空白）判斷是不是同一句 */
export const phraseKey = (zh) => String(zh || '').replace(/[（(][^）)]*[）)]/g, '').replace(/[\s？?]/g, '').trim();

// 給 tools/sync_phrases.js 產生 Apps Script 版（WebApi.gs 的 TPL_PHRASES）用
export const PHRASE_DATA = { base: BASE, notSpicy: NOT_SPICY, langs: LANGS, countryLang: COUNTRY_LANG, english: [...ENGLISH], chinese: [...CHINESE] };
