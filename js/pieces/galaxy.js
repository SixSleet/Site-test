import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// Restricted N-body: two heavy halos fall around each other, and every star
// feels both. Tidal tails and bridges come out of that on their own.
// Units: disk radius ~1, orbital speed ~1.
const PULL = `vec3 pull(vec3 d,float m){ float r2=dot(d,d); return d*m/(r2+.03)/(1.+r2*.10); }`;
const pull = (d, m) => { const r2 = V.dot(d, d); return V.mul(d, m / (r2 + 0.03) / (1 + r2 * 0.10)); };
const INIT = HEAD + COMMON + `
uniform vec3 uC0,uC1,uV0,uV1; uniform mat3 uR0,uR1; uniform vec2 uM; uniform float uSeed; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
float g(vec2 h){ return sqrt(-2.*log(h.x+1e-6))*cos(6.2831853*h.y); }
void main(){ vec3 h=hash32(gl_FragCoord.xy+uSeed),k=hash32(gl_FragCoord.yx*1.7+uSeed+31.),q=hash32(gl_FragCoord.xy*.7+uSeed+77.); bool one=k.x<.62; float m=one?uM.x:uM.y,S=one?1.12:.78;
  float bulge=step(k.y,.17); float r=bulge>.5?.02+.17*pow(h.x,1.5):.12+.95*pow(h.x,.72); 
  // stars start gathered on two logarithmic arms, with clumps
  float arm=floor(h.y*2.)*3.14159265; float w=g(k.yz)*(.30+.12*r); if(h.z<.28)w=h.y*31.; float th=arm+2.55*log(r/.08)+w; th+=.06*sin(r*41.)+.05*sin(th*9.);
  if(bulge>.5)th=h.y*6283.1853; r*=S; float y=g(q.xy)*(bulge>.5?.055:.014+.012*r);
  vec3 p=vec3(r*cos(th),y,r*sin(th)); float ac=m*r/(r*r+.03)/(1.+r*r*.10); float v=sqrt(ac*r); vec3 u=vec3(-sin(th),0.,cos(th))*v+(q-.5)*.07;
  a=vec4((one?uR0:uR1)*p+(one?uC0:uC1),fract(h.x*977.+k.z)); b=vec4((one?uR0:uR1)*u+(one?uV0:uV1),bulge>.5?.02+.1*q.z:(one?1.:2.)+clamp(abs(w)*1.3,0.,.98)); }`;
const SIM = HEAD + PULL + `
uniform sampler2D uP,uV; uniform vec3 uC0,uC1,uBo,uBd; uniform vec2 uM; uniform float uDt,uBoom; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0); vec3 p=P.xyz,v=A.xyz;
  v+=.5*uDt*(pull(uC0-p,uM.x)+pull(uC1-p,uM.y)); p+=v*uDt; v+=.5*uDt*(pull(uC0-p,uM.x)+pull(uC1-p,uM.y));
  if(uBoom>0.){ vec3 d=p-uBo; d-=uBd*dot(d,uBd)*.8; float r=length(d); v+=d/(r+.05)*uBoom*exp(-r*r*9.); }
  a=vec4(p,P.w); b=vec4(v,A.w); }`;
const STAR = HEAD + COMMON + `
uniform sampler2D uP,uV; uniform vec3 uCam; uniform mat3 uView; uniform vec2 uF; uniform float uPx,uGain,uGas,uT; uniform int uEach; uniform vec4 uBoomAt; out vec3 vC; flat out float vG;
void main(){ int w=textureSize(uP,0).x; int id=gl_VertexID*(uGas>.5?uEach:1); ivec2 c=ivec2(id%w,id/w); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0); vec3 e=(P.xyz-uCam)*uView; vG=uGas;
  gl_Position=vec4(e.xy*uF,0.,e.z); gl_PointSize=1.; vC=vec3(0.); if(e.z<.08){ gl_Position=vec4(3.,3.,0.,1.); return; }
  float s=P.w,k=A.w; vec3 col; float L;
  if(k<1.){ col=mix(vec3(1.,.62,.30),vec3(1.,.82,.58),s); L=.8; }                    // old core
  else { bool one=k<2.; float off=fract(k); vec3 arm=one?vec3(.36,.58,1.35):vec3(.55,.42,1.3); col=mix(arm,vec3(1.,.70,.50),smoothstep(.12,.8,off)); L=mix(1.15,.5,off); if(s>.955&&off<.55){ col=vec3(1.5,.22,.42); L=1.9; } }  // young blue arms, pink nurseries
  L*=.5+1.1*fract(s*57.); float big=step(.994,fract(s*313.)); L*=1.+big*7.;
  vec3 bd=P.xyz-uBoomAt.xyz; col=mix(col,vec3(1.,.9,.75),uBoomAt.w*exp(-dot(bd,bd)*3.)); L*=1.+uBoomAt.w*9.*exp(-dot(bd,bd)*4.);
  if(uGas>.5){ float R=uPx*(.17+.24*fract(s*91.)); gl_PointSize=clamp(R/e.z,2.,uPx*.2); vC=col*(k<1.?.22:1.)*uGain*.115*clamp(e.z,.4,2.); }
  else { float R=uPx*.0034*(1.+big)/e.z; float z=max(R,1.25); gl_PointSize=min(z,9.); vC=col*L*uGain*min(1.,(R*R)/(z*z)+.18); } }`;
export default class Galaxy {
  constructor(env) {
    this.env = env; const n = this.n = [150, 280, 620][env.tier]; this.maxPixels = [0.6e6, 1.2e6, 3e6][env.tier];
    this.init = env.program(INIT); this.sim = env.program(SIM);
    this.star = env.program(HEAD + `in vec3 vC; flat in float vG; out vec4 o; void main(){ vec2 q=gl_PointCoord-.5; float d=dot(q,q)*4.; if(d>1.)discard; float a=vG>.5?exp(-d*4.5)-.0111:1.-d*.75; o=vec4(vC*a,1.); }`, STAR);
    this.bg = env.program(HEAD + COMMON + `uniform sampler2D uNoise; uniform vec2 uR,uF; uniform mat3 uView; uniform float uT; out vec4 o;
      void main(){ vec2 p=gl_FragCoord.xy/uR*2.-1.; vec3 d=normalize(uView*vec3(p/uF,1.)); vec2 u=vec2(atan(d.z,d.x)/6.2831853,d.y*.5); vec4 n=texture(uNoise,u*vec2(3.,2.)),m=texture(uNoise,u*vec2(8.,6.)+n.rg*.1);
        vec3 c=vec3(.006,.007,.017)+vec3(.05,.016,.055)*pow(n.r,3.)*m.g+vec3(.008,.032,.06)*pow(n.b,3.)*m.r;
        vec3 a=abs(d); vec2 g=a.x>a.y&&a.x>a.z?d.yz/a.x:a.y>a.z?d.xz/a.y+5.:d.xy/a.z+11.; float px=2./(uF.y*uR.y);
        for(int l=0;l<2;l++){ float N=l==0?34.:80.; vec2 q=g*N; vec3 h=hash32(floor(q)+float(l)*71.); vec2 f=fract(q)-.2-.6*h.xy; float w=max(px*N*.8,.03); 
          if(l==0&&h.z>.965){ float an=h.x*6.28; f=mat2(cos(an),-sin(an),sin(an),cos(an))*f; f.y*=2.2+3.*h.y; c+=mix(vec3(.9,.6,.4),vec3(.5,.6,1.),h.y)*.26*exp(-length(f)*11.); } // distant galaxies
          else c+=pow(h.z,46.)*1.1*exp(-dot(f,f)/(w*w))*mix(vec3(1.,.75,.6),vec3(.65,.8,1.2),h.x); }
        o=vec4(c,1.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; uniform float uK; uniform vec4 uNova; uniform sampler2D uNoise; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; vec2 nq=(u-uNova.xy)*vec2(uR.x/uR.y,1.); float nd=length(nq),na=uNova.z,ns=uNova.w; float nr=.42*(1.-exp(-na*.9))*ns; if(ns>0.)u-=nq/(nd+1e-4)*vec2(uR.y/uR.x,1.)*.018*exp(-pow((nd-nr)/.03,2.))*exp(-na*.8); vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.09; float l=dot(c,vec3(.3,.5,.2)); c/=1.+l*.55; l/=1.+l*.55; c=mix(vec3(l),c,1.45); if(ns>0.){ float f=exp(-na*1.1)*smoothstep(0.,.12,na); float an=atan(nq.y,nq.x); c+=vec3(1.,.86,.66)*f*(.0011*ns*ns/(nd*nd+.00035)+.0035/(abs(nq.x)+.003)*exp(-abs(nq.y)*38./f*.3)*exp(-nd*9.)*.5+.0035/(abs(nq.y)+.003)*exp(-abs(nq.x)*11.)*exp(-nd*6.)*.5); vec2 dir=nq/(nd+1e-4); float n1=texture(uNoise,dir*.35+nq*.9+.3).r,n2=texture(uNoise,dir*.9+nq*2.6).g; float x=nd/(nr*(.86+.34*n1)+1e-4); float limb=x<1.?.16+.55*pow(x,7.):.71*exp(-(x-1.)*(x-1.)*900.); float fil=smoothstep(.42,.75,n2*.6+n1*.45); // a thin shell, brightest where we look along it
          c+=(mix(vec3(1.2,.30,.20),vec3(.35,.62,1.5),smoothstep(.72,1.,x))*(.18+1.7*fil))*limb*exp(-na*.85)*1.15; } vec2 v=u-.5; c*=(1.-dot(v,v)*.5)*uK; o=vec4(dither(toSRGB(aces(max(c,0.)*1.05)),gl_FragCoord.xy),1.); }`);
    this.copy = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uR; out vec4 o; void main(){ o=vec4(texture(uT,gl_FragCoord.xy/uR).rgb,1.); }`);
    this.bloom = new Bloom(env, 7); this.noise = env.noise(256, 4, 6, 41);
    this.s = env.pair(n, n, ['rgba32', 'rgba32'], { filter: 'nearest' });
    this.each = [5, 11, 29][env.tier]; this.yaw = 0.4; this.pitch = 0.72; this.vy = 0; this.vp = 0; this.zoom = 0; this.z = 0; this.run = -1; this.boom = null;
  }
  resize(w, h) { this.env.free(this.hdr, this.gas); this.hdr = this.env.target(w, h, 'rgba16'); this.gas = this.env.target(Math.ceil(w / 4), Math.ceil(h / 4), 'rgba16'); this.bloom.resize(w, h); }
  start() { this.launch(); }
  launch() {
    this.run++; this.age = 0; const f = this.run, flip = f % 2 ? -1 : 1;
    this.M = [1.15, 0.72]; const sep = [2.0, 0.35 * flip, -0.75], v = [-0.50, 0.03, 0.42];
    this.c = [V.mul(sep, -0.385), V.mul(sep, 0.615)]; this.cv = [V.mul(v, -0.385), V.mul(v, 0.615)];
    const R0 = V.rot([1, 0, 0.3], 0.25 * flip), R1 = V.rot([0.4, 0, 1], [1.0, -0.8, 1.9, 0.5][f % 4]);
    this.env.pass(this.init, this.s.a, { uC0: this.c[0], uC1: this.c[1], uV0: this.cv[0], uV1: this.cv[1], uR0: R0, uR1: R1, uM: this.M, uSeed: (f % 7) * 13 + 1 });
  }
  cores(dt) {
    const [a, b] = this.c, d = V.sub(b, a), l = Math.hypot(...d), rel = V.sub(this.cv[1], this.cv[0]), drag = 0.42 * Math.exp(-l * l * 0.9);
    const fa = V.add(pull(d, this.M[1]), V.mul(rel, drag * 0.4)), fb = V.add(pull(V.mul(d, -1), this.M[0]), V.mul(rel, -drag * 0.6));
    this.cv = [V.add(this.cv[0], V.mul(fa, dt)), V.add(this.cv[1], V.mul(fb, dt))];
    this.c = [V.add(a, V.mul(this.cv[0], dt)), V.add(b, V.mul(this.cv[1], dt))];
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, D = Math.max(dt, 0.004);
    if (input.down) { this.vy = lerp(this.vy, -input.dx * 4 * Math.max(asp, 0.8) / D, 0.5); this.vp = lerp(this.vp, -input.dy * 3 / D, 0.5); }
    else { this.vy = lerp(this.vy, 0.05, ease(1.5, dt)); this.vp = lerp(this.vp, input.idle > 6 ? (0.62 + 0.3 * Math.sin(t * 0.08) - this.pitch) * 0.2 : 0, ease(1.5, dt)); }
    this.yaw += clamp(this.vy, -5, 5) * dt; this.pitch = clamp(this.pitch + clamp(this.vp, -4, 4) * dt, -1.5, 1.5);
    this.zoom = clamp(this.zoom + input.zoom, -0.6, 1.5); this.z = lerp(this.z, this.zoom, ease(4, dt));
    const dist = (asp < 0.8 ? 3.9 : 2.45) * Math.exp(-this.z), cp = Math.cos(this.pitch), cam = [cp * Math.cos(this.yaw) * dist, Math.sin(this.pitch) * dist, cp * Math.sin(this.yaw) * dist];
    const view = V.look(cam, [0, 0, 0]), f = 1.55, F = [f / asp, f];
    this.age += dt; const T = 80, fade = clamp(this.age / 2, 0, 1) * clamp((T - this.age) / 2.5, 0, 1); if (this.age > T) this.launch();
    let boom = 0;
    for (const p of input.taps) { // a supernova on the plane facing us
      const d = V.norm(V.m3(view, [(p.x * 2 - 1) / F[0], (p.y * 2 - 1) / F[1], 1])), fwd = view.slice(6, 9), at = V.add(cam, V.mul(d, dist / V.dot(d, fwd)));
      this.boom = { p: at, d, e: 1 }; boom = 1.5; sound.hit(p.x);
    }
    if (dt > 0) { const n = 2, k = dt * 0.62 / n; for (let i = 0; i < n; i++) { this.cores(k); env.pass(this.sim, this.s.b, { uP: this.s.a.all[0], uV: this.s.a.all[1], uC0: this.c[0], uC1: this.c[1], uM: this.M, uDt: k, uBoom: i ? 0 : boom, uBo: this.boom?.p || [0, 0, 0], uBd: this.boom?.d || [0, 0, 1] }); this.s.swap(); } }
    let nova = [0, 0, 0, 0]; if (this.boom) { const b = this.boom; b.e *= Math.exp(-dt * 1.3); b.age = (b.age || 0) + dt; const e = V.sub(b.p, cam), z = V.dot(e, view.slice(6, 9)); if (z > 0.1 && b.age < 6) nova = [V.dot(e, view.slice(0, 3)) / z * F[0] * 0.5 + 0.5, V.dot(e, view.slice(3, 6)) / z * F[1] * 0.5 + 0.5, b.age, clamp(3 / z, 0.5, 1.6)]; }
    // gas is soft, so it is drawn at a quarter of the size: the big sprites cost 16 times less
    const N = this.n * this.n, px = Math.min(h, w * 1.6), U = { uP: this.s.a.all[0], uV: this.s.a.all[1], uCam: cam, uView: view, uF: F, uT: t, uEach: this.each, uBoomAt: this.boom ? [...this.boom.p, this.boom.e] : [0, 0, 0, 0] };
    env.bind(this.gas); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add');
    this.star.use({ ...U, uPx: px / 4, uGas: 1, uGain: 4300 * this.each / 29 / N }); gl.drawArrays(gl.POINTS, 0, Math.floor(N / this.each)); env.blend(null);
    env.pass(this.bg, this.hdr, { uR: [w, h], uF: F, uView: view, uNoise: this.noise, uT: t });
    env.blend('add'); env.pass(this.copy, this.hdr, { uT: this.gas.tex, uR: [w, h] });
    this.star.use({ ...U, uPx: px, uGas: 0, uGain: 0.5 * Math.pow(160000 / N, 0.6) }); gl.drawArrays(gl.POINTS, 0, N);
    env.blend(null);
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h], uNova: nova, uNoise: this.noise, uK: 0.12 + 0.88 * fade });
  }
}
