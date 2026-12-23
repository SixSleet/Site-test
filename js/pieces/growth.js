import { HEAD, COMMON, STARS, Bloom, V, clamp, ease, lerp } from '../gl.js';

// Physarum: every cell senses scent ahead-left, ahead, ahead-right, turns, moves,
// deposits. The scent map diffuses and fades. Networks are what is left.
// The ground is a torus, so it has no edge and the flight over it never ends.
const WIDE = 1.6;
// Distances are in steps of the map: [sense angle, sense distance, turn angle, step], then [keep, scent that counts
// as "full", share of far-sighted cells, how much further they see], then the chance per step of starting afresh elsewhere.
const MOODS = [
  [0.78, 5, 0.50, 1.4, 0.87, 4.5, 0.20, 4, 0.014],
  [0.50, 5, 0.50, 1.4, 0.88, 6, 0.30, 4, 0.010],
  [0.70, 6, 0.50, 1.5, 0.86, 5, 0.25, 3, 0.020],
];
const MOVE = HEAD + COMMON + `
uniform sampler2D uP,uMap; uniform float uDt,uFrame,uBirth; uniform vec4 uM,uN; out vec4 o; const vec2 W=vec2(${WIDE},1.);
float S(vec2 p){ vec4 m=textureLod(uMap,p/W,0.); return min(m.r,uN.y)+m.g*1.2; }
void main(){ vec4 P=texelFetch(uP,ivec2(gl_FragCoord.xy),0); vec2 p=P.xy; float a=P.z,s=P.w; vec3 h=hash32(gl_FragCoord.xy+fract(uFrame*.6180339)*917.);
  float far=step(s,uN.z),v=fract(s*37.),sd=uM.y*(.75+.5*v)*mix(1.,uN.w,far),sa=uM.x*mix(1.,.8,far); float c=S(p+sd*vec2(cos(a),sin(a))),l=S(p+sd*vec2(cos(a+sa),sin(a+sa))),r=S(p+sd*vec2(cos(a-sa),sin(a-sa)));
  float turn=uM.z*(.6+.8*h.x)*uDt; if(c>l&&c>r) turn*=(h.y-.5)*.25; else if(c<l&&c<r) turn*=h.y<.5?-1.:1.; else turn*=l>r?1.:-1.;
  a+=turn; o=vec4(mod(p+vec2(cos(a),sin(a))*uM.w*(.7+.6*v)*mix(1.,1.5,far)*uDt,W),mod(a,6.2831853),s); vec3 g=hash32(gl_FragCoord.yx*1.7+fract(uFrame*.7548777)*733.); if(g.z<uBirth*uDt)o.xyz=vec3(g.xy*W,h.z*6.2831853); }`;
// one cell in fifty carries a lamp, so you can watch the traffic
const DOTS = HEAD + `uniform sampler2D uP; out float vL; void main(){ int w=textureSize(uP,0).x; vec4 P=texelFetch(uP,ivec2(gl_VertexID%w,gl_VertexID/w),0); vL=step(.98,fract(P.w*91.)); gl_Position=vec4(P.xy/vec2(${WIDE},1.)*2.-1.,0.,1.); gl_PointSize=1.; }`;
// r scent, g food, b lamps, a slow average: which roads have lasted
const FADE = HEAD + `uniform sampler2D uMap,uDep; uniform vec2 uPx; uniform float uKeep,uDt; uniform vec4 uFood,uSeg; out vec4 o; const vec2 W=vec2(${WIDE},1.);
void main(){ vec2 u=gl_FragCoord.xy*uPx; vec4 c=textureLod(uMap,u,0.); vec4 b=vec4(0.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) b+=textureLod(uMap,u+vec2(x,y)*uPx,0.); b/=9.;
  vec4 D=texelFetch(uDep,ivec2(gl_FragCoord.xy),0); float d=D.r,lamp=mix(c.b,b.b,.30)*pow(.86,uDt)+D.g*uDt; float r=mix(c.r,b.r,.42)*pow(uKeep,uDt)+d*uDt;
  float g=mix(c.g,b.g,.25)*(1.-.0035*uDt); g=g/(1.+.0012*r*uDt);
  if(uFood.z>0.){ vec2 p=u*W,a=uSeg.xy,e=uSeg.zw-a; p=a+mod(p-a+W*.5,W)-W*.5; float t=clamp(dot(p-a,e)/max(dot(e,e),1e-8),0.,1.),q=length(p-a-e*t); g=max(g,uFood.w*smoothstep(uFood.z,uFood.z*.3,q)); }
  o=sane(vec4(r,g,lamp,mix(c.a,r,.012*uDt)),60.); }`;
const SHOW = HEAD + COMMON + `uniform sampler2D uMap,uNoise;` + STARS + `uniform vec2 uR,uSize; uniform vec3 uC; uniform mat3 uV; uniform float uF,uT,uFocus,uLens,uS; out vec4 o; const vec2 W=vec2(${WIDE},1.);
vec4 cubic(vec2 u,float l){ vec2 px=exp2(l)/uSize,s=u/px-.5,f=fract(s),i=s-f; vec2 w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f*f+3.*f*f*f)/6.,w3=f*f*f/6.,w2=1.-w0-w1-w3; vec2 a=w0+w1,b=w2+w3,p=(i-.5+w1/a)*px,q=(i+1.5+w3/b)*px;
  return (textureLod(uMap,vec2(p.x,p.y),l)*a.x+textureLod(uMap,vec2(q.x,p.y),l)*b.x)*a.y+(textureLod(uMap,vec2(p.x,q.y),l)*a.x+textureLod(uMap,vec2(q.x,q.y),l)*b.x)*b.y; }
vec4 soft(vec2 p,float l){ float a=floor(l); vec2 u=p/W; return mix(cubic(u,a),cubic(u,a+1.),l-a); }
vec3 air(float y){ return vec3(.0016,.0028,.0095)+vec3(.092,.044,.016)*exp(-abs(y)*30.)+vec3(.010,.011,.032)*exp(-abs(y)*6.); }
void main(){ vec2 uv=(gl_FragCoord.xy*2.-uR)/uR.y; vec3 D=normalize(uV*vec3(uv*uF,1.)); vec3 c=air(D.y);
  if(D.y>-.0035)c+=stars(D,uF*2./uR.y)*smoothstep(.0,.16,D.y); else {
    float t=uC.y/-D.y; vec2 P=uC.xz+D.xz*t; float px=t*uF*2./uR.y,blur=t*abs(1./t-1./uFocus)*uLens,l=log2(max(max(px,blur)*uSize.y,1.)); vec4 m; float s=px/max(-D.y,.02);
    if(l<2.2&&s*uSize.y<2.5)m=soft(P,l); else { m=vec4(0.); vec2 e=normalize(D.xz)*s*.25; for(int i=0;i<4;i++)m+=textureLod(uMap,(P+e*(float(i)-1.5))/W,l); m*=.25; }
    vec4 nz=texture(uNoise,P*.55),n2=textureLod(uNoise,P*4.,max(l-2.,0.)); float h=m.r/(m.r+3.),old=smoothstep(.35,3.6,m.a);
    /* new lanes are cold, roads that have lasted turn gold */
    vec3 young=mix(vec3(.05,.26,1.),vec3(.04,.72,.90),nz.g),gold=mix(vec3(1.,.54,.16),vec3(1.,.30,.09),smoothstep(.40,.68,nz.r)),hue=mix(young,gold,old);
    c=mix(vec3(.0012,.0018,.0052),vec3(.0030,.0032,.0085),n2.r);
    vec4 g1=textureLod(uMap,P/W,max(l,3.4)),g2=textureLod(uMap,P/W,max(l,5.4)); c+=(hue*g1.r*.0075+gold*g2.r*.0028)*(.4+1.2*n2.g);
    c+=hue*(h*h*.30+pow(h,4.)*1.3)+vec3(1.,.74,.42)*smoothstep(3.5,24.,m.r)*4.2; c+=mix(hue,vec3(1.,.90,.74),.7)*m.b*.24;
    /* houses: small lamps that gather where the roads are */
    float fine=1.-smoothstep(1.2,3.2,l); for(int i=0;i<2;i++){ float N=floor((i==0?46.:84.)/uS)*5.; vec2 q=P*N,id=floor(q); vec3 r=hash32(mod(id,W*N)+float(i)*57.); float w=max(.13,px*N*.8),d=length(fract(q)-.25-.5*r.xy),on=step(r.z*1.25+.05,g1.r*.62); c+=on*fine*(.13/w)*(.13/w)*exp(-d*d/(w*w))*mix(vec3(1.,.62,.28),vec3(.75,.88,1.),step(.82,fract(r.z*17.)))*(.25+2.2*pow(fract(r.z*31.),3.))*.75; }
    c+=m.g*.12*vec3(.10,.75,.50)*(.35+.25*sin(uT*3.+nz.b*30.));
    /* light hanging in the haze above the ground */
    for(int i=0;i<3;i++){ float y=.014*uS*exp2(float(i)*1.1); if(y<uC.y){ vec2 Q=uC.xz+D.xz*(uC.y-y)/max(-D.y,.03); vec4 q=textureLod(uMap,Q/W,max(l,4.+float(i))); c+=mix(young,gold,smoothstep(.4,2.4,q.a))*q.r*.0025; } }
    c=mix(air(D.y),c,exp(-t*.30/uS)); }
  o=vec4(c,1.); }`;

export default class Growth {
  constructor(env) {
    const T = env.tier, b = env.boost;
    this.env = env; this.maxPixels = [0.6e6, 1.5e6, 3.4e6][T];
    this.high = [360, b > 1.3 ? 768 : 640, b > 1.3 ? 1280 : b > 0.7 ? 1024 : 832][T]; this.n = Math.round(this.high * Math.sqrt(WIDE * [0.45, 0.45, 0.6][T]));
    this.near = Math.min(1.2, (640 / this.high) ** 0.75); // a finer map makes smaller streets, so it is seen from lower down
    this.move = env.program(MOVE); this.fade = env.program(FADE); this.show = env.program(SHOW);
    this.dots = env.program(HEAD + `uniform float uW; in float vL; out vec4 o; void main(){ o=vec4(uW,uW*vL,0.,0.); }`, DOTS);
    this.init = env.program(HEAD + COMMON + `uniform float uSeed; out vec4 o; void main(){ vec3 h=hash32(gl_FragCoord.xy+uSeed),g=hash32(gl_FragCoord.xy*1.3+uSeed+7.); o=vec4(h.xy*vec2(${WIDE},1.),g.y*6.2831853,g.x); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR,v=u-.5; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.10; c*=1.-dot(v,v)*.8; o=vec4(dither(toSRGB(aces(c*1.25)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 6); this.noise = env.noise(256, 4, 6, 8);
    this.w = Math.round(this.high * WIDE); this.cells = env.pair(this.n, this.n, 'rgba32', { filter: 'nearest' }); this.map = env.pair(this.w, this.high, 'rgba16', { mip: true, wrap: 'repeat' }); this.dep = env.target(this.w, this.high, 'rgba16', { filter: 'nearest' });
    this.mood = [...MOODS[0]]; this.at = 0; this.k = 0; this.f = 0; this.seedAt = 3; this.go = 0; this.z = 0; this.zoom = 0; this.turn = 0;
  }
  resize(w, h) { this.env.free(this.hdr); this.hdr = this.env.target(w, h, 'rgba16'); this.bloom.resize(w, h); }
  *start() { this.env.pass(this.init, this.cells.a, { uSeed: Math.floor(Math.random() * 60) }); for (let i = 0; i < 140; i++) { this.step(1, null); if (i % 5 === 4) yield; } }
  step(k, food) {
    const { env } = this, gl = env.gl, m = this.mood; this.f++;
    env.pass(this.move, this.cells.b, { uP: this.cells.a.tex, uMap: this.map.a.tex, uDt: k, uFrame: this.f % 4096, uM: [m[0], m[1] / this.high, m[2], m[3] / this.high], uN: m.slice(4, 8), uBirth: m[8] });
    this.cells.swap();
    env.bind(this.dep); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add');
    this.dots.use({ uP: this.cells.a.tex, uW: 0.125 * this.w * this.high / (this.n * this.n) }); gl.drawArrays(gl.POINTS, 0, this.n * this.n); env.blend(null);
    env.pass(this.fade, this.map.b, { uMap: this.map.a.tex, uDep: this.dep.tex, uPx: [1 / this.w, 1 / this.high], uKeep: m[4], uDt: k, uFood: food ? [0, 0, food.r, food.w] : [0, 0, 0, 0], uSeg: food ? food.s : [0, 0, 0, 0] });
    this.map.swap();
  }
  frame({ t, dt, w, h, input, sound }) {
    const asp = w / h, nar = asp < 0.8; this.at += dt; this.go += dt * 0.010 * this.near;
    if (this.at > 26) { this.at = 0; this.k = (this.k + 1) % MOODS.length; }
    this.mood = this.mood.map((v, i) => lerp(v, MOODS[this.k][i], ease(0.25, dt)));
    this.zoom = clamp(this.zoom + input.zoom, -0.5, 1.1); this.z = lerp(this.z, this.zoom, ease(3, dt));
    const F = nar ? 0.60 : 0.44, H = (nar ? 0.46 : 0.31) * this.near * Math.exp(-this.z * 0.8), yaw = 0.35 + 0.22 * Math.sin(t * 0.045), pit = nar ? 0.48 : 0.375, f = [Math.sin(yaw) * Math.cos(pit), -Math.sin(pit), Math.cos(yaw) * Math.cos(pit)];
    const cam = [this.go * Math.sin(0.35), H, this.go * Math.cos(0.35)], view = V.look([0, 0, 0], f);
    const at = (x, y) => { const d = V.m3(view, [(x * 2 - 1) * asp * F, (y * 2 - 1) * F, 1]), q = H / Math.max(-d[1], 0.12); return [cam[0] + d[0] * q, cam[2] + d[2] * q]; };
    let food = null;
    if (input.down || input.taps.length) { const q = input.taps[0], X = q ? at(q.x, q.y) : at(input.x, input.y), p = input.down && this.prev ? this.prev : X; food = { r: 0.012 * this.near, w: 10, s: [...p, ...X] }; this.prev = X; if (q || Math.random() < dt * 5) sound.hit(q ? q.x : input.x, 0.5); }
    else { this.prev = null; this.seedAt -= dt; if (this.seedAt < 0 && input.idle > 4) { this.seedAt = 3.2; const X = at(0.15 + 0.7 * Math.random(), 0.1 + 0.6 * Math.random()); food = { r: 0.009 * this.near, w: 7, s: [...X, ...X] }; } }
    const n = dt * 60; if (dt > 0) { const k = Math.min(2, Math.max(1, Math.round(n))); for (let i = 0; i < k; i++) this.step(clamp(n / k, 0.3, 1.3), i ? null : food); }
    const gl = this.env.gl; gl.bindTexture(gl.TEXTURE_2D, this.map.a.tex); gl.generateMipmap(gl.TEXTURE_2D);
    const mid = H / Math.sin(pit + 0.02);
    this.env.pass(this.show, this.hdr, { uMap: this.map.a.tex, uNoise: this.noise, uR: [w, h], uSize: [this.w, this.high], uC: cam, uV: view, uF: F, uT: t, uFocus: mid, uLens: 0.0040 * this.near, uS: this.near });
    this.env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h] });
  }
}
