/* ติดตั้งเป็นแอปบนมือถือ (PWA) — ทำงานเฉพาะเวอร์ชันแอป (window.APP_PWA ตั้งโดย scripts/build-app.mjs)
   - ลงทะเบียน service worker (sw.js) ให้เปิดแอปเร็วขึ้น + แจ้งเมื่อมีเวอร์ชันใหม่
   - Android / Chrome / Edge: ปุ่ม "ติดตั้งแอป" บนแถบด้านบน
   - iPhone / iPad (Safari): แถบแนะนำวิธี "เพิ่มไปยังหน้าจอหลัก" */
(function () {
  if (!window.APP_PWA) return;
  const U = window.UI;
  const HIDE_KEY = 'ssc-ios-hint';
  const mem = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let prompt = null;

  /* ---- service worker ---- */
  if ('serviceWorker' in navigator) {
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js').then(reg => {
      const offer = (w) => {
        const bar = document.createElement('div');
        bar.className = 'app-banner';
        bar.innerHTML = `<span>${U.icon('download')} มีเวอร์ชันใหม่ของแอป</span><button type="button" class="btn btn-sm">อัปเดตเลย</button>`;
        bar.querySelector('button').onclick = () => { bar.remove(); w.postMessage('skipWaiting'); };
        document.body.appendChild(bar);
      };
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);   // เปิดทิ้งไว้นาน ๆ ก็ได้เวอร์ชันใหม่
    }).catch(e => console.warn('sw', e));
  }

  /* ---- Android / Chrome: ปุ่มติดตั้ง ---- */
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; U.renderChrome('/' + (location.hash.split('/')[1] || '')); });
  addEventListener('appinstalled', () => { prompt = null; U.toast('ติดตั้งแอปเรียบร้อย — เปิดได้จากหน้าจอหลัก'); U.renderChrome('/' + (location.hash.split('/')[1] || '')); });
  EXT.chromeActions.push(() => prompt && !standalone()
    ? `<button class="btn btn-soft btn-sm" id="installBtn" title="ติดตั้งเป็นแอปบนเครื่องนี้">${U.icon('download')}<span class="btn-text">ติดตั้งแอป</span></button>` : '');
  EXT.bindChrome.push(() => {
    const b = U.$('#installBtn');
    if (b) b.onclick = async () => { const p = prompt; prompt = null; p.prompt(); await p.userChoice.catch(() => {}); U.renderChrome('/' + (location.hash.split('/')[1] || '')); };
  });

  /* ---- iPhone / iPad: แนะนำวิธีติดตั้ง (ซ่อนได้ 14 วัน) ---- */
  if (isIOS && !standalone() && !(+mem.get(HIDE_KEY) > Date.now())) {
    const share = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
    const bar = document.createElement('div');
    bar.className = 'app-banner ios';
    bar.innerHTML = `<img src="assets/images/apple-touch-icon.png" alt=""><span><b>ติดตั้งแอปบน iPhone</b>แตะ ${share} (แชร์) ใน Safari แล้วเลือก “เพิ่มไปยังหน้าจอหลัก”</span><button type="button" class="btn btn-ghost btn-sm btn-icon" aria-label="ปิด">${U.icon('x')}</button>`;
    bar.querySelector('button').onclick = () => { bar.remove(); mem.set(HIDE_KEY, String(Date.now() + 14 * 864e5)); };
    setTimeout(() => document.body.appendChild(bar), 2500);
  }
})();
