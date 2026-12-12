/* 分享圖：把一天的行程或整趟總覽畫成圖片（IG 限時動態 9:16、貼文 4:5），可以直接分享或下載
 * 畫風跟著目前的主題（經典 / 繪本風 / 像素風）；用 app.js 的 parsePlan、weatherFor 這些函式（一般 script，共用全域）
 * JoTrip 和北海道網站共用同一份檔案
 */
(function () {
  const W = 1080;
  const SIZES = { story: [1920, '限時動態 9:16'], post: [1350, '貼文 4:5'] };
  const FMT_KEY = (typeof NS !== 'undefined' ? NS : 'trip-') + 'share-fmt';
  const SANS = '-apple-system, "Segoe UI", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  const SCENE_MASCOT = { winter: 'snowman', spring: 'sakura', summer: 'kakigori', autumn: 'momiji' };

  /** 目前主題的配色（頁首依季節換色，同 scene.css / ehon.css / pixel.css / hand.css / gogh.css）
   *  素描風、手繪風、梵谷風用經典的畫法（漸層頁首、圓角卡片），換顏色、字型、卡片框線（stroke）和山丘顏色（hill） */
  function palette() {
    const scene = document.documentElement.dataset.scene || 'winter';
    const b = document.body.classList;
    if (b.contains('theme-pixel')) {
      const bands = { winter: ['#000033', '#001144', '#002266', '#003388'], spring: ['#220033', '#441155', '#662266', '#994488'],
        summer: ['#002255', '#003388', '#0055aa', '#0077cc'], autumn: ['#220a00', '#441800', '#662a08', '#994411'] }[scene];
      const ground = { winter: '#55ffff', spring: '#ffaaaa', summer: '#ffff55', autumn: '#ffaa00' }[scene];
      return { kind: 'pixel', bg: '#000033', card: '#001a4d', text: '#e8f4ff', muted: '#8fb3d9', accent: '#55ffff', warm: '#ffff55',
        line: '#0055aa', headText: '#ffffff', bands, ground, font: `"Cubic 11", ${SANS}`, bold: '400', r: 0 };
    }
    if (b.contains('theme-sketch')) {
      return { kind: 'classic', bg: '#f6f4ee', card: '#fbfaf6', text: '#2b2b30', muted: '#77767c', accent: '#3a64a8', warm: '#c0463f',
        line: '#dcd9d0', headText: '#34343a', grad: ['#f1efe8', '#ebe8df', '#e2dfd5'], hill: 'rgba(52,52,58,0.10)', stroke: '#34343a', strokeW: 4,
        font: `"LXGW Marker Gothic", ${SANS}`, bold: '700', r: 30 };
    }
    if (b.contains('theme-hand')) {
      const grad = { winter: ['#7fb0d6', '#b5d3e8', '#e9f1f7'], spring: ['#6db7e4', '#a8d6ef', '#f3dbe4'],
        summer: ['#1f7fc8', '#4fa8e0', '#b5e0f5'], autumn: ['#5d9fcf', '#a9cde3', '#f6dcae'] }[scene];
      const hill = { winter: '#f2f7fb', spring: '#9fd07f', summer: '#5aa64a', autumn: '#d99a4e' }[scene];
      return { kind: 'classic', bg: '#fbf6ea', card: '#fffdf8', text: '#3f3a33', muted: '#8a7f70', accent: '#3d84b8', warm: '#d0583f',
        line: '#e8dcc4', headText: '#ffffff', grad, hill, stroke: 'rgba(74,64,54,0.45)', strokeW: 3, font: `"Chiron GoRound TC", ${SANS}`, bold: '700', r: 44 };
    }
    if (b.contains('theme-gogh')) {
      const grad = { winter: ['#0f2257', '#1b3a86', '#2b59c3'], spring: ['#3f9aa8', '#6fb7c4', '#a7d8dc'],
        summer: ['#1f4fb8', '#2f63c9', '#6f9be6'], autumn: ['#b5541e', '#d9822b', '#f0b44c'] }[scene];
      const hill = { winter: '#1d3550', spring: '#6f9f4a', summer: '#d9a22a', autumn: '#b8551f' }[scene];
      return { kind: 'classic', bg: '#f4ead2', card: '#fffaf0', text: '#1d2340', muted: '#6b6a7a', accent: '#2b59c3', warm: '#c8553d',
        line: '#e3d3ad', headText: '#ffffff', grad, hill, stroke: '#1f3c88', strokeW: 6, font: `"WDXL Lubrifont TC", ${SANS}`, bold: '400', r: 16 };
    }
    if (b.contains('theme-ehon')) {
      const sky = { winter: '#a8d3e6', spring: '#f7c9bf', summer: '#9fd3e3', autumn: '#f6d27a' }[scene];
      return { kind: 'ehon', bg: '#fffcf6', card: '#ffffff', text: '#3e3a39', muted: '#857a72', accent: '#3b7ea3', warm: '#d9705c',
        line: '#e6dccb', ink: '#3e3a39', headText: '#3e3a39', sky, font: `"Huninn", ${SANS}`, bold: '400', r: 44 };
    }
    const grad = { winter: ['#0f2740', '#16324f', '#24527a'], spring: ['#5e2a55', '#a8456f', '#e78aa4'],
      summer: ['#0a466f', '#127aad', '#2fb6cf'], autumn: ['#46190b', '#8c3416', '#cf7228'] }[scene];
    return { kind: 'classic', bg: '#eef4fa', card: '#ffffff', text: '#1c2b3a', muted: '#6b7c8f', accent: '#2f80c9', warm: '#e2574c',
      line: '#dce8f3', headText: '#ffffff', grad, font: SANS, bold: '700', r: 36 };
  }

  /** 可愛裝飾的配色：行程編號的彩色圓點（dots / dotText）、紙膠帶（tape）、頁首小星星和航線（spark）、背景波卡點（bgDot） */
  function deco() {
    const b = document.body.classList;
    if (b.contains('theme-pixel')) return { dots: ['#55ffff', '#ffff55', '#55ff55', '#ffaaaa'], dotText: '#000033', tape: '', spark: '', bgDot: 'rgba(85,170,255,0.14)' };
    if (b.contains('theme-ehon')) return { dots: ['#f2a497', '#a8d3e6', '#b9daa5', '#f6d27a'], dotText: '#3e3a39', tape: 'rgba(242,164,151,0.9)', spark: '#f6d27a', bgDot: '#efe3cd' };
    if (b.contains('theme-sketch')) return { dots: ['#34343a', '#6b6b72'], dotText: '#ffffff', tape: 'rgba(52,52,58,0.14)', spark: '#34343a', bgDot: 'rgba(52,52,58,0.08)' };
    if (b.contains('theme-hand')) return { dots: ['#d9664f', '#3d84b8', '#5a9a3f', '#d9a13a'], dotText: '#ffffff', tape: 'rgba(95,176,224,0.6)', spark: '#ffffff', bgDot: 'rgba(95,176,224,0.13)' };
    if (b.contains('theme-gogh')) return { dots: ['#1f3c88', '#c8553d', '#22543d', '#d99a2b'], dotText: '#ffffff', tape: 'rgba(242,194,48,0.85)', spark: '#f2c230', bgDot: 'rgba(31,60,136,0.08)' };
    return { dots: ['#e2574c', '#2f80c9', '#1f9d6b', '#f0a020'], dotText: '#ffffff', tape: 'rgba(255,190,90,0.8)', spark: '#ffffff', bgDot: 'rgba(47,128,201,0.10)' };
  }

  const loadImg = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  function svgImg(svg) {
    if (!svg) return Promise.resolve(null);
    if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    return loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
  }
  /** pixel.css 裡的像素圖（--px-miji 這些 CSS 變數） */
  function cssImg(name) {
    const m = /url\("(.+)"\)/.exec(getComputedStyle(document.body).getPropertyValue(name));
    return m ? loadImg(m[1]) : Promise.resolve(null);
  }

  /* ---------- 畫圖小工具 ---------- */
  function setFont(ctx, P, size, bold) { ctx.font = `${bold ? P.bold : '400'} ${size}px ${P.font}`; }
  function ellipsis(ctx, s, maxW) {
    if (ctx.measureText(s).width <= maxW) return s;
    while (s && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
    return s + '…';
  }
  /** 一個字一個字換行（中文沒有空白）；超過 maxLines 行最後一行加「…」 */
  function wrap(ctx, text, maxW, maxLines) {
    const lines = [];
    let cur = '';
    for (const ch of Array.from(String(text).replace(/\s*\n\s*/g, ' '))) {
      if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch.trim() ? ch : ''; } else cur += ch;
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = ellipsis(ctx, lines[maxLines - 1] + '…', maxW); }
    return lines;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  /** 卡片：經典是白底圓角加淡影子、繪本風是墨線粗框、像素風是缺角的像素框 */
  function card(ctx, P, x, y, w, h) {
    if (P.kind === 'pixel') {
      const t = 9;
      ctx.fillStyle = P.card; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = P.line;
      ctx.fillRect(x, y - t, w, t); ctx.fillRect(x, y + h, w, t); ctx.fillRect(x - t, y, t, h); ctx.fillRect(x + w, y, t, h);
      return;
    }
    ctx.save();
    if (P.kind === 'classic') { ctx.shadowColor = 'rgba(22,50,79,0.10)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 6; }
    roundRect(ctx, x, y, w, h, P.r); ctx.fillStyle = P.card; ctx.fill();
    ctx.restore();
    if (P.kind === 'ehon') { roundRect(ctx, x, y, w, h, P.r); ctx.lineWidth = 6; ctx.strokeStyle = P.ink; ctx.stroke(); }
    if (P.stroke) { roundRect(ctx, x, y, w, h, P.r); ctx.lineWidth = P.strokeW; ctx.strokeStyle = P.stroke; ctx.stroke(); }
  }

  /** 紙膠帶：斜斜貼在卡片上緣，有淡淡的條紋 */
  function tape(ctx, P, cx, cy) {
    if (!P.tape) return;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.05);
    ctx.fillStyle = P.tape; ctx.fillRect(-120, -24, 240, 48);
    ctx.beginPath(); ctx.rect(-120, -24, 240, 48); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 8;
    for (let x = -150; x < 150; x += 26) { ctx.beginPath(); ctx.moveTo(x, 30); ctx.lineTo(x + 40, -30); ctx.stroke(); }
    ctx.restore();
  }
  /** 四角的閃亮小星星 */
  function sparkle(ctx, P, x, y, r) {
    ctx.save(); ctx.translate(x, y); ctx.beginPath();
    ctx.moveTo(0, -r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.quadraticCurveTo(0, 0, 0, r); ctx.quadraticCurveTo(0, 0, -r, 0); ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.fillStyle = P.spark; ctx.globalAlpha = 0.9; ctx.fill(); ctx.globalAlpha = 1;
    if (P.kind === 'ehon' || P.spark === '#34343a') { ctx.lineWidth = 3; ctx.strokeStyle = P.kind === 'ehon' ? P.ink : P.spark; ctx.stroke(); }
    ctx.restore();
  }
  /** 背景的波卡點（像素風是方塊） */
  function polka(ctx, P, H) {
    ctx.fillStyle = P.bgDot;
    for (let y = 24, r = 0; y < H; y += 60, r++) for (let x = r % 2 ? 54 : 24; x < W; x += 60) {
      if (P.kind === 'pixel') ctx.fillRect(x - 4, y - 4, 8, 8); else { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  /** 頁首：天空、地面、吉祥物；先排好文字，頁首高度跟著文字長短；回傳頁首高度 */
  async function header(ctx, P, H, lines) {
    // 文字排版：小標一行、大標最多兩行（整個寬度）、副標一行（右下角留給吉祥物）
    setFont(ctx, P, lines.bigSize, true);
    const big = wrap(ctx, lines.big, W - 128, 2);
    const layout = [];
    let y = 120;
    layout.push([40, false, lines.small, W - 128, y, 0.85]);
    big.forEach((l) => { y += lines.bigSize * 1.16; layout.push([lines.bigSize, true, l, W - 128, y, 1]); });
    y += 72;
    layout.push([44, false, lines.sub, W - 128 - 220, y, 1]);
    const pad = { pixel: 110, ehon: 150, classic: 90 }[P.kind];
    const hh = Math.max(H > 1500 ? 520 : 400, y + pad);
    if (P.kind === 'pixel') {
      const stops = [0, 0.3, 0.55, 0.78, 1];
      P.bands.forEach((c, i) => { const a = (hh * stops[i]) | 0; ctx.fillStyle = c; ctx.fillRect(0, a, W, ((hh * stops[i + 1]) | 0) - a); });
      // 方形星星
      ctx.fillStyle = '#ffffff';
      [[90, 70, 9], [300, 160, 6], [520, 60, 9], [760, 120, 6], [960, 50, 9], [680, 250, 6], [180, 300, 6], [880, 300, 6]].forEach(([x, y, s]) => ctx.fillRect(x, y, s, s));
      ctx.fillStyle = '#ffff55'; ctx.fillRect(420, 230, 6, 6); ctx.fillRect(1000, 200, 6, 6);
      // 地面：彩色實線 + 灰色棋盤格
      const gy = hh - 42;
      ctx.fillStyle = P.ground; ctx.fillRect(0, gy, W, 9);
      for (let y = gy + 9, r = 0; y < hh; y += 12, r++) for (let x = 0, c = r % 2; x < W; x += 12, c ^= 1) { ctx.fillStyle = c ? '#555555' : '#333333'; ctx.fillRect(x, y, 12, 12); }
      const [miji, fish] = await Promise.all([cssImg('--px-miji'), cssImg('--px-fish')]);
      ctx.imageSmoothingEnabled = false;
      if (miji) ctx.drawImage(miji, W - 64 - 154, gy - 154, 154, 154);
      if (fish) ctx.drawImage(fish, W - 64 - 154 - 110, gy - 42, 84, 42);
      ctx.imageSmoothingEnabled = true;
    } else if (P.kind === 'ehon') {
      ctx.fillStyle = P.sky; ctx.fillRect(0, 0, W, hh);
      // 墨線山丘（同 ehon.css 的形狀，放大 4.5 倍）
      ctx.save(); ctx.translate(0, hh - 135); ctx.scale(4.5, 4.5);
      const hill = new Path2D('M0 20C40 4 80 4 120 16S200 36 240 20');
      const fill = new Path2D('M0 20C40 4 80 4 120 16S200 36 240 20V30H0Z');
      ctx.fillStyle = '#b9daa5'; ctx.fill(fill); ctx.lineWidth = 1.3; ctx.strokeStyle = P.ink; ctx.stroke(hill);
      ctx.restore();
      ctx.fillStyle = P.ink; ctx.fillRect(0, hh - 6, W, 6);
    } else {
      const g = ctx.createLinearGradient(0, 0, W, hh);
      P.grad.forEach((c, i) => g.addColorStop(i / (P.grad.length - 1), c));
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, hh);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, hh); ctx.clip(); // 山丘只畫在頁首裡
      ctx.fillStyle = P.hill || 'rgba(255,255,255,0.14)';
      ctx.beginPath(); ctx.ellipse(220, hh + 40, 420, 120, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(860, hh + 50, 380, 110, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (P.spark) {
      // 虛線航線：從副標右邊彎彎地飛到吉祥物上方，尾端一架小飛機
      ctx.save(); ctx.strokeStyle = P.spark; ctx.globalAlpha = 0.75; ctx.lineWidth = 4; ctx.setLineDash([12, 12]); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(W - 330, hh - 70); ctx.quadraticCurveTo(W - 330, hh - 230, W - 150, hh - 232); ctx.stroke();
      ctx.restore();
      ctx.font = `44px ${SANS}`; ctx.fillText('✈️', W - 140, hh - 216);
      [[W - 70, 70, 20], [W - 210, 46, 13], [W - 400, 150, 11], [W - 40, hh - 250, 12]].forEach(([x, y, r]) => sparkle(ctx, P, x, y, r));
    }
    if (P.kind !== 'pixel') {
      const img = await svgImg((window.ICONS || {})[SCENE_MASCOT[document.documentElement.dataset.scene] || 'snowman']);
      if (img) ctx.drawImage(img, W - 64 - 160, hh - (P.kind === 'ehon' ? 200 : 190), 160, 160);
    }
    // 文字：小標、大標、副標（像素風加硬陰影）
    ctx.fillStyle = P.headText; ctx.textBaseline = 'alphabetic';
    if (P.kind === 'pixel') { ctx.shadowColor = '#000'; ctx.shadowOffsetX = 4; ctx.shadowOffsetY = 4; }
    for (const [size, bold, text, maxW, ty, alpha] of layout) {
      setFont(ctx, P, size, bold); ctx.globalAlpha = alpha;
      ctx.fillText(ellipsis(ctx, text, maxW), 64, ty);
    }
    ctx.globalAlpha = 1; ctx.shadowColor = 'transparent'; ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
    return hh;
  }

  /** 底部的 JoTrip 小徽章：App 圖示（跟著季節換）、名字和一句標語 */
  async function footer(ctx, P, H) {
    const icon = await loadImg(document.querySelector('link[rel="icon"]')?.href || 'icon.svg');
    const name = 'JoTrip', tag = 'J 人揪，全團一起 Trip';
    setFont(ctx, P, 50, true); const nw = ctx.measureText(name).width;
    setFont(ctx, P, 30, false); const tw = ctx.measureText(tag).width;
    const ih = 76, bh = 104, bw = 26 + ih + 20 + Math.max(nw, tw) + 40, bx = (W - bw) / 2, by = H - 26 - bh;
    ctx.save();
    if (P.kind === 'pixel') { ctx.fillStyle = P.card; ctx.fillRect(bx, by, bw, bh); ctx.fillStyle = P.line; ctx.fillRect(bx, by - 6, bw, 6); ctx.fillRect(bx, by + bh, bw, 6); ctx.fillRect(bx - 6, by, 6, bh); ctx.fillRect(bx + bw, by, 6, bh); }
    else {
      roundRect(ctx, bx, by, bw, bh, bh / 2); ctx.fillStyle = P.card;
      if (P.kind === 'classic' && !P.stroke) { ctx.shadowColor = 'rgba(22,50,79,0.12)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 4; }
      ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.lineWidth = P.kind === 'ehon' ? 5 : (P.strokeW || 2) * 0.6; ctx.strokeStyle = P.kind === 'ehon' ? P.ink : (P.stroke || P.line); ctx.stroke();
    }
    if (icon) {
      ctx.save(); roundRect(ctx, bx + 26, by + (bh - ih) / 2, ih, ih, P.kind === 'pixel' ? 0 : 20); ctx.clip();
      ctx.drawImage(icon, bx + 26, by + (bh - ih) / 2, ih, ih); ctx.restore();
    }
    const tx = bx + 26 + ih + 20;
    setFont(ctx, P, 50, true); ctx.fillStyle = P.kind === 'pixel' ? P.accent : P.text; ctx.fillText(name, tx, by + 54);
    setFont(ctx, P, 30, false); ctx.fillStyle = P.muted; ctx.fillText(tag, tx, by + 88);
    ctx.restore();
  }
  function sectionTitle(ctx, P, text, x, y) {
    setFont(ctx, P, 44, true); ctx.fillStyle = P.kind === 'pixel' ? P.accent : P.text; ctx.fillText(text, x, y);
  }

  /* ---------- 單日 ---------- */
  async function drawDay(ctx, P, H, d, idx) {
    const date = `${md(d.date)}（${WEEK[d.date.getDay()]}）`;
    const theme = d.theme?.v ? `${themeIcon(d.theme.v)} ${d.theme.v}` : '';
    const hh = await header(ctx, P, H, {
      small: state.data.title || '我的旅行', big: date, bigSize: 112,
      sub: [`Day ${idx + 1}`, theme, d.region?.v].filter(Boolean).join('・'),
    });
    const x = 64, w = W - 128;
    let y = hh + 52;
    // 天氣、住宿一張小卡
    const w8 = weatherFor(d);
    const info = [];
    if (w8) info.push(`${WMO[w8.code] || '🌡️'}  ${Math.round(w8.min)}° / ${Math.round(w8.max)}°  ${w8.place}`);
    const stay = d.stay ? (d.stay.hotel?.v || d.stay.name.v) : '';
    if (stay) info.push(`🏠  ${stay}`);
    const ih = info.length ? 44 + info.length * 62 : 0;
    const infoY = y;
    if (ih) y += ih + 44;
    // 今日計畫：先排好放得下幾項，卡片高度跟著內容
    const bottom = H - 156; // 底下留給 JoTrip 徽章
    const tx = x + 130, tw = w - 170, lh = 52;
    const items = d.items.map((it) => ({ t: stripDone(it.v), done: isDone(it.v) }));
    setFont(ctx, P, 42, false);
    items.forEach((it) => { it.lines = wrap(ctx, it.t, tw, 2); it.need = it.lines.length * lh + 24; });
    let shown = 0, end = y + 146;
    while (shown < items.length) {
      const left = items.length - shown;
      if (end + items[shown].need > bottom - 30 - (left > 1 ? lh : 0)) break;
      end += items[shown++].need;
    }
    const more = items.length - shown;
    if (more || !items.length) end += lh + 10;
    // 內容不多時，整塊往下移一點（空白的三分之一），不要全擠在上面
    const off = Math.max(0, (bottom - (end + 24)) / 3);
    if (ih) {
      card(ctx, P, x, infoY + off, w, ih);
      setFont(ctx, P, 40, false); ctx.fillStyle = P.text;
      info.forEach((t, i) => ctx.fillText(ellipsis(ctx, t, w - 80), x + 40, infoY + off + 72 + i * 62));
    }
    y += off; end += off;
    card(ctx, P, x, y, w, Math.min(bottom, end + 24) - y);
    tape(ctx, P, x + w - 170, y);
    sectionTitle(ctx, P, '📍 今日計畫', x + 40, y + 78);
    let ly = y + 146;
    if (!items.length) { setFont(ctx, P, 40, false); ctx.fillStyle = P.muted; ctx.fillText('這天還沒有排行程', x + 40, ly + 10); }
    for (let i = 0; i < shown; i++) {
      const { lines, need } = items[i];
      // 編號
      const cy = ly - 14;
      ctx.fillStyle = items[i].done ? P.muted : P.dots[i % P.dots.length];
      if (P.kind === 'pixel') ctx.fillRect(x + 44, cy - 28, 56, 56); else { ctx.beginPath(); ctx.arc(x + 72, cy, 28, 0, Math.PI * 2); ctx.fill(); }
      if (P.kind === 'ehon') { ctx.lineWidth = 4; ctx.strokeStyle = P.ink; ctx.stroke(); }
      setFont(ctx, P, 32, true); ctx.fillStyle = items[i].done ? '#fff' : P.dotText; ctx.textAlign = 'center';
      ctx.fillText(items[i].done ? '✓' : String(i + 1), x + 72, cy + 11); ctx.textAlign = 'left';
      setFont(ctx, P, 42, false); ctx.fillStyle = items[i].done ? P.muted : P.text;
      lines.forEach((l, j) => ctx.fillText(l, tx, ly + j * lh));
      ly += need;
    }
    if (more) { setFont(ctx, P, 38, false); ctx.fillStyle = P.muted; ctx.fillText(`…還有 ${more} 項`, tx, ly + 10); }
  }

  /* ---------- 整趟總覽 ---------- */
  async function drawOverview(ctx, P, H) {
    const { days } = parsePlan();
    const first = days[0].date, last = days.at(-1).date;
    const hh = await header(ctx, P, H, {
      small: `${first.getFullYear()}/${md(first)} – ${md(last)}`, big: state.data.title || '我的旅行', bigSize: 84,
      sub: `${days.length} 天・${cities(days).join('・') || ' '}`,
    });
    const x = 64, w = W - 128, y = hh + 60, bottom = H - 156;
    const top = y + 120, avail = bottom - 30 - top;
    // 一天一列：放得下就兩行（主題・區域 / 景點），太多天就只留一行，再放不下就省略後面的天數
    let rowH = Math.min(150, avail / days.length), two = rowH >= 108;
    if (!two) rowH = Math.max(64, Math.min(84, avail / days.length));
    const fit = Math.floor(avail / rowH);
    const shown = days.length > fit ? days.slice(0, fit - 1) : days;
    card(ctx, P, x, y, w, Math.min(bottom, top + (shown.length + (shown.length < days.length ? 1 : 0)) * rowH + 40) - y);
    tape(ctx, P, x + w - 170, y);
    sectionTitle(ctx, P, '🗓️ 每日行程', x + 40, y + 78);
    shown.forEach((d, i) => {
      const ry = top + i * rowH;
      if (i) { ctx.fillStyle = P.line; ctx.fillRect(x + 40, ry, w - 80, P.kind === 'ehon' ? 3 : 2); }
      const by = ry + (two ? 58 : rowH / 2 + 14);
      setFont(ctx, P, 40, true); ctx.fillStyle = P.kind === 'pixel' ? P.warm : (P.kind === 'ehon' ? P.accent : P.dots[i % P.dots.length]);
      ctx.fillText(md(d.date), x + 40, by);
      if (two) { setFont(ctx, P, 28, false); ctx.fillStyle = P.muted; ctx.fillText(`D${days.indexOf(d) + 1}・${WEEK[d.date.getDay()]}`, x + 40, by + 44); }
      const tx = x + 230, tw = w - 270;
      setFont(ctx, P, 40, false); ctx.fillStyle = P.text;
      const head = [d.theme?.v ? `${themeIcon(d.theme.v)} ${d.theme.v}` : '', d.region?.v || '未定'].filter(Boolean).join('・');
      ctx.fillText(ellipsis(ctx, head, tw), tx, by);
      if (two && d.items.length) {
        setFont(ctx, P, 32, false); ctx.fillStyle = P.muted;
        ctx.fillText(ellipsis(ctx, d.items.map((it) => stripDone(it.v)).join('・'), tw), tx, by + 44);
      }
    });
    if (shown.length < days.length) {
      setFont(ctx, P, 36, false); ctx.fillStyle = P.muted;
      ctx.fillText(`…還有 ${days.length - shown.length} 天`, x + 230, top + shown.length * rowH + rowH / 2 + 12);
    }
  }

  /** 行程經過的城市（「小樽市」和「北海道小樽市」算同一個），最多 4 個 */
  function cities(days) {
    const out = [];
    days.forEach((d) => { const c = cityOf(d.region?.v); if (c && !out.some((u) => u.includes(c) || c.includes(u))) out.push(c); });
    return out.slice(0, 4);
  }

  async function draw(kind, d, fmt) {
    const H = SIZES[fmt][0];
    const P = Object.assign(palette(), deco());
    try { await document.fonts.load(`40px ${P.font}`, '旅行日一二三四五六 0123456789'); } catch {}
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = P.bg; ctx.fillRect(0, 0, W, H);
    polka(ctx, P, H);
    if (kind === 'day') await drawDay(ctx, P, H, d, parsePlan().days.findIndex((x) => x.c === d.c));
    else await drawOverview(ctx, P, H);
    await footer(ctx, P, H);
    return new Promise((ok) => cv.toBlob(ok, 'image/png'));
  }

  /* ---------- 預覽視窗：選比例、分享、下載 ---------- */
  window.openShare = function (kind, d) {
    let fmt = 'story';
    try { if (SIZES[localStorage.getItem(FMT_KEY)]) fmt = localStorage.getItem(FMT_KEY); } catch {}
    const name = kind === 'day' ? `day${parsePlan().days.findIndex((x) => x.c === d.c) + 1}` : 'trip';
    let file = null, url = '';
    const img = h('img', { class: 'share-preview', alt: '分享圖預覽' });
    const busy = h('p', { class: 'muted share-busy' }, '產生中…');
    const seg = h('div', { class: 'seg' });
    const shareB = h('button', { class: 'btn primary-btn', onclick: async () => {
      try { await navigator.share({ files: [file], title: state.data.title || '' }); } catch (e) { if (e.name !== 'AbortError') toast('沒辦法直接分享，請改用下載'); }
    } }, '📤 分享');
    const dlB = h('button', { class: 'btn', onclick: () => { const a = h('a', { href: url, download: `${name}.png` }); document.body.append(a); a.click(); a.remove(); } }, '⬇️ 下載');
    const close = () => { back.remove(); document.body.classList.remove('sheet-open'); if (url) URL.revokeObjectURL(url); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    const back = h('div', { class: 'sheet-backdrop', onclick: (e) => { if (e.target === back) close(); } },
      h('div', { class: 'sheet share-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '分享圖' },
        h('div', { class: 'sheet-head' }, h('h2', null, kind === 'day' ? '📤 這天的分享圖' : '📤 整趟行程的分享圖'), h('button', { class: 'icon-close', onclick: close, 'aria-label': '關閉' }, '✕')),
        seg, h('div', { class: 'share-box' }, busy, img),
        h('div', { class: 'share-btns' }, shareB, dlB),
        h('small', { class: 'muted' }, '也可以長按圖片儲存。圖上不會有金額和旅行網址。')));
    async function make() {
      seg.replaceChildren(...Object.entries(SIZES).map(([k, [, label]]) => h('button', { class: k === fmt ? 'active' : '', onclick: () => { fmt = k; try { localStorage.setItem(FMT_KEY, k); } catch {} make(); } }, label)));
      busy.hidden = false; img.style.opacity = 0.4; shareB.disabled = dlB.disabled = true;
      const blob = await draw(kind, d, fmt);
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      file = new File([blob], `${name}.png`, { type: 'image/png' });
      img.src = url; img.style.opacity = 1; busy.hidden = true; dlB.disabled = false;
      shareB.disabled = false;
      shareB.hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
    }
    document.body.append(back);
    document.body.classList.add('sheet-open');
    document.addEventListener('keydown', esc);
    make();
  };
})();
