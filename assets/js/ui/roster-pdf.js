/* ดาวน์โหลดตารางเวรเป็น PDF (A4 แนวนอน) — ใช้ร่วมกันทั้งตารางนิสิตช่วยงานและนักวิทย์
   วาดหน้าลง canvas (เบราว์เซอร์จัดวรรณยุกต์ไทยให้ถูกต้อง) แล้วห่อเป็นไฟล์ PDF เอง ไม่ต้องโหลดไลบรารี ใช้ได้แม้ไม่มีเน็ต
   ใช้: RosterPDF.staff(ym, { pos, admin, mine }) · RosterPDF.sci(ym) */
(function () {
  const U = window.UI, S = window.Store, T = S.util;
  const W = 1123, H = 794, M = 34, SCALE = 2.75;          // A4 ที่ 96 dpi · SCALE 2.75 ≈ 264 dpi
  const HEAD = 'Prompt, "Noto Sans Thai", sans-serif', BODY = '"Noto Sans Thai", Prompt, sans-serif';
  const C = { red: '#D71920', redD: '#A9121A', red50: '#FDEDEE', red100: '#FAD5D7', ink: '#1C1F24', ink2: '#454B54', muted: '#6B7280', line: '#DDE0E5', off: '#F4F5F6' };
  const LOC = { fitness: '#D71920', badminton: '#1D4ED8', tennis: '#7C3AED', aquatic: '#0B7F8A' };
  const SHIFT = { morning: { bar: '#E0A31A', bg: '#FFF6DC', fg: '#8A5A00' }, afternoon: { bar: '#5B83F0', bg: '#EDF2FF', fg: '#1D4ED8' } };
  const shiftTone = (id) => SHIFT[id] || SHIFT.afternoon;
  const LOGOS = ['assets/images/ssc-logo.png'];          // มีตรามหาวิทยาลัยอยู่ในโลโก้แล้ว

  /* ---------- เครื่องมือวาด ---------- */
  const image = (src) => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  let ready = null;
  const prepare = () => ready || (ready = Promise.all([
    Promise.all(LOGOS.map(image)),
    ...['600', '700'].map(w => document.fonts.load(`${w} 20px Prompt`, 'กขAB12').catch(() => 0)),
    ...['400', '600'].map(w => document.fonts.load(`${w} 14px "Noto Sans Thai"`, 'กขAB12').catch(() => 0))
  ]).then(r => r[0]));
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
    g.fillStyle = gr; g.fillRect(0, 0, W, 9);
    let x = M;
    logos.forEach(i => { if (!i) return; const h = 52, w = h * i.naturalWidth / i.naturalHeight; g.drawImage(i, x, 23, w, h); x += w + 12; });
    if (x > M) { g.fillStyle = C.line; g.fillRect(x, 28, 1, 42); x += 14; }
    const month = T.thMonth(p.ym);
    font(g, 27, 700, HEAD); const mw = g.measureText(month).width;
    const room = W - M - mw - 24 - x;
    text(g, p.title, x, 47, { size: 23, weight: 700, fam: HEAD, max: room });
    text(g, p.sub, x, 69, { size: 13, color: C.ink2, max: room });
    text(g, month, W - M, 49, { size: 27, weight: 700, fam: HEAD, color: C.red, align: 'right' });
    if (p.draft) { font(g, 11.5, 600); const w = g.measureText('ฉบับร่าง ยังไม่ยืนยัน').width + 18; box(g, W - M - w, 56, w, 19, 9.5, '#FEF5DC'); text(g, 'ฉบับร่าง ยังไม่ยืนยัน', W - M - w / 2, 69.5, { size: 11.5, weight: 600, color: '#8A5A00', align: 'center' }); }
    else if (p.confirmedAt) text(g, `ยืนยันเมื่อ ${U.fmtDateTime(p.confirmedAt)}`, W - M, 69, { size: 12, color: C.muted, align: 'right' });
    g.fillStyle = C.line; g.fillRect(M, H - 30, W - M * 2, 1);
    text(g, 'ศูนย์กีฬาสิรินธร คณะพลศึกษา มหาวิทยาลัยศรีนครินทรวิโรฒ', M, H - 14, { size: 10.5, color: C.muted });
    text(g, `พิมพ์เมื่อ ${U.fmtDateTime(Date.now())}${total > 1 ? ` · หน้า ${no}/${total}` : ''}`, W - M, H - 14, { size: 10.5, color: C.muted, align: 'right' });
  }
  function watermark(g) {
    g.save(); g.translate(W / 2, H / 2 + 40); g.rotate(-.42); g.globalAlpha = .055;
    text(g, 'ฉบับร่าง', 0, 60, { size: 190, weight: 700, fam: HEAD, color: C.red, align: 'center' }); g.restore();
  }

  /* ---------- หน้าปฏิทิน ---------- */
  function calendarPage(g, p) {
    const dates = T.monthDates(p.ym), lead = T.weekday(dates[0]), weeks = Math.ceil((lead + dates.length) / 7);
    const cw = (W - M * 2) / 7, top = 88, hh = 25, bottom = H - 62;
    const by = {}; p.items.forEach(i => (by[i.date] ||= []).push(i));
    /* สัปดาห์ที่คนเยอะได้แถวสูงกว่า */
    const need = Array.from({ length: weeks }, (_, w) => 2.6 + Math.max(2, ...dates.filter((d, i) => Math.floor((i + lead) / 7) === w).map(d => (by[d] || []).length)));
    const unit = (bottom - top - hh) / need.reduce((a, b) => a + b, 0);
    g.save(); box(g, M, top, W - M * 2, bottom - top, 10); g.clip();
    ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'].forEach((d, i) => {
      g.fillStyle = i ? C.ink : C.red; g.fillRect(M + cw * i, top, cw + 1, hh);
      text(g, d, M + cw * (i + .5), top + 17, { size: 12.5, weight: 600, fam: HEAD, color: '#fff', align: 'center' });
    });
    let y = top + hh;
    need.forEach((n, w) => {
      const h = n * unit;
      for (let c = 0; c < 7; c++) {
        const x = M + cw * c, d = dates[w * 7 + c - lead];
        if (!d) { g.fillStyle = '#FAFAFB'; g.fillRect(x, y, cw, h); continue; }
        const hol = S.holiday(d), list = by[d] || [];
        g.fillStyle = hol ? C.red50 : (!p.isOn(d) && !list.length) ? C.off : '#fff'; g.fillRect(x, y, cw, h);
        const nw = text(g, +d.slice(8), x + 7, y + 17, { size: 14.5, weight: 700, fam: HEAD, color: hol || !c ? C.red : p.isOn(d) || list.length ? C.ink : '#9AA1AC' });
        if (hol && !list.length) { font(g, 11, 600); wrap(g, hol.name, cw - 14, 3).forEach((l, i) => text(g, l.trim(), x + 7, y + 36 + i * 16, { size: 11, weight: 600, color: C.redD })); }
        else if (hol) text(g, hol.name, x + 12 + nw, y + 16, { size: 9.5, weight: 600, color: C.redD, max: cw - nw - 18 });
        if (list.length) chips(g, p, list, x + 5, y + 23, cw - 10, h - 27);
      }
      y += h;
    });
    g.strokeStyle = C.line; g.lineWidth = 1; g.beginPath();
    for (let c = 1; c < 7; c++) { g.moveTo(M + cw * c, top + hh); g.lineTo(M + cw * c, bottom); }
    y = top + hh; need.slice(0, -1).forEach(n => { y += n * unit; g.moveTo(M, y); g.lineTo(W - M, y); }); g.stroke();
    if (p.draft) watermark(g);
    g.restore();
    box(g, M, top, W - M * 2, bottom - top, 10, null, '#C9CDD4', 1);
    legend(g, p, H - 46);
  }
  function chips(g, p, list, x, y, w, h) {
    const gap = 2.5, cols = h / list.length < 13.5 && list.length > 3 ? 2 : 1, rows = Math.ceil(list.length / cols);
    const ch = Math.min(20, h / rows - gap), cw = (w - (cols - 1) * 3) / cols, fs = Math.min(12, ch * .66);
    list.forEach((s, i) => {
      const tone = shiftTone(s.shift), cx = x + Math.floor(i / rows) * (cw + 3), cy = y + (i % rows) * (ch + gap), base = cy + ch / 2 + fs * .36;
      box(g, cx, cy, cw, ch, 3.5, s.name ? tone.bg : '#fff', s.name ? null : '#B9BEC7');
      g.fillStyle = tone.bar; g.fillRect(cx, cy, 3, ch);
      let tx = cx + 7, right = cx + cw - 4;
      if (p.locs.length > 1 && s.loc) { const b = Math.min(13, ch - 3); locBadge(g, s.loc, tx, cy + (ch - b) / 2, b); tx += b + 4; }
      if (cols === 1) {
        const note = p.locs.length > 1 && s.loc ? T.locShort(s.loc) : p.shiftName(s.shift), ns = Math.max(7.5, fs * .78);
        right -= text(g, note, right, base, { size: ns, color: p.locs.length > 1 ? C.muted : tone.fg, align: 'right' }) + 4;
      }
      text(g, s.name ? (s.swapped ? '⇄ ' : '') + s.name : 'ว่าง', tx, base, { size: fs, weight: s.name ? 600 : 400, color: s.name ? C.ink : C.muted, max: right - tx });
    });
  }
  function legend(g, p, y) {
    let x = M;
    p.shifts.forEach(d => { const t = shiftTone(d.id); box(g, x, y - 9, 16, 12, 3, t.bg); g.fillStyle = t.bar; g.fillRect(x, y - 9, 3, 12); x += 21; x += text(g, `${d.name} ${d.start}–${d.end} น.`, x, y + 1, { size: 11, weight: 600, color: C.ink2 }) + 16; });
    p.locs.forEach(l => { if (p.locs.length > 1) { locBadge(g, l, x, y - 9.5, 13); x += 17; } x += text(g, (p.locs.length > 1 ? '' : 'สถานที่: ') + T.locShort(l), x, y + 1, { size: 11, color: C.ink2 }) + 14; });
    if (p.items.some(i => i.swapped)) x += text(g, '⇄ แลกเวรแล้ว', x, y + 1, { size: 11, color: C.ink2 }) + 14;
    text(g, `รวม ${p.items.filter(i => i.name).length} เวร`, W - M, y + 1, { size: 11, weight: 600, color: C.ink2, align: 'right' });
  }

  /* ---------- หน้าสรุปเวรต่อคน ---------- */
  const PER = 20;
  function summaryPage(g, p) {
    const top = 88, hh = 30, rows = p.rows, rh = Math.min(30, (H - 62 - top - hh) / Math.max(rows.length, 1));
    const cols = [{ t: 'ลำดับ', w: 48, v: r => r.no }, { t: 'ชื่อ', w: 140, left: true, bold: true, v: r => r.name }, { t: 'รวม', w: 52, bold: true, v: r => r.items.length }]
      .concat(p.shifts.map(d => ({ t: d.name, w: 68, v: r => r.items.filter(i => i.shift === d.id).length })))
      .concat(p.locs.length > 1 ? p.locs.map(l => ({ t: T.locShort(l), w: 72, v: r => r.items.filter(i => i.loc === l).length })) : []);
    cols.push({ t: 'วันที่มีเวร', w: W - M * 2 - cols.reduce((n, c) => n + c.w, 0), left: true, shrink: true, v: r => r.items.map(i => +i.date.slice(8)).join(', ') || '–' });
    const h = hh + rh * rows.length;
    g.save(); box(g, M, top, W - M * 2, h, 10); g.clip();
    g.fillStyle = C.ink; g.fillRect(M, top, W - M * 2, hh);
    rows.forEach((r, i) => { g.fillStyle = i % 2 ? '#F8F8F9' : '#fff'; g.fillRect(M, top + hh + rh * i, W - M * 2, rh); });
    const shrink = (s, w) => { font(g, 12.5); return Math.max(8.5, Math.min(12.5, 12.5 * w / g.measureText(s).width)); };
    let x = M;
    cols.forEach(c => {
      const at = c.left ? x + 12 : x + c.w / 2, align = c.left ? 'left' : 'center';
      text(g, c.t, at, top + 20, { size: 12, weight: 600, fam: HEAD, color: '#fff', align, max: c.w - 8 });
      rows.forEach((r, i) => text(g, c.v(r), at, top + hh + rh * (i + .5) + 4.5, { size: c.shrink ? shrink(c.v(r), c.w - 20) : 12.5, weight: c.bold ? 600 : 400, color: c.t === 'รวม' ? C.red : C.ink, align, max: c.w - 14 }));
      x += c.w;
    });
    g.restore();
    box(g, M, top, W - M * 2, h, 10, null, '#C9CDD4', 1);
    legend(g, p, H - 46);
  }

  /* ---------- ประกอบไฟล์ PDF ---------- */
  function draw(p, logos, no, total, scale) {
    const c = document.createElement('canvas'); c.width = Math.round(W * scale); c.height = Math.round(H * scale);
    const g = c.getContext('2d'); g.scale(scale, scale);
    frame(g, p, logos, no, total); (p.rows ? summaryPage : calendarPage)(g, p);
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
  function dialog({ heading, choices, choice, summary, make }) {
    const m = U.modal(`<div class="flex between mb-2" style="flex-wrap:nowrap"><h3 class="mb-0">${U.esc(heading)}</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
      ${choices ? `<div class="seg mb-2" role="radiogroup" aria-label="ตารางที่ต้องการ">${choices.map(([v, t]) => `<label><input type="radio" name="pdfWhat" value="${v}" ${v === choice ? 'checked' : ''}>${U.esc(t)}</label>`).join('')}</div>` : ''}
      ${summary ? '<label class="switch mb-2"><input type="checkbox" id="pdfSum" checked><span></span>แนบหน้าสรุปจำนวนเวรต่อคน</label>' : ''}
      <div class="pdf-view" id="pdfView" tabindex="0" aria-label="ตัวอย่างหน้ากระดาษ"></div>
      <div class="flex between mt-2"><small class="muted" id="pdfInfo"></small><div class="flex">
        <button class="btn btn-ghost" id="pdfShare" hidden>${U.icon('send')} แชร์</button>
        <button class="btn" id="pdfSave">${U.icon('download')} ดาวน์โหลด PDF</button></div></div>`);
    m.classList.add('pdf-modal');
    const view = U.$('#pdfView', m), btns = [U.$('#pdfSave', m), U.$('#pdfShare', m)];
    const fail = (e) => U.toast(e && e.message || 'สร้าง PDF ไม่สำเร็จ ลองอีกครั้ง', true);
    const current = () => make((U.$('[name=pdfWhat]:checked', m) || {}).value, !!(U.$('#pdfSum', m) || {}).checked);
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

  /* แปลงเป็นหน้าสรุป (แบ่งหน้าละไม่เกิน PER คน) */
  const summaries = (page, people) => {
    const all = people.map((x, i) => ({ no: i + 1, name: x.name, items: page.items.filter(s => s.who === x.id).sort((a, b) => a.date.localeCompare(b.date)) })), out = [];
    for (let i = 0; i < all.length; i += PER) out.push(Object.assign({}, page, { sub: 'สรุปจำนวนเวรต่อคน · ' + page.sub, rows: all.slice(i, i + PER) }));
    return out;
  };

  function staff(ym, { pos, admin, mine } = {}) {
    const r = S.roster(ym); if (!r || (!admin && r.status !== 'confirmed')) return U.toast('ยังไม่มีตารางเวรที่ยืนยันแล้ว', true);
    const swapped = S.swappedShiftIds(), me = S.currentUser().id;
    const page = (p, only) => {
      const list = r.shifts.filter(s => s.position === p && (only ? s.userId === me : admin || s.userId)).sort((a, b) => S.shiftOrder(a) - S.shiftOrder(b));
      const items = list.map(s => ({ date: s.date, shift: S.shiftDef(s).id, loc: s.location, who: s.userId, name: only ? `${S.shiftDef(s).name} ${S.shiftDef(s).start}` : s.userId ? S.chatName(s.userId) : '', swapped: swapped.has(s.id) }));
      return { ym, title: only ? `ตารางเวรของ ${S.chatName(me)}` : 'ตารางเวรนิสิตช่วยงาน', sub: `ฝ่าย${T.posTh(p)} · ศูนย์กีฬาสิรินธร มศว`, draft: r.status === 'draft', confirmedAt: r.confirmedAt, items,
        shifts: S.shiftDefs().filter(d => items.some(i => i.shift === d.id)), locs: LOCATIONS.map(l => l.id).filter(l => items.some(i => i.loc === l)), shiftName: (id) => S.shiftDef(id).name, isOn: (d) => S.isWorkDay(d) };
    };
    const people = (pg, p) => { const ids = S.staffOf(p).map(a => a.userId); return [...new Set(ids.concat(pg.items.map(i => i.who).filter(Boolean)))].map(id => ({ id, name: S.chatName(id) })); };
    const own = !admin && S.posOfUser(me) === pos;
    dialog({
      heading: `ตารางเวร${T.thMonth(ym)}`, summary: !!admin,
      choices: admin ? [['one', `ฝ่าย${T.posTh(pos)}`], ['all', 'ทุกฝ่าย']] : own ? [['one', `ทั้งฝ่าย${T.posTh(pos)}`], ['mine', 'เฉพาะเวรของฉัน']] : null, choice: mine && own ? 'mine' : 'one',
      make(what, sum) {
        const list = what === 'all' ? POSITIONS.map(p => p.id).filter(p => r.shifts.some(s => s.position === p)) : [pos];
        return { name: `ตารางเวรนิสิตช่วยงาน ${what === 'all' ? 'ทุกฝ่าย' : what === 'mine' ? 'ของฉัน' : T.posTh(pos)} ${T.thMonth(ym)}`,
          pages: (list.length ? list : [pos]).flatMap(p => { const pg = page(p, what === 'mine'); return [pg].concat(sum ? summaries(pg, people(pg, p)) : []); }) };
      }
    });
  }

  function sci(ym) {
    const r = S.sciRoster(ym); if (!r) return U.toast('ยังไม่มีตารางเวรเดือนนี้', true);
    const defs = S.sciShifts(), ord = (s) => defs.findIndex(d => d.id === s.shift);
    const items = r.shifts.slice().sort((a, b) => ord(a) - ord(b)).map(s => ({ date: s.date, shift: s.shift, who: s.who, name: s.who ? S.sciName(s.who) : '' }));
    const page = { ym, title: 'ตารางเวรนักวิทยาศาสตร์การกีฬา', sub: 'ดูแลทุกพื้นที่ · ศูนย์กีฬาสิรินธร มศว', draft: r.status === 'draft', confirmedAt: r.confirmedAt, items, locs: [],
      shifts: defs.filter(d => items.some(i => i.shift === d.id)), shiftName: (id) => S.sciShift(id).name, isOn: (d) => S.sciNeeds(d).length > 0 };
    const ids = [...new Set(S.sciActive().map(x => x.id).concat(items.map(i => i.who).filter(Boolean)))];
    dialog({ heading: `ตารางเวรนักวิทย์ ${T.thMonth(ym)}`, summary: true,
      make: (_, sum) => ({ name: `ตารางเวรนักวิทยาศาสตร์การกีฬา ${T.thMonth(ym)}`, pages: [page].concat(sum ? summaries(page, ids.map(id => ({ id, name: S.sciName(id) }))) : []) }) });
  }

  window.RosterPDF = { staff, sci, build, _draw: draw };
})();
