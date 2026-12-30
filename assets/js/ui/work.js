/* งานนิสิตช่วยงาน: ตารางเวร, งานเพิ่มเติม, ลงเวลาด้วยการสแกนหน้า + GPS, ใบลงเวลา Excel, แจ้งเตือน/อีเมล, สิ้นสุดการทำงาน + ใบประกาศ */
(function () {
  const U = window.UI;
  const S = window.Store;
  const T = S.util;
  const posTh = (id) => id === 'job' ? 'งานเพิ่มเติม' : (POSITIONS.find(p => p.id === id)?.th || id);
  const LOC_SHORT = (id) => LOCATIONS.find(l => l.id === id)?.short || id;
  /* ป้ายกะเล็ก ๆ บนชิปในปฏิทิน (เช้า/บ่าย) */
  const SH_TAG = (s) => { const d = S.shiftDef(s); return `<i class="sh-tag sh-${d.id}" title="${d.name} ${d.start}–${d.end} น.">${d.name.replace('กะ', '')}</i>`; };
  const byShift = (a, b) => S.shiftOrder(a) - S.shiftOrder(b);
  const fullName = (userId) => S.appOfUser(userId)?.profile.fullName || S.chatName(userId);
  const dur = (min) => `${Math.floor(min / 60)}:${T.pad(Math.round(min % 60))}`;
  const recMinutes = (r) => r?.in && r?.out ? Math.max(0, (r.out.ts - r.in.ts) / 6e4) : 0;
  const thShort = (d) => T.thDate(d, { weekday: 'short', day: 'numeric', month: 'short' });
  const thLong = (d) => T.thDate(d, { day: 'numeric', month: 'long', year: 'numeric' });
  const MONTH_NAV = (ym, base) => `<div class="month-nav">
      <a class="btn btn-ghost btn-icon btn-sm" href="${base}/${T.addMonth(ym, -1)}" aria-label="เดือนก่อน">${U.icon('back')}</a>
      <b>${T.thMonth(ym)}</b>
      <a class="btn btn-ghost btn-icon btn-sm" href="${base}/${T.addMonth(ym, 1)}" aria-label="เดือนถัดไป">${U.icon('arrow')}</a></div>`;
  const loadScript = (src) => new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('โหลดไลบรารีไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต')); document.head.appendChild(s);
  });
  const lateBadge = (r) => { const m = S.lateMinutes(r); return m ? `<span class="badge tone-warn">สาย ${m} นาที</span>` : (r?.in && r.kind === 'shift' ? '<span class="badge tone-good">ตรงเวลา</span>' : ''); };

  /* =========================================================
     สแกนใบหน้า + GPS — ขอสิทธิ์กล้อง/ตำแหน่งเฉพาะตอนกดลงเวลา และปิดทันทีหลังเสร็จ
     ========================================================= */
  // ⚠ เปลี่ยนเวอร์ชันต้องแก้ชื่อแคช ssc-face-… ใน scripts/build-app.mjs (service worker) ให้ตรงกัน
  const FACE_LIB = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/dist/face-api.js';
  const FACE_MODEL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.13/model';
  let faceReady = null;
  // ใช้ WebGL ถ้ามี (เร็ว) — เครื่องที่ไม่รองรับ WebGL ใช้ CPU แทน (ช้ากว่าแต่ทำงานได้)
  const pickBackend = async () => { const tf = faceapi.tf; try { if (!(await tf.setBackend('webgl'))) throw 0; } catch (e) { await tf.setBackend('cpu'); } await tf.ready(); };
  const loadFace = () => faceReady ||= loadScript(FACE_LIB).then(pickBackend).then(() => Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODEL),
    faceapi.nets.faceLandmark68TinyNet.loadFromUri(FACE_MODEL),
    faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODEL)
  ])).catch(e => { faceReady = null; throw e; });

  /* maxAge: ยอมใช้ตำแหน่งที่เครื่องเพิ่งหาได้ไม่เกินกี่มิลลิวินาที (ตอนสแกนใช้ 30 วินาที → ไม่ต้องรอหาใหม่ทุกครั้ง) */
  function getPosition(maxAge = 0) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('อุปกรณ์นี้ไม่รองรับ GPS'));
      navigator.geolocation.getCurrentPosition(
        p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy * 100) / 100, ts: p.timestamp }),
        e => reject(new Error(e.code === 1 ? 'ไม่ได้รับอนุญาตให้เข้าถึงตำแหน่ง — เปิดสิทธิ์ Location ให้เว็บไซต์นี้แล้วลองใหม่' : 'หาตำแหน่งไม่สำเร็จ ลองออกไปที่โล่งแล้วลองใหม่')),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: maxAge });
    });
  }

  /* หน้าเว็บที่เปิดผ่าน Apps Script อยู่ใน iframe ที่ Google ไม่ให้สิทธิ์กล้องสด (getUserMedia)
     → ใช้แอปกล้องของเครื่องถ่ายเซลฟีแทน แล้วเทียบใบหน้าจากภาพนั้น */
  const liveCamera = () => !(window.google && google.script) && !!navigator.mediaDevices &&
    !(document.featurePolicy && !document.featurePolicy.allowsFeature('camera'));
  const SELFIE_MAX_AGE = 3 * 6e4;   // ภาพต้องเพิ่งถ่าย (กันเลือกภาพเก่าจากคลัง)
  const photoToCanvas = (file) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const r = Math.min(1, 640 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านภาพไม่สำเร็จ ลองถ่ายใหม่')); };
    img.src = url;
  });

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  /* ภาพจากกล้องสด → canvas (ไม่กลับซ้าย–ขวา ให้ตรงกับภาพเซลฟีและใบหน้าที่ลงทะเบียน) */
  function grabFrame(vid) {
    const vw = vid.videoWidth || 640, vh = vid.videoHeight || 480, c = document.createElement('canvas');
    c.width = Math.min(640, vw); c.height = Math.round(vh * c.width / vw);
    c.getContext('2d').drawImage(vid, 0, 0, c.width, c.height);
    return c;
  }
  const toPhoto = (canvas) => {
    if (canvas.width <= 320) return canvas.toDataURL('image/jpeg', 0.6);
    const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(canvas.height * 320 / canvas.width);
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.6);
  };
  const DET_OPT = () => new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 });
  /* กดปุ่มแล้วตรวจ: อ่านหลายเฟรมติดกัน (กันภาพเบลอ/กะพริบตา) คืนเฉพาะเฟรมที่พบใบหน้า */
  async function detectBurst(vid, n = 3, gap = 200) {
    const out = [];
    for (let i = 0; i < n; i++) {
      if (!vid.srcObject) break;
      const frame = grabFrame(vid);
      const det = await faceapi.detectSingleFace(frame, DET_OPT()).withFaceLandmarks(true).withFaceDescriptor();
      if (det) out.push({ desc: Array.from(det.descriptor), score: det.detection.score, frame });
      if (i < n - 1) await sleep(gap);
    }
    return out;
  }
  const detectOne = async (canvas) => { const det = await faceapi.detectSingleFace(canvas, DET_OPT()).withFaceLandmarks(true).withFaceDescriptor(); return det ? { desc: Array.from(det.descriptor), score: det.detection.score, frame: canvas } : null; };
  /* ใบหน้าอ้างอิง = ค่าเฉลี่ยของหลายเฟรม (เสถียรกว่าเฟรมเดียว → สแกนครั้งต่อไปผ่านง่ายขึ้น) */
  const meanDesc = (list) => list[0].desc.map((_, i) => list.reduce((s, x) => s + x.desc[i], 0) / list.length);
  /* กล้องสดในกรอบ .cam — แอปที่ติดตั้งบนมือถือบางเครื่องได้สัญญาณกล้องแล้วแต่ภาพดำโดยไม่มี error (เช่น WebKit bug 252465)
     → ถือว่าเปิดสำเร็จเมื่อเห็นภาพจริงเท่านั้น · ภาพดำ = ต่อภาพใหม่ แล้วเปิดกล้องใหม่ · ยังไม่ได้ = 'black' (หน้าจอสลับไปใช้แอปกล้องของเครื่อง)
     พับแอป/สลับแอป = ปิดกล้องทันที กลับมาแล้วเปิดให้ใหม่
     start() → 'ok' | 'denied' | 'black' | 'closed' */
  const CAM_TRIES = [{ width: { ideal: 640 }, height: { ideal: 480 } }, {}];
  function liveCam(box, { onBusy, onReady, onFail }) {
    let stream = null, off = false, ready = false, job = null;
    const video = () => box.querySelector('video');
    const cut = () => { ready = false; stream?.getTracks().forEach(t => t.stop()); stream = null; const v = video(); if (v) v.srcObject = null; };
    /* เห็นภาพจริง = มีขนาดภาพ เวลาเดิน และไม่ดำสนิททั้งภาพ */
    const px = document.createElement('canvas'); px.width = 16; px.height = 12;
    const ctx = px.getContext('2d', { willReadFrequently: true });
    const lit = (v) => { ctx.drawImage(v, 0, 0, 16, 12); const d = ctx.getImageData(0, 0, 16, 12).data; for (let i = 0; i < d.length; i++) if (i % 4 !== 3 && d[i] > 12) return true; return false; };
    async function seen(v, ms) {
      const t0 = Date.now(); let first = null;
      for (let n = 0; Date.now() - t0 < ms || n < ms / 250; n++) {   // นับรอบด้วย: เครื่องช้าที่ค้างตอนโหลดโมเดลจะไม่ถูกตัดก่อนเวลา
        if (off || !stream) return false;
        if (v.paused) v.play().catch(() => {});
        if (v.videoWidth && v.readyState >= 2) {
          if (first == null) first = v.currentTime;
          else if (v.currentTime !== first && lit(v)) return true;
        }
        await sleep(100);
      }
      return false;
    }
    /* สร้าง <video> ใหม่ทุกครั้ง และแสดงกรอบก่อนสั่งเล่น (iOS ไม่วาดภาพให้วิดีโอที่เริ่มเล่นตอนยังซ่อนอยู่) */
    function attach(ms) {
      const v = document.createElement('video');
      v.id = 'vid'; v.muted = v.playsInline = v.autoplay = true;
      ['muted', 'playsinline', 'autoplay'].forEach(a => v.setAttribute(a, ''));
      const old = video(); if (old) { old.srcObject = null; old.replaceWith(v); } else box.prepend(v);
      box.classList.add('on');
      v.srcObject = stream; v.play().catch(() => {});
      return seen(v, ms);
    }
    /* ขอกล้อง โดยไม่รอค้างตลอดไป (บางเครื่องไม่ตอบกลับเลย) — กล้องที่มาช้าเกินจะถูกปิดทิ้ง */
    const ask = (extra) => new Promise((res, rej) => {
      let late = false;
      const t = setTimeout(() => { late = true; rej(new Error('timeout')); }, 25000);
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', ...extra }, audio: false }).then(
        s => { clearTimeout(t); if (late || off) { s.getTracks().forEach(x => x.stop()); rej(new Error('late')); } else res(s); },
        e => { clearTimeout(t); rej(e); });
    });
    const visible = () => document.hidden ? new Promise(r => { const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); r(); } }; document.addEventListener('visibilitychange', f); }) : Promise.resolve();
    async function open() {
      for (let i = 0; i < CAM_TRIES.length; i++) {
        await visible();
        if (off) return 'closed';
        onBusy(i > 0);
        try { stream = await ask(CAM_TRIES[i]); } catch (e) {
          if (off) return 'closed';
          if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) return 'denied';
          if (e && e.message === 'timeout') return 'black';
          await sleep(500); continue;
        }
        if (document.hidden) { cut(); i--; continue; }
        if (await attach(4000) || (i === 0 && !off && stream && await attach(2000))) { ready = true; return 'ok'; }
        const hid = !stream && !off;   // ถูกปิดเพราะพับแอประหว่างเปิด → ไม่นับเป็นครั้งที่พลาด
        cut();
        if (hid) i--;
        await sleep(500);              // ให้ระบบคืนกล้องก่อนขอใหม่
      }
      return off ? 'closed' : 'black';
    }
    const start = () => job ||= open().finally(() => { job = null; });
    const alive = () => { const t = stream?.getVideoTracks()[0], v = video(); return !!(ready && t && t.readyState === 'live' && !t.muted && v && v.videoWidth && !v.paused); };
    /* ก่อนตรวจใบหน้า/หลังกลับเข้าแอป: ถ้าภาพหยุดไปแล้วให้เปิดใหม่ */
    async function ensure() {
      if (off) return false;
      if (alive() && await seen(video(), 1500)) return true;
      if (off) return false;
      if (!job) cut();
      const r = await start();
      if (off) return false;
      if (r === 'ok') { onReady(); return true; }
      onFail(r); return false;
    }
    let was = false;
    const onVis = () => { if (document.hidden) { was = ready; cut(); } else if (was) { was = false; ensure(); } };
    const onHide = () => { was = ready; cut(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return {
      start, ensure, video,
      stop() { off = true; cut(); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide); }
    };
  }
  const CAM_DENIED = 'เปิดกล้องไม่ได้ — อนุญาตการใช้กล้องให้เว็บไซต์นี้ (ตั้งค่าเบราว์เซอร์ → สิทธิ์ของเว็บไซต์ → กล้อง) แล้วลองใหม่';
  const CAM_BLACK = 'กล้องในแอปไม่แสดงภาพ — แตะปุ่มด้านล่างเพื่อถ่ายด้วยกล้องของเครื่องแทน';
  const FACE_TIPS = 'หน้าตรง อยู่ในกรอบ แสงสว่างพอ ไม่สวมหมวก หน้ากาก หรือแว่นกันแดด';

  /* =========================================================
     ลงทะเบียนใบหน้าครั้งแรก (จากหน้าโปรไฟล์ / ป๊อปอัพหลังเข้าระบบ)
     เปิดกล้องเฉพาะตอนกดปุ่ม ไม่ใช้ GPS — ภาพนี้ใช้เทียบในการสแกนเข้า–ออกงานครั้งต่อไป
     ========================================================= */
  function enrollFlow(onDone) {
    const me = S.currentUser();
    if (!me || !S.isStaff(me)) return;
    if (S.faceRef(me.id)) { U.toast('ลงทะเบียนใบหน้าแล้ว'); return; }
    let lens = null, closed = false;
    const stop = () => { lens?.stop(); lens = null; };
    const m = U.modal(`
      <div class="scan">
        <div class="flex between"><h3 class="mb-0">ลงทะเบียนใบหน้า</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <p class="muted small mb-2">ทำครั้งเดียว ระบบจะใช้ใบหน้านี้เทียบทุกครั้งที่สแกนเข้า–ออกงาน</p>
        <div class="cam" id="cam"><video id="vid" playsinline muted></video><div class="cam-guide"></div><div class="cam-msg" id="camMsg"></div></div>
        <div id="scanInfo" class="notice tone-neutral small">${U.icon('user')}<span><b>วิธีถ่าย:</b> ${FACE_TIPS} · ใช้กล้องเฉพาะตอนนี้ ไม่ใช้ตำแหน่ง GPS</span></div>
        <div class="flex mt-2" id="scanActions"><button class="btn btn-block" id="camOn">${U.icon('eye')} เปิดกล้อง</button></div>
      </div>`);
    const $ = (s) => U.$(s, m);
    const info = (html, tone = 'neutral') => { const el = $('#scanInfo'); el.className = `notice tone-${tone} small`; el.innerHTML = html; };
    const camMsg = (t) => { $('#camMsg').textContent = t; };
    const acts = (html) => { $('#scanActions').innerHTML = html; };
    const close = () => { closed = true; stop(); m.remove(); window.removeEventListener('hashchange', close); };
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) { e.stopPropagation(); close(); } }, true);
    window.addEventListener('hashchange', close);
    loadFace().catch(() => {});

    const confirmShot = (desc, frame, again) => {
      stop();
      const photo = toPhoto(frame), cam = $('#cam');
      cam.classList.add('on'); cam.innerHTML = `<img src="${photo}" alt="ภาพใบหน้าที่จะลงทะเบียน">`;
      info(`${U.icon('checkc')}<span>พบใบหน้าแล้ว ตรวจว่าภาพชัด เห็นใบหน้าเต็ม แล้วกด <b>ใช้ภาพนี้</b></span>`, 'good');
      acts(`<button class="btn btn-ghost" id="redo">สแกนใหม่</button><button class="btn" id="useIt">${U.icon('check')} ใช้ภาพนี้</button>`);
      $('#redo').onclick = () => { close(); enrollFlow(onDone); };
      $('#useIt').onclick = () => {
        try {
          S.enrollFace({ descriptor: desc, photo });
          info(`${U.icon('checkc')}<span><b>ลงทะเบียนใบหน้าสำเร็จ</b> · แอดมินจะตรวจยืนยันภาพนี้ · ปิดกล้องแล้ว</span>`, 'good');
          acts(`<button class="btn btn-block" data-close>เสร็จสิ้น</button>`);
          onDone && onDone();
        } catch (e) { info(`${U.icon('alert')}<span>${e.message}</span>`, 'warn'); }
      };
    };

    $('#camOn').onclick = async () => {
      acts('');
      if (!window.isSecureContext) { info(`${U.icon('alert')}<span>กล้องใช้ได้เฉพาะเว็บที่เปิดผ่าน <b>https://</b> เท่านั้น</span>`, 'warn'); return; }
      if (!liveCamera()) return selfie();
      const READY = 'จัดใบหน้าให้อยู่ในกรอบ แล้วกดปุ่มด้านล่าง';
      const failed = (r) => {
        stop(); $('#cam').classList.remove('on');
        if (r !== 'denied') return selfie(`${U.icon('alert')}<span>${CAM_BLACK}</span>`);
        info(`${U.icon('alert')}<span>${CAM_DENIED}</span>`, 'warn'); acts(`<button class="btn btn-block" id="camOn2">ลองอีกครั้ง</button>`); $('#camOn2').onclick = () => { close(); enrollFlow(onDone); };
      };
      lens = liveCam($('#cam'), { onBusy: (again) => camMsg(again ? 'กำลังเปิดกล้องใหม่…' : 'กำลังเปิดกล้อง…'), onReady: () => camMsg(READY), onFail: failed });
      const opened = await lens.start();
      if (closed) return stop();
      if (opened !== 'ok') return failed(opened);
      camMsg('กำลังโหลดระบบจดจำใบหน้า…');
      try { await loadFace(); } catch (e) { stop(); info(`${U.icon('alert')}<span>โหลดระบบจดจำใบหน้าไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่</span>`, 'warn'); return; }
      if (closed) return stop();
      if (!lens) return;
      camMsg(READY);
      acts(`<button class="btn btn-block" id="shoot">${U.icon('user')} สแกนใบหน้า</button>`);
      $('#shoot').onclick = async () => {
        const b = $('#shoot'); b.disabled = true;
        if (!(await lens.ensure()) || closed) return;
        camMsg('ถือค้างไว้ กำลังตรวจ…');
        let got = [];
        try { got = await detectBurst(lens.video(), 4, 220); } catch (e) { /* ตรวจซ้ำได้ */ }
        if (closed || !lens) return;
        // ต้องพบใบหน้าอย่างน้อย 3 เฟรม และแต่ละเฟรมคล้ายกัน (ไม่ขยับมาก/ไม่ใช่คนละคน)
        const ok = got.length >= 3 && got.every(x => faceapi.euclideanDistance(x.desc, got[0].desc) < 0.4);
        if (!ok) { b.disabled = false; camMsg(''); info(`${U.icon('alert')}<span>${got.length ? 'ภาพไม่นิ่งพอ — ถือโทรศัพท์นิ่ง ๆ มองกล้องแล้วกดใหม่' : 'ไม่พบใบหน้า — ' + FACE_TIPS}</span>`, 'warn'); return; }
        const best = got.slice().sort((a, c) => c.score - a.score)[0];
        confirmShot(meanDesc(got), best.frame);
      };
    };

    /* เปิดผ่านลิงก์ Apps Script: ใช้แอปกล้องของเครื่องถ่ายเซลฟี */
    function selfie(msg) {
      info(msg || `${U.icon('image')}<span>แตะปุ่มด้านล่างเพื่อเปิดกล้อง ถ่ายหน้าตรง · ${FACE_TIPS}</span>`, msg ? 'warn' : 'neutral');
      acts(`<label class="btn btn-block">${U.icon('image')} ${msg && !msg.includes(CAM_BLACK) ? 'ถ่ายใหม่' : 'ถ่ายรูปใบหน้า'}<input type="file" id="selfieFile" accept="image/*" capture="user" hidden></label>${liveCamera() ? '<button class="btn btn-ghost" id="liveAgain">ลองเปิดกล้องในแอปอีกครั้ง</button>' : ''}`);
      if ($('#liveAgain')) $('#liveAgain').onclick = () => { close(); enrollFlow(onDone); };
      $('#selfieFile').onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        const again = (t) => selfie(`${U.icon('alert')}<span>${t}</span>`);
        if (Date.now() - f.lastModified > SELFIE_MAX_AGE) return again('ภาพนี้ไม่ได้เพิ่งถ่าย — กรุณาถ่ายรูปใหม่ตอนนี้');
        acts(''); info(`${U.icon('user')}<span>กำลังตรวจใบหน้า…</span>`);
        try {
          const shot = await photoToCanvas(f); await loadFace();
          const r = await detectOne(shot);
          if (closed) return;
          if (!r) return again('ไม่พบใบหน้าในภาพ — ' + FACE_TIPS);
          confirmShot(r.desc, shot);
        } catch (err) { if (!closed) again(err.message || 'ตรวจใบหน้าไม่สำเร็จ'); }
      };
    }
  }

  /* ป๊อปอัพหลังเข้าระบบ: นิสิตช่วยงานที่ยังไม่ลงทะเบียนใบหน้า → ชวนไปลงทะเบียนก่อน (ครั้งละ 1 ครั้งต่อการเปิดแอป) */
  let facePrompted = false;
  function facePrompt(seg) {
    const me = S.currentUser();
    if (facePrompted || !me || !S.isStaff(me) || S.faceRef(me.id) || me.mustChangePassword) return;
    if (['login', 'password', 'register', 'profile'].includes(seg && seg[0]) || document.querySelector('.modal-back, dialog[open]')) return;
    facePrompted = true;
    const m = U.modal(`<div class="face-prompt">
        <span class="big-ico tone-info">${U.icon('user')}</span>
        <h3>ลงทะเบียนใบหน้าก่อนเริ่มงาน</h3>
        <p class="muted">คุณยังไม่ได้ลงทะเบียนใบหน้า ระบบต้องใช้ใบหน้านี้เทียบทุกครั้งที่ <b>สแกนเข้า–ออกงาน</b> ใช้เวลาไม่ถึง 1 นาที</p>
        <div class="notice tone-neutral small">${U.icon('shield')}<span>ระบบจะขอใช้กล้องเฉพาะตอนที่คุณกดสแกนเท่านั้น และปิดกล้องทันทีเมื่อเสร็จ</span></div>
        <div class="flex mt-2"><button class="btn btn-ghost" data-close>ไว้ทีหลัง</button><button class="btn" id="fpGo">${U.icon('eye')} ลงทะเบียนใบหน้าเลย</button></div>
      </div>`);
    const gone = () => { m.remove(); window.removeEventListener('ssc-fresh', fresh); };
    const fresh = () => { if (S.faceRef(me.id)) gone(); };   // ข้อมูลล่าสุดมาถึงแล้วพบว่าลงทะเบียนไว้ (จากอีกเครื่อง)
    window.addEventListener('ssc-fresh', fresh);
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) { e.stopPropagation(); gone(); } }, true);
    U.$('#fpGo', m).onclick = () => { gone(); location.hash = '#/profile'; setTimeout(() => enrollFlow(() => { if (location.hash.startsWith('#/profile')) EXT.routes.profile(); }), 60); };
  }
  window.FaceScan = { enroll: enrollFlow, prompt: facePrompt };

  /* =========================================================
     สแกนเข้า–ออกงาน: กดเริ่ม → GPS + เปิดกล้อง → กดปุ่ม "สแกนใบหน้า" → ระบบตรวจ → บันทึก
     ========================================================= */
  function scanFlow(task, mode, done) {
    const me = S.currentUser();
    const ref = S.faceRef(me.id);
    const w = S.work;
    let lens = null, closed = false, watchId = null;
    const samples = [];   // พิกัดที่อ่านซ้ำระหว่างสแกน → server ใช้ตรวจ GPS ปลอม (พิกัดนิ่งสนิท/กระโดด)
    const stop = () => { lens?.stop(); lens = null; if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; } };
    const m = U.modal(`
      <div class="scan">
        <div class="flex between"><h3 class="mb-0">${mode === 'in' ? 'สแกนหน้าเข้างาน' : 'สแกนหน้าออกงาน'}</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <p class="muted small mb-2">${U.esc(task.title)} · ${task.start}–${task.end} น.${mode === 'out' ? ` · สแกนออกได้ถึง ${T.timeOf(S.outDeadline(task.record))} น.` : ''}</p>
        <ol class="scan-steps"><li id="stGps">${U.icon('globe')}<span>ตรวจตำแหน่ง GPS</span></li><li id="stFace">${U.icon('user')}<span>ยืนยันใบหน้า</span></li><li id="stSave">${U.icon('check')}<span>บันทึกเวลา</span></li></ol>
        <div class="cam" id="cam"><video id="vid" playsinline muted></video><div class="cam-guide"></div><div class="cam-msg" id="camMsg"></div></div>
        <div id="scanInfo" class="notice tone-neutral small">${U.icon('shield')}<span>ระบบจะขอใช้ <b>กล้อง</b> และ <b>ตำแหน่ง GPS</b> เฉพาะตอนลงเวลานี้เท่านั้น และปิดกล้องทันทีเมื่อสแกนเสร็จ ภาพใบหน้าใช้เพื่อยืนยันตัวตนการเข้างานเท่านั้น</span></div>
        <div class="flex mt-2" id="scanActions"><button class="btn btn-block" id="startScan">${U.icon('eye')} เริ่มสแกน</button></div>
      </div>`);
    const modalEl = m;
    const info = (html, tone = 'neutral') => { const el = U.$('#scanInfo', modalEl); el.className = `notice tone-${tone} small`; el.innerHTML = html; };
    const step = (id, state) => { const el = U.$('#' + id, modalEl); el.className = state; };
    const camMsg = (t) => { const el = U.$('#camMsg', modalEl); if (el) el.textContent = t; };
    const acts = (html) => { U.$('#scanActions', modalEl).innerHTML = html; };
    const close = () => { closed = true; stop(); modalEl.remove(); window.removeEventListener('hashchange', close); };
    modalEl.addEventListener('click', e => { if (e.target === modalEl || e.target.closest('[data-close]')) { e.stopPropagation(); close(); } }, true);
    window.addEventListener('hashchange', close);

    // ยังไม่ลงทะเบียนใบหน้า → ให้ลงทะเบียนก่อน (หรือส่งภาพให้แอดมินตรวจ ถ้าลงทะเบียนไม่ได้ตอนนี้)
    if (!ref) {
      U.$('#cam', modalEl).hidden = true;
      info(`${U.icon('user')}<span><b>ยังไม่ได้ลงทะเบียนใบหน้า</b><br>ลงทะเบียนใบหน้าก่อน (ทำครั้งเดียว) แล้วระบบจะพากลับมาสแกน${mode === 'in' ? 'เข้า' : 'ออก'}งานต่อ</span>`, 'warn');
      acts(`<button class="btn btn-ghost" id="noRef">ส่งภาพให้แอดมินตรวจแทน</button><button class="btn" id="goEnroll">${U.icon('eye')} ลงทะเบียนใบหน้า</button>`);
      U.$('#goEnroll', modalEl).onclick = () => { close(); enrollFlow(() => setTimeout(() => { U.$$('.modal-back').forEach(x => x.remove()); scanFlow(task, mode, done); }, 900)); };
      U.$('#noRef', modalEl).onclick = () => { U.$('#cam', modalEl).hidden = false; acts(`<button class="btn btn-block" id="startScan">${U.icon('eye')} เริ่มสแกน</button>`); U.$('#startScan', modalEl).onclick = start; };
    } else U.$('#startScan', modalEl).onclick = () => start();
    loadFace().catch(() => {}); // โหลดโมเดลล่วงหน้าระหว่างรอ GPS

    let gps = null, inside = true, dist = 0;
    async function start() {
      acts('');
      if (!window.isSecureContext) { info(`${U.icon('alert')}<span>กล้องและ GPS ใช้ได้เฉพาะเว็บที่เปิดผ่าน <b>https://</b> หรือ <b>localhost</b> เท่านั้น</span>`, 'warn'); return; }
      /* ขอกล้องและ GPS พร้อมกันทันทีที่กด (ทั้งสองอย่างเปิดเฉพาะหลังกดปุ่มนี้) */
      const live = liveCamera();
      loadFace().catch(() => {});
      let hint = 'กำลังตรวจตำแหน่ง…', camOk = false, camErr = '';
      const say = (t) => { hint = t; if (camOk) camMsg(t); };   // ข้อความในกรอบกล้อง (ระหว่างเปิดกล้องแสดงสถานะกล้องก่อน)
      const camFailed = (r) => {
        lens?.stop(); lens = null; U.$('#cam', modalEl).classList.remove('on');
        if (!gps) { camErr = r; return; }          // ยังไม่ได้ตำแหน่ง → รอ GPS ก่อนแล้วค่อยแจ้ง
        if (r !== 'denied') return selfie(`${U.icon('alert')}<span>${CAM_BLACK}</span>`);
        step('stFace', 'bad'); info(`${U.icon('alert')}<span>${CAM_DENIED}</span>`, 'warn'); retryBtn();
      };
      if (live) lens = liveCam(U.$('#cam', modalEl), {
        onBusy: (again) => { camOk = false; camMsg(again ? 'กำลังเปิดกล้องใหม่…' : 'กำลังเปิดกล้อง…'); },
        onReady: () => { camOk = true; camMsg(hint); }, onFail: camFailed });
      const camP = live ? lens.start().then(r => { if (r === 'ok') { camOk = true; camMsg(hint); } return r; }) : null;
      // 1) GPS
      step('stGps', 'cur'); info(`${U.icon('globe')}<span>กำลังหาตำแหน่ง…</span>`);
      try { gps = await getPosition(30000); } catch (e) { stop(); U.$('#cam', modalEl).classList.remove('on'); if (closed) return; step('stGps', 'bad'); info(`${U.icon('alert')}<span>${e.message}</span>`, 'warn'); retryBtn(); return; }
      if (closed) return stop();
      dist = S.distanceM(gps.lat, gps.lng, w.geo.lat, w.geo.lng);
      inside = dist <= w.geo.radius + Math.min(50, gps.acc || 0);
      samples.push({ lat: gps.lat, lng: gps.lng, acc: gps.acc, t: gps.ts || Date.now() });
      // อ่านตำแหน่งต่อเนื่องระหว่างยืนยันใบหน้า (หยุดทันทีเมื่อสแกนเสร็จ/ปิดหน้าต่าง)
      try { watchId = navigator.geolocation.watchPosition(p => { if (samples.length < 12) samples.push({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy * 100) / 100, t: p.timestamp }); }, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }); } catch (e) { /* ไม่รองรับก็ข้าม */ }
      // ออกงานนอกพื้นที่ได้ (GPS คลาดตอนกลางคืน/ในอาคาร) แต่บันทึกว่านอกพื้นที่ ให้แอดมินตรวจ
      if (!inside && !w.allowOutside && mode === 'in') { stop(); U.$('#cam', modalEl).classList.remove('on'); step('stGps', 'bad'); info(`${U.icon('alert')}<span>คุณอยู่นอกพื้นที่ศูนย์กีฬา (ห่าง ${dist.toLocaleString()} ม. เกินรัศมี ${w.geo.radius} ม.) ไม่สามารถลงเวลาเข้างานได้ · ถ้าอยู่ในศูนย์กีฬาจริง ลองออกไปที่โล่งให้ GPS แม่นขึ้นแล้วลองใหม่</span>`, 'warn'); retryBtn(); return; }
      step('stGps', inside ? 'on' : 'warn');
      // 2) กล้อง + ใบหน้า
      step('stFace', 'cur');
      const where = inside ? `อยู่ในพื้นที่ (ห่าง ${dist} ม.)` : `<b>นอกพื้นที่</b> ห่าง ${dist.toLocaleString()} ม. — จะบันทึกพร้อมหมายเหตุให้แอดมินตรวจ`;
      info(`${U.icon('user')}<span>${where}${!live || camOk ? '' : ' · กำลังเปิดกล้อง…'}</span>`, inside ? 'good' : 'warn');
      if (!live) return selfie();
      const got = await camP;
      if (closed) return stop();
      if (!lens) { if (camErr) camFailed(camErr); return; }   // กล้องหยุดไประหว่างรอ GPS
      if (got !== 'ok') return camFailed(got);
      info(`${U.icon('user')}<span>${where}</span>`, inside ? 'good' : 'warn');
      say('กำลังโหลดระบบจดจำใบหน้า…');
      let faceOk = true;
      try { await loadFace(); } catch (e) { faceOk = false; }
      if (closed) return stop();
      if (!lens) return;
      if (!faceOk) { // ออฟไลน์/โหลดโมเดลไม่ได้ → ถ่ายรูปให้แอดมินตรวจภายหลัง
        say('');
        info(`${U.icon('alert')}<span>โหลดระบบจดจำใบหน้าไม่ได้ ถ่ายภาพเพื่อให้แอดมินตรวจสอบภายหลังได้</span>`, 'warn');
        acts(`<button class="btn btn-block" id="snap">${U.icon('image')} ถ่ายภาพ</button>`);
        U.$('#snap', modalEl).onclick = async () => { if (await lens.ensure() && !closed) finish(null, true, grabFrame(lens.video()), 'live'); };
        return;
      }
      /* กดปุ่มแล้วระบบจึงตรวจ (ไม่ตรวจเองอัตโนมัติ) */
      let fails = 0, best = null;
      say('จัดใบหน้าให้อยู่ในกรอบ แล้วกดปุ่ม “สแกนใบหน้า”');
      const shootUI = () => {
        acts(`${fails && best ? `<button class="btn btn-ghost" id="manual">ส่งให้แอดมินตรวจ</button>` : ''}<button class="btn ${fails && best ? '' : 'btn-block'}" id="shoot">${U.icon('user')} ${fails ? 'สแกนอีกครั้ง' : 'สแกนใบหน้า'}</button>`);
        U.$('#shoot', modalEl).onclick = shoot;
        if (U.$('#manual', modalEl)) U.$('#manual', modalEl).onclick = () => finish(ref ? best.desc : null, true, best.frame, 'live');
      };
      shootUI();
      async function shoot() {
        U.$$('#scanActions button', modalEl).forEach(b => b.disabled = true);
        if (!(await lens.ensure()) || closed) return;
        const vid = lens.video();
        camMsg('ถือค้างไว้ กำลังตรวจ…');
        let list = [];
        try { list = await detectBurst(vid, 3, 200); } catch (e) { /* กดใหม่ได้ */ }
        if (closed || !lens) return;
        if (!list.length) {
          fails++; camMsg('');
          if (!best) best = { desc: null, frame: grabFrame(vid), d: null };
          info(`${U.icon('alert')}<span>ไม่พบใบหน้า — ${FACE_TIPS} แล้วกดสแกนอีกครั้ง</span>`, 'warn');
          return shootUI();
        }
        if (!ref) { const b = list.sort((a, c) => c.score - a.score)[0]; return finish(null, true, b.frame, 'live'); }
        list.forEach(x => { x.d = faceapi.euclideanDistance(x.desc, ref.descriptor); });
        const top = list.sort((a, c) => a.d - c.d)[0];
        if (!best || best.d == null || top.d < best.d) best = top;
        if (top.d < w.faceThreshold) return finish(top.desc, false, top.frame, 'live');
        fails++; camMsg('ใบหน้าไม่ตรงกับที่ลงทะเบียนไว้');
        info(`${U.icon('alert')}<span>ใบหน้าไม่ตรงกับที่ลงทะเบียนไว้ (ความต่าง ${top.d.toFixed(2)}) — หันหน้าตรง เพิ่มแสง แล้วกดสแกนอีกครั้ง หรือกด <b>ส่งให้แอดมินตรวจ</b> เพื่อบันทึกเวลาไว้ก่อน</span>`, 'warn');
        shootUI();
      }
    }

    /* ถ่ายเซลฟีด้วยแอปกล้องของเครื่อง → เทียบใบหน้าจากภาพ (ปุ่มเป็น label เพื่อให้มือถือเปิดกล้องได้เสมอ) */
    function selfie(msg) {
      info(msg || `${U.icon('image')}<span>${inside ? `อยู่ในพื้นที่ (ห่าง ${dist} ม.)` : `<b>นอกพื้นที่</b> ห่าง ${dist.toLocaleString()} ม.`} · แตะปุ่มด้านล่างเพื่อเปิดกล้อง ถ่ายหน้าตรง เห็นใบหน้าชัด ไม่ใส่หมวกหรือหน้ากาก</span>`, msg ? 'warn' : inside ? 'good' : 'warn');
      acts(`<label class="btn btn-block" id="selfieBtn">${U.icon('image')} ${msg && !msg.includes(CAM_BLACK) ? 'ถ่ายใหม่' : 'ถ่ายรูปใบหน้า'}<input type="file" id="selfieFile" accept="image/*" capture="user" hidden></label>${liveCamera() ? '<button class="btn btn-ghost btn-block" id="liveAgain">ลองเปิดกล้องในแอปอีกครั้ง</button>' : ''}`);
      if (U.$('#liveAgain', modalEl)) U.$('#liveAgain', modalEl).onclick = () => { close(); scanFlow(task, mode, done); };
      U.$('#selfieFile', modalEl).onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        const again = (t) => selfie(`${U.icon('alert')}<span>${t}</span>`);
        if (Date.now() - f.lastModified > SELFIE_MAX_AGE) return again('ภาพนี้ไม่ได้เพิ่งถ่าย — กรุณาถ่ายรูปใหม่ตอนนี้');
        acts('');
        info(`${U.icon('user')}<span>กำลังตรวจใบหน้า…</span>`);
        let shot;
        try { shot = await photoToCanvas(f); } catch (err) { return again(err.message); }
        if (closed) return;
        const cam = U.$('#cam', modalEl);
        cam.classList.add('on'); cam.innerHTML = `<img src="${shot.toDataURL('image/jpeg', 0.7)}" alt="ภาพขณะลงเวลา">`;
        const toAdmin = (t, desc) => {
          again(t);
          U.$('#scanActions', modalEl).insertAdjacentHTML('beforeend', '<button class="btn btn-ghost btn-block" id="manual">ส่งให้แอดมินตรวจ</button>');
          U.$('#manual', modalEl).onclick = () => finish(ref ? desc : null, true, shot, 'selfie');
        };
        let r;
        try { await loadFace(); r = await detectOne(shot); } catch (err) { if (!closed) toAdmin('โหลดระบบจดจำใบหน้าไม่ได้ — ถ่ายใหม่ หรือส่งภาพให้แอดมินตรวจ', null); return; }
        if (closed) return;
        if (!r) return toAdmin('ไม่พบใบหน้าในภาพ — ถ่ายหน้าตรงในที่แสงสว่าง', null);
        if (!ref) return finish(null, true, shot, 'selfie');
        const d = faceapi.euclideanDistance(r.desc, ref.descriptor);
        if (d >= w.faceThreshold) return toAdmin(`ใบหน้าไม่ตรงกับที่ลงทะเบียนไว้ (ความต่าง ${d.toFixed(2)})`, r.desc);
        finish(r.desc, false, shot, 'selfie');
      };
    }

    /* ส่ง descriptor + พิกัด + ภาพ ให้ CORE ตัดสิน (เวลา ระยะห่าง และผลเทียบใบหน้าคำนวณซ้ำที่ server) */
    function finish(descriptor, manual, shot, via) {
      const photo = toPhoto(shot);
      stop(); // ปิดกล้องทันที
      const cam = U.$('#cam', modalEl);
      cam.classList.remove('on'); cam.innerHTML = `<img src="${photo}" alt="ภาพขณะลงเวลา">`;
      step('stSave', 'cur');
      try {
        const scan = { lat: gps.lat, lng: gps.lng, acc: gps.acc, descriptor: descriptor ? Array.from(descriptor) : null, manual: !!manual, via, photo,
          samples: samples.slice(0, 12), age: gps.ts ? Math.max(0, Date.now() - gps.ts) : null };
        const rec = mode === 'in' ? S.checkIn(task.ref, scan) : S.checkOut(task.ref, scan);
        const res = mode === 'in' ? rec.in : rec.out, face = res.face;
        step('stFace', face.matched === true ? 'on' : 'warn');
        step('stSave', 'on');
        const late = mode === 'in' ? S.lateMinutes(rec) : 0;
        info(`${U.icon('checkc')}<span><b>${mode === 'in' ? 'ลงเวลาเข้างาน' : 'ลงเวลาออกงาน'} ${T.timeOf(res.ts)} น. สำเร็จ</b>${late ? ` · มาสาย ${late} นาที` : ''}${mode === 'out' ? ` · รวม ${dur(recMinutes(rec))} ชม.` : ''}${!res.inside ? ' · บันทึกว่านอกพื้นที่' : ''}${res.geo ? ' · แอดมินจะตรวจตำแหน่งเพิ่มเติม' : ''}${S.scanState(res) === 'pending' ? ' · รอแอดมินตรวจภาพ' : ''}<br><span class="muted">ปิดกล้องและหยุดใช้ตำแหน่งแล้ว</span></span>`, late || S.scanState(res) === 'pending' ? 'warn' : 'good');
        acts(`<button class="btn btn-block" data-close>เสร็จสิ้น</button>`);
        done && done();
      } catch (e) { step('stSave', 'bad'); info(`${U.icon('alert')}<span>${e.message}</span>`, 'warn'); retryBtn(); }
    }
    function retryBtn() {
      stop();
      acts(`<button class="btn btn-block" id="startAgain">ลองอีกครั้ง</button>`);
      U.$('#startAgain', modalEl).onclick = () => { close(); scanFlow(task, mode, done); };
    }
  }

  /* =========================================================
     หน้า "งานของฉัน" (นิสิตช่วยงาน)
     ========================================================= */
  const WORK_TABS = [['', 'วันนี้', 'clock'], ['roster', 'ตารางเวร', 'calendar'], ['jobs', 'งานเพิ่มเติม', 'megaphone'], ['incident', 'รายงานเหตุ', 'alert'], ['history', 'ประวัติลงเวลา', 'file'], ['notifications', 'แจ้งเตือน', 'bell'], ['exit', 'แจ้งสิ้นสุดการทำงาน', 'logout']];

  function viewWork(seg) {
    const u = S.currentUser();
    if (!u) { location.hash = '#/login'; return; }
    if (u.role === 'admin') { location.hash = '#/admin/roster'; return; }
    const app = S.appOfUser(u.id);
    if (!S.isStaff(u)) {
      if (app?.status === 'resigned' || S.myCerts(u.id).length) { location.hash = '#/certificate'; return; }
      U.app.innerHTML = `<section class="section"><div class="container"><div class="card empty">${U.icon('lock')}<h3>สำหรับนิสิตช่วยงานเท่านั้น</h3><p>หน้านี้เปิดให้หลังจากผ่านการคัดเลือก</p><a class="btn" href="#/portal">ไปที่ใบสมัคร</a></div></div></section>`;
      return;
    }
    const tab = WORK_TABS.some(t => t[0] === seg[0]) ? seg[0] : '';
    const pos = S.posOfUser(u.id);
    const nUnread = S.unreadNotifications(u.id);
    const openJobs = S.jobs().filter(j => j.status === 'open' && j.date >= T.dateKey() && !j.takers.some(t => t.userId === u.id)).length;
    U.app.innerHTML = `
      <section class="section" style="padding-top:28px">
        <div class="container">
          <div class="portal-head mb-2">
            <div><div class="eyebrow">${U.chev()} Staff</div><h2 class="mb-0 flex" style="gap:12px"><a href="#/profile" title="แก้ไขโปรไฟล์">${U.avatar(u.id, 44)}</a>งานของฉัน</h2><span class="muted small">${U.esc(fullName(u.id))} · นิสิตช่วยงาน ฝ่าย${posTh(pos)}</span>${typeof RULES !== 'undefined' && RULES.lateFine ? `<div class="notice tone-warn small mt-1">${U.icon('clock')}<span>${RULES.lateFine}</span></div>` : ''}</div>
            <div class="flex"><a class="btn btn-ghost btn-sm" href="#/work/incident">${U.icon('alert')} รายงานเหตุ</a><a class="btn btn-ghost btn-sm" href="#/manual">${U.icon('file')} คู่มือ</a><a class="btn btn-soft btn-sm" href="#/chat/staff">${U.icon('chat')} ห้องนิสิตช่วยงาน</a></div>
          </div>
          <nav class="tabs" role="tablist">${WORK_TABS.map(([k, t, ic]) => `<a role="tab" href="#/work${k ? '/' + k : ''}" class="${tab === k ? 'active' : ''}">${U.icon(ic)}<span>${t}</span>${k === 'notifications' && nUnread ? `<span class="dot-count static">${nUnread}</span>` : ''}${k === 'jobs' && openJobs ? `<span class="dot-count static">${openJobs}</span>` : ''}</a>`).join('')}</nav>
          <div id="workBody" class="mt-2"></div>
        </div>
      </section>`;
    const body = U.$('#workBody');
    ({ '': workToday, roster: workRoster, jobs: workJobs, incident: (b, uu, s) => IncidentUI.staffView(b, uu, s), history: workHistory, notifications: workNotifs, exit: workExit })[tab](body, u, seg.slice(1));
  }

  function workToday(body, u) {
    const today = T.dateKey();
    const tasks = S.todayTasks(u.id);
    const face = S.faceRef(u.id);
    const ym = today.slice(0, 7);
    const monthRecs = S.attendance().filter(r => r.userId === u.id && r.date.startsWith(ym));
    const myMonth = S.myShifts(u.id, ym);
    const next = S.myShifts(u.id).find(s => s.date > today);
    body.innerHTML = `
      <div class="grid grid-2">
        <div class="grid">
          <div class="card card-shadow">
            <div class="flex between"><h3 class="mb-0">${T.thDate(today)}</h3><span class="badge tone-info">${U.icon('clock')}${T.timeOf(Date.now())} น.</span></div>
            ${tasks.length ? tasks.map((t, i) => {
              const r = t.record;
              const missed = S.missedOut(r);
              return `<div class="task ${r?.out ? 'done' : missed ? 'missed' : r ? 'working' : ''}">
                <div class="task-head"><span class="pos-ico">${U.icon(t.kind === 'job' ? 'megaphone' : 'home')}</span>
                  <div><b>${U.esc(t.title)}</b><small class="muted">${t.kind === 'job' ? 'งานเพิ่มเติม · ' + U.esc(t.location) : 'เวรประจำวัน'} · ${t.start}–${t.end} น.</small></div></div>
                <div class="task-times">
                  <div><small>เข้างาน</small><b>${r ? T.timeOf(r.in.ts) : '--:--'}</b>${lateBadge(r)}</div>
                  <div><small>ออกงาน</small><b>${r?.out ? T.timeOf(r.out.ts) : '--:--'}</b>${missed ? '<span class="badge tone-bad">ไม่ได้สแกนออก</span>' : ''}</div>
                  <div><small>รวม</small><b>${r?.out ? dur(recMinutes(r)) : '-'}</b></div>
                </div>
                ${r?.out ? `<div class="notice tone-good small">${U.icon('checkc')}ลงเวลาครบแล้ว ขอบคุณที่ตั้งใจทำงานวันนี้</div>`
                  : missed ? `<div class="notice tone-bad small">${U.icon('alert')}<span>เลยเวลาสแกนออก (${T.timeOf(S.outDeadline(r))} น.) ระบบบันทึกว่า <b>ไม่ได้สแกนออก</b> — แจ้งพี่แอดมินเพื่อบันทึกเวลาออกแทน</span></div>`
                  : `<button class="btn btn-block" data-scan="${i}" data-mode="${r ? 'out' : 'in'}">${U.icon('eye')} ${r ? 'สแกนหน้าออกงาน' : 'สแกนหน้าเข้างาน'}</button>${r ? `<span class="small muted">สแกนออกได้ถึง ${T.timeOf(S.outDeadline(r))} น. หลังจากนั้นจะบันทึกว่าไม่ได้สแกนออก</span>` : ''}`}
              </div>`; }).join('')
            : `<div class="empty">${U.icon('calendar')}<p>วันนี้ไม่มีเวร${next ? `<br><span class="small">เวรถัดไป: ${thShort(next.date)} · ${T.locName(next.location)}</span>` : ''}</p></div>`}
            <p class="small muted mb-0 mt-1">${U.icon('shield')} กล้องและ GPS จะถูกเปิดเฉพาะตอนกดสแกนลงเวลาเท่านั้น</p>
          </div>
          <div class="card status-card">
            <span class="big-ico ${face ? 'tone-good' : 'tone-warn'}">${face ? `<img ${U.fsrc(face.photo)} alt="" class="face-thumb">` : U.icon('user')}</span>
            <div><span class="muted small">ใบหน้าสำหรับลงเวลา</span><h3 class="mb-0">${face ? (S.faceState(u.id) === 'pending' ? 'ลงทะเบียนแล้ว · รอแอดมินยืนยัน' : 'ลงทะเบียนแล้ว') : 'ยังไม่ได้ลงทะเบียน'}</h3>
            <p class="small muted mb-0">${face ? `ลงทะเบียนเมื่อ ${U.fmtDateTime(face.ts)} หากเปลี่ยนลุคมากจนสแกนไม่ผ่าน แจ้งพี่แอดมินเพื่อรีเซ็ตได้` : 'ต้องลงทะเบียนใบหน้าก่อน ระบบจะใช้เทียบทุกครั้งที่สแกนเข้า–ออกงาน'}</p>
            ${face ? '' : `<button class="btn btn-sm mt-1" id="enrollBtn">${U.icon('eye')} ลงทะเบียนใบหน้า</button>`}</div>
          </div>
        </div>
        <div class="grid">
          <div class="kpis" style="margin:0">
            <div class="kpi"><div class="label">${U.icon('calendar')}เวรเดือนนี้</div><div class="value">${myMonth.length}</div><div class="delta">มาทำงานแล้ว ${new Set(monthRecs.map(r => r.date)).size} วัน</div></div>
            <div class="kpi"><div class="label">${U.icon('clock')}ชั่วโมงเดือนนี้</div><div class="value">${dur(monthRecs.reduce((m, r) => m + recMinutes(r), 0))}</div><div class="delta">ชั่วโมง:นาที</div></div>
            <div class="kpi"><div class="label">${U.icon('alert')}มาสายเดือนนี้</div><div class="value">${monthRecs.filter(r => S.lateMinutes(r)).length}</div><div class="delta">${RULES.lateFine.split('·')[0]}</div></div>
          </div>
          <div class="card">
            <div class="flex between mb-2"><h3 class="mb-0">เวรที่จะถึง</h3><a href="#/work/roster" class="small">ดูตารางทั้งเดือน</a></div>
            ${S.myShifts(u.id).filter(s => s.date >= today).slice(0, 5).map(s => `<div class="shift-row"><span class="date-chip"><b>${+s.date.slice(8)}</b><small>${T.thDate(s.date, { month: 'short' })}</small></span><span><b>${T.locName(s.location)}</b><small class="muted">${T.thDate(s.date, { weekday: 'long' })} · ${S.shiftLabel(s)}</small></span>${U.locIcon(s.location)}</div>`).join('') || '<p class="muted">ยังไม่มีเวรที่ยืนยันแล้ว</p>'}
          </div>
        </div>
      </div>`;
    const refresh = () => { if (location.hash.startsWith('#/work')) viewWork(['']); };
    U.$$('[data-scan]', body).forEach(b => b.onclick = () => scanFlow(tasks[+b.dataset.scan], b.dataset.mode, refresh));
    U.$('#enrollBtn', body) && (U.$('#enrollBtn', body).onclick = () => enrollFlow(refresh));
    // วันนี้มีเวรที่ต้องสแกน → โหลดระบบจดจำใบหน้าไว้ก่อนตอนเครื่องว่าง (แค่ดาวน์โหลดไฟล์ ไม่เปิดกล้อง/GPS)
    if (U.$('[data-scan]', body) && !faceReady && !(navigator.connection && navigator.connection.saveData)) {
      (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => loadFace().catch(() => {}), { timeout: 4000 });
    }
  }

  function calendar(ym, cell, clickable, isOn = (d) => S.isWorkDay(d)) {
    const dates = T.monthDates(ym);
    const lead = T.weekday(dates[0]);
    const today = T.dateKey();
    return `<div class="cal">
      <div class="cal-month">${T.thMonth(ym)}</div>
      ${['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map(d => `<div class="cal-h">${d}</div>`).join('')}
      ${'<div class="cal-d empty"></div>'.repeat(lead)}
      ${dates.map(d => `<div class="cal-d ${d === today ? 'today' : ''} ${isOn(d) ? '' : 'off'} ${S.holiday(d) ? 'hol' : ''} ${clickable ? 'click' : ''}"${clickable ? ` data-date="${d}" role="button" tabindex="0" aria-label="${T.thDate(d)}${S.holiday(d) ? ' วันหยุด ' + U.esc(S.holiday(d).name) : ''}"` : ''}><span class="n">${+d.slice(8)}</span>${S.holiday(d) ? `<span class="hol-name" title="วันหยุด: ${U.esc(S.holiday(d).name)}">${U.esc(S.holiday(d).name)}</span>` : ''}${cell(d)}</div>`).join('')}
    </div>`;
  }

  function workRoster(body, u, seg) {
    const ym = /^\d{4}-\d{2}$/.test(seg[0]) ? seg[0] : T.dateKey().slice(0, 7);
    const r = S.roster(ym);
    const pos = S.posOfUser(u.id);
    // ดูตารางของฝ่ายอื่นได้ (อ่านอย่างเดียว) — แลกเวรได้เฉพาะฝ่ายตัวเอง
    const vpos = POSITIONS.some(p => p.id === sessionStorage.getItem('roster-view')) ? sessionStorage.getItem('roster-view') : pos;
    const own = vpos === pos;
    const showAll = !own || sessionStorage.getItem('roster-all') === '1';
    const confirmed = r && r.status === 'confirmed';
    const mine = confirmed ? r.shifts.filter(s => s.userId === u.id) : [];
    const swapped = S.swappedShiftIds();
    const lbl = (d, loc, sh) => `${T.thDate(d, { weekday: 'short', day: 'numeric', month: 'short' })} · ${sh ? S.shiftDef(sh).name + ' · ' : ''}${LOC_SHORT(loc)}`;
    const swaps = S.swaps().filter(x => x.position === pos);
    const open = swaps.filter(x => S.swapState(x) === 'open');
    const history = S.swapHistory(ym);
    const upcoming = S.myUpcomingShifts(u.id).filter(s => s.ym === ym);
    const myLocs = S.posLocs(pos);
    const viewLocs = S.posLocs(vpos);
    body.innerHTML = `
      <div class="card">
        <div class="flex between mb-2">${MONTH_NAV(ym, '#/work/roster')}
          ${confirmed ? `<div class="flex">${own ? `<label class="switch"><input type="checkbox" id="allToggle" ${showAll ? 'checked' : ''}><span></span>ดูทั้งฝ่าย</label>` : ''}<button class="btn btn-ghost btn-sm" id="pdfBtn">${U.icon('download')} ดาวน์โหลด PDF</button></div>` : ''}</div>
        ${confirmed ? `<nav class="tabs mb-2">${POSITIONS.map(p => `<a href="#" data-vpos="${p.id}" class="${p.id === vpos ? 'active' : ''}">${U.icon(p.icon)}<span>${p.th}${p.id === pos ? ' (ฝ่ายของฉัน)' : ''}</span></a>`).join('')}</nav>
          ${own ? '' : `<div class="notice tone-info small mb-2">${U.icon('eye')}<span>ดูตารางฝ่าย${posTh(vpos)} (อ่านอย่างเดียว) — แลกเวรได้เฉพาะกับเพื่อนในฝ่าย${posTh(pos)}</span></div>`}` : ''}
        ${!r ? `<div class="empty">${U.icon('calendar')}<p>ยังไม่มีตารางเวรเดือนนี้</p></div>`
        : !confirmed ? `<div class="empty">${U.icon('clock')}<h3>ตารางเวรกำลังจัดทำ</h3><p>พี่แอดมินกำลังตรวจตารางเวร${T.thMonth(ym)} จะแจ้งเตือนผ่านระบบและอีเมลเมื่อยืนยันแล้ว</p></div>`
        : `${calendar(ym, d => {
              const list = r.shifts.filter(s => s.date === d && s.userId && (showAll ? s.position === vpos : s.userId === u.id)).sort(byShift);
              return list.map(s => `<span class="cal-chip shc-${S.shiftDef(s).id} ${s.userId === u.id ? 'me' : ''} ${showAll ? '' : 'loc-only'}" title="${U.esc(S.chatName(s.userId))} · ${S.shiftLabel(s)} · ${T.locName(s.location)}${swapped.has(s.id) ? ' · แลกเวรแล้ว' : ''}">${showAll ? '' : SH_TAG(s)}${U.locIcon(s.location)}${showAll ? U.avatar(s.userId, 16, 'av-xs') : ''}<span class="nm">${swapped.has(s.id) ? '⇄ ' : ''}${showAll ? U.esc(S.chatName(s.userId)) : LOC_SHORT(s.location)}</span></span>`).join('');
            })}
            <div class="legend mt-2">${viewLocs.map(l => `<span>${U.locIcon(l)}${T.locName(l)}</span>`).join('')}${S.shiftDefs().map(d => `<span>${SH_TAG(d.id)}${d.name} ${d.start}–${d.end} น.</span>`).join('')}<span>⇄ = แลกเวรแล้ว</span></div>
            <p class="small muted mt-1 mb-0">ยืนยันเมื่อ ${U.fmtDateTime(r.confirmedAt)} · เดือนนี้คุณมีเวร <b>${mine.length}</b> วัน${myLocs.length > 1 ? ` (${myLocs.map(l => `${LOC_SHORT(l)} ${mine.filter(s => s.location === l).length}`).join(' · ')})` : ''}</p>`}
      </div>
      ${confirmed && own ? `
      <div class="grid grid-2 mt-2">
        <div class="card">
          <h3 class="flex">${U.icon('send')} ประกาศขอแลกเวร <small class="muted">ฝ่าย${posTh(pos)}</small></h3>
          ${open.length ? open.map(x => {
            const minex = x.userId === u.id, myOffer = x.offers.find(o => o.userId === u.id);
            return `<div class="swap ${minex ? 'mine' : ''}" id="swap-${x.id}">
              <div class="flex between"><span class="who-cell">${U.avatar(x.userId, 24)}<span><b>${U.esc(minex ? 'ประกาศของคุณ' : S.chatName(x.userId))}</b> ขอแลก <b>${lbl(x.date, x.location, x.shift)}</b></span></span><small class="muted">${U.fmtDateTime(x.createdAt)}</small></div>
              ${x.note ? `<p class="small mb-0">“${U.esc(x.note)}”</p>` : ''}
              ${minex ? `${x.offers.length ? x.offers.map(o => `<div class="offer"><span><b>${U.esc(S.chatName(o.userId))}</b> ${o.shiftId ? `แลกกับเวรของเขา <b>${(() => { const sh = S.myUpcomingShifts(o.userId).find(v => v.id === o.shiftId); return sh ? lbl(sh.date, sh.location, sh.shift || 'afternoon') : '(เวรเปลี่ยนแล้ว)'; })()}</b>` : 'รับเวรแทน (ไม่แลกคืน)'}</span>
                  <span class="flex" style="flex-wrap:nowrap"><button class="btn btn-sm" data-accept="${x.id}" data-user="${o.userId}">${U.icon('check')} ยืนยันแลก</button><button class="btn btn-ghost btn-sm" data-decline="${x.id}" data-user="${o.userId}">ปฏิเสธ</button></span></div>`).join('')
                  : '<p class="small muted mb-0">ยังไม่มีคนเสนอรับแลก — ระบบแจ้งเพื่อนในฝ่ายและห้องแชทแล้ว</p>'}
                <button class="btn btn-ghost btn-sm mt-1" data-cancel="${x.id}">ยกเลิกประกาศ</button>`
              : myOffer ? `<div class="flex between mt-1"><span class="badge tone-info">${U.icon('clock')}รอ ${U.esc(S.chatName(x.userId))} ยืนยัน</span><button class="btn btn-ghost btn-sm" data-withdraw="${x.id}">ถอนข้อเสนอ</button></div>`
              : `<button class="btn btn-soft btn-sm mt-1" data-offer="${x.id}">${U.icon('users')} รับแลกเวรนี้</button>`}
            </div>`; }).join('') : `<p class="muted small">ยังไม่มีประกาศขอแลกเวรในฝ่ายนี้</p>`}
        </div>
        <div class="card">
          <h3 class="flex">${U.icon('calendar')} เวรของฉันที่จะถึง</h3>
          ${upcoming.length ? upcoming.map(s => { const req = open.find(x => x.shiftId === s.id);
            return `<div class="shift-row"><span class="date-chip"><b>${+s.date.slice(8)}</b><small>${T.thDate(s.date, { month: 'short' })}</small></span><span><b>${T.locName(s.location)}</b><small class="muted">${T.thDate(s.date, { weekday: 'long' })} · ${S.shiftLabel(s)}</small></span>
              ${req ? `<span class="badge tone-warn">ประกาศแลกแล้ว</span>` : `<button class="btn btn-ghost btn-sm" data-request="${s.id}">⇄ ขอแลก</button>`}</div>`; }).join('') : '<p class="muted small">ไม่มีเวรที่จะถึงในเดือนนี้</p>'}
          <p class="small muted mt-1 mb-0">แลกได้เฉพาะกับเพื่อนในฝ่ายเดียวกัน และก่อนเวลาเริ่มงาน · เมื่อทั้งสองฝ่ายยืนยัน ตารางจะอัปเดตทันที</p>
        </div>
      </div>
      <div class="card mt-2">
        <h3 class="flex">${U.icon('file')} ประวัติการแลกเวร ${T.thMonth(ym)}</h3>
        ${history.length ? `<div class="swap-hist">${history.map(x => `<div class="sh-row">
          <span class="sh-ico">⇄</span>
          <span><b>${U.esc(S.chatName(x.userId))}</b> ${x.giveDate ? '⇄' : '→'} <b>${U.esc(S.chatName(x.acceptedUserId))}</b><br>
            <small>${U.esc(S.chatName(x.acceptedUserId))} ทำแทน ${lbl(x.date, x.location, x.shift)}${x.giveDate ? ` · ${U.esc(S.chatName(x.userId))} ทำแทน ${lbl(x.giveDate, x.giveLocation, x.giveShift)}` : ' (รับแทนไม่แลกคืน)'}</small></span>
          <small class="muted">${U.fmtDateTime(x.closedAt)}</small></div>`).join('')}</div>` : '<p class="muted small mb-0">ยังไม่มีการแลกเวรในเดือนนี้</p>'}
      </div>` : ''}`;
    const rerender = () => workRoster(body, u, seg);
    const run = (fn, msg) => { try { fn(); U.toast(msg); rerender(); } catch (e) { U.toast(e.message, true); } };
    U.$$('[data-vpos]', body).forEach(a => a.onclick = (e) => { e.preventDefault(); sessionStorage.setItem('roster-view', a.dataset.vpos); rerender(); });
    U.$('#allToggle') && (U.$('#allToggle').onchange = (e) => { sessionStorage.setItem('roster-all', e.target.checked ? '1' : '0'); rerender(); });
    body.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const d = b.dataset;
      if (b.id === 'pdfBtn') RosterPDF.staff(ym, { pos: vpos, mine: !showAll });
      if (d.request) swapRequestDialog(d.request, rerender);
      if (d.offer) swapOfferDialog(S.swaps().find(x => x.id === d.offer), u, rerender);
      if (d.cancel && confirm('ยกเลิกประกาศขอแลกเวรนี้?')) run(() => S.cancelSwap(d.cancel), 'ยกเลิกประกาศแล้ว');
      if (d.withdraw) run(() => S.withdrawOffer(d.withdraw), 'ถอนข้อเสนอแล้ว');
      if (d.decline) run(() => S.declineOffer(d.decline, d.user), 'ปฏิเสธข้อเสนอแล้ว');
      if (d.accept && confirm(`ยืนยันแลกเวรกับ ${S.chatName(d.user)}? ตารางเวรจะเปลี่ยนทันที`)) run(() => S.acceptSwap(d.accept, d.user), 'แลกเวรสำเร็จ — ตารางอัปเดตแล้ว');
    };
    const focus = seg[1] && document.getElementById('swap-' + seg[1]);   // เปิดจากการ์ดในแชท
    if (focus) { focus.classList.add('flash-card'); setTimeout(() => focus.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); }
  }

  function swapRequestDialog(shiftId, done) {
    const s = S.myUpcomingShifts(S.currentUser().id).find(x => x.id === shiftId);
    const m = U.modal(`<div class="flex between mb-1"><h3 class="mb-0">ประกาศขอแลกเวร</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
      <p class="mb-2"><b>${T.thDate(s.date)}</b> · ${S.shiftLabel(s)} · ${T.locName(s.location)}</p>
      <div class="field"><label for="swNote">ข้อความถึงเพื่อน <span class="muted small">(ไม่บังคับ)</span></label><textarea class="input" id="swNote" maxlength="200" placeholder="เช่น ติดสอบย่อยวันนั้น ใครว่างช่วยแลกหน่อยน้า"></textarea></div>
      <p class="small muted">เพื่อนในฝ่าย${posTh(s.position)}จะได้รับแจ้งเตือน และประกาศจะขึ้นในห้องแชทนิสิตช่วยงาน</p>
      <button class="btn btn-block" id="swGo">${U.icon('send')} ประกาศขอแลกเวร</button>`);
    U.$('#swGo', m).onclick = () => { try { S.requestSwap(shiftId, U.$('#swNote', m).value); m.remove(); U.toast('ประกาศขอแลกเวรแล้ว'); done(); } catch (e) { U.toast(e.message, true); } };
  }

  function swapOfferDialog(x, u, done) {
    const lbl = (d, loc, sh) => `${T.thDate(d, { weekday: 'short', day: 'numeric', month: 'short' })} · ${sh ? S.shiftDef(sh).name + ' · ' : ''}${LOC_SHORT(loc)}`;
    const mineShifts = S.myUpcomingShifts(u.id).filter(s => s.position === x.position);
    const m = U.modal(`<div class="flex between mb-1"><h3 class="mb-0">รับแลกเวร</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
      <p>คุณจะทำงานแทน <b>${U.esc(S.chatName(x.userId))}</b> ใน <b>${T.thDate(x.date)}</b> · ${x.shift ? S.shiftLabel(x.shift) + ' · ' : ''}${T.locName(x.location)}</p>
      <div class="field"><span class="label">แลกคืนด้วยเวรของคุณ</span><div class="checks" style="grid-template-columns:1fr">
        ${mineShifts.map((s, i) => `<label><input type="radio" name="give" value="${s.id}" ${i ? '' : 'checked'}> ${lbl(s.date, s.location, s.shift || 'afternoon')}</label>`).join('')}
        <label><input type="radio" name="give" value="" ${mineShifts.length ? '' : 'checked'}> รับแทนโดยไม่แลกคืน</label></div></div>
      <p class="small muted">${U.esc(S.chatName(x.userId))} ต้องกดยืนยันก่อน ตารางจึงจะเปลี่ยน</p>
      <button class="btn btn-block" id="ofGo">${U.icon('check')} ส่งข้อเสนอแลกเวร</button>`);
    U.$('#ofGo', m).onclick = () => { try { S.offerSwap(x.id, U.$('input[name=give]:checked', m).value || null); m.remove(); U.toast('ส่งข้อเสนอแล้ว รอเพื่อนยืนยัน'); done(); } catch (e) { U.toast(e.message, true); } };
  }

  function jobCard(j, u, admin) {
    const mine = j.takers.some(t => t.userId === u.id);
    const past = j.date < T.dateKey();
    const st = j.status === 'closed' ? ['ปิดรับ', 'neutral'] : past ? ['ผ่านไปแล้ว', 'neutral'] : j.status === 'full' ? ['ครบแล้ว', 'warn'] : ['เปิดรับ', 'good'];
    return `<div class="card job ${mine ? 'mine' : ''}" id="job-${j.id}">
      <div class="flex between"><span class="badge tone-${st[1]}">${st[0]}</span><small class="muted">ประกาศ ${U.fmtDateTime(j.createdAt)}</small></div>
      <h3 class="mt-1">${U.esc(j.title)}</h3>
      <p class="muted small">${U.esc(j.detail)}</p>
      <div class="job-meta"><span>${U.icon('calendar')}${T.thDate(j.date)}</span><span>${U.icon('clock')}${j.start}–${j.end} น.</span><span>${U.icon('home')}${U.esc(j.location)}</span></div>
      <div class="slots"><div class="bar"><i style="width:${Math.min(100, j.takers.length / j.slots * 100)}%"></i></div><small>${j.takers.length}/${j.slots} คน</small></div>
      ${j.takers.length ? `<div class="takers">${j.takers.map(t => `<span class="chip">${U.esc(admin ? fullName(t.userId) : S.chatName(t.userId))}${admin ? ` <small class="muted">${U.fmtDateTime(t.ts)}</small>` : ''}</span>`).join('')}</div>` : ''}
      ${admin ? `<div class="flex mt-2"><button class="btn btn-ghost btn-sm" data-close-job="${j.id}">${j.status === 'closed' ? 'เปิดรับอีกครั้ง' : 'ปิดรับ'}</button><button class="btn btn-ghost btn-sm" data-del-job="${j.id}">${U.icon('trash')} ลบ</button></div>`
        : past ? '' : mine ? `<div class="flex between mt-2"><span class="badge tone-good">${U.icon('check')}คุณรับงานนี้แล้ว</span><button class="btn btn-ghost btn-sm" data-leave="${j.id}">ยกเลิก</button></div>`
        : j.status === 'open' ? `<button class="btn btn-block mt-2" data-take="${j.id}">${U.icon('check')} รับงานนี้</button>` : ''}
    </div>`;
  }

  function workJobs(body, u, seg = []) {
    const jobs = S.jobs().filter(j => j.date >= T.dateKey() || j.takers.some(t => t.userId === u.id));
    body.innerHTML = `<p class="muted">งานพิเศษที่พี่ ๆ เปิดรับเพิ่ม (เช่น แทนเจ้าหน้าที่ที่ติดประชุม) กดรับได้ทันที รับตามลำดับก่อน–หลัง</p>
      <div class="grid grid-2">${jobs.map(j => jobCard(j, u)).join('') || `<div class="card empty">${U.icon('megaphone')}<p>ยังไม่มีงานเพิ่มเติมในขณะนี้</p></div>`}</div>`;
    const focus = seg[0] && document.getElementById('job-' + seg[0]);   // เปิดจากการ์ดในแชท → เลื่อนไปที่งานนั้น
    if (focus) { focus.classList.add('flash-card'); setTimeout(() => focus.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50); }
    body.onclick = (e) => {
      const t = e.target.closest('[data-take]'), l = e.target.closest('[data-leave]');
      try {
        if (t) { const clash = S.takeJob(t.dataset.take); U.toast(clash ? 'รับงานแล้ว — วันนั้นคุณมีเวรประจำด้วย ตรวจเวลาให้ดีนะ' : 'รับงานเรียบร้อย ระบบส่งอีเมลยืนยันให้แล้ว'); viewWork(['jobs']); }
        if (l && confirm('ยกเลิกการรับงานนี้?')) { S.leaveJob(l.dataset.leave); U.toast('ยกเลิกแล้ว'); viewWork(['jobs']); }
      } catch (err) { U.toast(err.message, true); viewWork(['jobs']); }
    };
  }

  function workHistory(body, u) {
    const recs = S.attendance().filter(r => r.userId === u.id).sort((a, b) => b.in.ts - a.in.ts);
    body.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr><th>วันที่</th><th>งาน / สถานที่</th><th>เข้างาน</th><th>ออกงาน</th><th>รวม</th><th>สถานะ</th></tr></thead>
      <tbody>${recs.map(r => `<tr><td>${thShort(r.date)}</td><td>${U.esc(r.kind === 'job' ? r.title : T.locName(r.location))}<span class="sub">${posTh(r.kind === 'job' ? 'job' : r.position)}</span></td>
        <td>${T.timeOf(r.in.ts)}</td><td>${r.out ? T.timeOf(r.out.ts) + (r.out.via === 'admin' ? '<span class="sub">แอดมินบันทึกแทน</span>' : '') : S.missedOut(r) ? '<span class="badge tone-bad">ไม่ได้สแกนออก</span>' : '-'}</td><td>${r.out ? dur(recMinutes(r)) : '-'}</td><td>${lateBadge(r)} ${r.in.inside === false || r.out?.inside === false ? '<span class="badge tone-warn">นอกพื้นที่</span>' : ''} ${myReviewBadge(r)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">ยังไม่มีประวัติ</td></tr>'}</tbody></table></div>`;
  }

  /* นิสิตเห็นผลตรวจภาพของตัวเอง (ไม่ผ่าน + เหตุผล / รอตรวจ) */
  function myReviewBadge(r) {
    const parts = [r.in, r.out].filter(Boolean), st = parts.map(x => S.scanState(x));
    const bad = parts.find(x => S.scanState(x) === 'rejected');
    if (bad) return `<span class="badge tone-bad" title="${U.esc(bad.review.note)}">ภาพไม่ผ่านการตรวจ</span><span class="sub">${U.esc(bad.review.note)}</span>`;
    return st.includes('pending') ? '<span class="badge tone-warn">รอแอดมินตรวจภาพ</span>' : '';
  }

  function notifList(list) {
    const ico = { mention: 'chat', shift: 'calendar', job: 'megaphone', roster: 'calendar', cert: 'award', exit: 'logout', attendance: 'clock' };
    return list.map(n => `<a class="notif ${n.read ? '' : 'unread'}" href="${n.link || '#'}"><span class="pos-ico">${U.icon(ico[n.kind] || 'bell')}</span><span><b>${U.esc(n.title)}</b><small>${U.esc(n.body).replace(/\n/g, '<br>')}</small><small class="muted">${U.fmtDateTime(n.ts)}</small></span></a>`).join('')
      || `<div class="empty">${U.icon('bell')}<p>ยังไม่มีการแจ้งเตือน</p></div>`;
  }
  function workNotifs(body, u) {
    body.innerHTML = `<div class="card">${notifList(S.notifications(u.id))}</div>`;
    S.readNotifications(u.id);
    U.renderChrome('/work');
  }

  function workExit(body, u) {
    const e = S.myExit(u.id);
    const today = T.dateKey();
    body.innerHTML = `<div class="grid grid-2">
      <div class="card">
        <h3>แจ้งสิ้นสุดการทำงาน</h3>
        ${e && e.status === 'pending' ? `<div class="notice tone-info">${U.icon('clock')}<span>ส่งคำขอเมื่อ ${U.fmtDateTime(e.ts)} · วันสุดท้าย ${thLong(e.lastDay)}<br>รอพี่แอดมินอนุมัติ เมื่ออนุมัติแล้วระบบจะส่งใบประกาศนียบัตรให้ทางระบบและอีเมล</span></div><button class="btn btn-ghost mt-2" id="cancelExit">ยกเลิกคำขอ</button>`
        : `${e && e.status === 'rejected' ? `<div class="notice tone-warn mb-2">${U.icon('alert')}<span>คำขอก่อนหน้าไม่ได้รับอนุมัติ: ${U.esc(e.note || '-')}</span></div>` : ''}
          <p class="muted small">เมื่อพี่แอดมินอนุมัติ ระบบจะลบเวรหลังวันสุดท้ายของคุณออกจากตาราง และออก <b>ใบประกาศนียบัตร</b> พร้อมลายเซ็นผู้อำนวยการศูนย์กีฬาสิรินธร ส่งให้ในระบบและทางอีเมล</p>
          <form id="exitForm">
            <div class="field"><label for="lastDay">วันสุดท้ายที่ปฏิบัติงาน <span class="req">*</span></label><input class="input" type="date" id="lastDay" name="lastDay" value="${today}" required></div>
            <div class="field"><label for="reason">เหตุผล <span class="req">*</span></label><textarea class="input" id="reason" name="reason" required placeholder="เช่น ฝึกงาน / ตารางเรียนไม่ว่าง / สำเร็จการศึกษา"></textarea></div>
            <div class="checks mb-2" style="grid-template-columns:1fr"><label><input type="checkbox" name="ok" required> ฉันได้แจ้งพี่ ๆ และส่งต่องานที่รับผิดชอบเรียบร้อยแล้ว</label></div>
            <button class="btn">${U.icon('send')} ส่งคำขอแจ้งสิ้นสุดการทำงาน</button>
          </form>`}
      </div>
      <div class="card"><h3>สรุปการปฏิบัติงานของคุณ</h3>${workSummary(u.id)}</div>
    </div>`;
    U.$('#cancelExit') && (U.$('#cancelExit').onclick = () => { S.cancelExit(e.id); U.toast('ยกเลิกคำขอแล้ว'); viewWork(['exit']); });
    const f = U.$('#exitForm');
    f && (f.onsubmit = (ev) => {
      ev.preventDefault();
      if (!confirm('ยืนยันแจ้งสิ้นสุดการทำงาน?')) return;
      try { const r = S.requestExit({ lastDay: f.lastDay.value, reason: f.reason.value.trim() }); U.toast(r.status === 'approved' ? 'อนุมัติอัตโนมัติ — ได้รับใบประกาศแล้ว' : 'ส่งคำขอแล้ว รอแอดมินอนุมัติ'); r.status === 'approved' ? (location.hash = '#/certificate/' + r.certId) : viewWork(['exit']); }
      catch (err) { U.toast(err.message, true); }
    });
  }
  function workSummary(userId) {
    const recs = S.attendance().filter(r => r.userId === userId && r.in);
    const mins = recs.reduce((m, r) => m + recMinutes(r), 0);
    const dates = recs.map(r => r.date).sort();
    return `<table class="review-table"><tr><th>เริ่มปฏิบัติงาน</th><td>${dates[0] ? thLong(dates[0]) : '-'}</td></tr><tr><th>จำนวนวันที่มาทำงาน</th><td>${new Set(dates).size} วัน</td></tr><tr><th>รวมชั่วโมง</th><td>${Math.round(mins / 60)} ชั่วโมง</td></tr><tr><th>มาสาย</th><td>${recs.filter(r => S.lateMinutes(r)).length} ครั้ง</td></tr></table>`;
  }

  /* =========================================================
     ใบประกาศนียบัตร
     ========================================================= */
  function certHtml(c, sample) {
    const p = POSITIONS.find(x => x.id === c.position);
    return `<div class="cert ${sample ? 'sample' : ''}">
      <div class="cert-in">
        <div class="cert-top"><img class="cert-seal" src="assets/images/swu-logo.jpg" alt=""><img class="cert-ssc" src="assets/images/ssc-logo.png" alt=""><span class="cert-org"><b>ศูนย์กีฬาสิรินธร</b><small>คณะพลศึกษา มหาวิทยาลัยศรีนครินทรวิโรฒ</small></span><span class="cert-no">เลขที่ ${U.esc(c.no)}</span></div>
        <div class="cert-title">ประกาศนียบัตร</div>
        <div class="cert-sub">${U.chev()} ให้ไว้เพื่อแสดงว่า ${U.chev(true)}</div>
        <div class="cert-name">${U.esc(c.name)}</div>
        <div class="cert-body">ได้ปฏิบัติหน้าที่ <b>นิสิตช่วยงาน ฝ่าย${p?.th || ''} (${p?.en || ''})</b> ศูนย์กีฬาสิรินธร<br>
          ตั้งแต่วันที่ ${thLong(c.from)} ถึงวันที่ ${thLong(c.to)} รวม ${c.hours.toLocaleString()} ชั่วโมง<br>ด้วยความรับผิดชอบ มีจิตบริการ และเป็นแบบอย่างที่ดี ขอให้มีความสุข ความเจริญ สืบไป</div>
        <div class="cert-date">ให้ไว้ ณ วันที่ ${thLong(T.dateKey(c.issuedAt))}</div>
        <div class="cert-sign">
          ${c.signer.signature ? `<img ${U.fsrc(c.signer.signature)} alt="ลายเซ็น">` : '<div class="sig-ph">ลายเซ็นผู้อำนวยการ</div>'}
          <div class="sig-line"></div>
          <b>(${U.esc(c.signer.name || '..............................................')})</b>
          <span>${U.esc(c.signer.title)}</span>
        </div>
        <div class="cert-verify">ตรวจสอบใบประกาศ: เมนู "ตรวจสอบใบประกาศ" เลขที่ ${U.esc(c.no)}</div>
      </div>
    </div>`;
  }

  function viewCertificate(seg) {
    const u = S.currentUser();
    if (!u) { location.hash = '#/login'; return; }
    const list = u.role === 'admin' ? S.certs() : S.myCerts(u.id);
    const c = seg[0] ? S.cert(seg[0]) : list[0];
    if (c && u.role !== 'admin' && c.userId !== u.id) { location.hash = '#/verify/' + encodeURIComponent(c.no); return; }
    U.app.innerHTML = `<section class="section" style="padding-top:28px"><div class="container">
      <div class="portal-head mb-2 no-print"><div><div class="eyebrow">${U.chev()} Certificate</div><h2 class="mb-0">${u.role === 'admin' ? 'ใบประกาศนียบัตร' : 'ใบประกาศของฉัน'}</h2></div>
        ${c ? `<button class="btn" id="printCert">${U.icon('download')} พิมพ์ / บันทึกเป็น PDF</button>` : ''}</div>
      ${c ? `<div class="cert-wrap">${certHtml(c)}</div>
        <p class="small muted mt-2 no-print">กด “พิมพ์ / บันทึกเป็น PDF” แล้วเลือกปลายทาง “บันทึกเป็น PDF” (ขนาด A4 แนวนอน)</p>`
        : `<div class="card empty">${U.icon('award')}<p>ยังไม่มีใบประกาศ — ใบประกาศจะออกให้หลังจากแจ้งสิ้นสุดการทำงานและได้รับอนุมัติ</p></div>`}
      ${list.length > 1 ? `<div class="card mt-2 no-print"><b>ใบประกาศทั้งหมด</b>${list.map(x => `<a class="shift-row" href="#/certificate/${x.id}"><span class="date-chip">${U.icon('award')}</span><span><b>${U.esc(x.name)}</b><small class="muted">${x.no} · ${U.fmtDateTime(x.issuedAt)}</small></span></a>`).join('')}</div>` : ''}
    </div></section>`;
    U.$('#printCert') && (U.$('#printCert').onclick = () => window.print());
  }

  function viewVerify(seg) {
    const no = seg[0] || '';
    const c = no && S.certByNo(no);
    const masked = (n) => n.replace(/^(นางสาว|นาย|นาง)/, '$1 ').split(' ').map((w, i) => i === 2 ? w.charAt(0) + '•••' : w).join(' ');
    U.app.innerHTML = `<div class="auth-wrap"><div class="card card-shadow auth-card"><img class="auth-logo" src="assets/images/ssc-logo.png" alt="ศูนย์กีฬาสิรินธร">
      <div class="eyebrow">${U.chev()} Verify</div><h2>ตรวจสอบใบประกาศนียบัตร</h2>
      <form class="lookup" id="vf"><input class="input" name="no" value="${U.esc(no)}" placeholder="เช่น SSC 001/2569" aria-label="เลขที่ใบประกาศ"><button class="btn">${U.icon('search')}</button></form>
      ${no ? (c ? `<div class="notice tone-good mt-2">${U.icon('checkc')}<span><b>ใบประกาศถูกต้อง</b><br>${U.esc(masked(c.name))}<br>นิสิตช่วยงาน ฝ่าย${posTh(c.position)} · ${thLong(c.from)} – ${thLong(c.to)}<br>ออกเมื่อ ${thLong(T.dateKey(c.issuedAt))}</span></div>`
        : `<div class="notice tone-bad mt-2">${U.icon('x')}<span>ไม่พบใบประกาศเลขที่นี้ในระบบ</span></div>`) : ''}
    </div></div>`;
    U.$('#vf').onsubmit = (e) => { e.preventDefault(); location.hash = '#/verify/' + encodeURIComponent(e.target.no.value.trim()); };
  }

  /* =========================================================
     แอดมิน: ตารางเวร
     ========================================================= */
  function adminRoster(main, seg) {
    if (seg === 'off') return window.OffUI.view(main);   // วันที่นิสิตไม่สะดวก (แอดมินเท่านั้น)
    const ym = /^\d{4}-\d{2}$/.test(seg) ? seg : T.dateKey().slice(0, 7);
    const r = S.roster(ym);
    const pos = sessionStorage.getItem('roster-pos') || 'reception';
    const draft = r && r.status === 'draft';
    const staff = S.staffOf(pos);
    const locsOfPos = S.posLocs(pos);
    const perDay = S.perDay(pos);
    const issues = r ? S.rosterIssues(ym) : [];
    const issueIds = new Set(issues.filter(i => i.shift).map(i => i.shift.id));
    const counts = {}; staff.forEach(a => counts[a.userId] = { total: 0 });
    r && r.shifts.filter(s => s.position === pos && s.userId).forEach(s => { const c = counts[s.userId] ||= { total: 0 }; c.total++; c[s.location] = (c[s.location] || 0) + 1; const k = 'sh:' + S.shiftDef(s).id; c[k] = (c[k] || 0) + 1; });
    const posIssues = issues.filter(i => !i.shift || i.shift.position === pos);
    const swappedIds = S.swappedShiftIds();
    main.innerHTML = `
      <div class="admin-head">
        <div><h2>ตารางเวรนิสิตช่วยงาน</h2><span class="muted small">${S.shiftsText()} · วันทำงาน ${S.work.workDays.map(d => ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'][d]).join(' ')} · <a href="#/admin/worksettings">ตั้งค่า</a></span></div>
        ${MONTH_NAV(ym, '#/admin/roster')}
      </div>
      <div class="card mb-2 roster-bar">
        <div>${r ? (draft ? `<span class="badge tone-warn">${U.icon('edit')}ฉบับร่าง — กดที่วันเพื่อแก้ไข</span>` : `<span class="badge tone-good">${U.icon('lock')}ยืนยันแล้ว ${U.fmtDateTime(r.confirmedAt)}</span>`) : '<span class="badge tone-neutral">ยังไม่มีตาราง</span>'}
          ${r ? `<small class="muted">${r.shifts.filter(s => s.userId).length} เวร · ${issues.length ? `<span style="color:var(--amber)">พบ ${issues.length} จุดที่ควรตรวจ</span>` : 'ไม่พบปัญหา ✓'}</small>` : ''}</div>
        <div class="flex">
          <button class="btn btn-ghost btn-sm" id="holBtn">${U.icon('calendar')} วันหยุด${(() => { const n = S.holidays().filter(h => h.date.startsWith(ym)).length; return n ? ` <span class="badge tone-warn">${n}</span>` : ''; })()}</button>
          <a class="btn btn-ghost btn-sm" id="offBtn" href="#/admin/roster/off">${U.icon('user')} วันที่ไม่สะดวก</a>
          <button class="btn btn-ghost btn-sm" id="staffBtn">${U.icon('users')} ตั้งจำนวนคน</button>
          ${r ? `<button class="btn btn-ghost btn-sm" id="pdfBtn">${U.icon('download')} ดาวน์โหลด PDF</button>` : ''}
          ${!r ? `<button class="btn btn-ghost btn-sm" id="genBtn">${U.icon('settings')} สร้างตารางอัตโนมัติ</button>` : ''}
          ${draft ? `<button class="btn btn-ghost btn-sm" id="genPosBtn">${U.icon('settings')} จัดใหม่เฉพาะฝ่าย${posTh(pos)}</button><button class="btn btn-ghost btn-sm" id="genBtn">${U.icon('settings')} จัดใหม่ทุกฝ่าย</button>` : ''}
          ${draft ? `<button class="btn btn-sm" id="confirmBtn">${U.icon('check')} ยืนยันเวรและแจ้งนิสิต</button>` : ''}
          ${r && !draft ? `<button class="btn btn-ghost btn-sm" id="remindBtn">${U.icon('bell')} ส่งแจ้งเตือนเวรวันนี้</button><button class="btn btn-ghost btn-sm" id="unlockBtn">${U.icon('unlock')} ปลดล็อกเพื่อแก้ไข</button>` : ''}
        </div>
      </div>
      ${r ? `
      <nav class="tabs mb-2">${POSITIONS.map(p => `<a href="#" data-pos="${p.id}" class="${p.id === pos ? 'active' : ''}">${U.icon(p.icon)}<span>${p.th}</span><small class="muted">${S.perDay(p.id)} คน/วัน</small></a>`).join('')}</nav>
      <div class="dash-grid">
        <div class="card span-8 rc-card">
          <div class="legend mb-2">${locsOfPos.map(l => `<span>${U.locIcon(l)}${T.locName(l)}</span>`).join('')}${S.shiftDefs().map(d => `<span>${SH_TAG(d.id)}${d.name} ${d.start}–${d.end} (${S.perDay(pos, d.id)} คน)</span>`).join('')}</div>
          ${calendar(ym, d => {
            const list = r.shifts.filter(s => s.date === d && s.position === pos).sort(byShift);
            const filled = list.filter(s => s.userId);
            const work = S.isWorkDay(d), perDay = S.needOn(d, pos);
            if (!list.length && (!work || !perDay)) return '';
            return `<div class="rc-list">${list.map(s => `<span class="rc-chip shc-${S.shiftDef(s).id} ${s.userId ? '' : 'empty'} ${issueIds.has(s.id) ? 'warn' : ''}" title="${S.shiftLabel(s)} · ${U.esc(T.locName(s.location))}${swappedIds.has(s.id) ? ' · แลกเวรแล้ว' : ''}">${U.locIcon(s.location)}${s.userId ? U.avatar(s.userId, 16, 'av-xs') : ''}<span class="nm">${swappedIds.has(s.id) ? '⇄ ' : ''}${s.userId ? U.esc(S.chatName(s.userId)) : 'ว่าง'}</span></span>`).join('')}</div>
              <span class="rc-count ${filled.length < perDay && work ? 'short' : ''}">${filled.length}/${perDay}</span>`;
          }, true)}
          <p class="small muted mt-2 mb-0">${U.icon('edit')} กดที่วันในปฏิทินเพื่อดูรายชื่อ${draft ? 'และเปลี่ยนคนทำงาน' : ''} — สีของชื่อ = สถานที่</p>
        </div>
        <div class="span-4 grid" style="align-content:start">
          <div class="card"><h3>เวรต่อคน — ฝ่าย${posTh(pos)}</h3>
            <div class="table-wrap" style="border:0"><table class="table compact rs-count"><thead><tr><th>ชื่อ</th><th>รวม</th>${S.shiftDefs().map(d => `<th title="${d.name}">${SH_TAG(d.id)}</th>`).join('')}${locsOfPos.map(l => `<th title="${T.locName(l)}" aria-label="${T.locName(l)}">${U.locIcon(l)}</th>`).join('')}</tr></thead>
            <tbody>${staff.map(a => `<tr><td><span class="who-cell">${U.avatar(a.userId, 22)}${U.esc(S.chatName(a.userId))}</span></td><td><b>${counts[a.userId]?.total || 0}</b></td>${S.shiftDefs().map(d => `<td>${counts[a.userId]?.['sh:' + d.id] || 0}</td>`).join('')}${locsOfPos.map(l => `<td>${counts[a.userId]?.[l] || 0}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="8" class="muted">ไม่มีนิสิตในฝ่ายนี้</td></tr>'}</tbody></table></div>
            ${staff.length < perDay ? `<div class="notice tone-warn small mt-1">${U.icon('alert')}<span>ฝ่ายนี้มีนิสิต ${staff.length} คน แต่ต้องการ ${perDay} คน/วัน</span></div>` : ''}
          </div>
          <div class="card"><h3>ประวัติการแลกเวร</h3>${(() => { const h = S.swapHistory(ym).filter(x => x.position === pos); const L = (d, l, sh) => `${T.thDate(d, { day: 'numeric', month: 'short' })} ${sh ? S.shiftDef(sh).name + ' ' : ''}${LOC_SHORT(l)}`;
            return h.length ? `<div class="swap-hist">${h.map(x => `<div class="sh-row"><span class="sh-ico">⇄</span><span><b>${U.esc(S.chatName(x.userId))}</b> ${x.giveDate ? '⇄' : '→'} <b>${U.esc(S.chatName(x.acceptedUserId))}</b><br><small>${L(x.date, x.location, x.shift)}${x.giveDate ? ' ↔ ' + L(x.giveDate, x.giveLocation, x.giveShift) : ' (รับแทน)'}</small></span><small class="muted">${U.fmtDateTime(x.closedAt)}</small></div>`).join('')}</div>` : '<p class="small muted mb-0">ยังไม่มีการแลกเวรของฝ่ายนี้ในเดือนนี้</p>'; })()}
            <p class="small muted mt-1 mb-0">⇄ ในปฏิทิน = เวรที่นิสิตแลกกันเอง (ยืนยันทั้งสองฝ่ายแล้ว)</p></div>
          <div class="card"><h3>ตรวจตาราง</h3>${posIssues.length ? `<ul class="issue-list">${posIssues.map(i => `<li>${U.icon('alert')}${U.esc(i.text)}</li>`).join('')}</ul>` : `<div class="notice tone-good small">${U.icon('checkc')}ฝ่ายนี้ไม่พบเวรซ้ำ สถานที่ซ้ำติดกัน หรือจำนวนเวรไม่เท่ากัน</div>`}</div>
        </div>
      </div>` : `<div class="card empty">${U.icon('calendar')}<p>ยังไม่มีตารางเวร${T.thMonth(ym)} กด “สร้างตารางอัตโนมัติ” เพื่อเริ่มจัดเวร</p></div>`}`;

    const rerender = () => adminRoster(main, ym);
    const activeTab = U.$('.tabs .active', main); if (activeTab) activeTab.parentNode.scrollLeft = activeTab.offsetLeft - activeTab.parentNode.offsetLeft - 16;   // เลื่อนแถบฝ่ายให้เห็นฝ่ายที่เลือก (มือถือ)
    U.$$('[data-pos]', main).forEach(a => a.onclick = (e) => { e.preventDefault(); sessionStorage.setItem('roster-pos', a.dataset.pos); rerender(); });
    U.$$('.cal-d[data-date]', main).forEach(c => { c.onclick = () => rosterDay(ym, c.dataset.date, pos, rerender); c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); c.click(); } }; });
    U.$('#pdfBtn') && (U.$('#pdfBtn').onclick = () => RosterPDF.staff(ym, { pos, admin: true }));
    U.$('#staffBtn').onclick = () => staffingDialog(ym, pos, rerender);
    U.$('#holBtn').onclick = () => holidayDialog(ym, null, rerender);
    U.$('#genBtn') && (U.$('#genBtn').onclick = () => { if (r && !confirm(`จัดเวรใหม่ทุกฝ่ายทั้งเดือน? การแก้ไขด้วยมือของทุกฝ่ายจะหายไป`)) return; S.generateRoster(ym); U.toast('จัดเวรอัตโนมัติแล้ว ตรวจและแก้ไขได้ก่อนยืนยัน'); rerender(); });
    U.$('#genPosBtn') && (U.$('#genPosBtn').onclick = () => { if (!confirm(`จัดเวรฝ่าย${posTh(pos)}ใหม่ทั้งเดือน? การแก้ไขด้วยมือของฝ่ายนี้จะหายไป ส่วนฝ่ายอื่นไม่เปลี่ยน`)) return; try { S.generateRoster(ym, pos); U.toast(`จัดเวรฝ่าย${posTh(pos)}ใหม่แล้ว ฝ่ายอื่นคงเดิม`); } catch (e) { U.toast(e.message, true); } rerender(); });
    U.$('#confirmBtn') && (U.$('#confirmBtn').onclick = () => {
      const msg = issues.length ? `ยังมี ${issues.length} จุดที่ควรตรวจ ต้องการยืนยันเลยหรือไม่?` : `ยืนยันตารางเวร${T.thMonth(ym)}? ระบบจะแจ้งนิสิตช่วยงานทุกคนทางระบบและอีเมล`;
      if (!confirm(msg)) return;
      S.confirmRoster(ym); U.toast('ยืนยันเวรแล้ว — ส่งแจ้งเตือนและอีเมลถึงนิสิตแล้ว'); rerender();
    });
    U.$('#unlockBtn') && (U.$('#unlockBtn').onclick = () => { if (confirm('ปลดล็อกตารางที่ยืนยันแล้ว? นิสิตจะไม่เห็นตารางจนกว่าจะยืนยันอีกครั้ง')) { S.unlockRoster(ym); rerender(); } });
    U.$('#remindBtn') && (U.$('#remindBtn').onclick = () => { const n = S.runDailyReminders(true); U.toast(n ? `ส่งแจ้งเตือนเวรวันนี้ ${n} รายการ (ระบบ + อีเมล)` : 'วันนี้ส่งแจ้งเตือนครบแล้ว หรือไม่มีเวร'); });
  }

  /* หน้าต่างรายวัน: รายชื่อคนทำงานแยกตามจุด เลือกทีละฝ่าย
     ฉบับร่าง: เปลี่ยนคน / เพิ่มคนที่จุดใดก็ได้ / ลบช่องที่ไม่ใช้ — ปรับตามหน้างานเป็นรายวัน */
  function rosterDay(ym, date, pos, onChange) {
    const m = U.modal('');
    m.classList.add('roster-day');
    const render = () => {
      const r = S.roster(ym), draft = r.status === 'draft';
      const staff = S.staffOf(pos);
      const dayShifts = r.shifts.filter(s => s.date === date);
      const mine = dayShifts.filter(s => s.position === pos);
      const issueIds = new Set(S.rosterIssues(ym).filter(i => i.shift).map(i => i.shift.id));
      const monthCount = (uid) => r.shifts.filter(s => s.userId === uid).length;
      const prevLoc = (uid) => { const p = r.shifts.filter(s => s.userId === uid && s.date < date).sort((a, b) => b.date.localeCompare(a.date))[0]; return p && p.location; };
      const work = S.isWorkDay(date), hol = S.holiday(date);
      const label = (a, s, loc) => {
        const busy = dayShifts.find(x => x.userId === a.userId && x !== s);
        const same = pos === 'reception' && prevLoc(a.userId) === loc, off = S.staffOffReason(a.userId, date);
        return `${S.chatName(a.userId)} · เดือนนี้ ${monthCount(a.userId)} เวร${busy ? ` · ⚠ มี${S.shiftDef(busy).name}แล้ววันนี้` : ''}${off ? ` · ⚠ ${off}` : ''}${same ? ' · ↻ จุดเดิมเวรก่อน' : ''}`;
      };
      const select = (s, loc, sh) => `<select class="input rd-sel" data-id="${s ? s.id : ''}" data-loc="${loc}" data-shift="${sh}"><option value="">— ว่าง —</option>${staff.map(a => `<option value="${a.userId}" ${s && s.userId === a.userId ? 'selected' : ''}>${U.esc(label(a, s, loc))}</option>`).join('')}</select>`;
      // แยกตามกะ → ในแต่ละกะแยกตามจุด (จุดตามตั้งค่าของกะนั้น + จุดที่มีเวรอยู่แล้ว)
      const blocks = S.shiftDefs().map(def => {
        const need = S.staffingOn(date, def.id, pos), covered = def.id !== 'morning' && S.sunCovered(date, pos);
        const inShift = mine.filter(s => S.shiftDef(s).id === def.id);
        const locs = [...new Set(Object.keys(need).concat(inShift.map(s => s.location)))];
        const total = Object.values(need).reduce((a, b) => a + b, 0), filledAll = inShift.filter(s => s.userId).length;
        const groups = locs.map(loc => {
          const at = inShift.filter(s => s.location === loc);
          const want = need[loc] || 0;
          // ยังไม่มีเวรของกะนี้ในวันนี้เลย → แสดงช่องว่างตามจำนวนที่ตั้งไว้ให้เลือกคนได้ทันที
          const rows = at.length || inShift.length ? at.map(s => ({ s })) : Array.from({ length: want }, () => ({ s: null }));
          const short = at.filter(s => s.userId).length;
          return `<div class="rd-group">
            <div class="rd-head"><span>${U.locIcon(loc)}<b>${T.locName(loc)}</b></span>
              <small class="${short < want && work ? 'warn-text' : 'muted'}">${short}/${want} คน${!want ? ' (เพิ่มพิเศษ)' : ''}</small></div>
            ${rows.map((row, i) => {
              const s = row.s, uid = s ? s.userId : '';
              return `<div class="rd-row ${s && issueIds.has(s.id) ? 'warn' : ''}">
                <small class="muted rd-no">${i + 1}</small>${s && s.userId ? U.avatar(s.userId, 28) : '<span class="av av-empty" style="--s:28px"></span>'}
                ${draft ? select(s, loc, def.id) : `<span class="name-chip ${uid ? '' : 'empty'}">${uid ? U.esc(fullName(uid)) : 'ว่าง'}</span>`}
                ${draft && s ? `<button class="btn btn-ghost btn-icon btn-sm" data-rm="${s.id}" title="ลบช่องนี้" aria-label="ลบช่องนี้">${U.icon('x')}</button>` : ''}
              </div>`;
            }).join('')}
            ${draft ? `<button class="btn btn-ghost btn-sm rd-add" data-add="${loc}" data-shift="${def.id}">${U.icon('users')} + เพิ่มคนที่จุดนี้</button>` : ''}
          </div>`;
        }).join('');
        const otherLocs = LOCATIONS.filter(l => !locs.includes(l.id));
        return `<div class="rd-shift">
          <div class="rd-shift-head">${SH_TAG(def.id)}<b>${def.name}</b><span class="muted small">${def.start}–${def.end} น. · สายหลัง ${def.late} น.</span><small class="${filledAll < total && work ? 'warn-text' : 'muted'}">${filledAll}/${total} คน</small></div>
          <div class="rd-list">${groups || `<p class="muted small mb-0">ไม่มีเวร${def.name}ของฝ่ายนี้ในวันนี้</p>`}</div>
          ${covered && +(S.staffingFor(def.id)[pos] || {}).fitness ? `<p class="muted small mb-0">ฟิตเนสมีธุรการกะเช้าแล้ว ${def.name}ที่ฟิตเนสไม่ต้องเพิ่มคน</p>` : ''}
          ${draft && otherLocs.length ? `<div class="flex mt-1"><select class="input" data-newloc="${def.id}" style="flex:1;min-height:40px">${otherLocs.map(l => `<option value="${l.id}">${l.name}</option>`).join('')}</select><button class="btn btn-soft btn-sm" data-addloc="${def.id}">+ เพิ่มคน${def.name}ที่จุดอื่น</button></div>` : ''}
        </div>`;
      }).join('');
      U.$('.modal', m).innerHTML = `
        <div class="flex between mb-1"><div><h3 class="mb-0">${T.thDate(date)}</h3><span class="small muted">${work ? S.shiftsText() : hol ? `วันหยุด: <b>${U.esc(hol.name)}</b> — เพิ่มเวรพิเศษได้` : 'วันหยุดประจำสัปดาห์ — เพิ่มเวรพิเศษได้'}</span></div>
          <button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <nav class="tabs mb-2">${POSITIONS.map(p => { const n = dayShifts.filter(s => s.position === p.id && s.userId).length, t = S.needOn(date, p.id); return `<a href="#" data-dpos="${p.id}" class="${p.id === pos ? 'active' : ''}">${U.icon(p.icon)}<span>${p.th}</span><small class="${n < t && work ? 'warn-text' : 'muted'}">${n}/${t}</small></a>`; }).join('')}</nav>
        <div class="hol-bar mb-2">${hol ? `<span class="badge tone-warn">${U.icon('calendar')}วันหยุด: ${U.esc(hol.name)}</span><button class="btn btn-ghost btn-sm" id="rdHolEdit">แก้ไข</button><button class="btn btn-ghost btn-sm" id="rdHolDel">ยกเลิกวันหยุด</button>` : `<button class="btn btn-ghost btn-sm" id="rdHolAdd">${U.icon('calendar')} ตั้งวันนี้เป็นวันหยุด</button>`}</div>
        ${(() => { const offs = staff.filter(a => S.staffOffReason(a.userId, date)); return offs.length ? `<div class="notice tone-warn small mb-2">${U.icon('user')}<span>ไม่สะดวกวันนี้: ${offs.map(a => `<b>${U.esc(S.chatName(a.userId))}</b>`).join(', ')}</span></div>` : ''; })()}
        ${draft ? '' : `<div class="notice tone-info small mb-2">${U.icon('lock')}<span>ตารางเดือนนี้ยืนยันแล้ว — กด “ปลดล็อกเพื่อแก้ไข” ที่หน้าตารางเวรก่อนเปลี่ยนคน</span></div>`}
        ${blocks}
        <p class="small muted mt-2 mb-0">ปรับเฉพาะวันนี้ได้ตามหน้างาน · 1 คนทำได้ 1 กะต่อวัน · จำนวนมาตรฐานของทุกวันตั้งที่ปุ่ม “ตั้งจำนวนคน”${pos === 'reception' ? ' · ↻ = อยู่จุดเดิมกับเวรก่อนหน้า' : ''}</p>`;
      const changed = (msg) => { U.toast(msg); render(); onChange(); };
      const run = (fn, msg) => { try { fn(); changed(msg); } catch (e) { U.toast(e.message, true); } };
      U.$$('[data-dpos]', m).forEach(a => a.onclick = (e) => { e.preventDefault(); pos = a.dataset.dpos; sessionStorage.setItem('roster-pos', pos); render(); onChange(); });
      U.$$('.rd-sel', m).forEach(sel => sel.onchange = () => { const off = sel.value && S.staffOffReason(sel.value, date); if (off && !confirm(`${S.chatName(sel.value)} ${off} ต้องการให้อยู่เวรวันนี้หรือไม่?`)) return render(); run(() => {
        if (sel.dataset.id) S.updateShift(ym, sel.dataset.id, { userId: sel.value });
        else if (sel.value) S.addShift(ym, { date, shift: sel.dataset.shift, position: pos, location: sel.dataset.loc, userId: sel.value });
      }, 'บันทึกการเปลี่ยนเวรแล้ว'); });
      U.$$('[data-rm]', m).forEach(b => b.onclick = () => run(() => S.removeShift(ym, b.dataset.rm), 'ลบช่องเวรแล้ว'));
      const holDone = () => { render(); onChange(); };
      U.$('#rdHolAdd', m) && (U.$('#rdHolAdd', m).onclick = () => holidayDialog(ym, { date }, holDone));
      U.$('#rdHolEdit', m) && (U.$('#rdHolEdit', m).onclick = () => holidayDialog(ym, Object.assign({ date, edit: true }, hol), holDone));
      U.$('#rdHolDel', m) && (U.$('#rdHolDel', m).onclick = () => { if (confirm(`ยกเลิกวันหยุด “${hol.name}”? วันนี้จะกลับเป็นวันทำงาน (เวรที่ลบไปแล้วไม่กลับมาเอง — เพิ่มคนหรือจัดเวรใหม่ได้)`)) run(() => S.removeHoliday(date), 'ยกเลิกวันหยุดแล้ว'); });
      U.$$('[data-add]', m).forEach(b => b.onclick = () => run(() => S.addShift(ym, { date, shift: b.dataset.shift, position: pos, location: b.dataset.add, userId: '' }), 'เพิ่มช่องแล้ว — เลือกคนได้เลย'));
      U.$$('[data-addloc]', m).forEach(b => b.onclick = () => run(() => S.addShift(ym, { date, shift: b.dataset.addloc, position: pos, location: U.$(`[data-newloc="${b.dataset.addloc}"]`, m).value, userId: '' }), 'เพิ่มจุดแล้ว — เลือกคนได้เลย'));
    };
    render();
  }

  /* วันหยุด: แอดมินเพิ่ม/แก้ไข/ลบ — จัดเวรอัตโนมัติจะข้ามวันหยุด
     เพิ่มได้ 3 แบบ: วันเดียว · ช่วงวันที่ (ข้ามวันหยุดประจำสัปดาห์ได้) · เลือกหลายวันจากปฏิทิน
     preset = { date } (ตั้งวันนี้เป็นวันหยุด) หรือ { date, name, edit: true } (แก้ไขวันหยุดเดิม) */
  function holidayDialog(ym, preset, onSaved) {
    const m = U.modal('');
    const addD = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    const isOff = (d) => !S.work.workDays.includes(T.weekday(d));
    const WD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
    const short = (d) => T.thDate(d, { day: 'numeric', month: 'short' });
    const blank = () => ({ mode: sessionStorage.getItem('hol-mode') || 'one', date: '', to: '', name: '', old: null, picks: [], pm: ym, skipOff: true });
    let year = (preset && preset.date || ym).slice(0, 4);
    let form = Object.assign(blank(), preset ? { mode: 'one', date: preset.date, name: preset.name || '', old: preset.edit ? preset.date : null, pm: preset.date.slice(0, 7) } : {});
    const open = new Set();
    /* วันที่ที่จะเพิ่มตามโหมดที่เลือก */
    const targets = () => {
      if (form.old || form.mode === 'one') return form.date ? [form.date] : [];
      if (form.mode === 'pick') return form.picks.slice().sort();
      if (!form.date) return [];
      const to = form.to && form.to >= form.date ? form.to : form.date, out = [];
      for (let d = form.date; d <= to && out.length <= 366; d = addD(d, 1)) if (!(form.skipOff && isOff(d))) out.push(d);
      return out;
    };
    /* รวมวันหยุดชื่อเดียวกันที่ติดกันเป็นกลุ่ม (ช่องว่างที่เป็นวันหยุดประจำสัปดาห์ถือว่าติดกัน) */
    const groups = (list) => {
      const out = [];
      list.forEach(h => {
        const g = out[out.length - 1];
        if (g && g.name === h.name) {
          let d = addD(g.days[g.days.length - 1], 1), ok = true;
          for (; d < h.date; d = addD(d, 1)) if (!isOff(d)) { ok = false; break; }
          if (ok) { g.days.push(h.date); return; }
        }
        out.push({ name: h.name, days: [h.date] });
      });
      return out;
    };
    const sync = () => {
      const f = U.$('#holForm', m); if (!f) return;
      form.name = f.name.value;
      if (f.date) form.date = f.date.value;
      if (f.to) form.to = f.to.value;
      if (f.skipOff) form.skipOff = f.skipOff.checked;
    };
    const picker = () => {
      const first = T.weekday(form.pm + '-01'), days = T.monthDates(form.pm), sel = new Set(form.picks);
      return `<div class="hol-pick">
        <div class="flex between mb-1"><button type="button" class="btn btn-ghost btn-icon btn-sm" data-pm="-1" aria-label="เดือนก่อน">${U.icon('back')}</button><b>${T.thMonth(form.pm)}</b><button type="button" class="btn btn-ghost btn-icon btn-sm" data-pm="1" aria-label="เดือนถัดไป">${U.icon('arrow')}</button></div>
        <div class="hol-pick-grid">${WD.map(d => `<span class="hol-pick-h">${d}</span>`).join('')}${'<span></span>'.repeat(first)}${days.map(d => {
          const h = S.holiday(d);
          return h ? `<span class="hol-pick-d is-hol" title="${U.esc(h.name)}">${+d.slice(8)}</span>`
            : `<button type="button" class="hol-pick-d ${sel.has(d) ? 'on' : ''} ${isOff(d) ? 'off' : ''}" data-pick="${d}" aria-pressed="${sel.has(d)}" aria-label="${T.thDate(d)}">${+d.slice(8)}</button>`;
        }).join('')}</div>
        <div class="hol-pick-legend small muted"><span><i class="lg on"></i>เลือกแล้ว</span><span><i class="lg is-hol"></i>เป็นวันหยุดอยู่แล้ว</span><span><i class="lg off"></i>วันหยุดประจำสัปดาห์</span></div>
        ${form.picks.length ? `<div class="hol-picked">${form.picks.slice().sort().map(d => `<button type="button" class="chip" data-unpick="${d}" aria-label="เอา ${short(d)} ออก">${short(d)} ${U.icon('x')}</button>`).join('')}<button type="button" class="btn btn-ghost btn-sm" id="pickClear">ล้างทั้งหมด</button></div>` : '<p class="small muted mb-0 mt-1">แตะวันที่ในปฏิทินเพื่อเลือก/ยกเลิก เลือกข้ามเดือนได้</p>'}
      </div>`;
    };
    const render = () => {
      const list = S.holidays().filter(h => h.date.startsWith(year));
      const t = targets(), exist = t.filter(d => S.holiday(d) && d !== form.old), add = t.filter(d => !exist.includes(d));
      const months = [...new Set(add.map(d => d.slice(0, 7)))].map(k => ({ k, r: S.roster(k) })).filter(x => x.r);
      const conf = months.filter(x => x.r.status === 'confirmed'), draft = months.filter(x => x.r.status !== 'confirmed');
      const multi = !form.old && form.mode !== 'one';
      const tooMany = form.mode === 'range' && t.length > 366;
      U.$('.modal', m).innerHTML = `
        <div class="flex between mb-1"><h3 class="mb-0">${U.icon('calendar')} วันหยุด</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <p class="small muted">วันหยุดจะแสดงในตารางเวรของทุกคน และการจัดเวรอัตโนมัติจะไม่จัดเวรในวันนั้น</p>
        ${form.old ? '' : `<div class="seg mb-1" role="tablist" aria-label="วิธีเลือกวันที่">${[['one', 'วันเดียว'], ['range', 'ช่วงวันที่'], ['pick', 'เลือกหลายวัน']].map(([k, l]) => `<button type="button" role="tab" class="seg-btn ${form.mode === k ? 'active' : ''}" aria-selected="${form.mode === k}" data-mode="${k}">${l}</button>`).join('')}</div>`}
        <form id="holForm" class="hol-form ${multi ? 'multi' : ''}">
          ${form.old || form.mode === 'one' ? `<div class="field"><label for="hd">วันที่</label><input class="input" type="date" id="hd" name="date" required value="${form.date}"></div>`
          : form.mode === 'range' ? `<div class="hol-range">
              <div class="field"><label for="hd">ตั้งแต่วันที่</label><input class="input" type="date" id="hd" name="date" required value="${form.date}"></div>
              <div class="field"><label for="ht">ถึงวันที่</label><input class="input" type="date" id="ht" name="to" required min="${form.date}" value="${form.to}"></div>
              <label class="hol-skip small"><input type="checkbox" name="skipOff" ${form.skipOff ? 'checked' : ''}> ข้ามวันหยุดประจำสัปดาห์ (${[0, 1, 2, 3, 4, 5, 6].filter(d => !S.work.workDays.includes(d)).map(d => WD[d]).join(' ') || '—'})</label>
            </div>`
          : picker()}
          <div class="field"><label for="hn">ชื่อวันหยุด</label><input class="input" id="hn" name="name" required maxlength="80" list="holNames" placeholder="${multi ? 'เช่น ปิดภาคเรียน / ปิดปรับปรุงสระ' : 'เช่น วันขึ้นปีใหม่ / ปิดปรับปรุงสระ'}" value="${U.esc(form.name)}">
            <datalist id="holNames">${['วันขึ้นปีใหม่', 'วันสิ้นปี', 'วันมาฆบูชา', 'วันจักรี', 'วันสงกรานต์', 'วันแรงงาน', 'วันฉัตรมงคล', 'วันวิสาขบูชา', 'วันอาสาฬหบูชา', 'วันเข้าพรรษา', 'วันเฉลิมพระชนมพรรษา', 'วันแม่แห่งชาติ', 'วันปิยมหาราช', 'วันพ่อแห่งชาติ', 'วันรัฐธรรมนูญ', 'วันหยุดชดเชย', 'ปิดภาคเรียน', 'ปิดปรับปรุงสถานที่'].map(n => `<option value="${n}">`).join('')}</datalist></div>
          ${multi && t.length ? `<div class="hol-sum small">${tooMany ? `<span style="color:var(--red)">ช่วงยาวเกินไป — เลือกได้ไม่เกิน 366 วันต่อครั้ง</span>` : `จะเพิ่ม <b>${add.length}</b> วัน${add.length ? ` (${short(add[0])}${add.length > 1 ? ` – ${short(add[add.length - 1])}` : ''})` : ''}${exist.length ? ` · ข้าม ${exist.length} วันที่เป็นวันหยุดอยู่แล้ว` : ''}`}</div>` : ''}
          <div class="hol-actions">${form.old ? '<button type="button" class="btn btn-ghost btn-sm" id="holCancel">ยกเลิกการแก้ไข</button>' : ''}<button class="btn btn-sm" ${multi && (!add.length || tooMany) ? 'disabled' : ''}>${form.old ? 'บันทึกการแก้ไข' : multi ? `+ เพิ่มวันหยุด${add.length ? ` ${add.length} วัน` : ''}` : '+ เพิ่มวันหยุด'}</button></div>
        </form>
        ${conf.length ? `<div class="notice tone-warn small mt-1">${U.icon('alert')}<span>ตาราง${conf.map(x => T.thMonth(x.k)).join(', ')}ยืนยันแล้ว — เวรวันนั้นจะยังอยู่ ถ้าต้องการลบ ให้ปลดล็อกตารางแล้วลบช่องเวรหรือจัดเวรใหม่</span></div>` : ''}
        ${draft.length ? `<div class="notice tone-info small mt-1">${U.icon('calendar')}<span>ตาราง${draft.map(x => T.thMonth(x.k)).join(', ')}เป็นฉบับร่าง — ระบบจะลบเวรของวันที่เป็นวันหยุดออกให้</span></div>` : ''}
        ${(() => { const g = S.govHolidays(year), miss = g.filter(h => !h.exists); return g.length ? `<div class="hol-gov ${miss.length ? '' : 'done'}">${U.icon(miss.length ? 'calendar' : 'check')}<span><b>วันหยุดราชการปี ${+year + 543}</b><small class="muted">${miss.length ? `${g.length} วัน รวมวันหยุดชดเชย${miss.length < g.length ? ` · ยังไม่ได้เพิ่ม ${miss.length} วัน` : ''}` : `เพิ่มครบ ${g.length} วันแล้ว`} · วันหยุดพิเศษที่ ครม. ประกาศเพิ่มภายหลัง เพิ่มเองได้ด้านบน</small></span>${miss.length ? `<button type="button" class="btn btn-soft btn-sm" id="govAdd">+ เพิ่ม ${miss.length} วัน</button>` : ''}</div>` : ''; })()}
        <div class="flex between mt-2 mb-1"><b>วันหยุดปี ${+year + 543}${list.length ? ` <span class="muted small">· ${list.length} วัน</span>` : ''}</b><span class="flex"><button class="btn btn-ghost btn-icon btn-sm" data-y="-1" aria-label="ปีก่อน">${U.icon('back')}</button><button class="btn btn-ghost btn-icon btn-sm" data-y="1" aria-label="ปีถัดไป">${U.icon('arrow')}</button></span></div>
        <div class="hol-list">${list.length ? groups(list).map(g => {
          const a = g.days[0], z = g.days[g.days.length - 1], key = a + '|' + g.name;
          if (g.days.length === 1) return row(a, g.name);
          return `<div class="hol-group ${open.has(key) ? 'open' : ''}">
            <div class="hol-row">
              <span class="date-chip"><b>${+a.slice(8)}</b><small>${T.thDate(a, { month: 'short' })}</small></span>
              <span><b>${U.esc(g.name)}</b><small class="muted">${short(a)} – ${short(z)} · ${g.days.length} วัน</small></span>
              <span class="flex" style="flex-wrap:nowrap"><button class="btn btn-ghost btn-sm" data-open="${U.esc(key)}" aria-expanded="${open.has(key)}">${open.has(key) ? 'ซ่อน' : 'ดูรายวัน'}</button><button class="btn btn-ghost btn-icon btn-sm" data-delg="${g.days.join(',')}" data-n="${U.esc(g.name)}" aria-label="ลบ ${U.esc(g.name)} ทั้ง ${g.days.length} วัน">${U.icon('x')}</button></span>
            </div>
            ${open.has(key) ? `<div class="hol-sub">${g.days.map(d => row(d, g.name)).join('')}</div>` : ''}
          </div>`;
        }).join('') : '<p class="muted small mb-0">ยังไม่มีวันหยุดในปีนี้</p>'}</div>`;
      const f = U.$('#holForm', m);
      if (f.date) f.date.onchange = () => { sync(); if (form.to && form.to < form.date) form.to = form.date; render(); };
      if (f.to) f.to.onchange = () => { sync(); render(); };
      if (f.skipOff) f.skipOff.onchange = () => { sync(); render(); };
      U.$$('[data-mode]', m).forEach(b => b.onclick = () => { sync(); form.mode = b.dataset.mode; sessionStorage.setItem('hol-mode', form.mode); if (form.mode === 'pick' && form.date && !form.picks.length) form.pm = form.date.slice(0, 7); render(); });
      U.$$('[data-pm]', m).forEach(b => b.onclick = () => { sync(); form.pm = T.addMonth(form.pm, +b.dataset.pm); render(); });
      U.$$('[data-pick]', m).forEach(b => b.onclick = () => { sync(); const d = b.dataset.pick, i = form.picks.indexOf(d); i < 0 ? form.picks.push(d) : form.picks.splice(i, 1); render(); });
      U.$$('[data-unpick]', m).forEach(b => b.onclick = () => { sync(); form.picks = form.picks.filter(d => d !== b.dataset.unpick); render(); });
      U.$('#pickClear', m) && (U.$('#pickClear', m).onclick = () => { sync(); form.picks = []; render(); });
      U.$$('[data-y]', m).forEach(b => b.onclick = () => { sync(); year = String(+year + +b.dataset.y); render(); });
      U.$$('[data-open]', m).forEach(b => b.onclick = () => { sync(); open.has(b.dataset.open) ? open.delete(b.dataset.open) : open.add(b.dataset.open); render(); });
      U.$('#holCancel', m) && (U.$('#holCancel', m).onclick = () => { form = blank(); render(); });
      U.$$('[data-edit]', m).forEach(b => b.onclick = () => { const h = S.holiday(b.dataset.edit); form = Object.assign(blank(), { mode: 'one', date: b.dataset.edit, name: h.name, old: b.dataset.edit }); render(); U.$('#hn', m).focus(); });
      U.$$('[data-del]', m).forEach(b => b.onclick = () => {
        const h = S.holiday(b.dataset.del);
        if (!confirm(`ลบวันหยุด “${h.name}” (${T.thDate(b.dataset.del)})? วันนั้นจะกลับเป็นวันทำงาน`)) return;
        try { sync(); S.removeHoliday(b.dataset.del); if (form.old === b.dataset.del) form = blank(); U.toast('ลบวันหยุดแล้ว'); render(); onSaved(); } catch (e) { U.toast(e.message, true); }
      });
      U.$('#govAdd', m) && (U.$('#govAdd', m).onclick = () => {
        const miss = S.govHolidays(year).filter(h => !h.exists);
        if (!confirm(`เพิ่มวันหยุดราชการปี ${+year + 543} จำนวน ${miss.length} วัน?\n\n${miss.map(h => `${short(h.date)}  ${h.name}`).join('\n')}`)) return;
        try { sync(); const res = S.importGovHolidays(+year); U.toast(`เพิ่มวันหยุดราชการ ${res.added.length} วันแล้ว${res.removed ? ` — ลบเวรในฉบับร่าง ${res.removed} ช่อง` : ''}${res.kept ? ` — ตารางยืนยันแล้วยังมีเวร ${res.kept} คนในวันเหล่านั้น` : ''}`); render(); onSaved(); } catch (e) { U.toast(e.message, true); }
      });
      U.$$('[data-delg]', m).forEach(b => b.onclick = () => {
        const days = b.dataset.delg.split(',');
        if (!confirm(`ลบวันหยุด “${b.dataset.n}” ทั้ง ${days.length} วัน (${short(days[0])} – ${short(days[days.length - 1])})? วันเหล่านั้นจะกลับเป็นวันทำงาน`)) return;
        try { sync(); const res = S.removeHolidays(days); if (days.includes(form.old)) form = blank(); U.toast(`ลบวันหยุดแล้ว ${res.removed} วัน`); render(); onSaved(); } catch (e) { U.toast(e.message, true); }
      });
      f.onsubmit = (e) => {
        e.preventDefault(); sync();
        const tail = (res) => `${res.removed ? ` — ลบเวรในฉบับร่าง ${res.removed} ช่อง` : ''}${res.kept ? ` — ตารางยืนยันแล้วยังมีเวร ${res.kept} คนในวันนั้น` : ''}`;
        try {
          if (multi) {
            const res = S.setHolidays(targets(), form.name);
            U.toast(`เพิ่มวันหยุด “${res.name}” ${res.added.length} วันแล้ว${res.skipped.length ? ` (ข้าม ${res.skipped.length} วันที่มีอยู่แล้ว)` : ''}${tail(res)}`);
            year = res.added[0].slice(0, 4); form = Object.assign(blank(), { mode: form.mode, pm: form.pm });
          } else {
            const res = S.setHoliday(form.date, form.name, form.old);
            U.toast(`${form.old ? 'แก้ไข' : 'เพิ่ม'}วันหยุด “${res.name}” แล้ว${tail(res)}`);
            year = res.date.slice(0, 4); form = blank();
          }
          render(); onSaved();
        } catch (err) { U.toast(err.message, true); }
      };
    };
    const row = (d, name) => `<div class="hol-row ${d === form.old ? 'editing' : ''}">
        <span class="date-chip"><b>${+d.slice(8)}</b><small>${T.thDate(d, { month: 'short' })}</small></span>
        <span><b>${U.esc(name)}</b><small class="muted">${T.thDate(d, { weekday: 'long' })}${isOff(d) ? ' · ตรงกับวันหยุดประจำสัปดาห์' : ''}</small></span>
        <span class="flex" style="flex-wrap:nowrap"><button class="btn btn-ghost btn-sm" data-edit="${d}">แก้ไข</button><button class="btn btn-ghost btn-icon btn-sm" data-del="${d}" aria-label="ลบ ${U.esc(name)}">${U.icon('x')}</button></span>
      </div>`;
    render();
  }

  /* =========================================================
     ตารางจำนวนคนต่อวัน: ฝ่าย → จุด × กะ (ปุ่ม −/+ หรือพิมพ์ได้) พร้อมยอดรวมต่อฝ่าย/ต่อกะ
     ใช้ทั้งหน้า "ตั้งค่างาน" (ทุกฝ่าย) และปุ่ม "ตั้งจำนวนคน" ในหน้าตารางเวร (ทีละฝ่าย)
     model = { [shiftId]: { [pos]: { [loc]: n } } }
     ========================================================= */
  const clone = (o) => JSON.parse(JSON.stringify(o || {}));
  const staffModel = () => { const m = {}; S.shiftDefs().forEach(d => { m[d.id] = clone(S.staffingFor(d.id)); }); return m; };
  const staffValue = (m) => {
    const strip = (o) => { const r = {}; Object.keys(o || {}).forEach(p => { const x = {}; Object.keys(o[p] || {}).forEach(l => { if (+o[p][l] > 0) x[l] = Math.min(10, +o[p][l]); }); if (Object.keys(x).length) r[p] = x; }); return r; };
    return { staffing: strip(m.afternoon), staffingMorning: strip(m.morning) };
  };
  function staffTable(host, model, { positions, dayOn } = {}) {
    const defs = S.shiftDefs();
    const extra = {};   // จุดที่เพิ่งกดเพิ่ม (ยังเป็น 0 ทุกกะ) → ยังแสดงแถวไว้
    // วันทำงานของกะ: ในหน้าตั้งค่าอ่านจากช่องติ๊กที่กำลังแก้ (dayOn) ไม่งั้นใช้ค่าที่บันทึกไว้
    const daysOf = (id) => dayOn ? [0, 1, 2, 3, 4, 5, 6].filter(wd => dayOn(id, wd)) : S.shiftDays(id);
    const get = (sh, pos, loc) => +(((model[sh] || {})[pos] || {})[loc]) || 0;
    const posTot = (sh, pos) => Object.values((model[sh] || {})[pos] || {}).reduce((a, b) => a + (+b || 0), 0);
    const locsOf = (pos) => LOCATIONS.filter(l => defs.some(d => get(d.id, pos, l.id)) || (extra[pos] || []).includes(l.id));
    // ต้องใช้คนสูงสุดต่อวัน (วันที่มีหลายกะ = รวมทุกกะของวันนั้น เพราะ 1 คนทำได้ 1 กะต่อวัน)
    const maxNeed = (pos) => Math.max(0, ...[0, 1, 2, 3, 4, 5, 6].map(wd => defs.filter(d => daysOf(d.id).includes(wd)).reduce((n, d) => n + (S.sunRule(pos, wd) ? Object.values(S._sunNeed((model[d.id] || {})[pos], d.id, daysOf('morning').includes(0) && get('morning', pos, 'fitness') > 0)).reduce((a, b) => a + (+b || 0), 0) : posTot(d.id, pos)), 0)));
    const posHead = (p) => { const need = maxNeed(p.id), have = S.staffOf(p.id).length;
      return `<span class="sx-name">${U.icon(p.icon)}<b>${p.th}</b></span><small class="${need > have ? 'warn-text' : 'muted'}">มีนิสิต ${have} คน${need > have ? ` · ต้องใช้ ${need} คน/วัน ไม่พอ บางช่องจะว่าง` : need ? ` · ใช้สูงสุด ${need} คน/วัน` : ''}</small>`; };
    const step = (sh, pos, loc) => { const k = `${sh}|${pos}|${loc}`, n = get(sh, pos, loc);
      return `<span class="sx-step ${n ? 'on' : ''}"><button type="button" class="btn btn-ghost btn-icon btn-sm" data-step="-1" data-k="${k}" aria-label="ลด" ${n ? '' : 'disabled'}>−</button><input class="input" type="number" inputmode="numeric" min="0" max="10" data-k="${k}" value="${n}" aria-label="จำนวนคน"><button type="button" class="btn btn-ghost btn-icon btn-sm" data-step="1" data-k="${k}" aria-label="เพิ่ม">+</button></span>`; };
    function render() {
      const list = positions ? POSITIONS.filter(p => positions.includes(p.id)) : POSITIONS;
      host.innerHTML = `<div class="table-wrap sx-wrap"><table class="table compact sx">
        <thead><tr><th>ฝ่าย / จุด</th>${defs.map(d => { const dd = daysOf(d.id); return `<th>${SH_TAG(d.id)} ${d.name}<small>${d.start}–${d.end} น.${dd.length < 7 ? ` · ${dd.length ? dd.map(wd => ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'][wd]).join(' ') : 'ไม่มีวันทำงาน'}` : ''}</small></th>`; }).join('')}</tr></thead>
        <tbody>${list.map(p => {
          const locs = locsOf(p.id), free = LOCATIONS.filter(l => !locs.includes(l));
          return `<tr class="sx-pos"><td data-ph="${p.id}">${posHead(p)}</td>${defs.map(d => `<td><b data-pt="${d.id}|${p.id}">${posTot(d.id, p.id)}</b> <small>คน</small></td>`).join('')}</tr>
            ${locs.map(l => `<tr class="sx-loc"><td title="${l.name}"><span class="sx-ln">${U.locIcon(l.id)}${l.short}<button type="button" class="sx-rm" data-rm="${p.id}|${l.id}" aria-label="ลบจุด ${l.short}" title="ลบจุดนี้">${U.icon('x')}</button></span></td>${defs.map(d => `<td>${step(d.id, p.id, l.id)}</td>`).join('')}</tr>`).join('')}
            ${free.length ? `<tr class="sx-add"><td colspan="${defs.length + 1}"><select class="input" data-add="${p.id}" aria-label="เพิ่มจุดของฝ่าย${p.th}"><option value="">+ เพิ่มจุดปฏิบัติงาน${locs.length ? '' : ' (ยังไม่มี)'}</option>${free.map(l => `<option value="${l.id}">${l.name}</option>`).join('')}</select></td></tr>` : ''}`;
        }).join('')}</tbody>
        ${list.length > 1 ? `<tfoot><tr><td>รวมทุกฝ่าย</td>${defs.map(d => `<td><b data-gt="${d.id}">${list.reduce((n, p) => n + posTot(d.id, p.id), 0)}</b> <small>คน/วัน</small></td>`).join('')}</tr></tfoot>` : ''}
      </table></div>`;
    }
    const set = (k, n) => { const [sh, pos, loc] = k.split('|'); const row = ((model[sh] ||= {})[pos] ||= {}); n = Math.max(0, Math.min(10, Math.round(+n || 0))); if (n) row[loc] = n; else delete row[loc]; return n; };
    // พิมพ์ตัวเลข → อัปเดตยอดรวมโดยไม่วาดใหม่ (ช่องที่กำลังพิมพ์ไม่หลุดโฟกัส)
    const totals = () => {
      U.$$('[data-pt]', host).forEach(b => { const [sh, pos] = b.dataset.pt.split('|'); b.textContent = posTot(sh, pos); });
      U.$$('[data-gt]', host).forEach(b => { b.textContent = (positions || POSITIONS.map(p => p.id)).reduce((n, pos) => n + posTot(b.dataset.gt, pos), 0); });
      U.$$('[data-ph]', host).forEach(td => { td.innerHTML = posHead(POSITIONS.find(p => p.id === td.dataset.ph)); });
    };
    host.addEventListener('click', (e) => {
      const s = e.target.closest('[data-step]'), r = e.target.closest('[data-rm]');
      if (s) { set(s.dataset.k, get(...s.dataset.k.split('|')) + +s.dataset.step); render(); }
      if (r) { const [pos, loc] = r.dataset.rm.split('|'); defs.forEach(d => set(`${d.id}|${pos}|${loc}`, 0)); extra[pos] = (extra[pos] || []).filter(x => x !== loc); render(); }
    });
    host.addEventListener('input', (e) => { const i = e.target.closest('input[data-k]'); if (!i) return; set(i.dataset.k, i.value); i.closest('.sx-step').classList.toggle('on', +i.value > 0); totals(); });
    host.addEventListener('change', (e) => {
      const a = e.target.closest('[data-add]'); if (a && a.value) { (extra[a.dataset.add] ||= []).push(a.value); render(); }
      const i = e.target.closest('input[data-k]'); if (i) render();   // พิมพ์เสร็จ → จัดปุ่ม −/+ ให้ตรงค่า
    });
    render();
    return { render };
  }

  /* ปุ่ม "ตั้งจำนวนคน" ในหน้าตารางเวร: แก้ทีละฝ่าย (จุด × กะ) */
  function staffingDialog(ym, pos, onSaved) {
    const m = U.modal('');
    const model = staffModel();
    /* ฝ่ายที่จำนวนคนถูกแก้ในหน้าต่างนี้ (ไม่ได้แก้เลย = ฝ่ายที่เปิดอยู่) */
    const sig = (x, p) => JSON.stringify(S.shiftDefs().map(d => LOCATIONS.map(l => +(((x[d.id] || {})[p] || {})[l.id]) || 0))), before = staffModel();
    const touched = () => { const t = POSITIONS.filter(p => sig(model, p.id) !== sig(before, p.id)).map(p => p.id); return t.length ? t : [pos]; };
    const draw = () => {
      const r = S.roster(ym);
      U.$('.modal', m).innerHTML = `
        <div class="flex between mb-1"><h3 class="mb-0">ตั้งจำนวนคนต่อวัน</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <p class="small muted">จำนวนคนของแต่ละฝ่าย แยกตามกะ ที่ใช้จัดเวรอัตโนมัติทุกวันทำงาน (ตั้งทุกฝ่ายพร้อมกันได้ที่ <a href="#/admin/worksettings">ตั้งค่างาน</a>) — ถ้าเฉพาะบางวันต้องการมาก/น้อยกว่านี้ ให้ปรับในหน้าต่างของวันนั้น</p>
        <nav class="tabs mb-2">${POSITIONS.map(p => `<a href="#" data-spos="${p.id}" class="${p.id === pos ? 'active' : ''}">${U.icon(p.icon)}<span>${p.th}</span></a>`).join('')}</nav>
        <div id="sxHost"></div>
        ${pos === 'reception' && S.work.sunMorningCovers !== false ? '<p class="small muted mt-1 mb-0">วันอาทิตย์: กะเช้ามีเฉพาะที่ฟิตเนส และกะบ่ายที่ฟิตเนสไม่ต้องเพิ่มคน (เปลี่ยนได้ที่ตั้งค่างาน)</p>' : ''}
        <div class="form-actions mt-2" style="border:0;padding-top:8px">
          <button class="btn btn-ghost" data-close>ยกเลิก</button>
          <div class="right">${r && r.status === 'draft' ? `<button class="btn btn-soft" id="stSaveGen">บันทึก + จัดเวรใหม่เฉพาะฝ่ายที่แก้</button>` : ''}<button class="btn" id="stSave">บันทึก</button></div>
        </div>`;
      staffTable(U.$('#sxHost', m), model, { positions: [pos] });
      U.$$('[data-spos]', m).forEach(a => a.onclick = (e) => { e.preventDefault(); pos = a.dataset.spos; draw(); });
      const save = (regen) => {
        try {
          const which = touched();
          S.saveWorkSettings(staffValue(model));
          if (regen) S.generateRoster(ym, which);
          m.remove(); U.toast(regen ? `บันทึกและจัดเวรฝ่าย${which.map(posTh).join(' ')}ใหม่แล้ว ฝ่ายอื่นคงเดิม` : 'บันทึกจำนวนคนแล้ว — มีผลกับการจัดเวรครั้งถัดไป'); onSaved();
        } catch (e) { U.toast(e.message, true); }
      };
      U.$('#stSave', m).onclick = () => save(false);
      U.$('#stSaveGen', m) && (U.$('#stSaveGen', m).onclick = () => { if (confirm(`จัดเวรฝ่าย${touched().map(posTh).join(' ')}ของเดือนนี้ใหม่? การแก้ไขด้วยมือของฝ่ายนี้จะหายไป ส่วนฝ่ายอื่นไม่เปลี่ยน`)) save(true); });
    };
    draw();
  }

  /* ---------- แอดมิน: งานเพิ่มเติม ---------- */
  function adminJobs(main) {
    const u = S.currentUser();
    main.innerHTML = `
      <div class="admin-head"><div><h2>งานเพิ่มเติม</h2><span class="muted small">เปิดรับนิสิตช่วยงานกรณีเจ้าหน้าที่ติดภารกิจ — ระบบส่งแจ้งเตือนและอีเมลถึงนิสิตช่วยงานทุกคน (${S.apps().filter(a => a.status === 'passed').length} คน)</span></div></div>
      <div class="dash-grid">
        <div class="card span-5" style="align-self:start">
          <h3>เปิดรับงานใหม่</h3>
          <form id="jobForm">
            <div class="field"><label for="jt">ชื่องาน <span class="req">*</span></label><input class="input" id="jt" name="title" required placeholder="เช่น ดูแลเคาน์เตอร์แทนเจ้าหน้าที่"></div>
            <div class="field"><label for="jd">รายละเอียด <span class="req">*</span></label><textarea class="input" id="jd" name="detail" required placeholder="หน้าที่ สิ่งที่ต้องเตรียม การแต่งกาย"></textarea></div>
            <div class="form-grid">
              <div class="field full"><label for="jdate">วันที่ <span class="req">*</span></label><input class="input" type="date" id="jdate" name="date" required min="${T.dateKey()}"></div>
              <div class="field"><label for="js">เวลาเริ่ม</label><input class="input" type="time" id="js" name="start" value="13:00" required></div>
              <div class="field"><label for="je">เวลาสิ้นสุด</label><input class="input" type="time" id="je" name="end" value="16:30" required></div>
              <div class="field full"><label for="jl">สถานที่ <span class="req">*</span></label><input class="input" id="jl" name="location" list="locList" required placeholder="เลือกหรือพิมพ์สถานที่"><datalist id="locList">${LOCATIONS.map(l => `<option value="${l.name}">`).join('')}<option value="ห้องประชุมศูนย์กีฬาสิรินธร"></datalist></div>
              <div class="field"><label for="jn">จำนวนที่รับ (คน)</label><input class="input" type="number" id="jn" name="slots" min="1" max="50" value="1" required></div>
            </div>
            <button class="btn btn-block">${U.icon('send')} เปิดรับและแจ้งนิสิตทุกคน</button>
          </form>
        </div>
        <div class="span-7"><div class="grid" id="jobList">${S.jobs().reverse().map(j => jobCard(j, u, true)).join('') || `<div class="card empty">${U.icon('megaphone')}<p>ยังไม่มีงานเพิ่มเติม</p></div>`}</div></div>
      </div>`;
    U.$('#jobForm').onsubmit = (e) => {
      e.preventDefault(); const f = e.target;
      if (f.end.value <= f.start.value) return U.toast('เวลาสิ้นสุดต้องหลังเวลาเริ่ม', true);
      S.createJob({ title: f.title.value.trim(), detail: f.detail.value.trim(), date: f.date.value, start: f.start.value, end: f.end.value, location: f.location.value.trim(), slots: +f.slots.value });
      U.toast('เปิดรับงานแล้ว — ส่งแจ้งเตือนและอีเมลถึงนิสิตช่วยงานทุกคน'); adminJobs(main);
    };
    U.$('#jobList').onclick = (e) => {
      const c = e.target.closest('[data-close-job]'), d = e.target.closest('[data-del-job]');
      if (c) { S.closeJob(c.dataset.closeJob); adminJobs(main); }
      if (d && confirm('ลบงานนี้?')) { S.deleteJob(d.dataset.delJob); adminJobs(main); }
    };
  }

  /* ---------- แอดมิน: ลงเวลาทำงาน + Excel ---------- */
  let attF = null;
  function adminAttendance(main) {
    const today = T.dateKey();
    attF ||= { from: T.dateKey(Date.now() - 5 * 864e5), to: today, pos: '', st: '' };
    const inRange = S.attendance().filter(r => r.date >= attF.from && r.date <= attF.to && (!attF.pos || r.position === attF.pos)).sort((a, b) => b.in.ts - a.in.ts);
    const scans = inRange.flatMap(r => ['in', 'out'].filter(k => r[k]).map(part => ({ rec: r, part, x: r[part], st: S.scanState(r[part]) })));
    const pend = scans.filter(q => q.st === 'pending'), auto = scans.filter(q => q.st === 'auto' && q.x.photo);
    const recs = attF.st ? inRange.filter(r => scans.some(q => q.rec === r && q.st === attF.st)) : inRange;
    const late = inRange.filter(r => S.lateMinutes(r)).length, outside = inRange.filter(r => r.in.inside === false || r.out?.inside === false).length;
    const checked = scans.filter(q => q.x.review).length, rejected = scans.filter(q => q.st === 'rejected').length;
    const missed = inRange.filter(r => S.missedOut(r)).length;
    const faceWait = S.apps().filter(a => a.status === 'passed' && S.faceState(a.userId) === 'pending').length;
    main.innerHTML = `
      <div class="admin-head"><div><h2>ลงเวลาปฏิบัติงาน</h2><span class="muted small">บันทึกจากการสแกนใบหน้า + GPS ของนิสิตช่วยงาน</span></div>
        <div class="flex"><button class="btn ${pend.length ? '' : 'btn-ghost'}" id="revBtn" ${pend.length ? '' : 'disabled'}>${U.icon('eye')} ตรวจภาพที่ค้าง (${pend.length})</button><button class="btn btn-soft" id="sampleBtn" ${auto.length ? '' : 'disabled'}>${U.icon('shield')} สุ่มตรวจ</button><button class="btn btn-ghost" id="xlsxBtn">${U.icon('download')} ส่งออกใบลงเวลา (Excel)</button></div></div>
      ${faceWait ? `<div class="notice tone-warn small mb-2">${U.icon('user')}<span>มีใบหน้าที่ลงทะเบียนใหม่รอยืนยัน ${faceWait} คน — <a href="#/admin/worksettings">ตรวจที่ ตั้งค่างาน → ใบหน้าที่ลงทะเบียน</a></span></div>` : ''}
      <div class="toolbar">
        <label class="field-inline">ตั้งแต่<input class="input" type="date" id="af" value="${attF.from}"></label>
        <label class="field-inline">ถึง<input class="input" type="date" id="at" value="${attF.to}"></label>
        <select class="input" id="ap"><option value="">ทุกฝ่าย</option>${POSITIONS.map(p => `<option value="${p.id}" ${attF.pos === p.id ? 'selected' : ''}>${p.th}</option>`).concat(`<option value="job" ${attF.pos === 'job' ? 'selected' : ''}>งานเพิ่มเติม</option>`).join('')}</select>
        <select class="input" id="ast"><option value="">ทุกสถานะการตรวจ</option>${[['pending', 'รอตรวจภาพ'], ['rejected', 'ไม่ผ่านการตรวจ'], ['approved', 'แอดมินตรวจผ่าน'], ['auto', 'ผ่านอัตโนมัติ (ยังไม่สุ่มตรวจ)']].map(([v, t]) => `<option value="${v}" ${attF.st === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="label">${U.icon('checkc')}รายการลงเวลา</div><div class="value">${inRange.length}</div><div class="delta">${new Set(inRange.map(r => r.userId)).size} คน</div></div>
        <div class="kpi"><div class="label">${U.icon('clock')}มาสาย</div><div class="value">${late}</div><div class="delta">หลังเวลาเข้ากะ (${S.shiftDefs().map(d => d.late).join(' / ')} น.)</div></div>
        <div class="kpi"><div class="label">${U.icon('globe')}นอกพื้นที่</div><div class="value">${outside}</div><div class="delta">รัศมี ${S.work.geo.radius} ม.</div></div>
        <div class="kpi"><div class="label">${U.icon('eye')}รอตรวจภาพ</div><div class="value">${pend.length}</div><div class="delta">ใบหน้าไม่ตรง/ส่งภาพเอง/ลงทะเบียนใหม่</div></div>
        <div class="kpi"><div class="label">${U.icon('logout')}ไม่ได้สแกนออก</div><div class="value">${missed}</div><div class="delta">เลย ${S.work.outDeadline || '21:00'} น. ยังไม่สแกนออก</div></div>
        <div class="kpi"><div class="label">${U.icon('shield')}ตรวจแล้ว</div><div class="value">${checked}<small> / ${scans.length}</small></div><div class="delta">${rejected ? `ไม่ผ่าน ${rejected} ครั้ง` : 'ไม่มีรายการไม่ผ่าน'}</div></div>
      </div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>วันที่</th><th>นิสิต</th><th>งาน / สถานที่</th><th>เข้างาน</th><th>ออกงาน</th><th>รวม</th><th>ตรวจสอบ</th></tr></thead>
        <tbody>${recs.map(r => `<tr>
          <td>${thShort(r.date)}</td>
          <td><b>${U.esc(fullName(r.userId))}</b><span class="sub">${posTh(r.kind === 'job' ? 'job' : r.position)}</span></td>
          <td>${U.esc(r.kind === 'job' ? r.title : T.locName(r.location))}</td>
          <td>${scanCell(r.in, r)}</td><td>${r.out ? scanCell(r.out, null, 'out', r) : S.missedOut(r) ? `<span class="badge tone-bad">ไม่ได้สแกนออก</span><button class="btn btn-ghost btn-sm mt-1" data-fixout="${r.id}">${U.icon('clock')} บันทึกเวลาออก</button>` : '<span class="muted">ยังไม่ออก</span>'}</td>
          <td>${r.out ? dur(recMinutes(r)) : '-'}</td>
          <td>${reviewBadges(r)}</td>
        </tr>`).join('') || '<tr><td colspan="7" class="muted">ไม่มีข้อมูลในช่วงนี้</td></tr>'}</tbody></table></div>`;
    const reload = () => { attF = { from: U.$('#af').value, to: U.$('#at').value, pos: U.$('#ap').value, st: U.$('#ast').value }; adminAttendance(main); };
    ['#af', '#at', '#ap', '#ast'].forEach(s => U.$(s).onchange = reload);
    const again = () => adminAttendance(main);
    main.querySelector('tbody').onclick = (e) => {
      const fx = e.target.closest('[data-fixout]');
      if (fx) return fixOutDialog(S.attendance().find(r => r.id === fx.dataset.fixout), again);
      const p = e.target.closest('[data-rev]'); if (!p) return;
      const q = scans.find(q => q.rec.id === p.dataset.rev && q.part === p.dataset.part); if (q) reviewQueue([q], again, 'ภาพขณะลงเวลา');
    };
    U.$('#revBtn').onclick = () => reviewQueue(pend, again, 'ตรวจภาพที่ค้าง');
    U.$('#sampleBtn').onclick = () => {
      const n = Math.min(auto.length, Math.max(5, Math.ceil(auto.length * 0.1)));
      const pick = auto.slice().sort(() => Math.random() - 0.5).slice(0, n);
      reviewQueue(pick, again, `สุ่มตรวจ ${n} จาก ${auto.length} ภาพ`);
    };
    U.$('#xlsxBtn').onclick = () => exportDialog();
  }
  /* แอดมินบันทึกเวลาออกแทน (นิสิตลืมสแกนออก/สแกนไม่ได้) */
  function fixOutDialog(rec, onDone) {
    if (!rec) return;
    const def = S.shiftDef(rec.shift || 'afternoon').end;
    const job = rec.kind === 'job' && S.jobs().find(j => j.id === rec.ref);
    const m = U.modal(`<div class="flex between mb-2"><h3 class="mb-0">บันทึกเวลาออกงานแทน</h3><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
      <p class="mb-2"><b>${U.esc(fullName(rec.userId))}</b> · ${thShort(rec.date)}<span class="sub">${U.esc(rec.kind === 'job' ? rec.title : T.locName(rec.location))} · เข้างาน ${T.timeOf(rec.in.ts)} น.</span></p>
      <form id="fxForm"><div class="field"><label for="fxT">เวลาออกงานจริง</label><input class="input" type="time" id="fxT" required value="${job ? job.end : def}"></div>
        <div class="field"><label for="fxN">หมายเหตุ</label><input class="input" id="fxN" maxlength="200" placeholder="เช่น ลืมสแกนออก ยืนยันกับหัวหน้าจุดแล้ว"></div>
        <button class="btn btn-block">${U.icon('check')} บันทึก และแจ้งนิสิต</button></form>`);
    U.$('#fxForm', m).onsubmit = (e) => { e.preventDefault(); try { S.fixCheckOut(rec.id, U.$('#fxT', m).value, U.$('#fxN', m).value); m.remove(); U.toast('บันทึกเวลาออกแล้ว'); onDone(); } catch (err) { U.toast(err.message, true); } };
  }
  const scanCell = (x, rec, part = 'in', r = rec) => `<span class="scan-cell">${x.photo ? `<img ${U.fsrc(x.photo)} data-rev="${r.id}" data-part="${part}" alt="" title="ดูและตรวจภาพ">` : `<span class="ph-mini">${U.icon('user')}</span>`}<span><b>${T.timeOf(x.ts)}</b>${rec ? lateBadge(rec) : ''}<small class="${x.inside === false ? 'warn-text' : 'muted'}">${x.via === 'admin' ? 'แอดมินบันทึกแทน' : ''}${x.geo ? '<b class="warn-text" title="' + U.esc(S.geoFlagText(x).join(' · ')) + '">⚠ ตำแหน่งน่าสงสัย</b> ' : ''}${x.inside === false ? 'นอกพื้นที่ ' : ''}${x.dist != null ? x.dist.toLocaleString() + ' ม.' : ''}</small></span></span>`;

  const ST_BADGE = { pending: '<span class="badge tone-warn">รอตรวจ</span>', rejected: '<span class="badge tone-bad">ไม่ผ่าน</span>', approved: '<span class="badge tone-good">ตรวจแล้ว ✓</span>', auto: '<span class="badge tone-good">ผ่าน</span>' };
  function reviewBadges(r) {
    const parts = [['in', 'เข้า'], ['out', 'ออก']].filter(([k]) => r[k]);
    const sts = parts.map(([k]) => S.scanState(r[k]));
    const via = (parts.some(([k]) => r[k].via === 'selfie') ? '<span class="badge tone-neutral" title="ถ่ายด้วยแอปกล้อง ไม่ใช่กล้องสด">เซลฟี</span>' : '') +
      (parts.some(([k]) => r[k].geo) ? ` <span class="badge tone-bad" title="${U.esc(parts.flatMap(([k]) => S.geoFlagText(r[k])).join(' · '))}">ตำแหน่งน่าสงสัย</span>` : '');
    const body = sts.every(x => x === sts[0]) ? ST_BADGE[sts[0]] : parts.map(([, t], i) => `<span class="sub">${t}: ${ST_BADGE[sts[i]]}</span>`).join('');
    return body + ' ' + via;
  }
  const REJECT_REASONS = ['ไม่ใช่นิสิตเจ้าของบัญชี', 'ถ่ายจากรูปภาพหรือหน้าจออื่น', 'มองไม่เห็นใบหน้าชัดเจน', 'ไม่ได้อยู่ที่จุดปฏิบัติงาน'];
  /* คิวตรวจภาพ: ใบหน้าอ้างอิง เทียบภาพลงเวลา → ผ่าน / ไม่ผ่าน (ต้องระบุเหตุผล) แล้วไปภาพถัดไป */
  function reviewQueue(list, onDone, heading) {
    let i = 0, changed = false;
    const m = U.modal('<div id="rq"></div>');
    const end = () => { m.remove(); if (changed) onDone(); };
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) { e.stopPropagation(); end(); } }, true);
    const show = () => {
      const el = U.$('#rq', m);
      if (i >= list.length) {
        el.innerHTML = `<div class="empty">${U.icon('checkc')}<p><b>ตรวจครบ ${list.length} ภาพแล้ว</b></p><button class="btn" data-close>ปิด</button></div>`; return;
      }
      const { rec, part } = list[i], x = rec[part], ref = S.faceRef(rec.userId), st = S.scanState(x);
      const why = (x.geo ? `<b>ตำแหน่งน่าสงสัย:</b> ${S.geoFlagText(x).join(' · ')} — ดูฉากหลังว่าอยู่ที่ศูนย์กีฬาจริง · ` : '') + (x.inside === false ? `สแกนนอกพื้นที่ (ห่าง ${(x.dist ?? '-').toLocaleString()} ม.) · ` : '') + (x.face?.enrolled ? 'ลงทะเบียนใบหน้าครั้งแรก — ตรวจว่าเป็นเจ้าของบัญชีจริง' : x.face?.matched === false ? `ใบหน้าไม่ตรงกับที่ลงทะเบียน (ความต่าง ${x.face.distance})` : x.face?.matched == null ? 'นิสิตส่งภาพให้แอดมินตรวจเอง' : `ระบบตรวจผ่าน (ความต่าง ${x.face.distance ?? '-'})`);
      el.innerHTML = `<div class="flex between mb-2"><div><b>${U.esc(heading)}</b> <span class="muted small">${list.length > 1 ? `ภาพที่ ${i + 1} / ${list.length}` : ''}</span></div><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div>
        <p class="mb-2"><b>${U.esc(fullName(rec.userId))}</b> · ${part === 'in' ? 'เข้างาน' : 'ออกงาน'} ${thShort(rec.date)} ${T.timeOf(x.ts)} น.<span class="sub">${U.esc(rec.kind === 'job' ? rec.title : T.locName(rec.location))} · ${x.inside === false ? '<span class="warn-text">นอกพื้นที่ ' + (x.dist ?? '-').toLocaleString() + ' ม.</span>' : 'ในพื้นที่ ' + (x.dist ?? '-') + ' ม.'} · ${x.via === 'selfie' ? 'ถ่ายเซลฟี' : x.via === 'live' ? 'กล้องสด' : 'ไม่ระบุวิธี'}</span></p>
        <div class="rev-pair">
          <figure>${ref?.photo && !x.face?.enrolled ? `<img ${U.fsrc(ref.photo)} alt="">` : `<span class="ph-mini">${U.icon('user')}</span>`}<figcaption>ใบหน้าที่ลงทะเบียน${x.face?.enrolled ? ' (ภาพนี้คือครั้งแรก)' : ref ? '' : ' (ยังไม่มี)'}</figcaption></figure>
          <figure>${x.photo ? `<img ${U.fsrc(x.photo)} alt="">` : `<span class="ph-mini">${U.icon('user')}</span>`}<figcaption>ภาพขณะลงเวลา</figcaption></figure>
        </div>
        <div class="notice tone-${st === 'pending' ? 'warn' : 'neutral'} small mt-2">${U.icon('eye')}<span>${why}${x.review ? `<br>ตรวจแล้ว: <b>${x.review.ok ? 'ผ่าน' : 'ไม่ผ่าน'}</b>${x.review.note ? ' — ' + U.esc(x.review.note) : ''} (${U.esc(fullName(x.review.by))}, ${U.fmtDateTime(x.review.ts)})` : ''}</span></div>
        <div class="checklist small muted mt-2">ดูว่า: เป็นคนเดียวกัน · ถ่ายจริงไม่ใช่ถ่ายจากรูป/จออื่น (ขอบจอ แสงสะท้อน ภาพเบลอเป็นลายเส้น) · ฉากหลังเป็นศูนย์กีฬา</div>
        <div id="rqBad" hidden class="mt-2"><div class="chips">${REJECT_REASONS.map(t => `<button class="chip" type="button" data-reason="${t}">${t}</button>`).join('')}</div>
          <input class="input mt-2" id="rqNote" maxlength="200" placeholder="เหตุผลที่ไม่ผ่าน (นิสิตจะเห็นข้อความนี้)"><button class="btn btn-block mt-2" id="rqReject">ยืนยันไม่ผ่าน และแจ้งนิสิต</button></div>
        <div class="flex mt-2" id="rqAct"><button class="btn btn-ghost" id="rqNo">${U.icon('x')} ไม่ผ่าน</button><button class="btn" id="rqOk">${U.icon('check')} ผ่าน</button>${list.length > 1 ? '<button class="btn btn-ghost" id="rqSkip">ข้าม</button>' : ''}</div>`;
      const next = () => { i++; show(); };
      const save = (ok, note) => { try { S.reviewScan(rec.id, part, ok, note); changed = true; U.toast(ok ? 'บันทึก: ผ่าน' : 'บันทึก: ไม่ผ่าน — แจ้งนิสิตแล้ว'); next(); } catch (e) { U.toast(e.message, true); } };
      U.$('#rqOk', el).onclick = () => save(true, '');
      if (U.$('#rqSkip', el)) U.$('#rqSkip', el).onclick = next;
      U.$('#rqNo', el).onclick = () => { U.$('#rqBad', el).hidden = false; U.$('#rqAct', el).hidden = true; U.$('#rqNote', el).focus(); };
      U.$('#rqBad', el).onclick = (e) => { const c = e.target.closest('[data-reason]'); if (c) U.$('#rqNote', el).value = c.dataset.reason; };
      U.$('#rqReject', el).onclick = () => { const n = U.$('#rqNote', el).value.trim(); if (!n) return U.toast('เลือกหรือพิมพ์เหตุผล', true); save(false, n); };
    };
    show();
  }

  const xlScan = (x) => ({ rejected: 'ไม่ผ่านการตรวจ', pending: 'รอตรวจภาพ' })[S.scanState(x)] || 'สแกนหน้า ✓';
  function exportDialog() {
    const m = U.modal(`<div class="flex between mb-2"><h3 class="mb-0">ส่งออกใบลงเวลาปฏิบัติงาน</h3><button class="btn btn-ghost btn-icon btn-sm" data-close>${U.icon('x')}</button></div>
      <form id="xf">
        <div class="form-grid">
          <div class="field"><label for="xfrom">ตั้งแต่วันที่</label><input class="input" type="date" id="xfrom" name="from" value="${attF.from}" required></div>
          <div class="field"><label for="xto">ถึงวันที่</label><input class="input" type="date" id="xto" name="to" value="${attF.to}" required></div>
        </div>
        <div class="field"><span class="label">ฝ่าย (1 ชีตต่อ 1 ฝ่าย)</span><div class="checks">${POSITIONS.map(p => `<label><input type="checkbox" name="pos" value="${p.id}" checked>${p.th} (${p.en})</label>`).join('')}<label><input type="checkbox" name="pos" value="job" checked>งานเพิ่มเติม</label></div></div>
        <div class="checks mb-2" style="grid-template-columns:1fr"><label><input type="checkbox" name="workOnly" checked> แสดงเฉพาะวันทำงาน (ตามตั้งค่า)</label></div>
        <p class="small muted">รูปแบบตามใบลงชื่อปฏิบัติงาน: ลำดับที่ · ชื่อ-สกุล · ลงนาม · เวลามา · ลงนาม · เวลากลับ · รวมเวลา · รวมผู้ปฏิบัติงาน พร้อมช่องลงชื่อผู้ตรวจ (${U.esc(S.work.signerTitle)})</p>
        <button class="btn btn-block" id="xgo">${U.icon('download')} ดาวน์โหลดไฟล์ .xlsx</button>
      </form>`);
    U.$('#xf', m).onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      const pos = U.$$('input[name=pos]:checked', f).map(i => i.value);
      if (!pos.length) return U.toast('เลือกอย่างน้อย 1 ฝ่าย', true);
      if (f.to.value < f.from.value) return U.toast('ช่วงวันที่ไม่ถูกต้อง', true);
      const b = U.$('#xgo', m); b.disabled = true; b.textContent = 'กำลังสร้างไฟล์…';
      try { await exportTimesheet(f.from.value, f.to.value, pos, f.workOnly.checked); m.remove(); U.toast('ดาวน์โหลดใบลงเวลาแล้ว'); }
      catch (err) { U.toast(err.message, true); b.disabled = false; b.textContent = 'ลองอีกครั้ง'; }
    };
  }

  /* ใบลงชื่อปฏิบัติงานแบบเดียวกับแบบฟอร์มกระดาษของศูนย์ฯ — ใช้ ExcelJS (โหลดเฉพาะตอนส่งออก) */
  async function exportTimesheet(from, to, positions, workOnly) {
    await loadScript('https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js');
    const SHEET = { reception: 'Reception', trainer: 'Trainer', lifeguard: 'Lifeguard', firstaid: 'First Aid', job: 'งานเพิ่มเติม' };
    const wb = new ExcelJS.Workbook();
    wb.creator = 'ศูนย์กีฬาสิรินธร'; wb.created = new Date();
    const dates = [];
    for (let d = from; d <= to; d = T.dateKey(Date.parse(d + 'T12:00:00+07:00') + 864e5)) if (!workOnly || S.isWorkDay(d)) dates.push(d);
    const today = T.dateKey();
    const font = (o = {}) => Object.assign({ name: 'TH SarabunPSK', size: 14 }, o);
    const thin = { style: 'thin', color: { argb: 'FF000000' } };
    const box = { top: thin, left: thin, bottom: thin, right: thin };
    const dayTitle = (d) => `วันที่ ${+d.slice(8)} ${T.thDate(d, { month: 'long' })} พ.ศ. ${+d.slice(0, 4) + 543}`;

    /* 1 วัน = 1 หน้า A4 (ขึ้นหน้าใหม่ทุกวัน) แต่ละหน้ามีหัวกระดาษ วันที่ หัวตาราง และช่องลงชื่อผู้ตรวจของวันนั้น
       ถ้ารายชื่อเกิน 1 หน้า (PER_PAGE แถว) แบ่งต่อหน้าถัดไปพร้อมหัวตารางซ้ำ ช่องลงชื่ออยู่หน้าสุดท้ายของวันนั้น */
    const PER_PAGE = 26, MIN_ROWS = 6;
    positions.forEach(pos => {
      const ws = wb.addWorksheet(SHEET[pos], { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: .4, right: .4, top: .5, bottom: .5, header: .2, footer: .2 } } });
      ws.headerFooter.oddFooter = '&L&"TH SarabunPSK"&12' + SHEET[pos] + '&R&"TH SarabunPSK"&12หน้า &P / &N';
      ws.columns = [8, 26, 9, 9, 9, 9, 8, 12].map(width => ({ width }));
      let row = 1;
      const header = (d, part, parts) => {
        ws.mergeCells(row, 1, row, 8); ws.getCell(row, 1).value = `บัญชีลงเวลาปฏิบัติงาน (นิสิตช่วยงาน) ${SHEET[pos]}`;
        ws.getRow(row).height = 24; row++;
        ws.mergeCells(row, 1, row, 8); ws.getCell(row, 1).value = dayTitle(d) + (parts > 1 ? `  (แผ่นที่ ${part}/${parts})` : '');
        ws.getRow(row).height = 22; row++;
        [row - 2, row - 1].forEach(r => { const c = ws.getCell(r, 1); c.font = font({ size: 16, bold: true }); c.alignment = { horizontal: 'center', vertical: 'middle' }; });
        const head = ws.getRow(row);
        head.values = ['ลำดับที่', 'ชื่อ - สกุล', 'ลงนาม', 'เวลามา', 'ลงนาม', 'เวลากลับ', 'รวม\nเวลา', 'รวม\nผู้ปฏิบัติงาน'];
        head.height = 36;
        head.eachCell(c => { c.font = font({ bold: true }); c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; c.border = box; });
        row++;
      };
      const signature = () => {
        row += 1;
        ws.getCell(row, 5).value = 'ลงชื่อ'; ws.getCell(row, 5).alignment = { horizontal: 'right' };
        ws.mergeCells(row, 6, row, 7); ws.getCell(row, 6).border = { bottom: { style: 'dotted' } };
        ws.getCell(row, 8).value = 'ผู้ตรวจ';
        row += 1;
        ws.mergeCells(row, 5, row, 8); ws.getCell(row, 5).value = '(.................................................)'; ws.getCell(row, 5).alignment = { horizontal: 'center' };
        row += 1;
        ws.mergeCells(row, 5, row, 8); ws.getCell(row, 5).value = S.work.signerTitle; ws.getCell(row, 5).alignment = { horizontal: 'center' };
        for (let r = row - 2; r <= row; r++) ws.getRow(r).eachCell(c => { c.font = font(); });
      };
      dates.forEach((d, di) => {
        // รายชื่อ: คนที่มีเวรตามตาราง (ยืนยันแล้ว) + คนที่สแกนเข้างานจริง
        const recs = S.attendance().filter(r => r.date === d && (pos === 'job' ? r.kind === 'job' : r.kind === 'shift' && r.position === pos));
        const roster = S.roster(d.slice(0, 7));
        const sched = pos === 'job' ? [] : (roster && roster.status === 'confirmed' ? roster.shifts.filter(s => s.date === d && s.position === pos && s.userId) : []);
        const people = [];
        sched.slice().sort(byShift).forEach(s => { if (!people.some(p => p.userId === s.userId)) people.push({ userId: s.userId, sh: S.shiftDef(s).name, rec: recs.find(r => r.userId === s.userId) }); });
        recs.forEach(r => { if (!people.some(p => p.userId === r.userId && (pos !== 'job' || p.rec === r))) people.push({ userId: r.userId, sh: pos === 'job' ? '' : S.shiftDef(r.shift || 'afternoon').name, rec: r }); });
        const n = Math.max(MIN_ROWS, people.length), parts = Math.ceil(n / PER_PAGE);
        const worked = people.filter(p => p.rec).length;
        for (let part = 1; part <= parts; part++) {
          header(d, part, parts);
          const first = row, from_ = (part - 1) * PER_PAGE, to_ = Math.min(n, part * PER_PAGE);
          for (let i = from_; i < to_; i++) {
            const p = people[i], r = ws.getRow(row), rec = p?.rec;
            const late = rec ? S.lateMinutes(rec) : 0;
            const absent = p && !rec && d < today;
            r.values = [i + 1, p ? fullName(p.userId) + (pos === 'job' && rec ? ` (${rec.title})` : p.sh ? ` (${p.sh})` : '') : '',
              rec ? xlScan(rec.in) : '', rec ? T.timeOf(rec.in.ts) : (absent ? 'ขาดงาน' : ''),
              rec?.out ? xlScan(rec.out) : S.missedOut(rec) ? 'ไม่ได้สแกนออก' : '', rec?.out ? T.timeOf(rec.out.ts) : '',
              rec?.out ? dur(recMinutes(rec)) : '', null];
            r.height = 20;
            for (let c = 1; c <= 8; c++) {
              const cell = r.getCell(c);
              cell.border = box; cell.font = font(); cell.alignment = { horizontal: c === 2 ? 'left' : 'center', vertical: 'middle' };
            }
            [[3, rec?.in], [5, rec?.out]].forEach(([c, x]) => {
              const st = x ? S.scanState(x) : null;
              r.getCell(c).font = font({ size: 11, color: { argb: st === 'rejected' ? 'FFC00000' : st === 'pending' ? 'FFB45309' : 'FF0F8F66' } });
              if (st === 'rejected') r.getCell(c).note = 'ไม่ผ่าน: ' + x.review.note;
            });
            if (late) { r.getCell(4).font = font({ color: { argb: 'FFC00000' }, bold: true }); r.getCell(4).note = `มาสาย ${late} นาที`; }
            if (absent) r.getCell(4).font = font({ color: { argb: 'FFC00000' } });
            if (S.missedOut(rec)) r.getCell(5).font = font({ size: 11, color: { argb: 'FFC00000' } });
            if (rec?.out?.via === 'admin') r.getCell(6).note = 'แอดมินบันทึกแทน' + (rec.out.review?.note ? ': ' + rec.out.review.note : '');
            [[4, rec?.in], [6, rec?.out]].forEach(([c, x]) => { if (x && x.geo) r.getCell(c).note = (r.getCell(c).note ? r.getCell(c).note + ' / ' : '') + 'ตำแหน่งน่าสงสัย: ' + S.geoFlagText(x).join(', '); });
            if (rec && (rec.in.inside === false)) r.getCell(4).note = (r.getCell(4).note ? r.getCell(4).note + ' / ' : '') + `นอกพื้นที่ ${rec.in.dist} ม.`;
            row++;
          }
          ws.mergeCells(first, 8, row - 1, 8);
          const tot = ws.getCell(first, 8);
          tot.value = part === parts && worked ? `${worked} คน` : '';
          tot.font = font({ bold: true }); tot.alignment = { horizontal: 'center', vertical: 'middle' }; tot.border = box;
          if (part === parts) signature();
          const last = di === dates.length - 1 && part === parts;
          if (!last) { ws.getRow(row).addPageBreak(); row++; }   // ขึ้นหน้าใหม่
        }
      });
      ws.views = [{ state: 'frozen', ySplit: 0 }];
    });
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `ใบลงเวลานิสิตช่วยงาน_${from}_${to}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------- แอดมิน: ใบประกาศ ---------- */
  function adminCerts(main) {
    const c = S.certSettings;
    const pending = S.exits().filter(e => e.status === 'pending');
    const sample = { no: 'SSC 000/2569', name: 'นางสาวตัวอย่าง ใจดี', position: 'reception', from: T.dateKey(Date.now() - 200 * 864e5), to: T.dateKey(), hours: 312, issuedAt: Date.now(), signer: { name: c.directorName, title: c.directorTitle, signature: c.signature } };
    main.innerHTML = `
      <div class="admin-head"><div><h2>สิ้นสุดการทำงาน & ใบประกาศนียบัตร</h2><span class="muted small">อนุมัติคำขอแจ้งสิ้นสุดการทำงาน แล้วระบบออกใบประกาศพร้อมลายเซ็นอิเล็กทรอนิกส์ ส่งให้ในระบบและอีเมล</span></div></div>
      <div class="dash-grid">
        <div class="span-7 grid" style="align-content:start">
          <div class="card"><h3>คำขอแจ้งสิ้นสุดการทำงาน ${pending.length ? `<span class="dot-count static">${pending.length}</span>` : ''}</h3>
            ${pending.map(e => `<div class="exit-item">
              <div><b>${U.esc(fullName(e.userId))}</b> <span class="muted small">ฝ่าย${posTh(S.posOfUser(e.userId))}</span><br>
              <span class="small">วันสุดท้าย ${thLong(e.lastDay)} · ส่งเมื่อ ${U.fmtDateTime(e.ts)}</span><br><span class="small muted">“${U.esc(e.reason)}”</span></div>
              <div class="flex"><button class="btn btn-sm" data-approve="${e.id}">${U.icon('award')} อนุมัติ & ออกใบประกาศ</button><button class="btn btn-ghost btn-sm" data-reject="${e.id}">ไม่อนุมัติ</button></div>
            </div>`).join('') || '<p class="muted mb-0">ไม่มีคำขอที่รออนุมัติ</p>'}
          </div>
          <div class="card"><h3>ใบประกาศที่ออกแล้ว</h3>
            <div class="table-wrap" style="border:0"><table class="table compact"><thead><tr><th>เลขที่</th><th>ชื่อ</th><th>ฝ่าย</th><th>ชั่วโมง</th><th>วันที่ออก</th><th></th></tr></thead>
            <tbody>${S.certs().map(x => `<tr><td>${x.no}</td><td>${U.esc(x.name)}</td><td>${posTh(x.position)}</td><td>${x.hours}</td><td>${U.fmtDateTime(x.issuedAt)}</td><td><a class="btn btn-ghost btn-sm" href="#/certificate/${x.id}">ดู</a></td></tr>`).join('') || '<tr><td colspan="6" class="muted">ยังไม่มี</td></tr>'}</tbody></table></div>
          </div>
          <div class="card"><h3>ตัวอย่างใบประกาศ</h3><div class="cert-wrap">${certHtml(sample, true)}</div></div>
        </div>
        <div class="span-5">
          <div class="card card-shadow" style="position:sticky;top:88px">
            <h3>ลายเซ็นผู้อำนวยการ</h3>
            <div class="sig-box">${c.signature ? `<img ${U.fsrc(c.signature)} alt="ลายเซ็น">` : `<span class="muted small">${U.icon('edit')} ยังไม่มีลายเซ็น</span>`}</div>
            <form id="certForm">
              <div class="field"><label class="btn btn-soft btn-sm" style="justify-self:start">${U.icon('upload')} อัปโหลดลายเซ็น (PNG/JPG)<input type="file" id="sigFile" accept="image/png,image/jpeg" hidden></label>
                <span class="hint">แนะนำ: เซ็นบนกระดาษขาวด้วยปากกาสีน้ำเงินเข้ม/ดำ แล้วถ่ายหรือสแกน ระบบลบพื้นหลังสีขาวให้อัตโนมัติ</span></div>
              ${c.signature ? `<button type="button" class="btn btn-ghost btn-sm mb-2" id="sigDel">${U.icon('trash')} ลบลายเซ็น</button>` : ''}
              <div class="field"><label for="dn">ชื่อผู้อำนวยการ (สำหรับพิมพ์ใต้ลายเซ็น)</label><input class="input" id="dn" name="directorName" value="${U.esc(c.directorName)}" placeholder="เช่น ผู้ช่วยศาสตราจารย์ ดร. ..."></div>
              <div class="field"><label for="dt">ตำแหน่ง</label><input class="input" id="dt" name="directorTitle" value="${U.esc(c.directorTitle)}"></div>
              <div class="checks mb-2" style="grid-template-columns:1fr"><label><input type="checkbox" name="autoIssue" ${c.autoIssue ? 'checked' : ''}> ออกใบประกาศอัตโนมัติทันทีเมื่อนิสิตแจ้งสิ้นสุดการทำงาน (ไม่ต้องรออนุมัติ)</label></div>
              <button class="btn btn-block">บันทึก</button>
            </form>
            <p class="small muted mt-2 mb-0">${U.icon('shield')} ลายเซ็นจะถูกฝังลงในใบประกาศ ณ เวลาที่ออก การเปลี่ยนลายเซ็นภายหลังจะไม่กระทบใบที่ออกไปแล้ว</p>
          </div>
        </div>
      </div>`;
    main.onclick = (e) => {
      const a = e.target.closest('[data-approve]'), r = e.target.closest('[data-reject]');
      try {
        if (a && confirm('อนุมัติสิ้นสุดการทำงานและออกใบประกาศ? ระบบจะลบเวรหลังวันสุดท้าย และส่งใบประกาศทางระบบ + อีเมล')) { const cert = S.approveExit(a.dataset.approve); U.toast(`ออกใบประกาศ ${cert.no} แล้ว`); adminCerts(main); }
        if (r) { const note = prompt('เหตุผลที่ไม่อนุมัติ (แจ้งนิสิต)'); if (note !== null) { S.rejectExit(r.dataset.reject, note); adminCerts(main); } }
      } catch (err) { U.toast(err.message, true); }
    };
    U.$('#sigFile').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try { S.saveCertSettings({ signature: await cleanSignature(file) }); U.toast('อัปโหลดลายเซ็นแล้ว'); adminCerts(main); }
      catch (err) { U.toast(err.message, true); }
    };
    U.$('#sigDel') && (U.$('#sigDel').onclick = () => { if (confirm('ลบลายเซ็น?')) { S.saveCertSettings({ signature: null }); adminCerts(main); } });
    U.$('#certForm').onsubmit = (e) => { e.preventDefault(); const f = e.target; S.saveCertSettings({ directorName: f.directorName.value.trim(), directorTitle: f.directorTitle.value.trim(), autoIssue: f.autoIssue.checked }); U.toast('บันทึกแล้ว'); adminCerts(main); };
  }
  /* ย่อขนาด + ลบพื้นหลังขาว → PNG โปร่งใส */
  function cleanSignature(file) {
    return new Promise((resolve, reject) => {
      if (file.size > 8 * 1024 * 1024) return reject(new Error('ไฟล์ใหญ่เกิน 8 MB'));
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const sc = Math.min(1, 700 / img.width), c = document.createElement('canvas');
        c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
        const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
        for (let i = 0; i < p.length; i += 4) {
          const l = (p[i] + p[i + 1] + p[i + 2]) / 3;
          if (l > 200) p[i + 3] = 0; else if (l > 150) p[i + 3] = Math.round((200 - l) / 50 * p[i + 3]);
        }
        x.putImageData(d, 0, 0);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('อ่านไฟล์รูปไม่สำเร็จ'));
      img.src = url;
    });
  }

  /* ---------- แอดมิน: อีเมล/แจ้งเตือนที่ส่ง ---------- */
  function adminOutbox(main) {
    const list = S.outbox();
    const stLabel = { queued: 'รอส่ง', sent: 'ส่งแล้ว', failed: 'ส่งไม่สำเร็จ' };
    const kinds = { daily: 'แจ้งเวรประจำวัน', roster: 'ตารางเวร', job: 'งานเพิ่มเติม', cert: 'ใบประกาศ', swap: 'แลกเวร', officer: 'บัญชีเจ้าหน้าที่' };
    main.innerHTML = `
      <div class="admin-head"><div><h2>อีเมลแจ้งเตือน</h2><span class="muted small">บันทึกอีเมลที่ระบบส่ง (${list.length} ฉบับ) · แจ้งเวรประจำวันส่งทุกวันเวลา ${S.work.reminderTime} น.</span></div></div>
      ${S.mode === 'local' ? `<div class="notice tone-warn mb-2">${U.icon('alert')}<span>โหมดสาธิต: ระบบบันทึกอีเมลไว้ในรายการนี้แต่ไม่ได้ส่งออกจริง — โหมดจริง (Apps Script) ส่งด้วย Gmail ของบัญชีที่ deploy</span></div>` : `<div class="notice tone-info mb-2">${U.icon('send')}<span>ส่งจริงด้วย Gmail ของบัญชีที่ deploy ระบบ · สถานะ “queued” = รอส่ง (เกินโควตารายวันจะส่งต่อรอบถัดไปอัตโนมัติ)</span></div>`}
      <div class="table-wrap"><table class="table"><thead><tr><th>เวลา</th><th>ถึง</th><th>ประเภท</th><th>หัวเรื่อง</th><th></th></tr></thead>
      <tbody>${list.slice(0, 200).map(m => `<tr><td>${U.fmtDateTime(m.ts)}</td><td>${U.esc(m.toName)}<span class="sub">${U.esc(m.to)}</span></td><td><span class="badge tone-info">${kinds[m.kind] || m.kind}</span></td><td style="white-space:normal;min-width:240px">${U.esc(m.subject)}</td><td><button class="btn btn-ghost btn-sm" data-mail="${m.id}">อ่าน</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">ยังไม่มีอีเมล</td></tr>'}</tbody></table></div>`;
    main.querySelector('tbody').onclick = (e) => {
      const b = e.target.closest('[data-mail]'); if (!b) return;
      const m = list.find(x => x.id === b.dataset.mail);
      U.modal(`<div class="flex between mb-2"><b>${U.esc(m.subject)}</b><button class="btn btn-ghost btn-icon btn-sm" data-close>${U.icon('x')}</button></div>
        <p class="small muted">ถึง: ${U.esc(m.toName)} &lt;${U.esc(m.to)}&gt; · ${U.fmtDateTime(m.ts)} · ${stLabel[m.status] || m.status}${m.error ? ' — ' + U.esc(m.error) : ''}</p>
        <iframe class="mail-frame" title="ตัวอย่างอีเมล" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`);
      // แสดงอีเมล HTML แบบเดียวกับที่ผู้รับเห็น (iframe แยก ไม่ให้ style ปนกับหน้าเว็บ)
      const fr = document.querySelector('.mail-frame');
      fr.srcdoc = '<base target="_blank">' + S.emailHtml(m, location.href.split('#')[0]);
      fr.onload = () => { try { fr.style.height = fr.contentDocument.body.scrollHeight + 20 + 'px'; } catch (e) {} };
    };
  }

  /* ---------- แอดมิน: ตั้งค่างาน ---------- */
  function adminWorkSettings(main) {
    const w = S.work;
    const days = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
    const staff = S.apps().filter(a => a.status === 'passed');
    main.innerHTML = `
      <div class="admin-head"><div><h2>ตั้งค่างานนิสิตช่วยงาน</h2></div></div>
      <form id="wsForm" class="dash-grid">
        <div class="card span-6">
          <h3>วันและเวลาทำงาน</h3>
          <span class="label">กะทำงาน</span>
          <p class="small muted mb-1">ติ๊กวันทำงานแยกแต่ละกะ เช่น วันอาทิตย์มีแต่กะเช้า — จัดเวรอัตโนมัติจะจัดเฉพาะกะที่ทำงานในวันนั้น</p>
          <div class="table-wrap mb-2" style="border:0"><table class="table compact"><thead><tr><th>กะ</th><th>เริ่มงาน</th><th>เลิกงาน</th><th>นับว่ามาสายหลัง</th></tr></thead>
          <tbody>${w.shifts.map(d => `<tr><td>${SH_TAG(d.id)} <b>${d.name}</b></td>
            <td><input class="input" type="time" name="sh-${d.id}-start" value="${d.start}" aria-label="${d.name} เริ่มงาน" required></td>
            <td><input class="input" type="time" name="sh-${d.id}-end" value="${d.end}" aria-label="${d.name} เลิกงาน" required></td>
            <td><input class="input" type="time" name="sh-${d.id}-late" value="${d.late}" aria-label="${d.name} นับว่ามาสายหลัง" required></td></tr>
            <tr class="shd-row"><td colspan="4"><div class="shd-days" role="group" aria-label="วันทำงาน${d.name}"><span class="small muted">วันทำงาน${d.name}</span>${[1, 2, 3, 4, 5, 6, 0].map(i => `<label class="shd-day ${i === 0 || i === 6 ? 'we' : ''}"><input type="checkbox" name="shd-${d.id}" value="${i}" ${S.shiftDays(d).includes(i) ? 'checked' : ''}><span title="${days[i]}">${['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'][i]}</span></label>`).join('')}</div></td></tr>`).join('')}</tbody></table></div>
          <div class="form-grid">
            <div class="field"><label for="ws4">ส่งแจ้งเตือนเวรประจำวัน</label><input class="input" type="time" id="ws4" name="reminderTime" value="${w.reminderTime}"></div>
          </div>
        </div>
        <div class="card span-6">
          <h3>พื้นที่ลงเวลา (GPS)</h3>
          ${window.GeoPick.html(w)}
          <div class="checks mb-2" style="grid-template-columns:1fr"><label><input type="checkbox" name="allowOutside" ${w.allowOutside ? 'checked' : ''}> อนุญาตลงเวลานอกพื้นที่ (บันทึกว่า “นอกพื้นที่”) — ปิดเมื่อใช้งานจริง</label></div>
          <div class="field"><label for="od">ปิดสแกนออกงานเวลา</label><input class="input" type="time" id="od" name="outDeadline" value="${w.outDeadline || '21:00'}" required><span class="hint">หลังเวลานี้ ใครยังไม่สแกนออก ระบบบันทึกว่า “ไม่ได้สแกนออก” (แอดมินบันทึกเวลาออกแทนได้ที่หน้าลงเวลาปฏิบัติงาน)</span></div>
          <h3>การยืนยันใบหน้า</h3>
          <div class="field"><label for="ft">ความเข้มงวด (ค่าความต่างสูงสุด)</label><input class="input" type="number" step="0.05" min="0.3" max="0.7" id="ft" name="faceThreshold" value="${w.faceThreshold}"><span class="hint">น้อย = เข้มงวด (แนะนำ 0.45–0.55)</span></div>
          <h3>ใบลงเวลา (Excel)</h3>
          <div class="field"><label for="sg">ตำแหน่งผู้ตรวจ</label><input class="input" id="sg" name="signerTitle" value="${U.esc(w.signerTitle)}"></div>
        </div>
        <div class="card span-12"><div class="flex between mb-1"><h3 class="mb-0">จำนวนคนต่อวัน แยกฝ่าย แยกกะ</h3><span class="small muted">ใช้ตอนจัดเวรอัตโนมัติ · 1 คนทำได้ 1 กะต่อวัน</span></div>
          <p class="small muted">กด + / − หรือพิมพ์จำนวนคนของแต่ละจุดในแต่ละกะ · เพิ่มจุดให้ฝ่ายได้ที่ “+ เพิ่มจุดปฏิบัติงาน” · กะไหนทำงานวันไหน ตั้งที่ตาราง “กะทำงาน” ด้านบน (เช่น วันอาทิตย์มีแต่กะเช้า)</p>
          <div id="stTable"></div>
          <div class="checks mt-2" style="grid-template-columns:1fr"><label><input type="checkbox" name="sunMorningCovers" ${w.sunMorningCovers !== false ? 'checked' : ''}> วันอาทิตย์ ฝ่ายธุรการมีกะเช้าเฉพาะที่ฟิตเนส และกะบ่ายที่ฟิตเนสไม่ต้องเพิ่มคน (จุดอื่นมีกะบ่ายตามปกติ)</label></div></div>
        <div class="span-12"><button class="btn">บันทึกการตั้งค่า</button></div>
      </form>
      <div class="card mt-3"><h3>ใบหน้าที่ลงทะเบียน</h3>
        <p class="small muted">นิสิตลงทะเบียนใบหน้าเองที่หน้าโปรไฟล์ (ระบบเด้งเตือนหลังเข้าระบบ) · ตรวจว่าเป็นเจ้าของบัญชีจริงแล้วกด <b>ยืนยัน</b> · <b>รีเซ็ต</b> = ลบใบหน้าเดิมให้นิสิตลงทะเบียนใหม่ · ลงทะเบียนแล้ว ${staff.filter(a => S.faceRef(a.userId)).length} / ${staff.length} คน</p>
        <div class="table-wrap" style="border:0"><table class="table compact"><thead><tr><th>นิสิต</th><th>ฝ่าย</th><th>สถานะ</th><th></th></tr></thead>
        <tbody>${staff.map(a => { const f = S.faceRef(a.userId); return `<tr><td>${U.esc(a.profile.fullName)}</td><td>${posTh(a.resultPosition || a.profile.position1)}</td><td>${f ? `<span class="scan-cell"><img ${U.fsrc(f.photo)} alt="" data-face="${a.userId}" title="ดูภาพ">ลงทะเบียน ${U.fmtDateTime(f.ts)}</span> ${S.faceState(a.userId) === 'pending' ? '<span class="badge tone-warn">รอยืนยัน</span>' : '<span class="badge tone-good">ยืนยันแล้ว</span>'}` : '<span class="badge tone-neutral">ยังไม่ลงทะเบียน</span>'}</td><td class="nowrap">${f && S.faceState(a.userId) === 'pending' ? `<button class="btn btn-sm" data-faceok="${a.userId}">ยืนยัน</button> ` : ''}${f ? `<button class="btn btn-ghost btn-sm" data-reset="${a.userId}">รีเซ็ต</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
      </div>`;
    window.GeoPick.bind(U.$('#wsForm'), getPosition);
    const stModel = staffModel(), wsF = U.$('#wsForm');
    const stTable = staffTable(U.$('#stTable'), stModel, { dayOn: (id, wd) => !!wsF.querySelector(`input[name="shd-${id}"][value="${wd}"]`)?.checked });
    wsF.addEventListener('change', (e) => { if (e.target.name && e.target.name.startsWith('shd-')) stTable.render(); });   // ติ๊กวันทำงานของกะ → หัวตาราง/ยอดสูงสุดต่อวันเปลี่ยนตาม
    main.querySelector('tbody').closest('.card') && main.addEventListener('click', (e) => {
      const r = e.target.closest('[data-reset]'), ok = e.target.closest('[data-faceok]'), ph = e.target.closest('[data-face]');
      if (r && confirm('รีเซ็ตใบหน้า? นิสิตต้องลงทะเบียนใบหน้าใหม่ที่หน้าโปรไฟล์ก่อนสแกนครั้งถัดไป')) { S.resetFace(r.dataset.reset); adminWorkSettings(main); }
      if (ok) { try { S.reviewFace(ok.dataset.faceok, true); U.toast('ยืนยันใบหน้าแล้ว'); adminWorkSettings(main); } catch (err) { U.toast(err.message, true); } }
      if (ph) { const f = S.faceRef(ph.dataset.face); U.modal(`<div class="flex between mb-2"><b>${U.esc(fullName(ph.dataset.face))}</b><button class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${U.icon('x')}</button></div><img ${U.fsrc(f.photo)} alt="" style="width:100%;border-radius:12px"><p class="small muted mt-1 mb-0">ลงทะเบียน ${U.fmtDateTime(f.ts)}</p>`); }
    });
    U.$('#wsForm').onsubmit = (e) => {
      e.preventDefault(); const f = e.target;
      const shifts = S.shiftDefs().map(d => ({ id: d.id, name: d.name, start: f[`sh-${d.id}-start`].value, end: f[`sh-${d.id}-end`].value, late: f[`sh-${d.id}-late`].value, days: U.$$(`input[name="shd-${d.id}"]:checked`, f).map(i => +i.value) }));
      if (!shifts.some(d => d.days.length)) return U.toast('กรุณาเลือกวันทำงานอย่างน้อย 1 วัน', true);
      const bad = shifts.find(d => !d.start || !d.end || d.end <= d.start || !d.late);
      if (bad) return U.toast(`${bad.name}: เวลาเลิกงานต้องหลังเวลาเริ่มงาน`, true);
      const lat = parseFloat(f.lat.value), lng = parseFloat(f.lng.value);
      if (!isFinite(lat) || !isFinite(lng)) return U.toast('พิกัดไม่ถูกต้อง', true);
      S.saveWorkSettings({
        shifts,
        reminderTime: f.reminderTime.value, ...staffValue(stModel), geo: { lat, lng, radius: +f.radius.value },
        sunMorningCovers: f.sunMorningCovers.checked, allowOutside: f.allowOutside.checked, faceThreshold: +f.faceThreshold.value, outDeadline: f.outDeadline.value || '21:00', signerTitle: f.signerTitle.value.trim()
      });
      U.toast('บันทึกการตั้งค่าแล้ว — ตารางเวรที่สร้างใหม่จะใช้ค่านี้');
    };
  }

  /* ---------- หน้าแจ้งเตือน (ทุกบทบาท) + กระดิ่งบนหัวเว็บ ---------- */
  function viewNotifications() {
    const u = S.currentUser(); if (!u) { location.hash = '#/login'; return; }
    U.app.innerHTML = `<section class="section" style="padding-top:28px"><div class="container" style="max-width:760px"><h2>การแจ้งเตือน</h2><div class="card">${notifList(S.notifications(u.id))}</div></div></section>`;
    S.readNotifications(u.id); U.renderChrome('/notifications');
  }
  EXT.chromeActions.push((u) => {
    if (!u) return '';
    const n = S.unreadNotifications(u.id);
    const cert = !S.isStaff(u) && u.role !== 'admin' && S.myCerts(u.id).length ? `<a class="btn btn-ghost btn-sm btn-icon" href="#/certificate" title="ใบประกาศของฉัน" aria-label="ใบประกาศของฉัน">${U.icon('award')}</a>` : '';
    return `${cert}<span class="bell-wrap"><button class="btn btn-ghost btn-sm btn-icon" id="bellBtn" aria-label="การแจ้งเตือน" title="การแจ้งเตือน">${U.icon('bell')}${n ? `<span class="dot-count">${n > 99 ? '99+' : n}</span>` : ''}</button><div class="bell-panel" id="bellPanel" hidden></div></span>`;
  });
  EXT.bindChrome.push(() => {
    const b = U.$('#bellBtn'), p = U.$('#bellPanel'); if (!b) return;
    b.onclick = (e) => {
      e.stopPropagation();
      const u = S.currentUser();
      if (p.hidden) {
        p.innerHTML = `<div class="flex between"><b>การแจ้งเตือน</b><a href="#/notifications" class="small">ดูทั้งหมด</a></div>${notifList(S.notifications(u.id).slice(0, 6))}`;
        p.hidden = false;
        S.readNotifications(u.id);
        U.$('.dot-count', b)?.remove();
      } else p.hidden = true;
    };
    document.addEventListener('click', (e) => { if (!e.target.closest('.bell-wrap')) p.hidden = true; }, { once: true });
  });

  window.WorkUI = { calendar, MONTH_NAV, holidayDialog };   // ใช้ร่วมกับ ui/sci.js
  Object.assign(EXT.routes, { work: viewWork, certificate: viewCertificate, verify: viewVerify, notifications: viewNotifications });
  EXT.adminTabs.push(
    { id: 'roster', label: 'ตารางเวร', icon: 'calendar', view: adminRoster },
    { id: 'jobs', label: 'งานเพิ่มเติม', icon: 'megaphone', view: adminJobs },
    { id: 'attendance', label: 'ลงเวลาทำงาน', icon: 'clock', view: adminAttendance },
    { id: 'certificates', label: 'สิ้นสุดการทำงาน / ใบประกาศ', icon: 'award', view: adminCerts },
    { id: 'outbox', label: 'อีเมลแจ้งเตือน', icon: 'send', view: adminOutbox },
    { id: 'worksettings', label: 'ตั้งค่างาน', icon: 'settings', view: adminWorkSettings }
  );
})();
