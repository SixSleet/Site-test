import { HEAD, COMMON, clamp, ease, lerp } from '../gl.js';

// The sheet is a list of drops, comb strokes and stirs. To colour a pixel we run
// the list backwards until we land inside a drop. Old entries are baked away.
const MAX = 192;
const SHEET = (n) => HEAD + COMMON + `
uniform sampler2D uOps,uBase; uniform int uN,uFrom; uniform vec2 uHalf; uniform vec2 uRes; uniform float uHasBase; uniform vec4 uPal[6]; out vec4 o;
vec4 solve(vec2 p){
  for(int i=uN-1;i>=uFrom;i--){ vec4 a=texelFetch(uOps,ivec2(0,i),0),b=texelFetch(uOps,ivec2(1,i),0);
    if(b.w<.5){ vec2 q=p-a.xy; float d2=dot(q,q),r2=a.z*a.z; if(d2<r2){ float e=sqrt(d2/r2); vec4 c=uPal[int(b.x)];
          // pigment gathers at the rim as a drop spreads
          return b.x<.5?c:vec4(mix(mix(c.rgb,uPal[0].rgb,.10*(1.-smoothstep(.0,.9,e))*(1.-c.a)),c.rgb*.70,smoothstep(.84,1.,e)*.6),c.a); }
      p=a.xy+q*sqrt(1.-r2/d2); }
    else if(b.w<1.5){ vec2 n=vec2(-a.y,a.x); float s=dot(p,n)/a.z+a.w; float d=abs(fract(s)-.5)*2.; float wob=b.z*sin(dot(p,a.xy)*9.);
      s=(dot(p,n)+wob)/a.z+a.w; d=1.-abs(fract(s)-.5)*2.; float k=b.y>.5?sinh(1.6*(1.-d))/sinh(1.6)*(mod(floor(s+.5),2.)*2.-1.):cosh(2.6*(1.-d))/cosh(2.6);
      p-=a.xy*b.x*k; }
    else if(b.w>2.5){ vec2 q=p-a.xy; float g=-a.w*exp(-dot(q,q)/(a.z*a.z)),c=cos(g),s=sin(g); p=a.xy+mat2(c,s,-s,c)*q; }
    else { vec2 r=p-a.xy; float s2=b.x*b.x,g=exp(-dot(r,r)/(2.*s2)); float k=a.z*r.y-a.w*r.x; p-=vec2(a.z-k*r.y/s2,a.w+k*r.x/s2)*g; } }
  return uHasBase>.5?texture(uBase,p/uHalf*.5+.5):uPal[0]; }
void main(){ vec2 px=2.*uHalf/uRes; vec2 p=(gl_FragCoord.xy-.5*uRes)*px; vec4 c=vec4(0.);
  ${n === 1 ? 'c=solve(p);' : n === 2 ? 'c=.5*(solve(p+vec2(-.25,.22)*px)+solve(p+vec2(.25,-.22)*px));' : `for(int k=0;k<4;k++){ vec2 j=vec2(k<2?-.125:.375,k%2==0?.375:-.125); if(k>1)j-=vec2(.25,0.)*float(k%2); c+=solve(p+(j-.06)*px); } c*=.25;`}
  o=c; }`;
const SHOW = HEAD + COMMON + `
uniform sampler2D uS,uNoise; uniform vec2 uRes,uHalf,uTip; uniform float uT,uWet,uFade; uniform vec3 uPaper,uGold,uEye; uniform vec4 uRing[4]; out vec4 o;
float H(vec2 p){ float h=(texture(uNoise,p*.55+uT*.006).r+.5*texture(uNoise,p*1.3-uT*.009).g)*.03;
  for(int i=0;i<4;i++){ vec4 r=uRing[i]; if(r.w<=0.)continue; float d=length(p-r.xy)-r.z*.5; h+=r.w*.006*sin(d*75.)*exp(-d*d*90.); } return h; }
void main(){ float asp=uRes.x/uRes.y; vec2 p=(gl_FragCoord.xy/uRes-.5)*vec2(asp,1.); vec2 e=vec2(.004,0.);
  vec2 g=vec2(H(p+e)-H(p-e),H(p+e.yx)-H(p-e.yx))/.008;
  // the bath sways: sheet is sampled through the moving surface
  vec2 sw=.006*vec2(sin(p.y*4.+uT*.5)+.6*sin(p.y*7.3-uT*.37),cos(p.x*4.6-uT*.43)+.6*cos(p.x*6.7+uT*.31));
  vec2 uv=(p+sw-g*.012)/uHalf*.5+.5; vec4 S=texture(uS,uv); vec3 c=S.rgb; c=mix(c,c*c*1.15,.35);
  // leaf metal stands a little proud of the ink: its edges catch the light
  vec2 q=2.2/vec2(textureSize(uS,0)); vec2 r=vec2(texture(uS,uv+vec2(q.x,0.)).a-texture(uS,uv-vec2(q.x,0.)).a,texture(uS,uv+vec2(0.,q.y)).a-texture(uS,uv-vec2(0.,q.y)).a);
  vec2 lum=vec2(dot(texture(uS,uv+vec2(q.x,0.)).rgb-texture(uS,uv-vec2(q.x,0.)).rgb,vec3(.33)),dot(texture(uS,uv+vec2(0.,q.y)).rgb-texture(uS,uv-vec2(0.,q.y)).rgb,vec3(.33)));
  float f=texture(uNoise,p*vec2(2.1,9.)).r*.5+texture(uNoise,p*vec2(11.,3.)+.4).g*.5; c*=.985+.03*f;
  vec4 k1=texture(uNoise,p*3.1),k2=texture(uNoise,p*13.); vec3 V0=normalize(vec3(uEye.xy-p,uEye.z)); vec3 m=normalize(vec3(-r*1.9+(k1.rg-.5)*.75+(k2.ba-.5)*.55-g*2.,1.)); vec3 rf=reflect(-V0,m); 
  float sky=smoothstep(-.5,.9,rf.y+.35*rf.x)*.9+.10; float soft=smoothstep(.55,.95,dot(rf,normalize(vec3(-.45,.60,.66))))*1.1+smoothstep(.90,.99,dot(rf,normalize(vec3(.62,-.15,.77))))*.9;
  vec2 fc=floor(p*230.); vec3 h=hash32(fc+31.); vec3 fl=normalize(vec3((h.xy-.5)*1.1,1.)); float glint=pow(max(dot(reflect(-V0,fl),normalize(vec3(-.30,.50,.80))),0.),180.)*step(.55,h.z);
  vec3 gold=uGold*uGold*(.30+1.15*sky)+mix(uGold,vec3(1.),.35)*soft*.55+vec3(1.,.93,.75)*glint*1.5; gold=sqrt(gold/(1.+gold*.28)); c=mix(c,gold,smoothstep(.25,.75,S.a));
  c*=1.+clamp(dot(r,normalize(vec2(-.6,.8)))*-.55,-.4,.5); c*=1.+clamp(dot(lum,vec2(.6,-.8))*.45,-.22,.22);
  vec3 n=normalize(vec3(-g*1.7-lum*.35,1.)); float sp=pow(max(dot(n,normalize(vec3(-.35,.62,1.))),0.),42.); c+=vec3(.95,.98,1.)*sp*.13; float win=smoothstep(.10,.0,abs(dot(p,normalize(vec2(.55,-.83)))+.34+g.x*.10+g.y*.12))*smoothstep(.75,.2,abs(p.x+.25)); c+=vec3(.9,.95,1.)*win*.055; c*=.95+.05*n.y+.03*n.x+.02;
  c=mix(uPaper,c,uFade); vec2 v=gl_FragCoord.xy/uRes-.5; c*=1.-.24*dot(v,v); o=vec4(dither(c,gl_FragCoord.xy),1.); }`;

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
// first colour is the paper showing through clear drops, the fifth is leaf metal
const PALETTES = [
  ['#f3ecdf', '#0c2170', '#0d0a2b', '#1c7fae', '#e2a63c', '#b8142f'],
  ['#e8f1e6', '#04493d', '#07191f', '#1ea67d', '#e6b04a', '#ea6236'],
  ['#f8e4dc', '#640a28', '#1a0511', '#cf2444', '#ebb25c', '#f3936f'],
  ['#efe6f6', '#2c0f6b', '#0c0524', '#7d41d8', '#eda67c', '#e6478f'],
  ['#efece5', '#0f1016', '#24384a', '#8ea6b2', '#dcb566', '#c0341f'],
];
const METAL = 4;
const rand = (a, b) => a + Math.random() * (b - a);

export default class Ink {
  constructor(env) {
    this.env = env; this.maxPixels = [0.75e6, 1.5e6, 3.4e6][env.tier];
    this.sheet = env.program(SHEET(env.tier ? 2 : 1)); this.sharp = env.program(SHEET(4)); this.show = env.program(SHOW);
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
  u(base, from = 0, to = this.ops.length) { return { uOps: this.tex, uBase: base, uN: to, uFrom: from, uHalf: this.half, uRes: [this.sheetA.w, this.sheetA.h], uHasBase: this.hasBase || from ? 1 : 0, uPal: this.pal.flatMap((c, i) => [...hex(c), i === METAL ? 1 : 0]) }; }

  /* operations */
  drop(x, y, r, c, time = 1.1) { const o = { k: 0, x, y, r: 0.0001, to: r, c, t: 0, time }; this.add(o); this.rings.push({ x, y, r: 0, a: 1 }); this.rings = this.rings.slice(-4); return o; }
  comb(ang, spacing, amp, alt = 0, wob = 0, time = 2.2) { this.add({ k: 1, dx: Math.cos(ang), dy: Math.sin(ang), sp: spacing, off: Math.random(), amp: 0, to: amp, alt, wob, t: 0, time }); }
  whirl(x, y, r, turn, time = 7) { this.add({ k: 3, x, y, s: r, amp: 0, to: turn, t: 0, time }); }
  stir(x, y, mx, my, s) { const o = { k: 2, x, y, mx, my, s }; this.add(o); return o; }
  add(o) { this.ops.push(o); this.dirty = true; if (this.ops.length > MAX - 6) this.bake(56); }
  upload() {
    const d = this.data;
    this.ops.forEach((o, i) => d.set(o.k === 0 ? [o.x, o.y, o.r, 0, o.c, 0, 0, 0] : o.k === 1 ? [o.dx, o.dy, o.sp, o.off, o.amp, o.alt, o.wob, 1] : o.k === 3 ? [o.x, o.y, o.s, o.amp, 0, 0, 0, 3] : [o.x, o.y, o.mx, o.my, o.s, 0, 0, 2], i * 8));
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
    if (still - this.kept > 22 || (this.kept === 0 && still > 8)) { this.env.pass(this.env.tier === 2 ? this.sharp : this.sheet, this.cache, this.u(this.base.tex, 0, still)); this.kept = still; }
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

  // It opens on a finished sheet, then keeps turning it: whirlpools, combs, new drops.
  script() {
    const a = (this.asp || 1.6) / 2, q = [], area = Math.sqrt(a / 0.8), add = (w, f) => q.push([w, f]), pick = (i) => [1, 2, 3, 4, 5, 2, 0, 4][i % 8];
    const kind = this.kind = ((this.kind ?? -1) + 1) % 3, done = () => { for (const o of this.ops) if (o.time) { if (o.k) o.amp = o.to; else o.r = o.to; o.time = 0; } this.rings = []; };
    const twist = (n, gap, lo, hi) => { for (let i = 0; i < n; i++) add(gap, () => { const s = Math.random() < 0.5 ? -1 : 1; this.whirl(rand(-a, a) * 0.85, rand(-0.4, 0.4), rand(lo, hi) * Math.min(1, area + 0.15), s * rand(2.2, 4.6), rand(7, 11)); }); };
    const nx = Math.max(3, Math.round(a * 9)), ny = 9; let k = 0;
    if (kind === 1) for (let r = 0; r < 7; r++) for (let i = 0; i < (a > 0.6 ? 7 : 4); i++) { const n = a > 0.6 ? 7 : 4, x = lerp(-a, a, (i + 0.5) / n), y = a > 0.6 ? 0.3 * (i % 2 ? 1 : -1) * ((i * 7) % 5) / 5 : lerp(-0.42, 0.42, (i + 0.5) / n); this.drop(x, y, rand(0.08, 0.13), pick(r + i * 3), 0.1); }
    for (let r = 0; r < 2; r++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (this.ops.length < 150) this.drop(lerp(-a, a, (x + rand(0.1, 0.9)) / nx) * 1.08, lerp(-0.54, 0.54, (y + rand(0.1, 0.9)) / ny), rand(0.05, 0.115), pick(k++ + ((Math.random() * 3) | 0)), 0.1);
    if (kind === 0) { this.comb(1.5708, 0.24, 0.30, 1, 0, 1); this.comb(0, 0.13, 0.24, 1, 0, 1); }
    if (kind === 2) { this.comb(1.5708, 0.2, 0.26, 1, 0, 1); this.comb(0, 0.1, 0.2, 1, 0, 1); this.comb(1.5708, 0.045, 0.08, 0, 0, 1); }
    done();
    add(0.4, () => {}); twist(3, 1.6, 0.20, 0.34);
    if (kind === 1) { add(3, () => this.comb(1.5708, 0.30, 0.16, 1, 0.02, 7)); twist(3, 2.2, 0.16, 0.30); }
    else if (kind === 0) { add(3, () => this.comb(0, 0.36, 0.12, 1, 0.03, 7)); twist(4, 2, 0.14, 0.28); }
    else { add(3, () => this.comb(1.5708, 0.3, 0.13, 1, 0.03, 7)); add(4, () => this.comb(0, 0.34, 0.09, 1, 0.02, 7)); twist(3, 2.4, 0.18, 0.3); }
    for (let i = 0; i < 5; i++) add(0.5, () => { const x = rand(-a, a) * 0.8, y = rand(-0.36, 0.36), c = 1 + ((Math.random() * 5) | 0); for (const [f, r] of [[c, 0.085], [0, 0.06], [METAL, 0.045], [2, 0.03]]) this.drop(x, y, r * rand(0.8, 1.2), f, 2.4); });
    twist(4, 2.4, 0.16, 0.32);
    return q;
  }
  frame({ t, dt, w, h, input, sound }) {
    const asp = w / h, X = (input.x - 0.5) * asp, Y = input.y - 0.5;
    if (input.idle < 0.1 && (input.down || input.taps.length)) { if (!this.own) { this.own = true; this.queue = []; } }
    this.ex = lerp(this.ex || 0, input.present ? X : 0.35 * Math.sin(t * 0.31), ease(3, dt)); this.ey = lerp(this.ey || 0, input.present ? Y : 0.25 * Math.cos(t * 0.23), ease(3, dt));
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
    if (!this.queue.length) { this.done += dt; if (input.idle < 1) this.done = 0; if (this.done > (this.own ? 45 : 12)) this.fading = true; }
    if (this.fading) { this.fade -= dt * 0.7; if (this.fade <= 0) { this.fading = false; this.fresh(); } } else this.fade = Math.min(1, this.fade + dt * 1.5);
    /* animate */
    for (const o of this.ops) if (o.time) { o.t += dt; const u = Math.min(1, o.t / o.time), e = o.k ? u * u * (3 - 2 * u) : 1 - Math.pow(1 - u, 3); if (o.k) o.amp = o.to * e; else o.r = Math.max(1e-4, o.to * Math.sqrt(e)); if (u >= 1) o.time = 0; this.dirty = true; }
    if (this.dirty) this.render(); else this.refine(dt);
    const R = new Float32Array(16);
    this.rings.forEach((r, i) => { r.r += dt * 0.35; r.a *= Math.exp(-dt * 1.6); R.set([r.x, r.y, r.r, r.a > 0.02 ? r.a : 0], i * 4); });
    this.env.pass(this.show, null, { uS: (this.band >= 16 ? this.fine : this.sheetA).tex, uNoise: this.noise, uRes: [w, h], uHalf: this.half, uT: t, uFade: this.fade, uPaper: hex(this.pal[0]), uGold: hex(this.pal[METAL]), uEye: [this.ex || 0, this.ey || 0, 1.5], uRing: R });
  }
}
