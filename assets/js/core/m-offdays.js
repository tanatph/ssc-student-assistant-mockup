/* CORE: วันที่ไม่สะดวก
   - ของนิสิตช่วยงาน: แอดมินเท่านั้นที่เห็นและแก้ไข — เก็บที่ work.staffOff[userId] (ห้ามเก็บใน users/applications เพราะส่งถึงนิสิต)
     View.forUser ไม่ส่งให้คนที่ไม่ใช่แอดมิน และ CoreSync.delta ไม่บอกว่ามีการแก้ของใคร
   - ฟังก์ชันกลาง _cleanOff / _offReason / _evenOut ใช้ร่วมกับเวรนักวิทย์ (m-sci.js) */
defineCoreModule(['setStaffOff'], function (S, ctx, api) {
  const U = CoreUtil, need = U.need;
  const W = () => ctx.db().work;
  const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;

  api({
    /* ตรวจและจัดรูป { offDays: [0-6 ทุกสัปดาห์], offDates: ['YYYY-MM-DD'] } */
    _cleanOff(p) {
      const offDays = [...new Set((p.offDays || []).map(Number).filter(n => n >= 0 && n <= 6))].sort();
      need(offDays.length < 7, 'เลือกไม่สะดวกครบทุกวันไม่ได้');
      const keep = U.dateKey(ctx.now() - 92 * 864e5);   // วันที่ผ่านมานานแล้วไม่ต้องเก็บ
      const offDates = [...new Set((p.offDates || []).map(String))].filter(d => d >= keep).sort();
      need(offDates.every(validDate), 'วันที่ไม่ถูกต้อง');
      need(offDates.length <= 100, 'ใส่วันที่ไม่สะดวกได้ไม่เกิน 100 วันต่อคน');
      return { offDays, offDates };
    },
    /* เหตุผลที่อยู่เวรวันนั้นไม่ได้ ('' = สะดวก) */
    _offReason(rec, date) {
      if (!rec) return '';
      if ((rec.offDates || []).includes(date)) return 'ไม่สะดวกวันนี้';
      const wd = U.weekday(date);
      return (rec.offDays || []).includes(wd) ? 'ไม่สะดวกทุกวัน' + DAYS[wd] : '';
    },
    /* เกลี่ยจำนวนเวรให้ต่างกันไม่เกิน 1 เท่าที่วันสะดวกเอื้อ: ส่งเวรต่อกันเป็นทอดจากคนที่มีมากไปคนที่มีน้อย
       list = เวร (แก้ค่า key โดยตรง) · free(id, date) = รับเวรวันนั้นได้ · cost(id, เวร) = น้อยกว่าดีกว่า */
    _evenOut(list, ids, key, free, cost) {
      const pick = (a, b) => { const c = list.filter(s => s[key] === a && free(b, s.date)); return cost ? c.sort((x, y) => cost(b, x) - cost(b, y))[0] : c[0]; };
      const path = (from, to) => {
        const seen = { [from]: null }, q = [from];
        while (q.length) {
          const a = q.shift();
          if (a === to) { const steps = []; for (let k = to; seen[k]; k = seen[k].from) steps.unshift({ s: seen[k].s, to: k }); return steps; }
          ids.forEach(b => { if (b in seen) return; const s = pick(a, b); if (s) { seen[b] = { from: a, s }; q.push(b); } });
        }
        return null;
      };
      for (let round = 0; round < 200; round++) {
        const c = ids.map(id => ({ id, n: list.filter(s => s[key] === id).length })).sort((a, b) => b.n - a.n);
        let steps = null;
        for (let i = 0; i < c.length && !steps; i++) for (let j = c.length - 1; j > i && c[i].n - c[j].n > 1 && !steps; j--) steps = path(c[i].id, c[j].id);
        if (!steps) break;
        steps.forEach(x => { x.s[key] = x.to; });
      }
      return list;
    },

    /* ---------- นิสิตช่วยงาน (แอดมินเท่านั้น) ---------- */
    staffOff: (userId) => Object.assign({ offDays: [], offDates: [], note: '' }, (W().staffOff || {})[userId]),
    staffOffReason: (userId, date) => S._offReason((W().staffOff || {})[userId], date),
    /* เวรตั้งแต่วันนี้ที่ตรงกับวันที่ไม่สะดวก */
    staffClashes: (userId) => Object.values(W().roster).flatMap(r => r.shifts).filter(s => s.userId === userId && s.date >= U.dateKey(ctx.now()) && S.staffOffReason(userId, s.date)).map(s => s.date).sort(),
    setStaffOff(userId, p) {
      need(ctx.user()?.role === 'admin', 'เฉพาะแอดมินเท่านั้น');
      need(p && typeof p === 'object', 'ข้อมูลไม่ถูกต้อง');
      need(S.apps().some(a => a.userId === userId && a.status === 'passed'), 'ไม่พบนิสิตช่วยงาน');
      const rec = Object.assign(S._cleanOff(p), { note: String(p.note || '').trim().slice(0, 120) });
      const all = (W().staffOff ||= {});
      if (!rec.offDays.length && !rec.offDates.length && !rec.note) { delete all[userId]; return null; }
      return all[userId] = Object.assign(rec, { by: ctx.user().id, ts: ctx.now() });
    }
  });
});
