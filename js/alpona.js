/* Alpona (আল্পনা): Bengali rice-paste floor art, plus the other wedding motifs
   (গণেশ, প্রজাপতি butterfly, paan, conch, fish, topor, mukut, alta footprints).

   Mandalas are rings of shapes so they can be drawn in ring by ring: CSS reads
   --draw (0 → 1) on any ancestor. The same shapes can also be painted onto a
   canvas, which the downloadable invitation card uses. */

const Alpona = (() => {
  const f = n => Math.round(n * 100) / 100;
  const rad = d => (d * Math.PI) / 180;
  // Polar point: 0° points up, angles run clockwise.
  const at = (r, deg) => [f(r * Math.sin(rad(deg))), f(-r * Math.cos(rad(deg)))];

  // Petals point up (−y), from radius r0 out to r1, with half-width w.
  const petal = {
    leaf: (r0, r1, w) => {
      const h = r1 - r0;
      return `M0 ${-r0}C${w} ${f(-r0 - h * .3)} ${f(w * .8)} ${f(-r1 + h * .25)} 0 ${-r1}C${f(-w * .8)} ${f(-r1 + h * .25)} ${-w} ${f(-r0 - h * .3)} 0 ${-r0}Z`;
    },
    drop: (r0, r1, w) => {
      const h = r1 - r0;
      return `M0 ${-r0}C${w} ${f(-r0 - h * .35)} ${w} ${-r1} 0 ${-r1}C${-w} ${-r1} ${-w} ${f(-r0 - h * .35)} 0 ${-r0}Z`;
    },
    lotus: (r0, r1, w) => {
      const h = r1 - r0;
      return `M${-w} ${-r0}C${f(-w * 1.15)} ${f(-r0 - h * .55)} ${f(-w * .3)} ${f(-r1 + h * .12)} 0 ${-r1}C${f(w * .3)} ${f(-r1 + h * .12)} ${f(w * 1.15)} ${f(-r0 - h * .55)} ${w} ${-r0}`;
    },
  };

  const around = (n, fn, offset = 0) => Array.from({ length: n }, (_, i) => fn(offset + (i * 360) / n));
  const petals = (n, kind, r0, r1, w, offset = 0) => around(n, a => ({ t: 'path', d: petal[kind](r0, r1, w), rot: f(a) }), offset);
  const dots = (n, r, size, offset = 0) => around(n, a => { const [x, y] = at(r, a); return { t: 'dot', x, y, r: size }; }, offset);
  const circle = r => ({ t: 'circle', r });
  // A ring of half-circle bumps, bulging outwards.
  const scallopD = (n, r) => {
    const s = f(r * Math.sin(Math.PI / n));
    let d = '';
    for (let i = 0; i <= n; i++) {
      const [x, y] = at(r, (i * 360) / n);
      d += i ? `A${s} ${s} 0 0 1 ${x} ${y}` : `M${x} ${y}`;
    }
    return d;
  };

  // The main mandala, radius 100, drawn from the bindu outwards.
  const MANDALA = [
    [{ t: 'dot', x: 0, y: 0, r: 3.6 }, circle(8)],
    petals(8, 'drop', 10, 22.5, 6.2),
    [circle(26.5)],
    dots(24, 30.5, 1.45),
    petals(16, 'leaf', 34.5, 52, 5.8),
    dots(16, 56, 2),
    [circle(60.5), { t: 'path', d: scallopD(40, 60.5) }],
    [...petals(12, 'lotus', 69, 91, 13), ...petals(12, 'lotus', 72.5, 84.5, 6.2), ...dots(12, 73, 1.9, 15)],
    dots(60, 96.5, 1.25),
  ];

  // A quarter motif for card corners; the corner sits at the origin.
  const CORNER = [[
    { t: 'path', d: 'M24 0A24 24 0 0 1 0 24' },
    { t: 'path', d: 'M40 0A40 40 0 0 1 0 40' },
    ...[95, 105, 115, 125, 135, 145, 155, 165, 175].map(a => ({ t: 'dot', ...pt(32, a), r: 1.7 })),
    { t: 'path', d: petal.leaf(46, 78, 9), rot: 135 },
    { t: 'path', d: petal.leaf(50, 70, 4), rot: 135 },
    { t: 'path', d: petal.drop(45, 62, 6.5), rot: 113 },
    { t: 'path', d: petal.drop(45, 62, 6.5), rot: 157 },
    { t: 'dot', ...pt(86, 135), r: 2.8 },
    { t: 'dot', ...pt(67, 113), r: 1.9 },
    { t: 'dot', ...pt(67, 157), r: 1.9 },
    ...[52, 62, 72].map(x => ({ t: 'dot', x, y: 3, r: 1.5 })),
    ...[52, 62, 72].map(y => ({ t: 'dot', x: 3, y, r: 1.5 })),
  ]];
  function pt(r, a) { const [x, y] = at(r, a); return { x, y }; }

  /* ── Renderers ─────────────────────────────── */
  function shapeSVG(s) {
    if (s.t === 'dot') return `<circle class="ad" cx="${s.x}" cy="${s.y}" r="${s.r}"/>`;
    if (s.t === 'circle') return `<circle class="as" r="${s.r}" transform="rotate(-90)" pathLength="1"/>`;
    return `<path class="as" d="${s.d}"${s.rot ? ` transform="rotate(${s.rot})"` : ''} pathLength="1"/>`;
  }
  const toSVG = (rings, box = '-100 -100 200 200', cls = '') =>
    `<svg class="alp ${cls}" viewBox="${box}" style="--n:${rings.length}" aria-hidden="true" focusable="false">${
      rings.map((ring, i) => `<g class="ar" style="--i:${i}">${ring.map(shapeSVG).join('')}</g>`).join('')}</svg>`;

  // Paint a mandala onto a canvas, centred at (x, y) with the given diameter.
  function paint(ctx, { x, y, size, color, width = 1.6, rings = MANDALA }) {
    const k = size / 200;
    ctx.save();
    ctx.translate(x, y); ctx.scale(k, k);
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = width; ctx.lineCap = ctx.lineJoin = 'round';
    for (const ring of rings) for (const s of ring) {
      ctx.beginPath();
      if (s.t === 'dot') { ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); continue; }
      if (s.t === 'circle') { ctx.arc(0, 0, s.r, 0, Math.PI * 2); ctx.stroke(); continue; }
      ctx.save(); ctx.rotate(rad(s.rot || 0)); ctx.stroke(new Path2D(s.d)); ctx.restore();
    }
    ctx.restore();
  }

  /* ── Figurative motifs ─────────────────────────────── */
  let uid = 0;

  // গণেশ: invoked first, at the head of the card. Line art in currentColor;
  // each stroke has pathLength 1 so CSS can draw it in.
  const GANESH = [
    'M-15 -31C-15 -42 -8 -50 0 -57C8 -50 15 -42 15 -31', // crown
    'M-9 -33C-8 -40 -4 -45 0 -49C4 -45 8 -40 9 -33',
    'M-17 -31Q0 -26 17 -31',
    'M-16 -27Q0 -22 16 -27',
    'M-16 -25C-28 -34 -46 -28 -45 -10C-44 4 -34 13 -20 9', // ears
    'M16 -25C28 -34 46 -28 45 -10C44 4 34 13 20 9',
    'M-19 -17C-28 -22 -38 -15 -37 -6C-36 2 -30 5 -23 3',
    'M19 -17C28 -22 38 -15 37 -6C36 2 30 5 23 3',
    'M-16 -25C-18 -12 -17 0 -11 10', // face
    'M16 -25C18 -12 17 0 11 10',
    'M-11 -11Q-7 -15 -3 -11', // eyes
    'M3 -11Q7 -15 11 -11',
    'M-4 -24Q0 -17 4 -24', // tilak
    'M-7 -5C-9 12 -10 28 -3 37C4 46 17 41 15 32C13 25 5 27 7 33', // trunk
    'M7 -5C6 7 4 18 5 24C5.5 28 8 30 10.5 29',
    'M11 10C15 13 17 17 16 22', // tusk, and the broken one (একদন্ত)
    'M-11 10C-12.5 11.5 -13.5 13 -13.5 15',
  ];
  const ganesh = () => `<svg class="ganesh" viewBox="-48 -66 96 114" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${
      GANESH.map((d, k) => `<path class="gn-line" d="${d}" pathLength="1" style="--k:${k}"/>`).join('')}</g>
    <g fill="currentColor"><circle class="gn-dot" cy="-61.5" r="2.4"/><circle class="gn-dot" cx="-7" cy="-37" r="1.2"/><circle class="gn-dot" cy="-40" r="1.3"/><circle class="gn-dot" cx="7" cy="-37" r="1.2"/></g>
    <circle class="gn-dot" cy="-19" r="1.9" fill="#e2543f"/></svg>`;

  // প্রজাপতি: the butterfly printed on every Bengali wedding card.
  const WING = '<path class="bf-w" d="M1.5 -4C8 -26 30 -40 44 -32C52 -26 46 -10 34 -4C24 1 10 0 1.5 -1Z"/>'
    + '<path class="bf-w" d="M1.5 0C12 2 30 4 34 16C37 28 24 34 16 28C8 22 4 12 1.5 4Z"/>'
    + '<circle class="bf-s" cx="29" cy="-23" r="6.5"/><circle class="bf-e" cx="29" cy="-23" r="2.6"/>'
    + '<circle class="bf-s" cx="21" cy="17" r="4.6"/><circle class="bf-e" cx="41" cy="-29" r="1.6"/>'
    + '<circle class="bf-e" cx="45" cy="-20" r="1.5"/><circle class="bf-e" cx="39" cy="-9" r="1.4"/>';
  const butterfly = () => `<svg class="bfly" viewBox="-50 -45 100 90" aria-hidden="true" focusable="false">
    <g class="bf-r">${WING}</g><g class="bf-l"><g transform="scale(-1 1)">${WING}</g></g>
    <path class="bf-a" d="M-1 -17C-4 -26 -8 -32 -13 -37M1 -17C4 -26 8 -32 13 -37"/>
    <circle class="bf-b" cx="-13" cy="-37" r="1.9"/><circle class="bf-b" cx="13" cy="-37" r="1.9"/>
    <ellipse class="bf-b" cx="0" cy="2" rx="2.7" ry="15"/><circle class="bf-b" cx="0" cy="-15" r="3.5"/></svg>`;

  // পান: a betel leaf, tip up, the way the bride holds it at শুভদৃষ্টি.
  const paan = () => {
    const id = `pg${++uid}`;
    return `<svg class="paan-leaf" viewBox="-64 -96 128 196" aria-hidden="true" focusable="false">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#6aab3f"/><stop offset=".55" stop-color="#3f8a2c"/><stop offset="1" stop-color="#2b6621"/></linearGradient></defs>
      <path d="M0 66C-20 92 -64 84 -60 36C-56 -4 -26 -50 0 -92C26 -50 56 -4 60 36C64 84 20 92 0 66Z" fill="url(#${id})" stroke="#1f4d18" stroke-width="1.8"/>
      <path d="M0 66C0 20 0 -40 0 -86M0 40C-16 36 -34 28 -46 14M0 40C16 36 34 28 46 14M0 14C-14 8 -28 -4 -38 -18M0 14C14 8 28 -4 38 -18M0 -14C-10 -20 -20 -32 -26 -44M0 -14C10 -20 20 -32 26 -44M0 -40C-6 -46 -12 -56 -14 -64M0 -40C6 -46 12 -56 14 -64" fill="none" stroke="#c9e79a" stroke-opacity=".55" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M0 66C1 76 3 86 7 96" fill="none" stroke="#5d6b24" stroke-width="3.2" stroke-linecap="round"/>
      <ellipse cx="-22" cy="-6" rx="9" ry="34" fill="#fff" opacity=".13" transform="rotate(18 -22 -6)"/></svg>`;
  };

  // শাঁখ: the conch blown when the bride arrives.
  const conch = () => `<svg viewBox="-50 -27 100 54" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M-46 5C-36 -2 -22 -15 -6 -19C8 -23 20 -19 28 -12L34 -10L40 -8L46 -4C44 2 37 5 30 7C22 15 6 21 -8 19C-22 17 -33 11 -46 5Z"/>
    <path d="M28 -12C30 -6 30 0 28 5M34 -10C35 -6 35 -2 34 2M40 -8C41 -6 41 -4 40 -2"/>
    <path d="M-32 8C-18 12 -2 12 14 7C4 5 -14 5 -32 8Z"/>
    <path d="M-6 -19C-1 -9 1 3 -1 18M8 -21C12 -10 13 3 10 15" stroke-width="1.5"/></g></svg>`;

  // জোড়া মাছ: a pair of fish, for the Bou Bhat feast.
  const FISH = '<path d="M-26 0C-14 -13 10 -14 24 0C10 14 -14 13 -26 0Z"/><path d="M-24 0L-37 -10C-34 -3 -34 3 -37 10Z"/>'
    + '<path d="M-6 -10C-2 -17 6 -17 10 -11"/><path d="M8 -8C5 -3 5 3 8 8"/><path d="M-12 -6C-9 -3 -9 3 -12 6M-3 -7C0 -3 0 3 -3 7" stroke-width="1.3"/>';
  const fishPair = () => `<svg viewBox="-50 -50 100 100" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <circle r="46"/><circle r="40.5" stroke-dasharray="0 5.3" stroke-width="2.6"/>
    <g transform="translate(0 -13) scale(.92)">${FISH}</g><g transform="translate(0 13) scale(-.92 .92)">${FISH}</g></g>
    <circle cx="12.9" cy="-15.8" r="2" fill="currentColor"/><circle cx="-12.9" cy="10.2" r="2" fill="currentColor"/></svg>`;

  // টোপর and মুকুট: the groom's and the bride's shola-pith headgear.
  const topor = () => `<svg viewBox="-48 -86 96 160" aria-hidden="true" focusable="false">
    <path d="M-34 56C-26 20 -12 -30 0 -72C12 -30 26 20 34 56Z" fill="#fffaf0" stroke="#2b0f0c" stroke-width="2.4" stroke-linejoin="round"/>
    <g fill="none" stroke="#2b0f0c" stroke-width="1.5"><path d="M-25 30A4.2 4.2 0 0 0 -16.6 30A4.2 4.2 0 0 0 -8.2 30A4.2 4.2 0 0 0 .2 30A4.2 4.2 0 0 0 8.6 30A4.2 4.2 0 0 0 17 30A4.2 4.2 0 0 0 25.4 30"/>
    <path d="M-18 4A4.5 4.5 0 0 0 -9 4A4.5 4.5 0 0 0 0 4A4.5 4.5 0 0 0 9 4A4.5 4.5 0 0 0 18 4"/><path d="M-12 -21A4 4 0 0 0 -4 -21A4 4 0 0 0 4 -21A4 4 0 0 0 12 -21"/>
    <path d="M0 -60V-30M0 -12V-2M0 14V24" stroke-dasharray="2 3"/></g>
    <g fill="#a93226"><circle cx="-12" cy="40" r="2.2"/><circle cx="0" cy="42" r="2.2"/><circle cx="12" cy="40" r="2.2"/><circle cx="-6" cy="16" r="1.9"/><circle cx="6" cy="16" r="1.9"/><circle cx="0" cy="-8" r="1.9"/><circle cx="0" cy="-40" r="2"/></g>
    <path d="M-38 57C-14 66 14 66 38 57L36 45C12 53 -12 53 -36 45Z" fill="#d6a24a" stroke="#2b0f0c" stroke-width="2"/>
    <path d="M-36 50C-44 56 -45 64 -40 70M36 50C44 56 45 64 40 70" fill="none" stroke="#2b0f0c" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="-40" cy="71" r="3" fill="#a93226"/><circle cx="40" cy="71" r="3" fill="#a93226"/>
    <circle cy="-76" r="5" fill="#a93226" stroke="#2b0f0c" stroke-width="1.8"/></svg>`;

  const mukut = () => `<svg viewBox="-60 -50 120 90" aria-hidden="true" focusable="false">
    <path d="M-54 26L-50 -2C-48 -9 -42 -9 -40 -2L-34 12L-26 -18C-24 -26 -18 -26 -16 -18L-9 6L-4 -34C-2 -43 2 -43 4 -34L9 6L16 -18C18 -26 24 -26 26 -18L34 12L40 -2C42 -9 48 -9 50 -2L54 26C20 35 -20 35 -54 26Z" fill="#fffaf0" stroke="#2b0f0c" stroke-width="2.4" stroke-linejoin="round"/>
    <g fill="none" stroke="#2b0f0c" stroke-width="1.4"><path d="M-44 14A4 4 0 0 1 -36 14M-22 2A4 4 0 0 1 -14 2M-4 -8A4 4 0 0 1 4 -8M14 2A4 4 0 0 1 22 2M36 14A4 4 0 0 1 44 14"/></g>
    <g fill="#a93226"><circle cx="-40" cy="7" r="1.9"/><circle cx="-18" cy="-5" r="1.9"/><circle cx="0" cy="-16" r="2.1"/><circle cx="18" cy="-5" r="1.9"/><circle cx="40" cy="7" r="1.9"/></g>
    <path d="M-54 26C-20 35 20 35 54 26L52 15C18 24 -18 24 -52 15Z" fill="#a93226" stroke="#2b0f0c" stroke-width="2"/>
    <g fill="#d6a24a" stroke="#2b0f0c" stroke-width="1.6"><circle cx="-45" cy="-5" r="3.4"/><circle cx="-21" cy="-21" r="3.4"/><circle cx="0" cy="-38" r="3.8"/><circle cx="21" cy="-21" r="3.4"/><circle cx="45" cy="-5" r="3.4"/></g></svg>`;

  // আলতা: the bride's red footprint (a right foot; mirror it for the left).
  const foot = () => `<svg viewBox="0 0 60 120" aria-hidden="true" focusable="false"><g fill="currentColor">
    <path d="M14 32C20 26 34 24 44 27C54 30 57 40 54 52C51 64 47 74 47 86C47 102 42 116 31 117C19 118 14 106 15 96C16 88 22 82 24 74C26 66 18 60 11 54C5 48 7 37 14 32Z"/>
    <ellipse cx="17" cy="17" rx="7.5" ry="9.5"/><ellipse cx="30" cy="11" rx="5" ry="6.5"/><ellipse cx="40" cy="12" rx="4.5" ry="5.8"/><ellipse cx="48" cy="16.5" rx="4" ry="5"/><ellipse cx="54" cy="23" rx="3.4" ry="4.2"/></g></svg>`;

  // The wax-style seal that holds the gatefold card shut.
  const seal = () => `<svg class="seal-svg" viewBox="-60 -60 120 120" aria-hidden="true" focusable="false">
    <path d="${scallopD(22, 52)}Z" fill="#d6a24a" stroke="#2b0f0c" stroke-width="1.6"/>
    <circle r="45" fill="none" stroke="#2b0f0c" stroke-width="1.4"/>
    <circle r="40" fill="none" stroke="#2b0f0c" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="0 5.24"/>
    <g font-family="Galada, serif" text-anchor="middle" fill="#2b0f0c"><text x="-18" y="13" font-size="33">ম</text><text x="19" y="13" font-size="33">স</text></g>
    <text x="0" y="6" text-anchor="middle" font-size="15" fill="#a93226">✦</text></svg>`;

  // A rubber stamp with its text running round the rim.
  const stamp = (ring, centre) => {
    const id = `st${++uid}`;
    return `<svg viewBox="-50 -50 100 100" aria-hidden="true" focusable="false"><defs><path id="${id}" d="M-39.5 0A39.5 39.5 0 1 1 39.5 0A39.5 39.5 0 1 1 -39.5 0"/></defs>
      <circle r="47" fill="none" stroke="currentColor" stroke-width="3"/><circle r="32" fill="none" stroke="currentColor" stroke-width="1.6"/>
      <text font-family="Jost, sans-serif" font-weight="600" font-size="9" fill="currentColor"><textPath href="#${id}" textLength="238" lengthAdjust="spacing">${ring}</textPath></text>
      <text y="6" text-anchor="middle" font-family="Galada, serif" font-size="17" fill="currentColor">${centre}</text></svg>`;
  };

  const MOTIFS = {
    mandala: () => toSVG(MANDALA),
    corner: () => toSVG(CORNER, '0 0 100 100', 'alp-corner'),
    ganesh, butterfly, paan, conch, 'fish-pair': fishPair, topor, mukut, foot, seal,
    'stamp-biye': () => stamp('YOU’RE INVITED ✦ YOU’RE INVITED ✦ ', 'আমন্ত্রিত'),
    'stamp-boubhat': () => stamp('WITH LOVE ✦ WITH LOVE ✦ WITH LOVE ✦ ', 'নিমন্ত্রিত'),
  };

  // Fill every [data-alpona="name"] placeholder under `root`.
  function mount(root = document) {
    root.querySelectorAll('[data-alpona]').forEach(el => {
      const make = MOTIFS[el.dataset.alpona];
      if (make && !el.firstElementChild) el.innerHTML = make();
    });
  }

  return { mount, paint, foot, MANDALA, GANESH };
})();
