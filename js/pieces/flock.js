import { HEAD, COMMON, V, clamp, ease, lerp } from '../gl.js';

// The flock is solved through a coarse 3-D grid: birds splat heading and count
// into it, then read the smoothed neighbourhood back. Cost stays linear.
const N = 32, COLS = 8, ROWS = 4; // 32^3 cells laid out as 8x4 slices
const BOX = `const vec3 LO=vec3(-72.,-2.,-52.),SZ=vec3(144.,76.,104.); const float N=32.;
vec4 cell(sampler2D g,vec3 p){ vec3 q=clamp((p-LO)/SZ,0.,.9999)*N; float z=clamp(q.z-.5,0.,N-1.001),z0=floor(z); vec2 xy=clamp(q.xy,.5,N-.5);
  vec2 a=vec2(mod(z0,8.),floor(z0/8.))*N+xy,b=vec2(mod(z0+1.,8.),floor((z0+1.)/8.))*N+xy; vec2 s=vec2(N*8.,N*4.);
  return mix(texture(g,a/s),texture(g,b/s),z-z0); }
`;
const SIM = HEAD + COMMON + BOX + `
uniform sampler2D uP,uV,uG; uniform float uDt,uT,uRho,uFear; uniform vec3 uRo,uRd,uAim,uHawk; uniform float uHawkOn;
layout(location=0) out vec4 oP; layout(location=1) out vec4 oV;
void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0); vec3 p=P.xyz,v=A.xyz; float s=P.w;
  vec4 g=cell(uG,p); float n=max(g.w,1e-3); vec3 avg=g.xyz/n; float rho=n*uRho;
  vec3 e=SZ/N; vec3 gr=vec3(cell(uG,p+vec3(e.x,0,0)).w-cell(uG,p-vec3(e.x,0,0)).w, cell(uG,p+vec3(0,e.y,0)).w-cell(uG,p-vec3(0,e.y,0)).w, cell(uG,p+vec3(0,0,e.z)).w-cell(uG,p-vec3(0,0,e.z)).w)*uRho;
  vec3 f=(avg-v)*2.1;
  f-=gr*(rho>1.?7.*min(rho-1.,3.):-5.*(1.-rho));                    // crowd: push out, thin: pull in
  vec3 to=uAim-p; float d=length(to); f+=to/(d+1e-3)*(5.+min(d,60.)*.38);     // home over the roost
  f+=cross(normalize(vec3(.25,1.,.15)),to/(d+1.))*6.;                     // circling
  vec3 q=p*.075; float w=uT*.32;                                        // gusts, shared by neighbours
  f+=vec3(sin(q.y*2.1+w)+cos(q.z*1.7-w*1.3),1.15*(sin(q.z*1.9+w*1.1)+cos(q.x*2.3-w)),sin(q.x*1.6-w)+cos(q.y*2.4+w*.8))*6.;
  f+=(hash32(vec2(s*917.,floor(uT*3.)+s*31.))-.5)*7.;
  vec3 o=p-uRo; float al=dot(o,uRd); vec3 off=o-uRd*al; float r=length(off); f+=off/(r+.1)*uFear*130.*exp(-r*r/90.);
  o=p-uHawk; r=length(o); f+=o/(r+.1)*uHawkOn*150.*exp(-r*r/110.);
  f.y+=smoothstep(9.,2.,p.y)*70.; f.y-=smoothstep(56.,70.,p.y)*30.;
  v+=f*uDt; v.y*=1.-.5*uDt; float sp=length(v); float want=clamp(sp,11.,26.); v*=mix(1.,want/max(sp,.1),min(1.,uDt*7.));
  p+=v*uDt; oP=vec4(p,s); oV=vec4(v,A.w+uDt*(7.+clamp(v.y,-3.,6.)*.7+4.*s)); }`;
const SPLAT = HEAD + BOX + `uniform sampler2D uP,uV; out vec4 vD;
void main(){ int w=textureSize(uP,0).x; ivec2 c=ivec2(gl_VertexID%w,gl_VertexID/w); vec3 p=texelFetch(uP,c,0).xyz; vD=vec4(texelFetch(uV,c,0).xyz,1.);
  vec3 q=clamp((p-LO)/SZ,0.,.9999)*N; float z=floor(q.z); vec2 a=vec2(mod(z,8.),floor(z/8.))*N+clamp(q.xy,1.,N-1.);
  gl_Position=vec4(a/vec2(N*8.,N*4.)*2.-1.,0.,1.); gl_PointSize=3.; }`;
const SPLATF = HEAD + `in vec4 vD; out vec4 o; void main(){ vec2 q=gl_PointCoord-.5; o=vD*exp(-dot(q,q)*5.)*.16; }`;

const SKY = `
uniform sampler2D uNoise; uniform float uT; uniform vec2 uSun; uniform float uAsp;
// p: x across, y above horizon, both in screen-heights
vec3 dusk(vec2 p){ float y=clamp(p.y,0.,1.2); 
  vec3 c=mix(vec3(1.,.50,.23),vec3(.98,.55,.42),smoothstep(0.,.16,y)); c=mix(c,vec3(.78,.46,.56),smoothstep(.1,.4,y)); c=mix(c,vec3(.36,.33,.58),smoothstep(.3,.75,y)); c=mix(c,vec3(.17,.2,.43),smoothstep(.65,1.15,y));
  vec2 s=p-uSun; float d=length(s*vec2(.8,1.)); c+=vec3(1.,.5,.16)*exp(-d*4.2)*.8+vec3(1.2,.7,.3)*exp(-d*16.)*.9; c+=vec3(1.,.62,.3)*exp(-abs(s.y)*13.)*exp(-abs(s.x)*1.5)*.32;
  return c; }
vec3 skyc(vec2 p){ vec3 c=dusk(p); float y=max(p.y,0.); float per=1./(y+.17);
  vec2 q=vec2(p.x*per*.21+uT*.0016,per*.34); vec4 n=texture(uNoise,q),m=texture(uNoise,q*vec2(2.7,3.4)+n.rg*.06+uT*.0008);
  float k=smoothstep(.50,.83,n.r*.66+m.g*.42)*smoothstep(.02,.14,y)*(1.-.35*smoothstep(.5,1.1,y));
  float near=exp(-length(p-uSun)*1.7); vec3 lit=mix(vec3(.93,.44,.42),vec3(1.35,.84,.44),near); vec3 sh=mix(vec3(.40,.28,.46),vec3(.83,.38,.33),near);
  c=mix(c,mix(lit,sh,smoothstep(.55,.95,m.r*.5+n.g*.55+k*.15)),k*.82);
  vec2 sq=(p-uSun)/.0375; float sr=length(sq),sun=smoothstep(1.03,.97,sr); vec3 sc=mix(vec3(5.4,2.7,.80),vec3(8.5,6.0,3.1),sqrt(max(1.-sr*sr,0.)))*(.72+.28*smoothstep(-1.,.8,sq.y)); c=mix(c,sc,sun*(1.-k*.7)); c+=vec3(1.5,.72,.24)*(.10/(sr*sr*.55+.55))*(1.-sun*.6); return c; }`;
const BACK = HEAD + COMMON + SKY + `
uniform vec2 uRes; uniform float uHor; out vec4 o;
float land(float x,float s){ return .008+.030*texture(uNoise,vec2(x*.16+s,.3+s)).r*texture(uNoise,vec2(x*.05+s,.7)).g*2.+.013*texture(uNoise,vec2(x*1.7+s,.1)).b+.004*texture(uNoise,vec2(x*7.,s)).r; }
void main(){ vec2 p=vec2((gl_FragCoord.x-.5*uRes.x)/uRes.y,gl_FragCoord.y/uRes.y-uHor); vec3 c; float e=1.5/uRes.y;
  if(p.y>0.){ c=skyc(p); float l=land(p.x,.2)+.012; c=mix(c,vec3(.62,.33,.36),smoothstep(l+e,l-e,p.y)*.75); l=land(p.x+3.,.6)*.75; c=mix(c,vec3(.17,.09,.19),smoothstep(l+e,l-e,p.y)*.96); }
  else { float d=-p.y, z=.05/(d+.012);
    float rip=(texture(uNoise,vec2(p.x*z*3.2,z*1.9+uT*.028)).r-.5)*.5+(texture(uNoise,vec2(p.x*z*9.,z*7.-uT*.05)).g-.5)*.4;
    vec2 q=vec2(p.x+rip*.03*d*6.,d*1.06+rip*(.035+.16*d)); q.y=max(q.y,.0);
    c=skyc(q); float l=land(q.x+3.,.6)*.75; c=mix(c,vec3(.17,.09,.19),smoothstep(l+.004,l-.004,q.y)*.92);
    c=mix(c*vec3(.80,.74,.86),vec3(.2,.13,.3),.12+.5*smoothstep(.0,.6,d)); 
    float g=exp(-pow((p.x-uSun.x)/(.03+d*.22),2.)); c+=vec3(1.4,.62,.24)*g*smoothstep(.53,.8,.5+rip*1.6)*exp(-d*2.2); }
  o=vec4(dither(1.-exp(-c*1.18),gl_FragCoord.xy),1.); }`;
const BIRD = HEAD + `
uniform sampler2D uP,uV; uniform vec3 uCam; uniform mat3 uView; uniform vec2 uF; uniform float uHor,uShift,uMirror,uPx,uSize,uT; out vec4 vC;
void main(){ int w=textureSize(uP,0).x; ivec2 c=ivec2(gl_InstanceID%w,gl_InstanceID/w); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0);
  vec3 p=P.xyz,f=normalize(A.xyz),r=normalize(cross(f,vec3(0.,1.,0.))+1e-4),u=cross(r,f); float fl=sin(A.w)*.75+.1;
  int k=gl_VertexID; vec3 q; // two wings and a slim body
  float ws=1.25; if(k==0||k==3)q=vec3(0.,0.,.55); else if(k==1||k==4)q=vec3(0.,0.,-.28); else { float s=k==2?1.:-1.; q=vec3(s*ws*cos(fl),ws*sin(fl),-.35); }
  if(k==6)q=vec3(-.15,0.,.1); if(k==7)q=vec3(.15,0.,.1); if(k==8)q=vec3(0.,0.,-1.05);
  vec3 cen=p; if(uMirror>.5)cen.y=-cen.y;
  vec3 cc=(cen-uCam)*uView; float z=cc.z; float px=uPx*uSize/max(z,1.); float grow=max(1.,1.35/px);
  vec3 off=(r*q.x+u*q.y+f*q.z)*uSize*grow; if(uMirror>.5)off.y=-off.y;
  vec3 e=(cen+off-uCam)*uView; if(uMirror>.5){ e.x+=.35*sin(cen.x*2.+cen.y*3.+uT*3.); }
  gl_Position=vec4(e.x*uF.x,e.y*uF.y+uShift*e.z,0.,e.z); if(e.z<1.)gl_Position=vec4(2.,2.,0.,1.);
  float haze=smoothstep(45.,170.,z); vec3 col=mix(vec3(.085,.05,.13),vec3(.42,.24,.33),haze); float a=mix(.95,.72,haze)/mix(1.,grow,.8); if(uMirror>.5){ a*=.42; }
  vC=vec4(col*a,a); }`;
const REED = HEAD + COMMON + `uniform float uT,uAsp,uWind; out float vY; void main(){ float id=float(gl_InstanceID); vec3 h=hash32(vec2(id,3.7)); vec3 g=hash32(vec2(id,9.1)); int k=gl_VertexID; float s=float(k/2)/9.; float side=(k%2==0)?-1.:1.;
  float cl=sin(h.x*19.)*.5+.5; float x=(h.x*2.-1.)*1.06; float edge=pow(abs(x),1.6); float H=(.10+.20*h.y)*(.35+.9*edge)*(.6+.5*cl); float lean=(g.x-.5)*.10+.018*sin(uT*1.1+x*5.)+.008*sin(uT*2.7+id);
  float y=s*H; float wd=(.0021+.0015*g.y)*(1.-s*.75); if(g.z>.66&&s>.76&&s<.99) wd=.0052; 
  vec2 p=vec2(x+(lean*s*s*H*7.+side*wd)/uAsp,-1.02+y*2.); vY=s; gl_Position=vec4(p,0.,1.); }`;

export default class Flock {
  constructor(env) {
    this.env = env;
    const n = this.n = [84, 128, 200][env.tier]; this.count = n * n;
    this.maxPixels = [0.7e6, 1.5e6, 3.6e6][env.tier];
    this.sim = env.program(SIM); this.splat = env.program(SPLATF, SPLAT); this.back = env.program(BACK);
    this.bird = env.program(HEAD + `in vec4 vC; out vec4 o; void main(){ o=vC; }`, BIRD);
    this.reed = env.program(HEAD + `in float vY; out vec4 o; void main(){ o=vec4(vec3(.075,.035,.10)+vec3(.12,.04,.03)*vY,1.); }`, REED);
    this.init = env.program(HEAD + COMMON + `layout(location=0) out vec4 a; layout(location=1) out vec4 b; void main(){ vec3 h=hash32(gl_FragCoord.xy+.7),g=hash32(gl_FragCoord.xy+91.3); float r=pow(h.x,.4)*20.,t=h.y*6.2831853,z=h.z*2.-1.; a=vec4(vec3(r*cos(t)*sqrt(1.-z*z)*1.7,30.+r*z*.6,r*sin(t)*sqrt(1.-z*z)),g.x); b=vec4(12.,0.,5.,g.y*6.28); }`);
    this.noise = env.noise(256, 4, 6, 11);
    this.s = env.pair(n, n, ['rgba32', 'rgba32'], { filter: 'nearest' });
    this.grid = env.target(N * COLS, N * ROWS, 'rgba16');
    this.fear = 0; this.look = [0, 0]; this.dive = 5; this.hawk = null;
  }
  start() { this.env.pass(this.init, this.s.a, {}); for (let i = 0; i < 150; i++) this.simulate(i * 0.03 - 5, 0.03, null); }
  resize() {}
  simulate(t, dt, ray) {
    const { env } = this, gl = env.gl, P = this.s.a.all;
    env.bind(this.grid); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add');
    this.splat.use({ uP: P[0], uV: P[1] }); gl.drawArrays(gl.POINTS, 0, this.count); env.blend(null);
    const aim = [11 * Math.sin(t * 0.21) + 5 * Math.sin(t * 0.47 + 1), 31 + 8 * Math.sin(t * 0.33), 16 * Math.cos(t * 0.26)];
    if (ray?.narrow) aim[0] *= 0.4;
    const h = this.hawk;
    env.pass(this.sim, this.s.b, { uP: P[0], uV: P[1], uG: this.grid.tex, uDt: dt, uT: t, uRho: 5200 / this.count, uAim: aim,
      uRo: ray ? ray.o : [0, 0, 0], uRd: ray ? ray.d : [0, 0, 1], uFear: this.fear, uHawk: h ? h.p : [0, -99, 0], uHawkOn: h ? 1 : 0 });
    this.s.swap();
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, narrow = asp < 0.8;
    const px = input.present ? input.x * 2 - 1 : 0, py = input.present ? input.y * 2 - 1 : 0;
    this.look = [lerp(this.look[0], px * 0.05, ease(1.5, dt)), lerp(this.look[1], py * 0.02, ease(1.5, dt))];
    const cam = [6 * Math.sin(t * 0.05), 5.5, narrow ? 118 : 92], hor = narrow ? 0.3 : 0.24;
    const view = V.look(cam, V.add(cam, [Math.sin(this.look[0]), 0, -Math.cos(this.look[0])]));
    // horizon is held at a fixed height by an off-centre projection, so it never tilts
    const f = narrow ? 1.75 : 1.65, shift = hor * 2 - 1 - this.look[1];
    const speed = Math.hypot(input.dx * asp, input.dy) / Math.max(dt, 0.004);
    this.fear = lerp(this.fear, input.present && input.idle < 1.5 ? clamp(0.35 + speed * 0.8, 0, 1.15) : 0, ease(5, dt));
    const d = V.norm(V.m3(view, [px * asp / f, (py - shift) / f, 1]));
    // left alone, a falcon of its own makes a pass now and then
    this.dive -= dt; if (input.idle < 4) this.dive = 5;
    if (this.dive < 0 && !this.hawk) { const a = Math.random() * 6.28; this.hawk = { p: [60 * Math.cos(a), 52, 40 * Math.sin(a)], v: null, t: 0 }; }
    if (this.hawk) { const k = this.hawk; k.v = k.v || V.mul(V.norm(V.sub([k.p[0] * -0.2 + 26 * Math.sin(t * 0.21), 27, 0], k.p)), 40); k.p = V.add(k.p, V.mul(k.v, dt)); k.t += dt; if (k.t > 3.4) { this.hawk = null; this.dive = 7 + Math.random() * 6; } }
    if (dt > 0) this.simulate(t, Math.min(dt, 1 / 30), { o: cam, d, narrow });
    sound.level = this.fear;
    const sun = [narrow ? -0.1 : -0.42 - this.look[0] * 0.8, 0.052];
    env.pass(this.back, null, { uRes: [w, h], uHor: hor + this.look[1] * -0.5, uSun: sun, uT: t, uNoise: this.noise });
    env.blend('over');
    const B = { uP: this.s.a.all[0], uV: this.s.a.all[1], uCam: cam, uView: view, uF: [f / asp, f], uPx: h * f / 2, uSize: narrow ? 0.62 : 0.52, uT: t };
    for (const m of [1, 0]) {
      this.bird.use({ ...B, uMirror: m, uShift: shift });
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 9, this.count);
    }
    env.bind(null);
    this.reed.use({ uT: t, uAsp: asp }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 20, Math.round(150 * Math.max(0.6, Math.min(asp, 2))));
    env.blend(null);
  }
}
