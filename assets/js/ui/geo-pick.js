/* ตั้งพื้นที่ลงเวลาด้วยการปักหมุดใน Google Maps (หน้า "ตั้งค่างาน")
   แอดมินปักหมุดในแอป/เว็บ Google Maps → แชร์หรือคัดลอกลิงก์/พิกัด → วางในช่อง → ระบบอ่านพิกัดให้
   - อ่านได้: ลิงก์เต็ม google.com/maps (…!3d…!4d…, /search/lat,lng, ?q=, @lat,lng), พิกัดตัวเลข "13.74, 100.56",
     พิกัดแบบองศา 13°44'38.8"N 100°33'36.4"E
   - ลิงก์ย่อ maps.app.goo.gl / goo.gl/maps: ให้ Apps Script เปิดลิงก์แทน (คำสั่ง resolveMapLink — เฉพาะแอดมิน)
   - ภาพตัวอย่างใช้ Google Maps แบบฝัง (ไม่ต้องใช้ API key) + วาดวงรัศมีทับให้ตรงมาตราส่วน */
(function () {
  const num = (s) => parseFloat(String(s).replace(',', '.'));
  const ok = (lat, lng) => isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  const pair = (a, b) => { const lat = num(a), lng = num(b); return ok(lat, lng) ? { lat: +lat.toFixed(6), lng: +lng.toFixed(6) } : null; };
  const F = '(-?\\d{1,3}(?:\\.\\d+)?)';

  /* ข้อความ/ลิงก์ → {lat, lng} หรือ null — เรียงจากแม่นที่สุด (ตำแหน่งหมุด) ไปหาจุดกลางจอ */
  function parse(text) {
    let s = String(text || '').trim();
    if (!s) return null;
    try { s = decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { /* ใช้ตามเดิม */ }
    let m;
    if ((m = s.match(new RegExp('!3d' + F + '!4d' + F)))) return pair(m[1], m[2]);                       // หมุดของสถานที่
    if ((m = s.match(new RegExp('[?&](?:q|query|ll|center|destination|daddr|sll)=(?:loc:)?\\s*' + F + '\\s*,\\s*' + F)))) return pair(m[1], m[2]);
    if ((m = s.match(new RegExp('/(?:search|place|dir)/(?:[^/]*/)?\\s*' + F + '\\s*,\\s*' + F)))) return pair(m[1], m[2]);
    if ((m = s.match(new RegExp('@' + F + ',' + F)))) return pair(m[1], m[2]);                            // จุดกลางจอ
    // พิกัดแบบองศา ลิปดา ฟิลิปดา
    const dms = /(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*([\d.]+)\s*(?:"|″|'')?\s*([NSns])[\s,]+(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*([\d.]+)\s*(?:"|″|'')?\s*([EWew])/;
    if ((m = s.match(dms))) {
      const v = (d, mi, se, h) => (+d + mi / 60 + se / 3600) * (/[SWsw]/.test(h) ? -1 : 1);
      return pair(v(m[1], m[2], m[3], m[4]), v(m[5], m[6], m[7], m[8]));
    }
    if (/^https?:/i.test(s)) return null;
    if ((m = s.match(new RegExp('^\\s*\\(?' + F + '\\s*[, ]\\s*' + F + '\\)?\\s*$')))) return pair(m[1], m[2]);   // "13.74, 100.56"
    return null;
  }
  const isShort = (s) => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(String(s).trim());
  const isMapsUrl = (s) => /^https?:\/\/([a-z]+\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(String(s).trim());

  const openUrl = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  // ซูมให้วงรัศมีกินพื้นที่ ~70% ของความสูงกรอบ (มาตราส่วนแผนที่เว็บ: 156543 ม./px ที่ซูม 0 ตรงเส้นศูนย์สูตร)
  const mpp = (lat, z) => 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z);
  const zoomFor = (lat, r, h) => Math.max(12, Math.min(19, Math.floor(Math.log2(156543.03392 * Math.cos(lat * Math.PI / 180) * h * 0.7 / (2 * r)))));

  function html(w) {
    const U = window.UI;
    return `<div class="geo-pick">
      <ol class="geo-howto">
        <li>เปิด <b>Google Maps</b> แล้ว<b>กดค้าง</b> (มือถือ) หรือ<b>คลิก</b> (คอม) ตรงจุดศูนย์กีฬาเพื่อปักหมุด</li>
        <li>กด <b>แชร์ → คัดลอกลิงก์</b> หรือแตะตัวเลขพิกัดเพื่อคัดลอก</li>
        <li>วางในช่องด้านล่าง ระบบจะอ่านพิกัดและแสดงหมุดให้ตรวจ</li>
      </ol>
      <div class="field mb-0"><label for="geoLink">ลิงก์หรือพิกัดจาก Google Maps</label>
        <div class="geo-in"><input class="input" id="geoLink" inputmode="url" autocomplete="off" placeholder="เช่น https://maps.app.goo.gl/… หรือ 13.744120, 100.560210">
        <button type="button" class="btn btn-sm" id="geoRead">อ่านพิกัด</button></div>
        <span class="hint" id="geoMsg"></span></div>
      <div class="geo-map" id="geoMap"><iframe title="ตำแหน่งพื้นที่ลงเวลาบน Google Maps" loading="lazy" referrerpolicy="no-referrer-when-downgrade" tabindex="-1"></iframe>
        <i class="geo-ring" aria-hidden="true"></i><span class="geo-r" id="geoR"></span>
        <button type="button" class="geo-type" id="geoType" aria-pressed="false">ดาวเทียม</button></div>
      <div class="flex mt-1 mb-2">
        <a class="btn btn-ghost btn-sm" id="geoOpen" target="_blank" rel="noopener">${U.icon('pin')} เปิดใน Google Maps</a>
        <button type="button" class="btn btn-ghost btn-sm" id="hereBtn">${U.icon('globe')} ใช้ตำแหน่งปัจจุบันของฉัน</button>
      </div>
      <div class="form-grid geo-nums">
        <div class="field"><label for="g1">ละติจูด</label><input class="input" id="g1" name="lat" inputmode="decimal" value="${w.geo.lat}"></div>
        <div class="field"><label for="g2">ลองจิจูด</label><input class="input" id="g2" name="lng" inputmode="decimal" value="${w.geo.lng}"></div>
        <div class="field"><label for="g3">รัศมี (เมตร)</label><input class="input" type="number" id="g3" name="radius" min="50" max="5000" value="${w.geo.radius}"><span class="hint">นิสิตต้องอยู่ในวงนี้จึงลงเวลาได้</span></div>
      </div>
    </div>`;
  }

  function bind(root, getPosition) {
    const U = window.UI, $ = (s) => root.querySelector(s);
    const lat = $('#g1'), lng = $('#g2'), rad = $('#g3'), link = $('#geoLink'), msg = $('#geoMsg');
    const map = $('#geoMap'), frame = map.querySelector('iframe'), ring = map.querySelector('.geo-ring');
    let sat = false, last = '';
    const say = (t, tone) => { msg.textContent = t; msg.className = 'hint' + (tone ? ' geo-' + tone : ''); };
    function draw() {
      const a = num(lat.value), b = num(lng.value), r = Math.max(10, +rad.value || 0);
      if (!ok(a, b)) { map.classList.add('off'); return; }
      map.classList.remove('off');
      const h = map.clientHeight || 300, z = zoomFor(a, r, h);
      const src = `https://maps.google.com/maps?q=${a},${b}&z=${z}&t=${sat ? 'k' : 'm'}&hl=th&output=embed`;
      if (src !== last) { frame.src = src; last = src; }
      const d = 2 * r / mpp(a, z);
      ring.style.width = ring.style.height = d + 'px';
      $('#geoR').textContent = `รัศมี ${r.toLocaleString()} ม.`;
      $('#geoOpen').href = openUrl(a, b);
    }
    const setPos = (p, note) => {
      lat.value = p.lat.toFixed(6); lng.value = p.lng.toFixed(6); draw();
      say(`✓ ได้พิกัด ${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}${note ? ' ' + note : ''} — ตรวจหมุดบนแผนที่ แล้วกด “บันทึกการตั้งค่า”`, 'ok');
      map.classList.remove('pulse'); void map.offsetWidth; map.classList.add('pulse');
    };
    async function read() {
      const t = link.value.trim();
      if (!t) return say('วางลิงก์หรือพิกัดจาก Google Maps ก่อน', 'bad');
      const p = parse(t);
      if (p) return setPos(p);
      if (isShort(t)) {
        say('กำลังเปิดลิงก์ย่อ…');
        try {
          const r = await window.Store.rpc('resolveMapLink', [t]);
          const q = r && (r.lat != null ? pair(r.lat, r.lng) : parse(r.url));
          if (q) return setPos(q);
          return say('ลิงก์นี้ไม่มีพิกัด — ใน Google Maps ให้กดค้างเพื่อปักหมุดก่อน แล้วค่อยแชร์ลิงก์ หรือคัดลอกตัวเลขพิกัดมาวางแทน', 'bad');
        } catch (e) {
          return say(/ระบบจริง/.test(e.message) ? 'ลิงก์ย่ออ่านได้เฉพาะระบบจริง — ในเวอร์ชันทดสอบให้คัดลอกตัวเลขพิกัดมาวางแทน' : 'เปิดลิงก์ย่อไม่สำเร็จ — คัดลอกตัวเลขพิกัดจาก Google Maps มาวางแทน', 'bad');
        }
      }
      say(isMapsUrl(t) ? 'ลิงก์นี้ไม่มีพิกัด — ใน Google Maps ให้กดค้างเพื่อปักหมุดก่อน แล้วค่อยแชร์ลิงก์' : 'อ่านพิกัดไม่ได้ — วางลิงก์จาก Google Maps หรือพิกัดแบบ 13.744120, 100.560210', 'bad');
    }
    $('#geoRead').onclick = read;
    link.addEventListener('paste', () => setTimeout(read, 0));
    link.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); read(); } });
    let tm; [lat, lng, rad].forEach(el => el.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(draw, 350); }));
    $('#geoType').onclick = (e) => { sat = !sat; e.currentTarget.setAttribute('aria-pressed', sat); e.currentTarget.textContent = sat ? 'แผนที่' : 'ดาวเทียม'; draw(); };
    $('#hereBtn').onclick = async () => {
      try { const p = await getPosition(); setPos(p, `(แม่นยำ ±${p.acc} ม.)`); }
      catch (e) { say(e.message, 'bad'); U.toast(e.message, true); }
    };
    draw();
  }

  window.GeoPick = { parse, html, bind, isShort };
})();
