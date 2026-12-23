'use strict';
/**
 * الشرح النصّي في اتصال عصوم (2.0.41): كلام كل عضو نصًّا أسفل المكالمة، وترجمته، ونصّ المكالمة كلها لمن أراد حفظه.
 *
 * في عصوم وحده: الصوت يُفرَّغ على هذا الجهاز (main/talk-cc.js، Whisper)، ولا يُرسل إلى أحد. يُؤخذ صوت كل عضو وحده فيُعرف
 * المتكلّم، ويُقطَّع عند سكتاته. الشرح لك وحدك فلا يُخبَر به أحد؛ أما حفظ نصّ المكالمة فكالتسجيل: بإذن صاحبها، ويُعلَم الجميع.
 */
(function () {
  window.AsoumTalkCc = function (C) {
    const { $, __, T, P, savePrefs, toast, me, peers } = C;
    const h = window.AsoumH, ico = window.AsoumIco;
    const can = !!(T && T.cc && T.boot && T.boot.captions);
    let on = false, keep = false, busy = '', info = null, ac = null, prog = null, fails = 0, warned = false;
    const taps = new Map();
    const queue = []; let running = false;
    let lines = [];
    let script = [], t0 = 0;
    const active = () => on || keep;

    // ── التقاط صوت كل عضو وتقطيعه عند السكتات ──
    function streams() {
      const out = new Map();
      const mic = C.media.out('audio'); if (mic && me.mic) out.set(me.id, mic);
      for (const p of peers.values()) { const t = p.stream && p.stream.getAudioTracks()[0]; if (t && p.hi && C.same(p.id) && C.may(p.id, 'mic')) out.set(p.id, t); }
      return out;
    }
    async function sync() {
      if (!active() || busy) return;
      try {
        if (!ac) { ac = new AudioContext({ sampleRate: 16000 }); await ac.audioWorklet.addModule('cc-worklet.js'); if (ac.state === 'suspended') ac.resume().catch(() => {}); }
      } catch { return; }
      const want = streams();
      for (const [id, s] of [...taps]) if (want.get(id) !== s.track) { try { s.src.disconnect(); s.node.disconnect(); s.node.port.onmessage = null; } catch { /* */ } taps.delete(id); }
      for (const [id, track] of want) {
        if (taps.has(id)) continue;
        try {
          const src = ac.createMediaStreamSource(new MediaStream([track])), node = new AudioWorkletNode(ac, 'asoum-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
          const s = { id, track, src, node, floor: 0.004, pre: [], buf: null, hits: 0, quiet: 0, loud: 0, sent: 0, seq: 0 };
          node.port.onmessage = (e) => feed(s, e.data);
          src.connect(node); taps.set(id, s);
        } catch { /* صوت لا يُلتقط */ }
      }
    }
    function feed(s, b) {
      let e = 0; for (const x of b) e += x * x;
      const rms = Math.sqrt(e / b.length);
      s.floor = rms < s.floor ? s.floor * 0.7 + rms * 0.3 : Math.min(0.02, s.floor * 1.015 + 0.00002);
      const loud = rms > Math.max(0.006, s.floor * 3.2);
      if (!s.buf) {
        s.pre.push(b); if (s.pre.length > 5) s.pre.shift();
        if (!loud) { s.hits = 0; return; }
        if (++s.hits < 2) return;
        s.buf = s.pre; s.pre = []; s.quiet = 0; s.loud = s.hits; s.hits = 0; s.sent = 0; s.seq++; s.at = Date.now() - s.buf.length * 100;
        return;
      }
      s.buf.push(b);
      if (loud) { s.quiet = 0; s.loud++; } else s.quiet++;
      const n = s.buf.length;
      // سكتة نصف ثانية، أو سكتة قصيرة بعد كلام طويل، أو عشر ثوانٍ متّصلة
      if (s.quiet >= 6 || (n >= 60 && s.quiet >= 3) || n >= 100) { const x = s.buf; s.buf = null; if (s.loud >= 3) push(s, x, true); else dropLive(s.id + ':' + s.seq); }
      // كلام لم يكتمل: نصّ أوّليّ كل ثانيتين ونصف، إن كان الكرت يعمل ولا شيء ينتظر
      else if (info && info.device === 'webgpu' && on && !running && !queue.length && n - s.sent >= 25) { s.sent = n; push(s, s.buf, false); }
    }
    function push(s, bufs, fin) {
      const pcm = new Int16Array(bufs.length * 1600); let o = 0;
      for (const b of bufs) for (const x of b) pcm[o++] = Math.max(-32768, Math.min(32767, Math.round(x * 32767)));
      queue.push({ id: s.id, k: s.id + ':' + s.seq, at: s.at, pcm, fin });
      // جهاز أبطأ من الكلام: يُترك الأقدم ليبقى الشرح مع المتكلّم
      while (queue.length > 6) { queue.shift(); if (!warned) { warned = true; toast(__('جهازك أبطأ من الكلام، فقد تسقط بعض الجمل من الشرح.'), 5000); } }
      run();
    }
    async function run() {
      if (running) return; running = true;
      while (queue.length && active()) {
        const j = queue.shift();
        const lang = P.ccLang || 'ar';
        let r = null; try { r = await T.cc('text', { pcm: j.pcm.buffer, lang }); } catch { r = null; }
        if (!active()) break;
        if (!r || !r.ok) { if (++fails >= 3) { toast((r && r.error) || __('تعذّر الشرح النصّي.'), 6000); stopAll(); } continue; }
        fails = 0;
        if (!r.text) { if (j.fin) dropLive(j.k); continue; }
        show(j, r.text);
        if (j.fin && P.ccTo && P.ccTo !== lang) tr(j.k, r.text, lang);
      }
      running = false;
    }
    async function tr(k, text, from) {
      let r = null; try { r = await T.cc('translate', { texts: [text], from, to: P.ccTo }); } catch { r = null; }
      const t = r && r.ok && r.texts && r.texts[0];
      if (!t) { if (!tr.said) { tr.said = true; toast((r && r.error) || __('تعذّرت الترجمة، فبقي النصّ بلغته.'), 5000); } return; }
      for (const x of [...lines, ...script]) if (x.k === k) x.tr = String(t);
      paint();
    }

    // ── العرض ──
    function show(j, text) {
      const who = C.whoIs(j.id);
      let x = lines.find((l) => l.k === j.k);
      if (!x) { x = { k: j.k, id: j.id, who, t: Date.now() }; lines.push(x); }
      x.text = text; x.live = !j.fin; x.t = Date.now();
      lines = lines.slice(-6);
      if (j.fin && keep) script.push({ k: j.k, at: j.at, who, text });
      paint();
    }
    function dropLive(k) { const n = lines.length; lines = lines.filter((l) => l.k !== k || !l.live); if (lines.length !== n) paint(); }
    function paint() {
      const el = $('cc');
      const now = Date.now(); const vis = on ? lines.filter((l) => now - l.t < 12000).slice(-3) : [];
      el.hidden = !on;
      const st = busy || (!vis.length ? (on ? __('يستمع… يظهر الكلام هنا') : '') : '');
      el.replaceChildren(...(vis.length && !busy ? vis.map((l, i) => h('div', { class: 'cc-l' + (l.live ? ' live' : '') }, i && vis[i - 1].id === l.id ? null : h('b', { dir: 'auto', text: l.who }), h('span', { dir: 'auto', text: l.tr || l.text }), l.tr ? h('small', { dir: 'auto', text: l.text }) : null)) : st ? [h('div', { class: 'cc-w', text: st })] : []));
    }
    setInterval(() => { if (on && lines.length) paint(); }, 2000);

    // ── التشغيل: النموذج يُنزَّل مرّة واحدة بإذن المستخدم ──
    async function ready(anchor, then) {
      if (busy) return false;
      try { info = await T.cc('info'); } catch { info = null; }
      if (!info || !info.ok) { toast((info && info.error) || __('الشرح النصّي غير متاح الآن.'), 6000); return false; }
      if (!info.have) { ask(anchor, then); return false; }
      return prepare(false);
    }
    function ask(anchor, then) {
      C.ui.popup(anchor, h('div', { class: 'err' }, h('div', { class: 'err-h' }, ico('cc'), h('b', { text: __('تجهيز الشرح النصّي') })), h('p', { text: __('يُنزَّل نموذج التفريغ مرة واحدة ({0} م.ب)، ثم يعمل على جهازك بلا إنترنت. ولا يخرج صوت المكالمة منه.', info.sizeMB) }),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', id: 'cc-get', text: __('نزّل وفعّل'), on: { click: async () => { C.ui.closeMenu(); if (await prepare(true)) then(); } } }), h('button', { type: 'button', class: 'btn', text: __('إلغاء'), on: { click: () => C.ui.closeMenu(true) } }))));
    }
    async function prepare(consent) {
      if (!consent && info.loaded) return true;
      busy = __('يُجهَّز الشرح النصّي…'); $('cc').hidden = false; const was = on; on = true; paint();
      let r = null; try { r = await T.cc('prepare', { consent }); } catch { r = null; }
      busy = ''; prog = null; on = was; paint();
      if (!r || !r.ok) { toast((r && r.error) || __('تعذّر تجهيز الشرح النصّي.'), 7000); return false; }
      try { info = await T.cc('info'); } catch { /* */ }
      return true;
    }
    if (can && T.onCc) T.onCc((d) => { if (!busy || !d) return; if (d.stage === 'download' && d.size) { prog = Math.floor(d.received * 100 / d.size); busy = __('يُنزَّل نموذج التفريغ… {0}%', prog); } else if (d.stage === 'load' && prog == null) busy = __('يُجهَّز الشرح النصّي…'); paint(); });

    async function toggle(anchor) {
      if (on) { on = false; lines = []; idle(); paint(); C.emit('cc'); return; }
      const go = () => { on = true; fails = 0; warned = false; C.emit('cc'); paint(); sync(); };
      if (await ready(anchor || $('c-cc'), go)) go();
    }
    function idle() { if (active()) return; queue.length = 0; for (const s of taps.values()) { try { s.src.disconnect(); s.node.disconnect(); } catch { /* */ } } taps.clear(); if (ac) { try { ac.close(); } catch { /* */ } ac = null; } }
    function stopAll() { on = false; if (keep) stopKeep(); lines = []; idle(); paint(); C.emit('cc'); }

    // ── القائمة ──
    async function open(anchor) {
      try { info = await T.cc('info'); } catch { info = null; }
      const i = info || { speech: [['ar', __('العربية')]], langs: [] };
      const lang = P.ccLang || 'ar';
      const line = h('div', { class: 'cc-m' },
        C.ui.sw(__('الشرح النصّي'), on, () => { C.ui.closeMenu(); toggle(anchor); }, __('كلام المكالمة مكتوبًا أسفل الشاشة، لك وحدك'), 'cc-on'),
        h('label', { class: 'lbl', text: __('لغة الكلام') }), C.ui.select(i.speech, lang, (v) => { P.ccLang = v; savePrefs({ ccLang: v }); }, 'cc-lang'),
        i.canTranslate === false ? null : h('label', { class: 'lbl', text: __('ترجمة الكلام') }), i.canTranslate === false ? null : C.ui.select([['', __('بلا ترجمة')], ...i.langs], P.ccTo || '', (v) => { P.ccTo = v; savePrefs({ ccTo: v }); tr.said = false; if (v && !on) { C.ui.closeMenu(); toggle(anchor); } }, 'cc-to'),
        h('p', { class: 'hp-note', text: i.provider ? __('الصوت لا يخرج من جهازك. والترجمة ترسل النصّ وحده إلى مترجم عصوم الذي اخترته ({0}).', i.provider) : __('الصوت لا يخرج من جهازك.') }));
      C.ui.popup(anchor, line);
    }
    $('c-cc').onclick = () => open($('c-cc'));

    // ── نصّ المكالمة: يُحفظ عند الإيقاف أو المغادرة ──
    const stamp = (ms) => { const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
    async function startKeep(anchor) {
      if (keep) return;
      if (!C.canRecord()) { toast(__('حفظ نصّ المكالمة بإذن صاحبها.')); return; }
      const go = () => { keep = true; script = []; t0 = Date.now(); fails = 0; C.broadcast({ t: 'txt', on: true }); toast(__('يُحفظ نصّ المكالمة. يرى الآخرون ذلك.'), 3500); C.emit('cc'); sync(); };
      if (await ready(anchor, go)) go();
    }
    function stopKeep() {
      if (!keep) return;
      keep = false; C.broadcast({ t: 'txt', on: false }); C.emit('cc');
      if (script.length) saveText();
      idle();
    }
    function saveText() {
      const d = new Date(t0), title = C.policy().title || __('مكالمة في اتصال عصوم');
      const body = [title, d.toLocaleString(window.__L || undefined), '', ...script.map((x) => `[${stamp(x.at - t0)}] ${x.who}: ${x.text}${x.tr ? `\n           ${x.tr}` : ''}`)].join('\r\n');
      const p2 = (n) => String(n).padStart(2, '0');
      const name = `Asoum-Talk-${(C.policy().title || '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) ? C.policy().title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) + '-' : ''}${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.txt`;
      C.saveBlob(new Blob(['\ufeff' + body], { type: 'text/plain' }), name);
    }
    /** عرض «نصّ المكالمة» في أدوات الاجتماع. */
    function toolView(repaint) {
      const b = h('button', { type: 'button', class: 'btn primary', id: 'tx-go', text: keep ? __('أوقفه واحفظ النصّ') : __('ابدأ حفظ النصّ'), disabled: !keep && !C.canRecord(), on: { click: async () => { if (keep) stopKeep(); else await startKeep(b); repaint(true); } } });
      return [h('p', { class: 'hp-note', text: __('كلام المكالمة كله نصًّا باسم كل متكلّم ووقته، يُحفظ ملفًّا على جهازك عند الإيقاف أو المغادرة. ويُعلَم الجميع بذلك كما في التسجيل.') }), b, !keep && !C.canRecord() ? h('p', { class: 'hp-note', text: __('حفظ نصّ المكالمة بإذن صاحبها.') }) : null,
        h('label', { class: 'lbl', text: __('لغة الكلام') }), C.ui.select((info && info.speech) || [['ar', __('العربية')], ['en', __('الإنجليزية')]], P.ccLang || 'ar', (v) => { P.ccLang = v; savePrefs({ ccLang: v }); }),
        keep ? h('p', { class: 'hp-note', text: __('الجمل المحفوظة: {0}', script.length) }) : null];
    }

    for (const ev of ['media', 'peers', 'rooms', 'policy', 'tracks']) C.on(ev, () => { if (active()) sync(); });
    C.on('policy', () => { if (keep && !C.canRecord()) { stopKeep(); toast(__('أوقف صاحب المكالمة إذنك، فحُفظ النصّ إلى هنا.'), 4500); } });
    function leave() { if (keep) stopKeep(); on = false; lines = []; idle(); paint(); }
    return { can, open, toggle, toolView, startKeep, stopKeep, leave, get on() { return on && !busy; }, get keeping() { return keep; }, get script() { return script; }, get lines() { return lines; } };
  };
})();
