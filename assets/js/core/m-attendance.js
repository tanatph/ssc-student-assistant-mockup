/* CORE: ลงเวลาเข้า–ออกงาน (สแกนใบหน้า + GPS)
   ค่าที่ชี้ขาดคำนวณที่นี่ (เวลา, ระยะห่าง, ผลเทียบใบหน้า) — server ไม่เชื่อค่าที่ส่งมาจากเบราว์เซอร์
   ใบหน้า: เบราว์เซอร์สกัด descriptor (128 ค่า) ด้วย face-api แล้วส่งมา — สแกนครั้งแรกใช้เป็นใบหน้าอ้างอิง */
defineCoreModule(['checkIn', 'checkOut', 'resetFace', 'reviewScan'], function (S, ctx, api) {
  const U = CoreUtil, need = U.need;
  const W = () => ctx.db().work;
  const me = () => ctx.user();

  function evaluate(scan, userId) {
    const w = W().settings;
    const lat = +scan.lat, lng = +scan.lng;
    need(isFinite(lat) && isFinite(lng), 'ไม่มีข้อมูลตำแหน่ง GPS');
    const dist = U.distanceM(lat, lng, w.geo.lat, w.geo.lng);
    const inside = dist <= w.geo.radius;
    need(inside || w.allowOutside, `คุณอยู่นอกพื้นที่ศูนย์กีฬา (ห่าง ${dist.toLocaleString()} ม.) ไม่สามารถลงเวลาได้`);
    const ref = W().faces[userId];
    const desc = Array.isArray(scan.descriptor) && scan.descriptor.length === 128 ? scan.descriptor.map(Number) : null;
    let face;
    if (desc && !ref) { W().faces[userId] = { descriptor: desc, photo: scan.photo || null, ts: ctx.now() }; face = { matched: true, enrolled: true, distance: 0 }; }
    else if (desc && ref) { const d = U.euclid(desc, ref.descriptor); face = { matched: d < w.faceThreshold, distance: +d.toFixed(2), manual: !!scan.manual && d >= w.faceThreshold }; }
    else face = { matched: null, manual: true };
    const via = scan.via === 'selfie' || scan.via === 'live' ? scan.via : null;   // selfie = ถ่ายด้วยแอปกล้อง (ลิงก์ Apps Script), live = กล้องสด
    return { ts: ctx.now(), lat: +lat.toFixed(6), lng: +lng.toFixed(6), acc: Math.round(+scan.acc || 0), dist, inside, face, via, photo: scan.photo || null };
  }

  api({
    attendance: () => W().attendance,
    /* งานของผู้ใช้วันนี้: เวรตามตาราง + งานเพิ่มเติมที่รับไว้ */
    todayTasks(userId, date = U.dateKey(ctx.now())) {
      const t = S.myShifts(userId).filter(s => s.date === date).map(s => { const d = S.shiftDef(s);
        return { kind: 'shift', ref: s.id, shift: d.id, position: s.position, location: s.location, title: `${U.locName(s.location)} (${d.name})`, start: d.start, end: d.end, late: d.late }; });
      W().jobs.filter(j => j.date === date && j.takers.some(x => x.userId === userId)).forEach(j => t.push({ kind: 'job', ref: j.id, position: 'job', location: j.location, title: j.title, start: j.start, end: j.end }));
      return t.map(x => Object.assign(x, { record: W().attendance.find(r => r.userId === userId && r.ref === x.ref && r.date === date) || null }));
    },
    faceRef: (userId) => W().faces[userId] || null,
    /* สถานะการตรวจภาพของการสแกน 1 ครั้ง (rec.in หรือ rec.out)
       rejected/approved = แอดมินตรวจแล้ว, pending = ต้องตรวจ (ใบหน้าไม่ตรง/ส่งภาพเอง/ลงทะเบียนใบหน้าครั้งแรก), auto = ผ่านอัตโนมัติ */
    scanState(x) {
      if (!x) return null;
      if (x.review) return x.review.ok ? 'approved' : 'rejected';
      return !x.face || x.face.matched !== true || x.face.enrolled ? 'pending' : 'auto';
    },
    reviewScan(recId, part, ok, note) {
      const u = me();
      need(u && u.role === 'admin', 'เฉพาะเจ้าหน้าที่');
      need(part === 'in' || part === 'out', 'ข้อมูลไม่ถูกต้อง');
      const rec = W().attendance.find(r => r.id === recId);
      need(rec && rec[part], 'ไม่พบรายการลงเวลา');
      const x = rec[part];
      note = String(note || '').trim().slice(0, 200);
      need(ok || note, 'กรุณาระบุเหตุผลที่ไม่ผ่าน');
      x.review = { ok: !!ok, by: u.id, ts: ctx.now(), note };
      if (!ok) {
        // ภาพที่ใช้ลงทะเบียนใบหน้าไม่ใช่เจ้าตัว → ล้างใบหน้าอ้างอิง ให้ลงทะเบียนใหม่ครั้งถัดไป
        if (x.face && x.face.enrolled) delete W().faces[rec.userId];
        const when = U.thDate(rec.date, { day: 'numeric', month: 'short' }) + ' ' + U.timeOf(x.ts) + ' น.';
        const title = `ภาพลงเวลา${part === 'in' ? 'เข้า' : 'ออก'}งาน ${when} ไม่ผ่านการตรวจ`;
        S._notify(rec.userId, { kind: 'attendance', title, body: `${note} — กรุณาติดต่อเจ้าหน้าที่ศูนย์กีฬา`, link: '#/work/history' });
        S._email(rec.userId, title, `เจ้าหน้าที่ตรวจภาพลงเวลาของคุณแล้วพบว่าไม่ผ่าน เหตุผล: ${note}\nกรุณาติดต่อเจ้าหน้าที่ศูนย์กีฬาสิรินธร`, 'attendance',
          { card: { title: 'รายการลงเวลา', rows: [['งาน', rec.title || ''], ['เวลา', when], ['ผลการตรวจ', 'ไม่ผ่าน']] }, link: '#/work/history', button: 'ดูประวัติลงเวลา' });
      }
      return rec;
    },
    resetFace(userId) { need(me()?.role === 'admin', 'เฉพาะเจ้าหน้าที่'); delete W().faces[userId]; },
    checkIn(ref, scan) {
      const u = me();
      need(u, 'กรุณาเข้าสู่ระบบ');
      const task = S.todayTasks(u.id).find(t => t.ref === ref);
      need(task, 'วันนี้คุณไม่มีงานนี้');
      need(!task.record, 'ลงเวลาเข้างานแล้ว');
      const rec = { id: ctx.uid(), userId: u.id, date: U.dateKey(ctx.now()), kind: task.kind, ref: task.ref, shift: task.shift || null, position: task.position, location: task.location, title: task.title, in: evaluate(scan, u.id) };
      W().attendance.push(rec);
      return rec;
    },
    checkOut(ref, scan) {
      const u = me();
      const rec = W().attendance.find(r => r.userId === u?.id && r.ref === ref && r.date === U.dateKey(ctx.now()));
      need(rec, 'ยังไม่ได้ลงเวลาเข้างาน');
      need(!rec.out, 'ลงเวลาออกงานแล้ว');
      rec.out = evaluate(scan, u.id);
      return rec;
    },
    /* รายงานระเบียบ (ใบเหลือง/ส้ม/แดง) ช่วงวันที่ from–to (YYYY-MM-DD)
       ขาดงาน = มีเวรในตารางที่ยืนยันแล้ว เลยเวลาเลิกงานแล้ว แต่ไม่มีการลงเวลาเข้างาน
       ลาไม่มีผู้แทน = ยังไม่มีระบบลา จึงนับเป็น 0 */
    disciplineReport(from, to) {
      const now = ctx.now(), today = U.dateKey(now);
      const th = RULES.thresholds, LV = ['yellow', 'orange', 'red'];
      const over = (s) => s.date < today || (s.date === today && U.timeOf(now) >= S.shiftDef(s).end);
      const shifts = Object.values(W().roster).filter(r => r.status === 'confirmed').flatMap(r => r.shifts)
        .filter(s => s.userId && s.date >= from && s.date <= to && over(s));
      const recs = W().attendance.filter(r => r.kind === 'shift' && r.date >= from && r.date <= to);
      const ids = new Set(shifts.map(s => s.userId).concat(recs.map(r => r.userId)));
      return [...ids].map(userId => {
        const mine = shifts.filter(s => s.userId === userId), rs = recs.filter(r => r.userId === userId);
        const absentList = mine.filter(s => !rs.some(r => r.ref === s.id)).map(s => s.date);
        const lates = rs.map(r => S.lateMinutes(r)).filter(m => m > 0);
        const fine = lates.reduce((sum, m) => sum + RULES.lateFines.find(f => m <= f.upTo).baht, 0);
        const c = { absent: absentList.length, leave: 0, late: lates.length };
        let level = -1;
        Object.keys(th).forEach(k => th[k].forEach((v, i) => { if (c[k] >= v) level = Math.max(level, i); }));
        // ใกล้ระดับถัดไป: เกณฑ์ที่เหลือน้อยที่สุด
        let next = null;
        if (level < 2) Object.keys(th).forEach(k => { if (k === 'leave') return; const left = th[k][level + 1] - c[k]; if (!next || left < next.left) next = { kind: k, left }; });
        const app = S.appOfUser(userId);
        return { userId, position: app ? (app.resultPosition || app.profile.position1) : '', status: app ? app.status : '',
          shifts: mine.length, worked: rs.length, absent: c.absent, absentDates: absentList, leave: 0, late: c.late,
          lateMinutes: lates.reduce((a, b) => a + b, 0), lateList: lates, fine, level: level >= 0 ? LV[level] : '', next };
      }).sort((a, b) => LV.indexOf(b.level) - LV.indexOf(a.level) || b.absent - a.absent || b.late - a.late);
    },
    lateMinutes(rec) { if (!rec?.in || rec.kind !== 'shift') return 0; return Math.max(0, Math.round((rec.in.ts - U.at(rec.date, S.lateAfterOf(rec))) / 6e4)); },
    /* เวลานับสายของรายการลงเวลา — ตามกะของเวรนั้น (รายการเก่าที่ไม่มีกะ: หาจากตารางเวร) */
    lateAfterOf(rec) {
      if (rec.shift) return S.shiftDef(rec.shift).late;
      const r = W().roster[String(rec.date).slice(0, 7)], s = r && r.shifts.find(x => x.id === rec.ref);
      return S.shiftDef(s || 'afternoon').late;
    },
    distanceM: U.distanceM
  });
});
