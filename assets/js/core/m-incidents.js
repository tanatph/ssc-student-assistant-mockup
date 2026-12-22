/* CORE: รายงานเหตุ (นิสิตช่วยงานทุกฝ่าย → เจ้าหน้าที่)
   นิสิตเลือกประเภทเหตุ → กรอกข้อมูลตามประเภท + แนบรูปได้ 3 รูป → แอดมินได้รับแจ้งเตือน (ด่วน = อีเมลด้วย)
   แอดมินติดตามสถานะ (ใหม่ → กำลังดำเนินการ → ปิดเรื่อง) และบันทึกการดำเนินการ — ผู้รายงานได้รับแจ้งทุกครั้ง
   ความเป็นส่วนตัว: นิสิตเห็นเฉพาะรายงานของตัวเอง (ข้อมูลผู้บาดเจ็บ/ผู้ป่วย) แอดมินเห็นทั้งหมด */
defineCoreModule(['reportIncident', 'noteIncident', 'deleteIncident'], function (S, ctx, api) {
  const U = CoreUtil, need = U.need;
  const W = () => ctx.db().work;
  const me = () => ctx.user();

  /* ข้อมูลบุคคลที่เกี่ยวข้อง (ใช้ร่วมกันหลายประเภท) */
  const PERSON = [
    { k: 'personName', label: 'ชื่อผู้ประสบเหตุ', type: 'text', hint: 'ถ้าทราบ' },
    { k: 'personType', label: 'ผู้ประสบเหตุเป็น', type: 'select', req: true, options: ['นิสิต มศว', 'บุคลากร มศว', 'สมาชิก / บุคคลภายนอก', 'นักเรียน / เด็ก', 'นิสิตช่วยงาน', 'ไม่ทราบ'] },
    { k: 'personPhone', label: 'เบอร์ติดต่อผู้ประสบเหตุ / ญาติ', type: 'text', hint: 'ถ้ามี' }
  ];
  const TYPES = [
    { id: 'equipment', name: 'อุปกรณ์ชำรุด / เสียหาย', icon: 'settings', sev: 'medium', ex: 'เช่น ลู่วิ่งมีเสียงดัง ไม้แบดหัก ลูกบอลรั่ว อุปกรณ์ช่วยชีวิตชำรุด',
      fields: [{ k: 'item', label: 'ชื่ออุปกรณ์ / หมายเลขเครื่อง', type: 'text', req: true },
        { k: 'usable', label: 'สภาพการใช้งาน', type: 'select', req: true, options: ['ยังใช้งานได้', 'ใช้ได้บางส่วน', 'ใช้งานไม่ได้ — ติดป้ายงดใช้แล้ว', 'ใช้งานไม่ได้ — ยังไม่ได้ติดป้าย'] }] },
    { id: 'facility', name: 'สถานที่ / ระบบอาคารขัดข้อง', icon: 'home', sev: 'medium', ex: 'เช่น ไฟดับ น้ำรั่ว แอร์เสีย ประตูล็อกเกอร์พัง พื้นลื่น ระบบกรองสระ',
      fields: [{ k: 'system', label: 'ระบบที่ขัดข้อง', type: 'select', req: true, options: ['ไฟฟ้า / แสงสว่าง', 'ประปา / น้ำรั่ว', 'เครื่องปรับอากาศ / พัดลม', 'ประตู / กุญแจ / ล็อกเกอร์', 'พื้น / ผนัง / ฝ้า / หลังคา', 'ห้องน้ำ / ห้องอาบน้ำ', 'ระบบสระว่ายน้ำ (กรอง / คลอรีน / น้ำขุ่น)', 'ระบบเสียง / อินเทอร์เน็ต', 'อื่น ๆ'] }] },
    { id: 'accident', name: 'อุบัติเหตุ / การบาดเจ็บ', icon: 'alert', sev: 'high', ex: 'เช่น ลื่นล้ม ข้อเท้าพลิก ถูกอุปกรณ์กระแทก',
      fields: PERSON.concat([{ k: 'injury', label: 'ลักษณะการบาดเจ็บ', type: 'text', req: true, hint: 'เช่น ข้อเท้าพลิก แผลถลอกที่เข่า' },
        { k: 'care', label: 'การดูแลที่ให้', type: 'select', req: true, options: ['ปฐมพยาบาลเบื้องต้น แล้วกลับได้', 'ปฐมพยาบาล แล้วส่งต่อห้องพยาบาล', 'เรียกรถพยาบาล / ส่งโรงพยาบาล', 'ใช้ AED / ทำ CPR', 'ผู้ประสบเหตุปฏิเสธการรักษา', 'ไม่ต้องรักษา'] }]) },
    { id: 'medical', name: 'เคสการรักษาพยาบาล / ปฐมพยาบาล', icon: 'cross', sev: 'high', ex: 'เช่น เป็นลม หน้ามืด ตะคริว หอบ ความดันต่ำ',
      fields: PERSON.concat([{ k: 'symptom', label: 'อาการ', type: 'text', req: true, hint: 'เช่น หน้ามืด เป็นตะคริวที่น่อง' },
        { k: 'vitals', label: 'สัญญาณชีพ / สิ่งที่ตรวจวัด', type: 'text', hint: 'ถ้ามี เช่น ชีพจร 110 ความดัน 90/60' },
        { k: 'care', label: 'การดูแลที่ให้', type: 'select', req: true, options: ['ปฐมพยาบาลเบื้องต้น แล้วกลับได้', 'ปฐมพยาบาล แล้วส่งต่อห้องพยาบาล', 'เรียกรถพยาบาล / ส่งโรงพยาบาล', 'ใช้ AED / ทำ CPR', 'ผู้ประสบเหตุปฏิเสธการรักษา'] }]) },
    { id: 'aquatic', name: 'เหตุในสระว่ายน้ำ / การช่วยเหลือทางน้ำ', icon: 'swim', sev: 'high', ex: 'เช่น ช่วยคนจมน้ำ ผู้ใช้สระว่ายผิดเลน ดำน้ำนาน',
      fields: PERSON.concat([{ k: 'rescue', label: 'การช่วยเหลือ', type: 'select', req: true, options: ['ตักเตือน / ให้คำแนะนำ', 'ช่วยเหลือขึ้นจากน้ำ ไม่บาดเจ็บ', 'ช่วยเหลือขึ้นจากน้ำ + ปฐมพยาบาล', 'ช่วยเหลือขึ้นจากน้ำ + CPR / AED', 'ปิดสระ / เลนชั่วคราว'] }]) },
    { id: 'lost', name: 'ของหาย / เก็บของได้', icon: 'search', sev: 'low', ex: 'เช่น เก็บกุญแจล็อกเกอร์ได้ สมาชิกแจ้งกระเป๋าหาย',
      fields: [{ k: 'lostKind', label: 'ลักษณะ', type: 'select', req: true, options: ['เก็บของได้', 'ผู้ใช้บริการแจ้งของหาย'] },
        { k: 'item', label: 'สิ่งของ', type: 'text', req: true, hint: 'ลักษณะ สี ยี่ห้อ' },
        { k: 'storedAt', label: 'เก็บไว้ที่ / ติดต่อเจ้าของ', type: 'text', hint: 'เช่น ลิ้นชักเคาน์เตอร์ฟิตเนส' }] },
    { id: 'conduct', name: 'ผู้ใช้บริการไม่ปฏิบัติตามระเบียบ / ข้อร้องเรียน', icon: 'megaphone', sev: 'low', ex: 'เช่น ไม่แต่งกายตามระเบียบ ใช้อุปกรณ์ผิดวิธี ร้องเรียนการบริการ',
      fields: [{ k: 'personType', label: 'ผู้เกี่ยวข้อง', type: 'select', req: true, options: ['นิสิต มศว', 'บุคลากร มศว', 'สมาชิก / บุคคลภายนอก', 'นักเรียน / เด็ก', 'ไม่ทราบ'] }] },
    { id: 'security', name: 'ความปลอดภัย / บุคคลน่าสงสัย / ทรัพย์สินเสียหาย', icon: 'shield', sev: 'high', ex: 'เช่น ล็อกเกอร์ถูกงัด บุคคลแปลกหน้า ทะเลาะวิวาท สัตว์มีพิษ',
      fields: [{ k: 'police', label: 'แจ้ง รปภ. / ตำรวจแล้วหรือยัง', type: 'select', req: true, options: ['แจ้ง รปภ. แล้ว', 'แจ้งตำรวจแล้ว', 'ยังไม่ได้แจ้ง', 'ไม่จำเป็น'] }] },
    { id: 'other', name: 'อื่น ๆ', icon: 'file', sev: 'low', ex: 'เหตุการณ์อื่นที่ควรแจ้งเจ้าหน้าที่', fields: [] }
  ];
  const SEV = [{ id: 'low', name: 'ทั่วไป', tone: 'tone-neutral' }, { id: 'medium', name: 'ควรแก้ไขเร็ว', tone: 'tone-warn' }, { id: 'high', name: 'ด่วน / อันตราย', tone: 'tone-bad' }];
  const STATUS = [{ id: 'new', name: 'รายงานใหม่', tone: 'tone-warn' }, { id: 'progress', name: 'กำลังดำเนินการ', tone: 'tone-info' }, { id: 'resolved', name: 'ปิดเรื่องแล้ว', tone: 'tone-good' }];
  const typeOf = (id) => TYPES.find(t => t.id === id) || TYPES[TYPES.length - 1];
  const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const photoOk = (p) => /^data:image\/(jpeg|png|webp);base64,/.test(p) && p.length <= 1500000 || ctx.env === 'server' && /^drive:[\w-]{10,}$/.test(p);
  const find = (id) => { const x = W().incidents.find(v => v.id === id); need(x, 'ไม่พบรายงานนี้'); return x; };
  const link = (x, admin) => admin ? '#/admin/incidents/' + x.id : '#/work/incident/' + x.id;
  const whereOf = (x) => x.location === 'other' ? (x.place || 'อื่น ๆ') : U.locName(x.location) + (x.place ? ' · ' + x.place : '');

  api({
    incidentTypes: () => TYPES,
    incidentType: typeOf,
    incidentSev: () => SEV,
    incidentStatus: () => STATUS,
    incidentWhere: whereOf,
    /* แอดมินเห็นทั้งหมด · นิสิตเห็นของตัวเอง */
    incidents() { const u = me(); const all = W().incidents || []; return (u && u.role === 'admin' ? all : all.filter(x => u && x.userId === u.id)).slice().sort((a, b) => b.ts - a.ts); },
    openIncidents: () => (W().incidents || []).filter(x => x.status !== 'resolved').length,

    reportIncident(p) {
      const u = me();
      need(u && (S.isStaff(u) || u.role === 'admin'), 'เฉพาะนิสิตช่วยงานและเจ้าหน้าที่');
      p = p || {};
      const t = TYPES.find(x => x.id === p.type);
      need(t, 'กรุณาเลือกประเภทเหตุ');
      need(/^\d{4}-\d{2}-\d{2}$/.test(p.date || '') && p.date <= U.dateKey(ctx.now()), 'วันที่เกิดเหตุไม่ถูกต้อง');
      need(/^\d{2}:\d{2}$/.test(p.time || ''), 'กรุณาระบุเวลาเกิดเหตุ');
      need(p.location === 'other' || LOCATIONS.some(l => l.id === p.location), 'กรุณาเลือกสถานที่');
      need(p.location !== 'other' || str(p.place, 120), 'กรุณาระบุสถานที่');
      const title = str(p.title, 120), detail = str(p.detail, 2000);
      need(title, 'กรุณาระบุหัวข้อ'); need(detail, 'กรุณาเล่ารายละเอียดเหตุการณ์');
      const extra = {};
      t.fields.forEach(f => {
        let v = str((p.extra || {})[f.k], 300);
        if (f.type === 'select' && v && f.options.indexOf(v) < 0) v = '';
        need(!f.req || v, `กรุณากรอก “${f.label}”`);
        if (v) extra[f.k] = v;
      });
      const photos = (Array.isArray(p.photos) ? p.photos : []).filter(Boolean);
      need(photos.length <= 3, 'แนบรูปได้ไม่เกิน 3 รูป');
      need(photos.every(photoOk), 'รูปภาพไม่ถูกต้องหรือใหญ่เกินไป');
      const x = {
        id: ctx.uid(), userId: u.id, position: S.posOfUser(u.id) || (u.role === 'admin' ? 'admin' : ''), ts: ctx.now(),
        date: p.date, time: p.time, type: t.id, severity: SEV.some(s => s.id === p.severity) ? p.severity : t.sev,
        location: p.location, place: str(p.place, 120), title, detail, action: str(p.action, 1000), extra, photos,
        status: 'new', notes: [], updatedAt: ctx.now()
      };
      W().incidents.push(x);
      const sev = SEV.find(s => s.id === x.severity), who = S.chatName(u.id);
      const head = `${x.severity === 'high' ? '🚨 ' : ''}รายงานเหตุ: ${t.name}`;
      const body = `${title}\n${whereOf(x)} · ${U.thDate(x.date, { day: 'numeric', month: 'short' })} ${x.time} น.\nรายงานโดย ${who}${x.position && x.position !== 'admin' ? ` (ฝ่าย${U.posTh(x.position)})` : ''} · ${sev.name}`;
      S._adminIds().filter(id => id !== u.id).forEach(id => {
        S._notify(id, { kind: 'incident', title: head, body, link: link(x, true) });
        // ด่วน → อีเมลด้วย (เคสทั่วไปดูในระบบ/แจ้งเตือนบนมือถือ)
        if (x.severity === 'high') S._email(id, `[ศูนย์กีฬาสิรินธร] ${head} — ${title}`, `มีรายงานเหตุระดับ “${sev.name}” จากนิสิตช่วยงาน กรุณาตรวจสอบ`, 'incident', {
          card: { title: t.name, rows: [['หัวข้อ', title], ['สถานที่', whereOf(x)], ['วันเวลา', `${U.thDate(x.date)} ${x.time} น.`], ['ผู้รายงาน', who], ['ความเร่งด่วน', sev.name]]
            .concat(t.fields.filter(f => extra[f.k]).map(f => [f.label, extra[f.k]])).concat([['รายละเอียด', detail]]).concat(x.action ? [['การดำเนินการเบื้องต้น', x.action]] : []) },
          link: link(x, true), button: 'เปิดรายงานในระบบ' });
      });
      return x;
    },

    /* บันทึกการดำเนินการ — แอดมินเปลี่ยนสถานะได้ · ผู้รายงานเพิ่มข้อมูลได้ (ก่อนปิดเรื่อง) */
    noteIncident(id, text, status) {
      const u = me(), x = find(id), admin = u && u.role === 'admin';
      need(admin || (u && x.userId === u.id), 'ไม่มีสิทธิ์');
      text = str(text, 1000);
      const st = admin && STATUS.some(s => s.id === status) ? status : x.status;
      need(text || st !== x.status, 'กรุณาพิมพ์ข้อความหรือเลือกสถานะใหม่');
      need(admin || x.status !== 'resolved', 'เรื่องนี้ปิดแล้ว — ติดต่อเจ้าหน้าที่หากมีข้อมูลเพิ่ม');
      const changed = st !== x.status;
      x.notes.push({ by: u.id, ts: ctx.now(), text, status: changed ? st : null });
      x.status = st; x.updatedAt = ctx.now();
      if (st === 'resolved' && changed) { x.resolvedAt = ctx.now(); x.resolvedBy = u.id; }
      const stName = STATUS.find(s => s.id === st).name;
      if (admin && x.userId !== u.id) S._notify(x.userId, { kind: 'incident', title: changed ? `รายงานเหตุ “${x.title}”: ${stName}` : `เจ้าหน้าที่ตอบรายงานเหตุ “${x.title}”`, body: text || `สถานะ: ${stName}`, link: link(x, false) });
      if (!admin) S._adminIds().forEach(aid => S._notify(aid, { kind: 'incident', title: `${S.chatName(u.id)} เพิ่มข้อมูลรายงานเหตุ`, body: `${x.title}\n${text}`, link: link(x, true) }));
      return x;
    },
    deleteIncident(id) { need(me()?.role === 'admin', 'เฉพาะเจ้าหน้าที่'); find(id); W().incidents = W().incidents.filter(v => v.id !== id); }
  });
});
