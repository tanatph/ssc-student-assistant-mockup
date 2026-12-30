/* วันที่ไม่สะดวก: ช่องเลือก (ใช้ร่วมกันระหว่างนิสิตช่วยงานกับนักวิทย์) + หน้าแอดมิน #/admin/roster/off */
(function () {
  const U = window.UI, S = window.Store, T = S.util;
  const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'], WDL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'], ORDER = [1, 2, 3, 4, 5, 6, 0];
  const short = (d) => T.thDate(d, { day: 'numeric', month: 'short' });
  const upcoming = (r) => (r.offDates || []).filter(d => d >= T.dateKey());
  const text = (r) => [(r.offDays || []).length ? 'ทุกวัน' + ORDER.filter(d => r.offDays.includes(d)).map(d => WDL[d]).join(' ') : '', ...upcoming(r).slice(0, 4).map(short), upcoming(r).length > 4 ? `และอีก ${upcoming(r).length - 4} วัน` : ''].filter(Boolean).join(' · ');
  const chips = (r) => `<span class="sci-days" aria-label="ไม่สะดวก ${U.esc(text(r)) || 'ไม่มี'}">${ORDER.map(d => `<i class="${r.offDays.includes(d) ? 'no' : ''}">${WD[d]}</i>`).join('')}${upcoming(r).length ? `<small>ไม่สะดวก ${upcoming(r).slice(0, 3).map(short).join(', ')}${upcoming(r).length > 3 ? ` และอีก ${upcoming(r).length - 3} วัน` : ''}</small>` : ''}</span>`;
  const clashText = (hit) => hit.length ? `บันทึกแล้ว · มีเวรตรงกับวันที่ไม่สะดวก ${hit.length} วัน (${hit.slice(0, 3).map(short).join(', ')}${hit.length > 3 ? ' …' : ''}) — เปลี่ยนคนได้ที่ตารางเวร` : 'บันทึกแล้ว';

  /* ช่องเลือก: st = { offDays, offDates, pm: เดือนที่เปิดดู } */
  const fields = (st) => {
    const today = T.dateKey(), up = st.offDates.filter(d => d >= today).sort();
    return `<span class="label">ไม่สะดวกทุกสัปดาห์ในวัน</span>
      <div class="shd-days mb-2" role="group" aria-label="ไม่สะดวกทุกสัปดาห์ในวัน">${ORDER.map(d => `<label class="shd-day ${d === 0 || d === 6 ? 'we' : ''}"><input type="checkbox" data-wd="${d}" ${st.offDays.includes(d) ? 'checked' : ''}><span title="${WDL[d]}">${WD[d]}</span></label>`).join('')}</div>
      <span class="label">ไม่สะดวกเฉพาะวันที่ (แตะเลือกได้หลายวัน)</span>
      <div class="hol-pick">
        <div class="flex between mb-1"><button type="button" class="btn btn-ghost btn-icon btn-sm" data-pm="-1" aria-label="เดือนก่อน">${U.icon('back')}</button><b>${T.thMonth(st.pm)}</b><button type="button" class="btn btn-ghost btn-icon btn-sm" data-pm="1" aria-label="เดือนถัดไป">${U.icon('arrow')}</button></div>
        <div class="hol-pick-grid">${WD.map(d => `<span class="hol-pick-h">${d}</span>`).join('')}${'<span></span>'.repeat(T.weekday(st.pm + '-01'))}${T.monthDates(st.pm).map(d => { const on = st.offDates.includes(d), wk = st.offDays.includes(T.weekday(d)); return `<button type="button" class="hol-pick-d ${on ? 'on' : ''} ${wk ? 'sci-wk' : ''} ${d < today ? 'off' : ''}" data-pick="${d}" aria-pressed="${on}" aria-label="${T.thDate(d)}${wk ? ' ไม่สะดวกทุกสัปดาห์' : ''}">${+d.slice(8)}</button>`; }).join('')}</div>
        <div class="hol-pick-legend small muted"><span><i class="lg on"></i>ไม่สะดวกวันนั้น</span><span><i class="lg sci-wk"></i>ไม่สะดวกทุกสัปดาห์</span></div>
        ${up.length ? `<div class="hol-picked">${up.map(d => `<button type="button" class="chip" data-pick="${d}" aria-label="เอา ${short(d)} ออก">${short(d)} ${U.icon('x')}</button>`).join('')}</div>` : ''}
      </div>`;
  };
  const bind = (m, st, redraw) => {
    U.$$('[data-wd]', m).forEach(c => c.onchange = () => { const d = +c.dataset.wd; st.offDays = c.checked ? st.offDays.concat(d) : st.offDays.filter(x => x !== d); redraw(); U.$(`[data-wd="${d}"]`, m).focus(); });
    U.$$('[data-pm]', m).forEach(b => b.onclick = () => { st.pm = T.addMonth(st.pm, +b.dataset.pm); redraw(); });
    U.$$('[data-pick]', m).forEach(b => b.onclick = () => { const d = b.dataset.pick; st.offDates = st.offDates.includes(d) ? st.offDates.filter(x => x !== d) : st.offDates.concat(d); redraw(); });
  };
  /* วาดใหม่โดยไม่ให้หน้าต่างเลื่อนกลับขึ้นบน */
  const keepScroll = (m, render) => { const box = U.$('.modal', m), y = box.scrollTop, y2 = m.scrollTop; render(); box.scrollTop = y; m.scrollTop = y2; };

  /* ---------- แอดมิน: วันที่ไม่สะดวกของนิสิตช่วยงาน ---------- */
  function view(main) {
    const pos = sessionStorage.getItem('roster-pos') || 'reception', list = S.staffOf(pos), has = (a) => { const r = S.staffOff(a.userId); return r.offDays.length || upcoming(r).length; };
    main.innerHTML = `
      <div class="admin-head"><div><a class="small" href="#/admin/roster">‹ กลับไปตารางเวรนิสิต</a><h2>วันที่นิสิตไม่สะดวก</h2></div></div>
      <div class="notice tone-info small mb-2">${U.icon('lock')}<span>เห็นและแก้ไขได้เฉพาะแอดมิน นิสิตไม่เห็นข้อมูลนี้ · ระบบจะไม่จัดเวรให้ในวันที่ไม่สะดวก</span></div>
      <nav class="tabs mb-2">${POSITIONS.map(p => { const n = S.staffOf(p.id).filter(has).length; return `<a href="#" data-pos="${p.id}" class="${p.id === pos ? 'active' : ''}">${U.icon(p.icon)}<span>${p.th}</span>${n ? `<small class="muted">${n} คน</small>` : ''}</a>`; }).join('')}</nav>
      <div class="card"><p class="small muted">กดที่ชื่อเพื่อเลือกวันที่ไม่สะดวก</p>
        <div class="sci-list">${list.map(a => { const r = S.staffOff(a.userId); return `<button type="button" class="sci-row" data-edit="${a.userId}">${U.avatar(a.userId, 38)}
          <span class="sci-who"><b>${U.esc(S.chatName(a.userId))}</b><small class="muted">${U.esc(a.profile.fullName)}${r.note ? ' · ' + U.esc(r.note) : ''}</small></span>${chips(r)}${U.icon('edit')}</button>`; }).join('') || `<div class="empty">${U.icon('users')}<p>ไม่มีนิสิตในฝ่ายนี้</p></div>`}</div>
        ${list.length ? '<p class="small muted mt-1 mb-0"><i class="sci-key"></i> = ไม่สะดวกทุกสัปดาห์</p>' : ''}</div>`;
    const tab = U.$('.tabs .active', main); if (tab) tab.parentNode.scrollLeft = tab.offsetLeft - tab.parentNode.offsetLeft - 16;
    U.$$('[data-pos]', main).forEach(a => a.onclick = (e) => { e.preventDefault(); sessionStorage.setItem('roster-pos', a.dataset.pos); view(main); });
    U.$$('[data-edit]', main).forEach(b => b.onclick = () => dialog(b.dataset.edit, () => view(main)));
  }
  function dialog(userId, onSaved) {
    const m = U.modal(''), old = S.staffOff(userId), st = { offDays: old.offDays.slice(), offDates: old.offDates.slice(), note: old.note, pm: T.dateKey().slice(0, 7) };
    const render = () => {
      U.$('.modal', m).innerHTML = `
        <div class="flex between mb-1"><h3 class="mb-0">วันที่ไม่สะดวก: ${U.esc(S.chatName(userId))}</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <form id="offForm">${fields(st)}
          <div class="field"><label for="offNote">หมายเหตุ (ถ้ามี)</label><input class="input" id="offNote" maxlength="120" value="${U.esc(st.note)}" placeholder="เช่น มีเรียนถึงหนึ่งทุ่ม"></div>
          <div class="flex between"><button class="btn">บันทึก</button>${st.offDays.length || st.offDates.length ? '<button type="button" class="btn btn-ghost btn-sm" id="offClear">ล้างทั้งหมด</button>' : ''}</div></form>`;
      const redraw = () => { st.note = U.$('#offNote', m).value; keepScroll(m, render); };
      bind(m, st, redraw);
      if (U.$('#offClear', m)) U.$('#offClear', m).onclick = () => { st.offDays = []; st.offDates = []; redraw(); };
      U.$('#offForm', m).onsubmit = (e) => {
        e.preventDefault(); st.note = U.$('#offNote', m).value;
        try { S.setStaffOff(userId, { offDays: st.offDays, offDates: st.offDates, note: st.note }); } catch (err) { return U.toast(err.message, true); }
        m.remove(); onSaved(); U.toast(clashText(S.staffClashes(userId)));
      };
    };
    render();
  }

  window.OffUI = { WD, WDL, ORDER, short, text, chips, fields, bind, keepScroll, clashText, view };
})();
