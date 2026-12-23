import { HEAD, COMMON, Bloom, clamp, ease, lerp } from '../gl.js';

// 2-D global illumination by radiance cascades. Near light is stored densely in
// space and coarsely in angle, far light the other way round, so every level
// costs the same and soft shadows come out noise-free.
const LEVELS = 6;
// Units: screen height = 1, origin at the centre.
const SCENE = `
uniform float uT,uAsp,uK; uniform vec4 uLamp[6]; uniform vec3 uLampC[6];
float ring(vec2 p,float r,float th,float n,float gap,float rot){ float a=atan(p.y,p.x)+rot; float s=6.2831853/n; a=mod(a+s*.5,s)-s*.5; float l=length(p);
  vec2 q=vec2(cos(a),sin(a))*l; float half_=s*.5*(1.-gap); float d=abs(l-r)-th; vec2 e=vec2(cos(half_),sin(half_)); q.y=abs(q.y); float side=q.y*e.x-q.x*e.y; return max(d,side); }
float walls(vec2 p){ float d=1e3; vec2 c=p*uK;
  d=min(d,ring(c,.125,.006,5.,.34,uT*.31)); d=min(d,ring(c,.215,.007,9.,.40,-uT*.17)); d=min(d,ring(c,.32,.008,14.,.46,uT*.09));
  // a colonnade outside the drum
  float a=atan(c.y,c.x)-uT*.02; float s=6.2831853/18.; float k=floor(a/s+.5); float t=k*s+uT*.02; d=min(d,length(c-.455*vec2(cos(t),sin(t)))-.012-.006*mod(k,2.));
  vec2 g=vec2(abs(p.x)-uAsp*.5+.085,abs(p.y)-.5+.085); vec2 G=vec2(abs(p.x),abs(p.y));
  vec2 pc=G-vec2(uAsp*.5-.085,.415); d=min(d,length(pc)-.028);
  if(uAsp>1.2){ vec2 b=G-vec2(uAsp*.5-.20,.0); b.y=abs(abs(p.y)-.13)-.0; d=min(d,max(abs(b.x)-.008,abs(b.y)-.07)); }
  if(uAsp<.85){ vec2 b=vec2(abs(abs(p.x)-.12),G.y-.36); d=min(d,max(abs(b.y)-.008,abs(b.x)-.06)); }
  return d/ (1.); }
vec3 lampAt(vec2 p,float e,out float cov){ vec3 c=vec3(0.); cov=0.; for(int i=0;i<6;i++){ float m=smoothstep(e,-e,length(p-uLamp[i].xy)-uLamp[i].z); c=mix(c,uLampC[i]*uLamp[i].w,m); cov=max(cov,m);} return c; }`;

export default class Light {
  constructor(env) {
    this.env = env; this.maxPixels = [0.7e6, 1.4e6, 3.4e6][env.tier];
    this.area = [0.07e6, 0.15e6 * clamp(env.boost, 1, 1.7), 0.42e6 * clamp(env.boost, 1, 1.7)][env.tier];
    const steps = [10, 14, 22][env.tier];
    this.paint = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uR; uniform float uAsp,uKeep; uniform vec4 uS; uniform vec4 uC; out vec4 o;
      void main(){ vec2 u=gl_FragCoord.xy/uR; vec4 c=texelFetch(uT,ivec2(gl_FragCoord.xy),0); c.rgb*=uKeep; c.a=c.a*uKeep; if(max(c.r,max(c.g,c.b))<.03)c=vec4(0.);
        if(uC.a>0.){ vec2 p=(u-.5)*vec2(uAsp,1.),a=uS.xy,e=uS.zw-a; float t=clamp(dot(p-a,e)/max(dot(e,e),1e-8),0.,1.); float q=length(p-a-e*t); float m=smoothstep(uC.a+.6/uR.y,uC.a-.6/uR.y,q); c=mix(c,vec4(uC.rgb,1.),m); } o=c; }`);
    this.scene = env.program(HEAD + SCENE + `uniform sampler2D uPaint; uniform vec2 uR; out vec4 o;
      void main(){ vec2 u=gl_FragCoord.xy/uR,p=(u-.5)*vec2(uAsp,1.); float e=.35/uR.y; float cov; vec3 c=lampAt(p,e,cov); vec4 k=texture(uPaint,u); 
        float l=max(k.r,max(k.g,k.b)); if(l>.12){ c=max(c,k.rgb); cov=1.; }
        float w=walls(p); if(w<.4/uR.y&&cov<.5){ c=vec3(0.); cov=1.; } o=vec4(c,cov>.5?1.:0.); }`);
    this.seed = env.program(HEAD + `uniform sampler2D uT; out vec4 o; void main(){ o=texelFetch(uT,ivec2(gl_FragCoord.xy),0).a>.5?vec4(gl_FragCoord.xy,0.,1.):vec4(-9999.,-9999.,0.,1.); }`);
    this.jump = env.program(HEAD + `uniform sampler2D uT; uniform float uJ; out vec4 o; void main(){ ivec2 f=ivec2(gl_FragCoord.xy),s=textureSize(uT,0); vec2 b=vec2(-9999.); float m=1e12; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 q=f+ivec2(x,y)*int(uJ); if(q.x<0||q.y<0||q.x>=s.x||q.y>=s.y)continue; vec2 c=texelFetch(uT,q,0).xy; vec2 d=c-gl_FragCoord.xy; float e=dot(d,d); if(e<m){m=e;b=c;} } o=vec4(b,0.,1.); }`);
    this.dist = env.program(HEAD + `uniform sampler2D uT; out vec4 o; void main(){ vec2 c=texelFetch(uT,ivec2(gl_FragCoord.xy),0).xy; o=vec4(min(length(c-gl_FragCoord.xy),2000.)); }`);
    this.cas = env.program(HEAD + `uniform sampler2D uScene,uDist,uUp,uPrev; uniform vec2 uR; uniform float uI,uTop; layout(location=0) out vec4 o; layout(location=1) out vec4 oD;
      void main(){ float sp=exp2(uI); vec2 ts=uR/sp; vec2 tile=floor(gl_FragCoord.xy/ts); vec2 org=(gl_FragCoord.xy-tile*ts)*sp; float base=(tile.x+tile.y*sp)*4.; float n=4.*sp*sp;
        float L=1.35,p4=exp2(2.*uI); float t0=L*(p4-1.)/3.,len=L*p4*1.12; vec3 sum=vec3(0.); vec2 dir=vec2(0.); float ls=0.;
        for(int k=0;k<4;k++){ float id=base+float(k); float a=(id+.5)/n*6.2831853; vec2 d=vec2(cos(a),sin(a)); float t=t0,t1=t0+len; vec3 rad=vec3(0.); float vis=1.;
          for(int s=0;s<${steps};s++){ vec2 q=org+d*t; if(q.x<0.||q.y<0.||q.x>=uR.x||q.y>=uR.y){ vis=0.; break; }
            float e=textureLod(uDist,q/uR,0.).r; if(e<.75){ vec4 c=texelFetch(uScene,ivec2(q),0); rad=c.rgb; if(dot(rad,vec3(1.))<.01) rad=textureLod(uPrev,(q-d*2.6)/uR,0.).rgb*vec3(.62,.56,.50); vis=0.; break; }
            t+=max(e*.94,.6); if(t>t1)break; }
          if(vis>0.&&uI<uTop){ float s2=sp*2.; vec2 t2=uR/s2; vec2 tl=vec2(mod(id,s2),floor(id/s2)); vec2 pos=clamp(org/s2,vec2(.5),t2-.5); rad+=textureLod(uUp,(tl*t2+pos)/uR,0.).rgb; }
          sum+=rad; float l=dot(rad,vec3(.35,.5,.15)); ls+=l; dir+=d*l; }
        o=vec4(sane(vec4(sum*.25,1.),3e4).rgb,1.); oD=vec4(dir/(ls+1e-4)*.5+.5,0.,1.); }`);
    this.show = env.program(HEAD + COMMON + SCENE + `uniform sampler2D uGI,uDir,uPaint,uNoise; uniform vec2 uR,uQ; out vec4 o;
      float P(vec2 p){ vec2 q=p*mat2(.8,.6,-.6,.8); return texture(uNoise,p*.55).r*.60+texture(uNoise,q*1.9+.3).g*.10+texture(uNoise,p*9.).b*.006; }
      void main(){ vec2 u=gl_FragCoord.xy/uR,p=(u-.5)*vec2(uAsp,1.); float e=.75/uR.y; 
        vec2 px=1./uQ; vec3 gi=texture(uGI,u).rgb*.4+(texture(uGI,u+vec2(px.x,px.y)*.8).rgb+texture(uGI,u-vec2(px.x,px.y)*.8).rgb+texture(uGI,u+vec2(px.x,-px.y)*.8).rgb+texture(uGI,u+vec2(-px.x,px.y)*.8).rgb)*.15;
        vec2 dir=(texture(uDir,u).rg+texture(uDir,u+px).rg+texture(uDir,u-px).rg)/3.*2.-1.;
        // light grazes the plaster: tilt it by the relief
        vec2 h=vec2(.0022,0.); vec2 g=vec2(P(p+h)-P(p-h),P(p+h.yx)-P(p-h.yx))/.0044; float rel=clamp(1.-dot(g,dir)*.15,.5,1.6);
        vec3 alb=mix(vec3(.80,.77,.74),vec3(.66,.62,.60),texture(uNoise,p*.8).a); gi=max(mix(vec3(dot(gi,vec3(.3,.55,.15))),gi,1.22),0.); vec3 c=(gi*1.55+vec3(.0025,.0035,.008))*alb*rel;
        float w=walls(p); float m=smoothstep(e,-e,w); float rim=smoothstep(-.0045,0.,w); vec2 we=vec2(.0016,0.); vec2 wn=vec2(walls(p+we)-walls(p-we),walls(p+we.yx)-walls(p-we.yx)); wn/=length(wn)+1e-4; float bev=smoothstep(-.0026,-.0014,w); vec3 top=vec3(.006,.0055,.008)+gi*vec3(1.1,.82,.5)*bev*max(dot(wn,dir),0.)*.9; /* brass, bevelled */ c=mix(c,top,m);
        float cov; vec3 l=lampAt(p,e,cov); c=mix(c,l*.55+.5,cov); vec4 k=texture(uPaint,u); float s=max(k.r,max(k.g,k.b)); c=mix(c,k.rgb*1.5+s*.5,smoothstep(.05,.45,k.a)*min(1.,s));
        o=vec4(c,1.); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.030; o=vec4(dither(toSRGB(aces(c*.92)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 5);
    this.noise = env.noise(512, 4, 7, 21); this.hue = 0; this.prev = null; this.p = 1;
  }
  resize(w, h) {
    const { env } = this, asp = w / h, m = 2 ** (LEVELS - 1) * 2;
    env.free(this.hdr); this.hdr = env.target(w, h, 'rgba16'); this.bloom.resize(w, h);
    const W = Math.max(m, Math.round(Math.sqrt(this.area * asp) / m) * m), H = Math.max(m, Math.round(Math.sqrt(this.area / asp) / m) * m);
    if (W === this.W && H === this.H) return;
    this.W = W; this.H = H; env.free(this.pt, this.sc, this.jf, this.df, this.cc, this.c0, this.c1);
    this.pt = env.pair(W, H, 'rgba16'); this.sc = env.target(W, H, 'rgba16', { filter: 'nearest' }); this.jf = env.pair(W, H, 'rgba16', { filter: 'nearest' }); this.df = env.target(W, H, 'rgba16');
    this.cc = env.pair(W, H, 'rgba16'); this.c0 = env.target(W, H, ['rgba16', 'rgba8']); this.c1 = env.target(W, H, ['rgba16', 'rgba8']);
  }
  lamps(t, asp, k) {
    const L = [], C = [], wide = asp > 1, ax = asp * 0.5, tau = Math.PI * 2;
    const add = (x, y, r, i, c) => { L.push(x, y, r, i); C.push(...c); };
    const flick = 1 + 0.05 * Math.sin(t * 7.1) * Math.sin(t * 3.3);
    add(0.028 * Math.sin(t * 0.5) / k, 0.028 * Math.cos(t * 0.37) / k, 0.024 / k, 17 * flick, [1, 0.62, 0.27]);
    const o = (s, p, r) => [Math.cos(t * s + p) * r / k, Math.sin(t * s + p) * r / k];
    let q = o(0.23, 1.2, 0.385); add(q[0], q[1], 0.011 / k, 11, [0.16, 0.42, 1]);
    q = o(-0.19, 4.1, 0.39); add(q[0], q[1], 0.011 / k, 10, [1, 0.12, 0.28]);
    q = o(0.3, 3.0, 0.27); add(q[0], q[1], 0.008 / k, 9, [0.1, 0.9, 0.62]);
    const e = 0.5 - 0.5 * Math.cos(t * 0.17);
    if (wide) { add(-ax + 0.1, lerp(-0.26, 0.26, e), 0.012, 9, [0.55, 0.25, 1]); add(ax - 0.1, lerp(0.26, -0.26, e), 0.012, 9, [1, 0.42, 0.12]); }
    else { add(lerp(-ax + 0.13, ax - 0.13, e), 0.43, 0.012, 9, [0.55, 0.25, 1]); add(lerp(ax - 0.13, -ax + 0.13, e), -0.43, 0.012, 9, [1, 0.42, 0.12]); }
    return { uLamp: L, uLampC: C };
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, asp = w / h, k = asp < 1 ? 1 / Math.max(0.5, asp * 1.02) : 1, R = [this.W, this.H];
    const S = { uT: t, uAsp: asp, uK: k, ...this.lamps(t, asp, k) };
    let seg = [0, 0, 0, 0], col = [0, 0, 0, 0];
    const X = (input.x - 0.5) * asp, Y = input.y - 0.5, tap = input.taps[0];
    if (input.down || tap) {
      const p = this.prev || [X, Y]; if (!this.prev) { this.hue += 0.17; sound.hit(input.x); }
      this.hue += Math.hypot(X - p[0], Y - p[1]) * 0.16;
      const c = [0, 1, 2].map((i) => Math.pow(clamp(Math.abs(((this.hue + [0, 2 / 3, 1 / 3][i]) % 1) * 6 - 3) - 1, 0, 1), 1.6) * 2.3 + 0.1);
      seg = [...p, X, Y]; col = [...c, 0.0085 + (tap && !input.down ? 0.006 : 0)]; this.prev = [X, Y];
    } else this.prev = null;
    sound.level = clamp(Math.hypot(input.dx, input.dy) * 20 * +input.down, 0, 1);
    env.pass(this.paint, this.pt.b, { uT: this.pt.a.tex, uR: R, uAsp: asp, uKeep: Math.exp(-dt * 0.085), uS: seg, uC: col }); this.pt.swap();
    env.pass(this.scene, this.sc, { ...S, uR: R, uPaint: this.pt.a.tex });
    env.pass(this.seed, this.jf.a, { uT: this.sc.tex });
    for (let j = 2 ** Math.ceil(Math.log2(Math.max(this.W, this.H)) - 1); j >= 1; j /= 2) { env.pass(this.jump, this.jf.b, { uT: this.jf.a.tex, uJ: j }); this.jf.swap(); }
    env.pass(this.dist, this.df, { uT: this.jf.a.tex });
    for (let i = LEVELS - 1; i >= 0; i--) {
      env.pass(this.cas, i ? this.cc.b : this.c1, { uScene: this.sc.tex, uDist: this.df.tex, uUp: this.cc.a.tex, uPrev: this.c0.tex, uR: R, uI: i, uTop: LEVELS - 1 }); this.cc.swap();
    }
    const c = this.c0; this.c0 = this.c1; this.c1 = c;
    env.pass(this.show, this.hdr, { ...S, uR: [w, h], uQ: R, uGI: this.c0.all[0], uDir: this.c0.all[1], uPaint: this.pt.a.tex, uNoise: this.noise });
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr, 1.6), uR: [w, h] });
  }
}
