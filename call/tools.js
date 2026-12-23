'use strict';
/**
 * أدوات الاجتماع في اتصال عصوم (2.0.41): مؤقّت يراه الجميع، واستطلاعات، وأسئلة وأجوبة، وغرف مصغّرة، ورسالة مثبَّتة.
 *
 * بلا خادم: الحال كله عند صاحب المكالمة (sh)، يرسله إلى الجميع عند كل تغيير وإلى من ينضمّ لاحقًا، والأعضاء يرسلون إليه
 * طلباتهم (صوت، سؤال…) فيتحقّق منها ويعيد النشر. أصوات الاستطلاع لا يُرسل منها إلا العدد. ويُنسى كل شيء بانتهاء المكالمة.
 */
(function () {
  window.AsoumTalkTools = function (C) {
    const { $, __, ss, room, me, peers, isHost, toast, sysMsg } = C;
    const h = window.AsoumH, ico = window.AsoumIco;
    const KEY = 'asoumTalkShared:' + room;
    const isId = (x) => /^[0-9a-f]{16}$/.test(String(x || ''));
    const isKey = (x) => /^[0-9a-z]{6,12}$/.test(String(x || ''));
    const text = (t, n) => String(t == null ? '' : t).replace(/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
    const key = () => Math.random().toString(36).slice(2, 10).padEnd(6, '0');
    const blank = () => ({ timer: null, polls: [], qa: null, rooms: null, pin: null });
    let sh = blank();
    let priv = { votes: {}, ups: {} };
    const mine = { votes: {}, ups: new Set() };
    const canRun = () => isHost || C.policy().tools === true;     // المؤقّت والاستطلاعات: صاحب المكالمة، ومن أذن لهم

    // ── حفظ الحال عند صاحب المكالمة (تحديث الصفحة لا يضيّعه) ونشره ──
    function save() { if (isHost) ss.set(KEY, JSON.stringify({ sh, priv })); }
    if (isHost) { try { const j = JSON.parse(ss.get(KEY) || 'null'); if (j && j.sh) { sh = { ...blank(), ...j.sh }; priv = { votes: {}, ups: {}, ...(j.priv || {}) }; } } catch { /* */ } }
    const left = (t) => (t.run ? Math.max(0, t.end - Date.now()) : t.left);
    function counts(p) { const n = p.o.map(() => 0); const v = priv.votes[p.id] || {}; for (const c of Object.values(v)) for (const i of c) if (n[i] != null) n[i]++; return { n, v: Object.keys(v).length }; }
    function view() {
      return {
        timer: sh.timer ? { id: sh.timer.id, dur: sh.timer.dur, run: sh.timer.run, left: left(sh.timer) } : null,
        polls: sh.polls.map((p) => { const c = counts(p); return { id: p.id, q: p.q, o: p.o, multi: p.multi, hide: p.hide, open: p.open, v: c.v, n: p.hide && p.open ? null : c.n }; }),
        qa: sh.qa ? { on: sh.qa.on, items: sh.qa.items.map((q) => ({ id: q.id, t: q.t, by: q.by, n: (priv.ups[q.id] || []).length, done: q.done })) } : null,
        rooms: sh.rooms, pin: sh.pin
      };
    }
    function push() { save(); C.broadcast({ t: 'shared', s: view() }); changed(); }
    /** الحال كما يراه هذا الجهاز (عند صاحب المكالمة: من حاله نفسه). */
    const now = () => (isHost ? { ...view(), timer: sh.timer } : sh);

    /** عند العضو: حال وصل من صاحب المكالمة. كل حقل بحدّه. */
    function take(s) {
      if (isHost || !s || typeof s !== 'object') return;
      const old = sh; const n = blank();
      if (s.timer && typeof s.timer === 'object') { const l = Math.min(86400000, Math.max(0, Number(s.timer.left) || 0)); n.timer = { id: String(s.timer.id).slice(0, 12), dur: Math.min(86400000, Number(s.timer.dur) || 0), run: s.timer.run === true, left: l, end: Date.now() + l }; }
      n.polls = (Array.isArray(s.polls) ? s.polls : []).slice(0, 20).filter((p) => p && isKey(p.id) && Array.isArray(p.o)).map((p) => ({ id: p.id, q: text(p.q, 200), o: p.o.slice(0, 8).map((x) => text(x, 100)), multi: p.multi === true, hide: p.hide === true, open: p.open === true, v: Math.max(0, Number(p.v) || 0), n: Array.isArray(p.n) ? p.n.slice(0, 8).map((x) => Math.max(0, Number(x) || 0)) : null }));
      if (s.qa && typeof s.qa === 'object') n.qa = { on: s.qa.on === true, items: (Array.isArray(s.qa.items) ? s.qa.items : []).slice(0, 100).filter((q) => q && isKey(q.id)).map((q) => ({ id: q.id, t: text(q.t, 500), by: text(q.by, 40), n: Math.max(0, Number(q.n) || 0), done: q.done === true })) };
      if (s.rooms && typeof s.rooms === 'object' && s.rooms.on === true) n.rooms = { on: true, n: Math.min(8, Math.max(1, Number(s.rooms.n) || 1)), map: Object.fromEntries(Object.entries(s.rooms.map || {}).filter(([k, v]) => isId(k) && Number(v) >= 0 && Number(v) <= 8).slice(0, 50).map(([k, v]) => [k, Number(v)])) };
      if (s.pin && typeof s.pin === 'object') n.pin = { who: text(s.pin.who, 40), text: String(s.pin.text || '').slice(0, 2000), key: String(s.pin.key || '').slice(0, 40) };
      sh = n;
      for (const p of n.polls) if (p.open && !old.polls.some((x) => x.id === p.id)) { toast(__('استطلاع جديد: {0}', p.q), 7000, { label: __('شارك'), on: () => { open('polls'); } }); dot(true); }
      if (n.qa && n.qa.on && !(old.qa && old.qa.on)) { toast(__('فُتحت الأسئلة. اكتب سؤالك من «أدوات الاجتماع».'), 6000, { label: __('اسأل'), on: () => open('qa') }); dot(true); }
      if (n.timer && n.timer.run && !(old.timer && old.timer.id === n.timer.id)) C.chime('soft');
      if (n.pin && (!old.pin || old.pin.key !== n.pin.key || old.pin.text !== n.pin.text)) C.emit('pin');
      changed(JSON.stringify(old.rooms) !== JSON.stringify(n.rooms));
    }

    /** طلب من عضو (أو من صاحب المكالمة نفسه): يُنفَّذ عند صاحبها وحده. */
    function act(id, m) {
      if (!isHost) { C.toHost({ t: 'req', ...m }); return; }
      const run = id === me.id || C.policy().tools === true;
      if (m.k === 'vote') {
        const p = sh.polls.find((x) => x.id === m.p); if (!p || !p.open) return;
        const c = [...new Set((Array.isArray(m.c) ? m.c : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < p.o.length))].slice(0, p.multi ? 8 : 1);
        const v = priv.votes[p.id] = priv.votes[p.id] || {};
        if (c.length) v[id] = c; else delete v[id];
        push();
      } else if (m.k === 'ask') {
        const t = text(m.x, 500); if (!t || !sh.qa || !sh.qa.on || sh.qa.items.length >= 100) return;
        if (sh.qa.items.filter((q) => q.who === id && !q.done).length >= 10) return;
        sh.qa.items.push({ id: key(), t, by: C.whoIs(id), who: id, done: false });
        if (id !== me.id && C.ui.panel !== 'tools') { toast(__('سؤال من {0}: {1}', C.whoIs(id), t.slice(0, 80)), 6000, { label: __('الأسئلة'), on: () => open('qa') }); dot(true); }
        push();
      } else if (m.k === 'up') {
        const q = sh.qa && sh.qa.items.find((x) => x.id === m.q); if (!q) return;
        const u = new Set(priv.ups[q.id] || []); if (u.has(id)) u.delete(id); else u.add(id); priv.ups[q.id] = [...u];
        push();
      } else if (m.k === 'help') {
        const r = roomOf(id); if (!r) return;
        toast(__('{0} يطلب المساعدة في الغرفة {1}.', C.whoIs(id), r), 12000, { label: __('ادخل الغرفة'), on: () => moveTo(me.id, r) }); C.chime();
      } else if (!run) return;
      else if (m.k === 'timer') {
        const ms = Math.round(Number(m.ms));
        if (m.do === 'start' && ms >= 5000 && ms <= 86400000) sh.timer = { id: key(), dur: ms, run: true, left: ms, end: Date.now() + ms };
        else if (m.do === 'stop') sh.timer = null;
        else if (sh.timer && m.do === 'pause' && sh.timer.run) { sh.timer.left = left(sh.timer); sh.timer.run = false; }
        else if (sh.timer && m.do === 'go' && !sh.timer.run) { sh.timer.run = true; sh.timer.end = Date.now() + sh.timer.left; }
        else if (sh.timer && m.do === 'add') { sh.timer.dur += 60000; if (sh.timer.run) sh.timer.end += 60000; else sh.timer.left += 60000; sh.timer.said = false; }
        else return;
        push();
      } else if (m.k === 'poll') {
        const q = text(m.q, 200), o = (Array.isArray(m.o) ? m.o : []).map((x) => text(x, 100)).filter(Boolean).slice(0, 8);
        if (!q || o.length < 2) return;
        if (sh.polls.length >= 20) sh.polls.shift();
        sh.polls.push({ id: key(), q, o, multi: m.multi === true, hide: m.hide === true, open: true });
        if (id !== me.id) toast(__('استطلاع جديد: {0}', q), 7000, { label: __('شارك'), on: () => open('polls') });
        push();
      } else if (m.k === 'poll-end') { const p = sh.polls.find((x) => x.id === m.p); if (p) { p.open = false; push(); } }
    }

    // ── الغرف المصغّرة ──
    const roomOf = (id) => (sh.rooms && sh.rooms.on ? sh.rooms.map[id] || 0 : 0);
    const roomName = (n) => (n ? __('الغرفة {0}', n) : __('الغرفة الرئيسية'));
    function moveTo(id, n) { if (!isHost || !sh.rooms) return; sh.rooms.map[id] = n; push(); changed(true); }
    function announce(t) { const x = text(t, 500); if (!x) return; C.broadcast({ t: 'ann', x }); sysMsg(__('رسالة إلى كل الغرف: {0}', x)); toast(__('أُرسلت إلى كل الغرف.')); }

    let lastRoom = 0;
    function changed(roomsToo) {
      const r = roomOf(me.id);
      const b = $('room-banner');
      const on = !!(sh.rooms && sh.rooms.on);
      b.hidden = !on;
      if (on) {
        b.replaceChildren(h('span', { text: __('أنت في {0}', roomName(r)) }));
        if (!isHost && r) b.append(h('button', { type: 'button', class: 'btn', text: __('اطلب المساعدة'), on: { click: () => { act(me.id, { k: 'help' }); toast(__('أُبلغ صاحب المكالمة.')); } } }));
        if (isHost && r) b.append(h('button', { type: 'button', class: 'btn', text: __('إلى الرئيسية'), on: { click: () => moveTo(me.id, 0) } }));
      }
      if (r !== lastRoom) { lastRoom = r; if (on) sysMsg(__('انتقلت إلى {0}.', roomName(r))); else sysMsg(__('انتهت الغرف المصغّرة، وعاد الجميع.')); roomsToo = true; }
      if (roomsToo) C.emit('rooms');
      const p = now().pin; const pe = $('pinned');
      pe.hidden = !p;
      if (p) pe.replaceChildren(ico('pin'), h('div', { class: 'pn-b' }, h('b', { dir: 'auto', text: p.who }), h('div', { class: 'pn-t', dir: 'auto', text: p.text })), isHost ? h('button', { type: 'button', class: 'x', title: __('إلغاء التثبيت'), 'aria-label': __('إلغاء التثبيت'), on: { click: () => { sh.pin = null; push(); } } }, ico('x')) : '');
      $('tl-polls').hidden = !canRun() && !now().polls.length;
      $('tl-qa').hidden = !isHost && !(now().qa && (now().qa.on || now().qa.items.length));
      $('tl-rooms').hidden = !isHost;
      $('tl-timer').hidden = !canRun() && !sh.timer;
      tick(); paint();
    }

    // ── المؤقّت ──
    const clock = (ms) => { const s = Math.ceil(ms / 1000), m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s % 60).padStart(2, '0'); };
    let said = '';
    function tick() {
      const t = sh.timer, el = $('tm-pill');
      if (!t) { el.hidden = true; return; }
      const l = left(t);
      el.hidden = false; el.classList.toggle('low', l <= 10000 && t.run); el.classList.toggle('done', l === 0); el.classList.toggle('paused', !t.run);
      const s = clock(l); if (el.lastChild.textContent !== s) el.lastChild.textContent = s;
      const big = $('tl-view').querySelector('.tm-big'); if (big && big.textContent !== s) big.textContent = s;
      if (l === 0 && t.run && said !== t.id + t.dur) {
        said = t.id + t.dur; C.chime('end'); toast(__('انتهى الوقت.'), 5000);
        if (isHost) setTimeout(() => { if (sh.timer === t && left(t) === 0) { sh.timer = null; push(); } }, 12000);
      }
    }
    setInterval(() => { if (sh.timer) tick(); }, 250);
    $('tm-pill').onclick = () => open('timer');

    // ── اللوحة ──
    let v = '';
    const dot = (on) => { $('tools-dot').hidden = !on; };
    function open(x) { v = x || ''; if (C.ui.panel !== 'tools') C.ui.showPanel('tools'); else paint(true); }
    const TITLE = { timer: () => __('المؤقّت'), polls: () => __('الاستطلاعات'), new: () => __('استطلاع جديد'), qa: () => __('أسئلة وأجوبة'), rooms: () => __('الغرف المصغّرة'), text: () => __('نصّ المكالمة') };
    C.on('panel', (n) => { if (n === 'tools') { dot(false); paint(true); } else v = ''; });
    for (const k of ['timer', 'polls', 'qa', 'rooms', 'text']) $('tl-' + k).onclick = () => open(k);
    const typing = () => { const a = document.activeElement; return !!(a && $('tl-view').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.type !== 'checkbox'); };

    function paint(force) {
      if (C.ui.panel !== 'tools') return;
      if (!force && typing()) return;           // لا تُمسح كتابة المستخدم حين يصل تحديث
      const root = $('tl-root'), el = $('tl-view');
      root.hidden = !!v; el.hidden = !v;
      if (!v) return;
      const back = h('button', { type: 'button', class: 'tl-back', on: { click: () => { v = v === 'new' ? 'polls' : ''; paint(true); } } }, ico('end'), h('b', { text: TITLE[v]() }));
      const y = el.scrollTop;
      el.replaceChildren(back, ...[].concat(VIEW[v]()).filter(Boolean));
      el.scrollTop = force ? 0 : y;
    }
    const btn = (label, fn, cls) => h('button', { type: 'button', class: 'btn ' + (cls || ''), text: label, on: { click: fn } });
    const note = (t) => h('p', { class: 'hp-note', text: t });

    const VIEW = {
      timer() {
        const t = sh.timer, can = canRun();
        if (t) return [h('div', { class: 'tm-big', dir: 'ltr', text: clock(left(t)) }), can ? h('div', { class: 'row' }, t.run ? btn(__('أوقفه مؤقّتًا'), () => act(me.id, { k: 'timer', do: 'pause' })) : btn(__('أكمل'), () => act(me.id, { k: 'timer', do: 'go' }), 'primary'), btn(__('زد دقيقة'), () => act(me.id, { k: 'timer', do: 'add' })), btn(__('أنهِه'), () => act(me.id, { k: 'timer', do: 'stop' }))) : null];
        const go = (m) => act(me.id, { k: 'timer', do: 'start', ms: Math.round(m * 60000) });
        const n = h('input', { type: 'number', min: '1', max: '600', value: '5', id: 'tm-min', 'aria-label': __('الدقائق') });
        return [note(__('عدّ تنازليّ يراه كل من في المكالمة، وصوت عند نهايته.')), h('div', { class: 'chips' }, [1, 3, 5, 10, 15, 30].map((m) => h('button', { type: 'button', class: 'chipb', 'data-m': m, text: String(m), on: { click: () => go(m) } }))), h('div', { class: 'row' }, h('span', { class: 'unit', text: __('الدقائق') }), n, btn(__('ابدأ'), () => { const m = Number(n.value); if (m > 0 && m <= 600) go(m); }, 'primary'))];
      },
      polls() {
        const list = now().polls.slice().reverse();
        return [canRun() ? btn(__('استطلاع جديد'), () => { v = 'new'; paint(true); }, 'primary') : null, ...(list.length ? list.map(pollCard) : [note(canRun() ? __('اسأل الجميع سؤالًا بخيارات، وترى النتيجة فورًا.') : __('لا استطلاع الآن.'))])];
      },
      new() {
        const q = h('input', { maxlength: '200', id: 'pl-q', placeholder: __('السؤال') });
        const box = h('div', { class: 'pl-os' });
        const add = (val) => { if (box.children.length >= 8) return; const i = h('input', { maxlength: '100', class: 'pl-o', placeholder: __('خيار {0}', box.children.length + 1), value: val || '' }); box.append(i); return i; };
        add(); add();
        const multi = h('input', { type: 'checkbox', id: 'pl-multi' }), hide = h('input', { type: 'checkbox', id: 'pl-hide' });
        return [q, box, btn(__('خيار آخر'), () => { const i = add(); if (i) i.focus(); }), h('label', { class: 'chk' }, multi, h('span', { text: __('يُختار أكثر من جواب') })), h('label', { class: 'chk' }, hide, h('span', { text: __('تظهر النتيجة للأعضاء بعد إنهاء الاستطلاع') })),
          btn(__('ابدأ الاستطلاع'), () => { const o = [...box.querySelectorAll('input')].map((x) => x.value.trim()).filter(Boolean); if (!q.value.trim() || o.length < 2) { toast(__('اكتب السؤال وخيارين على الأقل.')); return; } act(me.id, { k: 'poll', q: q.value, o, multi: multi.checked, hide: hide.checked }); v = 'polls'; document.activeElement && document.activeElement.blur(); paint(true); }, 'primary'), note(__('لا تُعرض أسماء المصوّتين.'))];
      },
      qa() {
        const q = now().qa;
        if (!q) return isHost ? [note(__('يكتب الأعضاء أسئلتهم، ويصوّتون للأهمّ فيصعد إلى الأعلى.')), btn(__('افتح الأسئلة'), () => { sh.qa = { on: true, items: [] }; push(); }, 'primary')] : [note(__('لا أسئلة الآن.'))];
        const i = h('input', { maxlength: '500', id: 'qa-in', placeholder: __('اكتب سؤالك…') });
        const f = q.on ? h('form', { class: 'row', on: { submit: (e) => { e.preventDefault(); if (!i.value.trim()) return; act(me.id, { k: 'ask', x: i.value }); i.value = ''; } } }, i, h('button', { class: 'btn primary', text: __('اسأل') })) : note(__('أُغلق باب الأسئلة.'));
        const items = q.items.slice().sort((a, b) => a.done - b.done || b.n - a.n);
        return [f, isHost ? h('div', { class: 'row' }, btn(q.on ? __('أغلق باب الأسئلة') : __('افتح باب الأسئلة'), () => { sh.qa.on = !sh.qa.on; push(); }), q.items.length ? btn(__('امسحها كلها'), () => { sh.qa = null; push(); paint(true); }) : null) : null,
          ...(items.length ? items.map((x) => h('div', { class: 'qa' + (x.done ? ' done' : ''), 'data-id': x.id },
            h('button', { type: 'button', class: 'qa-up' + (mine.ups.has(x.id) ? ' on' : ''), title: __('هذا السؤال يهمّني'), on: { click: () => { if (mine.ups.has(x.id)) mine.ups.delete(x.id); else mine.ups.add(x.id); act(me.id, { k: 'up', q: x.id }); } } }, ico('up'), h('span', { text: String(x.n) })),
            h('div', { class: 'qa-b' }, h('div', { class: 'qa-t', dir: 'auto', text: x.t }), h('small', { dir: 'auto', text: x.by + (x.done ? ' · ' + __('أُجيب') : '') })),
            isHost ? h('div', { class: 'qa-a' }, h('button', { type: 'button', class: 'mem-b', title: x.done ? __('لم يُجب بعد') : __('أُجيب'), on: { click: () => { const z = sh.qa.items.find((k) => k.id === x.id); if (z) { z.done = !z.done; push(); } } } }, ico('ok')), h('button', { type: 'button', class: 'mem-b out', title: __('حذف السؤال'), on: { click: () => { sh.qa.items = sh.qa.items.filter((k) => k.id !== x.id); push(); } } }, ico('trash'))) : null)) : [note(__('لا أسئلة بعد.'))])];
      },
      rooms() {
        if (!isHost) return [note(__('يوزّع صاحب المكالمة الأعضاء على الغرف.'))];
        const all = [...peers.values()].filter((p) => p.hi);
        if (sh.rooms && sh.rooms.on) {
          const out = [];
          for (let r = 0; r <= sh.rooms.n; r++) {
            const in_ = all.filter((p) => roomOf(p.id) === r); const here = roomOf(me.id) === r;
            out.push(h('div', { class: 'rm', 'data-r': r }, h('div', { class: 'rm-h' }, h('b', { text: roomName(r) }), here ? h('span', { class: 'rm-y', text: __('أنت هنا') }) : btn(__('ادخل'), () => moveTo(me.id, r))), in_.length ? in_.map((p) => h('div', { class: 'rm-m' }, h('span', { dir: 'auto', text: C.nameOf(p) }), pickRoom(p.id, r))) : h('small', { text: __('لا أحد') })));
          }
          const i = h('input', { maxlength: '500', id: 'rm-ann', placeholder: __('رسالة إلى كل الغرف…') });
          return [h('form', { class: 'row', on: { submit: (e) => { e.preventDefault(); announce(i.value); i.value = ''; } } }, i, h('button', { class: 'btn', text: __('أرسل') })), ...out, btn(__('أنهِ الغرف وأعد الجميع'), () => { sh.rooms = null; push(); changed(true); paint(true); }, 'primary')];
        }
        const d = draft; for (const id of Object.keys(d.map)) if (!all.some((p) => p.id === id) || d.map[id] > d.n) delete d.map[id];
        return [note(__('مجموعات صغيرة، تسمع كل مجموعة نفسها وحدها. وأنت تتنقّل بينها، ثم تعيد الجميع.')),
          h('div', { class: 'row' }, h('span', { class: 'unit', text: __('عدد الغرف') }), h('button', { type: 'button', class: 'mem-b', 'aria-label': __('أقلّ'), text: '−', on: { click: () => { d.n = Math.max(1, d.n - 1); paint(true); } } }), h('b', { id: 'rm-n', text: String(d.n) }), h('button', { type: 'button', class: 'mem-b', 'aria-label': __('أكثر'), text: '+', on: { click: () => { d.n = Math.min(6, d.n + 1); paint(true); } } }), btn(__('وزّعهم عشوائيًّا'), () => { const s = all.map((p) => p.id); for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [s[i], s[j]] = [s[j], s[i]]; } s.forEach((id, i) => { d.map[id] = i % d.n + 1; }); paint(true); })),
          ...(all.length ? all.map((p) => h('div', { class: 'rm-m' }, h('span', { dir: 'auto', text: C.nameOf(p) }), C.ui.select([[0, __('الرئيسية')], ...Array.from({ length: d.n }, (_, i) => [i + 1, String(i + 1)])].map(([a, b]) => [String(a), b]), String(d.map[p.id] || 0), (x) => { d.map[p.id] = Number(x); }))) : [note(__('لا أحد في المكالمة بعد.'))]),
          btn(__('ابدأ الغرف'), () => { if (!Object.values(d.map).some((x) => x > 0)) { toast(__('وزّع الأعضاء على الغرف أوّلًا.')); return; } sh.rooms = { on: true, n: d.n, map: { ...d.map, [me.id]: 0 } }; push(); changed(true); paint(true); }, 'primary')];
      },
      text() { return C.cc.toolView(paint); }
    };
    const draft = { n: 2, map: {} };
    const pickRoom = (id, cur) => C.ui.select(Array.from({ length: sh.rooms.n + 1 }, (_, i) => [String(i), i ? String(i) : __('الرئيسية')]), String(cur), (x) => { moveTo(id, Number(x)); document.activeElement && document.activeElement.blur(); paint(true); });

    function pollCard(p) {
      const my = mine.votes[p.id] || [];
      const show = p.n && (!p.open || my.length || isHost);
      const max = Math.max(1, ...(p.n || [0])), sum = Math.max(1, p.v);
      const vote = (i) => { if (!p.open) return; let c = my.slice(); if (p.multi) c = c.includes(i) ? c.filter((x) => x !== i) : [...c, i]; else c = c.includes(i) ? [] : [i]; mine.votes[p.id] = c; act(me.id, { k: 'vote', p: p.id, c }); if (!isHost) paint(true); };
      return h('div', { class: 'pl' + (p.open ? '' : ' closed'), 'data-id': p.id }, h('b', { dir: 'auto', text: p.q }),
        p.o.map((o, i) => { const n = show ? p.n[i] || 0 : 0; const b = h('i'); b.style.width = show ? Math.round(n * 100 / sum) + '%' : '0'; return h('button', { type: 'button', class: 'pl-v' + (my.includes(i) ? ' on' : '') + (show && !p.open && n === max && n ? ' top' : ''), disabled: !p.open, 'aria-pressed': String(my.includes(i)), on: { click: () => vote(i) } }, b, h('span', { dir: 'auto', text: o }), show ? h('em', { text: `${n} · ${Math.round(n * 100 / sum)}%` }) : null); }),
        h('div', { class: 'pl-f' }, h('small', { text: (p.open ? (p.multi ? __('اختر جوابًا أو أكثر') : __('اختر جوابًا')) : __('انتهى')) + ' · ' + __('المصوّتون: {0}', p.v) }), p.open && canRun() ? h('button', { type: 'button', class: 'linkbtn', text: __('إنهاء'), on: { click: () => act(me.id, { k: 'poll-end', p: p.id }) } }) : null, isHost ? h('button', { type: 'button', class: 'linkbtn', text: __('حذف'), on: { click: () => { sh.polls = sh.polls.filter((x) => x.id !== p.id); delete priv.votes[p.id]; push(); } } }) : null));
    }

    /** رسالة وصلت من طرف. true = كانت لنا. */
    function onData(p, m) {
      if (m.t === 'shared') { if (p.id === C.hostId()) take(m.s); return true; }
      if (m.t === 'req') { if (isHost) act(p.id, m); return true; }
      if (m.t === 'ann') { if (p.id === C.hostId()) { const x = text(m.x, 500); if (x) { sysMsg(__('رسالة من صاحب المكالمة: {0}', x)); toast(__('رسالة من صاحب المكالمة: {0}', x), 9000); C.chime('soft'); } } return true; }
      return false;
    }
    function pin(who, t, k) { if (!isHost) return; sh.pin = { who, text: String(t).slice(0, 2000), key: k }; push(); toast(__('ثُبّتت الرسالة، ويراها من ينضمّ لاحقًا.')); }
    function unpinIf(k) { if (isHost && sh.pin && sh.pin.key === k) { sh.pin = null; push(); } }
    function reset() { if (!isHost) sh = blank(); $('tm-pill').hidden = true; $('room-banner').hidden = true; lastRoom = 0; v = ''; }
    /** عضو جديد: يصله الحال كله. */
    const hello = (p) => { if (isHost && (sh.timer || sh.polls.length || sh.qa || sh.rooms || sh.pin)) C.send(p, { t: 'shared', s: view() }); };
    return { onData, hello, roomOf, roomName, changed, open, pin, unpinIf, reset, act, paint, get state() { return now(); }, clock };
  };
})();
