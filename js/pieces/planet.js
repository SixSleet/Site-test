import { HEAD, COMMON, STARS, Bloom, V, clamp, ease, lerp } from '../gl.js';

// The world is computed once, in great detail, into three maps wrapped around the
// globe. Each frame then only has to light it: ground, sea, clouds, cities, air.
const N3 = `
uvec3 pcg(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v; }
vec3 h3(vec3 p){ return vec3(pcg(uvec3(ivec3(p)+4096)))/4294967295.; }
float gn(vec3 p){ vec3 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.); float r=0.; for(int k=0;k<8;k++){ vec3 c=vec3(k&1,(k>>1)&1,k>>2); vec3 w=mix(1.-u,u,c); r+=w.x*w.y*w.z*dot(h3(i+c)*2.-1.,f-c); } return r; }
float fbm(vec3 p,int n){ float a=.5,s=0.; for(int i=0;i<n;i++){ s+=a*gn(p); p=p.yzx*2.03+vec3(1.7,9.2,3.1); a*=.52; } return s; }
float rid(vec3 p,int n){ float a=.5,s=0.,w=1.; for(int i=0;i<n;i++){ float r=1.-abs(gn(p))*2.1; r*=r*w; w=clamp(r*1.6,0.,1.); s+=a*r; p=p.zxy*2.07+vec3(3.1,1.3,7.7); a*=.5; } return s; }
vec3 dirOf(vec2 u){ float a=(u.x-.5)*6.2831853,b=(u.y-.5)*3.14159265; return vec3(cos(b)*cos(a),sin(b),cos(b)*sin(a)); }
vec3 turn(vec3 p,vec3 k,float a){ float c=cos(a),s=sin(a); return p*c+cross(k,p)*s+k*dot(k,p)*(1.-c); }
`;
const LAND = `
float land(vec3 p,int n){ vec3 w=vec3(fbm(p*1.7+11.,4),fbm(p*1.7+23.,4),fbm(p*1.7+37.,4)); vec3 q=p*1.25+w*.85+vec3(2.3,.4,5.1); float c=fbm(q,n)+.10*fbm(p*7.+w*2.,n-2)-.015; float m=smoothstep(.0,.16,c); 
  float r=rid(p*3.4+w*1.6,n); return c+m*r*r*.30*smoothstep(-.05,.18,fbm(p*2.2+51.,3)+.06); }`;
const GROUND = HEAD + COMMON + N3 + LAND + `
uniform vec2 uS; layout(location=0) out vec4 o; layout(location=1) out vec4 oB;
void main(){ vec2 u=gl_FragCoord.xy/uS; vec3 p=dirOf(u); float h=land(p,9); vec3 E=normalize(cross(vec3(0.,1.,0.),p)+vec3(1e-5,0.,0.)),N=cross(p,E); float e=.0022; float hx=land(normalize(p+E*e),9)-h,hy=land(normalize(p+N*e),9)-h;
  float lat=abs(p.y),wet=fbm(p*2.6+71.,6)*1.25+.60,warm=1.-lat*lat*1.25+.10*fbm(p*6.,4); wet+=.28*exp(-pow(lat/.16,2.))-.30*exp(-pow((lat-.40)/.14,2.));
  vec3 desert=mix(vec3(.42,.25,.115),vec3(.56,.39,.21),fbm(p*22.,4)+.5),grass=vec3(.105,.155,.040),wood=vec3(.020,.062,.018),tundra=vec3(.22,.20,.15),rock=vec3(.24,.20,.17),snow=vec3(.88,.92,.97);
  vec3 c=mix(desert,grass,smoothstep(.30,.52,wet)); c=mix(c,wood,smoothstep(.46,.70,wet)); c=mix(c,tundra,smoothstep(.42,.22,warm)); c*=.80+.55*(fbm(p*48.,5)+.5); c=mix(c,rock,smoothstep(.20,.36,h)*.8);
  float ice=smoothstep(.17,.09,warm+.10*fbm(p*14.,5)-h*.25); c=mix(c,snow,max(ice,smoothstep(.34,.43,h+(1.-warm)*.12)));
  float w=smoothstep(.004,-.004,h); vec3 deep=vec3(.002,.010,.040),shelf=vec3(.006,.105,.130); vec3 sea=mix(deep,shelf,exp(h*26.)); sea=mix(sea,snow*.9,ice*smoothstep(-.5,.0,fbm(p*30.,4)+.18)); c=mix(c,sea,w);
  // towns gather on low, wet, warm land and along coasts; roads string them together
  float pop=smoothstep(.02,.30,fbm(p*4.4+91.,5)+.12+.10*exp(-abs(h-.02)*40.))*smoothstep(.12,.42,warm)*smoothstep(.30,.42,wet)*(1.-w)*smoothstep(.30,.12,h);
  float city=0.; for(int k=0;k<3;k++){ float f=k==0?34.:k==1?90.:230.; vec3 q=p*f,i=floor(q); float m1=9.,m2=9.,br=0.; for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 g=i+vec3(x,y,z),r=h3(g+float(k)*77.); float d=length(g+r-q); if(d<m1){ m2=m1; m1=d; br=r.x; } else m2=min(m2,d); }
    float core=exp(-m1*m1*(k==0?46.:26.))*pow(br,k==0?2.:1.)*1.7; float road=exp(-(m2-m1)*(k==0?46.:30.))*(k==0?.34:.20); city+=(core+road)*(k==0?1.:k==1?.62:.45); }
  city*=pop; oB=vec4(clamp(vec2(hx,hy)/e*.10+.5,0.,1.),clamp(city*.7,0.,1.),clamp(h*1.5+.5,0.,1.)); o=vec4(sqrt(clamp(c,0.,1.)),w*(1.-ice)); }`;
const SKYMAP = HEAD + COMMON + N3 + `
uniform vec2 uS; out vec4 o;
void main(){ vec3 p=dirOf(gl_FragCoord.xy/uS),q=p; float eye=0.,st=0.;
  for(int i=0;i<18;i++){ vec3 r=h3(vec3(i,7.,3.)); float s=i<5?-1.:1.; float la=i<5?mix(.12,.34,r.x)*(i%2==0?1.:-1.):mix(.42,.82,r.x)*(i%2==0?1.:-1.),lo=r.y*6.2831853; vec3 c=vec3(sqrt(1.-la*la)*cos(lo),la,sqrt(1.-la*la)*sin(lo)); float R=i<5?.085+.05*r.z:.16+.16*r.z; float d=length(p-c)/R; 
    float a=(i<5?7.5:4.6)*exp(-d*1.7)*(la>0.?1.:-1.); q=turn(q,c,a*smoothstep(3.6,1.6,d)); float g=smoothstep(2.2,.25,d); st=max(st,g*(i<5?1.:.62)); if(i<5)eye=max(eye,smoothstep(.10,.035,d)); }
  vec3 w=vec3(fbm(q*2.3+5.,6),fbm(q*2.3+15.,6),fbm(q*2.3+25.,6)); vec3 s=q*vec3(1.,1.75,1.); float n=fbm(s*2.5+w*1.7,10),m=fbm(s*8.5+w*3.4+3.,8),c=fbm(s*31.+w*6.,6); float la=abs(p.y);
  float band=.10*exp(-pow((la-.06)/.10,2.))+.13*exp(-pow((la-.72)/.22,2.))-.13*exp(-pow((la-.36)/.12,2.)); float d=n*.95+m*.42+c*.20+band+st*.17-.045;
  float D=smoothstep(.02,.50,d)*(1.-eye); float puff=smoothstep(.05,.32,fbm(s*52.+w*9.,5)+m*.7+band*.6)*smoothstep(-.18,.06,d)*.75; D=max(D,puff*(1.-D)*.8);
  float ci=smoothstep(.05,.46,fbm(vec3(q.x,q.y*2.6,q.z)*4.2+w*4.6+40.,8)+.10); o=vec4(D,ci*.42,clamp(d*1.25+.30,0.,1.),smoothstep(.34,.62,d+st*.22)); }`;
const AIR = `
const float H=.0046,X=1./H,TOP=1.040; const vec3 BR=vec3(.052,.122,.290)*1.15,BA=vec3(.010,.022,.001); const float BM=.030;
vec2 hit(vec3 o,vec3 d,float r){ float b=dot(o,d),q=b*b-dot(o,o)+r*r; if(q<0.)return vec2(1e9,-1e9); q=sqrt(q); return vec2(-b-q,-b+q); }
// how much air lies along a ray leaving height h at angle c (Chapman function, fitted)
float depth(float h,float c){ float q=sqrt(X+h),e=exp(-h); if(c>=0.)return q/(q*c+1.)*e; float x=sqrt(1.-c*c)*(X+h),x0=sqrt(x); return min(2.*x0*exp(min(X-x,40.))-q/(1.-q*c)*e,1e6); }
vec3 through(float h,float c){ return exp(-(BR+BA+BM*1.1)*depth(h,c)); }
vec3 air(vec3 o,vec3 d,float t0,float t1,vec3 L,int n,out vec3 T){ float mu=dot(d,L),pr=.0597*(1.+mu*mu),g=.78,pm=.0796*(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5); vec3 C=vec3(0.),od=vec3(0.); float st=(t1-t0)/float(n);
  for(int i=0;i<n;i++){ vec3 p=o+d*(t0+st*(float(i)+.5)); float r=length(p),h=(r-1.)*X,e=exp(-max(h,0.))*st*X; vec3 k=(BR+BA+BM*1.1)*e; vec3 S=through(max(h,0.),dot(p,L)/r); C+=exp(-od-k*.5)*S*(BR*pr+BM*pm)*e; C+=exp(-od)*BR*S*e*.012; od+=k; } T=exp(-od); return C*3.3; }
`;
const HITS = 4, SPARKS = 900;

export default class Planet {
  constructor(env) {
    this.env = env; const T = env.tier; this.maxPixels = [0.7e6, 1.9e6, 4.5e6][T]; this.map = [1024, env.boost > 1.6 ? 3072 : 2048, env.boost > 1.2 ? 4096 : 3072][T];
    this.map = Math.min(this.map, env.gl.getParameter(env.gl.MAX_TEXTURE_SIZE)); this.ground = env.program(GROUND); this.sky = env.program(SKYMAP);
    this.draw = env.program(HEAD + COMMON + AIR + `
      uniform sampler2D uA,uB,uC,uNoise; uniform vec2 uR,uOff; uniform vec3 uCam,uSun; uniform mat3 uView,uTurn; uniform float uF,uT,uDrift; uniform vec4 uHit[${HITS}]; uniform vec4 uAge; out vec4 o; ${STARS}
      vec2 uvOf(vec3 n){ return vec2(atan(n.z,n.x)/6.2831853+.5,asin(clamp(n.y,-1.,1.))/3.14159265+.5); }
      vec2 gx,gy; vec4 S(sampler2D s,vec2 u){ return textureGrad(s,vec2(u.x,clamp(u.y,.001,.999)),gx,gy); }
      vec3 glow(vec3 n,out float burn,out float push){ vec3 c=vec3(0.); burn=0.; push=0.; for(int i=0;i<${HITS};i++){ float a=uAge[i]; if(a<0.||a>60.)continue; float th=acos(clamp(dot(n,uHit[i].xyz),-1.,1.)),s=uHit[i].w; if(th>1.4*s)continue; vec3 q=cross(n,uHit[i].xyz); vec4 z=texture(uNoise,n.xy*9.+n.z*5.),y=texture(uNoise,n.zy*31.+z.rg*.2); 
          float fr=.62*s*(1.-exp(-a*.42)),wd=.012+.05*fr,ri=exp(-pow((th-fr*(.93+.14*z.r))/wd,2.))*exp(-a*.55); float rc=.060*s*(1.-exp(-a*5.))*(.8+.5*z.g); float mol=smoothstep(rc*1.15,rc*.55,th),crk=smoothstep(.10,.0,abs(y.r-.5))+smoothstep(.55,.8,y.g)*.5; float cool=exp(-a*.085);
          float bl=smoothstep(rc*5.5,rc,th); c+=mix(vec3(1.4,.20,.02),vec3(2.6,1.35,.42),cool*cool)*mol*(.35+2.4*crk+4.*exp(-a*1.2))*cool*2.2; c+=vec3(1.7,.42,.07)*bl*crk*exp(-a*.22)*.9*z.b; c+=mix(vec3(1.9,.62,.18),vec3(2.1,1.7,1.4),exp(-a*2.))*ri*(.5+z.r)*1.9; c+=vec3(3.,2.5,2.)*7.*exp(-a*5.)*exp(-th*th/(.0032*s*s)); burn=max(burn,bl*.9*exp(-a*.03)); push=max(push,smoothstep(fr*1.02,fr*.80,th)*exp(-a*.07)*min(1.,a*4.)); } return c; }
      vec3 aurora(vec3 ro,vec3 rd,float t0,float t1){ vec3 c=vec3(0.); float st=(t1-t0)/11.,j=hash12(gl_FragCoord.xy); for(int i=0;i<11;i++){ vec3 p=ro+rd*(t0+st*(float(i)+j)); float r=length(p); vec3 n=p/r; float h=(r-1.010)/.034; if(h<0.||h>1.)continue; float la=abs(n.y); if(la<.80)continue; float a=atan(n.z,n.x); vec2 k=n.xz*2.2; float w=texture(uNoise,k*.6+uT*.004).r-.5,v=texture(uNoise,k*1.9-uT*.007).g-.5; float ring=la-.915+w*.07+v*.022; float cur=exp(-ring*ring*9000.)+.55*exp(-pow(ring+.018+v*.02,2.)*14000.); float ray=.45+.9*texture(uNoise,vec2(a*3.2+w*2.,uT*.010+la*2.)).b; float night=smoothstep(.10,-.22,dot(n,uSun)); c+=mix(vec3(.10,1.25,.42),vec3(.55,.16,.95),smoothstep(.10,.75,h))*exp(-h*2.6)*smoothstep(0.,.07,h)*cur*ray*ray*night; } return c*st*62.; }
      void main(){ vec2 uv=(gl_FragCoord.xy*2.-uR)/min(uR.x,uR.y)-uOff; vec3 d=normalize(uView*vec3(uv*uF,1.)); float px=2.*uF/min(uR.x,uR.y); vec3 L=uSun; vec2 s=hit(uCam,d,1.),a=hit(uCam,d,TOP); bool on=s.x<1e8&&s.x>0.;
        float tc=max(-dot(uCam,d),0.); vec3 P=on?uCam+d*s.x:uCam+d*tc; vec3 n=normalize(P),m=n*uTurn; vec2 u=uvOf(m); gx=dFdx(u); gy=dFdy(u); gx.x=fract(gx.x+.5)-.5; gy.x=fract(gy.x+.5)-.5; float gm=max(length(gx),length(gy)); if(gm>.02){ gx*=.02/gm; gy*=.02/gm; }
        vec3 c=vec3(0.),T=vec3(1.),A=vec3(0.); float mu=dot(d,L); vec3 sunc=vec3(1.,.96,.90);
        if(on){ vec4 A0=S(uA,u),B0=S(uB,u); vec3 alb=A0.rgb*A0.rgb; float water=A0.a; vec3 E=normalize(cross(vec3(0.,1.,0.),m)+vec3(1e-5,0.,0.)),N=cross(m,E); vec2 sl=(B0.rg-.5)*2.; vec4 dn=texture(uNoise,u*vec2(90.,45.)),dw=texture(uNoise,u*vec2(260.,130.)+uT*.002); float near=smoothstep(.0016,.0003,gm); sl+=(vec2(dn.r,dn.g)-.5)*.16*near*(1.-water)*step(.52,B0.a); alb*=1.+(dn.b-.5)*.5*near*(1.-water);
          vec3 nm=normalize(m-(E*sl.x+N*sl.y)*2.3*(1.-water)); vec3 ng=uTurn*nm; float cs=dot(n,L); vec3 sun=through(0.,cs)*sunc*1.30;
          vec3 b0; float burn,push; vec3 fire=glow(m,burn,push); alb=mix(alb,vec3(.018,.014,.012),burn);
          vec2 cu=u+vec2(uDrift,0.); vec4 cl=S(uC,cu); vec3 lt=L*uTurn; vec2 sd=vec2(dot(lt,E)/max(cos(asin(m.y)),.15)/6.2831853,dot(lt,N)/3.14159265); float slant=1./max(cs+.10,.10); float sh=S(uC,cu+sd*.0042*min(slant,4.)).r; float c1=S(uC,cu+sd*.0016).b;
          // ground and sea in sunlight, under the shadow of the clouds
          float nl=max(dot(ng,L),0.); vec3 day=alb*sun*nl*(1.-.72*sh*(1.-push)); vec3 hv=normalize(L-d); vec3 wn=normalize(n+uTurn*(E*(dw.r-.5)+N*(dw.g-.5))*.012*near); float nh=max(dot(wn,hv),0.),fr=.02+.98*pow(1.-max(dot(hv,-d),0.),5.); day+=sun*water*(pow(nh,420.)*1.3+pow(nh,80.)*.26+pow(nh,14.)*.04)*(.25+fr*3.)*smoothstep(-.02,.1,cs)*(1.-sh*.85); 
          vec3 amb=vec3(.022,.038,.075)*smoothstep(-.12,.25,cs); day+=alb*amb*1.4;
          float night=smoothstep(.06,-.13,cs); vec3 town=mix(vec3(1.,.50,.17),vec3(1.,.80,.52),smoothstep(.3,.9,B0.b))*B0.b*B0.b*2.7*night*(1.-burn)*(.82+.18*sin(dn.r*60.+uT*1.3)); vec3 g=day+town+fire;
          // clouds: lit across their own slope, warm at the edge of night, glowing over towns
          float D=clamp(cl.r+(dn.b-.5)*.35*near*cl.r*(1.-cl.r)*4.,0.,1.)*(1.-push),ci=cl.g*(1.-push*.8); float rel=clamp(1.+(cl.b-c1)*7.*smoothstep(-.05,.2,cs),.35,1.7); vec3 csun=through(.35,cs+.035)*sunc*1.0; vec3 cc=vec3(.92)*csun*smoothstep(-.06,.5,cs+.07)*rel*(.72+.28*cl.b)+amb*1.7; cc+=S(uB,u).b*vec3(1.,.55,.22)*.22*night+vec3(.006,.009,.018)*night;
          float fl=0.; vec2 cell=floor(u*vec2(46.,23.)); float ha=hash12(cell),tt=uT*.32+ha*31.; float k=fract(tt),on2=step(.90,hash12(cell+floor(tt)*7.3)); fl=on2*(exp(-pow((k-.2)/.035,2.))+.6*exp(-pow((k-.34)/.05,2.))); vec2 fc=fract(u*vec2(46.,23.))-.5; cc+=vec3(.55,.68,1.4)*fl*exp(-dot(fc,fc)*16.)*cl.a*1.6*night; cc+=fire*.25;
          g=mix(g,cc,D*.96); g=mix(g,cc*1.05+.004,ci*(1.-D)*.75); vec3 Ta; A=air(uCam,d,max(a.x,0.),s.x,L,${[8, 12, 18][T]},Ta); c=g*Ta+A*mix(.52,1.,pow(1.-max(dot(n,-d),0.),2.5)); }
        else { vec3 st=stars(d,px); if(a.x<1e8&&a.y>0.){ A=air(uCam,d,max(a.x,0.),a.y,L,${[10, 16, 26][T]},T); } c=st*T*min(dot(T,vec3(.4)),1.)+A; c+=T*T*(smoothstep(.99982,.99990,mu)*vec3(90.,82.,70.)+vec3(1.,.86,.66)*(pow(max(mu,0.),9000.)*6.+pow(max(mu,0.),900.)*.45)); 
          float hh=(length(P)-1.)*X; c+=vec3(.05,.42,.16)*exp(-pow((hh-4.2)/.8,2.))*.035*smoothstep(.1,-.3,dot(n,L)); }
        float la=max(abs(normalize(uCam+d*max(a.x,0.)).y),abs(n.y)); if(a.x<1e8&&a.y>0.&&la>.70)c+=aurora(uCam,d,max(a.x,0.),on?s.x:a.y);
        o=vec4(min(c,vec3(120.)),1.); }`);
    // rock on its way in, and what it throws up
    this.spark = env.program(HEAD + `in vec3 vC; out vec4 o; void main(){ vec2 q=gl_PointCoord*2.-1.; float d=dot(q,q); if(d>1.)discard; o=vec4(vC*(exp(-d*4.)-.018),0.); }`, HEAD + COMMON + `
      uniform vec3 uCam; uniform mat3 uView,uTurn; uniform vec2 uR,uOff; uniform float uF,uPx,uN; uniform vec4 uHit[${HITS}],uFrom[${HITS}]; uniform vec4 uAge; out vec3 vC;
      void main(){ int k=gl_VertexID/int(uN),i=gl_VertexID%int(uN); float a=uAge[k],s=uHit[k].w; gl_Position=vec4(3.,3.,0.,1.); gl_PointSize=1.; vC=vec3(0.); vec3 c=uHit[k].xyz; vec3 h=hash32(vec2(float(i)*1.37,float(k)*7.7+s*31.)),g=hash32(vec2(float(i)*.77,float(k)*3.1+9.)); vec3 p; float R; vec3 col;
        if(a<0.){ if(i>=140||a<-1.15)return; float f=float(i)/140.; float b=-a+f*.34; vec3 w=(h-.5)*.05*f*f; p=c+uFrom[k].xyz*b*1.15+w*(1.+b); R=(.020-.015*f)*s; col=mix(vec3(9.,6.5,4.),vec3(2.2,.5,.08),sqrt(f))*(1.-f)*(1.-f)*(.35+.65*smoothstep(1.1,.7,b)); if(i==0){ R=.035*s; col=vec3(9.,7.,5.); } }
        else { if(a>9.)return; vec3 u=normalize(cross(c,vec3(.31,.9,.2))),v=cross(c,u); float an=h.x*6.2831853,sp=(.10+.42*pow(h.y,2.4))*sqrt(s),el=mix(.55,1.25,g.x); vec3 V0=(cos(an)*u+sin(an)*v)*sp*cos(el)+c*sp*sin(el); float t=a*1.05; vec3 q=c*1.002+V0*t; q-=c*.5*.115*t*t; if(length(q)<1.001)return; p=q; R=.0042*(1.+2.*pow(g.y,6.))*s; float hot=exp(-a*(.55+.9*g.z)); col=mix(vec3(1.6,.28,.04),vec3(3.2,2.,1.),hot)*hot*(.6+g.y)*smoothstep(0.,.05,a); }
        p=uTurn*p; vec3 e=p-uCam; float l=length(e); vec3 d=e/l; float b=dot(uCam,d),q=b*b-dot(uCam,uCam)+.998; if(q>0.&&-b-sqrt(q)<l&&-b-sqrt(q)>0.)return; vec3 z=e*uView; if(z.z<.02)return; vec2 n=(z.xy/z.z/uF+uOff)*min(uR.x,uR.y)/uR; float S=R/z.z*uPx,W=clamp(S,1.6,90.); gl_Position=vec4(n,0.,1.); gl_PointSize=W; vC=col*min(1.,S*S/(W*W)*1.4+.05); }`);
    this.final = env.program(HEAD + COMMON + `uniform sampler2D uT,uB; uniform vec2 uR; uniform vec4 uSunAt; out vec4 o; void main(){ vec2 u=gl_FragCoord.xy/uR; vec3 c=texture(uT,u).rgb+texture(uB,u).rgb*.055;
        vec2 A=vec2(uR.x/uR.y,1.),q=(u-uSunAt.xy)*A; float r=length(q),v=uSunAt.z,an=atan(q.y,q.x); vec3 warm=mix(vec3(1.,.44,.13),vec3(1.,.86,.66),uSunAt.w);
        if(v>0.){ float sp=pow(.5+.5*sin(an*6.+.6),60.)*.7+pow(.5+.5*sin(an*14.+2.1),28.)*.30+.12; c+=warm*v*(.0030/(r*r+.0025)*.40+sp*exp(-r*6.5)*.42+exp(-abs(q.y)*150.)*exp(-abs(q.x)*2.3)*.42);
          vec2 ax=(vec2(.5)-uSunAt.xy)*A; for(int i=0;i<6;i++){ float f=i==0?.45:i==1?.80:i==2?1.32:i==3?1.62:i==4?2.05:2.45,s=i==0?.030:i==1?.014:i==2?.055:i==3?.020:i==4?.10:.17; float e=length(q-ax*f)/s; vec3 t=.5+.5*cos(6.2831853*(vec3(0.,.33,.67)+float(i)*.21+e*.12)); c+=t*warm*v*smoothstep(1.,.86,e)*(.35+.65*e*e)*(i==4?.012:i==5?.007:.024); } }
        vec2 w=u-.5; c*=1.-dot(w,w)*.45; c=max(mix(vec3(dot(c,vec3(.25,.6,.15))),c,1.16),0.); c=pow(c,vec3(1.12))*1.10; o=vec4(dither(toSRGB(aces(c*1.2)),gl_FragCoord.xy),1.); }`);
    this.bloom = new Bloom(env, 7); this.noise = env.noise(512, 4, 7, 83);
    this.pitch = 0.10; this.yaw = null; this.vy = 0; this.vp = 0; this.zoom = 0; this.z = 0; this.spin = 0; this.drift = 0;
    this.hits = Array.from({ length: HITS }, () => ({ p: [0, 1, 0], s: 1, a: 99, d: [0, 1, 0] })); this.k = 0;
  }
  *start() {
    const { env } = this, gl = env.gl, w = this.map, h = w / 2, o = { wrap: 'repeat', mip: true };
    this.g = env.target(w, h, ['rgba8', 'rgba8'], o); this.c = env.target(w, h, 'rgba8', o);
    // in strips, so no single job is long enough to stall the display
    const slice = (p, to, i, n) => { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, h * i / n, w, h / n); env.pass(p, to, { uS: [w, h] }); gl.disable(gl.SCISSOR_TEST); gl.flush(); };
    for (let i = 0; i < 32; i++) { slice(this.ground, this.g, i, 32); yield; if (i % 2) { slice(this.sky, this.c, i >> 1, 16); yield; } }
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); for (const t of [...this.g.all, this.c.tex]) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
  }
  resize(w, h) { this.env.free(this.hdr); this.hdr = this.env.target(w, h, 'rgba16'); this.bloom.resize(w, h); }
  frame({ t, dt, w, h, input, sound }) {
    const { env } = this, gl = env.gl, asp = w / h, nar = asp < 0.8, D = Math.max(dt, 0.004);
    this.zoom = clamp(this.zoom + input.zoom, -0.7, 0.85); this.z = lerp(this.z, this.zoom, ease(3, dt)); const far = nar ? 0.62 : 0.80, dist = 1 + far * Math.exp(-this.z * 1.3), reach = clamp(dist - 1, 0.12, 1.2);
    if (this.yaw === null) this.yaw = -0.886 + Math.sqrt(Math.max(0.01, (Math.asin(1 / dist) + 0.01) ** 2 - 0.09)); // just before sunrise
    if (input.down) { this.vy = lerp(this.vy, -input.dx * Math.max(asp, 0.8) * 1.9 * reach / D, 0.45); this.vp = lerp(this.vp, -input.dy * 1.7 * reach / D, 0.45); }
    else { this.vy = lerp(this.vy, 0.036, ease(1.3, dt)); this.vp = lerp(this.vp, input.idle > 6 ? (0.26 + 0.22 * Math.sin(t * 0.05) - this.pitch) * 0.12 : 0, ease(1.3, dt)); }
    this.yaw += clamp(this.vy, -5, 5) * dt; this.pitch = clamp(this.pitch + clamp(this.vp, -4, 4) * dt, -1.35, 1.35); this.spin += dt * 0.006; this.drift += dt * 0.00022;
    const cp = Math.cos(this.pitch), cam = [cp * Math.cos(this.yaw) * dist, Math.sin(this.pitch) * dist, cp * Math.sin(this.yaw) * dist], view = V.look(cam, [0, 0, 0]);
    const sun = V.norm([-0.62, 0.20, 0.76]), turn = V.rot([0, 1, 0], -this.spin), uF = 0.70, near = clamp((dist - 1) / far, 0, 1), off = nar ? [0.42 * near, -0.42 * near] : [0.46 * Math.min(asp / 1.78, 1.2) * near, -0.22 * near], mn = Math.min(w, h);
    for (const p of input.taps) {
      const q = [((p.x * w * 2 - w) / mn - off[0]) * uF, ((p.y * h * 2 - h) / mn - off[1]) * uF, 1], d = V.norm(V.m3(view, q)), b = V.dot(cam, d), e = b * b - V.dot(cam, cam) + 1;
      const P = e > 0 ? V.add(cam, V.mul(d, -b - Math.sqrt(e))) : V.norm(V.add(cam, V.mul(d, -b))), l = V.m3(V.t3(turn), V.norm(P)), side = V.norm(V.add(V.mul(l, 0.75), V.m3(V.t3(turn), V.add(V.mul(view.slice(3, 6), 0.9), V.mul(view.slice(0, 3), Math.random() - 0.5)))));
      this.hits[this.k++ % HITS] = { p: l, s: 0.75 + Math.random() * 0.6, a: -0.95, d: side, x: p.x };
    }
    const H = [], A = [], Fr = []; for (const k of this.hits) { const was = k.a; k.a += dt; if (was < 0 && k.a >= 0) sound.hit(k.x); H.push(...k.p, k.s); A.push(k.a > 60 ? 99 : k.a === 0 ? 1e-4 : k.a); Fr.push(...k.d, 0); }
    const U = { uR: [w, h], uOff: off, uCam: cam, uView: view, uTurn: turn, uF, uHit: H, uAge: A };
    env.pass(this.draw, this.hdr, { ...U, uSun: sun, uA: this.g.all[0], uB: this.g.all[1], uC: this.c.tex, uNoise: this.noise, uT: t, uDrift: this.drift });
    if (A.some((a) => a < 9)) { env.blend('add'); this.spark.use({ ...U, uPx: mn / uF, uN: SPARKS, uFrom: Fr }); gl.drawArrays(gl.POINTS, 0, HITS * SPARKS); env.blend(null); }
    // the sun's glare fades and reddens as the horizon takes it
    const s = V.m3(V.t3(view), sun), b = V.dot(cam, sun), graze = b < 0 ? Math.sqrt(Math.max(0, V.dot(cam, cam) - b * b)) - 1 : 1, vis = clamp((graze + 0.002) / 0.012, 0, 1), at = s[2] > 0.02 ? [((s[0] / s[2] / uF + off[0]) * mn / w) * 0.5 + 0.5, ((s[1] / s[2] / uF + off[1]) * mn / h) * 0.5 + 0.5] : [9, 9], edge = Math.max(Math.abs(at[0] - 0.5), Math.abs(at[1] - 0.5));
    env.pass(this.final, null, { uT: this.hdr.tex, uB: this.bloom.run(this.hdr), uR: [w, h], uSunAt: [...at, vis * clamp((0.75 - edge) / 0.25, 0, 1), clamp(graze / 0.16, 0, 1)] });
  }
}
