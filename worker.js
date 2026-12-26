/**
 * وسيط عصوم على Cloudflare (2.0.42): غرفة لكل مكالمة (Durable Object)، يمرّر رزمها المشفّرة بين نسخ عصوم.
 *
 *  - كل جهاز يدخل الغرفة يُعطى رقمًا عشوائيًّا مؤقّتًا، وهو كل ما يعرفه عنه غيره. ولا يُخبَر أحد بعنوان أحد.
 *  - الرزم مشفّرة من جهاز إلى جهاز (DTLS-SRTP) بمفاتيح لا تصل إلى هنا. ولا يُكتب شيء منها ولا من الغرف في سجلّ ولا مخزن.
 *  - لا يدخله إلا اتصال وقّعه عصوم لغرفة بعينها (Ed25519)، فلا يستعمل رصيد الحساب غيره.
 *  - الرصيد: الخطة المجانية مئة ألف طلب في اليوم للحساب كلّه، وكل عشرين رسالة تصل بطلب. يُجمع عدد ما استُهلك في اليوم وحده
 *    (Meter)، بلا غرف ولا أجهزة ولا أوقات، ويقرؤه عصوم من /left ليقول كم بقي.
 *
 * الرسالة الثنائية: سجلّات متتابعة [رقم الطرف 2][منفذ المرسل 2][منفذ المستقبل 2][الطول 2][الرزمة]. يصل فيها رقم من تُرسل
 * إليه، ويُوضع مكانه رقم من أرسلها. ما في الجهاز المقابل: src/main/talk-broker-worker.js.
 *
 * النشر: tools/broker-worker/README.md
 */
import { DurableObject } from 'cloudflare:workers';

const PUB = 'qqxErxVnvDFSHRmhq2oZt8r-hq6iJn7cJmJPb-rhqyU';     // المفتاح العام لتصريح عصوم (src/main/talk-pass.js)
const LIMIT = 100000;                 // طلبات اليوم في الخطة المجانية
const RATIO = 20;                     // رسائل WebSocket الواصلة: كل عشرين بطلب
const STOP = 0.97;                    // قبل أن ينفد تمامًا: تنتقل المكالمات إلى الخادم الوسيط بهدوء
const GRACE = 15000;                  // ما تبقى فيه الغرفة بعد ذلك الخبر
const SEATS = 12;
const BIG = 64 * 1024;
const RATE = 400;                     // رسائل اتصال واحد في الثانية: عصوم يرسل نحو أربعين
const DAY = 86400000;
const day = () => Math.floor(Date.now() / DAY);
const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** مجموع ما استُهلك من الرصيد اليوم، لا غير. */
export class Meter extends DurableObject {
  async add(n) {
    let v = await this.ctx.storage.get('v');
    if (!v || v.d !== day()) v = { d: day(), n: 0 };
    v.n += Math.max(0, Number(n) || 0) + (this.asked || 0); this.asked = 0;      // وما سُئل عنه منذ آخر مرّة: السؤال طلب
    await this.ctx.storage.put('v', v);
    return v.n;
  }
  async used() { this.asked = (this.asked || 0) + 1; const v = await this.ctx.storage.get('v'); return v && v.d === day() ? v.n : 0; }
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.by = new Map();              // الرقم ← اتصاله
    this.left = 0;                    // ما لم يُبلَّغ به العدّاد بعد
    this.told = Date.now();
    this.pace = new Map();
    this.over = 0;                    // متى أُخبر من في الغرفة بقرب نفاد الرصيد
    for (const w of ctx.getWebSockets()) { const a = w.deserializeAttachment(); if (a) this.by.set(a.n, w); }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('p', 'o'));
  }
  async allowed(u) {
    const tag = u.pathname.slice(3), t = u.searchParams.get('t') || '', at = parseInt(t, 36);
    if (!(Math.abs(Date.now() - at) < 2 * DAY)) return false;      // ساعة جهاز متأخّرة لا تمنع صاحبها
    try {
      const k = await crypto.subtle.importKey('raw', unb64(PUB), { name: 'Ed25519' }, false, ['verify']);
      return await crypto.subtle.verify({ name: 'Ed25519' }, k, unb64(u.searchParams.get('s') || ''), new TextEncoder().encode(`asoum-broker/v1|${tag}|${t}`));
    } catch { return false; }
  }
  async fetch(req) {
    const u = new URL(req.url), [mine, ws] = Object.values(new WebSocketPair());
    const refuse = (code, why) => { ws.accept(); ws.close(code, why); return new Response(null, { status: 101, webSocket: mine }); };
    this.left += 2;                   // هذا الاتصال، وسؤال العدّاد
    if (!(await this.allowed(u))) return refuse(4003, 'denied');
    if (await this.report() >= LIMIT * STOP) return refuse(4029, 'over');
    if (this.by.size >= SEATS) return refuse(4013, 'full');
    // من انقطع لحظة وعاد يأخذ رقمه نفسه ما دام خاليًا، فلا تتبدّل عناوين المكالمة
    let n = Number(u.searchParams.get('n')) || 0;
    const old = this.by.get(n);
    if (old && old.readyState !== 1) this.by.delete(n);
    if (!(Number.isInteger(n) && n > 0 && n < 65536) || this.by.has(n)) do { n = 1 + (crypto.getRandomValues(new Uint16Array(1))[0] % 65535); } while (this.by.has(n));
    ws.binaryType = 'arraybuffer';
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ n });
    this.by.set(n, ws);
    ws.send(JSON.stringify({ you: n, v: 2 }));       // v2: يوزّع على الجميع
    return new Response(null, { status: 101, webSocket: mine });
  }
  /** يُبلَّغ العدّاد بما استُهلك. يعيد مجموع اليوم. */
  async report() {
    const n = this.left; this.left = 0; this.told = Date.now();
    try { return await this.env.METER.get(this.env.METER.idFromName('day')).add(n); } catch { return LIMIT; }      // العدّاد نفسه من الرصيد: لا يجيب إن نفد
  }
  webSocketMessage(ws, m) {
    const a = ws.deserializeAttachment();
    if (!a || typeof m === 'string') return;
    if (this.over && Date.now() - this.over > GRACE) { this.shut(); return; }
    this.left += 1 / RATIO;
    if (m.byteLength > BIG) { ws.close(1009, 'big'); return; }
    const sec = Math.floor(Date.now() / 1000), p = this.pace.get(a.n);
    if (p && p.s === sec) { if (++p.c > RATE) { ws.close(4008, 'fast'); return; } } else this.pace.set(a.n, { s: sec, c: 1 });
    const u = new Uint8Array(m), v = new DataView(m), to = new Map();
    for (let o = 0; o + 8 <= u.length;) {
      const n = v.getUint16(o), len = 8 + v.getUint16(o + 6);
      if (o + len > u.length) break;
      v.setUint16(o, a.n);
      const q = to.get(n); if (q) { q.len += len; q.at.push(o, len); } else to.set(n, { len, at: [o, len] });
      o += len;
    }
    /*
     * 0: إلى كل من في هذه الغرفة (موزّع الصورة، renderer/talk/fan.js): يرسل الجهاز مرّة واحدة ويُنسخ هنا. الغرفة لمكالمة
     * واحدة، فلا يصل شيء إلى غيرها. والمرسَل من الوسيط لا يُحسب من الرصيد.
     */
    if (to.size === 1 && to.has(0)) { for (const [n, d] of this.by) if (n !== a.n) { try { d.send(m); } catch { this.by.delete(n); } } if (Date.now() - this.told > 45000) this.ctx.waitUntil(this.check()); return; }
    for (const [n, q] of to) {
      const d = this.by.get(n);
      if (!d || n === a.n && this.by.size > 1) continue;
      let b = m;
      if (q.len !== u.length) { const t = new Uint8Array(q.len); let k = 0; for (let i = 0; i < q.at.length; i += 2) { t.set(u.subarray(q.at[i], q.at[i] + q.at[i + 1]), k); k += q.at[i + 1]; } b = t.buffer; }
      try { d.send(b); } catch { this.by.delete(n); }
    }
    if (Date.now() - this.told > 45000) this.ctx.waitUntil(this.check());
  }
  /** قارب الرصيد على النفاد: يُخبَر من في الغرفة، فينتقلون إلى الخادم الوسيط والغرفة تعمل، ثم تُغلق. */
  async check() {
    this.left += 1;
    if (await this.report() < LIMIT * STOP || this.over) return;
    this.over = Date.now();
    for (const w of this.ctx.getWebSockets()) { try { w.send('over'); } catch { /* */ } }
  }
  shut() { for (const w of this.ctx.getWebSockets()) { try { w.close(4029, 'over'); } catch { /* */ } } }
  webSocketClose(ws) {
    const a = ws.deserializeAttachment();
    if (a && this.by.get(a.n) === ws) { this.by.delete(a.n); this.pace.delete(a.n); }
    if (!this.by.size && this.left > 0) { this.left += 1; this.ctx.waitUntil(this.report()); }
  }
  webSocketError(ws) { this.webSocketClose(ws); }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === '/left' && req.method === 'GET') {
      let used = LIMIT, over = true;
      try { used = Math.round(await env.METER.get(env.METER.idFromName('day')).used()); over = used >= LIMIT * STOP; } catch { /* نفد */ }
      return Response.json({ limit: LIMIT, used, over, reset: (day() + 1) * DAY }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (!/^\/r\/[0-9a-f]{32}$/.test(u.pathname) || req.headers.get('Upgrade') !== 'websocket') return new Response(null, { status: 404 });
    try { return await env.ROOM.get(env.ROOM.idFromName(u.pathname.slice(3)), { locationHint: 'me' }).fetch(req); } catch {
      const [mine, ws] = Object.values(new WebSocketPair());        // نفد الرصيد: لا تعمل الغرف حتى يعود
      ws.accept(); ws.close(4029, 'over');
      return new Response(null, { status: 101, webSocket: mine });
    }
  }
};
