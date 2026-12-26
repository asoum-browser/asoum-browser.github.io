'use strict';
/**
 * موزّع الصورة (2.0.43، طلب المستخدم): في مكالمة من ثلاثة فأكثر عبر وسيط، تُضغط صورة الكاميرا مرّة واحدة وتُرسل مرّة واحدة،
 * ووسيط عصوم ينسخها إلى الباقين. وبغيره يضغطها الجهاز ويرسلها لكل عضو على حدة، فيسخن الجوال وتنفد بطاريته.
 *
 *  - الصورة وحدها. الصوت والرسائل والشاشة المشاركة في طرقها كما كانت، فإن تعثّر الموزّع لم ينقطع الكلام.
 *  - لكل مكالمة غرفتها عند الوسيط (وسمها من سرّ المكالمة، والدخول إليها بتصريح موقّع لها وحدها)، فلا تختلط مكالمتان.
 *  - ومفتاح التشفير لكل مرسِل، يصنعه جهازه ويعطيه لمن في مكالمته يدًا بيد (القناة المشفّرة بينهما)، ويتبدّل حين يخرج أحد.
 *    فالوسيط لا يرى الصورة، ومن معه الرابط ولم يؤذن له لا يراها، وما وصل من غير مكالمتك لا يُفتح.
 *  - كل عضو على حدة: من وصلته الصورة من الموزّع تُقطع عنه نسخته المباشرة، ومن لم تصله تبقى له.
 *
 * الرسالة: [0 أو رقم المرسل 2][رقم الصورة 2][الجزء 1 | عدد الأجزاء 1 | 0][الطول 2][القطعة]. وقبل التشفير رأس من 14 بايتًا
 * موثَّق غير مشفّر: [رقم المفتاح][رئيسية؟][تسلسل 4][الوقت 4][العرض 2][الارتفاع 2].
 */
(() => {
  const HEAD = 14, PART = 60000, CODEC = 'avc1.42e01f';
  const b64 = { enc: (u) => btoa(String.fromCharCode(...u)), dec: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) };
  /** هل يضغط هذا المتصفّح H.264 ويفكّه بنفسه؟ (سفاري 16.4، كروم 94) */
  let can = null;
  const able = () => (can = can || (async () => {
    try {
      if (!window.VideoEncoder || !window.VideoDecoder || !crypto.subtle) return false;
      const e = await VideoEncoder.isConfigSupported(conf(640, 360, 600000, 24)), d = await VideoDecoder.isConfigSupported({ codec: CODEC, codedWidth: 640, codedHeight: 360 });
      return !!(e.supported && d.supported);
    } catch { return false; }
  })());
  const conf = (width, height, bitrate, framerate) => ({ codec: CODEC, width, height, bitrate, framerate, latencyMode: 'realtime', avc: { format: 'annexb' } });

  /**
   * @param {object} o peers، sendTo(p, obj)، camera() مسار الكاميرا أو null، allowed() هل الموزّع مناسب الآن، url() من عصوم أو ''،
   *   okUrl(u)، phone، saver()، changed(p) حين تتبدّل طريق صورته
   */
  window.AsoumFan = function make(o) {
    const peers = o.peers;
    let ok = false, url = '', ws = null, mine = 0, tries = 0, retryT = 0, dead = 0;
    let key = null, keyRaw = '', kid = 0, seq = 0, enc = null, encW = 0, encH = 0, encB = 0, needKey = true, lastKey = 0, src = null, srcT = null, lastAt = 0, factor = 1, cutAt = 0, upAt = 0, sentAt = 0, fewAt = 0;
    let cv = null, cx = null; const t0 = performance.now();
    const st = { sent: 0, bytes: 0, got: 0, skip: 0, bad: 0, encodes: 0 };
    const on = () => ok && !!url && o.allowed() && Date.now() > dead;
    const ready = () => [...peers.values()].filter((p) => p.dcOpen && p.fanN);

    // ── الاتصال بغرفة هذه المكالمة ──
    function open() {
      if (ws || !on()) return;
      let w; try { w = new WebSocket(url); } catch { return; }
      ws = w; w.binaryType = 'arraybuffer';
      const late = setTimeout(() => { if (!mine) w.close(); }, 12000);
      w.onmessage = (e) => {
        if (ws !== w) return;
        if (typeof e.data !== 'string') { take(e.data); return; }
        if (e.data === 'over') { dead = Date.now() + 3600000; close(); return; }        // نفد رصيد اليوم: كما كانت
        let m = null; try { m = JSON.parse(e.data); } catch { return; }
        if (!m || !m.you) return;
        if (!(m.v >= 2)) { dead = Date.now() + 3600000; close(); return; }             // وسيط لا يوزّع بعد
        mine = m.you; tries = 0; clearTimeout(late); hello(); tick();
      };
      w.onclose = (e) => { clearTimeout(late); if (ws !== w) return; if (e.code === 4029 || e.code === 4003 || e.code === 4013) dead = Date.now() + 600000; drop(); clearTimeout(retryT); retryT = setTimeout(open, Math.min(30000, 1500 * 2 ** tries++)); };
    }
    /** بلا موزّع: يعود كل عضو إلى صورته المباشرة. */
    function drop() { ws = null; mine = 0; stopSend(); for (const p of peers.values()) { p.fanTx = false; lose(p, false); o.changed(p); } hello(); }
    function close() { const w = ws; if (!w) return; clearTimeout(retryT); drop(); try { w.onclose = null; w.close(); } catch { /* */ } }

    // ── ما يقال للأعضاء في قناتهم المشفّرة ──
    async function newKey() {
      const raw = crypto.getRandomValues(new Uint8Array(32)); key = null; const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
      kid = (kid + 1) & 255; keyRaw = b64.enc(raw); seq = 0; needKey = true; key = k; hello();
    }
    function helloTo(p) { o.sendTo(p, { t: 'fan', ok: ok ? 1 : 0, n: mine, id: kid, k: mine ? keyRaw : '' }); if (url && ok) o.sendTo(p, { t: 'fanurl', u: url }); }
    function hello() { for (const p of peers.values()) helloTo(p); }
    function onData(p, m) {
      if (m.t === 'fanurl') { if (!url && typeof m.u === 'string' && m.u.length < 400 && o.okUrl(m.u)) { url = m.u; open(); } return true; }
      if (m.t === 'fan') {
        const n = Number(m.n) || 0; p.fanOk = m.ok === 1;
        if (n !== p.fanN) { p.fanN = n > 0 && n < 65536 ? n : 0; p.parts = null; if (p.fanN) needKey = true; else { p.fanTx = false; lose(p, false); o.changed(p); } }
        if (typeof m.k === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(m.k)) { const id = Number(m.id) & 255; p.fanKeys = p.fanKeys || new Map(); if (p.fanRaw !== m.k) { p.fanRaw = m.k; const q = crypto.subtle.importKey('raw', b64.dec(m.k), 'AES-GCM', false, ['decrypt']); p.fanKeys.set(id, q); for (const k of [...p.fanKeys.keys()].slice(0, -2)) p.fanKeys.delete(k); } }
        tick(); return true;
      }
      if (m.t === 'fanack') { const was = !!p.fanTx; p.fanTx = m.on === 1 && !!enc && !!p.fanN; if (was !== p.fanTx) o.changed(p); if (!p.fanTx) needKey = true; return true; }
      if (m.t === 'fankey') { needKey = true; return true; }
      if (m.t === 'fanoff') { lose(p, false); return true; }
      if (m.t === 'fanlag') { slow(); return true; }
      return false;
    }

    // ── الإرسال ──
    /** متى يوزّع: كاميرا تعمل، واثنان على الأقلّ يستقبلان (ولواحد لا فرق). */
    function tick() {
      if (!on()) { if (ws) close(); return; }
      open(); if (!mine) return;
      const n = ready().length, cam = o.camera();
      if (n >= 2) fewAt = 0; else if (!fewAt) fewAt = Date.now();
      if (cam && !cam.muted && cam.readyState === 'live' && (n >= 2 || (enc && Date.now() - fewAt < 4000))) { if (srcT !== cam) startSend(cam); } else if (srcT) { stopSend(); for (const p of peers.values()) { if (p.fanTx) { p.fanTx = false; o.sendTo(p, { t: 'fanoff' }); o.changed(p); } } }
      const now = Date.now(); if (enc && now - upAt > 6000 && now - cutAt > 9000 && factor < 1) { factor = Math.min(1, factor * 1.15); upAt = now; }
    }
    function slow() { const now = Date.now(); if (now - cutAt < 2500) return; cutAt = upAt = now; factor = Math.max(0.3, factor * 0.7); }
    async function startSend(cam) {
      stopSend(); srcT = cam; await newKey(); if (srcT !== cam) return;
      const run = { live: true }; src = run;
      if (window.MediaStreamTrackProcessor) {
        const copy = cam.clone(), rd = new MediaStreamTrackProcessor({ track: copy, maxBufferSize: 2 }).readable.getReader(); run.end = () => { rd.cancel().catch(() => {}); copy.stop(); };
        (async () => { for (;;) { const { value, done } = await rd.read(); if (done) return; if (run.live) push(value, value.displayWidth, value.displayHeight); value.close(); if (!run.live) return; } })().catch(() => {});
      } else {
        const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.className = 'pipv'; v.srcObject = new MediaStream([cam]); document.body.append(v); v.play().catch(() => {});
        run.end = () => { v.srcObject = null; v.remove(); };
        const step = () => { if (!run.live) return; if (v.videoWidth) push(v, v.videoWidth, v.videoHeight); if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step); else setTimeout(step, 45); }; step();
      }
    }
    function stopSend() { if (src) { src.live = false; try { src.end(); } catch { /* */ } } src = null; srcT = null; key = null; if (enc) try { enc.close(); } catch { /* */ } enc = null; }
    /** مقاس ما يُرسل: على قدر أكبر مربّع عند من يستقبلون، ولا يزيد على 960 (أو 640 إن كثروا). */
    function size(w, hh) {
      const l = ready(), wants = l.map((p) => p.wantH || 540), top = Math.max(180, ...wants), cap = o.saver() ? 480 : l.length > 3 ? 640 : 960;
      const k = Math.min(1, top / hh, cap / Math.max(w, hh)), even = (x) => Math.max(2, Math.round(x * k / 2) * 2);
      const W = even(w), H = even(hh), px = W * H; return { W, H, b: Math.round(Math.max(120000, Math.min(1200000, px * 2.1)) * factor), fps: o.saver() ? 15 : l.length > 3 ? 20 : 24 };
    }
    function push(img, w, hh) {
      if (!key || !mine || !w || !hh || !ws || ws.readyState !== 1) return;
      const now = performance.now(), z = size(w, hh);
      if (now - lastAt < 1000 / z.fps - 6) return;
      if (ws.bufferedAmount > z.b / 8 * 0.7 || (enc && enc.encodeQueueSize > 2)) { st.skip++; if (ws.bufferedAmount > z.b / 8 * 0.7) slow(); return; }
      lastAt = now;
      if (!cv) { cv = document.createElement('canvas'); cx = cv.getContext('2d', { alpha: false }); }
      if (cv.width !== z.W || cv.height !== z.H) { cv.width = z.W; cv.height = z.H; }
      let f = null;
      try {
        if (!enc || enc.state === 'closed') { enc = new VideoEncoder({ output: (c) => ship(c, encW, encH), error: () => { enc = null; if (++st.bad > 4) { ok = false; close(); } } }); encW = 0; st.encodes++; }
        if (encW !== z.W || encH !== z.H || Math.abs(encB - z.b) > z.b * 0.12) { if (encW !== z.W || encH !== z.H) needKey = true; encW = z.W; encH = z.H; encB = z.b; enc.configure(conf(z.W, z.H, z.b, z.fps)); }
        cx.drawImage(img, 0, 0, z.W, z.H);
        f = new VideoFrame(cv, { timestamp: Math.round((now - t0) * 1000) });
        const kf = (needKey && now - lastKey > 700) || now - lastKey > 12000; if (kf) { needKey = false; lastKey = now; }
        enc.encode(f, { keyFrame: kf });
      } catch { try { if (enc) enc.close(); } catch { /* */ } enc = null; if (++st.bad > 4) { ok = false; close(); } } finally { if (f) f.close(); }
    }
    let chain = Promise.resolve();
    function ship(c, w, hh) {
      const k = key, q = seq++, id = kid, data = new Uint8Array(c.byteLength); c.copyTo(data); if (!k || !ws) return;
      const hd = new Uint8Array(HEAD), v = new DataView(hd.buffer); v.setUint8(0, id); v.setUint8(1, c.type === 'key' ? 1 : 0); v.setUint32(2, q); v.setUint32(6, Math.round(c.timestamp / 1000)); v.setUint16(10, w); v.setUint16(12, hh);
      const w0 = ws;
      chain = chain.then(async () => {
        const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivOf(q), additionalData: hd }, k, data));
        if (ws !== w0 || w0.readyState !== 1) return;
        const all = new Uint8Array(HEAD + body.length); all.set(hd); all.set(body, HEAD); const n = Math.ceil(all.length / PART); if (n > 15) return;
        for (let i = 0; i < n; i++) { const p = all.subarray(i * PART, (i + 1) * PART), m = new Uint8Array(8 + p.length), d = new DataView(m.buffer); d.setUint16(2, q & 0xffff); d.setUint8(4, i); d.setUint8(5, n); d.setUint16(6, p.length); m.set(p, 8); w0.send(m); st.sent++; st.bytes += m.length; }
      }).catch(() => {});
    }
    // المفتاح لمرسِل واحد ومرّة واحدة، والتسلسل لا يتكرّر معه
    const ivOf = (q) => { const u = new Uint8Array(12); new DataView(u.buffer).setUint32(8, q); return u; };

    // ── الاستقبال ──
    function take(buf) {
      const u = new Uint8Array(buf), v = new DataView(buf);
      for (let a = 0; a + 8 <= u.length;) {
        const n = v.getUint16(a), q = v.getUint16(a + 2), i = v.getUint8(a + 4), all = v.getUint8(a + 5), len = v.getUint16(a + 6), part = u.subarray(a + 8, a + 8 + len); a += 8 + len;
        const p = [...peers.values()].find((x) => x.fanN === n && x.dcOpen); if (!p || !all || i >= all) continue;
        if (all === 1) { got(p, part); continue; }
        if (!p.parts || p.parts.q !== q) p.parts = { q, all, l: [], n: 0 };
        if (!p.parts.l[i]) { p.parts.l[i] = part; p.parts.n++; }
        if (p.parts.n === all) { const l = p.parts.l; p.parts = null; const m = new Uint8Array(l.reduce((s, x) => s + x.length, 0)); let k = 0; for (const x of l) { m.set(x, k); k += x.length; } got(p, m); }
      }
    }
    function got(p, m) {
      if (m.length <= HEAD) return;
      const hd = m.slice(0, HEAD), body = m.slice(HEAD), v = new DataView(hd.buffer), id = v.getUint8(0), k = p.fanKeys && p.fanKeys.get(id); if (!k) return;
      p.fanChain = (p.fanChain || Promise.resolve()).then(async () => {
        const q = v.getUint32(2); let data; try { data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivOf(q), additionalData: hd }, await k, body); } catch { st.bad++; return; }
        if (peers.get(p.id) !== p) return;
        st.got++; show(p, { id, key: v.getUint8(1) === 1, q, ts: v.getUint32(6), w: v.getUint16(10), h: v.getUint16(12), data });
      }).catch(() => {});
    }
    const ask = (p) => { const now = Date.now(); if (now - (p.fanAsk || 0) > 900) { p.fanAsk = now; o.sendTo(p, { t: 'fankey' }); } };
    function show(p, f) {
      // التأخّر المتراكم: شبكتي أبطأ مما يُرسل إليّ
      const d = performance.now() - f.ts; if (p.lagMin === undefined || d < p.lagMin || p.lagAt < performance.now() - 30000) { p.lagMin = d; p.lagAt = performance.now(); }
      if (d - p.lagMin > 900) { if (!p.lagS) p.lagS = Date.now(); else if (Date.now() - p.lagS > 1500) { p.lagS = Date.now(); o.sendTo(p, { t: 'fanlag' }); } } else p.lagS = 0;
      if (f.id !== p.fanCur) { if (!f.key) { ask(p); return; } p.fanCur = f.id; p.fanSeq = -1; }      // مفتاح جديد: تسلسل جديد يبدأ بصورة رئيسية
      if (f.q <= p.fanSeq) return;
      const gap = p.fanSeq >= 0 && f.q !== p.fanSeq + 1; p.fanSeq = f.q;
      if (f.key) p.fanWait = false; else if (gap || p.fanWait || !p.dec || p.dec.decodeQueueSize > 12) { p.fanWait = true; ask(p); return; }
      try {
        if (!p.dec || p.dec.state === 'closed') { const x = new VideoDecoder({ output: (fr) => { if (p.dec === x && peers.get(p.id) === p) paint(p, fr); fr.close(); }, error: () => { if (p.dec === x) { p.dec = null; p.fanWait = true; ask(p); } } }); p.dec = x; x.configure({ codec: CODEC, optimizeForLatency: true }); }
        p.dec.decode(new EncodedVideoChunk({ type: f.key ? 'key' : 'delta', timestamp: f.ts * 1000, data: f.data }));
      } catch { p.dec = null; p.fanWait = true; ask(p); }
    }
    function paint(p, fr) {
      if (!p.tile) return;
      p.fanSeen = Date.now(); const w = fr.displayWidth, hh = fr.displayHeight; let c = p.tile.fan;
      if (!c) {
        c = document.createElement('canvas'); c.className = 'fanv'; Object.defineProperties(c, { videoWidth: { get: () => c.width }, videoHeight: { get: () => c.height }, readyState: { get: () => 4 } });
        p.tile.fan = c; p.tile.querySelector('video').after(c); p.fanX = c.getContext('2d', { alpha: false });
      }
      const turn = c.width !== w || c.height !== hh; if (turn) { c.width = w; c.height = hh; }
      p.fanX.drawImage(fr, 0, 0);
      if (!p.fanRx) { p.fanRx = true; o.sendTo(p, { t: 'fanack', on: 1 }); o.changed(p); } else if (turn) o.changed(p);
    }
    /** انقطعت صورته من الموزّع: تُطلب المباشرة. */
    function lose(p, tell) {
      const had = p.fanRx; p.fanRx = false; p.fanWait = true; if (p.dec) try { p.dec.close(); } catch { /* */ } p.dec = null; p.parts = null;
      if (p.tile && p.tile.fan) { p.tile.fan.remove(); p.tile.fan = null; }
      if (had && tell) { o.sendTo(p, { t: 'fanack', on: 0 }); }
      if (had) o.changed(p);
    }
    setInterval(() => {
      tick(); const now = Date.now();
      for (const p of peers.values()) { if (!(p.state && p.state.cam)) p.fanSeen = now; if (p.fanRx && now - p.fanSeen > 3500) lose(p, true); else if (p.fanRx && now - (p.fanTold || 0) > 3000) { p.fanTold = now; o.sendTo(p, { t: 'fanack', on: 1 }); } }      // يُعاد: قد يصل الخبر وهو يبدّل مفتاحه
    }, 1000);
    setInterval(() => { if (ws && ws.readyState === 1) ws.send('p'); }, 25000);

    able().then((v) => { ok = v; if (v) { hello(); tick(); } });
    return {
      onData, tick, close, st, helloTo, setUrl(u) { url = u || ''; if (!url) close(); else { hello(); tick(); } },
      /** خرج أحد: مفتاح جديد لا يعرفه. */
      left(p) { if (p.dec) try { p.dec.close(); } catch { /* */ } p.dec = null; if (enc || key) newKey(); tick(); },
      get on() { return !!mine; }, get sending() { return !!enc; }, get url() { return url; }, get factor() { return factor; }, get size() { return [encW, encH, encB]; }
    };
  };
})();
