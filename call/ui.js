'use strict';
/**
 * واجهة المكالمة في اتصال عصوم (2.0.41): القوائم المنبثقة، واللوحات الجانبية، والشريط الذي يطوي ما لا يتّسع له إلى
 * «المزيد»، وتوزيع المربّعات وطرق العرض، والتفاعلات، ونافذة صغيرة فوق البرامج، وحال الاتصال، والإعدادات.
 */
(function () {
  /** عنصر بخصائصه وأبنائه. on:{حدث: دالة}، وما قيمته false أو null يُترك. */
  function h(tag, a, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(a || {})) {
      if (v == null || v === false) continue;
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
      else if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'checked' || k === 'value' || k === 'disabled' || k === 'selected') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(3)) if (c != null && c !== false) e.append(c);
    return e;
  }
  window.AsoumH = h;

  window.AsoumTalkUI = function (C) {
    const { $, __, P, savePrefs, me, peers, isHost, toast } = C;
    const ico = window.AsoumIco;

    // ── قائمة منبثقة عند زرّ ──
    let pop = null;
    function closeMenu(focus) {
      if (!pop) return;
      const p = pop; pop = null;
      p.el.remove(); p.anchor.classList.remove('open'); p.anchor.setAttribute('aria-expanded', 'false');
      if (p.onClose) p.onClose();
      if (focus) p.anchor.focus();
    }
    function place() {
      if (!pop) return;
      const { el, anchor } = pop;
      const a = anchor.getBoundingClientRect(), M = 8;
      el.style.maxHeight = ''; el.style.top = '0px'; el.style.left = '0px';
      const w = el.offsetWidth, up = a.top - M * 2, down = innerHeight - a.bottom - M * 2, need = el.scrollHeight + 2;
      const above = up >= need || up >= down;
      const H = Math.min(need, Math.max(120, above ? up : down));
      el.style.maxHeight = H + 'px';
      el.style.top = Math.round(above ? a.top - M - H : a.bottom + M) + 'px';
      el.style.left = Math.round(Math.max(M, Math.min(innerWidth - w - M, a.left + a.width / 2 - w / 2))) + 'px';
    }
    /** يفتح el عند anchor (ونقرة ثانية على الزرّ تغلقه). */
    function popup(anchor, el, { onClose, role = 'dialog' } = {}) {
      if (pop && pop.anchor === anchor) { closeMenu(true); return false; }
      closeMenu();
      el.classList.add('pop'); el.setAttribute('role', role);
      document.body.appendChild(el);
      pop = { el, anchor, onClose };
      anchor.classList.add('open'); anchor.setAttribute('aria-expanded', 'true');
      place();
      const f = el.querySelector('button:not(:disabled), select, input'); if (f && role === 'menu') f.focus({ preventScroll: true });
      return true;
    }
    addEventListener('resize', place);
    document.addEventListener('pointerdown', (e) => { if (pop && !pop.el.contains(e.target) && !pop.anchor.contains(e.target)) closeMenu(); }, true);
    document.addEventListener('keydown', (e) => {
      if (!pop) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); return; }
      if (pop.el.getAttribute('role') !== 'menu' || !/^(ArrowDown|ArrowUp|Home|End)$/.test(e.key)) return;
      const all = [...pop.el.querySelectorAll('button:not(:disabled)')]; if (!all.length) return;
      e.preventDefault();
      const i = all.indexOf(document.activeElement);
      all[e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
    }, true);

    /** عنصر قائمة: {ico, label, sub, on, checked, disabled} أو {sep} أو {head} أو {el}. */
    function item(x) {
      if (!x) return null;
      if (x.sep) return h('div', { class: 'mn-sep' });
      if (x.head) return h('div', { class: 'mn-head', text: x.head });
      if (x.el) return x.el;
      return h('button', { type: 'button', class: 'mn' + (x.danger ? ' danger' : '') + (x.checked ? ' on' : ''), role: x.checked == null ? 'menuitem' : 'menuitemradio', 'aria-checked': x.checked == null ? null : String(!!x.checked), disabled: x.disabled, 'data-k': x.k, on: { click: () => { if (!x.stay) closeMenu(); x.on && x.on(); } } },
        x.ico ? ico(x.ico) : null,
        h('span', { class: 'mn-t' }, h('span', { class: 'mn-l', dir: 'auto', text: x.label }), x.sub ? h('span', { class: 'mn-s', text: x.sub }) : null),
        x.checked ? ico('ok') : null, x.dot ? h('i', { class: 'mn-dot' }) : null);
    }
    const menu = (anchor, items, o) => popup(anchor, h('div', { class: 'menu ' + ((o && o.cls) || '') }, items.map(item)), { role: 'menu', ...o });

    /** مفتاح تشغيل وإيقاف بسطر شرح. */
    function sw(label, on, fn, sub, id) {
      const c = h('input', { type: 'checkbox', role: 'switch', id, checked: !!on, on: { change: () => fn(c.checked) } });
      return h('label', { class: 'sw' }, h('span', { class: 'sw-t' }, h('span', { text: label }), sub ? h('small', { text: sub }) : null), c, h('i'));
    }
    function select(list, val, fn, id) {
      const s = h('select', { id, on: { change: () => fn(s.value) } }, list.map(([v, l]) => h('option', { value: v, text: l, selected: v === val })));
      return s;
    }

    // ── اللوحات الجانبية: واحدة في كل وقت ──
    const PANELS = { chat: () => __('المحادثة'), people: () => __('الأعضاء'), tools: () => __('أدوات الاجتماع'), host: () => __('إعدادات المكالمة'), fx: () => __('الخلفيات والمؤثرات'), set: () => __('الإعدادات'), net: () => __('حال الاتصال') };
    const BTN = { chat: 'c-chat', people: 'c-members', tools: 'c-tools', host: 'c-host' };
    let panel = '';
    function showPanel(name) {
      if (name && !PANELS[name]) return;
      closeMenu();
      panel = name || '';
      $('side').hidden = !panel;
      for (const k of Object.keys(PANELS)) $('p-' + k).hidden = k !== panel;
      for (const [k, b] of Object.entries(BTN)) $(b).classList.toggle('on', k === panel);
      if (panel) { $('side-t').textContent = PANELS[panel](); $('side').setAttribute('aria-label', PANELS[panel]()); }
      C.emit('panel', panel);
      arrangeSoon(); fitSoon();
    }
    const togglePanel = (n) => showPanel(panel === n ? '' : n);
    $('side-x').onclick = () => showPanel('');
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel && !pop && $('viewer').hidden && !document.fullscreenElement && !winFull) showPanel(''); });

    // ── ملء الشاشة ──
    /*
     * تملأ الشاشةَ الصفحةُ كلها لا قسم المكالمة وحده: ما كان خارج العنصر المالئ لا يُرسم، فكانت القوائم (ومنها «المزيد»)
     * والتنبيهات وصور المحادثة تُفتح ولا تُرى. ولا شريط علويّ في ملء الشاشة: يعود حين يبلغ المؤشّر أعلاها (2.0.42).
     */
    const T = C.T, page = document.documentElement, mode = matchMedia('(display-mode: fullscreen)');
    const canFull = !!(document.fullscreenEnabled && page.requestFullscreen);
    let winFull = false;                    // نافذة عصوم في ملء الشاشة (F11): يخبر بها البرنامج، ولا تظهر للصفحة بنفسها
    const isFull = () => !!document.fullscreenElement || winFull || mode.matches;
    const goFull = () => page.requestFullscreen().then(() => true, () => false);
    function endFull() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else if (winFull && T && T.exitFull) T.exitFull().catch(() => {}); }

    // الشريط العلوي فيه: المؤشّر عند حافّة الشاشة يُظهره، ونزوله عنه يُخفيه بعد لحظة. ويبقى ما دام فيه خبر تعذّر الاتصال
    const call = $('call'), bar = $('topbar'); let barT = 0;
    const hideBar = () => { barT = 0; if (!$('status').classList.contains('bad')) call.classList.remove('tb'); };
    function showBar(ms) { clearTimeout(barT); barT = ms ? setTimeout(hideBar, ms) : 0; call.classList.add('tb'); }
    document.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || !call.classList.contains('fs')) return;
      const on = call.classList.contains('tb');
      if (e.clientY <= 6 || (on && e.clientY <= bar.offsetHeight + 8)) showBar(); else if (on && !barT) barT = setTimeout(hideBar, 500);
    });
    page.addEventListener('mouseleave', () => { if (call.classList.contains('tb') && !barT) barT = setTimeout(hideBar, 500); });
    document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && e.clientY <= 60 && call.classList.contains('fs')) showBar(4000); });
    C.on('status', (bad) => { if (call.classList.contains('fs')) showBar(bad ? 0 : 2500); });

    // مربّع واحد يملأ الشاشة: نقرة مزدوجة عليه، وأخرى تعيد ما كان. وتبقى فوقه طلبات الدخول والشرح والتنبيهات
    let solo = null, soloOwn = false;       // soloOwn: دخلنا ملء الشاشة من أجله، فنخرج منه معه
    function setSolo(t) {
      const own = soloOwn; solo = t || null;
      call.classList.toggle('solo', !!solo);
      if (!solo) { soloOwn = false; if (own) endFull(); }
      arrangeSoon();
    }
    async function toggleSolo(t) {
      if (solo) { setSolo(null); return; }
      if (!canFull && !isFull()) return;
      soloOwn = !isFull(); setSolo(t);
      if (soloOwn && !await goFull()) setSolo(null);
    }
    function paintFull() {
      const on = isFull();
      call.classList.toggle('fs', on);
      if (on) { if ($('status').classList.contains('bad')) showBar(); } else { clearTimeout(barT); barT = 0; call.classList.remove('tb'); if (solo) setSolo(null); }
      arrangeSoon(); fitSoon();
    }
    document.addEventListener('fullscreenchange', paintFull);
    if (mode.addEventListener) mode.addEventListener('change', paintFull);
    if (T && T.onFull) T.onFull((on) => { winFull = on === true; paintFull(); });

    // ── الشريط: ما لا يتّسع يُطوى إلى «المزيد»، الأقلّ حاجة أوّلًا ──
    const FOLD = ['c-host', 'c-tools', 'c-members', 'c-react', 'c-chat', 'arrows', 'c-cc', 'c-hand', 'c-screen'];
    const folded = new Set();
    function fit() {
      const bar = $('bar'); if (!bar.clientWidth) return;
      folded.clear(); bar.classList.remove('no-arrows');
      for (const id of FOLD) if (id !== 'arrows') $(id).classList.remove('folded');
      const cs = getComputedStyle(bar), avail = bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const gaps = 2 * (parseFloat(cs.columnGap) || 0);       // ثلاثة أعمدة بينها فراغان ولو خلا الجانبان
      const need = () => $('ctl').scrollWidth + $('b-end').scrollWidth + gaps;
      for (const id of FOLD) {
        if (need() <= avail) break;
        if (id === 'arrows') { bar.classList.add('no-arrows'); continue; }
        if ($(id).hidden) continue;
        $(id).classList.add('folded'); folded.add(id);
      }
      paintMoreDot();
    }
    let fitT = 0; const fitSoon = () => { clearTimeout(fitT); fitT = setTimeout(fit, 16); };   // مؤقّت لا إطار رسم: يعمل والصفحة في الخلفية
    const paintMoreDot = () => { $('more-dot').hidden = !(folded.has('c-chat') && !$('unread').hidden); };

    // ── «المزيد» ──
    const FOLDED = { 'c-screen': ['screen', () => (C.sharing() ? __('إيقاف مشاركة الشاشة') : __('مشاركة الشاشة'))], 'c-hand': ['hand', () => (me.hand ? __('إنزال اليد') : __('رفع اليد'))], 'c-cc': ['cc', () => __('الشرح النصّي والترجمة')], 'c-chat': ['chat', () => __('المحادثة والملفات')], 'c-react': ['smile', () => __('إرسال تفاعل')], 'c-members': ['people', () => __('الأعضاء')], 'c-tools': ['tools', () => __('أدوات الاجتماع')], 'c-host': ['host', () => __('إعدادات المكالمة')] };
    $('c-more').onclick = () => {
      const recOn = C.recording(), may = C.canRecord();
      menu($('c-more'), [
        ...FOLD.filter((id) => folded.has(id) && !$(id).hidden).reverse().map((id) => ({ ico: FOLDED[id][0], label: FOLDED[id][1](), k: id, disabled: $(id).disabled, dot: id === 'c-chat' && !$('unread').hidden, on: () => { if (id === 'c-react') reactions($('c-more')); else if (id === 'c-cc') C.cc.open($('c-more')); else $(id).click(); } })),
        folded.size ? { sep: true } : null,
        { ico: 'rec', k: 'rec', label: recOn ? __('إيقاف التسجيل وحفظه') : __('تسجيل المكالمة'), sub: !recOn && !may ? __('التسجيل بإذن صاحب المكالمة') : '', disabled: !recOn && !may, on: () => (recOn ? C.stopRec() : C.startRec()) },
        { sep: true },
        { ico: 'layout', k: 'layout', label: __('طريقة العرض'), on: () => layoutMenu() },
        document.fullscreenElement || winFull ? { ico: 'full', k: 'full', label: __('إنهاء ملء الشاشة'), on: endFull } : canFull && !isFull() ? { ico: 'full', k: 'full', label: __('ملء الشاشة'), on: goFull } : null,
        document.pictureInPictureEnabled ? { ico: 'pip', k: 'pip', label: document.pictureInPictureElement ? __('إغلاق النافذة الصغيرة') : __('نافذة صغيرة فوق البرامج'), on: () => pip() } : null,
        C.media.fxCan ? { ico: 'bg', k: 'fx', label: __('الخلفيات والمؤثرات'), on: () => showPanel('fx') } : null,
        { sep: true },
        { ico: 'pulse', k: 'net', label: __('حال الاتصال'), on: () => showPanel('net') },
        { ico: 'set', k: 'set', label: __('الإعدادات'), on: () => showPanel('set') }
      ]);
    };

    // ── أجهزة المايك والسماعة والكاميرا ──
    function devItems(k) {
      // «افتراضي النظام» يتبع ما يختاره ويندوز (كسماعة تُوصل أثناء المكالمة)؛ واختيار جهاز بعينه يثبّته
      const cur = C.media.current(k), l = C.media.list(k), def = C.media.sysDef(k), own = P[k] && l.some((d) => d.label === P[k]);
      return l.length ? [...(def ? [{ label: __('افتراضي النظام'), sub: def.label, checked: !own, k: 'dev', on: () => C.media.pick(k, '') }] : []), ...l.map((d) => ({ label: d.label, checked: def ? !!own && d.label === P[k] : d.label === cur, k: 'dev', on: () => C.media.pick(k, d.label) }))] : [{ label: k === 'mic' ? __('لا مايك') : k === 'cam' ? __('لا كاميرا') : __('سماعة النظام'), disabled: true }];
    }
    function meter() {
      const b = h('i'); const m = h('div', { class: 'meter', 'aria-hidden': 'true' }, b);
      const t = setInterval(() => { if (!m.isConnected) { clearInterval(t); return; } b.style.width = Math.round(C.media.level() * 100) + '%'; }, 80);
      return m;
    }
    async function testSpeaker() {
      // نغمتان على السماعة المختارة (ملف WAV يُصنع هنا)
      const R = 24000, n = R, d = new DataView(new ArrayBuffer(44 + n * 2)); const w = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
      w(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, R, true); d.setUint32(28, R * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); w(36, 'data'); d.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) { const t = i / R, f = t < 0.45 ? 523 : 784, e = Math.exp(-((t % 0.45) * 5)); d.setInt16(44 + i * 2, Math.sin(2 * Math.PI * f * t) * e * 9000, true); }
      const u = URL.createObjectURL(new Blob([d.buffer], { type: 'audio/wav' })); const a = new Audio(u);
      C.media.sink(a); a.onended = () => URL.revokeObjectURL(u); try { await a.play(); } catch { toast(__('تعذّر تشغيل الصوت.')); }
    }
    function micMenu(anchor) {
      menu(anchor, [
        { head: __('المايك') }, ...devItems('mic'), { el: meter() },
        C.media.canSink ? { sep: true } : null, C.media.canSink ? { head: __('السماعة') } : null, ...(C.media.canSink ? devItems('spk') : []),
        { ico: 'spk', label: __('جرّب السماعة'), k: 'test', stay: true, on: testSpeaker },
        { sep: true },
        { ico: 'noise', label: __('إلغاء الضوضاء'), sub: __('يزيل صوت المروحة ولوحة المفاتيح وما حولك'), checked: P.noise === true, k: 'noise', on: () => C.media.setNoise(P.noise !== true) },
        { sep: true }, { ico: 'set', label: __('الإعدادات'), k: 'set', on: () => C.openSettings() }
      ]);
    }
    function camMenu(anchor) {
      menu(anchor, [
        { head: __('الكاميرا') }, ...devItems('cam'),
        C.media.fxCan ? { sep: true } : null,
        C.media.fxCan ? { ico: 'blur', label: __('تمويه الخلفية'), checked: P.fx === 'blur' || P.fx === 'blur2', k: 'blur', on: () => C.media.setFx(P.fx === 'blur' || P.fx === 'blur2' ? 'none' : 'blur') } : null,
        C.media.fxCan ? { ico: 'bg', label: __('الخلفيات والمؤثرات'), k: 'fx', on: () => C.openFx() } : null,
        { sep: true }, { ico: 'set', label: __('الإعدادات'), k: 'set', on: () => C.openSettings() }
      ]);
    }
    /** بطاقة تعذّر الكاميرا أو المايك: السبب، وإعادة المحاولة. */
    function devError(kind, anchor) {
      const x = C.media.explain(kind); if (!x) return;
      const again = h('button', { type: 'button', class: 'btn primary', text: __('إعادة المحاولة'), on: { click: () => { closeMenu(); if (kind === 'video') { me.cam = true; C.media.syncCam().then(() => { if (C.media.err.video) devError(kind, anchor); }); } else { me.mic = true; C.media.syncMic().then(() => { if (C.media.err.audio) devError(kind, anchor); }); } } } });
      popup(anchor, h('div', { class: 'err' }, h('div', { class: 'err-h' }, ico('warn'), h('b', { text: x.t })), h('p', { text: x.s }), h('div', { class: 'row' }, again, h('button', { type: 'button', class: 'btn', text: __('إغلاق'), on: { click: () => closeMenu(true) } }))));
    }
    $('c-mic-more').onclick = () => micMenu($('c-mic-more'));
    $('c-cam-more').onclick = () => camMenu($('c-cam-more'));

    // ── التفاعلات: تطير من مربّع صاحبها ──
    const EMOJI = ['👍', '❤️', '👏', '🤲', '😂', '😮', '🎉', '🤔', '👎'];
    let lastR = 0;
    function reactions(anchor) {
      if (!C.mayReact()) { toast(__('أوقف صاحب المكالمة التفاعلات.')); return; }
      popup(anchor, h('div', { class: 'emo' }, EMOJI.map((e) => h('button', { type: 'button', text: e, 'aria-label': e, on: { click: () => { const now = Date.now(); if (now - lastR < 180) return; lastR = now; C.react(e); } } }))));
    }
    $('c-react').onclick = () => reactions($('c-react'));
    function fly(e, name, tile) {
      if (!EMOJI.includes(e)) return;
      const box = $('fly'); if (box.children.length > 40) box.firstChild.remove();
      const f = h('div', { class: 'fl' }, h('span', { class: 'fl-e', text: e }), h('span', { class: 'fl-n', dir: 'auto', text: name }));
      const s = $('stage').getBoundingClientRect(), t = tile && tile.offsetWidth ? tile.getBoundingClientRect() : s;
      f.style.left = Math.round(t.left - s.left + t.width * (0.3 + Math.random() * 0.4)) + 'px';
      f.style.top = Math.round(t.bottom - s.top - 60) + 'px';
      f.addEventListener('animationend', () => f.remove());
      setTimeout(() => f.remove(), 4000);
      box.appendChild(f);
    }

    // ── توزيع المربّعات ──
    const G = 10;
    let pinned = null;
    const put = (t, x, y, w, hh) => { const s = t.style; s.insetInlineStart = Math.round(x) + 'px'; s.top = Math.round(y) + 'px'; s.width = Math.max(0, Math.floor(w)) + 'px'; s.height = Math.max(0, Math.floor(hh)) + 'px'; };
    function gridFit(n, W, H) {
      let best = null; const min = W / H < 0.85 ? 0.92 : 1.2;
      for (let c = 1; c <= n; c++) {
        const r = Math.ceil(n / c);
        let w = (W - G * (c - 1)) / c, hh = (H - G * (r - 1)) / r;
        // لا أعرض من 16:9، ولا أضيق من حدّ يُقصّ معه جانبا الصورة. وعلى شاشة طولية (جوال) يُقبل القريب من المربّع
        if (w / hh > 16 / 9) w = hh * 16 / 9; else if (w / hh < min) hh = w / min;
        if (w > 0 && hh > 0 && (!best || w * hh > best.a * 1.02)) best = { a: w * hh, c, r, w, h: hh };
      }
      return best;
    }
    function arrange() {
      const g = $('grid'); const W = g.clientWidth, H = g.clientHeight;
      const all = [...g.children];
      const vis = all.filter((t) => !t.classList.contains('away'));
      const n = vis.length; g.dataset.n = String(n);
      if (!W || !H || !n) return;
      if (pinned && !vis.includes(pinned)) pinned = null;
      const scr = vis.find((t) => t.classList.contains('screen') && !t.classList.contains('me')) || vis.find((t) => t.classList.contains('screen'));
      if (solo && !vis.includes(solo)) setSolo(null);        // غادر صاحبه أو ذهب إلى غرفة أخرى
      if (solo) { for (const t of vis) t.classList.toggle('off', t !== solo); g.classList.toggle('has-screen', !!scr); put(solo, 0, 0, W, H); return; }
      const mode = P.layout || 'auto';
      let big = pinned || (mode !== 'grid' ? scr : null) || null;
      if (!big && n > 1 && (mode === 'spot' || mode === 'side')) { const sp = C.speakerTile(); big = sp && vis.includes(sp) ? sp : vis.find((t) => !t.classList.contains('me')) || vis[0]; }
      for (const t of vis) { t.classList.toggle('big', t === big && n > 1); t.classList.remove('off'); t.classList.toggle('pinned', t === pinned); }
      g.classList.toggle('has-screen', !!scr);
      if (!big || n === 1) {
        const f = gridFit(n, n === 1 ? Math.min(W, 1100) : W, H);
        const top = (H - f.r * f.h - G * (f.r - 1)) / 2;
        vis.forEach((t, i) => { const row = Math.floor(i / f.c), inRow = row === f.r - 1 ? n - f.c * (f.r - 1) : f.c; const x0 = (W - inRow * f.w - G * (inRow - 1)) / 2; put(t, x0 + (i % f.c) * (f.w + G), top + row * (f.h + G), f.w, f.h); });
        return;
      }
      const rest = vis.filter((t) => t !== big);
      if (mode === 'spot' && !scr) {
        put(big, 0, 0, W, H);
        // صورتك في الزاوية، والبقية تُسمع ولا تُرى
        for (const t of rest) { if (t.classList.contains('me')) { const w = Math.min(220, W * 0.26); put(t, W - w - 10, H - w * 9 / 16 - 10, w, w * 9 / 16); } else t.classList.add('off'); }
        return;
      }
      if (W / H > 1.15) {
        const m = rest.length; let sw = Math.max(150, Math.min(280, W * 0.22)), cols = 1, th = sw * 9 / 16;
        if (m * th + G * (m - 1) > H) { th = (H - G * (m - 1)) / m; if (th < 84) { cols = 2; const r = Math.ceil(m / 2); th = Math.min(sw / 2 * 9 / 16 * 1.4, (H - G * (r - 1)) / r); } }
        const r = Math.ceil(m / cols), tw = (sw - G * (cols - 1)) / cols, y0 = Math.max(0, (H - r * th - G * (r - 1)) / 2);
        put(big, 0, 0, W - sw - G, H);
        rest.forEach((t, i) => put(t, W - sw + (i % cols) * (tw + G), y0 + Math.floor(i / cols) * (th + G), tw, th));
      } else {
        const m = rest.length, sh = Math.max(84, Math.min(170, H * 0.2)), tw = Math.min(sh * 16 / 9, (W - G * (m - 1)) / m), x0 = (W - m * tw - G * (m - 1)) / 2;
        put(big, 0, 0, W, H - sh - G);
        rest.forEach((t, i) => put(t, x0 + i * (tw + G), H - sh, tw, sh));
      }
    }
    let arrT = 0; const arrangeSoon = () => { cancelAnimationFrame(arrT); arrT = requestAnimationFrame(() => { arrange(); C.emit('arranged'); }); };
    try { new ResizeObserver(() => { arrangeSoon(); }).observe($('stage')); new ResizeObserver(() => fitSoon()).observe($('bar')); } catch { addEventListener('resize', () => { arrangeSoon(); fitSoon(); }); }
    function pinTile(t) { pinned = pinned === t ? null : t; arrangeSoon(); }
    function layoutMenu() {
      const cur = P.layout || 'auto';
      const x = (v, l, s) => ({ label: l, sub: s, checked: cur === v, k: 'lay-' + v, on: () => { P.layout = v; pinned = null; savePrefs({ layout: v }); arrangeSoon(); } });
      menu($('c-more'), [{ head: __('طريقة العرض') }, x('auto', __('تلقائي'), __('مربّعات متساوية، والشاشة المشارَكة تكبر')), x('grid', __('متساوية'), __('الجميع بحجم واحد')), x('spot', __('المتحدّث وحده'), __('من يتكلّم يملأ الشاشة')), x('side', __('المتحدّث ومعه الباقون'), __('من يتكلّم كبير، والبقية في شريط جانبي'))]);
    }

    // ── نافذة صغيرة فوق البرامج: المكالمة كلها في صورة واحدة ──
    let pv = null;
    async function pip() {
      if (document.pictureInPictureElement) { try { await document.exitPictureInPicture(); } catch { /* */ } return; }
      try {
        if (!pv) {
          const cv = document.createElement('canvas'); cv.width = 960; cv.height = 540;
          const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.className = 'pipv';
          document.body.appendChild(v);
          pv = { cv, g: cv.getContext('2d'), v, t: 0 };
          v.addEventListener('leavepictureinpicture', () => { clearInterval(pv.t); pv.t = 0; for (const x of v.srcObject ? v.srcObject.getTracks() : []) x.stop(); v.srcObject = null; });
        }
        C.paintInto(pv.g, 960, 540);
        pv.v.srcObject = pv.cv.captureStream(15);
        clearInterval(pv.t); pv.t = setInterval(() => C.paintInto(pv.g, 960, 540), 66);
        await pv.v.play();
        await pv.v.requestPictureInPicture();
      } catch { if (pv) { clearInterval(pv.t); pv.t = 0; } toast(__('تعذّر فتح النافذة الصغيرة.')); }
    }
    const closePip = () => { if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {}); };

    // ── لوحة الخلفيات ──
    async function paintFx(root) {
      const cur = P.fx || 'none';
      const can = C.media.fxCan;
      const opt = (id, label, face, kind) => h('button', { type: 'button', class: 'fx-o' + (cur === id ? ' on' : ''), 'aria-pressed': String(cur === id), title: label, 'data-fx': id, on: { click: async () => { if (!me.cam) toast(__('ستظهر حين تشغّل الكاميرا.')); await C.media.setFx(id); paintFx(root); } } }, h('span', { class: 'fx-f ' + (kind || '') }, face), h('span', { class: 'fx-l', text: label }));
      const thumb = (id) => { const c = window.AsoumBg.draw(id, 208, 117); return c; };
      const v = root.querySelector('video') || h('video', { muted: true, autoplay: true, playsinline: true, class: P.mirror === false ? '' : 'mir' });
      v.muted = true; if (v.srcObject !== C.media.local) v.srcObject = C.media.local;
      const own = await C.ownBg();
      const file = h('input', { type: 'file', accept: 'image/*', hidden: true, on: { change: async () => { const f = file.files[0]; if (f && await C.setOwnBg(f)) { await C.media.setFx('own'); paintFx(root); } } } });
      root.replaceChildren(...[
        h('div', { class: 'fx-v' + (me.cam ? '' : ' none') }, v, h('span', { text: __('الكاميرا مطفأة') })),
        can ? h('div', { class: 'fx-g' }, opt('none', __('بلا'), ico('none')), opt('blur', __('تمويه خفيف'), ico('blur')), opt('blur2', __('تمويه قوي'), ico('blur'), 'hard')) : h('p', { class: 'hp-note', text: __('تمويه الخلفية غير متاح في هذا المتصفّح. يعمل في عصوم وكروم وإيدج.') }),
        can ? h('b', { class: 'hp-sub', text: __('خلفيات') }) : null,
        can ? h('div', { class: 'fx-g' }, window.AsoumBg.list.map(([id, l]) => opt(id, l, thumb(id))), own ? opt('own', __('صورتي'), h('img', { src: own, alt: '' })) : null, h('button', { type: 'button', class: 'fx-o', on: { click: () => file.click() } }, h('span', { class: 'fx-f' }, ico('plus')), h('span', { class: 'fx-l', text: own ? __('صورة أخرى') : __('من جهازك') }))) : null,
        file,
        can ? h('p', { class: 'hp-note', text: __('تُعالَج الصورة على جهازك، ولا يصل إلى غيرك إلا ما تراه هنا.') }) : null
      ].filter(Boolean));
    }

    // ── الإعدادات ──
    function paintSet(root) {
      const M = C.media;
      const devSel = (k, id) => { const l = M.list(k), def = M.sysDef(k), own = P[k] && l.some((d) => d.label === P[k]); const cur = def && !own ? '' : own ? P[k] : M.current(k); return l.length ? select([...(def ? [['', __('افتراضي النظام: {0}', def.label)]] : []), ...l.map((d) => [d.label, d.label])], cur, (v) => M.pick(k, v), id) : h('div', { class: 'hp-note', text: k === 'mic' ? __('لا مايك') : k === 'cam' ? __('لا كاميرا') : __('سماعة النظام') }); };
      root.replaceChildren(...[
        h('b', { class: 'hp-sub', text: __('الصوت') }),
        h('label', { class: 'lbl', text: __('المايك') }), devSel('mic', 's-mic'), meter(),
        M.canSink ? h('label', { class: 'lbl', text: __('السماعة') }) : null, M.canSink ? devSel('spk', 's-spk') : null,
        h('button', { type: 'button', class: 'btn', text: __('جرّب السماعة'), on: { click: testSpeaker } }),
        sw(__('إلغاء الضوضاء'), P.noise === true, (v) => M.setNoise(v).then(() => paintSet(root)), __('يزيل صوت المروحة ولوحة المفاتيح وما حولك'), 's-noise'),
        sw(__('الصوت كما هو بلا معالجة'), P.raw === true, (v) => M.setRaw(v).then(() => paintSet(root)), __('للتلاوة والإنشاد: بلا تنقية ولا ضبط للمستوى. استعمل سماعة رأس حتى لا يرتدّ الصوت.'), 's-raw'),
        h('b', { class: 'hp-sub', text: __('الفيديو') }),
        h('label', { class: 'lbl', text: __('الكاميرا') }), devSel('cam', 's-cam'),
        M.fxCan ? h('button', { type: 'button', class: 'btn', text: __('الخلفيات والمؤثرات'), on: { click: () => C.openFx() } }) : null,
        sw(__('توفير البيانات'), P.saver === true, (v) => { P.saver = v; savePrefs({ saver: v }); M.reopenCam(); C.emit('quality'); }, __('صورة أصغر في الإرسال والاستقبال، للشبكات البطيئة وباقات الجوال'), 's-saver'),
        sw(__('صورتي معكوسة عندي كالمرآة'), P.mirror !== false, (v) => { P.mirror = v; savePrefs({ mirror: v }); C.emit('mirror'); }, __('الآخرون يرونها غير معكوسة'), 's-mirror'),
        h('b', { class: 'hp-sub', text: __('عام') }),
        sw(__('أصوات التنبيه'), P.sounds !== false, (v) => { P.sounds = v; savePrefs({ sounds: v }); }, __('عند طلب الدخول ورفع اليد وانتهاء المؤقّت'), 's-sounds')
      ].filter(Boolean));
    }

    // ── حال الاتصال ──
    let netT = 0; const prev = new Map();
    async function paintNet(root) {
      const rows = [];
      for (const p of peers.values()) {
        let st = null; try { st = await p.pc.getStats(); } catch { continue; }
        let pair = null, sel = null; const by = {}; const io = { in: 0, out: 0, lost: 0, got: 0, w: 0, hh: 0, fps: 0 };
        st.forEach((r) => { by[r.id] = r; if (r.type === 'transport' && r.selectedCandidatePairId) sel = r.selectedCandidatePairId; });
        st.forEach((r) => {
          if (r.type === 'candidate-pair' && (r.id === sel || (!sel && r.nominated && r.state === 'succeeded'))) pair = r;
          if (r.type === 'inbound-rtp') { io.in += r.bytesReceived || 0; io.lost += Math.max(0, r.packetsLost || 0); io.got += r.packetsReceived || 0; if (r.kind === 'video' && r.frameHeight) { io.w = r.frameWidth; io.hh = r.frameHeight; io.fps = Math.round(r.framesPerSecond || 0); } }
          if (r.type === 'outbound-rtp') io.out += r.bytesSent || 0;
        });
        const now = performance.now(), b = prev.get(p.id); prev.set(p.id, { ...io, now });
        const dt = b ? (now - b.now) / 1000 : 0, rate = (k) => (dt ? Math.max(0, Math.round((io[k] - b[k]) * 8 / 1000 / dt)) : 0);
        const lost = b && io.got - b.got + io.lost - b.lost > 20 ? Math.max(0, (io.lost - b.lost) / (io.got - b.got + io.lost - b.lost)) * 100 : 0;
        const rtt = pair && pair.currentRoundTripTime ? Math.round(pair.currentRoundTripTime * 1000) : 0;
        const l = pair && by[pair.localCandidateId]; const relay = !!(l && l.candidateType === 'relay');
        const bad = p.pc.connectionState !== 'connected' ? 2 : lost > 5 || rtt > 400 ? 2 : lost > 1.5 || rtt > 220 ? 1 : 0;
        rows.push(h('div', { class: 'nt' }, h('div', { class: 'nt-h' }, h('b', { dir: 'auto', text: C.nameOf(p) }), h('span', { class: 'nt-q q' + bad, text: bad === 2 ? __('ضعيف') : bad ? __('متوسّط') : __('جيّد') })),
          h('dl', {}, ...[[__('الطريق'), relay ? (p.road === 'broker' ? __('عبر وسيط عصوم (مشفّر)') : /^turns:/.test(l.url || '') ? __('عبر خادم وسيط على المنفذ 443 (مشفّر)') : __('عبر خادم وسيط (مشفّر)')) : __('مباشر بين الجهازين')], [__('زمن الذهاب والعودة'), rtt ? __('{0} م.ث', rtt) : '…'], [__('الفاقد'), lost.toFixed(1) + '%'], [__('يصلك'), __('{0} ك.ب/ث', rate('in')) + (io.hh ? ` · \u2066${io.w}×${io.hh}\u2069` + (io.fps ? ' · ' + __('{0} صورة/ث', io.fps) : '') : '')], [__('ترسل'), __('{0} ك.ب/ث', rate('out'))]].flatMap(([a, c]) => [h('dt', { text: a }), h('dd', { text: c })]))));
      }
      if (panel !== 'net') return;
      const fx = C.media.fx;
      root.replaceChildren(...[
        ...(rows.length ? rows : [h('p', { class: 'hp-note', text: __('لا أحد في المكالمة بعد.') })]),
        fx && fx.ms ? h('p', { class: 'hp-note', text: __('معالجة الخلفية: {0} م.ث لكل صورة', fx.ms) }) : null,
        h('p', { class: 'hp-note', text: __('إن كان الاتصال ضعيفًا: شغّل «توفير البيانات» من الإعدادات، أو أوقف الكاميرا، أو اقترب من جهاز الشبكة.') })
      ].filter(Boolean));
    }
    C.on('panel', (n) => {
      clearInterval(netT); netT = 0;
      if (n === 'net') { paintNet($('p-net')); netT = setInterval(() => paintNet($('p-net')), 2000); } else prev.clear();
      if (n === 'fx') paintFx($('p-fx')); else { const v = $('p-fx').querySelector('video'); if (v) v.srcObject = null; }
      if (n === 'set') paintSet($('p-set'));
    });
    C.on('devices', () => { if (panel === 'set') paintSet($('p-set')); });
    C.on('media', () => { if (panel === 'fx') { const v = $('p-fx').querySelector('.fx-v'); if (v) v.classList.toggle('none', !me.cam); } });

    return { h, menu, popup, closeMenu, sw, select, showPanel, togglePanel, get panel() { return panel; }, fit: fitSoon, folded, paintMoreDot, micMenu, camMenu, devItems, devError, testSpeaker, reactions, fly, arrange: arrangeSoon, pinTile, get pinned() { return pinned; }, toggleSolo, setSolo, pip, closePip, paintFx, paintSet, meter };
  };
})();
