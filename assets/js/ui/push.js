/* แจ้งเตือนแบบ push บนมือถือ (Web Push)
   - ใช้ได้ในแอปที่ติดตั้งจาก GitHub (window.APP_PWA) เท่านั้น — หน้า Apps Script ไม่มี service worker
   - Android: Chrome/แอปที่ติดตั้ง · iPhone/iPad: iOS 16.4+ และต้อง "เพิ่มไปยังหน้าจอหลัก" แล้วเปิดจากไอคอน
   - เปิด/ปิดได้ที่หน้าโปรไฟล์ · แอปที่ติดตั้งแล้วจะถามครั้งแรกหลังเข้าสู่ระบบ (ถามซ้ำได้ทุก 7 วันถ้ากด "ไว้ทีหลัง")
   - ฝั่ง server: gas/Push.js (เข้ารหัสและส่งเมื่อมีแจ้งเตือนใหม่ในระบบ) */
(function () {
  const U = window.UI, S = window.Store;
  const PWA = !!window.APP_PWA && CONFIG.BACKEND === 'gas';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const EP = 'ssc-push-ep', FOR = 'ssc-push-for', ASK = 'ssc-push-ask';
  const mem = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
  const capable = () => PWA && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const keyBytes = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
  const sameKey = (sub, key) => { try { const a = new Uint8Array(sub.options.applicationServerKey), b = keyBytes(key); return a.length === b.length && a.every((x, i) => x === b[i]); } catch (e) { return true; } };

  /* สถานะของเครื่องนี้: on | off | blocked | install (iPhone ยังไม่ได้เพิ่มลงหน้าจอหลัก) | app (ต้องเปิดในแอป) | none (เบราว์เซอร์ไม่รองรับ) */
  async function state() {
    if (!PWA) return 'app';
    if (ios && !standalone()) return 'install';
    if (!capable()) return 'none';
    if (Notification.permission === 'denied') return 'blocked';
    if (Notification.permission !== 'granted') return 'off';
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    const u = S.currentUser();
    return sub && u && mem.get(FOR) === u.id && mem.get(EP) === sub.endpoint ? 'on' : 'off';
  }

  async function enable() {
    const u = S.currentUser(); if (!u) throw new Error('กรุณาเข้าสู่ระบบก่อน');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'เครื่องนี้ปิดการแจ้งเตือนของแอปไว้ — เปิดได้ที่การตั้งค่าแอปในมือถือ' : 'ยังไม่ได้อนุญาตการแจ้งเตือน');
    const { key } = await S.rpc('pushKey');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, key)) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    await S.rpc('pushSubscribe', [sub.toJSON()]);
    mem.set(EP, sub.endpoint); mem.set(FOR, u.id);
  }
  async function disable() {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub) { await S.rpc('pushUnsubscribe', [sub.endpoint]).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
    mem.set(EP, null); mem.set(FOR, null);
  }

  /* ผลการส่งทดสอบ — ถ้าระบบยังไม่ได้รับสิทธิ์ แอดมินจะเห็นวิธีเปิดสิทธิ์ */
  function tested(r) {
    if (r.sent) return U.toast('ส่งแล้ว — รอสักครู่ แจ้งเตือนจะขึ้นบนเครื่อง');
    if (r.why === 'auth' && r.help) return authDialog(r.help);
    U.toast(r.why === 'auth' ? 'ระบบยังไม่ได้เปิดสิทธิ์ส่งแจ้งเตือน กรุณาแจ้งเจ้าหน้าที่' : r.total ? 'ส่งไม่สำเร็จ ลองใหม่อีกครั้งในอีกสักครู่' : 'เครื่องนี้ยังไม่ได้ลงทะเบียน — กดปิดแจ้งเตือน แล้วเปิดใหม่อีกครั้ง', true);
  }
  function authDialog(h) {
    const link = (u, cls, t) => /^https:\/\/([a-z]+\.)?google\.com\//.test(u || '') ? `<a class="btn ${cls}" href="${U.esc(u)}" target="_blank" rel="noopener">${t}</a>` : '';
    U.modal(`<div class="flex between mb-1"><h3 class="mb-0">เปิดสิทธิ์ส่งแจ้งเตือน</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
      <p class="small muted">Google ยังไม่ได้รับอนุญาตให้ระบบส่งแจ้งเตือนออกไปที่มือถือ ทำครั้งเดียว ใช้ได้กับทุกคนทุกเครื่อง</p>
      <div class="notice tone-info small mb-2">${U.icon('user')}<span>ต้องใช้<b>บัญชี Google ที่เป็นเจ้าของระบบ</b> บัญชีอื่นกดแทนไม่ได้</span></div>
      ${h.url ? `<ol class="small push-steps"><li>กด “เปิดหน้าอนุญาต” แล้วเลือกบัญชีเจ้าของระบบ</li><li>ติ๊กสิทธิ์ให้<b>ครบทุกข้อ</b> แล้วกดอนุญาต</li><li>กลับมากด “ส่งแจ้งเตือนทดสอบ” อีกครั้ง</li></ol>` : ''}
      <details class="small mb-2" ${h.url ? '' : 'open'}><summary>${h.url ? 'ถ้ายังไม่ได้ ให้ทำผ่านหน้า Apps Script (แนะนำใช้คอมพิวเตอร์)' : 'ทำผ่านหน้า Apps Script (แนะนำใช้คอมพิวเตอร์)'}</summary>
        <ol class="push-steps"><li>เปิดหน้า Apps Script แล้วเลือกไฟล์ <b>Push</b></li><li>ช่องเลือกฟังก์ชันด้านบน เลือก <b>authorizePush</b> แล้วกด <b>เรียกใช้</b></li><li>กด <b>ตรวจสอบสิทธิ์</b> เลือกบัญชี ติ๊กให้ครบทุกข้อ แล้วกดอนุญาต</li></ol>${link(h.editor, 'btn-ghost btn-sm', 'เปิดหน้า Apps Script')}</details>
      ${link(h.url, '', 'เปิดหน้าอนุญาต')}`);
  }

  /* การ์ดในหน้าโปรไฟล์ */
  const TEXT = {
    on: ['tone-good', 'เปิดอยู่', 'เครื่องนี้จะได้รับแจ้งเตือนทันทีแม้ไม่ได้เปิดแอป เช่น แลกเวรสำเร็จ งานเพิ่มเติม เวรของวันนี้'],
    off: ['', 'ปิดอยู่', 'เปิดเพื่อรับแจ้งเตือนบนมือถือทันทีแม้ไม่ได้เปิดแอป'],
    blocked: ['tone-bad', 'ถูกปิดในเครื่อง', 'มือถือปิดการแจ้งเตือนของแอปนี้ไว้ — ไปที่ การตั้งค่า → แอป → นิสิตช่วยงาน → การแจ้งเตือน แล้วเปิด จากนั้นกลับมากดเปิดอีกครั้ง'],
    install: ['', 'ต้องติดตั้งแอปก่อน', 'บน iPhone/iPad ต้องเพิ่มแอปลงหน้าจอหลักด้วย Safari แล้วเปิดจากไอคอน (iOS 16.4 ขึ้นไป) จึงจะรับแจ้งเตือนได้'],
    app: ['', 'ใช้ได้ในแอปเท่านั้น', 'แจ้งเตือนบนมือถือใช้ได้ในแอปที่ติดตั้งจาก ' + (CONFIG.APP_URL || 'GitHub')],
    none: ['', 'ไม่รองรับ', 'เบราว์เซอร์นี้ไม่รองรับแจ้งเตือนแบบ push — ลองใช้ Chrome บน Android หรือแอปที่ติดตั้งบน iPhone']
  };
  function card(el) {
    if (!el) return;
    const paint = async () => {
      const st = await state().catch(() => 'none'), [tone, label, hint] = TEXT[st];
      el.innerHTML = `<div class="flex between" style="gap:10px;flex-wrap:wrap"><h3 class="mb-0">${U.icon('bell')} แจ้งเตือนบนมือถือ</h3><span class="badge ${tone}">${label}</span></div>
        <p class="small muted mt-1">${U.esc(hint)}</p>
        <div class="flex mt-1" style="gap:8px;flex-wrap:wrap">
          ${st === 'off' ? `<button class="btn btn-sm" data-push="on">${U.icon('bell')} เปิดแจ้งเตือน</button>` : ''}
          ${st === 'on' ? `<button class="btn btn-soft btn-sm" data-push="test">ส่งแจ้งเตือนทดสอบ</button><button class="btn btn-ghost btn-sm" data-push="off">ปิดแจ้งเตือนในเครื่องนี้</button>` : ''}
          ${st === 'install' ? `<a class="btn btn-soft btn-sm" href="#/install">${U.icon('download')} วิธีติดตั้งแอป</a>` : ''}
        </div>`;
      el.querySelectorAll('[data-push]').forEach(b => b.onclick = async () => {
        b.disabled = true;
        try {
          const a = b.dataset.push;
          if (a === 'on') { await enable(); U.toast('เปิดแจ้งเตือนแล้ว'); }
          if (a === 'off') { await disable(); U.toast('ปิดแจ้งเตือนในเครื่องนี้แล้ว'); }
          if (a === 'test') tested(await S.rpc('pushTest'));
        } catch (e) { U.toast(e.message || String(e), true); }
        paint();
      });
    };
    paint();
  }
  window.PushUI = { tested, card, state, enable, disable };
  if (!PWA) return;

  /* ออกจากระบบ: บอก server ให้หยุดส่งไปเครื่องนี้ (ส่ง endpoint ไปพร้อมคำสั่ง logout) */
  const logout = S.logout;
  S.logout = () => { const ep = mem.get(EP); mem.set(FOR, null); return logout(ep || undefined); };

  /* แตะแจ้งเตือนขณะแอปเปิดอยู่ → ไปหน้าที่เกี่ยวข้อง */
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'open' && e.data.link) location.hash = e.data.link; });

  /* หลังเข้าสู่ระบบ: ถ้าเคยอนุญาตแล้วแต่เครื่องนี้ยังผูกกับผู้ใช้อื่น/ยังไม่ผูก → ผูกใหม่เงียบ ๆ · แอปที่ติดตั้งแล้ว + ยังไม่เคยตอบ → ถามหนึ่งครั้ง */
  let synced = '';
  EXT.bindChrome.push(() => {
    const u = S.currentUser();
    if (!u || u.mustChangePassword || !capable() || (ios && !standalone())) return;
    if (Notification.permission === 'granted') {
      if (synced === u.id || mem.get(FOR) === u.id) return;
      synced = u.id; enable().catch(e => console.warn('push', e));
      return;
    }
    if (Notification.permission !== 'default' || !standalone() || +mem.get(ASK) > Date.now() || synced === 'asked') return;
    synced = 'asked';
    setTimeout(() => {
      if (document.querySelector('.wz-back, .modal-back')) return;
      const back = U.modal(`<div style="text-align:center">
        <div class="pos-ico" style="margin:0 auto 10px;width:56px;height:56px">${U.icon('bell')}</div>
        <h3>เปิดแจ้งเตือนบนมือถือไหม?</h3>
        <p class="muted small">รู้ทันทีเมื่อแลกเวรสำเร็จ มีงานเพิ่มเติม หรือมีเวรวันนี้ — แม้ไม่ได้เปิดแอป</p>
        <div class="flex mt-2" style="gap:8px;justify-content:center"><button class="btn btn-ghost" data-later>ไว้ทีหลัง</button><button class="btn" data-yes>${U.icon('bell')} เปิดแจ้งเตือน</button></div></div>`);
      const close = () => back.remove();
      back.querySelector('[data-later]').onclick = () => { mem.set(ASK, String(Date.now() + 7 * 864e5)); close(); };
      back.querySelector('[data-yes]').onclick = async () => { close(); try { await enable(); U.toast('เปิดแจ้งเตือนแล้ว'); } catch (e) { mem.set(ASK, String(Date.now() + 7 * 864e5)); U.toast(e.message, true); } };
    }, 1500);
  });
})();
