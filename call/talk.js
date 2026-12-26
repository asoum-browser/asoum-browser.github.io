'use strict';
/**
 * اتصال عصوم: الغرفة والمكالمة. حتى اثني عشر طرفًا (والصورة حتى ثمانية)، كلٌّ متصل بكلٍّ (شبكة كاملة)، بنمط «التفاوض المهذّب»
 * (perfect negotiation): صاحب المعرّف الأكبر مهذّب يتراجع عند التصادم. لكل طرف قناة بيانات واحدة (متّفق عليها،
 * id 0) للاسم والحالة والمحادثة والملفات.
 *
 * في عصوم: window.talkApi (preload/talk.js) يعطي حال النفق ونسخ الرابط والعنوان والمواعيد والتفضيلات. وعلى الويب
 * (الصفحة المنشورة) لا جسر: الحافظة من المتصفّح، والتفضيلات فيه.
 *
 * هنا الغرفة والإذن والاتصال والمحادثة والتسجيل. وما سواها في ملفّاته (2.0.41): الأجهزة والتمويه media.js، والواجهة
 * ui.js، وأدوات الاجتماع tools.js، والشرح النصّي cc.js، وصفحة البداية home.js. تتشارك كلها سياقًا واحدًا (C أدناه).
 */
(function () {
  const S = window.AsoumSignal;
  const T = window.talkApi || null;
  const $ = (id) => document.getElementById(id);
  const __ = typeof window.__ === 'function' ? window.__ : (s, ...a) => String(s).replace(/\{(\d+)\}/g, (m, i) => (a[i] != null ? a[i] : m));
  const INVITE_BASE = 'https://asoum-browser.github.io/call/';
  // مرحِّلات التعارف: سبعة من جهات وبلدان مختلفة، جُرّب كلٌّ منها أنه يمرّر رسائلنا المؤقّتة (17 ديسمبر 2026).
  // يكفي أن يلتقي الطرفان على واحد منها، فكثرتها تحمي من حجب بعضها في بلد أو شبكة.
  const RELAYS = ['wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://relay.snort.social', 'wss://offchain.pub', 'wss://relay.nostr.net', 'wss://nostr.bitcoiner.social'];
  // الخادم الوسيط (بياناته من عامل Cloudflare، tools/turn-worker): لمن لا يُظهر عنوانه، واحتياطًا للاتصال المباشر
  const TURN_URL = 'https://asoum-turn.qiraa112233.workers.dev/ice';
  // شركات الخوادم التي يعطيها ذلك العامل. من يُخفي عنوانه لا يقبل غيرها ممّن في المكالمة (takePeerIce)
  const TURN_FIRMS = /^turns?:(?:[a-z0-9-]+\.)*(?:expressturn|cloudflare)\.com(?::|\?|$)/i;
  // للاتصال المباشر: خوادم STUN تخبر كل جهاز بعنوانه العام فقط، ومن جهات ومنافذ مختلفة كي يبقى أحدها متاحًا في البلدان
  // والشبكات التي تحجب بعضها
  const STUN = [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun.nextcloud.com:443'] },
    { urls: ['stun:global.stun.twilio.com:3478'] }
  ];
  // حتى 12 طرفًا؛ والصورة حتى 8 (فوقها تصير المكالمة صوتية، فكل جهاز يرفع صورته لكل طرف على حدة)
  const MAX_PEERS = 11;
  const MAX_VIDEO = 8;
  const CHUNK = 16 * 1024;
  const MAX_FILE = 2 * 1024 * 1024 * 1024;

  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } }
  };
  const ico = window.AsoumIco, h = window.AsoumH;
  const boot = (T && T.boot) || {};
  /** تفضيلات المستخدم (الأجهزة، والتمويه، والعرض…): في عصوم من إعداداته، وعلى الويب في المتصفّح. */
  const P = (() => { if (boot.prefs) return { ...boot.prefs }; try { return JSON.parse(store.get('asoumTalkPrefs') || '{}') || {}; } catch { return {}; } })();
  function savePrefs(patch) { Object.assign(P, patch); if (T && T.prefs) T.prefs(patch).catch(() => {}); else store.set('asoumTalkPrefs', JSON.stringify(P)); }
  /** آيفون وآيباد: سفاري وكل متصفّح عليهما بمحرّكه. */
  const IOS = /iP(?:hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const toastEl = $('toast');
  let toastT = 0;
  /** رسالة عابرة، ومعها زرّ إن أُعطي {label, on}. */
  function toast(msg, ms = 2600, act = null) {
    toastEl.replaceChildren(h('span', { text: msg }), act ? h('button', { type: 'button', text: act.label, on: { click: () => { toastEl.hidden = true; act.on(); } } }) : '');
    toastEl.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, ms);
  }

  // ── الغرفة ───────────────────────────────────────────────
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* */ } },
    del: (k) => { try { sessionStorage.removeItem(k); } catch { /* */ } }
  };
  /*
   * رابط قصير (2.0.43، signal.js: codeOf): يُسأل عن رابط الغرفة الذي هو اسمه، ثم تُحمَّل الصفحة به. وما وصل يُذكر في هذا
   * التبويب وحده، فيبقى القصير في شريط العنوان ويعمل بعد تحديث الصفحة.
   */
  const code = S.codeIn(location.hash);
  const link = S.readLink((code && ss.get('asoumTalkLink:' + code)) || location.hash);
  let room = link.room;       // يتبدّل قبل الدخول وحده: إن غيّر منشئ المكالمة طريقة الاتصال (moveRoom)
  if (!T) addEventListener('hashchange', () => { if (!(window.__asoumTalk && window.__asoumTalk.joined)) location.reload(); });      // رابط آخر لُصق في التبويب نفسه
  /*
   * المكالمات يُنشئها عصوم وحده (2.0.40): الرابط توقيع عصوم وسرّ الغرفة يُشتقّ منه (signal.js: linkRoom). الصفحة لا
   * تنشئ غرفة: في عصوم تطلبها من العملية الرئيسية (talk-mint.js)، وفي متصفّح آخر تقول إن المكالمات تُنشأ من عصوم.
   * ورابط لم يوقّعه عصوم (مختلَق، أو ناقص، أو من نسخة قديمة) لا يُدخَل به. ولا يُطلب مايك ولا كاميرا قبل رابط صالح.
   */
  // صفحة بداية المكالمات (home.js): تبويب بلا غرفة في عصوم
  window.AsoumRelays = RELAYS;
  if (T && boot.home) { window.AsoumTalkHome({ T, $, __, toast }); return; }
  if (code && S.codeIn(room) === code) { openCode(); return; }
  /** ينتظر بطاقة الرمز القصير، ويقول ما ينتظره. */
  async function openCode() {
    $('lobby').hidden = true; $('notice').hidden = false; document.title = __('اتصال عصوم');
    const say = (t, s) => { $('notice-t').textContent = t; $('notice-s').textContent = s; };
    say(__('تُفتح المكالمة…'), '');
    let net = 0; const t0 = Date.now();
    const tick = setInterval(() => {
      const w = Date.now() - t0;
      if (w > 9000 && !net) say(__('لا يصل هذا الجهاز إلى خوادم التعارف'), __('تأكّد من اتصالك بالإنترنت. تُعاد المحاولة وحدها.'));
      else if (w > 5000 && net) say(__('بانتظار صاحب المكالمة…'), __('تُفتح المكالمة وحدها حين يصل. وإن طال الانتظار فتأكّد أن الرابط كامل.'));
    }, 500);
    if (T && T.home) { $('notice-a').hidden = false; $('notice-home').onclick = () => { T.home().catch(() => {}); }; }
    let relays = null; if (T && T.info) try { relays = (await T.info()).relays; } catch { /* */ }
    S.resolve(code, relays || RELAYS, (c) => {
      clearInterval(tick);
      const l = c.room + S.linkTail(c.gate);
      if (T && T.resolved) { T.resolved(l).catch(() => {}); return; }
      ss.set('asoumTalkLink:' + code, l);
      if (ss.get('asoumTalkLink:' + code) !== l) history.replaceState(null, '', location.pathname + location.search + '#' + l);      // متصفّح يمنع التخزين
      location.reload();
    }, (s) => { net = s.open; }).catch(() => { clearInterval(tick); say(__('رابط المكالمة غير صالح'), ''); });
  }
  let secret = S.linkRoom(room);
  if (!secret) {
    if (!room && T && T.newCall) { T.newCall().catch(() => {}); return; }
    const legacy = /^[A-Za-z0-9_-]{43}$/.test(room);
    $('lobby').hidden = true; $('notice').hidden = false;
    $('notice-t').textContent = !room ? __('تُنشأ المكالمات من متصفّح عصوم وحده') : legacy ? __('رابط من نسخة قديمة من عصوم') : __('رابط المكالمة غير صالح');
    $('notice-s').textContent = !room ? __('لتنضمّ إلى مكالمة افتح رابط الدعوة الذي أُرسل إليك كاملًا.')
      : legacy ? __('صارت المكالمات تُنشأ بروابط يوقّعها عصوم. اطلب من صاحب المكالمة أن يحدّث عصوم وينشئها من جديد.')
        : __('لم يُنشئ هذا الرابطَ متصفّحُ عصوم، أو نُسخ ناقصًا. اطلب من صاحب المكالمة رابطها كاملًا.');
    document.title = __('اتصال عصوم');
    if (T && T.home) { $('notice-a').hidden = false; $('notice-home').onclick = () => { T.home().catch(() => {}); }; }
    return;
  }
  /*
   * صاحب المكالمة: من أنشأ عصومُه الغرفة، ولو أغلق تبويبها وعاد إليها (2.0.41، main/talk.js: ownRoom). يأذن بالدخول
   * ويضبط المكالمة، ويُثبت للأعضاء أنه صاحبها بتوقيع لا يصنعه غيره (hostKey). والوسم ?new=1 لمن أنشأها في تبويبه.
   */
  if (T && new URLSearchParams(location.search).get('new') === '1') ss.set('asoumTalkHost', room);
  if (/[?&](?:new|go)=/.test(location.search)) { try { const q = new URLSearchParams(location.search); q.delete('new'); q.delete('go'); const qs = q.toString(); history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch { /* */ } }
  const isHost = !!boot.host || !!(T && ss.get('asoumTalkHost') === room);
  let hostKey = (boot.host && boot.host.key) || '';
  // الرابط الذي يُعرض: القصير عند صاحبها ومن دخل به. ومن دخل بطويل (قد يكون صاحبها على نسخة لا تعرف القصير) يبقى له
  const short = !!code || !!boot.short || !!(isHost && hostKey);
  const mayStart = S.early(room);   // يبدأ المدعوون قبل وصول صاحبها (بِتٌّ من الرابط نفسه، ويبقى إن تبدّل)
  let way = S.wayOf(room);          // طريقة الاتصال التي اختارها منشئها: direct | server | broker (من الرابط نفسه)
  /*
   * الدخول المباشر وصاحب المكالمة غائب (2.0.42). كان إذنه محفوظًا عنده وحده، فمن دخل بعد خروجه ولم يجد من يعرف الإذن عدّها
   * بإذنه وانتظره. فصار يُعرف في غيابه بتوقيعه، فلا يفتحها غيره:
   *  - gate: إذن الدخول ووقته موقّعين. والأحدث هو المعتمد: إن قال بعده إنها بإذنه أو أقفلها فهو ما يلزم. يأتي من رابط
   *    الدعوة (signal.js: readLink) لمن لم يدخلها قط ولم يجد فيها أحدًا، ومن هذا الجهاز إن دخلها قبل، وممّن فيها.
   *  - rules: إعدادات المكالمة موقّعة، يعطيها من فيها لمن يدخل وصاحبها غائب، فتبقى كما تركها، ومن أُخرج يبقى خارجًا.
   */
  const SETTLE = 4000;
  let gate = null;           // {o: 1 مباشر | 0 بإذن أو مقفلة، t: وقته، s: التوقيع}
  let gateLive = false;      // وصل الآن ممّن في المكالمة، لا من الرابط ولا من مخزن هذا الجهاز
  let sigAt = 0;             // متى فُتح أوّل مرحِّل: قبل أن تمضي SETTLE قد يكون في المكالمة من يقول غير ما في الرابط
  let rules = null, rulesKey = '';     // {r: نصّها، s: التوقيع، t}
  const openRule = () => mayStart || !!(gate && gate.o === 1);
  const openNow = () => mayStart || (openRule() && (gateLive || (sigAt > 0 && Date.now() - sigAt > SETTLE)));

  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
  /*
   * هويّة هذا الجهاز في الغرفة: من عاد إليها من جهازه نفسه هو العضو السابق، فلا يُطلب له إذن جديد ولو من تبويب آخر أو
   * بعد إعادة التشغيل. في عصوم من العملية الرئيسية (boot.sk)، وفي المتصفّحات الأخرى من مخزنها.
   *
   * وتبويب ثانٍ للغرفة نفسها في المتصفّح والأول مفتوح: هويّة أخرى له، فلا يختلط الاثنان. يُعرف ذلك بقفل من المتصفّح
   * (Web Locks) يمسكه التبويب ما دام حيًّا ويُحرَّر لحظة إغلاقه أو انهياره: claim().
   */
  const isKey = (x) => /^[0-9a-f]{64}$/.test(String(x || ''));
  const roomTag = S.idOf(window.AsoumNostr.bytesToHex(window.AsoumNostr.sha256(new TextEncoder().encode('dev|' + room))));
  const devStore = 'asoumTalkDev:' + roomTag, gateStore = 'asoumTalkGate:' + roomTag;
  let dev = [boot.sk, ss.get('asoumTalkKey:' + room), store.get(devStore)].find(isKey) || hex(32);
  async function claim() {
    if (isKey(boot.sk)) return;
    const mine = ss.get('asoumTalkKey:' + room) === dev;
    // تحديث الصفحة: قفل الوثيقة السابقة قد يتأخّر تحريره لحظة، فيُعاد السؤال قليلًا
    let got = await hold(dev, mine ? 12 : 1);
    if (!got) { dev = hex(32); me.id = S.idOf(dev); hi1 = null; got = await hold(dev, 1); } else if (!isKey(store.get(devStore))) store.set(devStore, dev);
    ss.set('asoumTalkKey:' + room, dev);
  }
  function hold(sk, tries) {
    if (!navigator.locks) return Promise.resolve(true);
    return new Promise((done) => {
      const go = (n) => {
        navigator.locks.request('asoumTalk:' + S.idOf(sk), { ifAvailable: true }, (l) => {
          if (l) { done(true); return new Promise(() => {}); }        // يبقى ممسوكًا ما دام التبويب
          if (n > 1) setTimeout(() => go(n - 1), 150); else done(false);
          return undefined;
        }).catch(() => done(true));
      };
      go(tries);
    });
  }
  const me = { id: S.idOf(dev), name: '', mic: true, cam: true, hand: 0, comp: false };
  // المايك والكاميرا كما تركهما المستخدم: تحديث الصفحة لا يفتح ما أغلقه (في هذا التبويب لهذه الغرفة)
  try { const mc = JSON.parse(ss.get('asoumTalkMedia:' + room) || 'null'); if (mc) { me.mic = mc.mic !== false; me.cam = mc.cam !== false; } } catch { /* */ }
  const saveMedia = () => ss.set('asoumTalkMedia:' + room, JSON.stringify({ mic: me.mic, cam: me.cam }));
  const sid = hex(4);        // هذا التحميل للصفحة: يميّز الاتصال الجديد من القديم بعد التحديث

  /*
   * الإذن بالدخول (غرفة الانتظار): صاحب المكالمة يقرّر من يدخل، ومن لم يُؤذن له لا يتّصل بأحد ولا يرى ولا يسمع.
   * policy عند صاحبها يُحفظ في التبويب، وعند غيره يصله منه في قناة البيانات. admitted: من أُذن له (ومن دخل
   * والدخول مباشر). كل طرف يتّصل بصاحب المكالمة وبمن أُذن له فقط.
   */
  // recAll: يسجّل الجميع؛ وإلا صاحب المكالمة ومن في recAllowed وحدهم
  let policy = { wait: true, chat: true, files: true, title: '', recAll: false, recAllowed: [], micAll: true, camAll: true, scrAll: true, except: {}, banned: [], lock: false, react: true, tools: false };
  /*
   * تحكّم صاحب المكالمة بالأعضاء (2.0.41): المايك والكاميرا ومشاركة الشاشة، للجميع أو لعضو بعينه، والإخراج.
   * micAll/camAll/scrAll: الأصل للجميع. except: من يخالف الأصل (المعرّف ← ما خالف فيه). banned: من أُخرجوا.
   * صاحب المكالمة يمنع ويأذن فقط، ولا يفتح مايك أحد ولا كاميرته. والمنع يُنفَّذ عند العضو نفسه وعند كل من يستقبل
   * منه (paintAllowed: لا يُسمع ولا يُرى)، فلا يكفي أن يتجاهله طرف معدَّل أو قديم.
   */
  const KINDS = ['mic', 'cam', 'scr'];
  const isId = (x) => /^[0-9a-f]{16}$/.test(String(x || ''));
  const may = (id, kind) => ((id === me.id ? isHost : id === hostId) ? true : (policy[kind + 'All'] !== false) !== ((policy.except || {})[id] || []).includes(kind));
  /** صاحبها فيها الآن، متّصل بي (لا مربّع باقٍ له بعد خروجه). */
  const hostHere = () => !!(hostId && peers.get(hostId) && peers.get(hostId).dcOpen);
  const isBanned = (id) => (policy.banned || []).some((b) => b.id === id);
  let admitted = new Set();
  // من أثبت هويّة جهازه (devProof): معرّفه لا يُقبل بعدها بلا إثبات، فلا يدخل أحد بمعرّف غيره
  const cert = new Set();
  let oldGuests = {};
  if (isHost) {
    const j = (x) => { try { return JSON.parse(x || 'null') || {}; } catch { return {}; } };
    const was = j(boot.host && boot.host.state), tab = j(ss.get('asoumTalkState:' + room));
    const st = tab.policy ? tab : was;
    policy = Object.assign(policy, st.policy || {});
    if (!policy.title && boot.host && boot.host.title) policy.title = boot.host.title;
    for (const x of st.admitted || []) if (isId(x)) admitted.add(x);
    for (const x of st.cert || []) if (isId(x)) cert.add(x);
    oldGuests = st.guests || {};
    gate = readGate(st.gate);
  } else {
    let kept = null; try { kept = boot.gate || JSON.parse(store.get(gateStore) || 'null'); } catch { kept = null; }
    gate = readGate(kept);
    if (link.gate && !(gate && gate.t >= link.gate.t)) { const v = readGate(link.gate); if (v) { gate = v; keepGate(); } }
  }
  // حال الغرفة عند صاحبها: في التبويب (تحديث الصفحة)، وفي عصوم (إغلاق التبويب والعودة، والمواعيد بعد إعادة التشغيل)
  let saveT = 0;
  const savePolicy = () => {
    if (!isHost) return;
    const st = JSON.stringify({ policy, admitted: [...admitted].slice(-200), cert: [...cert].slice(-300), guests: Object.fromEntries(guestNums), gate: myGate() });
    ss.set('asoumTalkState:' + room, st);
    if (T && T.saveState) { clearTimeout(saveT); saveT = setTimeout(() => T.saveState(st).catch(() => {}), 400); }
  };
  const isOpen = () => !policy.wait && !policy.lock;
  function readGate(g) {
    const o = g && g.o === 1 ? 1 : 0, t = Number(g && g.t);
    return Number.isSafeInteger(t) && t > 0 && S.hostSaid(room, 'gate', `${o}|${t}`, g.s) ? { o, t, s: g.s } : null;
  }
  /** عند صاحبها: إذن الدخول الآن موقّعًا. يُوقَّع حين يتغيّر، ووقته لا يرجع ولو أُخّرت ساعة الجهاز. */
  function myGate() {
    if (!isHost || !hostKey) return null;
    const o = isOpen() ? 1 : 0;
    if (!gate || gate.o !== o) { const t = Math.max(Date.now(), gate ? gate.t + 1 : 0); gate = { o, t, s: S.hostSign(hostKey, room, 'gate', `${o}|${t}`) }; }
    return gate;
  }
  function keepGate() { const s = JSON.stringify(gate); if (isKey(boot.sk) && T && T.gate) T.gate(s).catch(() => {}); else store.set(gateStore, s); }
  /*
   * ما أحمله من كلمته في رسائل التعارف. gl: سمعتها منه أو ممّن سمعها منه الآن؛ وبلاها هي من رابط أو من مخزن، وقد يكون
   * غيّرها بعدها وهو حاضر، فلا يتّصل بها اثنان قبل مهلة SETTLE.
   */
  const word = () => (isHost ? { g: myGate() || undefined, gl: 1 } : gate ? { g: gate, gl: gateLive ? 1 : undefined } : {});
  /** عند غيره: كلمة أحدث تحلّ محلّ ما عندي، وتُحفظ في هذا الجهاز. live: ممّن في المكالمة الآن، لا من رابط. */
  function takeGate(g, live = true) {
    if (isHost || !g || typeof g !== 'object') return;
    const t = Number(g.t);
    if (gate && (!(t >= gate.t) || (t === gate.t && (gateLive || !live)))) return;
    const v = readGate(g);
    if (!v) return;
    const was = openRule(), could = openNow(); gate = v; if (live) gateLive = true;
    keepGate();
    if (openRule() !== was) { paintInvite(); renderStatus(); layout(); if (!joined) paintLobby(); }
    if (joined && !hostId && !could && openNow()) sayHi();       // من ينتظر مثلي يعرفني الآن
  }
  // رابط أحدث للغرفة نفسها فُتح في عصوم وهذا تبويبها: إذنه يصل إلى من ينتظر هنا (tabs.js: createInternal)
  if (T && T.onLink) T.onLink((tail) => takeGate(S.readLink(room + String(tail || '')).gate, false));
  /** رابط الدعوة: معه إذن صاحبها ما دام الدخول مباشرًا. ويظهر في شريط العنوان، وفي عصوم فتحه مرّة أخرى يعود إلى هذا التبويب. */
  let invite = '', sentLink = false;
  function paintInvite(again) {
    const h1 = short ? '#' + S.codeOf(room) : '#' + room + (mayStart ? '' : S.linkTail(isHost ? myGate() : gate)), l = INVITE_BASE + h1;
    if (l === invite) { if (again) $('invite').value = l; return false; }
    invite = l; $('invite').value = l;
    try { if (T && T.setRoom) T.setRoom(l); else if (location.hash !== h1) history.replaceState(null, '', location.pathname + location.search + h1); } catch { /* */ }
    return true;
  }
  paintInvite();
  /** تغيّر إذن الدخول عند صاحبها: يتبعه الرابط، ويُخبَر به من ينتظر ومن يقف في شاشة الدخول. */
  function gateChanged() {
    const g = myGate();
    if (paintInvite() && isOpen() && (sentLink || joined)) toast(__('تغيّر رابط الدعوة. أرسل الجديد لمن لم يدخل بعد.'), 6000, { label: __('نسخ'), on: () => copy(invite) });
    if (g && signal) signal.send({ type: 'gate', from: me.id, g, gl: 1 }).catch(() => {});
    keepCard();
  }
  /*
   * بطاقة الرابط القصير. من يسأل عنها يجيبه صاحبها حالًا، وإلا فأحد من في المكالمة. وتُحفظ في المرحِّلات إن كانت تبدأ في
   * غيابه (مباشر، أو «يبدأ المدعوون قبل وصولي»). وما حُفظ ثم صار بإذنه يُحفظ مكانه أنه بإذنه.
   */
  let cardT = 0, cardAt = 0, carded = '';
  function sayCard() { cardAt = Date.now(); const g = isHost ? myGate() : gate; if (signal) signal.send({ type: 'card', r: room, g: g || undefined }, true).catch(() => {}); }
  function onSide(m) {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'card') { cardAt = Date.now(); clearTimeout(cardT); cardT = 0; return; }
    if (m.type !== 'ask' || cardT || Date.now() - cardAt < 1200) return;
    if (isHost) { sayCard(); return; }
    const on = joined ? [...peers.values()].filter((p) => p.dcOpen) : [];
    if (on.length) cardT = setTimeout(() => { cardT = 0; sayCard(); }, 900 + 500 * on.filter((p) => p.id < me.id).length);
  }
  function keepCard() {
    if (!isHost || !hostKey || !signal) return;
    const g = myGate(), was = ss.get('asoumTalkCard:' + room) || (policy.card ? '1' : '');
    if (!mayStart && !(g && g.o === 1) && !was) return;
    const k = room + '|' + (g ? g.t : 0); if (carded === k) return; carded = k;
    const s0 = signal; ss.set('asoumTalkCard:' + room, '1'); if (!policy.card) { policy.card = true; savePolicy(); }
    if (T && T.saveState) { clearTimeout(saveT); T.saveState(ss.get('asoumTalkState:' + room) || '').catch(() => {}); }      // الآن لا بعد لحظة: ما في البطاقة هو ما عند صاحبها ولو أغلق التبويب فورًا
    S.cardEvent(room, g, hostKey).then((e) => { if (signal === s0) s0.keep(e); }).catch(() => { carded = ''; });
  }
  let hostId = null;         // عند غير صاحبها: معرّف صاحب المكالمة
  let hostSure = false;      // أثبت أنه صاحبها بتوقيعه (2.0.41)؛ وإلا فكما أعلن نفسه (نسخة أقدم)
  const denied = new Set();
  const knocks = new Map();  // id → بطاقة الطلب
  let knockState = null;     // عند الضيف: null | 'waiting'
  me.name = P.name || store.get('asoumTalkName') || '';
  $('name').value = me.name;

  let env = { tunnel: false, relays: null, ice: null };
  let directOk = true;
  let screen = null;         // MediaStream مشاركة الشاشة
  let signal = null;
  let helloTimer = 0;
  let joined = false;
  let entering = 0, entries = 0;             // أدخل الآن ولم يُعرف طريقي بعد (join): لا أُعلن نفسي ولا أتّصل بأحد
  const peers = new Map();   // id → peer

  // ── السياق المشترك بين ملفّات الصفحة ──
  const evs = new Map();
  /*
   * الجوال والبطارية (2.0.43): أكثر ما يستهلكها في المكالمة ضغط الصورة وفكّها. فمع الجوال يُقدَّم H.264، وفي هواتف
   * اليوم شريحة له، بدل VP8 الذي يُحسب بالمعالج. وصورته 720 بـ24 صورة في الثانية، وهي فوق ما يظهر على شاشة صغيرة.
   */
  const PHONE = IOS || /Android/.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) <= 600);
  const isH264 = (c) => /h264/i.test((c && c.mimeType) || '');
  function h264First(tx) {
    try {
      const l = RTCRtpReceiver.getCapabilities('video').codecs, a = l.filter(isH264);
      if (a.length) tx.setCodecPreferences([...a, ...l.filter((c) => !isH264(c))]);
    } catch { /* */ }
  }
  const lean = (p) => PHONE || p.ph === true;      // المكالمة مع جوال، من أيّ الطرفين
  const C = {
    phone: PHONE,
    $, __, T, P, savePrefs, ios: IOS, get room() { return room; }, isHost, me, peers, ss, toast,
    on: (e, f) => { if (!evs.has(e)) evs.set(e, []); evs.get(e).push(f); },
    emit: (e, ...a) => { for (const f of evs.get(e) || []) { try { f(...a); } catch (x) { console.error('[talk]', e, x); } } },
    send: (p, o) => sendTo(p, o), broadcast: (o) => broadcast(o),
    toHost: (o) => { const p = peers.get(hostId); if (p && p.dcOpen) sendTo(p, o); else toast(__('صاحب المكالمة ليس فيها الآن.')); },
    policy: () => policy, hostId: () => hostId, may: (id, k) => may(id, k), canRecord: () => canRecord(),
    nameOf: (p) => nameOf(p), whoIs: (id) => (id === me.id ? myName() : peers.has(id) ? nameOf(peers.get(id)) : __('ضيف')),
    same: (id) => tools.roomOf(id) === tools.roomOf(me.id),
    // الكاميرا مطلوبة ما دامت صورتها تُعرض أو تُرسل: وإلا أُغلقت وانطفأ ضوؤها
    wantCam: () => me.cam && !me.comp && !screen && !audioOnly && (joined || !$('lobby').hidden),
    sharing: () => !!screen, recording: () => !!rec, startRec: () => startRec(), stopRec: () => stopRec(), lastRec: () => lastRec, showRec: () => showRec(),
    mirrored: () => P.mirror !== false && !media.rear(),
    mayReact: () => isHost || policy.react !== false,
    react: (e) => { castRoom({ t: 'react', e }); ui.fly(e, __('أنت'), document.querySelector('.tile.me')); },
    speakerTile: () => { const p = peers.get(speaker); return p ? p.tile : null; },
    sysMsg: (t) => sysMsg(t), chime: (k) => chime(k), saveBlob: (b, n) => saveBlob(b, n), paintInto: (g, w, hh) => paintInto(g, w, hh),
    openSettings: () => (joined ? ui.showPanel('set') : lobbyPanel('set')), openFx: () => (joined ? ui.showPanel('fx') : lobbyPanel('fx')),
    ownBg: () => ownBg(), setOwnBg: (f) => setOwnBg(f), bgBitmap: (id) => bgBitmap(id)
  };
  const media = C.media = window.AsoumTalkMedia(C);
  const local = media.local;         // ما يُعرض ويُرسل: المايك والكاميرا بعد المعالجة
  const ui = C.ui = window.AsoumTalkUI(C);
  const tools = C.tools = window.AsoumTalkTools(C);
  const cc = C.cc = window.AsoumTalkCc(C);
  let speaker = '';                  // آخر من تكلّم (لطرق العرض)

  /*
   * نسخ الرابط: جسر عصوم، ثم حافظة المتصفّح، ثم الطريقة القديمة (execCommand). وإن رفض المتصفّح كلّها تظهر
   * خانة فيها الرابط محدَّدًا لينسخه المستخدم بنفسه (خانة الدعوة في شاشة الدخول لا تُرى أثناء المكالمة).
   */
  async function copy(text) {
    let ok = false;
    if (T && T.copy) { try { const r = await T.copy(text); ok = !!(r && r.ok); } catch { /* */ } }
    if (!ok && navigator.clipboard && window.isSecureContext) { try { await navigator.clipboard.writeText(text); ok = true; } catch { /* */ } }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    if (ok) { toast(__('نُسخ رابط الدعوة.')); return; }
    showLinkBox(text);
  }
  function showLinkBox(text) {
    let box = $('linkbox');
    if (!box) {
      box = document.createElement('div'); box.id = 'linkbox'; box.className = 'linkbox';
      const t = document.createElement('div'); t.className = 'lb-t'; t.textContent = __('انسخ رابط الدعوة (Ctrl+C):');
      const i = document.createElement('input'); i.readOnly = true; i.dir = 'ltr'; i.id = 'linkbox-in';
      const x = document.createElement('button'); x.className = 'btn'; x.textContent = __('إغلاق'); x.onclick = () => { box.hidden = true; };
      i.addEventListener('copy', () => setTimeout(() => { box.hidden = true; toast(__('نُسخ رابط الدعوة.')); }, 50));
      box.append(t, i, x); document.body.appendChild(box);
    }
    box.hidden = false;
    const inp = $('linkbox-in'); inp.value = text; inp.focus(); inp.select();
  }
  $('copy').onclick = () => { sentLink = true; copy(invite); };
  // بطاقة الانتظار: تختفي بعد نسخ الرابط منها أو بإغلاقها، وتبقى الحالة في الشريط السفلي
  let waitDismissed = false;
  const dismissWait = () => { waitDismissed = true; $('waiting').hidden = true; };
  $('copy2').onclick = () => { sentLink = true; copy(invite); dismissWait(); };
  $('waiting-x').onclick = dismissWait;
  // رابط الدعوة في شاشة الدخول لمن أنشأ المكالمة وحده: من فتح الرابط لا حاجة له بنسخه
  $('lb-host').hidden = !isHost;
  if (isHost) {
    $('direct').checked = !policy.wait;
    $('direct').onchange = () => { policy.wait = !$('direct').checked; policy.lock = false; savePolicy(); gateChanged(); };
    $('title').value = policy.title || ''; $('name').placeholder = __('صاحب المكالمة');
  }
  const cleanTitle = (t) => String(t || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  // عنوان المكالمة: يضعه صاحبها، ويظهر للجميع أعلى المكالمة وفي عنوان التبويب وفي اسم ملف التسجيل
  function paintTitle() {
    const t = policy.title || '';
    $('call-title').textContent = t; $('call-title').hidden = !t || !joined;
    // طلبات دخول تنتظر: عددها أوّل عنوان التبويب كي يُرى من تبويب آخر
    const k = knocks.size ? '(' + knocks.size + ') ' : '';
    document.title = k + (t ? t + ' · ' + __('اتصال عصوم') : __('اتصال عصوم'));
    if (joined && T && T.setTitle) T.setTitle(t || __('اتصال عصوم'));
  }

  // ── المايك والكاميرا (media.js) ─────────────────────────
  let lastState = '';
  const myState = () => ({ t: 'state', mic: me.mic && !me.comp, cam: !audioOnly && (me.cam || !!screen), scr: !!screen && !audioOnly, hand: me.hand || 0, comp: me.comp || undefined });
  function sendState(force) { const st = myState(), k = JSON.stringify(st); if (!force && k === lastState) return; lastState = k; broadcast(st); }
  /** أزرار المايك والكاميرا، والمعاينة، ومربّعي، وحالتي عند الآخرين. */
  function applyLocal() {
    const hasCam = !!media.out('video');
    for (const id of ['l-mic', 'c-mic']) { $(id).classList.toggle('off', !me.mic); $(id).title = me.mic ? __('كتم المايك (Ctrl+D)') : __('تشغيل المايك (Ctrl+D)'); $(id).setAttribute('aria-label', $(id).title); }
    for (const id of ['l-cam', 'c-cam']) { $(id).classList.toggle('off', !me.cam); $(id).title = me.cam ? __('إيقاف الكاميرا (Ctrl+E)') : __('تشغيل الكاميرا (Ctrl+E)'); $(id).setAttribute('aria-label', $(id).title); }
    $('cam-bang').hidden = !media.err.video || media.err.video === 'none' || me.cam;
    if (!joined) paintLobby();
    const mine = document.querySelector('.tile.me');
    if (mine) mine.classList.toggle('cam-off', !(me.cam && hasCam) && !screen);
    if (joined) sendState();
  }
  C.on('media', () => { if (rec && media.out('audio')) rec.addAudio(local); applyLocal(); paintMirror(); feedAll(); tellUse(); });
  /** تنبيه عصوم (نقطة التبويب ورمز شريط العنوان): ما هو مفتوح الآن فعلًا من الكاميرا والمايك والشاشة. */
  let useWas = '';
  function tellUse() {
    if (!T || !T.capture) return;
    const on = (t) => !!t && t.readyState === 'live';
    const s = { cam: on(media.raw.video), mic: on(media.raw.audio), scr: !!screen }, k = `${s.cam}${s.mic}${s.scr}`;
    if (k !== useWas) { useWas = k; T.capture(s); }
  }
  // تعذّر فتح الجهاز لا يغيّر ما أراده المستخدم: بعد تحديث الصفحة أو العودة يُحاوَل من جديد (saveMedia للأزرار وحدها)
  C.on('cam-error', () => { ui.devError('video', joined ? $('c-cam') : $('l-cam')); });
  C.on('mic-error', () => { ui.devError('audio', joined ? $('c-mic') : $('l-mic')); });
  // الشرح له مكانه تحت الصور، فلا يغطّي وجهًا ولا اسمًا
  C.on('cc', () => { $('c-cc').classList.toggle('on', cc.on); document.querySelector('.stage').classList.toggle('has-cc', cc.on); if (joined) { paintRec(); layout(); } });
  C.on('sink', () => { for (const v of document.querySelectorAll('.tile.peer video')) media.sink(v); applyLocal(); });
  C.on('devices', () => { for (const v of document.querySelectorAll('.tile.peer video')) media.sink(v); if (!joined) paintLobby(); });
  const paintMirror = () => { const m = C.mirrored(); for (const v of [$('pv'), ...document.querySelectorAll('.fx-v video')]) v.classList.toggle('mir', m); const t = document.querySelector('.tile.me'); if (t) t.classList.toggle('mirror', !screen && m); };
  C.on('mirror', paintMirror);
  C.on('quality', () => { for (const p of peers.values()) p.sentWant = 0; applyQuality(); reportWants(); });
  const BLOCKED = { mic: () => __('أغلق صاحب المكالمة مايكك.'), cam: () => __('أوقف صاحب المكالمة كاميرتك.'), scr: () => __('أوقف صاحب المكالمة مشاركتك للشاشة.') };
  const stopped = (kind) => { if (me.comp && kind !== 'scr') { toast(__('هذا جهاز مرافق، بلا مايك ولا كاميرا.')); return true; } if (!joined || may(me.id, kind)) return false; toast(BLOCKED[kind](), 3500); return true; };
  const toggleMic = () => { if (!me.mic && stopped('mic')) return; me.mic = !me.mic; saveMedia(); media.syncMic(); };
  // الإيقاف يُغلق الكاميرا نفسها (media.syncCam) لا الصورة وحدها، فينطفئ ضوؤها
  const toggleCam = () => { if (!me.cam && stopped('cam')) return; me.cam = !me.cam; saveMedia(); applyLocal(); media.syncCam(); };
  $('pv').addEventListener('resize', () => { if (!joined) paintLobby(); });
  $('l-mic').onclick = toggleMic; $('c-mic').onclick = toggleMic;
  $('l-cam').onclick = toggleCam; $('c-cam').onclick = toggleCam;
  document.addEventListener('keydown', (e) => {
    if (!joined || !(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'd' || e.key === 'D') { e.preventDefault(); toggleMic(); }
    else if (e.key === 'e' || e.key === 'E') { e.preventDefault(); toggleCam(); }
  });

  // ── الدخول ───────────────────────────────────────────────
  // نقرة «انضمام» قبل أن تُعرف هويّة الجهاز وحال النفق تنتظرهما: لا يُدخل بهويّة تتبدّل، ولا يُتّصل مباشرة والنفق يعمل
  let booted; const ready = new Promise((r) => { booted = r; });
  async function join() {
    await ready; if (moving) await moving;
    if (joined || (env.tunnel && !directOk)) return;
    me.name = ($('name').value || '').trim().slice(0, 40);
    // صاحب المكالمة بلا اسم: «صاحب المكالمة» لا رقم ضيف (الأرقام للضيوف بلا اسم وحدهم، فأوّلهم «ضيف 1»)
    if (isHost) { policy.title = cleanTitle($('title').value); savePolicy(); unnumber(me.id); }
    store.set('asoumTalkName', me.name); savePrefs({ name: me.name });
    // تحديث الصفحة لا يُخرج من المكالمة: يُذكر في هذا التبويب وحده أنّه داخلها، فيعود إليها بعد التحديث
    ss.set('asoumTalkIn', room);
    knockState = null; lobbyPanel('');
    waitDismissed = false; $('lobby').hidden = true; $('call').hidden = false; $('ended').hidden = true;
    joined = true; t0Call = Date.now(); begun = true; openFan();
    $('pv').srcObject = null;
    addMyTile(); fitView();
    if (me.comp) { me.mic = false; me.cam = false; media.syncMic(); media.syncCam(); }
    renderStatus();
    // قبل أن أُعلن نفسي: الوسيط في مكالمته، وطريق الخادم لمن لا يُظهر عنوانه. وإن تأخّرا أُكمل، ويلحقان بمن يتّصل
    if (way === 'broker' || !bare) {
      const my = entering = ++entries;
      await Promise.race([prepare(), new Promise((r) => setTimeout(r, 5000))]);
      if (entering !== my) return;           // خرج قبل أن يتمّ (ولعلّه عاد، فتُكمل العودة)
      entering = 0;
    }
    await openSignal();
    helloTimer = setInterval(sayHello, 4000);
    setTimeout(sayHello, 150);
    renderStatus();
    $('c-host').hidden = !isHost; $('chat-sw').hidden = !isHost; $('ppl-act').hidden = !isHost;
    $('c-cc').hidden = !cc.can; $('tl-text').hidden = !cc.can;
    for (const b of ['c-mic', 'c-mic-more']) $(b).disabled = me.comp;
    applyPolicyUi();
    paintTitle(); paintClock(); tools.changed(); paintPeople();
    ui.showPanel(''); ui.fit();
  }
  // ── طريقة الاتصال ──
  /*
   * يختارها منشئ المكالمة في شاشة الدخول: ثلاث بطاقات، ومع كل واحدة ما يترتّب عليها. ويراها المدعوّ قبل أن يدخل، وله في
   * المباشر أن يُخفي عنوانه هو. وهي من الرابط نفسه، فتغييرها رابط جديد للمكالمة (main/talk.js: talk:way)، ولا تتغيّر بعد أن
   * يدخلها أحد: من دخل على أن عنوانه مخفيّ لا ينكشف.
   */
  const WAY = { direct: () => __('مباشر'), server: () => __('عبر خادم وسيط'), broker: () => __('عبر وسيط عصوم') };
  let begun = false;                       // دخلتُها من هذا التبويب
  let moving = null, movingTo = '', nextWay = '';
  let credit = null, creditT = 0;
  const bornNow = !!(boot.host && boot.host.fresh);    // وُلدت الآن، فلم يُرسل رابطها إلى أحد
  let isNew = bornNow;                                 // لا أحد فيها قطعًا: وُلدت الآن، أو صار لها رابط جديد
  const mayPick = () => isHost && !!(T && T.way) && !joined && !begun && !(here && here.n);
  function paintWay() {
    const pick = mayPick(), web = !(T && T.broker);
    $('cw').hidden = !pick; $('cw').disabled = !(isNew || here);      // حتى يُعرف أن لا أحد فيها
    for (const r of document.querySelectorAll('input[name=way]')) r.checked = r.value === (nextWay || movingTo || way);
    $('copy').disabled = !!moving; if (moving) $('invite').value = '…';
    const t = credit ? creditText(credit) : ''; if ($('cw-credit').textContent !== t) $('cw-credit').textContent = t;
    $('cw-credit').hidden = !t; $('cw-credit').classList.toggle('low', !!credit && (!credit.ok || credit.over || credit.hours < 1));
    // المدعوّ، ومنشئها بعد أن بدأت
    $('cw-g').hidden = pick;
    const hidden = !bare && way === 'direct';
    const g = isHost ? __('طريقة الاتصال: {0}', WAY[way]()) : way === 'direct' ? (hidden ? __('هذه مكالمة مباشرة، لكن اتصالك أنت يمرّ بخادم وسيط. لا يصل عنوانك إلى أحد فيها.') : __('هذه مكالمة مباشرة. الطرف الآخر يمكنه معرفة عنوان IP لجهازك.'))
      : way === 'broker' && !web ? __('تمرّ هذه المكالمة بوسيط عصوم. لا يصل عنوانك إلى أحد فيها.') : __('تمرّ هذه المكالمة بخادم وسيط. لا يصل عنوانك إلى أحد فيها.');
    if ($('cw-gt').textContent !== g) $('cw-gt').textContent = g;
    $('cw-hide').hidden = isHost || way !== 'direct'; $('hide').checked = P.hideIp === true;
    $('tunnel-s').textContent = bare ? __('الاتصال المباشر يُظهر عنوان IP الحقيقي لجهازك للطرف الآخر، ولهذا يمنعه عصوم والنفق مفعّل.') : __('تجري المكالمة خارج النفق: يرى الخادم الوسيط وخوادم التعارف عنوان IP الحقيقي لجهازك، ولا يراه من في المكالمة.');
  }
  /** رصيد وسيط عصوم المتبقي اليوم (طلبه المستخدم)، بساعات لمكالمة اثنين بالصورة. وهو لكل مستخدمي عصوم معًا. */
  function creditText(c) {
    if (!c.ok) return __('لا يعمل الوسيط الآن، فتمرّ المكالمة بالخادم الوسيط.');
    let at = ''; try { at = new Date(c.reset).toLocaleTimeString(window.__L || undefined, { hour: 'numeric', minute: '2-digit' }); } catch { /* */ }
    if (c.over) return __('نفد رصيد اليوم، فتمرّ المكالمة بالخادم الوسيط. يعود الساعة {0}.', at);
    const n = Math.floor(c.hours), num = (x) => x.toLocaleString(window.__L || undefined), all = num(Math.floor(c.total));
    return (n > 2 ? __('المتبقي اليوم: نحو {0} ساعات من {1}.', num(n), all) : n === 2 ? __('المتبقي اليوم: نحو ساعتين من {0}.', all) : n === 1 ? __('المتبقي اليوم: نحو ساعة من {0}.', all) : __('المتبقي اليوم: أقل من ساعة من {0}.', all)) + ' ' + __('يتجدّد الساعة {0}.', at);
  }
  function askCredit() {
    if (!T || !T.credit || !mayPick() || $('lobby').hidden || document.hidden || (env.tunnel && !directOk)) return;      // كل سؤال من رصيد الوسيط نفسه
    T.credit().then((c) => { credit = c && typeof c === 'object' ? c : { ok: false }; paintWay(); }, () => {});
  }
  function setWay(w) {
    if (!WAY[w] || !mayPick() || !(isNew || here)) { paintWay(); return Promise.resolve(false); }
    if (moving) { nextWay = w === movingTo ? '' : w; paintWay(); return moving; }       // اختار غيرها قبل أن يُصنع رابط الأولى
    if (w === way) { paintWay(); return Promise.resolve(true); }
    movingTo = w;
    moving = T.way(w).then((r) => !!(r && r.ok && moveRoom(r)), () => false).then((ok) => {
      const n = nextWay; moving = null; movingTo = nextWay = '';
      if (!ok) toast(__('تعذّر تغيير طريقة الاتصال.'));
      paintInvite(true); paintWay();
      return n && n !== way ? setWay(n) : ok;
    });
    paintWay();
    return moving;
  }
  /** الرابط الجديد: المكالمة نفسها بعنوانها وإعداداتها، ولصاحبها فيها هويّته ومفتاح إثباته. */
  function moveRoom(r) {
    const next = S.linkRoom(r.room);
    if (!next || joined) return false;
    const kept = ss.get('asoumTalkMedia:' + room), had = sentLink || !bornNow;
    isNew = true; sentLink = false; closeSignal();
    room = r.room; secret = next; hostKey = r.key || ''; way = S.wayOf(room);
    bare = mayShow(); via = null;
    if (isKey(r.sk)) { dev = r.sk; me.id = S.idOf(dev); }
    hi1 = null; gate = null; rules = null; rulesKey = ''; policy.card = false;
    admitted = new Set(); cert.clear(); denied.clear(); guestNums.clear();
    if (ss.get('asoumTalkHost')) ss.set('asoumTalkHost', room);
    if (kept) ss.set('asoumTalkMedia:' + room, kept);
    try { history.replaceState(null, '', location.pathname + location.search + '#' + room); } catch { /* */ }
    savePrefs({ way }); paintInvite(true); savePolicy(); lobbyStart();
    if (had) toast(__('تغيّر رابط الدعوة. أرسل الجديد لمن لم يدخل بعد.'), 6000, { label: __('نسخ'), on: () => copy(invite) });
    return true;
  }
  document.addEventListener('visibilitychange', () => askCredit());
  for (const r of document.querySelectorAll('input[name=way]')) r.onchange = () => { if (r.checked) setWay(r.value); };
  $('hide').onchange = () => { savePrefs({ hideIp: $('hide').checked }); bare = mayShow(); via = null; paintWay(); };

  /** قناة التعارف: تُفتح في شاشة ما قبل الدخول أيضًا ليُعرف من في المكالمة. */
  let sigP = null;
  function openSignal() {
    if (signal) return Promise.resolve();
    return sigP || (sigP = (async () => {
      let k, of; do { of = secret; k = await S.roomKeys(of); } while (of !== secret);      // تغيّر رابطها والمفتاح يُشتقّ
      const { topic, key } = k;
      // قناة أُغلقت (تغيّر رابط المكالمة) لا تُحدّث حال التي بعدها
      const mine = {}; mine.s = signal = new S.Signal({
        relays: env.relays || RELAYS, topic, key,
        onMessage: (m) => { if (signal !== mine.s) return; if (joined) onSignal(m); else onLobby(m); },
        onStatus: ({ open, total }) => {
          if (signal !== mine.s) return;
          relayState = { open, total }; renderStatus();
          // بعد مهلة لم يُسمع فيها غير ما في الرابط: يبدأ التعارف مع من يصل (openNow)
          if (open && !sigAt) { const at = sigAt = Date.now(); setTimeout(() => { if (sigAt === at && joined && !isHost && !hostId && openNow()) sayHi(); }, SETTLE + 100); }
        }
      });
      signal.start();
      if (short || isHost) signal.listen(S.codeOf(room), onSide).catch(() => {});
      carded = ''; keepCard();
    })().finally(() => { sigP = null; }));
  }
  function closeSignal() { const x = signal; signal = null; sigAt = 0; gateLive = false; if (x) setTimeout(() => { try { x.close(); } catch { /* */ } }, 300); }
  $('join').onclick = () => { join().catch((e) => toast(String(e && e.message || e))); };

  // ── ما قبل الدخول: من في المكالمة، والأجهزة، وطرق أخرى للانضمام ──
  let t0Call = 0;
  let here = null, askT = 0;                 // من في المكالمة الآن (عدد، ومعه الأسماء لمن أُذن له)
  const waiters = new Map();                 // عند صاحبها: من ينتظره {name, t}
  function lobbyStart() {
    here = null; waiters.clear(); paintWay();
    clearInterval(creditT); creditT = setInterval(askCredit, 60000); askCredit();
    if (env.tunnel && !directOk) return;
    openSignal().then(() => {
      clearInterval(askT);
      const ask = () => { if (joined || $('lobby').hidden) { clearInterval(askT); return; } if (here && here.n && Date.now() - here.t > 20000) { here = { n: 0 }; paintLobby(); } if (signal) signal.send({ type: 'who', from: me.id, ...(isHost ? {} : word()) }).catch(() => {}); };
      askT = setInterval(ask, 5000); setTimeout(ask, 900); setTimeout(ask, 2500);
      setTimeout(() => { if (!here && !joined) { here = { n: 0 }; paintLobby(); } }, 4500);
    }).catch(() => {});
  }
  function onLobby(m) {
    if (!m || typeof m.from !== 'string' || m.from === me.id || (m.to && m.to !== me.id)) return;
    if (m.g) takeGate(m.g, m.gl === 1);
    // صاحبها في شاشة الدخول والدخول مباشر: من ينتظره ولا يعلم يُخبَر، فلا ينتظر نقرته
    if (isHost && /^(?:hello|who)$/.test(m.type) && signal && isOpen() && !isBanned(m.from)) { const g = myGate(); if (g && !(m.g && Number(m.g.t) >= g.t)) signal.send({ type: 'gate', from: me.id, to: m.from, g, gl: 1 }).catch(() => {}); }
    if (m.type === 'here') { here = { n: Math.min(50, Math.max(1, Number(m.n) || 1)), names: Array.isArray(m.names) ? m.names.slice(0, 12).map((x) => String(x).slice(0, 40)) : null, t: Date.now() }; paintLobby(); } else if (m.type === 'hello' && isHost && !isBanned(m.from)) { waiters.set(m.from, { name: String(m.name || '').trim().slice(0, 40), t: Date.now() }); paintLobby(); } else if (m.type === 'bye') { waiters.delete(m.from); paintLobby(); }
  }
  /** سؤال من شاشة ما قبل الدخول: يجيب صاحب المكالمة، وإلا أوّل من فيها ترتيبًا. الأسماء لمن أُذن له من قبل وحده. */
  function answerWho(m) {
    const on = [...peers.values()].filter((p) => p.dcOpen), open = isHost || hostId ? isOpen() : openNow();
    if (!isHost && (hostHere() || on.some((p) => p.id < me.id))) return;
    if (!isHost && !on.length && !open) return;            // وحده ينتظر صاحبها: لم تبدأ بعد
    const known = !isBanned(m.from) && (admitted.has(m.from) || open);
    signal.send({ type: 'here', from: me.id, to: m.from, n: on.length + 1, names: known ? [myName(), ...on.map(nameOf)] : undefined, ...word() }).catch(() => {});
  }
  function paintLobby() {
    paintWay();
    const hasCam = !!media.out('video'), x = media.explain('video');
    $('pv').classList.toggle('mir', C.mirrored());
    const pvSrc = hasCam ? local : null;
    if ($('pv').srcObject !== pvSrc) $('pv').srcObject = pvSrc;
    $('pv-off').hidden = me.cam && hasCam;
    { const v = $('pv'); $('preview').classList.toggle('tall', hasCam && v.videoWidth > 0 && v.videoWidth < v.videoHeight); }
    $('pv-msg').textContent = x && media.err.video !== 'none' ? x.t : me.cam ? __('تُفتح الكاميرا…') : x ? x.t : __('الكاميرا مطفأة');
    $('pv-name').textContent = $('name').value.trim() || myName();
    $('l-blur').hidden = $('d-fx').hidden = !media.fxCan;
    $('l-blur').classList.toggle('on', !!P.fx && P.fx !== 'none');
    for (const [id, k, kind] of [['d-mic', 'mic', 'audio'], ['d-spk', 'spk', ''], ['d-cam', 'cam', 'video']]) {
      const e = kind && media.explain(kind);
      $(id).querySelector('span').textContent = e ? e.t : media.current(k) || (k === 'spk' ? __('سماعة النظام') : k === 'mic' ? __('المايك') : __('الكاميرا'));
      $(id).classList.toggle('bad', !!e);
    }
    $('d-spk').hidden = !media.canSink;
    const w = $('lb-who');
    const now = Date.now(); const wait = [...waiters.values()].filter((v) => now - v.t < 25000);
    let t = '';
    if (isHost && wait.length && !mayStart && !isOpen()) t = __('ينتظرك: {0}', wait.map((v) => v.name || __('ضيف')).join('، '));
    else if (here && here.n && now - here.t < 20000) t = here.names ? __('في المكالمة الآن: {0}', here.names.join('، ')) : __('في المكالمة الآن: {0}', here.n);
    else if (here) t = isHost || openRule() ? __('لا أحد هنا بعد') : __('لم تبدأ المكالمة بعد. تدخل وتنتظر صاحبها.');
    w.textContent = t; w.classList.toggle('some', !!t && !(here && !here.n && !wait.length));
    $('join').textContent = isHost || (here && here.names) || !here || !here.n ? __('انضمّ الآن') : __('اطلب الانضمام');
  }
  setInterval(() => { if (!joined && !$('lobby').hidden) { paintLobby(); } }, 5000);
  setInterval(() => { if (!joined && !$('lobby').hidden) $('pv-lv').firstElementChild.style.width = Math.round(media.level() * 100) + '%'; }, 90);
  /** الخلفيات أو الإعدادات تحت المعاينة. */
  let lbp = '';
  function lobbyPanel(k) {
    lbp = lbp === k ? '' : k; const el = $('lb-panel');
    el.hidden = !lbp; el.replaceChildren();
    if (lbp === 'fx') ui.paintFx(el); else if (lbp === 'set') ui.paintSet(el);
    if (lbp) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  $('name').oninput = () => paintLobby();
  $('d-mic').onclick = () => { if (media.err.audio) ui.devError('audio', $('d-mic')); else ui.menu($('d-mic'), [...ui.devItems('mic'), { el: ui.meter() }, { sep: true }, { ico: 'noise', label: __('إلغاء الضوضاء'), checked: P.noise === true, k: 'noise', on: () => media.setNoise(P.noise !== true) }]); };
  $('d-spk').onclick = () => ui.menu($('d-spk'), [...ui.devItems('spk'), { sep: true }, { ico: 'spk', label: __('جرّب السماعة'), k: 'test', stay: true, on: ui.testSpeaker }]);
  $('d-cam').onclick = () => { if (media.err.video) ui.devError('video', $('d-cam')); else ui.menu($('d-cam'), ui.devItems('cam')); };
  $('d-fx').onclick = () => lobbyPanel('fx');
  $('l-blur').onclick = () => { media.setFx(P.fx && P.fx !== 'none' ? 'none' : 'blur').then(() => { if (lbp === 'fx') ui.paintFx($('lb-panel')); }); };
  $('l-more').onclick = () => ui.menu($('l-more'), [{ ico: 'bg', label: __('الخلفيات والمؤثرات'), disabled: !media.fxCan, on: () => lobbyPanel('fx') }, { ico: 'set', label: __('الإعدادات'), k: 'set', on: () => lobbyPanel('set') }]);
  $('l-ways').onclick = () => { const o = $('ways').hidden; $('ways').hidden = !o; $('l-ways').setAttribute('aria-expanded', String(o)); };
  $('w-screen').onclick = async () => {
    let st = null; try { st = await askScreen(); } catch { return; }
    try { await join(); useScreen(st); } catch (e) { for (const t of st.getTracks()) t.stop(); toast(String(e && e.message || e)); }
  };
  $('w-comp').onclick = () => { me.comp = true; join().catch((e) => { me.comp = false; toast(String(e && e.message || e)); }); };
  $('l-home').hidden = !(T && T.home); if (T && T.home) { $('l-home').onclick = () => { T.home().catch(() => {}); }; $('gohome').hidden = false; $('gohome').onclick = () => { T.home().catch(() => {}); }; }

  /*
   * اختبار الاتصال من هذه الشبكة: لمن في بلد أو شبكة تحجب المكالمات، يرى قبل الدخول ما يصل وما يُحجب: خوادم
   * التعارف، والاتصال المباشر (STUN عبر UDP)، والخادم الوسيط وطرقه (UDP وTCP وTLS على المنفذ 443)، ووسيط عصوم. لا
   * يُرسَل فيه شيء عن المستخدم ولا يُتّصل بأحد: اتصالات تجريبية تُغلق فورًا.
   */
  function gatherCands(cfg, ms) {
    return new Promise((res) => {
      const out = [];
      let pc;
      try { pc = new RTCPeerConnection(cfg); } catch { res(out); return; }
      pc.onicecandidate = (e) => { if (e.candidate) out.push(e.candidate); };
      try { pc.createDataChannel('t'); } catch { /* */ }
      pc.createOffer().then((o) => pc.setLocalDescription(o)).catch(() => {});
      setTimeout(() => { try { pc.close(); } catch { /* */ } res(out); }, ms);
    });
  }
  function relayReach(url, ms) {
    return new Promise((res) => {
      let ws = null, done = false;
      const end = (v) => { if (done) return; done = true; try { ws && ws.close(); } catch { /* */ } res(v); };
      const t = setTimeout(() => end(false), ms);
      try { ws = new WebSocket(url); ws.onopen = () => { clearTimeout(t); end(true); }; ws.onerror = () => { clearTimeout(t); end(false); }; } catch { clearTimeout(t); end(false); }
    });
  }
  async function netTest() {
    const box = $('nettest'); const btn = $('nettest-btn');
    await ready;
    btn.disabled = true; box.hidden = false; box.textContent = __('يُختبر الاتصال من هذه الشبكة… (نحو عشر ثوانٍ)');
    const relays = env.relays || RELAYS;
    const relaysP = Promise.all(relays.map((u) => relayReach(u, 6000)));
    const directP = gatherCands({ iceServers: iceServers() }, 5000).then((c) => c.some((x) => x.type === 'srflx'));
    const ice = await getTurn();
    const relayP = ice ? gatherCands({ iceServers: ice, iceTransportPolicy: 'relay' }, 9000).then((c) => { const r = c.filter((x) => x.type === 'relay'); return r.length ? [...new Set(r.map(protoOf))] : []; }) : Promise.resolve(null);
    const brokerP = T && T.credit ? T.credit().then((c) => !!(c && c.ok), () => false) : Promise.resolve(null);
    const [rel, direct, relay, asoum] = await Promise.all([relaysP, directP, relayP, brokerP]);
    const nRel = rel.filter(Boolean).length;
    const tls = !!(relay && relay.includes('tls'));
    const names = { udp: 'UDP', tcp: 'TCP', tls: __('TLS على المنفذ 443') };
    const rows = [
      [nRel ? 'ok' : 'bad', __('خوادم التعارف: {0} من {1} تعمل', nRel, relays.length)],
      [direct ? 'ok' : 'mid', direct ? __('الاتصال المباشر: متاح') : __('الاتصال المباشر: محجوب في هذه الشبكة (يُستعمل الخادم الوسيط بدله)')],
      [relay && relay.length ? 'ok' : 'bad', !ice ? __('الخادم الوسيط: تعذّر الوصول إلى بياناته من هذه الشبكة (تُؤخذ من الطرف الآخر أثناء المكالمة)')
        : relay && relay.length ? (relay.some((x) => names[x]) ? __('الخادم الوسيط: متاح عبر {0}', relay.filter((x) => names[x]).map((x) => names[x]).join('، ')) : __('الخادم الوسيط: متاح')) : __('الخادم الوسيط: محجوب في هذه الشبكة')],
      ...(asoum === null ? [] : [[asoum ? 'ok' : 'mid', asoum ? __('وسيط عصوم: متاح') : __('وسيط عصوم: لا يُوصل إليه من هذه الشبكة الآن')]])
    ];
    let verdict;
    if (!nRel) verdict = __('لن تقوم مكالمة من هذه الشبكة: خوادم التعارف محجوبة كلها. شغّل برنامج فك الحظر (VPN) ثم أعد الاختبار.');
    else if (direct || (relay && relay.length)) verdict = direct ? __('المكالمات تعمل من هذه الشبكة.') : tls ? __('المكالمات تعمل من هذه الشبكة عبر الخادم الوسيط على المنفذ 443.') : __('المكالمات تعمل من هذه الشبكة عبر الخادم الوسيط.');
    else if (!ice) verdict = __('المكالمة ممكنة إن وصل الطرف الآخر إلى الخادم الوسيط: يرسل بياناته فيُستعمل. وإن تعذّرت فشغّل برنامج فك الحظر (VPN).');
    else verdict = __('هذه الشبكة تحجب الاتصال المباشر والخادم الوسيط معًا. شغّل برنامج فك الحظر (VPN): يعمل الخادم من خلاله.');
    box.textContent = '';
    for (const [k, t] of rows) {
      const r = document.createElement('div'); r.className = 'nt-row';
      const i = document.createElement('span'); i.className = 'nt-i ' + k; i.textContent = k === 'ok' ? '✓' : k === 'bad' ? '✗' : '–';
      const x = document.createElement('span'); x.textContent = t;
      r.append(i, x); box.appendChild(r);
    }
    const v = document.createElement('div'); v.className = 'nt-v'; v.textContent = verdict; box.appendChild(v);
    btn.disabled = false;
    window.__asoumNetTest = { relays: nRel, total: relays.length, direct, relay, ice: !!ice, asoum, verdict };
  }
  $('nettest-btn').onclick = () => { netTest().catch(() => { $('nettest-btn').disabled = false; }); };
  $('name').onkeydown = (e) => { if (e.key === 'Enter') $('join').click(); };

  let relayState = { open: 0, total: 0 };
  /** بصمة تشفير الاتصال من وصفه: يُوقَّع عليها فلا يُنقل إثبات الهويّة إلى اتصال غير صاحبه. */
  const fpOf = (sdp) => { const m = /^a=fingerprint:(\S+ [0-9A-Fa-f:]+)/m.exec(String(sdp || '')); return m ? m[1].toLowerCase() : ''; };
  let hi1 = null;
  function sayHi(to) { if (signal && !entering) signal.send({ type: 'hello', from: me.id, sid, name: me.name, to, b: bk ? 1 : undefined, ph: PHONE ? 1 : undefined, ...word(), pf: hi1 || (hi1 = S.devProof(dev, room, me.id, sid, '')) }).catch(() => {}); }
  function sayBye() { try { if (signal) signal.send({ type: 'bye', from: me.id, sid, pf: S.devProof(dev, room, me.id, sid, 'bye') }).catch(() => {}); } catch { /* */ } }
  function sayDesc(p, desc) { if (!signal || !desc) return; const to = p.id, d = outDesc(p, desc); signal.send({ type: 'desc', from: me.id, sid, to, desc: d, b: p.road === 'broker' ? 1 : undefined, ph: PHONE ? 1 : undefined, pf: S.devProof(dev, room, me.id, sid, fpOf(d.sdp)) }).catch(() => {}); }
  /** هل أثبت مرسل الرسالة أنه الجهاز صاحب المعرّف؟ */
  function proven(m) { const ok = S.checkDev(room, m, m.type === 'desc' ? fpOf(m.desc && m.desc.sdp) : ''); if (ok && !cert.has(m.from)) { cert.add(m.from); savePolicy(); } return ok; }

  function sayHello() {
    if (!signal || !joined) return;
    // أطراف وهمية: إعلان قديم من جلسة انتهت (يعيده مرحِّل) يُنشئ مربّع «يتّصل…» لا يردّ صاحبه أبدًا.
    // من لم يصلنا منه شيء (لا عرض ولا مرشّح) خلال 15 ثانية يُزال بصمت، وإن كان حقيقيًّا عاد بإعلانه التالي
    const now0 = Date.now();
    for (const p of [...peers.values()]) {
      if (!p.born) p.born = now0;
      if (!p.dcOpen && !(p.nIn > 0) && !p.pc.remoteDescription && now0 - p.born > 15000) { dropPeer(p.id, true); continue; }
      // انقطع بعد اتصال ولم يعد (أُغلق جهازه أو انقطعت شبكته): يُزال مربّعه، وإن عادت شبكته عاد وحده بلا إذن
      if (p.lostAt && now0 - p.lostAt > 40000) { const nm = nameOf(p); dropPeer(p.id, true); sysMsg(__('انقطع اتصال {0}.', nm)); continue; }
      // تعارفنا ولم يُفتح المسار خلال 12 ثانية: الخادم الوسيط احتياطًا للمباشر وللوسيط، ومحاولة أخرى لمن هو عليه
      if (p.pc.remoteDescription && p.pc.connectionState !== 'connected' && (p.road !== 'bare' || !p.relayTried) && now0 - p.born > 12000) useRelay(p, true).catch(() => {});
    }
    // عرض لم يُجَب (رسالة ضاعت في مرحِّل): يُعاد إرساله
    for (const p of peers.values()) {
      if (!p.polite && p.pc.signalingState === 'have-local-offer' && p.pc.localDescription) {
        p.waitTicks = (p.waitTicks || 0) + 1;
        if (p.waitTicks % 2 === 0) sayDesc(p, p.pc.localDescription);
      } else p.waitTicks = 0;
    }
    // ما دام أحد لم يتّصل بعد نعلن كل أربع ثوانٍ؛ وبعدها كل عشرين (لمن ينضمّ لاحقًا)
    const connected = [...peers.values()].some((p) => p.pc.connectionState === 'connected');
    const now = Date.now();
    if (connected && now - (sayHello.last || 0) < 20000) return;
    sayHello.last = now;
    sayHi();
  }

  function onSignal(m) {
    if (!m || typeof m.from !== 'string' || !/^[0-9a-f]{16}$/.test(m.from) || m.from === me.id) return;
    if (m.to && m.to !== me.id) return;
    if (m.g) takeGate(m.g, m.gl === 1);
    if (m.type === 'gate') return;
    if (m.type === 'who') { answerWho(m); return; }
    // معرّف أثبته جهازه من قبل: لا تُقبل باسمه رسالة دخول بلا إثبات
    if ((m.type === 'hello' || m.type === 'desc') && !proven(m) && cert.has(m.from)) return;
    if (m.type === 'bye') { if (!cert.has(m.from) || S.checkDev(room, m, 'bye')) { gone.set(m.from, { sid: m.sid, t: Date.now() }); dropPeer(m.from); } return; }
    // ودّع الآن، وهذه رسالة سبقت وداعه أو لحقته: لا يعود بها مربّعه
    const w = gone.get(m.from); if (w && w.sid === m.sid && Date.now() - w.t < 2500) return;
    // القناة مفتوحة من شاشة الدخول، والوسيط يُوصل إليه في نحو ثانية: من أجبته قبل ذلك ظنّني لست عليه، فتذهب المكالمة إلى الخادم.
    // أُعلن نفسي حين يتمّ، فيجيبني
    if (entering) return;
    // وصل أحد وأنا وحدي: أعلن نفسي له الآن، ولا أنتظر إعلاني الدوريّ
    if (m.type === 'hello' && !m.to && ![...peers.values()].some((x) => x.dcOpen) && Date.now() - (onSignal.nudge || 0) > 1500) { onSignal.nudge = Date.now(); sayHi(); }
    if (m.type === 'kick') { if (m.to === me.id && m.from === hostId) leave('kicked'); return; }
    // ردّ صاحب المكالمة على طلب الدخول
    if (m.to === me.id && (m.type === 'wait' || m.type === 'deny' || m.type === 'admit')) { onKnockReply(m); return; }
    let p = peers.get(m.from);
    // الطرف نفسه حدّث صفحته: اتصاله القديم انتهى، ويبدأ اتصال جديد
    if (p && m.sid && p.sid && m.sid !== p.sid && (m.type === 'hello' || m.type === 'desc')) { dropPeer(m.from, true); p = null; }
    if (!p && m.type === 'cand') {
      // مرشّح وصل قبل عرض صاحبه (المرحِّلات لا تحفظ الترتيب): يُحفظ حتى ينشأ الطرف
      const q = early.get(m.from) || [];
      if (q.length < 50 && m.cand) q.push(m.cand);
      early.set(m.from, q);
      return;
    }
    if (!p) {
      if (m.type !== 'hello' && m.type !== 'desc') return;
      // أثناء انتظار الإذن: لا يُبدأ اتصال من إعلان عامّ، بل ممّن يخاطبني بعد أن يُؤذن لي
      if (knockState === 'waiting' && m.type === 'hello' && !m.to) return;
      if (!mayConnect(m)) return;
      if (peers.size >= MAX_PEERS) { if (m.type === 'hello') signal.send({ type: 'full', from: me.id, to: m.from }).catch(() => {}); return; }
      const road = roadTo(m);
      if (road === 'relay' && via === null) { findRelay().then(() => { if (joined) onSignal(m); }); return; }      // بعد أن يُعرف الطريق إلى الخادم
      p = makePeer(m.from, road, m.ph === 1);
      p.sid = m.sid || null; p.b = m.b === 1;
      if (m.type === 'hello') sayHi(m.from);
    }
    if (!p.sid && m.sid) p.sid = m.sid;
    if (m.type === 'hello' || m.b === 1) p.b = m.b === 1;      // هل هو على الوسيط الآن؟
    if (m.type === 'relay') {
      if (takePeerIce(m.ice) && p.road === 'relay') findRelay(true);
      // طلب بياناتِ التمرير من طرف لا يصل إلى خادمها: نرسلها إليه (مشفّرة بمفتاح الغرفة)، ونتحوّل إلى التمرير معه
      if (m.ask) getTurn().then((ice) => { if (ice && signal) signal.send({ type: 'relay', from: me.id, sid, to: p.id, ice }).catch(() => {}); }).catch(() => {});
      useRelay(p, false).catch(() => {});
      return;
    }
    if (m.type === 'desc') onDesc(p, m.desc, m.b === 1).catch(() => {});
    else if (m.type === 'cand') addCand(p, m.cand);
    else if (m.type === 'full' && !p.dcOpen) { toast(__('المكالمة ممتلئة (اثنا عشر طرفًا).'), 4000); }
  }

  /*
   * من أذن له صاحب المكالمة ولم نتّصل به بعد: نخاطبه مباشرة. بلا هذا كان ضيفان أُذن لهما معًا (قبل أن يتّصل أحدهما)
   * لا يتعارفان إلا بالإعلان الدوري كل عشرين ثانية، فيبقى كلٌّ منهما لا يرى الآخر.
   */
  function meetAdmitted() {
    if (!signal) return;
    for (const id of admitted) if (id !== me.id && id !== hostId && !peers.has(id)) sayHi(id);
  }

  // ── الإذن بالدخول ───────────────────────────────────────
  const toldGate = new Map();
  function mayConnect(m) {
    const id = m.from;
    if (isBanned(id)) { if (isHost) signal.send({ type: 'deny', from: me.id, to: id, why: 'kicked' }).catch(() => {}); return false; }
    if (isHost) {
      // من أُذن له من قبل (الجهاز نفسه) يعود بلا سؤال، ولو كانت المكالمة مقفلة
      if (admitted.has(id)) return true;
      if (policy.lock) { signal.send({ type: 'deny', from: me.id, to: id, why: 'locked' }).catch(() => {}); return false; }
      if (!policy.wait) { admitted.add(id); savePolicy(); return true; }
      if (denied.has(id)) { signal.send({ type: 'deny', from: me.id, to: id }).catch(() => {}); return false; }
      if (m.type === 'hello') knock(id, m.name);
      return false;
    }
    /*
     * قبل أن يُعرف صاحب المكالمة: لا يتّصل المدعوون بعضهم ببعض، بل ينتظرونه (إلا إن كان الدخول مباشرًا، أو أنشأ الرابط
     * على أن يبدؤوا قبله). ومن خاطبني باسمي فقد أذنت له سياسة صاحبها: هو نفسه، أو عضو يعرفها.
     */
    if (!hostId) return openNow() || m.to === me.id;
    // غير صاحبها: لا يتّصل في غرفة الانتظار إلا بصاحبها وبمن أذن له
    if (id === hostId || admitted.has(id)) return true;
    if (isOpen()) return true;
    // بإذنه أو مقفلة وهو غائب: يُقال للداخل (وقد يكون في رابطه ?open) لينتظره. يقوله أوّلنا ترتيبًا
    if (m.type === 'hello' && gate && !hostHere() && ![...peers.values()].some((p) => p.dcOpen && p.id < me.id) && Date.now() - (toldGate.get(id) || 0) > 15000) {
      toldGate.set(id, Date.now()); if (toldGate.size > 200) toldGate.delete(toldGate.keys().next().value);
      signal.send({ type: 'gate', from: me.id, to: id, ...word() }).catch(() => {});
    }
    return false;
  }
  function knock(id, name) {
    if (!String(name || '').trim()) assignGuest(id); else unnumber(id);
    const nm = String(name || '').trim().slice(0, 40) || __('ضيف {0}', guestNo(id));
    signal.send({ type: 'wait', from: me.id, to: id, title: policy.title || '', ...word() }).catch(() => {});
    let k = knocks.get(id);
    if (k) { k.querySelector('.kn-n').textContent = nm; return; }
    k = document.createElement('div');
    k.className = 'knock';
    const t = document.createElement('div'); t.className = 'kn-t';
    const n = document.createElement('b'); n.className = 'kn-n'; n.dir = 'auto'; n.textContent = nm;
    t.append(n, document.createTextNode(' ' + __('يطلب الدخول إلى المكالمة')));
    const ok = document.createElement('button'); ok.className = 'btn primary'; ok.textContent = __('اسمح'); ok.onclick = () => admit(id);
    const no = document.createElement('button'); no.className = 'btn'; no.textContent = __('ارفض'); no.onclick = () => deny(id);
    k.append(t, ok, no);
    $('knocks').appendChild(k);
    knocks.set(id, k);
    layout();
    toast(__('{0} يطلب الدخول.', nm), 4000);
    chime();
    paintTitle();
  }
  // تنبيه صوتي قصير لصاحب المكالمة حين يطلب أحد الدخول
  function chime(kind) {
    if (P.sounds === false) return;
    try {
      const ac = new AudioContext(); const t = ac.currentTime;
      for (const [f, at] of kind === 'end' ? [[784, 0], [784, 0.22], [1047, 0.44]] : kind === 'soft' ? [[660, 0]] : [[880, 0], [1175, 0.16]]) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.18, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.28);
        o.connect(g).connect(ac.destination); o.start(t + at); o.stop(t + at + 0.3);
      }
      setTimeout(() => { try { ac.close(); } catch { /* */ } }, 800);
    } catch { /* */ }
  }
  function admit(id) {
    const k = knocks.get(id); if (k) k.remove(); knocks.delete(id); layout(); paintTitle();
    admitted.add(id); savePolicy();
    signal.send({ type: 'admit', from: me.id, to: id }).catch(() => {});
    broadcast({ t: 'admit', id });
    sayHi(id);
  }
  function deny(id, why) {
    const k = knocks.get(id); if (k) k.remove(); knocks.delete(id); layout(); paintTitle();
    if (!why) denied.add(id);
    signal.send({ type: 'deny', from: me.id, to: id, why }).catch(() => {});
  }
  function onKnockReply(m) {
    if (m.type === 'wait') {
      if (typeof m.title === 'string' && !isHost) { policy.title = cleanTitle(m.title); paintTitle(); }
      // ما زلت أنتظر الإذن: أطراف بدأتُ الاتصال بها من إعلاناتها لن تتّصل قبل الإذن، فتُزال (لا مربّعات «يتّصل…»)
      const live = [...peers.values()].some((p) => p.dcOpen);
      if (!live) {
        for (const id of [...peers.keys()]) dropPeer(id, true);
        if (knockState !== 'waiting') { knockState = 'waiting'; renderStatus(); layout(); }
      }
    }
    else if (m.type === 'admit') { if (knockState === 'waiting') toast(__('أذن لك صاحب المكالمة بالدخول.')); knockState = null; renderStatus(); layout(); }
    else if (m.type === 'deny' && ![...peers.values()].some((p) => p.dcOpen)) { leave(m.why === 'locked' ? 'locked' : m.why === 'kicked' ? 'kicked' : 'denied'); }
  }
  /** سياسة صاحب المكالمة لعضو (وأوّل مرّة معها إثبات أنه صاحبها، لهذا العضو وحده). ومعها نسخة موقّعة يحملها إلى من بعده (rules). */
  function policyMsg(p) {
    const f = policyNow(), w = myRules(f);
    return { t: 'policy', host: true, proof: p && hostKey ? S.hostProof(hostKey, room, me.id, p.id) : undefined, ...f, g: myGate() || undefined, r: w ? w.r : undefined, rs: w ? w.s : undefined };
  }
  function myRules(f) {
    if (!hostKey) return null;
    const k = JSON.stringify(f);
    if (!rules || rulesKey !== k) { const t = Math.max(Date.now(), rules ? rules.t + 1 : 0), r = JSON.stringify({ ...f, id: me.id, t }); rules = { r, s: S.hostSign(hostKey, room, 'rules', r), t }; rulesKey = k; }
    return rules;
  }
  /** نسخة موقّعة من إعداداته، منه أو ممّن لقيه: تُحفظ في الذاكرة لمن يدخل بعد خروجه. يعيد ما فيها إن كانت أحدث ممّا عندي. */
  function readRules(r, s, own = false) {
    if (typeof r !== 'string' || r.length > 60000 || (rules && rules.r === r) || !S.hostSaid(room, 'rules', r, s)) return null;
    let o; try { o = JSON.parse(r); } catch { return null; }
    if (!o || !isId(o.id) || (!own && !(Number(o.t) > (rules ? rules.t : 0)))) return null;     // own: من صاحبها نفسه، ولو أُخّرت ساعته
    rules = { r, s, t: Number(o.t) };
    return o;
  }
  function policyNow() {
    return { wait: policy.wait, lock: policy.lock === true, chat: policy.chat, files: policy.files, react: policy.react !== false, tools: policy.tools === true, title: policy.title || '', recAll: policy.recAll === true, recAllowed: (policy.recAllowed || []).slice(-50), micAll: policy.micAll !== false, camAll: policy.camAll !== false, scrAll: policy.scrAll !== false, except: policy.except || {}, banned: (policy.banned || []).map((b) => b.id).slice(-100), admitted: [...admitted].slice(-200), guests: Object.fromEntries(guestNums) };
  }
  // ما منعه صاحب المكالمة عنّي يُغلق الآن؛ وما أذن به لا يُفتح وحده، بل يُخبَر العضو فيفتحه متى شاء
  let wasMay = null;
  function applyMine() {
    if (!joined || isHost) return;
    const now = Object.fromEntries(KINDS.map((k) => [k, may(me.id, k)]));
    const said = [];
    if (!now.mic && me.mic) { me.mic = false; said.push(BLOCKED.mic()); media.syncMic(); }
    if (!now.cam && me.cam) { me.cam = false; said.push(BLOCKED.cam()); media.syncCam(); }
    if (said.length) { saveMedia(); applyLocal(); }
    if (!now.scr && screen) { stopScreen(); said.push(BLOCKED.scr()); }
    if (wasMay) {
      if (now.mic && !wasMay.mic) said.push(__('سمح لك صاحب المكالمة بالمايك. شغّله متى شئت.'));
      if (now.cam && !wasMay.cam) said.push(__('سمح لك صاحب المكالمة بالكاميرا. شغّلها متى شئت.'));
      if (now.scr && !wasMay.scr) said.push(__('سمح لك صاحب المكالمة بمشاركة الشاشة.'));
    }
    wasMay = now;
    for (const [k, b] of [['mic', 'c-mic'], ['cam', 'c-cam'], ['scr', 'c-screen']]) $(b).classList.toggle('locked', !now[k]);
    if (said.length) toast(said.join(' '), 4500);
  }
  // عند كل من يستقبل: عضو مُنع مايكه لا يُسمع، ومن مُنعت كاميرته أو شاشته لا تُعرض
  function paintAllowed(p) {
    if (!p.tile) return;
    const v = p.tile.querySelector('video'), near = C.same(p.id);
    v.muted = me.comp || !near || !may(p.id, 'mic');
    p.tile.classList.toggle('away', !near);
    p.tile.classList.toggle('cam-off', !p.state.cam || !may(p.id, p.state.scr ? 'scr' : 'cam'));
    p.tile.classList.toggle('screen', !!p.state.scr && may(p.id, 'scr'));
    const mi = p.tile.querySelector('.mi'), off = !p.state.comp && !(p.state.mic && may(p.id, 'mic'));
    if (!!mi.firstChild !== off) mi.replaceChildren(...(off ? [ico('micoff')] : []));
    paintHand(p.tile, p.state.hand);
  }
  /** علامة اليد المرفوعة على المربّع، بترتيب الرفع. */
  function paintHand(tile, on) {
    if (!tile) return;
    let e = tile.querySelector('.hd');
    if (!on) { if (e) e.remove(); return; }
    const n = handOrder().indexOf(on) + 1;
    if (!e) { e = h('div', { class: 'hd' }, '✋', h('b')); tile.appendChild(e); }
    e.lastChild.textContent = handOrder().length > 1 ? String(n) : '';
  }
  const handOrder = () => [me.hand, ...[...peers.values()].map((p) => p.state.hand)].filter(Boolean).sort((a, b) => a - b);
  function repaintHands() { for (const p of peers.values()) paintHand(p.tile, p.state.hand); paintHand(document.querySelector('.tile.me'), me.hand); $('pp-hand').hidden = !handOrder().length; }
  $('c-hand').onclick = () => { setHand(me.hand ? 0 : Date.now()); };
  function setHand(v) {
    me.hand = v; $('c-hand').classList.toggle('on', !!v); $('c-hand').title = v ? __('إنزال اليد') : __('رفع اليد'); $('c-hand').setAttribute('aria-label', $('c-hand').title);
    sendState(); repaintHands(); paintPeople();
  }
  $('h-hands').onclick = () => { broadcast({ t: 'hand-down' }); if (me.hand) setHand(0); };
  // ── لوحة الأعضاء عند صاحب المكالمة ──
  function setAll(kind, on) {
    if (!isHost) return;
    const ex = {};
    for (const [id, ks] of Object.entries(policy.except || {})) { const r = ks.filter((k) => k !== kind); if (r.length) ex[id] = r; }
    policy.except = ex;
    setPolicy(kind + 'All', on);
  }
  function setOne(id, kind, on) {
    if (!isHost || may(id, kind) === on) return;
    const ex = { ...(policy.except || {}) };
    const s = new Set(ex[id] || []);
    if (s.has(kind)) s.delete(kind); else s.add(kind);
    if (s.size) ex[id] = [...s]; else delete ex[id];
    setPolicy('except', ex);
  }
  function kick(id) {
    const p = peers.get(id);
    if (!isHost || !p) return;
    const nm = nameOf(p);
    policy.banned = [...(policy.banned || []).filter((b) => b.id !== id), { id, name: nm }].slice(-100);
    admitted.delete(id);
    // والدخول المباشر بالرابط يعيده من تبويب آخر: يصير الدخول بإذن
    const closed = !policy.wait;
    policy.wait = true;
    savePolicy(); gateChanged();
    if (signal) signal.send({ type: 'kick', from: me.id, to: id }).catch(() => {});
    broadcast(policyMsg());
    kickAsk = null;
    // مهلة قصيرة كي تصل الرسالة إليه قبل إغلاق القناة
    setTimeout(() => { dropPeer(id, true); applyPolicyUi(); }, 300);
    sysMsg(__('أُخرج {0} من المكالمة.', nm));
    toast(closed ? __('أُخرج {0}. صار الدخول بإذنك حتى لا يعود بالرابط.', nm) : __('أُخرج {0} من المكالمة.', nm), 4000);
  }
  function unban(id) { denied.delete(id); setPolicy('banned', (policy.banned || []).filter((b) => b.id !== id)); }
  function muteAllNow() { if (!isHost) return; broadcast({ t: 'mute-now' }); toast(__('كُتم الجميع. يستطيع كلٌّ منهم أن يفتح مايكه.')); }
  let kickAsk = null;
  const LABELS = { mic: [() => __('إغلاق مايكه ومنعه من فتحه'), () => __('السماح له بالمايك')], cam: [() => __('إيقاف كاميرته ومنعه من تشغيلها'), () => __('السماح له بالكاميرا')], scr: [() => __('منعه من مشاركة الشاشة'), () => __('السماح له بمشاركة الشاشة')] };
  /** لون ثابت لكل عضو من معرّفه. */
  const hue = (id) => String(parseInt(String(id).slice(0, 6), 16) % 360);
  const face = (id, n) => { const e = h('span', { class: 'av', text: initials(n) }); e.style.setProperty('--h', hue(id)); return e; };
  /** لوحة الأعضاء: يراها الجميع، وأزرار التحكّم لصاحب المكالمة وحده. من رفع يده أوّلًا. */
  function paintPeople() {
    const n = peers.size + 1; $('pp-n').textContent = String(n); $('c-people').title = __('الأعضاء: {0}', n);
    $('pp-hand').hidden = !handOrder().length;
    if (ui.panel !== 'people') return;
    const list = [...peers.values()].sort((a, b) => (a.state.hand || 1e15) - (b.state.hand || 1e15));
    const mk = (cls, title, fn, i, k) => h('button', { type: 'button', class: cls, title, 'aria-label': title, 'data-k': k, on: { click: (e) => { e.stopPropagation(); fn(); } } }, ico(i));
    const sub = (id, host, comp) => [host ? __('صاحب المكالمة') : '', comp ? __('جهاز مرافق') : '', tools.state.rooms ? tools.roomName(tools.roomOf(id)) : ''].filter(Boolean).join(' · ');
    const nameBox = (n1, s1) => h('div', { class: 'mem-n' }, h('span', { dir: 'auto', text: n1 }), s1 ? h('small', { text: s1 }) : null);
    const rows = [h('div', { class: 'mem me', 'data-id': me.id }, face(me.id, myName()), nameBox(myName() + ' ' + __('(أنت)'), sub(me.id, isHost, me.comp)), me.hand ? h('button', { type: 'button', class: 'mem-b hand', title: __('إنزال اليد'), text: '✋', on: { click: () => setHand(0) } }) : null, h('span', { class: 'st' + (me.mic ? '' : ' m') }, ico(me.mic ? 'mic' : 'micoff')))];
    for (const p of list) {
      const r = h('div', { class: 'mem', 'data-id': p.id }, face(p.id, p.name || guestNo(p.id) || nameOf(p)), nameBox(nameOf(p), sub(p.id, p.id === hostId, p.state.comp)));
      if (p.state.hand) r.append(isHost ? h('button', { type: 'button', class: 'mem-b hand', title: __('إنزال يده'), 'data-k': 'hand', text: '✋', on: { click: () => sendTo(p, { t: 'hand-down' }) } }) : h('span', { class: 'hand', text: '✋' }));
      if (!isHost) r.append(h('span', { class: 'st' + (p.state.mic && may(p.id, 'mic') ? '' : ' m') }, ico(p.state.mic && may(p.id, 'mic') ? 'mic' : 'micoff')));
      else if (kickAsk === p.id) r.append(h('button', { type: 'button', class: 'btn mem-yes', text: __('أخرجه'), on: { click: () => kick(p.id) } }), h('button', { type: 'button', class: 'btn', text: __('إلغاء'), on: { click: () => { kickAsk = null; paintPeople(); } } }));
      else {
        for (const [k, i] of [['mic', 'mic'], ['cam', 'cam'], ['scr', 'screen']]) {
          const on = may(p.id, k), live = on && (k === 'mic' ? p.state.mic : k === 'cam' ? p.state.cam && !p.state.scr : p.state.scr);
          r.append(mk('mem-b' + (on ? '' : ' no') + (live ? ' live' : ''), LABELS[k][on ? 0 : 1](), () => setOne(p.id, k, !on), i, k));
        }
        r.append(mk('mem-b out', __('إخراجه من المكالمة'), () => { kickAsk = p.id; paintPeople(); }, 'x', 'out'));
      }
      rows.push(r);
    }
    if (!peers.size) rows.push(h('div', { class: 'hp-note', text: __('لا أحد غيرك في المكالمة بعد.') }));
    if (isHost) for (const g of policy.banned || []) rows.push(h('div', { class: 'mem gone', 'data-id': g.id }, nameBox(__('{0} (أُخرج)', g.name || __('ضيف'))), h('button', { type: 'button', class: 'btn', title: __('يستطيع أن يطلب الدخول من جديد'), text: __('اسمح بعودته'), on: { click: () => unban(g.id) } })));
    $('h-members').replaceChildren(...rows);
    $('h-muteall').disabled = !peers.size; $('h-hands').hidden = !handOrder().length;
  }
  C.on('panel', (n) => { kickAsk = null; if (n === 'people') paintPeople(); if (n === 'host') applyPolicyUi(); if (n === 'chat') { $('unread').hidden = true; ui.paintMoreDot(); toEnd(); if (!touch.matches) $('msg').focus({ preventScroll: true }); flushSeen(); } fitView(); });
  $('c-people').onclick = $('c-members').onclick = () => ui.togglePanel('people');
  $('c-host').onclick = () => ui.togglePanel('host');
  $('c-tools').onclick = () => ui.togglePanel('tools');
  for (const k of KINDS) $('h-' + k).onchange = () => setAll(k, $('h-' + k).checked);
  $('h-muteall').onclick = (e) => { e.stopPropagation(); muteAllNow(); };

  function applyPolicyUi() {
    applyMine();
    for (const p of peers.values()) paintAllowed(p);
    const chatOff = !isHost && !policy.chat, filesOff = !isHost && !policy.files;
    $('msg').disabled = chatOff; $('send').disabled = chatOff;
    $('msg').placeholder = chatOff ? __('أغلق صاحب المكالمة المحادثة') : __('اكتب رسالة…');
    $('attach').disabled = filesOff;
    $('attach').title = filesOff ? __('أوقف صاحب المكالمة إرسال الملفات') : __('إرسال ملف');
    $('c-react').disabled = !C.mayReact();
    // التسجيل بإذن صاحب المكالمة
    const recOk = canRecord();
    $('c-rec').disabled = !recOk && !rec; $('c-rec').classList.toggle('on', !!rec);
    $('c-rec').querySelector('b').textContent = rec ? __('إيقاف التسجيل وحفظه') : __('تسجيل المكالمة');
    $('c-rec').querySelector('small').textContent = recOk ? __('فيديو MP4 على جهازك، ويُعلَم الجميع') : __('التسجيل بإذن صاحب المكالمة');
    if (rec && !recOk) { stopRec(); toast(__('أوقف صاحب المكالمة إذنك بالتسجيل، فحُفظ ما سُجّل.'), 4500); }
    if (isHost) {
      paintRecList(); paintPeople();
      $('h-acc-ask').checked = policy.wait && !policy.lock; $('h-acc-open').checked = !policy.wait && !policy.lock; $('h-acc-lock').checked = policy.lock === true;
      $('h-chat').checked = $('h-chat2').checked = policy.chat; $('h-files').checked = policy.files; $('h-react').checked = policy.react !== false; $('h-tools').checked = policy.tools === true;
      for (const k of KINDS) $('h-' + k).checked = policy[k + 'All'] !== false;
      if (document.activeElement !== $('h-title')) $('h-title').value = policy.title || '';
    }
    tools.changed();
    C.emit('policy');
  }
  const setPolicy = (k, v) => {
    if (!isHost) return;
    policy[k] = v; savePolicy(); applyPolicyUi(); broadcast(policyMsg());
    if (k === 'wait' || k === 'lock') gateChanged();
    if ((k === 'wait' || k === 'lock') && !policy.wait && !policy.lock) for (const id of [...knocks.keys()]) admit(id);
    if (k === 'lock' && v) for (const id of [...knocks.keys()]) deny(id, 'locked');
  };
  // من يدخل: بإذني، أو مباشرة بالرابط، أو لا أحد جديد
  for (const [id, wait, lock] of [['ask', true, false], ['open', false, false], ['lock', true, true]]) $('h-acc-' + id).onchange = () => { if (!$('h-acc-' + id).checked) return; policy.wait = wait; setPolicy('lock', lock); };
  $('h-chat').onchange = () => setPolicy('chat', $('h-chat').checked);
  $('h-chat2').onchange = () => setPolicy('chat', $('h-chat2').checked);
  $('h-files').onchange = () => setPolicy('files', $('h-files').checked);
  $('h-react').onchange = () => setPolicy('react', $('h-react').checked);
  $('h-tools').onchange = () => setPolicy('tools', $('h-tools').checked);
  function canRecord() { return isHost || policy.recAll === true || (policy.recAllowed || []).includes(me.id); }
  $('h-recall').onchange = () => setPolicy('recAll', $('h-recall').checked);
  // قائمة الحاضرين لصاحب المكالمة: يختار من يأذن له بالتسجيل
  function paintRecList() {
    if (!isHost) return;
    $('h-recall').checked = policy.recAll === true;
    const box = $('h-reclist');
    box.hidden = policy.recAll === true;
    $('h-recnote').hidden = policy.recAll === true;
    box.textContent = '';
    for (const p of peers.values()) {
      const l = document.createElement('label'); l.className = 'chk';
      const c = document.createElement('input'); c.type = 'checkbox'; c.dataset.id = p.id;
      c.checked = (policy.recAllowed || []).includes(p.id);
      c.onchange = () => {
        const set = new Set(policy.recAllowed || []);
        if (c.checked) set.add(p.id); else set.delete(p.id);
        setPolicy('recAllowed', [...set]);
      };
      const n = document.createElement('span'); n.dir = 'auto'; n.textContent = nameOf(p);
      l.append(c, n); box.appendChild(l);
    }
    if (!peers.size) { const e = document.createElement('div'); e.className = 'hp-note'; e.textContent = __('لا أحد في المكالمة بعد.'); box.appendChild(e); }
  }
  let titleT = 0;
  const setTitle = () => { clearTimeout(titleT); setPolicy('title', cleanTitle($('h-title').value)); paintTitle(); };
  $('h-title').oninput = () => { clearTimeout(titleT); titleT = setTimeout(setTitle, 500); };
  $('h-title').onchange = setTitle;          // انتقل إلى مفتاح قبل نصف ثانية: لا يضيع ما كتبه
  $('h-title').onkeydown = (e) => { if (e.key === 'Enter') setTitle(); };

  const early = new Map();   // مرشّحات من طرف لم ينشأ بعد
  const gone = new Map();    // من ودّع: المعرّف ← {sid، متى}
  function addCand(p, cand) {
    cand = inCand(p, cand);
    if (!cand) return;
    p.nIn = (p.nIn || 0) + 1;
    if (!p.pc.remoteDescription) { if (p.cands.length < 100) p.cands.push(cand); return; }
    p.pc.addIceCandidate(cand).catch((e) => { p.lastErr = String(e && e.message || e); });
  }
  function flushCands(p) {
    const q = p.cands.splice(0);
    for (const c of q) p.pc.addIceCandidate(c).catch((e) => { p.lastErr = String(e && e.message || e); });
  }
  // ── الطريق بين الأجهزة ─────────────────────────────────
  /*
   * يختار منشئ المكالمة طريقتها (2.0.42، فكرة المستخدم)، وهي في رابطها (signal.js: wayOf):
   *  - direct: من جهاز إلى جهاز. إن فشل (أو لم يتمّ خلال 12 ثانية) يُضاف الخادم الوسيط، ويُخبَر الطرف الآخر ليفعل مثله. ويصل
   *    عنوان كل جهاز إلى الآخر، إلا مدعوًّا اختار إخفاء عنوانه: يمرّ اتصاله هو بالخادم.
   *  - server: كل ما فيها يمرّ بالخادم الوسيط، فلا يرى طرف إلا عنوان الخادم.
   *  - broker: بين نسخ عصوم عبر وسيط عصوم (main/talk-broker.js). ومن ليس عليه (متصفّح آخر، أو شبكة تحجبه، أو نفد رصيده)
   *    فبينه وبينهم الخادم الوسيط.
   * والصوت والصورة والملفات مشفّرة من جهاز إلى جهاز (DTLS) في الثلاث، فلا يفتحها خادم ولا وسيط.
   *
   * bare: يجوز أن يصل عنوان هذا الجهاز إلى من في المكالمة. وما دام لا يجوز فلا يُتّصل مباشرة ولو تعطّل الخادم، حتى يوافق
   * صاحب الجهاز نفسه (agreed)، في هذه المكالمة وحدها. وكل جهاز يحمي عنوانه بنفسه، فلا يكشفه غيره ولو كانت نسخته معدّلة.
   *
   * p.road طريقي إلى عضو بعينه: 'bare' مباشر، 'relay' الخادم، 'broker' الوسيط. ويُعرف طريقه من رسائله (b).
   */
  const FORCE_RELAY = new URLSearchParams(location.search).get('relay') === '1';      // في الاختبار: كأنه أخفى عنوانه
  let agreed = false;
  const mayShow = () => agreed || (way === 'direct' && !FORCE_RELAY && !(P.hideIp === true && !isHost));
  let bare = mayShow();
  let turnIce = null, turnAt = 0;
  let via = null;            // طريق الخادم الذي يعمل من هنا: null لم يُعرف بعد | '' لا يعمل | udp | tcp | tls | any
  let bk = null;             // اتصالي بوسيط عصوم: {n: رقمي، ice: خادمه في هذا الجهاز}
  const roadTo = (m) => (bk && m && m.b === 1 ? 'broker' : bare ? 'bare' : 'relay');
  const protoOf = (x) => String(x.relayProtocol || (/^turns:/i.test(x.url || '') ? 'tls' : /transport=tcp/i.test(x.url || '') ? 'tcp' : x.url ? 'udp' : '')).toLowerCase();   // relayProtocol في Chromium
  const BY = { udp: (u) => /^turn:/i.test(u) && !/transport=tcp/i.test(u), tcp: (u) => /^turn:/i.test(u) && /transport=tcp/i.test(u), tls: (u) => /^turns:/i.test(u) };
  /** إعداد الاتصال (وكل مسار ملف منه). للخادم: الطريق الذي يعمل وحده، فيحجز كل اتصال مكانًا واحدًا فيه لا ثلاثة. */
  function rtc(road) {
    if (road === 'broker' && bk) return { iceServers: [bk.ice], iceTransportPolicy: 'relay' };
    if (road === 'bare') return { iceServers: iceServers() };
    const best = BY[via] && turnIce ? turnIce.map((s) => ({ ...s, urls: s.urls.filter(BY[via]) })).filter((s) => s.urls.length) : [];
    return { iceServers: best.length ? best : turnIce || [], iceTransportPolicy: 'relay' };
  }
  /** يُجرَّب الخادم من هذه الشبكة: UDP أوّلًا، ثم TCP، ثم TLS. */
  function tryRelay(ice) {
    return new Promise((res) => {
      const got = new Set(); let pc = null, done = false, soon = 0, late = 0;
      const end = () => { if (done) return; done = true; clearTimeout(soon); clearTimeout(late); try { pc && pc.close(); } catch { /* */ } res(['udp', 'tcp', 'tls'].find((k) => got.has(k)) || (got.size ? 'any' : '')); };
      try { pc = new RTCPeerConnection({ iceServers: ice, iceTransportPolicy: 'relay' }); pc.createDataChannel('t'); } catch { end(); return; }
      pc.onicecandidate = ({ candidate: c }) => {
        if (!c) { end(); return; }
        if (!/ typ relay\b/.test(c.candidate)) return;
        const k = protoOf(c); got.add(k);
        if (k === 'udp') end(); else if (!soon) soon = setTimeout(end, 1200);        // مهلة قصيرة: لعلّ UDP يصل
      };
      late = setTimeout(end, 9000);
      pc.createOffer().then((o) => pc.setLocalDescription(o)).catch(end);
    });
  }
  let finding = null, foundAt = 0;
  /** هل يعمل الخادم الوسيط من هنا؟ يُجرَّب مرّة، ويُعاد (again) إن انقطع الاتصال أو طلب المستخدم. */
  function findRelay(again) {
    if (finding) return finding;
    if (via && !again) return Promise.resolve(true);
    finding = (async () => { const ice = await getTurn(via === ''); via = ice ? await tryRelay(ice) : ''; foundAt = Date.now(); })()
      .catch(() => { via = ''; }).then(() => { finding = null; onRoute(); return !!via; });
    onRoute();
    return finding;
  }
  let bkP = null, bkN = 0;
  /** يدخل غرفته عند وسيط عصوم. في عصوم وحده. */
  function openBroker() {
    if (bk || way !== 'broker' || !T || !T.broker) return Promise.resolve(!!bk);
    if (bkP) return bkP;
    const my = ++bkN;
    return (bkP = T.broker().catch(() => null).then((r) => {
      if (my !== bkN) return false;            // خرج قبل أن يتمّ: لا يمسّ ما بعده
      bkP = null; bk = joined && r && r.ok && r.ice ? { n: r.n, ice: r.ice } : null;
      if (joined && !bk) toast(r && r.why === 'over' ? __('نفد رصيد وسيط عصوم اليوم، فتمرّ المكالمة بالخادم الوسيط.') : __('وسيط عصوم لا يعمل الآن، فتمرّ المكالمة بالخادم الوسيط.'), 5000);
      renderStatus(); return !!bk;
    }));
  }
  if (T && T.onBroker) T.onBroker((s) => { if (s && s.on === false && bk) offBroker(s.why || 'down'); });
  /**
   * انقطع الوسيط أو نفد رصيده: من كنّا عليه معًا ننتقل وإيّاه إلى الخادم، ويعلم ذلك من وصفي الجديد (onDesc). وعند نفاد الرصيد
   * يبقى الوسيط لحظات بعد خبره، فتمضي المكالمة عليه حتى يُفتح الطريق الآخر.
   */
  function offBroker(why) {
    bk = null;
    const mine = [...peers.values()].filter((p) => p.road === 'broker');
    for (const p of mine) { p.road = bare ? 'bare' : 'relay'; p.moved = true; }
    if (joined && mine.length) toast(why === 'over' ? __('نفد رصيد وسيط عصوم اليوم، فتنتقل المكالمة إلى الخادم الوسيط.') : __('انقطع وسيط عصوم، فتنتقل المكالمة إلى الخادم الوسيط.'), 5000);
    renderStatus();
    if (mine.length) (bare ? Promise.resolve() : findRelay()).then(() => { for (const p of mine) if (peers.get(p.id) === p && p.moved) reroute(p); });
  }
  const closeBroker = () => { bk = null; bkP = null; bkN++; if (way === 'broker' && T && T.broker) T.broker(true).catch(() => {}); };
  /** ما يلزم قبل أوّل اتصال. */
  function prepare() {
    if (way === 'broker' && T && T.broker) return openBroker().then((ok) => ok || bare || findRelay());
    return bare ? Promise.resolve(true) : findRelay();
  }
  /** عُرف طريق الخادم أو تغيّر: من لم يتّصل بعد يُعاد اتصاله به، وتظهر البطاقة إن لم يعمل. */
  function onRoute() {
    if (!finding && via) for (const p of peers.values()) if (p.road === 'relay' && p.pc.connectionState !== 'connected' && p.route !== routeOf('relay')) reroute(p);
    paintRoute(); renderStatus();
  }
  const routeOf = (road) => (road === 'relay' ? `relay:${via}:${turnAt}` : road);
  function reroute(p) { p.route = routeOf(p.road); p.moved = false; p.reAt = Date.now(); try { p.pc.setConfiguration(rtc(p.road)); } catch { /* */ } try { p.pc.restartIce(); } catch { /* */ } }
  /** بطاقة «الخادم الوسيط لا يعمل»: لمن أمامه أحد لا يتّصل به إلا عبره. */
  function paintRoute() {
    const on = [...peers.values()], off = joined && !bare && via === '' && on.some((p) => p.road === 'relay') && !on.some((p) => p.pc.connectionState === 'connected');
    $('norelay').hidden = !off; $('nr-again').disabled = !!finding;
  }
  $('nr-again').onclick = () => { findRelay(true); };
  $('nr-bare').onclick = () => {
    agreed = true; bare = true;
    for (const p of peers.values()) if (p.road === 'relay' && p.pc.connectionState !== 'connected') { p.road = 'bare'; reroute(p); }
    paintRoute(); renderStatus();
  };
  /*
   * ما يخرج من هذا الجهاز إلى من لا يُظهر له عنوانه: مرشّحات التمرير وحدها، وبلا العنوان الذي خلفها (raddr: بعض المتصفّحات
   * تكتبه). Chromium لا يجمع غيرها مع iceTransportPolicy، وهذا احتياط لغيره.
   */
  function scrub(text) {
    return String(text || '').split(/\r?\n/).filter((l) => !/^(?:a=)?candidate:/.test(l) || / typ relay\b/.test(l))
      .map((l) => l.replace(/ raddr \S+ rport \d+/, ' raddr 0.0.0.0 rport 0').replace(/^(c=IN IP[46] |a=rtcp:\d+ IN IP[46] )(\S+)/, (m, a) => a.replace('IP6', 'IP4') + '0.0.0.0')).join('\r\n');
  }
  /*
   * وما يدخل إليه ممّن لا يُظهر له عنوانه: مرشّح باسم نطاق مكان العنوان يجعل المتصفّح يسأل خادم الأسماء عنه، فيعلم به صاحب
   * النطاق ومن أيّ شبكة سُئل. لا يُقبل منه إلا عنوان مكتوب.
   */
  const plainCand = (s) => { const a = String(s || '').replace(/^a=/, '').split(' ')[4]; return !a || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(a) || /^[0-9a-f:.]*:[0-9a-f:.]*$/i.test(a); };
  const inCand = (p, c) => (c && (p.road === 'bare' || plainCand(c.candidate)) ? c : null);
  const inDesc = (p, d) => (p.road === 'bare' ? d : { type: d.type, sdp: String(d.sdp || '').split(/\r?\n/).filter((l) => !/^a=candidate:/.test(l) || plainCand(l)).join('\r\n') });
  const outDesc = (p, d) => { const x = d && d.toJSON ? d.toJSON() : d; return x && p.road !== 'bare' ? { type: x.type, sdp: scrub(x.sdp) } : x; };
  const outCand = (p, c) => { const x = c && c.toJSON ? c.toJSON() : c; if (!x || p.road === 'bare') return x; const s = scrub(x.candidate); return s ? { ...x, candidate: s } : null; };
  /*
   * التمرير عبر TLS على المنفذ 443 (turns:): يبدو للشبكة اتصالًا مشفّرًا كتصفّح أي موقع، فيعبر حيث تُحجب المكالمات
   * وUDP والمنفذ 3478. يُضاف لكل خادم تمرير لم يُذكر له، بالبيانات نفسها (ExpressTURN وCloudflare وغيرهما يدعمونه).
   */
  function withTls(list) {
    const out = [];
    for (const s of Array.isArray(list) ? list : []) {
      if (!s || typeof s !== 'object') continue;
      const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => typeof u === 'string');
      const hosts = [...new Set(urls.map((u) => (/^turns?:([A-Za-z0-9.-]+)(?::\d+)?(?:\?|$)/i.exec(u) || [])[1]).filter(Boolean))];
      const add = hosts.filter((h) => !urls.some((u) => u.toLowerCase().startsWith('turns:' + h.toLowerCase()))).map((h) => 'turns:' + h + ':443?transport=tcp');
      out.push(Object.assign({}, s, { urls: urls.concat(add) }));
    }
    return out;
  }
  /*
   * خوادم تمرير من الطرف الآخر (عبر قناة التعارف المشفّرة): لمن لا يصل إلى خادم بيانات التمرير لأن شبكته تحجبه.
   * تُقبل بشروطها (turn/turns وحدهما، وأحجام محدودة)، ولا تحلّ محلّ ما جلبناه بأنفسنا. ومن يُخفي عنوانه لا يقبل إلا خوادم
   * الشركات المعروفة (TURN_FIRMS): فقد يرسل عضو بنسخة معدّلة عنوان خادم له، فيعرف منه عنوان من يتّصل به.
   */
  function takePeerIce(list) {
    if (turnIce || !Array.isArray(list)) return false;
    const ok = [];
    for (const s of list.slice(0, 4)) {
      if (!s || typeof s !== 'object' || typeof s.username !== 'string' || typeof s.credential !== 'string' || s.username.length > 256 || s.credential.length > 256) continue;
      const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => typeof u === 'string' && /^turns?:[A-Za-z0-9.-]{1,253}(?::\d{1,5})?(?:\?transport=(?:udp|tcp))?$/i.test(u) && (bare || TURN_FIRMS.test(u))).slice(0, 8);
      if (urls.length) ok.push({ urls, username: s.username, credential: s.credential });
    }
    if (ok.length) { turnIce = withTls(ok); turnAt = Date.now(); }
    return !!ok.length;
  }
  /** بيانات الخادم الوسيط. fresh: لم يعمل بما عندنا، فلعلّها تبدّلت. */
  async function getTurn(fresh) {
    if (turnIce && !fresh && Date.now() - turnAt < 3 * 3600 * 1000) return turnIce;
    let r = null;
    if (T && T.turn) { try { r = await T.turn(fresh === true); } catch { /* */ } }
    else if (TURN_URL) {
      try { const res = await fetch(TURN_URL, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); if (res.ok) r = await res.json(); } catch { /* */ }
    }
    if (r && Array.isArray(r.iceServers) && r.iceServers.length) { turnIce = withTls(r.iceServers); turnAt = Date.now(); }
    return turnIce;
  }
  /** لا نصل إلى خادم بيانات التمرير (محجوب في شبكتنا): نطلبها من الطرف الآخر، فيرسلها إلينا مشفّرة بمفتاح الغرفة. */
  function askIce(p) { if (signal && !turnIce && !p.askedIce) { p.askedIce = true; signal.send({ type: 'relay', from: me.id, sid, to: p.id, ask: true }).catch(() => {}); } }
  /** لم يتمّ الاتصال عبر الخادم أو انقطع: يُجرَّب من جديد (لعلّ الشبكة تغيّرت)، ويُعاد جمع المسارات. */
  async function renew(p) {
    if (p.pc.connectionState === 'connected' || Date.now() - (p.reAt || 0) < 8000) return true;
    p.reAt = Date.now(); askIce(p);
    const ok = Date.now() - foundAt < 8000 ? !!via : await findRelay(true);
    if (peers.get(p.id) !== p || p.pc.connectionState === 'connected') return ok;
    if (!ok && bk && p.b) { p.road = 'broker'; reroute(p); return true; }      // لا خادم من هنا، والوسيط يعمل عند الاثنين: نعود إليه
    if (ok) reroute(p);
    return ok;
  }
  /** المباشر تعذّر: يُضاف الخادم الوسيط إن وُجد، ويُخبَر الطرف الآخر ليفعل مثله. وعبر الوسيط تعذّر: ننتقل إلى الخادم إن كان يعمل. */
  async function useRelay(p, tell) {
    if (peers.get(p.id) !== p) return false;
    if (p.road === 'broker') {
      if (Date.now() - (p.reAt || 0) < 8000) return true;
      const ok = bare || await findRelay();
      if (peers.get(p.id) !== p || p.road !== 'broker') return true;
      if (!ok) { if (p.pc.connectionState !== 'connected') reroute(p); return true; }
      p.road = bare ? 'bare' : 'relay'; reroute(p);
      return true;
    }
    if (p.road === 'relay') return renew(p);
    if (p.relayTried) return true;
    const ice = await getTurn();
    if (!peers.has(p.id)) return false;
    if (!ice) { askIce(p); return false; }
    p.relayTried = true;
    try { p.pc.setConfiguration({ iceServers: [...iceServers(), ...ice] }); } catch { return false; }
    try { p.pc.restartIce(); } catch { /* */ }
    if (tell && signal) signal.send({ type: 'relay', from: me.id, sid, to: p.id, ice }).catch(() => {});
    renderStatus();
    return true;
  }
  async function checkRelayed(p) {
    try {
      const st = await p.pc.getStats();
      let pair = null; const c = {};
      st.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = r.selectedCandidatePairId; });
      st.forEach((r) => { if (r.type === 'local-candidate' || r.type === 'remote-candidate') c[r.id] = r; });
      let sel = null; st.forEach((r) => { if (r.type === 'candidate-pair' && (r.id === pair || (!pair && r.nominated && r.state === 'succeeded'))) sel = r; });
      const lc = sel ? (c[sel.localCandidateId] || {}) : {};
      p.relayed = !!(sel && (lc.candidateType === 'relay' || (c[sel.remoteCandidateId] || {}).candidateType === 'relay'));
      p.relayTls = lc.candidateType === 'relay' && lc.relayProtocol === 'tls';
      if (p.tile) p.tile.classList.toggle('relayed', p.relayed);
      renderStatus();
    } catch { /* */ }
  }
  async function diagnose(p) {
    const st = await p.pc.getStats();
    let localPublic = false, remotePublic = false, localAny = false, remoteAny = false;
    st.forEach((r) => {
      if (r.type === 'local-candidate') { localAny = true; if (r.candidateType === 'srflx' || r.candidateType === 'prflx' || (r.candidateType === 'host' && r.address && !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fe80|fd|fc|169\.254)/i.test(r.address) && !/\.local$/.test(r.address))) localPublic = true; }
      if (r.type === 'remote-candidate') { remoteAny = true; if (r.candidateType === 'srflx' || r.candidateType === 'prflx' || (r.candidateType === 'host' && r.address && !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fe80|fd|fc|169\.254)/i.test(r.address) && !/\.local$/.test(r.address))) remotePublic = true; }
    });
    p.diag = { localPublic, remotePublic, localAny, remoteAny };
    window.__asoumTalkDiag = p.diag;
  }
  function iceServers() { return (env.ice && env.ice.length ? env.ice : STUN); }

  function makePeer(id, road, ph) {
    const pc = new RTCPeerConnection(rtc(road));
    const p = { id, pc, road, ph: ph === true, route: routeOf(road), born: Date.now(), relayTried: false, polite: me.id > id, makingOffer: false, ignoreOffer: false, name: '', dc: null, dcOpen: false, tile: null, files: new Map(), fx: false, fxSend: new Map(), fxRecv: new Map(), fxOut: null, fxIn: null, state: { mic: true, cam: true, hand: 0 }, stream: new MediaStream(), hostOk: false, cands: early.get(id) || [] };
    early.delete(id);
    peers.set(id, p); layout();
    p.dc = pc.createDataChannel('asoum', { negotiated: true, id: 0, ordered: true });
    p.dc.binaryType = 'arraybuffer';
    p.dc.bufferedAmountLowThreshold = 256 * 1024;
    p.dc.onopen = () => {
      p.dcOpen = true; knockState = null;
      sendTo(p, { t: 'hi', name: me.name, fx: 1 });
      if (isHost) sendTo(p, policyMsg(p));
      if (rec) sendTo(p, { t: 'rec', on: true });
      if (cc.keeping) sendTo(p, { t: 'txt', on: true });
      sendTo(p, myState()); tools.hello(p); fan.helloTo(p);
      renderStatus(); feed(p); applyQuality();
    };
    p.dc.onclose = () => { p.dcOpen = false; };
    p.dc.onmessage = (ev) => onData(p, ev.data);
    /*
     * قسم للصوت وقسم للصورة من أوّل عرض، ولو بلا مايك ولا كاميرا الآن: ما يُشغَّل أو يُبدَّل لاحقًا يوضع في قسمه بلا
     * تفاوض جديد (feed). يصنعهما من يعرض أوّلًا، والآخر يستعملهما كما هما (onDesc).
     */
    if (!p.polite) for (const k of ['audio', 'video']) { try { const tx = pc.addTransceiver(k, { direction: 'sendrecv', streams: [local] }); if (k === 'video' && lean(p)) h264First(tx); } catch { /* */ } }
    feed(p);
    pc.onnegotiationneeded = async () => {
      // العرض الأول من غير المهذّب وحده: تراجعُ المهذّب عن عرضه يترك أحيانًا جمع المرشّحات معلّقًا بلا مرشّح
      if (p.polite && !pc.remoteDescription) return;
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        sayDesc(p, pc.localDescription);
      } catch { /* */ } finally { p.makingOffer = false; }
    };
    pc.onicecandidate = ({ candidate }) => { const cand = candidate && outCand(p, candidate); if (!cand || !signal) return; p.nOut = (p.nOut || 0) + 1; signal.send({ type: 'cand', from: me.id, sid, to: id, cand }).catch(() => {}); };
    pc.ontrack = (ev) => {
      const t = ev.track;
      const use = () => { for (const x of p.stream.getTracks()) if (x.kind === t.kind && x !== t) p.stream.removeTrack(x); if (!p.stream.getTracks().includes(t)) p.stream.addTrack(t); if (rec) rec.addAudio(p.stream); C.emit('tracks'); };
      // عضو بنسخة أقدم قد يكون له أكثر من قسم من النوع نفسه: المستعمل ما يصل منه شيء
      if (!p.stream.getTracks().some((x) => x.kind === t.kind)) use();
      t.addEventListener('unmute', use);
      const v = ensureTile(p).querySelector('video');
      if (v.srcObject !== p.stream) v.srcObject = p.stream;
      media.sink(v); paintAllowed(p);
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'failed') {
        p.failed = true; diagnose(p).then(renderStatus).catch(() => {});
        // المباشر أو الوسيط فشل: الخادم احتياطًا (إن وُجد). وعبر الخادم: محاولة أخرى
        useRelay(p, true).then((ok) => { if (!ok) { try { pc.restartIce(); } catch { /* */ } } }).catch(() => {});
      }
      if (s === 'connected') { p.failed = false; p.lostAt = 0; checkRelayed(p); }
      if ((s === 'disconnected' || s === 'failed') && p.dcOpen && !p.lostAt) p.lostAt = Date.now();
      if (s === 'closed') dropPeer(id);
      renderStatus(); paintRoute();
      if (p.tile) p.tile.classList.toggle('weak', s !== 'connected');
    };
    if (road === 'relay' && !turnIce) askIce(p);
    ensureTile(p);
    renderStatus(); paintRoute();
    setTimeout(applyQuality, 0);
    return p;
  }

  async function onDesc(p, desc, onBroker) {
    const pc = p.pc;
    if (!desc || (desc.type !== 'offer' && desc.type !== 'answer')) return;
    const ignore = () => (p.ignoreOffer = !p.polite && desc.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable'));
    if (ignore()) return;
    /*
     * انتقل عن الوسيط إلى الخادم (انقطع عنده، أو نفد رصيده) أو عاد إليه: أنتقل معه قبل أن أجيبه. وعرض تُجوهل عند التصادم لا
     * يغيّر الطريق، فيجتمع الاثنان على طريق صاحب العرض المقبول.
     */
    let follow = false;
    if (p.road === 'broker' && !onBroker) {
      p.road = bare ? 'bare' : 'relay';
      if (!bare && !via) { await findRelay(); if (peers.get(p.id) !== p || ignore()) return; }
      p.route = routeOf(p.road); p.moved = false;
      try { pc.setConfiguration(rtc(p.road)); } catch { /* */ }
      follow = desc.type === 'answer';
    } else if (p.road === 'relay' && onBroker && bk && desc.type === 'offer') {
      p.road = 'broker'; p.route = 'broker';
      try { pc.setConfiguration(rtc('broker')); } catch { /* */ }
    }
    await pc.setRemoteDescription(inDesc(p, desc));
    flushCands(p);
    if (follow) { reroute(p); return; }
    if (desc.type === 'offer') {
      for (const x of pc.getTransceivers()) if (!x.stopped && x.direction === 'recvonly') { x.direction = 'sendrecv'; try { x.sender.setStreams(local); } catch { /* */ } }
      if (lean(p)) for (const x of pc.getTransceivers()) if (!x.stopped && x.receiver.track && x.receiver.track.kind === 'video') h264First(x);
      await feed(p);
      await pc.setLocalDescription();
      sayDesc(p, pc.localDescription);
    }
  }

  /*
   * الجودة على قدر العدد: كل جهاز يرسل صورته لكل طرف، فكلما زاد الأطراف قلّت دقّتها وسرعتها، ومشاركة الشاشة أولى
   * بالوضوح من الكاميرا. وفوق ثمانية تُوقف الصورة عند الجميع (يبقى الصوت والمحادثة)، وتعود حين يقلّ العدد.
   */
  let audioOnly = false;
  /*
   * أعلى جودة يحتملها كل طرف: لكل طرف اتصال مستقلّ، فمقدّر عرض النطاق في WebRTC يرفع الجودة وينزلها لكلٍّ على
   * قدر شبكته وحده. والسقوف هنا على قدر عدد الأطراف (رفع الجهاز مقسوم بينهم)، والدقّة على قدر المربّع الذي يُعرض
   * فيه عند المستقبِل (يخبر بارتفاعه بالبكسل): من يرانا صغيرًا لا تُرسل له 1080، ومن كبّرنا إلى ملء الشاشة تصله
   * كاملة. الكاميرا تحفظ الحركة (تنزل الدقّة قبل السرعة)، والشاشة تحفظ الدقّة (النصّ مقروء).
   */
  function qualityFor(n, isScreen) {
    if (PHONE && !isScreen) return n <= 1 ? { maxBitrate: 1500000, maxFramerate: 24 } : n <= 3 ? { maxBitrate: 800000, maxFramerate: 24 } : { maxBitrate: 400000, maxFramerate: 20 };
    if (isScreen) return n <= 1 ? { maxBitrate: 4500000, maxFramerate: 30 } : n <= 3 ? { maxBitrate: 2500000, maxFramerate: 20 } : { maxBitrate: 1000000, maxFramerate: 10 };
    if (n <= 1) return { maxBitrate: 4000000, maxFramerate: 30 };
    if (n <= 3) return { maxBitrate: 2000000, maxFramerate: 30 };
    if (n <= 5) return { maxBitrate: 1000000, maxFramerate: 24 };
    return { maxBitrate: 500000, maxFramerate: 20 };
  }
  /** ما يُرسل من صورة الآن: الشاشة إن شوركت، وإلا الكاميرا بعد معالجتها. */
  const videoOut = () => (screen ? screen.getVideoTracks()[0] : media.out('video')) || null;
  /** يضع صوتي وصورتي في قسميهما عند عضو: لا شيء لمن في غرفة مصغّرة أخرى، ولا صورة في المكالمة الصوتية. */
  function feed(p) {
    const near = C.same(p.id);
    const want = { audio: near && !me.comp ? media.out('audio') : null, video: near && !audioOnly && !(p.fanTx && !screen) ? videoOut() : null };      // fanTx: تصله من الموزّع (fan.js)
    const jobs = [];
    for (const k of ['audio', 'video']) {
      const tx = p.pc.getTransceivers().find((x) => !x.stopped && x.receiver.track && x.receiver.track.kind === k);
      if (tx && tx.sender.track !== want[k]) jobs.push(tx.sender.replaceTrack(want[k]).catch(() => {}));
    }
    return Promise.all(jobs);
  }
  function feedAll() { for (const p of peers.values()) feed(p); applyQuality(); fan.tick(); }
  /*
   * موزّع الصورة (fan.js): في طريقتي الوسيط، ومن ثلاثة فأكثر. لا مع الغرف المصغّرة (من في غرفة أخرى لا تُرسل إليه)، ولا مع
   * المشاركة (الشاشة بدقّتها في طرقها). والمكالمة المباشرة تبقى مباشرة كما اختيرت.
   */
  const FAN_HOST = /^wss:\/\/asoum-broker\.qiraa112233\.workers\.dev\/r\/[0-9a-f]{32}\?t=[0-9a-z]{1,12}&s=[A-Za-z0-9_-]{86}$/, FAN_TEST = /^ws:\/\/127\.0\.0\.1:\d+\/r\/[0-9a-f]{32}\?/;
  const fan = window.AsoumFan({
    peers, sendTo, phone: PHONE, saver: () => P.saver === true,
    camera: () => (joined && me.cam && !screen && !audioOnly ? media.out('video') : null),
    allowed: () => joined && way !== 'direct' && !audioOnly && peers.size >= 2 && [...peers.values()].every((p) => C.same(p.id)),
    okUrl: (u) => FAN_HOST.test(u) || (location.protocol !== 'https:' && FAN_TEST.test(u)),
    changed: (p) => { if (peers.get(p.id) !== p) return; feed(p); applyQuality(); layout(); reportSoon(); }
  });
  C.vid = (t) => t.fan || t.querySelector('video');
  function openFan() { if (way !== 'direct' && T && T.fan) T.fan().then((r) => { if (joined && r && r.ok) fan.setUrl(r.url); }).catch(() => {}); }

  function applyQuality() {
    const n = peers.size;
    const wasAudio = audioOnly;
    audioOnly = n + 1 > MAX_VIDEO;
    const vt = videoOut();
    let srcH = 0;
    try { srcH = (vt && vt.getSettings().height) || 0; } catch { /* */ }
    for (const p of peers.values()) {
      const sd = videoSender(p);
      if (sd) {
        try {
          const prm = sd.getParameters();
          if (prm.encodings && prm.encodings.length) {
            const e = prm.encodings[0];
            Object.assign(e, qualityFor(n, !!screen));
            if (P.saver && e.maxBitrate) e.maxBitrate = Math.min(e.maxBitrate, screen ? 900000 : 350000);
            // دقّة على قدر مربّعه عند هذا الطرف (والشاشة كاملة ما لم يُعرض صغيرًا جدًّا)
            const wantH = p.wantH || 0;
            let scale = 1;
            if (srcH && wantH) scale = screen ? Math.max(1, srcH / Math.max(wantH, 720)) : Math.max(1, srcH / wantH);
            e.scaleResolutionDownBy = Math.round(scale * 100) / 100;
            // من يعرض أوّلًا قد لا يعرف أن معه جوالًا: يُختار الترميز هنا أيضًا
            if (lean(p)) { const c = !screen && (prm.codecs || []).find(isH264); if (c) e.codec = c; else delete e.codec; }
            prm.degradationPreference = screen ? 'maintain-resolution' : 'balanced';
            sd.setParameters(prm).catch(() => {});
          }
        } catch { /* */ }
      }
      // الصوت: Opus بجودة أعلى من الافتراضية
      const ad = p.pc.getSenders().find((x) => x.track && x.track.kind === 'audio');
      if (ad) {
        try {
          const prm = ad.getParameters();
          if (prm.encodings && prm.encodings.length && prm.encodings[0].maxBitrate !== 64000) { prm.encodings[0].maxBitrate = 64000; ad.setParameters(prm).catch(() => {}); }
        } catch { /* */ }
      }
    }
    if (audioOnly !== wasAudio) {
      toast(audioOnly ? __('أكثر من ثمانية في المكالمة: صارت صوتية لتبقى واضحة، وتعود الصورة حين يقلّ العدد.') : __('عادت الصورة.'), 4500);
      document.body.classList.toggle('audio-only', audioOnly);
      sendState(); for (const p of peers.values()) feed(p);
      media.syncCam();        // الكاميرا تُغلق في المكالمة الصوتية، وتعود مع الصورة
    }
  }
  // ارتفاع مربّع كل طرف عندي بالبكسل الحقيقي (بدرجات): يُرسل إليه ليضبط دقّة ما يرسله لي
  const BUCKETS = [180, 270, 360, 540, 720, 1080, 1440, 2160];
  function reportWants() {
    for (const p of peers.values()) {
      if (!p.dcOpen || !p.tile) continue;
      const v = C.vid(p.tile);
      const px = Math.round(((v && v.clientHeight) || 0) * (window.devicePixelRatio || 1));
      if (!px) continue;
      const want = Math.min(P.saver ? 360 : PHONE ? 1080 : 2160, BUCKETS.find((b) => b >= px) || 2160);
      if (want !== p.sentWant) { p.sentWant = want; sendTo(p, { t: 'want', h: want }); }
    }
  }
  let wantT = 0;
  const reportSoon = () => { clearTimeout(wantT); wantT = setTimeout(reportWants, 300); };
  window.addEventListener('resize', reportSoon);
  document.addEventListener('fullscreenchange', reportSoon);
  setInterval(reportWants, 5000);

  function dropPeer(id, quiet = false) {
    const p = peers.get(id);
    if (!p) return;
    peers.delete(id); fan.left(p);
    try { p.pc.close(); } catch { /* */ }
    closeLanes(p.fxOut); closeLanes(p.fxIn); p.fxRecv.clear();
    if (p.tile) p.tile.remove();
    unseen.delete(id); for (const s of sent.values()) paintReceipt(s);
    if (p.hi && !quiet) sysMsg(__('غادر {0} المكالمة.', nameOf(p)));
    layout(); renderStatus(); applyQuality(); paintRec(); repaintHands(); paintPeople(); if (isHost && ui.panel === 'host') paintRecList();
    if (speaker === id) speaker = '';
    C.emit('peers');
  }

  // ── المربّعات ───────────────────────────────────────────
  function tileEl(cls) {
    const v = document.createElement('video'); v.autoplay = true; v.playsInline = true;
    v.addEventListener('resize', () => { if (joined) layout(); });          // دار الجوال، أو وصلت أول صورة: المربّع بشكلها
    const d = h('div', { class: 'tile ' + cls }, v, h('div', { class: 'avatar' }, h('b')), h('div', { class: 'tag' }, h('span', { class: 'nm', dir: 'auto' }), h('span', { class: 'mi' })), h('button', { type: 'button', class: 'pinb', title: __('تثبيت أو إلغاء التثبيت'), 'aria-label': __('تثبيت أو إلغاء التثبيت'), on: { click: (e) => { e.stopPropagation(); ui.pinTile(d); }, dblclick: (e) => e.stopPropagation() } }, ico('pin')));
    return d;
  }
  // أرقام الضيوف بلا اسم: يعطيها صاحب المكالمة بالترتيب، ويرسلها إلى الجميع فيراها كلٌّ بالرقم نفسه
  const guestNums = new Map();
  if (isHost) { try { for (const [k, v] of Object.entries(oldGuests)) if (/^[0-9a-f]{16}$/.test(k) && Number(v) > 0) guestNums.set(k, Number(v)); } catch { /* */ } }
  const guestNo = (id) => (guestNums.has(id) ? String(guestNums.get(id)) : '');
  function nameOf(p) { return p.name || (p.id === hostId ? __('صاحب المكالمة') : guestNums.has(p.id) ? __('ضيف {0}', guestNums.get(p.id)) : __('ضيف')); }
  function myName() { return me.name || (isHost ? __('صاحب المكالمة') : guestNums.has(me.id) ? __('ضيف {0}', guestNums.get(me.id)) : __('ضيف')); }
  // خريطة الأرقام من صاحب المكالمة كاملة: تحلّ محلّ ما عندنا (فمن سقط رقمه لأنه كتب اسمه يسقط عند الجميع)
  function takeGuests(map) {
    if (!map || typeof map !== 'object') return;
    guestNums.clear();
    for (const [k, v] of Object.entries(map)) if (/^[0-9a-f]{16}$/.test(k) && Number(v) > 0 && Number(v) < 10000) guestNums.set(k, Number(v));
    repaintNames();
  }
  // رقم الضيف لمن لم يكتب اسمه وحده: من كان له رقم ثم وصل اسمه (عاد باسمه، أو تأخّر اسمه) يسقط رقمه عند الجميع
  function unnumber(id) {
    if (!isHost || !guestNums.has(id)) return;
    guestNums.delete(id);
    savePolicy();
    broadcast({ t: 'guests', map: Object.fromEntries(guestNums) });
    repaintNames();
  }
  function assignGuest(id) {
    if (!isHost || guestNums.has(id)) return;
    guestNums.set(id, Math.max(0, ...guestNums.values()) + 1);
    savePolicy();
    broadcast({ t: 'guests', map: Object.fromEntries(guestNums) });
    repaintNames();
  }
  function repaintNames() {
    for (const p of peers.values()) paintPeer(p);
    if (document.querySelector('.tile.me')) addMyTile();
  }
  function initials(n) { const s = String(n || '').trim(); return s ? s.slice(0, 1).toUpperCase() : '?'; }
  function addMyTile() {
    let t = document.querySelector('.tile.me');
    if (!t) { t = tileEl('me'); t.querySelector('.avatar').style.setProperty('--h', hue(me.id)); $('grid').prepend(t); }
    const v = t.querySelector('video'), src = screen || local; v.muted = true; if (v.srcObject !== src) v.srcObject = src;
    t.querySelector('.nm').textContent = myName() + ' ' + __('(أنت)');
    t.querySelector('.avatar b').textContent = initials(me.name || guestNo(me.id) || myName());
    t.classList.toggle('mirror', !screen && C.mirrored());
    t.classList.toggle('screen', !!screen);
    paintHand(t, me.hand);
    layout(); applyLocal();
  }
  // نقرة مزدوجة على أيّ مربّع: يملأ الشاشة، ونقرة مزدوجة أخرى تعيده
  $('grid').addEventListener('dblclick', (e) => { const t = e.target.closest('.tile'); if (t && !ui.justSwapped()) ui.toggleSolo(t); });
  $('grid').addEventListener('click', (e) => { const t = e.target.closest('.tile.mini'); if (t) ui.swapTile(t); });
  function ensureTile(p) {
    if (p.tile) return p.tile;
    p.tile = tileEl('peer weak'); p.tile.dataset.id = p.id; p.tile.querySelector('.avatar').style.setProperty('--h', hue(p.id));
    p.tile.querySelector('.nm').textContent = __('يتّصل…');
    p.tile.querySelector('.avatar b').textContent = '…';
    $('grid').appendChild(p.tile);
    layout();
    return p.tile;
  }
  function paintPeer(p) {
    if (!p.tile) return;
    p.tile.querySelector('.nm').textContent = nameOf(p);
    p.tile.querySelector('.avatar b').textContent = initials(p.name || guestNo(p.id) || nameOf(p));
    paintAllowed(p);
    layout();
  }
  function layout() {
    if (!joined) return;
    ui.arrange(); reportSoon();
    const w = $('waiting');
    w.hidden = waitDismissed || peers.size > 0;
    // ضيف ينتظر: إذن صاحب المكالمة، أو وصوله
    const asking = knockState === 'waiting', early1 = !isHost && !hostId && !openRule();
    w.querySelector('.w-t').textContent = asking ? (policy.title ? __('طلبت الدخول إلى «{0}»', policy.title) : __('طلبت الدخول')) : early1 ? __('بانتظار صاحب المكالمة…') : __('بانتظار انضمام غيرك…');
    w.querySelector('.w-s').textContent = asking ? __('بانتظار أن يأذن لك صاحب المكالمة.') : early1 ? __('تبدأ المكالمة حين يدخل ويأذن لك. ابقَ هنا.') : isHost ? __('أرسل رابط الدعوة لمن تريد محادثته.') : '';
    $('copy2').hidden = asking || !isHost;
    if (asking) w.hidden = false;
    if (knocks.size) w.hidden = true;   // صاحب المكالمة أمامه طلب دخول: البطاقة لا تزاحمه
  }
  C.on('arranged', () => reportSoon());

  function renderStatus() {
    if (!joined) return;
    const list = [...peers.values()];
    const live = list.filter((p) => p.pc.connectionState === 'connected').length;
    let s;
    let bad = false;
    if (relayState.open === 0) s = __('يتّصل بمرحِّلات التعارف…');
    else if (!list.length && !isHost && !hostId && !openRule() && knockState !== 'waiting') s = __('بانتظار صاحب المكالمة…');
    else if (!list.length && knockState === 'waiting') s = __('بانتظار إذن صاحب المكالمة بالدخول…');
    else if (!list.length) s = __('بانتظار الآخرين (المرحِّلات: {0} من {1})', relayState.open, relayState.total);
    else if (via === '' && !bk && !live && list.every((p) => p.road === 'relay')) { bad = true; s = finding ? __('يُجرَّب الخادم الوسيط…') : __('الخادم الوسيط لا يعمل من شبكتك الآن.'); }
    else if (list.some((p) => p.failed && p.road !== 'bare')) { bad = true; s = __('تعذّر الاتصال بـ{0} عبر الخادم الوسيط، ويُعاد وحده. إن طال فليجرّب شبكة أخرى.', nameOf(list.find((p) => p.failed && p.road !== 'bare'))); }
    else if (list.some((p) => p.failed)) {
      bad = true;
      // سبب الفشل على قدر ما يُعرف من المرشّحات: أيّ الشبكتين لم تكشف عنوانها العام، أو أن كلتيهما تمنعان المباشر
      const f = list.find((p) => p.failed);
      const d = f && f.diag;
      if (f && f.relayTried) s = __('تعذّر الاتصال حتى عبر الخادم الوسيط. افتحوا «اختبار الاتصال» في شاشة الدخول لمعرفة ما تحجبه الشبكة.');
      else if (d && !d.localPublic) s = __('تعذّر الاتصال المباشر: شبكتك لم تكشف عنوانها العام (تحجب STUN). جرّب شبكة أخرى، أو أطفئ الـVPN إن كان مفعّلًا.');
      else if (d && !d.remotePublic) s = __('تعذّر الاتصال المباشر: شبكة {0} لم تكشف عنوانها العام. ليجرّب شبكة أخرى.', nameOf(f));
      else if (d) s = __('تعذّر الاتصال المباشر: الشبكتان تمنعان الوصل المباشر بينهما (شائع في بيانات الجوال). جرّبا شبكة Wi‑Fi في أحد الطرفين.');
      else s = __('تعذّر الاتصال المباشر بطرف: قد تمنعه شبكته. جرّب شبكة أخرى.');
    }
    else if (live < list.length) s = list.every((p) => p.road === 'bare') ? __('يتّصل مباشرة…') : __('يتّصل…');
    else s = live === 1 ? __('متّصل بطرف واحد') : __('متّصل بـ {0} أطراف', live);
    const on = list.filter((p) => p.pc.connectionState === 'connected'), hid = on.filter((p) => p.road !== 'bare');
    if (hid.length) s += ' · ' + (hid.length < on.length || (hid.some((p) => p.road === 'relay') && hid.some((p) => p.road === 'broker')) ? __('بعضه عبر خادم وسيط (مشفّر)') : hid[0].road === 'broker' ? __('عبر وسيط عصوم (مشفّر)') : hid.some((p) => p.relayTls) ? __('عبر خادم وسيط على المنفذ 443 (مشفّر)') : __('عبر خادم وسيط (مشفّر)'));
    if (agreed && on.some((p) => p.road === 'bare')) s += ' · ' + __('عنوان IP لجهازك ظاهر لمن فيها');
    if (live && !hid.length && list.some((p) => p.relayed)) s += ' · ' + (list.some((p) => p.relayed && p.relayTls) ? __('بعضه عبر خادم وسيط على المنفذ 443 (مشفّر)') : __('بعضه عبر خادم وسيط (مشفّر)'));
    const turned = $('status').classList.contains('bad') !== bad;
    $('status').textContent = s; $('status').title = s; $('status').classList.toggle('bad', bad);
    const full = $('st-full'); if (full && full.textContent !== s) full.textContent = s;
    if (turned) C.emit('status', bad);
  }
  function paintClock() { const d = new Date(); let c; try { c = d.toLocaleTimeString(window.__L || undefined, { hour: 'numeric', minute: '2-digit' }); } catch { c = d.toTimeString().slice(0, 5); } if ($('clock').textContent !== c) $('clock').textContent = c; const m = Math.floor((Date.now() - t0Call) / 60000); $('clock').title = __('مدّة المكالمة: {0}', tools.clock(m * 60000)); }
  setInterval(() => { if (joined) paintClock(); }, 5000);
  // من يتكلّم الآن: إطار أخضر على مربّعه، وتتبعه طرق العرض
  setInterval(() => {
    if (!joined) return;
    const now = Date.now(); let top = null;
    for (const p of peers.values()) {
      let l = 0; try { const r = p.pc.getReceivers().find((x) => x.track && x.track.kind === 'audio' && p.stream.getTracks().includes(x.track)); const src = r && r.getSynchronizationSources()[0]; l = (src && src.audioLevel) || 0; } catch { l = 0; }
      if (l > 0.02 && p.state.mic && C.same(p.id) && may(p.id, 'mic')) { p.spoke = now; if (!top || l > top.l) top = { p, l }; }
      if (p.tile) p.tile.classList.toggle('speaking', now - (p.spoke || 0) < 700);
    }
    const mine = document.querySelector('.tile.me'); if (mine) { if (media.level() > 0.09) me.spoke = now; mine.classList.toggle('speaking', me.mic && now - (me.spoke || 0) < 700); }
    if (top && top.p.id !== speaker && (!speaker || !peers.has(speaker) || now - (peers.get(speaker).spoke || 0) > 1200)) { speaker = top.p.id; if (/^(spot|side)$/.test(P.layout || '')) ui.arrange(); }
  }, 250);

  // ── قناة البيانات: الاسم والحالة والمحادثة والملفات ─────
  function sendTo(p, obj) { if (p.dcOpen) { try { p.dc.send(JSON.stringify(obj)); } catch { /* */ } } }
  function broadcast(obj) { for (const p of peers.values()) sendTo(p, obj); }
  /** لمن في غرفتي المصغّرة وحدهم (وكلهم إن لم تُقسَّم المكالمة). */
  const nearby = () => [...peers.values()].filter((p) => p.dcOpen && C.same(p.id));
  const noOne = () => (tools.state.rooms && peers.size ? __('لا أحد معك في هذه الغرفة.') : __('لا أحد في المكالمة بعد.'));
  function castRoom(obj) { for (const p of nearby()) sendTo(p, obj); }

  const was = new Set();      // من دخل المكالمة من قبل: «عاد» لا «انضمّ»
  /** إعدادات المكالمة كما ضبطها صاحبها: منه (p)، أو بتوقيعه ممّن لقيه قبل أن يخرج. */
  function takePolicy(m, p) {
    policy = { wait: m.wait !== false, lock: m.lock === true, react: m.react !== false, tools: m.tools === true, chat: m.chat !== false, files: m.files !== false, title: cleanTitle(m.title), recAll: m.recAll === true, recAllowed: (Array.isArray(m.recAllowed) ? m.recAllowed : []).filter((x) => /^[0-9a-f]{16}$/.test(x)),
      micAll: m.micAll !== false, camAll: m.camAll !== false, scrAll: m.scrAll !== false,
      except: Object.fromEntries(Object.entries(m.except && typeof m.except === 'object' ? m.except : {}).filter(([k, v]) => isId(k) && Array.isArray(v)).slice(0, 100).map(([k, v]) => [k, v.filter((x) => KINDS.includes(x))])),
      banned: (Array.isArray(m.banned) ? m.banned : []).filter(isId).slice(0, 100).map((id) => ({ id })) };
    if (isBanned(me.id)) { leave('kicked'); return; }
    for (const b of policy.banned) { const q = peers.get(b.id); if (q) { sysMsg(__('أُخرج {0} من المكالمة.', nameOf(q))); dropPeer(b.id, true); } }
    takeGuests(m.guests);
    paintTitle(); if (p) paintPeer(p); layout();
    admitted = new Set((Array.isArray(m.admitted) ? m.admitted : []).filter((x) => /^[0-9a-f]{16}$/.test(x)));
    applyPolicyUi();
    meetAdmitted();
  }
  function onData(p, data) {
    if (data instanceof ArrayBuffer) {
      const f = p.files.get(p.curFile);
      if (!f) { onFrame(p, data); return; }
      f.parts.push(data); f.got += data.byteLength;
      if (f.got > f.size + CHUNK) { p.files.delete(p.curFile); return; }
      if (f.bar) f.bar.style.width = Math.min(100, Math.round(f.got * 100 / Math.max(1, f.size))) + '%';
      return;
    }
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (tools.onData(p, m) || fan.onData(p, m)) return;
    if (m.t === 'hi') {
      const first = !p.hi, back = was.has(p.id); was.add(p.id);
      p.hi = true;
      p.fx = m.fx === 1;
      p.name = String(m.name || '').trim().slice(0, 40);
      // بلا اسم: صاحب المكالمة يعطيه رقمًا (ضيف ١، ضيف ٢…) يراه الجميع؛ وباسمه: لا رقم له
      if (!p.name && isHost && !guestNums.has(p.id)) assignGuest(p.id);
      else if (p.name) unnumber(p.id);
      paintPeer(p);
      if (first) sysMsg(back ? __('عاد {0}.', nameOf(p)) : __('انضمّ {0}.', nameOf(p)));
      paintPeople(); if (isHost && ui.panel === 'host') paintRecList();
      if (first) C.emit('peers');
      if (first && !isHost && rules && !hostHere()) sendTo(p, { t: 'rules', r: rules.r, s: rules.s });
    } else if (m.t === 'who') {
      sendTo(p, { t: 'hi', name: me.name, fx: 1 });
    } else if (m.t === 'state') {
      // حالة وصلت قبل الاسم: يُطلب الاسم (رسالة «hi» ضاعت أو تأخّرت)
      if (!p.hi && !p.askedWho) { p.askedWho = true; sendTo(p, { t: 'who' }); }
      const hand = Number(m.hand) > 0 ? Math.min(Date.now() + 60000, Number(m.hand)) : 0, up = hand && !p.state.hand;
      p.state = { mic: m.mic !== false, cam: m.cam !== false, scr: m.scr === true, hand, comp: m.comp === true };
      paintPeer(p); repaintHands(); paintPeople();
      if (up) { toast(__('رفع {0} يده.', nameOf(p)), 4000, { label: __('الأعضاء'), on: () => ui.showPanel('people') }); if (isHost) chime('soft'); }
      C.emit('peers');
    } else if (m.t === 'policy' && m.host === true) {
      if (isHost) return;
      // إثباته أنه صاحب المكالمة: توقيع لا يصنعه إلا عصوم الذي أنشأ الرابط. ومن أثبت يحلّ محلّ من ادّعى أو غاب
      if (!p.hostOk && m.proof) p.hostOk = S.checkHost(room, p.id, me.id, m.proof);
      if (!p.hostOk && (hostSure || (hostId && hostId !== p.id))) return;
      if (hostId !== p.id) { const old = peers.get(hostId); hostId = p.id; if (old) paintPeer(old); }
      if (p.hostOk) hostSure = true;
      readRules(m.r, m.rs, true); takeGate(m.g);
      takePolicy(m, p);
    } else if (m.t === 'rules') {
      // صاحبها غائب: إعداداته بتوقيعه، ممّن لقيه إلى من لم يلقه. وإن حضر فمنه وحده
      if (isHost || hostHere()) return;
      const o = readRules(m.r, m.s);
      if (!o) return;
      hostId = o.id; hostSure = true;
      takePolicy(o, null);
    } else if (m.t === 'admit' && p.id === hostId && /^[0-9a-f]{16}$/.test(m.id || '')) {
      // صاحب المكالمة أذن لطرف جديد: نتّصل به
      admitted.add(m.id);
      if (m.id !== me.id && !peers.has(m.id)) sayHi(m.id);
    } else if (m.t === 'mute-now' && p.id === hostId) {
      if (me.mic) { me.mic = false; saveMedia(); media.syncMic(); toast(__('كتم صاحب المكالمة الجميع. افتح مايكك حين تريد الكلام.'), 4500); }
    } else if (m.t === 'hand-down' && p.id === hostId) {
      if (me.hand) { setHand(0); toast(__('أنزل صاحب المكالمة يدك.')); }
    } else if (m.t === 'bye') {
      gone.set(p.id, { sid: p.sid, t: Date.now() }); dropPeer(p.id);
    } else if (m.t === 'react') {
      if (policy.react !== false || p.id === hostId) ui.fly(String(m.e || ''), nameOf(p), p.tile);
    } else if (m.t === 'guests' && p.id === hostId) {
      takeGuests(m.map);
    } else if (m.t === 'want') {
      const h = Number(m.h) || 0;
      if (h >= 90 && h <= 4320 && h !== p.wantH) { p.wantH = h; applyQuality(); }
    } else if (m.t === 'chat') {
      if (!fromAllowed(p, 'chat')) return;
      addMsg(nameOf(p), String(m.text || '').slice(0, 2000), false, msgKey(p.id, m.id));
      gotIt(p, m.id);
    } else if (m.t === 'got' || m.t === 'seen') {
      takeReceipt(p, m);
    } else if (m.t === 'chat-del') {
      // حذف رسالة من عند الجميع: صاحبها يحذفها، أو صاحب المكالمة
      const owner = String(m.owner || p.id);
      if (owner !== p.id && p.id !== hostId) return;
      delMsg(msgKey(owner, m.id));
    } else if (m.t === 'txt') {
      const old = !!p.txt; p.txt = m.on === true;
      if (old !== p.txt) { sysMsg(p.txt ? __('يُحفظ نصّ المكالمة عند {0}.', nameOf(p)) : __('توقّف حفظ نصّ المكالمة عند {0}.', nameOf(p))); if (p.txt) toast(__('يُحفظ نصّ المكالمة عند {0}.', nameOf(p)), 5000); }
      paintRec();
    } else if (m.t === 'rec') {
      const old = !!p.rec; p.rec = m.on === true;
      if (old !== p.rec) sysMsg(p.rec ? __('بدأ {0} تسجيل المكالمة.', nameOf(p)) : __('أوقف {0} تسجيل المكالمة.', nameOf(p)));
      paintRec();
    } else if (m.t === 'file') {
      if (!fromAllowed(p, 'files')) return;
      const size = Number(m.size) || 0;
      if (size < 0 || size > MAX_FILE) return;
      const f = { name: String(m.name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120), size, type: String(m.mime || 'application/octet-stream').slice(0, 100), parts: [], got: 0 };
      f.bar = fileMsg(nameOf(p), f, false, msgKey(p.id, m.id));
      if (Number.isInteger(m.fx) && m.fx >= 0 && m.fx <= 0xffffffff && size > 0) {
        Object.assign(f, { id: m.id, n: m.fx, segs: new Array(Math.ceil(size / SEG)), nseg: 0, open: new Map() });
        p.fxRecv.set(m.fx, f); p.curFile = null;
        sendTo(p, { t: 'fx-go', n: m.fx });
        return;
      }
      p.files.set(m.id, f); p.curFile = m.id;
    } else if (m.t === 'fx') {
      onFx(p, m);
    } else if (m.t === 'fx-go') {
      const x = p.fxSend.get(m.n); if (x) x.ready();
    } else if (m.t === 'fx-ok') {
      const x = p.fxSend.get(m.n); if (x) x.conf(Number(m.i));
    } else if (m.t === 'file-end') {
      const f = p.files.get(m.id);
      p.files.delete(m.id); p.curFile = null;
      if (!f) return;
      finishFile(p, m.id, f, f.parts);
    }
  }

  // ── المحادثة ─────────────────────────────────────────────
  /*
   * علامتا الوصول والقراءة (2.0.41): ✓ أُرسلت، ✓✓ وصلت إلى الجميع، ✓✓ ملوّنة قرأها الجميع. ونقرة العلامة تُظهر الأسماء.
   * «وصلت»: وصل نصّها (أو اكتمل ملفّها) إلى صفحة العضو. «قُرئت»: ظهرت والمحادثة مفتوحة أمامه.
   */
  const RID = /^[0-9a-z]{4,12}$/;
  const sent = new Map();     // رقم رسالتي ← { to: المعرّف ← الاسم، got، seen، el }
  const unseen = new Map();   // العضو ← أرقام رسائله التي وصلت ولم تُقرأ
  const chatOpen = () => ui.panel === 'chat' && document.visibilityState === 'visible';
  function gotIt(p, id) {
    if (!RID.test(String(id || ''))) return;
    sendTo(p, { t: 'got', id });
    const q = unseen.get(p.id) || []; q.push(id); unseen.set(p.id, q.slice(-500));
    flushSeen();
  }
  function flushSeen() {
    if (!joined || !chatOpen()) return;
    for (const [pid, ids] of unseen) { const p = peers.get(pid); if (p && p.dcOpen && ids.length) { sendTo(p, { t: 'seen', ids }); unseen.delete(pid); } }
  }
  document.addEventListener('visibilitychange', flushSeen);
  function takeReceipt(p, m) {
    for (const id of m.t === 'got' ? [m.id] : (Array.isArray(m.ids) ? m.ids.slice(0, 500) : [])) {
      const s = sent.get(String(id));
      if (!s || !s.to.has(p.id)) continue;
      s.got.add(p.id); if (m.t === 'seen') s.seen.add(p.id);
      if (p.name) s.to.set(p.id, p.name);
      paintReceipt(s);
    }
  }
  const tickSvg = (two) => `<svg viewBox="0 0 ${two ? 20 : 14} 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 6.5 5 10l7-8"/>${two ? '<path d="m9 9 1 1 7-8"/>' : ''}</svg>`;
  function paintReceipt(s) {
    // من غادر قبل أن تصله لا يُنتظر
    const ids = [...s.to.keys()].filter((id) => peers.has(id) || s.got.has(id));
    const got = ids.length > 0 && ids.every((id) => s.got.has(id));
    const seen = got && ids.every((id) => s.seen.has(id) || !peers.has(id)) && ids.some((id) => s.seen.has(id));
    const b = s.el;
    b.innerHTML = tickSvg(got);
    b.classList.toggle('seen', seen);
    b.dataset.st = seen ? 'seen' : got ? 'got' : 'sent';
    const sep = document.documentElement.dir === 'rtl' ? '، ' : ', ';
    const names = (f) => ids.filter(f).map((id) => s.to.get(id)).join(sep);
    const rows = [];
    const r = names((id) => s.seen.has(id)), g = names((id) => s.got.has(id) && !s.seen.has(id)), w = names((id) => !s.got.has(id));
    if (r) rows.push(__('قرأها: {0}', r));
    if (g) rows.push(__('وصلت إلى: {0}', g));
    if (w || !rows.length) rows.push(w ? __('لم تصل بعد إلى: {0}', w) : __('أُرسلت'));
    b.title = rows.join('\n');
    b.setAttribute('aria-label', rows.join('. '));
    if (s.info) s.info.textContent = rows.join('\n');
  }
  function trackSent(id, d, targets) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'rcpt';
    const s = { to: new Map(targets.map((p) => [p.id, nameOf(p)])), got: new Set(), seen: new Set(), el: b, info: null };
    b.onclick = () => {
      if (s.info) { s.info.remove(); s.info = null; return; }
      s.info = document.createElement('div'); s.info.className = 'rcpt-info'; s.info.dir = 'auto'; d.appendChild(s.info);
      paintReceipt(s); s.info.scrollIntoView({ block: 'nearest' });
    };
    d.querySelector('.who').appendChild(b);
    sent.set(id, s);
    if (sent.size > 500) sent.delete(sent.keys().next().value);
    paintReceipt(s);
  }
  function bubble(who, mine) {
    const d = document.createElement('div');
    d.className = 'msg' + (mine ? ' mine' : '');
    const w = document.createElement('div'); w.className = 'who';
    const wn = document.createElement('span'); wn.textContent = who;
    // وقت الرسالة (ساعة الجهاز)
    const tm = document.createElement('time'); tm.className = 'tm';
    const now = new Date(); tm.dateTime = now.toISOString();
    try { tm.textContent = now.toLocaleTimeString(window.__L || undefined, { hour: 'numeric', minute: '2-digit' }); } catch { tm.textContent = now.toTimeString().slice(0, 5); }
    w.append(wn, tm);
    d.appendChild(w);
    $('msgs').appendChild(d);
    if (ui.panel !== 'chat' && !mine) { $('unread').hidden = false; ui.paintMoreDot(); }
    return d;
  }
  // مفتاح الرسالة: صاحبها ورقمها (للحذف من عند الجميع)
  const msgKey = (owner, id) => (/^[0-9a-z]{4,12}$/.test(String(id || '')) ? owner + ':' + id : '');
  // في المحادثة المغلقة: رسائل غير صاحب المكالمة وملفّاتهم لا تُقبل
  function fromAllowed(p, what) {
    if (policy[what] !== false) return true;
    return !isHost && p.id === hostId;
  }
  function addDel(d, key, mine) {
    if (!key || !(mine || isHost)) return;
    const [owner, id] = key.split(':');
    d.appendChild(h('div', { class: 'act' },
      isHost ? h('button', { type: 'button', class: 'pn', title: __('تثبيت الرسالة أعلى المحادثة'), 'aria-label': __('تثبيت الرسالة أعلى المحادثة'), on: { click: () => { const t = d.querySelector('.txt') || d.querySelector('.fn'); if (t) tools.pin(owner === me.id ? myName() : d.querySelector('.who span').textContent, t.textContent, key); } } }, ico('pin')) : null,
      h('button', { type: 'button', class: 'del', title: mine ? __('حذف من عند الجميع') : __('حذف هذه الرسالة من عند الجميع'), 'aria-label': __('حذف من عند الجميع'), text: '×', on: { click: () => { broadcast({ t: 'chat-del', owner, id }); delMsg(key); } } })));
  }
  function delMsg(key) {
    if (!key) return;
    const d = $('msgs').querySelector(`.msg[data-key="${CSS.escape(key)}"]`);
    if (!d || d.classList.contains('deleted')) return;
    d.classList.add('deleted'); freeMedia(d); tools.unpinIf(key);
    if (viewOf === d) closeViewer();
    for (const a of d.querySelectorAll('a.dl')) { try { if (a.href && a.href.startsWith('blob:')) URL.revokeObjectURL(a.href); } catch { /* */ } }
    for (const el of [...d.children]) if (!el.classList.contains('who')) el.remove();
    const t = document.createElement('div'); t.className = 'txt gone'; t.textContent = __('حُذفت هذه الرسالة');
    d.appendChild(t);
  }
  function addMsg(who, text, mine, key = '') {
    const d = bubble(who, mine);
    if (key) d.dataset.key = key;
    const b = document.createElement('div'); b.className = 'txt'; b.dir = 'auto'; b.textContent = text;
    d.appendChild(b);
    addDel(d, key, mine);
    $('msgs').scrollTop = $('msgs').scrollHeight;
    return d;
  }
  function sysMsg(text) {
    const d = document.createElement('div'); d.className = 'sys'; d.textContent = text;
    $('msgs').appendChild(d); $('msgs').scrollTop = $('msgs').scrollHeight;
  }
  const fmtSize = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  function fileMsg(who, f, mine, key = '') {
    const d = bubble(who, mine);
    if (key) d.dataset.key = key;
    const b = document.createElement('div'); b.className = 'file';
    const nm = document.createElement('div'); nm.className = 'fn'; nm.dir = 'auto'; nm.textContent = f.name + ' · ' + fmtSize(f.size);
    const pr = document.createElement('div'); pr.className = 'prog'; const bar = document.createElement('i'); pr.appendChild(bar);
    const a = document.createElement('a'); a.className = 'dl'; a.textContent = mine ? __('أُرسل') : __('حفظ الملف'); a.hidden = true;
    if (mine) a.removeAttribute('href');
    b.append(nm, pr, a); d.appendChild(b);
    addDel(d, key, mine);
    $('msgs').scrollTop = $('msgs').scrollHeight;
    return bar;
  }
  /*
   * الصور والفيديو تُعرض داخل المحادثة (2.0.41) من ذاكرة الصفحة، ولا يُكتب على الجهاز شيء إلا بنقرة «حفظ الملف».
   * أنواع معروفة وحدها؛ وما لا يُفتح (تالف، أو ترميز غير مدعوم) يبقى ملفًا عاديًّا.
   */
  const MEDIA = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm' };
  const mediaType = (name, mime) => {
    const ext = MEDIA[(/\.([a-z0-9]{2,5})$/i.exec(name) || [])[1]?.toLowerCase()];
    if (ext) return ext;
    const t = String(mime || '').toLowerCase().split(';')[0];
    return Object.values(MEDIA).includes(t) ? t : '';
  };
  function showMedia(d, blob, name, mime) {
    const type = mediaType(name, mime);
    const box = d && d.querySelector('.file');
    if (!type || !box || !blob.size) return;
    const url = URL.createObjectURL(blob.slice(0, blob.size, type));
    const vid = type.startsWith('video/');
    const m = document.createElement(vid ? 'video' : 'img');
    m.className = 'media'; m.dataset.url = url;
    const stick = () => { const b = $('msgs'); if (b.scrollHeight - b.scrollTop - b.clientHeight < 420) b.scrollTop = b.scrollHeight; };
    m.addEventListener(vid ? 'loadedmetadata' : 'load', stick, { once: true });
    m.addEventListener('error', () => { m.remove(); URL.revokeObjectURL(url); }, { once: true });
    if (vid) { m.controls = true; m.preload = 'metadata'; m.playsInline = true; m.setAttribute('controlsList', 'nodownload'); }
    else { m.alt = name; m.tabIndex = 0; m.title = __('عرض الصورة'); const go = () => openViewer(url, name, d); m.onclick = go; m.onkeydown = (e) => { if (e.key === 'Enter') go(); }; }
    m.src = url;
    box.prepend(m);
  }
  const freeMedia = (root) => { for (const m of root.querySelectorAll('.media')) URL.revokeObjectURL(m.dataset.url); };
  let viewOf = null;
  function openViewer(url, name, d) {
    viewOf = d; $('viewer-img').src = url; $('viewer-img').alt = name;
    $('viewer-save').hidden = d.classList.contains('mine');
    $('viewer').hidden = false; $('viewer-x').focus();
  }
  const closeViewer = () => { $('viewer').hidden = true; $('viewer-img').removeAttribute('src'); viewOf = null; };
  $('viewer-x').onclick = closeViewer;
  $('viewer').onclick = (e) => { if (e.target === $('viewer')) closeViewer(); };
  $('viewer-save').onclick = () => { const a = viewOf && viewOf.querySelector('a.dl'); if (a) a.click(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('viewer').hidden) { e.preventDefault(); closeViewer(); } });

  $('c-chat').onclick = () => ui.togglePanel('chat');
  $('composer').onsubmit = (e) => {
    e.preventDefault();
    const text = $('msg').value.trim();
    if (!text) return;
    if (!nearby().length) { toast(noOne()); return; }
    if (!isHost && !policy.chat) { toast(__('أغلق صاحب المكالمة المحادثة')); return; }
    const id = Math.random().toString(36).slice(2, 10);
    // تُسجَّل قبل الإرسال: الردّ قد يصل فورًا
    trackSent(id, addMsg(myName(), text, true, msgKey(me.id, id)), nearby());
    castRoom({ t: 'chat', id, text });
    $('msg').value = '';
  };

  // ── الجوال: لوحة المفاتيح والتمرير (2.0.43) ──────────────
  /*
   * لوحة المفاتيح في آيفون لا تُصغّر الصفحة بل ترفعها، فتذهب الرسائل فوق الشاشة. فالمكالمة ولوحتها بارتفاع ما يُرى
   * فعلًا (visualViewport)، وآخر الرسائل يبقى ظاهرًا. والشريط السفلي يختفي ما دامت المحادثة مفتوحة أو المستخدم يكتب.
   */
  const touch = matchMedia('(pointer: coarse)'), vv = window.visualViewport, root = document.documentElement;
  const writes = (el) => !!el && el.matches && el.matches('input:not([type=checkbox], [type=radio], [type=file], [type=range]), textarea');
  let atEnd = true;
  function toEnd() { atEnd = true; const b = $('msgs'); b.scrollTop = b.scrollHeight; }
  $('msgs').addEventListener('scroll', () => { const b = $('msgs'); if (b.clientHeight === lastH) atEnd = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }, { passive: true });
  let lastH = 0;
  try { new ResizeObserver(() => { const b = $('msgs'); lastH = b.clientHeight; if (atEnd) b.scrollTop = b.scrollHeight; }).observe($('msgs')); } catch { /* */ }
  function fitView() {
    const ph = joined && ui.isPhone(), typing = writes(document.activeElement) && $('side').contains(document.activeElement);
    $('call').classList.toggle('hush', ph && !!ui.panel && (ui.panel === 'chat' || typing));
    if (ph && vv && vv.scale < 1.05) { root.style.setProperty('--vh', Math.round(vv.height) + 'px'); root.style.setProperty('--vt', Math.round(vv.offsetTop) + 'px'); } else { root.style.removeProperty('--vh'); root.style.removeProperty('--vt'); }
    document.body.classList.toggle('in-call', joined);
  }
  if (vv) for (const e of ['resize', 'scroll']) vv.addEventListener(e, fitView);
  window.addEventListener('resize', fitView);
  $('side').addEventListener('focusin', (e) => { fitView(); if (e.target === $('msg')) toEnd(); });
  $('side').addEventListener('focusout', () => setTimeout(fitView, 60));
  // زرّ «إرسال» لا يأخذ لوحة المفاتيح من خانة الكتابة
  $('send').addEventListener('pointerdown', (e) => { if (touch.matches) e.preventDefault(); });
  // ما خلف القوائم والمحادثة لا يتحرّك: السحب لما يُمرَّر وحده، وإلى حدّه
  let y0 = 0;
  document.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!joined || e.touches.length > 1 || !e.cancelable) return;
    const y = e.touches[0].clientY, dy = y - y0; y0 = y;
    if (e.target.matches && e.target.matches('input[type=range], video')) return;
    for (let n = e.target; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
      if (n.scrollHeight <= n.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(n).overflowY)) continue;
      if (dy > 0 ? n.scrollTop > 0 : n.scrollTop + n.clientHeight < n.scrollHeight - 1) return;
      break;
    }
    e.preventDefault();
  }, { passive: false });
  $('attach').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const files = [...$('file').files];
    $('file').value = '';
    for (const f of files) await sendFile(f);
  };
  async function sendFile(file) {
    if (!nearby().length) { toast(noOne()); return; }
    if (file.size > MAX_FILE) { toast(__('الملف أكبر من 2 غ.ب.')); return; }
    if (!isHost && !policy.files) { toast(__('أوقف صاحب المكالمة إرسال الملفات')); return; }
    const id = Math.random().toString(36).slice(2, 10);
    const bar = fileMsg(myName(), { name: file.name, size: file.size }, true, msgKey(me.id, id));
    const targets = nearby();
    trackSent(id, bar.closest('.msg'), targets);
    showMedia(bar.closest('.msg'), file, file.name, file.type);
    // ملف بعد ملف: ملفّان معًا في القناة القديمة كانت قطعهما تختلط
    const job = fileQueue.then(() => pushFile(file, id, bar, targets)).catch(() => {});
    fileQueue = job;
    return job;
  }
  let fileQueue = Promise.resolve();

  /*
   * الملف أجزاء كثيرة في وقت واحد (2.0.41)، كمحرّك التنزيل: لكل عضو عدّة اتصالات مباشرة مستقلّة (مسارات)، كلٌّ منها
   * يحمل جزءًا (768 ك.ب) ثم يأخذ التالي. ومن فرغ منها أعاد جزءًا تعثّر في مسار غيره. اتصالات لا قنوات: القنوات في اتصال واحد تتقاسم نافذة ازدحام واحدة فلا تسرع.
   * التعارف عليها يمرّ في قناة البيانات القائمة. ما انقطع مساره قبل أن يؤكَّد وصوله يُعاد في مسار آخر، وإن لم يُفتح أيّ
   * مسار فعبر القناة الأصلية. والملف الصغير، ومن صفحته أقدم (بلا fx في «hi»)، بالطريقة السابقة.
   */
  const LANES = 6, PIECE = 48 * 1024, SEG = 16 * PIECE, FX_MIN = 1048576, HIGH = 256 * 1024;
  const naps = (ms) => new Promise((r) => setTimeout(r, ms));
  function makeLane(p, own, g, i) {
    const pc = new RTCPeerConnection(p.pc.getConfiguration());
    const dc = pc.createDataChannel('fx', { negotiated: true, id: 0, ordered: false });
    dc.binaryType = 'arraybuffer'; dc.bufferedAmountLowThreshold = HIGH / 4;
    pc.onicecandidate = ({ candidate }) => { const cand = candidate && outCand(p, candidate); if (cand) sendTo(p, { t: 'fx', g, lane: i, own, cand }); };
    dc.onmessage = (ev) => { if (ev.data instanceof ArrayBuffer) onFrame(p, ev.data); };
    return { i, pc, dc, cands: [], ready: false };
  }
  const closeLanes = (grp) => { if (!grp) return; clearTimeout(grp.idle); for (const L of grp.lanes.values()) { try { L.pc.close(); } catch { /* */ } } grp.lanes.clear(); };
  function openLanes(p, count) {
    const alive = p.fxOut && [...p.fxOut.lanes.values()].filter((L) => L.dc.readyState === 'open' || L.dc.readyState === 'connecting');
    if (alive && alive.length >= count) { clearTimeout(p.fxOut.idle); return p.fxOut; }
    closeLanes(p.fxOut);
    const grp = p.fxOut = { g: hex(4), lanes: new Map(), idle: 0 };
    for (let i = 0; i < count; i++) {
      const L = makeLane(p, true, grp.g, i);
      grp.lanes.set(i, L);
      L.pc.createOffer().then((o) => L.pc.setLocalDescription(o)).then(() => sendTo(p, { t: 'fx', g: grp.g, lane: i, own: true, desc: outDesc(p, L.pc.localDescription) })).catch(() => {});
    }
    return grp;
  }
  async function onFx(p, m) {
    const i = Number(m.lane);
    if (!(i >= 0 && i < LANES) || Math.floor(i) !== i || !/^[0-9a-f]{8}$/.test(String(m.g || ''))) return;
    let grp;
    if (m.own === true) {
      if (!p.fxIn || p.fxIn.g !== m.g) { closeLanes(p.fxIn); p.fxIn = { g: m.g, lanes: new Map(), idle: 0 }; }
      grp = p.fxIn;
      if (!grp.lanes.has(i)) grp.lanes.set(i, makeLane(p, false, m.g, i));
    } else { grp = p.fxOut; if (!grp || grp.g !== m.g) return; }
    const L = grp.lanes.get(i);
    if (!L) return;
    try {
      if (m.desc) {
        await L.pc.setRemoteDescription(inDesc(p, m.desc));
        if (m.own === true) { await L.pc.setLocalDescription(await L.pc.createAnswer()); sendTo(p, { t: 'fx', g: m.g, lane: i, own: false, desc: outDesc(p, L.pc.localDescription) }); }
        L.ready = true;
        for (const c of L.cands.splice(0)) L.pc.addIceCandidate(c).catch(() => {});
      } else if (m.cand && inCand(p, m.cand)) { if (L.ready) await L.pc.addIceCandidate(m.cand); else if (L.cands.length < 60) L.cands.push(m.cand); }
    } catch { /* مسار تعذّر: البقية تكفي */ }
  }
  async function sendSeg(dc, n, file, i, gone) {
    const base = i * SEG;
    const buf = await file.slice(base, base + SEG).arrayBuffer();
    for (let o = 0; o < buf.byteLength; o += PIECE) {
      while (dc.readyState === 'open' && dc.bufferedAmount > HIGH) await new Promise((r) => { const t = setTimeout(r, 1000); dc.addEventListener('bufferedamountlow', () => { clearTimeout(t); r(); }, { once: true }); });
      if (dc.readyState !== 'open') return false;
      if (gone()) return true;
      const part = new Uint8Array(buf, o, Math.min(PIECE, buf.byteLength - o));
      const fr = new Uint8Array(8 + part.length);
      const h = new DataView(fr.buffer); h.setUint32(0, n); h.setUint32(4, base + o);
      fr.set(part, 8);
      try { dc.send(fr); } catch { return false; }
    }
    return true;
  }
  async function pushParallel(p, file, id, bar, lanes, onProg) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0];
    const total = Math.ceil(file.size / SEG);
    const todo = Array.from({ length: total }, (_, k) => k);
    const done = new Set(), out = new Map();     // out: جزء أُرسل ولم يؤكَّد ← مساره
    let ready = false, dead = false, last = Date.now();
    p.fxSend.set(n, { ready: () => { ready = true; last = Date.now(); }, conf: (i) => { if (i >= 0 && i < total && !done.has(i)) { done.add(i); out.delete(i); last = Date.now(); onProg(Math.min(file.size, done.size * SEG)); } } });
    const live = () => !dead && done.size < total && peers.get(p.id) === p && p.dcOpen && bar.isConnected;
    const grp = openLanes(p, lanes);
    sendTo(p, { t: 'file', id, name: file.name, size: file.size, mime: file.type, fx: n });
    const work = async (dc) => {
      try {
        while (live()) {
          if (dc.readyState === 'connecting' || !ready) { await naps(30); continue; }
          if (dc.readyState !== 'open') return;
          const i = todo.shift();
          if (i === undefined) {
            // لا جديد: أقدم جزء تعثّر في مسار آخر يُعاد هنا (مرّة كل ثانيتين على الأكثر لكل جزء)
            const late = [...out].filter(([k, o]) => o.dc !== dc && !done.has(k) && Date.now() - o.at > 2000).sort((a, b) => a[1].at - b[1].at)[0];
            if (!late || dc.bufferedAmount > 0) { await naps(40); continue; }
            late[1].at = Date.now();
            await sendSeg(dc, n, file, late[0], () => done.has(late[0]) || !live());
            continue;
          }
          if (done.has(i)) continue;
          const o = { dc, at: Date.now() };
          out.set(i, o);
          if (!(await sendSeg(dc, n, file, i, () => done.has(i) || !live()))) { if (out.get(i) === o) { out.delete(i); todo.unshift(i); } return; }
          o.at = Date.now();
        }
      } catch { dead = true; }      // تعذّرت قراءة الملف
    };
    for (const L of grp.lanes.values()) work(L.dc);
    const t0 = Date.now(); let viaMain = false;
    while (live()) {
      await naps(200);
      for (const [i, o] of [...out]) if (o.dc.readyState !== 'open') { out.delete(i); if (!done.has(i)) todo.unshift(i); }
      const open = [...grp.lanes.values()].some((L) => L.dc.readyState === 'open');
      if (!open && !viaMain && Date.now() - t0 > 8000) { viaMain = true; work(p.dc); }
      if (Date.now() - last > 60000 || (!ready && Date.now() - t0 > 15000)) dead = true;
    }
    p.fxSend.delete(n);
    grp.idle = setTimeout(() => { if (p.fxOut === grp) { closeLanes(grp); p.fxOut = null; } }, 60000);
    return done.size === total;
  }
  // عند المستقبِل: قطعة من جزء، بأيّ ترتيب ومن أيّ مسار. اكتمل الجزء: يُؤكَّد، واكتمل الملف: يُحفظ
  function onFrame(p, data) {
    if (data.byteLength <= 8) return;
    const h = new DataView(data);
    const f = p.fxRecv.get(h.getUint32(0));
    const off = h.getUint32(4), len = data.byteLength - 8;
    if (!f || off % PIECE || off >= f.size || len !== Math.min(PIECE, f.size - off)) return;
    const i = Math.floor(off / SEG);
    if (f.segs[i]) { sendTo(p, { t: 'fx-ok', n: f.n, i }); return; }
    const q = f.open.get(i) || { got: 0, parts: [] };
    f.open.set(i, q);
    const k = (off - i * SEG) / PIECE;
    if (q.parts[k]) return;
    q.parts[k] = new Uint8Array(data, 8); q.got += len; f.got += len;
    f.bar.style.width = Math.min(100, Math.round(f.got * 100 / f.size)) + '%';
    if (q.got < Math.min(SEG, f.size - i * SEG)) return;
    f.open.delete(i); f.segs[i] = new Blob(q.parts); f.nseg++;
    sendTo(p, { t: 'fx-ok', n: f.n, i });
    if (f.nseg === f.segs.length) { p.fxRecv.delete(f.n); p.files.delete(f.id); finishFile(p, f.id, f, f.segs); }
  }
  function finishFile(p, id, f, parts) {
    const holder = f.bar.closest('.msg');
    if (!holder || holder.classList.contains('deleted')) return;
    const a = holder.querySelector('a.dl');
    const whole = new Blob(parts, { type: 'application/octet-stream' });
    a.href = URL.createObjectURL(whole); a.download = f.name; a.hidden = false;
    // آيفون يعرض الملف مكان الصفحة فيُخرج من المكالمة: يُحفظ من ورقة المشاركة
    if (IOS) a.onclick = (e) => { const file = shareable(whole, f.name, mediaType(f.name, f.type) || f.type); if (file) { e.preventDefault(); navigator.share({ files: [file] }).catch(() => {}); } };
    f.bar.parentElement.hidden = true;
    showMedia(holder, whole, f.name, f.type);
    gotIt(p, id);
  }
  async function pushFile(file, id, bar, targets) {
    const now = targets.filter((p) => p.dcOpen && peers.get(p.id) === p);
    const par = file.size >= FX_MIN ? now.filter((p) => p.fx) : [];
    const old = now.filter((p) => !par.includes(p));
    const prog = new Map();
    const paint = () => { let a = 0; for (const v of prog.values()) a += v; bar.style.width = Math.round(a * 100 / Math.max(1, file.size * now.length)) + '%'; };
    // كثرة الأعضاء: مسارات أقلّ لكلٍّ منهم، فالرفع واحد
    const lanes = Math.max(2, Math.min(LANES, Math.floor(12 / Math.max(1, par.length))));
    await Promise.all([...par.map((p) => pushParallel(p, file, id, bar, lanes, (v) => { prog.set(p.id, v); paint(); }).catch(() => false)), pushSerial(file, id, old, (v) => { for (const p of old) prog.set(p.id, v); paint(); })]);
    const d = bar.closest('.msg'); if (!d) return;
    const a = d.querySelector('a.dl'); if (a) a.hidden = false; if (bar.parentElement) bar.parentElement.hidden = true;
  }
  async function pushSerial(file, id, targets, onProg) {
    if (!targets.length) return;
    for (const p of targets) sendTo(p, { t: 'file', id, name: file.name, size: file.size, mime: file.type });
    let off = 0;
    while (off < file.size) {
      const buf = await file.slice(off, off + CHUNK).arrayBuffer();
      for (const p of targets) {
        while (p.dcOpen && p.dc.bufferedAmount > 4 * 1024 * 1024) await new Promise((r) => { const t = setTimeout(r, 1000); p.dc.onbufferedamountlow = () => { clearTimeout(t); p.dc.onbufferedamountlow = null; r(); }; });
        if (p.dcOpen) { try { p.dc.send(buf); } catch { /* */ } }
      }
      off += buf.byteLength;
      onProg(off);
    }
    for (const p of targets) sendTo(p, { t: 'file-end', id });
  }
  // سحب ملف إلى المكالمة
  document.addEventListener('dragover', (e) => { if (joined) e.preventDefault(); });
  document.addEventListener('drop', (e) => { if (!joined) return; e.preventDefault(); for (const f of e.dataTransfer.files) sendFile(f); });

  // ── مشاركة الشاشة ───────────────────────────────────────
  function videoSender(p) {
    const s = p.pc.getSenders().find((x) => x.track && x.track.kind === 'video');
    if (s) return s;
    const tx = p.pc.getTransceivers().find((x) => x.receiver.track && x.receiver.track.kind === 'video' && x.sender);
    return tx ? tx.sender : null;
  }
  /** يختار المستخدم شاشة أو نافذة أو تبويبًا (منتقي عصوم، أو منتقي المتصفّح). */
  const askScreen = () => navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } }, audio: false });
  async function toggleScreen(swap = false) {
    if (screen && !swap) { stopScreen(); return; }
    if (stopped('scr')) return;
    let next;
    try { next = await askScreen(); } catch { return; }
    useScreen(next);
  }
  /** «تبديل» يختار مصدرًا آخر دون قطع المشاركة. والكاميرا تُغلق ما دامت الشاشة مكانها. */
  function useScreen(next) {
    // مُنع وهو يختار ما يشاركه
    if (stopped('scr')) { for (const t of next.getTracks()) t.stop(); return; }
    const old = screen;
    screen = next;
    if (old) { for (const t of old.getTracks()) { t.onended = null; t.stop(); } }
    // في عصوم: تبويب كان مشارَكًا قبل التبديل يعود إلى نومه في الخلفية
    if (old) { try { if (T && T.shareEnded) T.shareEnded(true); } catch { /* */ } }
    const st = screen.getVideoTracks()[0];
    try { st.contentHint = 'detail'; } catch { /* */ }
    st.onended = () => { if (screen === next) stopScreen(); };
    $('c-screen').classList.add('on'); $('c-screen').title = __('إيقاف مشاركة الشاشة');
    $('c-swap').hidden = false; ui.fit();
    feedAll(); addMyTile(); media.syncCam(); tellUse();
  }
  function stopScreen() {
    if (!screen) return;
    for (const t of screen.getTracks()) { t.onended = null; t.stop(); }
    screen = null;
    try { if (T && T.shareEnded) T.shareEnded(false); } catch { /* */ }
    $('c-screen').classList.remove('on'); $('c-screen').title = __('مشاركة الشاشة');
    $('c-swap').hidden = true; ui.fit(); tellUse();
    if (joined) { feedAll(); addMyTile(); media.syncCam(); }
  }
  $('c-screen').onclick = () => { toggleScreen().catch(() => {}); };
  $('c-swap').onclick = () => { toggleScreen(true).catch(() => {}); };

  // ── المغادرة ─────────────────────────────────────────────
  function leave(reason = '') {
    if (!joined) return;
    const recorded = (!!rec && !byHand()) || recSaved || cc.keeping;
    cc.leave(); stopRec();
    joined = false; entering = 0; fan.setUrl('');
    ss.del('asoumTalkIn');
    wasMay = null; me.hand = 0; lastState = '';
    for (const b of ['c-mic', 'c-cam', 'c-screen']) $(b).classList.remove('locked');
    $('c-hand').classList.remove('on');
    $('rejoin').hidden = reason === 'kicked';
    for (const k of knocks.values()) k.remove();
    knocks.clear();
    ui.closeMenu(); ui.showPanel(''); ui.closePip();
    clearInterval(helloTimer);
    sayBye(); closeSignal();
    stopScreen();
    for (const id of [...peers.keys()]) dropPeer(id, true);
    closeBroker(); $('norelay').hidden = true;
    agreed = false; bare = mayShow(); via = null;      // من وافق على ظهور عنوانه وافق في تلك المكالمة وحدها
    media.close(); tools.reset();
    if (!isHost) { hostId = null; hostSure = false; rules = null; }
    me.comp = false; speaker = '';
    ui.setSolo(null);
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch { /* */ }
    $('grid').replaceChildren(); $('fly').replaceChildren(); freeMedia($('msgs')); closeViewer(); $('msgs').replaceChildren(); sent.clear(); unseen.clear(); was.clear();
    $('call').hidden = true; $('ended').hidden = false;
    $('call-title').hidden = true;
    $('end-t').textContent = reason === 'kicked' ? __('أخرجك صاحب المكالمة منها.') : reason === 'locked' ? __('المكالمة مقفلة الآن.') : reason === 'denied' ? __('لم يأذن لك صاحب المكالمة بالدخول.') : __('غادرت المكالمة');
    $('end-s').textContent = reason === 'locked' ? __('أقفلها صاحبها فلا يدخل أحد جديد. تواصل معه ليفتحها لك.') : reason === 'denied' ? '' : recorded ? __('حُفظ تسجيلها على جهازك وحده، ولم يُحفظ غيره.') : __('لم يُحفظ شيء منها.');
    $('rec-banner').hidden = true;
    recSaved = false; fitView();
  }
  $('c-leave').onclick = () => leave();

  // ── تسجيل المكالمة ─────────────────────────────────────
  /*
   * على جهاز المسجِّل وحده: الصورة كما تظهر في المكالمة (لوحة 1280×720) والصوت كلّه (مايكك وأصوات الآخرين)،
   * في ملف MP4 يُحفظ عند الإيقاف. لا يمرّ بخادم. ويُعلَم الجميع: تظهر لهم علامة «يُسجِّل» ما دام التسجيل.
   */
  let rec = null;
  let recSaved = false;
  const recBad = new Set();   // صيغ تعذّر تسجيلها على هذا الجهاز
  function recLayout(tiles, W, H) {
    const gap = 8, out = [];
    const rtl = document.documentElement.dir === 'rtl';
    const big = tiles.find((t) => t.classList.contains('screen'));
    if (big && tiles.length > 1) {
      const rest = tiles.filter((t) => t !== big);
      const bw = Math.round(W * 0.75);
      out.push([big, rtl ? W - bw : 0, 0, bw - gap / 2, H]);
      const h = (H - gap * (rest.length - 1)) / rest.length;
      rest.forEach((t, i) => out.push([t, rtl ? 0 : bw + gap / 2, i * (h + gap), W - bw - gap / 2, h]));
      return out;
    }
    const n = tiles.length;
    const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    const rows = Math.ceil(n / cols);
    const cw = (W - gap * (cols - 1)) / cols, ch = (H - gap * (rows - 1)) / rows;
    tiles.forEach((t, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      const x = rtl ? W - (c + 1) * cw - c * gap : c * (cw + gap);
      out.push([t, x, r * (ch + gap), cw, ch]);
    });
    return out;
  }
  /** المكالمة كلها في لوحة: للتسجيل، وللنافذة الصغيرة فوق البرامج. */
  function paintInto(g, W, H) {
    g.fillStyle = '#0e1014'; g.fillRect(0, 0, W, H);
    const tiles = [...$('grid').children].filter((t) => t.classList.contains('tile') && !t.classList.contains('away'));
    for (let [t, x, y, w, hh] of recLayout(tiles, W, H)) {
      // كل صورة بشكلها في الفيديو: طولية من الجوال، وأفقية من الحاسوب
      { const q = C.vid(t); if (q && q.videoWidth && q.videoHeight && !t.classList.contains('cam-off') && !t.classList.contains('screen')) { const a = q.videoWidth / q.videoHeight, w2 = Math.min(w, hh * a * 1.15), h2 = Math.min(hh, w / a * 1.06); x += (w - w2) / 2; w = w2; y += (hh - h2) / 2; hh = h2; } }
      g.save();
      g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, hh, 12); else g.rect(x, y, w, hh); g.clip();
      g.fillStyle = '#1c2029'; g.fillRect(x, y, w, hh);
      const v = C.vid(t);
      const off = t.classList.contains('cam-off') || document.body.classList.contains('audio-only') || !v || v.readyState < 2 || !v.videoWidth;
      if (!off) {
        const vw = v.videoWidth, vh = v.videoHeight;
        const contain = t.classList.contains('screen');
        const k = contain ? Math.min(w / vw, hh / vh) : Math.max(w / vw, hh / vh);
        const dw = vw * k, dh = vh * k;
        if (contain) { g.fillStyle = '#000'; g.fillRect(x, y, w, hh); }
        try { g.drawImage(v, x + (w - dw) / 2, y + (hh - dh) / 2, dw, dh); } catch { /* */ }
      } else {
        const r = Math.min(w, hh) * 0.18, av = t.querySelector('.avatar');
        g.fillStyle = `hsl(${(av && av.style.getPropertyValue('--h')) || 145} 42% 34%)`; g.beginPath(); g.arc(x + w / 2, y + hh / 2, r, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff'; g.font = `600 ${Math.round(r * 0.9)}px "Segoe UI", Tahoma, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText((av && av.textContent) || '?', x + w / 2, y + hh / 2);
      }
      const nm = (t.querySelector('.nm') || {}).textContent || '';
      if (nm) {
        g.font = '600 15px "Segoe UI", Tahoma, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
        const tw = Math.min(w - 16, g.measureText(nm).width + 16);
        const lx = document.documentElement.dir === 'rtl' ? x + w - tw - 8 : x + 8;
        g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(lx, y + hh - 34, tw, 26);
        g.fillStyle = '#fff'; g.fillText(nm, lx + tw / 2, y + hh - 21, tw - 10);
      }
      g.restore();
    }
  }
  function recDraw() {
    if (!rec) return;
    paintInto(rec.g, rec.W, rec.H);
    const sec = Math.floor((Date.now() - rec.t0) / 1000), b = $('rec-banner');
    const t = '● ' + __('تسجّل المكالمة') + ' · ' + String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0') + recOthers();
    if (!b.querySelector('button')) b.replaceChildren(h('span'), h('button', { type: 'button', text: __('إيقاف'), on: { click: (e) => ui.askStop(e.currentTarget) } }));
    if (b.firstChild.textContent !== t) b.firstChild.textContent = t;
  }
  function recOthers() {
    const names = [...peers.values()].filter((p) => p.rec).map((p) => nameOf(p));
    return names.length ? ' · ' + __('ويسجّلها أيضًا: {0}', names.join('، ')) : '';
  }
  // علامة «يسجّل» على مربّع كل من يسجّل (ومربّعي إن كنت أسجّل)
  function recBadges() {
    const mark = (tile, on) => {
      if (!tile) return;
      let b = tile.querySelector('.rc');
      if (on && !b) { b = document.createElement('span'); b.className = 'rc'; tile.querySelector('.tag').prepend(b); }
      if (b) { b.hidden = !on; b.textContent = '● ' + __('يسجّل'); }
      tile.classList.toggle('recording', !!on);
    };
    for (const p of peers.values()) mark(p.tile, !!p.rec);
    mark(document.querySelector('.tile.me'), !!rec);
  }
  function paintRec() {
    recBadges();
    if (rec) { recDraw(); $('rec-banner').hidden = false; return; }
    const all = [...peers.values()], names = all.filter((p) => p.rec).map((p) => nameOf(p)), txt = all.filter((p) => p.txt).map((p) => nameOf(p)), say = [];
    if (names.length) say.push(names.length === 1 ? __('{0} يسجّل المكالمة', names[0]) : __('يسجّل المكالمة: {0}', names.join('، ')));
    if (txt.length) say.push(__('يُحفظ نصّ المكالمة عند {0}', txt.join('، ')));
    if (cc.keeping) say.push(__('يُحفظ نصّ المكالمة عندك'));
    $('rec-banner').hidden = !say.length;
    if (say.length) $('rec-banner').textContent = '● ' + say.join(' · ');
  }
  function startRec() {
    if (rec || !joined) return;
    if (!canRecord()) { toast(__('التسجيل بإذن صاحب المكالمة')); return; }
    if (typeof MediaRecorder === 'undefined') { toast(__('التسجيل غير متاح في هذا المتصفّح.')); return; }
    const W = 1280, H = 720;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    let ac = null, dest = null;
    try { ac = new AudioContext(); dest = ac.createMediaStreamDestination(); } catch { /* بلا صوت */ }
    const seen = new Set();
    const addAudio = (stream) => {
      if (!ac || !stream) return;
      for (const t of stream.getAudioTracks()) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        try { ac.createMediaStreamSource(new MediaStream([t])).connect(dest); } catch { /* */ }
      }
    };
    const vs = cv.captureStream(20);
    const tracks = [...vs.getVideoTracks(), ...(dest ? dest.stream.getAudioTracks() : [])];
    /*
     * MP4 أوّلًا (2.0.41، طلب المستخدم): يفتح في كل مشغّل ومدّته مكتوبة فيه. صوته AAC حيث يدعمه النظام (ويندوز)، وإلا
     * Opus. وWebM احتياط لمحرّك لا يسجّل MP4، أو جهاز تعذّر فيه مرمّز H.264.
     */
    const kinds = ['video/mp4;codecs=avc1.64001F,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1.64001F,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .filter((t) => MediaRecorder.isTypeSupported(t) && !recBad.has(t));
    let mr = null, mime = '';
    for (const t of kinds) { try { mr = new MediaRecorder(new MediaStream(tracks), { mimeType: t, videoBitsPerSecond: 2500000 }); mime = t; break; } catch { /* التالي */ } }
    if (!mr) { toast(__('تعذّر بدء التسجيل.')); try { ac && ac.close(); } catch { /* */ } return; }
    const chunks = [];
    rec = { mr, chunks, g, W, H, ac, addAudio, t0: Date.now(), timer: 0 };
    addAudio(local);
    for (const p of peers.values()) addAudio(p.stream);
    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = () => saveRec(chunks, mime);
    // مرمّز تعذّر بعد البدء ولم يكتب شيئًا: الصيغة التالية؛ وإن كان قد كتب، يُحفظ ما سُجّل
    mr.onerror = () => {
      if (!rec || rec.mr !== mr) return;
      const empty = !chunks.length;
      if (empty) { recBad.add(mime); mr.onstop = null; }
      stopRec();
      if (empty) startRec();
    };
    mr.start(1000);
    rec.timer = setInterval(recDraw, 50);
    recDraw();
    broadcast({ t: 'rec', on: true });
    paintRec();
    applyPolicyUi();
    $('rec-banner').hidden = false;
    toast(__('بدأ التسجيل. يرى الآخرون أنك تسجّل.'), 3500);
  }
  function stopRec() {
    if (!rec) return;
    const r = rec; rec = null;
    clearInterval(r.timer); ui.closeMenu();
    try { r.mr.stop(); } catch { /* */ }
    setTimeout(() => { try { r.ac && r.ac.close(); } catch { /* */ } }, 1500);
    broadcast({ t: 'rec', on: false });
    applyPolicyUi();
    paintRec();
  }
  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }
  function saveRec(chunks, mime) {
    if (!chunks.length) return;
    const blob = new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] });
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const tt = (policy.title || '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const name = `Asoum-Talk-${tt ? tt + '-' : ''}${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.${/mp4/.test(mime) ? 'mp4' : 'webm'}`;
    if (lastRec) URL.revokeObjectURL(lastRec.url);
    lastRec = { blob, name, url: URL.createObjectURL(blob), saved: false };
    if (byHand()) showRec(); else { saveBlob(blob, name); recSaved = lastRec.saved = true; }
    window.__asoumTalkLastRec = { name, size: blob.size, type: blob.type };
    // في عصوم: يختار المستخدم مكانه ثم يظهر في قائمة التنزيلات، فلا يُقال «حُفظ» قبل أن يُحفظ
    if (!T && lastRec.saved) toast(__('حُفظ التسجيل: {0}', name), 4000);
  }
  /*
   * في الجوال لا يُنزَّل التسجيل وحده (2.0.43): آيفون يسأل «عرض أو تنزيل»، و«عرض» يفتحه مكان الصفحة فتنتهي المكالمة ولا
   * يُحفظ. يُعرض هنا فوق المكالمة، وزرّ «حفظ الفيديو» يحفظه في الصور أو الملفات. ويبقى في «المزيد» إلى إغلاق الصفحة.
   */
  let lastRec = null;
  const byHand = () => !T && (IOS || touch.matches);
  function shareable(blob, name, type) {
    try { const f = new File([blob], name, { type: type || blob.type || 'application/octet-stream' }); return navigator.canShare && navigator.canShare({ files: [f] }) ? f : null; } catch { return null; }
  }
  function showRec() { if (!lastRec) return; toastEl.hidden = true; $('recv-v').src = lastRec.url; $('recv').hidden = false; $('recv-save').focus(); }
  function hideRec() { const v = $('recv-v'); v.pause(); v.removeAttribute('src'); v.load(); $('recv').hidden = true; }
  async function keepRec() {
    const r = lastRec; if (!r) return;
    const f = IOS && shareable(r.blob, r.name, r.blob.type);
    if (f) { try { await navigator.share({ files: [f] }); } catch (e) { if (e && e.name === 'AbortError') return; saveBlob(r.blob, r.name); } } else saveBlob(r.blob, r.name);
    r.saved = true; recSaved = joined; hideRec(); toastEl.hidden = true;
  }
  $('recv-save').onclick = () => { keepRec(); };
  $('recv-x').onclick = () => { hideRec(); if (lastRec && !lastRec.saved) toast(__('لم يُحفظ التسجيل بعد.'), 9000, { label: __('حفظ الفيديو'), on: () => { keepRec(); } }); };
  $('c-rec').onclick = () => { if (rec) ui.askStop($('c-rec')); else startRec(); };
  // إغلاق الصفحة: يُقال في القنوات المباشرة (تُرسل فورًا)، وفي قناة التعارف احتياطًا (تشفيرها قد لا يُدرك الإغلاق)
  // وبعد الوداع تصمت الصفحة حتى تُغلق، فلا يعود مربّعها عندهم برسالة لاحقة. وإن لم تُغلق (أُلغي إغلاق البرنامج) عادت وحدها
  const bye = () => { if (!joined) return; broadcast({ t: 'bye' }); sayBye(); const s = signal; if (s) { s.send = async () => {}; setTimeout(() => { delete s.send; }, 3000); } };
  window.addEventListener('pagehide', bye);
  $('rejoin').onclick = async () => {
    $('ended').hidden = true; $('lobby').hidden = false;
    try { const mc = JSON.parse(ss.get('asoumTalkMedia:' + room) || 'null'); me.mic = !mc || mc.mic !== false; me.cam = !mc || mc.cam !== false; } catch { me.mic = me.cam = true; }
    paintLobby(); lobbyStart(); await media.start();
  };
  C.on('rooms', () => { for (const p of peers.values()) paintAllowed(p); feedAll(); layout(); paintPeople(); });
  C.on('pin', () => { if (ui.panel !== 'chat') { $('unread').hidden = false; ui.paintMoreDot(); } });

  // ── الخلفيات: مرسومة (bg.js)، أو صورة المستخدم (تبقى مشفّرة في عصوم؛ وعلى الويب إلى إغلاق الصفحة) ──
  let mineBg = null;
  async function ownBg() { if (mineBg === null) { mineBg = ''; if (T && T.bg) { try { const r = await T.bg(false); mineBg = (r && r.data) || ''; } catch { /* */ } } } return mineBg; }
  async function setOwnBg(file) {
    try {
      const b = await createImageBitmap(file), k = Math.min(1, 1280 / b.width, 960 / b.height), c = document.createElement('canvas');
      c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close();
      mineBg = c.toDataURL('image/jpeg', 0.86);
      if (T && T.bg) T.bg(true, mineBg).catch(() => {});
      return true;
    } catch { toast(__('تعذّر فتح هذه الصورة.')); return false; }
  }
  async function bgBitmap(id) {
    try {
      if (id !== 'own') return window.AsoumBg.has(id) ? await createImageBitmap(window.AsoumBg.draw(id, 1280, 720)) : null;
      const d = await ownBg(); if (!d) return null;
      const i = new Image(); i.src = d; await i.decode(); return await createImageBitmap(i);
    } catch { return null; }
  }
  // مكالمة جديدة: في عصوم وحده (غرفة يوقّعها عصوم)؛ والصفحة المنشورة لا تنشئ مكالمة
  if (T && T.newCall) $('newcall').onclick = () => { T.newCall().catch(() => {}); };
  else $('newcall').hidden = true;

  // ── البدء ────────────────────────────────────────────────
  (async () => {
    // بعد اكتمال تحميل الصفحة: عنصر فيديو يبدأ قبله ولا تصله صورة (جهاز بلا كاميرا ولا مايك) يُبقي التبويب «يحمّل» أبدًا
    if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r, { once: true }));
    await claim().catch(() => {});
    if (T && T.info) {
      try {
        env = Object.assign(env, await T.info());
      } catch { /* */ }
    }
    if (env.tunnel) {
      directOk = false;
      $('tunnel-warn').hidden = false; for (const b of ['join', 'w-screen', 'w-comp']) $(b).disabled = true;
      $('tunnel-ok').onclick = async () => {
        try { if (T && T.allowDirect) await T.allowDirect(); } catch { /* */ }
        directOk = true; $('tunnel-warn').hidden = true; for (const b of ['join', 'w-screen', 'w-comp']) $(b).disabled = false; lobbyStart();
      };
    }
    let back = false; try { back = sessionStorage.getItem('asoumTalkIn') === room; } catch { /* */ }
    // المكالمة تولد مباشرة، ثم تصير كآخر ما اختاره صاحبها. والدخول ينتظر رابطها الجديد (moving)
    if (!back && isHost && bornNow && P.way && P.way !== way) setWay(P.way).then((ok) => { if (!ok) lobbyStart(); });
    else if (!back) lobbyStart();
    booted();
    paintLobby();
    await media.start();
    if (FORCE_RELAY) { try { await getTurn(); } catch { /* */ } }
    // للاختبار: دخول مباشر (عصوم يضبطه في وضع الاختبار فقط)
    if (env.autoJoin || (back && directOk)) { if (env.autoJoin && env.name) $('name').value = env.name; join().catch(() => {}); }
  })();

  // متصفّحات الجوال بلا getDisplayMedia: يُخفى زرّ مشاركة الشاشة
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') document.body.classList.add('no-display');

  window.__asoumTalk = { fan, get long() { return INVITE_BASE + '#' + room + (mayStart ? '' : S.linkTail(isHost ? myGate() : gate)); }, bye, peers, me, get joined() { return joined; }, sendFile, leave, get room() { return room; }, get invite() { return invite; }, get gate() { return gate; }, isHost, get policy() { return policy; }, get hostId() { return hostId; }, get guests() { return Object.fromEntries(guestNums); }, withTls, takePeerIce, get turnIce() { return turnIce; }, get way() { return way; }, get bare() { return bare; }, get via() { return via; }, get broker() { return bk; }, findRelay, scrub, plainCand, setWay: (w) => setWay(w), askCredit: () => askCredit(), relayNow: (id) => (peers.has(id) ? useRelay(peers.get(id), true) : Promise.resolve(false)), knocks, admit, deny, may, kick, unban, setOne, setAll, get knockState() { return knockState; }, startRec, stopRec, get recording() { return !!rec; }, ui, tools, cc, media, C, P, get hostSure() { return hostSure; }, get speaker() { return speaker; }, setHand, admitted, cert };
})();
