/* CORE: ลงเวลาเข้า–ออกงาน (สแกนใบหน้า + GPS)
   ค่าที่ชี้ขาดคำนวณที่นี่ (เวลา, ระยะห่าง, ผลเทียบใบหน้า) — server ไม่เชื่อค่าที่ส่งมาจากเบราว์เซอร์
   ใบหน้า: เบราว์เซอร์สกัด descriptor (128 ค่า) ด้วย face-api แล้วส่งมา — ลงทะเบียนใบหน้าครั้งแรกที่หน้าโปรไฟล์ (enrollFace)
   ลืมสแกนออก: เลยเวลา outDeadline (21:00 น.) ของวันนั้น → ถือว่า "ไม่ได้สแกนออก" (missedOut) สแกนออกไม่ได้แล้ว แอดมินบันทึกแทนได้ */
defineCoreModule(['checkIn', 'checkOut', 'resetFace', 'reviewScan', 'enrollFace', 'reviewFace', 'fixCheckOut'], function (S, ctx, api) {
  const U = CoreUtil, need = U.need;
  const W = () => ctx.db().work;
  const me = () => ctx.user();

  const DESC = (d) => Array.isArray(d) && d.length === 128 && d.every(v => isFinite(+v)) ? d.map(Number) : null;
  /* ระยะที่ยอมเผื่อตามความแม่นยำ GPS (ในอาคาร/ตอนกลางคืนพิกัดคลาดได้) สูงสุด 50 ม. */
  const slackOf = (acc) => Math.min(50, Math.max(0, Math.round(+acc || 0)));
  /* ตรวจสัญญาณของ GPS ปลอม/แอปจำลองตำแหน่ง (เว็บตรวจ "mock location" ของเครื่องตรงๆ ไม่ได้ → ดูจากพฤติกรรมของพิกัด)
     ไม่บล็อก แต่ติดธง → รอแอดมินตรวจภาพ/ฉากหลัง
     acc   = ความแม่นยำ ≤ 1 ม. (GPS จริงแทบไม่เคยได้ แต่แอปจำลองมักตั้งเป็น 0–1)
     static= อ่านพิกัดหลายครั้งระหว่างสแกน (≥ 4 ครั้ง ห่างกัน ≥ 3 วินาที) ได้ค่าเดิมทุกตำแหน่งทศนิยม รวมถึงความแม่นยำ
     jump  = พิกัดที่อ่านระหว่างสแกนห่างกันเกิน 150 ม. ภายในไม่กี่วินาที
     stale = ใช้ตำแหน่งเก่าที่เครื่องจำไว้นานเกิน 2 นาที
     dup   = พิกัดตรงกับการสแกนครั้งก่อน (ของใครก็ได้ ภายใน 60 วัน) ทุกตำแหน่งทศนิยม (~10 ซม.) — GPS จริงไม่ซ้ำแบบนี้ */
  function geoFlags(scan, lat, lng) {
    const f = [], acc = +scan.acc, sharp = acc >= 0 && acc <= 20;   // sharp: อ้างว่าแม่นระดับ GPS (ตำแหน่งจาก Wi-Fi ในอาคารซ้ำกันได้ แต่ความแม่นยำจะหยาบกว่า → ไม่นับ)
    if (scan.acc != null && isFinite(acc) && acc >= 0 && acc <= 1) f.push('acc');
    const sm = (Array.isArray(scan.samples) ? scan.samples : []).slice(0, 12).map(x => ({ lat: +(x && x.lat), lng: +(x && x.lng), acc: +(x && x.acc), t: +(x && x.t) || 0 })).filter(x => isFinite(x.lat) && isFinite(x.lng));
    if (sharp && sm.length >= 4 && Math.max(...sm.map(x => x.t)) - Math.min(...sm.map(x => x.t)) >= 3000 &&
        sm.every(x => x.lat === sm[0].lat && x.lng === sm[0].lng && x.acc === sm[0].acc)) f.push('static');
    if (sm.length && Math.max(...sm.map(x => U.distanceM(x.lat, x.lng, lat, lng))) > 150) f.push('jump');
    if (isFinite(+scan.age) && +scan.age > 120000) f.push('stale');
    const r6 = (v) => +(+v).toFixed(6), since = ctx.now() - 60 * 864e5, la = r6(lat), ln = r6(lng);
    if (sharp && W().attendance.some(r => ['in', 'out'].some(k => { const x = r[k]; return x && x.ts >= since && x.lat != null && r6(x.lat) === la && r6(x.lng) === ln; }))) f.push('dup');
    return f;
  }
  const GEO_FLAG_TH = { acc: 'ความแม่นยำ GPS สมบูรณ์ผิดปกติ (อาจใช้แอปจำลองตำแหน่ง)', static: 'พิกัดนิ่งสนิททุกครั้งที่อ่าน (GPS จริงจะขยับเล็กน้อย)', jump: 'พิกัดกระโดดไกลระหว่างสแกน', stale: 'ใช้ตำแหน่งเก่าที่เครื่องจำไว้', dup: 'พิกัดซ้ำกับการสแกนครั้งก่อนทุกตำแหน่งทศนิยม' };

  /* mode 'out': ออกงานนอกพื้นที่ได้เสมอ แต่บันทึกว่านอกพื้นที่และให้แอดมินตรวจ (กันนิสิตสแกนออกไม่ได้เพราะ GPS คลาด) */
  function evaluate(scan, userId, mode) {
    const w = W().settings;
    const lat = +scan.lat, lng = +scan.lng;
    need(isFinite(lat) && isFinite(lng), 'ไม่มีข้อมูลตำแหน่ง GPS');
    const dist = U.distanceM(lat, lng, w.geo.lat, w.geo.lng);
    const inside = dist <= w.geo.radius + slackOf(scan.acc);
    need(inside || w.allowOutside || mode === 'out', `คุณอยู่นอกพื้นที่ศูนย์กีฬา (ห่าง ${dist.toLocaleString()} ม.) ไม่สามารถลงเวลาได้`);
    const ref = W().faces[userId];
    const desc = DESC(scan.descriptor);
    let face;
    if (desc && !ref) { W().faces[userId] = { descriptor: desc, photo: scan.photo || null, ts: ctx.now() }; face = { matched: true, enrolled: true, distance: 0 }; }
    else if (desc && ref) { const d = U.euclid(desc, ref.descriptor); face = { matched: d < w.faceThreshold, distance: +d.toFixed(2), manual: !!scan.manual && d >= w.faceThreshold }; }
    else face = { matched: null, manual: true };
    const via = scan.via === 'selfie' || scan.via === 'live' ? scan.via : null;   // selfie = ถ่ายด้วยแอปกล้อง (ลิงก์ Apps Script), live = กล้องสด
    const geo = geoFlags(scan, lat, lng);
    const res = { ts: ctx.now(), lat: +lat.toFixed(6), lng: +lng.toFixed(6), acc: Math.round((+scan.acc || 0) * 10) / 10, dist, inside, face, via, photo: scan.photo || null };
    if (geo.length) res.geo = geo;
    return res;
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
      return !x.face || x.face.matched !== true || x.face.enrolled || x.inside === false || (x.geo && x.geo.length) ? 'pending' : 'auto';
    },
    /* ข้อความอธิบายธงตำแหน่งน่าสงสัย */
    geoFlagText: (x) => (x && x.geo || []).map(k => GEO_FLAG_TH[k] || k),
    /* เวลาสุดท้ายที่สแกนออกได้ของรายการลงเวลา (ms) — ปกติ 21:00 น. ของวันนั้น
       งานเพิ่มเติมที่เลิกหลัง 21:00 น. → เผื่อ 1 ชั่วโมงหลังเวลาเลิก (ไม่เกิน 23:59 น.) */
    outDeadline(rec) {
      const base = W().settings.outDeadline || '21:00';
      let hm = base;
      const job = rec.kind === 'job' && W().jobs.find(j => j.id === rec.ref);
      if (job && job.end && job.end >= base) { const [h, m] = job.end.split(':').map(Number), t = Math.min(23 * 60 + 59, h * 60 + m + 60); hm = U.pad(Math.floor(t / 60)) + ':' + U.pad(t % 60); }
      return U.at(rec.date, hm);
    },
    /* ลืมสแกนออก: เข้างานแล้ว ยังไม่ออก และเลยเวลาที่กำหนด */
    missedOut: (rec) => !!(rec && rec.in && !rec.out && ctx.now() >= S.outDeadline(rec)),
    /* ใบหน้าที่ลงทะเบียน: pending = รอแอดมินยืนยัน, ok = ยืนยันแล้ว */
    faceState(userId) { const f = W().faces[userId]; return !f ? null : f.ok ? 'ok' : f.via === 'profile' ? 'pending' : 'ok'; },
    /* นิสิตลงทะเบียนใบหน้าครั้งแรกจากหน้าโปรไฟล์ (ไม่ใช้ GPS) — มีแล้วต้องให้แอดมินรีเซ็ตก่อน */
    enrollFace(scan) {
      const u = me();
      need(u && S.isStaff(u), 'เฉพาะนิสิตช่วยงาน');
      need(!W().faces[u.id], 'ลงทะเบียนใบหน้าแล้ว — หากต้องการลงใหม่ แจ้งแอดมินให้รีเซ็ต');
      const desc = DESC(scan && scan.descriptor);
      need(desc, 'ไม่พบข้อมูลใบหน้า กรุณาสแกนใหม่');
      need(scan.photo, 'ไม่มีภาพใบหน้า กรุณาสแกนใหม่');
      W().faces[u.id] = { descriptor: desc, photo: scan.photo, ts: ctx.now(), via: 'profile', ok: null };
      S._adminIds().forEach(id => S._notify(id, { kind: 'attendance', title: `${S.chatName(u.id)} ลงทะเบียนใบหน้าแล้ว`, body: 'ตรวจว่าเป็นเจ้าของบัญชีจริง ที่ ตั้งค่างาน → ใบหน้าที่ลงทะเบียน', link: '#/admin/worksettings' }));
      return W().faces[u.id];
    },
    /* แอดมินตรวจใบหน้าที่ลงทะเบียน: ผ่าน → ยืนยัน, ไม่ผ่าน → ลบ ให้นิสิตลงทะเบียนใหม่ */
    reviewFace(userId, ok, note) {
      const u = me();
      need(u && u.role === 'admin', 'เฉพาะเจ้าหน้าที่');
      const f = W().faces[userId];
      need(f, 'ไม่พบใบหน้าที่ลงทะเบียน');
      if (ok) { f.ok = { by: u.id, ts: ctx.now() }; return f; }
      note = String(note || '').trim().slice(0, 200) || 'ภาพใบหน้าไม่ชัดเจนหรือไม่ใช่เจ้าของบัญชี';
      delete W().faces[userId];
      S._notify(userId, { kind: 'attendance', title: 'กรุณาลงทะเบียนใบหน้าใหม่', body: `${note} — ไปที่โปรไฟล์ → ลงทะเบียนใบหน้า`, link: '#/profile' });
      return null;
    },
    /* แอดมินบันทึกเวลาออกแทน (นิสิตลืม/สแกนออกไม่ได้) — hhmm = เวลาออกจริง */
    fixCheckOut(recId, hhmm, note) {
      const u = me();
      need(u && u.role === 'admin', 'เฉพาะเจ้าหน้าที่');
      const rec = W().attendance.find(r => r.id === recId);
      need(rec && rec.in, 'ไม่พบรายการลงเวลา');
      need(!rec.out, 'รายการนี้ลงเวลาออกแล้ว');
      need(/^([01]\d|2[0-3]):[0-5]\d$/.test(String(hhmm || '')), 'รูปแบบเวลาไม่ถูกต้อง');
      const ts = U.at(rec.date, hhmm);
      need(ts > rec.in.ts, 'เวลาออกต้องหลังเวลาเข้างาน');
      note = String(note || '').trim().slice(0, 200);
      rec.out = { ts, lat: null, lng: null, acc: 0, dist: null, inside: true, face: { matched: null, manual: true }, via: 'admin', photo: null,
        review: { ok: true, by: u.id, ts: ctx.now(), note: note || 'แอดมินบันทึกเวลาออกแทน' } };
      S._notify(rec.userId, { kind: 'attendance', title: `แอดมินบันทึกเวลาออกงานให้แล้ว (${hhmm} น.)`, body: `${rec.title || ''} · ${U.thDate(rec.date, { day: 'numeric', month: 'short' })}${note ? ' — ' + note : ''}`, link: '#/work/history' });
      return rec;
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
      const rec = { id: ctx.uid(), userId: u.id, date: U.dateKey(ctx.now()), kind: task.kind, ref: task.ref, shift: task.shift || null, position: task.position, location: task.location, title: task.title, in: evaluate(scan, u.id, 'in') };
      W().attendance.push(rec);
      return rec;
    },
    checkOut(ref, scan) {
      const u = me();
      need(u, 'กรุณาเข้าสู่ระบบ');
      // รายการที่ยังไม่ออกของงานนี้ (วันนี้ก่อน) — ไม่ผูกกับวันที่อย่างเดียว
      const mine = W().attendance.filter(r => r.userId === u.id && r.ref === ref);
      const rec = mine.find(r => r.date === U.dateKey(ctx.now())) || mine.find(r => !r.out);
      need(rec, 'ยังไม่ได้ลงเวลาเข้างาน');
      need(!rec.out, 'ลงเวลาออกงานแล้ว');
      need(!S.missedOut(rec), `เลยเวลาสแกนออก (${U.timeOf(S.outDeadline(rec))} น.) แล้ว ระบบบันทึกว่า "ไม่ได้สแกนออก" — แจ้งแอดมินเพื่อบันทึกเวลาออกแทน`);
      rec.out = evaluate(scan, u.id, 'out');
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
          lateMinutes: lates.reduce((a, b) => a + b, 0), lateList: lates, fine, missedOut: rs.filter(r => S.missedOut(r)).length, level: level >= 0 ? LV[level] : '', next };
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
