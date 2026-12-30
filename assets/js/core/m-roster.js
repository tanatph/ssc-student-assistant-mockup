/* CORE: ตั้งค่างาน + ตารางเวร
   จัดเวรอัตโนมัติ: เลือกคนที่มีเวรน้อยสุดก่อน (เฉลี่ยเท่ากัน ±1) แล้วจับคู่คนกับจุดด้วยต้นทุนต่ำสุด
   ต้นทุน = อยู่จุดเดิมกับเวรก่อน (หนักมาก) + เคยอยู่จุดนี้บ่อย → ธุรการวนสถานที่ไม่ซ้ำและกระจายเท่ากัน */
defineCoreModule(['saveWorkSettings', 'setHoliday', 'removeHoliday', 'setHolidays', 'removeHolidays', 'importGovHolidays', 'generateRoster', 'updateShift', 'addShift', 'removeShift', 'confirmRoster', 'unlockRoster'], function (S, ctx, api) {
  const U = CoreUtil, need = U.need;
  const W = () => ctx.db().work;
  const needAdmin = () => need(ctx.user()?.role === 'admin', 'เฉพาะเจ้าหน้าที่เท่านั้น');
  /* วันหยุดราชการ (ค.ศ.) — ตามกฎหมาย/ประเพณีที่เผยแพร่ก่อนมติ ครม. ประจำปี (Thai PBS 23 พ.ย. 2569)
     ยังไม่รวมวันพืชมงคล (รอสำนักพระราชวังประกาศ) และวันหยุดพิเศษเพิ่มเติมที่ ครม. อาจประกาศภายหลัง */
  const GOV_HOLIDAYS = {
    2027: [
      ['2027-01-01', 'วันขึ้นปีใหม่'],
      ['2027-02-21', 'วันมาฆบูชา'],
      ['2027-02-22', 'วันหยุดชดเชยวันมาฆบูชา'],
      ['2027-04-06', 'วันจักรี'],
      ['2027-04-13', 'วันสงกรานต์'],
      ['2027-04-14', 'วันสงกรานต์'],
      ['2027-04-15', 'วันสงกรานต์'],
      ['2027-05-04', 'วันฉัตรมงคล'],
      ['2027-05-20', 'วันวิสาขบูชา'],
      ['2027-06-03', 'วันเฉลิมพระชนมพรรษาสมเด็จพระราชินี'],
      ['2027-07-18', 'วันอาสาฬหบูชา'],
      ['2027-07-19', 'วันเข้าพรรษา'],
      ['2027-07-28', 'วันเฉลิมพระชนมพรรษา ร.10'],
      ['2027-08-12', 'วันเฉลิมพระชนมพรรษาพระพันปีหลวง และวันแม่แห่งชาติ'],
      ['2027-10-13', 'วันนวมินทรมหาราช'],
      ['2027-10-23', 'วันปิยมหาราช'],
      ['2027-10-25', 'วันหยุดชดเชยวันปิยมหาราช'],
      ['2027-12-05', 'วันชาติ และวันพ่อแห่งชาติ'],
      ['2027-12-06', 'วันหยุดชดเชยวันพ่อแห่งชาติ'],
      ['2027-12-10', 'วันรัฐธรรมนูญ'],
      ['2027-12-31', 'วันสิ้นปี']
    ]
  };
  const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
  /* เพิ่มวันหยุดหลายวัน [{date,name}] — ข้ามวันที่เป็นวันหยุดอยู่แล้ว · ฉบับร่าง: ลบเวรวันนั้น · ยืนยันแล้ว: นับเวรที่ค้าง */
  function addHolidays(items) {
    needAdmin();
    need(Array.isArray(items) && items.length, 'กรุณาเลือกวันที่อย่างน้อย 1 วัน');
    const map = new Map();
    items.forEach(x => {
      const date = String(x && x.date || ''), name = String(x && x.name || '').trim().slice(0, 80);
      need(validDate(date), 'วันที่ไม่ถูกต้อง: ' + date);
      need(name, 'กรุณาระบุชื่อวันหยุด');
      map.set(date, name);
    });
    need(map.size <= 366, 'เลือกได้ไม่เกิน 366 วันต่อครั้ง');
    const H = W().holidays, added = [], skipped = [];
    let removed = 0, kept = 0;
    [...map.keys()].sort().forEach(date => {
      if (H[date]) { skipped.push(date); return; }
      H[date] = { name: map.get(date), by: ctx.user().id, ts: ctx.now() };
      added.push(date);
      const r = W().roster[date.slice(0, 7)];
      if (r && r.status === 'draft') { const before = r.shifts.length; r.shifts = r.shifts.filter(s => s.date !== date); const n = before - r.shifts.length; if (n) { removed += n; r.editedAt = ctx.now(); } }
      else if (r) kept += r.shifts.filter(s => s.date === date && s.userId).length;
    });
    need(added.length, 'วันที่เลือกเป็นวันหยุดอยู่แล้วทั้งหมด');
    return { name: map.size === 1 || new Set(map.values()).size === 1 ? [...map.values()][0] : 'วันหยุดราชการ', added, skipped, removed, kept };
  }

  const WORK_DEFAULTS = {
    workDays: [1, 2, 3, 4, 5],                 // 0 = อาทิตย์ ... 6 = เสาร์
    /* กะทำงาน — เวรในตารางระบุกะด้วย s.shift (เวรเก่าที่ไม่มีค่า = กะบ่าย) · late = นับว่ามาสายหลังเวลานี้ */
    shifts: [
      { id: 'morning', name: 'กะเช้า', start: '12:30', end: '20:30', late: '12:30' },
      { id: 'afternoon', name: 'กะบ่าย', start: '16:30', end: '20:30', late: '16:30' }
    ],
    reminderTime: '07:00',
    staffing: {                                // จำนวนคนต่อจุดต่อวัน (กะบ่าย)
      reception: { badminton: 1, fitness: 1, tennis: 1, aquatic: 1 },   // ธุรการ 4 คน
      trainer: { fitness: 3 },                                          // ผู้ฝึกสอน 3 คน
      firstaid: { fitness: 1, aquatic: 1 },                             // ปฐมพยาบาล 2 คน
      lifeguard: { aquatic: 3 }                                         // ชีวภัยทางน้ำ 3 คน
    },
    staffingMorning: {},                       // จำนวนคนต่อจุดต่อวัน (กะเช้า) — ตั้งที่ปุ่ม "ตั้งจำนวนคน"
    sunMorningCovers: true,                    // วันอาทิตย์ ธุรการ: กะเช้าเฉพาะฟิตเนส → กะบ่ายที่ฟิตเนสไม่ต้องเพิ่มคน
    geo: { lat: 14.1062, lng: 100.9907, radius: 500 },   // ⚠ พิกัดตัวอย่าง ตั้งค่าจริงในหน้า "ตั้งค่างาน"
    allowOutside: false,
    faceThreshold: 0.5,
    outDeadline: '21:00',                      // หลังเวลานี้ของวันนั้น ยังไม่สแกนออก = "ไม่ได้สแกนออก"
    signerTitle: 'นักวิชาการศึกษา'
  };

  function permute(arr) {
    if (arr.length <= 1 || arr.length > 7) return [arr];
    const out = [], seen = new Set();
    arr.forEach((x, i) => permute(arr.slice(0, i).concat(arr.slice(i + 1))).forEach(rest => {
      const p = [x].concat(rest), k = p.join();
      if (!seen.has(k)) { seen.add(k); out.push(p); }
    }));
    return out;
  }

  api({
    _normalizeWork() {
      const d = ctx.db();
      d.work ||= {};
      const w = d.work;
      const old = w.settings || {};
      const st = w.settings = Object.assign({}, WORK_DEFAULTS, old);
      // รุ่นเดิมมีกะเดียว (shiftStart/shiftEnd/lateAfter) → ย้ายเป็นค่าของกะบ่าย
      if (old.shiftStart && !old.shifts) st.shifts = WORK_DEFAULTS.shifts.map(x => x.id === 'afternoon' ? Object.assign({}, x, { start: old.shiftStart, end: old.shiftEnd || x.end, late: old.lateAfter || x.late }) : x);
      delete st.shiftStart; delete st.shiftEnd; delete st.lateAfter;
      st.shifts = WORK_DEFAULTS.shifts.map(x => Object.assign({}, x, (st.shifts || []).find(y => y && y.id === x.id)));
      st.staffingMorning ||= {};
      w.roster ||= {}; w.jobs ||= []; w.attendance ||= []; w.notifications ||= []; w.outbox ||= [];
      w.reminded ||= {}; w.attSummary ||= {}; w.faces ||= {}; w.exits ||= []; w.certs ||= []; w.swaps ||= []; w.holidays ||= {}; w.incidents ||= []; w.sci ||= {}; w.sciRoster ||= {}; w.staffOff ||= {};
      w.cert = Object.assign({ directorName: '', directorTitle: 'ผู้อำนวยการศูนย์กีฬาสิรินธร', signature: null, autoIssue: false }, w.cert);
    },
    get work() { return W().settings; },
    saveWorkSettings(p) {
      needAdmin();
      /* วันทำงานแยกกะ (เช่น วันอาทิตย์มีแต่กะเช้า) → วันทำงานรวม = วันที่มีอย่างน้อย 1 กะ */
      if (Array.isArray(p.shifts) && p.shifts.some(d => Array.isArray(d.days))) {
        p.shifts.forEach(d => { if (Array.isArray(d.days)) d.days = [...new Set(d.days.map(Number).filter(n => n >= 0 && n <= 6))].sort(); });
        need(p.shifts.some(d => (d.days || []).length), 'กรุณาเลือกวันทำงานอย่างน้อย 1 วัน');
        p.workDays = [...new Set(p.shifts.flatMap(d => d.days || []))].sort();
      }
      if (p.outDeadline != null) need(/^([01]\d|2[0-3]):[0-5]\d$/.test(String(p.outDeadline)), 'เวลาปิดสแกนออกไม่ถูกต้อง');
      Object.assign(W().settings, p);
    },
    util: U,

    /* ---------- กะทำงาน ---------- */
    shiftDefs: () => W().settings.shifts,
    shiftDef(x) { const id = (x && typeof x === 'object' ? x.shift : x) || 'afternoon', d = W().settings.shifts; return d.find(s => s.id === id) || d[d.length - 1]; },
    shiftTime(x) { const d = S.shiftDef(x); return `${d.start}–${d.end} น.`; },
    shiftLabel(x) { const d = S.shiftDef(x); return `${d.name} ${d.start}–${d.end} น.`; },
    /* วันทำงานของกะ (0 = อาทิตย์) — กะที่ยังไม่ตั้ง ใช้วันทำงานรวม */
    shiftDays: (x) => { const d = typeof x === 'object' ? x : W().settings.shifts.find(s => s.id === x); return d && Array.isArray(d.days) ? d.days : W().settings.workDays; },
    shiftsOn: (date) => W().settings.shifts.filter(d => S.shiftDays(d).includes(U.weekday(date))),
    shiftsText: () => W().settings.shifts.map(d => `${d.name} ${d.start}–${d.end}`).join(' · ') + ' น.',
    staffingFor: (shiftId) => (shiftId === 'morning' ? W().settings.staffingMorning : W().settings.staffing) || {},
    /* จุดปฏิบัติงานของฝ่าย (รวมทุกกะ) */
    posLocs: (pos) => [...new Set(W().settings.shifts.flatMap(d => Object.keys(S.staffingFor(d.id)[pos] || {})))],
    perDay: (pos, shiftId) => (shiftId ? [shiftId] : W().settings.shifts.map(d => d.id)).reduce((n, id) => n + Object.values(S.staffingFor(id)[pos] || {}).reduce((a, b) => a + b, 0), 0),
    /* วันอาทิตย์ ฝ่ายธุรการ: กะเช้ามีเฉพาะที่ฟิตเนส และเมื่อฟิตเนสมีคนกะเช้าแล้ว (อยู่ยาวถึงปิด) กะบ่ายที่ฟิตเนสไม่ต้องเพิ่มคน
       จุดอื่นมีกะบ่ายตามปกติ · เปิด/ปิดที่ "ตั้งค่างาน" */
    sunRule: (pos, wd) => W().settings.sunMorningCovers !== false && pos === 'reception' && wd === 0,
    _sunNeed(need, shiftId, covered) {
      return Object.fromEntries(Object.entries(need || {}).filter(([loc]) => shiftId === 'morning' ? loc === 'fitness' : !(covered && loc === 'fitness')));
    },
    _sunPlan: () => S.shiftDays('morning').includes(0) && +(S.staffingFor('morning').reception || {}).fitness > 0,
    /* ดูจากเวรจริงของวันนั้นก่อน · ยังไม่มีเวรในตาราง → ดูจากจำนวนคนที่ตั้งไว้ */
    sunCovered(date, pos) {
      if (!S.sunRule(pos, U.weekday(date))) return false;
      const r = W().roster[date.slice(0, 7)], day = r ? r.shifts.filter(s => s.date === date && s.position === pos) : [];
      return day.length ? day.some(s => s.shift === 'morning' && s.location === 'fitness') : S._sunPlan();
    },
    /* จำนวนคนต่อจุดที่ต้องมีจริงของกะนั้นในวันนั้น { จุด: จำนวน } */
    staffingOn(date, shiftId, pos) {
      if (S.isWorkDay(date) && !S.shiftsOn(date).some(d => d.id === shiftId)) return {};
      const need = S.staffingFor(shiftId)[pos] || {};
      return S.sunRule(pos, U.weekday(date)) ? S._sunNeed(need, shiftId, S.sunCovered(date, pos)) : need;
    },
    needOn: (date, pos) => W().settings.shifts.reduce((n, d) => n + Object.values(S.staffingOn(date, d.id, pos)).reduce((a, b) => a + (+b || 0), 0), 0),
    /* เวลาเลิกงานช้าสุดของวัน (ใช้ตัดสินว่าวันนั้นจบแล้ว) */
    dayEnd: () => W().settings.shifts.reduce((m, d) => d.end > m ? d.end : m, '00:00'),
    /* ---------- วันหยุด (แอดมินเพิ่ม/แก้ไขได้) — { 'YYYY-MM-DD': { name } } ---------- */
    holidays: () => Object.entries(W().holidays).map(([date, h]) => Object.assign({ date }, h)).sort((a, b) => a.date.localeCompare(b.date)),
    holiday: (date) => W().holidays[date] || null,
    /* วันทำงานจริง = ตรงกับวันทำงานประจำสัปดาห์ และไม่ใช่วันหยุด */
    isWorkDay: (date) => S.shiftsOn(date).length > 0 && !W().holidays[date],
    /* เพิ่ม/แก้ไขวันหยุด (oldDate = วันที่เดิมเมื่อแก้ไขวันที่)
       ตารางฉบับร่างของเดือนนั้น: ลบเวรวันนั้นออกให้อัตโนมัติ · ตารางที่ยืนยันแล้ว: ไม่แตะ แจ้งจำนวนเวรที่ยังค้างให้แอดมินตัดสินใจ */
    setHoliday(date, name, oldDate) {
      needAdmin();
      need(/^\d{4}-\d{2}-\d{2}$/.test(date || '') && !isNaN(Date.parse(date + 'T12:00:00Z')), 'วันที่ไม่ถูกต้อง');
      name = String(name || '').trim().slice(0, 80);
      need(name, 'กรุณาระบุชื่อวันหยุด');
      const H = W().holidays;
      if (oldDate && oldDate !== date) { need(H[oldDate], 'ไม่พบวันหยุดเดิม'); need(!H[date], 'วันที่นี้เป็นวันหยุดอยู่แล้ว'); delete H[oldDate]; }
      H[date] = { name, by: ctx.user().id, ts: ctx.now() };
      const r = W().roster[date.slice(0, 7)];
      let removed = 0, kept = 0;
      if (r && r.status === 'draft') { const before = r.shifts.length; r.shifts = r.shifts.filter(s => s.date !== date); removed = before - r.shifts.length; if (removed) r.editedAt = ctx.now(); }
      else if (r) kept = r.shifts.filter(s => s.date === date && s.userId).length;
      return { date, name, removed, kept };
    },
    removeHoliday(date) { needAdmin(); need(W().holidays[date], 'ไม่พบวันหยุดนี้'); delete W().holidays[date]; },
    /* เพิ่มวันหยุดหลายวันพร้อมกัน (ชื่อเดียวกัน) — วันที่เป็นวันหยุดอยู่แล้วจะข้าม ไม่เขียนทับ */
    setHolidays(dates, name) {
      need(Array.isArray(dates) && dates.length, 'กรุณาเลือกวันที่อย่างน้อย 1 วัน');
      return addHolidays(dates.map(d => ({ date: d, name })));
    },
    /* วันหยุดราชการตามปฏิทิน (ชุดที่เตรียมไว้ในระบบ) + เพิ่มทั้งชุดในครั้งเดียว */
    govHolidays: (year) => (GOV_HOLIDAYS[year] || []).map(([date, name]) => ({ date, name, exists: !!W().holidays[date] })),
    govHolidayYears: () => Object.keys(GOV_HOLIDAYS),
    importGovHolidays(year) {
      need(GOV_HOLIDAYS[year], 'ยังไม่มีข้อมูลวันหยุดราชการปีนี้ในระบบ');
      return addHolidays(GOV_HOLIDAYS[year].map(([date, name]) => ({ date, name })));
    },
    removeHolidays(dates) {
      needAdmin();
      need(Array.isArray(dates) && dates.length, 'ไม่ได้เลือกวันหยุด');
      const H = W().holidays; let n = 0;
      dates.forEach(d => { if (H[d]) { delete H[d]; n++; } });
      need(n, 'ไม่พบวันหยุดที่เลือก');
      return { removed: n };
    },
    shiftOrder: (s) => Math.max(0, W().settings.shifts.findIndex(d => d.id === (s.shift || 'afternoon'))),

    posOfUser(userId) { const a = S.appOfUser(userId); return a && a.status === 'passed' ? (a.resultPosition || a.profile.position1) : null; },
    isStaff: (u) => !!u && u.role !== 'admin' && !!S.posOfUser(u.id),
    staffOf: (pos) => S.apps().filter(a => a.status === 'passed' && (a.resultPosition || a.profile.position1) === pos),

    _generate(ym) {
      const s = W().settings;
      const dates = U.monthDates(ym).filter(d => S.isWorkDay(d));
      const shifts = [];
      let seed = ym.split('-').reduce((a, b) => a * 31 + +b, 7);
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const mins = (d) => { const t = (x) => +x.slice(0, 2) * 60 + +x.slice(3, 5); return Math.max(0, t(d.end) - t(d.start)); };
      POSITIONS.forEach(p => {
        const staff = S.staffOf(p.id).map(a => ({ id: a.userId, total: 0, mins: 0, per: {}, last: null, tie: rnd() }));
        if (!staff.length) return;
        const first = shifts.length;
        dates.forEach(date => {
          const used = new Set();   // 1 คน ไม่เกิน 1 กะต่อวัน
          const sun = S.sunRule(p.id, U.weekday(date));
          S.shiftsOn(date).forEach(def => {
            const want = S.staffingFor(def.id)[p.id] || {};
            const slots = Object.entries(sun ? S._sunNeed(want, def.id, S._sunPlan()) : want).flatMap(([loc, n]) => Array(+n || 0).fill(loc));
            const free = staff.filter(st => !used.has(st.id) && !S.staffOffReason(st.id, date));
            const k = Math.min(slots.length, free.length);
            if (!k) return;
            // เฉลี่ยจำนวนเวรก่อน แล้วจึงเฉลี่ยชั่วโมง (กะเช้ายาวกว่า)
            const chosen = free.sort((a, b) => a.total - b.total || a.mins - b.mins || a.tie - b.tie).slice(0, k);
            const cost = (st, loc) => (st.last === loc ? 100 : 0) + (st.per[loc] || 0) * 3;
            let best = null, bestCost = Infinity;
            permute(slots.slice(0, k)).forEach(perm => {
              const c = perm.reduce((sum, loc, i) => sum + cost(chosen[i], loc), 0);
              if (c < bestCost) { bestCost = c; best = perm; }
            });
            best.forEach((loc, i) => {
              const st = chosen[i];
              used.add(st.id);
              st.total++; st.mins += mins(def); st.per[loc] = (st.per[loc] || 0) + 1; st.last = loc; st.tie = rnd();
              shifts.push({ id: ctx.uid(), date, shift: def.id, position: p.id, location: loc, userId: st.id });
            });
          });
        });
        /* มีคนไม่สะดวกบางวัน → เกลี่ยจำนวนเวรอีกรอบ โดยเลี่ยงให้อยู่จุดเดิมติดกัน */
        if (dates.some(d => staff.some(st => S.staffOffReason(st.id, d)))) {
          const list = shifts.slice(first), of = (id) => list.filter(x => x.userId === id).sort((a, b) => a.date.localeCompare(b.date));
          const near = (id, x) => { const l = of(id), before = l.filter(y => y.date < x.date).pop(), after = l.find(y => y.date > x.date); return (before && before.location === x.location ? 1 : 0) + (after && after.location === x.location ? 1 : 0); };
          S._evenOut(list, staff.map(st => st.id), 'userId', (id, d) => !S.staffOffReason(id, d) && !list.some(x => x.date === d && x.userId === id), near);
        }
      });
      return shifts;
    },

    roster: (ym) => W().roster[ym] || null,
    rosterMonths: () => Object.keys(W().roster).sort(),
    /* only = ฝ่ายเดียวหรือหลายฝ่าย → จัดใหม่เฉพาะฝ่ายนั้น ฝ่ายอื่นคงเดิมทุกช่อง (รวมที่แก้ด้วยมือ) · ไม่ระบุ = ทุกฝ่าย */
    generateRoster(ym, only) {
      needAdmin();
      need(/^\d{4}-\d{2}$/.test(ym), 'เดือนไม่ถูกต้อง');
      const r = W().roster[ym];
      need(!r || r.status !== 'confirmed', 'เดือนนี้ยืนยันเวรแล้ว ต้องปลดล็อกก่อน');
      const list = only == null ? null : [].concat(only);
      need(!list || (list.length && list.every(x => POSITIONS.some(p => p.id === x))), 'ไม่พบฝ่ายที่เลือก');
      const fresh = S._generate(ym);
      if (r && list) return W().roster[ym] = Object.assign({}, r, { generatedAt: ctx.now(), shifts: r.shifts.filter(s => !list.includes(s.position)).concat(fresh.filter(s => list.includes(s.position))) });
      return W().roster[ym] = { status: 'draft', generatedAt: ctx.now(), shifts: fresh };
    },
    updateShift(ym, shiftId, patch) {
      needAdmin();
      const r = W().roster[ym];
      need(r && r.status !== 'confirmed', 'ยืนยันเวรแล้ว แก้ไขไม่ได้');
      const s = r.shifts.find(x => x.id === shiftId);
      need(s, 'ไม่พบเวร');
      s.userId = String(patch.userId || '');
      r.editedAt = ctx.now();
    },
    addShift(ym, shift) {
      needAdmin();
      const r = W().roster[ym];
      need(r && r.status !== 'confirmed', 'ยืนยันเวรแล้ว แก้ไขไม่ได้');
      need(/^\d{4}-\d{2}-\d{2}$/.test(shift.date) && W().settings.shifts.some(d => d.id === (shift.shift || 'afternoon')) && POSITIONS.some(p => p.id === shift.position) && LOCATIONS.some(l => l.id === shift.location), 'ข้อมูลเวรไม่ถูกต้อง');
      r.shifts.push({ id: ctx.uid(), date: shift.date, shift: shift.shift || 'afternoon', position: shift.position, location: shift.location, userId: String(shift.userId || '') });
      r.editedAt = ctx.now();
    },
    /* ลบช่องเวร (เช่น วันนี้ไม่ต้องใช้คนที่จุดนี้) */
    removeShift(ym, shiftId) {
      needAdmin();
      const r = W().roster[ym];
      need(r && r.status !== 'confirmed', 'ยืนยันเวรแล้ว แก้ไขไม่ได้');
      r.shifts = r.shifts.filter(s => s.id !== shiftId);
      r.editedAt = ctx.now();
    },
    /* ตรวจคุณภาพตาราง: เวรซ้ำในวันเดียว / ธุรการอยู่จุดเดิมติดกัน / จำนวนเวรต่างกันเกิน 1 */
    rosterIssues(ym) {
      const r = W().roster[ym]; if (!r) return [];
      const out = [], byDayUser = {};
      r.shifts.filter(s => s.userId).forEach(s => {
        const k = s.date + s.userId;
        if (byDayUser[k]) out.push({ type: 'double', shift: s, text: `${S.chatName(s.userId)} มีเวรซ้ำ 2 ช่องในวันที่ ${+s.date.slice(8)}` });
        byDayUser[k] = 1;
        const off = S.staffOffReason(s.userId, s.date);
        if (off) out.push({ type: 'off', shift: s, text: `${S.chatName(s.userId)} มีเวรวันที่ ${+s.date.slice(8)} แต่${off}` });
      });
      /* วันที่คนไม่พอเพราะมีคนไม่สะดวก */
      POSITIONS.forEach(p => {
        const staff = S.staffOf(p.id), days = U.monthDates(ym).filter(d => S.isWorkDay(d) && staff.some(a => S.staffOffReason(a.userId, d)) && r.shifts.filter(s => s.date === d && s.position === p.id && s.userId).length < S.needOn(d, p.id));
        if (days.length) out.push({ type: 'short', text: `ฝ่าย${p.th}: คนไม่พอเพราะมีคนไม่สะดวก วันที่ ${days.map(d => +d.slice(8)).join(', ')}` });
      });
      POSITIONS.forEach(p => {
        const list = r.shifts.filter(s => s.position === p.id && s.userId).sort((a, b) => a.date.localeCompare(b.date) || S.shiftOrder(a) - S.shiftOrder(b));
        const last = {}, count = {};
        S.staffOf(p.id).forEach(a => count[a.userId] = 0);
        list.forEach(s => {
          count[s.userId] = (count[s.userId] || 0) + 1;
          if (p.id === 'reception' && last[s.userId] === s.location) out.push({ type: 'repeat', shift: s, text: `${S.chatName(s.userId)} อยู่ ${U.locShort(s.location)} ติดกัน 2 เวร (วันที่ ${+s.date.slice(8)})` });
          last[s.userId] = s.location;
        });
        const v = Object.values(count);
        if (v.length && Math.max(...v) - Math.min(...v) > 1) out.push({ type: 'balance', text: `ฝ่าย${p.th}: จำนวนเวรต่อคนต่างกัน ${Math.min(...v)}–${Math.max(...v)} เวร` });
      });
      return out;
    },
    /* ยืนยันเวร → นิสิตเห็นตาราง + แจ้งเตือนในระบบและอีเมลรายคน */
    confirmRoster(ym) {
      needAdmin();
      const r = W().roster[ym];
      need(r && r.status === 'draft', 'ไม่มีตารางฉบับร่าง');
      Object.assign(r, { status: 'confirmed', confirmedAt: ctx.now(), confirmedBy: ctx.user().id });
      S._postCard('staff', { kind: 'roster', ref: ym, title: `ตารางเวรเดือน${U.thMonth(ym)} ยืนยันแล้ว`, text: `${S.shiftsText()} · กดเพื่อดูวัน กะ และสถานที่ทำงานของคุณ` });
      const byUser = {};
      r.shifts.forEach(s => (byUser[s.userId] ||= []).push(s));
      const w = W().settings;
      S._staffIds().forEach(id => {
        const mine = (byUser[id] || []).sort((a, b) => a.date.localeCompare(b.date) || S.shiftOrder(a) - S.shiftOrder(b));
        const lines = mine.map(s => `- ${U.thDate(s.date, { weekday: 'short', day: 'numeric', month: 'short' })}  ${S.shiftDef(s).name} · ${U.locName(s.location)}`).join('\n');
        S._notify(id, { kind: 'roster', title: `ตารางเวรเดือน${U.thMonth(ym)} ยืนยันแล้ว`, body: `คุณมีเวร ${mine.length} วัน เข้าไปดูรายละเอียดได้ที่ "งานของฉัน"`, link: '#/work/roster' });
        S._email(id, `[ศูนย์กีฬาสิรินธร] ตารางเวรเดือน${U.thMonth(ym)}`, mine.length ? `ตารางเวรเดือน${U.thMonth(ym)} ยืนยันแล้ว คุณมีเวร ${mine.length} วัน (รายละเอียดด้านล่าง)` : `ตารางเวรเดือน${U.thMonth(ym)} ยืนยันแล้ว เดือนนี้คุณไม่มีเวร`, 'roster', {
          table: S._shiftTable(id, ym + '-01', ym + '-31', `ตารางเวรของคุณ เดือน${U.thMonth(ym)}`), link: '#/work/roster/' + ym, button: 'ดูตารางเวรในระบบ' });
      });
    },
    unlockRoster(ym) { needAdmin(); const r = W().roster[ym]; need(r, 'ไม่พบตาราง'); r.status = 'draft'; r.unlockedAt = ctx.now(); },
    myShifts: (userId, ym) => Object.entries(W().roster).filter(([k, r]) => r.status === 'confirmed' && (!ym || k === ym))
      .flatMap(([, r]) => r.shifts.filter(s => s.userId === userId)).sort((a, b) => a.date.localeCompare(b.date) || S.shiftOrder(a) - S.shiftOrder(b))
  });
});
