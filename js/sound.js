// Everything audible is synthesised here; there are no samples.
const SCENES = {
  index: { drone: [98, 147, 220], gain: 0.05, cut: 700, pluck: { every: 3.2, notes: [392, 440, 587, 659, 784], g: 0.035, kind: 'soft' } },
  galaxy: { drone: [41.2, 61.7, 123.5, 185], gain: 0.11, cut: 520, noise: { f: 160, q: 0.5, g: 0.08, lfo: 0.05 }, pluck: { every: 1.7, notes: [740, 988, 1109, 1480], g: 0.016, kind: 'glass' }, hit: 'fall' },
  cloud: { drone: [73.4, 110, 146.8, 220], gain: 0.06, cut: 460, noise: { f: 520, q: 0.35, g: 0.12, lfo: 0.08, lift: 0.3 }, hit: 'thunder' },
  aurora: { drone: [73.4, 110, 164.8, 220, 277.2], gain: 0.07, cut: 380, lift: 1400, noise: { f: 420, q: 0.5, g: 0.035, lfo: 0.05, lift: 0.08 }, pluck: { every: 2.1, notes: [554, 659, 740, 880, 1109], g: 0.022, kind: 'glass' }, hit: 'glass' },
  earth: { drone: [55, 82.4, 110, 164.8, 220], gain: 0.08, cut: 420, noise: { f: 240, q: 0.4, g: 0.05, lfo: 0.04 }, pluck: { every: 2.6, notes: [440, 554, 659, 831, 988], g: 0.018, kind: 'glass' }, hit: 'soft' },
  smoke: { drone: [98, 146.8, 233], gain: 0.045, cut: 520, lift: 900, noise: { f: 700, q: 0.4, g: 0.03, lfo: 0.11, lift: 0.22 }, hit: 'soft' },
  gravity: { drone: [32.7, 49, 65.6, 98.4], gain: 0.2, cut: 210, noise: { f: 90, q: 0.6, g: 0.22, lfo: 0.06 }, hit: 'fall' },
  flock: { drone: [110, 164.8], gain: 0.028, cut: 500, noise: { f: 900, q: 0.5, g: 0.035, lfo: 0.13, lift: 0.22, flutter: 13 }, pluck: { every: 1.1, notes: [2600, 3100, 3500, 4200], g: 0.012, kind: 'chirp' } },
  ink: { drone: [130.8, 196], gain: 0.035, cut: 420, pluck: { every: 4, notes: [523, 587, 698, 784, 880], g: 0.03, kind: 'drop' }, hit: 'drop' },
  light: { drone: [146.8, 220, 277.2, 440], gain: 0.05, cut: 800, lift: 3200, pluck: { every: 2.6, notes: [587, 740, 880, 1109], g: 0.025, kind: 'glass' }, hit: 'glass' },
  sea: { noise: { f: 420, q: 0.3, g: 0.2, lfo: 0.09, lift: 0.4 }, noise2: { f: 2300, q: 0.4, g: 0.035, lfo: 0.14, lift: 0.09 }, drone: [55, 82.4], gain: 0.05, cut: 180 },
  frost: { drone: [185, 277.2, 415.3], gain: 0.03, cut: 1100, pluck: { every: 0.8, notes: [1109, 1245, 1480, 1661, 1865, 2217], g: 0.018, kind: 'glass' }, hit: 'glass' },
  diamond: { drone: [207.7, 311.1, 415.3], gain: 0.028, cut: 1200, pluck: { every: 0.9, notes: [1245, 1397, 1661, 1865, 2489, 2794], g: 0.02, kind: 'glass' }, hit: 'glass' },
};
export class Sound {
  constructor() { this.on = false; this.level = 0; this.id = 'index'; this.next = 1; this.lastHit = 0; }
  boot() {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return false;
    const c = this.c = new C();
    this.out = c.createGain(); this.out.gain.value = 0;
    const comp = c.createDynamicsCompressor(); this.out.connect(comp).connect(c.destination);
    const len = c.sampleRate * 3, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    this.verb = c.createConvolver(); this.verb.buffer = ir; const wet = c.createGain(); wet.gain.value = 0.5; this.verb.connect(wet).connect(this.out);
    const nb = this.nb = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), n = nb.getChannelData(0); let b = 0;
    for (let i = 0; i < n.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); n[i] = b * 5 + (Math.random() * 2 - 1) * 0.15; }
    return true;
  }
  toggle() {
    if (!this.c && !this.boot()) return false;
    this.on = !this.on; if (this.on) { this.c.resume(); this.scene(this.id); }
    this.fade(this.on ? 0.9 : 0); return this.on;
  }
  fade(v) { if (this.c) this.out.gain.setTargetAtTime(v, this.c.currentTime, 0.25); }
  hush(b) { if (this.c && this.on) this.fade(b ? 0 : 0.9); }
  scene(id) {
    this.id = id || 'index'; this.level = 0; if (!this.c || !this.on) return;
    const c = this.c, now = c.currentTime, S = SCENES[this.id];
    if (this.bed) { const b = this.bed; b.g.gain.setTargetAtTime(0, now, 0.4); setTimeout(() => { b.src.forEach((s) => s.stop()); b.g.disconnect(); }, 2500); }
    const g = c.createGain(), src = []; g.gain.value = 0; g.gain.setTargetAtTime(1, now, 1.2); g.connect(this.out); g.connect(this.verb);
    const osc = (f, type = 'sine') => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.start(); src.push(o); return o; };
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = S.cut; lp.connect(g);
    S.drone.forEach((f, i) => { const a = c.createGain(); a.gain.value = S.gain / (1 + i * 0.35); for (const d of [-0.18, 0.21]) osc(f * (1 + d / 100), 'triangle').connect(a); const l = osc(0.05 + i * 0.031), lg = c.createGain(); lg.gain.value = a.gain.value * 0.5; l.connect(lg).connect(a.gain); a.connect(lp); });
    const beds = [S.noise, S.noise2].filter(Boolean).map((n) => {
      const s = c.createBufferSource(); s.buffer = this.nb; s.loop = true; s.start(0, Math.random() * 3); src.push(s);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = n.f; f.Q.value = n.q; const a = c.createGain(); a.gain.value = n.g;
      const l = osc(n.lfo), lg = c.createGain(); lg.gain.value = n.g * 0.6; l.connect(lg).connect(a.gain);
      let end = a; if (n.flutter) { const fl = c.createGain(); fl.gain.value = 0.7; const o = osc(n.flutter), og = c.createGain(); og.gain.value = 0.3; o.connect(og).connect(fl.gain); a.connect(fl); end = fl; }
      s.connect(f).connect(a); end.connect(g); return { n, a };
    });
    this.bed = { g, src, lp, beds, S };
  }
  tick(dt) {
    if (!this.on || !this.bed) return;
    const { S, lp, beds } = this.bed, now = this.c.currentTime;
    for (const b of beds) if (b.n.lift) b.a.gain.setTargetAtTime(b.n.g + b.n.lift * this.level, now, 0.25);
    if (S.lift) lp.frequency.setTargetAtTime(S.cut + S.lift * this.level, now, 0.2);
    this.next -= dt; if (S.pluck && this.next < 0) { this.next = S.pluck.every * (0.4 + Math.random() * 1.3); this.voice(S.pluck.kind, S.pluck.notes[(Math.random() * S.pluck.notes.length) | 0], S.pluck.g * (0.5 + Math.random() * 0.5), Math.random() * 1.4 - 0.7); }
  }
  hit(x = 0.5, g = 1) {
    if (!this.on || !this.bed) return; const S = this.bed.S, now = this.c.currentTime; if (!S.hit || now - this.lastHit < 0.05) return; this.lastHit = now;
    const n = S.pluck?.notes || [220]; this.voice(S.hit, n[Math.min(n.length - 1, (x * n.length) | 0)], 0.09 * g, x * 1.6 - 0.8);
  }
  voice(kind, f, g, pan) {
    const c = this.c, t = c.currentTime, a = c.createGain(), p = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (p.pan) p.pan.value = pan;
    a.connect(p); p.connect(this.out); p.connect(this.verb);
    const V = { soft: [[1, 1], 0.06, 2.6], glass: [[1, 1, 2.76, 0.4, 5.4, 0.16], 0.003, 2.2], wood: [[1, 1, 3.9, 0.22], 0.004, 0.5], drop: [[1, 1], 0.004, 0.28], chirp: [[1, 1], 0.02, 0.12], fall: [[1, 1, 1.5, 0.5], 0.05, 3.2], thunder: [[0.2, 1, 0.31, 0.8, 0.47, 0.5], 0.02, 3.5] }[kind], [parts, at, dec] = V;
    a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(g, t + at); a.gain.exponentialRampToValueAtTime(0.0001, t + at + dec);
    if (kind === 'thunder') { const s = c.createBufferSource(), q = c.createBiquadFilter(), v = c.createGain(); s.buffer = this.nb; q.type = 'lowpass'; q.frequency.setValueAtTime(900, t); q.frequency.exponentialRampToValueAtTime(70, t + 3); v.gain.value = 9; s.connect(q).connect(v).connect(a); s.start(t, Math.random()); s.stop(t + 3.6); }
    for (let i = 0; i < parts.length; i += 2) { const o = c.createOscillator(), q = c.createGain(), F = f * parts[i]; q.gain.value = parts[i + 1]; o.frequency.setValueAtTime(F, t);
      if (kind === 'drop') { o.frequency.setValueAtTime(F * 0.6, t); o.frequency.exponentialRampToValueAtTime(F * 1.5, t + 0.12); } if (kind === 'chirp') o.frequency.exponentialRampToValueAtTime(F * 0.75, t + 0.1); if (kind === 'fall') o.frequency.exponentialRampToValueAtTime(F * 0.12, t + 3);
      o.connect(q).connect(a); o.start(t); o.stop(t + at + dec + 0.05); }
  }
}
