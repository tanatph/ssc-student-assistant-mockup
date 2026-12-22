/* Backend ของ Store — เลือกด้วย CONFIG.BACKEND
   ทุก backend มีหน้าที่เดียวกัน: โหลดข้อมูล, ส่งคำสั่งที่เปลี่ยนข้อมูล (mutation), เข้า/ออกระบบ, เปิดไฟล์ */

/* ---------- โหมดสาธิต: localStorage (ไม่ต้องมี server) ---------- */
var LocalBackend = (function () {
  const KEY = 'ssc-recruit-v7', SESSION = 'ssc-session';
  // แฮชแบบง่ายพอสำหรับสาธิตเท่านั้น — ระบบจริงแฮชฝั่ง server (gas/Auth.js)
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return 'h' + (h >>> 0).toString(36); };
  const ss = { get: () => { try { return sessionStorage.getItem(SESSION); } catch (e) { return null; } }, set: (v) => { try { v ? sessionStorage.setItem(SESSION, v) : sessionStorage.removeItem(SESSION); } catch (e) {} } };
  let store;   // Store hooks: { getDb, setDb, setUser, emitRemote }
  const persist = () => {
    try { localStorage.setItem(KEY, JSON.stringify(store.getDb())); }
    catch (e) { throw new Error('พื้นที่จัดเก็บของเบราว์เซอร์เต็ม — ลองลดขนาดไฟล์แล้วอัปโหลดใหม่'); }
  };
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } };
  const resets = (v) => { try { if (v) localStorage.setItem('ssc-demo-reset', JSON.stringify(v)); else return JSON.parse(localStorage.getItem('ssc-demo-reset') || '{}'); } catch (e) { return {}; } };
  return {
    name: 'local',
    async init(hooks) {
      store = hooks;
      let db = read();
      if (!db || !db.users) { db = buildDemoDb(hash); }
      store.setDb(db);
      store.setUser(ss.get());
      persist();
      // ข้อความ/ข้อมูลใหม่จากแท็บอื่น (ทดลองแชทหลายบัญชีพร้อมกัน)
      window.addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { store.setDb(JSON.parse(e.newValue)); store.emitRemote(); } });
    },
    commit() { persist(); return Promise.resolve(); },
    async login(email, password, core) {
      email = email.trim().toLowerCase();
      const u = email && store.getDb().users.find(x => ((x.email && x.email === email) || (x.studentId && x.studentId === email)) && x.password === hash(password));
      if (!u) throw new Error('อีเมล/รหัสนิสิต หรือรหัสผ่านไม่ถูกต้อง');
      const block = core.loginBlock(u); if (block) throw new Error(block);
      ss.set(u.id); store.setUser(u.id);
    },
    async register({ email, studentId, password }, core) {
      const db = store.getDb();
      email = email.trim().toLowerCase();
      if (db.users.some(u => u.email === email)) throw new Error('อีเมลนี้ถูกใช้ลงทะเบียนแล้ว');
      if (db.users.some(u => u.studentId === studentId)) throw new Error('รหัสนิสิตนี้มีบัญชีอยู่แล้ว');
      const u = { id: core.uidRaw(), role: 'applicant', email, studentId, password: hash(password), createdAt: Date.now() };
      db.users.push(u);
      db.applications.push(core.emptyApp(u));
      persist(); ss.set(u.id); store.setUser(u.id);
    },
    /* ลงทะเบียนเจ้าหน้าที่ → รออนุมัติ (ไม่เข้าสู่ระบบอัตโนมัติ) */
    async registerOfficer(data, core) {
      if (String(data.password || '').length < 8) throw new Error('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
      core._newOfficer(Object.assign({}, data, { passwordHash: hash(data.password) }));
      persist();
    },
    async changePassword(oldPw, newPw) {
      const u = store.getDb().users.find(x => x.id === ss.get());
      if (!u || u.password !== hash(oldPw)) throw new Error('รหัสผ่านปัจจุบันไม่ถูกต้อง');
      if (String(newPw).length < 8) throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
      if (newPw === oldPw) throw new Error('กรุณาตั้งรหัสผ่านใหม่ที่ไม่ซ้ำกับรหัสผ่านเดิม');
      u.password = hash(newPw); delete u.mustChangePassword; u.passwordChangedAt = Date.now();
      persist();
    },
    /* ลืมรหัสผ่าน (โหมดสาธิต): ไม่ส่งอีเมลจริง — คืนลิงก์ให้หน้าเว็บแสดงแทน */
    async requestReset(email) {
      email = String(email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('กรุณากรอกอีเมลให้ถูกต้อง');
      const u = store.getDb().users.find(x => x.email === email && x.role !== 'officer_disabled');
      if (!u) return { ok: true };
      const t = Array.from({ length: 4 }, () => Math.random().toString(16).slice(2, 18).padEnd(16, '0')).join('');
      const all = resets(); Object.keys(all).forEach(k => { if (all[k].u === u.id) delete all[k]; });
      all[t] = { u: u.id, e: email, exp: Date.now() + 36e5 }; resets(all);
      return { ok: true, demoLink: '#/reset/' + t };
    },
    async checkReset(t) {
      const x = resets()[t];
      if (!x || x.exp < Date.now()) throw new Error('ลิงก์หมดอายุหรือถูกใช้ไปแล้ว — ขอลิงก์ใหม่ได้ที่ "ลืมรหัสผ่าน"');
      const p = x.e.split('@'); return { email: p[0].slice(0, 2) + '•••@' + p[1] };
    },
    async resetPassword(t, newPw, core) {
      const all = resets(), x = all[t];
      if (!x || x.exp < Date.now()) throw new Error('ลิงก์หมดอายุหรือถูกใช้ไปแล้ว — ขอลิงก์ใหม่ได้ที่ "ลืมรหัสผ่าน"');
      if (String(newPw || '').length < 8) throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
      const u = store.getDb().users.find(y => y.id === x.u);
      if (!u) throw new Error('ไม่พบบัญชีนี้แล้ว กรุณาติดต่อเจ้าหน้าที่');
      u.password = hash(newPw); delete u.mustChangePassword; u.passwordChangedAt = Date.now();
      delete all[t]; resets(all); persist();
      const block = core.loginBlock(u);
      if (block) { ss.set(null); store.setUser(null); return { block }; }
      ss.set(u.id); store.setUser(u.id); return {};
    },
    logout() { ss.set(null); store.setUser(null); },
    reset() { localStorage.removeItem(KEY); ss.set(null); store.setDb(buildDemoDb(hash)); store.setUser(null); persist(); },
    fileUrl: (ref) => Promise.resolve(ref),
    pollFast() {}
  };
})();

/* ---------- ระบบจริง: Google Apps Script ----------
   เรียก API ผ่าน google.script.run (เมื่อหน้าเว็บเสิร์ฟจาก Apps Script) หรือ fetch ไปที่ CONFIG.API_URL
   คำสั่งเปลี่ยนข้อมูลทำงานในเบราว์เซอร์ทันที (ตอบสนองเร็ว) แล้วส่งไปให้ server ทำซ้ำและบันทึกจริง
   ถ้า server ปฏิเสธ (สิทธิ์ไม่พอ/ข้อมูลไม่ถูกต้อง) จะดึงข้อมูลล่าสุดกลับมาแทนและแจ้งผู้ใช้ */
var GasBackend = (function () {
  const TOKEN = 'ssc-token', SNAP = 'ssc-snap';
  let store, queue = Promise.resolve(), pending = 0, timer = null, fast = false;
  let epoch = 0;   // เพิ่มทุกครั้งที่เข้า/ออกระบบ — คำตอบที่ส่งก่อนหน้านั้นจะถูกทิ้ง (กันข้อมูลเก่าทับสถานะใหม่)
  let rev = 0, scope = '';   // รุ่นข้อมูลที่มีอยู่ในเครื่อง — server ส่งมาเฉพาะส่วนที่เปลี่ยนหลังรุ่นนี้ (0 = ขอทั้งชุด)
  const files = new Map();
  const token = { get: () => { try { return localStorage.getItem(TOKEN); } catch (e) { return null; } }, set: (v) => { try { v ? localStorage.setItem(TOKEN, v) : localStorage.removeItem(TOKEN); } catch (e) {} } };

  const checked = (r) => { if (r && r.error) { if (r.code === 'AUTH') { token.set(null); snap.clear(); store.setUser(null); } throw new Error(r.error); } return r; };
  function call(payload) {
    payload.token = token.get();
    payload.since = rev; payload.scope = scope;
    if (typeof google !== 'undefined' && google.script && google.script.run) {
      return new Promise((res, rej) => google.script.run.withSuccessHandler(res).withFailureHandler(rej).api(JSON.stringify(payload))).then(checked);
    }
    if (!CONFIG.API_URL) return Promise.reject(new Error('ยังไม่ได้ตั้งค่า CONFIG.API_URL (assets/js/config.js)'));
    // text/plain = ไม่ต้องมี CORS preflight (Apps Script รองรับ)
    return fetch(CONFIG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) })
      .then(r => r.json()).then(checked);
  }
  /* แคชข้อมูลล่าสุดไว้ในเครื่อง: เปิดเว็บครั้งถัดไปแสดงผลได้ทันที แล้วค่อยอัปเดตจาก server เบื้องหลัง */
  const snap = {
    get() { try { const c = JSON.parse(localStorage.getItem(SNAP) || 'null'); return c && c.tok === token.get() ? c : null; } catch (e) { return null; } },
    set(me) { try { localStorage.setItem(SNAP, JSON.stringify({ tok: token.get(), snapshot: store.getDb(), me: me || null, rev, scope })); } catch (e) { snap.clear(); } },
    clear() { try { localStorage.removeItem(SNAP); } catch (e) {} }
  };
  function apply(r, silent, e) {
    if (e !== undefined && e !== epoch) return;
    const d = r.delta, changed = !!r.snapshot || !!d && (Object.keys(d.sets).length || Object.keys(d.kv).length || d.del.length);
    if (r.snapshot) store.setDb(r.snapshot);
    else if (changed) store.setDb(CoreSync.merge(store.getDb(), d));
    if (r.rev !== undefined) { rev = r.rev; scope = r.scope; }
    if (changed) snap.set(r.me);
    store.setUser(r.me || null);
    if (!silent) store.emitRemote();
  }
  async function sync(silent) { if (pending) return; const e = epoch; apply(await call({ action: 'sync' }), silent, e); }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (document.visibilityState === 'visible') { try { await sync(false); } catch (e) { console.warn(e); } }
      schedule();
    }, fast ? CONFIG.POLL_CHAT_MS : CONFIG.POLL_MS);
  }
  return {
    name: 'gas',
    async init(hooks) {
      store = hooks;
      const c = snap.get();
      if (!c) { apply(await call({ action: 'sync' }), true); schedule(); return; }
      rev = c.rev || 0; scope = c.scope || '';
      apply({ snapshot: c.snapshot, me: c.me, rev, scope }, true);
      /* ข้อมูลจริงมาถึงแล้ว → แจ้งหน้าเว็บให้แสดงใหม่ (ssc-fresh) */
      const e = epoch;
      call({ action: 'sync' }).then(r => { apply(r, false, e); window.dispatchEvent(new Event('ssc-fresh')); }).catch(err => console.warn(err)).then(schedule);
    },
    /* ส่งคำสั่งตามลำดับ — ids = id ที่สร้างในเบราว์เซอร์ ให้ server ใช้ id เดียวกัน */
    commit(m) {
      pending++;
      const e = epoch;
      queue = queue.then(() => call({ action: m.action, args: m.args, ids: m.ids }))
        .then(r => { pending--; if (!pending) apply(r, true, e); })
        .catch(async (e) => { pending--; store.emitError(e); rev = 0; try { await sync(false); } catch (x) {} });   // ถูกปฏิเสธ → โหลดทั้งชุดใหม่ (ยกเลิกสิ่งที่แก้ในเครื่อง)
      return queue;
    },
    async login(email, password) { const e = ++epoch; rev = 0; const r = await call({ action: 'login', args: [email, password] }); if (e !== epoch) return; token.set(r.token); apply(r, true); },
    async registerOfficer(data) { return call({ action: 'registerOfficer', args: [data] }); },
    async changePassword(oldPw, newPw) { const e = epoch; apply(await call({ action: 'changePassword', args: [oldPw, newPw] }), true, e); },
    /* ลืมรหัสผ่าน: server ส่งลิงก์ทางอีเมล · ตั้งรหัสใหม่สำเร็จ → เข้าสู่ระบบให้ทันที */
    requestReset(email) { return call({ action: 'requestReset', args: [email] }); },
    checkReset(t) { return call({ action: 'checkReset', args: [t] }); },
    async resetPassword(t, newPw) {
      const e = ++epoch; rev = 0;
      const r = await call({ action: 'resetPassword', args: [t, newPw] });
      if (e !== epoch) return {};
      if (r.block) { token.set(null); snap.clear(); store.setUser(null); return { block: r.block }; }
      token.set(r.token); apply(r, true); return {};
    },
    async register(data) { const e = ++epoch; rev = 0; const r = await call({ action: 'register', args: [data] }); if (e !== epoch) return; token.set(r.token); apply(r, true); },
    /* คำสั่งพิเศษที่ไม่เปลี่ยนข้อมูลในระบบ (เช่น แจ้งเตือน push) */
    rpc(action, args) { return call({ action, args: args || [] }); },
    logout(endpoint) { call({ action: 'logout', args: endpoint ? [endpoint] : [] }).catch(() => {}); token.set(null); snap.clear(); epoch++; rev = 0; store.setUser(null); sync(false).catch(() => {}); },
    reset() { throw new Error('ระบบจริงไม่มีการรีเซ็ตข้อมูลสาธิต'); },
    /* ไฟล์ใน Google Drive ("drive:<id>") — ขอผ่าน API เพื่อตรวจสิทธิ์ แล้วแคชไว้ */
    fileUrl(ref) {
      if (!ref || !String(ref).startsWith('drive:')) return Promise.resolve(ref);
      if (!files.has(ref)) files.set(ref, call({ action: 'getFile', args: [ref] }).then(r => r.dataUrl).catch(e => { files.delete(ref); throw e; }));
      return files.get(ref);
    },
    pollFast(on) { if (fast !== on) { fast = on; schedule(); } },
    /* รอให้คำสั่งที่ค้างส่งถึง server ครบ (ใช้ก่อนอัปเดตแอป) */
    flush() { return queue.catch(() => {}); },
    busy() { return pending; }
  };
})();
