import { HEAD, COMMON, clamp, ease } from '../gl.js';

// Incompressible flow on a grid, carrying coloured smoke. The smoke is then lit:
// every pixel looks back to the lamp through whatever smoke is in the way.
const F = HEAD + COMMON + `uniform vec2 uPx; uniform float uAsp,uDt; out vec4 o; #define UV (gl_FragCoord.xy*uPx)
`.replace('#define', '\n#define');
export default class Smoke {
  constructor(env) {
    this.env = env; this.maxPixels = [0.6e6, 1.3e6, 3.2e6][env.tier]; this.gs = [112, 168, 288][env.tier]; this.ds = [320, 560, 1100][env.tier]; this.it = [12, 18, 28][env.tier];
    this.advV = env.program(F + `uniform sampler2D uV,uD; void main(){ vec2 u=UV; vec2 v=texture(uV,u).xy; vec2 q=u-v*uDt*vec2(1./uAsp,1.); vec2 n=texture(uV,q).xy; float r=texture(uD,u).a; n.y+=r*.035*uDt; n*=exp(-.10*uDt); vec2 e=min(u,1.-u); n*=smoothstep(0.,.012,min(e.x,e.y)); o=vec4(n,0.,1.); }`);
    // back-and-forth correction keeps the filaments crisp
    this.advD = env.program(F + `uniform sampler2D uV,uD; void main(){ vec2 u=UV,k=vec2(1./uAsp,1.)*uDt; vec2 q=u-texture(uV,u-texture(uV,u).xy*k*.5).xy*k; vec4 a=texture(uD,q); vec2 b=q+texture(uV,q).xy*k; vec4 e=(texture(uD,u)-texture(uD,b))*.5; vec2 p=floor(q/uPx-.5)*uPx+uPx*.5; vec4 c0=texture(uD,p),c1=texture(uD,p+vec2(uPx.x,0.)),c2=texture(uD,p+vec2(0.,uPx.y)),c3=texture(uD,p+uPx); 
      o=clamp(a+e,min(min(c0,c1),min(c2,c3)),max(max(c0,c1),max(c2,c3)))*exp(-uDt*.115); o=max(o-uDt*.0015,0.); }`);
    this.add = env.program(F + `uniform sampler2D uS; uniform vec4 uSeg,uC; uniform float uRad; void main(){ vec2 p=UV*vec2(uAsp,1.),a=uSeg.xy,e=uSeg.zw-a; float t=clamp(dot(p-a,e)/max(dot(e,e),1e-8),0.,1.); vec2 d=p-a-e*t; o=texture(uS,UV)+uC*exp(-dot(d,d)/(uRad*uRad)); }`);
    this.curl = env.program(F + `uniform sampler2D uV; void main(){ vec2 u=UV; float a=texture(uV,u+vec2(uPx.x,0.)).y-texture(uV,u-vec2(uPx.x,0.)).y-texture(uV,u+vec2(0.,uPx.y)).x+texture(uV,u-vec2(0.,uPx.y)).x; o=vec4(a*.5/uPx.y,0.,0.,1.); }`);
    this.conf = env.program(F + `uniform sampler2D uV,uW; uniform float uE; void main(){ vec2 u=UV; float l=abs(texture(uW,u-vec2(uPx.x,0.)).x),r=abs(texture(uW,u+vec2(uPx.x,0.)).x),b=abs(texture(uW,u-vec2(0.,uPx.y)).x),t=abs(texture(uW,u+vec2(0.,uPx.y)).x); vec2 g=vec2(r-l,t-b); g/=length(g)+1e-3; o=vec4(texture(uV,u).xy+uE*uPx.y*vec2(g.y,-g.x)*clamp(texture(uW,u).x,-30.,30.)*uDt,0.,1.); }`);
    this.div = env.program(F + `uniform sampler2D uV; void main(){ vec2 u=UV; o=vec4(.5*(texture(uV,u+vec2(uPx.x,0.)).x-texture(uV,u-vec2(uPx.x,0.)).x+texture(uV,u+vec2(0.,uPx.y)).y-texture(uV,u-vec2(0.,uPx.y)).y),0.,0.,1.); }`);
    this.jac = env.program(F + `uniform sampler2D uP,uW; void main(){ vec2 u=UV; o=vec4((texture(uP,u+vec2(uPx.x,0.)).x+texture(uP,u-vec2(uPx.x,0.)).x+texture(uP,u+vec2(0.,uPx.y)).x+texture(uP,u-vec2(0.,uPx.y)).x-texture(uW,u).x)*.25,0.,0.,1.); }`);
    this.sub = env.program(F + `uniform sampler2D uV,uP; void main(){ vec2 u=UV; o=vec4(texture(uV,u).xy-.5*vec2(texture(uP,u+vec2(uPx.x,0.)).x-texture(uP,u-vec2(uPx.x,0.)).x,texture(uP,u+vec2(0.,uPx.y)).x-texture(uP,u-vec2(0.,uPx.y)).x),0.,1.); }`);
    this.lit = env.program(F + `uniform sampler2D uD; uniform vec3 uL; void main(){ vec2 p=UV*vec2(uAsp,1.); vec2 d=uL.xy-p; float l=length(d); vec2 s=d/l*min(l,.55)/${[12, 16, 26][env.tier]}.; float j=hash12(gl_FragCoord.xy),a=0.; vec3 c=vec3(0.); for(int i=0;i<${[12, 16, 26][env.tier]};i++){ vec4 q=texture(uD,(p+s*(float(i)+j))/vec2(uAsp,1.)); a+=q.a; c+=q.rgb; } float k=length(s); vec3 tint=c/(a+1e-3); a*=k; o=vec4(exp(-a*6.5*(1.25-tint)),exp(-a*2.)); }`);
    this.blur = env.program(F + `uniform sampler2D uD; uniform vec2 uA; void main(){ vec2 u=UV; o=texture(uD,u)*.3+(texture(uD,u+uA)+texture(uD,u-uA))*.24+(texture(uD,u+uA*2.2)+texture(uD,u-uA*2.2))*.11; }`);
    this.show = env.program(F + `uniform sampler2D uD,uS,uNoise; uniform vec3 uL; uniform vec2 uDP; uniform float uT;
      void main(){ vec2 u=UV,p=u*vec2(uAsp,1.); vec4 m=texture(uD,u); vec4 s=texture(uS,u); vec2 e=uDP*1.5; float r=texture(uD,u+vec2(e.x,0.)).a-texture(uD,u-vec2(e.x,0.)).a,q=texture(uD,u+vec2(0.,e.y)).a-texture(uD,u-vec2(0.,e.y)).a;
        float ld=length(uL.xy-p); vec3 lamp=vec3(1.,.90,.78)*(1.9/(1.+ld*ld*2.0)); vec3 dir=normalize(vec3(uL.xy-p,.42)); 
        // the wall behind, with the smoke's shadow falling on it
        float g=texture(uNoise,p*1.4).r*.6+texture(uNoise,p*7.).g*.4; vec4 sh=texture(uS,u+vec2(-.018/uAsp,.022)); vec3 wall=vec3(.030,.026,.052)*(.8+.4*g)*(.10+lamp*.75*sh.rgb*sh.rgb); wall+=vec3(.55,.36,.22)*exp(-ld*7.)*.05;
        vec3 alb=m.rgb/(m.a+1e-3); alb=max(mix(vec3(dot(alb,vec3(.33))),alb,1.12),0.); vec3 n=normalize(vec3(-r,-q,.34)); float w=.38+.85*max(dot(n,dir),0.); float th=1.-exp(-m.a*2.9); float thin=exp(-m.a*1.3);
        vec3 lt=lamp*(s.rgb*w*1.5+.10*s.a)+vec3(.035,.045,.10)*(.6+.6*n.y); vec3 c=alb*lt*1.25; c+=lamp*s.rgb*alb*thin*.55*pow(max(1.-ld*.55,0.),2.); c+=lamp*pow(max(dot(n,normalize(dir+vec3(0.,0.,1.))),0.),22.)*.16*s.rgb*th;
        c=mix(wall,c,th); vec2 v=u-.5; c*=1.-dot(v,v)*.6; o=vec4(dither(toSRGB(aces(c*1.02*(1.-.45*smoothstep(.86,1.,u.y)))),gl_FragCoord.xy),1.); }`);
    this.noise = env.noise(256, 4, 6, 51); this.hue = 0; this.prev = null; this.k = 0; this.jets = []; this.next = 0;
  }
  resize(w, h) {
    const { env } = this, a = w / h; if (this.vel && Math.abs(a - this.asp) < 0.02) { this.asp = a; return; } this.asp = a;
    const z = (n) => a > 1 ? [n, Math.round(n / a)] : [Math.round(n * a), n], [gw, gh] = z(this.gs), [dw, dh] = z(this.ds);
    env.free(this.vel, this.pr, this.wk, this.dye, this.li); this.vel = env.pair(gw, gh, 'rgba16'); this.pr = env.pair(gw, gh, 'rgba16'); this.wk = env.target(gw, gh, 'rgba16'); this.dye = env.pair(dw, dh, 'rgba16'); this.li = env.pair(dw >> 1, dh >> 1, 'rgba16');
  }
  start() { for (let i = 0; i < 70; i++) this.simulate(1 / 40, i / 40); }
  splat(seg, v, c, r) {
    const P = (t) => [1 / t.w, 1 / t.h], A = this.asp;
    if (v) { this.env.pass(this.add, this.vel.b, { uPx: P(this.vel), uAsp: A, uS: this.vel.a.tex, uSeg: seg, uC: [...v, 0, 0], uRad: r * 1.25 }); this.vel.swap(); }
    if (c) { this.env.pass(this.add, this.dye.b, { uPx: P(this.dye), uAsp: A, uS: this.dye.a.tex, uSeg: seg, uC: c, uRad: r }); this.dye.swap(); }
  }
  tint(h) { const P = [[1, 0.38, 0.04], [1, 0.08, 0.26], [1, 0.16, 0.68], [0.46, 0.12, 1], [0.04, 0.42, 1], [0.02, 0.80, 0.68], [1, 0.70, 0.10]]; const i = Math.floor(h) % P.length, a = P[i], b = P[(i + 1) % P.length], u = h % 1; return a.map((v, k) => v + (b[k] - v) * u); }
  auto(dt, t) { // pairs of puffs thrown at each other from the edges
    const A = this.asp; this.next -= dt;
    if (this.next < 0) { this.next = 2.3 + Math.random() * 1.3; const y = 0.28 + 0.44 * Math.random(), n = this.k++; const mk = (x, y, dx, dy, h) => this.jets.push({ x, y, dx, dy, h, t: 0 });
      if (A > 1) { mk(0.03, y, 1, (0.5 - y) * 0.9, n * 1.7); mk(A - 0.03, 1 - y, -1, (y - 0.5) * 0.9, n * 1.7 + 2.6); } else { const x = A * (0.3 + 0.4 * Math.random()); mk(x, 0.03, (A / 2 - x), 1, n * 1.7); mk(A - x, 0.97, (x - A / 2), -1, n * 1.7 + 2.6); } }
    this.jets = this.jets.filter((j) => (j.t += dt) < 0.75);
    for (const j of this.jets) { const e = Math.sin(j.t / 0.75 * Math.PI), wob = 0.22 * Math.sin(j.t * 11 + j.h), k = 13.5 * dt * e; const c = this.tint(j.h + j.t * 0.9), d = (A > 1 ? 14 : 8.5) * dt * e; this.splat([j.x, j.y, j.x + j.dx * 0.03, j.y + j.dy * 0.03], [(j.dx - j.dy * wob) * k, (j.dy + j.dx * wob) * k], [c[0] * d, c[1] * d, c[2] * d, d], 0.042); }
  }
  simulate(dt, t, own) {
    const { env } = this, A = this.asp, P = [1 / this.vel.w, 1 / this.vel.h], B = { uPx: P, uAsp: A, uDt: dt }; if (!own) this.auto(dt, t);
    env.pass(this.advV, this.vel.b, { ...B, uV: this.vel.a.tex, uD: this.dye.a.tex }); this.vel.swap();
    env.pass(this.curl, this.wk, { ...B, uV: this.vel.a.tex }); env.pass(this.conf, this.vel.b, { ...B, uV: this.vel.a.tex, uW: this.wk.tex, uE: 5.5 }); this.vel.swap();
    env.pass(this.div, this.wk, { ...B, uV: this.vel.a.tex }); for (let i = 0; i < this.it; i++) { env.pass(this.jac, this.pr.b, { ...B, uP: this.pr.a.tex, uW: this.wk.tex }); this.pr.swap(); }
    env.pass(this.sub, this.vel.b, { ...B, uV: this.vel.a.tex, uP: this.pr.a.tex }); this.vel.swap();
    env.pass(this.advD, this.dye.b, { ...B, uPx: [1 / this.dye.w, 1 / this.dye.h], uV: this.vel.a.tex, uD: this.dye.a.tex }); this.dye.swap();
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, A = this.asp, X = input.x * A, Y = input.y;
    if (dt > 0) {
      const mv = Math.hypot(input.dx * A, input.dy), hover = input.present && !input.down && mv > 0;
      if (input.down || hover) { const p = [X - input.dx * A, Y - input.dy], k = input.down ? 0.55 : 0.28; this.hue += mv * 0.9 + dt * 0.12; const c = this.tint(this.hue + 100), d = input.down ? clamp(mv * 9 + dt * 3.2, 0, 0.75) : 0;
        this.splat([...p, X, Y], [clamp(input.dx * A / dt, -5, 5) * k, clamp(input.dy / dt, -5, 5) * k], d ? [c[0] * d, c[1] * d, c[2] * d, d] : null, 0.034); }
      for (const p of input.taps) { this.hue += 0.8; const c = this.tint(this.hue + 100); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + this.hue, x = p.x * A + Math.cos(a) * 0.045, y = p.y + Math.sin(a) * 0.045; this.splat([x, y, x, y], [Math.cos(a) * 1.7, Math.sin(a) * 1.7], [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8, 0.8], 0.03); } sound.hit(p.x); }
      sound.level = clamp(mv * 12, 0, 1); this.simulate(Math.min(dt, 1 / 30), t, input.idle < 2.5);
    }
    const L = [A * (0.5 + 0.34 * Math.sin(t * 0.13 + 2.2)), 1.04, 0.4], P = [1 / this.li.w, 1 / this.li.h];
    env.pass(this.lit, this.li.b, { uPx: P, uAsp: A, uD: this.dye.a.tex, uL: L }); this.li.swap();
    for (const a of [[P[0], 0], [0, P[1]]]) { env.pass(this.blur, this.li.b, { uPx: P, uD: this.li.a.tex, uA: a }); this.li.swap(); }
    env.pass(this.show, null, { uPx: [1 / w, 1 / h], uAsp: A, uD: this.dye.a.tex, uS: this.li.a.tex, uNoise: this.noise, uL: L, uDP: [1 / this.dye.w, 1 / this.dye.h], uT: t });
  }
}
