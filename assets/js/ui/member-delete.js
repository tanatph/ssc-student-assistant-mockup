/* ลบนิสิตช่วยงาน / ผู้สมัคร (แอดมิน) — ปุ่มในหน้ารายละเอียด (#/admin/applicants/<id>)
   เลือกได้ 2 แบบ (core/m-members.js): ลบบัญชีแต่เก็บประวัติ · ลบถาวรทุกอย่าง */
(function () {
  const U = window.UI;
  const n = (x) => Number(x || 0).toLocaleString('th-TH');

  function open(a) {
    const S = Store, f = S.memberFootprint(a.id) || {};
    const staff = a.status === 'passed' || a.status === 'resigned';
    const who = staff ? 'นิสิตช่วยงาน' : 'ผู้สมัคร';
    const name = a.profile.fullName || S.chatName(a.userId);
    const history = (f.attendance > 0 || f.certs > 0) && !a.removedAt;   // ลบบัญชีไปแล้ว → เหลือแบบลบถาวร
    let mode = history ? 'keep' : 'purge';
    const chips = [
      [U.icon('clock'), 'ประวัติลงเวลา', f.attendance], [U.icon('calendar'), 'เวรในตาราง', f.shifts], [U.icon('award'), 'ใบประกาศ', f.certs],
      [U.icon('megaphone'), 'งานเพิ่มเติม', f.jobs], [U.icon('chat'), 'ข้อความแชท', f.messages], [U.icon('eye'), 'ข้อมูลใบหน้า', f.face ? 'มี' : 'ไม่มี']
    ];
    const back = U.modal(`<div class="md" id="md"></div>`);
    back.classList.add('md-back');
    const box = back.querySelector('#md');
    const draw = () => {
      box.innerHTML = `
        <div class="flex between"><h3 class="mb-0">${U.icon('trash')} ลบ${who}</h3><button type="button" class="btn btn-ghost btn-sm btn-icon" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <div class="md-who">${U.avatar(a.userId, 40)}<div><b>${U.esc(name)}</b><small>${U.esc(a.profile.studentId || '')}${S.userOf(a)?.email ? ' · ' + U.esc(S.userOf(a).email) : ''}</small></div></div>
        <div class="md-chips">${chips.map(([ic, t, v]) => `<span>${ic}${t} <b>${typeof v === 'number' ? n(v) : v}</b></span>`).join('')}</div>
        ${a.status === 'passed' ? `<div class="notice tone-info small">${U.icon('award')}<span>ถ้าน้อง<b>เลิกทำงานตามปกติ</b> แนะนำให้ใช้ “สิ้นสุดการทำงาน / ใบประกาศ” แทน เพื่อออกใบประกาศและเก็บประวัติครบ</span></div>` : ''}
        <div class="md-opts">
          <label class="md-opt${mode === 'keep' ? ' on' : ''}${history ? '' : ' off'}">
            <input type="radio" name="mdMode" value="keep" ${mode === 'keep' ? 'checked' : ''} ${history ? '' : 'disabled'}>
            <div><b>ลบบัญชี แต่เก็บประวัติ ${history ? '<i class="badge tone-good">แนะนำ</i>' : ''}</b>
              <ul><li class="del">ลบ: บัญชีเข้าสู่ระบบ อีเมล ข้อมูลติดต่อ เอกสาร ข้อมูลใบหน้า${f.upcomingShifts ? ` เวรที่ยังไม่ถึง ${n(f.upcomingShifts)} ช่อง` : ''}</li>
                <li class="keep">เก็บ: ชื่อ–รหัสนิสิต ประวัติลงเวลา ${n(f.attendance)} รายการ ใบประกาศ ${n(f.certs)} ใบ — ยังอยู่ใน timesheet และรายงาน</li></ul>
              ${history ? '' : `<small class="muted">${a.removedAt ? 'ลบบัญชีไปแล้ว — เหลือเฉพาะประวัติ' : 'ไม่มีประวัติลงเวลาหรือใบประกาศ — ใช้แบบลบถาวรได้เลย'}</small>`}</div>
          </label>
          <label class="md-opt danger${mode === 'purge' ? ' on' : ''}">
            <input type="radio" name="mdMode" value="purge" ${mode === 'purge' ? 'checked' : ''}>
            <div><b>ลบถาวรทุกอย่าง</b>
              <ul><li class="del">ลบ: บัญชี ใบสมัคร เอกสาร ใบหน้า เวรทั้งหมด ประวัติลงเวลา ใบประกาศ แลกเวร แจ้งเตือน ข้อความแชท</li>
                <li class="muted">เหมาะกับบัญชีซ้ำ บัญชีทดสอบ หรือกรอกผิด — <b>กู้คืนไม่ได้</b></li></ul></div>
          </label>
        </div>
        ${f.incidents ? `<p class="small muted mb-0">${U.icon('alert')} รายงานเหตุ ${n(f.incidents)} เรื่องจะยังเก็บไว้ (บันทึกความปลอดภัยของศูนย์)</p>` : ''}
        <div class="field mb-0"><label for="mdConfirm">${mode === 'purge' ? 'พิมพ์คำว่า <b>ลบถาวร</b> เพื่อยืนยัน' : 'พิมพ์คำว่า <b>ลบ</b> เพื่อยืนยัน'}</label>
          <input class="input" id="mdConfirm" autocomplete="off" placeholder="${mode === 'purge' ? 'ลบถาวร' : 'ลบ'}"></div>
        <div class="md-nav"><button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-danger" id="mdGo" disabled>${U.icon('trash')} ${mode === 'purge' ? 'ลบถาวร' : 'ลบบัญชี'}</button></div>`;
      const word = mode === 'purge' ? 'ลบถาวร' : 'ลบ', go = box.querySelector('#mdGo'), inp = box.querySelector('#mdConfirm');
      inp.oninput = () => { go.disabled = inp.value.trim() !== word; };
      box.querySelectorAll('[name=mdMode]').forEach(r => r.onchange = () => { mode = r.value; draw(); });
      go.onclick = () => {
        go.disabled = true;
        try {
          const r = S.deleteMember(a.id, mode);
          back.remove();
          U.toast(`${mode === 'purge' ? 'ลบถาวร' : 'ลบบัญชี'} “${r.name}” แล้ว${r.removedShifts ? ` — ลบเวร ${r.removedShifts} ช่อง (เพิ่มคนแทนได้ที่ตารางเวร)` : ''}`);
          location.hash = '#/admin/applicants';
        } catch (e) { U.toast(e.message, true); go.disabled = false; }
      };
    };
    draw();
  }
  window.MemberDelete = { open };
})();
