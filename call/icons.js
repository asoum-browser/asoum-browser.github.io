'use strict';
/** أيقونات صفحة المكالمة: خطّية 24×24 بسماكة واحدة، كواجهة عصوم. تُملأ بها عناصر ‎[data-i]‎، أو تُنشأ بـ AsoumIco(name). */
(function () {
  const I = {
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/>',
    micoff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M4 4l16 16"/>',
    cam: '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5 21 8v8l-5-2.5"/>',
    camoff: '<rect x="3" y="6" width="13" height="12" rx="2.5"/><path d="M16 10.5 21 8v8l-5-2.5"/><path d="M4 4l16 16"/>',
    screen: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M8 20.5h8"/><path d="M12 16.5v4"/>',
    swap: '<path d="M4 8.5h14"/><path d="M14.5 5 18 8.5 14.5 12"/><path d="M20 15.5H6"/><path d="M9.5 12 6 15.5 9.5 19"/>',
    smile: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 14.2a4.4 4.4 0 0 0 7.4 0"/><path d="M9 9.4v.3"/><path d="M15 9.4v.3"/>',
    hand: '<path d="M7.5 13V7.2a1.4 1.4 0 0 1 2.8 0V11"/><path d="M10.3 10.5V5.2a1.4 1.4 0 0 1 2.8 0v5.3"/><path d="M13.1 10.7V6.4a1.4 1.4 0 0 1 2.8 0v5"/><path d="M15.9 11V8.6a1.4 1.4 0 0 1 2.8 0V14c0 4-2.6 6.8-6.3 6.8-2.6 0-4.3-1.1-5.6-3.2l-2.4-3.8c-.5-.8-.2-1.7.5-2.1.7-.4 1.5-.2 2 .5l1 1.4"/>',
    cc: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M6.8 11h5.4"/><path d="M15 11h2.2"/><path d="M6.8 15h2.6"/><path d="M12.2 15h5"/>',
    more: '<circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none"/>',
    leave: '<path d="M3.5 14.2c4.7-4.3 12.3-4.3 17 0l-2 2.3-3.3-1.3v-2.5a11 11 0 0 0-6.4 0v2.5l-3.3 1.3z"/>',
    people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18.5 14.3A6.5 6.5 0 0 1 21.5 20"/>',
    chat: '<path d="M20.5 14.5a2 2 0 0 1-2 2H8l-4.5 4V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/>',
    tools: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><circle cx="16.75" cy="16.75" r="3.3"/>',
    host: '<path d="M12 3 19.5 6v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
    set: '<path d="M4 7.5h8.5"/><path d="M17.5 7.5H20"/><circle cx="15" cy="7.5" r="2.4"/><path d="M4 16.5h2.5"/><path d="M11.5 16.5H20"/><circle cx="9" cy="16.5" r="2.4"/>',
    layout: '<rect x="3" y="4.5" width="11.5" height="15" rx="2"/><rect x="17.5" y="4.5" width="3.5" height="4" rx="1"/><rect x="17.5" y="10" width="3.5" height="4" rx="1"/><rect x="17.5" y="15.5" width="3.5" height="4" rx="1"/>',
    full: '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9"/><path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9"/><path d="M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>',
    pip: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="11.5" y="11" width="6.8" height="5.2" rx="1" fill="currentColor"/>',
    bg: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="12" cy="10.3" r="2.7"/><path d="M6.8 20a5.3 5.3 0 0 1 10.4 0"/>',
    blur: '<circle cx="12" cy="9" r="3.2"/><path d="M5.8 19.5a6.3 6.3 0 0 1 12.4 0"/><path d="M4 5v.1"/><path d="M4 9.5v.1"/><path d="M20 5v.1"/><path d="M20 9.5v.1"/><path d="M4 14v.1"/><path d="M20 14v.1"/>',
    none: '<circle cx="12" cy="12" r="8.5"/><path d="M6 18 18 6"/>',
    pulse: '<path d="M3 12h4l2.6-6.5 4.2 13 2.6-6.5H21"/>',
    timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.6 1.6"/><path d="M9.5 3h5"/>',
    poll: '<path d="M6 20v-8"/><path d="M12 20V5"/><path d="M18 20v-5"/>',
    qa: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.7a2.6 2.6 0 1 1 3.8 2.3c-.9.5-1.3 1-1.3 1.8"/><path d="M12 16.8v.1"/>',
    rooms: '<rect x="3.5" y="4" width="7.3" height="7.3" rx="1.6"/><rect x="13.2" y="4" width="7.3" height="7.3" rx="1.6"/><rect x="3.5" y="14" width="17" height="6" rx="1.6"/>',
    rec: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
    text: '<path d="M6 3.5h8L19 8.3v12.2H6z"/><path d="M9.3 12h6"/><path d="M9.3 16h6"/>',
    spk: '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18 6.5a7.8 7.8 0 0 1 0 11"/>',
    noise: '<path d="M4 11v2"/><path d="M8 8v8"/><path d="M12 4.5v15"/><path d="M16 8.5v7"/><path d="M20 11v2"/>',
    ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
    pin: '<path d="M9 4h6l-.9 5.8 3.4 3.7h-11l3.4-3.7z"/><path d="M12 13.5V20"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    cal: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10.2h16"/><path d="M8.5 3.5v4"/><path d="M15.5 3.5v4"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    trash: '<path d="M5 7h14"/><path d="M10 7V4.5h4V7"/><path d="m7 7 1 13h8l1-13"/>',
    edit: '<path d="M5 19h3.6L19 8.6 15.4 5 5 15.4z"/>',
    copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
    up: '<path d="m7 14.5 5-5 5 5"/>',
    down: '<path d="m7 9.5 5 5 5-5"/>',
    end: '<path d="m9.5 7 5 5-5 5"/>',
    join: '<path d="M13 4h5a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 18 20h-5"/><path d="M4 12h10"/><path d="M10.5 8.5 14 12l-3.5 3.5"/>',
    bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2H5z"/><path d="M10.5 21h3"/>',
    warn: '<path d="M12 4.5 21 20H3z"/><path d="M12 10.5v4"/><path d="M12 17.3v.1"/>',
    attach: '<path d="M20 11.5 12.4 19a5 5 0 0 1-7.1-7.1L13 4.3a3.3 3.3 0 0 1 4.7 4.7L10 16.6a1.7 1.7 0 0 1-2.4-2.4l7-7"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="8.7" cy="10" r="1.6"/><path d="m4 17.5 5-4.5 3.5 3 3.5-3.5 4.5 4"/>',
    play: '<path d="M8 5.5v13l10-6.5z"/>',
    pause: '<path d="M8.5 6v12"/><path d="M15.5 6v12"/>',
    file: '<path d="M6 3.5h8L19 8.3v12.2H6z"/><path d="M14 3.5v5h5"/>'
  };
  function ico(name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    fill(s, name);
    return s;
  }
  function fill(s, name) {
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
    s.classList.add('ic');
    s.innerHTML = I[name] || '';
  }
  for (const s of document.querySelectorAll('svg[data-i]')) fill(s, s.dataset.i);
  window.AsoumIco = ico;
})();
