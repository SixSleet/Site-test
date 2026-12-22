import { HEAD, COMMON, clamp, ease, lerp } from '../gl.js';

// The sheet is a list of drops, comb strokes and stirs. To colour a pixel we run
// the list backwards until we land inside a drop. Old entries are baked away.
const MAX = 192;
const SHEET = (n) => HEAD + COMMON + `
uniform sampler2D uOps,uBase; uniform int uN,uFrom; uniform vec2 uHalf; uniform vec2 uRes; uniform float uHasBase; uniform vec3 uPal[6]; out vec4 o;
vec3 solve(vec2 p){
  for(int i=uN-1;i>=uFrom;i--){ vec4 a=texelFetch(uOps,ivec2(0,i),0),b=texelFetch(uOps,ivec2(1,i),0);
    if(b.w<.5){ vec2 q=p-a.xy; float d2=dot(q,q),r2=a.z*a.z; if(d2<r2){ float e=sqrt(d2/r2); vec3 c=uPal[int(b.x)];
          // pigment gathers at the rim as a drop spreads
          return b.x<.5?c:mix(mix(c,uPal[0],.13*(1.-smoothstep(.0,.9,e))),c*.82,smoothstep(.86,1.,e)*.55); }
      p=a.xy+q*sqrt(1.-r2/d2); }
    else if(b.w<1.5){ vec2 n=vec2(-a.y,a.x); float s=dot(p,n)/a.z+a.w; float d=abs(fract(s)-.5)*2.; float wob=b.z*sin(dot(p,a.xy)*9.);
      s=(dot(p,n)+wob)/a.z+a.w; d=1.-abs(fract(s)-.5)*2.; float k=b.y>.5?sinh(1.6*(1.-d))/sinh(1.6)*(mod(floor(s+.5),2.)*2.-1.):cosh(2.6*(1.-d))/cosh(2.6);
      p-=a.xy*b.x*k; }
    else { vec2 r=p-a.xy; float s2=b.x*b.x,g=exp(-dot(r,r)/(2.*s2)); float k=a.z*r.y-a.w*r.x; p-=vec2(a.z-k*r.y/s2,a.w+k*r.x/s2)*g; } }
  return uHasBase>.5?texture(uBase,p/uHalf*.5+.5).rgb:uPal[0]; }
void main(){ vec2 px=2.*uHalf/uRes; vec2 p=(gl_FragCoord.xy-.5*uRes)*px; vec3 c=vec3(0.);
  ${n === 1 ? 'c=solve(p);' : `for(int k=0;k<4;k++){ vec2 j=vec2(k<2?-.125:.375,k%2==0?.375:-.125); if(k>1)j-=vec2(.25,0.)*float(k%2); c+=solve(p+(j-.06)*px); } c*=.25;`}
  o=vec4(c,1.); }`;
const SHOW = HEAD + COMMON + `
uniform sampler2D uS,uNoise; uniform vec2 uRes,uHalf,uTip; uniform float uT,uWet,uFade; uniform vec3 uPaper; uniform vec4 uRing[4]; out vec4 o;
float H(vec2 p){ float h=(texture(uNoise,p*.55+uT*.006).r+.5*texture(uNoise,p*1.3-uT*.009).g)*.03;
  for(int i=0;i<4;i++){ vec4 r=uRing[i]; if(r.w<=0.)continue; float d=length(p-r.xy)-r.z*.5; h+=r.w*.006*sin(d*75.)*exp(-d*d*90.); } return h; }
void main(){ float asp=uRes.x/uRes.y; vec2 p=(gl_FragCoord.xy/uRes-.5)*vec2(asp,1.); vec2 e=vec2(.004,0.);
  vec2 g=vec2(H(p+e)-H(p-e),H(p+e.yx)-H(p-e.yx))/.008;
  // the bath sways: sheet is sampled through the moving surface
  vec2 sw=.006*vec2(sin(p.y*4.+uT*.5)+.6*sin(p.y*7.3-uT*.37),cos(p.x*4.6-uT*.43)+.6*cos(p.x*6.7+uT*.31));
  vec3 c=texture(uS,(p+sw-g*.012)/uHalf*.5+.5).rgb;
  float f=texture(uNoise,p*vec2(2.1,9.)).r*.5+texture(uNoise,p*vec2(11.,3.)+.4).g*.5; c*=.965+.07*f;
  vec3 n=normalize(vec3(-g*1.7,1.)); float sp=pow(max(dot(n,normalize(vec3(-.35,.62,1.))),0.),42.); c+=vec3(.95,.98,1.)*sp*.105; c*=.95+.05*n.y+.03*n.x+.02;
  c=mix(uPaper,c,uFade); vec2 v=gl_FragCoord.xy/uRes-.5; c*=1.-.24*dot(v,v); o=vec4(dither(c,gl_FragCoord.xy),1.); }`;

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
// first colour is the paper showing through clear drops
const PALETTES = [
  ['#e8ebee', '#16224d', '#b92f40', '#2f6f86', '#e2a23a', '#0d1126'],
  ['#f1e3dc', '#5b1a33', '#e2603f', '#f0b2a0', '#1e3a44', '#8f2f3c'],
  ['#dfe9e1', '#0f4a44', '#d9b13b', '#5aa38d', '#1a1e2c', '#c65b3a'],
  ['#e7e2f0', '#33205f', '#cf4b85', '#7f8fd6', '#f2b84b', '#160f2e'],
  ['#ece9df', '#1b1b1f', '#6f7780', '#b3372c', '#2b3f5c', '#a9adb0'],
];
const rand = (a, b) => a + Math.random() * (b - a);

export default class Ink {
  constructor(env) {
    this.env = env; this.maxPixels = [0.75e6, 1.5e6, 3.4e6][env.tier];
    this.sheet = env.program(SHEET(1)); this.sharp = env.program(SHEET(4)); this.show = env.program(SHOW);
    this.noise = env.noise(256, 4, 6, 5);
    this.ops = []; this.data = new Float32Array(MAX * 8); this.tex = env.texture(2, MAX, 'data32', { filter: 'nearest' });
    this.pi = (Math.random() * PALETTES.length) | 0; this.queue = []; this.wait = 0; this.fade = 1; this.rings = []; this.color = 1;
    this.fresh();
  }
  get pal() { return PALETTES[this.pi]; }
  fresh() { this.ops = []; this.kept = 0; this.hasBase = false; this.dirty = true; this.queue = this.script(); this.wait = 0.2; this.done = 0; this.pi = (this.pi + 1) % PALETTES.length; this.own = false; }
  resize(w, h) {
    const m = 1.1; this.half = [w / h / 2 * m, 0.5 * m];
    const old = [this.sheetA, this.cache, this.fine], oldB = this.base;
    for (const k of ['cache', 'fine']) this[k] = this.env.target(Math.round(w * m), Math.round(h * m), 'rgba8');
    this.kept = 0;
    this.sheetA = this.env.target(Math.round(w * m), Math.round(h * m), 'rgba8');
    // a resize keeps the picture: what was baked is carried over by redrawing
    this.base = this.env.target(Math.round(w * m), Math.round(h * m), 'rgba8');
    if (oldB && this.hasBase) { const keep = this.ops; this.ops = []; this.env.pass(this.sheet, this.base, this.u(oldB.tex, this.lastHalf)); this.ops = keep; }
    this.env.free(...old, oldB); this.lastHalf = this.half; this.dirty = true;
    if (!this.asp) { this.asp = w / h; this.queue = this.script(); }
    this.asp = w / h;
  }
  u(base, from = 0, to = this.ops.length) { return { uOps: this.tex, uBase: base, uN: to, uFrom: from, uHalf: this.half, uRes: [this.sheetA.w, this.sheetA.h], uHasBase: this.hasBase || from ? 1 : 0, uPal: this.pal.flatMap(hex) }; }

  /* operations */
  drop(x, y, r, c, time = 1.1) { const o = { k: 0, x, y, r: 0.0001, to: r, c, t: 0, time }; this.add(o); this.rings.push({ x, y, r: 0, a: 1 }); this.rings = this.rings.slice(-4); return o; }
  comb(ang, spacing, amp, alt = 0, wob = 0, time = 2.2) { this.add({ k: 1, dx: Math.cos(ang), dy: Math.sin(ang), sp: spacing, off: Math.random(), amp: 0, to: amp, alt, wob, t: 0, time }); }
  stir(x, y, mx, my, s) { const o = { k: 2, x, y, mx, my, s }; this.add(o); return o; }
  add(o) { this.ops.push(o); this.dirty = true; if (this.ops.length > MAX - 6) this.bake(56); }
  upload() {
    const d = this.data;
    this.ops.forEach((o, i) => d.set(o.k === 0 ? [o.x, o.y, o.r, 0, o.c, 0, 0, 0] : o.k === 1 ? [o.dx, o.dy, o.sp, o.off, o.amp, o.alt, o.wob, 1] : [o.x, o.y, o.mx, o.my, o.s, 0, 0, 2], i * 8));
    this.env.update(this.tex, 2, MAX, 'data32', d);
  }
  // Only when the list is full: fold the oldest entries into a base image.
  bake(n) {
    const rest = this.ops.slice(n); this.ops = this.ops.slice(0, n);
    for (const o of this.ops) if (o.time) { if (o.k) o.amp = o.to; else o.r = o.to; o.time = 0; }
    this.upload(); this.env.pass(this.sharp, this.fine, this.u(this.base.tex));
    const b = this.base; this.base = this.fine; this.fine = b; this.hasBase = true; this.ops = rest; this.kept = 0; this.dirty = true;
  }
  // While things move: settled entries come from a cached image, solved fresh
  // from the list each time so blur never accumulates.
  render() {
    let still = 0; while (still < this.ops.length && !this.ops[still].time && this.ops[still] !== this.live) still++;
    this.upload();
    if (still - this.kept > 22 || (this.kept === 0 && still > 8)) { this.env.pass(this.sheet, this.cache, this.u(this.base.tex, 0, still)); this.kept = still; }
    this.env.pass(this.sheet, this.sheetA, this.u(this.kept ? this.cache.tex : this.base.tex, this.kept));
    this.dirty = false; this.band = 0; this.calm = 0;
  }
  // Once it rests: re-solve the whole list at four samples a pixel, a strip per frame.
  refine(dt) {
    const N = 16, gl = this.env.gl; this.calm += dt;
    if (this.calm < 0.12 || this.band >= N) return;
    const y = Math.floor(this.fine.h * this.band / N), y1 = Math.floor(this.fine.h * (this.band + 1) / N);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, y, this.fine.w, y1 - y);
    this.env.pass(this.sharp, this.fine, this.u(this.base.tex)); gl.disable(gl.SCISSOR_TEST); this.band++;
  }

  // The sheet it makes when nobody is touching it.
  script() {
    const a = (this.asp || 1.6) / 2, q = [], area = Math.sqrt(a / 0.8), add = (w, f) => q.push([w, f]);
    const kind = this.kind = ((this.kind ?? -1) + 1) % 3, inks = [1, 2, 3, 4, 5].sort(() => Math.random() - 0.5);
    if (kind === 0) { // suminagashi rings, then a breath across them
      const cs = Array.from({ length: a > 0.6 ? 5 : 4 }, (_, i, n = a > 0.6 ? 5 : 4) => a > 0.6 ? [lerp(-a * 0.78, a * 0.78, (i + 0.5) / n) + rand(-0.06, 0.06), rand(-0.3, 0.3)] : [rand(-a * 0.6, a * 0.6), lerp(-0.4, 0.4, (i + 0.5) / n)]);
      for (let k = 0; k < 9; k++) cs.forEach((c, i) => add(0.09, () => this.drop(c[0], c[1], rand(0.07, 0.115) * area, k % 2 ? 0 : inks[(i + (k >> 1)) % 4], 1.4)));
      add(1.3, () => {}); 
      for (let k = 0; k < 7; k++) { const an = rand(0, 6.28), x = rand(-a, a) * 0.7, y = rand(-0.35, 0.35); for (let j = 0; j < 7; j++) add(0.055, () => this.stir(x + Math.cos(an + j * 0.14) * j * 0.05, y + Math.sin(an + j * 0.14) * j * 0.05, Math.cos(an + j * 0.14) * 0.04, Math.sin(an + j * 0.14) * 0.04, 0.085)); }
    } else { // stones, combed to nonpareil or bouquet
      for (let k = 0; k < 70; k++) add(0.045, () => this.drop(rand(-a, a) * 1.05, rand(-0.52, 0.52), rand(0.09, 0.17) * area, k % 6 === 5 ? 0 : inks[(Math.random() * 5) | 0], 0.9));
      add(1.2, () => this.comb(1.5708, 0.2, 0.26, 1, 0, 2.6)); add(2.2, () => this.comb(0, 0.1, 0.2, 1, 0, 2.4));
      add(2.4, () => this.comb(1.5708, 0.042, 0.075, 0, 0, 2.6));
      if (kind === 2) { add(2.4, () => this.comb(1.5708, 0.3, 0.13, 1, 0.03, 3)); add(2.6, () => this.comb(0, 0.34, 0.09, 1, 0.02, 3)); }
    }
    return q;
  }
  frame({ t, dt, w, h, input, sound }) {
    const asp = w / h, X = (input.x - 0.5) * asp, Y = input.y - 0.5;
    if (input.idle < 0.1 && (input.down || input.taps.length)) { if (!this.own) { this.own = true; this.queue = []; } }
    /* touch */
    if (input.down) {
      const moved = Math.hypot(input.dx * asp, input.dy);
      this.travel = (this.travel || 0) + moved;
      if (!this.press) { this.press = { x: X, y: Y }; this.travel = 0; this.live = null; }
      else if (!this.live && !this.pen && input.held > 0.22 && this.travel < 0.012) { this.color = 1 + (this.color % 5); this.live = this.drop(X, Y, 0.03, this.color, 0); this.live.r = 0.01; sound.hit(input.x); }
      else if (this.live) { this.live.r = Math.sqrt(this.live.r ** 2 + dt * 0.012); this.dirty = true; }
      else if (this.travel > 0.012) {
        const p = this.pen;
        if (!p) this.pen = { x: this.press.x, y: this.press.y };
        else { const dx = X - p.x, dy = Y - p.y, l = Math.hypot(dx, dy), n = Math.min(5, Math.floor(l / 0.022));
          for (let i = 1; i <= n; i++) this.stir(p.x + dx * i / n, p.y + dy * i / n, dx / n * 0.95, dy / n * 0.95, 0.055);
          if (n) this.pen = { x: X, y: Y }; }
      }
    } else { this.press = this.pen = this.live = null; }
    for (const p of input.taps) { this.tapN = (this.tapN || 0) + 1; const clear = this.tapN % 2 === 0; if (!clear) this.color = 1 + (this.color % 5); this.drop((p.x - 0.5) * asp, p.y - 0.5, rand(0.075, 0.11), clear ? 0 : this.color); sound.hit(p.x); }
    /* script */
    this.wait -= dt;
    while (this.queue.length && this.wait <= 0) { const [d, f] = this.queue.shift(); f(); this.wait += d; if (this.queue.length % 4 === 0) sound.hit(Math.random(), 0.35); }
    if (!this.queue.length) { this.done += dt; if (input.idle < 1) this.done = 0; if (this.done > (this.own ? 40 : 17)) this.fading = true; }
    if (this.fading) { this.fade -= dt * 0.7; if (this.fade <= 0) { this.fading = false; this.fresh(); } } else this.fade = Math.min(1, this.fade + dt * 1.5);
    /* animate */
    for (const o of this.ops) if (o.time) { o.t += dt; const u = Math.min(1, o.t / o.time), e = o.k ? u * u * (3 - 2 * u) : 1 - Math.pow(1 - u, 3); if (o.k) o.amp = o.to * e; else o.r = Math.max(1e-4, o.to * Math.sqrt(e)); if (u >= 1) o.time = 0; this.dirty = true; }
    if (this.dirty) this.render(); else this.refine(dt);
    const R = new Float32Array(16);
    this.rings.forEach((r, i) => { r.r += dt * 0.35; r.a *= Math.exp(-dt * 1.6); R.set([r.x, r.y, r.r, r.a > 0.02 ? r.a : 0], i * 4); });
    this.env.pass(this.show, null, { uS: (this.band >= 16 ? this.fine : this.sheetA).tex, uNoise: this.noise, uRes: [w, h], uHalf: this.half, uT: t, uFade: this.fade, uPaper: hex(this.pal[0]), uRing: R });
  }
}
