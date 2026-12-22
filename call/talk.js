'use strict';
/**
 * اتصال عصوم: الغرفة والمكالمة. حتى اثني عشر طرفًا (والصورة حتى ثمانية)، كلٌّ متصل بكلٍّ مباشرة (شبكة كاملة)، بنمط «التفاوض المهذّب»
 * (perfect negotiation): صاحب المعرّف الأكبر مهذّب يتراجع عند التصادم. لكل طرف قناة بيانات واحدة (متّفق عليها،
 * id 0) للاسم والحالة والمحادثة والملفات.
 *
 * في عصوم: window.talkApi (preload/talk.js) يعطي حال النفق ونسخ الرابط والعنوان. وعلى الويب (الصفحة المنشورة)
 * لا جسر: الحافظة من المتصفّح، والإعدادات الافتراضية.
 */
(function () {
  const S = window.AsoumSignal;
  const T = window.talkApi || null;
  const $ = (id) => document.getElementById(id);
  const __ = typeof window.__ === 'function' ? window.__ : (s, ...a) => String(s).replace(/\{(\d+)\}/g, (m, i) => (a[i] != null ? a[i] : m));
  const INVITE_BASE = 'https://asoum-browser.github.io/call/#';
  // مرحِّلات التعارف: سبعة من جهات وبلدان مختلفة، جُرّب كلٌّ منها أنه يمرّر رسائلنا المؤقّتة (17 ديسمبر 2026).
  // يكفي أن يلتقي الطرفان على واحد منها، فكثرتها تحمي من حجب بعضها في بلد أو شبكة.
  const RELAYS = ['wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom', 'wss://relay.snort.social', 'wss://offchain.pub', 'wss://relay.nostr.net', 'wss://nostr.bitcoiner.social'];
  // الاتصال مباشر دائمًا (لا خادم تمرير). خوادم STUN تخبر كل جهاز بعنوانه العام فقط، ومن جهات ومنافذ مختلفة
  // كي يبقى أحدها متاحًا في البلدان والشبكات التي تحجب بعضها
  // خادم التمرير الاحتياطي (عامل Cloudflare، tools/turn-worker): فارغ = لا تمرير، والاتصال مباشر وحده
  const TURN_URL = 'https://asoum-turn.qiraa112233.workers.dev/ice';
  const STUN = [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302', 'stun:stun.nextcloud.com:443'] },
    { urls: ['stun:global.stun.twilio.com:3478', 'stun:stun.services.mozilla.com:3478'] }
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
  const toastEl = $('toast');
  let toastT = 0;
  function toast(msg, ms = 2600) {
    toastEl.textContent = msg; toastEl.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, ms);
  }

  // ── الغرفة ───────────────────────────────────────────────
  let room = String(location.hash || '').replace(/^#/, '');
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* */ } },
    del: (k) => { try { sessionStorage.removeItem(k); } catch { /* */ } }
  };
  /*
   * المكالمات يُنشئها عصوم وحده (2.0.40): الرابط توقيع عصوم وسرّ الغرفة يُشتقّ منه (signal.js: linkRoom). الصفحة لا
   * تنشئ غرفة: في عصوم تطلبها من العملية الرئيسية (talk-mint.js)، وفي متصفّح آخر تقول إن المكالمات تُنشأ من عصوم.
   * ورابط لم يوقّعه عصوم (مختلَق، أو ناقص، أو من نسخة قديمة) لا يُدخَل به. ولا يُطلب مايك ولا كاميرا قبل رابط صالح.
   */
  const secret = S.linkRoom(room);
  if (!secret) {
    if (!room && T && T.newCall) { T.newCall().catch(() => {}); return; }
    const legacy = /^[A-Za-z0-9_-]{43}$/.test(room);
    $('lobby').hidden = true; $('notice').hidden = false;
    $('notice-t').textContent = !room ? __('تُنشأ المكالمات من متصفّح عصوم وحده') : legacy ? __('رابط من نسخة قديمة من عصوم') : __('رابط المكالمة غير صالح');
    $('notice-s').textContent = !room ? __('لتنضمّ إلى مكالمة افتح رابط الدعوة الذي أُرسل إليك كاملًا.')
      : legacy ? __('صارت المكالمات تُنشأ بروابط يوقّعها عصوم. اطلب من صاحب المكالمة أن يحدّث عصوم وينشئها من جديد.')
        : __('لم يُنشئ هذا الرابطَ متصفّحُ عصوم، أو نُسخ ناقصًا. اطلب من صاحب المكالمة رابطها كاملًا.');
    document.title = __('اتصال عصوم');
    return;
  }
  // صاحب المكالمة: من أنشأ الغرفة في هذا التبويب (يبقى صاحبها بعد تحديث الصفحة). يأذن بالدخول ويضبط المحادثة.
  // في عصوم تُنشأ الغرفة الجديدة في العملية الرئيسية فتصل بـ ?new=1: صاحبها هذا التبويب، ويُزال الوسم من العنوان
  if (new URLSearchParams(location.search).get('new') === '1') {
    ss.set('asoumTalkHost', room);
    try { const q = new URLSearchParams(location.search); q.delete('new'); const qs = q.toString(); history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + '#' + room); } catch { /* */ }
  }
  const isHost = ss.get('asoumTalkHost') === room;
  const invite = INVITE_BASE + room;
  // في عصوم: رابط الدعوة يظهر في شريط العنوان (نسخه منه، وفتحه مرّة أخرى يعود إلى هذا التبويب)
  try { if (window.talkApi && window.talkApi.setRoom) window.talkApi.setRoom(invite); } catch { /* */ }
  $('invite').value = invite;

  const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
  // المعرّف ثابت في هذا التبويب لهذه الغرفة: بعد تحديث الصفحة يُعرف أنه الطرف نفسه (فلا يطلب الإذن مرّة أخرى)
  let myId = ss.get('asoumTalkId:' + room);
  if (!/^[0-9a-f]{16}$/.test(myId || '')) { myId = hex(8); ss.set('asoumTalkId:' + room, myId); }
  const me = { id: myId, name: '', mic: true, cam: true };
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
  let policy = { wait: true, chat: true, files: true, title: '', recAll: false, recAllowed: [] };
  let admitted = new Set();
  if (isHost) {
    try { policy = Object.assign(policy, JSON.parse(ss.get('asoumTalkPolicy:' + room) || '{}')); } catch { /* */ }
    try { admitted = new Set((JSON.parse(ss.get('asoumTalkAdmitted:' + room) || '[]') || []).filter((x) => /^[0-9a-f]{16}$/.test(x))); } catch { /* */ }
  }
  const savePolicy = () => { if (isHost) { ss.set('asoumTalkPolicy:' + room, JSON.stringify(policy)); ss.set('asoumTalkAdmitted:' + room, JSON.stringify([...admitted].slice(-200))); } };
  let hostId = null;         // عند غير صاحبها: معرّف صاحب المكالمة كما أعلن نفسه
  const denied = new Set();
  const knocks = new Map();  // id → بطاقة الطلب
  let knockState = null;     // عند الضيف: null | 'waiting'
  me.name = store.get('asoumTalkName') || '';
  $('name').value = me.name;

  let env = { tunnel: false, relays: null, ice: null };
  let directOk = true;
  let local = null;          // MediaStream من المايك والكاميرا
  let screen = null;         // MediaStream مشاركة الشاشة
  let signal = null;
  let helloTimer = 0;
  let joined = false;
  const peers = new Map();   // id → peer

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
  $('copy').onclick = () => copy(invite);
  // بطاقة الانتظار: تختفي بعد نسخ الرابط منها أو بإغلاقها، وتبقى الحالة في الشريط السفلي
  let waitDismissed = false;
  const dismissWait = () => { waitDismissed = true; $('waiting').hidden = true; };
  $('copy2').onclick = () => { copy(invite); dismissWait(); };
  $('waiting-x').onclick = dismissWait;
  $('c-link').onclick = () => copy(invite);
  // رابط الدعوة في شاشة الدخول لمن أنشأ المكالمة وحده: من فتح الرابط لا حاجة له بنسخه
  $('invite-box').hidden = !isHost;
  if (isHost) {
    $('direct-row').hidden = false;
    $('direct').checked = !policy.wait;
    $('direct').onchange = () => { policy.wait = !$('direct').checked; savePolicy(); };
    $('title-lbl').hidden = false; $('title').hidden = false;
    $('title').value = policy.title || '';
  }
  const cleanTitle = (t) => String(t || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  // عنوان المكالمة: يضعه صاحبها، ويظهر للجميع أعلى المكالمة وفي عنوان التبويب وفي اسم ملف التسجيل
  function paintTitle() {
    const t = policy.title || '';
    $('call-title').textContent = t; $('call-title').hidden = !t || !joined;
    $('call-title').parentElement.classList.toggle('titled', !!t && joined);
    // طلبات دخول تنتظر: عددها أوّل عنوان التبويب كي يُرى من تبويب آخر
    const k = knocks.size ? '(' + knocks.size + ') ' : '';
    document.title = k + (t ? t + ' · ' + __('اتصال عصوم') : __('اتصال عصوم'));
    if (joined && T && T.setTitle) T.setTitle(t || __('اتصال عصوم'));
  }

  // ── المعاينة قبل الدخول ─────────────────────────────────
  async function openDevices() {
    // أعلى ما تعطيه الكاميرا حتى 1080p، والصوت بتنقية الصدى والضجيج
    const want = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } };
    try { local = await navigator.mediaDevices.getUserMedia(want); }
    catch {
      try { local = await navigator.mediaDevices.getUserMedia({ audio: true }); me.cam = false; toast(__('لا كاميرا متاحة: ستدخل بالصوت وحده.')); }
      catch { local = new MediaStream(); me.mic = false; me.cam = false; toast(__('لم يُسمح بالمايك ولا الكاميرا: ستسمع وترى الآخرين فقط.'), 4000); }
    }
    $('pv').srcObject = local;
    applyLocal();
  }
  function applyLocal() {
    if (local) {
      for (const t of local.getAudioTracks()) t.enabled = me.mic;
      for (const t of local.getVideoTracks()) t.enabled = me.cam;
    }
    const hasCam = !!(local && local.getVideoTracks().length);
    $('pv-off').hidden = me.cam && hasCam;
    for (const id of ['l-mic', 'c-mic']) { $(id).classList.toggle('off', !me.mic); $(id).title = me.mic ? __('كتم المايك (Ctrl+D)') : __('تشغيل المايك (Ctrl+D)'); }
    for (const id of ['l-cam', 'c-cam']) { $(id).classList.toggle('off', !me.cam); $(id).title = me.cam ? __('إيقاف الكاميرا (Ctrl+E)') : __('تشغيل الكاميرا (Ctrl+E)'); }
    const mine = document.querySelector('.tile.me');
    if (mine) mine.classList.toggle('cam-off', !(me.cam && hasCam) && !screen);
    broadcast({ t: 'state', mic: me.mic, cam: me.cam || !!screen, scr: !!screen && !audioOnly });
  }
  const toggleMic = () => { me.mic = !me.mic; saveMedia(); applyLocal(); };
  const toggleCam = () => { me.cam = !me.cam; saveMedia(); applyLocal(); };
  $('l-mic').onclick = toggleMic; $('c-mic').onclick = toggleMic;
  $('l-cam').onclick = toggleCam; $('c-cam').onclick = toggleCam;
  document.addEventListener('keydown', (e) => {
    if (!joined || !(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'd' || e.key === 'D') { e.preventDefault(); toggleMic(); }
    else if (e.key === 'e' || e.key === 'E') { e.preventDefault(); toggleCam(); }
  });

  // ── الدخول ───────────────────────────────────────────────
  async function join() {
    if (env.tunnel && !directOk) return;
    me.name = ($('name').value || '').trim().slice(0, 40);
    // صاحب المكالمة بلا اسم: «صاحب المكالمة» لا رقم ضيف (الأرقام للضيوف بلا اسم وحدهم، فأوّلهم «ضيف 1»)
    if (isHost) { policy.title = cleanTitle($('title').value); savePolicy(); unnumber(me.id); }
    store.set('asoumTalkName', me.name);
    // تحديث الصفحة لا يُخرج من المكالمة: يُذكر في هذا التبويب وحده أنّه داخلها، فيعود إليها بعد التحديث
    ss.set('asoumTalkIn', room);
    knockState = null;
    waitDismissed = false; $('lobby').hidden = true; $('call').hidden = false; $('ended').hidden = true;
    joined = true;
    addMyTile();
    const { topic, key } = await S.roomKeys(secret);
    signal = new S.Signal({
      relays: env.relays || RELAYS, topic, key,
      onMessage: onSignal,
      onStatus: ({ open, total }) => { relayState = { open, total }; renderStatus(); }
    });
    signal.start();
    helloTimer = setInterval(sayHello, 4000);
    setTimeout(sayHello, 400);
    renderStatus();
    $('c-host').hidden = !isHost;
    applyPolicyUi();
    paintTitle();
  }
  $('join').onclick = () => { join().catch((e) => toast(String(e && e.message || e))); };

  /*
   * اختبار الاتصال من هذه الشبكة: لمن في بلد أو شبكة تحجب المكالمات، يرى قبل الدخول ما يصل وما يُحجب: خوادم
   * التعارف، والاتصال المباشر (STUN عبر UDP)، والتمرير وطرقه (UDP وTCP وTLS على المنفذ 443). لا يُرسَل فيه شيء
   * عن المستخدم ولا يُتّصل بأحد: اتصالات تجريبية تُغلق فورًا.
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
    btn.disabled = true; box.hidden = false; box.textContent = __('يُختبر الاتصال من هذه الشبكة… (نحو عشر ثوانٍ)');
    const relays = env.relays || RELAYS;
    const relaysP = Promise.all(relays.map((u) => relayReach(u, 6000)));
    const directP = gatherCands({ iceServers: iceServers() }, 5000).then((c) => c.some((x) => x.type === 'srflx'));
    const ice = await getTurn();
    // طريقة التمرير: relayProtocol في Chromium، وإلا من عنوان الخادم (turns: = TLS)
    const proto = (x) => String(x.relayProtocol || (/^turns:/i.test(x.url || '') ? 'tls' : /transport=tcp/i.test(x.url || '') ? 'tcp' : x.url ? 'udp' : '')).toLowerCase();
    const relayP = ice ? gatherCands({ iceServers: ice, iceTransportPolicy: 'relay' }, 9000).then((c) => { const r = c.filter((x) => x.type === 'relay'); return r.length ? [...new Set(r.map(proto))] : []; }) : Promise.resolve(null);
    const [rel, direct, relay] = await Promise.all([relaysP, directP, relayP]);
    const nRel = rel.filter(Boolean).length;
    const tls = !!(relay && relay.includes('tls'));
    const names = { udp: 'UDP', tcp: 'TCP', tls: __('TLS على المنفذ 443') };
    const rows = [
      [nRel ? 'ok' : 'bad', __('خوادم التعارف: {0} من {1} تعمل', nRel, relays.length)],
      [direct ? 'ok' : 'mid', direct ? __('الاتصال المباشر: متاح') : __('الاتصال المباشر: محجوب في هذه الشبكة (يُستعمل التمرير بدله)')],
      [relay && relay.length ? 'ok' : 'bad', !ice ? __('التمرير: تعذّر الوصول إلى خادمه من هذه الشبكة (يأخذ بياناته من الطرف الآخر أثناء المكالمة)')
        : relay && relay.length ? (relay.some((x) => names[x]) ? __('التمرير: متاح عبر {0}', relay.filter((x) => names[x]).map((x) => names[x]).join('، ')) : __('التمرير: متاح')) : __('التمرير: محجوب في هذه الشبكة')]
    ];
    let verdict;
    if (!nRel) verdict = __('لن تقوم مكالمة من هذه الشبكة: خوادم التعارف محجوبة كلها. شغّل برنامج فك الحظر (VPN) ثم أعد الاختبار.');
    else if (direct || (relay && relay.length)) verdict = direct ? __('المكالمات تعمل من هذه الشبكة.') : tls ? __('المكالمات تعمل من هذه الشبكة عبر التمرير المشفّر على المنفذ 443.') : __('المكالمات تعمل من هذه الشبكة عبر التمرير.');
    else if (!ice) verdict = __('المكالمة ممكنة إن وصل الطرف الآخر إلى خادم التمرير: يرسل بياناته فيُستعمل التمرير. وإن تعذّرت فشغّل برنامج فك الحظر (VPN).');
    else verdict = __('هذه الشبكة تحجب الاتصال المباشر والتمرير معًا. شغّل برنامج فك الحظر (VPN): يعمل التمرير من خلاله.');
    box.textContent = '';
    for (const [k, t] of rows) {
      const r = document.createElement('div'); r.className = 'nt-row';
      const i = document.createElement('span'); i.className = 'nt-i ' + k; i.textContent = k === 'ok' ? '✓' : k === 'bad' ? '✗' : '–';
      const x = document.createElement('span'); x.textContent = t;
      r.append(i, x); box.appendChild(r);
    }
    const v = document.createElement('div'); v.className = 'nt-v'; v.textContent = verdict; box.appendChild(v);
    btn.disabled = false;
    window.__asoumNetTest = { relays: nRel, total: relays.length, direct, relay, ice: !!ice, verdict };
  }
  $('nettest-btn').onclick = () => { netTest().catch(() => { $('nettest-btn').disabled = false; }); };
  $('name').onkeydown = (e) => { if (e.key === 'Enter') $('join').click(); };

  let relayState = { open: 0, total: 0 };
  function sayHello() {
    if (!signal) return;
    // أطراف وهمية: إعلان قديم من جلسة انتهت (يعيده مرحِّل) يُنشئ مربّع «يتّصل…» لا يردّ صاحبه أبدًا.
    // من لم يصلنا منه شيء (لا عرض ولا مرشّح) خلال 15 ثانية يُزال بصمت، وإن كان حقيقيًّا عاد بإعلانه التالي
    const now0 = Date.now();
    for (const p of [...peers.values()]) {
      if (!p.born) p.born = now0;
      if (!p.dcOpen && !(p.nIn > 0) && !p.pc.remoteDescription && now0 - p.born > 15000) { dropPeer(p.id, true); continue; }
      // تعارفنا ولم يُفتح المسار المباشر خلال 12 ثانية: التمرير احتياطًا
      if (p.pc.remoteDescription && p.pc.connectionState !== 'connected' && !p.relayTried && now0 - p.born > 12000) useRelay(p, true).catch(() => {});
    }
    // عرض لم يُجَب (رسالة ضاعت في مرحِّل): يُعاد إرساله
    for (const p of peers.values()) {
      if (!p.polite && p.pc.signalingState === 'have-local-offer' && p.pc.localDescription) {
        p.waitTicks = (p.waitTicks || 0) + 1;
        if (p.waitTicks % 2 === 0) signal.send({ type: 'desc', from: me.id, sid, to: p.id, desc: p.pc.localDescription.toJSON() }).catch(() => {});
      } else p.waitTicks = 0;
    }
    // ما دام أحد لم يتّصل بعد نعلن كل أربع ثوانٍ؛ وبعدها كل عشرين (لمن ينضمّ لاحقًا)
    const connected = [...peers.values()].some((p) => p.pc.connectionState === 'connected');
    const now = Date.now();
    if (connected && now - (sayHello.last || 0) < 20000) return;
    sayHello.last = now;
    signal.send({ type: 'hello', from: me.id, sid, name: me.name }).catch(() => {});
  }

  function onSignal(m) {
    if (!m || typeof m.from !== 'string' || !/^[0-9a-f]{16}$/.test(m.from) || m.from === me.id) return;
    if (m.to && m.to !== me.id) return;
    if (m.type === 'bye') { dropPeer(m.from); return; }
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
      p = makePeer(m.from);
      p.sid = m.sid || null;
      if (m.type === 'hello') signal.send({ type: 'hello', from: me.id, sid, name: me.name, to: m.from }).catch(() => {});
    }
    if (!p.sid && m.sid) p.sid = m.sid;
    if (m.type === 'relay') {
      takePeerIce(m.ice);
      // طلب بياناتِ التمرير من طرف لا يصل إلى خادمها: نرسلها إليه (مشفّرة بمفتاح الغرفة)، ونتحوّل إلى التمرير معه
      if (m.ask) getTurn().then((ice) => { if (ice && signal) signal.send({ type: 'relay', from: me.id, sid, to: p.id, ice }).catch(() => {}); }).catch(() => {});
      useRelay(p, false).catch(() => {});
      return;
    }
    if (m.type === 'desc') onDesc(p, m.desc).catch(() => {});
    else if (m.type === 'cand') addCand(p, m.cand);
    else if (m.type === 'full' && !p.dcOpen) { toast(__('المكالمة ممتلئة (اثنا عشر طرفًا).'), 4000); }
  }

  /*
   * من أذن له صاحب المكالمة ولم نتّصل به بعد: نخاطبه مباشرة. بلا هذا كان ضيفان أُذن لهما معًا (قبل أن يتّصل أحدهما)
   * لا يتعارفان إلا بالإعلان الدوري كل عشرين ثانية، فيبقى كلٌّ منهما لا يرى الآخر.
   */
  function meetAdmitted() {
    if (!signal) return;
    for (const id of admitted) if (id !== me.id && id !== hostId && !peers.has(id)) signal.send({ type: 'hello', from: me.id, sid, name: me.name, to: id }).catch(() => {});
  }

  // ── الإذن بالدخول ───────────────────────────────────────
  function mayConnect(m) {
    const id = m.from;
    if (isHost) {
      if (!policy.wait || admitted.has(id)) { if (!admitted.has(id)) { admitted.add(id); savePolicy(); } return true; }
      if (denied.has(id)) { signal.send({ type: 'deny', from: me.id, to: id }).catch(() => {}); return false; }
      if (m.type === 'hello') knock(id, m.name);
      return false;
    }
    // غير صاحبها: لا يتّصل في غرفة الانتظار إلا بصاحبها وبمن أذن له
    if (hostId && policy.wait && id !== hostId && !admitted.has(id)) return false;
    return true;
  }
  function knock(id, name) {
    if (!String(name || '').trim()) assignGuest(id); else unnumber(id);
    const nm = String(name || '').trim().slice(0, 40) || __('ضيف {0}', guestNo(id));
    signal.send({ type: 'wait', from: me.id, to: id, title: policy.title || '' }).catch(() => {});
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
  function chime() {
    try {
      const ac = new AudioContext(); const t = ac.currentTime;
      for (const [f, at] of [[880, 0], [1175, 0.16]]) {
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
    signal.send({ type: 'hello', from: me.id, sid, name: me.name, to: id }).catch(() => {});
  }
  function deny(id) {
    const k = knocks.get(id); if (k) k.remove(); knocks.delete(id); layout(); paintTitle();
    denied.add(id);
    signal.send({ type: 'deny', from: me.id, to: id }).catch(() => {});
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
    else if (m.type === 'deny' && !peers.size) { leave('denied'); }
  }
  function policyMsg() { return { t: 'policy', host: true, wait: policy.wait, chat: policy.chat, files: policy.files, title: policy.title || '', recAll: policy.recAll === true, recAllowed: (policy.recAllowed || []).slice(-50), admitted: [...admitted].slice(-200), guests: Object.fromEntries(guestNums) }; }
  function applyPolicyUi() {
    const chatOff = !isHost && !policy.chat, filesOff = !isHost && !policy.files;
    $('msg').disabled = chatOff; $('send').disabled = chatOff;
    $('msg').placeholder = chatOff ? __('أغلق صاحب المكالمة المحادثة') : __('اكتب رسالة…');
    $('attach').disabled = filesOff;
    $('attach').title = filesOff ? __('أوقف صاحب المكالمة إرسال الملفات') : __('إرسال ملف');
    // التسجيل بإذن صاحب المكالمة
    const recOk = canRecord();
    $('c-rec').disabled = !recOk && !rec;
    $('c-rec').title = rec ? __('إيقاف التسجيل وحفظه') : recOk ? __('تسجيل المكالمة') : __('التسجيل بإذن صاحب المكالمة');
    if (rec && !recOk) { stopRec(); toast(__('أوقف صاحب المكالمة إذنك بالتسجيل، فحُفظ ما سُجّل.'), 4500); }
    if (isHost) { paintRecList();
      $('h-direct').checked = !policy.wait; $('h-chat').checked = policy.chat; $('h-files').checked = policy.files; if (document.activeElement !== $('h-title')) $('h-title').value = policy.title || ''; }
  }
  // إعدادات صاحب المكالمة أثناءها
  $('c-host').onclick = (e) => { e.stopPropagation(); $('host-pop').hidden = !$('host-pop').hidden; applyPolicyUi(); };
  document.addEventListener('click', (e) => { if (!$('host-pop').hidden && !e.target.closest('#host-pop')) $('host-pop').hidden = true; });
  const setPolicy = (k, v) => {
    if (!isHost) return;
    policy[k] = v; savePolicy(); applyPolicyUi(); broadcast(policyMsg());
    if (k === 'wait' && !v) for (const id of [...knocks.keys()]) admit(id);
  };
  $('h-direct').onchange = () => setPolicy('wait', !$('h-direct').checked);
  $('h-chat').onchange = () => setPolicy('chat', $('h-chat').checked);
  $('h-files').onchange = () => setPolicy('files', $('h-files').checked);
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
  $('h-title').oninput = () => { clearTimeout(titleT); titleT = setTimeout(() => { setPolicy('title', cleanTitle($('h-title').value)); paintTitle(); }, 500); };
  $('h-title').onkeydown = (e) => { if (e.key === 'Enter') { clearTimeout(titleT); setPolicy('title', cleanTitle($('h-title').value)); paintTitle(); $('host-pop').hidden = true; } };

  const early = new Map();   // مرشّحات من طرف لم ينشأ بعد
  function addCand(p, cand) {
    if (!cand) return;
    p.nIn = (p.nIn || 0) + 1;
    if (!p.pc.remoteDescription) { if (p.cands.length < 100) p.cands.push(cand); return; }
    p.pc.addIceCandidate(cand).catch((e) => { p.lastErr = String(e && e.message || e); });
  }
  function flushCands(p) {
    const q = p.cands.splice(0);
    for (const c of q) p.pc.addIceCandidate(c).catch((e) => { p.lastErr = String(e && e.message || e); });
  }
  // ── التمرير الاحتياطي ─────────────────────────────────
  /*
   * يبدأ كل اتصال مباشرًا. إن فشل (أو لم يتمّ خلال 12 ثانية) يُضاف خادم التمرير ويُعاد جمع المسارات، ويُخبَر الطرف
   * الآخر ليفعل مثله. الصوت والصورة يبقيان مشفّرين بين الجهازين (DTLS-SRTP)، والخادم يرى العناوين فقط.
   */
  let turnIce = null, turnAt = 0;
  const FORCE_RELAY = new URLSearchParams(location.search).get('relay') === '1';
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
   * تُقبل بشروطها (turn/turns وحدهما، وأحجام محدودة)، ولا تحلّ محلّ ما جلبناه بأنفسنا.
   */
  function takePeerIce(list) {
    if (turnIce || !Array.isArray(list)) return;
    const ok = [];
    for (const s of list.slice(0, 4)) {
      if (!s || typeof s !== 'object' || typeof s.username !== 'string' || typeof s.credential !== 'string' || s.username.length > 256 || s.credential.length > 256) continue;
      const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u) => typeof u === 'string' && /^turns?:[A-Za-z0-9.-]{1,253}(?::\d{1,5})?(?:\?transport=(?:udp|tcp))?$/i.test(u)).slice(0, 8);
      if (urls.length) ok.push({ urls, username: s.username, credential: s.credential });
    }
    if (ok.length) { turnIce = withTls(ok); turnAt = Date.now(); }
  }
  async function getTurn() {
    if (turnIce && Date.now() - turnAt < 3 * 3600 * 1000) return turnIce;
    let r = null;
    if (T && T.turn) { try { r = await T.turn(); } catch { /* */ } }
    else if (TURN_URL) {
      try { const res = await fetch(TURN_URL, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); if (res.ok) r = await res.json(); } catch { /* */ }
    }
    if (r && Array.isArray(r.iceServers) && r.iceServers.length) { turnIce = withTls(r.iceServers); turnAt = Date.now(); }
    return turnIce;
  }
  async function useRelay(p, tell) {
    if (!peers.has(p.id) || p.relayTried) return !!p.relayTried;
    const ice = await getTurn();
    if (!peers.has(p.id)) return false;
    // لا نصل إلى خادم بيانات التمرير (محجوب في شبكتنا): نطلبها من الطرف الآخر، فيرسلها ويتحوّل هو أيضًا إلى التمرير
    if (!ice) { if (signal && !p.askedIce) { p.askedIce = true; signal.send({ type: 'relay', from: me.id, sid, to: p.id, ask: true }).catch(() => {}); } return false; }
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

  function makePeer(id) {
    // ?relay=1 (للتجربة): التمرير وحده من البداية، لاختبار خادم التمرير
    const pc = new RTCPeerConnection(FORCE_RELAY && turnIce ? { iceServers: [...iceServers(), ...turnIce], iceTransportPolicy: 'relay' } : { iceServers: iceServers() });
    const p = { id, pc, born: Date.now(), relayTried: FORCE_RELAY && !!turnIce, polite: me.id > id, makingOffer: false, ignoreOffer: false, name: '', dc: null, dcOpen: false, tile: null, files: new Map(), state: { mic: true, cam: true }, cands: early.get(id) || [] };
    early.delete(id);
    peers.set(id, p); layout();
    p.dc = pc.createDataChannel('asoum', { negotiated: true, id: 0, ordered: true });
    p.dc.binaryType = 'arraybuffer';
    p.dc.bufferedAmountLowThreshold = 256 * 1024;
    p.dc.onopen = () => { p.dcOpen = true; knockState = null; sendTo(p, { t: 'hi', name: me.name }); if (isHost) sendTo(p, policyMsg()); if (rec) sendTo(p, { t: 'rec', on: true }); sendTo(p, { t: 'state', mic: me.mic, cam: !audioOnly && (me.cam || !!screen), scr: !!screen && !audioOnly }); renderStatus(); applyQuality(); };
    p.dc.onclose = () => { p.dcOpen = false; };
    p.dc.onmessage = (ev) => onData(p, ev.data);
    if (local) for (const t of local.getTracks()) pc.addTrack(t, local);
    if (!local || !local.getVideoTracks().length) {
      // لا كاميرا: نحجز مكان الصورة لنرسل الشاشة لاحقًا بلا إعادة تفاوض
      try { p.videoTx = pc.addTransceiver('video', { direction: 'sendrecv' }); } catch { /* */ }
    }
    if (!local || !local.getAudioTracks().length) { try { pc.addTransceiver('audio', { direction: 'recvonly' }); } catch { /* */ } }
    if (screen) { const st = screen.getVideoTracks()[0]; const s = videoSender(p); if (s && st) s.replaceTrack(st).catch(() => {}); }
    pc.onnegotiationneeded = async () => {
      // العرض الأول من غير المهذّب وحده: تراجعُ المهذّب عن عرضه يترك أحيانًا جمع المرشّحات معلّقًا بلا مرشّح
      if (p.polite && !pc.remoteDescription) return;
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        signal.send({ type: 'desc', from: me.id, sid, to: id, desc: pc.localDescription.toJSON() }).catch(() => {});
      } catch { /* */ } finally { p.makingOffer = false; }
    };
    pc.onicecandidate = ({ candidate }) => { if (candidate) p.nOut = (p.nOut || 0) + 1; if (candidate) signal.send({ type: 'cand', from: me.id, sid, to: id, cand: candidate.toJSON() }).catch(() => {}); };
    pc.ontrack = (ev) => { const tile = ensureTile(p); const v = tile.querySelector('video'); if (v.srcObject !== ev.streams[0]) v.srcObject = ev.streams[0] || new MediaStream([ev.track]); if (rec) rec.addAudio(v.srcObject); };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'failed') {
        p.failed = true; diagnose(p).then(renderStatus).catch(() => {});
        // المباشر فشل: التمرير احتياطًا (إن وُجد خادمه)، وإلا محاولة مباشرة أخرى
        useRelay(p, true).then((ok) => { if (!ok) { try { pc.restartIce(); } catch { /* */ } } }).catch(() => {});
      }
      if (s === 'connected') { p.failed = false; checkRelayed(p); }
      if (s === 'closed') dropPeer(id);
      renderStatus();
      if (p.tile) p.tile.classList.toggle('weak', s !== 'connected');
    };
    ensureTile(p);
    renderStatus();
    setTimeout(applyQuality, 0);
    return p;
  }

  async function onDesc(p, desc) {
    const pc = p.pc;
    if (!desc || (desc.type !== 'offer' && desc.type !== 'answer')) return;
    const collision = desc.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable');
    p.ignoreOffer = !p.polite && collision;
    if (p.ignoreOffer) return;
    await pc.setRemoteDescription(desc);
    flushCands(p);
    if (desc.type === 'offer') {
      await pc.setLocalDescription();
      signal.send({ type: 'desc', from: me.id, sid, to: p.id, desc: pc.localDescription.toJSON() }).catch(() => {});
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
    if (isScreen) return n <= 1 ? { maxBitrate: 4500000, maxFramerate: 30 } : n <= 3 ? { maxBitrate: 2500000, maxFramerate: 20 } : { maxBitrate: 1000000, maxFramerate: 10 };
    if (n <= 1) return { maxBitrate: 4000000, maxFramerate: 30 };
    if (n <= 3) return { maxBitrate: 2000000, maxFramerate: 30 };
    if (n <= 5) return { maxBitrate: 1000000, maxFramerate: 24 };
    return { maxBitrate: 500000, maxFramerate: 20 };
  }
  function applyQuality() {
    const n = peers.size;
    const wasAudio = audioOnly;
    audioOnly = n + 1 > MAX_VIDEO;
    const vt = screen ? screen.getVideoTracks()[0] : (local && local.getVideoTracks()[0]) || null;
    let srcH = 0;
    try { srcH = (vt && vt.getSettings().height) || 0; } catch { /* */ }
    for (const p of peers.values()) {
      const sd = videoSender(p);
      if (sd) {
        const want = audioOnly ? null : vt;
        if (sd.track !== want) sd.replaceTrack(want).catch(() => {});
        try {
          const prm = sd.getParameters();
          if (prm.encodings && prm.encodings.length) {
            const e = prm.encodings[0];
            Object.assign(e, qualityFor(n, !!screen));
            // دقّة على قدر مربّعه عند هذا الطرف (والشاشة كاملة ما لم يُعرض صغيرًا جدًّا)
            const wantH = p.wantH || 0;
            let scale = 1;
            if (srcH && wantH) scale = screen ? Math.max(1, srcH / Math.max(wantH, 720)) : Math.max(1, srcH / wantH);
            e.scaleResolutionDownBy = Math.round(scale * 100) / 100;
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
      broadcast({ t: 'state', mic: me.mic, cam: !audioOnly && (me.cam || !!screen), scr: !!screen && !audioOnly });
      document.body.classList.toggle('audio-only', audioOnly);
    }
  }
  // ارتفاع مربّع كل طرف عندي بالبكسل الحقيقي (بدرجات): يُرسل إليه ليضبط دقّة ما يرسله لي
  const BUCKETS = [180, 270, 360, 540, 720, 1080, 1440, 2160];
  function reportWants() {
    for (const p of peers.values()) {
      if (!p.dcOpen || !p.tile) continue;
      const v = p.tile.querySelector('video');
      const px = Math.round(((v && v.clientHeight) || 0) * (window.devicePixelRatio || 1));
      if (!px) continue;
      const h = BUCKETS.find((b) => b >= px) || 2160;
      if (h !== p.sentWant) { p.sentWant = h; sendTo(p, { t: 'want', h }); }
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
    peers.delete(id);
    try { p.pc.close(); } catch { /* */ }
    if (p.tile) p.tile.remove();
    if (p.hi && !quiet) sysMsg(__('غادر {0} المكالمة.', nameOf(p)));
    layout(); renderStatus(); applyQuality(); paintRec(); if (isHost && !$('host-pop').hidden) paintRecList();
  }

  // ── المربّعات ───────────────────────────────────────────
  function tileEl(cls) {
    const d = document.createElement('div');
    d.className = 'tile ' + cls;
    d.innerHTML = '<video autoplay playsinline></video><div class="avatar"></div><div class="tag"><span class="nm"></span><span class="mi"></span></div>';
    return d;
  }
  const MUTED_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M4 4l16 16"/></svg>';
  // أرقام الضيوف بلا اسم: يعطيها صاحب المكالمة بالترتيب، ويرسلها إلى الجميع فيراها كلٌّ بالرقم نفسه
  const guestNums = new Map();
  if (isHost) { try { for (const [k, v] of Object.entries(JSON.parse(ss.get('asoumTalkGuests:' + room) || '{}'))) if (/^[0-9a-f]{16}$/.test(k) && Number(v) > 0) guestNums.set(k, Number(v)); } catch { /* */ } }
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
    ss.set('asoumTalkGuests:' + room, JSON.stringify(Object.fromEntries(guestNums)));
    broadcast({ t: 'guests', map: Object.fromEntries(guestNums) });
    repaintNames();
  }
  function assignGuest(id) {
    if (!isHost || guestNums.has(id)) return;
    guestNums.set(id, Math.max(0, ...guestNums.values()) + 1);
    ss.set('asoumTalkGuests:' + room, JSON.stringify(Object.fromEntries(guestNums)));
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
    if (!t) { t = tileEl('me'); $('grid').prepend(t); }
    const v = t.querySelector('video'); v.muted = true; v.srcObject = screen || local;
    t.querySelector('.nm').textContent = myName() + ' ' + __('(أنت)');
    t.querySelector('.avatar').textContent = initials(me.name || guestNo(me.id) || myName());
    t.classList.toggle('mirror', !screen);
    t.classList.toggle('screen', !!screen);
    layout(); applyLocal();
  }
  // نقرة مزدوجة على أيّ مربّع: ملء الشاشة، ونقرة مزدوجة أخرى تعيده
  $('grid').addEventListener('dblclick', (e) => {
    const t = e.target.closest('.tile'); if (!t) return;
    try { if (document.fullscreenElement) document.exitFullscreen(); else t.requestFullscreen(); } catch {}
  });
  function ensureTile(p) {
    if (p.tile) return p.tile;
    p.tile = tileEl('peer weak');
    p.tile.querySelector('.nm').textContent = __('يتّصل…');
    p.tile.querySelector('.avatar').textContent = '…';
    $('grid').appendChild(p.tile);
    layout();
    return p.tile;
  }
  function paintPeer(p) {
    if (!p.tile) return;
    p.tile.querySelector('.nm').textContent = nameOf(p);
    p.tile.querySelector('.avatar').textContent = initials(p.name || guestNo(p.id) || nameOf(p));
    p.tile.querySelector('.mi').innerHTML = p.state.mic ? '' : MUTED_SVG;
    p.tile.classList.toggle('cam-off', !p.state.cam);
    p.tile.classList.toggle('screen', !!p.state.scr);
    layout();
  }
  function layout() {
    const n = $('grid').children.length;
    $('grid').dataset.n = String(n);
    // من يشارك شاشته: تُعرض كاملة (بلا قصّ) وتأخذ المساحة الكبرى
    $('grid').classList.toggle('has-screen', !!$('grid').querySelector('.tile.screen'));
    $('waiting').hidden = waitDismissed || peers.size > 0;
    reportSoon();
    // ضيف ينتظر الإذن: البطاقة تقول ذلك بدل «أرسل رابط الدعوة»
    const asking = knockState === 'waiting';
    $('waiting').querySelector('.w-t').textContent = asking ? (policy.title ? __('طلبت الدخول إلى «{0}»', policy.title) : __('طلبت الدخول')) : __('بانتظار انضمام غيرك…');
    $('waiting').querySelector('.w-s').textContent = asking ? __('بانتظار أن يأذن لك صاحب المكالمة.') : __('أرسل رابط الدعوة لمن تريد محادثته.');
    $('copy2').hidden = asking || !isHost;
    if (!isHost && !asking) $('waiting').querySelector('.w-s').textContent = '';
    if (asking) $('waiting').hidden = false;
    if (knocks.size) $('waiting').hidden = true;   // صاحب المكالمة أمامه طلب دخول: البطاقة لا تزاحمه
  }

  function renderStatus() {
    if (!joined) return;
    const list = [...peers.values()];
    const live = list.filter((p) => p.pc.connectionState === 'connected').length;
    let s;
    if (relayState.open === 0) s = __('يتّصل بمرحِّلات التعارف…');
    else if (!list.length && knockState === 'waiting') s = __('بانتظار إذن صاحب المكالمة بالدخول…');
    else if (!list.length) s = __('بانتظار الآخرين (المرحِّلات: {0} من {1})', relayState.open, relayState.total);
    else if (list.some((p) => p.failed)) {
      // سبب الفشل على قدر ما يُعرف من المرشّحات: أيّ الشبكتين لم تكشف عنوانها العام، أو أن كلتيهما تمنعان المباشر
      const f = list.find((p) => p.failed);
      const d = f && f.diag;
      if (f && f.relayTried) s = __('تعذّر الاتصال حتى عبر التمرير المشفّر. افتحوا «اختبار الاتصال» في شاشة الدخول لمعرفة ما تحجبه الشبكة.');
      else if (d && !d.localPublic) s = __('تعذّر الاتصال المباشر: شبكتك لم تكشف عنوانها العام (تحجب STUN). جرّب شبكة أخرى، أو أطفئ الـVPN إن كان مفعّلًا.');
      else if (d && !d.remotePublic) s = __('تعذّر الاتصال المباشر: شبكة {0} لم تكشف عنوانها العام. ليجرّب شبكة أخرى.', nameOf(f));
      else if (d) s = __('تعذّر الاتصال المباشر: الشبكتان تمنعان الوصل المباشر بينهما (شائع في بيانات الجوال). جرّبا شبكة Wi‑Fi في أحد الطرفين.');
      else s = __('تعذّر الاتصال المباشر بطرف: قد تمنعه شبكته. جرّب شبكة أخرى.');
    }
    else if (live < list.length) s = __('يتّصل مباشرة…');
    else s = live === 1 ? __('متّصل بطرف واحد') : __('متّصل بـ {0} أطراف', live);
    if (live && list.some((p) => p.relayed)) s += ' · ' + (list.some((p) => p.relayed && p.relayTls) ? __('بعضه عبر التمرير المشفّر على المنفذ 443') : __('بعضه عبر خادم تمرير (مشفّر)'));
    $('status').textContent = s;
  }

  // ── قناة البيانات: الاسم والحالة والمحادثة والملفات ─────
  function sendTo(p, obj) { if (p.dcOpen) { try { p.dc.send(JSON.stringify(obj)); } catch { /* */ } } }
  function broadcast(obj) { for (const p of peers.values()) sendTo(p, obj); }

  function onData(p, data) {
    if (data instanceof ArrayBuffer) {
      const f = p.files.get(p.curFile);
      if (!f) return;
      f.parts.push(data); f.got += data.byteLength;
      if (f.got > f.size + CHUNK) { p.files.delete(p.curFile); return; }
      if (f.bar) f.bar.style.width = Math.min(100, Math.round(f.got * 100 / Math.max(1, f.size))) + '%';
      return;
    }
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hi') {
      const first = !p.hi;
      p.hi = true;
      p.name = String(m.name || '').trim().slice(0, 40);
      // بلا اسم: صاحب المكالمة يعطيه رقمًا (ضيف ١، ضيف ٢…) يراه الجميع؛ وباسمه: لا رقم له
      if (!p.name && isHost && !guestNums.has(p.id)) assignGuest(p.id);
      else if (p.name) unnumber(p.id);
      paintPeer(p);
      if (first) sysMsg(__('انضمّ {0}.', nameOf(p)));
      if (isHost && !$('host-pop').hidden) paintRecList();
    } else if (m.t === 'who') {
      sendTo(p, { t: 'hi', name: me.name });
    } else if (m.t === 'state') {
      // حالة وصلت قبل الاسم: يُطلب الاسم (رسالة «hi» ضاعت أو تأخّرت)
      if (!p.hi && !p.askedWho) { p.askedWho = true; sendTo(p, { t: 'who' }); }
      p.state = { mic: m.mic !== false, cam: m.cam !== false, scr: m.scr === true };
      paintPeer(p);
    } else if (m.t === 'policy' && m.host === true) {
      if (isHost || (hostId && hostId !== p.id)) return;
      hostId = p.id;
      policy = { wait: m.wait !== false, chat: m.chat !== false, files: m.files !== false, title: cleanTitle(m.title), recAll: m.recAll === true, recAllowed: (Array.isArray(m.recAllowed) ? m.recAllowed : []).filter((x) => /^[0-9a-f]{16}$/.test(x)) };
      takeGuests(m.guests);
      paintTitle();
      admitted = new Set((Array.isArray(m.admitted) ? m.admitted : []).filter((x) => /^[0-9a-f]{16}$/.test(x)));
      applyPolicyUi();
      meetAdmitted();
    } else if (m.t === 'admit' && p.id === hostId && /^[0-9a-f]{16}$/.test(m.id || '')) {
      // صاحب المكالمة أذن لطرف جديد: نتّصل به
      admitted.add(m.id);
      if (m.id !== me.id && !peers.has(m.id) && signal) signal.send({ type: 'hello', from: me.id, sid, name: me.name, to: m.id }).catch(() => {});
    } else if (m.t === 'guests' && p.id === hostId) {
      takeGuests(m.map);
    } else if (m.t === 'want') {
      const h = Number(m.h) || 0;
      if (h >= 90 && h <= 4320 && h !== p.wantH) { p.wantH = h; applyQuality(); }
    } else if (m.t === 'chat') {
      if (!fromAllowed(p, 'chat')) return;
      addMsg(nameOf(p), String(m.text || '').slice(0, 2000), false, msgKey(p.id, m.id));
    } else if (m.t === 'chat-del') {
      // حذف رسالة من عند الجميع: صاحبها يحذفها، أو صاحب المكالمة
      const owner = String(m.owner || p.id);
      if (owner !== p.id && p.id !== hostId) return;
      delMsg(msgKey(owner, m.id));
    } else if (m.t === 'rec') {
      const was = !!p.rec; p.rec = m.on === true;
      if (was !== p.rec) sysMsg(p.rec ? __('بدأ {0} تسجيل المكالمة.', nameOf(p)) : __('أوقف {0} تسجيل المكالمة.', nameOf(p)));
      paintRec();
    } else if (m.t === 'file') {
      if (!fromAllowed(p, 'files')) return;
      const size = Number(m.size) || 0;
      if (size < 0 || size > MAX_FILE) return;
      const f = { name: String(m.name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120), size, type: String(m.mime || 'application/octet-stream').slice(0, 100), parts: [], got: 0 };
      f.bar = fileMsg(nameOf(p), f, false, msgKey(p.id, m.id));
      p.files.set(m.id, f); p.curFile = m.id;
    } else if (m.t === 'file-end') {
      const f = p.files.get(m.id);
      p.files.delete(m.id);
      if (!f) return;
      const blob = new Blob(f.parts, { type: 'application/octet-stream' });
      const holder = f.bar.closest('.msg');
      if (!holder || holder.classList.contains('deleted')) return;
      const a = holder.querySelector('a.dl');
      a.href = URL.createObjectURL(blob); a.download = f.name; a.hidden = false;
      f.bar.parentElement.hidden = true;
    }
  }

  // ── المحادثة ─────────────────────────────────────────────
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
    if ($('side').hidden && !mine) $('unread').hidden = false;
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
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'del'; x.title = mine ? __('حذف من عند الجميع') : __('حذف هذه الرسالة من عند الجميع'); x.textContent = '×';
    x.onclick = () => {
      const [owner, id] = key.split(':');
      broadcast({ t: 'chat-del', owner, id });
      delMsg(key);
    };
    d.appendChild(x);
  }
  function delMsg(key) {
    if (!key) return;
    const d = $('msgs').querySelector(`.msg[data-key="${CSS.escape(key)}"]`);
    if (!d || d.classList.contains('deleted')) return;
    d.classList.add('deleted');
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
  $('c-chat').onclick = () => { $('side').hidden = !$('side').hidden; $('unread').hidden = true; if (!$('side').hidden) $('msg').focus(); };
  $('side-x').onclick = () => { $('side').hidden = true; };
  $('composer').onsubmit = (e) => {
    e.preventDefault();
    const text = $('msg').value.trim();
    if (!text) return;
    if (!peers.size) { toast(__('لا أحد في المكالمة بعد.')); return; }
    if (!isHost && !policy.chat) { toast(__('أغلق صاحب المكالمة المحادثة')); return; }
    const id = Math.random().toString(36).slice(2, 10);
    broadcast({ t: 'chat', id, text });
    addMsg(myName(), text, true, msgKey(me.id, id));
    $('msg').value = '';
  };
  $('attach').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const files = [...$('file').files];
    $('file').value = '';
    for (const f of files) await sendFile(f);
  };
  async function sendFile(file) {
    if (!peers.size) { toast(__('لا أحد في المكالمة بعد.')); return; }
    if (file.size > MAX_FILE) { toast(__('الملف أكبر من 2 غ.ب.')); return; }
    if (!isHost && !policy.files) { toast(__('أوقف صاحب المكالمة إرسال الملفات')); return; }
    const id = Math.random().toString(36).slice(2, 10);
    const bar = fileMsg(myName(), { name: file.name, size: file.size }, true, msgKey(me.id, id));
    const targets = [...peers.values()].filter((p) => p.dcOpen);
    for (const p of targets) sendTo(p, { t: 'file', id, name: file.name, size: file.size, mime: file.type });
    let off = 0;
    while (off < file.size) {
      const buf = await file.slice(off, off + CHUNK).arrayBuffer();
      for (const p of targets) {
        if (!p.dcOpen) continue;
        if (p.dc.bufferedAmount > 4 * 1024 * 1024) await new Promise((r) => { p.dc.onbufferedamountlow = () => { p.dc.onbufferedamountlow = null; r(); }; });
        try { p.dc.send(buf); } catch { /* */ }
      }
      off += buf.byteLength;
      bar.style.width = Math.round(off * 100 / Math.max(1, file.size)) + '%';
    }
    for (const p of targets) sendTo(p, { t: 'file-end', id });
    const a = bar.closest('.msg').querySelector('a.dl'); a.hidden = false; bar.parentElement.hidden = true;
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
  async function toggleScreen(swap = false) {
    if (screen && !swap) { stopScreen(); return; }
    // شاشة كاملة أو نافذة بعينها من منتقي عصوم؛ «تبديل» يختار مصدرًا آخر دون قطع المشاركة
    let next;
    try { next = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 } }, audio: false }); }
    catch { return; }
    const old = screen;
    screen = next;
    if (old) { for (const t of old.getTracks()) { t.onended = null; t.stop(); } }
    // في عصوم: تبويب كان مشارَكًا قبل التبديل يعود إلى نومه في الخلفية
    if (old) { try { if (T && T.shareEnded) T.shareEnded(true); } catch { /* */ } }
    const st = screen.getVideoTracks()[0];
    try { st.contentHint = 'detail'; } catch { /* */ }
    st.onended = () => stopScreen();
    for (const p of peers.values()) { const s = videoSender(p); if (s && !audioOnly) s.replaceTrack(st).catch(() => {}); }
    applyQuality();
    $('c-screen').classList.add('on'); $('c-screen').title = __('إيقاف مشاركة الشاشة');
    $('c-swap').hidden = false;
    addMyTile();
  }
  function stopScreen() {
    if (!screen) return;
    for (const t of screen.getTracks()) t.stop();
    screen = null;
    try { if (T && T.shareEnded) T.shareEnded(false); } catch { /* */ }
    const cam = local && local.getVideoTracks()[0];
    for (const p of peers.values()) { const s = videoSender(p); if (s) s.replaceTrack(audioOnly ? null : cam || null).catch(() => {}); }
    applyQuality();
    $('c-screen').classList.remove('on'); $('c-screen').title = __('مشاركة الشاشة');
    $('c-swap').hidden = true;
    addMyTile();
  }
  $('c-screen').onclick = () => { toggleScreen().catch(() => {}); };
  $('c-swap').onclick = () => { toggleScreen(true).catch(() => {}); };

  // ── المغادرة ─────────────────────────────────────────────
  function leave(reason = '') {
    if (!joined) return;
    joined = false;
    const recorded = !!rec || recSaved;
    stopRec();
    ss.del('asoumTalkIn');
    for (const k of knocks.values()) k.remove();
    knocks.clear();
    $('host-pop').hidden = true;
    clearInterval(helloTimer);
    try { signal && signal.send({ type: 'bye', from: me.id }); } catch { /* */ }
    setTimeout(() => { try { signal && signal.close(); } catch { /* */ } signal = null; }, 300);
    for (const id of [...peers.keys()]) dropPeer(id);
    stopScreen();
    if (local) for (const t of local.getTracks()) t.stop();
    local = null;
    $('grid').innerHTML = ''; $('msgs').innerHTML = '';
    $('call').hidden = true; $('ended').hidden = false;
    $('call-title').hidden = true;
    $('end-t').textContent = reason === 'denied' ? __('لم يأذن لك صاحب المكالمة بالدخول.') : __('غادرت المكالمة');
    $('end-s').textContent = reason === 'denied' ? '' : recorded ? __('حُفظ تسجيلها على جهازك وحده، ولم يُحفظ غيره.') : __('لم يُحفظ شيء منها.');
    $('rec-banner').hidden = true;
  }
  $('c-leave').onclick = () => leave();

  // ── تسجيل المكالمة ─────────────────────────────────────
  /*
   * على جهاز المسجِّل وحده: الصورة كما تظهر في المكالمة (لوحة 1280×720) والصوت كلّه (مايكك وأصوات الآخرين)،
   * في ملف WebM يُحفظ عند الإيقاف. لا يمرّ بخادم. ويُعلَم الجميع: تظهر لهم علامة «يُسجِّل» ما دام التسجيل.
   */
  let rec = null;
  let recSaved = false;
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
  function recDraw() {
    if (!rec) return;
    const { g, W, H } = rec;
    g.fillStyle = '#0e1014'; g.fillRect(0, 0, W, H);
    const tiles = [...$('grid').children].filter((t) => t.classList.contains('tile'));
    for (const [t, x, y, w, h] of recLayout(tiles, W, H)) {
      g.save();
      g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, 12); else g.rect(x, y, w, h); g.clip();
      g.fillStyle = '#15181f'; g.fillRect(x, y, w, h);
      const v = t.querySelector('video');
      const off = t.classList.contains('cam-off') || document.body.classList.contains('audio-only') || !v || v.readyState < 2 || !v.videoWidth;
      if (!off) {
        const vw = v.videoWidth, vh = v.videoHeight;
        const contain = t.classList.contains('screen');
        const k = contain ? Math.min(w / vw, h / vh) : Math.max(w / vw, h / vh);
        const dw = vw * k, dh = vh * k;
        if (contain) { g.fillStyle = '#000'; g.fillRect(x, y, w, h); }
        try { g.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); } catch { /* */ }
      } else {
        const r = Math.min(w, h) * 0.18;
        g.fillStyle = '#15803d'; g.beginPath(); g.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff'; g.font = `700 ${Math.round(r)}px "Segoe UI", Tahoma, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText((t.querySelector('.avatar') || {}).textContent || '?', x + w / 2, y + h / 2);
      }
      const nm = (t.querySelector('.nm') || {}).textContent || '';
      if (nm) {
        g.font = '600 15px "Segoe UI", Tahoma, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center';
        const tw = g.measureText(nm).width + 16;
        const lx = document.documentElement.dir === 'rtl' ? x + w - tw - 8 : x + 8;
        g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(lx, y + h - 34, tw, 26);
        g.fillStyle = '#fff'; g.fillText(nm, lx + tw / 2, y + h - 21);
      }
      g.restore();
    }
    const sec = Math.floor((Date.now() - rec.t0) / 1000);
    $('rec-banner').textContent = '● ' + __('تسجّل المكالمة') + ' · ' + String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0') + recOthers();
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
    const names = [...peers.values()].filter((p) => p.rec).map((p) => nameOf(p));
    $('rec-banner').hidden = !names.length;
    if (names.length) $('rec-banner').textContent = '● ' + (names.length === 1 ? __('{0} يسجّل المكالمة', names[0]) : __('يسجّل المكالمة: {0}', names.join('، ')));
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
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    let mr;
    try { mr = new MediaRecorder(new MediaStream(tracks), mime ? { mimeType: mime, videoBitsPerSecond: 2500000 } : {}); }
    catch { toast(__('تعذّر بدء التسجيل.')); try { ac && ac.close(); } catch { /* */ } return; }
    const chunks = [];
    rec = { mr, chunks, g, W, H, ac, addAudio, t0: Date.now(), timer: 0 };
    addAudio(local);
    for (const p of peers.values()) { const v = p.tile && p.tile.querySelector('video'); if (v) addAudio(v.srcObject); }
    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    mr.onstop = () => saveRec(chunks, mime);
    mr.start(1000);
    rec.timer = setInterval(recDraw, 50);
    recDraw();
    broadcast({ t: 'rec', on: true });
    paintRec();
    $('c-rec').classList.add('on', 'rec'); $('c-rec').title = __('إيقاف التسجيل وحفظه');
    $('rec-banner').hidden = false;
    toast(__('بدأ التسجيل. يرى الآخرون أنك تسجّل.'), 3500);
  }
  function stopRec() {
    if (!rec) return;
    const r = rec; rec = null;
    clearInterval(r.timer);
    try { r.mr.stop(); } catch { /* */ }
    setTimeout(() => { try { r.ac && r.ac.close(); } catch { /* */ } }, 1500);
    broadcast({ t: 'rec', on: false });
    $('c-rec').classList.remove('on', 'rec');
    applyPolicyUi();
    paintRec();
  }
  function saveRec(chunks, mime) {
    if (!chunks.length) return;
    const blob = new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] });
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const tt = (policy.title || '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const name = `Asoum-Talk-${tt ? tt + '-' : ''}${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.webm`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    recSaved = true;
    window.__asoumTalkLastRec = { name, size: blob.size, type: blob.type };
    toast(__('حُفظ التسجيل: {0}', name), 4000);
  }
  $('c-rec').onclick = () => { if (rec) stopRec(); else startRec(); };
  window.addEventListener('pagehide', () => { try { signal && signal.send({ type: 'bye', from: me.id }); } catch { /* */ } });
  $('rejoin').onclick = async () => { $('ended').hidden = true; $('lobby').hidden = false; await openDevices(); };
  // مكالمة جديدة: في عصوم وحده (غرفة يوقّعها عصوم)؛ والصفحة المنشورة لا تنشئ مكالمة
  if (T && T.newCall) $('newcall').onclick = () => { T.newCall().catch(() => {}); };
  else $('newcall').hidden = true;

  // ── البدء ────────────────────────────────────────────────
  (async () => {
    if (T && T.info) {
      try {
        env = Object.assign(env, await T.info());
      } catch { /* */ }
    }
    if (env.tunnel) {
      directOk = false;
      $('tunnel-warn').hidden = false; $('join').disabled = true;
      $('tunnel-ok').onclick = async () => {
        try { if (T && T.allowDirect) await T.allowDirect(); } catch { /* */ }
        directOk = true; $('tunnel-warn').hidden = true; $('join').disabled = false;
      };
    }
    await openDevices();
    if (FORCE_RELAY) { try { await getTurn(); } catch { /* */ } }
    // للاختبار: دخول مباشر (عصوم يضبطه في وضع الاختبار فقط)
    let back = false; try { back = sessionStorage.getItem('asoumTalkIn') === room; } catch { /* */ }
    if (env.autoJoin || (back && directOk)) { if (env.autoJoin && env.name) $('name').value = env.name; join().catch(() => {}); }
  })();

  // متصفّحات الجوال بلا getDisplayMedia: يُخفى زرّ مشاركة الشاشة
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') document.body.classList.add('no-display');

  window.__asoumTalk = { peers, me, get joined() { return joined; }, sendFile, leave, room, invite, isHost, get policy() { return policy; }, get hostId() { return hostId; }, get guests() { return Object.fromEntries(guestNums); }, withTls, takePeerIce, get turnIce() { return turnIce; }, relayNow: (id) => (peers.has(id) ? useRelay(peers.get(id), true) : Promise.resolve(false)), knocks, admit, deny, get knockState() { return knockState; }, startRec, stopRec, get recording() { return !!rec; } };
})();
