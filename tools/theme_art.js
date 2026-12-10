#!/usr/bin/env node
/* 產生繪本風（ehon.css）山丘、素描風（sketch.css）、手繪風（hand.css）、梵谷風（gogh.css）頁首和背景用的圖，寫進兩個檔案的 art:start / art:end 區塊
 *   node tools/theme_art.js
 * 圖都是 SVG data URI，放在 CSS 變數裡；改顏色、形狀改這裡，不要直接改 CSS 裡的那一大串
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const enc = (svg) => 'url("data:image/svg+xml,' + svg.replace(/\s*\n\s*/g, ' ').replace(/"/g, "'").replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E') + '")';
const svg = (w, h, body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"${extra}>${body}</svg>`;
const r1 = (n) => Math.round(n * 10) / 10;
// 很多短筆觸：同一個顏色合併成一條 path（檔案小很多）
function strokes(list) {
  const by = {};
  for (const [x, y, l, deg, c] of list) {
    const a = (deg * Math.PI) / 180;
    (by[c] ||= []).push(`M${r1(x)} ${r1(y)}l${r1(Math.cos(a) * l)} ${r1(Math.sin(a) * l)}`);
  }
  return Object.entries(by).map(([c, d]) => `<path d="${d.join('')}" stroke="${c}"/>`).join('');
}
// 固定種子的亂數：每次產生的圖都一樣
function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }

/* ======================= 手繪風：水彩藍天、積雲、山丘上的小房子 ======================= */
const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
// 遠方山脈：上面的顏色、下面融進天空的顏色（有霧氣的感覺）
const HAND_RANGE = {
  winter: ['#f4f8fb', '#a9c3d8'], spring: ['#8fa9cf', '#c9dbeb'], summer: ['#4f7fa8', '#9cc4de'], autumn: ['#8a7fa8', '#d8c9b8'],
};
const HAND = {
  //        遠山     近山     描線       樹       屋頂      點綴（花、雪…）
  winter: ['#c9dceb', '#f2f7fb', '#5f7590', '#4f7a68', '#c95a4a', '#ffffff'],
  spring: ['#c2e2a6', '#9fd07f', '#5d7d4a', '#6aa84f', '#d9664f', '#f7b8c8'],
  summer: ['#86c46f', '#5aa64a', '#3f6b33', '#3f8a3a', '#d9534f', '#fff3a0'],
  autumn: ['#ecc47e', '#d99a4e', '#8a5a2b', '#cf5f36', '#b94a3a', '#f6d27a'],
};
// 積雲：幾個圓疊起來，上白下淡藍，邊緣柔一點
function handCloud(w, h, puffs) {
  const body = puffs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
  return svg(w, h, `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0.35" stop-color="#fff"/><stop offset="1" stop-color="#d4e5f1"/></linearGradient>
    <filter id="s" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="0.8"/></filter></defs>
    <g fill="url(#g)" filter="url(#s)">${body}<rect x="${puffs[0][0]}" y="${h * 0.62}" width="${puffs[puffs.length - 1][0] - puffs[0][0]}" height="${h * 0.3}" rx="${h * 0.15}"/></g>`);
}
const CLOUD_BIG = handCloud(200, 110, [[40, 78, 26], [78, 56, 36], [122, 48, 40], [158, 70, 30], [180, 84, 18]]);
const CLOUD_SMALL = handCloud(120, 64, [[26, 46, 16], [52, 32, 22], [82, 34, 20], [100, 48, 13]]);
function handHills(season) {
  const [far, near, line, tree, roof, dot] = HAND[season];
  const R = rng(7);
  let dots = '';
  if (season !== 'summer') for (let i = 0; i < 26; i++) {
    const x = r1(R() * 600), y = r1(42 + R() * 16);
    dots += `<circle cx="${x}" cy="${y}" r="${r1(1 + R() * 1.4)}"/>`;
  }
  const treeTop = season === 'winter'
    ? `<circle cx="0" cy="-15" r="10" fill="${tree}"/><path d="M-9 -19a10 8 0 0 1 18 0a10 4 0 0 1-18 0z" fill="#fff"/>`
    : `<circle cx="0" cy="-15" r="10" fill="${tree}"/><circle cx="-3" cy="-18" r="4" fill="#fff" opacity="0.18"/>`;
  const [top, haze] = HAND_RANGE[season];
  // 山脈的稜線：幾座山峰，頭尾同高，左右接得起來
  const peaks = [[0, 30], [46, 14], [80, 22], [128, 4], [176, 24], [214, 16], [250, 26], [304, 8], [352, 24], [392, 14], [436, 28], [486, 6], [532, 22], [568, 16], [600, 30]];
  let ridge = `M0 ${peaks[0][1]}`;
  for (let i = 1; i < peaks.length; i++) { const [x0, y0] = peaks[i - 1], [x, y] = peaks[i]; ridge += `Q${r1((x0 + x) / 2 + (y < y0 ? -6 : 6))} ${r1(Math.min(y0, y) - 1)} ${x} ${y}`; }
  const range = `<defs><linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${haze}"/></linearGradient></defs>
    <path d="${ridge}V60H0Z" fill="url(#m)" opacity="0.9"/>
    <path d="${ridge}" fill="none" stroke="${line}" stroke-width="1" stroke-opacity="0.3"/>`;
  return svg(600, 96, `${range}<g transform="translate(0 36)">
    <path d="M0 28C60 14 120 12 190 22S320 34 400 20 520 12 600 28V60H0Z" fill="${far}"/>
    <path d="M0 28C60 14 120 12 190 22S320 34 400 20 520 12 600 28" fill="none" stroke="${line}" stroke-width="1.2" stroke-opacity="0.45"/>
    <path d="M0 40C80 30 150 30 230 38S380 50 460 40 560 32 600 40V60H0Z" fill="${near}"/>
    <path d="M0 40C80 30 150 30 230 38S380 50 460 40 560 32 600 40" fill="none" stroke="${line}" stroke-width="1.5" stroke-opacity="0.6" stroke-linecap="round"/>
    <g fill="${dot}" opacity="0.85">${dots}</g>
    <g transform="translate(104 33) scale(1.45)">
      <rect x="-1.5" y="-6" width="3" height="8" fill="#7a5a3a"/>${treeTop}
    </g>
    <g transform="translate(140 35) scale(1.45)" stroke="${line}" stroke-width="1" stroke-linejoin="round">
      <rect x="-9" y="-10" width="18" height="11" fill="#fbf6ea"/>
      <path d="M-12 -9L0 -19L12 -9Z" fill="${roof}"/>
      <rect x="-2" y="-6" width="4" height="7" fill="#8a6a4a" stroke="none"/>
    </g>
    <g transform="translate(470 40)"><rect x="-1.5" y="-5" width="3" height="7" fill="#7a5a3a"/><circle cx="0" cy="-11" r="7" fill="${tree}"/></g></g>`,
  ' preserveAspectRatio="none"');
}
/* ======================= 繪本風：圓滾滾的山丘、田埂條紋、棒棒糖小樹 ======================= */
const EHON = {
  //        山丘 A     山丘 B     條紋 A     條紋 B     地面       樹
  winter: ['#ffffff', '#e1edf6', '#d5e4ef', '#c6d9e8', '#f4f8fb', '#7fb59b'],
  spring: ['#cfe8b0', '#f8cfd8', '#b9da95', '#f2b3c2', '#b9daa5', '#f2a7b8'],
  summer: ['#b5dc94', '#8fcfa0', '#9ccb78', '#74ba86', '#8cc77a', '#4f9a5a'],
  autumn: ['#f6d27a', '#f4ab8c', '#eab955', '#e8906c', '#e9b86a', '#d9653f'],
};
function ehonHills(season) {
  const [a, b, sa, sb, ground, tree] = EHON[season];
  const INK = '#3e3a39', W = 360, H = 80;
  // 山丘：圓心在畫面下方的大圓；跨過左右邊界的再畫一次，接得起來
  const humps = [[52, 92, 74, a, sa], [182, 104, 90, b, sb], [306, 96, 72, a, sa]];
  let s = '';
  for (const [cx, cy, r, fill, stripe] of humps) for (const dx of [-W, 0, W]) {
    const x = cx + dx;
    if (x + r < 0 || x - r > W) continue;
    let rows = '';
    for (let k = 1; k <= 4; k++) rows += `<circle cx="${x}" cy="${cy}" r="${r - k * 11}" fill="none" stroke="${stripe}" stroke-width="3"/>`;
    s += `<circle cx="${x}" cy="${cy}" r="${r}" fill="${fill}" stroke="${INK}" stroke-width="2.5"/>${rows}`;
  }
  // 棒棒糖小樹（站在山頂附近）
  const lolly = (x, y, r) => `<path d="M${x} ${y}v${r + 6}" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="${r}" fill="${tree}" stroke="${INK}" stroke-width="2.5"/>`
    + (season === 'winter' ? `<path d="M${x - r + 1} ${y - 2}a${r - 1} ${r - 2} 0 0 1 ${2 * r - 2} 0z" fill="#fff" stroke="${INK}" stroke-width="1.5"/>` : '');
  s += lolly(36, 16, 8) + lolly(170, 12, 9) + lolly(194, 20, 6) + lolly(314, 20, 7);
  // 前面的地面：波浪形，上緣一條墨線
  const front = 'M0 68C40 62 80 62 120 67S200 74 240 68 320 62 360 68';
  s += `<path d="${front}V${H}H0Z" fill="${ground}"/><path d="${front}" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`;
  return svg(W, H, s);
}

/* ======================= 素描風：鉛筆線條、斜線陰影、蜿蜒小路和路標 ======================= */
const GRAPHITE = '#34343a';
// 鉛筆線有一點抖：用雜訊推一下線條（SVG 只畫一次，不影響效能）
const WOBBLE = '<filter id="w" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="2.2"/></filter>';
const hatch = (id, deg, gap, w, op) => `<pattern id="${id}" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse" patternTransform="rotate(${deg})"><path d="M0 0V${gap}" stroke="${GRAPHITE}" stroke-width="${w}" stroke-opacity="${op}"/></pattern>`;
function sketchHills(season) {
  const W = 600, H = 100;
  const peaks = [[0, 40], [50, 22], [92, 34], [150, 8], [206, 32], [246, 20], [290, 36], [350, 12], [410, 34], [452, 24], [500, 38], [548, 14], [600, 40]];
  let ridge = `M0 ${peaks[0][1]}`;
  for (let i = 1; i < peaks.length; i++) ridge += `L${peaks[i][0]} ${peaks[i][1]}`;
  // 山的右半邊（背光面）多一層交叉斜線
  let shade = '';
  for (let i = 1; i < peaks.length - 1; i++) {
    const [x, y] = peaks[i], [nx, ny] = peaks[i + 1];
    if (y < peaks[i - 1][1] && y < ny) shade += `M${x} ${y}L${nx} ${ny}L${x + (nx - x) * 0.3} 62Z`;
  }
  const front = 'M0 66C60 56 130 54 200 62S330 74 410 64 540 54 600 66';
  let deco = '';
  const P = `stroke="${GRAPHITE}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
  if (season === 'winter') {
    // 山頂留白（雪），天空幾片雪花
    for (const [x, y] of peaks.slice(1, -1)) if (y < 26) deco += `<path d="M${x - 9} ${y + 8}L${x} ${y}L${x + 9} ${y + 8}l-4 -2-3 3-3 -3-3 3z" fill="#f6f4ee" stroke="none"/>`;
    for (const [x, y] of [[30, 12], [120, 50], [330, 46], [470, 8], [575, 52]]) deco += `<path d="M${x - 3} ${y}h6M${x} ${y - 3}v6M${x - 2} ${y - 2}l4 4M${x + 2} ${y - 2}l-4 4" ${P} stroke-width="0.9"/>`;
  }
  // 小路從前景蜿蜒到山腳，旁邊一支路標
  const road = `<path d="M250 100C262 88 240 80 262 72S300 66 296 62" ${P} stroke-width="1.4"/><path d="M296 100C302 88 284 80 298 72S306 66 300 62" ${P} stroke-width="1.4"/>`;
  const sign = `<g transform="translate(322 84)" ${P} stroke-width="1.5"><path d="M0 0V-22"/><path d="M-2 -22h16l5 4-5 4h-16z" fill="#f6f4ee"/><path d="M-2 -12h-12l-5 3.5 5 3.5h12z" fill="#f6f4ee"/></g>`;
  // 樹：冬天、秋天是針葉樹，春天開花的圓樹，夏天一叢叢草
  const pine = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" ${P} stroke-width="1.3"><path d="M0 0V-6M-9 -6L0 -30L9 -6Z" fill="url(#h2)"/><path d="M-6 -16L6 -16M-4 -22L4 -22"/></g>`;
  const round = (x, y, s, flowers) => `<g transform="translate(${x} ${y}) scale(${s})" ${P} stroke-width="1.3"><path d="M0 0V-12"/><path d="M-12 -18c-4-8 4-16 12-14 6-6 16 0 13 8 6 4 2 14-6 12-4 4-14 4-16-2-6 0-8-4-3-4z" fill="url(#h1)"/>${flowers ? '<circle cx="-5" cy="-22" r="2"/><circle cx="4" cy="-26" r="2"/><circle cx="8" cy="-17" r="2"/><circle cx="-2" cy="-15" r="2"/>' : ''}</g>`;
  const tuft = (x, y) => `<path d="M${x - 5} ${y}q2-6 3-9M${x} ${y}q0-7 1-11M${x + 5} ${y}q-1-6-3-9" ${P} stroke-width="1.1"/>`;
  if (season === 'spring') deco += round(110, 78, 1, true) + round(470, 74, 0.9, true) + round(520, 80, 0.7, true);
  else if (season === 'summer') deco += round(110, 78, 1.05, false) + tuft(160, 84) + tuft(420, 80) + tuft(520, 86) + tuft(40, 90);
  else deco += pine(100, 80, 1) + pine(124, 84, 0.8) + pine(480, 76, 0.9) + pine(540, 82, 1);
  if (season === 'autumn') for (const [x, y, a] of [[60, 50, 20], [180, 46, -30], [380, 52, 60], [560, 48, -10]]) deco += `<path d="M${x} ${y}q4-5 8 0q-4 5-8 0z" transform="rotate(${a} ${x} ${y})" ${P} stroke-width="1"/>`;
  return svg(W, H, `<defs>${WOBBLE}${hatch('h1', 40, 5, 0.9, 0.55)}${hatch('h2', -40, 4, 0.9, 0.6)}</defs><g filter="url(#w)">
    <path d="${ridge}V${H}H0Z" fill="url(#h1)" fill-opacity="${season === 'winter' ? 0.55 : 0.9}"/>
    <path d="${shade}" fill="url(#h2)"/>
    <path d="${ridge}" ${P} stroke-width="1.6"/>
    <path d="${front}V${H}H0Z" fill="#f6f4ee"/>
    <path d="${front}" ${P} stroke-width="1.8"/><path d="${front}" transform="translate(1.5 1.2)" ${P} stroke-width="0.8" stroke-opacity="0.6"/>
    ${road}${sign}${deco}</g>`, ' preserveAspectRatio="none"');
}
// 天空：塗鴉太陽（冬天換成月亮）、一朵捲捲的雲和兩隻鳥
function sketchSky(season) {
  // P 只有線條設定；要不要填色各自寫（同一個屬性寫兩次 SVG 會整張壞掉）
  const P = `stroke="${GRAPHITE}" stroke-linecap="round" stroke-linejoin="round"`;
  let orb;
  if (season === 'winter') orb = `<path d="M34 10a16 16 0 1 0 10 28a13 13 0 1 1-10-28z" fill="url(#h1)" ${P} stroke-width="1.6"/>`;
  else {
    let rays = '';
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; rays += `M${r1(30 + Math.cos(a) * 19)} ${r1(26 + Math.sin(a) * 19)}L${r1(30 + Math.cos(a) * (i % 2 ? 25 : 28))} ${r1(26 + Math.sin(a) * (i % 2 ? 25 : 28))}`; }
    orb = `<path d="${rays}" fill="none" ${P} stroke-width="1.4"/><circle cx="30" cy="26" r="14" fill="url(#h1)" ${P} stroke-width="1.6"/><path d="M19 22a12 12 0 0 1 21-4" fill="none" ${P} stroke-width="1"/>`;
  }
  const cloud = `<path d="M70 44c-8 0-9-10-1-11 0-8 11-11 15-5 4-7 16-6 17 2 8-1 11 9 4 12-1 4-6 4-8 2H70z" ${P} stroke-width="1.5" fill="#f6f4ee"/><path d="M76 40c6 1 12 0 16-3" fill="none" ${P} stroke-width="0.9"/>`;
  const birds = `<path d="M120 16q4-4 7 0q3-4 7 0M138 26q3-3 5 0q2-3 5 0" fill="none" ${P} stroke-width="1.3"/>`;
  return svg(160, 60, `<defs>${WOBBLE}${hatch('h1', 40, 4, 0.8, 0.5)}</defs><g filter="url(#w)">${orb}${cloud}${birds}</g>`);
}
function sketchPaper() {
  const R = rng(31);
  const list = [];
  for (let i = 0; i < 50; i++) list.push([R() * 200, R() * 200, 2 + R() * 6, R() * 180, '#8a8a90']);
  return svg(200, 200, `<g stroke-opacity="0.18" stroke-width="0.7" stroke-linecap="round" fill="none">${strokes(list)}</g>`);
}

// 畫紙的紋理：很淡的纖維
function paper() {
  const R = rng(3);
  const list = [];
  for (let i = 0; i < 60; i++) list.push([R() * 200, R() * 200, 3 + R() * 7, R() * 180, '#b9a785']);
  return svg(200, 200, `<g stroke-opacity="0.16" stroke-width="0.8" stroke-linecap="round" fill="none">${strokes(list)}</g>`);
}

/* ======================= 梵谷風：漩渦星空、麥田筆觸、絲柏 ======================= */
// 每季：天空漩渦的兩種筆觸顏色、地面底色、三種筆觸顏色、絲柏顏色
const GOGH = {
  winter: { swirl: ['#5b8bd9', '#a9c8f0'], ground: '#1d3550', strokes: ['#2a4d66', '#33597a', '#4a6f94'], cypress: '#0f2a22' },
  spring: { swirl: ['#d6f0ef', '#8fcfd2'], ground: '#6f9f4a', strokes: ['#9ccb62', '#4f7d34', '#f4f0d8'], cypress: '#24503a' },
  summer: { swirl: ['#ffffff', '#a8c4f2'], ground: '#d9a22a', strokes: ['#f3d04f', '#b97a1c', '#f7e08a'], cypress: '#1f4d33' },
  autumn: { swirl: ['#f6d27a', '#b5541e'], ground: '#b8551f', strokes: ['#e8a33d', '#8f3d1a', '#f2c230'], cypress: '#2a3b22' },
};
// 一條筆觸很多段的漩渦（由內往外）
function spiral(cx, cy, r, turns, color, width, R) {
  const pts = [];
  const n = Math.round(turns * 18);
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = t * turns * Math.PI * 2, rr = r * (0.15 + 0.85 * t);
    pts.push(`${r1(cx + Math.cos(a) * rr)} ${r1(cy + Math.sin(a) * rr * 0.8)}`);
  }
  return `<path d="M${pts.join('L')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="${r1(6 + R() * 4)} ${r1(3 + R() * 2)}"/>`;
}
// 橫過天空的波浪筆觸（週期整除寬度，左右接得起來）
function wave(y, amp, color, width, phase, W) {
  const pts = [];
  for (let x = 0; x <= W; x += 10) pts.push(`${x} ${r1(y + Math.sin((x / W) * Math.PI * 4 + phase) * amp)}`);
  return `<path d="M${pts.join('L')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-dasharray="10 5"/>`;
}
function goghSky(season) {
  const { swirl: [a, b] } = GOGH[season];
  const R = rng(11), W = 360;
  let s = '';
  // 只留兩道波浪和一個漩渦，筆觸細一點、淡一點，標題附近不要太花
  s += wave(30, 5, b, 2.5, 0, W) + wave(118, 5, a, 2.5, 1.4, W);
  s += spiral(250, 70, 32, 2, a, 3, R) + spiral(250, 70, 20, 1.4, b, 2.2, R);
  return svg(W, 160, `<g opacity="0.55">${s}</g>`);
}
// 冬天：有光暈的星星和月亮
function goghStars() {
  const star = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r * 2.4}" fill="none" stroke="#f2c230" stroke-width="2" stroke-dasharray="4 3" opacity="0.7"/>
    <circle cx="${x}" cy="${y}" r="${r * 1.6}" fill="#f7e08a" opacity="0.45"/><circle cx="${x}" cy="${y}" r="${r}" fill="#fff6c8"/>`;
  return svg(360, 160, star(40, 30, 5) + star(210, 24, 4) + star(330, 60, 5) + star(170, 120, 3.5) + star(70, 100, 3));
}
function goghMoon() {
  return svg(80, 80, `<circle cx="40" cy="40" r="34" fill="none" stroke="#f2c230" stroke-width="3" stroke-dasharray="6 4" opacity="0.75"/>
    <circle cx="40" cy="40" r="26" fill="#f7e08a" opacity="0.35"/>
    <path d="M48 20a20 20 0 1 0 6 32a16 16 0 1 1-6-32z" fill="#f6c431" stroke="#e08a1e" stroke-width="2"/>`);
}
// 夏天、秋天：有一圈圈筆觸的太陽
function goghSun(season) {
  const c = season === 'autumn' ? ['#fbe08a', '#e07a1e'] : ['#fff3a0', '#f2c230'];
  let rays = '';
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; rays += `<path d="M${r1(40 + Math.cos(a) * 24)} ${r1(40 + Math.sin(a) * 24)}L${r1(40 + Math.cos(a) * 36)} ${r1(40 + Math.sin(a) * 36)}"/>`; }
  return svg(80, 80, `<g stroke="${c[1]}" stroke-width="3" stroke-linecap="round">${rays}</g>
    <circle cx="40" cy="40" r="20" fill="${c[0]}" stroke="${c[1]}" stroke-width="3" stroke-dasharray="7 3"/>`);
}
// 春天：杏花枝
function goghBlossom() {
  const R = rng(5);
  let f = '';
  [[30, 30], [62, 18], [96, 34], [128, 22], [80, 52], [150, 44]].forEach(([x, y]) => {
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + R(); f += `<circle cx="${r1(x + Math.cos(a) * 5)}" cy="${r1(y + Math.sin(a) * 5)}" r="4.2" fill="#fbf7ee" stroke="#e8b9c4" stroke-width="0.8"/>`; }
    f += `<circle cx="${x}" cy="${y}" r="2.2" fill="#d9667a"/>`;
  });
  return svg(170, 70, `<path d="M0 40C30 34 50 24 70 26S110 40 130 30 160 36 170 40" fill="none" stroke="#3b2f2a" stroke-width="4" stroke-linecap="round"/>
    <path d="M70 26C74 16 80 12 90 8M110 34C116 42 124 46 134 48" fill="none" stroke="#3b2f2a" stroke-width="2.5" stroke-linecap="round"/>${f}`);
}
// 地面：一筆一筆的短筆觸
function goghGround(season) {
  const { ground, strokes: cols } = GOGH[season];
  const R = rng(17), W = 320, H = 50;
  const list = [];
  for (let i = 0; i < 70; i++) {
    const c = cols[i % 3 === 2 && R() < 0.5 ? 2 : (R() < 0.5 ? 0 : 1)];
    list.push([R() * W, 14 + R() * 34, 5 + R() * 7, -50 + R() * 30, c]);
  }
  return svg(W, H, `<path d="M0 14C60 6 120 6 180 12S280 20 320 14V50H0Z" fill="${ground}"/><g stroke-width="2.6" stroke-linecap="round" fill="none">${strokes(list)}</g>`, ' preserveAspectRatio="none"');
}
function goghCypress(season) {
  const c = GOGH[season].cypress;
  return svg(40, 120, `<path d="M20 2C14 20 10 34 12 50C8 66 6 84 10 100C12 110 14 116 20 118C26 116 28 110 30 100C34 84 32 66 28 50C30 34 26 20 20 2Z" fill="${c}"/>
    <g fill="none" stroke="#4f7d5a" stroke-width="1.6" stroke-linecap="round" opacity="0.8"><path d="M18 20q4 6 0 12M22 40q-5 8 0 16M16 60q6 8 0 16M24 78q-6 8 0 16M18 96q5 6 2 14"/></g>`);
}
// 畫布紋理：很淡的斜向筆觸
function canvas() {
  const R = rng(23);
  const list = [];
  for (let i = 0; i < 70; i++) list.push([R() * 160, R() * 160, 6 + R() * 8, -35 + R() * 20, R() < 0.5 ? '#d8c08a' : '#c9d3e8']);
  return svg(160, 160, `<g stroke-width="2.4" stroke-linecap="round" fill="none" opacity="0.32">${strokes(list)}</g>`);
}
// 標題底下的一筆黃色筆刷
function brush() {
  return svg(120, 12, `<path d="M3 8C30 4 70 3 117 6" fill="none" stroke="#f2c230" stroke-width="6" stroke-linecap="round" opacity="0.85"/><path d="M10 9C40 7 80 7 110 8" fill="none" stroke="#e8a31e" stroke-width="1.6" stroke-linecap="round" opacity="0.6"/>`, ' preserveAspectRatio="none"');
}

/* ======================= 寫進 CSS ======================= */
function writeArt(file, lines) {
  const f = path.join(ROOT, file);
  const s = fs.readFileSync(f, 'utf8');
  const a = s.indexOf('/* art:start'), b = s.indexOf('/* art:end */');
  if (a < 0 || b < 0) throw new Error(file + ' 沒有 art:start / art:end 區塊');
  const head = s.slice(a, s.indexOf('\n', a) + 1);
  fs.writeFileSync(f, s.slice(0, a) + head + lines.join('\n') + '\n' + s.slice(b));
  console.log('寫入', file);
}
writeArt('ehon.css', SEASONS.map((s) => `${s === 'winter' ? '' : `html[data-scene="${s}"] `}body.theme-ehon .scene-hills { background-image: ${enc(ehonHills(s))}; }`));
writeArt('sketch.css', [
  'body.theme-sketch {',
  `  --sk-paper: ${enc(sketchPaper())};`,
  '}',
  ...SEASONS.map((s) => {
    const sel = (x) => `${s === 'winter' ? '' : `html[data-scene="${s}"] `}body.theme-sketch ${x}`;
    return `${sel('.scene-bg')} { --sk-sky: ${enc(sketchSky(s))}; }\n${sel('.scene-hills')} { background-image: ${enc(sketchHills(s))}; }`;
  }),
]);
writeArt('hand.css', [
  'body.theme-hand {',
  `  --hd-paper: ${enc(paper())};`,
  `  --hd-cloud: ${enc(CLOUD_BIG)};`,
  `  --hd-cloud-s: ${enc(CLOUD_SMALL)};`,
  '}',
  ...SEASONS.map((s) => `${s === 'winter' ? '' : `html[data-scene="${s}"] `}body.theme-hand .scene-hills { background-image: ${enc(handHills(s))}; }`),
]);
writeArt('gogh.css', [
  'body.theme-gogh {',
  `  --gg-canvas: ${enc(canvas())};`,
  `  --gg-brush: ${enc(brush())};`,
  `  --gg-stars: ${enc(goghStars())};`,
  `  --gg-moon: ${enc(goghMoon())};`,
  `  --gg-blossom: ${enc(goghBlossom())};`,
  '}',
  ...SEASONS.map((s) => {
    const sel = (x) => `${s === 'winter' ? '' : `html[data-scene="${s}"] `}body.theme-gogh ${x}`;
    return [
      `${sel('.scene-bg')} { --gg-swirl: ${enc(goghSky(s))};${s === 'summer' || s === 'autumn' ? ` --gg-orb: ${enc(goghSun(s))};` : ''} }`,
      `${sel('.scene-hills')} { background-image: ${enc(goghCypress(s))}, ${enc(goghGround(s))}; }`,
    ].join('\n');
  }),
]);
