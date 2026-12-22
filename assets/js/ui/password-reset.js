/* ลืมรหัสผ่าน
   1) หน้าเข้าสู่ระบบ → "ลืมรหัสผ่าน?" → กรอกอีเมล (ดึงจากช่องอีเมลที่กรอกไว้) → ส่งลิงก์
   2) ระบบส่งอีเมลที่มีลิงก์ #/reset/<token> (ใช้ได้ 1 ชั่วโมง ครั้งเดียว — gas/Auth.js)
   3) เปิดลิงก์ → ตั้งรหัสผ่านใหม่ → เข้าสู่ระบบให้ทันที (เครื่องอื่นที่ค้างอยู่ในระบบต้องเข้าใหม่)
   โหมดสาธิต: ไม่ส่งอีเมลจริง แสดงปุ่มเปิดลิงก์แทน */
(function () {
  const U = window.UI;
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const WAIT = 60;   // วินาที ก่อนขอส่งซ้ำ (ตรงกับ server)
  let lastSent = 0;

  function forgotDialog(preset) {
    const back = U.modal(`<div class="pr" id="pr"></div>`);
    back.classList.add('pr-back');
    const box = back.querySelector('#pr');
    const head = (title, sub, ic) => `<div class="flex between"><span></span><button type="button" class="btn btn-ghost btn-sm btn-icon" data-close aria-label="ปิด">${U.icon('x')}</button></div>
      <div class="pr-ic">${U.icon(ic)}</div><h3 class="pr-title">${title}</h3><p class="pr-sub">${sub}</p>`;

    function ask(email, err) {
      box.innerHTML = `${head('ลืมรหัสผ่าน?', 'กรอกอีเมลที่ใช้สมัครหรือใช้เข้าสู่ระบบ ระบบจะส่งลิงก์สำหรับตั้งรหัสผ่านใหม่ไปให้ทางอีเมล', 'lock')}
        <form id="prForm" novalidate>
          <div class="field${err ? ' invalid' : ''}"><label for="pr-email">อีเมล</label>
            <input class="input" id="pr-email" name="email" type="email" inputmode="email" autocomplete="email" placeholder="xxxxxxxxxxx@g.swu.ac.th" value="${U.esc(email || '')}">
            <span class="err">${U.esc(err || 'กรุณากรอกอีเมลให้ถูกต้อง')}</span></div>
          <button class="btn btn-block" id="prSend">${U.icon('send')} ส่งลิงก์ตั้งรหัสผ่านใหม่</button>
        </form>
        <p class="pr-foot">${U.icon('shield')}<span>จำอีเมลไม่ได้ หรือไม่มีอีเมลในระบบ? ติดต่อเจ้าหน้าที่ศูนย์กีฬาสิรินธรเพื่อรีเซ็ตรหัสผ่าน</span></p>`;
      const f = box.querySelector('#prForm');
      setTimeout(() => f.email.focus(), 50);
      f.onsubmit = async (e) => {
        e.preventDefault();
        const v = f.email.value.trim().toLowerCase();
        if (/^\d{11}$/.test(v)) return ask(v, 'กรุณากรอกอีเมล (ไม่ใช่รหัสนิสิต)');
        if (!EMAIL_RE.test(v)) return ask(v);
        const btn = f.querySelector('#prSend'); btn.disabled = true; btn.innerHTML = '<i class="upd-spin"></i> กำลังส่ง…';
        try { const r = await Store.requestReset(v); lastSent = Date.now(); sent(v, r || {}); }
        catch (err) { ask(v, err.message); }
      };
    }

    function sent(email, r) {
      box.innerHTML = `${head('ตรวจสอบอีเมลของคุณ', `ถ้า <b>${U.esc(email)}</b> มีบัญชีในระบบ คุณจะได้รับอีเมล “ตั้งรหัสผ่านใหม่” ภายใน 1–2 นาที`, 'send')}
        <ol class="pr-steps">
          <li><span>1</span><div>เปิดอีเมลจาก <b>ศูนย์กีฬาสิรินธร มศว</b></div></li>
          <li><span>2</span><div>กดปุ่ม <b>“ตั้งรหัสผ่านใหม่”</b> ในอีเมล</div></li>
          <li><span>3</span><div>ตั้งรหัสผ่านใหม่ แล้วระบบจะเข้าสู่ระบบให้ทันที</div></li>
        </ol>
        <div class="notice tone-neutral small">${U.icon('clock')}<span>ลิงก์ใช้ได้ <b>1 ชั่วโมง</b> และใช้ได้ครั้งเดียว · ไม่เห็นอีเมล? ดูในโฟลเดอร์ <b>จดหมายขยะ (Spam / Junk)</b></span></div>
        ${r.demoLink ? `<div class="demo-box">${U.icon('eye')} <b>โหมดสาธิต:</b> ไม่ได้ส่งอีเมลจริง — ระบบจริงจะส่งลิงก์นี้ทางอีเมล<br><a class="btn btn-sm mt-1" href="${U.esc(r.demoLink)}" data-close>เปิดลิงก์ตั้งรหัสผ่านใหม่</a></div>` : ''}
        <div class="pr-nav"><button type="button" class="btn btn-ghost" id="prAgain" disabled>ส่งอีกครั้ง</button><button type="button" class="btn" data-close>เรียบร้อย</button></div>
        <button type="button" class="btn btn-link btn-sm pr-other" id="prOther">ใช้อีเมลอื่น</button>`;
      const again = box.querySelector('#prAgain');
      const tick = () => {
        if (!box.isConnected) return;
        const left = Math.ceil(WAIT - (Date.now() - lastSent) / 1000);
        if (left > 0) { again.textContent = `ส่งอีกครั้ง (${left})`; again.disabled = true; setTimeout(tick, 1000); }
        else { again.textContent = 'ส่งอีกครั้ง'; again.disabled = false; }
      };
      tick();
      again.onclick = async () => {
        again.disabled = true; again.textContent = 'กำลังส่ง…';
        try { const r2 = await Store.requestReset(email); lastSent = Date.now(); U.toast('ส่งลิงก์อีกครั้งแล้ว'); sent(email, r2 || {}); }
        catch (err) { U.toast(err.message, true); tick(); }
      };
      box.querySelector('#prOther').onclick = () => ask('');
    }
    ask(preset);
  }

  /* หน้า #/reset/<token> — ตั้งรหัสผ่านใหม่จากลิงก์ในอีเมล */
  function resetPage([token]) {
    const card = (html) => { U.app.innerHTML = `<div class="auth-wrap"><div class="card card-shadow auth-card"><img class="auth-logo" src="assets/images/ssc-logo.png" alt="ศูนย์กีฬาสิรินธร">${html}</div></div>`; };
    card(`<div class="eyebrow">${U.chev()} Reset password</div><h2>ตั้งรหัสผ่านใหม่</h2><p class="muted"><i class="upd-spin"></i> กำลังตรวจสอบลิงก์…</p>`);
    const bad = (msg) => {
      card(`<div class="pr-ic warn">${U.icon('clock')}</div><h2 class="pr-title">ลิงก์ใช้ไม่ได้แล้ว</h2>
        <p class="pr-sub">${U.esc(msg)}</p>
        <button type="button" class="btn btn-block" id="prNew">${U.icon('send')} ขอลิงก์ใหม่</button>
        <a class="btn btn-ghost btn-block mt-1" href="#/login">กลับไปหน้าเข้าสู่ระบบ</a>`);
      U.$('#prNew').onclick = () => forgotDialog('');
    };
    Promise.resolve(Store.ready).catch(() => {}).then(() => Store.checkReset(token)).then((info) => {
      card(`<div class="eyebrow">${U.chev()} Reset password</div>
        <h2>ตั้งรหัสผ่านใหม่</h2>
        <p class="muted small">สำหรับบัญชี <b>${U.esc(info.email || '')}</b></p>
        <form id="rsForm" novalidate>
          <div class="field"><label for="rs-pw">รหัสผ่านใหม่</label>
            <div class="pr-pw"><input class="input" id="rs-pw" name="pw" type="password" autocomplete="new-password"><button type="button" class="btn btn-ghost btn-sm btn-icon" data-eye aria-label="แสดงรหัสผ่าน">${U.icon('eye')}</button></div>
            <span class="hint">อย่างน้อย 8 ตัวอักษร</span><span class="err">รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร</span></div>
          <div class="pr-meter" aria-hidden="true"><i></i><i></i><i></i></div>
          <div class="field"><label for="rs-pw2">ยืนยันรหัสผ่านใหม่</label><input class="input" id="rs-pw2" name="pw2" type="password" autocomplete="new-password"><span class="err">รหัสผ่านไม่ตรงกัน</span></div>
          <button class="btn btn-block" id="rsSave">${U.icon('check')} บันทึกรหัสผ่านใหม่และเข้าสู่ระบบ</button>
        </form>
        <p class="pr-foot">${U.icon('shield')}<span>หลังตั้งรหัสใหม่ อุปกรณ์อื่นที่เข้าสู่ระบบค้างไว้จะต้องเข้าสู่ระบบใหม่</span></p>`);
      const f = U.$('#rsForm');
      f.querySelector('[data-eye]').onclick = () => { const t = f.pw.type === 'password' ? 'text' : 'password'; f.pw.type = t; f.pw2.type = t; };
      f.pw.oninput = () => {
        const v = f.pw.value, s = v.length < 8 ? (v ? 1 : 0) : 1 + (v.length >= 10) + (/[0-9]/.test(v) && /[a-zA-Zก-๙]/.test(v));
        f.querySelector('.pr-meter').dataset.s = s;
        if (v.length >= 8) f.pw.closest('.field').classList.remove('invalid');
      };
      f.pw2.oninput = () => { if (f.pw2.value === f.pw.value) f.pw2.closest('.field').classList.remove('invalid'); };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const ok1 = f.pw.value.length >= 8, ok2 = f.pw2.value === f.pw.value && ok1;
        f.pw.closest('.field').classList.toggle('invalid', !ok1);
        f.pw2.closest('.field').classList.toggle('invalid', ok1 && !ok2);
        if (!ok1 || !ok2) return;
        const btn = U.$('#rsSave'); btn.disabled = true; btn.innerHTML = '<i class="upd-spin"></i> กำลังบันทึก…';
        try {
          const r = await Store.resetPassword(token, f.pw.value);
          if (r.block) { U.toast('ตั้งรหัสผ่านใหม่แล้ว — ' + r.block); location.replace('#/login'); return; }
          const u = r.user;
          U.toast('ตั้งรหัสผ่านใหม่เรียบร้อย — เข้าสู่ระบบแล้ว');
          location.replace(!u ? '#/login' : u.role === 'admin' ? '#/admin' : Store.isStaff(u) ? '#/work' : '#/portal');
        } catch (err) {
          if (/ลิงก์/.test(err.message)) return bad(err.message);
          U.toast(err.message, true); btn.disabled = false; btn.innerHTML = `${U.icon('check')} บันทึกรหัสผ่านใหม่และเข้าสู่ระบบ`;
        }
      };
      setTimeout(() => f.pw.focus(), 50);
    }).catch(err => bad(err.message));
  }

  EXT.routes.reset = resetPage;
  EXT.routes.forgot = () => { location.replace('#/login'); setTimeout(() => forgotDialog(''), 50); };
  window.PasswordReset = { open: forgotDialog };
})();
