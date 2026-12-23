import { HEAD, COMMON, V, clamp, ease, lerp } from '../gl.js';

// Volumetric cumulus: march each view ray through 3-D noise, and from every
// step march again towards the sun. Drawn small, then rebuilt over time by
// carrying the previous frame along with the camera. Units: kilometres.
const VOL = HEAD + `
uniform float uZ,uN; out vec4 o;
vec3 h3(vec3 p){ uvec3 q=uvec3(ivec3(p))*uvec3(1597334673u,3812015801u,2798796415u); uint n=q.x^q.y^q.z; return vec3(uvec3(n*1597334673u,n*3812015801u,n*2798796415u))/4294967295.; }
float worley(vec3 p,float f){ p*=f; vec3 i=floor(p),r=p-i; float d=1e9; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 c=vec3(x,y,z); vec3 q=c+h3(mod(i+c,f)+f*3.)-r; d=min(d,dot(q,q)); } return 1.-min(sqrt(d),1.); }
float vn(vec3 p,float f){ p*=f; vec3 i=floor(p),r=p-i; r=r*r*r*(r*(r*6.-15.)+10.); float s=0.; for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,k>>2); vec3 w=mix(1.-r,r,c); s+=w.x*w.y*w.z*h3(mod(i+c,f)+f*7.).x; } return s; }
void main(){ vec3 p=vec3(gl_FragCoord.xy/uN,uZ); float n=vn(p,4.)*.5+vn(p,8.)*.28+vn(p,16.)*.15+vn(p,32.)*.07; float w=worley(p,4.)*.6+worley(p,8.)*.27+worley(p,16.)*.13; float w2=worley(p,8.)*.6+worley(p,16.)*.27+worley(p,24.)*.13;
  o=vec4(clamp((n*.55+w*.75-.22)*1.25,0.,1.),w,w2,n); }`;
const SKY = `
uniform vec3 uSun; uniform sampler2D uNoise; uniform float uT;
float K(float a,float b){ return smoothstep(a,b,uSun.y); }
vec3 sunCol(){ return mix(mix(vec3(.75,.15,.10),vec3(1.75,.62,.20),K(-.10,.04)),vec3(1.75,1.42,1.08),K(.04,.35))*K(-.17,.03); }
vec3 zenith(){ return mix(mix(vec3(.006,.010,.034),vec3(.055,.085,.25),K(-.24,.0)),vec3(.075,.21,.56),K(.0,.35)); }
vec3 horizon(float s){ vec3 night=vec3(.016,.026,.066),set=mix(vec3(.30,.20,.38),vec3(1.15,.42,.16),s),day=mix(vec3(.48,.60,.78),vec3(.95,.80,.62),s*s); return mix(mix(night,set,K(-.24,-.01)),day,K(.02,.35)); }
vec3 air(vec3 r){ float s=.5+.5*dot(normalize(r.xz+1e-5),normalize(uSun.xz)); float y=max(r.y,0.); vec3 h=horizon(s*s*s),z=zenith(); vec3 mid=mix(z*1.7,vec3(.62,.27,.42),.62*K(-.2,-.02)*(1.-K(.03,.3)));
  vec3 c=mix(h,mid,1.-exp(-y*6.)); c=mix(c,z,1.-exp(-y*2.6)); float mu=max(dot(r,uSun),0.); return c+sunCol()*(pow(mu,8.)*.22+pow(mu,64.)*.35+pow(mu,700.)*1.2); }
`;
const MARCH = (steps, ls) => HEAD + COMMON + SKY + `
uniform sampler3D uVol; uniform vec2 uR,uF; uniform vec3 uCam; uniform mat3 uView; uniform float uJit; uniform vec4 uBolt[3]; layout(location=0) out vec4 o; layout(location=1) out vec4 oD;
const float TOP=4.3;
float dens(vec3 p,float lod,bool fine){ if(p.y>TOP)return 0.; vec2 a=texture(uNoise,p.xz*.0125).rg; float b=texture(uNoise,p.xz*.041+.37).b;
  float cov=smoothstep(.49,.66,a.r*.42+b*.60); float top=.50+3.9*cov*(.45+.65*a.g); float h=p.y/top; if(h>1.)return 0.;
  vec4 n=textureLod(uVol,p*vec3(.21,.26,.21)+vec3(uT*.0012,0.,0.),lod); float body=n.r-.36-.40*h*h*h+.10*cov-.12*(1.-cov)*smoothstep(.1,.6,h)+.40*smoothstep(.30,.0,p.y); if(body<=0.)return 0.;
  if(fine){ float e=textureLod(uVol,p*1.23+n.w*.12,lod).b; body-=(1.-e)*.30*(1.-clamp(body*1.6,0.,1.)); }
  return clamp(body*2.6,0.,1.); }
float hg(float m,float g){ return (1.-g*g)/(12.566*pow(1.+g*g-2.*g*m,1.5)); }
void main(){ vec2 uv=gl_FragCoord.xy/uR*2.-1.; vec3 d=normalize(uView*vec3(uv/uF,1.)); vec3 C=vec3(0.); float T=1.,zs=0.,zw=0.; 
  float t=.05; if(uCam.y>TOP){ t=d.y<0.?(uCam.y-TOP)/-d.y:1e3; } float end=90.; if(d.y>1e-4)end=min(end,(TOP-uCam.y)/d.y); if(d.y<-1e-4)end=min(end,(uCam.y+.02)/-d.y);
  vec3 L=normalize(vec3(uSun.x,max(uSun.y,.045),uSun.z)),sc=sunCol(); float mu=dot(d,uSun); float ph=mix(hg(mu,.78),hg(mu,-.18),.42)*8.+.25; vec3 amb=zenith()*2.0+horizon(.35)*.34; vec3 up=mix(amb,amb*vec3(.55,.5,.72),.6);
  float j=fract(hash12(gl_FragCoord.xy)+uJit*.61803399); float st=.05+.045*t; t+=st*j;
  for(int i=0;i<${steps};i++){ if(t>end||T<.015)break; vec3 p=uCam+d*t; float lod=clamp(log2(t*.35),0.,4.); st=.045+.043*t; float q=dens(p,lod,t<22.);
    if(q>.002){ float tau=0.,s=.07; for(int k=0;k<${ls};k++){ tau+=dens(p+L*s,lod+float(k)*.6,false)*s; s*=${ls > 4 ? '1.85' : '2.5'}; } tau*=${ls > 4 ? '15.' : '12.'};
      float h=clamp(p.y/1.9,0.,1.); vec3 S=sc*2.35*(exp(-tau)*ph+.34*exp(-tau*.25)*(.5+.5*ph*.3)+.07*exp(-tau*.06))*(1.-exp(-q*9.)*.55)+mix(up*.13,amb*.62,h*h);
      for(int k=0;k<3;k++){ if(uBolt[k].w<=0.)continue; vec3 b=p-uBolt[k].xyz; b.y*=.7; float r=dot(b,b); S+=vec3(.42,.50,1.30)*uBolt[k].w*exp(-r*.8)/(.30+r)*(1.25-q)*.8; }
      float a=1.-exp(-q*st*7.); vec3 fog=air(vec3(d.x,.012,d.z)); S=mix(S,fog,1.-exp(-t*.021)); C+=T*a*S; zs+=T*a*t; zw+=T*a; T*=1.-a; }
    else st*=1.45;
    t+=st; }
  if(d.y<0.&&T>.02&&uCam.y>0.){ vec3 fog=air(vec3(d.x,.012,d.z)); float gt=uCam.y/-d.y; C+=T*mix(amb*.7,fog,1.-exp(-gt*.021)); zs+=T*min(gt,60.); zw+=T; T=0.; }
  o=vec4(C,T); oD=vec4(zw>.01?zs/zw:60.,0.,0.,1.); }`;
export default class Cloud {
  constructor(env) {
    this.env = env; this.maxPixels = [0.6e6, 1.3e6, 3.2e6][env.tier]; this.area = [0.05e6, 0.115e6, 0.34e6][env.tier];
    this.gen = env.program(VOL); this.march = env.program(MARCH(...[[44, 3], [60, 4], [92, 6]][env.tier]));
    this.fuse = env.program(HEAD + `uniform sampler2D uN,uD,uO; uniform vec2 uR,uF; uniform vec3 uCam,uCam0; uniform mat3 uView,uView0; uniform float uK; out vec4 o;
      void main(){ ivec2 f=ivec2(gl_FragCoord.xy),M=ivec2(uR)-1; vec4 c=texelFetch(uN,f,0),lo=c,hi=c,av=vec4(0.); for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec4 q=texelFetch(uN,clamp(f+ivec2(x,y),ivec2(0),M),0); lo=min(lo,q); hi=max(hi,q); av+=q; } av/=9.;
        vec2 uv=gl_FragCoord.xy/uR*2.-1.; float z=texelFetch(uD,f,0).r; vec3 p=uCam+normalize(uView*vec3(uv/uF,1.))*z; vec3 e=(p-uCam0)*uView0; vec2 q=e.xy/e.z*uF*.5+.5; float k=uK; if(e.z<=0.||q.x<0.||q.y<0.||q.x>1.||q.y>1.){ k=0.; c=mix(c,av,.7); }
        vec4 h=clamp(texture(uO,q),lo,hi); o=mix(c,h,k); }`);
    this.final = env.program(HEAD + COMMON + SKY + `uniform sampler2D uC; uniform vec2 uR,uF,uS; uniform mat3 uView; uniform float uE; uniform vec4 uStrike; uniform vec2 uGlow; out vec4 o; float vn(float x,float k){ float i=floor(x),f=x-i; f=f*f*(3.-2.*f); return mix(hash11(i+k*17.3),hash11(i+1.+k*17.3),f)-.5; }
      void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 d=normalize(uView*vec3((u*2.-1.)/uF,1.)); vec2 px=1./uS; vec4 c=texture(uC,u); vec4 b=(texture(uC,u+vec2(px.x,0.))+texture(uC,u-vec2(px.x,0.))+texture(uC,u+vec2(0.,px.y))+texture(uC,u-vec2(0.,px.y)))*.25; c=max(c+(c-b)*.55,0.); c.a=min(c.a,1.);
        vec3 s=air(d); float mu=dot(d,uSun); s+=sunCol()*smoothstep(.99955,.99975,mu)*22.; 
        vec2 q=d.xz/(d.y+.12); float ci=texture(uNoise,q*vec2(.10,.032)+uT*.0007).r*texture(uNoise,q*vec2(.27,.07)+.4).g; s=mix(s,sunCol()*(.55+.9*pow(max(mu,0.),6.))+zenith()*1.3,smoothstep(.27,.62,ci)*.62*smoothstep(.03,.25,d.y));
        vec2 g=d.xz/(abs(d.y)+.4)*120.; vec3 h=hash32(floor(g)); vec2 f=fract(g)-.2-.6*h.xy; s+=pow(h.z,40.)*exp(-dot(f,f)*40.)*1.3*smoothstep(-.03,-.2,uSun.y)*smoothstep(0.,.2,d.y);
        vec3 x=(s*c.a+c.rgb)*uE; 
        if(uGlow.x>0.){ vec2 A=vec2(uR.x/uR.y,1.),a=uStrike.xy*A,b=uStrike.zw*A-a,p=u*A-a; float L=length(b); vec2 n=b/L; float s=dot(p,n)/L,e=dot(p,vec2(n.y,-n.x))/L; float k=uGlow.y;
          float z=vn(s*5.,k)*.34+vn(s*13.,k+1.)*.14+vn(s*37.,k+2.)*.05; float in1=smoothstep(-.02,.06,s)*smoothstep(1.02,.8,s); float d=abs(e-z)*L; 
          float z2=mix(vn(.45*5.,k)*.34+vn(.45*13.,k+1.)*.14,(.45-s)*(k>.5?1.:-1.)*.9,.7)+vn(s*17.,k+4.)*.09; float in2=smoothstep(.05,.2,s)*smoothstep(.46,.44,s); float d2=abs(e-z2)*L;
          x+=(vec3(.75,.82,1.5)*(.0016/(d+.0011)*in1+.0007/(d2+.0011)*in2*.7)*(1.-.75*(1.-c.a)*smoothstep(.75,1.,s))+vec3(.010,.012,.03))*uGlow.x; } vec2 v=u-.5; x*=1.-dot(v,v)*.55; o=vec4(dither(toSRGB(aces(x)),gl_FragCoord.xy),1.); }`);
    this.noise = env.noise(256, 4, 6, 61);
    this.yaw = 0; this.pitch = -0.1; this.roll = 0; this.cam = [3, 1.8, 0]; this.speed = 1; this.to = 1; this.sun = 0.13; this.sunTo = 0.13; this.bolts = []; this.next = 4; this.f = 0; this.st = [0, 0];
  }
  start() { this.vol = this.env.volume(this.env.tier ? 64 : 32, this.gen); }
  resize(w, h) {
    const { env } = this, a = w / h, A = Math.min(this.area, w * h * 0.32), W = Math.round(Math.sqrt(A * a)), H = Math.round(Math.sqrt(A / a)); env.free(this.raw, this.acc);
    this.raw = env.target(W, H, ['rgba16', 'rgba16'], { filter: 'nearest' }); this.acc = env.pair(W, H, 'rgba16'); this.W = W; this.H = H; this.fresh = 3;
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, asp = w / h, D = Math.max(dt, 0.004), old = this.prev;
    if (input.down) this.st = [lerp(this.st[0], input.dx * Math.max(asp, 0.8) * 1.5 / D, 0.4), lerp(this.st[1], input.dy * 1.1 / D, 0.4)];
    else { const k = ease(1.4, dt), a = input.idle > 5; this.st = [lerp(this.st[0], a ? clamp((0.32 * Math.sin(t * 0.06) - this.yaw), -1, 1) * 0.10 : 0, k), lerp(this.st[1], a ? (-0.1 + 0.05 * Math.sin(t * 0.13) - this.pitch) * 0.4 : 0, k)]; }
    this.yaw += clamp(this.st[0], -2, 2) * dt; this.pitch = clamp(this.pitch + clamp(this.st[1], -1.5, 1.5) * dt, -0.75, 0.6);
    this.roll = lerp(this.roll, clamp(this.st[0] * 0.55, -0.4, 0.4), ease(2, dt));
    this.to = clamp(this.to * Math.exp(input.zoom), 0.25, 5); this.speed = lerp(this.speed, this.to, ease(1.5, dt)); sound.level = clamp(this.speed / 4, 0, 1);
    const cp = Math.cos(this.pitch), fwd = [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    this.cam = V.add(this.cam, V.mul(fwd, dt * 0.45 * this.speed)); this.cam[1] = clamp(lerp(this.cam[1], 1.75 + 0.3 * Math.sin(t * 0.1), ease(0.12, dt)), 1.1, 4.2);
    const view = V.mm3(V.look(this.cam, V.add(this.cam, fwd)), V.rot([0, 0, 1], this.roll)), f = asp < 0.8 ? 1.25 : 1.35, F = [f / asp, f];
    // the light walks from late afternoon, through sunset, into a stormy dusk and back
    this.sun = 0.028 + 0.115 * Math.cos(t * 0.045 + 1.15); const ch = Math.sqrt(1 - this.sun ** 2), sun = [0.16 * ch, this.sun, -0.987 * ch];
    const bolt = (p, e) => { this.bolts.push({ p, e, t: 0, s: Math.random() * 9 }); this.bolts = this.bolts.slice(-3); };
    for (const p of input.taps) { const d = V.norm(V.m3(view, [(p.x * 2 - 1) / F[0], (p.y * 2 - 1) / F[1], 1])), k = clamp(d[1] < -0.02 ? (this.cam[1] - 1.1) / -d[1] : 8, 1.5, 11), q = V.add(this.cam, V.mul(d, k)); q[1] = clamp(q[1], 0.7, 1.6); bolt(q, 3.4); sound.hit(p.x); }
    this.next -= dt; if (this.next < 0) { this.next = lerp(2.2, 11, clamp((this.sun + 0.05) / 0.2, 0, 1)) * (0.4 + Math.random()); const a = this.yaw + (Math.random() - 0.5) * 1.1, r = 4 + Math.random() * 12; bolt([this.cam[0] + Math.sin(a) * r, 0.8 + Math.random() * 0.6, this.cam[2] - Math.cos(a) * r], 3); }
    const B = new Float32Array(12); let flash = 0, top = null; this.bolts = this.bolts.filter((b) => b.t < 1.3);
    this.bolts.forEach((b, i) => { b.t += dt; const k = b.e * Math.exp(-b.t * 3.6) * 0.85 + b.e * 0.5 * Math.exp(-(((b.t - 0.42) / 0.09) ** 2)); if (k > flash) { flash = k; top = b; } B.set([...b.p, k], i * 4); });
    let strike = [0, 0, 0, 0]; if (top) { const P = (y) => { const e = V.sub([top.p[0], y, top.p[2]], this.cam), z = V.dot(e, view.slice(6, 9)); if (z < 0.2) flash = 0; return [V.dot(e, view.slice(0, 3)) / z * F[0] * 0.5 + 0.5, V.dot(e, view.slice(3, 6)) / z * F[1] * 0.5 + 0.5]; }; strike = [...P(2.9), ...P(0.45)]; }
    const S = { uSun: sun, uNoise: this.noise, uT: t, uF: F, uView: view, uCam: this.cam };
    env.pass(this.march, this.raw, { ...S, uVol: this.vol, uR: [this.W, this.H], uJit: this.f++ % 64, uBolt: B });
    env.pass(this.fuse, this.acc.b, { uN: this.raw.all[0], uD: this.raw.all[1], uO: this.acc.a.tex, uR: [this.W, this.H], uF: F, uCam: this.cam, uView: view, uCam0: old?.cam || this.cam, uView0: old?.view || view, uK: this.fresh > 0 ? 0 : 0.9 }); this.acc.swap(); this.fresh--;
    this.prev = { cam: [...this.cam], view };
    env.pass(this.final, null, { ...S, uC: this.acc.a.tex, uR: [w, h], uS: [this.W, this.H], uE: lerp(1.02, 0.92, clamp((this.sun + 0.1) / 0.22, 0, 1)), uStrike: strike, uGlow: [Math.max(0, flash - 0.12) * 0.45, top?.s / 9 || 0] });
  }
}
