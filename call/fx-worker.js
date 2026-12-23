'use strict';
/**
 * تمويه خلفية الكاميرا واستبدالها (اتصال عصوم 2.0.41)، في عامل مستقلّ فلا يبطؤ خيط الصفحة ولا يتوقّف في الخلفية.
 *
 * الإطار يصل من الكاميرا (MediaStreamTrackProcessor) ويخرج معدَّلًا إلى المكالمة (MediaStreamTrackGenerator). فصلُ
 * الشخص عن خلفيته بنموذج صغير (seg.wasm، tools/talk-seg) يعمل على الجهاز، والتركيب بـ WebGL2: قناع مُنعَّم على حدود
 * الصورة، وخلفية مموّهة لا يدخل فيها لون الشخص (فلا هالة حوله)، أو صورة مكانها.
 *
 * لا يخرج من هنا إطارٌ غير معالَج أبدًا: من اختار التمويه لا تُرى غرفته ولو تعذّر شيء. الخطأ يُبلَّغ فتُغلق الكاميرا.
 */
const MAX_W = 1280;
let writer = null, turn = 0, seg = null, segMem = null, W = 256, H = 144;
let mode = { kind: 'blur', amount: 1 };
let bitmap = null, bgDirty = false;
let cost = 0, tick = 0, frames = 0, told = false;
const small = new OffscreenCanvas(256, 144);
const sctx = small.getContext('2d', { willReadFrequently: true });
const cv = new OffscreenCanvas(640, 360);
let R = null;

const say = (m) => postMessage(m);

const ready = (async () => {
  const r = await fetch('seg.wasm?v=2.0.41-my0gby5f');
  if (!r.ok) throw new Error('seg.wasm?v=2.0.41-my0gby5f');
  const { instance } = await WebAssembly.instantiate(await r.arrayBuffer(), {});
  seg = instance.exports; segMem = seg.memory; W = seg.width(); H = seg.height();
  R = glRenderer() || softRenderer();
  say({ t: 'loaded', gl: R.gl });
})();
ready.catch((e) => say({ t: 'dead', error: String(e && e.message || e) }));

onmessage = (ev) => {
  const m = ev.data || {};
  if (m.c === 'out') writer = m.writable.getWriter();
  else if (m.c === 'in') pump(m.readable).catch((e) => say({ t: 'dead', error: String(e && e.message || e) }));
  else if (m.c === 'mode') {
    mode = { kind: m.kind === 'image' ? 'image' : 'blur', amount: Number(m.amount) || 1 };
    if (m.bitmap) { try { bitmap && bitmap.close(); } catch { /* */ } bitmap = m.bitmap; bgDirty = true; }
  } else if (m.c === 'stop') { turn++; try { writer && writer.close(); } catch { /* */ } close(); }
};

async function pump(readable) {
  const mine = ++turn;
  const rd = readable.getReader();
  await ready;
  seg.reset();
  let bad = 0;
  for (;;) {
    const { value: f, done } = await rd.read();
    if (done) return;
    if (mine !== turn) { f.close(); try { await rd.cancel(); } catch { /* */ } return; }
    try { await frame(f); bad = 0; if (!told) { told = true; say({ t: 'ready' }); } } catch (e) { if (++bad > 5) { try { f.close(); } catch { /* */ } throw e; } }
    try { f.close(); } catch { /* */ }
  }
}

async function frame(f) {
  const t0 = performance.now();
  const fw = f.displayWidth, fh = f.displayHeight;
  // جهاز بطيء: يُعاد القناع السابق بين إطارين، ثم تُصغَّر الصورة
  const k = Math.min(1, (cost > 45 ? 640 : MAX_W) / fw);
  const w = Math.round(fw * k / 2) * 2, h = Math.round(fh * k / 2) * 2;
  const redo = cost < 28 || (tick++ & 1) === 0;
  if (redo) {
    sctx.drawImage(f, 0, 0, W, H);
    new Uint8Array(segMem.buffer, seg.in(), W * H * 4).set(sctx.getImageData(0, 0, W, H).data);
    seg.seg(0.65);
  }
  const mask = new Uint8Array(segMem.buffer, seg.out(), W * H);
  if (redo) islands(mask);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; R.size(w, h); }
  R.draw(f, mask, redo, w, h);
  const o = new VideoFrame(cv, { timestamp: f.timestamp, alpha: 'discard' });
  await writer.ready;
  await writer.write(o);
  const d = performance.now() - t0;
  cost = cost ? cost * 0.92 + d * 0.08 : d;
  if (++frames % 90 === 0) say({ t: 'cost', ms: Math.round(cost * 10) / 10, w, h });
}

/** شيء صغير في الخلفية ظنّه النموذج من الشخص (لمعة، أو طرف كرسي): جزيرة منفصلة تُمحى فلا تظهر وحدها فوق الخلفية. */
let seen = null, list = null;
function islands(m) {
  if (!seen || seen.length !== m.length) { seen = new Uint8Array(m.length); list = new Int32Array(m.length); }
  seen.fill(0);
  const parts = []; let end = 0, top = 0;
  for (let i = 0; i < m.length; i++) {
    if (m[i] < 86 || seen[i]) continue;
    const from = end; seen[i] = 1; list[end++] = i;
    for (let q = from; q < end; q++) {
      const j = list[q], x = j % W;
      const put = (k) => { if (!seen[k] && m[k] >= 86) { seen[k] = 1; list[end++] = k; } };
      if (x) put(j - 1); if (x < W - 1) put(j + 1); if (j >= W) put(j - W); if (j < m.length - W) put(j + W);
    }
    parts.push([from, end]); top = Math.max(top, end - from);
  }
  const min = Math.max(m.length * 0.012, top * 0.1);
  for (const [a, b] of parts) if (b - a < min) for (let q = a; q < b; q++) m[list[q]] = 0;
}

// ── WebGL2 ─────────────────────────────────────────────────
function glRenderer() {
  let g = null;
  try { g = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'low-power' }); } catch { g = null; }
  if (!g) return null;
  const VS = '#version 300 es\nin vec2 p;out vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
  // خلفية بلا الشخص: اللون موزون ببُعده عن القناع، والوزن في ألفا
  const F_CUT = '#version 300 es\nprecision highp float;in vec2 v;out vec4 o;uniform sampler2D f,m;void main(){float a=1.-smoothstep(.12,.5,texture(m,v).r);a=max(a,.0008);o=vec4(texture(f,v).rgb*a,a);}';
  const F_BLUR = '#version 300 es\nprecision highp float;in vec2 v;out vec4 o;uniform sampler2D f;uniform vec2 d;void main(){vec4 s=texture(f,v)*.1964825501511404;s+=(texture(f,v+d*1.411764705882353)+texture(f,v-d*1.411764705882353))*.2969069646728344;s+=(texture(f,v+d*3.2941176470588234)+texture(f,v-d*3.2941176470588234))*.09447039785044732;s+=(texture(f,v+d*5.176470588235294)+texture(f,v-d*5.176470588235294))*.010381362401148057;o=s;}';
  // القناع يُرفع إلى دقّة الصورة موزونًا بتشابه اللون: حافّته تتبع حافّة الشخص لا مربّعات النموذج
  const F_MIX = `#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform sampler2D f,m,b;uniform vec2 px,cov;uniform int img;
void main(){
  vec3 c=texture(f,v).rgb;float s=0.,w=0.;
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
    vec2 q=v+vec2(float(x),float(y))*px*.75;vec3 e=texture(f,q).rgb-c;
    float k=exp(-dot(e,e)*48.)*exp(-float(x*x+y*y)*.22);
    s+=texture(m,q).r*k;w+=k;
  }
  float a=smoothstep(.34,.72,s/w);
  vec3 g;
  if(img==1){vec2 u=(v-.5)*cov+.5;g=texture(b,vec2(u.x,1.-u.y)).rgb;}else{vec4 z=texture(b,v);g=z.rgb/max(z.a,.0008);}
  o=vec4(mix(g,c,a),1.);
}`;
  const sh = (t, s) => { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error('shader ' + g.getShaderInfoLog(x)); return x; };
  const prog = (fs) => { const p = g.createProgram(); g.attachShader(p, sh(g.VERTEX_SHADER, VS)); g.attachShader(p, sh(g.FRAGMENT_SHADER, fs)); g.bindAttribLocation(p, 0, 'p'); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error('link'); const u = {}; const n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = g.getActiveUniform(p, i); u[a.name] = g.getUniformLocation(p, a.name); } return { p, u }; };
  let cut, blur, mix;
  try { cut = prog(F_CUT); blur = prog(F_BLUR); mix = prog(F_MIX); } catch (e) { say({ t: 'note', error: String(e.message) }); return null; }
  const buf = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, buf); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  const tex = () => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE); return t; };
  const tF = tex(), tM = tex(), tB = tex(), A = { t: tex(), f: g.createFramebuffer() }, B = { t: tex(), f: g.createFramebuffer() };
  g.bindTexture(g.TEXTURE_2D, tM); g.pixelStorei(g.UNPACK_ALIGNMENT, 1); g.texImage2D(g.TEXTURE_2D, 0, g.R8, W, H, 0, g.RED, g.UNSIGNED_BYTE, null);
  // نصف الدقّة في 16 بت: اللون الموزون بوزن صغير لا يضيع
  const half = !!g.getExtension('EXT_color_buffer_float') || !!g.getExtension('EXT_color_buffer_half_float');
  let bw = 0, bh = 0;
  const size = (w, h) => {
    bw = Math.max(16, w >> 2); bh = Math.max(16, h >> 2);
    for (const x of [A, B]) {
      g.bindTexture(g.TEXTURE_2D, x.t);
      if (half) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, bw, bh, 0, g.RGBA, g.HALF_FLOAT, null); else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, bw, bh, 0, g.RGBA, g.UNSIGNED_BYTE, null);
      g.bindFramebuffer(g.FRAMEBUFFER, x.f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, x.t, 0);
    }
  };
  const use = (x, ...bind) => { g.useProgram(x.p); bind.forEach(([n, t], i) => { g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t); g.uniform1i(x.u[n], i); }); };
  let bgw = 1, bgh = 1;
  size(cv.width, cv.height);
  return {
    gl: true, size,
    draw(f, mask, redo, w, h) {
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, true);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, tF); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, f);
      if (redo) { g.pixelStorei(g.UNPACK_ALIGNMENT, 1); g.bindTexture(g.TEXTURE_2D, tM); g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, W, H, g.RED, g.UNSIGNED_BYTE, mask); }
      const img = mode.kind === 'image' && bitmap;
      // قلب الصورة عند الرفع لا يسري على ImageBitmap (معيار WebGL)، فيُقلب في المظلّل (F_MIX)
      if (img && bgDirty) { g.bindTexture(g.TEXTURE_2D, tB); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, bitmap); bgw = bitmap.width; bgh = bitmap.height; bgDirty = false; }
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
      if (!img) {
        g.viewport(0, 0, bw, bh);
        use(cut, ['f', tF], ['m', tM]); g.bindFramebuffer(g.FRAMEBUFFER, A.f); g.drawArrays(g.TRIANGLES, 0, 3);
        const n = mode.amount > 1 ? 4 : 2;
        for (let i = 0; i < n; i++) {
          const s = (mode.amount > 1 ? 1.3 : 0.85) * (1 + i * 0.6);
          use(blur, ['f', A.t]); g.uniform2f(blur.u.d, s / bw, 0); g.bindFramebuffer(g.FRAMEBUFFER, B.f); g.drawArrays(g.TRIANGLES, 0, 3);
          use(blur, ['f', B.t]); g.uniform2f(blur.u.d, 0, s / bh); g.bindFramebuffer(g.FRAMEBUFFER, A.f); g.drawArrays(g.TRIANGLES, 0, 3);
        }
      }
      g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, w, h);
      use(mix, ['f', tF], ['m', tM], ['b', img ? tB : A.t]);
      g.uniform2f(mix.u.px, 1 / W, 1 / H); g.uniform1i(mix.u.img, img ? 1 : 0);
      // الصورة تملأ الإطار (cover)
      const ra = w / h, rb = bgw / bgh;
      g.uniform2f(mix.u.cov, ra > rb ? 1 : ra / rb, ra > rb ? rb / ra : 1);
      g.drawArrays(g.TRIANGLES, 0, 3);
      if (g.isContextLost()) throw new Error('gl lost');
    }
  };
}

// ── بلا WebGL2: لوحة ثنائية الأبعاد (أبسط حافّة، وتعمل في كل مكان) ──
function softRenderer() {
  const c = cv.getContext('2d');
  const mc = new OffscreenCanvas(W, H), mx = mc.getContext('2d');
  const pc = new OffscreenCanvas(64, 36), px = pc.getContext('2d'), PAD = 26;
  const id = mx.createImageData(W, H);
  return {
    gl: false, size() { /* اللوحة تتغيّر بحجمها */ },
    draw(f, mask, redo, w, h) {
      if (redo) { for (let i = 0; i < mask.length; i++) id.data[i * 4 + 3] = mask[i] < 90 ? 0 : mask[i] > 180 ? 255 : Math.round((mask[i] - 90) * 2.83); mx.putImageData(id, 0, 0); }
      c.globalCompositeOperation = 'copy'; c.filter = `blur(${Math.max(1, Math.round(w / 320))}px)`; c.drawImage(mc, 0, 0, w, h);
      c.globalCompositeOperation = 'source-in'; c.filter = 'none'; c.drawImage(f, 0, 0, w, h);
      c.globalCompositeOperation = 'destination-over';
      if (mode.kind === 'image' && bitmap) { const k = Math.max(w / bitmap.width, h / bitmap.height), bw = bitmap.width * k, bh = bitmap.height * k; c.drawImage(bitmap, (w - bw) / 2, (h - bh) / 2, bw, bh); } else {
        // ما وراء حافّة الإطار امتداد لها، وإلا اسودّت حوافّ الخلفية المموّهة
        const bw = w >> 2, bh = h >> 2, kx = w / bw, ky = h / bh;
        if (pc.width !== bw + PAD * 2 || pc.height !== bh + PAD * 2) { pc.width = bw + PAD * 2; pc.height = bh + PAD * 2; }
        px.drawImage(f, 0, 0, pc.width, pc.height); px.drawImage(f, PAD, PAD, bw, bh);
        c.filter = `blur(${Math.round(w / (mode.amount > 1 ? 36 : 80))}px)`; c.drawImage(pc, -PAD * kx, -PAD * ky, pc.width * kx, pc.height * ky); c.filter = 'none';
      }
      c.globalCompositeOperation = 'source-over';
    }
  };
}
