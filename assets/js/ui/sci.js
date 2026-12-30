/* หน้าแอดมิน: ตารางเวรนักวิทยาศาสตร์การกีฬา (พี่ ๆ นักวิทย์) — ดูแลทุกพื้นที่ จึงไม่มีจุดปฏิบัติงาน
   #/admin/sci/YYYY-MM = ตารางเดือน · #/admin/sci/settings = รายชื่อ วันที่ไม่สะดวก และกะ */
(function () {
  const U = window.UI, S = window.Store, T = S.util, W = window.WorkUI, O = window.OffUI, { WD, WDL, ORDER } = O;
  const BASE = '#/admin/sci';
  const tag = (d) => `<i class="sh-tag sh-${d.id}">${U.esc(d.name.replace('กะ', ''))}</i>`;
  const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  /* รูปโปรไฟล์: มีบัญชี = รูปจริง · เพิ่มแค่ชื่อ = ตัวอักษรแรก */
  const face = (id, size, cls = '') => {
    const m = S.sciMember(id), n = S.sciName(id);
    return m && m.userId ? U.avatar(m.userId, size, cls) : `<span class="av ${cls}" style="--s:${size}px;--h:${hue(n)}" aria-hidden="true">${U.esc((n.replace(/^พี่\s*/, '').replace(/^[เแโใไ]/, '') || '?').charAt(0))}</span>`;
  };
  const attempt = (fn) => { try { fn(); return true; } catch (e) { U.toast(e.message, true); return false; } };
  const offText = O.text;

  /* ---------- ตารางเดือน ---------- */
  function view(main, seg) {
    if (seg === 'settings') return settings(main);
    const today = T.dateKey(), ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(seg) ? seg : today.slice(0, 7);
    const r = S.sciRoster(ym), draft = r && r.status === 'draft', people = S.sciActive(), issues = S.sciIssues(ym), warn = new Set(issues.map(i => i.id).filter(Boolean));
    const me = S.sciMine(S.currentUser().id), shifts = S.sciShifts().filter(d => d.on !== false || (r && r.shifts.some(s => s.shift === d.id)));
    const order = (a, b) => S.sciShifts().findIndex(d => d.id === a.shift) - S.sciShifts().findIndex(d => d.id === b.shift);
    const rows = r ? S.sciMembers().filter(m => people.includes(m) || r.shifts.some(s => s.who === m.id)).concat([...new Set(r.shifts.map(s => s.who).filter(Boolean))].map(S.sciMember).filter(m => m && m.removed)) : [];
    const cnt = (id, sh) => r.shifts.filter(s => s.who === id && (!sh || s.shift === sh)).length;
    const now = ym === today.slice(0, 7) && r && !draft ? r.shifts.filter(s => s.date === today && s.who).sort(order) : [];
    const mine = me && r ? r.shifts.filter(s => s.who === me && s.date >= today).sort((a, b) => a.date.localeCompare(b.date)) : [];
    main.innerHTML = `
      <div class="admin-head">
        <div><h2>ตารางเวรนักวิทย์</h2><span class="muted small">นักวิทยาศาสตร์การกีฬา · ดูแลทุกพื้นที่ · ${shifts.map(d => `${U.esc(d.name)} ${d.start}–${d.end} น.`).join(' · ')}</span></div>
        ${W.MONTH_NAV(ym, BASE)}
      </div>
      <div class="card mb-2 roster-bar">
        <div>${r ? (draft ? `<span class="badge tone-warn">${U.icon('edit')}ฉบับร่าง — กดที่วันเพื่อแก้ไข</span>` : `<span class="badge tone-good">${U.icon('lock')}ยืนยันแล้ว ${U.fmtDateTime(r.confirmedAt)}</span>`) : '<span class="badge tone-neutral">ยังไม่มีตาราง</span>'}
          ${r ? `<small class="muted">${r.shifts.filter(s => s.who).length} เวร · ${issues.length ? `<span style="color:var(--amber)">พบ ${issues.length} จุดที่ควรตรวจ</span>` : 'ไม่พบปัญหา ✓'}</small>` : ''}
          ${now.length ? `<small class="sci-now">เวรวันนี้: ${now.map(s => `<b>${U.esc(S.sciName(s.who))}</b> ${tag(S.sciShift(s.shift))}`).join(' ')}</small>` : ''}</div>
        <div class="flex">
          <button class="btn btn-ghost btn-sm" id="sciHol">${U.icon('calendar')} วันหยุด</button>
          <a class="btn btn-ghost btn-sm" id="sciSet" href="${BASE}/settings">${U.icon('users')} รายชื่อและวันที่ไม่สะดวก</a>
          ${r ? `<button class="btn btn-ghost btn-sm" id="sciPdf">${U.icon('download')} ดาวน์โหลด PDF</button>` : ''}
          ${people.length && (!r || draft) ? `<button class="btn ${r ? 'btn-ghost' : ''} btn-sm" id="sciGen">${U.icon('settings')} ${r ? 'จัดเวรใหม่อัตโนมัติ' : 'สร้างตารางอัตโนมัติ'}</button>` : ''}
          ${draft ? `<button class="btn btn-sm" id="sciOk">${U.icon('check')} ยืนยันเวร</button>` : ''}
          ${r && !draft ? `<button class="btn btn-ghost btn-sm" id="sciUnlock">${U.icon('unlock')} ปลดล็อกเพื่อจัดใหม่</button>` : ''}
        </div>
      </div>
      ${r ? `<div class="dash-grid">
        <div class="card span-8 rc-card sci-cal">
          <div class="legend mb-2">${shifts.map(d => `<span>${tag(d)}${U.esc(d.name)} ${d.start}–${d.end}</span>`).join('')}${me ? '<span><i class="sci-me-dot"></i>เวรของฉัน</span>' : ''}</div>
          ${W.calendar(ym, d => {
            const list = r.shifts.filter(s => s.date === d).sort(order);
            return list.length ? `<div class="rc-list">${list.map(s => `<span class="rc-chip shc-${s.shift} ${s.who ? '' : 'empty'} ${warn.has(s.id) ? 'warn' : ''} ${me && s.who === me ? 'me' : ''}" title="${U.esc(S.sciShiftLabel(s.shift))} · ${s.who ? U.esc(S.sciName(s.who)) : 'ว่าง'}">${s.who ? face(s.who, 16, 'av-xs') : ''}<span class="nm">${s.who ? U.esc(S.sciName(s.who).replace(/^พี่\s*(?=.)/, '')) : 'ว่าง'}</span></span>`).join('')}</div>` : '';
          }, true, d => S.sciNeeds(d).length > 0 || r.shifts.some(s => s.date === d))}
          <p class="small muted mt-2 mb-0">${U.icon('edit')} กดที่วันในปฏิทินเพื่อเปลี่ยนคน${draft ? '' : ' — ระบบแจ้งเฉพาะพี่ที่เวรเปลี่ยน'}</p>
        </div>
        <div class="span-4 grid" style="align-content:start">
          ${mine.length ? `<div class="card"><h3>เวรของฉัน</h3><ul class="sci-mine">${mine.map(s => `<li><b>${T.thDate(s.date, { weekday: 'short', day: 'numeric', month: 'short' })}</b> ${tag(S.sciShift(s.shift))}<span class="muted small">${S.sciShift(s.shift).start}–${S.sciShift(s.shift).end} น.</span></li>`).join('')}</ul></div>` : ''}
          <div class="card"><h3>เวรต่อคน</h3>
            <div class="table-wrap" style="border:0"><table class="table compact rs-count"><thead><tr><th>ชื่อ</th><th>รวม</th>${shifts.map(d => `<th title="${U.esc(d.name)}">${tag(d)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map(m => `<tr><td><span class="who-cell">${face(m.id, 22)}<span>${U.esc(S.sciName(m.id))}${offText(m) ? `<small class="sci-off">ไม่สะดวก ${U.esc(offText(m))}</small>` : ''}</span></span></td><td><b>${cnt(m.id)}</b></td>${shifts.map(d => `<td>${cnt(m.id, d.id)}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="4" class="muted">ยังไม่มีรายชื่อ</td></tr>'}</tbody></table></div></div>
          <div class="card"><h3>ตรวจตาราง</h3>${issues.length ? `<ul class="issue-list">${issues.map(i => `<li>${U.icon('alert')}${U.esc(i.text)}</li>`).join('')}</ul>` : `<div class="notice tone-good small">${U.icon('checkc')}มีคนครบทุกเวร ไม่มีใครอยู่เวรในวันที่ไม่สะดวก และจำนวนเวรใกล้เคียงกัน</div>`}</div>
        </div>
      </div>` : `<div class="card empty">${U.icon('calendar')}${people.length ? `<p>ยังไม่มีตารางเวร${T.thMonth(ym)} กด “สร้างตารางอัตโนมัติ” ระบบจะเฉลี่ยเวรให้เท่ากัน และเว้นวันที่แต่ละคนไม่สะดวก</p>` : `<p>เริ่มจากเพิ่มรายชื่อพี่ ๆ นักวิทย์ และเลือกวันที่แต่ละคนไม่สะดวก</p><a class="btn" href="${BASE}/settings">เพิ่มรายชื่อ</a>`}</div>`}`;
    const again = () => view(main, ym), on = (id, fn) => { const b = U.$(id, main); if (b) b.onclick = fn; };
    U.$$('.cal-d[data-date]', main).forEach(c => { c.onclick = () => dayDialog(ym, c.dataset.date, again); c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.click(); } }; });
    on('#sciHol', () => W.holidayDialog(ym, null, again));
    on('#sciPdf', () => RosterPDF.sci(ym));
    on('#sciGen', () => { if (r && !confirm('จัดเวรใหม่ทั้งเดือน? การแก้ไขด้วยมือจะหายไป')) return; if (attempt(() => S.generateSciRoster(ym))) { U.toast('จัดเวรแล้ว ตรวจและแก้ไขได้ก่อนยืนยัน'); again(); } });
    on('#sciOk', () => {
      if (!confirm(issues.length ? `ยังมี ${issues.length} จุดที่ควรตรวจ ต้องการยืนยันเลยหรือไม่?` : `ยืนยันตารางเวรนักวิทย์${T.thMonth(ym)}? พี่ที่มีบัญชีในระบบจะได้รับแจ้งเตือนและอีเมล`)) return;
      if (attempt(() => S.confirmSciRoster(ym))) { U.toast('ยืนยันเวรแล้ว — แจ้งพี่ที่มีบัญชีในระบบแล้ว'); again(); }
    });
    on('#sciUnlock', () => { if (confirm('ปลดล็อกกลับเป็นฉบับร่าง? ถ้าต้องการเปลี่ยนแค่บางวัน กดที่วันในปฏิทินได้เลยโดยไม่ต้องปลดล็อก') && attempt(() => S.unlockSciRoster(ym))) again(); });
  }

  /* ---------- หน้าต่างรายวัน: เปลี่ยน/เพิ่ม/ลบคน ---------- */
  function dayDialog(ym, date, onChange) {
    const m = U.modal(''); m.classList.add('roster-day');
    const render = () => {
      const r = S.sciRoster(ym), day = r.shifts.filter(s => s.date === date), hol = S.holiday(date), needs = S.sciNeeds(date);
      const count = (id) => r.shifts.filter(s => s.who === id).length;
      const opt = (s) => S.sciMembers().filter(x => x.active !== false || x.id === s.who).map(x => {
        const busy = day.find(y => y !== s && y.who === x.id), off = S.sciOff(x.id, date);
        return `<option value="${x.id}" ${s.who === x.id ? 'selected' : ''} ${busy ? 'disabled' : ''}>${U.esc(S.sciName(x.id))} · เดือนนี้ ${count(x.id)} เวร${busy ? ` · มี${U.esc(S.sciShift(busy.shift).name)}แล้ว` : ''}${off ? ` · ⚠ ${off}` : ''}</option>`;
      }).join('') + (s.who && (S.sciMember(s.who) || {}).removed ? `<option value="${s.who}" selected>${U.esc(S.sciName(s.who))} (ออกจากรายชื่อแล้ว)</option>` : '');
      const offs = S.sciActive().filter(x => S.sciOff(x.id, date));
      U.$('.modal', m).innerHTML = `
        <div class="flex between mb-1"><div><h3 class="mb-0">${T.thDate(date)}</h3><span class="small muted">${hol ? `วันหยุด: <b>${U.esc(hol.name)}</b>` : needs.length ? 'ดูแลทุกพื้นที่' : 'วันนี้ไม่ได้ตั้งให้มีเวร — เพิ่มเวรพิเศษได้'}</span></div>
          <button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        ${offs.length ? `<div class="notice tone-info small mb-2">${U.icon('user')}<span>ไม่สะดวกวันนี้: ${offs.map(x => `<b>${U.esc(S.sciName(x.id))}</b>`).join(', ')}</span></div>` : ''}
        ${S.sciShifts().filter(d => d.on !== false || day.some(s => s.shift === d.id)).map(d => {
          const list = day.filter(s => s.shift === d.id), want = (needs.find(n => n.shift === d.id) || {}).n || 0, got = list.filter(s => s.who).length;
          return `<div class="rd-shift"><div class="rd-shift-head">${tag(d)}<b>${U.esc(d.name)}</b><span class="muted small">${d.start}–${d.end} น.</span><small class="${got < want ? 'warn-text' : 'muted'}">${got}/${want} คน</small></div>
            ${list.length ? `<div class="rd-group">${list.map(s => `<div class="rd-row ${s.who && S.sciOff(s.who, date) ? 'warn' : ''}">${s.who ? face(s.who, 28) : '<span class="av av-empty" style="--s:28px"></span>'}
              <select class="input rd-sel" data-id="${s.id}" aria-label="คนอยู่เวร${U.esc(d.name)}"><option value="">— ว่าง —</option>${opt(s)}</select>
              <button class="btn btn-ghost btn-icon btn-sm" data-rm="${s.id}" title="ลบช่องนี้" aria-label="ลบช่องนี้">${U.icon('x')}</button></div>`).join('')}</div>` : ''}
            <button class="btn btn-ghost btn-sm rd-add" data-add="${d.id}">${U.icon('users')} + เพิ่มคน${U.esc(d.name)}</button></div>`;
        }).join('')}
        <p class="small muted mt-2 mb-0">1 คนอยู่ได้ 1 กะต่อวัน${r.status === 'confirmed' ? ' · ตารางยืนยันแล้ว เมื่อเปลี่ยนคน ระบบแจ้งเฉพาะพี่ที่เวรเปลี่ยน' : ''}</p>`;
      const run = (fn, msg) => { const ok = attempt(fn); if (ok) { U.toast(msg); onChange(); } render(); };
      U.$$('.rd-sel', m).forEach(s => s.onchange = () => {
        const off = s.value && S.sciOff(s.value, date);
        if (off && !confirm(`${S.sciName(s.value)} ${off} ต้องการให้อยู่เวรวันนี้หรือไม่?`)) return render();
        run(() => S.setSciDuty(ym, s.dataset.id, s.value), 'บันทึกการเปลี่ยนเวรแล้ว');
      });
      U.$$('[data-rm]', m).forEach(b => b.onclick = () => { const s = day.find(x => x.id === b.dataset.rm); if (r.status === 'confirmed' && s.who && !confirm(`ลบเวรของ${S.sciName(s.who)}ในวันนี้?`)) return; run(() => S.removeSciDuty(ym, b.dataset.rm), 'ลบช่องเวรแล้ว'); });
      U.$$('[data-add]', m).forEach(b => b.onclick = () => run(() => S.addSciDuty(ym, date, b.dataset.add), 'เพิ่มช่องแล้ว — เลือกคนได้เลย'));
    };
    render();
  }

  /* ---------- ตั้งค่า: รายชื่อ + วันที่ไม่สะดวก + กะ ---------- */
  function settings(main) {
    const list = S.sciMembers(), shifts = S.sciShifts().map(d => Object.assign({}, d, { need: d.need.slice() }));
    main.innerHTML = `
      <div class="admin-head"><div><a class="small" href="${BASE}">‹ กลับไปตารางเวรนักวิทย์</a><h2>ตั้งค่าเวรนักวิทย์</h2></div></div>
      <div class="card mb-2">
        <div class="flex between mb-1"><h3 class="mb-0">รายชื่อและวันที่ไม่สะดวก${list.length ? ` <span class="muted small">· ${list.length} คน</span>` : ''}</h3><button class="btn btn-sm" id="sciAdd">+ เพิ่มรายชื่อ</button></div>
        <p class="small muted">กดที่ชื่อเพื่อเลือกวันที่ไม่สะดวก — ระบบจะไม่จัดเวรให้ในวันนั้น · เห็นเฉพาะเจ้าหน้าที่</p>
        <div class="sci-list">${list.map(m => `<button type="button" class="sci-row ${m.active === false ? 'paused' : ''}" data-edit="${m.id}">${face(m.id, 38)}
            <span class="sci-who"><b>${U.esc(S.sciName(m.id))}</b>${m.active === false ? ' <span class="badge tone-neutral">พักเวร</span>' : S.sciBlocked(m.id) ? ' <span class="badge tone-warn">บัญชีถูกระงับ</span>' : ''}<small class="muted">${S._sciReal(m.id) ? 'ชื่อจริง ' + U.esc(S._sciReal(m.id)) : '<span class="warn-text">ยังไม่ได้ใส่ชื่อจริง</span>'} · ${m.phone ? 'โทร ' + T.phoneTh(m.phone) : '<span class="warn-text">ยังไม่มีเบอร์ติดต่อ</span>'} · ${m.userId ? 'ได้รับแจ้งเตือนผ่านบัญชีเจ้าหน้าที่' : 'ไม่ได้ผูกบัญชี จึงไม่ได้รับแจ้งเตือน'}${m.note ? ' · ' + U.esc(m.note) : ''}</small></span>
            ${O.chips(m)}${U.icon('edit')}</button>`).join('') || `<div class="empty">${U.icon('users')}<p>ยังไม่มีรายชื่อ กด “+ เพิ่มรายชื่อ” เพื่อเริ่มต้น</p></div>`}</div>
        ${list.length ? '<p class="small muted mt-1 mb-0"><i class="sci-key"></i> = ไม่สะดวกทุกสัปดาห์</p>' : ''}
      </div>
      <div class="card mb-2">
        <div class="flex between mb-1"><h3 class="mb-0">เบอร์ติดต่ออื่น (ไม่อยู่เวร)</h3><button class="btn btn-ghost btn-sm" id="sciTelAdd">+ เพิ่มเบอร์</button></div>
        <p class="small muted">เช่น หัวหน้างาน — แสดงในไฟล์ PDF ตารางเวรคู่กับเบอร์พี่ ๆ นักวิทย์ แต่ระบบไม่จัดเวรให้</p>
        <div class="sci-list">${S.sciOthers().map(c => `<button type="button" class="sci-row" data-tel="${c.id}"><span class="av" style="--s:38px;--h:${hue(c.name)}" aria-hidden="true">${U.esc((c.name.replace(/^พี่\s*/, '').replace(/^[เแโใไ]/, '') || '?').charAt(0))}</span>
            <span class="sci-who"><b>${U.esc(c.name)}</b>${c.role ? ` <span class="badge tone-neutral">${U.esc(c.role)}</span>` : ''}<small class="muted">โทร ${T.phoneTh(c.phone)}</small></span><span></span>${U.icon('edit')}</button>`).join('') || '<p class="small muted mb-0">ยังไม่มี</p>'}</div>
      </div>
      <form class="card" id="sciShiftForm"><h3>กะและจำนวนคนต่อวัน</h3>
        <p class="small muted">ใส่ 0 ในวันที่ไม่ต้องมีเวร · วันหยุดใช้ชุดเดียวกับตารางนิสิต · มีผลกับตารางที่สร้างใหม่</p>
        ${shifts.map((d, i) => `<fieldset class="sci-shift" data-i="${i}"><legend>${tag(d)} <label><input type="checkbox" name="on" ${d.on !== false ? 'checked' : ''}> ใช้กะนี้</label></legend>
          <div class="sci-shift-row"><div class="field"><label for="sn${i}">ชื่อกะ</label><input class="input" id="sn${i}" name="name" maxlength="30" required value="${U.esc(d.name)}"></div>
          <div class="field"><label for="ss${i}">เริ่ม</label><input class="input" id="ss${i}" type="time" name="start" required value="${d.start}"></div>
          <div class="field"><label for="se${i}">เลิก</label><input class="input" id="se${i}" type="time" name="end" required value="${d.end}"></div></div>
          <div class="sci-need">${ORDER.map(wd => `<div class="${d.need[wd] ? 'on' : ''}" data-wd="${wd}"><span>${WD[wd]}</span><button type="button" data-n="1" aria-label="เพิ่มคน${d.name} วัน${WDL[wd]}">+</button><b>${d.need[wd]}</b><button type="button" data-n="-1" aria-label="ลดคน${d.name} วัน${WDL[wd]}">−</button></div>`).join('')}</div></fieldset>`).join('')}
        <button class="btn">บันทึกกะและจำนวนคน</button></form>`;
    const again = () => settings(main), f = U.$('#sciShiftForm', main);
    U.$('#sciAdd', main).onclick = () => memberDialog(null, again);
    U.$('#sciTelAdd', main).onclick = () => contactDialog(null, again);
    U.$$('[data-tel]', main).forEach(b => b.onclick = () => contactDialog(S.sciOthers().find(c => c.id === b.dataset.tel), again));
    U.$$('[data-edit]', main).forEach(b => b.onclick = () => memberDialog(b.dataset.edit, again));
    f.onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; const c = b.closest('[data-wd]'), d = shifts[+b.closest('[data-i]').dataset.i], wd = +c.dataset.wd; d.need[wd] = Math.max(0, Math.min(5, d.need[wd] + +b.dataset.n)); U.$('b', c).textContent = d.need[wd]; c.classList.toggle('on', d.need[wd] > 0); };
    f.onsubmit = (e) => {
      e.preventDefault();
      const out = U.$$('.sci-shift', f).map((x, i) => ({ id: shifts[i].id, need: shifts[i].need, on: U.$('[name=on]', x).checked, name: U.$('[name=name]', x).value, start: U.$('[name=start]', x).value, end: U.$('[name=end]', x).value }));
      if (attempt(() => S.saveSciShifts(out))) { U.toast('บันทึกแล้ว — ตารางที่สร้างใหม่จะใช้ค่านี้'); again(); }
    };
  }

  /* เพิ่ม/แก้ไขพี่ 1 คน */
  function memberDialog(id, onSaved) {
    const old = id && S.sciMember(id), m = U.modal('');
    const accPhone = (uid) => { const u = uid && S.officers().find(x => x.id === uid); return u && u.phone || ''; };   // เบอร์ที่ให้ไว้ตอนลงทะเบียนเจ้าหน้าที่
    const st = { userId: old ? old.userId : '', name: old ? old.name : '', offDays: old ? old.offDays.slice() : [], offDates: old ? old.offDates.slice() : [], note: old ? old.note : '', realName: old && old.realName || '', phone: old && old.phone !== undefined ? old.phone : accPhone(old && old.userId), active: old ? old.active !== false : true, pm: T.dateKey().slice(0, 7) };
    const taken = new Set(S.sciMembers().filter(x => x.id !== id).map(x => x.userId)), acc = S.officers().filter(u => (u.role === 'admin' && !taken.has(u.id) && !S.sciExempt(u)) || (old && u.id === old.userId));
    const keep = () => { const f = U.$('#sciForm', m); if (!f) return; if (f.userId) { const was = accPhone(st.userId); st.phone = f.phone.value; if (f.userId.value !== st.userId && (!st.phone || st.phone.replace(/[-\s]/g, '') === was)) st.phone = accPhone(f.userId.value); st.userId = f.userId.value; } if (f.name && f.name.value !== undefined && U.$('#sciName', m)) st.name = U.$('#sciName', m).value; st.note = f.note.value; st.realName = f.realName.value; if (f.active) st.active = f.active.checked; };
    const realHint = () => st.userId ? T.nameParts((S.officers().find(x => x.id === st.userId) || {}).name)[0] : old && !old.userId && !old.realName ? S._sciReal(id) : '';
    const render = () => {
      U.$('.modal', m).innerHTML = `
        <div class="flex between mb-1"><h3 class="mb-0">${old ? U.esc(S.sciName(id)) : 'เพิ่มรายชื่อนักวิทย์'}</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <form id="sciForm">
          <div class="field"><label for="sciAcc">บัญชีเจ้าหน้าที่</label><select class="input" id="sciAcc" name="userId"><option value="">ไม่ผูกบัญชี — ใส่ชื่อเอง</option>${acc.map(u => `<option value="${u.id}" ${st.userId === u.id ? 'selected' : ''}>${U.esc(u.name || S.chatName(u.id))}${u.title ? ' · ' + U.esc(u.title) : ''}</option>`).join('')}</select><span class="hint">ผูกบัญชีแล้วจะได้รับแจ้งเตือนเวรทางแอปและอีเมล · หัวหน้างานและผู้บริหารไม่ต้องอยู่เวร จึงไม่มีในรายการ</span></div>
          <div class="field"><label for="sciName">ชื่อที่แสดงในตาราง${st.userId ? ' (เว้นว่างได้)' : ''}</label><input class="input" id="sciName" name="name" maxlength="40" value="${U.esc(st.name)}" placeholder="${st.userId ? U.esc(S.chatName(st.userId)) : 'เช่น พี่นัท'}" ${st.userId ? '' : 'required'}></div>
          <div class="field"><label for="sciReal">ชื่อจริง (ใช้ในไฟล์ PDF)</label><input class="input" id="sciReal" name="realName" maxlength="60" value="${U.esc(st.realName)}" placeholder="${U.esc(realHint())}"><span class="hint">${realHint() ? 'เว้นว่างได้ ระบบใช้ชื่อจากบัญชีเจ้าหน้าที่' : 'ใส่ชื่อจริงถ้าชื่อที่แสดงในตารางเป็นชื่อเล่น'}</span></div>
          <div class="field"><label for="sciTel">เบอร์ติดต่อเวลาเกิดเหตุ</label><input class="input" id="sciTel" name="phone" type="tel" inputmode="tel" maxlength="14" value="${U.esc(T.phoneTh(st.phone.replace(/[-\s]/g, '')))}" placeholder="08x-xxx-xxxx"><span class="hint">แสดงในไฟล์ PDF ตารางเวรของนักวิทย์และของนิสิตช่วยงาน · เว้นว่างได้ถ้าไม่ต้องการแสดง</span></div>
          ${O.fields(st)}
          <div class="field"><label for="sciNote">หมายเหตุ (ถ้ามี)</label><input class="input" id="sciNote" name="note" maxlength="120" value="${U.esc(st.note)}" placeholder="เช่น ติดสอนช่วงเย็นวันพุธ"></div>
          ${old ? `<label class="hol-skip small mb-2"><input type="checkbox" name="active" ${st.active ? 'checked' : ''}> อยู่เวร (ปิดเมื่อพักเวรชั่วคราว)</label>` : ''}
          <div class="flex between"><button class="btn">${old ? 'บันทึก' : 'เพิ่มรายชื่อ'}</button>${old ? `<button type="button" class="btn btn-ghost btn-sm" id="sciDel">${U.icon('trash')} เอาออกจากรายชื่อ</button>` : ''}</div>
        </form>`;
      const redraw = () => { keep(); O.keepScroll(m, render); };
      O.bind(m, st, redraw);
      U.$('#sciAcc', m).onchange = redraw;
      U.$('#sciForm', m).onsubmit = (e) => {
        e.preventDefault(); keep();
        if (!attempt(() => S.saveSciMember({ id: id || undefined, userId: st.userId || null, name: st.name, offDays: st.offDays, offDates: st.offDates, note: st.note, realName: st.realName, phone: st.phone, active: st.active }))) return;
        m.remove(); onSaved();
        U.toast(O.clashText(id ? S.sciClashes(id) : []));
      };
      if (old) U.$('#sciDel', m).onclick = () => { if (confirm(`เอา${S.sciName(id)}ออกจากรายชื่อ? เวรตั้งแต่วันนี้เป็นต้นไปจะกลายเป็นช่องว่าง (เวรที่ผ่านมาแล้วยังอยู่)`) && attempt(() => S.removeSciMember(id))) { m.remove(); U.toast('เอาออกจากรายชื่อแล้ว'); onSaved(); } };
    };
    render();
  }

  /* เพิ่ม/แก้ไขเบอร์ของคนที่ไม่อยู่เวร */
  function contactDialog(old, onSaved) {
    const c = old || { name: '', role: '', phone: '' }, m = U.modal(`
      <div class="flex between mb-1"><h3 class="mb-0">${old ? U.esc(c.name) : 'เพิ่มเบอร์ติดต่อ'}</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
      <form id="telForm">
        <div class="field"><label for="telName">ชื่อ</label><input class="input" id="telName" maxlength="40" required value="${U.esc(c.name)}"></div>
        <div class="field"><label for="telRole">หน้าที่ (ถ้ามี)</label><input class="input" id="telRole" maxlength="30" value="${U.esc(c.role)}" placeholder="เช่น หัวหน้างาน"></div>
        <div class="field"><label for="telNo">เบอร์โทร</label><input class="input" id="telNo" type="tel" inputmode="tel" maxlength="14" required value="${U.esc(T.phoneTh(c.phone))}" placeholder="08x-xxx-xxxx"></div>
        <div class="flex between"><button class="btn">บันทึก</button>${old ? `<button type="button" class="btn btn-ghost btn-sm" id="telDel">${U.icon('trash')} ลบเบอร์นี้</button>` : ''}</div>
      </form>`);
    U.$('#telForm', m).onsubmit = (e) => { e.preventDefault(); if (attempt(() => S.saveSciContact({ id: old ? old.id : undefined, name: U.$('#telName', m).value, role: U.$('#telRole', m).value, phone: U.$('#telNo', m).value }))) { m.remove(); U.toast('บันทึกแล้ว'); onSaved(); } };
    if (old) U.$('#telDel', m).onclick = () => { if (confirm(`ลบเบอร์ของ${c.name}?`) && attempt(() => S.removeSciContact(old.id))) { m.remove(); U.toast('ลบแล้ว'); onSaved(); } };
  }

  EXT.adminTabs.splice(EXT.adminTabs.findIndex(t => t.id === 'roster') + 1, 0, { id: 'sci', label: 'เวรนักวิทย์', icon: 'dumbbell', view });
})();
