'use strict';
/**
 * التعارف في اتصال عصوم: رسائل قصيرة عبر مرحِّلات Nostr عامة (NIP-01)، من نوع عابر (25050) لا يحفظه المرحِّل.
 *
 * من الرابط سرّ واحد (32 بايت بعد #): منه «موضوع» الغرفة (sha256) الذي يُوسَم به كل حدث فيجد الأطراف بعضهم،
 * ومفتاح AES-GCM تُشفَّر به كل رسالة. فالمرحِّل يرى أحداثًا موسومة بقيمة عشوائية ومحتوى مشفّرًا، ولا يعرف من في
 * الغرفة ولا ما يقولون، ولا يرى المكالمة نفسها (تجري مباشرة بين الأجهزة). ولكل جلسة مفتاح Nostr عابر يُنسى بانتهائها.
 */
(function () {
  const N = window.AsoumNostr;
  const KIND = 25050;
  const te = new TextEncoder();
  const td = new TextDecoder();
  const b64u = {
    enc: (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
    dec: (s) => { const t = String(s).replace(/-/g, '+').replace(/_/g, '/'); const bin = atob(t + '==='.slice((t.length + 3) % 4)); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  };
  const cat = (a, b) => { const u = new Uint8Array(a.length + b.length); u.set(a); u.set(b, a.length); return u; };

  /** سرّ الغرفة → الموضوع ومفتاح التشفير. */
  async function roomKeys(secretB64) {
    const s = b64u.dec(secretB64);
    if (s.length !== 32) throw new Error('bad room');
    const topic = N.bytesToHex(N.sha256(cat(s, te.encode('asoum-talk/topic'))));
    const raw = N.sha256(cat(s, te.encode('asoum-talk/key')));
    const key = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    return { topic, key };
  }

  /*
   * المكالمات يُنشئها عصوم وحده (2.0.40، main/talk-mint.js): رابط الدعوة توقيع BIP340 بمفتاح عصوم على رسالة ثابتة،
   * وسرّ الغرفة يُشتقّ من التوقيع. الصفحة لا تنشئ غرفة، ولا تقبل رابطًا لم يوقّعه عصوم: مختلَقًا، أو ناقصًا، أو من نسخة
   * قديمة (سرّ عشوائي بلا توقيع).
   */
  const MINT_PUB = N.hexToBytes('db0275f5a22d5baae46a691ec67b70657cfb2db96f51ad72db3ec9f7dc731864');
  const MINT_MSG = N.sha256(te.encode('asoum-talk/mint/v1'));
  /** رابط الدعوة (ما بعد #) → سرّ الغرفة، أو null إن لم يوقّعه عصوم. */
  function linkRoom(tok) {
    const t = String(tok || '');
    if (!/^[A-Za-z0-9_-]{86}$/.test(t)) return null;
    let sig;
    try { sig = b64u.dec(t); } catch { return null; }
    if (sig.length !== 64 || b64u.enc(sig) !== t) return null;
    let ok = false;
    try { ok = N.schnorr.verify(sig, MINT_MSG, MINT_PUB); } catch { ok = false; }
    return ok ? b64u.enc(N.sha256(cat(sig, te.encode('asoum-talk/room/v1')))) : null;
  }

  // ── صاحب المكالمة (2.0.41، main/talk-mint.js: hostKey) ──
  const sigOf = (tok) => { try { return b64u.dec(String(tok || '')); } catch { return new Uint8Array(0); } };
  /** هل يبدأ المدعوون قبل وصول صاحبها؟ بِتٌّ من بصمة الرابط، فلا يغيّره مدعوّ. */
  const early = (tok) => (N.sha256(cat(sigOf(tok), te.encode('asoum-talk/early/v1')))[0] & 1) === 1;
  /*
   * طريقة الاتصال (2.0.42) يختارها منشئ المكالمة: 'direct' مباشر، أو 'server' عبر خادم وسيط، أو 'broker' عبر وسيط عصوم.
   * وتُعرف من بصمة الرابط نفسه (main/talk.js: mintWay يصنع روابط حتى يقع ما بصمته كذلك): فلا يطول بها الرابط، ولا يغيّرها غير
   * منشئه، ويعرفها المدعوّ قبل أن يتّصل بأحد، ولو كان صاحبها غائبًا. وكل ما ليس من القيم المخصوصة مباشر (ومنه روابط ما قبلها).
   */
  const wayOf = (tok) => { const b = N.sha256(cat(sigOf(tok), te.encode('asoum-talk/way/v1')))[0]; return b < 4 ? 'server' : b < 8 ? 'broker' : 'direct'; };
  const proofMsg = (tok, host, to) => N.sha256(te.encode(`asoum-talk/host/v1|${tok}|${host}|${to}`));
  /** إثبات صاحب المكالمة لعضو بعينه: توقيع بمفتاحها السرّي (عند عصوم الذي أنشأها وحده) على معرّفيهما. */
  function hostProof(key, tok, host, to) { try { return N.bytesToHex(N.schnorr.sign(proofMsg(tok, host, to), key)); } catch { return ''; } }
  /** المفتاح العام هو الجزء الأول من توقيع الرابط (R)، فكل من معه الرابط يتحقّق منه، ولا يصنعه. */
  function checkHost(tok, host, to, proof) {
    if (!/^[0-9a-f]{128}$/.test(String(proof || ''))) return false;
    try { return N.schnorr.verify(proof, proofMsg(tok, host, to), sigOf(tok).slice(0, 32)); } catch { return false; }
  }

  /*
   * كلمة صاحب المكالمة يحملها غيره إلى من يأتي بعد خروجه (2.0.42، talk.js: gate وrules): بمفتاح إثباته نفسه، ولهذه الغرفة
   * ولهذا الغرض (what) وحدهما، فلا يصنعها عضو ولا يغيّر فيها.
   */
  const wordMsg = (tok, what, body) => N.sha256(te.encode(`asoum-talk/word/v1|${what}|${tok}|${body}`));
  function hostSign(key, tok, what, body) { try { return N.bytesToHex(N.schnorr.sign(wordMsg(tok, what, body), key)); } catch { return ''; } }
  function hostSaid(tok, what, body, sig) {
    if (!/^[0-9a-f]{128}$/.test(String(sig || ''))) return false;
    try { return N.schnorr.verify(sig, wordMsg(tok, what, body), sigOf(tok).slice(0, 32)); } catch { return false; }
  }

  /*
   * ما بعد # في رابط الدعوة: الغرفة، ومعها حين يكون الدخول مباشرًا إذنُ صاحبها: وقته وتوقيعه (2.0.42). كان في أول صياغة
   * كلمة «?open» يكتبها أي أحد، فنبّه المستخدم إليها. فمن زاد في الرابط شيئًا بيده، أو غيّر فيه حرفًا، فهو رابط عاديّ
   * ينتظر صاحبه الإذن (التوقيع يُفحص في talk.js: readGate). وهو بعد # مع الغرفة، فلا يصل إلى خادم الموقع.
   */
  function readLink(hash) {
    const s = String(hash || '').replace(/^#/, ''), m = /^([A-Za-z0-9_-]{86})\.(.*)$/.exec(s);
    if (!m) return { room: s, gate: null };
    const g = /^([0-9a-z]{6,11})\.([A-Za-z0-9_-]{86})$/.exec(m[2]);
    if (!g) return { room: m[1], gate: null };
    try { return { room: m[1], gate: { o: 1, t: parseInt(g[1], 36), s: N.bytesToHex(b64u.dec(g[2])) } }; } catch { return { room: m[1], gate: null }; }
  }
  const linkTail = (g) => { try { return g && g.o === 1 ? `.${g.t.toString(36)}.${b64u.enc(N.hexToBytes(g.s))}` : ''; } catch { return ''; } };

  // ── هويّة الجهاز في الغرفة (2.0.41، main/talk.js: deviceKey) ──
  /** معرّف العضو: بصمة مفتاحه العام، فلا يدّعيه إلا من معه سرّه. */
  const idOf = (sk) => N.bytesToHex(N.sha256(N.schnorr.getPublicKey(sk))).slice(0, 16);
  const devMsg = (tok, id, sid, what) => N.sha256(te.encode(`asoum-talk/dev/v1|${tok}|${id}|${sid}|${what || ''}`));
  /** إثبات الهويّة: على إعلان الدخول، وعلى بصمة تشفير الاتصال (what) فلا يُنقل الإثبات إلى اتصال غيره. */
  function devProof(sk, tok, id, sid, what) { try { return { k: N.bytesToHex(N.schnorr.getPublicKey(sk)), s: N.bytesToHex(N.schnorr.sign(devMsg(tok, id, sid, what), sk)) }; } catch { return null; } }
  const devSeen = new Map();
  function checkDev(tok, m, what) {
    const p = m && m.pf;
    if (!p || !/^[0-9a-f]{64}$/.test(String(p.k || '')) || !/^[0-9a-f]{128}$/.test(String(p.s || ''))) return false;
    const key = `${m.from}|${m.sid}|${what || ''}|${p.k}|${p.s}`;
    if (devSeen.has(key)) return devSeen.get(key);
    let ok = false;
    try { ok = N.bytesToHex(N.sha256(N.hexToBytes(p.k))).slice(0, 16) === m.from && N.schnorr.verify(p.s, devMsg(tok, m.from, m.sid, what), p.k); } catch { ok = false; }
    devSeen.set(key, ok);
    if (devSeen.size > 500) devSeen.delete(devSeen.keys().next().value);
    return ok;
  }

  class Signal {
    /**
     * relays: عناوين wss؛ onMessage(obj) لكل رسالة مفكوكة من غيرك؛ onStatus({open, total}) عند تغيّر الاتصال.
     */
    constructor({ relays, topic, key, onMessage, onStatus }) {
      this.relays = relays; this.topic = topic; this.key = key;
      this.onMessage = onMessage; this.onStatus = onStatus || (() => {});
      this.sk = N.schnorr.utils.randomPrivateKey();
      this.pk = N.bytesToHex(N.schnorr.getPublicKey(this.sk));
      this.socks = new Map();     // url → { ws, open, tries, timer }
      this.seen = new Set();
      this.sub = 'at' + Math.random().toString(36).slice(2, 10);
      this.closed = false;
    }
    start() { for (const u of this.relays) this.connect(u); }
    connect(url) {
      if (this.closed) return;
      const prev = this.socks.get(url) || { tries: 0 };
      let ws;
      try { ws = new WebSocket(url); } catch { this.retry(url, prev); return; }
      const s = { ws, open: false, tries: prev.tries, timer: null };
      this.socks.set(url, s);
      ws.onopen = () => {
        s.open = true; s.tries = 0;
        // الرسائل مؤقّتة لا تحفظها المرحِّلات، فالنافذة الزمنية واسعة (ساعة): ساعة جهاز متأخّرة دقائق لا تُسقط رسائله
        ws.send(JSON.stringify(['REQ', this.sub, { kinds: [KIND], '#t': [this.topic], since: Math.floor(Date.now() / 1000) - 3600 }]));
        this.status();
      };
      ws.onmessage = (ev) => { this.receive(ev.data).catch(() => {}); };
      ws.onclose = () => { const was = s.open; s.open = false; if (was) this.status(); this.retry(url, s); };
      ws.onerror = () => { try { ws.close(); } catch { /* */ } };
    }
    retry(url, s) {
      if (this.closed) return;
      s.tries = (s.tries || 0) + 1;
      clearTimeout(s.timer);
      s.timer = setTimeout(() => this.connect(url), Math.min(30000, 1000 * 2 ** Math.min(s.tries, 5)));
      this.socks.set(url, s);
    }
    status() {
      let open = 0;
      for (const s of this.socks.values()) if (s.open) open++;
      this.onStatus({ open, total: this.relays.length });
    }
    async receive(data) {
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!Array.isArray(m) || m[0] !== 'EVENT' || m[1] !== this.sub) return;
      const e = m[2];
      if (!e || typeof e.id !== 'string' || this.seen.has(e.id)) return;
      if (e.pubkey === this.pk || e.kind !== KIND) return;
      // أقدم من خمس دقائق بساعتنا: بقايا جلسة سابقة في مرحِّل يحفظ ما لا يُحفظ (والخمس تحتمل فرق الساعات)
      if (typeof e.created_at !== 'number' || e.created_at < Math.floor(Date.now() / 1000) - 300) return;
      if (!Array.isArray(e.tags) || !e.tags.some((t) => t[0] === 't' && t[1] === this.topic)) return;
      this.seen.add(e.id);
      if (this.seen.size > 4000) this.seen = new Set([...this.seen].slice(-2000));
      const id = this.eventId(e);
      if (id !== e.id) return;
      try { if (!N.schnorr.verify(e.sig, e.id, e.pubkey)) return; } catch { return; }
      const obj = await this.decrypt(e.content);
      if (obj && typeof obj === 'object') this.onMessage(obj);
    }
    eventId(e) {
      return N.bytesToHex(N.sha256(te.encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
    }
    async encrypt(obj) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, te.encode(JSON.stringify(obj))));
      return b64u.enc(cat(iv, ct));
    }
    async decrypt(s) {
      try {
        const u = b64u.dec(s);
        const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, this.key, u.slice(12));
        return JSON.parse(td.decode(pt));
      } catch { return null; }
    }
    async send(obj) {
      if (this.closed) return 0;
      const e = { pubkey: this.pk, created_at: Math.floor(Date.now() / 1000), kind: KIND, tags: [['t', this.topic]], content: await this.encrypt(obj) };
      e.id = this.eventId(e);
      e.sig = N.bytesToHex(N.schnorr.sign(e.id, this.sk));
      const msg = JSON.stringify(['EVENT', e]);
      let n = 0;
      for (const s of this.socks.values()) if (s.open) { try { s.ws.send(msg); n++; } catch { /* */ } }
      return n;
    }
    close() {
      this.closed = true;
      for (const s of this.socks.values()) {
        clearTimeout(s.timer);
        try { if (s.open) s.ws.send(JSON.stringify(['CLOSE', this.sub])); } catch { /* */ }
        try { s.ws.close(); } catch { /* */ }
      }
      this.socks.clear();
    }
  }

  window.AsoumSignal = { Signal, roomKeys, linkRoom, readLink, linkTail, b64u, early, wayOf, hostProof, checkHost, hostSign, hostSaid, idOf, devProof, checkDev };
})();
