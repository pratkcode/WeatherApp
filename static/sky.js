// The living sky behind the page. set() gives it a target; every value eases there, so weather and
// time of day melt into each other instead of cutting.
const mix = (a, b, k) => a + (b - a) * k;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const rgb = c => `rgb(${c.map(Math.round).join()})`;
const mix3 = (a, b, k) => a.map((v, i) => mix(v, b[i], k));
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// Sky colours by sun altitude: top, middle, horizon.
const STOPS = [
  [-18, '#050a1c', '#0b1533', '#16244a'], [-8, '#0d1840', '#263467', '#5a4a7c'],
  [-2, '#1c2f66', '#6a5088', '#d97f62'], [4, '#2b5594', '#7c88b0', '#eba46c'],
  [14, '#2465ad', '#4a8cc9', '#8fbbdc'], [90, '#1a5ba8', '#3b86cb', '#7fb6e2'],
].map(([a, ...c]) => [a, c.map(hex)]);

function skyColours(alt) {
  let i = 0;
  while (i < STOPS.length - 2 && alt > STOPS[i + 1][0]) i++;
  const [a, ca] = STOPS[i], [b, cb] = STOPS[i + 1], k = clamp((alt - a) / (b - a));
  return ca.map((c, j) => mix3(c, cb[j], k));
}

export class Sky {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d');
    this.now = { alt: 20, hour: 0, moonAlt: -10, moonHour: 0, phase: .5, clouds: .3, rain: 0, snow: 0, fog: 0, storm: 0, wind: 2 };
    this.goal = { ...this.now };
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    this.flash = 0; this.last = 0; this.time = 0;
    const r = Math.random;
    this.stars = Array.from({ length: 190 }, () => ({ x: r(), y: r() ** 1.3 * .8, s: r() * 1.2 + .4, p: r() * 6 }));
    this.drops = Array.from({ length: 420 }, () => ({ x: r(), y: r(), z: r() * .7 + .3 }));
    this.flakes = Array.from({ length: 260 }, () => ({ x: r(), y: r(), z: r() * .7 + .3, p: r() * 6 }));
    this.clouds = Array.from({ length: 20 }, (_, i) => ({ x: r() * 1.4 - .2, y: r() * .42 - .04, z: r() * .6 + .5, k: i % 4, need: i / 20 }));
    this.sprites = Array.from({ length: 4 }, () => this.puff());
    addEventListener('resize', () => this.size());
    this.still.addEventListener('change', () => this.wake());
    document.addEventListener('visibilitychange', () => this.wake());
    this.size(); this.wake();
  }
  puff() {
    const c = document.createElement('canvas'); c.width = 520; c.height = 240;
    const g = c.getContext('2d'), seed = Math.random() * 6;
    for (let i = 0; i < 260; i++) {
      const x = 260 + (Math.random() + Math.random() + Math.random() - 1.5) * 140, lift = Math.sqrt(clamp(1 - ((x - 260) / 205) ** 2)) * (.72 + .28 * Math.sin(x / 31 + seed));
      const y = 168 - Math.random() ** 1.4 * 100 * lift, rad = 14 + Math.random() * 44 * (lift * .8 + .3);
      const q = g.createRadialGradient(x, y, 0, x, y, rad);
      q.addColorStop(0, 'rgba(255,255,255,.12)'); q.addColorStop(.5, 'rgba(255,255,255,.05)'); q.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = q; g.fillRect(0, 0, 520, 240);
    }
    return c;
  }
  size() {
    const d = Math.min(devicePixelRatio || 1, 1.5);
    this.w = innerWidth; this.h = innerHeight;
    this.c.width = this.w * d; this.c.height = this.h * d;
    this.g.setTransform(d, 0, 0, d, 0, 0);
    if (this.still.matches) this.draw(0);
  }
  set(goal) {
    Object.assign(this.goal, goal);
    if (!this.ready) { Object.assign(this.now, goal); this.ready = true; } // open on the real sky
    if (this.still.matches) this.wake(); }
  wake() {
    if (this.still.matches) { Object.assign(this.now, this.goal); this.draw(0); return; }
    if (this.running || document.hidden) return;
    this.running = true; this.last = performance.now();
    const tick = t => {
      if (document.hidden || this.still.matches) { this.running = false; if (this.still.matches) this.wake(); return; }
      const dt = Math.min(.05, (t - this.last) / 1000); this.last = t;
      const k = 1 - Math.exp(-dt * 3.2);
      for (const n in this.goal) {
        // The sun wraps past midnight rather than sweeping back across the sky.
        if (/hour/i.test(n)) { const a = this.goal[n] - this.now[n]; this.now[n] += Math.atan2(Math.sin(a), Math.cos(a)) * k; }
        else this.now[n] = mix(this.now[n], this.goal[n], k);
      }
      this.draw(dt); requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  place(alt, hour) {
    const a = Math.atan2(Math.sin(hour), Math.cos(hour));
    return [this.w * Math.min(.96, Math.max(.5, .74 + a / Math.PI * .44)), this.h * (.84 - Math.sin(alt * Math.PI / 180) * .74)];
  }
  draw(dt) {
    const { g, w, h, now: s } = this; this.time += dt;
    const t = this.time, day = clamp((s.alt + 8) / 18), wet = Math.max(s.rain, s.snow * .6, s.fog * .7);
    const grey = clamp((s.clouds - .35) / .65) * .62 + wet * .25;
    const overcast = [mix3([13, 18, 32], [72, 90, 112], day), mix3([20, 27, 45], [98, 117, 138], day), mix3([30, 38, 58], [134, 151, 168], day)];
    const cols = skyColours(s.alt).map((c, i) => mix3(c, overcast[i], clamp(grey)));
    let q = g.createLinearGradient(0, 0, 0, h * .95);
    cols.forEach((c, i) => q.addColorStop([0, .5, 1][i], rgb(c)));
    g.fillStyle = q; g.fillRect(0, 0, w, h);

    const dark = clamp((-s.alt - 4) / 10) * (1 - clamp(s.clouds * .95));
    if (dark > .01) {
      g.fillStyle = '#fff';
      for (const a of this.stars) {
        g.globalAlpha = dark * (.55 + .45 * Math.sin(t * 1.4 + a.p));
        g.beginPath(); g.arc(a.x * w, a.y * h, a.s, 0, 7); g.fill();
      }
      g.globalAlpha = 1;
    }
    const clear = 1 - clamp(grey) * .85, veil = 1 - clamp((s.clouds - .55) / .35);
    if (s.moonAlt > -6 && day < .95) this.moon(clear * (1 - day * .8) * veil);
    if (s.alt > -10) this.sun(clear, veil);

    // Clouds
    const tint = mix3(mix3([52, 62, 88], [255, 255, 255], day), [120, 132, 148], wet * .7);
    for (const c of this.clouds) {
      const a = clamp((s.clouds * 1.1 - c.need) * 4) * mix(.5, .85, day);
      c.x += dt * (.0025 + s.wind * .0011) * c.z;
      if (c.x > 1.25) c.x = -.45;
      if (a < .01) continue;
      const cw = Math.max(420, w * .42) * c.z;
      g.globalAlpha = a; g.drawImage(this.tinted(c.k, tint), c.x * w, c.y * h, cw, cw * .46);
    }
    g.globalAlpha = 1;
    this.hills(cols[2], day);

    if (s.fog > .02) for (let i = 0; i < 4; i++) {
      const y = h * (.42 + i * .15) + Math.sin(t * .15 + i * 2) * 18;
      q = g.createLinearGradient(0, y - 90, 0, y + 90);
      const f = rgb(mix3([60, 70, 90], [205, 214, 222], day)).slice(4, -1);
      q.addColorStop(0, `rgba(${f},0)`); q.addColorStop(.5, `rgba(${f},${s.fog * .4})`); q.addColorStop(1, `rgba(${f},0)`);
      g.fillStyle = q; g.fillRect(0, y - 90, w, 180);
    }
    if (s.rain > .02) {
      const slant = clamp(s.wind / 40, 0, .5), n = this.drops.length * s.rain;
      g.strokeStyle = 'rgba(205,225,250,.42)';
      for (const wide of [0, 1]) {
        g.lineWidth = wide ? 1.5 : .8; g.beginPath();
        for (let i = 0; i < n; i++) {
          const d = this.drops[i]; if ((d.z > .65) != wide) continue;
          d.y += dt * (1.1 + s.rain * .5) * d.z; d.x += dt * slant * d.z;
          if (d.y > 1.05) { d.y = -.05; d.x = Math.random() * 1.2 - .2; }
          const len = 12 + 22 * d.z; g.moveTo(d.x * w, d.y * h); g.lineTo(d.x * w - len * slant, d.y * h - len);
        }
        g.stroke();
      }
    }
    if (s.snow > .02) {
      g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath();
      for (let i = 0; i < this.flakes.length * s.snow; i++) {
        const f = this.flakes[i];
        f.y += dt * .085 * f.z; f.x += dt * (Math.sin(t + f.p) * .012 + s.wind * .002);
        if (f.y > 1.02) f.y = -.02; if (f.x > 1.02) f.x = -.02;
        const x = f.x * w, y = f.y * h, r = 1 + 2.4 * f.z; g.moveTo(x + r, y); g.arc(x, y, r, 0, 7);
      }
      g.fill();
    }
    if (dt && s.storm > .5 && Math.random() < dt * .16) this.flash = 1;
    if (this.flash > .01) { g.fillStyle = `rgba(225,232,255,${this.flash * .38})`; g.fillRect(0, 0, w, h); this.flash *= Math.exp(-dt * 6); }
  }
  tinted(k, c) {
    const key = c.map(v => Math.round(v / 8) * 8).join();
    this.cache ??= [];
    if (this.cache[k]?.key !== key) {
      const o = this.cache[k]?.o ?? Object.assign(document.createElement('canvas'), { width: 520, height: 240 });
      const g = o.getContext('2d');
      g.globalCompositeOperation = 'copy'; g.drawImage(this.sprites[k], 0, 0);
      g.globalCompositeOperation = 'source-in'; g.fillStyle = `rgb(${key})`; g.fillRect(0, 0, 520, 240);
      this.cache[k] = { key, o };
    }
    return this.cache[k].o;
  }
  sun(a, disc) {
    const { g, now: s } = this, [x, y] = this.place(s.alt, s.hour), low = clamp(1 - s.alt / 18);
    const c = mix3([255, 246, 214], [255, 176, 104], low), v = c.map(Math.round).join(), R = 220 + low * 160;
    const q = g.createRadialGradient(x, y, 0, x, y, R);
    q.addColorStop(0, `rgba(${v},${.62 * a})`); q.addColorStop(.25, `rgba(${v},${.2 * a})`); q.addColorStop(1, `rgba(${v},0)`);
    g.fillStyle = q; g.fillRect(x - R, y - R, R * 2, R * 2);
    g.fillStyle = `rgba(${v},${a * disc})`; g.beginPath(); g.arc(x, y, 34 + low * 8, 0, 7); g.fill();
  }
  moon(a) {
    const { g, now: s } = this, [x, y] = this.place(s.moonAlt, s.moonHour), r = 25;
    const q = g.createRadialGradient(x, y, r, x, y, 130);
    q.addColorStop(0, `rgba(200,215,255,${.22 * a})`); q.addColorStop(1, 'rgba(200,215,255,0)');
    g.fillStyle = q; g.fillRect(x - 130, y - 130, 260, 260);
    g.save(); g.translate(x, y); if (s.phase > .5) g.scale(-1, 1);
    g.fillStyle = `rgba(236,239,250,${.95 * a})`; g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
    const k = Math.cos(s.phase * 2 * Math.PI);
    g.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0); g.fill(); g.restore();
  }
  hills(horizon, day) {
    const { g, w, h } = this, base = mix3([7, 12, 24], [27, 54, 74], day);
    [[.80, .05, 1.3, .5], [.87, .045, 2.1, .25], [.94, .03, 3.2, 0]].forEach(([y, amp, f, haze], i) => {
      g.fillStyle = rgb(mix3(base, horizon, haze)); g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w + 12; x += 12) {
        const u = x / 1300 * f * 3 + i * 2.4;
        g.lineTo(x, h * (y - amp * (Math.sin(u) * .6 + Math.sin(u * 2.3 + 1) * .3 + Math.sin(u * 5.1) * .1)));
      }
      g.lineTo(w, h); g.fill();
    });
  }
}
