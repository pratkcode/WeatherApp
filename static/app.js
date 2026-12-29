import { Sky } from './sky.js';
import { sun, moon, moonName, sunTimes } from './astro.js';
import { icon, kind } from './icons.js';
import * as sound from './sound.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('wx.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('wx.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
async function api(path, params) {
  let r;
  try { r = await fetch(`/api/${path}?${new URLSearchParams(params)}`); }
  catch { throw new Error('Can\'t reach the weather server. Check your connection and try again.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

/* ---------- State ---------- */
const S = { place: null, data: null, t: null, unit: store.get('unit', 'f'), saved: store.get('saved', null), metric: 'temp', versus: null, load: 0, open: null };
const sky = new Sky($('#sky'));
const same = (a, b) => a && b && Math.abs(a.lat - b.lat) < .03 && Math.abs(a.lon - b.lon) < .03;

/* ---------- Units and time ---------- */
const deg = c => Math.round(S.unit === 'f' ? c * 9 / 5 + 32 : c);
const T = c => `${deg(c)}°`;
const speed = v => S.unit === 'f' ? `${Math.round(v * 2.237)} mph` : `${Math.round(v * 3.6)} km/h`;
const dist = m => (S.unit === 'f' ? `${(m / 1609).toFixed(m < 8000 ? 1 : 0)} mi` : `${(m / 1000).toFixed(m < 8000 ? 1 : 0)} km`) + (m >= 10000 ? ' or more' : '');
const press = h => S.unit === 'f' ? `${(h * .02953).toFixed(2)} inHg` : `${Math.round(h)} hPa`;
const fmt = (t, o, tz = S.data.tz) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o }).format((t + tz) * 1000);
const clock = (t, tz) => t == null ? '–' : fmt(t, { hour: 'numeric', minute: '2-digit' }, tz);
const hourOf = (t, tz) => fmt(t, { hour: 'numeric' }, tz);
const wday = (t, tz) => fmt(t, { weekday: 'short' }, tz);
const dayNo = (t, tz = S.data.tz) => Math.floor((t + tz) / 86400);
const dayWord = t => ['today', 'tomorrow'][dayNo(t) - dayNo(S.data.start)] ?? fmt(t, { weekday: 'long' });

/* ---------- Turning API data into a timeline ---------- */
// OpenWeather can report several conditions at once (mist and heavy rain); lead with the wettest.
const RANK = { storm: 5, snow: 4, rain: 3, drizzle: 2 };
const mainWeather = e => e.weather.reduce((m, w) => (RANK[kind(w.id)] ?? 0) > (RANK[kind(m.id)] ?? 0) ? w : m);
const point = (e, pop) => ({
  t: e.dt, temp: e.main.temp, feels: e.main.feels_like, hum: e.main.humidity, press: e.main.pressure,
  wind: e.wind.speed, gust: Math.max(e.wind.gust ?? 0, e.wind.speed), dir: e.wind.deg ?? 0, clouds: e.clouds?.all ?? 0, vis: e.visibility ?? 10000,
  pop, id: mainWeather(e).id, desc: mainWeather(e).description,
  // mm per hour: current conditions report the last hour, forecasts a three-hour total
  rain: e.rain?.['1h'] ?? (e.rain?.['3h'] ?? 0) / 3, snow: e.snow?.['1h'] ?? (e.snow?.['3h'] ?? 0) / 3,
});
function digest(raw, place) {
  const start = Math.floor(Date.now() / 1000), slots = raw.forecast.list.filter(e => e.dt > start + 600).map(e => point(e, e.pop ?? 0));
  const now = point(raw.current, slots[0]?.pop ?? 0); now.t = start;
  return { place, tz: raw.current.timezone, start, end: slots.at(-1).t, slots, points: [now, ...slots],
    air: raw.air?.list ?? [], uv: raw.uv?.value ?? null, fetched: Date.now() };
}
function frame(t, d = S.data) {
  const p = d.points; let i = 0;
  while (i < p.length - 2 && t > p[i + 1].t) i++;
  const a = p[i], b = p[i + 1], k = clamp((t - a.t) / (b.t - a.t)), near = k < .5 ? a : b, f = { t, id: near.id, desc: near.desc };
  for (const n of ['temp', 'feels', 'hum', 'press', 'wind', 'gust', 'clouds', 'vis', 'pop', 'rain', 'snow']) f[n] = lerp(a[n], b[n], k);
  const turn = ((b.dir - a.dir + 540) % 360) - 180; f.dir = (a.dir + turn * k + 360) % 360;
  f.dew = (g => 243.04 * g / (17.625 - g))(Math.log(Math.max(f.hum, 1) / 100) + 17.625 * f.temp / (243.04 + f.temp));
  f.sun = sun(t, d.place.lat, d.place.lon); f.night = f.sun.alt < -.833; return f;
}
const airAt = t => S.data.air.reduce((best, a) => !best || Math.abs(a.dt - t) < Math.abs(best.dt - t) ? a : best, null);

function scene(f) {
  const k = kind(f.id), m = moon(f.t, S.data.place.lat, S.data.place.lon);
  return {
    alt: f.sun.alt, hour: f.sun.hour, moonAlt: m.alt, moonHour: m.hour, phase: m.phase, clouds: f.clouds / 100, wind: f.wind,
    rain: k === 'rain' ? clamp(.3 + f.rain * .22) : k === 'storm' ? clamp(.6 + f.rain * .15) : k === 'drizzle' ? .22 : 0,
    snow: k === 'snow' ? clamp(.35 + f.snow * .5) : 0, fog: k === 'fog' ? .9 : clamp(1 - f.vis / 5000) * .7, storm: k === 'storm' ? 1 : 0,
  };
}

/* ---------- Loading a place ---------- */
async function show(place, quiet) {
  const ticket = ++S.load;
  stop();
  if (!quiet) document.body.classList.add('loading');
  try {
    const raw = await api('bundle', { lat: place.lat, lon: place.lon });
    if (ticket !== S.load) return;
    S.place = place; S.data = digest(raw, place); S.open = null;
    if (!quiet || S.t < S.data.start || S.t > S.data.end) S.t = null;
    store.set('last', place);
    renderAll();
  } catch (e) {
    if (ticket !== S.load) return;
    toast(e.message);
    if (!S.data) { $('#place').textContent = 'No weather yet'; $('#when').textContent = 'Search for a city to try again.'; return; }
  }
  document.body.classList.remove('loading');
}
let toastTimer;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 4200); }

/* ---------- Moving through time ---------- */
const at = () => S.t ?? S.data.start;
let queued;
function travel(t) {
  if (!S.data) return;
  S.t = t == null || t <= S.data.start + 60 ? null : Math.min(t, S.data.end);
  if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; renderMoment(); }); }
}
let playId;
function play() {
  if (playId) return stop();
  if (!S.data) return;
  if (at() >= S.data.end - 1800) travel(null);
  document.body.classList.add('playing'); $('#play').setAttribute('aria-label', 'Pause the forecast');
  let last = performance.now(), t = at();
  const step = n => { t += (n - last) / 1000 * 4.5 * 3600; last = n; travel(t); if (t >= S.data.end) stop(); else playId = requestAnimationFrame(step); };
  playId = requestAnimationFrame(step);
}
function stop() { cancelAnimationFrame(playId); playId = null; document.body.classList.remove('playing'); $('#play').setAttribute('aria-label', 'Play the forecast'); }

function put(sel, html) { const el = $(sel); if (el._html !== html) { el._html = html; el.innerHTML = html; } }

function renderMoment() {
  const d = S.data, t = at(), f = frame(t), sc = scene(f);
  sky.set(sc); sound.update(sc);
  $('#when').textContent = S.t == null ? `Now, ${fmt(t, { weekday: 'long' })} ${clock(t)} local time` : `${fmt(t, { weekday: 'long', month: 'long', day: 'numeric' })}, ${clock(t)} local time`;
  put('#temp', `${deg(f.temp)}<sup>°${S.unit.toUpperCase()}</sup>`);
  put('#icon', icon(f.id, f.night));
  $('#cond').textContent = `${f.desc[0].toUpperCase()}${f.desc.slice(1)}. Feels like ${T(f.feels)}.`;
  $('#dockwhen').textContent = S.t == null ? 'Now' : `${wday(t)} ${clock(t)}`;
  $('#tonow').hidden = S.t == null;
  const r = $('#time'); r.value = t; r.setAttribute('aria-valuetext', `${fmt(t, { weekday: 'long' })} ${clock(t)}, ${T(f.temp)}, ${f.desc}`);
  renderSun(t, f); renderWind(f); renderAir(t); renderMoon(t); renderWear(f);
  chart?.mark(t);
  document.querySelectorAll('.strip button').forEach(b => b.classList.toggle('at', t >= +b.dataset.t && t < +b.dataset.t + 10800));
}
function renderAll() {
  const d = S.data, p = S.place;
  $('#place').textContent = p.name; document.title = `${T(d.points[0].temp)} ${p.name}`;
  $('#star').setAttribute('aria-pressed', S.saved.some(x => same(x, p)));
  const r = $('#time'); r.min = d.start; r.max = d.end;
  $('#updated').textContent = `Updated ${new Date(d.fetched).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`;
  $('#story').textContent = story(); renderAlerts(); renderRibbon(); renderChart(); renderDays(); renderPlan(); renderSaved(); renderCompare(); moveMap();
  renderMoment();
}

/* ---------- Words ---------- */
const isWet = p => p.pop >= .4 && ['rain', 'drizzle', 'storm', 'snow'].includes(kind(p.id));
const wetWord = p => ({ snow: 'snow', storm: 'thunderstorms', drizzle: 'light rain' })[kind(p.id)] ?? 'rain';
const cap = s => s[0].toUpperCase() + s.slice(1);
function story() {
  const d = S.data, now = d.points[0], next = d.slots.slice(0, 8), out = [];
  const wetNow = ['rain', 'drizzle', 'storm', 'snow'].includes(kind(now.id));
  const first = next.find(isWet), dry = next.find(p => !isWet(p));
  if (wetNow && dry) out.push(`${cap(wetWord(now))} should ease by about ${hourOf(dry.t)}${dayNo(dry.t) > dayNo(d.start) ? ' tomorrow' : ''}.`);
  else if (wetNow) out.push(`${cap(wetWord(now))} on and off for the next day.`);
  else if (first) out.push(`${cap(wetWord(first))} likely around ${hourOf(first.t)} ${dayWord(first.t)}.`);
  else out.push('Staying mostly dry for the next 24 hours.');
  const tm = d.slots.filter(p => dayNo(p.t) === dayNo(d.start) + 1), td = [now, ...d.slots.filter(p => dayNo(p.t) === dayNo(d.start))];
  if (tm.length) {
    const hi = Math.max(...tm.map(p => p.temp)), diff = hi - Math.max(...td.map(p => p.temp));
    out.push(td.length > 3 && Math.abs(diff) >= 2.5 ? `Tomorrow turns ${diff > 0 ? 'warmer' : 'cooler'}, with a high of ${T(hi)}.` : `Tomorrow's high is ${T(hi)}.`);
  }
  return out.join(' ').replace(/12 AM( today| tomorrow)?/, 'midnight').replace('12 PM', 'noon');
}
const WARN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 2.500 20h19zM12 10v4.500M12 17.300v.1"/></svg>';
function renderAlerts() {
  const d = S.data, find = (test, text) => { const p = d.points.find(test); return p && { t: p.t, text: text(p) }; };
  const when = p => p.t === d.start ? 'now' : `${wday(p.t)} ${hourOf(p.t)}`;
  const list = [
    find(p => kind(p.id) === 'storm', p => `Thunderstorms ${when(p)}`), find(p => kind(p.id) === 'snow' && (p.pop >= .4 || p.t === d.start), p => `Snow ${when(p)}`),
    find(p => [202, 502, 503, 504, 522].includes(p.id), p => `Heavy rain ${when(p)}`), find(p => p.gust >= 17, p => `Gusts of ${speed(p.gust)} ${when(p)}`),
    find(p => p.feels >= 38, p => `Feels like ${T(p.feels)} ${when(p)}`), find(p => p.temp <= 0, p => `Freezing ${when(p)}`),
    ...(d.air.length ? [d.air.find(a => a.main.aqi >= 4 && a.dt >= d.start - 3600)].filter(Boolean).map(a => ({ t: a.dt, text: `Poor air ${a.dt <= d.start + 1800 ? 'now' : `${wday(a.dt)} ${hourOf(a.dt)}`}` })) : []),
  ].filter(Boolean).slice(0, 4);
  $('#alerts').innerHTML = list.map(a => `<li><button data-t="${a.t}">${WARN}${a.text}</button></li>`).join('');
}

/* ---------- Dock ribbon: the sky's colours across the whole forecast ---------- */
function renderRibbon() {
  const d = S.data, span = d.end - d.start, stops = [], marks = [];
  for (let i = 0; i <= 80; i++) {
    const f = frame(d.start + span * i / 80), g = f.clouds / 100, a = f.sun.alt;
    const c = isWet(f) ? '#4d8fdc' : a < -6 ? '#27345c' : a < 5 ? '#d98a62' : g > .7 ? '#9fb1c6' : '#7fbdf2';
    stops.push(`${c} ${(i / 80 * 100).toFixed(1)}%`);
  }
  for (let t = sunTimes(d.start, 0, 0, d.tz).start + 86400; t < d.end; t += 86400) if (t < d.end - span * .07) marks.push(`<span style="left:${(t - d.start) / span * 100}%">${wday(t)}</span>`);
  $('#ribbon').innerHTML = `<div class="bg" style="background:linear-gradient(90deg,${stops})"></div>${marks.join('')}`;
}

/* ---------- Charts ---------- */
const METRICS = {
  temp: { name: 'Temperature', v: p => S.unit === 'f' ? p.temp * 9 / 5 + 32 : p.temp, f: v => `${Math.round(v)}°` },
  pop: { name: 'Rain chance', v: p => p.pop * 100, f: v => `${Math.round(v)}%`, bars: true, lo: 0, hi: 100 },
  wind: { name: 'Wind', v: p => p.wind * (S.unit === 'f' ? 2.237 : 3.6), f: v => `${Math.round(v)} ${S.unit === 'f' ? 'mph' : 'km/h'}`, lo: 0 },
  hum: { name: 'Humidity', v: p => p.hum, f: v => `${Math.round(v)}%`, lo: 0, hi: 100 },
  press: { name: 'Pressure', v: p => p.press * (S.unit === 'f' ? .02953 : 1), f: v => S.unit === 'f' ? v.toFixed(2) : `${Math.round(v)}` },
};
let chart;
function drawChart(el, sets, m, { d, onPick }) {
  const W = el.clientWidth, H = el.clientHeight, L = 52, Rt = 14, top = 24, bot = H - 28, all = sets.flatMap(s => s.points.map(m.v));
  const t0 = Math.max(...sets.map(s => s.points[0].t)), t1 = Math.min(...sets.map(s => s.points.at(-1).t));
  let lo = m.lo ?? Math.min(...all), hi = m.hi ?? Math.max(...all); const raw = Math.max(hi - lo, m === METRICS.press && S.unit === 'f' ? .1 : 4);
  const mag = 10 ** Math.floor(Math.log10(raw / 4)), stepBy = [1, 2, 5, 10].map(n => n * mag).find(n => raw / n <= 5);
  lo = Math.floor(lo / stepBy + 1e-6) * stepBy; hi = Math.ceil(hi / stepBy - 1e-6) * stepBy; if (hi <= lo) hi = lo + stepBy;
  const x = t => L + (t - t0) / (t1 - t0) * (W - L - Rt), y = v => bot - (v - lo) / (hi - lo) * (bot - top);
  let g = '';
  for (let s = dayNo(t0, d.tz) * 86400 - d.tz; s < t1 + 86400; s += 86400) {
    const a = sunTimes(s + 43200, d.place.lat, d.place.lon, d.tz), b = sunTimes(s + 129600, d.place.lat, d.place.lon, d.tz);
    if (sets.length === 1) for (const [n0, n1] of [s === dayNo(t0, d.tz) * 86400 - d.tz ? [s, a.rise] : [0, 0], [a.set, b.rise]]) if (n0 != null && n1 != null) {
      const x0 = clamp(x(n0), L, W - Rt), x1 = clamp(x(n1), L, W - Rt); if (x1 > x0) g += `<rect class="nights" x="${x0}" y="${top}" width="${x1 - x0}" height="${bot - top}"/>`;
    }
    const mid = x(clamp(s + 43200, t0, t1)), w = x(Math.min(s + 86400, t1)) - x(Math.max(s, t0));
    if (w > 34) g += `<text x="${x(Math.max(s, t0)) + w / 2}" y="${H - 6}" text-anchor="middle">${wday(s + 43200, d.tz)}</text>`;
  }
  for (let v = lo; v <= hi + stepBy / 9; v += stepBy) g += `<path class="gridline" d="M${L} ${y(v)}H${W - Rt}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${m.f(v).replace(/ .*/, '')}</text>`;
  sets.forEach((s, n) => {
    const pts = s.points.filter(p => p.t >= t0 && p.t <= t1).map(p => [x(p.t), y(m.v(p)), p]);
    if (m.bars) { const w = Math.max(2, Math.min(16, (W - L - Rt) / pts.length - 2)); g += `<g class="bars">${pts.map(([a, b], i) => { const h = Math.max(bot - b, 1), r = Math.min(4, w / 2, h); return `<path d="M${clamp(a - w / 2, L, W)} ${bot}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z" fill="${s.color}" stroke="none"/>`; }).join('')}</g>`; }
    else {
      let path = `M${pts[0][0]} ${pts[0][1]}`;
      for (let i = 1; i < pts.length; i++) { const [a, b] = pts[i - 1], [c, e] = pts[i], q = (a + c) / 2; path += `C${q} ${b} ${q} ${e} ${c} ${e}`; }
      if (sets.length === 1) g += `<path d="${path}V${bot}H${pts[0][0]}z" fill="${s.color}" fill-opacity=".13" stroke="none"/>`;
      g += `<path class="series" pathLength="1" d="${path}" stroke="${s.color}"/>`;
    }
    if (sets.length === 1 && m !== METRICS.press) for (const pick of [Math.max, Math.min]) {
      const best = pick(...pts.map(p => m.v(p[2]))); if (pick === Math.min && m.lo === 0) continue;
      const p = pts.find(q => m.v(q[2]) === best); g += `<text class="val" x="${clamp(p[0], L + 14, W - 26)}" y="${p[1] + (pick === Math.max ? -9 : 18)}" text-anchor="middle">${m.f(best)}</text>`;
    }
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.name)} over the next five days">${g}<path class="hover" visibility="hidden"/><path class="cursor" d="M0 ${top}V${bot}" visibility="hidden"/></svg><div class="tip"></div>`;
  const hover = el.querySelector('.hover'), cursor = el.querySelector('.cursor'), tip = el.querySelector('.tip');
  const tAt = e => clamp(t0 + (e.clientX - el.getBoundingClientRect().left - L) / (W - L - Rt) * (t1 - t0), t0, t1);
  el.onpointermove = e => {
    const want = tAt(e), t = sets[0].points.reduce((a, p) => p.t >= t0 && Math.abs(p.t - want) < Math.abs(a - want) ? p.t : a, t0), px = x(t);
    hover.setAttribute('d', `M${px} ${top}V${bot}`); hover.setAttribute('visibility', 'visible');
    tip.innerHTML = `${wday(t, d.tz)} ${clock(t, d.tz)}` + sets.map(s => { const f = frame(t, s.d); return `<br>${sets.length > 1 ? `<i style="background:${s.color}"></i>${esc(s.d.place.name)} ` : ''}<b>${m.f(m.v(f))}</b>${sets.length > 1 ? '' : `<br>${esc(f.desc)}`}`; }).join('');
    tip.style.left = `${px > W / 2 ? px - tip.offsetWidth - 12 : px + 12}px`; tip.style.opacity = 1;
  };
  el.onpointerleave = () => { tip.style.opacity = 0; hover.setAttribute('visibility', 'hidden'); };
  el.onclick = e => onPick?.(tAt(e));
  return { mark(t) { const px = x(clamp(t, t0, t1)); cursor.setAttribute('d', `M${px} ${top}V${bot}`); cursor.setAttribute('visibility', 'visible'); } };
}
function renderChart() {
  $('#metrics').innerHTML = Object.entries(METRICS).map(([k, m]) => `<button data-m="${k}" aria-pressed="${k === S.metric}">${m.name}</button>`).join('');
  $('#h-chart').textContent = S.metric === 'press' ? `Next five days (${S.unit === 'f' ? 'inHg' : 'hPa'})` : S.metric === 'wind' ? `Next five days (${S.unit === 'f' ? 'mph' : 'km/h'})` : 'Next five days';
  chart = drawChart($('#chart'), [{ points: S.data.points, color: '#3987e5', d: S.data }], METRICS[S.metric], { d: S.data, onPick: t => { stop(); travel(t); } });
  chart.mark(at());
}

/* ---------- Day list ---------- */
function renderDays() {
  const d = S.data, by = new Map();
  for (const p of d.points) { const k = dayNo(p.t); by.has(k) ? by.get(k).push(p) : by.set(k, [p]); }
  const list = [...by].slice(0, 6), lo = Math.min(...d.points.map(p => p.temp)), hi = Math.max(...d.points.map(p => p.temp)), w = hi - lo || 1;
  $('#days').innerHTML = list.map(([k, ps], i) => {
    const a = Math.min(...ps.map(p => p.temp)), b = Math.max(...ps.map(p => p.temp));
    const rank = p => RANK[kind(p.id)] ?? 0, noon = ps.reduce((m, p) => Math.abs((p.t + d.tz) % 86400 - 46800) < Math.abs((m.t + d.tz) % 86400 - 46800) ? p : m);
    const top = ps.reduce((m, p) => p.pop >= .4 && rank(p) > rank(m) ? p : m, noon);
    return `<div class="day ${S.open === k ? 'open' : ''}" data-k="${k}"><button aria-expanded="${S.open === k}"><b>${i ? wday(ps[0].t) : 'Today'}</b>${icon(top.id, false)}<span class="lo">${T(a)}</span><span class="range"><i style="left:${(a - lo) / w * 100}%;right:${(hi - b) / w * 100}%"></i></span><span>${T(b)}</span></button>
      <div class="more"><div><table><thead><tr><th>Time</th><th>Temp</th><th>Rain</th><th>Wind</th></tr></thead><tbody>${ps.map(p => `<tr><td>${p.t === d.start ? 'Now' : hourOf(p.t)}</td><td>${T(p.temp)}</td><td>${Math.round(p.pop * 100)}%</td><td>${speed(p.wind)}</td></tr>`).join('')}</tbody></table></div></div></div>`;
  }).join('');
}

/* ---------- Detail cards ---------- */
function renderSun(t, f) {
  const d = S.data, s = sunTimes(t, d.place.lat, d.place.lon, d.tz), pts = [];
  for (let i = 0; i <= 48; i++) pts.push([10 + i * 200 / 48, 52 - sun(s.start + i * 1800, d.place.lat, d.place.lon).alt * .52]);
  const sx = 10 + (t - s.start) / 86400 * 200, sy = 52 - f.sun.alt * .52, light = s.rise != null && s.set != null ? (s.set - s.rise + (s.set < s.rise ? 86400 : 0)) : null;
  const gold = Math.abs(f.sun.alt - 1) < 5, today = dayNo(t) === dayNo(d.start);
  const uvw = d.uv == null ? null : d.uv < 3 ? 'low' : d.uv < 6 ? 'moderate' : d.uv < 8 ? 'high' : d.uv < 11 ? 'very high' : 'extreme';
  put('#sun', `<svg class="sunarc" viewBox="0 0 220 104" aria-hidden="true"><path d="M4 52H216" stroke="rgba(190,210,240,.3)" stroke-width="1"/><path d="M${pts.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L')}" stroke="#92a4bf" stroke-width="1.5"/><circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="7" fill="${f.night ? '#5b6d8c' : '#ffc35c'}" stroke="#101b2e" stroke-width="2"/></svg>
    <div class="pair"><div><span>Sunrise</span>${clock(s.rise)}</div><div><span>Sunset</span>${clock(s.set)}</div></div>
    <p class="note" style="margin-top:8px">${gold ? 'Golden hour light. ' : ''}${light ? `${Math.floor(light / 3600)} h ${Math.round(light % 3600 / 60)} min of daylight.` : s.rise == null && s.set == null ? (f.sun.alt > 0 ? 'The sun stays up all day.' : 'The sun stays down all day.') : ''} ${uvw && today ? `Midday UV ${d.uv.toFixed(1)}, ${uvw}.` : ''}</p>`);
}
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
let needle = 0;
function renderWind(f) {
  if (!$('#wind').firstChild) $('#wind').innerHTML = `<svg class="compass" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="44" stroke="rgba(190,210,240,.25)"/>${[...Array(24)].map((_, i) => `<path d="M60 ${i % 6 ? 19 : 17}v4" transform="rotate(${i * 15} 60 60)" stroke="#92a4bf" stroke-width="1.200"/>`).join('')}<text x="60" y="11">N</text><text x="112" y="64">E</text><text x="60" y="118">S</text><text x="8" y="64">W</text><g class="needle"><path d="m60 92-10-28h7V30h6v34h7z" fill="#8fc1ff" stroke="none"/></g></svg><p class="big"></p><p class="note"></p>`;
  needle += ((f.dir - needle) % 360 + 540) % 360 - 180;
  $('.needle').style.transform = `rotate(${needle}deg)`;
  $('#wind .big').textContent = speed(f.wind);
  $('#wind .note').textContent = `From the ${COMPASS[Math.round(f.dir / 45) % 8]}, gusts to ${speed(f.gust)}.`;
}
const AQI = [['Good', 'var(--good)', 'Great for being outside.'], ['Fair', 'var(--good)', 'Fine for most people.'], ['Moderate', 'var(--warn)', 'Sensitive groups may notice it.'], ['Poor', 'var(--serious)', 'Keep hard exercise short.'], ['Very poor', 'var(--crit)', 'Best to stay indoors.']];
function renderAir(t) {
  const a = airAt(t); if (!a) return put('#air', '<p class="note" style="margin-top:12px">Air quality isn\'t available here right now.</p>');
  const [name, color, tip] = AQI[a.main.aqi - 1], mark = a.main.aqi < 3 ? 'm7 12 3.500 3.500L17 9' : a.main.aqi === 3 ? 'M12 7v6M12 16.500v.1' : 'm8 8 8 8m0-8-8 8', c = a.components;
  // Bars run to OpenWeather's "very poor" threshold for each pollutant (µg/m³).
  put('#air', `<p class="big status" style="margin-top:8px"><svg viewBox="0 0 24 24" style="color:${color}" aria-hidden="true"><circle cx="12" cy="12" r="9.500"/><path d="${mark}"/></svg>${name}</p><p class="note">${tip}</p>${[['PM2.5', c.pm2_5, 75], ['PM10', c.pm10, 200], ['Ozone', c.o3, 180], ['NO₂', c.no2, 200]].map(([n, v, m]) => `<div class="poll"><span>${n}</span><div class="meter"><i style="width:${clamp(v / m) * 100}%"></i></div><span>${Math.round(v)}</span></div>`).join('')}<p class="note" style="margin-top:8px;font-size:14px">µg/m³, bar full at “very poor”</p>`);
}
function renderMoon(t) {
  const m = moon(t, S.data.place.lat, S.data.place.lon), k = Math.cos(m.phase * 2 * Math.PI), rx = Math.abs(k) * 40, wax = m.phase <= .5;
  const next = ((.5 - m.phase + 1) % 1) * 29.53, days = Math.round(next);
  put('#moon', `<svg class="moonpic" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="#25344f" stroke="none"/><g ${wax ? '' : 'transform="matrix(-1 0 0 1 100 0)"'}><path d="M50 10A40 40 0 0 1 50 90A${rx.toFixed(1)} 40 0 0 ${k > 0 ? 0 : 1} 50 10z" fill="#e8ecfa" stroke="none"/></g></svg><p class="big" style="font-size:22px">${moonName(m.phase)}</p><p class="note">${Math.round(m.lit * 100)}% lit, ${m.alt > 0 ? 'above' : 'below'} the horizon. ${days === 0 || days >= 29 ? 'Full moon about now.' : `Full moon in ${days} day${days > 1 ? 's' : ''}.`}</p>`);
}
function renderWear(f) {
  const out = [], x = f.feels, uv = S.data.uv;
  out.push(x < -5 ? ['Heavy coat and thermals', 'Cover your hands, ears and face'] : x < 4 ? ['Winter coat', 'With gloves and a hat'] : x < 11 ? ['Warm jacket', 'Over a sweater'] : x < 17 ? ['Light jacket', 'Or a sweater'] : x < 23 ? ['Long sleeves or a tee', 'Comfortable without a jacket'] : x < 30 ? ['T-shirt and shorts', 'Light, breathable fabric'] : ['As light as possible', 'Drink water and find shade']);
  const k = kind(f.id);
  if (k === 'snow') out.push(['Waterproof boots', 'Snow on the ground is likely']);
  else if (f.pop >= .35 || ['rain', 'storm', 'drizzle'].includes(k)) out.push(f.wind > 9 ? ['Rain jacket', 'Too windy for an umbrella'] : ['Umbrella', `${Math.round(f.pop * 100)}% chance of rain`]);
  if (!f.night && f.clouds < 65 && uv >= 3 && f.sun.alt > 20) out.push(['Sunscreen and sunglasses', `Midday UV is around ${Math.round(uv)}`]);
  else if (!f.night && f.clouds < 40 && f.sun.alt < 25) out.push(['Sunglasses', 'The sun is low and bright']);
  if (f.gust > 11 && x < 17) out.push(['Something windproof', `Gusts to ${speed(f.gust)}`]);
  put('#wear', `<ul class="wear">${out.map(([a, b]) => `<li>${a}<span>${b}</span></li>`).join('')}</ul>`);
  const dew = f.dew < 10 ? 'dry' : f.dew < 16 ? 'comfortable' : f.dew < 21 ? 'sticky' : 'muggy';
  put('#facts', [['Humidity', `${Math.round(f.hum)}%`], ['Dew point', `${T(f.dew)}, ${dew}`], ['Pressure', press(f.press)], ['Visibility', dist(f.vis)], ['Cloud cover', `${Math.round(f.clouds)}%`]].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join(''));
}

/* ---------- Planner ---------- */
const bell = (x, best, spread) => Math.exp(-(((x - best) / spread) ** 2));
const dryness = f => (1 - f.pop) ** 1.3 * (['rain', 'storm', 'snow'].includes(kind(f.id)) ? .3 : 1), up = f => f.sun.alt > 0 ? 1 : f.sun.alt > -5 ? .5 : 0;
const airOk = f => { const a = airAt(f.t)?.main.aqi ?? 2; return a <= 3 ? 1 : a === 4 ? .6 : .3; };
const ACTS = [
  ['Go for a run', f => bell(f.feels, 12, 13) * dryness(f) * clamp(1.300 - f.wind / 18) * up(f) * airOk(f)],
  ['Ride a bike', f => bell(f.feels, 19, 13) * dryness(f) * clamp(1.200 - f.wind / 12) * up(f) * airOk(f)],
  ['Have a picnic', f => bell(f.feels, 23, 9) * dryness(f) * clamp(1.200 - f.wind / 11) * (f.sun.alt > 8 ? 1 : 0) * (1 - f.clouds / 300)],
  ['Take photos', f => (Math.abs(f.sun.alt - 2) < 6 ? 1 : f.sun.alt > 0 ? .4 : .05) * dryness(f) * (1 - Math.abs(f.clouds - 35) / 110)],
  ['See the stars', f => f.sun.alt > -12 ? 0 : (1 - f.clouds / 100) ** 1.2 * dryness(f) * (() => { const m = moon(f.t, S.data.place.lat, S.data.place.lon); return m.alt > 0 ? 1 - m.lit * .55 : 1; })()],
  ['Dry laundry', f => f.sun.alt < 5 ? 0 : clamp((f.temp + 2) / 24) * (1 - f.hum / 160) * dryness(f) * clamp(.6 + f.wind / 12) * 1.25],
];
function renderPlan() {
  const d = S.data, hours = []; for (let t = Math.ceil(d.start / 3600) * 3600; t <= d.end; t += 3600) hours.push(frame(t));
  $('#plan').innerHTML = ACTS.map(([name, score]) => {
    const v = hours.map(f => clamp(score(f))); let b = 0; v.forEach((s, i) => { if (s > v[b] + .03) b = i; });
    const cells = []; for (let i = 0; i < hours.length; i += 3) { const s = Math.max(...v.slice(i, i + 3)), j = i + v.slice(i, i + 3).indexOf(s), t = hours[j].t; cells.push(`<button tabindex="-1" data-t="${t}" style="background:rgba(79,155,245,${(.1 + s * .9).toFixed(2)})" title="${wday(t)} ${hourOf(t)}: ${s > .7 ? 'great' : s > .45 ? 'good' : s > .2 ? 'so-so' : 'not ideal'}"></button>`); }
    const f = hours[b], ok = v[b] >= .4;
    return `<div class="act"><b>${name}</b><div class="strip">${cells.join('')}</div>${ok ? `<button class="best" data-t="${f.t}">${cap(dayWord(f.t))} ${hourOf(f.t)}<small>${T(f.temp)}, ${esc(f.desc)}</small></button>` : '<button class="best" disabled>No good window<small>in the next five days</small></button>'}</div>`;
  }).join('');
}

/* ---------- Saved places ---------- */
const glance = new Map(), idOf = p => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
function renderSaved() {
  $('#saved').hidden = !S.saved.length;
  $('#saved').innerHTML = S.saved.map((p, i) => {
    const w = glance.get(idOf(p)), n = w && sun(Date.now() / 1000, p.lat, p.lon).alt < -.8;
    return `<div class="chip ${same(p, S.place) ? 'here' : ''}" style="animation-delay:${savedSeen ? 0 : i * 60}ms;${savedSeen ? 'animation:none' : ''}"><button class="go" data-i="${i}" aria-label="${esc(p.name)}${w ? `, ${T(w.main.temp)}, ${esc(mainWeather(w).description)}` : ''}"><b>${esc(p.name)}</b><span class="t">${w ? T(w.main.temp) : '–'}</span>${w ? icon(mainWeather(w).id, n) : ''}</button><button class="x" data-x="${i}" aria-label="Remove ${esc(p.name)}">×</button></div>`;
  }).join('');
  savedSeen = true;
  const opts = S.saved.filter(p => !same(p, S.place)); if (!opts.some(p => same(p, S.versus))) S.versus = opts[0] ?? null;
  $('#versus').innerHTML = opts.map(p => `<option value="${idOf(p)}" ${same(p, S.versus) ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}
let savedSeen = false;
async function loadGlances() {
  await Promise.all(S.saved.filter(p => !glance.has(idOf(p))).map(async p => { try { glance.set(idOf(p), await api('current', { lat: p.lat, lon: p.lon })); } catch { /* chip keeps its dash */ } }));
  if (S.data) renderSaved();
}
function save() { store.set('saved', S.saved); renderSaved(); renderCompare(); loadGlances(); $('#star').setAttribute('aria-pressed', S.saved.some(x => same(x, S.place))); }
function star() {
  if (!S.place) return; const had = S.saved.some(p => same(p, S.place));
  S.saved = had ? S.saved.filter(p => !same(p, S.place)) : [S.place, ...S.saved]; save(); toast(had ? `Removed ${S.place.name}` : `Saved ${S.place.name}`);
}

/* ---------- Compare ---------- */
let compareRun = 0; const others = new Map();
async function renderCompare() {
  const run = ++compareRun, p = S.versus, el = $('#compare');
  $('.pick').hidden = !p;
  if (!p) { el.innerHTML = '<p class="sub">Save another place with the star, then compare it here.</p>'; return; }
  let o = others.get(idOf(p));
  if (!o || Date.now() - o.fetched > 6e5) {
    try { o = digest(await api('bundle', { lat: p.lat, lon: p.lon }), p); others.set(idOf(p), o); }
    catch (e) { if (run === compareRun) el.innerHTML = `<p class="sub">${esc(e.message)}</p>`; return; }
  }
  if (run !== compareRun) return;
  const a = S.data, A = a.points[0], B = o.points[0], sets = [{ points: a.points, color: '#3987e5', d: a }, { points: o.points, color: '#d95926', d: o }];
  const max = d => Math.max(...d.points.map(q => q.temp)), wet = d => new Set(d.points.filter(isWet).map(q => dayNo(q.t, d.tz))).size;
  const gap = Math.round((o.tz - a.tz) / 1800) / 2, name = esc(p.name);
  el.innerHTML = `<p class="sub">${gap ? `${name} is ${Math.abs(gap)} hour${Math.abs(gap) === 1 ? '' : 's'} ${gap > 0 ? 'ahead' : 'behind'}. ` : 'Both are in the same time zone. '}Times on the chart are for ${esc(S.place.name)}.</p><div class="legend">${sets.map(s => `<span><i style="background:${s.color}"></i>${esc(s.d.place.name)}</span>`).join('')}</div>
    <div class="versus"><div class="chart" style="cursor:default"></div><table><thead><tr><th></th><th>${esc(S.place.name)}</th><th>${name}</th></tr></thead><tbody>${[['Local time', clock(a.start, a.tz), clock(o.start, o.tz)], ['Now', T(A.temp), T(B.temp)], ['Feels like', T(A.feels), T(B.feels)], ['Five-day high', T(max(a)), T(max(o))], ['Humidity', `${A.hum}%`, `${B.hum}%`], ['Wind', speed(A.wind), speed(B.wind)], ['Days with rain or snow', wet(a), wet(o)]].map(r => `<tr>${r.map((c, i) => i ? `<td>${c}</td>` : `<th>${c}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  drawChart(el.querySelector('.chart'), sets, METRICS.temp, { d: a });
}

/* ---------- Map ---------- */
const LAYERS = { precipitation_new: 'Rain', clouds_new: 'Clouds', temp_new: 'Temperature', wind_new: 'Wind', pressure_new: 'Pressure' };
let map, pin, overlay, layer = 'precipitation_new';
function setLayer(name) {
  layer = name; $('#layers').innerHTML = Object.entries(LAYERS).map(([k, v]) => `<button data-l="${k}" aria-pressed="${k === name}">${v}</button>`).join('');
  if (!map) return; const old = overlay;
  overlay = L.tileLayer(`/api/tile?layer=${name}&z={z}&x={x}&y={y}`, { className: 'wxlayer', maxZoom: 12, attribution: 'Weather © OpenWeather' }).addTo(map);
  if (old) setTimeout(() => old.remove(), 400);
}
function initMap() {
  if (map || !S.data || !window.L) return;
  map = L.map('map', { scrollWheelZoom: false, minZoom: 2, maxZoom: 12, worldCopyJump: true }).setView([S.place.lat, S.place.lon], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { className: 'basemap', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  setLayer(layer); moveMap();
  map.on('click', async e => { const { lat, lng: lon } = e.latlng.wrap(); go({ lat, lon }); });
}
function moveMap() {
  if (!map) return; const c = [S.place.lat, S.place.lon]; pin?.remove();
  pin = L.marker(c, { icon: L.divIcon({ className: 'pin', iconSize: [16, 16] }), title: S.place.name }).addTo(map);
  calm.matches ? map.setView(c) : map.flyTo(c, Math.max(map.getZoom(), 5), { duration: 1.2 });
}
async function go({ lat, lon }) {
  let p = null; try { p = await api('reverse', { lat, lon }); } catch { /* fall back to coordinates */ }
  show({ name: p?.name ?? `${Math.abs(lat).toFixed(1)}°${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(1)}°${lon < 0 ? 'W' : 'E'}`, state: p?.state, country: p?.country, lat, lon });
}

/* ---------- Search ---------- */
const q = $('#q'), box = $('#results'); let hits = [], pick = 0, wait, asked = 0;
function closeSearch() { asked++; clearTimeout(wait); box.hidden = true; hits = []; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant'); }
function paintHits() {
  box.innerHTML = hits.length ? hits.map((p, i) => `<li role="option" id="hit${i}" data-i="${i}" aria-selected="${i === pick}">${esc(p.name)}<span>${esc([p.state, p.country].filter(Boolean).join(', '))}</span></li>`).join('') : '<li class="none">No places match. Check the spelling.</li>';
  box.hidden = false; q.setAttribute('aria-expanded', 'true'); if (hits.length) q.setAttribute('aria-activedescendant', `hit${pick}`);
}
async function look() {
  const text = q.value.trim(), n = ++asked; if (text.length < 2) { closeSearch(); return false; }
  try { const r = await api('search', { q: text }); if (n !== asked) return false; hits = r; pick = 0; paintHits(); return true; } catch (e) { toast(e.message); return false; }
}
function choose(i) { const p = hits[i]; if (!p) return; q.value = ''; closeSearch(); q.blur(); show(p); scrollTo({ top: 0 }); }
q.oninput = () => { clearTimeout(wait); asked++; hits = []; wait = setTimeout(look, 260); };
q.onkeydown = e => {
  if (e.key === 'Escape') { q.value = ''; closeSearch(); q.blur(); }
  if (/^Arrow(Up|Down)$/.test(e.key) && hits.length) { e.preventDefault(); pick = (pick + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; paintHits(); }
};
$('#search').onsubmit = async e => { e.preventDefault(); clearTimeout(wait); if (hits.length || await look()) choose(pick); };
box.onmousedown = e => { e.preventDefault(); const li = e.target.closest('[data-i]'); if (li) choose(+li.dataset.i); };
q.onblur = closeSearch;

/* ---------- Controls ---------- */
function unit(u) { S.unit = u; store.set('unit', u); document.querySelectorAll('[data-unit]').forEach(b => b.setAttribute('aria-pressed', b.dataset.unit === u)); if (S.data) renderAll(); }
function locate() {
  if (!navigator.geolocation) return toast('This browser can\'t share your location.');
  toast('Finding where you are…');
  navigator.geolocation.getCurrentPosition(g => go({ lat: g.coords.latitude, lon: g.coords.longitude }), () => toast('Location is blocked. Allow it in your browser, or search instead.'), { timeout: 12000 });
}
function sounds() { if (!S.data) return; const on = sound.toggle(scene(frame(at()))); $('#sound').setAttribute('aria-pressed', on); toast(on ? 'Weather sounds on' : 'Weather sounds off'); }
function speak() {
  if (!S.data || !window.speechSynthesis) return; if (speechSynthesis.speaking) return speechSynthesis.cancel();
  const f = frame(at()); speechSynthesis.speak(new SpeechSynthesisUtterance(`${S.place.name}, ${S.t == null ? 'right now' : `${dayWord(at())} at ${clock(at())}`}. ${deg(f.temp)} degrees, ${f.desc}. Feels like ${deg(f.feels)}. ${S.t == null ? $('#story').textContent.replaceAll('°', ' degrees') : ''}`));
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.t) { stop(); travel(+d.t); } else if (d.unit) unit(d.unit);
  else if (d.m) { S.metric = d.m; renderChart(); } else if (d.l) setLayer(d.l);
  else if (d.x) { S.saved = S.saved.filter((_, i) => i !== +d.x); save(); } else if (b.matches('.go')) show(S.saved[+d.i]);
  else if (b.parentElement.matches('.day')) { const el = b.parentElement, k = +el.dataset.k; S.open = S.open === k ? null : k; document.querySelectorAll('.day').forEach(x => { const o = +x.dataset.k === S.open; x.classList.toggle('open', o); x.firstElementChild.setAttribute('aria-expanded', o); }); }
});
$('#time').oninput = e => { stop(); travel(+e.target.value); };
$('#versus').onchange = e => { S.versus = S.saved.find(p => idOf(p) === e.target.value); renderCompare(); };
Object.entries({ play, tonow: () => { stop(); travel(null); }, star, locate, sound: sounds, speak, help: () => $('#keys').showModal() }).forEach(([id, fn]) => { $('#' + id).onclick = fn; });
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || $('#keys').open || e.target.matches('#q,select')) return;
  const nudge = s => { stop(); if (S.data) travel(at() + s); };
  const run = { '/': () => q.focus(), n: () => { stop(); travel(null); }, u: () => unit(S.unit === 'f' ? 'c' : 'f'), f: star, l: locate, s: sounds, r: speak, '?': () => $('#keys').showModal(), ArrowLeft: () => nudge(-3600), ArrowRight: () => nudge(3600) }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (e.key === ' ' && !e.target.closest('button,a')) { e.preventDefault(); play(); } else if (run && !(e.target.closest('#map') && e.key.startsWith('Arrow'))) { e.preventDefault(); run(); }
});
let resizing, width = innerWidth;
addEventListener('resize', () => { if (innerWidth === width) return; width = innerWidth; clearTimeout(resizing); resizing = setTimeout(() => { if (S.data) { renderChart(); renderCompare(); } }, 150); });
setInterval(() => { if (!document.hidden && S.place && !playId && Date.now() - S.data.fetched > 6e5) { glance.clear(); show(S.place, true); loadGlances(); } }, 60000);

/* ---------- Start ---------- */
const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); } }), { rootMargin: '0px 0px -40px' });
document.querySelectorAll('.card').forEach(c => { c.classList.add('js-reveal'); seen.observe(c); });
const mapSeen = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && S.data) { initMap(); if (map) mapSeen.disconnect(); } }, { rootMargin: '300px' });
setLayer(layer); unit(S.unit);
(async () => {
  if (!S.saved) { try { S.saved = await api('seeds'); store.set('saved', S.saved); } catch (e) { S.saved = []; toast(e.message); } }
  await show(store.get('last', null) ?? S.saved[0] ?? { name: 'New York', country: 'US', lat: 40.7128, lon: -74.006 });
  mapSeen.observe($('#map')); loadGlances();
})();
