/* 可愛插圖圖示（自己畫的 SVG，32×32）：分頁列、頁首、各卡片標題共用 */
(() => {
  const D = '#3a4a5c';      // 眼睛、線條
  const BL = '#ff8fa3';     // 腮紅
  // 亮晶晶的眼睛：深色圓點 + 右上角白色反光
  const eyes = (x1, x2, y, r = 1.35) => `<circle cx="${x1}" cy="${y}" r="${r}" fill="${D}"/><circle cx="${x2}" cy="${y}" r="${r}" fill="${D}"/>` +
    (r >= 0.9 ? `<circle cx="${x1 + r * .35}" cy="${y - r * .4}" r="${r * .36}" fill="#fff"/><circle cx="${x2 + r * .35}" cy="${y - r * .4}" r="${r * .36}" fill="#fff"/>` : '');
  const smile = (x, y, w = 2.6) => `<path d="M${x - w * .4} ${y}q${w * .4} ${w * .4} ${w * .8} 0" fill="none" stroke="${D}" stroke-width="1.05" stroke-linecap="round"/>`;
  // 橢圓腮紅
  const blush = (x1, x2, y, r = 1.7, c = BL) => `<ellipse cx="${x1}" cy="${y}" rx="${r * 1.05}" ry="${r * .62}" fill="${c}" opacity=".72"/><ellipse cx="${x2}" cy="${y}" rx="${r * 1.05}" ry="${r * .62}" fill="${c}" opacity=".72"/>`;
  const face = (x1, x2, y, b) => eyes(x1, x2, y) + smile((x1 + x2) / 2, y + 2.3) + (b ? blush(b[0], b[1], y + 2.2) : '');
  const kawaii = (x1, x2, y, r = 1.3, bc = BL) => `<circle cx="${x1}" cy="${y}" r="${r}" fill="${D}"/><circle cx="${x2}" cy="${y}" r="${r}" fill="${D}"/>` +
    `<circle cx="${x1 + r * .35}" cy="${y - r * .4}" r="${r * .36}" fill="#fff"/><circle cx="${x2 + r * .35}" cy="${y - r * .4}" r="${r * .36}" fill="#fff"/>` +
    `<ellipse cx="${x1 - 2.1}" cy="${y + 1.9}" rx="1.4" ry=".85" fill="${bc}" opacity=".75"/><ellipse cx="${x2 + 2.1}" cy="${y + 1.9}" rx="1.4" ry=".85" fill="${bc}" opacity=".75"/>` +
    `<path d="M${(x1 + x2) / 2 - 1} ${y + 2}q1 .9 2 0" stroke="${D}" stroke-width=".95" stroke-linecap="round" fill="none"/>`;
  const svg = (body) => `<svg viewBox="0 0 32 32" aria-hidden="true">${body}</svg>`;

  window.ICONS = {
    // 撲滿（記帳）
    piggy: svg(`<rect x="8.5" y="23" width="3.6" height="5" rx="1.6" fill="#ff8fa3"/><rect x="18" y="23" width="3.6" height="5" rx="1.6" fill="#ff8fa3"/>
      <path d="M3.5 17q-2.5-1.5-.5-3.2" fill="none" stroke="#ff8fa3" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M8.5 11.5 9.6 5.2l4.8 4.6z" fill="#ff8fa3"/><ellipse cx="15" cy="17.5" rx="11" ry="8.6" fill="#ffc2cf"/>
      <rect x="11.5" y="9.6" width="6.5" height="1.8" rx=".9" fill="${D}"/><ellipse cx="26.2" cy="18" rx="3" ry="3.4" fill="#ff8fa3"/>
      <circle cx="25.5" cy="17" r=".7" fill="${D}"/><circle cx="25.5" cy="19.2" r=".7" fill="${D}"/>
      <circle cx="20.5" cy="15" r="1.5" fill="${D}"/><circle cx="21" cy="14.4" r=".55" fill="#fff"/><ellipse cx="19.2" cy="19.6" rx="1.9" ry="1.1" fill="#ff7f8e" opacity=".6"/>`),
    // 行事曆（行程）
    cal: svg(`<rect x="4" y="6" width="24" height="22" rx="5" fill="#fff" stroke="#7cb8f0" stroke-width="2"/>
      <path d="M4 11a5 5 0 0 1 5-5h14a5 5 0 0 1 5 5v2H4z" fill="#7cb8f0"/>
      <rect x="9" y="3" width="3" height="6" rx="1.5" fill="${D}"/><rect x="20" y="3" width="3" height="6" rx="1.5" fill="${D}"/>
      ${kawaii(12.5, 19.5, 18.8, 1.5)}`),
    // 飯糰（美食景點）
    onigiri: svg(`<path d="M16 4c3 0 13 15.5 13 20 0 3-3 4.5-13 4.5S3 27 3 24C3 19.5 13 4 16 4z" fill="#fff" stroke="#cfdbe6" stroke-width="1.3"/>
      <rect x="10.5" y="20.5" width="11" height="8" rx="1.5" fill="${D}"/>${kawaii(12.8, 19.2, 14.2, 1.5)}`),
    // 行李箱（行李）
    suitcase: svg(`<path d="M12 8V5.5A1.5 1.5 0 0 1 13.5 4h5A1.5 1.5 0 0 1 20 5.5V8" fill="none" stroke="${D}" stroke-width="2"/>
      <circle cx="9" cy="28.3" r="1.6" fill="${D}"/><circle cx="23" cy="28.3" r="1.6" fill="${D}"/>
      <rect x="4" y="8" width="24" height="19" rx="5" fill="#ffd27a"/><rect x="8.6" y="8" width="2.2" height="19" fill="#f5ab45"/><rect x="21.2" y="8" width="2.2" height="19" fill="#f5ab45"/>
      ${kawaii(13.4, 18.6, 15.6, 1.5, '#ff8f6b')}`),
    // 筆記本（備註）
    memo: svg(`<rect x="5" y="4" width="19" height="24" rx="4" fill="#b8e6c9"/><path d="M9 10h11M9 14h7" stroke="#6fbf8e" stroke-width="2" stroke-linecap="round"/>
      ${kawaii(11.6, 17.4, 19.4, 1.45)}
      <g transform="rotate(30 26 17)"><rect x="24.3" y="7" width="3.6" height="14" rx="1" fill="#ff9f43"/><rect x="24.3" y="7" width="3.6" height="2.6" rx="1" fill="#ff8fa3"/><path d="M24.3 21h3.6l-1.8 3.6z" fill="${D}"/></g>`),
    // 日圓硬幣
    coin: svg(`<circle cx="16" cy="16" r="12" fill="#ffd76a" stroke="#f0b93a" stroke-width="2"/>
      <path d="M11.5 9.5 16 15l4.5-5.5M16 15v8M12.5 16.5h7M12.5 19.5h7" fill="none" stroke="#c98a12" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M8.5 12a8 8 0 0 1 3.5-4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".8"/>`),
    // 地圖
    map: svg(`<path d="M3 9l8.5-3 9 3 8.5-3v18l-8.5 3-9-3L3 27z" fill="#cdeaff" stroke="#8cc4ee" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M11.5 6v18M20.5 9v18" stroke="#8cc4ee" stroke-width="1.5"/>
      <path d="M6.5 22q4-7 9-3t7-3" fill="none" stroke="${D}" stroke-width="1.4" stroke-dasharray="2 2" stroke-linecap="round"/>
      <path d="M22 4a4.5 4.5 0 0 1 4.5 4.5c0 3.4-4.5 8-4.5 8s-4.5-4.6-4.5-8A4.5 4.5 0 0 1 22 4z" fill="#ff7f8e"/><circle cx="22" cy="8.5" r="1.7" fill="#fff"/>`),
    // 飛機
    plane: svg(`<path d="M14 14.5 10 5h3.6l7.4 9.5zM14 17.5 10 27h3.6l7.4-9.5z" fill="#7cb8f0"/>
      <path d="M6.5 14 4 8.5h3l4 5.5z" fill="#7cb8f0"/>
      <path d="M4 16c0-2.5 5-5 13-5h6c3.5 0 6 2.3 6 5s-2.5 5-6 5h-6C9 21 4 18.5 4 16z" fill="#fff" stroke="#7cb8f0" stroke-width="1.6"/>
      ${eyes(21.5, 25, 15, 1.1)}${smile(23.3, 17.3, 2.2)}<circle cx="20" cy="17.4" r="1.2" fill="${BL}" opacity=".6"/>`),
    // 房子（住宿）
    house: svg(`<rect x="20" y="5" width="3.4" height="7" rx="1" fill="#c58b62"/>
      <rect x="7" y="13" width="18" height="15" rx="3" fill="#fff3e0"/>
      <path d="M3.5 15.5 16 5l12.5 10.5" fill="#ff8f8f" stroke="#ff8f8f" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      <path d="M5 14.5 16 5.3l11 9.2" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".9"/>
      <rect x="13.5" y="21.5" width="5" height="6.5" rx="2.5" fill="#f5ab45"/>
      ${eyes(12, 20, 17.2, 1.2)}${smile(16, 19)}${blush(10, 22, 19.2, 1.4)}`),
    // 電車（交通）
    train: svg(`<path d="M10.5 25.5 7.5 29.5M21.5 25.5l3 4" stroke="${D}" stroke-width="2" stroke-linecap="round"/>
      <rect x="6.5" y="4" width="19" height="22" rx="6.5" fill="#7cb8f0"/>
      <rect x="9.5" y="8" width="13" height="8" rx="2.5" fill="#eaf6ff"/>
      ${eyes(13.5, 18.5, 11.5, 1.2)}${smile(16, 13.3, 2.4)}
      <circle cx="11.5" cy="20.5" r="2" fill="#ffd27a"/><circle cx="20.5" cy="20.5" r="2" fill="#ffd27a"/>`),
    // 地標
    pin: svg(`<ellipse cx="16" cy="29" rx="5" ry="1.4" fill="${D}" opacity=".18"/>
      <path d="M16 3a9.5 9.5 0 0 1 9.5 9.5C25.5 20 16 28 16 28S6.5 20 6.5 12.5A9.5 9.5 0 0 1 16 3z" fill="#ff8f8f"/>
      ${eyes(12.8, 19.2, 11.5)}${smile(16, 13.8)}${blush(10.6, 21.4, 13.8, 1.6, '#ffd0d6')}`),
    // 對話框（日常用語）
    chat: svg(`<path d="M7 5h18a5 5 0 0 1 5 5v9a5 5 0 0 1-5 5H15l-6 5v-5H7a5 5 0 0 1-5-5v-9a5 5 0 0 1 5-5z" fill="#dccbf7"/>
      ${face(12, 20, 13.5, [9.3, 22.7])}`),
    // 山（景點）
    mountain: svg(`<circle cx="25" cy="7.5" r="3.2" fill="#ffd76a"/>
      <path d="M2 27 12.5 9.5 18 18l3.5-5L30 27z" fill="#8fd3c7" stroke-linejoin="round"/>
      <path d="M12.5 9.5 9 15.3l2.2-1 1.3 1.4 1.4-1.4 2.2 1z" fill="#fff"/>
      ${eyes(10.5, 15, 20.5, 1.1)}${smile(12.75, 22.4, 2.2)}`),
    // 太陽、日出、日落、雪花
    sun: svg(`<g stroke="#ffb84d" stroke-width="2.2" stroke-linecap="round">
      <path d="M16 2.5v3M16 26.5v3M2.5 16h3M26.5 16h3M6.5 6.5l2.1 2.1M23.4 23.4l2.1 2.1M6.5 25.5l2.1-2.1M23.4 8.6l2.1-2.1"/></g>
      <circle cx="16" cy="16" r="8" fill="#ffd76a"/>${face(13.4, 18.6, 15, [11.5, 20.5])}`),
    sunrise: svg(`<g stroke="#ffb35c" stroke-width="2.2" stroke-linecap="round"><path d="M16 3.5v3M7 8l2 2M25 8l-2 2"/></g>
      <path d="M6 23a10 10 0 0 1 20 0z" fill="#ffc46b"/>
      <path d="M3 23h26" stroke="#f0904b" stroke-width="2.2" stroke-linecap="round"/><path d="M8 27h16" stroke="#f7b98a" stroke-width="2" stroke-linecap="round"/>
      ${eyes(13, 19, 17.5, 1.2)}${smile(16, 19.6, 2.4)}`),
    sunset: svg(`<path d="M24.5 4.5l.8 1.8 1.9.3-1.4 1.3.4 1.9-1.7-1-1.7 1 .4-1.9-1.4-1.3 1.9-.3z" fill="#ffd76a"/>
      <path d="M6 23a10 10 0 0 1 20 0z" fill="#ff9c8a"/>
      <path d="M3 23h26" stroke="#a487d8" stroke-width="2.2" stroke-linecap="round"/><path d="M8 27h16" stroke="#cdb8ef" stroke-width="2" stroke-linecap="round"/>
      <path d="M11.8 17.5q1.2 1.2 2.4 0M17.8 17.5q1.2 1.2 2.4 0" fill="none" stroke="${D}" stroke-width="1.3" stroke-linecap="round"/>
      ${smile(16, 20.2, 2)}`),
    snow: svg(`<g fill="none" stroke="#7cb8f0" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M16 3v26M4.7 9.5l22.6 13M4.7 22.5l22.6-13"/>
      <path d="M13 5.5l3 2.5 3-2.5M13 26.5l3-2.5 3 2.5M5.5 13l3.6-.8-1-3.6M26.5 19l-3.6.8 1 3.6M5.5 19l3.6.8-1 3.6M26.5 13l-3.6-.8 1-3.6"/></g>
      <circle cx="16" cy="16" r="5.5" fill="#fff" stroke="#7cb8f0" stroke-width="1.6"/>${eyes(14.2, 17.8, 15.6, 0.9)}`),
    // 季節吉祥物（頁首右下角）：春櫻花、夏刨冰、秋楓葉；冬天是下面的雪人
    sakura: svg(`<g fill="#ffd0de" stroke="#ff9fbb" stroke-width=".9" stroke-linejoin="round">
      ${[0, 72, 144, 216, 288].map((a) => `<path transform="rotate(${a} 16 16.5)" d="M16 16.5C11.2 13.6 10.2 7.4 13 3.6q1.6.4 3 2.2 1.4-1.8 3-2.2c2.8 3.8 1.8 10-3 12.9z"/>`).join('')}</g>
      <g fill="#ffe8ef">${[0, 72, 144, 216, 288].map((a) => `<ellipse transform="rotate(${a} 16 16.5)" cx="16" cy="9.4" rx="1.5" ry="2.6"/>`).join('')}</g>
      <circle cx="16" cy="16.5" r="5.6" fill="#fff6f9" stroke="#ffb3c8" stroke-width=".8"/>
      ${kawaii(13.9, 18.1, 16, 1.1, '#ff8fab')}
      <path d="M26.5 6.5l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5z" fill="#fff3b0"/><circle cx="5.5" cy="25.5" r=".9" fill="#fff3b0"/>`),
    kakigori: svg(`<path d="M22.5 13.5l4.6-9.2" stroke="#ffd36b" stroke-width="1.8" stroke-linecap="round"/><ellipse cx="27.4" cy="3.8" rx="1.6" ry="1.1" transform="rotate(-62 27.4 3.8)" fill="#ffd36b"/>
      <path d="M5.4 18.6Q5.6 7.2 16 7.2t10.6 11.4z" fill="#fff" stroke="#d8e6f2" stroke-width=".9"/>
      <path d="M7.4 14.6Q9.4 8.4 16 8.4t8.6 6.2c-1.4 1.1-2.4.3-3.2 1.4-.6 1.8-2.4 1.8-2.6 0-.8-1-2-.2-2.8.6-.7 2.1-2.5 2-2.6-.2-.8-.9-2-.2-3 .3-1 .4-2.6-.1-3-1.7z" fill="#ff8fab"/>
      <path d="M10.6 10.6q1.4-1.2 3-1.6" stroke="#ffd0dc" stroke-width="1.1" stroke-linecap="round" fill="none"/>
      <path d="M16 7.4q.4-2.8 2.6-4.2" stroke="#4caf7a" stroke-width="1" stroke-linecap="round" fill="none"/><circle cx="16" cy="6.6" r="2.1" fill="#ff4d6d"/><circle cx="15.3" cy="6" r=".6" fill="#fff" opacity=".8"/>
      <path d="M4.8 18.4h22.4l-2.9 10.4a2 2 0 0 1-1.9 1.5H9.6a2 2 0 0 1-1.9-1.5z" fill="#a9dcff" stroke="#86c6f2" stroke-width=".8"/>
      <path d="M6.2 21.6q2.45-1.2 4.9 0t4.9 0 4.9 0 4.9 0" stroke="#e6f5ff" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      ${kawaii(13, 19, 24.6, 1.15, '#ff8fab')}`),
    momiji: svg(`<path d="M16 25.5q.4 3.2 2.6 4.6" stroke="#a8471d" stroke-width="1.8" stroke-linecap="round" fill="none"/>
      <path d="M16 2.5l2.6 6.2 3.6-2.4-.6 5.3 5.6-1.6-2.4 4.8 4.2 1.6-4.6 2.8 1.6 3.4-5.6-.8L18.6 26 16 23.5 13.4 26l-1.8-4.7-5.6.8 1.6-3.4-4.6-2.8 4.2-1.6-2.4-4.8 5.6 1.6-.6-5.3 3.6 2.4z" fill="#ff7a45" stroke="#e8562a" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M16 2.5l2.6 6.2 3.6-2.4-.6 5.3 5.6-1.6-2.4 4.8 4.2 1.6-4.6 2.8 1.6 3.4-5.6-.8L18.6 26 16 23.5 13.4 26l-1.8-4.7-5.6.8 1.6-3.4-4.6-2.8 4.2-1.6-2.4-4.8 5.6 1.6-.6-5.3 3.6 2.4z" fill="#ff8a4c"/>
      <path d="M16 19.5V6.5M16 17l-7.5-5.6M16 17l7.5-5.6M16 19l-8.6 1.2M16 19l8.6 1.2" stroke="#ffb27a" stroke-width=".8" stroke-linecap="round" opacity=".8"/>
      <ellipse cx="16" cy="16.2" rx="6.8" ry="5.4" fill="#ff8a4c"/>
      ${kawaii(13, 19, 15.4, 1.45, '#ffd0a8')}`),
    // 雪人（和網站圖示 icon.svg 同一隻：大頭、毛球毛帽、薄荷圍巾、小行李箱；座標沿用 icon.svg 的 512 格再縮小）
    snowman: svg(`<g transform="translate(16 0) scale(.066) translate(-236 -36)">
      <ellipse cx="256" cy="446" rx="124" ry="72" fill="#fff" stroke="#cfdeec" stroke-width="10"/>
      <circle cx="256" cy="452" r="10" fill="#ff8fa3"/><circle cx="256" cy="486" r="10" fill="#ff8fa3"/>
      <circle cx="256" cy="268" r="130" fill="#fff" stroke="#cfdeec" stroke-width="10"/>
      <ellipse cx="256" cy="350" rx="104" ry="40" fill="#e6f0fb" opacity=".7"/>
      <path d="M138 236C138 92 374 92 374 236z" fill="#ff8fa3"/>
      <path d="M198 150q-5 35-4 70M256 124v96M314 150q5 35 4 70" stroke="#ff7590" stroke-width="12" fill="none" stroke-linecap="round" opacity=".55"/>
      <rect x="126" y="212" width="260" height="48" rx="24" fill="#ffd3dc"/>
      <circle cx="256" cy="96" r="36" fill="#fff" stroke="#ffc2cb" stroke-width="8"/>
      <ellipse cx="208" cy="302" rx="22" ry="26" fill="#22344a"/><ellipse cx="304" cy="302" rx="22" ry="26" fill="#22344a"/>
      <circle cx="216" cy="292" r="9" fill="#fff"/><circle cx="312" cy="292" r="9" fill="#fff"/>
      <ellipse cx="172" cy="342" rx="25" ry="15" fill="#ffb3c3" opacity=".85"/><ellipse cx="340" cy="342" rx="25" ry="15" fill="#ffb3c3" opacity=".85"/>
      <path d="M248 326q8-6 16 0l-8 9z" fill="#ffa24c" stroke="#ffa24c" stroke-width="8" stroke-linejoin="round"/>
      <path d="M234 350q11 12 22 0q11 12 22 0" fill="none" stroke="#22344a" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="150" y="384" width="212" height="42" rx="21" fill="#7fd6c8"/>
      <rect x="300" y="396" width="42" height="86" rx="16" fill="#7fd6c8" transform="rotate(-10 321 396)"/>
      <g transform="rotate(-8 128 438)">
        <path d="M106 392v-14q0-12 12-12h20q12 0 12 12v14" fill="none" stroke="#8a5a2b" stroke-width="11" stroke-linecap="round"/>
        <rect x="76" y="390" width="104" height="84" rx="18" fill="#ffd36e"/>
        <rect x="76" y="420" width="104" height="14" fill="#f2a93b"/>
        <path d="M128 446c-6-8-20-4-16 6c3 7 16 14 16 14s13-7 16-14c4-10-10-14-16-6z" fill="#ff7f8e"/>
      </g></g>`),
  };

  // 雲：先畫粗邊再蓋上填色，接縫才不會有線
  const CLOUD = '<circle cx="11" cy="17" r="6"/><circle cx="18" cy="13" r="7.5"/><circle cx="24" cy="18" r="5"/><rect x="6" y="17" width="23" height="7" rx="3.5"/>';
  const cloud = (fill = '#fff', dy = 0, faceOn = true, dx = 0) =>
    `<g transform="translate(${dx} ${dy})"><g fill="#b9cadb" stroke="#b9cadb" stroke-width="2.6">${CLOUD}</g><g fill="${fill}">${CLOUD}</g>` +
    (faceOn ? eyes(14.5, 20.5, 18, 1.2) + smile(17.5, 20, 2.4) + blush(12, 23, 20.2, 1.4) : '') + '</g>';
  const drop = (x, y) => `<path d="M${x} ${y}c-1.4 2-1.9 3-1.9 3.8a1.9 1.9 0 0 0 3.8 0c0-.8-.5-1.8-1.9-3.8z" fill="#5fa8ea"/>`;
  const flake = (x, y) => `<path d="M${x} ${y - 2.4}v4.8M${x - 2.1} ${y - 1.2}l4.2 2.4M${x - 2.1} ${y + 1.2}l4.2-2.4" stroke="#7cb8f0" stroke-width="1.5" stroke-linecap="round"/>`;
  const miniSun = '<g stroke="#ffb84d" stroke-width="2" stroke-linecap="round"><path d="M25 1.5v2M30.5 7.5h-2M20.6 3.1l1.3 1.3M29.4 3.1l-1.3 1.3M29.4 11.9l-1.3-1.3"/></g><circle cx="25" cy="7.5" r="4.6" fill="#ffd76a"/>';
  Object.assign(window.ICONS, {
    'w-sun': window.ICONS.sun,
    'w-partly': svg(miniSun + cloud('#fff', 3, true, -2)),
    'w-cloudy': svg(cloud('#eef3f8', 1)),
    'w-fog': svg(cloud('#eef3f8', -3) + '<path d="M6 26h20M10 29.5h15" stroke="#b9cadb" stroke-width="2.2" stroke-linecap="round"/>'),
    'w-drizzle': svg(miniSun + cloud('#fff', -1, true, -2) + drop(12, 25) + drop(19, 26)),
    'w-rain': svg(cloud('#e2ecf6', -3) + drop(10.5, 23.5) + drop(17, 25) + drop(23.5, 23.5)),
    'w-snow': svg(cloud('#fff', -3) + flake(11, 26) + flake(17.5, 28.5) + flake(24, 26)),
    'w-thunder': svg(cloud('#d7e0ea', -3) + '<path d="M17.5 20.5l-4 6h3.5l-2 5 6-7.5h-3.5l2.5-3.5z" fill="#ffd27a" stroke="#f0a93a" stroke-width=".8" stroke-linejoin="round"/>' + drop(9.5, 24) + drop(25, 24)),
  });
})();
