/* 列印 / 存 PDF：另外排一份 A4 黑白版面（每日行程、航班住宿、備註日常用語、行李清單），跟外觀主題無關
 * 按「列印 / 存成 PDF」先選要印哪些；直接按 Ctrl+P 也會印這份（用上次選的）
 * 用 app.js 的 parsePlan、parsePlaces、sheet 這些函式（一般 script，共用全域）；JoTrip 和北海道網站共用同一份檔案
 */
(function () {
  const OPT_KEY = (typeof NS !== 'undefined' ? NS : 'trip-') + 'print-opts';
  const PARTS = [['days', '每日行程'], ['travel', '航班和住宿'], ['notes', '備註和日常用語'], ['pack', '行李清單（印成可以打勾的方框）']];
  const getOpts = () => { try { return { days: true, travel: true, notes: true, pack: false, ...JSON.parse(localStorage.getItem(OPT_KEY) || '{}') }; } catch { return { days: true, travel: true, notes: true, pack: false }; } };
  const dateStr = (d) => `${md(d)}（${WEEK[d.getDay()]}）`;
  const txt = (x) => String(x?.v ?? x ?? '').trim().replace(/\n{2,}/g, '\n');
  const blank = (v) => /^[?？\s-]*$/.test(v); // 試算表裡的「??」這種還沒填的佔位

  function flightLine(f) {
    const no = [txt(f.dep[0]), txt(f.arr[0])].filter(Boolean).join(' ');
    const side = (a) => [txt(a[1]), txt(a[2]), txt(a[3])].filter(Boolean).join(' ');
    return `✈ ${no ? no + '　' : ''}${side(f.dep)} → ${side(f.arr)}${txt(f.who) ? `（${txt(f.who)}）` : ''}`;
  }

  function daysPart(P) {
    const places = new Map(parsePlaces().list.map((p) => [p.name.v, p]));
    return h('section', { class: 'pv-part' }, h('h2', null, '每日行程'),
      P.days.map((d, i) => {
        const w = weatherFor(d);
        const s = d.stay;
        return h('div', { class: 'pv-day' },
          h('h3', null, h('span', { class: 'pv-dn' }, `Day ${i + 1}`), ' ', dateStr(d.date),
            d.theme?.v ? h('span', { class: 'pv-theme' }, `${themeIcon(d.theme.v)} ${d.theme.v}`) : null,
            d.region?.v ? h('span', { class: 'pv-region' }, d.region.v) : null,
            w ? h('span', { class: 'pv-w' }, `${WMO[w.code] || ''} ${Math.round(w.min)}° / ${Math.round(w.max)}°`) : null),
          d.flights.map((f) => h('p', { class: 'pv-line' }, flightLine(f))),
          d.items.length ? h('ol', { class: 'pv-items' }, d.items.map((it) => {
            const t = stripDone(it.v), p = places.get(t);
            const sub = p ? [txt(p.local), txt(p.addr)].filter(Boolean).join('・') : '';
            return h('li', null, h('span', { class: 'pv-box' }), h('span', null, t, sub ? h('small', null, sub) : null));
          })) : h('p', { class: 'pv-muted' }, '（還沒有排行程）'),
          d.ground.filter((g) => !blank(txt(g))).map((g) => h('p', { class: 'pv-line' }, (isCar(g.v) ? '🚗 ' : '🚆 ') + txt({ v: spanText(g, d) }))),
          d.checkout && d.checkout !== s ? h('p', { class: 'pv-line' }, '🧳 退房：' + (txt(d.checkout.hotel) || txt(d.checkout.name))) : null,
          s ? h('p', { class: 'pv-line pv-stay' }, s.s === d.c ? '🏠 住宿：' : `🏠 續住第 ${d.c - s.s + 1} 晚：`, h('b', null, txt(s.name) || txt(s.hotel)),
            s.s === d.c && txt(s.addr) ? h('small', null, txt(s.addr)) : null) : null);
      }));
  }

  function travelPart(P) {
    const { days, flights, stays } = P;
    const dayOf = (c) => days.find((d) => d.c === c);
    if (!flights.length && !stays.length) return null;
    return h('section', { class: 'pv-part pv-keep' }, h('h2', null, '航班和住宿'),
      flights.length ? h('table', { class: 'pv-table' },
        h('thead', null, h('tr', null, ['日期', '航班', '出發', '抵達'].map((t) => h('th', null, t)))),
        h('tbody', null, flights.map((f) => {
          const d = dayOf(f.dayCol);
          const side = (a) => [txt(a[1]), txt(a[2]), txt(a[3])].filter(Boolean).join(' ');
          return h('tr', null, h('td', null, d ? dateStr(d.date) : ''), h('td', null, [txt(f.dep[0]), txt(f.arr[0]), txt(f.who) ? `（${txt(f.who)}）` : ''].filter(Boolean).join(' ')), h('td', null, side(f.dep)), h('td', null, side(f.arr)));
        }))) : null,
      stays.length ? h('table', { class: 'pv-table' },
        h('thead', null, h('tr', null, ['入住', '晚數', '住宿', '地址'].map((t) => h('th', null, t)))),
        h('tbody', null, stays.map((s) => {
          const from = dayOf(s.s), to = dayOf(s.e);
          return h('tr', null,
            h('td', null, from && to ? `${md(from.date)}–${md(addDay(to.date, 1))}` : ''),
            h('td', null, `${s.e - s.s + 1} 晚`),
            h('td', null, txt(s.name), txt(s.hotel) && txt(s.hotel) !== txt(s.name) ? h('small', null, txt(s.hotel)) : null),
            h('td', null, txt(s.addr)));
        }))) : null);
  }

  function notesPart() {
    const notes = sheet('備註').rows.map((row) => (row || []).map(txt).filter(Boolean)).filter((r) => r.length);
    const ph = sheet('日常用語').rows;
    const phrases = ph.slice(1).map((r) => [0, 1, 2, 3].map((c) => txt(r?.[c]))).filter((r) => r.slice(0, 3).some(Boolean));
    if (!notes.length && !phrases.length) return null;
    return h('section', { class: 'pv-part pv-keep' }, h('h2', null, '備註和日常用語'),
      notes.length ? h('dl', { class: 'pv-notes' }, notes.map(([k, ...v]) => v.length ? [h('dt', null, k), h('dd', null, v.join('　'))] : h('dd', { class: 'pv-wide' }, k))) : null,
      phrases.length ? h('table', { class: 'pv-table' },
        h('thead', null, h('tr', null, [0, 1, 2].map((c) => h('th', null, txt(ph[0]?.[c]) || ['當地語言', '英文', '中文'][c])))),
        // 拼音（第 4 欄）印在當地語言下面
        h('tbody', null, phrases.map(([a, b, c, roman]) => h('tr', null, h('td', null, a, roman ? [h('br'), h('small', null, roman)] : null), h('td', null, b), h('td', null, c))))) : null);
  }

  function packPart() {
    const rows = sheet('物品').rows;
    const buyCol = (rows[0] || []).findIndex((x) => x?.v === '須採購');
    const cats = [];
    rows.forEach((row) => {
      if (!txt(row?.[0])) return;
      const items = (row || []).slice(1).filter((x, i) => i + 1 !== buyCol).map(txt).filter(Boolean);
      cats.push([txt(row[0]), items]);
    });
    if (buyCol >= 0) cats.push(['🛒 須採購', rows.slice(1).map((r) => txt(r?.[buyCol])).filter(Boolean)]);
    // 出發前要辦的排最前面
    cats.sort((a, b) => /出發前/.test(b[0]) - /出發前/.test(a[0]));
    const list = cats.filter(([, items]) => items.length);
    if (!list.length) return null;
    return h('section', { class: 'pv-part pv-keep' }, h('h2', null, '行李清單'),
      h('div', { class: 'pv-pack' }, list.map(([name, items]) => h('div', { class: 'pv-cat' }, h('h4', null, name),
        h('ul', null, items.map((t) => h('li', null, h('span', { class: 'pv-box' }), t)))))));
  }

  function build() {
    const o = getOpts();
    const P = parsePlan();
    const days = P.days;
    const url = location.href.split('#')[0];
    const now = new Date();
    const view = document.getElementById('printView') || document.body.appendChild(h('div', { id: 'printView', class: 'pv' }));
    view.replaceChildren(
      h('header', { class: 'pv-head' },
        h('h1', null, state.data.title || '我的旅行'),
        days.length ? h('p', null, `${days[0].date.getFullYear()}/${md(days[0].date)} – ${md(days.at(-1).date)}・${days.length} 天`) : null,
        h('p', { class: 'pv-muted' }, `網頁版：${url}　列印時間 ${now.getFullYear()}/${md(now)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)),
      o.days && days.length ? daysPart(P) : null,
      o.travel ? travelPart(P) : null,
      o.notes ? notesPart() : null,
      o.pack ? packPart() : null);
    document.body.classList.add('printing');
  }
  const clear = () => { document.body.classList.remove('printing'); document.getElementById('printView')?.replaceChildren(); };

  // Ctrl+P 或瀏覽器選單的列印也用這份版面（還沒載入旅行時照原本的畫面印）
  window.addEventListener('beforeprint', () => { if (state.data) build(); });
  window.addEventListener('afterprint', clear);

  /** 「列印 / 存成 PDF」：先選要印哪些部分 */
  window.openPrint = function () {
    const o = getOpts();
    const boxes = PARTS.map(([k, label]) => {
      const cb = h('input', { type: 'checkbox' }); cb.checked = !!o[k];
      return [k, cb, h('label', { class: 'cf-check' }, cb, label)];
    });
    const close = () => { back.remove(); document.body.classList.remove('sheet-open'); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    const back = h('div', { class: 'sheet-backdrop', onclick: (e) => { if (e.target === back) close(); } },
      h('div', { class: 'sheet print-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': '列印' },
        h('div', { class: 'sheet-head' }, h('h2', null, '🖨️ 列印 / 存成 PDF'), h('button', { class: 'icon-close', onclick: close, 'aria-label': '關閉' }, '✕')),
        h('p', { class: 'muted' }, '排成 A4 黑白版面，適合印出來帶著走。要存 PDF 的話，在列印視窗的「目的地／印表機」選「另存為 PDF」。'),
        h('div', { class: 'print-opts' }, boxes.map((b) => b[2])),
        h('button', { class: 'primary wide', onclick: () => {
          const v = {};
          boxes.forEach(([k, cb]) => (v[k] = cb.checked));
          if (!Object.values(v).some(Boolean)) return toast('至少要選一項');
          try { localStorage.setItem(OPT_KEY, JSON.stringify(v)); } catch {}
          close();
          setTimeout(() => window.print(), 50);
        } }, '🖨️ 列印')));
    document.body.append(back);
    document.body.classList.add('sheet-open');
    document.addEventListener('keydown', esc);
  };
})();
