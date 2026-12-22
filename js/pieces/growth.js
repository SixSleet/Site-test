import { HEAD, COMMON, clamp, ease, lerp } from '../gl.js';

// Physarum: every cell senses scent ahead-left, ahead, ahead-right, turns, moves,
// deposits. The scent map diffuses and fades. Networks are what is left.
// [senseAngle, senseDist, turnAngle, step, keep, scent level that counts as "full"]
const MOODS = [
  [0.78, 0.023, 0.50, 0.0030, 0.86, 5],
  [1.00, 0.038, 0.60, 0.0035, 0.90, 30],
  [0.45, 0.026, 0.60, 0.0035, 0.90, 8],
  [0.40, 0.040, 0.40, 0.0035, 0.92, 18],
];
const MOVE = HEAD + COMMON + `
uniform sampler2D uP,uMap; uniform float uAsp,uDt,uFrame,uCap; uniform vec4 uM; out vec4 o;
float S(vec2 p){ vec4 m=texture(uMap,p*vec2(1./uAsp,1.)); return min(m.r,uCap)+m.g*1.2; }
void main(){ vec4 P=texelFetch(uP,ivec2(gl_FragCoord.xy),0); vec2 p=P.xy; float a=P.z,s=P.w; vec3 h=hash32(gl_FragCoord.xy+fract(uFrame*.6180339)*917.);
  float sd=uM.y*(.75+.5*s),sa=uM.x; float c=S(p+sd*vec2(cos(a),sin(a))),l=S(p+sd*vec2(cos(a+sa),sin(a+sa))),r=S(p+sd*vec2(cos(a-sa),sin(a-sa)));
  float turn=uM.z*(.6+.8*h.x)*uDt; if(c>l&&c>r) turn*=(h.y-.5)*.25; else if(c<l&&c<r) turn*=h.y<.5?-1.:1.; else turn*=l>r?1.:-1.;
  a+=turn; vec2 q=p+vec2(cos(a),sin(a))*uM.w*(.7+.6*s)*uDt;
  if(q.x<0.||q.y<0.||q.x>uAsp||q.y>1.){ q=clamp(q,vec2(.001),vec2(uAsp,1.)-.001); a=atan(.5-q.y,uAsp*.5-q.x)+(h.x-.5)*2.6; }
  o=vec4(q,mod(a,6.2831853),s); }`;
const DOTS = HEAD + `uniform sampler2D uP; uniform float uAsp; void main(){ int w=textureSize(uP,0).x; vec2 p=texelFetch(uP,ivec2(gl_VertexID%w,gl_VertexID/w),0).xy; gl_Position=vec4(p*vec2(1./uAsp,1.)*2.-1.,0.,1.); gl_PointSize=1.; }`;
// r scent, g food, a slow average: the stain left where veins have been
const FADE = HEAD + `uniform sampler2D uMap,uDep; uniform vec2 uPx; uniform float uKeep,uAsp,uDt; uniform vec4 uFood,uSeg; out vec4 o;
void main(){ vec2 u=gl_FragCoord.xy*uPx; vec4 c=texture(uMap,u); vec4 b=vec4(0.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) b+=texture(uMap,u+vec2(x,y)*uPx); b/=9.;
  float d=texelFetch(uDep,ivec2(gl_FragCoord.xy),0).r; float r=mix(c.r,b.r,.55)*pow(uKeep,uDt)+d*uDt;
  float g=mix(c.g,b.g,.25)*(1.-.0035*uDt); g=g/(1.+.0012*r*uDt);
  vec2 p=u*vec2(uAsp,1.); if(uFood.z>0.){ vec2 a=uSeg.xy,e=uSeg.zw-a; float t=clamp(dot(p-a,e)/max(dot(e,e),1e-8),0.,1.); float q=length(p-a-e*t); g=max(g,uFood.w*smoothstep(uFood.z,uFood.z*.4,q)); }
  float slow=mix(c.a,r,.012*uDt); o=vec4(min(r,40.),g,0.,slow); }`;
const SHOW = HEAD + COMMON + `uniform sampler2D uMap,uNoise; uniform vec2 uRes,uPx; uniform float uAsp,uT; out vec4 o;
float V(vec2 u){ float r=texture(uMap,u).r; return r/(r+2.2); }
void main(){ vec2 u=gl_FragCoord.xy/uRes; vec2 p=u*vec2(uAsp,1.); vec4 m=texture(uMap,u); vec2 e=uPx*1.2;
  float h=V(u),hx=V(u+vec2(e.x,0.))-V(u-vec2(e.x,0.)),hy=V(u+vec2(0.,e.y))-V(u-vec2(0.,e.y));
  vec3 n=normalize(vec3(-hx*2.6,-hy*2.6,1.)); vec3 L=normalize(vec3(-.55,.75,.62));
  float sh=V(u+vec2(-.006/uAsp,.008))*.55+V(u+vec2(-.011/uAsp,.015))*.3;                // soft contact shadow
  vec4 nz=texture(uNoise,p*1.3),n2=texture(uNoise,p*5.);
  vec3 agar=mix(vec3(.60,.72,.56),vec3(.74,.82,.66),nz.r*.7+n2.g*.3); float slime=smoothstep(.2,2.4,m.a);
  agar=mix(agar,vec3(.72,.73,.44),slime*.42);                                             // where it has been
  agar*=1.-.42*sh*(1.-h);
  vec3 lo=vec3(.86,.62,.06),hi=vec3(1.,.80,.10),deep=vec3(.62,.27,.01);
  vec3 body=mix(lo,hi,smoothstep(.2,.75,h)); body=mix(body,deep,smoothstep(.25,1.6,length(vec2(hx,hy))*4.)*.55);
  float df=.62+.5*max(dot(n,L),0.); body*=df; 
  float cover=smoothstep(.07,.36,h); vec3 c=mix(agar,body,cover);
  vec3 H=normalize(L+vec3(0.,0.,1.)); c+=vec3(1.,.97,.85)*pow(max(dot(n,H),0.),60.)*.55*cover;
  float f=smoothstep(.05,.6,m.g*.12); vec2 cg=fract(p*70.+hash22(floor(p*70.))*.4)-.5; vec3 oat=mix(vec3(.80,.62,.42),vec3(.95,.84,.66),hash12(floor(p*70.))); c=mix(c,oat*(1.05-dot(cg,cg)*1.1),f*(1.-cover*.65)*.85);
  vec2 v=u-.5; c*=1.-dot(v,v)*.42; o=vec4(dither(c,gl_FragCoord.xy),1.); }`;

export default class Growth {
  constructor(env) {
    this.env = env; this.maxPixels = [0.8e6, 1.8e6, 4e6][env.tier];
    this.n = [200, 400, 768][env.tier]; this.long = [512, 900, 1500][env.tier];
    this.move = env.program(MOVE); this.fade = env.program(FADE); this.show = env.program(SHOW);
    this.dots = env.program(HEAD + `uniform float uW; out vec4 o; void main(){ o=vec4(uW); }`, DOTS);
    this.init = env.program(HEAD + COMMON + `uniform float uAsp,uSeed; out vec4 o; void main(){ vec3 h=hash32(gl_FragCoord.xy+uSeed),g=hash32(gl_FragCoord.xy*1.3+uSeed+7.); o=vec4(h.xy*vec2(uAsp,1.),g.y*6.2831853,g.x); }`);
    this.copy = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uR; out vec4 o; void main(){ o=texture(uT,gl_FragCoord.xy/uR); }`);
    this.noise = env.noise(256, 4, 6, 8);
    this.cells = env.pair(this.n, this.n, 'rgba32', { filter: 'nearest' });
    this.mood = [...MOODS[0]]; this.at = 0; this.k = 0; this.f = 0; this.foods = []; this.seedAt = 2;
  }
  resize(w, h) {
    const asp = w / h; if (this.map && Math.abs(asp - this.asp) < 0.02) { this.asp = asp; return; }
    const old = this.map, W = Math.round(asp > 1 ? this.long : this.long * asp), H = Math.round(asp > 1 ? this.long / asp : this.long);
    this.asp = asp; this.map = this.env.pair(W, H, 'rgba16');
    if (old) this.env.pass(this.copy, this.map.a, { uT: old.a.tex, uR: [W, H] });
    this.env.free(old, this.dep); this.dep = this.env.target(W, H, 'rgba16', { filter: 'nearest' });
  }
  start() { this.env.pass(this.init, this.cells.a, { uAsp: this.asp, uSeed: Math.floor(Math.random() * 60) }); for (let i = 0; i < 40; i++) this.step(1, null); }
  step(k, food) {
    const { env } = this, gl = env.gl, m = this.mood; this.f++;
    env.pass(this.move, this.cells.b, { uP: this.cells.a.tex, uMap: this.map.a.tex, uAsp: this.asp, uDt: k, uCap: m[5], uFrame: this.f % 4096, uM: m.slice(0, 4) });
    this.cells.swap();
    env.bind(this.dep); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add');
    const area = this.map.w * this.map.h;
    this.dots.use({ uP: this.cells.a.tex, uAsp: this.asp, uW: 0.125 * area / (this.n * this.n) }); gl.drawArrays(gl.POINTS, 0, this.n * this.n); env.blend(null);
    env.pass(this.fade, this.map.b, { uMap: this.map.a.tex, uDep: this.dep.tex, uPx: [1 / this.map.w, 1 / this.map.h], uKeep: m[4], uAsp: this.asp, uDt: k, uFood: food ? [0, 0, food.r, food.w] : [0, 0, 0, 0], uSeg: food ? food.s : [0, 0, 0, 0] });
    this.map.swap();
  }
  frame({ t, dt, w, h, input, sound }) {
    const A = this.asp; this.at += dt;
    if (this.at > 16) { this.at = 0; this.k = (this.k + 1) % MOODS.length; }
    this.mood = this.mood.map((v, i) => lerp(v, MOODS[this.k][i], ease(0.35, dt)));
    let food = null; const x = input.x * A, y = input.y;
    if (input.down || input.taps.length) { const q = input.taps[0], X = q ? q.x * A : x, Y = q ? q.y : y; const p = input.down ? this.prev || [X, Y] : [X, Y]; food = { r: 0.02, w: 9, s: [...p, X, Y] }; this.prev = [X, Y]; if (q || Math.random() < dt * 5) sound.hit(X / A, 0.5); }
    else { this.prev = null; this.seedAt -= dt; if (this.seedAt < 0 && input.idle > 5) { this.seedAt = 3.2; const X = (0.1 + 0.8 * Math.random()) * A, Y = 0.1 + 0.8 * Math.random(); food = { r: 0.014, w: 7, s: [X, Y, X, Y] }; } }
    const n = dt * 60; if (dt > 0) { const k = Math.min(2, Math.max(1, Math.round(n))); for (let i = 0; i < k; i++) this.step(clamp(n / k, 0.3, 1.3), i ? null : food); }
    this.env.pass(this.show, null, { uMap: this.map.a.tex, uNoise: this.noise, uRes: [w, h], uPx: [1 / this.map.w, 1 / this.map.h], uAsp: A, uT: t });
  }
}
