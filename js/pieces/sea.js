import { HEAD, COMMON, V, clamp, ease, lerp } from '../gl.js';

// Tessendorf ocean: a wind-driven spectrum, evolved in frequency space and
// brought back with an inverse FFT each frame. Two patch sizes hide the tiling.
const SIZES = [310, 47], G = 9.81;
const cm = `vec2 cm(vec2 a,vec2 b){ return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x); }`;
const SKYGL = `
uniform vec3 uSun; uniform sampler2D uNoise; uniform float uT;
vec3 band(float e,vec3 n,vec3 d,vec3 g,vec3 h){ vec3 c=mix(n,d,smoothstep(-.2,-.035,e)); c=mix(c,g,smoothstep(-.035,.16,e)); return mix(c,h,smoothstep(.16,.52,e)); }
vec3 air(vec3 r){ float e=uSun.y,y=max(r.y,0.); float mu=max(dot(r,uSun),0.); float side=.5+.5*dot(normalize(r.xz+1e-5),normalize(uSun.xz+1e-5));
  vec3 zen=band(e,vec3(.004,.008,.026),vec3(.035,.058,.17),vec3(.10,.20,.44),vec3(.075,.24,.62));
  vec3 mid=band(e,vec3(.010,.020,.052),vec3(.20,.13,.27),vec3(.42,.42,.52),vec3(.25,.50,.84));
  vec3 hor=band(e,vec3(.018,.036,.075),mix(vec3(.20,.13,.25),vec3(.98,.30,.085),side*side),mix(vec3(.62,.46,.42),vec3(1.25,.70,.30),side*side),vec3(.60,.78,.93));
  vec3 c=mix(hor,mid,1.-exp(-y*7.5)); c=mix(c,zen,1.-exp(-y*2.3));
  float lo=smoothstep(.45,-.02,e)*smoothstep(-.22,-.02,e); c+=vec3(1.3,.42,.10)*(pow(mu,7.)*.32+pow(mu,48.)*.6)*lo; c+=vec3(1.,.9,.75)*pow(mu,260.)*.55*smoothstep(-.03,.1,e);
  return c; }
vec3 lightCol(){ float e=uSun.y; return mix(vec3(1.4,.42,.09),vec3(1.5,1.36,1.15),smoothstep(-.02,.42,e))*smoothstep(-.055,.05,e); }
const vec3 MOON=vec3(.0,.0,0.);
vec4 cloud(vec3 r){ if(r.y<.012) return vec4(0.); vec2 q=r.xz/(r.y+.09)*.085+uT*vec2(.0011,.0006); vec4 a=texture(uNoise,q),b=texture(uNoise,q*3.1+a.gb*.09-uT*.0006);
  float d=a.r*.62+b.g*.40+.10*texture(uNoise,q*9.).b; float k=smoothstep(.56,.86,d)*smoothstep(.012,.11,r.y);
  vec2 s=normalize(uSun.xz+1e-5)*.03; float d2=texture(uNoise,q+s).r*.62+texture(uNoise,(q+s)*3.1+a.gb*.09-uT*.0006).g*.40; float lit=clamp(.55+(d-d2)*3.2,0.,1.); return vec4(lit,k,d,0.); }
vec3 sky(vec3 r,float full){ vec3 c=air(r); float e=uSun.y,mu=dot(r,uSun); vec4 k=cloud(r);
  float night=smoothstep(-.03,-.2,e);
  if(full>.5){ vec2 g=r.xz/(abs(r.y)+.35)*95.; vec3 h=hash32(floor(g)); vec2 f=fract(g)-.2-.6*h.xy; c+=pow(h.z,70.)*exp(-dot(f,f)*42.)*night*1.8*(.75+.25*sin(uT*3.+h.x*50.)); }
  vec3 L=lightCol(); float glow=pow(max(mu,0.),5.);
  vec3 lit=L*(.62+1.3*glow)+c*.75, sh=c*.62+vec3(.02); lit+=vec3(.03,.045,.08)*night; vec3 kc=mix(sh,lit,k.x*k.x);
  if(full>.5) { float sd=clamp(1.-(1.-mu)/(1.-.99968),0.,1.); c+=L*(smoothstep(0.,.12,sd)*(9.+34.*sqrt(sd))+.55*pow(max(mu,0.),1400.)+.16*pow(max(mu,0.),160.))*(1.-k.y); }
  return mix(c,kc,k.y*.8); }
// after dark a moon takes over as the light
vec3 moonDir(){ return normalize(vec3(uSun.x,.30,uSun.z)); }
vec3 moonCol(){ return vec3(.10,.135,.20)*smoothstep(-.10,-.24,uSun.y); }
`;
export default class Sea {
  constructor(env) {
    this.env = env; const N = this.N = [128, 128, 256][env.tier];
    this.maxPixels = [0.6e6, 1.25e6, 3e6][env.tier]; this.grid = [[90, 110], [140, 190], [230, 300]][env.tier];
    this.h0 = env.texture(N * 2, N, 'data32', { filter: 'nearest', data: this.spectrum(N) });
    this.evo = env.program(HEAD + cm + `uniform sampler2D uH; uniform float uT,uN; uniform vec2 uL,uAmp; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
      void main(){ ivec2 f=ivec2(gl_FragCoord.xy); int N=int(uN); int c=f.x/N; vec2 n=vec2(f.x-c*N,f.y); n-=uN*step(uN*.5,n); vec2 k=6.2831853*n/(c==0?uL.x:uL.y); float l=max(length(k),1e-4);
        vec4 h=texelFetch(uH,f,0); float w=sqrt(${G}*l*(1.+l*l*.000075)); float s=sin(w*uT),q=cos(w*uT);
        vec2 H=(cm(h.xy,vec2(q,s))+cm(h.zw,vec2(q,-s)))*mix(uAmp.x,uAmp.y,float(c)); vec2 iH=vec2(-H.y,H.x);
        vec2 Dx=iH*k.x/l,Dz=iH*k.y/l,Dxz=-H*k.x*k.y/l,Sx=iH*k.x,Sz=iH*k.y,Dxx=-H*k.x*k.x/l,Dzz=-H*k.y*k.y/l;
        a=vec4(Dx+vec2(-Dz.y,Dz.x),H+vec2(-Dxz.y,Dxz.x)); b=vec4(Sx+vec2(-Sz.y,Sz.x),Dxx+vec2(-Dzz.y,Dzz.x)); }`);
    this.fft = env.program(HEAD + cm + `uniform sampler2D uA,uB; uniform float uN,uS,uV; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
      void main(){ ivec2 f=ivec2(gl_FragCoord.xy); int N=int(uN),c=f.x/N; float i=uV>.5?float(f.y):float(f.x-c*N); float e=floor(i/uS)*(uS*.5)+mod(i,uS*.5); int E=int(e+.5),O=E+N/2;
        ivec2 p=uV>.5?ivec2(f.x,E):ivec2(c*N+E,f.y),q=uV>.5?ivec2(f.x,O):ivec2(c*N+O,f.y); float t=6.2831853*i/uS; vec2 w=vec2(cos(t),sin(t));
        vec4 x=texelFetch(uA,q,0),y=texelFetch(uB,q,0); a=texelFetch(uA,p,0)+vec4(cm(w,x.xy),cm(w,x.zw)); b=texelFetch(uB,p,0)+vec4(cm(w,y.xy),cm(w,y.zw)); }`);
    this.pack = env.program(HEAD + `uniform sampler2D uA,uB,uOld; uniform float uC,uN,uChop,uDt; layout(location=0) out vec4 d; layout(location=1) out vec4 s;
      void main(){ ivec2 f=ivec2(gl_FragCoord.xy),q=f+ivec2(int(uC*uN),0); vec4 a=texelFetch(uA,q,0),b=texelFetch(uB,q,0); float J=(1.+uChop*b.z)*(1.+uChop*b.w)-uChop*uChop*a.w*a.w;
        float old=sane(texelFetch(uOld,f,0),9.).w; float n=clamp((.52-J)*1.9,0.,1.4); d=vec4(a.x*uChop,a.z,a.y*uChop,max(old*exp(-uDt*(.35+.5*old)),n)); s=vec4(b.x,b.y,b.z*uChop,b.w*uChop); }`);
    this.mesh = env.program(HEAD + COMMON + SKYGL + `
      in vec2 vP; in vec3 vW; uniform sampler2D uS0,uS1,uD0,uD1; uniform vec2 uL; uniform vec3 uCam; uniform float uWind; out vec4 o;
      void main(){ vec3 V=uCam-vW; float D=length(V); V/=D; vec4 a=texture(uS0,vP/uL.x),b=texture(uS1,vP/uL.y); float fade=exp(-D*.0011);
        vec4 s=a+b*fade; vec2 sl=s.xy/max(vec2(.35),1.+s.zw); float far=smoothstep(60.,1400.,D); sl*=mix(1.,.55,far);
        vec3 n=normalize(vec3(-sl.x,1.,-sl.y)); float nv=dot(n,V); if(nv<.03){ n=normalize(n+V*(.03-nv)*1.2); nv=max(dot(n,V),.03); }
        float F=.02+.98*pow(1.-nv,5.); F=mix(F,F*.62,far); vec3 r=reflect(-V,n); r.y=abs(r.y)+.015; r=normalize(r);
        vec3 refl=sky(r,0.); vec3 L=uSun,lc=lightCol(); vec3 M=moonDir(),mc=moonCol();
        float day=smoothstep(-.2,.45,uSun.y); vec3 amb=air(vec3(0.,1.,0.))*.75+air(normalize(vec3(V.x,.12,V.z)))*.25;
        vec3 deep=vec3(.005,.048,.075),shal=vec3(.035,.33,.30); vec3 water=deep*(amb*1.7+lc*max(L.y,0.)*.55+mc*.15);
        // light through the back of a crest
        float H=vW.y; float sss=pow(max(dot(L,-V)*.5+.5,0.),4.)*max(0.,H*.34+.35)*(.35+.65*(1.-nv)); water+=shal*(lc*.62*sss+amb*max(0.,H*.16+.05)+mc*.25*sss);
        float rough=mix(.055,.20,smoothstep(20.,900.,D))+.02*uWind; float a2=rough*rough;
        vec3 h=normalize(L+V); float nh=max(dot(n,h),0.); float q=nh*nh*(a2-1.)+1.; float spec=a2/(3.14159*q*q)*.25*(.02+.98*pow(1.-max(dot(h,V),0.),5.))/max(.12,nv); 
        h=normalize(M+V); nh=max(dot(n,h),0.); q=nh*nh*(a2-1.)+1.; float sm=a2/(3.14159*q*q)*.25*(.02+.98*pow(1.-max(dot(h,V),0.),5.))/max(.12,nv);
        vec3 c=mix(water,refl,F)+lc*min(spec,30.)*1.7+mc*min(sm,30.)*1.7;
        float fo=texture(uD0,vP/uL.x).w*.95+texture(uD1,vP/uL.y).w*.42*fade; float tx=texture(uNoise,vP*.085).r*.55+texture(uNoise,vP*.33).g*.32+texture(uNoise,vP*1.4).b*.2; float foam=smoothstep(.30,1.05,fo*(.45+tx))*mix(1.,.45,far); 
        vec3 fc=(amb*1.25+lc*(.16+.55*max(dot(n,L),0.))+mc*.3)*.92; c=mix(c,fc,foam*.88);
        vec3 hz=air(normalize(vec3(-V.x,.004,-V.z))); c=mix(c,hz,1.-exp(-D*D*2.4e-7)); 
        o=vec4(c,1.); }`, HEAD + `uniform sampler2D uD0,uD1; uniform vec2 uL,uG,uF; uniform vec3 uCam; uniform mat3 uView; uniform float uHor; out vec2 vP; out vec3 vW;
      void main(){ int gx=int(uG.x); float row=float(gl_InstanceID),i=float(gl_VertexID/2); float up=float(1-gl_VertexID%2); float v=1.-(row+1.-up)/uG.y; 
        // rows run horizon to foreground so nearer waves paint over farther ones
        float y=uHor-.0006-(1.-v)*(uHor+1.2+2.6*pow(1.-v,5.)); float x=(i/uG.x*2.-1.)*mix(max(1.35,.75+.62/uF.x),1.2,smoothstep(.0,.8,v)); vec3 d=uView*vec3(x*uF.x,y*uF.y,1.); float t=min(-uCam.y/min(d.y,-1e-5),9000.); vec2 p=uCam.xz+d.xz*t; vP=p;
        float D=length(p-uCam.xz); float cell=max(D*2.5*uF.x/uG.x,.05); float l0=max(0.,log2(cell/uL.x*float(textureSize(uD0,0).x))),l1=max(0.,log2(cell/uL.y*float(textureSize(uD1,0).x)));
        vec3 q=textureLod(uD0,p/uL.x,l0).xyz+textureLod(uD1,p/uL.y,l1).xyz*exp(-D*.006); q*=smoothstep(4200.,500.,D); vW=vec3(p.x+q.x,q.y,p.y+q.z);
        vec3 e=(vW-uCam)*uView; gl_Position=vec4(e.x/uF.x,e.y/uF.y,0.,e.z); if(e.z<.2)gl_Position=vec4(e.x/uF.x,-3.*.2,0.,.2); }`);
    this.dome = env.program(HEAD + COMMON + SKYGL + `uniform vec2 uR,uF; uniform mat3 uView; out vec4 o; void main(){ vec2 p=gl_FragCoord.xy/uR*2.-1.; vec3 r=normalize(uView*vec3(p*uF,1.)); vec3 c=r.y<-.002?vec3(.005,.048,.075)*(air(vec3(0.,1.,0.))*1.6+lightCol()*.3)+air(vec3(r.x,.1,r.z))*.05:sky(r,1.); 
      vec3 M=moonDir(); float m=dot(r,M); float d=acos(min(m,1.)); float k=smoothstep(-.10,-.24,uSun.y); c+=vec3(.85,.92,1.)*(smoothstep(.0215,.0203,d)*(.85+.5*texture(uNoise,(r.xy-M.xy)*9.).r)+.06*exp(-d*9.)+.10*exp(-d*38.))*k; o=vec4(c,1.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT; uniform vec2 uR; uniform float uE; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=texture(uT,u).rgb*uE; vec2 v=u-.5; c*=1.-.45*dot(v,v); o=vec4(dither(toSRGB(aces(c)),gl_FragCoord.xy),1.); }`);
    this.noise = env.noise(256, 4, 6, 14);
    this.f = env.pair(N * 2, N, ['rgba32', 'rgba32'], { filter: 'nearest' });
    this.maps = [0, 1].map(() => [0, 1].map(() => env.target(N, N, ['rgba16', 'rgba16'], { wrap: 'repeat', mip: true })));
    this.sun = 0.075; this.sunTo = 0.075; this.yaw = 0; this.vy = 0; this.wind = 0.5; this.windTo = 0.5;
  }
  spectrum(N) {
    const d = new Float32Array(N * 2 * N * 4), g = () => Math.sqrt(-2 * Math.log(Math.random() + 1e-12)) * Math.cos(6.2831853 * Math.random());
    const U = 13.5, wd = [0.78, 0.62], Lw = U * U / G, kc = 2 * Math.PI / SIZES[1] * 6; // hand-over between the patches
    for (let c = 0; c < 2; c++) {
      const L = SIZES[c], dk = 2 * Math.PI / L, re = new Float32Array(N * N), im = new Float32Array(N * N);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const kx = (x < N / 2 ? x : x - N) * dk, kz = (y < N / 2 ? y : y - N) * dk, k2 = kx * kx + kz * kz, k = Math.sqrt(k2);
        if (k < 1e-6 || (c === 0 ? k >= kc : k < kc)) continue;
        const cs = (kx * wd[0] + kz * wd[1]) / k;
        let P = 0.0062 * Math.exp(-1 / (k2 * Lw * Lw)) / (k2 * k2) * (cs * cs * 0.85 + 0.15) * Math.exp(-k2 * 0.0009) * (cs < 0 ? 0.12 : 1);
        P = Math.sqrt(P / 2) * dk; re[y * N + x] = g() * P; im[y * N + x] = g() * P;
      }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = (y * N * 2 + c * N + x) * 4, j = y * N + x, m = ((N - y) % N) * N + (N - x) % N;
        d[i] = re[j]; d[i + 1] = im[j]; d[i + 2] = re[m]; d[i + 3] = -im[m];
      }
    }
    return d;
  }
  resize(w, h) { this.env.free(this.hdr); this.hdr = this.env.target(w, h, 'rgba16'); }
  frame({ t, dt, w, h, input, sound }) {
    const { env, N } = this, gl = env.gl, asp = w / h, narrow = asp < 0.8;
    if (!this.aimed) { this.aimed = true; if (narrow) this.yaw = 0.2; }
    if (input.down) { this.sunTo = clamp(this.sunTo + input.dy * 1.1, -0.36, 0.95); this.vy = lerp(this.vy, -input.dx * Math.max(asp, 0.7) * 1.1 / Math.max(dt, 0.004), 0.5); }
    else { this.vy = lerp(this.vy, 0, ease(2.5, dt)); if (!input.touched || input.idle > 25) this.sunTo += (0.075 + 0.075 * Math.sin(t * 0.07) - this.sunTo) * ease(0.2, dt); }
    this.yaw += clamp(this.vy, -3, 3) * dt; this.sun = lerp(this.sun, this.sunTo, ease(3.5, dt));
    this.windTo = clamp(this.windTo + input.zoom * 0.6, 0, 1); this.wind = lerp(this.wind, this.windTo, ease(1.2, dt)); sound.level = this.wind;
    const amp = lerp(0.35, 1.75, this.wind ** 1.3), chop = lerp(0.8, 1.15, this.wind);
    env.pass(this.evo, this.f.a, { uH: this.h0, uT: t * 0.95 + 40, uN: N, uL: SIZES, uAmp: [amp, lerp(0.6, 1.25, this.wind)] });
    for (const v of [0, 1]) for (let s = 2; s <= N; s *= 2) { env.pass(this.fft, this.f.b, { uA: this.f.a.all[0], uB: this.f.a.all[1], uN: N, uS: s, uV: v }); this.f.swap(); }
    for (const c of [0, 1]) {
      const m = this.maps[c]; env.pass(this.pack, m[1], { uA: this.f.a.all[0], uB: this.f.a.all[1], uOld: m[0].tex, uC: c, uN: N, uChop: chop, uDt: dt }); m.reverse();
      for (const x of m[0].all) { gl.bindTexture(gl.TEXTURE_2D, x); gl.generateMipmap(gl.TEXTURE_2D); }
    }
    const e = clamp(this.sun, -0.36, 0.95), sa = 0.28, ch = Math.sqrt(1 - e * e), sun = [Math.sin(sa) * ch, e, -Math.cos(sa) * ch];
    const bob = 0.22 * Math.sin(t * 0.55) * (0.5 + this.wind), cam = [0, 5.4 + this.wind * 1.6 + bob, 0], pitch = narrow ? 0.0 : -0.045;
    const f = V.norm([Math.sin(this.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(this.yaw) * Math.cos(pitch)]), view = V.look(cam, V.add(cam, f));
    const fy = narrow ? 0.62 : 0.46, F = [fy * asp, fy], S = { uSun: sun, uNoise: this.noise, uT: t, uView: view, uF: F, uCam: cam };
    env.pass(this.dome, this.hdr, { ...S, uR: [w, h] });
    const A = this.maps[0][0].all, B = this.maps[1][0].all, [gx, gy] = this.grid;
    this.mesh.use({ ...S, uD0: A[0], uD1: B[0], uS0: A[1], uS1: B[1], uL: SIZES, uG: [gx, gy], uHor: Math.tan(-pitch) / fy, uWind: this.wind });
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (gx + 1) * 2, gy);
    const exp = lerp(2.6, 1.0, clamp((e + 0.25) / 0.3, 0, 1)) * lerp(1.05, 0.88, clamp(e / 0.5, 0, 1));
    env.pass(this.final, null, { uT: this.hdr.tex, uR: [w, h], uE: exp });
  }
}
