/* รายงานเหตุ: นิสิตช่วยงานทุกฝ่ายรายงานเหตุ (อุปกรณ์ชำรุด อุบัติเหตุ เคสพยาบาล ฯลฯ) → แอดมินติดตามและปิดเรื่อง */
(function () {
  const U = window.UI;
  const S = window.Store;
  const T = S.util;
  const posTh = (id) => id === 'admin' ? 'เจ้าหน้าที่' : (POSITIONS.find(p => p.id === id)?.th || id || '-');
  const fullName = (userId) => S.appOfUser(userId)?.profile.fullName || S.chatName(userId);
  const sevOf = (id) => S.incidentSev().find(s => s.id === id) || S.incidentSev()[0];
  const stOf = (id) => S.incidentStatus().find(s => s.id === id) || S.incidentStatus()[0];
  const badge = (o) => `<span class="badge ${o.tone}">${U.esc(o.name)}</span>`;
  const when = (x) => `${T.thDate(x.date, { weekday: 'short', day: 'numeric', month: 'short' })} ${x.time} น.`;
  const nowHM = () => T.timeOf(Date.now());

  /* ---------- ฟอร์มรายงานเหตุ ---------- */
  function reportDialog(preType, onDone) {
    const u = S.currentUser();
    const task = S.todayTasks ? S.todayTasks(u.id).find(t => t.kind === 'shift') : null;
    const st = { type: preType || '', severity: '', photos: [], extra: {} };
    const m = U.modal('');
    m.classList.add('inc-modal');
    const field = (f) => {
      const v = st.extra[f.k] || '', id = 'if-' + f.k;
      return `<div class="field"><label for="${id}">${U.esc(f.label)}${f.req ? ' <span class="req">*</span>' : ''}</label>${f.type === 'select'
        ? `<select class="input" id="${id}" data-x="${f.k}" ${f.req ? 'required' : ''}><option value="">— เลือก —</option>${f.options.map(o => `<option ${o === v ? 'selected' : ''}>${U.esc(o)}</option>`).join('')}</select>`
        : `<input class="input" id="${id}" data-x="${f.k}" value="${U.esc(v)}" maxlength="300" ${f.req ? 'required' : ''} placeholder="${U.esc(f.hint || '')}">`}</div>`;
    };
    const render = () => {
      const t = st.type ? S.incidentType(st.type) : null;
      const sev = st.severity || (t ? t.sev : 'low');
      const f0 = U.$('#incForm', m), keep = f0 && f0.title ? Object.fromEntries(['date', 'time', 'location', 'place', 'title', 'detail', 'action'].map(k => [k, f0[k].value])) : null;
      U.$('.modal', m).innerHTML = `
        <div class="flex between mb-1"><h3 class="mb-0">${U.icon('alert')} รายงานเหตุ</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <form id="incForm" novalidate>
          <div class="field"><label for="incType">ประเภทเหตุ <span class="req">*</span></label>
            <select class="input" id="incType" required><option value="">— เลือกประเภทเหตุ —</option>${S.incidentTypes().map(x => `<option value="${x.id}" ${x.id === st.type ? 'selected' : ''}>${U.esc(x.name)}</option>`).join('')}</select>
            ${t ? `<span class="hint">${U.esc(t.ex)}</span>` : ''}</div>
          ${t ? `
          <div class="field"><span class="label">ความเร่งด่วน</span><div class="seg inc-sev">${S.incidentSev().map(s => `<label class="sev-${s.id}"><input type="radio" name="severity" value="${s.id}" ${s.id === sev ? 'checked' : ''}>${s.name}</label>`).join('')}</div>
            ${sev === 'high' ? `<span class="hint warn-text">เหตุอันตราย/ต้องการความช่วยเหลือทันที: โทรแจ้งเจ้าหน้าที่หรือ รปภ. ก่อน แล้วจึงรายงานในระบบ</span>` : ''}</div>
          <div class="form-grid">
            <div class="field"><label for="incDate">วันที่เกิดเหตุ <span class="req">*</span></label><input class="input" type="date" id="incDate" name="date" max="${T.dateKey()}" value="${keep ? keep.date : T.dateKey()}" required></div>
            <div class="field"><label for="incTime">เวลา <span class="req">*</span></label><input class="input" type="time" id="incTime" name="time" value="${keep ? keep.time : nowHM()}" required></div>
            <div class="field"><label for="incLoc">สถานที่ <span class="req">*</span></label><select class="input" id="incLoc" name="location" required>${LOCATIONS.map(l => `<option value="${l.id}" ${(keep ? keep.location : task?.location) === l.id ? 'selected' : ''}>${U.esc(l.name)}</option>`).join('')}<option value="other" ${keep && keep.location === 'other' ? 'selected' : ''}>อื่น ๆ (ระบุ)</option></select></div>
            <div class="field"><label for="incPlace">จุดที่เกิดเหตุ</label><input class="input" id="incPlace" name="place" maxlength="120" placeholder="เช่น ลู่วิ่งเครื่องที่ 3 / ขอบสระฝั่งตื้น" value="${U.esc(keep ? keep.place : '')}"></div>
          </div>
          ${t.fields.length ? `<div class="inc-extra"><div class="form-grid">${t.fields.map(field).join('')}</div></div>` : ''}
          <div class="field"><label for="incTitle">หัวข้อ <span class="req">*</span></label><input class="input" id="incTitle" name="title" maxlength="120" required placeholder="สรุปสั้น ๆ เช่น ลู่วิ่งเครื่องที่ 3 สายพานขาด" value="${U.esc(keep ? keep.title : '')}"></div>
          <div class="field"><label for="incDetail">รายละเอียดเหตุการณ์ <span class="req">*</span></label><textarea class="input" id="incDetail" name="detail" maxlength="2000" required placeholder="เกิดอะไรขึ้น อย่างไร มีใครเกี่ยวข้อง">${U.esc(keep ? keep.detail : '')}</textarea></div>
          <div class="field"><label for="incAction">สิ่งที่ดำเนินการไปแล้ว</label><textarea class="input" id="incAction" name="action" maxlength="1000" placeholder="เช่น ติดป้ายงดใช้ / ปฐมพยาบาลแล้ว / แจ้งพี่เจ้าหน้าที่เวรแล้ว">${U.esc(keep ? keep.action : '')}</textarea></div>
          <div class="field"><span class="label">รูปภาพประกอบ <span class="muted small">(ไม่เกิน 3 รูป)</span></span>
            <div class="inc-photos">${st.photos.map((p, i) => `<span class="inc-ph"><img src="${p}" alt="รูปที่ ${i + 1}"><button type="button" data-rmph="${i}" aria-label="ลบรูป">${U.icon('x')}</button></span>`).join('')}
              ${st.photos.length < 3 ? `<label class="inc-ph add">${U.icon('image')}<span>เพิ่มรูป</span><input type="file" accept="image/*" id="incPick" hidden></label>` : ''}</div></div>
          <button class="btn btn-block" id="incSend">${U.icon('send')} ส่งรายงานถึงเจ้าหน้าที่</button>` : `<div class="inc-tiles">${S.incidentTypes().map(x => `<button type="button" class="inc-tile" data-type="${x.id}">${U.icon(x.icon)}<b>${U.esc(x.name)}</b><small>${U.esc(x.ex)}</small></button>`).join('')}</div>`}
        </form>`;
      const f = U.$('#incForm', m);
      const saveExtra = () => U.$$('[data-x]', m).forEach(i => st.extra[i.dataset.x] = i.value);
      U.$('#incType', m).onchange = (e) => { saveExtra(); st.type = e.target.value; st.severity = ''; render(); };
      U.$$('[data-type]', m).forEach(b => b.onclick = () => { st.type = b.dataset.type; render(); });
      U.$$('input[name=severity]', m).forEach(r => r.onchange = () => { saveExtra(); st.severity = r.value; render(); });
      U.$$('[data-rmph]', m).forEach(b => b.onclick = () => { saveExtra(); st.photos.splice(+b.dataset.rmph, 1); render(); });
      const pick = U.$('#incPick', m);
      pick && (pick.onchange = async () => {
        const file = pick.files[0]; if (!file) return;
        if (!file.type.startsWith('image/')) return U.toast('เลือกได้เฉพาะไฟล์รูปภาพ', true);
        try { saveExtra(); const meta = await U.readFile(file); st.photos.push(meta.data); render(); } catch (e) { U.toast(e.message, true); }
      });
      f.onsubmit = (e) => {
        e.preventDefault(); saveExtra();
        try {
          const x = S.reportIncident({ type: st.type, severity: (U.$('input[name=severity]:checked', m) || {}).value, date: f.date.value, time: f.time.value,
            location: f.location.value, place: f.place.value, title: f.title.value, detail: f.detail.value, action: f.action.value, extra: st.extra, photos: st.photos });
          m.remove();
          U.toast(x.severity === 'high' ? 'ส่งรายงานด่วนแล้ว — แจ้งเจ้าหน้าที่ทุกคนทันที' : 'ส่งรายงานแล้ว — เจ้าหน้าที่จะติดตามและแจ้งผลในระบบ');
          onDone && onDone(x);
        } catch (err) { U.toast(err.message, true); }
      };
    };
    render();
  }

  /* ---------- รายละเอียด + บันทึกการดำเนินการ ---------- */
  function detailDialog(id, onChange) {
    const m = U.modal('');
    m.classList.add('inc-modal');
    const render = () => {
      const x = S.incidents().find(v => v.id === id);
      if (!x) { m.remove(); return; }
      const u = S.currentUser(), admin = u.role === 'admin', t = S.incidentType(x.type);
      const rows = [['ประเภท', t.name], ['วันเวลา', when(x)], ['สถานที่', S.incidentWhere(x)], ['ผู้รายงาน', `${fullName(x.userId)} · ${posTh(x.position)}`]]
        .concat(t.fields.filter(f => x.extra[f.k]).map(f => [f.label, x.extra[f.k]]));
      U.$('.modal', m).innerHTML = `
        <div class="flex between mb-1" style="align-items:flex-start"><div><div class="flex" style="gap:6px;flex-wrap:wrap">${badge(stOf(x.status))}${badge(sevOf(x.severity))}</div><h3 class="mb-0 mt-1">${U.esc(x.title)}</h3></div><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <dl class="inc-dl">${rows.map(([k, v]) => `<dt>${U.esc(k)}</dt><dd>${U.esc(v)}</dd>`).join('')}</dl>
        <h4 class="mt-2 mb-0">รายละเอียด</h4><p class="inc-text">${U.esc(x.detail)}</p>
        ${x.action ? `<h4 class="mb-0">สิ่งที่ดำเนินการไปแล้ว</h4><p class="inc-text">${U.esc(x.action)}</p>` : ''}
        ${x.photos.length ? `<div class="inc-photos view">${x.photos.map((p, i) => `<button type="button" class="inc-ph" data-view="${i}"><img ${U.fsrc(p)} alt="รูปที่ ${i + 1}"></button>`).join('')}</div>` : ''}
        <h4 class="mt-2">การติดตาม</h4>
        <ol class="inc-tl">
          <li><span class="dot"></span><div><b>${U.esc(S.chatName(x.userId))}</b> รายงานเหตุ<small class="muted">${U.fmtDateTime(x.ts)}</small></div></li>
          ${x.notes.map(n => `<li class="${n.status ? 'st-' + n.status : ''}"><span class="dot"></span><div><b>${U.esc(S.chatName(n.by))}</b>${n.status ? ` เปลี่ยนสถานะเป็น ${badge(stOf(n.status))}` : ''}<small class="muted">${U.fmtDateTime(n.ts)}</small>${n.text ? `<p class="mb-0">${U.esc(n.text)}</p>` : ''}</div></li>`).join('')}
        </ol>
        ${admin || x.status !== 'resolved' ? `<form id="noteForm" class="inc-note">
          ${admin ? `<div class="field"><label for="ns">สถานะ</label><select class="input" id="ns" name="status">${S.incidentStatus().map(s => `<option value="${s.id}" ${s.id === x.status ? 'selected' : ''}>${s.name}</option>`).join('')}</select></div>` : ''}
          <div class="field"><label for="nt">${admin ? 'บันทึกการดำเนินการ / ตอบผู้รายงาน' : 'เพิ่มข้อมูลถึงเจ้าหน้าที่'}</label><textarea class="input" id="nt" name="text" maxlength="1000" placeholder="${admin ? 'เช่น แจ้งช่างซ่อมแล้ว คาดว่าเสร็จวันศุกร์' : 'ข้อมูลเพิ่มเติม เช่น อาการล่าสุดของผู้บาดเจ็บ'}"></textarea></div>
          <div class="flex between">${admin ? `<button type="button" class="btn btn-ghost btn-sm" id="incDel">${U.icon('trash')} ลบรายงาน</button>` : '<span></span>'}<button class="btn btn-sm">${U.icon('send')} บันทึก</button></div>
        </form>` : `<p class="small muted mb-0">เรื่องนี้ปิดแล้ว หากมีข้อมูลเพิ่มเติมกรุณาติดต่อเจ้าหน้าที่</p>`}`;
      U.$$('[data-view]', m).forEach(b => b.onclick = () => viewImage(U.$('img', b).src));
      const f = U.$('#noteForm', m);
      f && (f.onsubmit = (e) => {
        e.preventDefault();
        try { S.noteIncident(x.id, f.text.value, f.status ? f.status.value : null); U.toast('บันทึกแล้ว'); render(); onChange && onChange(); } catch (err) { U.toast(err.message, true); }
      });
      U.$('#incDel', m) && (U.$('#incDel', m).onclick = () => {
        if (!confirm(`ลบรายงาน “${x.title}”? ลบแล้วกู้คืนไม่ได้`)) return;
        try { S.deleteIncident(x.id); m.remove(); U.toast('ลบรายงานแล้ว'); onChange && onChange(); } catch (err) { U.toast(err.message, true); }
      });
    };
    render();
  }
  function viewImage(src) {
    if (!src || src.startsWith('data:image/gif')) return;
    const el = document.createElement('div');
    el.className = 'img-viewer';
    el.innerHTML = `<img src="${U.esc(src)}" alt="รูปภาพ"><button type="button" aria-label="ปิด">${U.icon('x')}</button>`;
    el.onclick = () => el.remove();
    document.body.appendChild(el);
  }

  const listRow = (x, admin) => {
    const t = S.incidentType(x.type);
    return `<button type="button" class="inc-row sev-${x.severity} ${x.status}" data-open="${x.id}">
      <span class="inc-ic">${U.icon(t.icon)}</span>
      <span class="inc-main"><b>${U.esc(x.title)}</b><small class="muted">${U.esc(t.name)} · ${U.esc(S.incidentWhere(x))} · ${when(x)}${admin ? ` · ${U.esc(S.chatName(x.userId))} (${posTh(x.position)})` : ''}</small></span>
      <span class="inc-badges">${x.severity === 'high' ? badge(sevOf('high')) : ''}${badge(stOf(x.status))}${x.photos.length ? `<small class="muted">${U.icon('image')}${x.photos.length}</small>` : ''}</span>
    </button>`;
  };

  /* ---------- หน้านิสิต: งานของฉัน › รายงานเหตุ ---------- */
  function staffView(body, u, seg) {
    const mine = S.incidents();
    const rerender = () => staffView(body, u, []);
    body.innerHTML = `
      <div class="grid grid-2">
        <div class="card card-shadow">
          <h3 class="flex">${U.icon('alert')} รายงานเหตุ</h3>
          <p class="small muted">พบอุปกรณ์ชำรุด อุบัติเหตุ เคสปฐมพยาบาล หรือเหตุการณ์ผิดปกติระหว่างปฏิบัติงาน รายงานที่นี่ — เจ้าหน้าที่ได้รับแจ้งทันที</p>
          <div class="notice tone-bad small mb-2">${U.icon('alert')}<span>เหตุฉุกเฉิน: ช่วยเหลือผู้ประสบเหตุและโทรแจ้งเจ้าหน้าที่ / รปภ. ก่อน แล้วจึงรายงานในระบบ</span></div>
          <button class="btn btn-block" id="incNew">${U.icon('alert')} รายงานเหตุใหม่</button>
          <div class="inc-quick mt-2">${S.incidentTypes().filter(t => t.id !== 'other').map(t => `<button type="button" class="btn btn-ghost btn-sm" data-quick="${t.id}">${U.icon(t.icon)} ${U.esc(t.name.split(' / ')[0])}</button>`).join('')}</div>
        </div>
        <div class="card">
          <h3>รายงานของฉัน <small class="muted">${mine.length} เรื่อง</small></h3>
          <div class="inc-list">${mine.length ? mine.map(x => listRow(x, false)).join('') : `<p class="muted small mb-0">ยังไม่เคยรายงานเหตุ</p>`}</div>
        </div>
      </div>`;
    U.$('#incNew').onclick = () => reportDialog('', rerender);
    U.$$('[data-quick]', body).forEach(b => b.onclick = () => reportDialog(b.dataset.quick, rerender));
    U.$$('[data-open]', body).forEach(b => b.onclick = () => detailDialog(b.dataset.open, rerender));
    if (seg && seg[0] && mine.some(x => x.id === seg[0])) detailDialog(seg[0], rerender);
  }

  /* ---------- หน้าแอดมิน ---------- */
  const filt = { status: 'open', type: '', pos: '', ym: '', q: '' };
  function adminView(main, id) {
    const all = S.incidents(), ym = T.dateKey().slice(0, 7);
    const list = all.filter(x => (filt.status === 'open' ? x.status !== 'resolved' : !filt.status || x.status === filt.status)
      && (!filt.type || x.type === filt.type) && (!filt.pos || x.position === filt.pos) && (!filt.ym || x.date.startsWith(filt.ym))
      && (!filt.q || (x.title + ' ' + x.detail + ' ' + x.place + ' ' + S.chatName(x.userId)).toLowerCase().includes(filt.q.toLowerCase())));
    const cnt = (f) => all.filter(f).length;
    const rerender = () => { adminView(main); U.renderChrome && U.renderChrome('/admin/incidents'); };
    main.innerHTML = `
      <div class="admin-head"><div><h2>รายงานเหตุ</h2><span class="muted small">รายงานจากนิสิตช่วยงานทุกฝ่าย — เหตุ “ด่วน” ส่งอีเมลถึงเจ้าหน้าที่ทุกคนด้วย</span></div>
        <div class="flex"><button class="btn btn-ghost btn-sm" id="incCsv">${U.icon('download')} ดาวน์โหลด (Excel/CSV)</button><button class="btn btn-sm" id="incNew">${U.icon('alert')} บันทึกเหตุ</button></div></div>
      <div class="kpis">
        <div class="kpi"><div class="label">${U.icon('bell')}รายงานใหม่</div><div class="value">${cnt(x => x.status === 'new')}</div><div class="delta">ยังไม่มีผู้รับเรื่อง</div></div>
        <div class="kpi"><div class="label">${U.icon('clock')}กำลังดำเนินการ</div><div class="value">${cnt(x => x.status === 'progress')}</div><div class="delta">&nbsp;</div></div>
        <div class="kpi"><div class="label">${U.icon('alert')}ด่วนที่ยังไม่ปิด</div><div class="value" style="${cnt(x => x.severity === 'high' && x.status !== 'resolved') ? 'color:var(--red)' : ''}">${cnt(x => x.severity === 'high' && x.status !== 'resolved')}</div><div class="delta">&nbsp;</div></div>
        <div class="kpi"><div class="label">${U.icon('calendar')}เดือนนี้</div><div class="value">${cnt(x => x.date.startsWith(ym))}</div><div class="delta">${S.incidentTypes().map(t => [t, cnt(x => x.date.startsWith(ym) && x.type === t.id)]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, n]) => `${t.name.split(' / ')[0]} ${n}`).join(' · ') || '&nbsp;'}</div></div>
      </div>
      <div class="card">
        <div class="inc-filters">
          <select class="input" data-f="status"><option value="open" ${filt.status === 'open' ? 'selected' : ''}>ยังไม่ปิด</option><option value="" ${!filt.status ? 'selected' : ''}>ทุกสถานะ</option>${S.incidentStatus().map(s => `<option value="${s.id}" ${filt.status === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}</select>
          <select class="input" data-f="type"><option value="">ทุกประเภท</option>${S.incidentTypes().map(t => `<option value="${t.id}" ${filt.type === t.id ? 'selected' : ''}>${U.esc(t.name)}</option>`).join('')}</select>
          <select class="input" data-f="pos"><option value="">ทุกฝ่าย</option>${POSITIONS.map(p => `<option value="${p.id}" ${filt.pos === p.id ? 'selected' : ''}>${p.th}</option>`).join('')}<option value="admin" ${filt.pos === 'admin' ? 'selected' : ''}>เจ้าหน้าที่</option></select>
          <input class="input" type="month" data-f="ym" value="${filt.ym}" aria-label="เดือน">
          <input class="input" type="search" data-f="q" value="${U.esc(filt.q)}" placeholder="ค้นหา หัวข้อ / รายละเอียด / ชื่อ">
        </div>
        <div class="inc-list mt-2">${list.length ? list.map(x => listRow(x, true)).join('') : `<div class="empty">${U.icon('checkc')}<p>${all.length ? 'ไม่มีรายงานตามตัวกรองนี้' : 'ยังไม่มีรายงานเหตุ'}</p></div>`}</div>
      </div>`;
    U.$$('[data-f]', main).forEach(i => i[i.type === 'search' ? 'oninput' : 'onchange'] = () => {
      filt[i.dataset.f] = i.value;
      if (i.type === 'search') { clearTimeout(adminView.t); adminView.t = setTimeout(() => { adminView(main); const q = U.$('[data-f=q]', main); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); }
      else adminView(main);
    });
    U.$$('[data-open]', main).forEach(b => b.onclick = () => detailDialog(b.dataset.open, rerender));
    U.$('#incNew').onclick = () => reportDialog('', rerender);
    U.$('#incCsv').onclick = () => exportCsv(list);
    if (id && all.some(x => x.id === id)) detailDialog(id, rerender);
  }
  function exportCsv(list) {
    const head = ['วันที่', 'เวลา', 'ประเภท', 'ความเร่งด่วน', 'สถานะ', 'หัวข้อ', 'สถานที่', 'ผู้รายงาน', 'ฝ่าย', 'รายละเอียด', 'ข้อมูลเพิ่มเติม', 'สิ่งที่ดำเนินการ', 'การติดตามล่าสุด', 'จำนวนรูป'];
    const rows = list.map(x => { const t = S.incidentType(x.type), last = x.notes.filter(n => n.text).slice(-1)[0];
      return [x.date, x.time, t.name, sevOf(x.severity).name, stOf(x.status).name, x.title, S.incidentWhere(x), fullName(x.userId), posTh(x.position), x.detail,
        t.fields.filter(f => x.extra[f.k]).map(f => `${f.label}: ${x.extra[f.k]}`).join(' | '), x.action, last ? `${S.chatName(last.by)}: ${last.text}` : '', x.photos.length]; });
    const csv = '\ufeff' + [head].concat(rows).map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `incidents-${T.dateKey()}.csv`;
    a.click();
  }

  window.IncidentUI = { staffView, adminView, reportDialog, detailDialog };
  EXT.adminTabs.push({ id: 'incidents', label: 'รายงานเหตุ', icon: 'alert', view: adminView, badge: () => S.openIncidents() });
})();
