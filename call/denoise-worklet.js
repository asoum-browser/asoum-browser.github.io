'use strict';
/**
 * إلغاء الضوضاء من المايك (اتصال عصوم 2.0.41): شبكة RNNoise الصغيرة (rnnoise.wasm، من @jitsi/rnnoise-wasm، Apache-2.0)
 * على الجهاز نفسه، في خيط الصوت. تعمل على أجزاء من 480 عيّنة (10 م.ث عند 48 ك.هـ)، والتأخير نحو 13 م.ث.
 */
const N = 480;
class AsoumDenoise extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const mod = new WebAssembly.Module(o.processorOptions.wasm);
    let mem = null;
    const inst = new WebAssembly.Instance(mod, { a: {
      a: (size) => { try { mem.grow(Math.ceil((size - mem.buffer.byteLength) / 65536)); this.view(); return 1; } catch { return 0; } },
      b: (d, s, n) => { new Uint8Array(mem.buffer).copyWithin(d, s, s + n); }
    } });
    const e = inst.exports;
    mem = e.c; this.mem = mem; this.e = e;
    e.d();
    this.st = e.f(0);
    this.ptr = e.g(N * 4);
    this.view();
    this.inp = new Float32Array(N); this.n = 0;
    this.out = new Float32Array(N * 4); this.r = 0; this.w = N; this.have = N;   // صمت 10 م.ث في البداية: احتياط الأجزاء
  }

  view() { this.f = new Float32Array(this.mem.buffer, this.ptr || 0, N); }

  process(ins, outs) {
    const i = ins[0] && ins[0][0], o = outs[0][0];
    if (!o) return true;
    const L = o.length, cap = this.out.length;
    for (let k = 0; k < L; k++) {
      this.inp[this.n++] = i ? i[k] * 32768 : 0;
      if (this.n === N) {
        this.n = 0;
        if (this.f.buffer !== this.mem.buffer) this.view();
        this.f.set(this.inp);
        this.e.j(this.st, this.ptr, this.ptr);
        for (let j = 0; j < N; j++) { this.out[this.w] = this.f[j] / 32768; this.w = (this.w + 1) % cap; }
        this.have += N;
      }
      if (this.have > 0) { o[k] = this.out[this.r]; this.r = (this.r + 1) % cap; this.have--; } else o[k] = 0;
    }
    for (let c = 1; c < outs[0].length; c++) outs[0][c].set(o);
    return true;
  }
}
registerProcessor('asoum-denoise', AsoumDenoise);
