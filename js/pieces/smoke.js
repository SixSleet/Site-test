import { HEAD, COMMON, Bloom, V, clamp, ease, lerp } from '../gl.js';

// Smoke is thin sheets. Where a sheet turns its edge to the eye it looks dense and
// bright, so the folds draw themselves. Each veil here is a row of threads fed in at
// the bottom and carried by the air; nothing but their crowding decides the brightness.
const R = 5, MINE = 4; // four veils of its own, and one that is yours
const F = HEAD + COMMON + `uniform vec2 uPx; uniform float uAsp,uDt; out vec4 o; \n#define UV (gl_FragCoord.xy*uPx)
`;
// Eddies that close on themselves: the curl of a tiling noise, so the air never piles up anywhere.
const EDDY = HEAD + COMMON + `uniform float uZ,uN; out vec4 o;
vec3 g(vec3 i,float s){ i=mod(i,4.); return normalize(hash32(vec2(i.x+i.y*7.+i.z*41.,s))*2.-1.+1e-3); }
float n(vec3 p,float s){ vec3 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.); float r=0.; for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,k>>2),w=mix(1.-u,u,c); r+=w.x*w.y*w.z*dot(g(i+c,s),f-c); } return r; }
vec3 P(vec3 p){ return vec3(n(p,1.),n(p+1.7,2.),n(p+3.1,3.)); }
void main(){ vec3 p=vec3(gl_FragCoord.xy/uN,uZ)*4.; const float e=.02; vec3 x=(P(p+vec3(e,0.,0.))-P(p-vec3(e,0.,0.)))/(2.*e),y=(P(p+vec3(0.,e,0.))-P(p-vec3(0.,e,0.)))/(2.*e),z=(P(p+vec3(0.,0.,e))-P(p-vec3(0.,0.,e)))/(2.*e); o=vec4(clamp(vec3(y.z-z.y,z.x-x.z,x.y-y.x)*.36,-1.,1.)*.5+.5,1.); }`;

export default class Smoke {
  constructor(env) {
    const T = env.tier, b = env.boost; this.env = env; this.maxPixels = [0.6e6, 1.5e6, 3.2e6][T]; this.gs = [80, 112, 176][T]; this.it = [10, 14, 20][T];
    this.S = [56, Math.round(124 * Math.sqrt(clamp(b, 0.7, 2))), Math.round(300 * Math.sqrt(clamp(b, 0.7, 1.8)))][T]; this.M = [320, 600, 760][T]; this.life = 12; this.W = this.S * R;
    this.advV = env.program(F + `uniform sampler2D uV; void main(){ vec2 u=UV,v=texture(uV,u).xy,n=texture(uV,u-v*uDt*vec2(1./uAsp,1.)).xy; vec2 e=min(u,1.-u); o=vec4(n*exp(-.55*uDt)*smoothstep(0.,.012,min(e.x,e.y)),0.,1.); }`);
    this.add = env.program(F + `uniform sampler2D uS; uniform vec4 uSeg,uC; uniform float uRad; void main(){ vec2 p=UV*vec2(uAsp,1.),a=uSeg.xy,e=uSeg.zw-a; float t=clamp(dot(p-a,e)/max(dot(e,e),1e-8),0.,1.); vec2 d=p-a-e*t,v=texture(uS,UV).xy; /* z = 0 pushes, z = 1 carries the air along at the hand's own speed */ o=vec4(v+(uC.xy-v*uC.z)*uC.w*exp(-dot(d,d)/(uRad*uRad)),0.,1.); }`);
    this.div = env.program(F + `uniform sampler2D uV; void main(){ vec2 u=UV; o=vec4(.5*(texture(uV,u+vec2(uPx.x,0.)).x-texture(uV,u-vec2(uPx.x,0.)).x+texture(uV,u+vec2(0.,uPx.y)).y-texture(uV,u-vec2(0.,uPx.y)).y),0.,0.,1.); }`);
    this.jac = env.program(F + `uniform sampler2D uP,uW; void main(){ vec2 u=UV; o=vec4((texture(uP,u+vec2(uPx.x,0.)).x+texture(uP,u-vec2(uPx.x,0.)).x+texture(uP,u+vec2(0.,uPx.y)).x+texture(uP,u-vec2(0.,uPx.y)).x-texture(uW,u).x)*.25,0.,0.,1.); }`);
    this.sub = env.program(F + `uniform sampler2D uV,uP; void main(){ vec2 u=UV; o=vec4(texture(uV,u).xy-.5*vec2(texture(uP,u+vec2(uPx.x,0.)).x-texture(uP,u-vec2(uPx.x,0.)).x,texture(uP,u+vec2(0.,uPx.y)).x-texture(uP,u-vec2(0.,uPx.y)).x),0.,1.); }`);
    // Row r of the state is everything let go at one moment. Rows are reused in a ring.
    this.move = env.program(HEAD + COMMON + `uniform sampler2D uP,uV; uniform sampler3D uAir; uniform float uAsp,uDt,uT,uS,uM,uLife,uHead,uNew,uFrac,uZ; uniform vec4 uE[${R}],uG[${R}]; uniform vec2 uGo; out vec4 o;
      vec3 wind(vec3 p,float age,int r){ float a=smoothstep(.0,2.2,age),b=smoothstep(.5,3.6,age),c=smoothstep(1.6,6.5,age); vec3 q=p/uZ+vec3(0.,-uT*.088,uT*.010);
        return (vec3(0.,.122,0.)+(textureLod(uAir,q*.45,0.).xyz*2.-1.)*.27*a+(textureLod(uAir,q*1.15+.37,0.).xyz*2.-1.)*.200*b+(textureLod(uAir,q*2.9+.71,0.).xyz*2.-1.)*.095*c)*uZ+vec3(textureLod(uV,p.xy/vec2(uAsp,1.),0.).xy,0.)+vec3(p.x-uE[r].x,0.,p.z-uG[r].y)*(.27*smoothstep(.2,1.2,age)*smoothstep(5.,2.2,age)*float(r<${MINE})); }
      void main(){ ivec2 g=ivec2(gl_FragCoord.xy); float row=float(g.y),back=mod(uHead-row+uM,uM),age=back/uM*uLife; int r=g.x/int(uS); float s=(float(g.x%int(uS))+.5)/uS-.5; vec4 p=texelFetch(uP,g,0);
        if(back<uNew){ vec4 e=uE[r],d=uG[r]; float f=(back+uFrac)*uLife/uM; vec3 u=vec3(cos(d.x),sin(d.x)*d.w,sin(d.x)*.6+d.w*.6); p=vec4(vec3(e.xy,d.y)+u*s*e.z,e.w*mix(.22,2.,smoothstep(.28,.72,textureLod(uAir,vec3(s*1.6+d.y,uT*.16,float(r)*.37),0.).x))); if(r==${MINE})p.xy-=uGo*f; p.xyz+=wind(p.xyz,0.,r)*f; }
        else if(p.w>0.){ vec3 h=p.xyz+wind(p.xyz,age,r)*uDt*.5; p.xyz+=wind(h,age,r)*uDt; }
        o=p; }`);
    this.thread = env.program(HEAD + `in vec3 vC; out vec4 o; void main(){ o=vec4(vC,1.); }`, HEAD + `uniform sampler2D uP; uniform float uAsp,uS,uM,uHead,uLife,uTan,uGain,uTurn,uZ; uniform int uRib; uniform vec2 uR,uJit; uniform vec4 uLamp[3]; uniform vec3 uTint[3]; out vec3 vC;
      vec4 eye(vec3 p){ p-=vec3(uAsp*.5,.5,0.); float c=cos(uTurn),s=sin(uTurn); p=vec3(c*p.x+s*p.z,p.y,c*p.z-s*p.x); float w=1.9-p.z; return vec4(p.x/uTan*uR.y/uR.x,p.y/uTan,0.,w); }
      void main(){ int S=int(uS),n=gl_VertexID>>1,x=n%S+uRib*S,k=n/S,e=gl_VertexID&1,M=int(uM),h=int(uHead); vec4 a=texelFetch(uP,ivec2(x,(h-k+M)%M),0),b=texelFetch(uP,ivec2(x,(h-k-1+M*2)%M),0); gl_Position=vec4(3.,3.,0.,1.); vC=vec3(0.); if(a.w<=0.||b.w<=0.)return; vec4 f0=texelFetch(uP,ivec2(x,(h-max(k-1,0)+M)%M),0),f1=texelFetch(uP,ivec2(x,(h-min(k+2,M-1)+M*2)%M),0); if(distance(a.xyz,b.xyz)>.040*uZ)return; vec3 p=e==0?a.xyz:b.xyz,l0=(e==0?f0.xyz:a.xyz)-p,l1=p-(e==0?b.xyz:f1.xyz); float s0=length(l0),s1=length(l1),whole=smoothstep(.040*uZ,.012*uZ,max(s0,s1))*smoothstep(.45,.93,dot(l0,l1)/(s0*s1+1e-9)); /* fades out where the thread is torn */
        vec4 A=eye(a.xyz),B=eye(b.xyz); vec2 l=abs(A.xy/A.w-B.xy/B.w)*uR*.5; float px=max(l.x,l.y); vec4 q=e==0?A:B; float age=(float(k+e))/uM; q.xy+=uJit*q.w; gl_Position=q;
        vec3 c=vec3(0.); for(int i=0;i<3;i++){ vec3 d=uLamp[i].xyz-p; c+=uTint[i]*uLamp[i].w/(.05+dot(d,d)); }
        float s=abs((float(x%int(uS))+.5)/uS*2.-1.); int Q=${[2, 3, 3][T]},x0=x-x%Q; float fit=0.; if(x0+Q<S*(uRib+1)){ vec3 i0=texelFetch(uP,ivec2(x0+Q,(h-k+M)%M),0).xyz-texelFetch(uP,ivec2(x0,(h-k+M)%M),0).xyz,i1=texelFetch(uP,ivec2(x0+Q,(h-k-Q+M*2)%M),0).xyz-texelFetch(uP,ivec2(x0,(h-k-Q+M*2)%M),0).xyz; fit=smoothstep(.055*uZ,.018*uZ,max(length(i0),length(i1)))*smoothstep(.55,.92,dot(i0,i1)/(length(i0)*length(i1)+1e-7)); } vC=c*a.w*uGain*whole*(1.-.62*fit)/max(px,1.)*smoothstep(0.,.035,age)*pow(1.-age,1.05)*(1.-pow(s,8.)); }`);
    // The body of the veil: a coarse mesh of the same sheet, as dense as the sheet looks from here.
    this.veil = env.program(HEAD + `in vec4 vC; out vec4 o; void main(){ o=vec4(clamp(vC.rgb,0.,40.)*clamp(vC.a,0.,60.),1.); }`, HEAD + `uniform sampler2D uP; uniform float uAsp,uS,uM,uHead,uLife,uTan,uGain,uTurn,uZ; uniform int uRib; uniform vec2 uR,uJit; uniform vec4 uLamp[3]; uniform vec3 uTint[3]; out vec4 vC; const int Q=${[2, 3, 3][T]};
      vec4 eye(vec3 p){ p-=vec3(uAsp*.5,.5,0.); float c=cos(uTurn),s=sin(uTurn); p=vec3(c*p.x+s*p.z,p.y,c*p.z-s*p.x); float w=1.9-p.z; return vec4(p.x/uTan*uR.y/uR.x,p.y/uTan,0.,w); }
      vec4 at(int x,int k){ int M=int(uM),S=int(uS); return texelFetch(uP,ivec2(clamp(x,0,S-1)+uRib*S,(int(uHead)-clamp(k,0,M-1)+M*2)%M),0); }
      float flat4(vec4 a,vec4 b,vec4 c,vec4 d){ if(min(min(a.w,b.w),min(c.w,d.w))<=0.)return 0.; vec3 i0=b.xyz-a.xyz,i1=d.xyz-c.xyz,j0=c.xyz-a.xyz,j1=d.xyz-b.xyz; float w0=length(i0),w1=length(i1),h0=length(j0),h1=length(j1); return smoothstep(.055*uZ,.018*uZ,max(max(w0,w1),max(h0,h1)))*smoothstep(.55,.92,dot(i0,i1)/(w0*w1+1e-7))*smoothstep(.55,.92,dot(j0,j1)/(h0*h1+1e-7)); }
      void main(){ int S=int(uS),M=int(uM),c=(S-1)/Q,n=gl_VertexID/6,v=gl_VertexID%6; ivec2 z=ivec2(v==1||v==2||v==4?1:0,v==2||v==4||v==5?1:0); int x=min((n%c+z.x)*Q,S-1),k=(n/c+z.y)*Q; gl_Position=vec4(3.,3.,0.,1.); vC=vec4(0.);
        /* a corner is only as good as the worst of the four quads around it, so the mesh fades out where the sheet is torn */
        vec4 N[9]; for(int i=0;i<9;i++)N[i]=at(x+(i%3-1)*Q,k+(i/3-1)*Q); float fit=1.; for(int i=0;i<4;i++){ int m=i+i/2; float f=flat4(N[m],N[m+1],N[m+3],N[m+4]); if(f<=0.&&i==(1-z.x)+(1-z.y)*2)return; fit=min(fit,f); }
        vec4 P=N[4],x0=N[3],x1=N[5],y0=N[1],y1=N[7]; if(x0.w<=0.)x0=P; if(x1.w<=0.)x1=P; if(y0.w<=0.)y0=P; if(y1.w<=0.)y1=P; vec4 a=eye(x0.xyz),b=eye(x1.xyz),d=eye(y0.xyz),e=eye(y1.xyz),q=eye(P.xyz); vec2 u=(b.xy/b.w-a.xy/a.w)*uR*.5,w=(e.xy/e.w-d.xy/d.w)*uR*.5; float cells=float(min(x+Q,S-1)-max(x-Q,0))*float(min(k+Q,M-1)-max(k-Q,0)),area=abs(u.x*w.y-u.y*w.x)/cells;
        float age=float(k)/uM; vec3 l=vec3(0.); for(int i=0;i<3;i++){ vec3 r=uLamp[i].xyz-P.xyz; l+=uTint[i]*uLamp[i].w/(.05+dot(r,r)); } float s=abs(float(x)/float(S-1)*2.-1.); gl_Position=q; gl_Position.xy+=uJit*q.w; vC=vec4(l*P.w*uGain*fit*smoothstep(0.,.035,age)*pow(1.-age,1.05)*(1.-pow(s,8.)),1./(area+.05)); }`);
    this.mix = env.program(HEAD + `uniform sampler2D uOld,uNew; uniform float uA; out vec4 o; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); o=mix(sane(texelFetch(uOld,p,0),400.),sane(texelFetch(uNew,p,0),400.),uA); }`);
    this.show = env.program(HEAD + COMMON + `uniform sampler2D uT,uB,uNoise; uniform vec2 uR; uniform float uAsp,uTime; uniform vec4 uLamp[3]; uniform vec3 uTint[3]; out vec4 o; vec3 film(vec3 c){ float m=max(c.r,max(c.g,c.b)); return mix(aces(c),c/max(m,1e-4)*aces(vec3(m)).x,.72); }
      void main(){ vec2 u=gl_FragCoord.xy/uR,p=u*vec2(uAsp,1.); vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.11; float g=texture(uNoise,p*.5+vec2(uTime*.004,-uTime*.007)).r*.6+texture(uNoise,p*1.3-vec2(uTime*.006,uTime*.01)).g*.4;
        for(int i=0;i<3;i++){ vec2 d=uLamp[i].xy-p; c+=uTint[i]*uLamp[i].w*(.0042+.010*g)/(.16+dot(d,d)); } vec2 v=u-.5; c*=1.-dot(v,v)*.7; o=vec4(dither(toSRGB(film(c)),gl_FragCoord.xy),1.); }`);
    this.air = env.volume(T ? 64 : 32, env.program(EDDY)); this.noise = env.noise(256, 4, 6, 51); this.bloom = new Bloom(env, 6);
    this.p = env.pair(this.W, this.M, 'rgba32', { filter: 'nearest' }); this.head = 0; this.acc = 0; this.n = 0; this.pour = 0; this.time = 0; this.ang = 0; this.mine = 0; this.go = [0, 0];
  }
  resize(w, h) {
    const { env } = this, a = w / h; env.free(this.hdr, this.sum); this.hdr = env.target(w, h, 'rgba16'); this.sum = env.pair(w, h, 'rgba16', { filter: 'linear' }); this.bloom.resize(w, h); this.fresh = true;
    if (this.vel && Math.abs(a - this.asp) < 0.02) { this.asp = a; return; } this.asp = a; this.z = lerp(1, 1.5, clamp((a - 0.7) / 0.8, 0, 1)); this.life = 12 / Math.sqrt(this.z);
    const [gw, gh] = a > 1 ? [this.gs, Math.round(this.gs / a)] : [Math.round(this.gs * a), this.gs]; env.free(this.vel, this.pr, this.wk); this.vel = env.pair(gw, gh, 'rgba16'); this.pr = env.pair(gw, gh, 'rgba16'); this.wk = env.target(gw, gh, 'rgba16');
  }
  *start() { for (let i = 0; i < 230; i++) { this.simulate(1 / 26, null); if (i % 10 === 9) yield; } }
  push(seg, v, r) { this.env.pass(this.add, this.vel.b, { uPx: [1 / this.vel.w, 1 / this.vel.h], uAsp: this.asp, uS: this.vel.a.tex, uSeg: seg, uC: v, uRad: r }); this.vel.swap(); }
  simulate(dt, own) {
    const { env } = this, A = this.asp, nar = A < 0.8, P = [1 / this.vel.w, 1 / this.vel.h], B = { uPx: P, uAsp: A, uDt: dt }; this.time += dt; const t = this.time;
    env.pass(this.advV, this.vel.b, { ...B, uV: this.vel.a.tex }); this.vel.swap(); env.pass(this.div, this.wk, { ...B, uV: this.vel.a.tex });
    for (let i = 0; i < this.it; i++) { env.pass(this.jac, this.pr.b, { ...B, uP: this.pr.a.tex, uW: this.wk.tex }); this.pr.swap(); } env.pass(this.sub, this.vel.b, { ...B, uV: this.vel.a.tex, uP: this.pr.a.tex }); this.vel.swap();
    this.acc += dt / this.life * this.M; const born = Math.min(Math.floor(this.acc), this.M >> 2); this.acc -= Math.floor(this.acc); this.head = (this.head + born) % this.M;
    // emitters: x, y, width, strength, then angle, depth, unused, tilt
    const E = [], G = [], X = nar ? [0.28, 0.74, 0.5, 0.5] : [0.36, 0.64, 0.15, 0.86], wd = nar ? 0.07 : 0.078 * this.z;
    for (let i = 0; i < MINE; i++) { E.push(A * X[i] + 0.05 * Math.sin(t * 0.31 + i * 2.1), -0.08, wd * (0.85 + 0.3 * Math.sin(t * 0.23 + i)), nar && i === 3 ? 0 : i > 1 ? 0.8 : 1); G.push(t * (0.21 + 0.06 * i) * (i % 2 ? -1 : 1) + i * 1.9, (i - 1.5) * 0.10, 0, 0); }
    E.push(...(own || [0, 0, 0.1, 0])); G.push(this.ang, 0, 0, 1);
    env.pass(this.move, this.p.b, { uP: this.p.a.tex, uV: this.vel.a.tex, uAir: this.air, uAsp: A, uDt: dt, uT: t, uS: this.S, uM: this.M, uLife: this.life, uHead: this.head, uNew: born, uFrac: this.acc, uZ: this.z, uGo: this.go, uE: E, uG: G }); this.p.swap();
  }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, A = this.asp, X = input.x * A, Y = input.y;
    if (dt > 0) {
      const mv = Math.hypot(input.dx * A, input.dy); if (input.present && mv > 0) { const vx = input.dx * A / dt, vy = input.dy / dt, k = 0.45 * Math.min(1, 1.7 / Math.hypot(vx, vy, 1e-6)); this.push([X - input.dx * A, Y - input.dy, X, Y], [vx * k, vy * k, 1, 1 - Math.exp(-dt * 12)], 0.075); if (mv > 0.002) this.ang = Math.atan2(input.dx * A, -input.dy); }
      for (const p of input.taps) { for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, x = p.x * A + Math.cos(a) * 0.06, y = p.y + Math.sin(a) * 0.06; this.push([x, y, x, y], [Math.cos(a) * 1.1, Math.sin(a) * 1.1, 0, 1], 0.05); } this.burst = [p.x * A, p.y, 0.35]; sound.hit(p.x); }
      this.pour = lerp(this.pour, input.down ? 1 : 0, ease(input.down ? 8 : 3, dt)); if (this.burst) { this.burst[2] -= dt; if (this.burst[2] < 0) this.burst = null; }
      if (this.burst || input.down) this.mine = this.life; else this.mine -= dt; this.go = !this.burst && input.down && this.pour > 0.5 ? [input.dx * A / dt, input.dy / dt] : [0, 0];
      const own = this.burst ? [this.burst[0], this.burst[1], 0.16, 1.1] : input.down ? [X, Y, 0.13, (1.2 + 2 * Math.min(1, Math.hypot(...this.go))) * this.pour] : null;
      sound.level = clamp(mv * 12, 0, 1); this.simulate(Math.min(dt, 1 / 24), own);
    }
    const nar = A < 0.8, veils = nar ? 3 : 4, lamps = [A * (nar ? -0.12 : 0.10), 0.80 + 0.06 * Math.sin(t * 0.19), 0.30, 0.50, A * (nar ? 1.12 : 0.92), 0.62 + 0.08 * Math.cos(t * 0.16), 0.28, 0.46, A * 0.5, -0.10, 0.25, 0.17], tints = [0.03, 0.40, 1.0, 1.0, 0.06, 0.32, 1.0, 0.36, 0.05];
    const i = this.n++ % 8, H = (n, b) => { let f = 1, r = 0; while (n > 0) { f /= b; r += f * (n % b); n = Math.floor(n / b); } return r; }, jit = [(H(i + 1, 2) - 0.5) * 2 / w, (H(i + 1, 3) - 0.5) * 2 / h];
    env.bind(this.hdr); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); env.blend('add');
    const K = { uP: this.p.a.tex, uAsp: A, uS: this.S, uM: this.M, uHead: this.head, uLife: this.life, uTan: 0.5 / 1.9 * 0.96, uGain: 0.40 * (h / 900) ** 2 * (200 / this.S) * (640 / this.M), uTurn: 0.30 * Math.sin(t * 0.11), uZ: this.z, uR: [w, h], uJit: jit, uLamp: lamps, uTint: tints }, Q = env.tier ? 3 : 2, quads = Math.floor((this.S - 1) / Q) * Math.floor((this.M - 1) / Q); const each = (p, g, mode, n) => { p.use({ ...K, uGain: K.uGain * g }); for (let i = 0; i < R; i++) if (i === MINE ? this.mine > 0 : i < veils) { gl.uniform1i(p.u.uRib.loc, i); gl.drawArrays(mode, 0, n); } };
    each(this.veil, 0.62, gl.TRIANGLES, quads * 6); each(this.thread, 1, gl.LINES, this.S * (this.M - 1) * 2); env.blend(null);
    env.pass(this.mix, this.sum.b, { uOld: this.sum.a.tex, uNew: this.hdr.tex, uA: this.fresh ? 1 : 0.4 }); this.sum.swap(); this.fresh = false;
    env.pass(this.show, null, { uT: this.sum.a.tex, uB: this.bloom.run(this.sum.a), uNoise: this.noise, uR: [w, h], uAsp: A, uTime: t, uLamp: lamps, uTint: tints });
  }
}
