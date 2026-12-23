/* หน้าแรก: การ์ดแนะนำฟังก์ชันสำคัญ (ภาพเคลื่อนไหว + พลิกการ์ดดูวิธีใช้ 3 ขั้น)
   HomeFeatures.html() → ใส่ใน viewHome · HomeFeatures.bind(root) → ผูกเหตุการณ์หลังวาด
   ภาพประกอบเป็น SVG/CSS ล้วน (ไม่โหลดรูปเพิ่ม) · ผู้ใช้ที่ตั้งค่า "ลดการเคลื่อนไหว" จะเห็นภาพนิ่ง */
(function () {
  const U = window.UI;
  const S = window.Store;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let filter = 'all', onResize = null;
  window.addEventListener('resize', () => onResize && document.contains(document.querySelector('#features')) && onResize(), { passive: true });

  /* ภาพประกอบเคลื่อนไหวของแต่ละการ์ด */
  const ART = () => ({
    scan: `<div class="hf-art hf-scan" aria-hidden="true">
        <svg viewBox="0 0 120 120"><g class="hf-frame" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"><path d="M18 40V24a6 6 0 0 1 6-6h16"/><path d="M80 18h16a6 6 0 0 1 6 6v16"/><path d="M102 80v16a6 6 0 0 1-6 6H80"/><path d="M40 102H24a6 6 0 0 1-6-6V80"/></g>
        <g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" opacity=".85"><circle cx="60" cy="54" r="17"/><path d="M33 96c4-14 15-21 27-21s23 7 27 21"/></g></svg>
        <i class="hf-beam"></i><span class="hf-pin">${U.icon('pin')}</span><span class="hf-ok">${U.icon('check')}</span></div>`,
    roster: `<div class="hf-art hf-roster" aria-hidden="true"><div class="hf-cal">${Array.from({ length: 21 }, (_, i) => `<i style="--i:${i}" class="${[3, 8, 12, 16].includes(i) ? 'on' : ''}"></i>`).join('')}</div>
        <span class="hf-swap a">เช้า</span><span class="hf-swap b">บ่าย</span></div>`,
    incident: `<div class="hf-art hf-inc" aria-hidden="true"><span class="hf-ripple"></span><span class="hf-ripple r2"></span>
        <svg viewBox="0 0 64 64" class="hf-tri"><path d="M32 6 60 56H4Z" fill="currentColor"/><path d="M32 24v14" stroke="#fff" stroke-width="6" stroke-linecap="round"/><circle cx="32" cy="47" r="3.6" fill="#fff"/></svg>
        <span class="hf-photo p1"></span><span class="hf-photo p2"></span></div>`,
    chat: `<div class="hf-art hf-chat" aria-hidden="true"><span class="hf-bub l">นัดประชุมทีม 17.00 น.</span><span class="hf-bub r">รับทราบครับ 👍</span><span class="hf-bub l typing"><i></i><i></i><i></i></span></div>`,
    push: `<div class="hf-art hf-push" aria-hidden="true"><div class="hf-phone"><span class="hf-notch"></span><span class="hf-note">${U.icon('bell')}<b>ตารางเวรเดือนหน้า</b><small>ยืนยันแล้ว แตะเพื่อดู</small></span><span class="hf-note n2">${U.icon('calendar')}<b>มีคนขอแลกเวร</b><small>ศ. 16.30 น. · ฟิตเนส</small></span></div></div>`,
    jobs: `<div class="hf-art hf-jobs" aria-hidden="true"><span class="hf-mega">${U.icon('megaphone')}</span><div class="hf-slots"><b>งานวิ่งการกุศล</b><div class="hf-bar"><i></i></div><small><span class="hf-n"></span> ที่</small></div></div>`,
    sheet: `<div class="hf-art hf-sheet" aria-hidden="true"><div class="hf-doc"><i></i><i></i><i></i><i></i><i></i><span class="hf-stamp">${U.icon('award')}</span></div><span class="hf-xls">XLSX</span></div>`,
    dash: `<div class="hf-art hf-dash" aria-hidden="true"><div class="hf-bars">${[46, 72, 58, 88, 64, 95].map((h, i) => `<i style="--h:${h}%;--i:${i}"></i>`).join('')}</div><svg viewBox="0 0 120 50" class="hf-line"><path d="M4 40 26 30 46 34 68 16 90 22 116 6" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" pathLength="100"/></svg></div>`,
    app: `<div class="hf-art hf-app" aria-hidden="true"><div class="hf-phone sm"><span class="hf-notch"></span><div class="hf-apps"><i></i><i></i><i></i><i></i><i></i><i class="hf-me"><img src="assets/images/swu-logo.jpg" alt=""></i></div></div><span class="hf-dl">${U.icon('download')}</span></div>`
  });

  /* role: staff = นิสิตช่วยงาน · admin = เจ้าหน้าที่ · all = ทุกคน */
  const CARDS = [
    { id: 'scan', role: 'staff', tone: '#D71920', title: 'ลงเวลาด้วยใบหน้า + GPS', lead: 'สแกนหน้าเข้า–ออกงานในไม่กี่วินาที ระบบตรวจตำแหน่งว่าอยู่ที่ศูนย์กีฬา', steps: ['เปิดเมนู “วันนี้”', 'กด “ลงเวลาเข้างาน” แล้วหันหน้าเข้ากล้อง', 'เลิกงานกด “ลงเวลาออก” — กล้องและ GPS เปิดเฉพาะตอนลงเวลาเท่านั้น'], href: { staff: '#/work' } },
    { id: 'roster', role: 'staff', tone: '#1D4ED8', title: 'ตารางเวร & แลกเวร', lead: 'ดูเวรทั้งเดือน 2 กะ ขอแลกเวรกับเพื่อนฝ่ายเดียวกันได้ในแอป', steps: ['เปิดเมนู “ตารางเวร”', 'แตะเวรของตัวเอง → “ขอแลกเวร”', 'เพื่อนกดรับ ระบบสลับเวรและแจ้งพี่ ๆ ให้อัตโนมัติ'], href: { staff: '#/work/roster', admin: '#/admin/roster' } },
    { id: 'incident', role: 'all', tone: '#EA7A0C', title: 'รายงานเหตุทันที', lead: 'อุปกรณ์ชำรุด อุบัติเหตุ เคสปฐมพยาบาล แจ้งพร้อมรูปถึงเจ้าหน้าที่ทันที', steps: ['กดแท็บ “รายงานเหตุ” ที่แถบล่าง', 'เลือกประเภทเหตุ กรอกข้อมูล แนบรูปได้ 3 รูป', 'ติดตามสถานะได้จนปิดเรื่อง'], href: { staff: '#/work/incident', admin: '#/admin/incidents' } },
    { id: 'chat', role: 'all', tone: '#0E9F6E', title: 'แชทในทีม', lead: 'ห้องแชทแยกตามฝ่าย ส่งรูปและสติกเกอร์ คุยกับพี่ ๆ ได้ทุกเวลา', steps: ['กดแท็บ “แชท”', 'เลือกห้องของฝ่าย หรือห้องรวม', 'พิมพ์ ส่งรูป หรือสติกเกอร์ได้เลย'], href: { staff: '#/chat', admin: '#/chat' } },
    { id: 'push', role: 'all', tone: '#7C3AED', title: 'แจ้งเตือนบนมือถือ', lead: 'รู้ทันทีเมื่อตารางเวรออก มีคนขอแลกเวร หรือมีข้อความใหม่', steps: ['เปิดเมนู ☰ → “แจ้งเตือนบนมือถือ”', 'กด “เปิดการแจ้งเตือน” แล้วกดอนุญาต', 'กด “ทดสอบ” เพื่อดูว่าเครื่องรับได้'], href: {} },
    { id: 'jobs', role: 'staff', tone: '#0891B2', title: 'งานเพิ่มเติม', lead: 'รับงานพิเศษนอกเวร เช่น งานแข่งขัน งานอีเวนต์ เห็นที่ว่างแบบเรียลไทม์', steps: ['เปิดเมนู “งานเพิ่ม”', 'ดูวัน เวลา และจำนวนที่ว่าง', 'กด “รับงาน” — ชั่วโมงไปรวมในใบลงเวลาให้เอง'], href: { staff: '#/work/jobs', admin: '#/admin/jobs' } },
    { id: 'sheet', role: 'all', tone: '#16A34A', title: 'ใบลงเวลา & ใบประกาศ', lead: 'ประวัติลงเวลาครบทุกวัน ส่งออก Excel ได้ และรับใบประกาศเมื่อสิ้นสุดการทำงาน', steps: ['นิสิต: เมนู ☰ → “ประวัติลงเวลา”', 'เจ้าหน้าที่: “ลงเวลาทำงาน” → ส่งออก Excel', 'สิ้นสุดการทำงาน: ดาวน์โหลดใบประกาศได้ทันที'], href: { staff: '#/work/history', admin: '#/admin/attendance' } },
    { id: 'dash', role: 'admin', tone: '#D71920', title: 'แดชบอร์ด & จัดเวรอัตโนมัติ', lead: 'สรุปการสมัคร การมาทำงาน ระเบียบ และรายงานเหตุ จัดเวรทั้งเดือนในคลิกเดียว', steps: ['เมนู “ภาพรวม” ดูแดชบอร์ด 4 แท็บ', '“ตารางเวร” → “สร้างตารางอัตโนมัติ”', 'ตรวจ แก้ แล้วกดยืนยัน — ระบบแจ้งทุกคนให้'], href: { admin: '#/admin' } },
    { id: 'app', role: 'all', tone: '#1C1F24', title: 'ติดตั้งเป็นแอป', lead: 'เพิ่มไอคอนบนหน้าจอโฮม เปิดเร็ว ใช้งานเหมือนแอปทั่วไป อัปเดตให้อัตโนมัติ', steps: ['Android: เมนู ⋮ ของ Chrome → “ติดตั้งแอป”', 'iPhone: ปุ่มแชร์ของ Safari → “เพิ่มไปยังหน้าจอโฮม”', 'มีเวอร์ชันใหม่ ระบบจะถามก่อนอัปเดต'], href: {} }
  ];
  const ROLE = { staff: 'นิสิตช่วยงาน', admin: 'เจ้าหน้าที่', all: 'ทุกคน' };
  const FILTERS = [['all', 'ทั้งหมด'], ['staff', 'นิสิตช่วยงาน'], ['admin', 'เจ้าหน้าที่']];

  function cta(c) {
    const u = S.currentUser && S.currentUser();
    const role = u ? (u.role === 'admin' ? 'admin' : S.isStaff(u) ? 'staff' : 'user') : null;
    if (!u) return `<a class="hf-cta" href="#/login">เข้าสู่ระบบเพื่อใช้งาน ${U.icon('arrow')}</a>`;
    if (c.href[role]) return `<a class="hf-cta" href="${c.href[role]}">ไปที่เมนูนี้ ${U.icon('arrow')}</a>`;
    if (role === 'user') return `<span class="hf-cta muted">ใช้ได้เมื่อผ่านการคัดเลือก</span>`;
    return `<a class="hf-cta" href="#/manual">ดูคู่มือ ${U.icon('arrow')}</a>`;
  }

  let art = {};
  function card(c, i) {
    return `<article class="hf-card" data-role="${c.role}" style="--tone:${c.tone};--d:${i * 70}ms">
      <div class="hf-inner">
        <div class="hf-face hf-front">
          <span class="hf-tag">${ROLE[c.role]}</span>
          ${art[c.id]}
          <h3>${esc(c.title)}</h3>
          <p>${esc(c.lead)}</p>
          <button type="button" class="hf-flip" aria-expanded="false" aria-label="ดูวิธีใช้ ${esc(c.title)}">วิธีใช้ <span class="hf-flip-ic">${U.icon('arrow')}</span></button>
        </div>
        <div class="hf-face hf-back" aria-hidden="true">
          <div class="hf-back-head"><b>${esc(c.title)}</b><button type="button" class="hf-unflip" aria-label="กลับด้านหน้า" tabindex="-1">${U.icon('x')}</button></div>
          <ol class="hf-steps">${c.steps.map((s, k) => `<li style="--k:${k}"><span>${k + 1}</span><p>${esc(s)}</p></li>`).join('')}</ol>
          ${cta(c)}
        </div>
      </div>
    </article>`;
  }

  function html() {
    art = ART();
    return `<section class="section section-alt hf-section" id="features">
      <div class="hf-blob b1" aria-hidden="true"></div><div class="hf-blob b2" aria-hidden="true"></div>
      <div class="container">
        <header class="hf-brand">
          <div class="hf-logo"><img src="assets/images/swu-logo.jpg" alt="" width="64" height="64"><i aria-hidden="true"></i></div>
          <h1 class="hf-brand-title"><span class="hf-brand-l1">ระบบนิสิตช่วยงาน</span><span class="hf-brand-l2 hf-grad">ศูนย์กีฬาสิรินธร</span></h1>
          <p class="hf-brand-sub"><span>Sirindhorn Sports Center</span><b> · </b><span>Srinakharinwirot University</span></p>
        </header>
        <div class="section-head">
          <div><div class="eyebrow">${U.icon('arrow')} Features</div><h2>ทุกอย่างของงาน <span class="hf-grad">อยู่ในแอปเดียว</span></h2><div class="accent-line"></div></div>
          <p>แตะ “วิธีใช้” ที่การ์ด เพื่อดูขั้นตอนสั้น ๆ 3 ขั้น — ใช้ได้ทั้งบนมือถือและคอมพิวเตอร์</p>
        </div>
        ${typeof RULES !== 'undefined' && RULES.lateFine ? `<div class="notice tone-warn hf-fine">${U.icon('clock')}<span>${RULES.lateFine}</span></div>` : ''}
        <div class="hf-filter" role="tablist" aria-label="เลือกกลุ่มผู้ใช้">${FILTERS.map(([k, l]) => `<button type="button" role="tab" data-hf="${k}" aria-selected="${filter === k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}<i class="hf-pill" aria-hidden="true"></i></div>
        <div class="hf-grid">${CARDS.map(card).join('')}</div>
      </div>
    </section>`;
  }

  function bind(root) {
    const sec = root.querySelector('#features'); if (!sec) return;
    const cards = [...sec.querySelectorAll('.hf-card')];
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* เผยการ์ดทีละใบเมื่อเลื่อนมาถึง · เล่นภาพเคลื่อนไหวเฉพาะการ์ดที่อยู่บนจอ */
    if ('IntersectionObserver' in window && !reduce) {
      const io = new IntersectionObserver(es => es.forEach(e => { e.target.classList.toggle('play', e.isIntersecting); if (e.isIntersecting) e.target.classList.add('in'); }), { threshold: 0.18 });
      cards.forEach(c => io.observe(c));
    } else cards.forEach(c => c.classList.add('in', 'play'));

    /* แสงตามเมาส์ + เอียงเล็กน้อย (คอมพิวเตอร์) */
    if (!reduce && matchMedia('(hover: hover)').matches) cards.forEach(c => {
      c.addEventListener('pointermove', e => {
        const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        c.style.setProperty('--mx', (x * 100).toFixed(1) + '%'); c.style.setProperty('--my', (y * 100).toFixed(1) + '%');
        c.style.setProperty('--rx', ((0.5 - y) * 6).toFixed(2) + 'deg'); c.style.setProperty('--ry', ((x - 0.5) * 8).toFixed(2) + 'deg');
      });
      c.addEventListener('pointerleave', () => { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); });
    });

    /* พลิกการ์ด */
    const flip = (c, on) => {
      c.classList.toggle('flipped', on);
      c.querySelector('.hf-flip').setAttribute('aria-expanded', on);
      c.querySelector('.hf-back').setAttribute('aria-hidden', !on);
      c.querySelector('.hf-front').setAttribute('aria-hidden', on);
      c.querySelectorAll('.hf-back a, .hf-back button').forEach(el => el.tabIndex = on ? 0 : -1);
      c.querySelector('.hf-flip').tabIndex = on ? -1 : 0;
      (on ? c.querySelector('.hf-unflip') : c.querySelector('.hf-flip')).focus({ preventScroll: true });
    };
    cards.forEach(c => {
      c.querySelectorAll('.hf-back a').forEach(a => a.tabIndex = -1);
      c.querySelector('.hf-flip').onclick = (e) => { e.stopPropagation(); flip(c, true); };
      c.querySelector('.hf-unflip').onclick = (e) => { e.stopPropagation(); flip(c, false); };
      c.addEventListener('click', e => { if (e.target.closest('a, button')) return; flip(c, !c.classList.contains('flipped')); });
      c.addEventListener('keydown', e => { if (e.key === 'Escape' && c.classList.contains('flipped')) flip(c, false); });
    });

    /* ตัวกรองกลุ่มผู้ใช้ + แถบเลื่อนใต้ปุ่ม */
    const bar = sec.querySelector('.hf-filter'), pill = sec.querySelector('.hf-pill');
    const movePill = () => { const b = bar.querySelector('.on'); if (b) { pill.style.width = b.offsetWidth + 'px'; pill.style.transform = `translateX(${b.offsetLeft}px)`; } };
    const apply = () => cards.forEach((c, i) => {
      const show = filter === 'all' || c.dataset.role === filter || c.dataset.role === 'all';
      c.classList.toggle('hf-hide', !show);
      if (show) { c.classList.remove('pop'); void c.offsetWidth; c.style.setProperty('--d', (i % 3) * 60 + 'ms'); c.classList.add('pop'); }
    });
    bar.querySelectorAll('[data-hf]').forEach(b => b.onclick = () => {
      filter = b.dataset.hf;
      bar.querySelectorAll('[data-hf]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
      movePill(); apply();
    });
    requestAnimationFrame(movePill);
    onResize = movePill;
    if (filter !== 'all') apply();
  }

  window.HomeFeatures = { html, bind };
})();
