// Sun and moon positions, good to a fraction of a degree. Times are unix seconds.
const R = Math.PI / 180, TILT = 23.4397 * R;
const days = t => t / 86400 + 2440587.5 - 2451545;

function horizontal(ra, dec, d, lat, lon) {
  let H = (280.16 + 360.9856235 * d + lon) * R - ra;
  H = Math.atan2(Math.sin(H), Math.cos(H));
  const p = lat * R;
  return { alt: Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)) / R, hour: H };
}
function sunLongitude(d) {
  const M = (357.5291 + 0.98560028 * d) * R;
  return M + (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) * R + 102.9372 * R + Math.PI;
}
export function sun(t, lat, lon) {
  const d = days(t), L = sunLongitude(d);
  return horizontal(Math.atan2(Math.sin(L) * Math.cos(TILT), Math.cos(L)), Math.asin(Math.sin(TILT) * Math.sin(L)), d, lat, lon);
}
export function moon(t, lat, lon) {
  const d = days(t);
  const M = (134.963 + 13.064993 * d) * R, F = (93.272 + 13.22935 * d) * R;
  const l = (218.316 + 13.176396 * d) * R + 6.289 * R * Math.sin(M), b = 5.128 * R * Math.sin(F);
  const ra = Math.atan2(Math.sin(l) * Math.cos(TILT) - Math.tan(b) * Math.sin(TILT), Math.cos(l));
  const dec = Math.asin(Math.sin(b) * Math.cos(TILT) + Math.cos(b) * Math.sin(TILT) * Math.sin(l));
  const turn = (l - sunLongitude(d)) / (2 * Math.PI);
  const phase = turn - Math.floor(turn);
  return { ...horizontal(ra, dec, d, lat, lon), phase, lit: (1 - Math.cos(phase * 2 * Math.PI)) / 2 };
}
export function moonName(p) {
  return ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'][Math.round(p * 8) % 8];
}
// Sunrise and sunset for the local day containing t. Either is null when it doesn't happen (polar day or night).
const memo = new Map();
export function sunTimes(t, lat, lon, tz) {
  const start = Math.floor((t + tz) / 86400) * 86400 - tz, key = [start, lat, lon].join();
  if (memo.has(key)) return memo.get(key);
  const out = { start, rise: null, set: null }, step = 600, edge = -0.833;
  let prev = sun(start, lat, lon).alt;
  for (let s = start + step; s <= start + 86400; s += step) {
    const alt = sun(s, lat, lon).alt;
    const at = s - step + step * (edge - prev) / (alt - prev);
    if (prev < edge && alt >= edge) out.rise ??= at;
    if (prev >= edge && alt < edge) out.set = at;
    prev = alt;
  }
  memo.set(key, out);
  return out;
}
