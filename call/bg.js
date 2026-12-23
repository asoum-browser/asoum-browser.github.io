'use strict';
/**
 * خلفيات اتصال عصوم (2.0.41): تُرسم هنا بالشيفرة، فلا ملفات صور ولا حقوق لأحد. ومعها صورة يختارها المستخدم من جهازه.
 */
(function () {
  const __ = typeof window.__ === 'function' ? window.__ : (s) => s;
  // عشوائية ثابتة: الخلفية نفسها كل مرّة
  const rng = (s) => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const grad = (g, x0, y0, x1, y1, ...st) => { const a = g.createLinearGradient(x0, y0, x1, y1); st.forEach(([o, c]) => a.addColorStop(o, c)); return a; };
  const soft = (g, x, y, r, c) => { const a = g.createRadialGradient(x, y, 0, x, y, r); a.addColorStop(0, c); a.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = a; g.fillRect(x - r, y - r, r * 2, r * 2); };

  const DRAW = {
    // مكتبة: رفوف وكتب بألوان هادئة
    shelf(g, w, h) {
      const r = rng(11);
      g.fillStyle = grad(g, 0, 0, w, h, [0, '#3b2a1e'], [1, '#2a1d14']); g.fillRect(0, 0, w, h);
      const rows = 4, rh = h / rows, tones = ['#7a4a35', '#8c6b4a', '#4e5d4a', '#3e5563', '#6b3f3a', '#a28a63', '#5a4a6a', '#2f4f4a', '#94785a', '#c2b08a', '#5c3a2a', '#3a4a3e'];
      for (let y = 0; y < rows; y++) {
        const top = y * rh, base = top + rh * 0.92;
        g.fillStyle = 'rgba(0,0,0,.38)'; g.fillRect(0, top, w, rh);
        let x = w * 0.008;
        while (x < w) {
          if (r() < 0.05) { x += w * (0.02 + r() * 0.03); continue; }
          const bw = w * (0.011 + r() * 0.016), bh = rh * (0.6 + r() * 0.24), c = tones[Math.floor(r() * tones.length)], lean = r() < 0.05 ? 0.09 : 0;
          g.save(); g.translate(x + bw / 2, base); g.rotate(lean);
          g.fillStyle = c; g.fillRect(-bw / 2, -bh, bw, bh);
          g.fillStyle = grad(g, -bw / 2, 0, bw / 2, 0, [0, 'rgba(255,255,255,.14)'], [0.4, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,.34)']); g.fillRect(-bw / 2, -bh, bw, bh);
          g.fillStyle = 'rgba(226,200,140,.55)'; const b1 = 0.12 + r() * 0.1; g.fillRect(-bw / 2, -bh * (1 - b1), bw, bh * 0.018); g.fillRect(-bw / 2, -bh * (0.2 + r() * 0.06), bw, bh * 0.018);
          g.restore();
          x += bw + w * 0.0012 + (lean ? bw * 0.7 : 0);
        }
        g.fillStyle = grad(g, 0, base, 0, top + rh, [0, '#6d4a31'], [0.25, '#55371f'], [1, '#2d1d11']); g.fillRect(0, base, w, rh * 0.08);
      }
      soft(g, w * 0.5, h * 0.2, w * 0.6, 'rgba(255,214,150,.20)');
      g.fillStyle = grad(g, 0, 0, w, 0, [0, 'rgba(0,0,0,.35)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.35)']); g.fillRect(0, 0, w, h);
    },
    // نجمة ثمانية متكرّرة على جدار فاتح
    girih(g, w, h) {
      g.fillStyle = grad(g, 0, 0, w, h, [0, '#e9e2d3'], [1, '#cfc4ae']); g.fillRect(0, 0, w, h);
      const s = h / 5.2; g.lineJoin = 'round';
      const star = (x, y, R, k) => { g.beginPath(); for (let i = 0; i < 16; i++) { const a = Math.PI / 8 * i, q = i % 2 ? R * k : R; const X = x + Math.cos(a) * q, Y = y + Math.sin(a) * q; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); } g.closePath(); };
      for (let y = -1; y < 8; y++) for (let x = -1; x < w / s + 2; x++) {
        const cx = x * s, cy = y * s;
        star(cx, cy, s * 0.5, 0.766); g.fillStyle = (x + y) & 1 ? 'rgba(21,94,68,.17)' : 'rgba(21,94,68,.10)'; g.fill();
        g.strokeStyle = 'rgba(94,78,48,.42)'; g.lineWidth = Math.max(1, h / 520); g.stroke();
        star(cx, cy, s * 0.29, 0.766); g.strokeStyle = 'rgba(94,78,48,.30)'; g.stroke();
        g.beginPath(); g.arc(cx, cy, s * 0.09, 0, Math.PI * 2); g.fillStyle = 'rgba(180,140,60,.35)'; g.fill();
        star(cx + s / 2, cy + s / 2, s * 0.13, 0.55); g.fillStyle = 'rgba(180,140,60,.22)'; g.fill();
      }
      soft(g, w * 0.32, h * 0.1, w * 0.7, 'rgba(255,255,255,.5)');
      g.fillStyle = grad(g, 0, h * 0.5, 0, h, [0, 'rgba(60,46,24,0)'], [1, 'rgba(60,46,24,.28)']); g.fillRect(0, 0, w, h);
    },
    // غرفة هادئة يدخلها ضوء نافذة
    window(g, w, h) {
      g.fillStyle = grad(g, 0, 0, w, h, [0, '#dfe5e2'], [0.6, '#c3ccc8'], [1, '#a9b4af']); g.fillRect(0, 0, w, h);
      g.save(); g.transform(1, 0.16, -0.24, 1, w * 0.3, -h * 0.02);
      for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) { g.fillStyle = 'rgba(255,248,226,.62)'; g.fillRect(x * w * 0.15, h * 0.1 + y * h * 0.29, w * 0.135, h * 0.265); }
      g.restore();
      g.fillStyle = grad(g, 0, h * 0.82, 0, h, [0, '#8d7a63'], [1, '#6e5d49']); g.fillRect(0, h * 0.84, w, h * 0.16);
      g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(0, h * 0.825, w, h * 0.018);
      const r = rng(5);
      g.save(); g.translate(w * 0.88, h * 0.84); g.fillStyle = '#d9d2c5'; g.beginPath(); g.moveTo(-w * 0.032, -h * 0.13); g.lineTo(w * 0.032, -h * 0.13); g.lineTo(w * 0.024, 0); g.lineTo(-w * 0.024, 0); g.fill();
      for (let i = 0; i < 26; i++) { const a = -Math.PI / 2 + (r() - 0.5) * 2, l = h * (0.16 + r() * 0.24); g.strokeStyle = ['#3f6b4b', '#4f7d58', '#2f5a40'][i % 3]; g.lineWidth = h * 0.012; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -h * 0.13); g.quadraticCurveTo(Math.cos(a) * l * 0.3, -h * 0.13 - l * 0.7, Math.cos(a) * l, -h * 0.13 + Math.sin(a) * l * 0.8); g.stroke(); }
      g.restore();
    },
    // ليل ونجوم فوق كثبان
    night(g, w, h) {
      g.fillStyle = grad(g, 0, 0, 0, h, [0, '#0a1026'], [0.55, '#1b2a4d'], [1, '#3d4a6b']); g.fillRect(0, 0, w, h);
      const r = rng(3);
      for (let i = 0; i < 260; i++) { const y = Math.pow(r(), 1.5) * h * 0.7; g.fillStyle = `rgba(255,255,255,${(0.25 + r() * 0.7).toFixed(2)})`; g.beginPath(); g.arc(r() * w, y, h * (0.0009 + r() * 0.0017), 0, 7); g.fill(); }
      soft(g, w * 0.8, h * 0.2, h * 0.28, 'rgba(255,244,214,.22)');
      const k = document.createElement('canvas'); k.width = k.height = Math.ceil(h * 0.14); const m = k.getContext('2d'), z = k.width / 2;
      m.fillStyle = '#f5ecd2'; m.beginPath(); m.arc(z, z, h * 0.055, 0, 7); m.fill();
      m.globalCompositeOperation = 'destination-out'; m.beginPath(); m.arc(z + h * 0.024, z - h * 0.012, h * 0.047, 0, 7); m.fill();
      g.drawImage(k, w * 0.8 - z, h * 0.2 - z);
      const dune = (y, a, c, p) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += w / 60) g.lineTo(x, y + Math.sin(x / w * 5 + p) * a + Math.sin(x / w * 11 + p * 2) * a * 0.3); g.lineTo(w, h); g.fill(); };
      dune(h * 0.74, h * 0.035, '#2b3450', 0.4); dune(h * 0.82, h * 0.04, '#20283f', 2.1); dune(h * 0.91, h * 0.03, '#161c2f', 4);
    },
    // تدرّج أخضر عصوم بدوائر ضوء
    green(g, w, h) {
      g.fillStyle = grad(g, 0, 0, w, h, [0, '#0f3d26'], [0.5, '#14532d'], [1, '#0b2a1b']); g.fillRect(0, 0, w, h);
      const r = rng(21);
      for (let i = 0; i < 22; i++) soft(g, r() * w, r() * h, h * (0.08 + r() * 0.3), `rgba(${r() < 0.5 ? '74,222,128' : '190,242,200'},${(0.05 + r() * 0.13).toFixed(2)})`);
    },
    // رمليّ دافئ
    sand(g, w, h) {
      g.fillStyle = grad(g, 0, 0, w, h, [0, '#e7d3b1'], [0.5, '#d3b48a'], [1, '#a98458']); g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9; i++) { g.strokeStyle = `rgba(120,86,48,${0.05 + i * 0.013})`; g.lineWidth = h * 0.02; g.beginPath(); for (let x = -20; x <= w + 20; x += w / 50) { const y = h * (0.18 + i * 0.095) + Math.sin(x / w * 6 + i * 0.9) * h * 0.03; if (x < 0) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); }
      soft(g, w * 0.25, h * 0.15, w * 0.55, 'rgba(255,246,222,.45)');
    },
    // رماديّ محايد للعمل
    plain(g, w, h) { g.fillStyle = grad(g, 0, 0, w, h, [0, '#5b6472'], [1, '#2b313b']); g.fillRect(0, 0, w, h); soft(g, w * 0.5, h * 0.35, w * 0.6, 'rgba(255,255,255,.16)'); }
  };
  const LIST = [['shelf', __('مكتبة')], ['window', __('غرفة مضيئة')], ['girih', __('زخرفة')], ['night', __('ليل')], ['green', __('أخضر عصوم')], ['sand', __('رملي')], ['plain', __('رمادي')]];
  function draw(id, w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    (DRAW[id] || DRAW.plain)(g, w, h);
    if (id === 'shelf' || id === 'window' || id === 'girih') {   // تمويه خفيف كعمق عدسة
      const b = document.createElement('canvas'); b.width = w; b.height = h;
      const x = b.getContext('2d'); x.filter = `blur(${Math.max(1, Math.round(w / (id === 'girih' ? 640 : 420)))}px)`; x.drawImage(c, 0, 0);
      return b;
    }
    return c;
  }
  window.AsoumBg = { list: LIST, draw, has: (id) => !!DRAW[id] };
})();
