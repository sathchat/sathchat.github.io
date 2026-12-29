/*
  Daily theme engine
  ------------------
  Every page gets a palette generated from (date, theme spec).
  Same date + same spec  -> same palette for every visitor.
  Different day          -> different palette, always inside the spec's bounds.

  The formula
    1. dayIndex = whole days since 1970-01-01 (visitor's local date)
    2. baseHue  = (dayIndex * 137.508 + spec.hueOffset) mod 360
                  137.508° is the golden angle, so consecutive days land far apart
                  and the hues never settle into a visible cycle.
    3. Every color role (paper, ink, accent, ...) picks lightness L and chroma C
       from its own [min, max] range using a PRNG seeded by date + spec name.
       Colors are built in OKLCH, so equal L steps look equally light.
    4. Guards run after generation:
         - gamut: chroma is reduced until the color fits in sRGB
         - contrast: foreground lightness is pushed away from the background until
           WCAG ratios pass (ink 7:1, muted/accent 4.5:1, button text 4.5:1)
    5. Typography axes (width, weight) also vary daily inside the spec's bounds.

  Adding a project style: add an entry to SPECS below, then set
  <html data-theme="your-key"> on that project's pages. See README.md.

  Preview any day: add ?theme-date=2027-03-14 to a URL.
*/
(function (root) {
  'use strict';

  // ---------- Theme specs (edit these to change the bounds) ----------
  // Role hue: 'base' = today's hue, [lo, hi] = fixed hue range, {shift:[lo,hi]} = base + offset
  var SPECS = {
    site: {
      label: 'Site',
      hueOffset: 0,
      // Olive/khaki band reads muddy at high chroma; cap it.
      chromaCaps: [{ from: 85, to: 130, max: 0.1 }],
      fonts: {
        display: "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif",
        body: "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif",
        wdth: [80, 100],
        wght: [560, 720]
      },
      light: {
        paper:   { h: 'base', L: [0.968, 0.982], C: [0.006, 0.016] },
        surface: { h: 'base', L: [0.990, 0.997], C: [0.002, 0.006] },
        wash:    { h: 'base', L: [0.935, 0.952], C: [0.018, 0.032] },
        line:    { h: 'base', L: [0.875, 0.905], C: [0.010, 0.022] },
        ink:     { h: 'base', L: [0.17, 0.23],   C: [0.012, 0.030] },
        muted:   { h: 'base', L: [0.47, 0.52],   C: [0.015, 0.035] },
        accent:  { h: 'base', L: [0.40, 0.50],   C: [0.09, 0.15] },
        accent2: { h: { shift: [150, 210] }, L: [0.58, 0.70], C: [0.07, 0.12] }
      },
      dark: {
        paper:   { h: 'base', L: [0.17, 0.20],   C: [0.008, 0.018] },
        surface: { h: 'base', L: [0.21, 0.235],  C: [0.010, 0.020] },
        wash:    { h: 'base', L: [0.245, 0.27],  C: [0.020, 0.035] },
        line:    { h: 'base', L: [0.31, 0.345],  C: [0.012, 0.024] },
        ink:     { h: 'base', L: [0.93, 0.96],   C: [0.006, 0.018] },
        muted:   { h: 'base', L: [0.70, 0.75],   C: [0.015, 0.030] },
        accent:  { h: 'base', L: [0.72, 0.80],   C: [0.09, 0.14] },
        accent2: { h: { shift: [150, 210] }, L: [0.58, 0.68], C: [0.07, 0.12] }
      }
    },

    // NBA Market Lab: hardwood floor + arena navy, accent = "today's team paint" (the key).
    nba: {
      label: 'NBA Market Lab',
      hueOffset: 47,
      chromaCaps: [{ from: 85, to: 130, max: 0.12 }],
      fonts: {
        display: "'Barlow Condensed', 'Arial Narrow', sans-serif",
        body: "'Barlow', ui-sans-serif, system-ui, sans-serif",
        wdth: [100, 100],
        wght: [650, 800]
      },
      light: {
        paper:   { h: [74, 84],   L: [0.905, 0.925], C: [0.045, 0.060] },
        surface: { h: [76, 86],   L: [0.955, 0.970], C: [0.018, 0.028] },
        wash:    { h: [74, 84],   L: [0.945, 0.960], C: [0.025, 0.040] },
        line:    { h: [70, 80],   L: [0.800, 0.840], C: [0.040, 0.060] },
        ink:     { h: [245, 262], L: [0.20, 0.25],   C: [0.040, 0.070] },
        muted:   { h: [240, 260], L: [0.40, 0.45],   C: [0.030, 0.050] },
        accent:  { h: 'base',     L: [0.42, 0.50],   C: [0.11, 0.17] },
        accent2: { h: { shift: [150, 210] }, L: [0.55, 0.65], C: [0.10, 0.15] }
      },
      dark: {
        paper:   { h: [55, 70],   L: [0.20, 0.23],   C: [0.025, 0.035] },
        surface: { h: [55, 70],   L: [0.245, 0.27],  C: [0.025, 0.035] },
        wash:    { h: 'base',     L: [0.27, 0.30],   C: [0.030, 0.050] },
        line:    { h: [55, 70],   L: [0.34, 0.37],   C: [0.030, 0.045] },
        ink:     { h: [70, 85],   L: [0.93, 0.96],   C: [0.010, 0.020] },
        muted:   { h: [70, 85],   L: [0.72, 0.77],   C: [0.015, 0.030] },
        accent:  { h: 'base',     L: [0.72, 0.80],   C: [0.11, 0.16] },
        accent2: { h: { shift: [150, 210] }, L: [0.60, 0.70], C: [0.10, 0.14] }
      }
    },

    // Job Search: money green. Ledger paper with a green tint, deep green-black ink, a
    // banknote-green accent that drifts a little each day, and a gold second accent (coins).
    // Dark mode is a dollar-bill night: deep green paper, pale mint ink.
    jobs: {
      label: 'Job Search',
      hueOffset: 113,
      chromaCaps: [{ from: 85, to: 130, max: 0.11 }],
      fonts: {
        display: "'Archivo', ui-sans-serif, system-ui, sans-serif",
        body: "'Archivo', ui-sans-serif, system-ui, sans-serif",
        wdth: [88, 108],
        wght: [620, 780]
      },
      light: {
        paper:   { h: [145, 165], L: [0.960, 0.975], C: [0.014, 0.024] },
        surface: { h: [145, 165], L: [0.988, 0.996], C: [0.004, 0.010] },
        wash:    { h: [145, 165], L: [0.930, 0.948], C: [0.024, 0.038] },
        line:    { h: [145, 165], L: [0.850, 0.880], C: [0.026, 0.042] },
        ink:     { h: [160, 180], L: [0.20, 0.25],   C: [0.030, 0.050] },
        muted:   { h: [160, 185], L: [0.45, 0.50],   C: [0.020, 0.040] },
        accent:  { h: [138, 160], L: [0.42, 0.50],   C: [0.10, 0.15] },
        accent2: { h: [70, 90],   L: [0.58, 0.66],   C: [0.09, 0.12] }
      },
      dark: {
        paper:   { h: [155, 175], L: [0.17, 0.20],   C: [0.018, 0.030] },
        surface: { h: [155, 175], L: [0.21, 0.235],  C: [0.020, 0.032] },
        wash:    { h: [150, 170], L: [0.245, 0.27],  C: [0.026, 0.040] },
        line:    { h: [150, 170], L: [0.31, 0.345],  C: [0.022, 0.036] },
        ink:     { h: [140, 165], L: [0.93, 0.96],   C: [0.010, 0.022] },
        muted:   { h: [145, 170], L: [0.70, 0.75],   C: [0.016, 0.032] },
        accent:  { h: [138, 160], L: [0.72, 0.80],   C: [0.11, 0.16] },
        accent2: { h: [70, 90],   L: [0.72, 0.80],   C: [0.09, 0.12] }
      }
    },

    // Music software: a faint plum studio tint. Three meters (low, mid, high) carry the color:
    // the accent follows the daily hue and the other two sit a third of the wheel away.
    music: {
      label: 'AI Music Software',
      hueOffset: 159,
      chromaCaps: [{ from: 85, to: 130, max: 0.11 }],
      fonts: {
        display: "'Archivo', ui-sans-serif, system-ui, sans-serif",
        body: "'Archivo', ui-sans-serif, system-ui, sans-serif",
        wdth: [70, 82],
        wght: [660, 800]
      },
      light: {
        paper:   { h: [325, 350], L: [0.958, 0.972], C: [0.006, 0.014] },
        surface: { h: [325, 350], L: [0.986, 0.995], C: [0.002, 0.006] },
        wash:    { h: [325, 350], L: [0.928, 0.946], C: [0.012, 0.022] },
        line:    { h: [325, 350], L: [0.850, 0.880], C: [0.012, 0.022] },
        ink:     { h: [320, 345], L: [0.18, 0.23],   C: [0.020, 0.040] },
        muted:   { h: [320, 345], L: [0.44, 0.49],   C: [0.018, 0.035] },
        accent:  { h: 'base',     L: [0.42, 0.52],   C: [0.11, 0.17] },
        accent2: { h: { shift: [110, 130] }, L: [0.58, 0.68], C: [0.10, 0.15] },
        accent3: { h: { shift: [230, 250] }, L: [0.58, 0.68], C: [0.10, 0.15] }
      },
      dark: {
        paper:   { h: [325, 350], L: [0.175, 0.205], C: [0.010, 0.020] },
        surface: { h: [325, 350], L: [0.22, 0.245],  C: [0.012, 0.022] },
        wash:    { h: [325, 350], L: [0.255, 0.285], C: [0.016, 0.028] },
        line:    { h: [325, 350], L: [0.32, 0.36],   C: [0.014, 0.026] },
        ink:     { h: [325, 350], L: [0.93, 0.96],   C: [0.006, 0.014] },
        muted:   { h: [325, 350], L: [0.70, 0.75],   C: [0.014, 0.028] },
        accent:  { h: 'base',     L: [0.73, 0.81],   C: [0.12, 0.18] },
        accent2: { h: { shift: [110, 130] }, L: [0.66, 0.74], C: [0.11, 0.16] },
        accent3: { h: { shift: [230, 250] }, L: [0.66, 0.74], C: [0.11, 0.16] }
      }
    },

    // Letterboxd Recs: blue-leaning slate (never a true neutral gray) with three "dots":
    // orange, green and blue hue bands. Each day one band leads (accent), the other two
    // fill accent-2 and accent-3, so the trio is always present and never the same order.
    letterboxd: {
      label: 'Letterboxd Recs',
      hueOffset: 211,
      fonts: {
        display: "'Archivo', ui-sans-serif, system-ui, sans-serif",
        body: "'Archivo', ui-sans-serif, system-ui, sans-serif",
        wdth: [96, 118],
        wght: [640, 800]
      },
      light: {
        paper:   { h: [240, 262], L: [0.955, 0.970], C: [0.006, 0.014] },
        surface: { h: [240, 262], L: [0.985, 0.995], C: [0.002, 0.006] },
        wash:    { h: [240, 262], L: [0.925, 0.945], C: [0.012, 0.024] },
        line:    { h: [240, 262], L: [0.850, 0.880], C: [0.012, 0.022] },
        ink:     { h: [245, 262], L: [0.17, 0.22],   C: [0.020, 0.035] },
        muted:   { h: [245, 262], L: [0.43, 0.48],   C: [0.020, 0.040] },
        accent:  { h: { bands: 'dots' },                     L: [0.46, 0.54], C: [0.13, 0.19] },
        accent2: { h: { bands: 'dots', avoid: ['accent'] },  L: [0.58, 0.68], C: [0.11, 0.16] },
        accent3: { h: { bands: 'dots', avoid: ['accent', 'accent2'] }, L: [0.58, 0.68], C: [0.11, 0.16] }
      },
      dark: {
        paper:   { h: [240, 262], L: [0.18, 0.21],   C: [0.010, 0.018] },
        surface: { h: [240, 262], L: [0.23, 0.26],   C: [0.012, 0.022] },
        wash:    { h: [240, 262], L: [0.27, 0.30],   C: [0.015, 0.025] },
        line:    { h: [240, 262], L: [0.33, 0.37],   C: [0.015, 0.025] },
        ink:     { h: [240, 262], L: [0.93, 0.96],   C: [0.006, 0.014] },
        muted:   { h: [240, 262], L: [0.70, 0.75],   C: [0.015, 0.030] },
        accent:  { h: { bands: 'dots' },                     L: [0.74, 0.82], C: [0.15, 0.22] },
        accent2: { h: { bands: 'dots', avoid: ['accent'] },  L: [0.66, 0.74], C: [0.12, 0.18] },
        accent3: { h: { bands: 'dots', avoid: ['accent', 'accent2'] }, L: [0.66, 0.74], C: [0.12, 0.18] }
      }
    }
  };

  // Named hue bands a role can draw from: { bands: 'dots' } picks one band for the day,
  // { bands: 'dots', avoid: ['accent'] } picks a band those roles are not already using.
  var BANDS = {
    dots: [[48, 62], [142, 156], [226, 240]]   // orange, green, blue (OKLCH hue degrees)
  };

  // Minimum WCAG contrast ratios: [foreground, background, ratio]
  var RULES = [
    ['ink', 'paper', 7], ['ink', 'surface', 7], ['ink', 'wash', 7],
    ['muted', 'paper', 4.5], ['muted', 'surface', 4.5],
    ['accent', 'paper', 4.5], ['accent', 'surface', 4.5], ['accent', 'wash', 4.5]
  ];

  // ---------- Seeded randomness ----------
  function hashString(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(rand, range) {
    return Array.isArray(range) ? range[0] + (range[1] - range[0]) * rand() : range;
  }

  // ---------- Color math (OKLCH -> sRGB) ----------
  function oklchToLinear(L, C, h) {
    var hr = h * Math.PI / 180, a = C * Math.cos(hr), b = C * Math.sin(hr);
    var l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    var m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    var s_ = L - 0.0894841775 * a - 1.2914855480 * b;
    var l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ];
  }
  function inGamut(lin) {
    return lin.every(function (v) { return v >= -0.0005 && v <= 1.0005; });
  }
  function encode(v) {
    v = Math.min(1, Math.max(0, v));
    return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  }
  function luminance(lin) {
    var c = lin.map(function (v) { return Math.min(1, Math.max(0, v)); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var la = luminance(oklchToLinear(a.L, a.C, a.h)), lb = luminance(oklchToLinear(b.L, b.C, b.h));
    var hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  function fitGamut(c) {
    while (c.C > 0 && !inGamut(oklchToLinear(c.L, c.C, c.h))) c.C = Math.max(0, c.C - 0.002);
    return c;
  }
  function toHex(c) {
    return '#' + oklchToLinear(c.L, c.C, c.h).map(function (v) {
      var n = Math.round(encode(v) * 255);
      return (n < 16 ? '0' : '') + n.toString(16);
    }).join('');
  }

  // ---------- Dates ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function localDateString(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dayIndex(dateStr) {
    var p = dateStr.split('-').map(Number);
    return Math.floor(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
  }
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1]-1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1]-1 && d.getUTCDate() === p[2];
  }
  function today() {
    try {
      var q = new URLSearchParams(root.location.search).get('theme-date');
      if (validDate(q)) return q;
    } catch (e) { /* not in a browser */ }
    return localDateString(new Date());
  }

  // ---------- Generator ----------
  function generate(specName, dateStr, mode) {
    var spec = SPECS[specName] || SPECS.site;
    dateStr = validDate(dateStr) ? dateStr : today();
    mode = mode === 'dark' && spec.dark ? 'dark' : 'light';
    var rand = mulberry32(hashString(dateStr + ':' + specName));
    var baseHue = ((dayIndex(dateStr) * 137.508 + spec.hueOffset) % 360 + 360) % 360;
    var roles = spec[mode], out = {};

    Object.keys(roles).forEach(function (name) {
      var r = roles[name], h;
      if (r.h === 'base') h = baseHue;
      else if (Array.isArray(r.h)) h = pick(rand, r.h);
      else if (r.h.bands) {
        var all = BANDS[r.h.bands] || [], taken = (r.h.avoid || []).map(function (k) { return out[k] ? out[k].h : -1; });
        var free = all.filter(function (b) { return !taken.some(function (t) { return t >= b[0] && t <= b[1]; }); });
        if (!free.length) free = all;
        h = pick(rand, free[Math.floor(rand() * free.length)]);
      }
      else h = (baseHue + pick(rand, r.h.shift)) % 360;
      var C = pick(rand, r.C);
      (spec.chromaCaps || []).forEach(function (cap) {
        if (h >= cap.from && h <= cap.to) C = Math.min(C, cap.max);
      });
      out[name] = fitGamut({ L: pick(rand, r.L), C: C, h: h });
    });

    // Contrast guard: push foreground lightness away from its background.
    var dir = mode === 'light' ? -1 : 1;
    for (var pass = 0; pass < 3; pass++) {
      RULES.forEach(function (rule) {
        var fg = out[rule[0]], bg = out[rule[1]], guard = 0;
        while (contrast(fg, bg) < rule[2] && guard++ < 80) {
          fg.L = Math.min(0.99, Math.max(0.02, fg.L + dir * 0.01));
          fitGamut(fg);
        }
      });
    }

    // Text on accent buttons: surface in light mode, paper in dark mode. Darken/lighten accent until it passes.
    var onAccent = mode === 'light' ? out.surface : out.paper, g = 0;
    while (contrast(onAccent, out.accent) < 4.5 && g++ < 80) { out.accent.L += dir * 0.01; fitGamut(out.accent); }
    var strong = fitGamut({ L: out.accent.L + dir * 0.07, C: out.accent.C, h: out.accent.h });

    var f = spec.fonts;
    var palette = {
      paper: toHex(out.paper), surface: toHex(out.surface), wash: toHex(out.wash), line: toHex(out.line),
      ink: toHex(out.ink), muted: toHex(out.muted), accent: toHex(out.accent), 'accent-strong': toHex(strong),
      'on-accent': toHex(onAccent), 'accent-2': toHex(out.accent2)
    };
    // Extra roles a spec declares (e.g. accent3) are exposed too, as --accent-3.
    Object.keys(out).forEach(function (k) {
      var css = k.replace(/(\d+)$/, '-$1');
      if (!(css in palette)) palette[css] = toHex(out[k]);
    });
    return {
      spec: specName, label: spec.label, date: dateStr, mode: mode, hue: Math.round(baseHue),
      palette: palette, oklch: out,
      fonts: { display: f.display, body: f.body, wdth: Math.round(pick(rand, f.wdth)), wght: Math.round(pick(rand, f.wght)) },
      contrast: {
        inkOnPaper: contrast(out.ink, out.paper), mutedOnPaper: contrast(out.muted, out.paper),
        accentOnPaper: contrast(out.accent, out.paper), onAccent: contrast(onAccent, out.accent)
      }
    };
  }

  // ---------- Applying to the page ----------
  function apply(specName, el, dateStr, mode) {
    var t = generate(specName, dateStr, mode);
    var s = el.style;
    Object.keys(t.palette).forEach(function (k) { s.setProperty('--' + k, t.palette[k]); });
    s.setProperty('--font-display', t.fonts.display);
    s.setProperty('--font-body', t.fonts.body);
    s.setProperty('--display-wdth', t.fonts.wdth);
    s.setProperty('--display-wght', t.fonts.wght);
    return t;
  }

  function prefersDark() {
    try { return root.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return false; }
  }

  var API = {
    SPECS: SPECS, RULES: RULES, generate: generate, apply: apply, today: today,
    contrast: contrast, toHex: toHex, dayIndex: dayIndex, localDateString: localDateString,
    current: null,
    // Re-theme the page (used by the colophon preview and the dark-mode listener).
    applyPage: function (dateStr) {
      var html = root.document.documentElement;
      var spec = html.getAttribute('data-theme') || 'site';
      API.current = apply(spec, html, dateStr || today(), prefersDark() ? 'dark' : 'light');
      html.setAttribute('data-mode', API.current.mode);
      // Scoped previews, e.g. project rows on the projects index wearing their own style.
      root.document.querySelectorAll('[data-theme-scope]').forEach(function (node) {
        var t = apply(node.getAttribute('data-theme-scope'), node, API.current.date, API.current.mode);
        node.setAttribute('data-mode', t.mode);
      });
      root.dispatchEvent(new CustomEvent('themechange', { detail: API.current }));
      return API.current;
    }
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }
  root.Theme = API;

  // Runs synchronously in <head>, so the page never flashes unthemed colors.
  API.applyPage();
  function updateThemeDetails() {
    var t = API.current, c = t.palette;
    var link = root.document.querySelector('link[rel="icon"]') || root.document.createElement('link');
    link.rel = 'icon';
    link.href = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="' + c.accent + '"/><text x="32" y="43" font-family="system-ui,sans-serif" font-size="30" font-weight="800" text-anchor="middle" fill="' + c['on-accent'] + '">SC</text></svg>');
    if (!link.parentNode) root.document.head.appendChild(link);
    var d = new Date(t.date + 'T12:00:00');
    root.document.querySelectorAll('[data-theme-readout]').forEach(function (node) {
      node.textContent = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', hue ' + t.hue + '°';
    });
    root.document.querySelectorAll('[data-theme-kind]').forEach(function (node) {
      node.textContent = t.date === localDateString(new Date()) ? 'Today’s colors' : 'Previewed colors';
    });
  }
  root.document.addEventListener('DOMContentLoaded', function () {
    root.addEventListener('themechange', updateThemeDetails);
    API.applyPage(API.current.date);
  });
  // A tab left open overnight should not keep yesterday's palette.
  root.setInterval(function () {
    var live = today();
    if (API.current && API.current.date !== live && !root.location.pathname.endsWith('/colophon/')) API.applyPage(live);
  }, 60000);
  try {
    root.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { API.applyPage(API.current.date); });
  } catch (e) { /* old Safari */ }
})(typeof window !== 'undefined' ? window : globalThis);
