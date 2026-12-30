/* CORE: ตารางเวรนักวิทยาศาสตร์การกีฬา (พี่ ๆ นักวิทย์)
   เหมือนตารางเวรนิสิต แต่ไม่ระบุจุดปฏิบัติงาน เพราะดูแลทุกพื้นที่ · ใช้วันหยุดชุดเดียวกัน
   ตั้งได้ว่าใครไม่สะดวกวันไหน: ประจำสัปดาห์ (offDays) หรือเฉพาะวันที่ (offDates)
   ข้อมูล: work.sci = { shifts, members, others } · work.sciRoster['YYYY-MM'] = { status, shifts: [{ id, date, shift, who }] } — เห็นเฉพาะเจ้าหน้าที่ */
defineCoreModule(['saveSciShifts', 'saveSciMember', 'removeSciMember', 'saveSciContact', 'removeSciContact', 'generateSciRoster', 'setSciDuty', 'addSciDuty', 'removeSciDuty', 'confirmSciRoster', 'unlockSciRoster'], function (S, ctx, api) {
  const U = CoreUtil, need = U.need;
  const W = () => ctx.db().work;
  const cfg = () => { const c = (W().sci ||= {}); c.members ||= []; return c; };
  const months = () => (W().sciRoster ||= {});
  const needAdmin = () => need(ctx.user()?.role === 'admin', 'เฉพาะเจ้าหน้าที่เท่านั้น');
  const DATE = /^\d{4}-\d{2}-\d{2}$/, YM = /^\d{4}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  const validDate = (d) => DATE.test(d) && !isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
  const find = (id) => cfg().members.find(m => m.id === id);
  const month = (ym) => { const r = months()[ym]; need(r, 'ไม่พบตารางเวรเดือนนี้'); return r; };
  const dayBefore = (d) => U.dateKey(Date.parse(d + 'T12:00:00Z') - 864e5);

  /* แจ้งพี่ที่มีบัญชีในระบบ (คนที่เพิ่มแค่ชื่อจะไม่มีแจ้งเตือน) */
  const tell = (who, n) => { const m = find(who), u = m && m.userId && ctx.db().users.find(x => x.id === m.userId && x.role === 'admin'); if (u) S._notify(u.id, Object.assign({ kind: 'roster' }, n)); return u || null; };
  /* แก้ตารางที่ยืนยันแล้ว → แจ้งเฉพาะคนที่เวรเปลี่ยน */
  const changed = (r, ym, date, shift, from, to) => {
    r.editedAt = ctx.now();
    if (r.status !== 'confirmed' || from === to || date < U.dateKey(ctx.now())) return;
    const label = `${U.thDate(date)} · ${S.sciShiftLabel(shift)}`, link = '#/admin/sci/' + ym;
    if (from) tell(from, { title: 'เวรของคุณมีการเปลี่ยนแปลง', body: `ไม่ต้องอยู่เวร ${label}${to ? ` แล้ว (${S.sciName(to)} อยู่แทน)` : ' แล้ว'}`, link });
    if (to) tell(to, { title: 'คุณได้รับเวรเพิ่ม', body: label, link });
  };

  api({
    /* ---------- ตั้งค่า ---------- */
    /* กะ: need[0..6] = จำนวนคนในแต่ละวันของสัปดาห์ (0 = อาทิตย์) · ยังไม่ตั้ง → ใช้กะเดียวกับนิสิต กะละ 1 คน */
    sciShifts: () => cfg().shifts || S.shiftDefs().map(d => ({ id: d.id, name: d.name, start: d.start, end: d.end, on: true, need: [0, 1, 2, 3, 4, 5, 6].map(wd => S.shiftDays(d).includes(wd) ? 1 : 0) })),
    sciShift: (id) => S.sciShifts().find(x => x.id === id) || { id, name: 'กะ', start: '', end: '', need: [] },
    sciShiftLabel: (id) => { const d = S.sciShift(id); return `${d.name} ${d.start}–${d.end} น.`; },
    /* กะที่ต้องมีคนในวันนั้น */
    sciNeeds: (date) => W().holidays[date] ? [] : S.sciShifts().filter(d => d.on !== false && +d.need[U.weekday(date)] > 0).map(d => ({ shift: d.id, n: +d.need[U.weekday(date)] })),
    saveSciShifts(list) {
      needAdmin();
      need(Array.isArray(list) && list.length, 'ข้อมูลกะไม่ถูกต้อง');
      const cur = S.sciShifts();
      const out = cur.map(d => {
        const x = list.find(y => y && y.id === d.id) || d;
        const name = String(x.name || '').trim().slice(0, 30), on = x.on !== false;
        need(name, 'กรุณาระบุชื่อกะ');
        need(TIME.test(x.start) && TIME.test(x.end) && x.end > x.start, `${name}: เวลาเลิกงานต้องหลังเวลาเริ่มงาน`);
        return { id: d.id, name, start: x.start, end: x.end, on, need: [0, 1, 2, 3, 4, 5, 6].map(i => Math.max(0, Math.min(5, Math.round(+(x.need || [])[i] || 0)))) };
      });
      need(out.some(d => d.on && d.need.some(n => n > 0)), 'ต้องมีเวรอย่างน้อย 1 กะ ใน 1 วันของสัปดาห์');
      cfg().shifts = out;
    },

    /* ---------- รายชื่อพี่นักวิทย์ + วันที่ไม่สะดวก ---------- */
    sciMembers: () => cfg().members.filter(m => !m.removed),
    sciActive: () => cfg().members.filter(m => !m.removed && m.active !== false && !S.sciBlocked(m.id)),
    /* ผูกบัญชีไว้ แต่บัญชีถูกระงับ/ลบแล้ว → ไม่จัดเวรให้ */
    sciBlocked: (id) => { const m = find(id); return !!(m && m.userId && !ctx.db().users.some(u => u.id === m.userId && u.role === 'admin')); },
    /* หัวหน้างานและผู้บริหารไม่ต้องอยู่เวร — ไม่ให้เลือกเข้ารายชื่อ (ดูจากตำแหน่งในบัญชี) */
    sciExempt: (u) => /^\s*(หัวหน้า|รองผู้อำนวยการ|ผู้อำนวยการ)/.test(u && u.title || ''),
    /* เวรตั้งแต่วันนี้ที่ตรงกับวันที่ไม่สะดวก */
    sciClashes: (id) => Object.values(months()).flatMap(r => r.shifts).filter(s => s.who === id && s.date >= U.dateKey(ctx.now()) && S.sciOff(id, s.date)).map(s => s.date).sort(),
    sciMember: (id) => find(id) || null,
    sciName(id) {
      const m = find(id); if (!m) return 'ไม่พบชื่อ';
      if (m.name) return m.name;
      const u = ctx.db().users.find(x => x.id === m.userId); if (!u) return m.snap || 'ไม่พบชื่อ';
      const n = S.chatName(u.id); return n === 'พี่แอดมิน' ? u.name || n : n;
    },
    /* ชื่อจริงสำหรับเอกสาร: ชื่อจริงที่ใส่ไว้ → บัญชีที่ผูก → บัญชีเจ้าหน้าที่ที่ชื่อเล่นหรือชื่อจริงตรงกันคนเดียว · '' = ไม่รู้ชื่อจริง */
    _sciReal(id) {
      const m = find(id); if (!m) return '';
      const one = (s) => U.nameParts(s)[0], typed = one(m.name), users = ctx.db().users;
      if (one(m.realName)) return one(m.realName);
      if (m.userId) return one((users.find(x => x.id === m.userId) || {}).name || m.snap);
      const hit = typed ? users.filter(x => x.role === 'admin' && one(x.name) && (one(x.nickname) === typed || one(x.name) === typed)) : [];
      return hit.length === 1 ? one(hit[0].name) : '';
    },
    sciRealName: (id) => S._sciReal(id) || U.nameParts(S.sciName(id))[0] || S.sciName(id),
    /* คนที่ระบบยังไม่รู้ชื่อจริง (พิมพ์ชื่อไว้เอง ไม่ตรงกับบัญชีไหน) */
    sciNoReal: () => S.sciActive().filter(m => !S._sciReal(m.id)),
    /* เบอร์ติดต่อเวลาเกิดเหตุ (แสดงในไฟล์ PDF ตารางเวร) — นิสิตช่วยงานได้รับเฉพาะ contacts ที่เซิร์ฟเวอร์ตัดมาให้ ไม่เห็นวันที่ไม่สะดวกหรือหมายเหตุ */
    sciContacts: () => (W().sci && W().sci.contacts) || (() => {
      const duty = S.sciActive().filter(m => m.phone).map(m => ({ id: m.id, name: S.sciRealName(m.id), phone: m.phone }));
      return S.sciOthers().filter(c => !duty.some(d => d.phone === c.phone)).map(c => ({ id: c.id, name: U.nameParts(c.name)[0] ? U.nameParts(c.name).join(' ').trim() : c.name, phone: c.phone, role: c.role })).concat(duty);
    })(),
    /* เบอร์ติดต่ออื่นที่ไม่อยู่เวร เช่น หัวหน้างาน — ขึ้นในไฟล์ PDF แต่ไม่ถูกจัดเวร */
    sciOthers: () => cfg().others || [],
    saveSciContact(p) {
      needAdmin();
      need(p && typeof p === 'object', 'ข้อมูลไม่ถูกต้อง');
      const c = cfg(), list = (c.others ||= []), old = p.id ? list.find(x => x.id === p.id) : null;
      need(!p.id || old, 'ไม่พบเบอร์ติดต่อนี้');
      const tidy = (s, n) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, n);
      const rec = { name: tidy(p.name, 40), role: tidy(p.role, 30), phone: String(p.phone || '').replace(/[-\s]/g, '') };
      need(rec.name.length >= 2, 'กรุณาใส่ชื่อ');
      need(/^0\d{8,9}$/.test(rec.phone), 'เบอร์โทรศัพท์ไม่ถูกต้อง (9–10 หลัก ขึ้นต้นด้วย 0)');
      need(!list.some(x => x !== old && x.phone === rec.phone), 'มีเบอร์นี้อยู่แล้ว');
      if (old) return Object.assign(old, rec);
      need(list.length < 5, 'เพิ่มได้ไม่เกิน 5 เบอร์');
      const add = Object.assign({ id: ctx.uid() }, rec);
      list.push(add);
      return add;
    },
    removeSciContact(id) { needAdmin(); const c = cfg(); need((c.others || []).some(x => x.id === id), 'ไม่พบเบอร์ติดต่อนี้'); c.others = c.others.filter(x => x.id !== id); },
    sciMine: (userId) => (cfg().members.find(m => m.userId === userId && !m.removed) || {}).id || null,
    /* เหตุผลที่อยู่เวรวันนั้นไม่ได้ ('' = สะดวก) */
    sciOff(id, date) {
      return S._offReason(find(id), date);
    },
    saveSciMember(p) {
      needAdmin();
      need(p && typeof p === 'object', 'ข้อมูลไม่ถูกต้อง');
      const c = cfg(), old = p.id ? find(p.id) : null;
      need(!p.id || (old && !old.removed), 'ไม่พบรายชื่อนี้');
      const m = Object.assign({ userId: null, name: '', offDays: [], offDates: [], note: '', active: true }, old, p);
      const userId = m.userId ? String(m.userId) : null, name = String(m.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      need(!userId || ctx.db().users.some(u => u.id === userId && (u.role === 'admin' || (old && old.userId === userId))), 'ไม่พบบัญชีเจ้าหน้าที่');
      need(!userId || (old && old.userId === userId) || !S.sciExempt(ctx.db().users.find(u => u.id === userId)), 'หัวหน้างานและผู้บริหารไม่ต้องอยู่เวร');
      need(userId || name.length >= 2, 'กรุณาใส่ชื่อ หรือเลือกบัญชีเจ้าหน้าที่');
      need(!userId || !c.members.some(x => !x.removed && x.userId === userId && x !== old), 'เจ้าหน้าที่คนนี้อยู่ในรายชื่อแล้ว');
      need(userId || !c.members.some(x => !x.removed && !x.userId && x.name === name && x !== old), 'มีชื่อนี้ในรายชื่อแล้ว');
      const { offDays, offDates } = S._cleanOff(m);
      const rec = { userId, name, offDays, offDates, note: String(m.note || '').trim().slice(0, 120), active: m.active !== false };
      if (m.phone !== undefined) {
        rec.phone = String(m.phone || '').replace(/[-\s]/g, '');
        need(!rec.phone || /^0\d{8,9}$/.test(rec.phone), 'เบอร์โทรศัพท์ไม่ถูกต้อง (9–10 หลัก ขึ้นต้นด้วย 0)');
      }
      if (m.realName !== undefined) rec.realName = String(m.realName || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      const u = userId && ctx.db().users.find(x => x.id === userId);
      if (u) rec.snap = u.name || S.chatName(u.id);   // กันชื่อหายเมื่อบัญชีถูกลบ
      if (old) return Object.assign(old, rec);
      need(S.sciMembers().length < 30, 'เพิ่มได้ไม่เกิน 30 คน');
      const add = Object.assign({ id: ctx.uid() }, rec);
      c.members.push(add);
      return add;
    },
    /* เอาออกจากรายชื่อ: เวรตั้งแต่วันนี้เป็นต้นไปกลายเป็นช่องว่าง · เวรที่ผ่านมาแล้วยังแสดงชื่อเดิม */
    removeSciMember(id) {
      needAdmin();
      const m = find(id); need(m && !m.removed, 'ไม่พบรายชื่อนี้');
      const today = U.dateKey(ctx.now()); let cleared = 0, used = false;
      Object.values(months()).forEach(r => r.shifts.forEach(s => { if (s.who !== id) return; if (s.date >= today) { s.who = ''; cleared++; } else used = true; }));
      if (used) Object.assign(m, { name: S.sciName(id), removed: true, active: false, offDays: [], offDates: [], phone: '' });
      else cfg().members = cfg().members.filter(x => x !== m);
      return { cleared };
    },

    /* ---------- ตารางเวร ---------- */
    sciRoster: (ym) => months()[ym] || null,
    /* จัดเวร: คนเวรน้อยสุดก่อน → เคยอยู่กะนี้น้อยกว่า → ไม่ติดกันหลายวัน แล้วเกลี่ยให้ต่างกันไม่เกิน 1 เวรเท่าที่วันสะดวกเอื้อ */
    _generateSci(ym) {
      let seed = ym.split('-').reduce((a, b) => a * 31 + +b, 11);
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const P = S.sciActive().map(m => ({ id: m.id, total: 0, per: {}, last: '', tie: rnd() })), out = [];
      const free = (id, date) => !S.sciOff(id, date) && !out.some(s => s.date === date && s.who === id);
      U.monthDates(ym).forEach(date => S.sciNeeds(date).forEach(({ shift, n }) => {
        const prev = dayBefore(date);
        for (let i = 0; i < n; i++) {
          const p = P.filter(x => free(x.id, date)).sort((a, b) => a.total - b.total || (a.per[shift] || 0) - (b.per[shift] || 0) || (a.last === prev) - (b.last === prev) || a.tie - b.tie)[0];
          out.push({ id: ctx.uid(), date, shift, who: p ? p.id : '' });
          if (p) { p.total++; p.per[shift] = (p.per[shift] || 0) + 1; p.last = date; p.tie = rnd(); }
        }
      }));
      return S._evenOut(out, P.map(p => p.id), 'who', free);   // เกลี่ยให้เท่ากันที่สุดเท่าที่วันสะดวกเอื้อ
    },
    generateSciRoster(ym) {
      needAdmin();
      need(YM.test(ym) && +ym.slice(5) >= 1 && +ym.slice(5) <= 12, 'เดือนไม่ถูกต้อง');
      const r = months()[ym];
      need(!r || r.status !== 'confirmed', 'เดือนนี้ยืนยันเวรแล้ว ต้องปลดล็อกก่อน');
      need(S.sciActive().length, 'ยังไม่มีรายชื่อพี่นักวิทย์ — เพิ่มรายชื่อที่หน้าตั้งค่าก่อน');
      return months()[ym] = { status: 'draft', generatedAt: ctx.now(), shifts: S._generateSci(ym) };
    },
    /* เปลี่ยนคนได้ทั้งฉบับร่างและที่ยืนยันแล้ว (ยืนยันแล้ว = แจ้งเฉพาะคนที่เวรเปลี่ยน) */
    setSciDuty(ym, id, who) {
      needAdmin();
      const r = month(ym), s = r.shifts.find(x => x.id === id), from = s && s.who;
      need(s, 'ไม่พบเวร');
      who = String(who || '');
      need(!who || (find(who) && !find(who).removed), 'ไม่พบรายชื่อนี้');
      need(!who || !r.shifts.some(x => x !== s && x.date === s.date && x.who === who), `${who ? S.sciName(who) : ''} มีเวรวันนี้อยู่แล้ว`);
      s.who = who;
      changed(r, ym, s.date, s.shift, from, who);
    },
    addSciDuty(ym, date, shift) {
      needAdmin();
      const r = month(ym);
      need(validDate(date) && date.slice(0, 7) === ym, 'วันที่ไม่ถูกต้อง');
      need(S.sciShifts().some(d => d.id === shift), 'ไม่พบกะนี้');
      need(r.shifts.filter(s => s.date === date).length < 12, 'เพิ่มได้ไม่เกิน 12 ช่องต่อวัน');
      r.shifts.push({ id: ctx.uid(), date, shift, who: '' });
      r.editedAt = ctx.now();
    },
    removeSciDuty(ym, id) {
      needAdmin();
      const r = month(ym), s = r.shifts.find(x => x.id === id);
      need(s, 'ไม่พบเวร');
      r.shifts = r.shifts.filter(x => x !== s);
      changed(r, ym, s.date, s.shift, s.who, '');
    },
    /* จุดที่ควรตรวจ */
    sciIssues(ym) {
      const r = months()[ym]; if (!r) return [];
      const out = [], day = (s) => `วันที่ ${+s.date.slice(8)}`;
      const list = r.shifts.slice().sort((a, b) => a.date.localeCompare(b.date));
      list.forEach(s => {
        if (W().holidays[s.date]) out.push({ id: s.id, text: `${day(s)} เป็นวันหยุด (${W().holidays[s.date].name}) แต่ยังมีช่องเวร` });
        if (!s.who) { out.push({ id: s.id, text: `${day(s)} ${S.sciShift(s.shift).name} ยังไม่มีคนอยู่เวร` }); return; }
        const m = find(s.who), off = S.sciOff(s.who, s.date);
        if (off) out.push({ id: s.id, text: `${S.sciName(s.who)} มีเวร${day(s)} แต่${off}` });
        if (m && m.active === false && !m.removed) out.push({ id: s.id, text: `${S.sciName(s.who)} พักเวรอยู่ แต่มีเวร${day(s)}` });
        else if (m && !m.removed && S.sciBlocked(m.id)) out.push({ id: s.id, text: `บัญชีของ${S.sciName(s.who)}ถูกระงับ แต่มีเวร${day(s)}` });
      });
      // ต้องมีคนตามที่ตั้งไว้ แต่ในตารางไม่มีช่องเวร (เช่น เปลี่ยนตั้งค่าหลังสร้างตาราง)
      U.monthDates(ym).forEach(date => S.sciNeeds(date).forEach(({ shift, n }) => { const have = r.shifts.filter(s => s.date === date && s.shift === shift).length; if (have < n) out.push({ text: `วันที่ ${+date.slice(8)} ${S.sciShift(shift).name} มี ${have} ช่อง จากที่ตั้งไว้ ${n} คน` }); }));
      const v = S.sciActive().map(m => r.shifts.filter(s => s.who === m.id).length);
      if (v.length > 1 && Math.max(...v) - Math.min(...v) > 1) out.push({ text: `จำนวนเวรต่อคนต่างกัน ${Math.min(...v)}–${Math.max(...v)} เวร (อาจเป็นเพราะวันที่ไม่สะดวก)` });
      return out;
    },
    confirmSciRoster(ym) {
      needAdmin();
      const r = month(ym);
      need(r.status === 'draft', 'ตารางเดือนนี้ยืนยันแล้ว');
      Object.assign(r, { status: 'confirmed', confirmedAt: ctx.now(), confirmedBy: ctx.user().id });
      let told = 0;
      S.sciActive().forEach(m => {
        const mine = r.shifts.filter(s => s.who === m.id).sort((a, b) => a.date.localeCompare(b.date)), title = `ตารางเวรนักวิทย์เดือน${U.thMonth(ym)} ยืนยันแล้ว`, link = '#/admin/sci/' + ym;
        const u = tell(m.id, { title, body: `คุณมีเวร ${mine.length} วัน`, link });
        if (!u) return;
        told++;
        S._email(u.id, `[ศูนย์กีฬาสิรินธร] ตารางเวรนักวิทย์เดือน${U.thMonth(ym)}`, `${title} คุณมีเวร ${mine.length} วัน`, 'roster', {
          table: { title: `เวรของคุณ เดือน${U.thMonth(ym)}`, head: ['วันที่', 'กะ / เวลา'], rows: mine.map(s => [U.thDate(s.date, { weekday: 'short', day: 'numeric', month: 'short' }), S.sciShiftLabel(s.shift)]) }, link, button: 'ดูตารางเวรในระบบ' });
      });
      return { told };
    },
    unlockSciRoster(ym) { needAdmin(); const r = month(ym); r.status = 'draft'; r.unlockedAt = ctx.now(); },
    /* แจ้งเวรวันนี้ — เรียกจาก runDailyReminders (ครั้งเดียวต่อเวร) */
    _sciRemind(today, now) {
      const r = months()[today.slice(0, 7)], w = W(); let n = 0;
      if (!r || r.status !== 'confirmed' || w.holidays[today]) return 0;
      r.shifts.filter(s => s.date === today && s.who).forEach(s => {
        const key = `${today}:sci:${s.id}`; if (w.reminded[key]) return;
        const d = S.sciShift(s.shift), body = `วันนี้ (${U.thDate(today)}) คุณมีเวร${d.name} เวลา ${d.start}–${d.end} น. ดูแลทุกพื้นที่`;
        const u = tell(s.who, { kind: 'shift', title: `วันนี้คุณมีเวร${d.name} ${d.start} น.`, body, link: '#/admin/sci' });
        if (!u) return;
        w.reminded[key] = now;
        S._email(u.id, `[ศูนย์กีฬาสิรินธร] แจ้งเวรวันนี้ — ${d.name} ${d.start} น.`, body, 'daily', { link: '#/admin/sci', button: 'ดูตารางเวร' });
        n++;
      });
      return n;
    }
  });
});
