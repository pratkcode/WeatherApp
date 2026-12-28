// Rain and wind made from filtered noise, so there are no audio files to load.
let ctx, rain, wind, tone;
export let playing = false;
function start() {
  ctx = new AudioContext();
  const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const voice = (type, freq) => {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf; src.loop = true; f.type = type; f.frequency.value = freq; g.gain.value = 0;
    src.connect(f).connect(g).connect(ctx.destination); src.start(); return { f, g };
  };
  rain = voice('highpass', 1400); wind = voice('lowpass', 320);
  tone = ctx.createOscillator(); const depth = ctx.createGain();
  tone.frequency.value = .13; depth.gain.value = 130; tone.connect(depth).connect(wind.f.frequency); tone.start();
}
export function toggle(scene) {
  playing = !playing;
  if (playing && !ctx) start();
  if (playing) ctx.resume();
  update(scene); return playing;
}
export function update(s) {
  if (!ctx) return;
  const t = ctx.currentTime;
  rain.g.gain.setTargetAtTime(playing ? s.rain * .09 : 0, t, .5);
  wind.g.gain.setTargetAtTime(playing ? Math.min(.35, .03 + s.wind * .02) : 0, t, .7);
}
