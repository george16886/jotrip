// 產生網站圖示：node tools/make_icons.js
//  - icon.svg：主圖示（行李箱寶寶站在地球上，飛機拉出虛線航線），主畫面、分享用
//  - icon-spring.svg、icon-summer.svg、icon-autumn.svg、icon-winter.svg：分頁小圖示，scene.js 跟著頁首季節換
//  - apple-touch-icon.png（180，iPhone 主畫面不吃 SVG）、icon-512.png（Android）：
//    需要 playwright（例如 NODE_PATH 指到裝了 playwright 的 node_modules）；沒有的話只產生 SVG
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const D = '#22344a';
const bg = (a, b) => `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
  <rect width="512" height="512" fill="url(#bg)"/>`;
const sparkle = (x, y, r, c = '#fff4b8') => `<path d="M${x} ${y - r}q${r * 0.18} ${r * 0.82} ${r} ${r}q-${r * 0.82} ${r * 0.18}-${r} ${r}q-${r * 0.18}-${r * 0.82}-${r}-${r}q${r * 0.82}-${r * 0.18} ${r}-${r}z" fill="${c}"/>`;

// 飛機：機頭朝右，原點在機身中間
const plane = (x, y, rot, s = 1) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">
    <path d="M-2-14-28-54h18l34 40z" fill="#b5d3f0"/>
    <path d="M-60-12-72-46h16l22 30z" fill="#ff8fa3"/>
    <path d="M-72 0c0-14 16-20 34-20h78c22 0 40 10 40 20s-18 20-40 20h-78c-18 0-34-6-34-20z" fill="#fff"/>
    <path d="M58-15c10 3 18 9 21 15H56z" fill="#7cb8f0"/>
    <circle cx="-26" cy="-4" r="5.5" fill="#7cb8f0"/><circle cx="-6" cy="-4" r="5.5" fill="#7cb8f0"/><circle cx="14" cy="-4" r="5.5" fill="#7cb8f0"/><circle cx="34" cy="-4" r="5.5" fill="#7cb8f0"/>
    <path d="M-66 8h120" stroke="#ff8fa3" stroke-width="5" stroke-linecap="round"/>
    <path d="M-4 10-34 56h18l42-46z" fill="#d9e9f8"/></g>`;

// 行李箱寶寶（512 格，輪子在 y≈455；用 place 縮放、移動）
function suitcase({ color = '#ffd36e', band = '#f2a93b', place = '', extra = '' } = {}) {
  return `<g transform="${place}">
  <ellipse cx="256" cy="452" rx="128" ry="16" fill="${D}" opacity=".18"/>
  <path d="M212 182v-42q0-22 22-22h44q22 0 22 22v42" fill="none" stroke="#8a5a2b" stroke-width="20" stroke-linecap="round"/>
  <rect x="140" y="170" width="232" height="262" rx="54" fill="${color}"/>
  <rect x="188" y="170" width="26" height="262" fill="${band}"/><rect x="298" y="170" width="26" height="262" fill="${band}"/>
  <ellipse cx="222" cy="292" rx="17" ry="21" fill="${D}"/><ellipse cx="290" cy="292" rx="17" ry="21" fill="${D}"/>
  <circle cx="229" cy="283" r="7" fill="#fff"/><circle cx="297" cy="283" r="7" fill="#fff"/>
  <circle cx="216" cy="301" r="3.5" fill="#fff"/><circle cx="284" cy="301" r="3.5" fill="#fff"/>
  <ellipse cx="190" cy="326" rx="20" ry="12" fill="#ff9fb2" opacity=".85"/><ellipse cx="322" cy="326" rx="20" ry="12" fill="#ff9fb2" opacity=".85"/>
  <path d="M238 322q9 10 18 0q9 10 18 0" fill="none" stroke="${D}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <g transform="rotate(14 336 214)"><rect x="312" y="194" width="52" height="40" rx="10" fill="#fff"/><path d="M338 212c-5-6-16-3-13 5c2 5 13 10 13 10s11-5 13-10c3-8-8-11-13-5z" fill="#ff7f8e"/></g>
  <g transform="rotate(-10 176 392)"><circle cx="176" cy="392" r="22" fill="#7fd6c8"/><path d="M176 380l3.5 7.5 8 1-6 5.5 1.6 8-7.1-4-7.1 4 1.6-8-6-5.5 8-1z" fill="#fff"/></g>
  <circle cx="186" cy="440" r="15" fill="${D}"/><circle cx="326" cy="440" r="15" fill="${D}"/>
  ${extra}</g>`;
}

// 地球：只露出上半部，行李箱站在上面
const globe = `<clipPath id="earth"><circle cx="256" cy="712" r="320"/></clipPath>
  <circle cx="256" cy="712" r="320" fill="#4fb0ec"/>
  <g clip-path="url(#earth)">
    <path d="M10 440c40-30 100-26 130 0s40 60 10 80-90 10-120-10-50-50-20-70z" fill="#8fd16a"/>
    <path d="M330 420c30-24 90-30 130-6s50 60 20 80-70 4-100-10-80-40-50-64z" fill="#8fd16a"/>
    <path d="M210 486c20-10 60-10 80 4s0 30-40 26-60-20-40-30z" fill="#8fd16a"/>
    <path d="M-64 470Q256 360 576 470M-64 530Q256 430 576 530" fill="none" stroke="#fff" stroke-width="5" opacity=".35"/>
    <circle cx="256" cy="712" r="320" fill="none" stroke="#fff" stroke-width="14" opacity=".25"/>
  </g>`;

const petal = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M0-14c10 0 14 10 8 18c-3 4-6 6-8 6s-5-2-8-6c-6-8-2-18 8-18z" fill="#ffd0de" stroke="#ff9fbb" stroke-width="2"/><path d="M0-14v6" stroke="#ff9fbb" stroke-width="2"/></g>`;
const leaf = (x, y, r, c = '#ff8a3d') => `<g transform="translate(${x} ${y}) rotate(${r}) scale(1.1)"><path d="M0-22l5 10 10-4-3 11 10 3-10 6 4 9-11-3-5 10-5-10-11 3 4-9-10-6 10-3-3-11 10 4z" fill="${c}"/><path d="M0 0v18" stroke="#a8471d" stroke-width="3" stroke-linecap="round"/></g>`;
const flake = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".9"><path d="M0-14v28M-12-7l24 14M-12 7l24-14"/></g>`;

const ICONS = {
  icon: `${bg('#2f6fb0', '#8cc6f0')}
  <path d="M58 196Q150 64 318 86" fill="none" stroke="#fff" stroke-width="8" stroke-dasharray="3 20" stroke-linecap="round" opacity=".85"/>
  ${plane(404, 98, -18, 0.82)}
  ${sparkle(70, 84, 20)}${sparkle(454, 236, 13)}${sparkle(150, 40, 9)}
  ${globe}
  ${suitcase({ place: 'translate(256 0) scale(.84) translate(-256 0) translate(0 12)' })}`,
  'icon-spring': `${bg('#c95584', '#f7b7cf')}
  ${petal(84, 96, -20)}${petal(428, 70, 30)}${petal(452, 250, 10)}${petal(62, 300, -40)}${petal(400, 470, 20)}
  ${suitcase({ color: '#ffd9e4', band: '#ff9fbb', place: 'translate(0 20)', extra: `<g transform="translate(300 128)"><circle r="26" fill="#fff0f5"/>${[0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-22" rx="14" ry="18" fill="#ffc2d4" transform="rotate(${a})"/>`).join('')}<circle r="9" fill="#ffd36e"/></g>` })}`,
  'icon-summer': `${bg('#1683c4', '#7fd3f0')}
  <circle cx="92" cy="92" r="46" fill="#ffd36e"/><g stroke="#ffd36e" stroke-width="10" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M92 30v-16" transform="rotate(${a} 92 92)"/>`).join('')}</g>
  <path d="M0 470q64-30 128 0t128 0 128 0 128 0V512H0z" fill="#5bc4e8"/><path d="M0 492q64-24 128 0t128 0 128 0 128 0V512H0z" fill="#fff" opacity=".6"/>
  ${suitcase({ color: '#7fd6c8', band: '#4fb8a8', place: 'translate(0 6)', extra: `<rect x="196" y="270" width="52" height="40" rx="16" fill="${D}"/><rect x="264" y="270" width="52" height="40" rx="16" fill="${D}"/><path d="M248 284h16" stroke="${D}" stroke-width="7"/><path d="M206 280h12M274 280h12" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".7"/>` })}`,
  'icon-autumn': `${bg('#b4502a', '#f4ab62')}
  ${leaf(84, 96, -20)}${leaf(430, 80, 25, '#ffc23d')}${leaf(450, 260, -10)}${leaf(66, 300, 30, '#ffc23d')}${leaf(410, 450, 15, '#e8572a')}
  ${suitcase({ color: '#ffe0a8', band: '#e8a04a', place: 'translate(0 20)', extra: leaf(314, 150, 20, '#e8572a') })}`,
  'icon-winter': `${bg('#25507f', '#6fa8dc')}
  ${flake(84, 92, 1.4)}${flake(430, 76)}${flake(452, 250, 1.2)}${flake(62, 300)}
  <ellipse cx="256" cy="540" rx="340" ry="110" fill="#eef6ff"/>
  ${suitcase({ place: 'translate(0 10)', extra: '<path d="M140 228v-4q0-54 54-54h124q54 0 54 54v4q-30 14-60 0t-56 8-56-8-60 0z" fill="#fff"/>' })}`,
};

// 圓角（rx 112）；iPhone 主畫面用的 PNG 不要圓角，iOS 會自己裁
const wrap = (body, round = true) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${round ? '<clipPath id="r"><rect width="512" height="512" rx="112"/></clipPath><g clip-path="url(#r)">' : '<g>'}${body}</g></svg>\n`;

for (const [name, body] of Object.entries(ICONS)) fs.writeFileSync(path.join(ROOT, name + '.svg'), wrap(body));
console.log('已產生 ' + Object.keys(ICONS).map((n) => n + '.svg').join('、'));

let chromium;
try { ({ chromium } = require('playwright')); } catch { console.log('沒有 playwright，PNG 沒有重新產生'); process.exit(0); }
(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const p = await b.newPage();
  for (const [file, size] of [['apple-touch-icon.png', 180], ['icon-512.png', 512]]) {
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<body style="margin:0">${wrap(ICONS.icon, file !== 'apple-touch-icon.png').replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
    await p.screenshot({ path: path.join(ROOT, file), omitBackground: true });
  }
  await b.close();
  console.log('已產生 apple-touch-icon.png、icon-512.png');
})();
