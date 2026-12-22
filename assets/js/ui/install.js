/* ติดตั้งเป็นแอปบนมือถือ (PWA)
   - แอป (window.APP_PWA ตั้งโดย scripts/build-app.mjs): service worker + ติดตั้งในคลิกเดียว (Android/คอมพิวเตอร์) + สอนติดตั้งทีละขั้น
   - ระบบจริงบน Apps Script: ติดตั้งเป็นแอปเต็มจอไม่ได้ → สอนเพิ่มทางลัด (ไอคอน) บนหน้าจอหลัก ด้วยลิงก์ CONFIG.APP_URL
   - โหมดสาธิต (mockup): ปิดทั้งหมด
   ทางเข้า: ป๊อปอัปสอนติดตั้งหลังเข้าสู่ระบบ (ครั้งละ 1 ครั้งต่อการเข้าระบบ), เมนู (มือถือ) → "ติดตั้งแอปบนมือถือ",
            หน้าเข้าสู่ระบบ, แถบแนะนำด้านล่าง (ยังไม่เข้าระบบ), ปุ่มบนแถบด้านบน (คอมพิวเตอร์), หน้า #/install */
(function () {
  const PWA = !!window.APP_PWA;
  /* หน้า Apps Script เมื่อ CONFIG.APP_URL ชี้ไปแอปบนเว็บอื่น (GitHub Pages) → แนะนำให้ย้ายไปใช้แอปนั้นแทนการสอนเพิ่มทางลัด */
  const NEW_APP = !PWA && CONFIG.BACKEND === 'gas' && /^https:\/\/(?!script\.google\.com)/.test(CONFIG.APP_URL || '') ? CONFIG.APP_URL : '';
  const ON = PWA || (CONFIG.BACKEND === 'gas' && !!CONFIG.APP_URL && !NEW_APP);
  const U = window.UI;
  const ua = navigator.userAgent;
  const P = {
    ios: /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    android: /android/i.test(ua),
    inApp: (ua.match(/\b(Line|FBAN|FBAV|FB_IAB|Instagram|Messenger|MicroMessenger|KAKAOTALK|TikTok)\b/i) || [])[1] || '',
    samsung: /SamsungBrowser/i.test(ua),
    iosOther: /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//i.test(ua)
  };
  P.mobile = P.ios || P.android || /mobile/i.test(ua);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const mem = {
    get: (k, s) => { try { return (s ? sessionStorage : localStorage).getItem(k); } catch (e) { return null; } },
    set: (k, v, s) => { try { (s ? sessionStorage : localStorage).setItem(k, v); } catch (e) {} }
  };
  const BANNER_KEY = 'ssc-install-hint', NEVER_KEY = 'ssc-install-never';
  const chrome = () => U.renderChrome('/' + (location.hash.split('/')[1] || ''));
  const appLink = () => PWA ? location.href.split('#')[0].replace(/[?&]openExternalBrowser=1/, '') : CONFIG.APP_URL;
  const iconSrc = 'assets/images/app-icon-192.png';
  const HOST = PWA ? location.host : 'script.google.com';
  const ACT = PWA ? 'ติดตั้งแอป' : 'เพิ่มไอคอนบนหน้าจอหลัก';
  let prompt = null;
  /* iPhone/iPad ติดตั้งได้ทางเดียวคือ Safari → ไม่ใช้ปุ่มติดตั้งในคลิกเดียว */
  const canPrompt = () => !!prompt && !P.ios;

  window.AppInstall = { show: () => ON && !standalone(), platform: P, label: PWA ? 'ติดตั้งแอปบนมือถือ' : ACT };
  if (NEW_APP) return moveToNewApp();
  if (!ON) return;

  /* เปิดจาก LINE: ให้ LINE เปิดลิงก์ในเบราว์เซอร์ของเครื่อง (ติดตั้งแอปในเบราว์เซอร์ของ LINE ไม่ได้) */
  if (PWA && /\bLine\//i.test(ua) && !/openExternalBrowser/.test(location.search)) {
    location.replace(location.pathname + (location.search ? location.search + '&' : '?') + 'openExternalBrowser=1' + location.hash);
    return;
  }

  /* ---- service worker (เฉพาะแอป) ---- */
  /* ---- อัปเดตเวอร์ชันแอปเป็นขั้นตอน ----
     1) ตรวจพบ → ดาวน์โหลดเบื้องหลัง (แถบ "กำลังดาวน์โหลด…")
     2) พร้อม → หน้าต่าง "มีเวอร์ชันใหม่" + มีอะไรใหม่ (app/version.json) · กด "อัปเดตตอนนี้" หรือ "ภายหลัง"
     3) อัปเดต: ดาวน์โหลดแล้ว ✓ → บันทึกข้อมูลที่ค้างส่ง → ติดตั้ง → เปิดแอปใหม่
     4) เปิดแอปใหม่แล้ว → "อัปเดตเรียบร้อย" แจ้งครั้งเดียว */
  const VER = window.APP_VERSION || null, DONE_KEY = 'ssc-updated';
  const upd = { reg: null, waiting: null, info: null, busy: false, later: false };
  window.AppUpdate = { version: VER, check: () => checkNow(true) };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const verText = (v) => v && v.date ? v.date : '';
  async function fetchInfo() {
    try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) return await r.json(); } catch (e) {}
    return null;
  }
  /* อย่าขัดจังหวะ: กำลังสแกนหน้า กรอกฟอร์มในหน้าต่าง หรือพิมพ์อยู่ */
  const interrupting = () => !!document.querySelector('.modal-back, .wz-back, video') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName || '');
  function readyBar() {
    banner(`<span class="upd-bar">${U.icon('download')}<span><b>เวอร์ชันใหม่พร้อมแล้ว</b>${upd.info ? esc2(verText(upd.info)) : 'แตะเพื่อดูรายละเอียด'}</span></span><button type="button" class="btn btn-sm" data-go>อัปเดต</button>`, () => offerDialog());
  }
  const esc2 = (s) => U.esc(String(s || ''));
  function notesHtml(info) {
    const n = info && Array.isArray(info.notes) ? info.notes : [];
    return n.length ? `<div class="upd-new"><b>มีอะไรใหม่</b><ul>${n.map(x => `<li>${U.icon('check')}<span>${esc2(x)}</span></li>`).join('')}</ul></div>` : '';
  }
  function offerDialog() {
    if (upd.busy || document.querySelector('.upd-back')) return;
    document.querySelectorAll('.app-banner').forEach(x => x.remove());
    const back = U.modal(`<div class="upd" id="upd">
      <div class="upd-head"><img src="${iconSrc}" alt=""><div><b>มีเวอร์ชันใหม่ของแอป</b><small>${upd.info ? 'เวอร์ชัน ' + esc2(verText(upd.info)) : 'นิสิตช่วยงาน SSC'}</small></div></div>
      ${notesHtml(upd.info)}
      <p class="upd-hint">${U.icon('shield')}<span>ใช้เวลาไม่ถึง 10 วินาที ข้อมูลและการเข้าสู่ระบบยังอยู่ครบ — ระบบจะบันทึกข้อมูลที่ค้างส่งให้ก่อนอัปเดต</span></p>
      <div class="upd-nav"><button type="button" class="btn btn-ghost" data-later>ภายหลัง</button><button type="button" class="btn" data-now>${U.icon('download')} อัปเดตตอนนี้</button></div>
    </div>`);
    back.classList.add('upd-back');
    // แตะพื้นหลัง: ระหว่างอัปเดตปิดไม่ได้ · ก่อนเริ่ม = "ภายหลัง"
    back.addEventListener('click', (e) => { if (e.target !== back) return; if (upd.busy) e.stopImmediatePropagation(); else { upd.later = true; setTimeout(readyBar, 0); } }, true);
    back.querySelector('[data-later]').onclick = () => { back.remove(); upd.later = true; readyBar(); };
    back.querySelector('[data-now]').onclick = () => run(back);
  }
  async function run(back) {
    upd.busy = true;
    const box = back.querySelector('#upd');
    const STEPS = ['ดาวน์โหลดเวอร์ชันใหม่', 'บันทึกข้อมูลที่ค้างส่ง', 'ติดตั้งเวอร์ชันใหม่', 'เปิดแอปใหม่'];
    let at = 0, note = '';
    const draw = () => {
      box.innerHTML = `<div class="upd-head"><img src="${iconSrc}" alt=""><div><b>กำลังอัปเดตแอป</b><small>ขั้นตอนที่ ${Math.min(at + 1, STEPS.length)} จาก ${STEPS.length} · กรุณาอย่าปิดแอป</small></div></div>
        <div class="upd-prog"><i style="width:${Math.round(at / STEPS.length * 100)}%"></i></div>
        <ol class="upd-steps">${STEPS.map((t, k) => `<li class="${k < at ? 'done' : k === at ? 'now' : ''}"><span class="upd-dot">${k < at ? U.icon('check') : k === at ? '<i class="upd-spin"></i>' : k + 1}</span><span>${t}${k === at && note ? `<small>${esc2(note)}</small>` : ''}</span></li>`).join('')}</ol>`;
    };
    const step = async (fn, min) => { draw(); await Promise.all([fn(), sleep(min)]); at++; note = ''; draw(); };
    try {
      await step(async () => { if (!upd.waiting) await waitInstalled(15000); }, 500);
      await step(async () => {
        if (Store.busy && Store.busy()) { note = `ส่งข้อมูล ${Store.busy()} รายการ…`; draw(); }
        await Promise.race([Store.flush ? Store.flush() : null, sleep(20000)]);
      }, 600);
      await step(async () => {
        const w = upd.waiting || (upd.reg && upd.reg.waiting);
        if (!w) throw new Error('nowaiting');
        const changed = new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
        w.postMessage('skipWaiting');
        await Promise.race([changed, sleep(8000)]);
      }, 600);
      try { localStorage.setItem(DONE_KEY, JSON.stringify(upd.info || { date: '' })); } catch (e) {}
      draw(); await sleep(400);
      location.reload();
    } catch (e) {
      upd.busy = false;
      box.innerHTML = `<div class="upd-head"><img src="${iconSrc}" alt=""><div><b>อัปเดตไม่สำเร็จ</b><small>ตรวจสอบอินเทอร์เน็ต แล้วลองอีกครั้ง</small></div></div>
        <div class="upd-nav"><button type="button" class="btn btn-ghost" data-close>ปิด</button><button type="button" class="btn" data-retry>ลองอีกครั้ง</button></div>`;
      box.querySelector('[data-close]').onclick = () => { back.remove(); readyBar(); };
      box.querySelector('[data-retry]').onclick = () => { back.remove(); checkNow(false).then(() => upd.waiting ? offerDialog() : location.reload()); };
    }
  }
  function waitInstalled(ms) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), ms);
      const iv = setInterval(() => { if (upd.reg && upd.reg.waiting) { upd.waiting = upd.reg.waiting; clearInterval(iv); clearTimeout(t); res(); } }, 300);
    });
  }
  async function found(w) {
    upd.waiting = w;
    upd.info = await fetchInfo();
    if (upd.busy) return;
    if (upd.later || interrupting()) readyBar(); else offerDialog();
  }
  /* แจ้งผลหลังเปิดแอปเวอร์ชันใหม่ (ครั้งเดียว) */
  function showDone() {
    let info = null;
    try { info = JSON.parse(localStorage.getItem(DONE_KEY) || 'null'); localStorage.removeItem(DONE_KEY); } catch (e) {}
    if (!info) return;
    const back = U.modal(`<div class="upd">
      <div class="upd-ok">${U.icon('check')}</div>
      <h3 class="upd-title">อัปเดตเรียบร้อยแล้ว</h3>
      <p class="muted small" style="text-align:center">${VER ? 'เวอร์ชัน ' + esc2(verText(VER)) : ''}</p>
      ${notesHtml(info)}
      <div class="upd-nav one"><button type="button" class="btn btn-block" data-close>เริ่มใช้งาน</button></div>
    </div>`);
    back.classList.add('upd-back');
  }
  let lastCheck = 0;
  async function checkNow(manual) {
    if (!upd.reg) { if (manual) U.toast('ตรวจหาอัปเดตไม่ได้ในขณะนี้'); return; }
    lastCheck = Date.now();
    if (manual) U.toast('กำลังตรวจหาเวอร์ชันใหม่…');
    try { await upd.reg.update(); } catch (e) { if (manual) U.toast('ตรวจหาอัปเดตไม่ได้ — ตรวจสอบอินเทอร์เน็ต'); return; }
    await sleep(manual ? 1500 : 0);
    if (upd.reg.waiting) { if (!upd.waiting) await found(upd.reg.waiting); else if (manual) offerDialog(); }
    else if (upd.reg.installing) { if (manual) U.toast('กำลังดาวน์โหลดเวอร์ชันใหม่…'); }
    else if (manual) U.toast('ใช้เวอร์ชันล่าสุดอยู่แล้ว ✓');
  }
  if (PWA && 'serviceWorker' in navigator) {
    // หน้านี้สั่งอัปเดตเอง → run() โหลดใหม่ · แท็บอื่นสั่งอัปเดต → โหลดใหม่ตาม (ไม่ใช่ตอนติดตั้งครั้งแรก)
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !upd.busy) location.reload(); hadController = true; });
    navigator.serviceWorker.register('sw.js').then(reg => {
      upd.reg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) found(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (!w || !navigator.serviceWorker.controller) return;
        if (!upd.busy && !document.querySelector('.upd-back')) banner(`<span class="upd-bar"><i class="upd-spin"></i><span><b>กำลังดาวน์โหลดเวอร์ชันใหม่…</b>ใช้งานต่อได้ตามปกติ</span></span>`, () => {});
        w.addEventListener('statechange', () => {
          if (w.state === 'installed') found(w);
          if (w.state === 'redundant') document.querySelectorAll('.app-banner').forEach(x => x.remove());
        });
      });
      setInterval(() => checkNow(false), 60 * 60 * 1000);
      // กลับมาเปิดแอป (สลับจากแอปอื่น) → ตรวจหาเวอร์ชันใหม่ (ไม่เกินทุก 10 นาที)
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck > 6e5) checkNow(false); });
    }).catch(e => console.warn('sw', e));
    Store.ready && Promise.resolve(Store.ready).then(() => setTimeout(showDone, 500), () => setTimeout(showDone, 500));
    /* บรรทัดเวอร์ชัน + ปุ่มตรวจหาอัปเดต ในเมนู (มือถือ) */
    EXT.bindChrome.push(() => {
      const card = document.querySelector('#moreSheet .sheet-card');
      if (!card || card.querySelector('.sheet-ver')) return;
      const row = document.createElement('div');
      row.className = 'sheet-ver';
      row.innerHTML = `<span>${U.icon('shield')} เวอร์ชัน ${esc2(verText(VER) || '-')}</span><button type="button" class="btn btn-ghost btn-sm">ตรวจหาอัปเดต</button>`;
      row.querySelector('button').onclick = (e) => { e.stopPropagation(); document.querySelector('#moreSheet').classList.remove('open'); checkNow(true); };
      card.appendChild(row);
    });
  }

  /* ---- ติดตั้งในคลิกเดียว (Chrome / Edge / Samsung Internet บน Android และคอมพิวเตอร์) ---- */
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; chrome(); if (location.hash === '#/install') page(); });
  addEventListener('appinstalled', () => { prompt = null; U.toast('กำลังติดตั้ง… ไอคอนจะขึ้นใน 10–60 วินาที (ดูที่หน้ารวมแอป ปัดหน้าจอขึ้น)'); chrome(); });
  async function nativeInstall() {
    const p = prompt; prompt = null;
    p.prompt();
    const r = await p.userChoice.catch(() => ({}));
    chrome();
    return r && r.outcome === 'accepted';
  }

  /* ================= ภาพประกอบทีละขั้น (จำลองหน้าจอมือถือ จุดที่ต้องแตะกระพริบ) ================= */
  const hl = (html) => `<span class="ph-hit">${html}</span>`;
  const SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
  const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
  const lines = '<i class="ph-line"></i><i class="ph-line s"></i><i class="ph-line"></i><i class="ph-line s"></i>';
  const phone = (body, cls = '') => `<div class="ph-phone ${cls}"><div class="ph-screen">${body}</div></div>`;
  const ART = {
    // iPhone Safari
    iosShare: phone(`<div class="ph-page">${lines}</div><div class="ph-bar bottom"><span>‹</span><span>›</span>${hl(SHARE)}<span>▢</span><span>⧉</span></div>`),
    iosSheet: phone(`<div class="ph-sheet"><div class="ph-row">คัดลอก</div><div class="ph-row">เพิ่มบุ๊กมาร์ก</div>${hl(`<div class="ph-row">เพิ่มไปยังหน้าจอหลัก <b class="ph-ic">${PLUS}</b></div>`)}<div class="ph-row">พิมพ์</div></div>`),
    iosAdd: phone(`<div class="ph-bar top"><span class="ph-link">ยกเลิก</span><b>เพิ่มไปยังหน้าจอหลัก</b>${hl('<span class="ph-link b">เพิ่ม</span>')}</div><div class="ph-app"><img src="${iconSrc}" alt=""><span>นิสิตช่วยงาน SSC</span></div>`),
    // Android Chrome
    andMenu: phone(`<div class="ph-bar top"><span class="ph-url">${HOST}</span>${hl('<b class="ph-dots">⋮</b>')}</div><div class="ph-page">${lines}</div>`),
    andList: phone(`<div class="ph-bar top"><span class="ph-url">${HOST}</span><b class="ph-dots">⋮</b></div><div class="ph-menu"><div class="ph-row">แท็บใหม่</div><div class="ph-row">ประวัติ</div><div class="ph-row">ดาวน์โหลด</div>${hl(`<div class="ph-row">${PWA ? 'ติดตั้งแอป / ' : ''}เพิ่มลงในหน้าจอหลัก</div>`)}<div class="ph-row">แชร์…</div></div>`),
    andDialog: phone(`<div class="ph-page dim">${lines}</div><div class="ph-dialog"><b>${PWA ? 'ติดตั้งแอป' : 'เพิ่มลงในหน้าจอหลัก'}</b><div class="ph-app sm"><img src="${iconSrc}" alt=""><span>นิสิตช่วยงาน SSC</span></div><div class="ph-btns"><span>ยกเลิก</span>${hl(`<span class="b">${PWA ? 'ติดตั้ง' : 'เพิ่ม'}</span>`)}</div></div>`),
    // Samsung Internet
    samMenu: phone(`<div class="ph-page">${lines}</div><div class="ph-bar bottom"><span>‹</span><span>›</span><span>⌂</span><span>▢</span>${hl('<b>☰</b>')}</div>`),
    samList: phone(`<div class="ph-menu up"><div class="ph-row">บุ๊กมาร์ก</div>${hl('<div class="ph-row">เพิ่มหน้าลงใน…</div>')}<div class="ph-row">ประวัติ</div></div>`),
    samHome: phone(`<div class="ph-menu up"><div class="ph-row">บุ๊กมาร์ก</div>${hl('<div class="ph-row">หน้าจอหลัก</div>')}<div class="ph-row">แท็บด่วน</div></div>`),
    // เบราว์เซอร์ในแอป LINE / Facebook
    inAppMenu: phone(`<div class="ph-bar top"><span>✕</span><span class="ph-url">ระบบนิสิตช่วยงาน</span>${hl('<b class="ph-dots">⋯</b>')}</div><div class="ph-page">${lines}</div>`),
    inAppOpen: phone(`<div class="ph-sheet"><div class="ph-row">แชร์</div><div class="ph-row">คัดลอกลิงก์</div>${hl(`<div class="ph-row">เปิดในเบราว์เซอร์อื่น / ${P.ios ? 'Safari' : 'Chrome'}</div>`)}</div>`),
    // คัดลอกลิงก์ไปเปิด Safari
    copySafari: phone(`<div class="ph-bar top">${hl('<span class="ph-url wide">แตะช่องที่อยู่ → วางลิงก์</span>')}</div><div class="ph-page"><div class="ph-safari">Safari</div>${lines}</div>`),
    // คอมพิวเตอร์
    desk: phone(`<div class="ph-bar top"><span class="ph-url">${HOST}</span>${hl(`<b class="ph-ic">${PLUS}</b>`)}</div><div class="ph-page">${lines}</div>`, 'wide'),
    // เสร็จ: ไอคอนบนหน้าจอหลัก
    done: phone(`<div class="ph-home">${'<i></i>'.repeat(7)}${hl(`<span class="ph-app sm"><img src="${iconSrc}" alt=""><span>นิสิตช่วยงาน SSC</span></span>`)}${'<i></i>'.repeat(4)}</div>`, 'home')
  };
  const S = (title, text, art) => ({ title, text, art });
  /* ไอคอนไม่ขึ้นหน้าจอหลักทันทีเป็นเรื่องปกติ: Android สร้างแอปเบื้องหลัง ~10–60 วินาที และหลายรุ่นวางไว้ในหน้ารวมแอป */
  const WHERE = P.ios ? 'ไอคอนจะอยู่ <b>หน้าสุดท้าย</b> ของหน้าจอหลัก (ปัดไปทางซ้ายจนสุด) หรือค้นหาคำว่า “นิสิต” ได้'
    : !PWA ? 'ไอคอนจะอยู่บน <b>หน้าจอหลัก</b> (อาจอยู่หน้าถัดไป ปัดซ้าย–ขวาดู)'
    : 'รอประมาณ <b>10–60 วินาที</b> ให้เครื่องสร้างแอปเสร็จ แล้วดูที่ <b>หน้ารวมแอป</b> (ปัดหน้าจอขึ้น) — Samsung/Xiaomi/Oppo/Vivo มักไม่วางบนหน้าจอหลักให้เอง กดค้างที่ไอคอนแล้วลากมาวางได้';
  /* Xiaomi / Redmi / POCO (MIUI, HyperOS): Chrome ไม่ได้รับสิทธิ์ "ทางลัดหน้าจอหลัก" โดยค่าเริ่มต้น → ติดตั้งแล้วไอคอนไม่ขึ้นเลย */
  const XIAOMI = 'ตั้งค่า → แอป → จัดการแอป → <b>Chrome</b> → สิทธิ์อื่นๆ → <b>“ทางลัดหน้าจอหลัก”</b> → อนุญาต แล้วทำใหม่อีกครั้ง';
  const DONE = S('เสร็จแล้ว!', `หาไอคอน <b>นิสิตช่วยงาน SSC</b> — ${WHERE}${P.android ? `<br><small class="muted">Xiaomi / Redmi / POCO ถ้าไอคอนไม่ขึ้นเลย: ${XIAOMI}</small>` : ''}`, ART.done);
  const GUIDES = {
    iosSafari: ['iPhone / iPad (Safari)', [
      S('แตะปุ่ม “แชร์”', 'แตะปุ่มแชร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ที่แถบด้านล่างของ Safari — บน iPad อยู่มุมขวาบน', ART.iosShare),
      S('เลือก “เพิ่มไปยังหน้าจอหลัก”', 'เลื่อนรายการลงมา แล้วแตะ <b>“เพิ่มไปยังหน้าจอหลัก”</b> (Add to Home Screen)', ART.iosSheet),
      S('แตะ “เพิ่ม”', 'แตะ <b>“เพิ่ม”</b> ที่มุมขวาบน', ART.iosAdd)]],
    android: !PWA ? ['Android (Chrome)', [
      S('แตะเมนู ⋮', 'แตะจุดสามจุด <b>⋮</b> ที่มุมขวาบนของ Chrome', ART.andMenu),
      S('เลือก “เพิ่มลงในหน้าจอหลัก”', 'แตะ <b>“เพิ่มลงในหน้าจอหลัก”</b> — ถ้าขึ้นหน้าต่าง “ติดตั้งและสร้างทางลัด” ให้แตะ <b>“สร้างทางลัด”</b> (ข้อความ “ติดตั้งแอปนี้ไม่ได้” เป็นเรื่องปกติ ไม่ต้องกังวล)', ART.andList),
      S('แตะ “เพิ่ม”', 'ตั้งชื่อได้ตามต้องการ แล้วแตะ <b>“เพิ่ม”</b>', ART.andDialog)]] : ['Android (Chrome)', [
      S('แตะเมนู ⋮', 'แตะจุดสามจุด <b>⋮</b> ที่มุมขวาบนของ Chrome', ART.andMenu),
      S('เลือก “ติดตั้งแอป”', 'แตะ <b>“ติดตั้งแอป”</b> หรือ <b>“เพิ่มลงในหน้าจอหลัก”</b>', ART.andList),
      S('แตะ “ติดตั้ง”', 'แตะ <b>“ติดตั้ง”</b> เพื่อยืนยัน', ART.andDialog)]],
    samsung: ['Samsung Internet', [
      S('แตะเมนู ☰', 'แตะ <b>☰</b> ที่แถบด้านล่างขวา', ART.samMenu),
      S('เลือก “เพิ่มหน้าลงใน”', 'แตะ <b>“เพิ่มหน้าลงใน…”</b>', ART.samList),
      S('เลือก “หน้าจอหลัก”', 'แตะ <b>“หน้าจอหลัก”</b> แล้วแตะ <b>“เพิ่ม”</b>', ART.samHome)]],
    desktop: ['คอมพิวเตอร์ (Chrome / Edge)', [
      S('กดไอคอนติดตั้ง', 'กดไอคอน <b>ติดตั้ง</b> ท้ายช่องที่อยู่เว็บ (หรือเมนู ⋮ → <b>“ติดตั้ง…”</b>) แล้วกด <b>“ติดตั้ง”</b>', ART.desk)]]
  };
  const mineKey = () => P.ios ? 'iosSafari' : P.samsung ? 'samsung' : P.android ? 'android' : 'desktop';
  /* ขั้นตอนสำหรับเครื่องนี้ (รวมขั้น "เปิดในเบราว์เซอร์ที่ถูกต้อง" ถ้าจำเป็น) */
  function plan() {
    const pre = [];
    if (P.inApp) pre.push(S(`เปิดในเบราว์เซอร์`, `เบราว์เซอร์ใน ${U.esc(P.inApp)} ติดตั้งแอปไม่ได้ — แตะ <b>⋯</b> มุมขวาบน`, ART.inAppMenu),
      S(`เลือกเปิดใน ${P.ios ? 'Safari' : 'Chrome'}`, `แตะ <b>“เปิดในเบราว์เซอร์อื่น”</b> หรือ <b>“เปิดใน ${P.ios ? 'Safari' : 'Chrome'}”</b> แล้วทำขั้นตอนถัดไปในหน้านั้น`, ART.inAppOpen));
    else if (P.ios && P.iosOther) pre.push(S('เปิดด้วย Safari', 'บน iPhone/iPad ต้องติดตั้งผ่าน <b>Safari</b> — กด “คัดลอกลิงก์” ด้านล่าง เปิดแอป Safari แล้ววางลิงก์ในช่องที่อยู่', ART.copySafari));
    if (canPrompt() && !P.inApp) return [S('ติดตั้งในคลิกเดียว', 'แตะปุ่ม <b>“ติดตั้งแอปเลย”</b> ด้านล่าง แล้วกด <b>“ติดตั้ง”</b> ในหน้าต่างที่ขึ้นมา', ART.andDialog), DONE];
    return pre.concat(GUIDES[mineKey()][1], [DONE]);
  }

  /* ================= ป๊อปอัปสอนติดตั้งทีละขั้น ================= */
  function wizard(auto) {
    const steps = plan();
    let i = 0, manual = false;   // manual = เลือกติดตั้งเองผ่านเมนูแทนปุ่มคลิกเดียว
    const back = U.modal('<div class="wz" id="wz"></div>');
    back.classList.add('wz-back');
    const box = back.querySelector('#wz');
    const render = () => {
      const s = steps[i], last = i === steps.length - 1, oneClick = !manual && canPrompt() && i === 0 && !P.inApp && PWA;
      box.innerHTML = `
        <div class="wz-head"><img src="${iconSrc}" alt=""><div><b>${PWA ? 'ติดตั้งแอปนิสิตช่วยงาน' : ACT}</b><small>${i + 1 < steps.length ? `ขั้นตอนที่ ${i + 1} จาก ${steps.length - 1}` : 'เรียบร้อย'}</small></div>
          <button type="button" class="btn btn-ghost btn-sm btn-icon" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <div class="wz-dots">${steps.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'past' : ''}"></i>`).join('')}</div>
        <div class="wz-art">${s.art}</div>
        <h3 class="wz-title">${i + 1 < steps.length ? `<span class="wz-n">${i + 1}</span>` : ''}${s.title}</h3>
        <p class="wz-text">${s.text}</p>
        ${(P.inApp || (P.ios && P.iosOther)) && i === 0 ? `<button type="button" class="btn btn-ghost btn-block" data-copy>${U.icon('file')} คัดลอกลิงก์แอป</button>` : ''}
        ${oneClick ? `<button type="button" class="btn btn-block" data-native>${U.icon('download')} ติดตั้งแอปเลย</button>` : ''}
        <div class="wz-nav">
          ${i > 0 ? `<button type="button" class="btn btn-ghost" data-prev>‹ ย้อนกลับ</button>` : '<span></span>'}
          ${last ? '<button type="button" class="btn" data-close>เข้าใจแล้ว</button>' : `<button type="button" class="btn ${oneClick ? 'btn-ghost' : ''}" data-next>${oneClick ? 'ติดตั้งเอง ›' : 'ถัดไป ›'}</button>`}
        </div>
        ${auto ? `<label class="wz-never"><input type="checkbox" data-never> ไม่ต้องแสดงอีก</label>` : ''}`;
      const q = (s) => box.querySelector(s);
      q('[data-prev]') && (q('[data-prev]').onclick = () => { i--; render(); });
      q('[data-next]') && (q('[data-next]').onclick = () => {
        if (oneClick) { manual = true; steps.splice(0, 1, ...GUIDES[mineKey()][1]); render(); return; }   // ติดตั้งเอง: แสดงขั้นตอนแบบกดเมนู
        i++; render();
      });
      /* ทางลัดของ Apps Script ตรวจไม่ได้ว่าเพิ่มแล้วหรือยัง → ดูจนจบแล้วไม่ต้องแสดงอีก */
      if (last && !PWA) mem.set(NEVER_KEY, '1');
      q('[data-native]') && (q('[data-native]').onclick = async () => { if (await nativeInstall()) { i = steps.length - 1; render(); } });
      q('[data-copy]') && (q('[data-copy]').onclick = () => copy(appLink()));
      q('[data-never]') && (q('[data-never]').onchange = (e) => mem.set(NEVER_KEY, e.target.checked ? '1' : ''));
    };
    render();
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    U.toast('คัดลอกลิงก์แล้ว');
  }

  /* หลังเข้าสู่ระบบ: แสดงป๊อปอัปสอนติดตั้งทันที (ครั้งเดียวต่อการเข้าระบบ · มือถือเท่านั้น · ยังไม่ได้ติดตั้ง) */
  EXT.bindChrome.push(() => {
    const u = Store.currentUser();
    if (!u || u.mustChangePassword || !P.mobile || standalone() || mem.get(NEVER_KEY)) return;
    const key = 'ssc-install-wz:' + u.id;
    if (mem.get(key, true) || document.querySelector('.wz-back') || location.hash === '#/install') return;
    mem.set(key, '1', true);
    document.querySelectorAll('.app-banner').forEach(x => x.remove());
    setTimeout(() => wizard(true), 600);
  });

  /* ปุ่มบนแถบด้านบน (คอมพิวเตอร์ — บนมือถืออยู่ในเมนูแทน) */
  EXT.chromeActions.push(() => window.AppInstall.show() && !P.mobile && canPrompt()
    ? `<a class="btn btn-soft btn-sm" id="installBtn" href="#/install" title="${ACT}">${U.icon('download')}<span class="btn-text">${ACT}</span></a>` : '');
  EXT.bindChrome.push(() => { const b = U.$('#installBtn'); if (b) b.onclick = (e) => { e.preventDefault(); wizard(false); }; });

  /* ---- แถบด้านล่าง (ยังไม่เข้าสู่ระบบ) ---- */
  function banner(html, onGo) {
    document.querySelectorAll('.app-banner').forEach(x => x.remove());
    const bar = document.createElement('div');
    bar.className = 'app-banner';
    bar.innerHTML = html;
    const go = bar.querySelector('[data-go]'), x = bar.querySelector('[data-x]');
    if (go) go.onclick = () => { bar.remove(); onGo(); };
    if (x) x.onclick = () => { bar.remove(); mem.set(BANNER_KEY, String(Date.now() + 7 * 864e5)); };
    document.body.appendChild(bar);
  }
  if (P.mobile && !standalone() && !(+mem.get(BANNER_KEY) > Date.now())) {
    setTimeout(() => {
      if (location.hash === '#/install' || standalone() || Store.currentUser() || document.querySelector('.wz-back')) return;
      banner(`<img src="${iconSrc}" alt=""><span><b>${PWA ? 'ติดตั้งแอปนิสิตช่วยงาน' : ACT}</b>${PWA ? 'เปิดเร็ว ใช้งานเต็มจอ เหมือนแอปทั่วไป' : 'เปิดระบบได้ในแตะเดียว'}</span>
        <button type="button" class="btn btn-sm" data-go>${PWA ? 'ติดตั้ง' : 'ดูวิธี'}</button><button type="button" class="btn btn-ghost btn-sm btn-icon" data-x aria-label="ปิด">${U.icon('x')}</button>`, () => wizard(false));
    }, 2500);
  }

  /* ---- หน้าแนะนำวิธีติดตั้ง (#/install) ---- */
  const stepsHtml = (list) => `<ol class="inst-steps">${list.map((s, k) => `<li><div class="wz-art sm">${s.art}</div><div><b>${k + 1}. ${s.title}</b><p>${s.text}</p></div></li>`).join('')}</ol>`;
  function page() {
    const link = appLink(), mine = mineKey(), list = plan();
    U.app.innerHTML = `
      <section class="section" style="padding-top:28px"><div class="container" style="max-width:680px">
        <div class="card card-shadow inst-card">
          <div class="inst-head"><img src="${iconSrc}" alt=""><div><div class="eyebrow">${U.chev()} Install app</div><h2 class="mb-0">${PWA ? 'ติดตั้งแอปบนมือถือ' : ACT}</h2><span class="muted small">นิสิตช่วยงาน SSC · ศูนย์กีฬาสิรินธร มศว</span></div></div>
          ${standalone() ? `<div class="notice tone-good">${U.icon('check')}<span>คุณกำลังใช้งานผ่านแอปที่ติดตั้งแล้ว</span></div>` : `<button type="button" class="btn btn-block" id="instWizard">${U.icon('download')} เริ่มสอนทีละขั้น</button>`}
          ${standalone() ? '' : stepsHtml(list.slice(0, -1))}
          <div class="inst-link"><input class="input" readonly value="${U.esc(link)}" aria-label="ลิงก์แอป"><button type="button" class="btn btn-ghost" id="instCopy">${U.icon('file')} คัดลอกลิงก์</button></div>
          <p class="small muted mb-0">${U.icon('shield')} ${PWA ? 'ติดตั้งฟรี ไม่ต้องผ่าน Play Store / App Store · ข้อมูลเดียวกับระบบบนเว็บ · อัปเดตอัตโนมัติ' : 'เป็นทางลัดเปิดระบบในเบราว์เซอร์ ไม่ต้องดาวน์โหลดอะไรเพิ่ม'}</p>
        </div>
        <details class="card mt-2"${P.android ? ' open' : ''}><summary><b>ทำแล้วแต่ไม่เห็นไอคอน?</b></summary><ol class="inst-help">
          ${PWA ? `<li>รอ 10–60 วินาที (Android สร้างแอปเบื้องหลัง) แล้วค้นหาคำว่า <b>“นิสิต”</b> ในหน้ารวมแอป (ปัดหน้าจอขึ้น)</li>` : ''}
          <li><b>Xiaomi / Redmi / POCO:</b> ${XIAOMI}</li>
          ${PWA ? '<li>Android: เปิดลิงก์ใน Chrome แล้วแตะ ⋮ — ถ้าเห็น “เปิดแอป” แปลว่าติดตั้งแล้ว ถ้ายังเห็น “ติดตั้งแอป” ให้ติดตั้งใหม่</li>' : ''}
          <li>iPhone: ไอคอนอยู่หน้าสุดท้ายของหน้าจอหลัก · ต้องติดตั้งผ่าน Safari เท่านั้น</li>
        </ol></details>
        <details class="card mt-2"><summary><b>วิธีติดตั้งบนเครื่องอื่น</b></summary>${Object.keys(GUIDES).filter(k => k !== mine).map(k => `<h3 class="mt-2">${GUIDES[k][0]}</h3>${stepsHtml(GUIDES[k][1])}`).join('')}</details>
      </div></section>`;
    const w = U.$('#instWizard'); if (w) w.onclick = () => wizard(false);
    U.$('#instCopy').onclick = () => copy(link);
  }
  EXT.routes.install = page;

  /* ================= หน้า Apps Script: แนะนำย้ายไปใช้แอปใหม่ ================= */
  function moveToNewApp() {
    const MOVE_KEY = 'ssc-move-hint';
    window.AppInstall = { show: () => true, platform: P, label: 'ย้ายไปใช้แอปใหม่' };
    const body = () => `
      <div class="inst-head"><img src="${iconSrc}" alt=""><div><div class="eyebrow">${U.chev()} New app</div><h2 class="mb-0">ย้ายไปใช้แอปใหม่</h2><span class="muted small">นิสิตช่วยงาน SSC · ศูนย์กีฬาสิรินธร มศว</span></div></div>
      <ul class="move-list">
        <li>${U.icon('check')}<span><b>ข้อมูลและบัญชีเดิมทั้งหมด</b> — เข้าสู่ระบบด้วยอีเมล/รหัสผ่านเดิม 1 ครั้ง</span></li>
        <li>${U.icon('eye')}<span><b>สแกนหน้าด้วยกล้องสด</b> ลงเวลาเร็วกว่าการถ่ายเซลฟี</span></li>
        <li>${U.icon('download')}<span><b>ติดตั้งเป็นแอปบนมือถือได้</b> เปิดเต็มจอเหมือนแอปทั่วไป</span></li>
      </ul>
      <a class="btn btn-block" href="${U.esc(NEW_APP)}" target="_blank" rel="noopener">${U.icon('send')} เปิดแอปใหม่</a>
      <div class="inst-link mt-2"><input class="input" readonly value="${U.esc(NEW_APP)}" aria-label="ลิงก์แอปใหม่"><button type="button" class="btn btn-ghost" data-copy>${U.icon('file')} คัดลอกลิงก์</button></div>
      <p class="small muted mb-0">${U.icon('shield')} ลิงก์นี้ (script.google.com) ยังใช้งานได้ตามปกติเป็นทางสำรอง</p>`;
    const bindCopy = (root) => { const c = root.querySelector('[data-copy]'); if (c) c.onclick = () => copy(NEW_APP); };
    function popup() {
      const back = U.modal(`<div class="flex between"><span></span><button type="button" class="btn btn-ghost btn-sm btn-icon" data-close aria-label="ปิด">${U.icon('x')}</button></div>${body()}`);
      bindCopy(back);
    }
    /* หลังเข้าสู่ระบบ: ป๊อปอัปครั้งเดียวต่อการเปิดเว็บ */
    EXT.bindChrome.push(() => {
      const u = Store.currentUser();
      if (!u || u.mustChangePassword || mem.get(MOVE_KEY, true) || location.hash === '#/install') return;
      mem.set(MOVE_KEY, '1', true);
      document.querySelectorAll('.app-banner').forEach(x => x.remove());
      setTimeout(popup, 600);
    });
    /* แถบด้านล่าง (ยังไม่เข้าสู่ระบบ) */
    setTimeout(() => {
      if (Store.currentUser() || location.hash === '#/install' || mem.get(MOVE_KEY + '-bar', true)) return;
      banner(`<img src="${iconSrc}" alt=""><span><b>มีแอปใหม่ของระบบนิสิตช่วยงาน</b>สแกนหน้าด้วยกล้องสด และติดตั้งบนมือถือได้</span>
        <button type="button" class="btn btn-sm" data-go>ดูเลย</button><button type="button" class="btn btn-ghost btn-sm btn-icon" data-x aria-label="ปิด">${U.icon('x')}</button>`, () => { location.hash = '#/install'; });
      const x = document.querySelector('.app-banner [data-x]'); if (x) x.addEventListener('click', () => mem.set(MOVE_KEY + '-bar', '1', true));
    }, 1500);
    EXT.routes.install = () => {
      U.app.innerHTML = `<section class="section" style="padding-top:28px"><div class="container" style="max-width:680px"><div class="card card-shadow inst-card">${body()}</div></div></section>`;
      bindCopy(U.app);
    };
  }
})();
