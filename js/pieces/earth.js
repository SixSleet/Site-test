import { HEAD, COMMON, STARS, Bloom, V, clamp, ease, lerp } from '../gl.js';
import { phys, SUNT, TRANS, MULTI, soft } from '../sky.js';

// The Earth as satellites see it: ground, city lights, terrain and one real day of
// weather, all from NASA. Everything between those maps and the eye is computed: sunlight
// through the air, relief, shadows of clouds, glare on the sea.
const K = 2.2, PHYS = phys(K), rad = Math.PI / 180, Y = [0, 1, 0]; // the air is drawn a little thicker than life
const INC = Math.cos(45 * rad), START = [38.6, -9], SUN = [-20, 136];
const at = (lat, lon) => { const a = lat * rad, b = lon * rad; return [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)]; };
const turn = (v, axis, a) => V.m3(V.rot(axis, a), v);

const AURORA = `
// Curtains of light standing on rings around the magnetic poles. Each ray is crossed with them exactly.
vec3 aurora(vec3 p,vec3 d,float end,float px){ const vec3 M=vec3(-.1543,.9869,.0481); vec3 X=normalize(cross(M,vec3(0.,0.,1.))),Z=cross(M,X),c=vec3(0.); float pM=dot(p,M),dM=dot(d,M),pd=dot(p,d),pp=dot(p,p);
  for(int i=0;i<3;i++)for(int k=0;k<2;k++){ float c0=.345+.034*float(i),cc=c0,t=-1.,ph=0.; vec3 q=p; vec4 n=vec4(0.);
    for(int j=0;j<2;j++){ float C=cos(cc); C*=C; float a=dM*dM-C,b=pM*dM-C*pd,e=b*b-a*(pM*pM-C*pp); if(e<0.){ t=-1.; break; } t=(-b+(k==0?-1.:1.)*sqrt(e))/a; if(t<=0.||t>end){ t=-1.; break; }
      q=p+d*t; ph=atan(dot(q,Z),dot(q,X))*.15915494; n=textureLod(uNoise,vec2(ph*4.+uT*.0013,float(i)*.37+sign(dot(q,M))*.21+uT*.0021),1.); cc=c0+(n.r-.5)*.26+(n.b-.5)*.09; }
    if(t<0.)continue; float r=length(q),h=(r-1.)*RG/${K.toFixed(1)}; if(h<84.||h>420.)continue; vec3 m=q/r; float dark=1.-smoothstep(-.16,.02,dot(m,uSun)); if(dark<=0.)continue;
    vec3 side=normalize(M*sign(dot(q,M))-m*abs(dot(M,m))); float edge=1./max(abs(dot(d,side)),.10),lod=log2(max(px*t*11000.*edge,1.)); float ray=textureLod(uNoise,vec2(ph*48.,uT*.010+n.g*2.),lod).r,fine=textureLod(uNoise,vec2(ph*170.,uT*.016+n.g*3.),lod+1.8).g; ray=clamp((ray-.30)*2.,0.,1.);
    float f=smoothstep(88.,103.,h)*exp(-max(h-103.,0.)/(16.+62.*ray*ray)); vec3 col=mix(vec3(.12,1.,.40),vec3(.75,.12,.50),smoothstep(118.,235.,h)); c+=col*f*(.18+1.7*ray*(.5+fine))*edge*dark*smoothstep(.36,.60,n.g); }
  return c*.045; }`;

export default class Earth {
  constructor(env) {
    this.env = env; const T = env.tier, gl = env.gl; this.maxPixels = [0.5e6, 1.2e6, 3.8e6][T];
    this.tr = env.program(TRANS(PHYS)); this.multi = env.program(MULTI(PHYS)); this.bloom = new Bloom(env, 7);
    this.draw = env.program(HEAD + COMMON + PHYS + SUNT + 'uniform sampler2D uNoise;' + STARS.replace('c+=(vec3(.050', 'c+=.30*(vec3(.050') + `
      uniform sampler2D uDay,uNight,uCloud,uGeo,uMs,uFine,uLuna; uniform vec2 uR; uniform vec3 uCam,uSun,uMoon; uniform mat3 uView,uStar; uniform float uF,uT,uStars,uSharp,uGlow; out vec4 o;${T ? AURORA : ''}
      vec2 hit(vec3 p,vec3 d,float r){ float b=dot(p,d),q=b*b-dot(p,p)+r*r; if(q<0.)return vec2(1e9,-1e9); q=sqrt(q); return vec2(-b-q,-b+q); }
      vec2 uvOf(vec3 n){ return vec2(atan(n.x,n.z)/6.2831853+.5,.5-asin(clamp(n.y,-1.,1.))/3.14159265); }
      // the patch of map under one pixel
      vec2 gx,gy; void spread(vec3 n,vec3 d,float t,float px){ vec3 a=uView[0]*px,b=uView[1]*px; float k=1./min(dot(n,d),-.06); a=t*(a-d*dot(n,a)*k); b=t*(b-d*dot(n,b)*k); float c=max(1.-n.y*n.y,2e-4),r=sqrt(c); gx=vec2((n.z*a.x-n.x*a.z)/c*.15915494,-a.y/r*.31830989); gy=vec2((n.z*b.x-n.x*b.z)/c*.15915494,-b.y/r*.31830989); }
      vec4 S(sampler2D s,vec2 u){ return textureGrad(s,vec2(u.x,clamp(u.y,.0006,.9994)),gx,gy); }
      vec3 bounce(float r,float ms){ return textureLod(uMs,(vec2(ms*.5+.5,clamp((r-RG)/(RT-RG),0.,1.))*31.+.5)/32.,0.).rgb; }
      // sunlight scattered into the ray between t0 and t1, and what survives of the light behind it
      vec3 air(vec3 p,vec3 d,float t0,float t1,bool ground,out vec3 T){ float nu=dot(d,uSun),g=.76,M,fr=.0596831*(1.+nu*nu),fm=.1193662*((1.-g*g)*(1.+nu*nu))/((2.+g*g)*pow(1.+g*g-2.*g*nu,1.5)),last=t0; vec3 L=vec3(0.),R,X; T=vec3(1.); const int N=${[8, 12, 16][T]}; float mid=(t0+t1)*.5;
        for(int i=0;i<N;i++){ float u=(float(i)+1.)/float(N),e; if(ground)e=t1-(t1-t0)*(1.-u)*(1.-u); else { float s=u*2.-1.; e=mid+(t1-t0)*.5*s*abs(s); } float dt=(e-last)*RG; vec3 q=p+d*(last+e)*.5; last=e; float l=length(q),r=l*RG,ms=dot(q,uSun)/l; medium(max(r-RG,0.),R,M,X); vec3 st=exp(-X*dt),s=sunT(max(r,RG+.05),ms)*(R*fr+M*fm)+bounce(r,ms)*(R+M); L+=T*(s-s*st)/X; T*=st; } return L*20.; }
      float level(sampler2D s){ vec2 n=vec2(textureSize(s,0)); return .5*log2(max(length(gx*n)*length(gy*n),1e-6)); }
      // one deck of cloud. Two of them, the upper made only of the tallest tops, give the weather depth
      const float LOW=1.0011,HIGH=1.0030;
      void deck(inout vec3 c,vec3 d,float R,float lo,float hi,float px,vec3 sky,float lift){ vec2 q=hit(uCam,d,R); if(q.x<=0.||q.x>1e8)return; vec3 L=uSun,m=(uCam+d*q.x)/R; float cm=dot(m,L); vec2 v=uvOf(m); spread(m,d,q.x,px); float k=S(uCloud,v).r; if(k<.004)return;
        float size=length(gx)+length(gy),near=1.-smoothstep(.00016,.0006,size); vec4 e=vec4(.5),g=vec4(.5); if(near>0.){ e=texture(uNoise,vec2(v.x*11.+v.y*7.,v.y*6.-v.x*5.)); vec4 f=texture(uNoise,vec2(v.x*73.+v.y*31.,v.y*37.-v.x*40.)+e.rg*.9); g=texture(uNoise,vec2(v.x*211.-v.y*97.,v.y*113.+v.x*149.)+f.rg*.10+e.ba*1.7); k=clamp(k+(f.r*.9+g.g+(e.b-.5)*.5-.95)*near*2.4*k*(1.15-k),0.,1.); }
        float a=smoothstep(lo,hi,k); if(a<.003)return; float dark=1.-smoothstep(-.10,.10,cm),l2=max(length(m.xz),.02),lv=level(uCloud); vec3 E=vec3(m.z,0.,-m.x)/l2,N=cross(m,E),lt=dark>.5?uMoon:L; vec2 tl=vec2(dot(lt,E)/l2*.15915494,-dot(lt,N)*.31830989)*min(1./max(dot(m,lt)+.10,.12),4.);
        // lit on the side that faces the light, and shading what lies behind
        float k1=textureLod(uCloud,v+tl*.0008,lv).r,rel=1.+(k-k1)*2.1+(g.b-.5)*(e.r+.2)*.55*near; if(lift>1.)rel-=max(textureLod(uCloud,v+tl*.0026,lv+1.).r-k*.75,0.)*.8; rel=clamp(rel,.22,1.6); vec3 cc=sky*.30*lift;
        if(cm>-.12)cc+=.235*lift*sunT(RG+14.,cm)*20.*rel*smoothstep(-.09,.55,cm+.03)*(.50+.50*k);
        if(dark>0.){ float glow=textureLod(uNight,v,log2(float(textureSize(uNight,0).x)*max(length(gx),.00035))+1.7).r; cc+=vec3(1.,.60,.27)*glow*1.5*dark*(1.-.45*k)*uGlow+vec3(.42,.62,1.)*(max(dot(m,uMoon),0.)*.95+.05)*dark*.30*(.35+rel*.65);
          vec2 id=floor(v*vec2(72.,36.)),fc=fract(v*vec2(72.,36.))-.5; float tt=uT*.45+hash12(id)*37.,kk=fract(tt),go=step(.87,hash12(id+floor(tt)*7.3)),fl=go*(exp(-pow((kk-.2)/.03,2.))+.7*exp(-pow((kk-.33)/.045,2.))); cc+=vec3(.55,.68,1.4)*fl*exp(-dot(fc,fc)*22.)*smoothstep(.55,.9,k)*(1.-smoothstep(.35,.75,abs(m.y)))*2.2*dark; }
        c=mix(c,cc,a*.97); }
      vec3 ground(vec3 d,float t,float px){ vec3 L=uSun,n=uCam+d*t,c=vec3(0.); float cs=dot(n,L); vec2 u=uvOf(n); spread(n,d,t,px); vec4 G=S(uDay,u); vec3 g=G.rgb; float w=G.a*(1.-smoothstep(.10,.30,g.r)),cl=max(length(n.xz),.02),dark=1.-smoothstep(-.10,.10,cs),near=1.-smoothstep(.00012,.00045,length(gx)+length(gy)); vec3 E=vec3(n.z,0.,-n.x)/cl,N=cross(n,E);
        if(uSharp>0.&&w<1.){ float l=S(uFine,u).r; l=l<=.04045?l/12.92:pow((l+.055)/1.055,2.4); g*=mix(1.,clamp(l/max(dot(g,vec3(.25,.60,.15)),1e-4),.25,3.),uSharp*(1.-w)); }
        vec4 z=vec4(.5),y=vec4(.5); if(near>0.){ z=texture(uNoise,vec2(u.x*53.+u.y*23.,u.y*27.-u.x*29.)); y=texture(uNoise,vec2(u.x*197.-u.y*71.,u.y*103.+u.x*113.)+z.rg*.12); g*=mix(1.,.66+.34*(z.r+y.g)*1.05,near*(1.-w)); }
        // terrain, tilted by its real slopes, made a few times steeper
        vec2 sl=(textureLod(uGeo,u,level(uGeo)).rg*2.-1.)*vec2(1./cl,1.)*(1.-w)*mix(.62,1.1,smoothstep(.0,.35,cs)); vec3 nm=normalize(n-(E*sl.x+N*sl.y)),alb=g*1.50; if(w>.01){ vec3 gw=textureLod(uDay,u,max(3.,level(uDay)+1.)).rgb; alb=mix(alb,vec3(.0024,.0105,.0280)+gw*.9*smoothstep(.010,.06,gw.g),w); }
        if(cs>-.14){ // by day, under the shadows the clouds throw to one side
          vec3 lt=L-n*cs,sun=sunT(RG+.5,cs)*20.,sky=bounce(RG+1.,cs)*62.; float sh=textureLod(uCloud,u+vec2(dot(lt,E)/cl*.15915494,-dot(lt,N)*.31830989)*.0019*min(1./max(cs+.06,.09),5.),level(uCloud)).r; sh=1.-.82*smoothstep(.02,.75,sh); c+=alb*(sun*max(dot(nm,L),0.)*.31831*sh*smoothstep(-.03,.03,cs)+sky*.31831*1.4);
          if(w>.01){ vec3 h=normalize(L-d); float nh=max(dot(n,h),0.),nv=max(-dot(n,d),.05),al=.034+.030*(z.b-.5),qq=nh*nh*(al-1.)+1.; c+=w*sun*sh*al/(3.14159*qq*qq)*(.02+.98*pow(1.-max(dot(h,-d),0.),5.))*.25/nv*smoothstep(-.02,.10,cs)*min(1.,nv*2.5)+w*sky*.31831*.06*pow(1.-nv,3.); } }
        if(dark>0.){ // by night: lamps are points, so close up they are broken into points again
          float lamp=S(uNight,u).r,grain=mix(1.,.30+2.1*smoothstep(.46,.78,y.b*.55+z.a*.5),near*.8); c+=mix(vec3(1.,.45,.14),vec3(1.,.82,.56),smoothstep(.10,.80,lamp))*(lamp*lamp*3.4+lamp*.26)*grain*dark*1.5*uGlow+(alb+.004)*vec3(.42,.62,1.)*max(dot(nm,uMoon),0.)*dark*.36; }
        return c; }
      void main(){ vec2 uv=(gl_FragCoord.xy*2.-uR)/min(uR.x,uR.y); vec3 d=normalize(uView*vec3(uv*uF,1.)); float px=2.*uF/min(uR.x,uR.y); vec2 a=hit(uCam,d,RT/RG),s=hit(uCam,d,1.); bool on=s.x<1e8&&s.x>0.; vec3 c=vec3(0.),T=vec3(1.),A=vec3(0.),L=uSun;
        if(on){ c=ground(d,s.x,px); vec3 sky=bounce(RG+1.,dot(uCam+d*s.x,L))*62.; ${T ? 'deck(c,d,LOW,-.05,.62,px,sky,1.); deck(c,d,HIGH,.30,.98,px,sky,1.3);' : 'deck(c,d,HIGH,-.05,.80,px,sky,1.3);'} A=air(uCam,d,max(a.x,0.),s.x,true,T); c*=T; }
        else { if(a.y>0.&&a.x<1e8)A=air(uCam,d,max(a.x,0.),a.y,false,T); float mu=dot(d,L),an=acos(clamp(mu,-1.,1.)); c=stars(uStar*d,px)*uStars;
          // the sun: a disc too bright for any lens, with the light it scatters inside one
          { vec3 x=normalize(cross(L,vec3(0.,1.,0.))),v=cross(x,L); float w=atan(dot(d,v),dot(d,x)),sp=pow(abs(cos(w*4.+.35)),26.)*.75+pow(abs(cos(w*7.+1.1)),16.)*.35; c+=vec3(1.,.93,.84)*((1.-smoothstep(.0085,.0100,an))*1500.+.0042/(an*an+.00012)+(.040*exp(-an*7.)+.17*sp*exp(-an*11.))/(an+.012)*.9); }
          float m=acos(clamp(dot(d,uMoon),-1.,1.))/.0105; if(m<1.05){ vec3 x=normalize(cross(uMoon,vec3(0.,1.,0.))),v=cross(x,uMoon); vec2 p=vec2(dot(d,x),dot(d,v))/.0105; vec3 b=normalize(x*p.x+v*p.y-uMoon*sqrt(max(1.-dot(p,p),0.))); c=mix(vec3(1.,.96,.90)*pow(textureLod(uLuna,vec2(.5+.5*p.x,.5-.5*p.y),0.).r,1.8)*smoothstep(-.05,.25,dot(b,L))*3.2,c,smoothstep(.94,1.03,m)); } c*=T;
          // the night side of the air glows faintly by itself
          vec3 p=uCam+d*max(-dot(uCam,d),0.); float hh=(length(p)-1.)*RG/${K.toFixed(1)}; c+=vec3(.12,.42,.15)*exp(-pow((hh-88.)/15.,2.))*.055*(1.-smoothstep(-.30,.15,dot(normalize(p),L)))*uGlow*uGlow; }
        ${T ? 'c+=aurora(uCam,d,on?s.x:1e8,px)*uGlow;' : ''} o=vec4(min(c+A,vec3(900.)),1.); }`);
    // the maps are packed once: water beside colour, and terrain as slopes
    this.join = env.program(HEAD + `uniform sampler2D uA,uB; out vec4 o; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=vec4(texelFetch(uA,p,0).rgb,texelFetch(uB,p,0).r); }`);
    this.slope = env.program(HEAD + `uniform sampler2D uA; out vec4 o; float h(ivec2 p,ivec2 n){ float v=texelFetch(uA,ivec2((p.x+n.x)%n.x,clamp(p.y,0,n.y-1)),0).r; return v*v; } void main(){ ivec2 p=ivec2(gl_FragCoord.xy),n=textureSize(uA,0); o=vec4(clamp(vec2(h(p+ivec2(1,0),n)-h(p-ivec2(1,0),n),h(p-ivec2(0,1),n)-h(p+ivec2(0,1),n))*float(n.x)*.00125*.5+.5,0.,1.),0.,1.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; uniform float uE; out vec4 o; vec3 film(vec3 c){ float m=max(c.r,max(c.g,c.b)); return mix(aces(c),c/max(m,1e-4)*aces(vec3(m)).x,.30); }
      void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=texture(uT,u).rgb,b=texture(uB,u).rgb; c+=b*.022; c*=uE*vec3(.965,1.,1.055); c=max(mix(vec3(dot(c,vec3(.25,.60,.15))),c,.90),0.); c=pow(c,vec3(1.07))*1.05; vec2 q=u-.5; c*=1.-dot(q,q)*.35; o=vec4(dither(toSRGB(film(c)),gl_FragCoord.xy),1.); }`);
    this.noise = env.noise(512, 4, 7, 83);
    this.u = at(...START); this.f = V.norm(V.sub(Y, V.mul(this.u, this.u[1]))); this.m = this.track(); this.hour = SUN[1]; this.zoom = 0; this.z = 0; this.vr = 0; this.vf = 0; this.cruise = 1; this.auto = true; this.age = 0; this.fly = null; this.sharp = 0;
    // the maps travel while the shaders compile
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE), size = T === 0 || max < 4096 ? 2048 : 4096, desk = Math.min(innerWidth, innerHeight) > 640 && max >= 8192;
    this.pic = (n) => fetch(`earth/${n}.webp`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('earth/' + n)))).then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
    Promise.all([`day-${size}`, `night-${T && desk ? 8192 : size}`, `cloud-${size}`, `relief-${T === 2 ? size : 2048}`, `water-${size}`, 'moon'].map(this.pic)).then((m) => { this.maps = m; }, (e) => { this.lost = e; });
    this.rich = T === 2 && desk; env.own(() => { this.gone = true; });
  }
  // The course of a satellite whose orbit is tilted by 45 degrees, from here
  track() {
    const n = V.norm(V.sub(Y, V.mul(this.u, this.u[1]))), e = V.cross(n, this.u), c = Math.hypot(this.u[0], this.u[2]), s = Math.min(1, INC / c), k = c > INC ? Math.sqrt(1 - s * s) * (V.dot(this.f, n) >= 0 ? 1 : -1) : -Math.sign(this.u[1]) * 0.4;
    return V.norm(V.add(V.mul(e, s), V.mul(n, k)));
  }
  map(m, wrap = true) {
    const { env } = this, gl = env.gl, x = gl.createTexture(); env.textures.add(x); gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); m(gl); this.finish(x, wrap); return x;
  }
  finish(x, wrap = true) {
    const { env } = this, gl = env.gl, ax = gl.getExtension('EXT_texture_filter_anisotropic'); gl.bindTexture(gl.TEXTURE_2D, x); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); if (!wrap) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); if (ax) gl.texParameterf(gl.TEXTURE_2D, ax.TEXTURE_MAX_ANISOTROPY_EXT, [2, 4, 8][env.tier]);
  }
  *start() {
    const { env } = this;
    this.tt = env.target(256, 64); env.pass(this.tr, this.tt, { uN: [256, 64], uHaze: 1 }); this.mt = env.target(32, 32); env.pass(this.multi, this.mt, { uTr: this.tt.tex, uHaze: 1 });
    while (!this.maps) { if (this.lost) throw this.lost; yield; }
    const T = [], gl = env.gl, mips = (t) => { this.finish(t.tex); gl.generateMipmap(gl.TEXTURE_2D); return t.tex; };
    for (const [i, m] of this.maps.entries()) { T.push(this.map((g) => { i ? g.texImage2D(g.TEXTURE_2D, 0, g.R8, g.RED, g.UNSIGNED_BYTE, m) : g.texImage2D(g.TEXTURE_2D, 0, g.SRGB8_ALPHA8, g.RGBA, g.UNSIGNED_BYTE, m); g.generateMipmap(g.TEXTURE_2D); }, i < 5)); T[i].w = m.width; m.close(); yield; }
    const [day, night, cloud, rel, water, moon] = T, o = { wrap: 'repeat', mip: true }; this.dt = env.target(day.w, day.w / 2, 'srgb8', o); env.pass(this.join, this.dt, { uA: day, uB: water }); this.gt = env.target(rel.w, rel.w / 2, 'rgba8', o); env.pass(this.slope, this.gt, { uA: rel });
    this.tex = { day: mips(this.dt), geo: mips(this.gt), night, cloud, moon }; for (const t of [day, rel, water]) { gl.deleteTexture(t); env.textures.delete(t); }
    this.maps = null; if (this.rich) this.refine();
  }
  // On a large screen the ground and the clouds arrive a second time, twice as sharp, a quarter at a time
  async refine() {
    const { env } = this, gl = env.gl, breath = () => new Promise((r) => setTimeout(r, 60)), big = () => this.map((g) => g.texStorage2D(g.TEXTURE_2D, 14, g.R8, 8192, 4096));
    try {
      for (const name of ['luma', 'cloud']) {
        const all = await Promise.all([0, 1, 2, 3].map((i) => this.pic(`${name}-8192-${i}`))); if (this.gone) return; const x = big();
        for (const [i, m] of all.entries()) { await breath(); if (this.gone) return; gl.bindTexture(gl.TEXTURE_2D, x); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texSubImage2D(gl.TEXTURE_2D, 0, (i % 2) * 4096, (i >> 1) * 2048, gl.RED, gl.UNSIGNED_BYTE, m); m.close(); }
        await breath(); if (this.gone) return; gl.bindTexture(gl.TEXTURE_2D, x); gl.generateMipmap(gl.TEXTURE_2D);
        if (name === 'luma') this.fine = x; else { gl.deleteTexture(this.tex.cloud); env.textures.delete(this.tex.cloud); this.tex.cloud = x; }
      }
    } catch { /* the first maps stay */ }
  }
  resize(w, h) { this.env.free(this.hdr); this.hdr = this.env.target(w, h); this.bloom.resize(w, h); }
  shift(axis, a) { const M = V.rot(axis, a); this.u = V.norm(V.m3(M, this.u)); this.f = V.m3(M, this.f); this.m = V.m3(M, this.m); }
  // Where the eye is for a given closeness: height, and how far it lifts from the ground towards the horizon
  seat(z, nar) { const alt = (nar ? 1.95 : 1.42) * Math.exp(-z), dist = 1 + alt, n = clamp(1 - alt / 1.1, 0, 1), near = n * n * (3 - 2 * n), tilt = near * (Math.asin(1 / dist) - (nar ? 0.26 : 0.16) + 0.10 * n); return { alt, dist, near, tilt, ahead: Math.asin(Math.min(0.985, dist * Math.sin(tilt))) - tilt }; }
  frame({ t, dt, w, h, input, sound, blind }) { // blind: move, but do not draw
    const { env } = this, asp = w / h, nar = asp < 0.8, D = Math.max(dt, 0.004), mn = Math.min(w, h), uF = nar ? 0.42 : 0.52;
    if (input.zoom || input.down || input.taps.length) this.auto = false;
    if (this.auto && (this.age += dt) > 1.2) this.zoom = 1.55; // left alone, it comes down into orbit by itself
    this.zoom = clamp(this.zoom + input.zoom * 0.9, -0.3, 2.1); this.z = lerp(this.z, this.zoom, ease(this.auto ? 0.42 * soft(0, 7, this.age - 1.2) : 2.4, dt));
    const { alt, dist, near, tilt, ahead } = this.seat(this.z, nar), slow = 1 - near;
    // a finger drags the ground along; a tap flies there
    const reach = Math.min(dist * Math.cos(tilt) - Math.sqrt(Math.max(0, 1 - (dist * Math.sin(tilt)) ** 2)), 1.3) * uF * 2;
    if (input.down) { this.fly = null; this.vr = lerp(this.vr, -input.dx * w / mn * reach / D, 0.45); this.vf = lerp(this.vf, -input.dy * h / mn * reach * 1.2 / D, 0.45); this.strayed = true; }
    else { this.vr = lerp(this.vr, 0, ease(1.8, dt)); this.vf = lerp(this.vf, 0, ease(1.8, dt)); }
    const was = [this.u, this.f, this.m], side = V.norm(V.cross(this.f, this.u));
    if (Math.abs(this.vr) + Math.abs(this.vf) > 1e-5) { this.shift(this.f, clamp(this.vr, -5, 5) * dt); this.shift(side, -clamp(this.vf, -5, 5) * dt); }
    if (this.fly) { const f = this.fly, k = Math.min(1, f.k + dt / 3.4); this.shift(f.axis, f.a * (soft(0, 1, k) - soft(0, 1, f.k))); f.k = k; if (k === 1) this.fly = null; }
    const want = input.down || this.fly ? 0 : input.touched ? soft(2.5, 6, input.idle) : 1; this.cruise = lerp(this.cruise, want, ease(0.9, dt));
    if (want && this.strayed) { this.m = this.track(); this.strayed = false; }
    if (this.cruise > 0.001) this.shift(V.cross(this.u, this.m), 1.0 * rad * this.cruise * lerp(0.4, 1, near) * dt);
    if (Math.abs(this.u[1]) > 0.985 && Math.abs(this.u[1]) > Math.abs(was[0][1])) [this.u, this.f, this.m] = was; // not over the pole, where north has no meaning
    const spin = -(input.down ? 0 : 0.6 * slow * slow) * rad * dt; this.shift(Y, spin); this.hour += spin / rad - 0.01 * dt;
    // north is up from afar; in orbit the way ahead is
    const n = V.norm(V.sub(Y, V.mul(this.u, this.u[1]))), e = V.cross(n, this.u), az = Math.atan2(V.dot(this.f, e), V.dot(this.f, n)), course = Math.atan2(V.dot(this.m, e), V.dot(this.m, n)) * near, off = ((this.cruise > 0.3 ? course + (nar ? 0.24 * near : 0) : az * (1 - slow * slow)) - az + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    const b1 = az + off * ease(this.cruise > 0.3 ? 0.55 * this.cruise : 1.5 * slow, dt); this.f = V.add(V.mul(n, Math.cos(b1)), V.mul(e, Math.sin(b1)));
    const { u, f } = this, cam = V.mul(u, dist), r = V.norm(V.cross(f, u)), fw = V.add(V.mul(u, -Math.cos(tilt)), V.mul(f, Math.sin(tilt))), view = [...r, ...V.cross(r, fw), ...fw];
    const sun = at(SUN[0], this.hour), moon = at(13, this.hour + 163);
    for (const p of input.taps) {
      const d = V.norm(V.m3(view, [(p.x * 2 - 1) * w / mn * uF, (p.y * 2 - 1) * h / mn * uF, 1])), b = V.dot(cam, d), q = b * b - V.dot(cam, cam) + 1; sound.hit(p.x); this.strayed = true;
      if (q <= 0) { this.zoom = 0; this.fly = null; continue; } // the sky: pull back
      this.zoom = clamp(this.zoom + 0.5, 1.4, 2); const to = V.norm(V.add(cam, V.mul(d, -b - Math.sqrt(q)))), g = V.norm(V.sub(f, V.mul(to, V.dot(f, to)))), k = this.seat(this.zoom, nar).ahead, dest = V.norm(V.sub(V.mul(to, Math.cos(k)), V.mul(g, Math.sin(k)))), axis = V.cross(u, dest);
      this.vr = this.vf = 0; if (Math.hypot(...axis) > 1e-5) this.fly = { axis, a: Math.acos(clamp(V.dot(u, dest), -1, 1)), k: 0 };
    }
    // the eye opens up over the night side and narrows when the sun is in view
    const mid = V.add(V.mul(u, Math.cos(ahead)), V.mul(f, Math.sin(ahead))), open = clamp(0.5 - V.dot(mid, sun) * 1.4, 0, 1), sv = V.m3(V.t3(view), sun), over = V.dot(cam, sun), clear = over > 0 ? 1 : soft(0.995, 1.02, Math.sqrt(Math.max(0, dist * dist - over * over))), seen = sv[2] > 0 ? clear * (1 - soft(0.8, 1.6, Math.max(Math.abs(sv[0] / sv[2]) / (uF * w / mn), Math.abs(sv[1] / sv[2]) / (uF * h / mn)))) : 0;
    if (blind) return;
    this.sharp = this.fine ? Math.min(1, this.sharp + dt) : 0;
    env.pass(this.draw, this.hdr, { uDay: this.tex.day, uNight: this.tex.night, uCloud: this.tex.cloud, uGeo: this.tex.geo, uLuna: this.tex.moon, uFine: this.fine || this.tex.night, uSharp: this.sharp, uNoise: this.noise, uTr: this.tt.tex, uMs: this.mt.tex, uHaze: 1, uR: [w, h], uCam: cam, uView: view, uStar: V.rot(Y, -this.hour * rad), uSun: sun, uMoon: moon, uF, uT: t, uStars: lerp(0.10, 0.75, open) * (1 - 0.6 * seen), uGlow: lerp(1.15, 1, near) });
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h], uE: lerp(0.235, 0.46, open) * (1 - 0.25 * seen) });
  }
}
