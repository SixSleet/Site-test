import { HEAD, COMMON, Env, clamp } from './gl.js';

// How fast is this graphics chip, really? Names lie, so time a known amount of
// arithmetic. Returns roughly teraflops, or 0 when the answer is not usable.
export async function measure(G) {
  const gl = G.gl, env = new Env(G, {});
  try {
    const n = 256, prog = env.program(HEAD + `uniform int uN; uniform float uS; out vec4 o; void main(){ vec4 v=vec4(gl_FragCoord.xy*.01,uS,1.),w=v.wzyx; for(int i=0;i<uN;i++){ v=v*.7+w.yzwx*.31+.01; w=w*.6+v.zwxy*.39-.02; v=v*w.wxyz*.2+v*.8; w=w-v*.13+w.zxyw*.05; } o=v+w; }`);
    const to = env.target(n, n, 'rgba8'), px = new Uint8Array(4); await env.ready();
    const run = (k) => { const t = performance.now(); env.pass(prog, to, { uN: k, uS: Math.random() }); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
    const start = performance.now(), idle = (run(1), run(1), Math.min(run(1), run(1)));
    let k = 64, ms = 0;
    while (performance.now() - start < 140) { ms = run(k) - idle; if (ms > 6) break; k = Math.min(16384, k * (ms < 1.5 ? 4 : 2)); if (k === 16384 && ms > 0.5 && performance.now() - start > 60) break; }
    if (!(ms > 0.4)) return 0;
    ms = Math.min(ms, run(k) - idle, run(k) - idle); // chips take a moment to wake up
    return n * n * k * 52 / Math.max(ms, 0.2) / 1e9;
  } catch { return 0; } finally { env.dispose(); }
}

// Pieces draw at whatever size the hardware can hold; this brings the picture to
// the size of the screen. Edges are found first and filtered along their own
// direction (after AMD's FSR 1), then sharpened where there is room to.
export class Screen {
  constructor(G) {
    const env = this.env = new Env(G, {}); this.G = G;
    this.up = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uIn,uOut; out vec4 o;
      vec3 F(ivec2 p){ return texelFetch(uT,clamp(p,ivec2(0),ivec2(uIn)-1),0).rgb; } float L(vec3 c){ return c.b*.5+c.r*.5+c.g; }
      void S(inout vec2 d,inout float n,float w,float a,float b,float c,float e,float f){ float x=e-b,y=f-a; d+=vec2(x,y)*w; float lx=clamp(abs(x)/(max(abs(e-c),abs(c-b))+1e-5),0.,1.),ly=clamp(abs(y)/(max(abs(f-c),abs(c-a))+1e-5),0.,1.); n+=(lx*lx+ly*ly)*w; }
      vec3 aC=vec3(0.); float aW=0.;
      void T(vec2 q,vec2 d,vec2 l,float lob,float clp,vec3 c){ vec2 v=vec2(dot(q,d),dot(q,vec2(-d.y,d.x)))*l; float r=min(dot(v,v),clp); float b=.4*r-1.,a=lob*r-1.; float w=(1.5625*b*b-.5625)*a*a; aC+=c*w; aW+=w; }
      void main(){ vec2 p=gl_FragCoord.xy*uIn/uOut-.5,g=floor(p); p-=g; ivec2 i=ivec2(g);
        vec3 b=F(i+ivec2(0,-1)),c=F(i+ivec2(1,-1)),e=F(i+ivec2(-1,0)),f=F(i),G=F(i+ivec2(1,0)),h=F(i+ivec2(2,0)),I=F(i+ivec2(-1,1)),j=F(i+ivec2(0,1)),k=F(i+ivec2(1,1)),l=F(i+ivec2(2,1)),n=F(i+ivec2(0,2)),q=F(i+ivec2(1,2));
        float fl=L(f),gl=L(G),jl=L(j),kl=L(k); vec2 d=vec2(0.); float len=0.;
        S(d,len,(1.-p.x)*(1.-p.y),L(b),L(e),fl,gl,jl); S(d,len,p.x*(1.-p.y),L(c),fl,gl,L(h),kl); S(d,len,(1.-p.x)*p.y,fl,L(I),jl,kl,L(n)); S(d,len,p.x*p.y,gl,jl,kl,L(l),L(q));
        float r=dot(d,d); d=r<3e-5?vec2(1.,0.):d*inversesqrt(r); len*=.5; len*=len; float st=1./max(abs(d.x),abs(d.y)); vec2 l2=vec2(1.+(st-1.)*len,1.-.5*len); float lob=.5-.29*len,clp=1./lob;
        T(vec2(0,-1)-p,d,l2,lob,clp,b); T(vec2(1,-1)-p,d,l2,lob,clp,c); T(vec2(-1,1)-p,d,l2,lob,clp,I); T(vec2(0,1)-p,d,l2,lob,clp,j); T(-p,d,l2,lob,clp,f); T(vec2(-1,0)-p,d,l2,lob,clp,e); T(vec2(1,1)-p,d,l2,lob,clp,k); T(vec2(2,1)-p,d,l2,lob,clp,l); T(vec2(2,0)-p,d,l2,lob,clp,h); T(vec2(1,0)-p,d,l2,lob,clp,G); T(vec2(1,2)-p,d,l2,lob,clp,q); T(vec2(0,2)-p,d,l2,lob,clp,n);
        o=vec4(clamp(aC/aW,min(min(f,G),min(j,k)),max(max(f,G),max(j,k))),1.); }`);
    this.sharp = env.program(HEAD + COMMON + `uniform sampler2D uT; uniform vec2 uOut; uniform float uK; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uOut,d=1./uOut; vec3 e=texture(uT,u).rgb,b=texture(uT,u-vec2(0.,d.y)).rgb,h=texture(uT,u+vec2(0.,d.y)).rgb,a=texture(uT,u-vec2(d.x,0.)).rgb,f=texture(uT,u+vec2(d.x,0.)).rgb;
        vec3 mn=min(min(b,h),min(a,f)),mx=max(max(b,h),max(a,f)); vec3 lo=min(mn,e)/(4.*mx+1e-4),hi=(1.-max(mx,e))/(4.*mn-4.-1e-4); vec3 l3=max(-lo,hi); float w=max(-.1875,min(max(l3.r,max(l3.g,l3.b)),0.))*uK; o=vec4((w*(b+h+a+f)+e)/(4.*w+1.)+(hash12(gl_FragCoord.xy)-.5)/255.,1.); }`);
  }
  // in: size pieces draw at. out: size of the canvas.
  size(iw, ih, ow, oh) {
    if (this.k === [iw, ih, ow, oh].join()) return; this.k = [iw, ih, ow, oh].join();
    this.env.free(this.a, this.b); this.a = this.b = null; this.in = [iw, ih]; this.out = [ow, oh]; this.grow = ow > iw * 1.02;
    if (iw !== ow || ih !== oh) this.a = this.env.target(iw, ih, 'rgba8'); if (this.grow) this.b = this.env.target(ow, oh, 'rgba8');
    this.G.screen = this.a;
  }
  show() {
    if (!this.a) return; const { env, G } = this; let s = this.a; G.screen = null;
    if (this.grow) { env.pass(this.up, this.b, { uT: s.tex, uIn: this.in, uOut: this.out }); s = this.b; }
    env.pass(this.sharp, null, { uT: s.tex, uOut: this.out, uK: this.grow ? 0.75 : 0.35 }); G.screen = this.a;
  }
}
