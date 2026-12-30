/* =============================================================
   CORE — กฎและข้อมูลของระบบ (business logic) ใช้ร่วมกันทั้งเบราว์เซอร์และ Google Apps Script
   ห้ามใช้ window / document / localStorage / fetch ในโฟลเดอร์ core/
   -------------------------------------------------------------
   util.js: ตัวช่วยกลาง + ทะเบียนโมดูล (CORE.modules) + createCore()
   ============================================================= */
var CORE = CORE || { modules: [], mutations: [] };

/* ลงทะเบียนโมดูล: mutations = ชื่อเมธอดที่เปลี่ยนข้อมูล (ฝั่ง client จะส่งไปบันทึกที่ server) */
function defineCoreModule(mutations, factory) {
  CORE.mutations.push.apply(CORE.mutations, mutations);
  CORE.modules.push(factory);
}

/* สร้าง API ของระบบ
   ctx = { db(): ข้อมูลทั้งหมด, user(): ผู้ใช้ปัจจุบันหรือ null, now(): เวลา (ms), uid(): สร้าง id,
           env: 'client' | 'server', hash(pw)?: ใช้เฉพาะโหมดสาธิต } */
function createCore(ctx) {
  const S = {};
  const api = (o) => Object.defineProperties(S, Object.getOwnPropertyDescriptors(o));
  CORE.modules.forEach(m => m(S, ctx, api));
  S.normalize();
  return S;
}

var CoreUtil = (function () {
  const pad = (n) => String(n).padStart(2, '0');
  const bkk = (ts) => new Date(ts + 7 * 36e5);   // เวลาไทย (UTC+7) เสมอ ไม่ขึ้นกับเครื่อง
  const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const MONTHS_S = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const DAYS_S = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const U = {
    pad,
    dateKey: (ts = Date.now()) => bkk(ts).toISOString().slice(0, 10),
    timeOf: (ts) => { const d = bkk(ts); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; },
    at: (date, hhmm) => Date.parse(`${date}T${hhmm}:00+07:00`),
    weekday: (date) => new Date(date + 'T12:00:00Z').getUTCDay(),
    daysInMonth: (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); },
    monthDates: (ym) => Array.from({ length: U.daysInMonth(ym) }, (_, i) => `${ym}-${pad(i + 1)}`),
    addMonth: (ym, n) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); },
    /* วันที่ภาษาไทย (พ.ศ.) โดยไม่พึ่ง Intl — ใช้ได้เหมือนกันบน Apps Script
       o: { weekday: 'long'|'short', day: 'numeric', month: 'long'|'short', year: 'numeric'|'2-digit' } */
    thDate(date, o = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) {
      const [y, m, d] = date.split('-').map(Number), wd = U.weekday(date);
      const parts = [];
      if (o.weekday === 'long') parts.push(o.day ? `วัน${DAYS[wd]}ที่` : `วัน${DAYS[wd]}`);
      if (o.weekday === 'short') parts.push(DAYS_S[wd]);
      if (o.day) parts.push(String(d));
      if (o.month) parts.push(o.month === 'short' ? MONTHS_S[m - 1] : MONTHS[m - 1]);
      if (o.year) parts.push(o.year === '2-digit' ? String((y + 543) % 100).padStart(2, '0') : String(y + 543));
      return parts.join(' ');
    },
    thMonth: (ym) => U.thDate(ym + '-15', { month: 'long', year: 'numeric' }),
    distanceM(lat1, lng1, lat2, lng2) {
      const R = 6371000, r = Math.PI / 180, dl = (lat2 - lat1) * r, dn = (lng2 - lng1) * r;
      const a = Math.sin(dl / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dn / 2) ** 2;
      return Math.round(2 * R * Math.asin(Math.sqrt(a)));
    },
    euclid(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s); },
    need(cond, msg) { if (!cond) throw new Error(msg); },
    locName: (id) => (LOCATIONS.find(l => l.id === id) || {}).name || id,
    /* ชื่อจริงไม่มีคำนำหน้า/พี่ → [ชื่อ, นามสกุล] */
    nameParts: (s) => { const [first = '', ...rest] = String(s || '').trim().replace(/^(นางสาว|นาย|นาง|น\.ส\.|พี่|ดร\.|ผศ\.|รศ\.)\s*/, '').trim().split(/\s+/); return [first, rest.join(' ')]; },
    phoneTh: (p) => { p = String(p || ''); return p.length === 10 ? `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}` : p.length === 9 ? `${p.slice(0, 2)}-${p.slice(2, 5)}-${p.slice(5)}` : p; },
    locShort: (id) => (LOCATIONS.find(l => l.id === id) || {}).short || id,
    posTh: (id) => id === 'job' ? 'งานเพิ่มเติม' : ((POSITIONS.find(p => p.id === id) || {}).th || id)
  };
  return U;
})();

/* ---------- ซิงก์แบบส่งเฉพาะส่วนที่เปลี่ยน (ระบบจริงบน Apps Script) ----------
   server ประทับเลขรุ่น (_r) ให้ทุกรายการที่เปลี่ยนตอนบันทึก และจำรายการที่ถูกลบ (tombs)
   เบราว์เซอร์ส่ง since = เลขรุ่นล่าสุดที่มี → server ตอบเฉพาะรายการที่ _r > since (delta) แล้วเบราว์เซอร์รวมเข้าข้อมูลเดิม */
var CoreSync = (function () {
  const work = (k) => ({ get: d => (d.work && d.work[k]) || [], arr: (d) => (d.work[k] ||= []) });
  const TABLES = {
    users: { get: d => d.users || [], arr: d => (d.users ||= []) },
    applications: { get: d => d.applications || [], arr: d => (d.applications ||= []) },
    announcements: { get: d => d.announcements || [], arr: d => (d.announcements ||= []) },
    messages: { get: d => [].concat.apply([], Object.keys(d.chats || {}).map(r => d.chats[r].messages || [])), arr: (d, rec) => ((d.chats[rec.room] ||= { pinned: null, locked: false, messages: [] }).messages ||= []) },
    jobs: work('jobs'), attendance: work('attendance'), notifications: work('notifications'), outbox: work('outbox'),
    exits: work('exits'), swaps: work('swaps'), certs: work('certs'), incidents: work('incidents')
  };
  /* ค่าแบบ key–value: อ่านจาก/เขียนลงข้อมูลตาม key */
  const WORK_KEYS = ['settings', 'cert', 'reminded', 'attSummary'];
  function kvGet(d, key) {
    const i = key.indexOf(':'), p = i < 0 ? key : key.slice(0, i), id = key.slice(i + 1);
    if (key === 'settings') return d.settings;
    if (p.startsWith('work.')) return d.work[p.slice(5)];
    if (p === 'chat') return d.chats[id] ? { pinned: d.chats[id].pinned, locked: d.chats[id].locked } : undefined;
    if (p === 'reads') return (d.chatReads || {})[id];
    if (p === 'roster') return d.work.roster[id];
    if (p === 'sciro') return (d.work.sciRoster || {})[id];
    if (p === 'soff') return (d.work.staffOff || {})[id];
    if (p === 'face') return d.work.faces[id];
    return undefined;
  }
  function kvSet(d, key, v) {
    const i = key.indexOf(':'), p = i < 0 ? key : key.slice(0, i), id = key.slice(i + 1);
    const put = (o, k) => { if (v == null) delete o[k]; else o[k] = v; };
    if (key === 'settings') d.settings = v || {};
    else if (p.startsWith('work.')) d.work[p.slice(5)] = v || {};
    else if (p === 'chat') { if (v) Object.assign(d.chats[id] ||= { messages: [] }, v); }
    else if (p === 'reads') put(d.chatReads ||= {}, id);
    else if (p === 'roster') put(d.work.roster, id);
    else if (p === 'sciro') put(d.work.sciRoster ||= {}, id);
    else if (p === 'soff') put(d.work.staffOff ||= {}, id);
    else if (p === 'face') put(d.work.faces, id);
  }
  /* server: ข้อมูลส่วนที่เปลี่ยนหลังรุ่น since — db = ข้อมูลจริง (มี _r), view = ข้อมูลที่ผู้ใช้คนนี้มีสิทธิ์เห็น */
  function delta(db, view, since) {
    const m = db.meta || {}, out = { sets: {}, kv: {}, del: [] };
    Object.keys(TABLES).forEach(t => {
      const fresh = {};
      TABLES[t].get(db).forEach(r => { if ((r._r || 0) > since) fresh[r.id] = 1; });
      const recs = TABLES[t].get(view).filter(r => fresh[r.id]);
      if (recs.length) out.sets[t] = recs;
    });
    Object.keys(m.revs || {}).forEach(k => { if (k.startsWith('soff:') && !(view.work && view.work.staffOff)) return;   // ไม่บอกนิสิตว่ามีการแก้วันที่ไม่สะดวกของใคร
      if (m.revs[k] > since) { const v = kvGet(view, k); out.kv[k] = v === undefined ? null : v; } });
    (m.tombs || []).forEach(x => { if (x.r > since) out.del.push({ t: x.t, id: x.id }); });
    return out;
  }
  /* เบราว์เซอร์: รวม delta เข้าข้อมูลเดิม */
  function merge(d, dl) {
    d.chats ||= {}; d.work ||= {}; d.work.roster ||= {}; d.work.faces ||= {};
    const rooms = {};
    Object.keys(dl.sets || {}).forEach(t => (dl.sets[t] || []).forEach(rec => {
      const a = TABLES[t].arr(d, rec), i = a.findIndex(x => x.id === rec.id);
      if (i >= 0) a[i] = rec; else a.push(rec);
      if (t === 'messages') rooms[rec.room] = 1;
    }));
    (dl.del || []).forEach(x => {
      const lists = x.t === 'messages' ? Object.keys(d.chats).map(r => d.chats[r].messages || []) : [TABLES[x.t].arr(d, {})];
      lists.forEach(a => { const i = a.findIndex(r => r.id === x.id); if (i >= 0) a.splice(i, 1); });
    });
    Object.keys(dl.kv || {}).forEach(k => kvSet(d, k, dl.kv[k]));
    Object.keys(rooms).forEach(r => d.chats[r].messages.sort((a, b) => a.ts - b.ts));
    return d;
  }
  return { TABLES, kvGet, kvSet, delta, merge };
})();
