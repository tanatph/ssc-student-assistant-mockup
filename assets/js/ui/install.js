/* ติดตั้งเป็นแอปบนมือถือ (PWA)
   - แอป (window.APP_PWA ตั้งโดย scripts/build-app.mjs): service worker + ติดตั้งในคลิกเดียว (Android/คอมพิวเตอร์) + สอนติดตั้งทีละขั้น
   - ระบบจริงที่เปิดผ่านลิงก์ Apps Script: ติดตั้งจากลิงก์นั้นไม่ได้ → พาไปเปิดลิงก์แอป (CONFIG.APP_URL)
   - โหมดสาธิต (mockup): ปิดทั้งหมด
   ทางเข้า: ป๊อปอัปสอนติดตั้งหลังเข้าสู่ระบบ (ครั้งละ 1 ครั้งต่อการเข้าระบบ), เมนู (มือถือ) → "ติดตั้งแอปบนมือถือ",
            หน้าเข้าสู่ระบบ, แถบแนะนำด้านล่าง (ยังไม่เข้าระบบ), ปุ่มบนแถบด้านบน (คอมพิวเตอร์), หน้า #/install */
(function () {
  const PWA = !!window.APP_PWA;
  const ON = PWA || (CONFIG.BACKEND === 'gas' && !!CONFIG.APP_URL);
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
  const iconSrc = (PWA ? '' : CONFIG.APP_URL) + 'assets/images/app-icon-192.png';
  let prompt = null;
  /* iPhone/iPad ติดตั้งได้ทางเดียวคือ Safari → ไม่ใช้ปุ่มติดตั้งในคลิกเดียว */
  const canPrompt = () => !!prompt && !P.ios;

  window.AppInstall = { show: () => ON && !standalone(), platform: P };
  if (!ON) return;

  /* เปิดจาก LINE: ให้ LINE เปิดลิงก์ในเบราว์เซอร์ของเครื่อง (ติดตั้งแอปในเบราว์เซอร์ของ LINE ไม่ได้) */
  if (PWA && /\bLine\//i.test(ua) && !/openExternalBrowser/.test(location.search)) {
    location.replace(location.pathname + (location.search ? location.search + '&' : '?') + 'openExternalBrowser=1' + location.hash);
    return;
  }

  /* ---- service worker (เฉพาะแอป) ---- */
  if (PWA && 'serviceWorker' in navigator) {
    // โหลดใหม่เฉพาะตอนอัปเดตเวอร์ชัน (ไม่ใช่ตอนติดตั้ง service worker ครั้งแรก)
    let reloading = false, hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } hadController = true; });
    navigator.serviceWorker.register('sw.js').then(reg => {
      const offer = (w) => banner(`<span>${U.icon('download')} มีเวอร์ชันใหม่ของแอป</span><button type="button" class="btn btn-sm" data-go>อัปเดตเลย</button>`, () => w.postMessage('skipWaiting'));
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    }).catch(e => console.warn('sw', e));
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
    andMenu: phone(`<div class="ph-bar top"><span class="ph-url">tanatph.github.io</span>${hl('<b class="ph-dots">⋮</b>')}</div><div class="ph-page">${lines}</div>`),
    andList: phone(`<div class="ph-bar top"><span class="ph-url">tanatph.github.io</span><b class="ph-dots">⋮</b></div><div class="ph-menu"><div class="ph-row">แท็บใหม่</div><div class="ph-row">ประวัติ</div><div class="ph-row">ดาวน์โหลด</div>${hl('<div class="ph-row">ติดตั้งแอป / เพิ่มลงในหน้าจอหลัก</div>')}<div class="ph-row">แชร์…</div></div>`),
    andDialog: phone(`<div class="ph-page dim">${lines}</div><div class="ph-dialog"><b>ติดตั้งแอป</b><div class="ph-app sm"><img src="${iconSrc}" alt=""><span>นิสิตช่วยงาน SSC</span></div><div class="ph-btns"><span>ยกเลิก</span>${hl('<span class="b">ติดตั้ง</span>')}</div></div>`),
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
    desk: phone(`<div class="ph-bar top"><span class="ph-url">tanatph.github.io/ssc-…</span>${hl(`<b class="ph-ic">${PLUS}</b>`)}</div><div class="ph-page">${lines}</div>`, 'wide'),
    // เสร็จ: ไอคอนบนหน้าจอหลัก
    done: phone(`<div class="ph-home">${'<i></i>'.repeat(7)}${hl(`<span class="ph-app sm"><img src="${iconSrc}" alt=""><span>นิสิตช่วยงาน SSC</span></span>`)}${'<i></i>'.repeat(4)}</div>`, 'home')
  };
  const S = (title, text, art) => ({ title, text, art });
  /* ไอคอนไม่ขึ้นหน้าจอหลักทันทีเป็นเรื่องปกติ: Android สร้างแอปเบื้องหลัง ~10–60 วินาที และหลายรุ่นวางไว้ในหน้ารวมแอป */
  const WHERE = P.ios ? 'ไอคอนจะอยู่ <b>หน้าสุดท้าย</b> ของหน้าจอหลัก (ปัดไปทางซ้ายจนสุด) หรือค้นหาคำว่า “นิสิต” ได้'
    : 'รอประมาณ <b>10–60 วินาที</b> ให้เครื่องสร้างแอปเสร็จ แล้วดูที่ <b>หน้ารวมแอป</b> (ปัดหน้าจอขึ้น) — Samsung/Xiaomi/Oppo/Vivo มักไม่วางบนหน้าจอหลักให้เอง กดค้างที่ไอคอนแล้วลากมาวางได้';
  /* Xiaomi / Redmi / POCO (MIUI, HyperOS): Chrome ไม่ได้รับสิทธิ์ "ทางลัดหน้าจอหลัก" โดยค่าเริ่มต้น → ติดตั้งแล้วไอคอนไม่ขึ้นเลย */
  const XIAOMI = 'ตั้งค่า → แอป → จัดการแอป → <b>Chrome</b> → สิทธิ์อื่นๆ → <b>“ทางลัดหน้าจอหลัก”</b> → อนุญาต แล้วติดตั้งใหม่อีกครั้ง';
  const DONE = S('เสร็จแล้ว!', `หาไอคอน <b>นิสิตช่วยงาน SSC</b> — ${WHERE}${P.android ? `<br><small class="muted">Xiaomi / Redmi / POCO ถ้าไอคอนไม่ขึ้นเลย: ${XIAOMI}</small>` : ''}`, ART.done);
  const GUIDES = {
    iosSafari: ['iPhone / iPad (Safari)', [
      S('แตะปุ่ม “แชร์”', 'แตะปุ่มแชร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น) ที่แถบด้านล่างของ Safari — บน iPad อยู่มุมขวาบน', ART.iosShare),
      S('เลือก “เพิ่มไปยังหน้าจอหลัก”', 'เลื่อนรายการลงมา แล้วแตะ <b>“เพิ่มไปยังหน้าจอหลัก”</b> (Add to Home Screen)', ART.iosSheet),
      S('แตะ “เพิ่ม”', 'แตะ <b>“เพิ่ม”</b> ที่มุมขวาบน', ART.iosAdd)]],
    android: ['Android (Chrome)', [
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
    const link = appLink();
    if (!PWA) return [S('เปิดลิงก์แอป', 'ลิงก์ที่เปิดอยู่ (Google Apps Script) ติดตั้งเป็นแอปไม่ได้ — แตะปุ่มด้านล่างเพื่อเปิดลิงก์แอป แล้วเข้าสู่ระบบอีกครั้ง ระบบจะสอนติดตั้งต่อในหน้านั้น',
      `<a class="btn btn-block" href="${U.esc(link)}#/install" target="_blank" rel="noopener">${U.icon('download')} เปิดลิงก์แอป</a>`)];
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
        <div class="wz-head"><img src="${iconSrc}" alt=""><div><b>ติดตั้งแอปนิสิตช่วยงาน</b><small>${i + 1 < steps.length ? `ขั้นตอนที่ ${i + 1} จาก ${steps.length - 1}` : 'ติดตั้งเรียบร้อย'}</small></div>
          <button type="button" class="btn btn-ghost btn-sm btn-icon" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <div class="wz-dots">${steps.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'past' : ''}"></i>`).join('')}</div>
        <div class="wz-art">${s.art}</div>
        <h3 class="wz-title">${i + 1 < steps.length ? `<span class="wz-n">${i + 1}</span>` : ''}${s.title}</h3>
        <p class="wz-text">${s.text}</p>
        ${PWA && (P.inApp || (P.ios && P.iosOther)) && i === 0 ? `<button type="button" class="btn btn-ghost btn-block" data-copy>${U.icon('file')} คัดลอกลิงก์แอป</button>` : ''}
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
  EXT.chromeActions.push(() => window.AppInstall.show() && !P.mobile && (canPrompt() || !PWA)
    ? `<a class="btn btn-soft btn-sm" id="installBtn" href="#/install" title="ติดตั้งเป็นแอป">${U.icon('download')}<span class="btn-text">ติดตั้งแอป</span></a>` : '');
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
      banner(`<img src="${iconSrc}" alt=""><span><b>ติดตั้งแอปนิสิตช่วยงาน</b>เปิดเร็ว ใช้งานเต็มจอ เหมือนแอปทั่วไป</span>
        <button type="button" class="btn btn-sm" data-go>ติดตั้ง</button><button type="button" class="btn btn-ghost btn-sm btn-icon" data-x aria-label="ปิด">${U.icon('x')}</button>`, () => wizard(false));
    }, 2500);
  }

  /* ---- หน้าแนะนำวิธีติดตั้ง (#/install) ---- */
  const stepsHtml = (list) => `<ol class="inst-steps">${list.map((s, k) => `<li><div class="wz-art sm">${s.art}</div><div><b>${k + 1}. ${s.title}</b><p>${s.text}</p></div></li>`).join('')}</ol>`;
  function page() {
    const link = appLink(), mine = mineKey(), list = plan();
    U.app.innerHTML = `
      <section class="section" style="padding-top:28px"><div class="container" style="max-width:680px">
        <div class="card card-shadow inst-card">
          <div class="inst-head"><img src="${iconSrc}" alt=""><div><div class="eyebrow">${U.chev()} Install app</div><h2 class="mb-0">ติดตั้งแอปบนมือถือ</h2><span class="muted small">นิสิตช่วยงาน SSC · ศูนย์กีฬาสิรินธร มศว</span></div></div>
          ${standalone() ? `<div class="notice tone-good">${U.icon('check')}<span>คุณกำลังใช้งานผ่านแอปที่ติดตั้งแล้ว</span></div>` : `<button type="button" class="btn btn-block" id="instWizard">${U.icon('download')} เริ่มสอนติดตั้งทีละขั้น</button>`}
          ${standalone() ? '' : stepsHtml(list.slice(0, -1))}
          <div class="inst-link"><input class="input" readonly value="${U.esc(link)}" aria-label="ลิงก์แอป"><button type="button" class="btn btn-ghost" id="instCopy">${U.icon('file')} คัดลอกลิงก์</button></div>
          <p class="small muted mb-0">${U.icon('shield')} ติดตั้งฟรี ไม่ต้องผ่าน Play Store / App Store · ข้อมูลเดียวกับระบบบนเว็บ · อัปเดตอัตโนมัติ</p>
        </div>
        <details class="card mt-2"${P.android ? ' open' : ''}><summary><b>ติดตั้งแล้วแต่ไม่เห็นไอคอน?</b></summary><ol class="inst-help">
          <li>รอ 10–60 วินาที (Android สร้างแอปเบื้องหลัง) แล้วค้นหาคำว่า <b>“นิสิต”</b> ในหน้ารวมแอป (ปัดหน้าจอขึ้น)</li>
          <li><b>Xiaomi / Redmi / POCO:</b> ${XIAOMI}</li>
          <li>Android: เปิดลิงก์ใน Chrome แล้วแตะ ⋮ — ถ้าเห็น “เปิดแอป” แปลว่าติดตั้งแล้ว ถ้ายังเห็น “ติดตั้งแอป” ให้ติดตั้งใหม่</li>
          <li>iPhone: ไอคอนอยู่หน้าสุดท้ายของหน้าจอหลัก · ต้องติดตั้งผ่าน Safari เท่านั้น</li>
        </ol></details>
        <details class="card mt-2"><summary><b>วิธีติดตั้งบนเครื่องอื่น</b></summary>${Object.keys(GUIDES).filter(k => k !== mine).map(k => `<h3 class="mt-2">${GUIDES[k][0]}</h3>${stepsHtml(GUIDES[k][1])}`).join('')}</details>
      </div></section>`;
    const w = U.$('#instWizard'); if (w) w.onclick = () => wizard(false);
    U.$('#instCopy').onclick = () => copy(link);
  }
  EXT.routes.install = page;
})();
