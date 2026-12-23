import { HEAD, COMMON } from './gl.js';

// The sky over Sea and Flock. The colour of the air comes from following sunlight through
// a real atmosphere: air, haze, ozone and every later bounce, kept in three small tables.
// The clouds are solid: each view ray walks through them, and from its steps walks again
// towards the sun. Distances are in kilometres.
const RG = 6360, RT = 6460;
export const phys = (K = 1) => `
const float RG=6360.,RT=${(RG + 100 * K).toFixed(1)}; uniform float uHaze;
void medium(float h,out vec3 r,out float m,out vec3 x){ h*=${(1 / K).toFixed(5)}; r=vec3(.005802,.013558,.0331)*exp(-h/8.); float e=exp(-h/1.2)*uHaze; m=.003996*e; x=r+.00444*e+vec3(.00065,.001881,.000085)*max(0.,1.-abs(h-25.)/15.); r*=${(1 / K).toFixed(5)}; m*=${(1 / K).toFixed(5)}; x*=${(1 / K).toFixed(5)}; }
float leave(float r,float mu){ return max(0.,-r*mu+sqrt(max(r*r*(mu*mu-1.)+RT*RT,0.))); }
`;
export const SUNT = `uniform sampler2D uTr;
vec3 sunT(float r,float mu){ float H=sqrt(RT*RT-RG*RG),q=sqrt(max(r*r-RG*RG,0.)),a=RT-r,b=q+H; vec2 n=vec2(textureSize(uTr,0)),u=vec2((leave(r,mu)-a)/(b-a),q/H); float e=-sqrt(max(0.,1.-RG*RG/(r*r))); return textureLod(uTr,(u*(n-1.)+.5)/n,0.).rgb*smoothstep(-.006,.006,mu-e); }
`;
export const TRANS = (P) => HEAD + P + `uniform vec2 uN; out vec4 o; void main(){ vec2 u=(gl_FragCoord.xy-.5)/(uN-1.); float H=sqrt(RT*RT-RG*RG),q=u.y*H,r=sqrt(q*q+RG*RG),a=RT-r,b=q+H,d=a+u.x*(b-a),mu=d<1e-3?1.:clamp((H*H-q*q-d*d)/(2.*r*d),-1.,1.),M; vec3 s=vec3(0.),R,X;
  for(int i=0;i<48;i++){ float k=(float(i)+.5)/48.,t=d*k*k; medium(sqrt(r*r+t*t+2.*r*mu*t)-RG,R,M,X); s+=X*d*2.*k/48.; } o=vec4(exp(-s),1.); }`;
// light that has bounced twice or more, summed as a geometric series
export const MULTI = (P) => HEAD + P + SUNT + `out vec4 o; void main(){ vec2 u=(gl_FragCoord.xy-.5)/31.; float ms=u.x*2.-1.,r0=RG+.02+u.y*(RT-RG-.04),M; vec3 S=vec3(sqrt(max(0.,1.-ms*ms)),ms,0.),L=vec3(0.),F=vec3(0.),R,X;
  for(int i=0;i<64;i++){ float c=1.-2.*(float(i)+.5)/64.,a=float(i)*2.3999632,s=sqrt(1.-c*c); vec3 d=vec3(s*cos(a),c,s*sin(a)),T=vec3(1.); float g=r0*r0*(c*c-1.)+RG*RG,tg=c<0.&&g>0.?-r0*c-sqrt(g):-1.,D=(tg>0.?tg:leave(r0,c))/20.;
    for(int k=0;k<20;k++){ vec3 q=vec3(0.,r0,0.)+d*(float(k)+.5)*D; float r=length(q); medium(r-RG,R,M,X); vec3 st=exp(-X*D),sc=R+M,b=sunT(r,dot(q,S)/r)*sc*.0795775; L+=T*(b-b*st)/X; F+=T*(sc-sc*st)/X; T*=st; }
    if(tg>0.){ vec3 n=normalize(vec3(0.,r0,0.)+d*tg); float w=dot(n,S); L+=T*sunT(RG+.01,w)*max(w,0.)*.06*.31831; } }
  L/=64.; F/=64.; o=vec4(L/(1.-F),1.); }`;
export const VIEW = HEAD + phys() + SUNT + `uniform sampler2D uMs; uniform vec2 uN; uniform float uMu; out vec4 o; void main(){ vec2 u=(gl_FragCoord.xy-.5)/(uN-1.); float ca=1.-2.*u.x*u.x,sa=sqrt(max(0.,1.-ca*ca)),l=u.y*u.y*1.5707963; vec3 d=vec3(cos(l)*ca,sin(l),cos(l)*sa),S=vec3(sqrt(max(0.,1.-uMu*uMu)),uMu,0.),p=vec3(0.,RG+.06,0.);
  float D=leave(p.y,d.y),nu=dot(d,S),last=0.,g=.78,M,fr=.0596831*(1.+nu*nu),fm=.1193662*((1.-g*g)*(1.+nu*nu))/((2.+g*g)*pow(1.+g*g-2.*g*nu,1.5)); vec3 L=vec3(0.),T=vec3(1.),R,X;
  for(int i=0;i<36;i++){ float k=(float(i)+1.)/36.,t1=D*k*k,dt=t1-last,t=last+dt*.5; last=t1; vec3 q=p+d*t; float r=length(q),ms=dot(q,S)/r; medium(r-RG,R,M,X); vec3 st=exp(-X*dt),ps=textureLod(uMs,(vec2(ms*.5+.5,clamp((r-RG)/(RT-RG),0.,1.))*31.+.5)/32.,0.).rgb,s=sunT(r,ms)*(R*fr+M*fm)+ps*(R+M); L+=T*(s-s*st)/X; T*=st; }
  o=vec4(L*20.+vec3(.00050,.0010,.0026),1.); }`;

// The colour of clear air in direction r
export const AIR = `
uniform sampler2D uAir; uniform vec3 uSun;
vec3 air(vec3 r){ vec2 n=vec2(textureSize(uAir,0)),u=vec2(sqrt(max(.5-.5*dot(normalize(r.xz+1e-6),normalize(uSun.xz+1e-6)),0.)),sqrt(asin(clamp(r.y,0.,1.))/1.5707963)); return textureLod(uAir,(u*(n-1.)+.5)/n,0.).rgb; }
`;
// Where direction r lies in the all-round picture of the clouds
export const PANO = `vec2 pano(vec3 r){ return vec2(atan(r.x,-r.z)/6.2831853,sqrt(asin(clamp(r.y,0.,1.))/1.5707963)); }
`;
// Tiling noise in three dimensions: r billows, g and b cells, a soft
export const VOL = HEAD + `
uniform float uZ,uN; out vec4 o;
vec3 h3(vec3 p){ uvec3 q=uvec3(ivec3(p))*uvec3(1597334673u,3812015801u,2798796415u); uint n=q.x^q.y^q.z; return vec3(uvec3(n*1597334673u,n*3812015801u,n*2798796415u))/4294967295.; }
float worley(vec3 p,float f){ p*=f; vec3 i=floor(p),r=p-i; float d=1e9; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 c=vec3(x,y,z); vec3 q=c+h3(mod(i+c,f)+f*3.)-r; d=min(d,dot(q,q)); } return 1.-min(sqrt(d),1.); }
float vn(vec3 p,float f){ p*=f; vec3 i=floor(p),r=p-i; r=r*r*r*(r*(r*6.-15.)+10.); float s=0.; for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,k>>2); vec3 w=mix(1.-r,r,c); s+=w.x*w.y*w.z*h3(mod(i+c,f)+f*7.).x; } return s; }
void main(){ vec3 p=vec3(gl_FragCoord.xy/uN,uZ); float n=vn(p,4.)*.5+vn(p,8.)*.28+vn(p,16.)*.15+vn(p,32.)*.07; float w=worley(p,4.)*.6+worley(p,8.)*.27+worley(p,16.)*.13; float w2=worley(p,8.)*.6+worley(p,16.)*.27+worley(p,24.)*.13;
  o=vec4(clamp((n*.55+w*.75-.22)*1.25,0.,1.),w,w2,n); }`;
// Where the weather is, baked once: r cover, g height, b bumps, a streaks
const WEATHER = HEAD + `uniform sampler2D uNoise; uniform float uN; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uN; vec4 a=texture(uNoise,u),b=texture(uNoise,u*3.+.37),c=texture(uNoise,u*7.+.11),d=texture(uNoise,u*2.+.61);
  o=vec4(smoothstep(.36,.68,a.r*.45+b.b*.45+c.r*.10),clamp(a.g*.6+d.r*.5,0.,1.),b.g*.6+c.b*.4,clamp(a.b*.5+b.r*.3+c.g*.2,0.,1.)); }`;
const MARCH = (steps, ls, shape) => HEAD + COMMON + AIR + `
uniform sampler3D uVol; uniform sampler2D uMap,uNoise; uniform vec2 uR,uA,uO,uJxy,uDr; uniform vec3 uLay,uLow,uHigh; uniform mat3 uView; uniform float uJit,uB,uAll,uT,uEx,uPx; uniform vec3 uSunL; out vec4 o;
${shape}
float hg(float m,float g){ return (1.-g*g)/pow(1.+g*g-2.*g*m,1.5); }
void main(){ vec3 d; if(uAll>.5){ vec2 u=gl_FragCoord.xy/uR; float a=u.x*6.2831853,l=u.y*u.y*1.5707963; d=vec3(cos(l)*sin(a),sin(l),-cos(l)*cos(a)); }
  else { vec2 uv=((floor(gl_FragCoord.xy)*uB+uJxy+.5)/uR)*2.-1.; d=normalize(uView*vec3(uv*uA+uO,1.)); }
  o=vec4(0.,0.,0.,1.); if(d.y<.004)return; vec3 C=vec3(0.); float T=1.,mu=dot(d,uSunL),far=uLay.z,t=uLay.x/d.y,end=min(uLay.y/d.y,far),j=fract(ign(gl_FragCoord.xy)+uJit*.61803399); vec3 L=normalize(vec3(uSunL.x,max(uSunL.y,-.03),uSunL.z)),up=air(vec3(0.,1.,0.)),side=air(normalize(vec3(uSun.z,.12,-uSun.x))),back=air(normalize(vec3(uSun.x,.05,uSun.z))),fog=air(normalize(vec3(d.x,max(d.y*.6,.018),d.z)));
  vec3 ph=vec3(mix(hg(mu,.82),hg(mu,-.2),.42),mix(hg(mu,.45),hg(mu,-.12),.45),hg(mu,.15)),low=up*1.10+side*.20+back*.035,top=up*2.3+side*.18; bool in1=false; int empty=0,hold=0; float tau=0.; t+=(.05+.045*t)*j;
  for(int i=0;i<${steps};i++){ if(t>end||T<.012)break; vec3 p=d*t; float lod=log2(t*uPx*64.),cs=.05+.045*t,fs=.020+.0115*t;
    if(!in1){ if(shape(p,lod,0)>0.){ in1=true; empty=0; hold=0; t=max(t-cs*(1.-.35*j),0.); } else t+=cs; continue; }
    float q=shape(p,lod,t<34.?2:1);
    if(q>.003){ empty=0; if(hold==0||(i&1)==0){ hold=1; tau=0.; float s=.05; for(int k=0;k<${ls};k++){ tau+=shape(p+L*s,lod+float(k)*.6,k<1?1:0)*s; s*=${ls > 4 ? '2.0' : '2.4'}; } tau*=15.; }
      float h=clamp((p.y-uLay.x)/(uLay.y-uLay.x),0.,1.); vec3 sc=mix(uLow,uHigh,h),S=sc*(1.55*exp(-tau)*ph.x+.70*exp(-tau*.38)*ph.y+.17*exp(-tau*.11)*ph.z)*(1.-.55*exp(-q*3.2)); S+=mix(low,top,smoothstep(0.,.35,h))*(.45+.55*exp(-q*1.6))*.62;
      float a=1.-exp(-q*fs*24.); S=mix(S,fog,1.-exp(-t*t*.0011)); C+=T*a*S; T*=1.-a; t+=fs; }
    else { t+=fs*1.6; if(++empty>5)in1=false; } }
  /* ice, eight kilometres up: still in sunlight when the ground is not */
  if(T>.02&&d.y>.02){ vec2 g=d.xz/d.y*8.+uDr*2.; vec4 n=texture(uNoise,g*vec2(.007,.011)+.2),m=texture(uNoise,vec2(g.x*.8+g.y*.6,g.y*.8-g.x*.6)*vec2(.019,.058)+n.rg*.22),q=texture(uNoise,vec2(g.x*.8+g.y*.6,g.y*.8-g.x*.6)*vec2(.055,.21)+m.gb*.34+n.ba*.3); float k=smoothstep(.46,.86,n.r*.55+m.g*.38+q.b*.20)*smoothstep(.02,.16,d.y)*(.45+.75*q.r)*CIRRUS; k=clamp(k,0.,.85); vec3 S=uHigh*(.20*hg(mu,.7)+.22)+up*.8; C+=T*k*mix(S,fog,exp(-d.y*9.)); T*=1.-k; }
  o=vec4(uAll>.5?C*uEx:C,T); }`;
// Each frame marches one pixel of every B x B block. The rest are carried over from the
// last frame, turned with the camera and checked against their new neighbours.
const FUSE = HEAD + `uniform sampler2D uN,uOld; uniform vec2 uR,uA,uO,uA0,uO0,uJxy; uniform mat3 uView,uView0; uniform float uK,uB; out vec4 o;
void main(){ vec2 hp=floor(gl_FragCoord.xy); ivec2 S=textureSize(uN,0),f=min(ivec2(hp/uB),S-1); vec2 lp=(hp-uJxy)/uB+.5; vec4 now=texture(uN,lp/vec2(S)); bool hit=all(lessThan(abs(hp-vec2(f)*uB-uJxy),vec2(.5)));
  vec4 m1=vec4(0.),m2=vec4(0.),lo=vec4(1e9),hi=vec4(-1e9); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec4 q=texture(uN,(lp+vec2(x,y))/vec2(S)); m1+=q; m2+=q*q; lo=min(lo,q); hi=max(hi,q); } m1/=9.; vec4 sd=sqrt(max(m2/9.-m1*m1,0.))*1.5+.004;
  vec3 e=(uView*vec3((gl_FragCoord.xy/uR*2.-1.)*uA+uO,1.))*uView0; vec2 q=(e.xy/e.z-uO0)/uA0*.5+.5; if(uK<.5||e.z<=0.||q.x<0.||q.y<0.||q.x>1.||q.y>1.){ o=now; return; }
  vec2 P=q*uR,c=floor(P-.5)+.5,g=P-c; vec4 h; if(dot(g-.0,g)<1e-6)h=texture(uOld,q); else { vec2 w0=g*(-.5+g*(1.-.5*g)),w1=1.+g*g*(-2.5+1.5*g),w2=g*(.5+g*(2.-1.5*g)),w3=g*g*(-.5+.5*g),w=w1+w2,a=(c-1.)/uR,b=(c+w2/w)/uR,d=(c+2.)/uR;
  h=texture(uOld,vec2(b.x,a.y))*w.x*w0.y+texture(uOld,vec2(a.x,b.y))*w0.x*w.y+texture(uOld,b)*w.x*w.y+texture(uOld,vec2(d.x,b.y))*w3.x*w.y+texture(uOld,vec2(b.x,d.y))*w.x*w3.y; h/=w.x*w0.y+w0.x*w.y+w.x*w.y+w3.x*w.y+w.x*w3.y; }
  h=clamp(sane(h,900.),max(m1-sd,lo),min(m1+sd,hi)); vec4 own=texelFetch(uN,f,0); o=max(hit?mix(h,mix(own,now,.25),.20):mix(h,now,.03),0.); o.a=min(o.a,1.); }`;

// How bright the whole sky is, by the sine of the sun's height; exposure follows it
const LUM = [[-0.23, 0.00112], [-0.19, 0.00114], [-0.16, 0.00122], [-0.13, 0.0016], [-0.1, 0.00296], [-0.08, 0.00676], [-0.06, 0.0138], [-0.04, 0.027], [-0.02, 0.0567], [0, 0.1155], [0.02, 0.188], [0.05, 0.3], [0.08, 0.4], [0.12, 0.5], [0.18, 0.594], [0.26, 0.65], [0.5, 0.683], [1, 0.653]];
const exposure = (mu) => { let i = 1; while (i < LUM.length - 1 && LUM[i][0] < mu) i++; const [a, x] = LUM[i - 1], [b, y] = LUM[i], k = Math.min(1, Math.max(0, (mu - a) / (b - a))); return (x * (y / x) ** k + 0.0014) ** -0.6; };
export const soft = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// What is left of direct sunlight h kilometres up, when the sine of the sun's height is mu
export function sunlight(h, mu, haze) {
  const r = RG + h, k = soft(-0.006, 0.006, mu + Math.sqrt(Math.max(0, 1 - (RG / r) ** 2))), s = [0, 0, 0]; if (k <= 0) return s;
  const D = -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT));
  for (let i = 0; i < 40; i++) { const x = (i + 0.5) / 40, t = D * x * x, y = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG), w = D * 2 * x / 40, e = Math.exp(-y / 8), m = 0.00444 * haze * Math.exp(-y / 1.2), z = Math.max(0, 1 - Math.abs(y - 25) / 15); s[0] += (0.005802 * e + m + 0.00065 * z) * w; s[1] += (0.013558 * e + m + 0.001881 * z) * w; s[2] += (0.0331 * e + m + 0.000085 * z) * w; }
  return s.map((x) => Math.exp(-x) * k);
}

export class Sky {
  // shape: GLSL for float shape(vec3 p, float lod, int fine), the density at p. lay: lowest and highest cloud, farthest distance drawn.
  constructor(env, { shape, lay, haze = 1.6, all = 0, cirrus = 1 }) {
    const T = env.tier; this.env = env; this.lay = lay; this.haze = haze; this.all = all; this.f = 0; this.fresh = 2; this.B = env.boost > [9, 1.7, 0.8][T] ? 2 : 3;
    const p = (s) => env.program(s); this.tr = p(TRANS(phys())); this.multi = p(MULTI(phys())); this.air = p(VIEW); this.vol = p(VOL); this.weather = p(WEATHER); this.fuse = p(FUSE);
    this.march = p(MARCH(...[[46, 3], [68, 4], [110, 5]][T], shape).replace(/CIRRUS/g, cirrus.toFixed(2)));
    this.n = [[144, 72], [192, 96], [256, 128]][T];
  }
  *start(noise) {
    const { env } = this, T = env.tier; this.noise = noise;
    this.tt = env.target(256, 64); env.pass(this.tr, this.tt, { uN: [256, 64], uHaze: this.haze });
    this.mt = env.target(32, 32); env.pass(this.multi, this.mt, { uTr: this.tt.tex, uHaze: this.haze });
    this.at = env.target(...this.n, 'rgba16', { mip: true }); yield;
    this.vt = env.volume([64, 64, 128][T], this.vol); yield;
    this.wt = env.target(512, 512, 'rgba8', { wrap: 'repeat' }); env.pass(this.weather, this.wt, { uNoise: noise, uN: 512 });
    if (this.all) { this.pt = env.target(this.all, this.all / 4, 'rgba16', { wrap: 'repeat', mip: true }); this.turn = -1; }
  }
  resize(w, h) {
    const { env, B } = this; env.free(this.raw, this.acc); this.w = w; this.h = h; this.fresh = 2;
    this.raw = env.target(Math.ceil(w / B), Math.ceil(h / B)); this.acc = env.pair(w, h);
  }
  // A and O place the picture: view direction = view * (screen(-1..1) * A + O, 1)
  frame({ view, A, O, sun, t, drift, moon, moonC }) {
    const { env, B, w, h, haze } = this, gl = env.gl, mu = sun[1], [lo, hi] = this.lay;
    if (this.mu !== mu) { this.mu = mu; env.pass(this.air, this.at, { uTr: this.tt.tex, uMs: this.mt.tex, uN: this.n, uMu: mu, uHaze: haze }); gl.bindTexture(gl.TEXTURE_2D, this.at.tex); gl.generateMipmap(gl.TEXTURE_2D); }
    const L = (y) => sunlight(y, mu, haze).map((x) => x * 1.59);
    const night = moon && mu < -0.07, ex = exposure(mu); // after dark the moon lights the clouds
    this.U = { uAir: this.at.tex, uSun: sun, uNoise: this.noise, uT: t, uEx: ex };
    const S = { ...this.U, uVol: this.vt, uMap: this.wt.tex, uView: view, uA: A, uO: O, uLay: this.lay, uLow: night ? moonC : L(lo), uHigh: night ? moonC : L(hi), uSunL: night ? moon : sun, uPx: 2 * A[1] / h, uDr: drift || [t * 0.006, t * 0.003] };
    const k = this.f++, o = B === 2 ? [0, 3, 1, 2][k % 4] : [0, 4, 8, 2, 6, 1, 7, 3, 5][k % 9], J = { uR: [w, h], uB: B, uJxy: [o % B, (o / B) | 0] };
    env.pass(this.march, this.raw, { ...S, ...J, uJit: k % 64, uAll: 0 });
    const P = this.prev || { view, A, O }; env.pass(this.fuse, this.acc.b, { ...J, uN: this.raw.tex, uOld: this.acc.a.tex, uView: view, uA: A, uO: O, uView0: P.view, uA0: P.A, uO0: P.O, uK: this.fresh > 0 ? 0 : 1 }); this.acc.swap(); this.fresh--;
    this.prev = { view: [...view], A: [...A], O: [...O] };
    if (this.all) { // the same clouds all the way round, for mirrors: a narrow strip each frame
      const m = 24, W = this.pt.w, H = this.pt.h, strip = (i) => { gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.floor(i * W / m), 0, Math.ceil(W / m), H); env.pass(this.march, this.pt, { ...S, uR: [W, H], uJit: 0, uAll: 1, uPx: 0.7 / H }); gl.disable(gl.SCISSOR_TEST); };
      if (this.turn < 0) { for (let i = 0; i < m; i++) strip(i); this.turn = 0; } else strip(this.turn = (this.turn + 1) % m);
      gl.bindTexture(gl.TEXTURE_2D, this.pt.tex); gl.generateMipmap(gl.TEXTURE_2D); this.U.uPan = this.pt.tex;
    }
    this.U.uCl = this.acc.a.tex; this.U.uSunC = sunlight(0.01, mu, haze).map((x) => x * 20);
    return this.U;
  }
}
