/* ดาวน์โหลดตารางเวรเป็น PDF (A4 แนวนอน) — ใช้ร่วมกันทั้งตารางนิสิตช่วยงานและนักวิทย์
   วาดหน้าลง canvas (เบราว์เซอร์จัดวรรณยุกต์ไทยให้ถูกต้อง) แล้วห่อเป็นไฟล์ PDF เอง ไม่ต้องโหลดไลบรารี ใช้ได้แม้ไม่มีเน็ต
   ใช้: RosterPDF.staff(ym, { pos, admin, mine }) · RosterPDF.sci(ym) */
(function () {
  const U = window.UI, S = window.Store, T = S.util;
  const W = 1123, H = 794, M = 26, TOP = 84, SCALE = 2.75;          // A4 ที่ 96 dpi · SCALE 2.75 ≈ 264 dpi
  const HEAD = 'Prompt, "Noto Sans Thai", sans-serif', BODY = '"Noto Sans Thai", Prompt, sans-serif';
  const C = { red: '#D71920', redD: '#A9121A', red50: '#FDEDEE', red100: '#FAD5D7', ink: '#1C1F24', ink2: '#454B54', muted: '#6B7280', line: '#DDE0E5', off: '#F4F5F6' };
  const LOC = { fitness: '#D71920', badminton: '#1D4ED8', tennis: '#7C3AED', aquatic: '#0B7F8A' };
  const SHIFT = { morning: { bar: '#E0A31A', bg: '#FFF6DC', fg: '#8A5A00' }, afternoon: { bar: '#5B83F0', bg: '#EDF2FF', fg: '#1D4ED8' } };
  const shiftTone = (id) => SHIFT[id] || SHIFT.afternoon;
  const LOGOS = ['assets/images/ssc-logo.png'];          // มีตรามหาวิทยาลัยอยู่ในโลโก้แล้ว

  /* ---------- เครื่องมือวาด ---------- */
  const image = (src) => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  /* ฟอนต์โหลดไม่ครบ (เน็ตสะดุด) → โหลดสไตล์ชีตฟอนต์ใหม่แล้วลองอีกไม่เกิน 2 รอบ ไม่งั้นตัวเลขกับตัวอักษรจะคนละแบบ */
  const FONTS = ['600 20px Prompt', '700 20px Prompt', '400 14px "Noto Sans Thai"', '600 14px "Noto Sans Thai"'];
  const wait = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms, null))]);
  const loadFonts = async () => (await Promise.all(FONTS.map(f => wait(document.fonts.load(f, 'กขAB12').catch(() => null), 6000)))).every(x => x && x.length);
  const reloadFonts = (n) => wait(new Promise(r => { const old = document.querySelector('link[href*="fonts.googleapis.com/css"]'); if (!old) return r(); const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = old.href.replace(/&retry=\d+/, '') + '&retry=' + n; l.onload = l.onerror = r; document.head.appendChild(l); }), 6000);
  let ready = null;
  const prepare = () => ready || (ready = (async () => {
    const logos = Promise.all(LOGOS.map(image)); let ok = await loadFonts();
    for (let n = 1; !ok && n <= 2 && navigator.onLine; n++) { await reloadFonts(n); ok = await loadFonts(); }
    const out = await logos; if (!ok || !out[0]) ready = null;   // ครั้งหน้าลองใหม่
    return out;
  })());
  const font = (g, size, weight = 400, fam = BODY) => { g.font = `${weight} ${size}px ${fam}`; };
  const box = (g, x, y, w, h, r, fill, stroke, lw = 1) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } };
  /* ตัดข้อความให้พอดีโดยไม่ทิ้งสระ/วรรณยุกต์ลอย */
  const clusters = (s) => String(s).match(/[^\u0e31\u0e34-\u0e3a\u0e47-\u0e4e][\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*/gu) || [];
  const fit = (g, s, w) => { s = String(s); if (g.measureText(s).width <= w) return s; const a = clusters(s); while (a.length > 1 && g.measureText(a.join('') + '…').width > w) a.pop(); return a.join('') + '…'; };
  const text = (g, s, x, y, { size = 12, weight = 400, fam = BODY, color = C.ink, align = 'left', max } = {}) => {
    font(g, size, weight, fam); g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic';
    const out = max ? fit(g, s, max) : String(s); g.fillText(out, x, y); return g.measureText(out).width;
  };
  /* ตัดบรรทัดตามคำไทย (สูงสุด n บรรทัด) */
  const words = (s) => { try { return [...new Intl.Segmenter('th', { granularity: 'word' }).segment(s)].map(x => x.segment); } catch (e) { return clusters(s); } };
  const wrap = (g, s, w, n) => {
    const out = ['']; words(s).forEach(k => { if (out[out.length - 1] && g.measureText(out[out.length - 1] + k).width > w) out.push(''); out[out.length - 1] += k; });
    return out.length <= n ? out : out.slice(0, n - 1).concat(fit(g, out.slice(n - 1).join(''), w));
  };
  /* ป้ายสถานที่: สี + อักษรย่อ (พิมพ์ขาวดำก็แยกออก) */
  const locBadge = (g, id, x, y, s) => { box(g, x, y, s, s, s * .28, LOC[id] || C.ink2); text(g, T.locShort(id).replace(/^[เแโใไ]/, '').charAt(0), x + s / 2, y + s * .75, { size: s * .72, weight: 600, color: '#fff', align: 'center' }); };

  /* ---------- หัว/ท้ายกระดาษ ---------- */
  function frame(g, p, logos, no, total) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, C.red); gr.addColorStop(1, C.redD);
    g.fillStyle = gr; g.fillRect(0, 0, W, 8);
    let x = M;
    logos.forEach(i => { if (!i) return; const h = 54, w = h * i.naturalWidth / i.naturalHeight; g.drawImage(i, x, 19, w, h); x += w + 12; });
    if (x > M) { g.fillStyle = C.line; g.fillRect(x, 24, 1, 44); x += 14; }
    const room = W - M - 190 - x;   // ขวาสุดเว้นไว้ให้สถานะการยืนยัน
    const tw = text(g, p.title, x, 46, { size: 27, weight: 700, fam: HEAD, max: room });
    if (p.time) { font(g, 18, 700, HEAD); const w = g.measureText(p.time).width + 28, px = x + tw + 16; box(g, px, 23, w, 31, 15.5, C.red); text(g, p.time, px + w / 2, 45, { size: 18, weight: 700, fam: HEAD, color: '#fff', align: 'center' }); }
    text(g, p.sub, x, 69, { size: 15.5, color: C.ink2, max: room });
    if (p.draft) { const t = 'ฉบับร่าง ยังไม่ยืนยัน'; font(g, 13.5, 600); const w = g.measureText(t).width + 20; box(g, W - M - w, 54, w, 21, 10.5, '#FEF5DC'); text(g, t, W - M - w / 2, 69.5, { size: 13.5, weight: 600, color: '#8A5A00', align: 'center' }); }
    else if (p.confirmedAt) text(g, `ยืนยันเมื่อ ${U.fmtDateTime(p.confirmedAt)}`, W - M, 69, { size: 13.5, color: C.muted, align: 'right' });
    text(g, 'ศูนย์กีฬาสิรินธร คณะพลศึกษา มหาวิทยาลัยศรีนครินทรวิโรฒ', M, H - 9, { size: 11, color: C.muted });
    text(g, `พิมพ์เมื่อ ${U.fmtDateTime(Date.now())}${total > 1 ? ` · หน้า ${no}/${total}` : ''}`, W - M, H - 9, { size: 11, color: C.muted, align: 'right' });
  }
  /* แถบเบอร์ติดต่อนักวิทย์ (เหนือคำอธิบายสี) → คืนค่าขอบบนของแถบ = ที่เหลือให้ตาราง */
  function contacts(g, p, draw) {
    const list = p.contacts || [], floor = H - 50; if (!list.length) return floor;
    /* ช่องกว้างเท่ากัน: ชื่ออยู่บน เบอร์ตัวใหญ่อยู่ล่าง · เกิน 6 คนแบ่งเป็นหลายแถวเท่า ๆ กัน */
    const label = 164, rows = Math.ceil(list.length / 6), per = Math.ceil(list.length / rows), rh = rows > 1 ? 40 : 48, h = rows * rh, top = floor - h;
    if (!draw) return top - 7;
    const x0 = M + label, cw = (W - M * 2 - label) / per, mid = M + label / 2;
    font(g, 100, 700, HEAD); const big = Math.min(rows > 1 ? 18 : 20.5, (cw - 16) / Math.max(...list.map(c => g.measureText(T.phoneTh(c.phone)).width)) * 100);   // เบอร์ต้องเห็นครบทุกหลัก
    g.save(); box(g, M, top, W - M * 2, h, 10, '#fff'); g.clip();
    g.fillStyle = C.red50; g.fillRect(x0, top, W, h);
    const gr = g.createLinearGradient(M, 0, x0, 0); gr.addColorStop(0, C.red); gr.addColorStop(1, C.redD); g.fillStyle = gr; g.fillRect(M, top, label, h);
    text(g, 'เกิดเหตุ โทรหา', mid, top + h / 2 - 2, { size: 17, weight: 700, fam: HEAD, color: '#fff', align: 'center' });
    text(g, 'นักวิทยาศาสตร์การกีฬา', mid, top + h / 2 + 15, { size: 12.5, weight: 600, color: '#fff', align: 'center' });
    list.forEach((c, i) => {
      const col = i % per, x = x0 + col * cw, y = top + Math.floor(i / per) * rh, cx = x + cw / 2;
      if (col) { g.fillStyle = C.red100; g.fillRect(x, y + 8, 1, rh - 16); }
      font(g, 11.5, 400); const role = c.role ? fit(g, c.role, cw * .45) : '', rw = role ? g.measureText(role).width + 6 : 0;
      font(g, 14.5, 600); const name = fit(g, c.name, cw - 14 - rw), nw = g.measureText(name).width, left = cx - (nw + rw) / 2;
      text(g, name, left, y + rh * .39, { size: 14.5, weight: 600 });
      if (role) text(g, role, left + nw + 6, y + rh * .39, { size: 11.5, color: C.ink2 });
      text(g, T.phoneTh(c.phone), cx, y + rh * .84, { size: big, weight: 700, fam: HEAD, color: C.redD, align: 'center' });
    });
    g.restore(); box(g, M, top, W - M * 2, h, 10, null, C.red100);
    return top - 7;
  }
  function watermark(g) {
    g.save(); g.translate(W / 2, H / 2 + 40); g.rotate(-.42); g.globalAlpha = .055;
    text(g, 'ฉบับร่าง', 0, 60, { size: 190, weight: 700, fam: HEAD, color: C.red, align: 'center' }); g.restore();
  }

  /* ---------- หน้าปฏิทิน ---------- */
  const GAP = 3;
  /* เลือกแบบจัดชื่อที่ได้ตัวหนังสือใหญ่ที่สุด และใช้ขนาดเดียวกันทั้งหน้า
     line = 1 คอลัมน์ ชื่อ + สถานที่/กะ · duo = 2 คอลัมน์ สถานที่/กะอยู่บรรทัดล่าง · mini = 2 คอลัมน์ มีแต่ป้ายสถานที่
     วันละหลายคนจนตัวหนังสือเล็ก → บีบช่องว่างแทนการย่อตัวหนังสือ (dense) */
  function plan(g, p, weeks, avail, cw) { const a = fitPlan(g, p, weeks, avail, cw, 25, 3, .72); return a.fs >= 14 ? a : [a, fitPlan(g, p, weeks, avail, cw, 21, 1.5, .8)].sort((x, y) => y.fs - x.fs)[0]; }
  function fitPlan(g, p, weeks, avail, cw, dh, gap, ratio) {
    const multi = p.locs.length > 1, names = [...new Set(p.items.filter(i => i.name).map(i => (i.swapped ? '⇄ ' : '') + i.name))];
    const width = (list, w) => { font(g, 100, w); return Math.max(1, ...list.map(s => g.measureText(s).width)) / 100; };
    const nw = width(names, 600), notes = width(multi ? p.locs.map(T.locShort) : p.shifts.map(d => d.name), 400), full = cw - 10, half = (full - GAP) / 2;
    const modes = p.mine ? [['duo', 1, 46, 1]] : p.time ? [['line', 1, 40, 1]] : [['line', 1, 32, 1], ['duo', 2, 38, 1], ['mini', 2, 32, .94]];
    return modes.map(([id, cols, cap, bonus]) => {
      const rows = weeks.map(n => Math.max(1, Math.ceil(n / cols))), unit = (avail - weeks.length * (dh + 2)) / rows.reduce((a, b) => a + b, 0), ch = Math.min(cap, unit - gap), b = multi ? Math.min(18, ch - 3) + 4 : 0;
      const high = id === 'duo' ? ch * .5 : ch * ratio;
      const wide = id === 'duo' ? ((cols > 1 ? half : full) - 10) / nw : id === 'mini' ? (half - 9 - b) / nw : (full - 16 - b) / (nw + notes * .75);
      const ok = id === 'duo' ? ch >= 34 || p.mine : true, fs = Math.min(p.time ? 22 : 19, high, Math.max(wide, 12.5));
      return { id, cols, rows, unit, ch, b, fs, dh, gap, score: ok ? fs * bonus : 0 };
    }).sort((a, b) => b.score - a.score)[0];
  }
  function calendarPage(g, p) {
    const dates = T.monthDates(p.ym), lead = T.weekday(dates[0]), weeks = Math.ceil((lead + dates.length) / 7);
    const cw = (W - M * 2) / 7, top = TOP, mh = 38, hh = mh + 27,   // mh = แถบชื่อเดือนบนหัวปฏิทิน
      bottom = contacts(g, p, true);
    const by = {}; p.items.forEach(i => (by[i.date] ||= []).push(i));
    const most = Array.from({ length: weeks }, (_, w) => Math.max(0, ...dates.filter((d, i) => Math.floor((i + lead) / 7) === w).map(d => (by[d] || []).length)));
    const L = plan(g, p, most, bottom - top - hh, cw), heights = L.rows.map(n => L.dh + 2 + n * L.unit);
    g.save(); box(g, M, top, W - M * 2, bottom - top, 10); g.clip();
    g.fillStyle = C.red50; g.fillRect(M, top, W - M * 2, mh);
    text(g, T.thMonth(p.ym), W / 2, top + 28, { size: 27, weight: 700, fam: HEAD, color: C.red, align: 'center' });
    ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'].forEach((d, i) => {
      g.fillStyle = i ? C.ink : C.red; g.fillRect(M + cw * i, top + mh, cw + 1, hh - mh);
      text(g, d, M + cw * (i + .5), top + mh + 19, { size: 15.5, weight: 600, fam: HEAD, color: '#fff', align: 'center' });
    });
    let y = top + hh;
    heights.forEach((h, w) => {
      for (let c = 0; c < 7; c++) {
        const x = M + cw * c, d = dates[w * 7 + c - lead];
        if (!d) { g.fillStyle = '#FAFAFB'; g.fillRect(x, y, cw, h); continue; }
        const hol = S.holiday(d), list = by[d] || [];
        g.fillStyle = hol ? C.red50 : (!p.isOn(d) && !list.length) ? C.off : '#fff'; g.fillRect(x, y, cw, h);
        const nw = text(g, +d.slice(8), x + 7, y + (L.dh < 25 ? 17 : 19), { size: L.dh < 25 ? 17 : 18, weight: 700, fam: HEAD, color: hol || !c ? C.red : p.isOn(d) || list.length ? C.ink : '#9AA1AC' });
        if (hol && !list.length) { font(g, 13.5, 600); wrap(g, hol.name, cw - 14, Math.max(1, Math.floor((h - 26) / 19))).forEach((l, i) => text(g, l.trim(), x + 7, y + 40 + i * 19, { size: 13.5, weight: 600, color: C.redD })); }
        else if (hol) text(g, hol.name, x + 12 + nw, y + 18, { size: 11.5, weight: 600, color: C.redD, max: cw - nw - 18 });
        list.forEach((s, i) => { const r = Math.ceil(list.length / L.cols), w2 = (cw - 10 - (L.cols - 1) * GAP) / L.cols; chip(g, p, L, s, x + 5 + Math.floor(i / r) * (w2 + GAP), y + L.dh + (i % r) * (L.ch + L.gap), w2); });
      }
      y += h;
    });
    g.strokeStyle = C.line; g.lineWidth = 1; g.beginPath();
    for (let c = 1; c < 7; c++) { g.moveTo(M + cw * c, top + hh); g.lineTo(M + cw * c, bottom); }
    y = top + hh; heights.slice(0, -1).forEach(h => { y += h; g.moveTo(M, y); g.lineTo(W - M, y); }); g.stroke();
    if (p.draft) watermark(g);
    g.restore();
    box(g, M, top, W - M * 2, bottom - top, 10, null, '#C9CDD4', 1);
    legend(g, p, H - 32);
  }
  function chip(g, p, L, s, x, y, w) {
    const tone = shiftTone(s.shift), { ch, fs, id } = L, multi = p.locs.length > 1 && s.loc, two = id === 'duo', base = two ? y + ch * .44 : y + ch / 2 + fs * .36;
    box(g, x, y, w, ch, 4, s.name ? tone.bg : '#fff', s.name ? null : '#B9BEC7');
    g.fillStyle = tone.bar; g.fillRect(x, y, 4, ch);
    let tx = x + 8, right = x + w - 4;
    if (multi && id !== 'duo') { locBadge(g, s.loc, tx - 1, y + (ch - L.b + 4) / 2, L.b - 4); tx += L.b; }
    if (id === 'line' && !p.time) right -= text(g, multi ? T.locShort(s.loc) : p.shiftName(s.shift), right - 1, base, { size: fs * .75, color: multi ? C.ink2 : tone.fg, align: 'right' }) + 5;
    /* ชื่อยาวกว่าช่อง: ย่อเฉพาะชื่อนั้น → บีบตัวอักษรให้แคบลง → ตัดท้ายเป็นทางสุดท้าย */
    const name = s.name ? (s.swapped ? '⇄ ' : '') + s.name : 'ว่าง'; font(g, fs, 600);
    const room = right - tx, size = Math.max(Math.min(fs, 11), Math.min(fs, fs * room / g.measureText(name).width));
    font(g, size, 600); const sx = Math.max(.68, Math.min(1, room / g.measureText(name).width));
    g.save(); g.translate(tx, base); g.scale(sx, 1); text(g, name, 0, 0, { size, weight: s.name ? 600 : 400, color: s.name ? C.ink : C.muted, max: room / sx + .5 }); g.restore();
    if (id === 'duo') text(g, multi ? T.locShort(s.loc) : p.shiftName(s.shift), tx, y + ch * .86, { size: Math.min(L.cols > 1 ? 12.5 : 15, ch * .34), weight: 600, color: multi ? LOC[s.loc] || C.ink2 : tone.fg, max: right - tx });
  }
  function legend(g, p, y) {
    let x = M; const size = 13;
    p.shifts.forEach(d => { const t = shiftTone(d.id); box(g, x, y - 11, 18, 14, 3, t.bg); g.fillStyle = t.bar; g.fillRect(x, y - 11, 4, 14); x += 23; x += text(g, `${d.name} ${d.start}–${d.end} น.`, x, y + 1, { size, weight: 600, color: C.ink2 }) + 16; });
    p.locs.forEach(l => { if (p.locs.length > 1) { locBadge(g, l, x, y - 11, 15); x += 19; } x += text(g, (p.locs.length > 1 ? '' : 'สถานที่: ') + T.locShort(l), x, y + 1, { size, color: C.ink2 }) + 14; });
    if (p.items.some(i => i.swapped)) x += text(g, '⇄ แลกเวรแล้ว', x, y + 1, { size, color: C.ink2 }) + 14;
    text(g, `รวม ${p.items.filter(i => i.name).length} เวร`, W - M, y + 1, { size, weight: 600, color: C.ink2, align: 'right' });
  }

  /* ---------- ประกอบไฟล์ PDF ---------- */
  function draw(p, logos, no, total, scale) {
    const c = document.createElement('canvas'); c.width = Math.round(W * scale); c.height = Math.round(H * scale);
    const g = c.getContext('2d'); g.scale(scale, scale);
    frame(g, p, logos, no, total); calendarPage(g, p);
    return c;
  }
  const jpeg = (c) => new Promise((ok, no) => c.toBlob(b => b ? b.arrayBuffer().then(a => ok(new Uint8Array(a)), no) : no(new Error('สร้างภาพหน้ากระดาษไม่สำเร็จ')), 'image/jpeg', .93));
  function pdfBlob(imgs, title) {
    const enc = new TextEncoder(), parts = [], at = []; let len = 0;
    const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body, bytes) => { at[n] = len; put(`${n} 0 obj\n${body}\n`); if (bytes) { put('stream\n'); put(bytes); put('\nendstream\n'); } put('endobj\n'); };
    const hex = '<FEFF' + [...Array(title.length).keys()].map(i => title.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase() + '>';
    put('%PDF-1.4\n'); put(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>');
    obj(2, `<< /Type /Pages /Count ${imgs.length} /Kids [${imgs.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
    obj(3, `<< /Title ${hex} >>`);
    imgs.forEach((im, i) => {
      const n = 4 + i * 3, draw = 'q 841.89 0 0 595.28 0 0 cm /Im0 Do Q';
      obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 841.89 595.28] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
      obj(n + 1, `<< /Length ${draw.length} >>`, enc.encode(draw));
      obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>`, im.bytes);
    });
    const count = 4 + imgs.length * 3, xref = len;
    put(`xref\n0 ${count}\n0000000000 65535 f \n` + Array.from({ length: count - 1 }, (_, i) => String(at[i + 1]).padStart(10, '0') + ' 00000 n \n').join(''));
    put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  async function build(doc) {
    const logos = await prepare(), imgs = [];
    for (let i = 0; i < doc.pages.length; i++) {
      const c = draw(doc.pages[i], logos, i + 1, doc.pages.length, SCALE);
      imgs.push({ w: c.width, h: c.height, bytes: await jpeg(c) }); c.width = c.height = 0;   // คืนหน่วยความจำ (มือถือ)
    }
    return new File([pdfBlob(imgs, doc.name)], doc.name.replace(/[\\/:*?"<>|\s]+/g, '_') + '.pdf', { type: 'application/pdf' });
  }
  function save(file) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  /* ---------- หน้าต่าง: เลือก ดูตัวอย่าง ดาวน์โหลด ---------- */
  function dialog({ heading, choices, choice, missing, noReal, make }) {
    const m = U.modal(`<div class="flex between mb-2" style="flex-wrap:nowrap"><h3 class="mb-0">${U.esc(heading)}</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
      ${choices ? `<div class="seg mb-2" role="radiogroup" aria-label="ตารางที่ต้องการ">${choices.map(([v, t]) => `<label><input type="radio" name="pdfWhat" value="${v}" ${v === choice ? 'checked' : ''}>${U.esc(t)}</label>`).join('')}</div>` : ''}
      ${missing && missing.length ? `<div class="notice tone-warn small mb-2">${U.icon('alert')}<span>ยังไม่มีเบอร์ติดต่อ: ${missing.map(U.esc).join(', ')} — <a href="#/admin/sci/settings" data-close>เพิ่มเบอร์</a></span></div>` : ''}
      ${noReal && noReal.length ? `<div class="notice tone-warn small mb-2">${U.icon('alert')}<span>ยังไม่ได้ใส่ชื่อจริง: ${noReal.map(U.esc).join(', ')} — <a href="#/admin/sci/settings" data-close>ใส่ชื่อจริง</a></span></div>` : ''}
      <div class="pdf-view" id="pdfView" tabindex="0" aria-label="ตัวอย่างหน้ากระดาษ"></div>
      <div class="flex between mt-2"><small class="muted" id="pdfInfo"></small><div class="flex">
        <button class="btn btn-ghost" id="pdfShare" hidden>${U.icon('send')} แชร์</button>
        <button class="btn" id="pdfSave">${U.icon('download')} ดาวน์โหลด PDF</button></div></div>`);
    m.classList.add('pdf-modal');
    const view = U.$('#pdfView', m), btns = [U.$('#pdfSave', m), U.$('#pdfShare', m)];
    const fail = (e) => U.toast(e && e.message || 'สร้าง PDF ไม่สำเร็จ ลองอีกครั้ง', true);
    const current = () => make((U.$('[name=pdfWhat]:checked', m) || {}).value);
    async function preview() {
      const logos = await prepare(), doc = current(), top = view.scrollTop;
      view.replaceChildren(...doc.pages.map((p, i) => { const c = draw(p, logos, i + 1, doc.pages.length, 1.5); c.setAttribute('role', 'img'); c.setAttribute('aria-label', `หน้า ${i + 1}: ${p.title} ${p.sub}`); return c; }));
      view.scrollTop = top; U.$('#pdfInfo', m).textContent = `A4 แนวนอน · ${doc.pages.length} หน้า`;
    }
    const run = async (fn) => { btns.forEach(b => b.disabled = true); try { await fn(await build(current())); } catch (e) { if (!e || e.name !== 'AbortError') fail(e); } btns.forEach(b => b.disabled = false); };
    btns[0].onclick = () => run(f => { save(f); U.toast('ดาวน์โหลด PDF แล้ว'); });
    /* มือถือ: แชร์เข้า LINE หรือบันทึกลงไฟล์ได้โดยตรง */
    try { btns[1].hidden = !(matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })); } catch (e) { btns[1].hidden = true; }
    btns[1].onclick = () => run(f => navigator.share({ files: [f], title: f.name.replace('.pdf', '') }));
    m.addEventListener('change', () => preview().catch(fail));
    preview().catch(fail);
  }

  const nick = () => S.sciNoReal().map(m => S.sciName(m.id));
  const noPhone = () => S.sciActive().filter(m => !m.phone).map(m => S.sciName(m.id));

  /* ชื่อจริงของนิสิต · ชื่อซ้ำกันในหน้าเดียว → เติมอักษรแรกของนามสกุล */
  const realNames = (ids) => {
    const out = {}, uniq = [...new Set(ids.filter(Boolean))];
    uniq.forEach(id => { const n = S.realName(id), same = uniq.some(x => x !== id && S.realName(x) === n), last = S.realName(id, true).slice(n.length).trim().replace(/^[เแโใไ]/, ''); out[id] = same && last ? `${n} ${last.charAt(0)}.` : n; });
    return out;
  };

  function staff(ym, { pos, admin, mine } = {}) {
    const r = S.roster(ym); if (!r || (!admin && r.status !== 'confirmed')) return U.toast('ยังไม่มีตารางเวรที่ยืนยันแล้ว', true);
    const swapped = S.swappedShiftIds(), me = S.currentUser().id;
    const page = (p, only) => {
      const list = r.shifts.filter(s => s.position === p && (only ? s.userId === me : admin || s.userId)).sort((a, b) => S.shiftOrder(a) - S.shiftOrder(b));
      const names = realNames(list.map(s => s.userId));
      const items = list.map(s => ({ date: s.date, shift: S.shiftDef(s).id, loc: s.location, who: s.userId, name: only ? `${S.shiftDef(s).name} ${S.shiftDef(s).start}` : s.userId ? names[s.userId] : '', swapped: swapped.has(s.id) }));
      return { ym, mine: !!only, title: only ? `ตารางเวรของ ${S.realName(me, true)}` : 'ตารางเวรนิสิตช่วยงาน', sub: `ฝ่าย${T.posTh(p)} · ศูนย์กีฬาสิรินธร มศว`, draft: r.status === 'draft', confirmedAt: r.confirmedAt, items, contacts: S.sciContacts(),
        shifts: S.shiftDefs().filter(d => items.some(i => i.shift === d.id)), locs: LOCATIONS.map(l => l.id).filter(l => items.some(i => i.loc === l)), shiftName: (id) => S.shiftDef(id).name, isOn: (d) => S.isWorkDay(d) };
    };
    const own = !admin && S.posOfUser(me) === pos;
    dialog({
      heading: `ตารางเวร${T.thMonth(ym)}`, missing: admin ? noPhone() : [], noReal: admin ? nick() : [],
      choices: admin ? [['one', `ฝ่าย${T.posTh(pos)}`], ['all', 'ทุกฝ่าย']] : own ? [['one', `ทั้งฝ่าย${T.posTh(pos)}`], ['mine', 'เฉพาะเวรของฉัน']] : null, choice: mine && own ? 'mine' : 'one',
      make(what) {
        const list = what === 'all' ? POSITIONS.map(p => p.id).filter(p => r.shifts.some(s => s.position === p)) : [pos];
        return { name: `ตารางเวรนิสิตช่วยงาน ${what === 'all' ? 'ทุกฝ่าย' : what === 'mine' ? 'ของฉัน' : T.posTh(pos)} ${T.thMonth(ym)}`,
          pages: (list.length ? list : [pos]).map(p => page(p, what === 'mine')) };
      }
    });
  }

  function sci(ym) {
    const r = S.sciRoster(ym); if (!r) return U.toast('ยังไม่มีตารางเวรเดือนนี้', true);
    const defs = S.sciShifts(), ord = (s) => defs.findIndex(d => d.id === s.shift);
    const items = r.shifts.slice().sort((a, b) => ord(a) - ord(b)).map(s => ({ date: s.date, shift: 'afternoon', who: s.who, name: s.who ? S.sciRealName(s.who) : '' }));
    /* ไฟล์ของนักวิทย์ไม่แยกกะ: บอกเวลาไว้ที่หัวกระดาษครั้งเดียว (เวลาของกะที่เริ่มช้าสุดในตาราง = กะบ่าย) */
    const used = defs.filter(d => r.shifts.some(s => s.shift === d.id)), def = (used.length ? used : defs).slice().sort((a, b) => b.start.localeCompare(a.start))[0], dot = (t) => t.replace(':', '.');
    const page = { ym, title: 'ตารางเวรนักวิทยาศาสตร์การกีฬา', sub: 'ดูแลทุกพื้นที่ · ศูนย์กีฬาสิรินธร มศว', draft: r.status === 'draft', confirmedAt: r.confirmedAt, items, contacts: S.sciContacts(), locs: [],
      time: `เวลา ${dot(def.start)} - ${dot(def.end)} น.`, shifts: [], shiftName: () => '', isOn: (d) => S.sciNeeds(d).length > 0 };
    dialog({ heading: `ตารางเวรนักวิทย์ ${T.thMonth(ym)}`, missing: noPhone(), noReal: nick(),
      make: () => ({ name: `ตารางเวรนักวิทยาศาสตร์การกีฬา ${T.thMonth(ym)}`, pages: [page] }) });
  }

  window.RosterPDF = { staff, sci, build, _draw: draw };
})();
