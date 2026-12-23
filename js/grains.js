// The index sculpture: one body of dust that rearranges itself per piece.
import { HEAD, COMMON, V, ease, lerp } from './gl.js';

const TAU = Math.PI * 2;
let seed = 7;
const R = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const G = () => Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(TAU * R());

// Each generator returns [x, y, z, tone] with the figure inside a unit-ish sphere.
const shapes = {
  galaxy() {
    const small = R() < 0.3, s = small ? 0.42 : 0.92, core = R() < 0.22, r = core ? 0.16 * Math.pow(R(), 1.4) : 0.1 + 0.9 * Math.pow(R(), 0.75);
    const a = core ? R() * TAU : (R() < 0.5 ? 0 : Math.PI) + 2.5 * Math.log(r / 0.08) + G() * 0.24, y = G() * (core ? 0.05 : 0.014);
    const p = [r * Math.cos(a) * s, y * s, r * Math.sin(a) * s];
    return small ? [...V.add(V.m3(V.rot([1, 0, 0.6], 1.1), p), [0.72, 0.5, -0.3]), core ? 1 : 0.35 * R()] : [p[0] - 0.2, p[1] - 0.12, p[2], core ? 1 : 0.35 * R()];
  },
  cloud: (() => {
    const B = Array.from({ length: 34 }, () => { const x = (R() * 2 - 1) * 0.92, k = 1 - x * x * 0.8; return [x, -0.32 + R() * 0.72 * k * k, (R() - 0.5) * 0.7 * k, 0.15 + 0.2 * R() * k]; });
    return () => { for (let q = 0; ; q++) { const b = B[(R() * B.length) | 0], z = 2 * R() - 1, a = R() * TAU, s = Math.sqrt(1 - z * z), n = [s * Math.cos(a), z, s * Math.sin(a)], r = b[3] * (1 + 0.05 * Math.sin(n[0] * 21) * Math.sin(n[1] * 19) + G() * 0.012), p = [b[0] + n[0] * r, Math.max(-0.42, b[1] + n[1] * r), b[2] + n[2] * r];
      if (q > 12 || !B.some((c) => c !== b && Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < c[3] * 0.93)) return [...p, Math.max(0, Math.min(1, 0.5 + n[1] * 0.55 - n[0] * 0.3))]; } };
  })(),
  abyss() {
    const u = R(), a = R() * TAU;
    if (u < 0.5) { const q = Math.sqrt(R()), th = q * 1.8, sc = q > 0.85 ? 0.03 * Math.cos(a * 16) : 0, r = 0.56 * (Math.sin(Math.min(th, 1.65)) + sc); return [r * Math.cos(a), 0.36 + 0.5 * Math.cos(th) - sc, r * Math.sin(a), Math.abs(((a / TAU * 16) % 1) - 0.5) < 0.09 || q > 0.96 ? 1 : 0.05]; }
    const s = Math.pow(R(), 0.8);
    if (u < 0.72) { const k = ((R() * 5) | 0) / 5 * TAU, w = (1 - s * 0.8) * 0.08; return [0.15 * Math.cos(k) + 0.13 * s * Math.sin(s * 6 + k) + G() * w, 0.3 - s * 0.95, 0.15 * Math.sin(k) + 0.13 * s * Math.cos(s * 5 + k) + G() * w, 0.75]; }
    const k = ((R() * 26) | 0) / 26 * TAU, L = 0.8 + 0.5 * Math.abs(Math.sin(k * 7)); return [0.54 * Math.cos(k) * (1 - s * 0.35) + 0.12 * s * Math.sin(s * 7 + k * 2), 0.26 - s * L, 0.54 * Math.sin(k) * (1 - s * 0.35) + 0.12 * s * Math.cos(s * 6 + k), 0.12];
  },
  infinity: (() => { // spheres on spheres on spheres
    const B = [[0, 0, 0, 0.42, 0]], ax = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (let i = 0; i < B.length && B.length < 900; i++) { const b = B[i]; if (b[4] > 2) continue; for (const d of ax) { if (b[5] && V.dot(d, b[5]) < -0.5) continue; const r = b[3] * 0.44; B.push([b[0] + d[0] * (b[3] + r), b[1] + d[1] * (b[3] + r), b[2] + d[2] * (b[3] + r), r, b[4] + 1, d]); } }
    const per = [0.24, 0.27, 0.27, 0.22], by = [0, 1, 2, 3].map((l) => B.filter((b) => b[4] === l));
    return () => { let q = R(), l = 0; while (l < 3 && q > per[l]) q -= per[l++]; const b = by[l][(R() * by[l].length) | 0], z = 2 * R() - 1, a = R() * TAU, s = Math.sqrt(1 - z * z); return [b[0] + b[3] * s * Math.cos(a), b[1] + b[3] * z, b[2] + b[3] * s * Math.sin(a), l === 1 || l === 3 ? 0.95 : 0.03]; };
  })(),
  smoke() { // a rolled-up plume
    const u = R(), a = R() * TAU;
    if (u < 0.62) { const k = ((R() * 5) | 0), t = Math.sqrt(R()) * 2.2 * TAU, r = 0.27 * (1 - t / 15.5), R0 = 0.42 + 0.05 * Math.sin(a * 5 + k), q = [R0 + r * Math.cos(t) + G() * 0.008, 0.34 + r * 1.05 * Math.sin(t) + 0.045 * Math.sin(a * 4)]; return [q[0] * Math.cos(a), q[1], q[0] * Math.sin(a), Math.min(1, t / 12)]; }
    const s = R(), r = (0.09 + 0.14 * Math.pow(s, 3) + 0.2 * Math.pow(1 - s, 5)) * (0.75 + 0.3 * Math.abs(Math.sin(a * 2.5 + s * 9))); return [r * Math.cos(a) + 0.05 * Math.sin(s * 8), -0.95 + s * 1.2, r * Math.sin(a), 0.3 + 0.5 * R()];
  },
  gravity() {
    const u = R();
    if (u < 0.62) { const r = 0.42 + 0.72 * Math.pow(R(), 1.5), a = R() * TAU; return [r * Math.cos(a), 0.012 * G(), r * Math.sin(a), 1.25 - r]; }
    if (u < 0.92) { const a = R() * TAU, r = 0.4 + 0.13 * Math.pow(R(), 2); return [r * Math.cos(a), r * Math.sin(a), 0.01 * G(), 0.9, 1]; }
    const a = R() * TAU, r = 0.335 + 0.004 * G(); return [r * Math.cos(a), r * Math.sin(a), 0, 1, 1];
  },
  flock() {
    // a shoal folded on itself: dense belly, thin ragged ends
    const t = Math.max(-1.25, Math.min(1.25, G() * 0.46)), w = 0.5 * Math.exp(-t * t * 2.6) + 0.02, s = G() * 0.42, q = G() * 0.3;
    const x = t * 0.95 + s * w * 0.35, y = 0.34 * Math.sin(t * 2.9 + 0.4) + s * w * Math.cos(t * 2) + q * 0.09;
    return [x, y, 0.45 * Math.cos(t * 3.1) + s * w * Math.sin(t * 2) * 1.6 + q * w, R() * R()];
  },
  ink() {
    const c = [[0, 0, 0.62], [-0.55, 0.45, 0.4], [0.55, -0.5, 0.42], [0.62, 0.42, 0.28], [-0.5, -0.55, 0.3]][Math.min(4, (Math.pow(R(), 1.4) * 5) | 0)];
    const k = 1 + ((Math.sqrt(R()) * 9) | 0), a = R() * TAU;
    let r = c[2] * (k + 0.22 * G()) / 9;
    let x = c[0] + r * Math.cos(a), y = c[1] + r * Math.sin(a);
    y += 0.2 * Math.exp(-Math.abs(((x * 2.2 + 10) % 1) - 0.5) * 5) * (Math.floor(x * 2.2 + 10) % 2 ? 1 : -1);
    return [x, y * 0.95, 0.03 * G(), k % 3 === 0 ? 1 : 0.1];
  },
  light() {
    if (R() < 0.16) { const a = Math.acos(2 * R() - 1), p = R() * TAU, r = 0.13; return [r * Math.sin(a) * Math.cos(p), r * Math.cos(a), r * Math.sin(a) * Math.sin(p), 1]; }
    // slotted shell and the beams that get out
    const n = 9, k = (R() * n) | 0, beam = R() < 0.62;
    if (beam) { const a = (k + 0.5 + (R() - 0.5) * 0.36) / n * TAU, r = 0.16 + 1.0 * Math.pow(R(), 0.75), h = (R() - 0.5) * 0.34 * r; return [r * Math.cos(a), h, r * Math.sin(a), 1.1 - r * 0.8]; }
    const a = (k + (R() - 0.5) * 0.6) / n * TAU, h = (R() - 0.5) * 0.5; return [0.5 * Math.cos(a), h, 0.5 * Math.sin(a), 0];
  },
  sea() {
    const x = (R() * 2 - 1) * 1.15, z = (R() * 2 - 1) * 1.0;
    let dx = 0, y = 0, dz = 0;
    for (const [kx, kz, a, p] of [[3.1, 1.2, 0.13, 0], [5.2, -2.3, 0.07, 1.3], [8.4, 4.1, 0.035, 2.9], [13, -7, 0.018, 0.7], [21, 9, 0.009, 4]]) {
      const f = kx * x + kz * z + p, k = Math.hypot(kx, kz); y += a * Math.cos(f); dx -= a * kx / k * Math.sin(f); dz -= a * kz / k * Math.sin(f);
    }
    return [x + dx, y * 1.25, z + dz, Math.max(0, y * 4.5)];
  },
  growth: (() => {
    const segs = [];
    const grow = (x, y, z, a, b, l, w, d) => {
      const nx = x + Math.cos(a) * Math.cos(b) * l, ny = y + Math.sin(a) * Math.cos(b) * l, nz = z + Math.sin(b) * l;
      segs.push([x, y, z, nx, ny, nz, w]);
      if (d <= 0) return;
      const n = R() < 0.72 ? 2 : 1;
      for (let i = 0; i < n; i++) grow(nx, ny, nz, a + (i ? -1 : 1) * (0.18 + R() * 0.55), b * 0.7 + (R() - 0.5) * 0.5, l * (0.82 + R() * 0.12), w * 0.8, d - 1);
    };
    for (let i = 0; i < 9; i++) grow(0, 0, 0, i / 9 * TAU + R() * 0.3, (R() - 0.5) * 0.7, 0.2, 0.034, 8);
    const cum = []; let t = 0;
    for (const s of segs) cum.push(t += Math.sqrt(s[6]) * Math.hypot(s[0] - s[3], s[1] - s[4]));
    return () => {
      const q = R() * t; let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; cum[m] < q ? lo = m + 1 : hi = m; }
      const s = segs[lo], u = R(), g = s[6] * 0.42;
      return [lerp(s[0], s[3], u) + G() * g, lerp(s[1], s[4], u) + G() * g, lerp(s[2], s[5], u) + G() * g, s[6] * 30];
    };
  })(),
  diamond: (() => {
    const p = (r, y, a) => [r * Math.cos(a), y, r * Math.sin(a)], E = [], F = [];
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU, h = TAU / 16, T = p(0.56, 0.36, a), T2 = p(0.56, 0.36, a + 2 * h), S = p(0.78, 0.23, a + h);
      const g0 = p(1, 0.05, a), g1 = p(1, 0.05, a + h), g2 = p(1, 0.05, a + 2 * h), K = [0, -0.82, 0], L = p(0.25, -0.62, a + h);
      const b0 = p(1, 0, a), b1 = p(1, 0, a + h), b2 = p(1, 0, a + 2 * h);
      E.push([T, T2], [T, S], [S, T2], [S, g0], [S, g1], [S, g2], [g0, g1], [g1, g2], [b0, b1], [b1, b2], [b0, L], [b1, L], [L, b2], [L, K], [b0, K]);
      F.push([T, S, T2], [T, S, g0], [S, g0, g1], [b0, K, L], [b1, b0, L], [T, T2, [0, 0.36, 0]]);
    }
    return () => {
      if (R() < 0.6) { const [a, b] = E[(R() * E.length) | 0], u = R(); return [0, 1, 2].map((i) => lerp(a[i], b[i], u) + G() * 0.004 + (i === 1 ? 0.18 : 0)).concat(0.05); }
      const [a, b, c] = F[(R() * F.length) | 0]; let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * u + (c[i] - a[i]) * v + (i === 1 ? 0.18 : 0)).concat(0.95);
    };
  })(),
};
// Tilt towards the viewer, spin speed, scale.
const pose = {
  galaxy: [0.75, 0.2, 0.95], cloud: [0.12, 0.12, 0.98], abyss: [0.22, 0.22, 0.95], infinity: [0.42, 0.22, 0.9], smoke: [0.28, 0.25, 0.98],
  gravity: [0.2, 0.35, 0.98], flock: [0.1, 0.16, 0.9], ink: [0.35, 0.1, 0.95], light: [0.62, 0.22, 0.95],
  sea: [0.42, 0.1, 0.92], growth: [0.25, 0.14, 0.86], diamond: [0.3, 0.3, 0.98],
};

const SIM = HEAD + COMMON + `
uniform sampler2D uP,uV,uTo; uniform float uDt,uT,uKick,uBurst,uCosY,uSinY; uniform vec3 uRo,uRd; uniform float uPush; uniform vec2 uPushV;
layout(location=0) out vec4 oP; layout(location=1) out vec4 oV;
vec3 flow(vec3 p){ return vec3(sin(p.y*3.1+uT)+cos(p.z*2.3-uT*.7), sin(p.z*2.7-uT*.8)+cos(p.x*3.3+uT*.6), sin(p.x*2.9+uT*.9)+cos(p.y*2.1-uT)); }
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0),T=texelFetch(uTo,c,0);
  float s=P.w; vec3 p=P.xyz,v=A.xyz; vec3 to=T.xyz-p; float d=length(to);
  // grains leave in a wave, not all at once
  float go=smoothstep(0.,.5,uKick-s*.55);
  vec3 f=to*mix(2.,24.,go)*(1.-uBurst);
  f+=flow(p*1.3+s*.6)*(.12+min(d,1.)*3.2+uBurst*4.);
  f+=normalize(p+1e-4)*uBurst*(14.+30.*s);
  vec3 q=p-uRo; float along=dot(q,uRd); vec3 off=q-uRd*along; float r=length(off);
  f+=off/(r+.02)*uPush*exp(-r*r*22.)*34.;
  v+=f*uDt; v*=exp(-uDt*mix(5.2,1.,uBurst)); p+=v*uDt;
  oP=vec4(p,s); oV=vec4(v,mix(A.w,T.w,1.-exp(-uDt*3.*go)));
}`;
const VS = HEAD + `uniform sampler2D uP,uV; uniform mat3 uM; uniform vec4 uView; uniform float uSize,uFade; uniform vec3 uA,uB; out vec4 vC;
void main(){ int w=textureSize(uP,0).x; ivec2 c=ivec2(gl_VertexID%w,gl_VertexID/w); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0);
  vec3 q=uM*P.xyz; float z=3.4-q.z; float k=3.4/max(z,.15);
  gl_Position=vec4(uView.xy+q.xy*uView.zw*k,0.,1.);
  float big=step(.985,fract(P.w*91.7));
  gl_PointSize=clamp(uSize*k*(.75+.5*fract(P.w*37.)+big*1.3),1.,24.);
  float a=(.5+.5*smoothstep(-1.,1.1,q.z))*uFade*(.62+.38*big); if(z<.2)a=0.;
  vec3 col=mix(uA,uB,clamp(A.w,0.,1.)); vC=vec4(col*a,a); }`;
const FS = HEAD + `in vec4 vC; out vec4 o; void main(){ float d=length(gl_PointCoord-.5); o=vC*smoothstep(.5,.28,d); }`;

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

export class Grains {
  constructor(env, pieces) {
    this.env = env; this.pieces = pieces;
    const n = this.n = [160, 256, 400][env.tier];
    this.maxPixels = [0.9e6, 2.2e6, 5e6][env.tier];
    this.targets = {};
    const init = new Float32Array(n * n * 4);
    for (let i = 0; i < n * n; i++) { const a = R() * TAU, r = 2.2 + R(); init.set([Math.cos(a) * r, Math.sin(a) * r, G() * 0.6, R()], i * 4); }
    this.s = env.pair(n, n, ['rgba32', 'rgba32'], { filter: 'nearest' });
    this.initTex = env.texture(n, n, 'data32', { filter: 'nearest', data: init });
    this.copy = env.program(HEAD + `uniform sampler2D uP; layout(location=0) out vec4 a; layout(location=1) out vec4 b; void main(){ a=texelFetch(uP,ivec2(gl_FragCoord.xy),0); b=vec4(0.); }`);
    this.sim = env.program(SIM); this.draw = env.program(FS, VS);
    this.col = null; this.spin = 0; this.burst = 0; this.kick = 9; this.pose = null; this.push = 0;
  }
  start() { this.env.pass(this.copy, this.s.a, { uP: this.initTex }); }
  // Fill in the next figure a slice at a time, so switching never drops a frame.
  prepare(id, budget) {
    if (this.targets[id]) return;
    const n = this.n, job = (this.jobs ||= {})[id] ||= { d: new Float32Array(n * n * 4), i: 0 }, d = job.d;
    {
      // upright details (rings) stay facing the viewer: tilt is undone for them
      const [tilt] = pose[id], back = V.t3(V.rot([1, 0, 0], tilt));
      const end = Math.min(n * n, job.i + budget);
      for (let i = job.i; i < end; i++) { let s = shapes[id](); if (s[4]) s = [...V.m3(back, s), s[3]]; d.set(s.slice(0, 4), i * 4); }
      job.i = end; if (end < n * n) return;
      this.targets[id] = this.env.texture(n, n, 'data32', { filter: 'nearest', data: d }); delete this.jobs[id];
    }
  }
  target(id) { this.prepare(id, 1e9); return this.targets[id]; }
  show(id) { if (id !== this.id) { this.id = id; this.kick = 0; this.target(id); } }
  resize() {}
  frame({ t, dt, w, h, input, css }) {
    const at = this.pieces.findIndex((x) => x.id === this.id);
    const count = this.pieces.length;
    for (let i = 1; i < count; i++) { const q = this.pieces[(at + i) % count].id; if (!this.targets[q]) { this.prepare(q, 2500); break; } }
    const { env } = this, p = this.pieces[at], k = ease(4, dt);
    const want = { a: rgb(p.a), b: rgb(p.b), g: rgb(p.ground) };
    this.col = this.col || want;
    for (const c in want) this.col[c] = this.col[c].map((v, i) => lerp(v, want[c][i], k));
    const P = pose[this.id]; this.pose = (this.pose || [...P]).map((v, i) => lerp(v, P[i], ease(2.5, dt)));
    this.kick += dt; this.spin = this.id === 'gravity' ? lerp(this.spin, Math.round(this.spin / TAU) * TAU, ease(2, dt)) : this.spin + this.pose[1] * dt;
    // rocking keeps flat figures readable; full spin only where the form allows it
    const flat = ['ink', 'flock', 'sea', 'growth', 'cloud'].includes(this.id);
    this.flat = lerp(this.flat ?? +flat, +flat, ease(2, dt));
    let sp = Math.atan2(Math.sin(this.spin), Math.cos(this.spin)); sp = lerp(sp, Math.sin(t * 0.35) * 0.45, this.flat);
    if (flat && this.flat > 0.98) this.spin = sp;
    const m = V.mm3(V.rot([1, 0, 0], this.pose[0]), V.rot([0, 1, 0], sp));
    const wide = css.w > css.h * 0.95 && css.w > 700, asp = w / h;
    const S = wide ? Math.min(0.62, 0.36 * asp) : Math.min(0.42, 0.78 * asp);
    const view = wide ? [0.4, 0.0, S / asp, S] : [0, 0.4, S / asp, S];
    // pointer ray into the figure's own frame
    const mt = V.t3(m), nx = ((input.x * 2 - 1) - view[0]) / view[2], ny = ((input.y * 2 - 1) - view[1]) / view[3];
    const ro = V.m3(mt, [0, 0, 3.4]), rd = V.norm(V.m3(mt, [nx, ny, -3.4]));
    this.push = lerp(this.push, input.present ? 1 : 0, ease(6, dt));
    env.pass(this.sim, this.s.b, { uP: this.s.a.all[0], uV: this.s.a.all[1], uTo: this.target(this.id), uDt: dt, uT: t, uKick: this.kick, uBurst: this.burst, uRo: ro, uRd: rd, uPush: this.push });
    this.s.swap();
    env.bind(null);
    env.gl.clearColor(...this.col.g, 1); env.gl.clear(env.gl.COLOR_BUFFER_BIT);
    env.blend('over');
    this.draw.use({ uP: this.s.a.all[0], uV: this.s.a.all[1], uM: m, uView: view, uSize: Math.max(1.5, h * S / 330), uFade: 1 - this.burst * 0.5, uA: this.col.a, uB: this.col.b });
    env.gl.drawArrays(env.gl.POINTS, 0, this.n * this.n);
    env.blend(null);
  }
}
