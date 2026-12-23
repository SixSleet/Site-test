import { HEAD, COMMON, STARS, Bloom, V, clamp, ease, lerp } from '../gl.js';
import { Sky, AIR, PANO } from '../sky.js';
import { Ship, MIRROR } from '../ship.js';

// Tessendorf ocean: a wind-driven spectrum, evolved in frequency space and brought
// back with an inverse FFT each frame. Three patches, from long swell to ripples a
// hand wide, hide each other's tiling.
const SIZES = [420, 61, 8.7], G = 9.81;
const cm = `vec2 cm(vec2 a,vec2 b){ return vec2(a.x*b.x-a.y*b.y,a.x*b.y+a.y*b.x); }`;
// Broken cloud overhead, towers far out, and a gap where the sun goes down
const SHAPE = `
float shape(vec3 p,float lod,int fine){ float h=(p.y-uLay.x)/(uLay.y-uLay.x); if(h<=0.||h>=1.)return 0.; float R=length(p.xz); vec3 g=p+vec3(uDr.x,0.,uDr.y); vec4 w=textureLod(uMap,g.xz*.0165,0.);
  float big=smoothstep(8.,24.,R)*smoothstep(.34,.62,w.g),tall=mix(.10+.12*w.b,1.,big),k=h/tall; if(k>=1.)return 0.; float cov=w.r*(.80+.50*big)-.80*smoothstep(.93,.998,dot(p.xz/R,normalize(uSun.xz)))*smoothstep(2.,8.,R);
  vec4 n=textureLod(uVol,g*vec3(.19,.21,.19),max(lod-2.4,0.)); float body=n.r-.60+.47*cov-.40*k*k*k-.22*smoothstep(.09,.0,k); if(body<=-.02)return 0.;
  vec4 m=textureLod(uVol,g*.77+.3,max(lod-.4,0.)); body-=(1.-m.g)*.42*(1.-clamp(body*1.5,0.,1.));
  if(fine>0){ vec3 q=g+(n.agb-.5)*.14; float e=textureLod(uVol,q*2.35,max(lod+1.2,0.)).b; body-=(1.-e)*.30*(1.-clamp(body*1.8,0.,1.)); if(fine>1){ e=textureLod(uVol,q*7.1,max(lod+2.8,0.)).g; body-=(1.-e)*.17*(1.-clamp(body*2.4,0.,1.)); } }
  return clamp(body*5.,0.,1.); }`;
const LIGHT = AIR + PANO + `uniform vec3 uSunC,uMoon,uMoonC; uniform sampler2D uNoise; uniform float uT,uEx;`;

export default class Sea {
  constructor(env) {
    const T = env.tier; this.env = env; const N = this.N = [128, 128, 256][T], C = SIZES.length, aniso = [2, 4, 6][T];
    this.maxPixels = [0.45e6, 1.0e6, 2.6e6][T]; this.grid = [[90, 120], [150, 220], [250, 360]][T];
    this.sky = new Sky(env, { shape: SHAPE, lay: [1.1, 7.4, 62], haze: 1.7, all: [256, 512, 1024][T], cirrus: 0.8 });
    this.h0 = env.texture(N * C, N, 'data32', { filter: 'nearest', data: this.spectrum(N) });
    this.evo = env.program(HEAD + cm + `uniform sampler2D uH; uniform float uT,uN; uniform vec3 uL,uAmp; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
      void main(){ ivec2 f=ivec2(gl_FragCoord.xy); int N=int(uN); int c=f.x/N; vec2 n=vec2(f.x-c*N,f.y); n-=uN*step(uN*.5,n); vec2 k=6.2831853*n/uL[c]; float l=max(length(k),1e-4);
        vec4 h=texelFetch(uH,f,0); float w=sqrt(${G}*l*(1.+l*l*.000075)); float s=sin(w*uT),q=cos(w*uT);
        vec2 H=(cm(h.xy,vec2(q,s))+cm(h.zw,vec2(q,-s)))*uAmp[c]; vec2 iH=vec2(-H.y,H.x);
        vec2 Dx=iH*k.x/l,Dz=iH*k.y/l,Dxz=-H*k.x*k.y/l,Sx=iH*k.x,Sz=iH*k.y,Dxx=-H*k.x*k.x/l,Dzz=-H*k.y*k.y/l;
        a=vec4(Dx+vec2(-Dz.y,Dz.x),H+vec2(-Dxz.y,Dxz.x)); b=vec4(Sx+vec2(-Sz.y,Sz.x),Dxx+vec2(-Dzz.y,Dzz.x)); }`);
    this.fft = env.program(HEAD + cm + `uniform sampler2D uA,uB; uniform float uN,uS,uV; layout(location=0) out vec4 a; layout(location=1) out vec4 b;
      void main(){ ivec2 f=ivec2(gl_FragCoord.xy); int N=int(uN),c=f.x/N; float i=uV>.5?float(f.y):float(f.x-c*N); float e=floor(i/uS)*(uS*.5)+mod(i,uS*.5); int E=int(e+.5),O=E+N/2;
        ivec2 p=uV>.5?ivec2(f.x,E):ivec2(c*N+E,f.y),q=uV>.5?ivec2(f.x,O):ivec2(c*N+O,f.y); float t=6.2831853*i/uS; vec2 w=vec2(cos(t),sin(t));
        vec4 x=texelFetch(uA,q,0),y=texelFetch(uB,q,0); a=texelFetch(uA,p,0)+vec4(cm(w,x.xy),cm(w,x.zw)); b=texelFetch(uB,p,0)+vec4(cm(w,y.xy),cm(w,y.zw)); }`);
    this.pack = env.program(HEAD + `uniform sampler2D uA,uB,uOld; uniform float uC,uN,uChop,uDt; layout(location=0) out vec4 d; layout(location=1) out vec4 s;
      void main(){ ivec2 f=ivec2(gl_FragCoord.xy),q=f+ivec2(int(uC*uN),0); vec4 a=texelFetch(uA,q,0),b=texelFetch(uB,q,0); float lim=uC<.5?.66:.76,J=(1.+uChop*b.z)*(1.+uChop*b.w)-uChop*uChop*a.w*a.w;
        float old=sane(texelFetch(uOld,f,0),9.).w,n=clamp((lim-J)*2.3,0.,1.5); d=vec4(a.x*uChop,a.z,a.y*uChop,max(old*exp(-uDt*(.16+.42*old)),n)); s=vec4(b.x,b.y,b.z*uChop,b.w*uChop); }`);
    // Foam is a web of bubbles: the pattern is the space between cells, at three sizes
    this.weave = env.program(HEAD + `uniform sampler2D uNoise; uniform float uN; out vec4 o; vec2 h2(vec2 p){ uvec2 q=uvec2(ivec2(p))*uvec2(1597334673u,3812015801u); uint n=(q.x^q.y)*1597334673u; return vec2(uvec2(n,n*3812015801u))/4294967295.; }
      float web(vec2 p,float f,float w){ p*=f; vec2 i=floor(p),r=p-i; float a=9.,b=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 c=vec2(x,y),q=c+h2(mod(i+c,f)+f)-r; float d=dot(q,q); if(d<a){ b=a; a=d; } else if(d<b)b=d; } return 1.-smoothstep(0.,w,sqrt(b)-sqrt(a)); }
      void main(){ vec2 u=gl_FragCoord.xy/uN,p=u+(texture(uNoise,u).rg-.5)*.16+(texture(uNoise,u*4.).ba-.5)*.035; float a=web(p,7.,.34),b=web(p,17.,.42),c=web(p,43.,.6),n=texture(uNoise,u*2.+.4).r; o=vec4(clamp(max(a*.95,b*.72)*(.55+.6*n)+c*.20,0.,1.),b,n,1.); }`);
    const SURF = LIGHT + MIRROR + `uniform vec3 uL,uVar,uCam; uniform float uN,uWind,uLamp;`;
    this.mesh = env.program(HEAD + COMMON + SURF + `
      in vec2 vP; in vec3 vW; uniform sampler2D uS0,uS1,uS2,uD0,uD1,uPan,uLace; out vec4 o;
      vec3 mirror(vec3 r,float a){ vec4 c=textureLod(uPan,pano(r),log2(max(a*float(textureSize(uPan,0).x)*.22,1.))); return air(r)*c.a+c.rgb/uEx; }
      vec4 fine(sampler2D t,vec2 u,float n){ u=u*n-.5; vec2 f=fract(u); u-=f; vec2 q=f*f,c=q*f,w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*q+3.*c)/6.,w3=c/6.,g1=(1.+3.*f+3.*q-3.*c)/6.+w3,g0=1.-g1,a=(u-.5+w1/g0)/n,b=(u+1.5+w3/g1)/n; return (textureLod(t,a,0.)*g0.x+textureLod(t,vec2(b.x,a.y),0.)*g1.x)*g0.y+(textureLod(t,vec2(a.x,b.y),0.)*g0.x+textureLod(t,b,0.)*g1.x)*g1.y; }
      float glint(vec3 n,vec3 V,vec3 L,float nv,float a2){ vec3 h=normalize(L+V); float nl=max(dot(n,L),0.),nh=max(dot(n,h),0.),q=nh*nh*(a2-1.)+1.,D=a2/(3.14159*q*q),G=.5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2)+1e-4); return D*G*nl*(.02+.98*pow(1.-max(dot(h,V),0.),5.)); }
      void main(){ vec3 V=uCam-vW; float D=length(V); V/=D;
        // the part of each patch finer than a pixel can not be drawn, so it becomes roughness
        vec2 dx=dFdx(vP),dy=dFdy(vP); float A=dot(dx,dx),B=dot(dy,dy),C=dot(dx,dy),e=sqrt((A-B)*(A-B)*.25+C*C),mj=sqrt((A+B)*.5+e),mn=sqrt(max((A+B)*.5-e,1e-12)),px=max(mn,mj/${aniso}.);
        vec3 lost=1.-exp2(-.9*max(log2(px*uN/uL),0.)); float a2=.0011+dot(uVar,lost); vec4 a=texture(uS0,vP/uL.x),b=texture(uS1,vP/uL.y),c=texture(uS2,vP/uL.z); vec2 up=smoothstep(.9,.45,px*uN/uL.yz); if(up.x>0.)b=mix(b,fine(uS1,vP/uL.y,uN),up.x); if(up.y>0.)c=mix(c,fine(uS2,vP/uL.z,uN),up.y); vec4 s=a+b+c; vec2 sl=s.xy/max(vec2(.4),1.+s.zw); vec3 n=normalize(vec3(-sl.x,1.,-sl.y));
        float nv=dot(n,V); if(nv<.04){ n=normalize(n+V*(.04-nv)*1.2); nv=max(dot(n,V),.04); }
        float al=sqrt(a2),F=.02+.98*pow(1.-nv,5.*exp(-2.69*al))/(1.+22.7*al*sqrt(al)); vec3 r=reflect(-V,n); float dip=r.y; r.y=abs(r.y)+.012+al*.55; r=normalize(r);
        vec3 zen=air(vec3(0.,1.,0.)),sky=mirror(r,al+.02); vec3 E=uSunC*max(uSun.y,0.)*.55+zen*2.4+uMoonC*.4,water=vec3(.0028,.0175,.0330)*E*mix(4.5,1.,smoothstep(0.,.35,uSun.y));
        // sunlight that comes through the back of a crest, and light scattered out of the slope facing us
        float H=vW.y,thin=.85*(1.-exp(-max(H*.55+.45,0.)))*pow(max(dot(uSun,-V),0.),3.)*pow(clamp(.5-.5*dot(uSun,n),0.,1.),2.); vec3 sc=mix(uSunC,vec3(dot(uSunC,vec3(.3,.6,.1))),.6); water+=vec3(.010,.098,.128)*sc*(thin*.70+nv*nv*.020*max(uSun.y+.15,0.))+vec3(.006,.060,.055)*zen*max(H*.3+.35,0.)*nv;
        water+=vec3(.008,.10,.09)*uMoonC*max(H*.4+.4,0.)*pow(max(dot(uMoon,-V),0.),3.);
        vec4 sp=ship(vW,r,al+.02); sky=mix(sky,sky*.10+zen*.02,sp.a)+sp.r*(uSunC*.030+zen*.35)+sp.g*vec3(1.,.46,.13)*uLamp*2.; vec3 col=mix(water,sky*mix(.42,1.,smoothstep(-.12,.10,dip)),F)+uSunC*min(glint(n,V,uSun,nv,a2),14.)+uMoonC*min(glint(n,V,uMoon,nv,a2),40.);
        vec2 q=vP+a.xy*1.5; float big=texture(uLace,q*.0135+.5).b*.6+texture(uLace,q*.031).r*.9,fo=(texture(uD0,vP/uL.x).w*.85+texture(uD1,vP/uL.y).w*.60)*(.25+1.25*big); vec2 k=vec2(dot(vP-uAt.xz,uRot[0].xz),dot(vP-uAt.xz,uRot[2].xz)); float wk=smoothstep(26.,16.,k.x)*exp(min(k.x+18.,0.)*.016); fo+=wk*1.5*smoothstep(1.,.25,abs(k.y)/(5.4+max(-k.x-16.,0.)*.07)); vec4 l1=texture(uLace,q*.085),l2=texture(uLace,q*.31+.3),l3=texture(uLace,q*1.13+.6); float l=l1.r*.46+l2.r*.34+l3.r*.20,th=clamp((l*1.3+fo*.66-1.03)/1.05,0.,1.),foam=smoothstep(0.,.16,th)*mix(1.,.45,smoothstep(150.,1800.,D));
        vec3 fn=normalize(n+vec3(l2.g-.42,0.,l3.g-.42)*.9); vec3 fc=.80*mix(.50,1.18,th)*(.66+.58*l3.r)*(uSunC*(.29*max(dot(fn,uSun),0.)+(.05+.13*(1.-th))*pow(max(dot(uSun,-V),0.),3.))+zen*.9+air(normalize(vec3(-V.x,.10,-V.z)))*.32+uMoonC*.3); col=mix(col,fc,clamp(foam*(.55+.45*th),0.,.95));
        vec3 hz=air(normalize(vec3(-V.x,.014,-V.z))); col=mix(col,hz,1.-exp(-D*(.000085+.000000030*D))); o=vec4(min(col,vec3(400.)),1.); }`, HEAD + `uniform sampler2D uD0,uD1; uniform vec3 uL,uCam; uniform vec2 uG,uF; uniform mat3 uView; uniform float uHor,uEye,uRow; out vec2 vP; out vec3 vW;
      void main(){ float row=float(gl_InstanceID)+uRow,i=float(gl_VertexID/2),up=float(1-gl_VertexID%2),v=1.-(row+1.-up)/uG.y,s=max((v-.14)/.86,0.);
        // rows run from the horizon to a little behind the eye, so nearer waves paint over farther ones
        vec3 d=uView*vec3(0.,(uHor-.0006-(1.-s)*(uHor+1.15))*uF.y,1.); float z=min(uEye*length(d.xz)/max(-d.y,1e-6),9000.); if(v<.14)z=mix(-5.,z,v/.14); vec2 fw=normalize(uView[2].xz),p=uCam.xz+fw*z+vec2(-fw.y,fw.x)*(i/uG.x*2.-1.)*(uF.x*max(z,0.)*1.14+9.); vP=p;
        float D=length(p-uCam.xz),cell=max(D*2.5*uF.x,18.)/uG.x,l0=max(0.,log2(cell/uL.x*float(textureSize(uD0,0).x))),l1=max(0.,log2(cell/uL.y*float(textureSize(uD1,0).x)));
        vec3 q=textureLod(uD0,p/uL.x,l0).xyz+textureLod(uD1,p/uL.y,l1).xyz*exp(-D*.006); q*=smoothstep(5200.,900.,D); vW=vec3(p.x+q.x,q.y,p.y+q.z);
        vec3 e=(vW-uCam)*uView; gl_Position=vec4(e.x/uF.x,e.y/uF.y,0.,e.z); if(e.z<.2)gl_Position=vec4(e.x/uF.x,-3.*.2,0.,.2); }`);
    this.dome = env.program(HEAD + COMMON + LIGHT + STARS + `uniform sampler2D uCl; uniform vec2 uR,uF; uniform mat3 uView; out vec4 o;
      void main(){ vec2 u=gl_FragCoord.xy/uR,e=.7/uR; vec3 r=normalize(uView*vec3((u*2.-1.)*uF,1.)); vec4 c=texture(uCl,u)*.3+(texture(uCl,u+e)+texture(uCl,u-e)+texture(uCl,u+vec2(e.x,-e.y))+texture(uCl,u+vec2(-e.x,e.y)))*.175; vec3 s=air(r); float night=smoothstep(-.06,-.22,uSun.y);
        if(night>0.&&r.y>0.)s+=stars(r,2.*uF.y/uR.y)*.055*night*smoothstep(0.,.12,r.y);
        float an=acos(clamp(dot(r,uSun),-1.,1.)),k=an/.0165; if(k<1.1)s+=uSunC*(1.-smoothstep(.96,1.04,k))*(3.+9.*sqrt(max(1.-k*k,0.)))*smoothstep(-.001,.0015,r.y); an=acos(clamp(dot(r,uMoon),-1.,1.)); k=an/.019; if(k<1.1){ vec2 q=vec2(dot(r,normalize(cross(uMoon,vec3(0.,1.,0.)))),r.y-uMoon.y)/.019; s=mix(s,uMoonC*(1.25*(.45+.75*texture(uNoise,q*.21+.3).r-.40*smoothstep(.45,.75,texture(uNoise,q*.13+.6).g))),(1.-smoothstep(.95,1.05,k))*night); } s+=uMoonC*(.10*exp(-an*9.)+.35*exp(-an*60.));
        o=vec4(r.y<0.?air(normalize(vec3(r.x,.014,r.z))):s*c.a+c.rgb,1.); }`);
    // light streaming past the edges of the clouds
    this.rays = env.program(HEAD + COMMON + `uniform sampler2D uCl; uniform vec2 uR,uS; uniform float uHor,uJit; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR,s=(uS-u)/28.; float j=fract(hash12(gl_FragCoord.xy)+uJit*.618),a=0.,k=1.; u+=s*j; for(int i=0;i<28;i++){ float v=u.x<0.||u.x>1.||u.y>1.?.4:u.y<uHor?0.:texture(uCl,u).a; a+=v*v*k; k*=.955; u+=s; } o=vec4(a/15.); }`);
    this.soft = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uR; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR,d=1.2/uR; o=(texture(uT,u)*2.+texture(uT,u+d)+texture(uT,u-d)+texture(uT,u+vec2(d.x,-d.y))+texture(uT,u+vec2(-d.x,d.y)))/6.; }`);
    this.bloom = new Bloom(env, 7);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB,uRay; uniform vec2 uR; uniform vec3 uSunC,uAt; uniform float uKey,uEx; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=texture(uT,u).rgb,b=texture(uB,u).rgb; c=mix(c,b*.16,.10)+b*.030; vec2 q=(u-uAt.xy)*vec2(uR.x/uR.y,1.); float fall=exp(-dot(q,q)*2.2); c+=uSunC*texture(uRay,u).r*fall*uAt.z*.0042;
      c*=uKey*uEx; vec2 v=u-.5; c*=1.-.50*dot(v,v); o=vec4(dither(toSRGB(aces(c)),gl_FragCoord.xy),1.); }`);
    this.noise = env.noise(256, 4, 6, 14); this.ship = new Ship(env); this.lace = env.target(512, 512, 'rgba8', { wrap: 'repeat', mip: true });
    this.f = env.pair(N * C, N, ['rgba32', 'rgba32'], { filter: 'nearest' });
    this.maps = SIZES.map(() => [0, 1].map(() => env.target(N, N, ['rgba16', 'rgba16'], { wrap: 'repeat', mip: true })));
    const gl = env.gl, ax = gl.getExtension('EXT_texture_filter_anisotropic'); if (ax) for (const x of [this.lace.tex, ...this.maps.flat().map((m) => m.all[1])]) { gl.bindTexture(gl.TEXTURE_2D, x); gl.texParameterf(gl.TEXTURE_2D, ax.TEXTURE_MAX_ANISOTROPY_EXT, aniso); }
    this.sun = 0.055; this.sunTo = 0.055; this.yaw = 0; this.vy = 0; this.wind = 0.5; this.windTo = 0.5; this.lift = 0; this.k = 0; this.key = 0.24; this.at = [15, 20]; this.sail = 0; this.clock = 82.7; env.own(() => this.drop()); this.tilt = [0, 0, 0];
  }
  *start() { const { env } = this, gl = env.gl; env.pass(this.weave, this.lace, { uNoise: this.noise, uN: 512 }); gl.bindTexture(gl.TEXTURE_2D, this.lace.tex); gl.generateMipmap(gl.TEXTURE_2D); this.ship.start(); yield* this.sky.start(this.noise);
    for (let i = 0; i < 40; i++) { this.waves(this.clock - (40 - i) * 0.12, 0.12, [0.95, 0.86, 0.73], 0.83); if (i % 8 === 7) yield; } }
  spectrum(N) {
    const C = SIZES.length, d = new Float32Array(N * C * N * 4), rnd = (a, b, c) => { let h = Math.imul(a + 4096, 374761393) ^ Math.imul(b + 4096, 668265263) ^ Math.imul(c + 1, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }, g = (a, b, c) => Math.sqrt(-2 * Math.log(rnd(a, b, c) + 1e-12)) * Math.cos(6.2831853 * rnd(a, b, c + 50)); // the same sea every time, at every size
    const U = 14.5, wd = [0.55, 0.835], Lw = U * U / G, cut = [0, 2 * Math.PI / SIZES[1] * 6, 2 * Math.PI / SIZES[2] * 6, 1e9], all = []; this.vars = []; // each patch hands over to the next
    for (let c = 0; c < C; c++) {
      const L = SIZES[c], dk = 2 * Math.PI / L, re = new Float32Array(N * N), im = new Float32Array(N * N); let v = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const kx = (x < N / 2 ? x : x - N) * dk, kz = (y < N / 2 ? y : y - N) * dk, k2 = kx * kx + kz * kz, k = Math.sqrt(k2);
        if (k < 1e-6 || k < cut[c] || k >= cut[c + 1]) continue;
        const cs = (kx * wd[0] + kz * wd[1]) / k;
        let P = 0.0062 * Math.exp(-1 / (k2 * Lw * Lw)) / (k2 * k2) * (cs * cs * 0.85 + 0.15) * Math.exp(-k2 * 0.00022) * (cs < 0 ? 0.12 : 1) * Math.exp(-((k / (dk * N * 0.30)) ** 4)); // nothing shorter than the grid can carry smoothly
        P = Math.sqrt(P / 2) * dk; { const a = x < N / 2 ? x : x - N, b = y < N / 2 ? y : y - N; re[y * N + x] = g(a, b, c * 2) * P; im[y * N + x] = g(a, b, c * 2 + 1) * P; } v += 4 * P * P * k2;
      }
      this.vars.push(v);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = (y * N * C + c * N + x) * 4, j = y * N + x, m = ((N - y) % N) * N + (N - x) % N;
        d[i] = re[j]; d[i + 1] = im[j]; d[i + 2] = re[m]; d[i + 3] = -im[m];
        if (!c) { const kx = (x < N / 2 ? x : x - N) * dk, kz = (y < N / 2 ? y : y - N) * dk, k = Math.hypot(kx, kz); all.push([d[i], d[i + 1], d[i + 2], d[i + 3], Math.sqrt(G * k), kx, kz]); }
      }
    }
    // the longest waves, kept aside so the camera can ride them
    this.swell = all.sort((a, b) => Math.hypot(b[0], b[1], b[2], b[3]) - Math.hypot(a[0], a[1], a[2], a[3])).slice(0, 160);
    return d;
  }
  resize(w, h) {
    const { env } = this, gl = env.gl; env.free(this.hdr, this.ray); this.hdr = env.target(w, h); this.ray = env.pair(Math.ceil(w / 6), Math.ceil(h / 6)); this.bloom.resize(w, h); this.sky.resize(w, h);
    // four samples along the outline of every wave
    this.drop(); const depth = (n) => { this.zb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.zb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.zb); };
    if (env.tier) { const n = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES); if (n?.length) { this.rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, this.rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, n[0]), gl.RGBA16F, w, h); const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.rb); depth(Math.min(4, n[0])); env.fbos.add(fbo); this.ms = { fbo, w, h }; } }
    if (!this.rb) { gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr.fbo); depth(0); }
  }
  drop() { const { env } = this, gl = env.gl; if (this.rb) { gl.deleteRenderbuffer(this.rb); gl.deleteFramebuffer(this.ms.fbo); env.fbos.delete(this.ms.fbo); } if (this.zb) gl.deleteRenderbuffer(this.zb); this.rb = this.zb = null; }
  // height of the long waves at a place
  height(x, z, T) { let y = 0; for (const m of this.swell) { const c = Math.cos(m[4] * T), s = Math.sin(m[4] * T), p = m[5] * x + m[6] * z; y += ((m[0] + m[2]) * c + (m[3] - m[1]) * s) * Math.cos(p) - ((m[0] - m[2]) * s + (m[1] + m[3]) * c) * Math.sin(p); } return y; }
  // the surface at time T, and the foam that dt has added to it
  waves(T, dt, amps, chop) {
    const { env, N } = this, gl = env.gl;
    env.pass(this.evo, this.f.a, { uH: this.h0, uT: T, uN: N, uL: SIZES, uAmp: amps });
    for (const v of [0, 1]) for (let s = 2; s <= N; s *= 2) { env.pass(this.fft, this.f.b, { uA: this.f.a.all[0], uB: this.f.a.all[1], uN: N, uS: s, uV: v }); this.f.swap(); }
    SIZES.forEach((_, c) => {
      const m = this.maps[c]; env.pass(this.pack, m[1], { uA: this.f.a.all[0], uB: this.f.a.all[1], uOld: m[0].tex, uC: c, uN: N, uChop: chop, uDt: dt }); m.reverse();
      for (const x of m[0].all) { gl.bindTexture(gl.TEXTURE_2D, x); gl.generateMipmap(gl.TEXTURE_2D); }
    });
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env, N } = this, gl = env.gl, asp = w / h, narrow = asp < 0.8;
    if (!this.aimed) { this.aimed = true; if (narrow) this.yaw = 0.2; }
    if (input.down) { this.sunTo = clamp(this.sunTo + input.dy * 1.1, -0.36, 0.95); this.vy = lerp(this.vy, -input.dx * Math.max(asp, 0.7) * 1.1 / Math.max(dt, 0.004), 0.5); }
    else { this.vy = lerp(this.vy, 0, ease(2.5, dt)); if (!input.touched || input.idle > 25) this.sunTo += (0.055 + 0.035 * Math.sin(t * 0.07) - this.sunTo) * ease(0.2, dt); }
    this.yaw += clamp(this.vy, -3, 3) * dt; this.sun = lerp(this.sun, this.sunTo, ease(3.5, dt));
    this.windTo = clamp(this.windTo + input.zoom * 0.6, 0, 1); this.wind = lerp(this.wind, this.windTo, ease(1.2, dt)); sound.level = this.wind;
    const amp = lerp(0.35, 1.75, this.wind ** 1.3), chop = lerp(0.75, 0.95, this.wind), T = this.clock += dt * 0.95, amps = [amp, lerp(0.6, 1.25, this.wind), lerp(0.55, 1.0, this.wind)]; this.waves(T, dt, amps, chop);
    // the eye floats: it is lifted by the same waves that are drawn
    const cs = 0.42, go = [Math.cos(cs), Math.sin(cs)], side = [-go[1], go[0]]; this.sail += dt * (1.6 + 3.4 * this.wind); const X = go[0] * this.sail, Z = go[1] * this.sail, y = this.height(X, Z, T) * amp;
    this.lift = this.k++ ? lerp(this.lift, y, ease(4, dt)) : y;
    const e = clamp(this.sun, -0.36, 0.95), sa = 0.28, ch = Math.sqrt(1 - e * e), sun = [Math.sin(sa) * ch, e, -Math.cos(sa) * ch], smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
    const cam = [X, 4.2 + this.wind * 1.3 + this.lift * 0.8, Z], pitch = narrow ? 0.05 : 0.02;
    const f = V.norm([Math.sin(this.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(this.yaw) * Math.cos(pitch)]), view = V.look(cam, V.add(cam, f));
    const fy = narrow ? 0.62 : 0.46, F = [fy * asp, fy], hor = Math.tan(-pitch) / fy, mk = smooth(-0.09, -0.22, e) * 0.05;
    const moon = V.norm([sun[0], 0.24, sun[2]]), moonC = [0.62 * mk, 0.8 * mk, 1.1 * mk];
    // the ship keeps us company, now a little ahead, now behind
    const ahead = 52 * Math.sin(t * 0.021 - 0.5), away = narrow ? 225 : 178, az = narrow ? 0.2 : 0.17, P = [X + Math.sin(az) * away + go[0] * ahead, 0, Z - Math.cos(az) * away + go[1] * ahead], at4 = (f, s) => this.height(P[0] + go[0] * f + side[0] * s, P[2] + go[1] * f + side[1] * s, T) * amp, a = at4(15, 0), b = at4(-15, 0), c = at4(0, 5), d = at4(0, -5);
    this.tilt = this.k > 1 ? this.tilt.map((v, i) => lerp(v, [(a + b + c + d) / 4, (a - b) / 30 * 0.8, (c - d) / 10 * 0.35 - 0.03 - 0.07 * this.wind][i], ease(1.6, dt))) : [(a + b) / 2, 0, -0.05]; P[1] = this.tilt[0] * 0.9 - 0.2;
    let fw3 = V.norm([go[0], this.tilt[1], go[1]]), st = V.norm([side[0], this.tilt[2], side[1]]); const up3 = V.norm(V.cross(st, fw3)); st = V.cross(fw3, up3); const rot = [...fw3, ...up3, ...st];
    const S = { ...this.sky.frame({ view, A: F, O: [0, 0], sun, t, moon, moonC: V.mul(moonC, 0.08), drift: [t * 0.006 + this.at[0], t * 0.003 + this.at[1]] }), uMoon: moon, uMoonC: moonC, uView: view, uF: F, uCam: cam, uAt: P, uRot: rot, uSil: this.ship.sil.tex }; S.uLamp = smooth(0.02, -0.10, e) / (S.uEx * this.key);
    const to = this.ms && this.rb ? this.ms : this.hdr; env.pass(this.dome, to, { ...S, uR: [w, h] });
    const [A, B, C] = this.maps.map((m) => m[0].all), [gx, gy] = this.grid;
    const M = { ...S, uD0: A[0], uD1: B[0], uS0: A[1], uS1: B[1], uS2: C[1], uLace: this.lace.tex, uL: SIZES, uVar: this.vars.map((v, i) => v * amps[i] ** 2), uN: N, uG: [gx, gy], uHor: hor, uEye: 4.2 + this.wind * 1.3, uWind: this.wind };
    // rows of water beyond the ship, the ship, then the rows on this side of it
    const fh = V.norm([view[6], 0, view[8]]), zs = V.dot(V.sub(P, cam), fh) - 5; let cut = 0; if (zs > 20) while (cut < gy) { const s = Math.max((1 - cut / gy - 0.14) / 0.86, 0), d = V.m3(view, [0, (hor - 0.0006 - (1 - s) * (hor + 1.15)) * fy, 1]); if (M.uEye * Math.hypot(d[0], d[2]) / Math.max(-d[1], 1e-6) < zs) break; cut++; }
    const rows = (a, b) => { this.mesh.use({ ...M, uRow: a }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (gx + 1) * 2, b - a); };
    if (cut) { rows(0, cut); this.ship.draw({ ...S, uNoise: this.noise }, w, h); } if (cut < gy) rows(cut, gy);
    if (to !== this.hdr) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, to.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.hdr.fbo); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
    const z = V.dot(sun, view.slice(6, 9)), at = z > 0.05 ? [V.dot(sun, view.slice(0, 3)) / z / F[0] * 0.5 + 0.5, V.dot(sun, view.slice(3, 6)) / z / F[1] * 0.5 + 0.5, clamp(z * 2 - 0.4, 0, 1) * smooth(-0.05, 0.02, e)] : [0.5, 0.5, 0], q = [this.ray.w, this.ray.h];
    env.pass(this.rays, this.ray.b, { uCl: S.uCl, uR: q, uS: at.slice(0, 2), uHor: hor * 0.5 + 0.502, uJit: this.k % 64 }); env.pass(this.soft, this.ray.a, { uT: this.ray.b.tex, uR: q });
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr, 0, 1), uRay: this.ray.a.tex, uEx: S.uEx, uSunC: S.uSunC, uAt: at, uR: [w, h], uKey: this.key });
  }
}
