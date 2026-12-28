// Weather icons, drawn once and coloured by what they show.
const CLOUD = 'M17 45a9 9 0 0 1 1-18 14 14 0 0 1 27-2 10 10 0 0 1 2 20z';
const cloud = (c = '#e3ebf6', y = 0) => `<path transform="translate(0 ${y})" d="${CLOUD}" fill="${c}" stroke="none"/>`;
const sunAt = (x, y, r) => `<g class="spin" style="--o:${x}px ${y}px" stroke="#ffc35c" stroke-width="3">${[...Array(8)].map((_, i) => {
  const a = i * Math.PI / 4, p = k => `${(x + Math.cos(a) * k).toFixed(1)} ${(y + Math.sin(a) * k).toFixed(1)}`; return `<path d="M${p(r + 5)}L${p(r + 9)}"/>`;
}).join('')}</g><circle cx="${x}" cy="${y}" r="${r}" fill="#ffc35c" stroke="none"/>`;
const moonAt = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M6-15A16 16 0 1 0 15 7 13 13 0 0 1 6-15z" fill="#dfe5fb" stroke="none"/>`;
const drops = xs => xs.map(x => `<path class="fall" d="m${x} 49-3 8" stroke="#6db0ff" stroke-width="3"/>`).join('');
export const kind = id => id < 300 ? 'storm' : id < 400 ? 'drizzle' : id < 600 ? 'rain' : id < 700 ? 'snow' : id === 771 || id === 781 ? 'wind' : id < 800 ? 'fog' : id === 800 ? 'clear' : id <= 802 ? 'partly' : 'cloud';
export function icon(id, night) {
  const k = kind(id), body = {
    clear: () => night ? moonAt(31, 32, 1.25) : sunAt(32, 32, 13),
    partly: () => (night ? moonAt(43, 21, .75) : sunAt(42, 22, 9)) + cloud('#e3ebf6', 5),
    cloud: () => `<g transform="translate(15 -5) scale(.8)">${cloud('#93a5bf')}</g>` + cloud('#e3ebf6', 6),
    rain: () => cloud('#c3d0e2', -3) + drops([22, 32, 42]),
    drizzle: () => (night ? '' : sunAt(43, 18, 8)) + cloud('#d5dfed', -1) + drops([27, 39]),
    storm: () => cloud('#a5b4ca', -3) + '<path class="bolt" d="m34 38-8 12h7l-3 11 11-15h-7l4-8z" fill="#ffc35c" stroke="none"/>',
    snow: () => cloud('#d5dfed', -3) + [22, 32, 42].map((x, i) => `<circle class="fall" cx="${x}" cy="${51 + i % 2 * 5}" r="2.6" fill="#fff" stroke="none"/>`).join(''),
    fog: () => '<g stroke="#c3d0e2" stroke-width="4"><path class="fall" d="M14 22h30"/><path class="fall" d="M20 32h32"/><path class="fall" d="M12 42h34"/></g>',
    wind: () => '<g stroke="#c3d0e2" stroke-width="4"><path d="M10 26h28a7 7 0 1 0-7-7"/><path d="M10 36h38a7 7 0 1 1-7 7"/></g>',
  }[k]();
  return `<svg class="wx" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
}
