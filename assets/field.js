/*
  Masthead art. Every page has <div class="field" data-art="..."><canvas></canvas></div>.
  One shared loop (resize, pause offscreen, reduced motion, theme colors);
  each project can register its own art with Field.register(name, factory).

    factory(ctx, api) returns { resize(w, h), draw(dt, t) -> boolean keepAnimating, pointer(p), tap(x, y) }

  Colors come from the element's CSS custom properties, so art always matches today's theme.
*/
(function () {
  'use strict';
  var ARTS = {};
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function seeded(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    var a = h >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hexToRgb(hex) {
    hex = (hex || '#000000').trim().replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function mix(a, b, t) { return [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * t); }); }

  function mount(el) {
    var canvas = el.querySelector('canvas');
    var factory = ARTS[el.getAttribute('data-art')];
    if (!canvas || !factory) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var host = el.closest('.masthead') || el;
    var api = {
      colors: {}, rgba: rgba, mix: mix, reduced: reduced,
      rand: seeded((window.Theme ? Theme.current.date : 'x') + ':' + el.getAttribute('data-art'))
    };
    function readColors() {
      var cs = getComputedStyle(el);
      ['ink', 'muted', 'accent', 'accent-2', 'paper', 'line'].forEach(function (k) {
        api.colors[k] = hexToRgb(cs.getPropertyValue('--' + k));
      });
    }
    readColors();
    var art = factory(ctx, api);
    var w = 0, h = 0, raf = 0, last = 0, elapsed = 0, visible = true;
    var paused = reduced, activeDate = window.Theme ? Theme.current.date : '';
    var toggle = host.querySelector('[data-field-toggle]');
    function sizeArt() {
      var r = el.getBoundingClientRect(); w = r.width; h = r.height;
      var d = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(w * d)); canvas.height = Math.max(1, Math.round(h * d));
      ctx.setTransform(d, 0, 0, d, 0, 0);
      art.resize(w, h);
    }
    function render(dt) {
      elapsed += dt;
      ctx.clearRect(0, 0, w, h);
      return art.draw(dt, elapsed);
    }
    function frame(now) {
      raf = 0;
      var dt = Math.min(36, Math.max(0, now - (last || now))); last = now;
      var more = render(api.reduced ? 0 : dt);
      if (more && visible && !paused && !api.reduced) raf = requestAnimationFrame(frame);
      else last = 0;
    }
    function kick(force) {
      if (!raf && visible && (force || !paused)) raf = requestAnimationFrame(frame);
    }
    function resize() { sizeArt(); kick(true); }
    if (toggle) {
      function updateButton() {
        toggle.textContent = paused ? 'Play motion' : 'Pause motion';
        toggle.setAttribute('aria-pressed', String(paused));
        toggle.setAttribute('aria-label', paused ? 'Play animated geometry' : 'Pause animated geometry');
      }
      updateButton();
      toggle.addEventListener('click', function () {
        paused = !paused;
        // Respect reduced motion by default, but allow an explicit opt-in.
        if (!paused) api.reduced = false;
        if (paused && raf) { cancelAnimationFrame(raf); raf = 0; }
        last = 0; updateButton(); if (!paused) kick();
      });
    }
    function pos(e) { var r = el.getBoundingClientRect(); return { x: e.clientX-r.left, y: e.clientY-r.top }; }
    host.addEventListener('pointermove', function (e) {
      var xy = pos(e); art.pointer({ x: xy.x, y: xy.y, active: true, pressed: e.buttons === 1, time: e.timeStamp });
      kick();
    }, { passive: true });
    host.addEventListener('pointerleave', function () { art.pointer({active:false}); kick(); });
    host.addEventListener('pointerup', function (e) { var xy=pos(e); art.pointer({x:xy.x,y:xy.y,active:true,pressed:false,time:e.timeStamp});kick(); });
    host.addEventListener('pointercancel', function () { art.pointer({active:false});kick(); });
    host.addEventListener('pointerdown', function (e) {
      if (e.target.closest('a, button, input, select')) return;
      var xy=pos(e);
      art.pointer({x:xy.x,y:xy.y,active:true,pressed:true,time:e.timeStamp});
      if (art.tap) art.tap(xy.x,xy.y);
      if (window.CustomEvent) window.dispatchEvent(new CustomEvent('geometrygesture', {detail:{type:'ripple',x:xy.x,y:xy.y}}));
      kick();
    });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(el);
    else window.addEventListener('resize', resize);
    if (typeof IntersectionObserver !== 'undefined') new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (!visible && raf) { cancelAnimationFrame(raf); raf=0; last=0; }
      if (visible) kick(true);
    }).observe(el);
    window.addEventListener('visibilitychange', function () {
      if (document.hidden && raf) { cancelAnimationFrame(raf); raf=0; last=0; }
      else if (!document.hidden) kick(true);
    });
    window.addEventListener('themechange', function () {
      readColors();
      // The palette AND the geometry seed change when previewing a new date.
      var nextDate = window.Theme ? Theme.current.date : '';
      if (nextDate !== activeDate) {
        activeDate = nextDate;
        api.rand = seeded(nextDate + ':' + el.getAttribute('data-art'));
        art = factory(ctx, api); art.resize(w, h);
      }
      kick(true);
    });
    sizeArt();kick(true);
  }

  // ---------- Site art: playful kinetic geometry with a subtle idle state ----------
  ARTS.flow = function (ctx, api) {
    var R = api.rand;
    var spacing = 27 + Math.floor(R() * 6);
    var fx = .008 + R() * .010, fy = .009 + R() * .010;
    var bias = R() * Math.PI * 2, pts = [], ripples = [], trail = [];
    var w = 0, h = 0;
    var p = {active:false,pressed:false,x:-2000,y:-2000,vx:0,vy:0,speed:0,time:0};
    var motion = 0;
    function clamp(n,lo,hi){ return Math.max(lo,Math.min(hi,n)); }
    function ease(a,b,f){ return a+(b-a)*f; }
    function addRipple(x,y,strength){
      ripples.push({x:x,y:y,r:0,strength:strength});
      if(ripples.length>6)ripples.shift();
    }
    return {
      resize: function (W,H) {
        w=W;h=H;pts=[];
        for(var y=spacing/2;y<h;y+=spacing)for(var x=spacing/2;x<w;x+=spacing){
          var ph=Math.sin(x*.017+y*.026)+R()*1.7;
          pts.push({x:x,y:y,dx:0,dy:0,vx:0,vy:0,angle:bias,energy:0,phase:ph});
        }
      },
      pointer: function (np) {
        if(!np.active){p.active=false;p.pressed=false;p.speed=0;return;}
        var delta=np.time-p.time;
        if(p.active && delta>0 && delta<280){
          var vx=clamp((np.x-p.x)/delta,-5,5),vy=clamp((np.y-p.y)/delta,-5,5);
          p.vx=ease(p.vx,vx,.45);p.vy=ease(p.vy,vy,.45);
          p.speed=clamp(Math.hypot(p.vx,p.vy)/1.5,0,1.8);
          var dist=Math.hypot(np.x-p.x,np.y-p.y);
          if(dist>10){trail.push({x:np.x,y:np.y,life:1,vx:p.vx,vy:p.vy});if(trail.length>32)trail.shift();}
          // Fast swipes fling a visible wave across nearby strokes.
          if(p.speed>.95 && dist>27 && motion>180) { addRipple(np.x,np.y,Math.min(.7,p.speed*.25));motion=0; }
        } else {p.vx=0;p.vy=0;p.speed=0;}
        p.x=np.x;p.y=np.y;p.time=np.time;p.active=true;p.pressed=!!np.pressed;
      },
      tap: function (x,y) {addRipple(x,y,1.5);},
      draw: function (dt,t) {
        var factor=api.reduced?0:Math.min(1.8,dt/16.667);
        var ink=api.colors.ink,accent=api.colors.accent,second=api.colors['accent-2'];
        motion+=dt;
        var now=t*.001;
        var radius=p.pressed?205:165;
        for(var k=ripples.length-1;k>=0;k--){
          var rr=ripples[k];rr.r+=dt*.62;rr.strength*=Math.pow(.993,factor);
          if(rr.r>Math.max(w,h)*1.4 || rr.strength<.06)ripples.splice(k,1);
        }
        for(var j=trail.length-1;j>=0;j--){
          trail[j].life-=dt*.0017;
          if(trail[j].life<=0)trail.splice(j,1);
        }
        // A soft halo makes the active cursor easy to find even between strokes.
        if(p.active && !api.reduced){
          var halo=ctx.createRadialGradient(p.x,p.y,10,p.x,p.y,radius*1.25);
          halo.addColorStop(0,api.rgba(accent,p.pressed?.115:.075));
          halo.addColorStop(1,api.rgba(accent,0));
          ctx.fillStyle=halo;ctx.fillRect(p.x-radius*1.25,p.y-radius*1.25,radius*2.5,radius*2.5);
        }
        for(var i=0;i<pts.length;i++){
          var q=pts[i], x=q.x+q.dx,y=q.y+q.dy, px=p.x-x,py=p.y-y;
          var dist2=px*px+py*py, dist=Math.sqrt(dist2)+.0001;
          var near=p.active?Math.exp(-dist2/(2*radius*radius)):0;
          var push=0, twist=0;
          for(var ri=0;ri<ripples.length;ri++){
            var ripple=ripples[ri],rd=Math.abs(Math.hypot(x-ripple.x,y-ripple.y)-ripple.r);
            var wave=Math.exp(-(rd*rd)/(2*24*24))*ripple.strength;
            push+=wave;twist+=wave*(Math.sin(now*2+q.phase)*1.3);
          }
          var idle=bias+Math.sin(q.x*fx+q.y*fy+now*.37+q.phase)*.58;
          var tangent=Math.atan2(py,px)+Math.PI/2;
          var attraction=near*(p.pressed?1.4:.8);
          var dynamic=near*clamp(p.speed,0,1.8)*2;
          var aim=idle+Math.sin(tangent-idle)*attraction + dynamic*Math.cos(tangent-idle)+twist;
          var turn=Math.atan2(Math.sin(aim-q.angle),Math.cos(aim-q.angle));
          q.angle+=turn*(api.reduced?1:Math.min(.42,.09*factor+.015));
          var force=(p.pressed?-2.4:1.4)*near+push*2.5;
          var dirx=px/dist,diry=py/dist;
          var wx=(p.vx*.85+dirx*force)*near+dirx*push*2.2;
          var wy=(p.vy*.85+diry*force)*near+diry*push*2.2;
          q.vx=(q.vx+wx*factor-q.dx*.035*factor)*Math.pow(.85,factor);
          q.vy=(q.vy+wy*factor-q.dy*.035*factor)*Math.pow(.85,factor);
          q.dx=clamp(q.dx+q.vx*factor,-39,39);
          q.dy=clamp(q.dy+q.vy*factor,-39,39);
          var brightness=clamp(near*(.75+p.speed*.75)+push*.95,0,1.9);
          q.energy=ease(q.energy,brightness,api.reduced?1:Math.min(1,.17*factor));
          var len=7+q.energy*16+Math.sin(now*.85+q.phase)*1.5;
          var cx=Math.cos(q.angle)*len/2,cy=Math.sin(q.angle)*len/2;
          var color=api.mix(ink,accent,clamp(q.energy*.75,0,1));
          ctx.strokeStyle=api.rgba(color,clamp(.14+q.energy*.53,.08,.96));
          ctx.lineWidth=1.05+Math.min(1.9,q.energy*1.1);
          ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x-cx,y-cy);ctx.lineTo(x+cx,y+cy);ctx.stroke();
          if(q.energy>.63){
            ctx.strokeStyle=api.rgba(second,clamp((q.energy-.63)*.40,0,.35));
            ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x-cx*1.45,y-cy*1.45);ctx.lineTo(x+cx*1.45,y+cy*1.45);ctx.stroke();
          }
        }
        // Visible shockwaves travel outward on clicks and rapid swipes.
        for(var r=0;r<ripples.length;r++){
          var rp=ripples[r];
          ctx.strokeStyle=api.rgba(accent,clamp(rp.strength*.28,0,.42));
          ctx.lineWidth=1.8;ctx.beginPath();ctx.arc(rp.x,rp.y,rp.r,0,2*Math.PI);ctx.stroke();
        }
        if(trail.length>1){
          for(var n=1;n<trail.length;n++){
            var a=trail[n-1],b=trail[n];
            ctx.strokeStyle=api.rgba(second,Math.min(.6,a.life*b.life*.45));
            ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
          }
        }
        return true; // A gentle idle drift, paused outside the viewport.
      }
    };
  };

  // ---------- NBA art: half court + hex shot chart (illustrative, seeded daily) ----------
  ARTS.court = function (ctx, api) {
    var R = api.rand, hexes = [], w = 0, h = 0, s = 1, ox = 0, oy = 0, p = { active: false };
    var seed = R() * 1000;
    var hoop = { x: 5.25, y: 0 }; // feet from baseline, feet from centre line
    function density(x, y) {
      var d = Math.hypot(x - hoop.x, y), v = 0;
      v += 3.0 * Math.exp(-(d * d) / (2 * 2.6 * 2.6));                    // at the rim
      if (d > 4 && d < 22) v += 0.22;                                       // midrange (rare now)
      if (Math.abs(y) > 21 && x < 14) v += 1.25;                            // corner threes
      else v += 1.0 * Math.exp(-Math.pow(d - 25, 2) / (2 * 1.7 * 1.7));     // above the break
      if (d > 28) v *= Math.exp(-(d - 28) / 2.5);
      var n = Math.sin(x * 12.9898 + y * 78.233 + seed) * 43758.5453;
      return v * (0.8 + (n - Math.floor(n)) * 0.4);   // daily jitter, stable across resizes
    }
    function efficiency(x, y) {
      var d = Math.hypot(x - hoop.x, y);
      if (d < 5) return 1;
      if (Math.abs(y) > 21 && x < 14) return 0.9;
      if (d > 23) return 0.75;
      return 0.15;
    }
    function toPx(x, y) { return [ox - x * s, oy + y * s]; } // baseline on the right edge
    return {
      resize: function (W, H) {
        w = W; h = H; s = Math.max(0.1, Math.min((h - 52) / 50, (w * 0.5) / 47));
        ox = w - 24; oy = 14 + 25 * s; hexes = [];   // leaves room for the note underneath
        var r = 1.35, dx = r * Math.sqrt(3), max = 0;
        for (var row = 0, y = -25; y <= 25; y += r * 1.5, row++) {
          for (var x = (row % 2 ? dx / 2 : 0) + 0.8; x <= 40; x += dx) {
            var v = density(x, y); max = Math.max(max, v);
            hexes.push({ x: x, y: y, v: v, eff: efficiency(x, y), k: 1 });
          }
        }
        hexes.forEach(function (hx) { hx.v = Math.sqrt(hx.v / max); });
        this.r = r;
      },
      pointer: function (np) { p = np; },
      draw: function (dt) {
        var c = api.colors, moving = false, r = this.r * s;
        // Painted key in today's team color
        var k0 = toPx(19, -8);
        ctx.fillStyle = api.rgba(c.accent, 0.16);
        ctx.fillRect(k0[0], k0[1], 19 * s, 16 * s);
        // Hexes
        for (var i = 0; i < hexes.length; i++) {
          var hx = hexes[i], pt = toPx(hx.x, hx.y);
          if (pt[0] < -r) continue;
          var near = p.active ? Math.exp(-(Math.pow(p.x - pt[0], 2) + Math.pow(p.y - pt[1], 2)) / (2 * 60 * 60)) : 0;
          var goal = 1 + near * 0.55;
          hx.k += api.reduced ? goal - hx.k : (goal - hx.k) * Math.min(1, dt * 0.012);
          if (Math.abs(goal - hx.k) > 0.005) moving = true;
          var size = Math.max(0, hx.v * r * 0.95 * hx.k);
          if (size < 0.6) continue;
          ctx.fillStyle = api.rgba(api.mix(c['accent-2'], c.accent, hx.eff), 0.35 + hx.v * 0.45 + near * 0.2);
          ctx.beginPath();
          for (var a = 0; a < 6; a++) {
            var ang = Math.PI / 6 + a * Math.PI / 3;
            ctx[a ? 'lineTo' : 'moveTo'](pt[0] + Math.cos(ang) * size, pt[1] + Math.sin(ang) * size);
          }
          ctx.closePath(); ctx.fill();
        }
        // Court lines
        ctx.strokeStyle = api.rgba(c.ink, 0.55); ctx.lineWidth = 1.5;
        ctx.beginPath();
        var a0 = toPx(0, -25), a1 = toPx(47, 25);
        ctx.rect(a1[0], a0[1], a0[0] - a1[0], a1[1] - a0[1]);              // half court
        ctx.rect(k0[0], k0[1], 19 * s, 16 * s);                            // key
        var hp = toPx(hoop.x, 0);
        ctx.moveTo(hp[0] + 0.75 * s, hp[1]); ctx.arc(hp[0], hp[1], 0.75 * s, 0, Math.PI * 2); // rim
        var ft = toPx(19, 0);
        ctx.moveTo(ft[0], ft[1] - 6 * s); ctx.arc(ft[0], ft[1], 6 * s, -Math.PI / 2, Math.PI / 2, true);
        var c1 = toPx(0, -22), c2 = toPx(14, -22), c3 = toPx(0, 22), c4 = toPx(14, 22);
        ctx.moveTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]);                // corner threes
        ctx.moveTo(c3[0], c3[1]); ctx.lineTo(c4[0], c4[1]);
        var th = Math.asin(22 / 23.75);
        ctx.stroke();
        // Three-point arc drawn explicitly from corner to corner, bulging away from the baseline
        ctx.beginPath();
        ctx.arc(hp[0], hp[1], 23.75 * s, Math.PI / 2 + (Math.PI / 2 - th), Math.PI * 1.5 - (Math.PI / 2 - th), false);
        ctx.stroke();
        var mc = toPx(47, 0);
        ctx.beginPath(); ctx.arc(mc[0], mc[1], 6 * s, -Math.PI / 2, Math.PI / 2, false); ctx.stroke(); // centre circle
        return moving;
      }
    };
  };

  // ---------- Letterboxd Recs: three translucent dots that run from the cursor ----------
  // Each dot has its own nerves: the first bolts, the last takes its time. Cornered against an edge they
  // slide around the cursor instead of getting stuck, and they regroup once it leaves.
  // Idle, they drift on slow orbits around a home point (deliberately not a straight row).
  // Click: the dots freeze as they are, and 100 copies of that moment fly out into a
  // sunflower spiral, each one turned 137.5° from the last (the golden angle that also picks the
  // site's daily colors), then get pulled back into the live dots.
  // Reduced motion: the three dots sit still at home.
  ARTS.dots = function (ctx, api) {
    var R = api.rand, w = 0, h = 0, home = { x: 0, y: 0 }, blooms = [];
    var COPIES = 100, GOLDEN = 137.508 * Math.PI / 180, OUT = 750, HOLD = 450, BACK = 650, STAGGER = 5;
    var p = { active: false, x: 0, y: 0, time: 0 };
    var dots = [
      { key: 'accent',   k: 0.16, r: 0.36, phase: R() * 6.283, orbit: 0.9,  x: 0, y: 0, vx: 0, vy: 0 },
      { key: 'accent-2', k: 0.09, r: 0.32, phase: R() * 6.283, orbit: 1.0,  x: 0, y: 0, vx: 0, vy: 0 },
      { key: 'accent-3', k: 0.05, r: 0.29, phase: R() * 6.283, orbit: 1.15, x: 0, y: 0, vx: 0, vy: 0 }
    ];
    var spin = R() < 0.5 ? 1 : -1, third = null;
    function readThird() {
      // accent-3 is specific to this theme, so it is not in api.colors; read it from the element.
      var cs = getComputedStyle(ctx.canvas.parentNode).getPropertyValue('--accent-3').trim();
      third = cs ? hexToRgb(cs) : api.mix(api.colors.accent, api.colors['accent-2'], 0.5);
    }
    window.addEventListener('themechange', readThird);
    readThird();
    function color(d) { return d.key === 'accent-3' ? third : api.colors[d.key]; }
    function target(d, t) {
      var a = t * 0.00022 * spin * d.orbit + d.phase, rad = Math.min(w, h) * 0.11;
      return { x: home.x + Math.cos(a) * rad, y: home.y + Math.sin(a * 0.8) * rad * 0.7 };
    }
    function dotSize() { return Math.max(54, Math.min(w, h) * 0.5); }
    // A picture of the three dots as they are right now, centred on their middle.
    function freeze(x, y) {
      var dark = document.documentElement.getAttribute('data-mode') === 'dark', size = dotSize();
      var mx = (dots[0].x + dots[1].x + dots[2].x) / 3, my = (dots[0].y + dots[1].y + dots[2].y) / 3, half = 0;
      // Keep the group readable at a small size: fan stacked dots out until all three colors show, and pull scattered ones closer.
      var spread = Math.max.apply(null, dots.map(function (d) { return Math.hypot(d.x - mx, d.y - my); }));
      var fan = Math.max(0, 1 - spread / (size * 0.26)) * size * 0.26;
      var pull = Math.min(1, size * 0.5 / (spread || 1));
      var at = dots.map(function (d, i) {
        var a = dots[0].phase + i * 2.094;   // a third of a turn apart
        return { x: (d.x - mx) * pull + Math.cos(a) * fan, y: (d.y - my) * pull + Math.sin(a) * fan };
      });
      dots.forEach(function (d, i) { half = Math.max(half, Math.hypot(at[i].x, at[i].y) + size * d.r); });
      var img = document.createElement('canvas'), res = Math.min(1, 160 / half);   // copies are small, so a small picture is enough
      img.width = img.height = Math.ceil(half * 2 * res);
      var c = img.getContext('2d');
      c.scale(res, res); c.translate(half, half);
      c.globalCompositeOperation = dark ? 'lighter' : 'multiply';
      dots.forEach(function (d, i) {
        c.fillStyle = api.rgba(color(d), dark ? 0.55 : 0.42);
        c.beginPath(); c.arc(at[i].x, at[i].y, size * d.r, 0, Math.PI * 2); c.fill();
      });
      return { img: img, x: x, y: y, age: 0, gap: Math.max(26, Math.min(w, h) * 0.115) };
    }
    function drawBloom(b, dt) {
      b.age += dt;
      var mx = (dots[0].x + dots[1].x + dots[2].x) / 3, my = (dots[0].y + dots[1].y + dots[2].y) / 3;
      for (var i = 0; i < COPIES; i++) {
        var t = b.age - i * STAGGER;
        if (t <= 0) break;
        var out = Math.min(1, t / OUT), back = Math.max(0, Math.min(1, (t - OUT - HOLD) / BACK));
        if (back >= 1) continue;
        out = 1 - Math.pow(1 - out, 4); back = back * back * back;
        var far = Math.sqrt(i + 0.6), a = i * GOLDEN + b.age * 0.00025 * spin - (1 - out) * 1.6 * spin;
        var r = b.gap * far * out, x = b.x + Math.cos(a) * r, y = b.y + Math.sin(a) * r;
        x += (mx - x) * back; y += (my - y) * back;
        var s = b.gap * (0.8 + far * 0.11) * out * (1 - back * 0.75);
        ctx.save();
        ctx.globalAlpha = 0.85 * Math.min(1, t / 120) * (1 - back * 0.6);
        ctx.translate(x, y); ctx.rotate(a);
        ctx.drawImage(b.img, -s / 2, -s / 2, s, s);
        ctx.restore();
      }
      return b.age < OUT + HOLD + BACK + COPIES * STAGGER;
    }
    return {
      resize: function (W, H) {
        w = W; h = H; home = { x: w * 0.74, y: h * 0.5 };
        dots.forEach(function (d, i) { d.x = home.x + (i - 1) * 40; d.y = home.y + (i % 2 ? 24 : -18); });
      },
      pointer: function (np) {
        if (!np.active) { p.active = false; return; }
        p.x = np.x; p.y = np.y; p.time = np.time; p.active = true;
      },
      tap: function (x, y) {
        if (api.reduced) return;
        blooms.push(freeze(x, y)); if (blooms.length > 3) blooms.shift();
      },
      draw: function (dt, t) {
        var step = api.reduced ? 1 : Math.min(2, dt / 16.667);
        var dark = document.documentElement.getAttribute('data-mode') === 'dark';
        var size = dotSize();
        ctx.save();
        ctx.globalCompositeOperation = dark ? 'lighter' : 'multiply';
        for (var i = 0; i < dots.length; i++) {
          var d = dots[i], g = target(d, t);
          if (api.reduced) { d.x = g.x; d.y = g.y; }
          else {
            // Critically-ish damped spring: stiffness k, damping scaled to k.
            var ax = (g.x - d.x) * d.k, ay = (g.y - d.y) * d.k;
            var away = p.active ? Math.hypot(d.x - p.x, d.y - p.y) : Infinity, reach = size * 1.25;
            if (away < reach) {
              // Push straight away, plus a little sideways so a dot between the cursor and an edge slips past.
              var nx = away > 1 ? (d.x - p.x) / away : Math.cos(d.phase), ny = away > 1 ? (d.y - p.y) / away : Math.sin(d.phase);
              var push = 4 * d.k * reach * (1 - away / reach), side = push * 0.35 * (i % 2 ? 1 : -1);
              ax += nx * push - ny * side; ay += ny * push + nx * side;
            }
            d.vx = (d.vx + ax * step) * Math.pow(1 - d.k * 1.9, step);
            d.vy = (d.vy + ay * step) * Math.pow(1 - d.k * 1.9, step);
            d.x += d.vx * step; d.y += d.vy * step;
            // Stay where the art is visible: right of the text on wide screens, below it on phones.
            var edge = size * d.r, wide = w > 760;
            d.x = Math.max(wide ? w * 0.36 : edge, Math.min(w - edge, d.x));
            d.y = Math.max(wide ? edge : h * 0.35, Math.min(h - edge, d.y));
          }
          var rad = size * d.r;
          ctx.fillStyle = api.rgba(color(d), dark ? 0.55 : 0.42);
          ctx.beginPath(); ctx.arc(d.x, d.y, rad, 0, Math.PI * 2); ctx.fill();
        }
        for (var k = blooms.length - 1; k >= 0; k--) if (!drawBloom(blooms[k], dt)) blooms.splice(k, 1);
        ctx.restore();
        // Idle orbits never settle, so the loop runs while visible (the shared loop already
        // pauses offscreen and on hidden tabs). Reduced motion draws once and stops.
        return !api.reduced;
      }
    };
  };


  // ---------- Job Search art: banknote guilloche + a field of dollar signs ----------
  // Behind: engraved-style wave bands like the border of a bill, drifting slowly.
  // In front: a grid of $ glyphs. Near the cursor they grow and turn green; a click
  // flips them like coins in a ring that spreads out. Seeded daily like the other art.
  ARTS.money = function (ctx, api) {
    var R = api.rand, w = 0, h = 0, cells = [], flips = [];
    var spacing = 34 + Math.floor(R() * 8), bands = 3 + Math.floor(R() * 2);
    var waves = [];
    for (var b = 0; b < bands; b++) waves.push({ y: (b + 0.5) / bands, amp: 10 + R() * 14, k: 0.012 + R() * 0.01,
      lines: 7 + Math.floor(R() * 4), phase: R() * 6.283, speed: (R() < 0.5 ? -1 : 1) * (0.00018 + R() * 0.0002) });
    var p = { active: false, x: -999, y: -999 };
    function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
    return {
      resize: function (W, H) {
        w = W; h = H; cells = [];
        var row = 0;
        for (var y = spacing * 0.6; y < h; y += spacing, row++)
          for (var x = (row % 2 ? spacing : spacing / 2); x < w; x += spacing)
            cells.push({ x: x, y: y, e: 0, spin: 0, tilt: (R() - 0.5) * 0.5, gold: R() < 0.08 });
      },
      pointer: function (np) { p.active = !!np.active; p.x = np.x; p.y = np.y; },
      tap: function (x, y) { flips.push({ x: x, y: y, r: 0 }); if (flips.length > 5) flips.shift(); },
      draw: function (dt, t) {
        var step = api.reduced ? 1 : Math.min(2, dt / 16.667);
        var ink = api.colors.ink, green = api.colors.accent, gold = api.colors['accent-2'];
        // Guilloche bands: several phase-shifted sines per band, crossing into a lattice.
        ctx.lineWidth = 1;
        for (var i = 0; i < waves.length; i++) {
          var wv = waves[i], cy = wv.y * h, ph = wv.phase + (api.reduced ? 0 : t * wv.speed);
          for (var l = 0; l < wv.lines; l++) {
            var off = (l / wv.lines) * Math.PI * 2;
            ctx.strokeStyle = api.rgba(green, 0.14 + 0.06 * Math.sin(off));
            ctx.beginPath();
            for (var x = 0; x <= w; x += 6) {
              var y = cy + Math.sin(x * wv.k + ph + off) * wv.amp + Math.sin(x * wv.k * 2.7 - ph * 1.3) * wv.amp * 0.35;
              if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }
        }
        for (var f = flips.length - 1; f >= 0; f--) { flips[f].r += dt * 0.5; if (flips[f].r > Math.max(w, h) * 1.3) flips.splice(f, 1); }
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        var font = getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim() || 'sans-serif';
        for (var c = 0; c < cells.length; c++) {
          var q = cells[c], dx = p.x - q.x, dy = p.y - q.y;
          var near = p.active ? Math.exp(-(dx * dx + dy * dy) / (2 * 120 * 120)) : 0;
          for (var k = 0; k < flips.length; k++) {
            var d = Math.abs(Math.hypot(q.x - flips[k].x, q.y - flips[k].y) - flips[k].r);
            if (d < 18 && q.spin <= 0) q.spin = 1;
          }
          q.e += (near - q.e) * (api.reduced ? 1 : Math.min(1, 0.15 * step));
          if (q.spin > 0) q.spin = Math.max(0, q.spin - dt * 0.0016);
          var bob = api.reduced ? 0 : Math.sin(t * 0.0011 + q.x * 0.03 + q.y * 0.05) * 1.5;
          var size = 16 + q.e * 16;
          var col = q.gold ? gold : api.mix(ink, green, clamp(q.e * 1.4 + q.spin, 0, 1));
          ctx.save();
          ctx.translate(q.x, q.y + bob);
          ctx.rotate(q.tilt * (1 - q.e));
          ctx.scale(Math.cos(q.spin * Math.PI * 2) || 0.05, 1);
          ctx.fillStyle = api.rgba(col, clamp(0.22 + q.e * 0.7 + q.spin * 0.5, 0, 0.95));
          ctx.font = '700 ' + size.toFixed(1) + 'px ' + font;
          ctx.fillText('$', 0, 0);
          ctx.restore();
        }
        return !api.reduced;
      }
    };
  };

  // ---------- Music software art: a song as a row of measures, some of them hidden ----------
  // Each measure is 16 slots of low, mid and high, mirrored like a waveform. A playhead crosses
  // the song and fills in each hidden measure as it reaches it, like the planned model's training.
  // Bars rise near the cursor; a click hides that measure again. Seeded daily, illustrative only.
  ARTS.measures = function (ctx, api) {
    var R = api.rand, w = 0, h = 0, measures = [], slot = 6, gap = 14, head = 0;
    var p = { active: false, x: 0, y: 0 }, phase = R() * 6.283, busy = 2 + Math.floor(R() * 2);
    function third() {
      var v = getComputedStyle(ctx.canvas.parentNode).getPropertyValue('--accent-3').trim();
      return v ? hexToRgb(v) : api.colors['accent-2'];
    }
    var high = third();
    window.addEventListener('themechange', function () { high = third(); });
    function make(i) {
      var energy = 0.45 + 0.4 * Math.sin(i * 0.75 + phase), slots = [];
      for (var s = 0; s < 16; s++) slots.push([
        (s % 4 === 0 ? 1 : 0.35 + R() * 0.25) * energy,
        (0.3 + R() * 0.6) * (0.4 + energy * 0.5),
        (s % busy === 0 ? 0.7 : 0.25) * (0.4 + R() * 0.5)
      ]);
      return { slots: slots, hidden: R() < 0.35, fill: 0 };
    }
    return {
      resize: function (W, H) {
        w = W; h = H; measures = [];
        var n = Math.ceil(w / (slot * 16 + gap));
        for (var i = 0; i < n; i++) { var m = make(i); m.fill = m.hidden ? 0 : 1; measures.push(m); }
        head = w * 0.6;
      },
      pointer: function (np) { p.active = !!np.active; if (np.active) { p.x = np.x; p.y = np.y; } },
      tap: function (x) { var m = measures[Math.floor(x / (slot * 16 + gap))]; if (m) { m.hidden = true; m.fill = 0; } },
      draw: function (dt) {
        var mw = slot * 16 + gap, mid = h / 2, max = h * 0.36;
        var bands = [api.colors.accent, api.colors['accent-2'], high];
        if (!api.reduced) {
          head += dt * 0.045;
          if (head > w) { head = 0; measures.forEach(function (m) { m.hidden = R() < 0.35; m.fill = m.hidden ? 0 : 1; }); }
        }
        for (var i = 0; i < measures.length; i++) {
          var m = measures[i], x0 = i * mw + gap / 2;
          if (m.hidden && head > x0 && head < x0 + mw) m.fill = Math.max(m.fill, Math.min(1, (head - x0) / (mw - gap)));
          if (m.fill < 1) {
            ctx.strokeStyle = api.rgba(api.colors.muted, 0.45); ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
            ctx.strokeRect(x0 + 0.5, mid - max * 0.8, slot * 16 - 2, max * 1.6); ctx.setLineDash([]);
          }
          for (var s = 0; s < Math.round(16 * m.fill); s++) {
            var x = x0 + s * slot, d = x - p.x, lift = p.active ? 1 + 0.6 * Math.exp(-(d * d) / 5000) : 1, off = 0;
            for (var b = 0; b < 3; b++) {
              var bh = Math.max(1, m.slots[s][b] * max * 0.45 * lift);
              ctx.fillStyle = api.rgba(bands[b], 0.75);
              ctx.fillRect(x, mid - off - bh, slot - 2, bh);
              ctx.fillRect(x, mid + off + 2, slot - 2, bh * 0.7);
              off += bh + 1;
            }
          }
        }
        ctx.fillStyle = api.rgba(api.colors.ink, 0.6); ctx.fillRect(head, mid - max * 1.15, 1.5, max * 2.3);
        return !api.reduced;
      }
    };
  };

  window.Field = { register: function (name, f) { ARTS[name] = f; }, mount: mount };
  function init() { document.querySelectorAll('.field[data-art]').forEach(mount); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
