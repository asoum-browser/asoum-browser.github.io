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

  /*
   * الرابط القصير (2.0.43، طلب المستخدم): 12 رمزًا بدل 86، مثل k7m2-9xqp-4dfw. وهو اسم للرابط الطويل نفسه لا مكالمة أخرى:
   *  - الرمز أوّل 60 بتًا من بصمة توقيع عصوم. فمن فتحه يتحقّق أن ما وصله هو رابطها، ولا يضع أحد مكانه غيره.
   *  - الرابط الطويل («البطاقة») يعطيه صاحب المكالمة أو من فيها لمن يسأل، عبر المرحِّلات نفسها، مشفّرًا بمفتاح من الرمز.
   *  - ولا يُحفظ في المرحِّلات (30078) إلا لمكالمة تبدأ في غياب صاحبها: دخولها مباشر، أو يبدؤها المدعوون قبله.
   * المفتاح والموضوع يُشتقّان ببطء (PBKDF2)، فتجربة الرموز كلّها على ما في المرحِّلات فوق الطاقة.
   */
  const ABC = '0123456789abcdefghjkmnpqrstvwxyz', CARD = 30078;
  /** ما كُتب بأي صورة (حروف كبيرة، بلا شرطات، o مكان 0) → الرمز على صورته، أو ''. */
  function codeIn(s) {
    const c = String(s || '').replace(/^#/, '').toLowerCase().replace(/-/g, '').replace(/o/g, '0').replace(/[il]/g, '1');
    return /^[0-9a-hjkmnp-tv-z]{12}$/.test(c) ? `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}` : '';
  }
  function codeOf(tok) {
    const b = N.sha256(cat(sigOf(tok), te.encode('asoum-talk/code/v1'))); let s = '', v = 0, n = 0;
    for (const x of b) { v = (v << 8) | x; n += 8; while (n >= 5 && s.length < 12) { n -= 5; s += ABC[(v >> n) & 31]; } v &= 31; if (s.length === 12) break; }
    return codeIn(s);
  }
  const slow = new Map();
  /** الرمز → موضوعه ومفتاحه. نحو نصف ثانية، مرّة لكل رمز. */
  function codeKeys(code) {
    if (!slow.has(code)) {
      slow.set(code, (async () => {
        const base = await crypto.subtle.importKey('raw', te.encode(code.replace(/-/g, '')), 'PBKDF2', false, ['deriveBits']);
        const s = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('asoum-talk/code/v1'), iterations: 1000000 }, base, 256));
        const topic = N.bytesToHex(N.sha256(cat(s, te.encode('topic'))));
        const key = await crypto.subtle.importKey('raw', N.sha256(cat(s, te.encode('key'))), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
        return { topic, key };
      })().catch((e) => { slow.delete(code); throw e; }));
    }
    return slow.get(code);
  }
  /** بطاقة وصلت لهذا الرمز → {room, gate}، أو null إن لم تكن رابطه. */
  function readCard(code, m) {
    if (!m || m.type !== 'card' || typeof m.r !== 'string' || codeOf(m.r) !== code || !linkRoom(m.r)) return null;
    const g = m.g && typeof m.g === 'object' ? m.g : null;
    return { room: m.r, gate: g && (g.o === 0 || g.o === 1) && Number.isSafeInteger(g.t) && /^[0-9a-f]{128}$/.test(String(g.s || '')) ? { o: g.o, t: g.t, s: g.s } : null };
  }
  const seal = async (key, obj) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64u.enc(cat(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj)))))); };
  const unseal = async (key, s) => { try { const u = b64u.dec(s); return JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, key, u.slice(12)))); } catch { return null; } };
  const idHash = (e) => N.bytesToHex(N.sha256(te.encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
  /** البطاقة المحفوظة: حدث واحد يحلّ لاحقه محلّ سابقه. sk سرّ لا يُعرف منه صاحبها ولا مفتاح إثباته. */
  const lastCard = new Map();
  async function cardEvent(tok, gate, hostKey) {
    const { topic, key } = await codeKeys(codeOf(tok)), sk = N.bytesToHex(N.sha256(te.encode(`asoum-talk/card/v1|${hostKey}`))), now = Math.max(Math.floor(Date.now() / 1000), (lastCard.get(tok) || 0) + 1); lastCard.set(tok, now);      // اثنان في ثانية واحدة: لا يعرف المرحِّل أيّهما الأحدث
    const e = { pubkey: N.bytesToHex(N.schnorr.getPublicKey(sk)), created_at: now, kind: CARD, tags: [['d', topic], ['expiration', String(now + 400 * 86400)]], content: await seal(key, { type: 'card', r: tok, g: gate || undefined }) };
    e.id = idHash(e); e.sig = N.bytesToHex(N.schnorr.sign(e.id, sk));
    return e;
  }
  /** يحفظ بطاقات في المرحِّلات ويغلقها (صفحة المواعيد، قبل أن تُفتح المكالمة). */
  function postCards(relays, events) {
    for (const u of relays) {
      try {
        const ws = new WebSocket(u); let left = events.length; const end = () => { try { ws.close(); } catch { /* */ } }; setTimeout(end, 15000);
        ws.onopen = () => { for (const e of events) ws.send(JSON.stringify(['EVENT', e])); };
        ws.onmessage = (ev) => { if (/^\["OK"/.test(String(ev.data)) && --left <= 0) end(); };
        ws.onerror = end;
      } catch { /* */ }
    }
  }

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
      this.side = null;           // قناة الرمز القصير: {topic, key, on} على المقابس نفسها
      this.kept = null;           // بطاقة تُحفظ في كل مرحِّل يُفتح
    }
    /** يسمع لمن يفتح الرابط القصير ويجيبه. */
    async listen(code, on) { const k = await codeKeys(code); if (this.closed) return; this.side = { ...k, on }; for (const s of this.socks.values()) if (s.open) this.req(s); }
    keep(e) { this.kept = e; for (const s of this.socks.values()) if (s.open) { try { s.ws.send(JSON.stringify(['EVENT', e])); } catch { /* */ } } }
    req(s) {
      const since = Math.floor(Date.now() / 1000) - 3600, f = [];
      if (this.topic) f.push({ kinds: [KIND], '#t': [this.topic], since });
      if (this.side) { f.push({ kinds: [KIND], '#t': [this.side.topic], since }); if (this.side.stored) f.push({ kinds: [CARD], '#d': [this.side.topic], limit: 20 }); }
      if (f.length) try { s.ws.send(JSON.stringify(['REQ', this.sub, ...f])); } catch { /* */ }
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
        this.req(s);
        if (this.kept) try { ws.send(JSON.stringify(['EVENT', this.kept])); } catch { /* */ }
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
      const card = e.kind === CARD && this.side && this.side.stored;
      if (e.pubkey === this.pk || (e.kind !== KIND && !card)) return;
      // أقدم من خمس دقائق بساعتنا: بقايا جلسة سابقة في مرحِّل يحفظ ما لا يُحفظ (والخمس تحتمل فرق الساعات)
      if (typeof e.created_at !== 'number' || (!card && e.created_at < Math.floor(Date.now() / 1000) - 300)) return;
      const has = (k, v) => Array.isArray(e.tags) && !!v && e.tags.some((t) => t[0] === k && t[1] === v), side = !!this.side && has(card ? 'd' : 't', this.side.topic);
      if (!side && (card || !has('t', this.topic))) return;
      this.seen.add(e.id);
      if (this.seen.size > 4000) this.seen = new Set([...this.seen].slice(-2000));
      const id = this.eventId(e);
      if (id !== e.id) return;
      try { if (!N.schnorr.verify(e.sig, e.id, e.pubkey)) return; } catch { return; }
      const obj = await unseal(side ? this.side.key : this.key, e.content);
      if (obj && typeof obj === 'object') (side ? this.side.on : this.onMessage)(obj);
    }
    eventId(e) {
      return idHash(e);
    }
    /** side: على قناة الرمز القصير، لا قناة الغرفة. */
    async send(obj, side = false) {
      const ch = side ? this.side : this;
      if (this.closed || !ch) return 0;
      const e = { pubkey: this.pk, created_at: Math.floor(Date.now() / 1000), kind: KIND, tags: [['t', ch.topic]], content: await seal(ch.key, obj) };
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

  /**
   * من فتح رابطًا قصيرًا: يسأل عن بطاقته حتى تصل. onState({open, total}) لحال المرحِّلات. يعيد ما يوقفه.
   */
  async function resolve(code, relays, onCard, onState) {
    const x = new Signal({ relays, topic: '', key: null, onMessage: () => {}, onStatus: (s) => { if (s.open > n0) ask(); n0 = s.open; if (onState) onState(s); } });
    let done = false, timer = 0, n0 = 0; const t0 = Date.now(), me = b64u.enc(crypto.getRandomValues(new Uint8Array(6)));
    const stop = () => { done = true; clearTimeout(timer); x.close(); };
    const ask = () => { if (!done) x.send({ type: 'ask', from: me }, true).catch(() => {}); };
    const loop = () => { timer = setTimeout(() => { ask(); loop(); }, Date.now() - t0 < 120000 ? 3500 : 9000); };
    x.side = { ...(await codeKeys(code)), stored: true, on: (m) => { if (done) return; const c = readCard(code, m); if (c) { stop(); onCard(c); } } };
    x.start(); loop();
    return stop;
  }

  window.AsoumSignal = { codeIn, codeOf, readCard, cardEvent, postCards, resolve, Signal, roomKeys, linkRoom, readLink, linkTail, b64u, early, wayOf, hostProof, checkHost, hostSign, hostSaid, idOf, devProof, checkDev };
})();
