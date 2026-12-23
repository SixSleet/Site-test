import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';
import { Sky, AIR, soft } from '../sky.js';

// Starlings over a lake at dusk. The flock is a thin-skinned body that bends, twists and
// necks; every bird streams round inside it and steers for its own moving place with the
// lag of something that has weight. What scares it travels through as a wave.
const SPAN = 0.58, SUN = 0.20, NW = 4;
const SHAPE = 'float shape(vec3 p,float lod,int fine){ return 0.; }'; // no low cloud tonight, only ice high up
// Where the bird with material place u (a point in the unit ball) should be at time t
const BODY = `
uniform vec4 uSize; uniform vec3 uMid; uniform float uRoll;
mat2 r2(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
vec3 place(vec3 h,float seed,float t){ float r=pow(h.x,.21),z=h.y*2.-1.,q=sqrt(1.-z*z),a=h.z*6.2831853+t*(.25+.03*sin(seed*40.)); vec3 u=vec3(cos(a)*q,z,sin(a)*q)*r; float s=u.x;
  float R=.24+.76*pow(.5+.5*sin(s*2.7+t*.23+1.1*sin(t*.071)),1.25); u.yz*=R; u.yz=r2(1.3*sin(s*1.6+t*.17)+.7*sin(t*.11+2.))*u.yz;
  vec3 p=u*uSize.xyz; p.y+=uSize.w*(.62*sin(s*2.3+t*.31)+.30*sin(s*4.6-t*.43+u.z*2.2)); p.z+=uSize.w*1.1*sin(s*1.8-t*.19+1.);
  p+=vec3(sin(p.y*.16+t*.5),sin(p.x*.13-t*.61+p.z*.09),sin(p.x*.11+t*.37))*1.9+vec3(sin(p.z*.31+p.y*.27-t*.9),sin(p.x*.34+t*.8),0.)*.8;
  float w=seed*seed*seed*seed; p+=(vec3(fract(seed*93.1),fract(seed*57.7),fract(seed*31.3))-.5)*(1.1+13.*w*w*w); p.xz=r2(.55*sin(t*.083)+.2)*p.xz; p.xy=r2(uRoll+.16*sin(t*.097))*p.xy; return p+uMid; }
`;
const WAVES = `uniform vec4 uWave[${NW}]; float ring(vec3 p){ float s=0.; for(int i=0;i<${NW};i++){ vec4 w=uWave[i]; if(w.w<0.||w.w>5.)continue; float d=(length(p-w.xyz)-34.*w.w)/4.5; s+=exp(-d*d)*exp(-w.w*.45); } return min(s,1.); }
`;

// Reeds, as tapering strokes: (x, y, half width, kind), (x, y, half width, shade). Heights of the picture are the unit.
function reeds(list, seed) {
  const out = []; let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, sp = (a) => (rnd() - 0.5) * 2 * a;
  const stroke = (x, y, a, len, w, bend, n, kind, shape, shade) => { let px = x, py = y, pw = w * shape(0); for (let i = 1; i <= n; i++) { const t = i / n; a += bend * (0.3 + 1.4 * t) / n; x += Math.sin(a) * len / n; y += Math.cos(a) * len / n; const q = w * shape(t); out.push(px, py, pw, kind, x, y, q, shade); px = x; py = y; pw = q; } return [x, y, a]; };
  for (const [x, top, S, lee] of list) {
    const lean = sp(0.07), H = top + 0.12, shade = 0.5 + 0.5 * rnd(), at = [], n = 14; let a = lean, px = x, py = -0.12; // the stem, remembered so that leaves can leave it
    for (let i = 0; i < n; i++) { at.push([px, py, a]); a += lee * (0.02 + 0.10 * (i / n) ** 3); const q = [px + Math.sin(a) * H / n, py + Math.cos(a) * H / n]; out.push(px, py, 0.0040 * S * (1.15 - 0.55 * i / n), 0, ...q, 0.0040 * S * (1.15 - 0.55 * (i + 1) / n), shade); [px, py] = q; }
    for (let i = 3; i < n - 1; i++) if (rnd() < 0.72) { const side = rnd() < 0.72 ? lee : -lee, p = at[i], len = S * (0.20 + 0.17 * rnd()) * (1.1 - 0.5 * i / n); stroke(p[0], p[1], p[2] + side * (0.22 + 0.25 * rnd()), len, S * 0.0075 * (0.7 + 0.5 * rnd()), side * (0.7 + 1.5 * rnd()), 12, 0.45, (t) => Math.min(1, t * 7 + 0.25) * (1 - t) ** 0.62, shade); }
    if (rnd() < 0.12) continue; // a few have lost their plume
    const P = S * (0.115 + 0.05 * rnd()); let ax = px, ay = py; a += lee * 0.12;
    for (let i = 0; i < 30; i++) { const t = i / 30; const q = [ax + Math.sin(a) * P / 30, ay + Math.cos(a) * P / 30]; out.push(ax, ay, 0.0016 * S * (1 - t * 0.7), 0.3, ...q, 0.0016 * S * (1 - t * 0.7), shade); [ax, ay] = q; a += lee * 0.022;
      for (let k = 0; k < 5; k++) { const side = rnd() < 0.70 ? lee : -lee, len = P * (0.10 + 0.40 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.16)) ** 0.8) * (0.5 + 0.6 * rnd()); stroke(ax, ay, a + side * (0.16 + 0.42 * rnd()), len, S * 0.00085, lee * (0.35 + 0.9 * rnd()), 4, 1, (u) => 1 - 0.72 * u, shade); } }
  }
  return new Float32Array(out);
}

export default class Flock {
  constructor(env) {
    const T = env.tier; this.env = env; this.maxPixels = [0.5e6, 1.1e6, 3.0e6][T]; const n = this.n = [96, 176, 320][T]; this.count = n * n;
    this.sky = new Sky(env, { shape: SHAPE, lay: [2.5, 2.6, 1], haze: 1.5, cirrus: 0.75 }); this.noise = env.noise(256, 4, 6, 14);
    const LIGHT = AIR + `uniform vec3 uSunC; uniform sampler2D uNoise; uniform float uT,uEx;`;
    this.init = env.program(HEAD + COMMON + BODY + `uniform float uT; layout(location=0) out vec4 a; layout(location=1) out vec4 b; layout(location=2) out vec4 c; void main(){ vec3 h=hash32(gl_FragCoord.xy+.7),g=hash32(gl_FragCoord.xy+91.3); c=vec4(h,g.x); vec3 p=place(h,g.x,uT); a=vec4(p,g.x); b=vec4((place(h,g.x,uT+.1)-p)*10.,g.y*6.2831853); }`);
    this.sim = env.program(HEAD + COMMON + BODY + WAVES + `uniform sampler2D uP,uV,uU; uniform float uT,uDt; uniform vec3 uHawk,uRo,uRd; uniform vec2 uFear; layout(location=0) out vec4 oP; layout(location=1) out vec4 oV;
      void main(){ ivec2 c=ivec2(gl_FragCoord.xy); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0),U=texelFetch(uU,c,0); vec3 p=P.xyz,v=A.xyz,to=place(U.xyz,U.w,uT),ve=(place(U.xyz,U.w,uT+.12)-to)/.12; vec3 d=to-p; float l=length(d); d*=min(1.,14./max(l,.01));
        vec3 f=d*(1.5+1.5*fract(U.w*7.3))+(ve-v)*2.3; vec3 o=p-uRo,off=o-uRd*dot(o,uRd); float r=length(off); f+=off/(r+.2)*uFear.x*95.*exp(-r*r/70.); o=p-uHawk; r=length(o); f+=o/(r+.2)*uFear.y*150.*exp(-r*r/(130.));
        for(int i=0;i<${NW};i++){ vec4 w=uWave[i]; if(w.w<0.||w.w>5.)continue; o=p-w.xyz; r=length(o); float k=(r-34.*w.w)/6.; f+=o/(r+.5)*exp(-k*k)*exp(-w.w*.5)*22.; }
        f.y+=smoothstep(8.,2.,p.y)*60.; v+=f*uDt; float s=length(v); v*=clamp(s,8.,30.)/max(s,.01); p+=v*uDt; float glide=smoothstep(.72,.95,sin(uT*1.3+U.w*50.)); oP=vec4(p,U.w); oV=vec4(v,A.w+uDt*(48.+14.*U.w)*(1.-glide*.9)); }`);
    // sky, and the far shore
    this.back = env.program(HEAD + COMMON + LIGHT + `uniform sampler2D uCl; uniform vec2 uR,uA,uO; uniform mat3 uView; out vec4 o;
      float shore(float x,float k,float s){ float h=.35+.65*texture(uNoise,vec2(x*.7+s,s*.37)).r; float t=0.,X=x*k; for(int i=-1;i<=1;i++){ float c=floor(X)+float(i); vec2 r=hash22(vec2(c,s*17.)); float q=(X-c-.5-.5*(r.x-.5))/(.45+.45*r.y); t=max(t,sqrt(max(1.-q*q,0.))*(.45+.55*r.x)); } return h*(.30+.70*t)+.16*texture(uNoise,vec2(x*k*.21,s)).b+.07*texture(uNoise,vec2(x*k*1.1,s+.4)).r; }
      void main(){ vec2 u=gl_FragCoord.xy/uR,e=.7/uR; vec3 r=normalize(uView*vec3((u*2.-1.)*uA+uO,1.)); vec4 c=texture(uCl,u)*.3+(texture(uCl,u+e)+texture(uCl,u-e)+texture(uCl,u+vec2(e.x,-e.y))+texture(uCl,u+vec2(-e.x,e.y)))*.175; vec3 s=air(vec3(r.x,max(r.y,.002),r.z)); float px=2.*uA.y/uR.y;
        float an=acos(clamp(dot(r,uSun),-1.,1.)),k=an/.0150; if(k<1.1)s+=uSunC*(1.-smoothstep(.95,1.05,k))*(2.+7.*sqrt(max(1.-k*k,0.)))*smoothstep(-.001,.001,r.y); s=s*c.a+c.rgb;
        vec3 glow=air(normalize(vec3(r.x,.012,r.z))); float x=atan(r.x,-r.z);
        for(int l=0;l<3;l++){ float L=float(l),H=(l==0?.0135:l==1?.0115:.0150)*shore(x+L*2.7,l==0?74.:l==1?46.:30.,L+.3)*(l==2?smoothstep(-.05,.45,abs(x+.12))*1.0+.12:1.)+(l==0?.0012:.0004); vec3 q=mix(vec3(.012,.013,.022)*glow.b+air(vec3(0.,1.,0.))*.10,glow,l==0?.62:l==1?.34:.13); s=mix(s,q,smoothstep(H+px,H-px,r.y)); s=mix(s,glow*1.02,exp(-max(r.y,0.)*(l==0?420.:l==1?620.:900.))*(l==2?.42:.5)); }
        o=vec4(s,1.); }`);
    this.bird = env.program(HEAD + `in vec4 vC; out vec4 o; void main(){ o=vC; }`, HEAD + LIGHT + WAVES + `uniform sampler2D uP,uV; uniform vec3 uCam; uniform mat3 uView; uniform vec2 uA,uO,uR; uniform float uBig,uOne; uniform vec3 uOneP,uOneV; out vec4 vC;
      void main(){ int w=textureSize(uP,0).x; ivec2 c=ivec2(gl_InstanceID%w,gl_InstanceID/w); vec4 P=texelFetch(uP,c,0),A=texelFetch(uV,c,0); if(uOne>.5){ P=vec4(uOneP,.5); A=vec4(uOneV,uT*17.); }
        vec3 p=P.xyz,f=normalize(A.xyz+1e-4),s=normalize(cross(f,vec3(0.,1.,0.))+1e-4),n=cross(s,f); vec3 to=normalize(p-uCam); float rg=uOne>.5?0.:ring(p),roll=.55*sin(P.w*60.+uT*.9)*(1.-rg)-(dot(n,to)*dot(s,to)>0.?1.:-1.)*rg*(1.05+.35*P.w),cr=cos(roll),sr=sin(roll); vec3 S=s*cr+n*sr,N=n*cr-s*sr;
        float fl=(sin(A.w)*.80+.12)*(1.-rg*.85); int k=gl_VertexID; vec3 q; // two swept wings and a body with its tail
        if(k<6){ float e=k<3?1.:-1.; int j=k%3; q=j==0?vec3(.03*e,0.,.17):j==1?vec3(.03*e,0.,-.12):vec3(e*.50*cos(fl),.50*sin(fl),-.10); } else q=k==6?vec3(0.,0.,.33):k==7?vec3(-.055,-.02,-.30):vec3(.055,.02,-.30);
        float z=dot(p-uCam,uView[2]),px=uBig*uR.y*.5/uA.y/max(z,1.),grow=max(1.,2.1/px); vec3 e=(p+(S*q.x+N*q.y+f*q.z)*uBig*grow-uCam)*uView; gl_Position=vec4((e.xy-uO*e.z)/uA,0.,e.z); if(e.z<1.)gl_Position=vec4(3.);
        vec3 D=normalize(p-uCam),hz=air(normalize(vec3(D.x,max(D.y*.6,.01),D.z))); vec3 col=mix(air(vec3(0.,1.,0.))*.07+vec3(.004),hz,1.-exp(-z*.0011)); float a=.94/(grow*grow); vC=vec4(col*a,a); }`);
    // reeds are drawn once for each size of the picture and then only swayed
    this.reed = env.program(HEAD + `in vec2 vX; in vec3 vK; out vec4 o; void main(){ float a=clamp(vX.y+.5-abs(vX.x),0.,1.)*min(vX.y*2.,1.),e=vX.x/max(vX.y,.5); o=vec4(vK.x,vK.y*(.55+.45*e*e),1.,1.)*a; }`, HEAD + `uniform sampler2D uGeo; uniform vec2 uR; uniform float uH; out vec2 vX; out vec3 vK; void main(){ int w=textureSize(uGeo,0).x,i=gl_InstanceID*2; vec4 a=texelFetch(uGeo,ivec2(i%w,i/w),0),b=texelFetch(uGeo,ivec2((i+1)%w,(i+1)/w),0); float t=float(gl_VertexID>>1),s=float(gl_VertexID&1)*2.-1.,W=mix(a.z,b.z,t)*uH; vec2 A=a.xy*uH,B=b.xy*uH,d=normalize(B-A+1e-5),p=mix(A,B,t)+vec2(-d.y,d.x)*s*(max(W,.5)+1.)+d*(t*2.-1.)*.35; vX=vec2(s*(max(W,.5)+1.),W); vK=vec3(a.w,b.w,0.); gl_Position=vec4((p+vec2(uR.x*.5,0.))/uR*2.-1.,0.,1.); }`);
    this.defocus = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uR; uniform float uRad; out vec4 o; void main(){ vec4 s=vec4(0.); for(int i=0;i<64;i++){ float k=sqrt((float(i)+.5)/64.),a=float(i)*2.3999632; s+=textureLod(uT,(gl_FragCoord.xy+vec2(cos(a),sin(a))*k*uRad)/uR,0.); } o=s/64.; }`);
    this.bloom = new Bloom(env, 7);
    this.final = env.program(HEAD + COMMON + LIGHT + `uniform sampler2D uS,uB,uNear,uMidR; uniform vec2 uR,uA,uO; uniform mat3 uView; uniform float uKey,uEye; uniform vec4 uDrop[6]; out vec4 o;
      vec2 slope(vec2 p,float px){ float L=log2(max(px*256.,1e-3)); vec4 a=textureLod(uNoise,p*.11+vec2(uT*.011,uT*.017),max(L-3.2,0.)),b=textureLod(uNoise,p.yx*.37-vec2(uT*.027,-uT*.021),max(L-1.4,0.)),c=textureLod(uNoise,p*1.3+vec2(-uT*.09,uT*.06),max(L+.4,0.)); vec2 s=(a.rg-.5)*.020+(b.gb-.5)*.022+(c.br-.5)*.016;
        for(int i=0;i<6;i++){ vec4 d=uDrop[i]; float r=length(p-d.xy),k=(r-d.z*.85)/(.10+.05*d.z); s+=(p-d.xy)/(r+.01)*sin(k*7.)*exp(-k*k)*.09*d.w; } return s; }
      vec4 stalks(sampler2D t,vec2 u,float k){ float y=max(u.y,0.),x=u.x*uR.x/uR.y; float g=.5+.5*sin(uT*.31+x*1.3); u.x+=(sin(uT*.83+x*2.1)+.45*sin(uT*1.9+x*5.3)*g+.6*g)*.0105*k*pow(y,1.6)*uR.y/uR.x; return texture(t,u); }
      void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 D=normalize(uView*vec3((u*2.-1.)*uA+uO,1.)),c,zen=air(vec3(0.,1.,0.));
        if(D.y>0.)c=texture(uS,u).rgb; else { float t=uEye/max(-D.y,1e-4),px=t*2.*uA.y/uR.y/max(-D.y,.02); vec2 p=D.xz*t; float far=smoothstep(900.,60.,t); vec2 s=slope(p,min(px,60.))*(.35+.65*far); vec3 n=normalize(vec3(-s.x,1.,-s.y)),r=reflect(D,n); r.y=abs(r.y)+.0006; vec3 e=r*uView; vec2 q=((e.xy/e.z-uO)/uA)*.5+.5; q.y=min(q.y,.998); q.x=1.-abs(1.-abs(q.x));
          float rough=clamp(px*.004,0.,.05),lod=log2(1.+rough*uR.y*.12); vec3 sk=textureLod(uS,q,lod).rgb; float nv=max(dot(n,-D),0.),F=.02+.98*pow(1.-nv,5.); vec3 body=zen*vec3(.030,.040,.045)+air(normalize(vec3(D.x,.05,D.z)))*vec3(.012,.010,.008); c=mix(body,sk*vec3(.97,.96,.98),F);
          /* breath of mist lying on the water */ vec3 glow=air(normalize(vec3(D.x,.012,D.z))); float m=texture(uNoise,vec2(p.x*.0021+uT*.0016,p.y*.0009)).r*.6+texture(uNoise,p*.0052+vec2(uT*.002,0.)).b*.5; c=mix(c,glow*1.02,clamp((1.-exp(-t*.0016))*(.25+1.1*m),0.,.75)); }
        vec3 b=texture(uB,u).rgb; c=mix(c,b*.16,.08)+b*.030;
        vec3 E=normalize(vec3(D.x,.02,D.z)); float near=pow(max(dot(E,normalize(vec3(uSun.x,0.,uSun.z))),0.),18.); vec3 back=air(normalize(vec3(D.x,.05,D.z)));
        vec4 m=stalks(uMidR,u,.55); vec3 rc=(zen*(.035+.03*m.r/max(m.a,.01))+back*(.012+m.r/max(m.a,.01)*(.05+.30*near))+uSunC*m.r/max(m.a,.01)*.05*near); c=c*(1.-m.a)+rc*m.a; m=stalks(uNear,u,1.); rc=(zen*(.025+.03*m.r/max(m.a,.01))+back*(.008+m.r/max(m.a,.01)*(.045+.32*near))+uSunC*m.r/max(m.a,.01)*.05*near); c=c*(1.-m.a)+rc*m.a;
        c*=uKey*uEx; vec2 v=u-.5; c*=1.-.45*dot(v,v); o=vec4(dither(toSRGB(aces(c)),gl_FragCoord.xy),1.); }`);
    this.u = env.target(n, n, 'rgba32', { filter: 'nearest' }); this.s = env.pair(n, n, ['rgba32', 'rgba32'], { filter: 'nearest' }); this.seedT = env.target(n, n, ['rgba32', 'rgba32', 'rgba32'], { filter: 'nearest' });
    this.waves = Array.from({ length: NW }, () => [0, 0, 0, -1]); this.wi = 0; this.drops = Array.from({ length: 6 }, (_, i) => [0, 0, i, 0]); this.fear = 0; this.look = [0, 0]; this.clock = 60; this.rest = 4; this.key = 0.24; this.hp = [0, 60, -90]; this.hv = [12, 0, 0]; this.mu = 0.004; env.own(() => this.drop());
  }
  *start() { const { env } = this; yield* this.sky.start(this.noise); }
  body(narrow) { return narrow ? { uSize: [44, 17, 26, 20], uMid: [6, 88, -215], uRoll: 0.85 } : { uSize: [64, 15, 30, 13], uMid: [-3, 41, -128], uRoll: 0 }; }
  drop() { const { env } = this, gl = env.gl; if (this.rb) { gl.deleteRenderbuffer(this.rb); gl.deleteFramebuffer(this.ms.fbo); env.fbos.delete(this.ms.fbo); this.rb = null; } }
  resize(w, h) {
    const { env } = this, gl = env.gl, asp = w / h, narrow = asp < 0.8; this.drop(); env.free(this.hdr, this.near, this.mid); this.hdr = env.target(w, h, 'rgba16', { mip: true }); this.bloom.resize(w, h); this.sky.resize(w, h);
    const n = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES); if (n?.length) { this.rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, n[0]), gl.RGBA16F, w, h); const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.rb); env.fbos.add(fbo); this.ms = { fbo, w, h }; }
    // tall at the sides, open in the middle
    let s = 77; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, half = asp / 2, tall = narrow ? 0.62 : 1;
    const row = (m, S, lo, hi) => Array.from({ length: m }, (_, i) => { const side = rnd() < 0.56 ? 1 : -1, k = 1 - rnd() ** 1.35 * (narrow ? 0.62 : 0.52), x = side * half * k * 1.04; return [x, (lo + (hi - lo) * ((k - 0.38) / 0.62) ** 2 * (0.55 + 0.6 * rnd())) * tall, S * (0.85 + 0.3 * rnd()) * tall, rnd() < 0.86 ? 1 : -1]; });
    const layer = (list, seed, rad) => { const g = reeds(list, seed), W = 1024, H = Math.ceil(g.length / 4 / W), d = new Float32Array(W * H * 4); d.set(g); const geo = env.texture(W, H, 'data32', { filter: 'nearest', data: d }), a = env.target(w, h, 'rgba8'); env.bind(a); env.blend('over'); this.reed.use({ uGeo: geo, uR: [w, h], uH: h }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.length / 8); env.blend(null); env.free(geo); if (!rad) return a; const b = env.target(w, h, 'rgba8'); env.pass(this.defocus, b, { uT: a.tex, uR: [w, h], uRad: rad * h }); env.free(a); return b; };
    this.mid = layer(row(narrow ? 26 : 54, 0.42, 0.05, 0.27), 91, 0.0009); this.near = layer(row(narrow ? 6 : 12, 1, 0.10, 0.66), 17, 0.0052);
  }
  tell(p) { this.waves[this.wi++ % NW] = [...p, 0]; }
  frame({ t, dt, w, h, input, sound, blind }) {
    const { env } = this, gl = env.gl, asp = w / h, narrow = asp < 0.8, B = this.body(narrow), T = this.clock += dt; dt = Math.min(dt, 0.05);
    if (!this.born) { this.born = true; env.pass(this.init, this.seedT, { ...B, uT: T }); const [a, b, c] = this.seedT.all; this.uu = c; this.from = [a, b]; }
    const px = input.present ? input.x * 2 - 1 : 0, py = input.present ? input.y * 2 - 1 : 0; this.look = [lerp(this.look[0], px * 0.05 + 0.03 * Math.sin(t * 0.05), ease(1.2, dt)), lerp(this.look[1], py * 0.012, ease(1.2, dt))];
    const cam = [0, 1.9, 0], view = V.look(cam, V.add(cam, [Math.sin(this.look[0]), 0, -Math.cos(this.look[0])])), fy = narrow ? 0.50 : 0.42, A = [fy * asp, fy], O = [0, (narrow ? 0.60 : 0.54) * fy + this.look[1]];
    // the falcon: under the pointer, or left alone, one of its own that comes by now and then
    const mine = input.present && input.idle < 1.6, d = V.norm(V.m3(view, [px * A[0] + O[0], py * A[1] + O[1], 1])), dist = -B.uMid[2] / Math.max(-d[2], 0.2); this.fear = lerp(this.fear, mine ? 1 : 0, ease(4, dt));
    if (mine) { const to = V.mul(V.sub(V.add(cam, V.mul(d, dist)), this.hp), 5); this.hv = V.add(this.hv, V.mul(V.sub(to, this.hv), ease(6, dt))); this.dive = 0; this.rest = 6; }
    else if (this.dive > 0) { this.dive -= dt; if (this.dive <= 0) this.rest = 9 + 5 * Math.sin(T); }
    else if ((this.rest -= dt) < 0) { const a = Math.sin(T * 3.7) > 0 ? 1 : -1; this.hp = V.add(B.uMid, [a * 95, 34, 8]); this.hv = V.mul(V.norm([-a * 95, -30, -6]), 44); this.dive = 4.4; this.struck = false; }
    this.hp = V.add(this.hp, V.mul(this.hv, dt)); const here = mine || this.dive > 0, close = Math.hypot(...V.sub(this.hp, B.uMid)); if (this.dive > 0 && !this.struck && close < 48) { this.struck = true; this.tell(this.hp); sound.hit(0.5); }
    for (const p of input.taps) { const q = V.norm(V.m3(view, [(p.x * 2 - 1) * A[0] + O[0], (p.y * 2 - 1) * A[1] + O[1], 1])); if (q[1] > 0.01) { this.tell(V.add(cam, V.mul(q, -B.uMid[2] / Math.max(-q[2], 0.2)))); sound.hit(p.x); } else { const k = cam[1] / Math.max(-q[1], 0.01); this.drops[this.di = ((this.di || 0) + 1) % 6] = [q[0] * k, q[2] * k, 0, 1]; sound.hit(p.x * 0.5); } }
    for (const k of this.waves) if (k[3] >= 0) k[3] += dt; for (const k of this.drops) { k[2] += dt; k[3] = Math.max(0, k[3] - dt * 0.32); }
    if ((this.rain = (this.rain ?? 1) - dt) < 0) { this.rain = 1.2 + 2 * Math.abs(Math.sin(T * 7)); const z = 5 + 14 * Math.abs(Math.sin(T * 13)); this.drops[this.di = ((this.di || 0) + 1) % 6] = [z * 0.5 * Math.sin(T * 5), -z, 0, 0.5]; }
    sound.level = clamp(0.3 + 0.5 * this.fear + (this.dive > 0 ? 0.4 : 0), 0, 1);
    env.pass(this.sim, this.s.b, { ...B, uP: this.from ? this.from[0] : this.s.a.all[0], uV: this.from ? this.from[1] : this.s.a.all[1], uU: this.uu, uT: T, uDt: dt, uWave: this.waves.flat(), uHawk: this.hp, uRo: cam, uRd: d, uFear: [this.fear * 0.8, here ? 1 : 0] }); this.s.swap(); this.from = null; if (blind) return;
    const e = this.mu, sun = [Math.sin(SUN) * Math.sqrt(1 - e * e), e, -Math.cos(SUN) * Math.sqrt(1 - e * e)], S = { ...this.sky.frame({ view, A, O, sun, t, drift: [t * 0.004 + 3.1, t * 0.002 + 7.7] }), uView: view, uCam: cam, uA: A, uO: O, uR: [w, h] };
    const to = this.rb ? this.ms : this.hdr; env.pass(this.back, to, S); env.blend('over'); const K = { ...S, uP: this.s.a.all[0], uV: this.s.a.all[1], uWave: this.waves.flat(), uBig: SPAN, uOne: 0 }; this.bird.use(K); gl.drawArraysInstanced(gl.TRIANGLES, 0, 9, this.count);
    if (here) { this.bird.use({ ...K, uOne: 1, uBig: 1.25, uOneP: this.hp, uOneV: this.hv }); gl.drawArrays(gl.TRIANGLES, 0, 9); } env.blend(null);
    if (to !== this.hdr) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, to.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.hdr.fbo); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); } gl.bindTexture(gl.TEXTURE_2D, this.hdr.tex); gl.generateMipmap(gl.TEXTURE_2D);
    env.pass(this.final, null, { ...S, uS: this.hdr.tex, uB: this.bloom.run(this.hdr, 0, 1), uNear: this.near.tex, uMidR: this.mid.tex, uKey: this.key, uEye: cam[1], uDrop: this.drops.flat() });
  }
}
