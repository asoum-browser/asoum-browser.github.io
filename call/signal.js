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

  window.AsoumSignal = { Signal, roomKeys, linkRoom, b64u };
})();
