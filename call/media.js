'use strict';
/**
 * المايك والكاميرا والسماعة في اتصال عصوم (2.0.41): اختيار الأجهزة، وإغلاق الكاميرا فعلًا حين تُوقَف، وأسباب تعذّرها،
 * وتمويه الخلفية أو استبدالها، وإلغاء الضوضاء.
 *
 * raw: ما يأتي من الجهاز. out (وهو ما في local): ما يُعرض ويُرسل بعد المعالجة. الكاميرا لا تُفتح إلا ما دامت صورتها
 * تُرسل أو تُعاين (C.wantCam): إيقافها، أو مشاركة الشاشة، أو المكالمة الصوتية يُغلقها فينطفئ ضوؤها.
 */
(function () {
  window.AsoumTalkMedia = function (C) {
    const { me, toast, __, P, savePrefs, emit } = C;
    const md = navigator.mediaDevices;
    const local = new MediaStream();
    const raw = { audio: null, video: null };
    const err = { audio: '', video: '' };
    const live = (t) => !!t && t.readyState === 'live';
    const stop = (t) => { if (t) { t.onended = null; try { t.stop(); } catch { /* */ } } };

    // ── الأجهزة ──
    let devs = [];
    async function refresh() {
      try { devs = (await md.enumerateDevices()).filter((d) => d.deviceId || d.label); } catch { devs = []; }
      emit('devices');
      return devs;
    }
    const KIND = { mic: 'audioinput', cam: 'videoinput', spk: 'audiooutput' };
    /** أجهزة نوع: بلا مكرّرات «الافتراضي» و«الاتصالات» في ويندوز. */
    const list = (k) => (k === 'cam' && twoWay() ? [FRONT, BACK].map((l) => ({ id: l, label: l })) : devs.filter((d) => d.kind === KIND[k] && d.deviceId !== 'communications' && d.deviceId !== 'default').map((d, i) => ({ id: d.deviceId, label: d.label || (k === 'mic' ? __('مايك {0}', i + 1) : k === 'cam' ? __('كاميرا {0}', i + 1) : __('سماعة {0}', i + 1)) })));
    // الأجهزة تُحفظ بأسمائها: معرّفاتها تتغيّر مع كل تشغيل لعصوم (جلسة المكالمة في الذاكرة)
    const FRONT = __('الكاميرا الأمامية'), BACK = __('الكاميرا الخلفية');
    /*
     * الجوال: كاميرتان لا قائمة عدسات (آيفون يعرض لكل عدسة خلفية ومجموعة عدسات اسمًا)، تُفتحان بالجهة، وما بين العدسات
     * بالتقريب (2.0.43، طلب المستخدم). والبداية بالأمامية في كل مكالمة.
     */
    const twoWay = () => C.phone && devs.filter((d) => d.kind === 'videoinput').length > 1;
    if (C.phone) P.cam = '';
    const idOf = (k) => { if (k === 'cam' && C.phone) return ''; const d = P[k] && devs.find((x) => x.kind === KIND[k] && x.label === P[k]); return d ? d.deviceId : ''; };
    /** «الافتراضي» في قائمة النظام اسم آخر لجهاز فيها: الجهاز نفسه. */
    const isAlias = (d) => d.deviceId === 'default' || d.deviceId === 'communications';
    const real = (d) => { if (!d || !isAlias(d)) return d; const l = devs.filter((x) => x.kind === d.kind && !isAlias(x)); return l.find((x) => x.label && d.label.includes(x.label)) || l.find((x) => x.groupId && x.groupId === d.groupId) || d; };
    /** الجهاز الذي يعدّه النظام افتراضيًّا (للمايك والسماعة في ويندوز)، أو ''. */
    const sysDef = (k) => { const d = devs.find((x) => x.kind === KIND[k] && x.deviceId === 'default'); return d ? { label: (real(d) || d).label.replace(/^[^-]{2,24} - /, '') } : null; };
    /** اسم الجهاز المستعمل الآن. */
    function current(k) {
      if (k === 'cam' && twoWay()) return raw.video ? (rear() ? BACK : FRONT) : P.cam || FRONT;
      const t = k === 'mic' ? raw.audio : k === 'cam' ? raw.video : null, of = devs.filter((x) => x.kind === KIND[k]);
      let id = ''; try { id = (t && t.getSettings().deviceId) || ''; } catch { /* */ }
      const d = real(k === 'spk' ? of.find((x) => P.spk && x.label === P.spk) || of.find((x) => x.deviceId === 'default') : of.find((x) => id && x.deviceId === id));
      return (d && d.label) || (t && t.label) || P[k] || (list(k)[0] || {}).label || '';
    }

    // ── التقريب (2.0.43): ما تتيحه الكاميرا نفسها، بلا قصّ ولا معالجة ──
    let zoomAt = 0, zoom0 = 0, zoomBusy = false;      // zoom0: ما فُتحت عليه، وهو «1×»
    /** {min, max, now} بالنسبة إلى ما فُتحت عليه، أو null إن لم تتح الكاميرا التقريب. */
    function zoom() {
      const t = raw.video; if (!live(t) || !t.getCapabilities) return null;
      let c = null, s = {}; try { c = t.getCapabilities().zoom; s = t.getSettings(); } catch { return null; }
      if (!c || !(c.max > c.min) || !(c.max > 0)) return null;
      if (!zoom0) zoom0 = s.zoom > 0 ? s.zoom : Math.max(c.min, Math.min(c.max, 1));
      return { min: c.min / zoom0, max: Math.min(c.max / zoom0, 10), now: (zoomAt || s.zoom || zoom0) / zoom0 };
    }
    async function setZoom(v) {
      const z = zoom(); if (!z) return;
      zoomAt = Math.max(z.min, Math.min(z.max, v)) * zoom0; emit('zoom');
      if (zoomBusy) return; zoomBusy = true;            // السحب أسرع من الكاميرا: يُرسل آخر ما وصل إليه
      try { for (let last = 0; last !== zoomAt && live(raw.video);) { last = zoomAt; await raw.video.applyConstraints(videoWant()); } } catch { /* */ }
      zoomBusy = false; emit('zoom');
    }

    function why(e) {
      const n = String((e && e.name) || ''), m = String((e && e.message) || '');
      if (/NotFound|DevicesNotFound/.test(n)) return 'none';
      if (/NotAllowed|Permission|Security/.test(n)) return /system/i.test(m) ? 'system' : 'denied';
      if (/NotReadable|TrackStart|Abort/.test(n)) return 'busy';
      return 'other';
    }
    const audioWant = () => { const id = idOf('mic'); const clean = P.raw !== true; return { ...(id ? { deviceId: { exact: id } } : {}), echoCancellation: clean, noiseSuppression: clean && P.noise !== true, autoGainControl: clean }; };
    const videoWant = () => {
      const id = idOf('cam');
      const h = P.saver ? 360 : C.phone || (P.fx && P.fx !== 'none') ? 720 : 1080;
      return { ...(id ? { deviceId: { exact: id } } : {}), ...(C.phone ? { facingMode: P.cam === BACK ? 'environment' : 'user' } : {}), width: { ideal: Math.round(h * 16 / 9) }, height: { ideal: h }, frameRate: { ideal: P.saver ? 20 : C.phone ? 24 : 30 }, ...(zoomAt ? { advanced: [{ zoom: zoomAt }] } : {}) };
    };
    async function open(kinds) {
      if (kinds.includes('video')) { zoomAt = 0; zoom0 = 0; }
      const want = {}; if (kinds.includes('audio')) want.audio = audioWant(); if (kinds.includes('video')) want.video = videoWant();
      try { return await md.getUserMedia(want); } catch (e) {
        // جهاز محفوظ لم يعد موجودًا: الافتراضي
        if (/Overconstrained|NotFound/.test(String(e && e.name)) && Object.values(want).some((w) => w.deviceId)) {
          for (const w of Object.values(want)) delete w.deviceId;
          return md.getUserMedia(want);
        }
        throw e;
      }
    }

    /** أوّل فتح: المايك والكاميرا معًا (سؤال إذن واحد في المتصفّحات)، وإلا كلٌّ وحده فيُعرف سبب تعذّره. */
    let gen = 0;                       // المغادرة والجهاز فتحُه معلّق: ما يأتي بعدها يُغلق فورًا
    async function start() {
      const g = gen;
      if (!md || !md.getUserMedia) { err.audio = err.video = 'none'; me.mic = me.cam = false; emit('media'); return; }
      const cam = C.wantCam();
      let s = null;
      try { s = await open(cam ? ['audio', 'video'] : ['audio']); } catch (e) {
        if (!cam) err.audio = why(e);
        else {
          try { s = await open(['audio']); } catch (x) { err.audio = why(x); }
          try { const v = await open(['video']); if (s) s.addTrack(v.getVideoTracks()[0]); else s = v; } catch (x) { err.video = why(x); }
        }
      }
      if (g !== gen) { if (s) for (const t of s.getTracks()) stop(t); return; }
      if (s && me.comp) { for (const t of s.getTracks()) stop(t); s = null; }
      if (s) { take('audio', s.getAudioTracks()[0]); if (s.getVideoTracks()[0]) take('video', s.getVideoTracks()[0]); }
      await refresh();
      if (!raw.audio) me.mic = false;
      if (cam && !raw.video) me.cam = false;
      if (raw.video && !C.wantCam()) release();
      await Promise.all([applyNoise(), applyFx()]);
      emit('media');
      if (err.audio === 'none' && err.video === 'none') toast(__('لا مايك ولا كاميرا في هذا الجهاز: ستسمع وترى الآخرين فقط.'), 4000);
      else if (err.audio && err.video) toast(__('لم يُسمح بالمايك ولا الكاميرا: ستسمع وترى الآخرين فقط.'), 4000);
      else if (cam && err.video === 'none') toast(__('لا كاميرا متاحة: ستدخل بالصوت وحده.'));
    }

    function take(kind, t) {
      if (!t) return;
      if (raw[kind] && raw[kind] !== t) stop(raw[kind]);
      raw[kind] = t; err[kind] = '';
      if (kind === 'video') { try { t.contentHint = 'motion'; } catch { /* */ } zoomAt = 0; zoom0 = 0; }
      t.enabled = kind === 'audio' ? me.mic : true;
      t.onended = () => lost(kind, t);
    }
    /** جهاز فُصل أثناء المكالمة: ينتقل إلى غيره إن وُجد، ويُقال ذلك. */
    async function lost(kind, t) {
      if (raw[kind] !== t) return;
      raw[kind] = null;
      await refresh();
      try {
        const s = await open([kind]);
        const n = s.getTracks()[0];
        if (kind === 'video' && !C.wantCam()) { stop(n); } else { take(kind, n); toast(kind === 'audio' ? __('انفصل المايك، فانتقل عصوم إلى «{0}».', n.label) : __('انفصلت الكاميرا، فانتقل عصوم إلى «{0}».', n.label), 4500); }
      } catch (e) {
        err[kind] = why(e);
        if (kind === 'audio') { me.mic = false; toast(__('انفصل المايك.'), 4000); } else { me.cam = false; toast(__('انفصلت الكاميرا.'), 4000); }
      }
      await (kind === 'audio' ? applyNoise() : applyFx());
      emit('media');
    }

    function setOut(kind, t) {
      for (const x of kind === 'audio' ? local.getAudioTracks() : local.getVideoTracks()) if (x !== t) local.removeTrack(x);
      if (t && !local.getTracks().includes(t)) local.addTrack(t);
    }
    const out = (kind) => (kind === 'audio' ? local.getAudioTracks() : local.getVideoTracks())[0] || null;

    // ── الكاميرا: مفتوحة ما دامت مطلوبة وحدها ──
    let camOp = Promise.resolve();
    function release() { stop(raw.video); raw.video = null; if (fx) fx.idle(); setOut('video', null); }
    function syncCam() {
      camOp = camOp.then(async () => {
        const want = C.wantCam();
        if (want && !live(raw.video)) {
          let t = null;
          try { t = (await open(['video'])).getVideoTracks()[0]; } catch (e) { err.video = why(e); me.cam = false; emit('cam-error'); }
          if (t && !C.wantCam()) { stop(t); t = null; }
          if (t) { take('video', t); await applyFx(); if (!devs.some((d) => d.kind === 'videoinput' && d.label)) refresh(); }
        } else if (!want && raw.video) release();
      }).catch(() => {}).then(() => { emit('media'); });
      return camOp;
    }
    async function syncMic() {
      // جهاز مرافق: المايك يُغلق نفسه، لا يُكتم وحسب
      if (me.comp) {
        stop(raw.audio); raw.audio = null; setOut('audio', null);
        if (ns) { try { ns.ac.close(); } catch { /* */ } ns = null; }
        emit('media'); return;
      }
      if (me.mic && !live(raw.audio)) {
        const g = gen;
        try {
          const t = (await open(['audio'])).getAudioTracks()[0];
          if (g !== gen || me.comp) stop(t); else { take('audio', t); await applyNoise(); }
        } catch (e) { err.audio = why(e); me.mic = false; emit('mic-error'); }
      }
      for (const t of [raw.audio, out('audio')]) if (t) t.enabled = me.mic;
      emit('media');
    }

    /** اختيار جهاز من القائمة. */
    async function pick(k, label) {
      P[k] = label; if (!(k === 'cam' && C.phone)) savePrefs({ [k]: label });
      if (k === 'spk') { emit('sink'); return; }
      const kind = k === 'mic' ? 'audio' : 'video';
      if (kind === 'video' && !C.wantCam()) { emit('media'); return; }
      const old = raw[kind];
      if (old) { stop(old); raw[kind] = null; }     // بعض الأجهزة لا تُفتح كاميراها الثانية والأولى مفتوحة
      try { take(kind, (await open([kind])).getTracks()[0]); } catch (e) { err[kind] = why(e); if (kind === 'audio') me.mic = false; else me.cam = false; emit(kind === 'audio' ? 'mic-error' : 'cam-error'); }
      await (kind === 'audio' ? applyNoise() : applyFx());
      emit('media');
    }
    /** إعادة فتح المايك بإعداد جديد (المعالجة تُحدَّد عند الفتح). */
    async function reopenMic() { if (!raw.audio) return; stop(raw.audio); raw.audio = null; try { take('audio', (await open(['audio'])).getAudioTracks()[0]); } catch (e) { err.audio = why(e); me.mic = false; } await applyNoise(); emit('media'); }
    /** إعادة فتح الكاميرا بإعداد جديد، بعد ما هو جارٍ من فتحها (إعدادان متتاليان: الأخير هو النافذ). */
    async function reopenCam() {
      camOp = camOp.then(() => { if (raw.video) { stop(raw.video); raw.video = null; } }).catch(() => {});
      await syncCam();
    }

    /** السماعة المختارة على عنصر صوت أو صورة. */
    const canSink = 'setSinkId' in HTMLMediaElement.prototype;
    function sink(el) { if (!canSink || !el) return; const id = idOf('spk'); if ((el.sinkId || '') !== id) { try { el.setSinkId(id).catch(() => {}); } catch { /* */ } } }

    // ── إلغاء الضوضاء (denoise-worklet.js) ──
    /*
     * مفعّل ابتداءً (2.0.43، طلب المستخدم). ومن لم يختره بنفسه لا يُزعج إن تعذّر: يبقى له تنظيف المتصفّح نفسه.
     * سياق الصوت قد يقف (سفاري قبل أول لمسة، ومكالمة هاتف واردة)، والمسار الخارج منه صمت: يُرسل المايك نفسه إلى أن يعمل.
     */
    const asked = P.noise === true;
    if (P.noise === undefined) P.noise = P.raw !== true;
    let ns = null;
    let wasm = null;
    const pickOut = () => { if (!ns || !raw.audio) return; const run = ns.ac.state === 'running', t = run ? ns.track : raw.audio; ns.track.enabled = raw.audio.enabled = me.mic; if (out('audio') !== t) { setOut('audio', t); emit('media'); } if (!run && ns.ac.state !== 'closed') ns.ac.resume().catch(() => {}); };
    document.addEventListener('pointerdown', () => { if (ns && ns.ac.state !== 'running') ns.ac.resume().catch(() => {}); }, true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pickOut(); });
    async function applyNoise() {
      if (!raw.audio) { setOut('audio', null); return; }
      if (P.noise !== true || P.raw === true) {
        if (ns) { try { ns.ac.close(); } catch { /* */ } ns = null; }
        raw.audio.enabled = me.mic; setOut('audio', raw.audio); return;
      }
      try {
        if (!ns) {
          wasm = wasm || await (await fetch('rnnoise.wasm?v=2.0.42-my3lzje4')).arrayBuffer();
          const ac = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
          await ac.audioWorklet.addModule('denoise-worklet.js?v=2.0.42-my3lzje4');
          const node = new AudioWorkletNode(ac, 'asoum-denoise', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { wasm } });
          const dest = ac.createMediaStreamDestination(); node.connect(dest);
          ns = { ac, node, track: dest.stream.getAudioTracks()[0], src: null };
          ac.onstatechange = pickOut;
          if (ac.state === 'suspended') { ac.resume().catch(() => {}); await new Promise((r) => setTimeout(r, 60)); }
        }
        if (ns.src) ns.src.disconnect();
        ns.src = ns.ac.createMediaStreamSource(new MediaStream([raw.audio])); ns.src.connect(ns.node);
        raw.audio.enabled = me.mic; ns.track.enabled = me.mic; setOut('audio', ns.ac.state === 'running' ? ns.track : raw.audio);
      } catch (e) {
        ns = null; P.noise = false; setOut('audio', raw.audio);
        if (asked || chose) toast(__('تعذّر إلغاء الضوضاء على هذا الجهاز، فبقي الصوت كما هو.'), 4000);
        else { try { await raw.audio.applyConstraints({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }); } catch { /* */ } }
      }
    }
    let chose = false;
    async function setNoise(v) { chose = true; P.noise = !!v; if (v) P.raw = false; savePrefs({ noise: P.noise, raw: P.raw === true }); await reopenMic(); }
    async function setRaw(v) { P.raw = !!v; if (v) P.noise = false; savePrefs({ raw: P.raw, noise: P.noise === true }); await reopenMic(); }

    // ── الخلفية (fx-worker.js) ──
    const fxCan = typeof MediaStreamTrackProcessor === 'function' && typeof MediaStreamTrackGenerator === 'function' && typeof Worker === 'function' && typeof OffscreenCanvas === 'function';
    let fx = null;
    function makeFx() {
      const gen = new MediaStreamTrackGenerator({ kind: 'video' });
      const w = new Worker('fx-worker.js?v=2.0.42-my3lzje4');
      const h = { track: gen, ok: false, ms: 0, gl: null, wait: null };
      w.postMessage({ c: 'out', writable: gen.writable }, [gen.writable]);
      w.onmessage = (ev) => {
        const m = ev.data || {};
        if (m.t === 'ready') { h.ok = true; clearTimeout(h.wait); emit('fx'); }
        else if (m.t === 'loaded') h.gl = m.gl;
        else if (m.t === 'cost') { h.ms = m.ms; }
        else if (m.t === 'dead') dead(m.error);
      };
      w.onerror = (e) => { e.preventDefault(); dead(e.message); };
      /*
       * تعذّر التمويه: الكاميرا تُغلق ولا تُعرض الغرفة كما هي. من اختار أن يخفيها لا تُكشف له بسبب خطأ.
       */
      const dead = (why0) => {
        if (fx !== h) return;
        console.warn('[talk-fx]', why0);
        clearTimeout(h.wait); fx = null; try { w.terminate(); } catch { /* */ } try { gen.stop(); } catch { /* */ }
        me.cam = false; release(); emit('media');
        toast(__('تعذّر تمويه الخلفية، فأُغلقت الكاميرا. شغّلها بعد إلغاء التمويه، أو أعد المحاولة.'), 6000);
      };
      h.input = (t) => { const pr = new MediaStreamTrackProcessor({ track: t, maxBufferSize: 2 }); w.postMessage({ c: 'in', readable: pr.readable }, [pr.readable]); if (!h.ok) { clearTimeout(h.wait); h.wait = setTimeout(() => dead('timeout'), 15000); } };
      h.mode = async () => { const m = P.fx || 'blur'; if (m === 'blur' || m === 'blur2') { w.postMessage({ c: 'mode', kind: 'blur', amount: m === 'blur2' ? 2 : 1 }); return; } const b = await C.bgBitmap(m); if (b) w.postMessage({ c: 'mode', kind: 'image', bitmap: b }, [b]); else w.postMessage({ c: 'mode', kind: 'blur', amount: 2 }); };
      h.idle = () => { clearTimeout(h.wait); };
      h.stop = () => { clearTimeout(h.wait); try { w.postMessage({ c: 'stop' }); } catch { /* */ } setTimeout(() => { try { w.terminate(); } catch { /* */ } }, 500); try { gen.stop(); } catch { /* */ } };
      return h;
    }
    async function applyFx() {
      const on = fxCan && P.fx && P.fx !== 'none';
      if (!raw.video) { setOut('video', null); return; }
      if (!on) { if (fx) { fx.stop(); fx = null; } setOut('video', raw.video); return; }
      if (!fx) fx = makeFx();
      const h = fx;
      await h.mode();
      if (fx !== h) return;
      h.input(raw.video); h.src = raw.video;
      setOut('video', h.track);
    }
    async function setFx(m) {
      const was = P.fx && P.fx !== 'none', is = m && m !== 'none';
      P.fx = is ? m : 'none'; savePrefs({ fx: P.fx });
      if (is && was && fx && raw.video) { await fx.mode(); emit('media'); return; }
      if (raw.video) { try { await raw.video.applyConstraints(videoWant()); } catch { /* */ } }
      await applyFx();
      emit('media');
    }

    // ── مستوى صوت المايك (للمؤشّر) ──
    let lv = null;
    function level() {
      const t = out('audio');
      if (!t || !me.mic) return 0;
      try {
        if (!lv || lv.t !== t) {
          if (lv) { try { lv.ac.close(); } catch { /* */ } }
          const ac = new AudioContext(); const a = ac.createAnalyser(); a.fftSize = 512; a.smoothingTimeConstant = 0.4;
          ac.createMediaStreamSource(new MediaStream([t])).connect(a);
          lv = { ac, a, t, b: new Float32Array(512) };
        }
        lv.a.getFloatTimeDomainData(lv.b);
        let s = 0; for (const x of lv.b) s += x * x;
        return Math.min(1, Math.sqrt(s / lv.b.length) * 6);
      } catch { return 0; }
    }

    if (md && md.addEventListener) md.addEventListener('devicechange', () => { refresh(); });

    /** إغلاق كل شيء عند المغادرة. */
    function close() {
      gen++;
      for (const k of ['audio', 'video']) { stop(raw[k]); raw[k] = null; setOut(k, null); }
      if (fx) { fx.stop(); fx = null; }
      if (ns) { try { ns.ac.close(); } catch { /* */ } ns = null; }
      if (lv) { try { lv.ac.close(); } catch { /* */ } lv = null; }
      emit('media');
    }

    /** الكاميرا المفتوحة خلفية؟ صورتها لا تُعكس: ما فيها مكتوب يُقرأ (2.0.43). */
    function rear() {
      const t = raw.video; if (!t) return false;
      let f = ''; try { f = t.getSettings().facingMode || ''; } catch { /* */ }
      return f ? f === 'environment' : /\b(?:back|rear|environment)\b|خلفي/i.test(t.label || '');
    }

    /** لماذا تعذّرت الكاميرا أو المايك، وماذا يفعل المستخدم. */
    function explain(kind) {
      const e = err[kind], v = kind === 'video';
      if (!e) return null;
      const app = !!(window.talkApi && window.talkApi.boot && window.talkApi.boot.app);
      if (e === 'busy') return { t: v ? __('تطبيق آخر يستخدم الكاميرا') : __('تطبيق آخر يستخدم المايك'), s: v ? __('أغلق البرامج والصفحات التي قد تستعمل الكاميرا، ثم أعد المحاولة.') : __('أغلق البرامج والصفحات التي قد تستعمل المايك، ثم أعد المحاولة.') };
      if (e === 'none') return { t: v ? __('لا كاميرا في هذا الجهاز') : __('لا مايك في هذا الجهاز'), s: v ? __('صِل كاميرا، ثم أعد المحاولة.') : __('صِل مايك أو سماعة رأس، ثم أعد المحاولة.') };
      if (e === 'system' || (e === 'denied' && app)) return { t: v ? __('النظام يمنع الكاميرا') : __('النظام يمنع المايك'), s: v ? __('في ويندوز: الإعدادات، ثم «الخصوصية والأمان»، ثم «الكاميرا»، واسمح لتطبيقات سطح المكتب.') : __('في ويندوز: الإعدادات، ثم «الخصوصية والأمان»، ثم «الميكروفون»، واسمح لتطبيقات سطح المكتب.') };
      if (e === 'denied') {
        const t = v ? __('الكاميرا غير مسموح بها لهذه الصفحة') : __('المايك غير مسموح به لهذه الصفحة');
        // سفاري لا يسأل ثانية قبل تحديث الصفحة، وليس في شريطه قفل
        if (C.ios) return { t, reload: true, s: v ? __('حدّث الصفحة، ثم اختر «سماح» حين يسألك المتصفّح عن الكاميرا. وإن لم يسألك فاسمح بها من إعدادات الموقع في قائمة شريط العنوان.') : __('حدّث الصفحة، ثم اختر «سماح» حين يسألك المتصفّح عن المايك. وإن لم يسألك فاسمح به من إعدادات الموقع في قائمة شريط العنوان.') };
        return { t, s: v ? __('اضغط الرمز الذي بجانب عنوان الصفحة، واسمح بالكاميرا، ثم أعد المحاولة.') : __('اضغط الرمز الذي بجانب عنوان الصفحة، واسمح بالمايك، ثم أعد المحاولة.') };
      }
      return { t: v ? __('تعذّر تشغيل الكاميرا') : __('تعذّر تشغيل المايك'), s: __('أعد المحاولة، أو اختر جهازًا آخر.') };
    }

    return { local, raw, err, out, start, syncCam, syncMic, pick, list, current, sysDef, refresh, sink, canSink, setFx, fxCan, zoom, setZoom, setNoise, setRaw, reopenCam, level, close, explain, rear, get fx() { return fx; } };
  };
})();
