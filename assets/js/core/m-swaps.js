/* CORE: แลกเวรระหว่างนิสิตช่วยงาน (หลังประกาศตารางเวรแล้ว)
   1) เจ้าของเวรประกาศขอแลก (requestSwap) → เพื่อนในฝ่ายเดียวกันเห็น
   2) เพื่อนกดรับแลก (offerSwap) โดยเลือกเวรของตัวเองที่จะแลกคืน หรือรับแทนโดยไม่แลกคืน
   3) เจ้าของเวรยืนยัน (acceptSwap) → ระบบสลับชื่อในตารางทันที + เก็บประวัติ + แจ้งเตือนทุกฝ่ายและแอดมิน */
defineCoreModule(['requestSwap', 'cancelSwap', 'offerSwap', 'withdrawOffer', 'declineOffer', 'acceptSwap'], function (S, ctx, api) {
  const U = CoreUtil, need = U.need;
  const W = () => ctx.db().work;
  const me = () => ctx.user();
  const findShift = (id) => {
    for (const ym of Object.keys(W().roster)) { const r = W().roster[ym], s = r.shifts.find(x => x.id === id); if (s) return { ym, r, s }; }
    return null;
  };
  const upcoming = (s) => { const t = U.dateKey(ctx.now()); return s.date > t || (s.date === t && U.timeOf(ctx.now()) < S.shiftDef(s).start); };
  const busyOn = (userId, date, exceptId) => Object.values(W().roster).some(r => r.shifts.some(x => x.userId === userId && x.date === date && x.id !== exceptId));
  const findSwap = (id) => { const x = W().swaps.find(v => v.id === id); need(x, 'ไม่พบประกาศแลกเวร'); return x; };
  const label = (s) => `${U.thDate(s.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${S.shiftDef(s).name} · ${U.locShort(s.location)}`;
  const notify = (userId, title, body, ym) => S._notify(userId, { kind: 'swap', title, body, link: '#/work/roster/' + ym });

  /* ตรวจว่าข้อเสนอยังแลกได้จริง (เวรยังเป็นของเดิม ยังไม่ถึงวัน ไม่ชนวัน) */
  function check(x, o) {
    const a = findShift(x.shiftId);
    need(a && a.r.status === 'confirmed' && a.s.userId === x.userId && upcoming(a.s), 'เวรที่ประกาศแลกเปลี่ยนแปลงหรือผ่านไปแล้ว');
    need(S.posOfUser(o.userId) === x.position, 'แลกได้เฉพาะนิสิตในตำแหน่งเดียวกัน');
    need(!busyOn(o.userId, a.s.date, o.shiftId), `${S.chatName(o.userId)} มีเวรวันที่ ${+a.s.date.slice(8)} อยู่แล้ว`);
    let b = null;
    if (o.shiftId) {
      b = findShift(o.shiftId);
      need(b && b.r.status === 'confirmed' && b.s.userId === o.userId && b.s.position === x.position && upcoming(b.s), 'เวรที่เสนอแลกคืนเปลี่ยนแปลงหรือผ่านไปแล้ว');
      need(!busyOn(x.userId, b.s.date, x.shiftId), `${S.chatName(x.userId)} มีเวรวันที่ ${+b.s.date.slice(8)} อยู่แล้ว`);
    }
    return { a, b };
  }

  api({
    /* สถานะที่แสดงผล: open | done | cancelled | expired */
    swapState(x) {
      if (x.status !== 'open') return x.status;
      const a = findShift(x.shiftId);
      return a && a.s.userId === x.userId && upcoming(a.s) ? 'open' : 'expired';
    },
    swaps: () => W().swaps.slice().sort((a, b) => b.createdAt - a.createdAt),
    swapHistory: (ym) => W().swaps.filter(x => x.status === 'done' && (x.ym === ym || x.giveYm === ym)).sort((a, b) => b.closedAt - a.closedAt),
    swappedShiftIds() { const ids = new Set(); W().swaps.forEach(x => { if (x.status === 'done') { ids.add(x.shiftId); if (x.acceptedShiftId) ids.add(x.acceptedShiftId); } }); return ids; },
    /* เวรของฉันที่ยังมาไม่ถึง (ใช้เลือกแลกคืน) */
    myUpcomingShifts(userId) {
      return Object.entries(W().roster).filter(([, r]) => r.status === 'confirmed')
        .flatMap(([ym, r]) => r.shifts.filter(s => s.userId === userId && upcoming(s)).map(s => Object.assign({ ym }, s)))
        .sort((a, b) => a.date.localeCompare(b.date));
    },

    requestSwap(shiftId, note) {
      const u = me();
      need(S.isStaff(u), 'เฉพาะนิสิตช่วยงาน');
      const f = findShift(shiftId);
      need(f && f.r.status === 'confirmed' && f.s.userId === u.id, 'ไม่ใช่เวรของคุณ');
      need(upcoming(f.s), 'เวรนี้ถึงเวลาทำงานแล้ว แลกไม่ได้');
      need(!W().swaps.some(x => x.shiftId === shiftId && S.swapState(x) === 'open'), 'ประกาศขอแลกเวรนี้ไว้แล้ว');
      const x = { id: ctx.uid(), shiftId, ym: f.ym, date: f.s.date, shift: f.s.shift || 'afternoon', location: f.s.location, position: f.s.position, userId: u.id,
        note: String(note || '').trim().slice(0, 200), status: 'open', offers: [], createdAt: ctx.now() };
      W().swaps.push(x);
      S.staffOf(x.position).forEach(a => { if (a.userId !== u.id) notify(a.userId, `${S.chatName(u.id)} ขอแลกเวร`, `${label(f.s)}${x.note ? ' — ' + x.note : ''}`, x.ym); });
      S._postCard('pos-' + x.position, { kind: 'swap', ref: x.id, ym: x.ym, title: `ขอแลกเวร ${label(f.s)}`, text: `ฝ่าย${U.posTh(x.position)}${x.note ? ' · ' + x.note : ''}` });
      return x;
    },
    cancelSwap(id) {
      const x = findSwap(id);
      need(x.userId === me()?.id, 'ยกเลิกได้เฉพาะประกาศของตัวเอง');
      need(x.status === 'open', 'ประกาศนี้ปิดแล้ว');
      Object.assign(x, { status: 'cancelled', closedAt: ctx.now() });
      x.offers.forEach(o => notify(o.userId, `${S.chatName(x.userId)} ยกเลิกประกาศแลกเวร`, label(x), x.ym));
    },
    offerSwap(id, myShiftId) {
      const u = me(), x = findSwap(id);
      need(S.swapState(x) === 'open', 'ประกาศนี้ปิดแล้ว');
      need(x.userId !== u?.id, 'นี่คือประกาศของคุณเอง');
      need(!x.offers.some(o => o.userId === u.id), 'คุณเสนอรับแลกเวรนี้ไว้แล้ว');
      const o = { userId: u.id, shiftId: myShiftId || null, ts: ctx.now() };
      const { b } = check(x, o);
      x.offers.push(o);
      notify(x.userId, `${S.chatName(u.id)} ขอรับแลกเวร ${label(x)}`, b ? `แลกกับเวรของเขา ${label(b.s)} — เข้าไปกดยืนยัน` : 'รับเวรแทนโดยไม่แลกคืน — เข้าไปกดยืนยัน', x.ym);
    },
    withdrawOffer(id) {
      const u = me(), x = findSwap(id);
      need(x.status === 'open', 'ประกาศนี้ปิดแล้ว');
      x.offers = x.offers.filter(o => o.userId !== u?.id);
    },
    declineOffer(id, userId) {
      const x = findSwap(id);
      need(x.userId === me()?.id && x.status === 'open', 'ไม่มีสิทธิ์');
      x.offers = x.offers.filter(o => o.userId !== userId);
      notify(userId, `${S.chatName(x.userId)} ไม่รับข้อเสนอแลกเวร`, label(x), x.ym);
    },
    /* ทั้งสองฝ่ายยืนยัน → สลับเวรทันที */
    acceptSwap(id, userId) {
      const x = findSwap(id);
      need(x.userId === me()?.id, 'ยืนยันได้เฉพาะเจ้าของเวร');
      need(S.swapState(x) === 'open', 'ประกาศนี้ปิดหรือหมดเวลาแล้ว');
      const o = x.offers.find(v => v.userId === userId);
      need(o, 'ไม่พบข้อเสนอนี้');
      const { a, b } = check(x, o);
      a.s.userId = o.userId;
      if (b) b.s.userId = x.userId;
      Object.assign(x, { status: 'done', closedAt: ctx.now(), acceptedUserId: o.userId, acceptedShiftId: o.shiftId,
        giveYm: b ? b.ym : null, giveDate: b ? b.s.date : null, giveShift: b ? (b.s.shift || 'afternoon') : null, giveLocation: b ? b.s.location : null });
      // ประกาศ/ข้อเสนออื่นที่ใช้เวรเหล่านี้ไม่ถูกต้องแล้ว
      W().swaps.forEach(v => {
        if (v === x || v.status !== 'open') return;
        if (b && v.shiftId === b.s.id) Object.assign(v, { status: 'cancelled', closedAt: ctx.now() });
        v.offers = v.offers.filter(p => p.shiftId !== x.shiftId && !(b && p.shiftId === b.s.id));
      });
      // แจ้งผลแลกเวร: ใครแลกกับใคร วันไหน พื้นที่ไหน → ทั้งสองคน + แอดมินทุกคน
      const nA = S.chatName(x.userId), nB = S.chatName(o.userId);
      const day = (s) => U.thDate(s.date, { weekday: 'short', day: 'numeric', month: 'short' });
      const where = (s) => `${S.shiftLabel(s)} · ${U.locName(s.location)}`;
      const lines = [`${nB} ทำงานแทน ${day(a.s)} · ${where(a.s)}`];
      if (b) lines.push(`${nA} ทำงานแทน ${day(b.s)} · ${where(b.s)}`);
      const pair = b ? `${nA} ⇄ ${nB}` : `${nB} รับเวรแทน ${nA}`;
      const card = { title: `แลกเวรสำเร็จ — ฝ่าย${U.posTh(x.position)}`, rows: [['ผู้แลก', b ? `${nA} และ ${nB}` : `${nB} รับแทน ${nA}`],
        [`${nB} ทำงาน`, `${U.thDate(a.s.date)} · ${where(a.s)}`]].concat(b ? [[`${nA} ทำงาน`, `${U.thDate(b.s.date)} · ${where(b.s)}`]] : []) };
      const next30 = (uid) => S._shiftTable(uid, U.dateKey(ctx.now()), U.dateKey(ctx.now() + 30 * 864e5), 'เวรของคุณหลังแลก (30 วันข้างหน้า)');
      [x.userId, o.userId].forEach(uid => {
        notify(uid, `แลกเวรสำเร็จ: ${pair}`, lines.join('\n') + '\nตารางเวรอัปเดตแล้ว', x.ym);
        S._email(uid, `[ศูนย์กีฬาสิรินธร] แลกเวรสำเร็จ: ${pair}`, `การแลกเวรได้รับการยืนยันแล้ว และตารางเวรอัปเดตเรียบร้อย\n${lines.join('\n')}`, 'swap',
          { card, table: next30(uid), link: '#/work/roster/' + x.ym, button: 'ดูตารางเวร' });
      });
      x.offers.filter(p => p.userId !== o.userId).forEach(p => notify(p.userId, 'ประกาศแลกเวรปิดแล้ว', `${nA} แลกกับคนอื่นแล้ว: ${label(x)}`, x.ym));
      S._adminIds().forEach(id => {
        S._notify(id, { kind: 'swap', title: `แลกเวรสำเร็จ: ${pair} (ฝ่าย${U.posTh(x.position)})`, body: lines.join('\n'), link: '#/admin/roster/' + x.ym });
        S._email(id, `[ศูนย์กีฬาสิรินธร] แจ้งแลกเวร: ${pair}`, `นิสิตช่วยงานแลกเวรกันสำเร็จ ระบบอัปเดตตารางเวรให้แล้ว\n${lines.join('\n')}`, 'swap',
          { card, link: '#/admin/roster/' + x.ym, button: 'ดูตารางเวร' });
      });
    }
  });
});
