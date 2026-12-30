/* CORE: ลบนิสิตช่วยงาน / ผู้สมัคร (แอดมินเท่านั้น) — 2 แบบ
   - 'keep'  ลบบัญชีแต่เก็บประวัติ: ลบอีเมล รหัสผ่าน เอกสาร ใบหน้า ข้อมูลติดต่อ เวรที่ยังไม่ถึง/ฉบับร่าง
             แต่เก็บชื่อ + รหัสนิสิต + ประวัติลงเวลา + ใบประกาศ ไว้ใน timesheet และรายงาน
             (บัญชีกลายเป็น role 'removed' · ใบสมัครเป็น "สิ้นสุดการทำงาน" + removedAt — ไม่แสดงในรายชื่อผู้สมัคร)
   - 'purge' ลบถาวรทุกอย่าง: บัญชี ใบสมัคร เอกสาร ใบหน้า เวรทั้งหมด ประวัติลงเวลา ใบประกาศ แลกเวร แจ้งเตือน อีเมล ข้อความแชท
   ไม่ลบ: รายงานเหตุ (เป็นบันทึกความปลอดภัยของศูนย์) · ข้อมูลในชีต archive_* (ข้อมูลเก่าที่ย้ายออกแล้ว)
   ไฟล์ใน Google Drive ที่ไม่มีใครอ้างถึงแล้วถูกย้ายไปถังขยะโดย server (gas/Api.js) */
defineCoreModule(['deleteMember'], function (S, ctx, api) {
  const U = CoreUtil, need = U.need;
  const db = () => ctx.db();
  const W = () => db().work;
  const me = () => ctx.user();

  /* สรุปข้อมูลที่จะถูกลบ (ใช้แสดงก่อนยืนยัน) */
  function footprint(userId) {
    const w = W(), today = U.dateKey(ctx.now());
    const shifts = Object.values(w.roster || {}).flatMap(r => r.shifts.map(s => ({ s, r }))).filter(x => x.s.userId === userId);
    const upcoming = shifts.filter(x => x.r.status !== 'confirmed' || x.s.date >= today).length;
    return {
      attendance: (w.attendance || []).filter(r => r.userId === userId).length,
      certs: (w.certs || []).filter(c => c.userId === userId).length,
      shifts: shifts.length, upcomingShifts: upcoming,
      face: !!(w.faces || {})[userId],
      jobs: (w.jobs || []).filter(j => j.takers.some(t => t.userId === userId)).length,
      messages: Object.values(db().chats || {}).reduce((n, c) => n + c.messages.filter(m => m.userId === userId).length, 0),
      incidents: (w.incidents || []).filter(x => x.userId === userId).length
    };
  }

  api({
    memberFootprint(appId) {
      const a = S.app(appId);
      return a ? footprint(a.userId) : null;
    },
    isRemoved: (a) => !!(a && a.removedAt),

    deleteMember(appId, mode) {
      need(me()?.role === 'admin', 'เฉพาะเจ้าหน้าที่เท่านั้น');
      need(mode === 'keep' || mode === 'purge', 'เลือกรูปแบบการลบ');
      const a = S.app(appId);
      need(a, 'ไม่พบข้อมูลนิสิต');
      const uid = a.userId, d = db(), w = W(), u = d.users.find(x => x.id === uid);
      need(!u || (u.role !== 'admin' && u.role !== 'officer_pending' && u.role !== 'officer_disabled'), 'ลบบัญชีเจ้าหน้าที่จากหน้านี้ไม่ได้');
      if (mode === 'keep') need(!a.removedAt, 'ลบบัญชีนี้ไปแล้ว');
      const name = (a.profile && a.profile.fullName) || S.chatName(uid);
      const today = U.dateKey(ctx.now());

      /* --- ทั้ง 2 แบบ --- */
      delete (w.faces || {})[uid];
      delete (w.staffOff || {})[uid];   // วันที่ไม่สะดวก
      w.notifications = (w.notifications || []).filter(n => n.userId !== uid);
      w.exits = (w.exits || []).filter(e => !(e.userId === uid && (mode === 'purge' || e.status === 'pending')));
      // เวร: ฉบับร่างทั้งหมด + ตารางที่ยืนยันแล้วตั้งแต่วันนี้ (purge = ทุกวัน)
      let removedShifts = 0;
      Object.values(w.roster || {}).forEach(r => {
        const n = r.shifts.length;
        r.shifts = r.shifts.filter(s => !(s.userId === uid && (mode === 'purge' || r.status !== 'confirmed' || s.date >= today)));
        removedShifts += n - r.shifts.length;
      });
      // แลกเวร: ประกาศของคนนี้ที่ยังเปิด (purge = ทั้งหมด) + ข้อเสนอของคนนี้
      w.swaps = (w.swaps || []).filter(x => !(x.userId === uid && (mode === 'purge' || S.swapState(x) === 'open')));
      w.swaps.forEach(x => { if (Array.isArray(x.offers)) x.offers = x.offers.filter(o => o.userId !== uid); });
      // งานเพิ่มเติมที่ยังไม่ถึง (purge = ทั้งหมด)
      (w.jobs || []).forEach(j => {
        const n = j.takers.length;
        j.takers = j.takers.filter(t => !(t.userId === uid && (mode === 'purge' || j.date >= today)));
        if (j.takers.length < n && j.status === 'full' && j.takers.length < j.slots) j.status = 'open';
      });
      if (d.chatReads) delete d.chatReads[uid];

      if (mode === 'keep') {
        /* บัญชี → ป้ายชื่อ (เข้าสู่ระบบไม่ได้ · อีเมล/รหัสนิสิตใช้สมัครใหม่ได้) */
        const idx = d.users.findIndex(x => x.id === uid);
        const stub = { id: uid, role: 'removed', nickname: u && u.nickname || '', removedAt: ctx.now(), removedBy: me().id, createdAt: u && u.createdAt || null };
        if (idx >= 0) d.users[idx] = stub; else d.users.push(stub);
        /* ใบสมัคร: เก็บเฉพาะข้อมูลที่ใช้ใน timesheet / ใบประกาศ */
        const p = a.profile || {};
        a.profile = { fullName: p.fullName || '', studentId: p.studentId || '', faculty: p.faculty || '', major: p.major || '', year: p.year || '', gender: '', lineId: '', phone: '', experience: '', skills: [], skillsOther: '', certText: '', position1: p.position1 || '', position2: '' };
        a.docs = { studentCard: [], idCard: [], bankBook: [], certificates: [] };
        a.resultPosition = a.resultPosition || p.position1 || '';
        a.adminNote = '';
        a.status = 'resigned';
        a.removedAt = ctx.now(); a.removedBy = me().id; a.updatedAt = ctx.now();
      } else {
        d.users = d.users.filter(x => x.id !== uid);
        d.applications = d.applications.filter(x => x.id !== a.id);
        w.attendance = (w.attendance || []).filter(r => r.userId !== uid);
        w.certs = (w.certs || []).filter(c => c.userId !== uid);
        w.outbox = (w.outbox || []).filter(m => m.userId !== uid);
        if (w.attSummary) delete w.attSummary[uid];
        Object.values(d.chats || {}).forEach(c => { c.messages = c.messages.filter(m => m.userId !== uid); });
      }
      return { name, mode, removedShifts };
    }
  });
});
