// Thin WebGL2 layer: programs, render targets, bloom. Everything a piece
// allocates goes through an Env, so leaving a piece frees all of it at once.

export const FULLSCREEN = `#version 300 es
void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); gl_Position=vec4(p,0.,1.); }`;

export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
/* for pictures that feed on their own last frame: one bad pixel would stay, and spread */
vec4 sane(vec4 c,float m){ c=clamp(c,-m,m); return any(isnan(c))||any(isinf(c))?vec4(0.):c; }
`;

export const COMMON = `
float hash11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
vec3 hash32(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yxz+33.33); return fract((q.xxy+q.yzz)*q.zyx); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
vec3 toSRGB(vec3 c){ c=max(c,0.); return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)); }
vec3 dither(vec3 c,vec2 f){ return c+(hash12(f)+hash12(f+17.3)-1.)/255.; }
`;

// Night sky with a galactic band. Needs uNoise; px is the size of a pixel in radians.
export const STARS = `
vec3 stars(vec3 d,float px){ vec3 a=abs(d); vec2 g=a.x>a.y&&a.x>a.z?d.yz/a.x:a.y>a.z?d.xz/a.y+5.:d.xy/a.z+11.; vec3 c=vec3(0.); for(int l=0;l<3;l++){ float N=l==0?26.:l==1?70.:150.; vec2 q=g*N; vec3 h=hash32(floor(q)+float(l)*71.); vec2 f=fract(q)-.2-.6*h.xy; float w=max(px*N*.85,.016); c+=1.35*sqrt(.016/w)*pow(h.z,l==0?80.:l==1?120.:64.)*(l==0?3.2:l==1?1.1:.5)*exp(-dot(f,f)/(w*w))*mix(vec3(1.,.72,.52),vec3(.62,.78,1.25),h.x); }
  vec3 ax=normalize(vec3(.35,.8,-.48)); float b=dot(d,ax); vec4 n=texture(uNoise,d.xz*.55+d.y*.2),m=texture(uNoise,d.zy*1.7+n.rg*.18); float band=exp(-b*b*13.),dust=smoothstep(.30,.72,m.g*.6+n.b*.5)*exp(-b*b*70.); c*=1.+band*1.2; c+=(vec3(.050,.050,.075)*band*(.3+n.r*n.r*1.7)+vec3(.085,.052,.050)*exp(-b*b*42.)*m.r)*(1.-dust*.85); return c; }`;

const COMPLETION = 0x91B1;

export class GL {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.canvas = canvas;
    const full = gl.getExtension('EXT_color_buffer_float');
    const half = gl.getExtension('EXT_color_buffer_half_float');
    if (!full && !half) throw new Error('float targets');
    this.has32 = !!full;
    gl.getExtension('OES_texture_float_linear');
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const g = gl;
    this.formats = {
      rgba8: [g.RGBA8, g.RGBA, g.UNSIGNED_BYTE],
      rgba16: [g.RGBA16F, g.RGBA, g.HALF_FLOAT],
      rgba32: full ? [g.RGBA32F, g.RGBA, g.FLOAT] : [g.RGBA16F, g.RGBA, g.HALF_FLOAT],
      data32: [g.RGBA32F, g.RGBA, g.FLOAT],
      r8: [g.R8, g.RED, g.UNSIGNED_BYTE],
      srgb8: [g.SRGB8_ALPHA8, g.RGBA, g.UNSIGNED_BYTE],
    };
  }
  get renderer() {
    const e = this.gl.getExtension('WEBGL_debug_renderer_info');
    return e ? String(this.gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : '';
  }
}

class Program {
  constructor(env, vs, fs) {
    const gl = this.gl = env.gl;
    const make = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      return s;
    };
    this.src = [vs, fs];
    this.v = make(gl.VERTEX_SHADER, vs);
    this.f = make(gl.FRAGMENT_SHADER, fs);
    this.p = gl.createProgram();
    gl.attachShader(this.p, this.v); gl.attachShader(this.p, this.f);
    gl.linkProgram(this.p);
    this.u = null;
  }
  // Deliberately lazy: asking for link status early would stall the main thread.
  finish() {
    const gl = this.gl;
    if (!gl.getProgramParameter(this.p, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error('Shader: ' + (gl.getShaderInfoLog(this.v) || '') + (gl.getShaderInfoLog(this.f) || '') + (gl.getProgramInfoLog(this.p) || ''));
    }
    gl.deleteShader(this.v); gl.deleteShader(this.f);
    this.u = {};
    const n = gl.getProgramParameter(this.p, gl.ACTIVE_UNIFORMS) || 0;
    let unit = 0;
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(this.p, i);
      const name = a.name.replace('[0]', '');
      const u = { type: a.type, size: a.size, loc: gl.getUniformLocation(this.p, a.name) };
      if (a.type === gl.SAMPLER_2D || a.type === gl.SAMPLER_3D || a.type === gl.SAMPLER_CUBE) u.unit = unit++;
      this.u[name] = u;
    }
  }
  use(vals) {
    const gl = this.gl;
    if (!this.u) this.finish();
    gl.useProgram(this.p);
    for (const k in vals) {
      const u = this.u[k];
      if (!u) continue;
      const v = vals[k];
      switch (u.type) {
        case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
        case gl.SAMPLER_3D:
          gl.activeTexture(gl.TEXTURE0 + u.unit);
          gl.bindTexture(gl.TEXTURE_3D, v);
          gl.uniform1i(u.loc, u.unit);
          break;
        case gl.SAMPLER_CUBE:
          gl.activeTexture(gl.TEXTURE0 + u.unit);
          gl.bindTexture(gl.TEXTURE_CUBE_MAP, v);
          gl.uniform1i(u.loc, u.unit);
          break;
        case gl.SAMPLER_2D:
          gl.activeTexture(gl.TEXTURE0 + u.unit);
          gl.bindTexture(gl.TEXTURE_2D, v);
          gl.uniform1i(u.loc, u.unit);
      }
    }
    return this;
  }
}

export class Env {
  constructor(G, opts) {
    this.G = G; this.gl = G.gl;
    Object.assign(this, opts);
    this.programs = []; this.textures = new Set(); this.fbos = new Set(); this.last = [];
  }
  program(fs, vs = FULLSCREEN) {
    const p = new Program(this, vs, fs);
    this.programs.push(p);
    return p;
  }
  async ready() {
    const { gl, G } = this;
    gl.flush();
    if (G.parallel) {
      const end = performance.now() + 15000;
      while (performance.now() < end && !gl.isContextLost()
        && this.programs.some((p) => !p.u && !gl.getProgramParameter(p.p, COMPLETION))) {
        await new Promise((r) => setTimeout(r, 16));
      }
    }
    for (const p of this.programs) if (!p.u) p.finish();
  }
  texture(w, h, fmt = 'rgba8', { filter = 'linear', wrap = 'clamp', data = null, mip = false } = {}) {
    const gl = this.gl, [i, f, t] = this.G.formats[fmt];
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (mip) {
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, i, w, h);
      if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, f, t, data);
    } else gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, f, t, data);
    const m = filter === 'linear' ? gl.LINEAR : gl.NEAREST;
    const wr = wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : m);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, m);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
    if (mip && data) gl.generateMipmap(gl.TEXTURE_2D);
    this.textures.add(tex);
    return tex;
  }
  update(tex, w, h, fmt, data) {
    const gl = this.gl, [, f, t] = this.G.formats[fmt];
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, f, t, data);
  }
  // A framebuffer with one or more colour textures.
  target(w, h, fmt = 'rgba16', opts = {}) {
    const gl = this.gl;
    const fmts = Array.isArray(fmt) ? fmt : [fmt];
    const tex = fmts.map((f) => this.texture(w, h, f, opts));
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    tex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    gl.clearColor(0, 0, 0, 0); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT);
    this.fbos.add(fbo);
    return { fbo, tex: tex[0], all: tex, w, h };
  }
  pair(w, h, fmt, opts) {
    const o = { a: this.target(w, h, fmt, opts), b: this.target(w, h, fmt, opts), w, h };
    o.swap = () => { const t = o.a; o.a = o.b; o.b = t; };
    return o; // read a, write b, swap
  }
  free(...ts) {
    for (const t of ts) {
      if (!t) continue;
      if (t.a) { this.free(t.a, t.b); continue; }
      if (t.fbo) { this.gl.deleteFramebuffer(t.fbo); this.fbos.delete(t.fbo); t.all.forEach((x) => { this.gl.deleteTexture(x); this.textures.delete(x); }); continue; }
      this.gl.deleteTexture(t); this.textures.delete(t);
    }
  }
  bind(t) { // null means the screen, which may itself be a smaller picture to be enlarged
    const gl = this.gl; t = t || this.G.screen;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    t ? gl.viewport(0, 0, t.w, t.h) : gl.viewport(0, 0, this.G.canvas.width, this.G.canvas.height);
  }
  pass(prog, to, vals) {
    this.bind(to);
    prog.use(vals);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }
  blend(mode) {
    const gl = this.gl;
    if (!mode) return gl.disable(gl.BLEND);
    gl.enable(gl.BLEND);
    if (mode === 'add') gl.blendFunc(gl.ONE, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied
  }
  // A tiling n^3 texture, drawn slice by slice. The shader gets uZ in 0..1.
  volume(n, prog) {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texStorage3D(gl.TEXTURE_3D, Math.log2(n) + 1, gl.RGBA8, n, n, n);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    this.textures.add(tex);
    for (let z = 0; z < n; z++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
      gl.viewport(0, 0, n, n); prog.use({ uZ: (z + 0.5) / n, uN: n }); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.deleteFramebuffer(fbo);
    gl.bindTexture(gl.TEXTURE_3D, tex); gl.generateMipmap(gl.TEXTURE_3D);
    return tex;
  }
  // Tileable value-noise fBm in all four channels, shared by several pieces.
  noise(size = 256, base = 4, octaves = 5, seed = 1) {
    const d = new Uint8Array(size * size * 4);
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let c = 0; c < 4; c++) {
      const f = new Float32Array(size * size);
      let amp = 1, tot = 0;
      for (let o = 0; o < octaves; o++) {
        const n = base << o;
        if (n > size) break;
        const g = Float32Array.from({ length: n * n }, rnd);
        for (let y = 0; y < size; y++) {
          const fy = y / size * n, y0 = fy | 0, ty = fy - y0, sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10), y1 = (y0 + 1) % n;
          for (let x = 0; x < size; x++) {
            const fx = x / size * n, x0 = fx | 0, tx = fx - x0, sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10), x1 = (x0 + 1) % n;
            const a = g[y0 * n + x0] * (1 - sx) + g[y0 * n + x1] * sx, b = g[y1 * n + x0] * (1 - sx) + g[y1 * n + x1] * sx;
            f[y * size + x] += amp * (a * (1 - sy) + b * sy);
          }
        }
        tot += amp; amp *= 0.5;
      }
      let lo = 1e9, hi = -1e9;
      for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
      for (let i = 0; i < f.length; i++) d[i * 4 + c] = (f[i] - lo) / (hi - lo) * 255;
    }
    return this.texture(size, size, 'rgba8', { wrap: 'repeat', mip: true, data: d });
  }
  // something else to clear up when the piece goes
  own(fn) { this.last.push(fn); }
  dispose() {
    const gl = this.gl;
    this.last.forEach((f) => f());
    this.programs.forEach((p) => gl.deleteProgram(p.p));
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.fbos.forEach((f) => gl.deleteFramebuffer(f));
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

// Mip-chain bloom: progressive downsample, then tent upsample back up.
export class Bloom {
  constructor(env, levels = 6) {
    this.env = env; this.levels = levels; this.chain = [];
    this.down = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uPx; uniform float uKnee; out vec4 o;
      vec3 s(vec2 u){ vec3 c=min(texture(uT,u).rgb,vec3(60.)); if(uKnee>0.){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(uKnee*.5,uKnee*2.,l);} return c; }
      void main(){ vec2 u=gl_FragCoord.xy*uPx*2.; vec2 d=uPx;
        o=vec4((s(u)*4.+s(u+d)+s(u-d)+s(u+vec2(d.x,-d.y))+s(u+vec2(-d.x,d.y)))/8.,1.); }`);
    this.up = env.program(HEAD + `uniform sampler2D uT; uniform vec2 uPx,uInv; uniform float uGain; out vec4 o;
      void main(){ vec2 u=gl_FragCoord.xy*uInv; vec2 d=uPx; vec3 c=texture(uT,u).rgb*4.;
        c+=2.*(texture(uT,u+vec2(d.x,0.)).rgb+texture(uT,u-vec2(d.x,0.)).rgb+texture(uT,u+vec2(0.,d.y)).rgb+texture(uT,u-vec2(0.,d.y)).rgb);
        c+=texture(uT,u+d).rgb+texture(uT,u-d).rgb+texture(uT,u+vec2(d.x,-d.y)).rgb+texture(uT,u+vec2(-d.x,d.y)).rgb;
        o=vec4(c/16.*uGain,1.); }`);
  }
  resize(w, h) {
    this.env.free(...this.chain); this.chain = [];
    for (let i = 0; i < this.levels; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      this.chain.push(this.env.target(w, h, 'rgba16'));
      if (Math.min(w, h) < 8) break;
    }
  }
  run(src, knee = 0, gain = 1) {
    const { env, chain } = this;
    let s = src;
    chain.forEach((t, i) => { env.pass(this.down, t, { uT: s.tex, uPx: [0.5 / t.w, 0.5 / t.h], uKnee: i ? 0 : knee }); s = t; });
    env.blend('add');
    for (let i = chain.length - 1; i > 0; i--) {
      const t = chain[i - 1];
      env.pass(this.up, t, { uT: chain[i].tex, uPx: [1 / chain[i].w, 1 / chain[i].h], uInv: [1 / t.w, 1 / t.h], uGain: gain });
    }
    env.blend(null);
    return chain[0].tex;
  }
}

// Small vector kit (column-major mat3 as plain arrays).
export const V = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  // columns: right, up, forward
  look: (from, to) => { const f = V.norm(V.sub(to, from)), r = V.norm(V.cross(f, [0, 1, 0])), u = V.cross(r, f); return [...r, ...u, ...f]; },
  // world point/dir through mat3
  m3: (m, v) => [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]],
  t3: (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]],
  mm3: (a, b) => { const o = []; for (let c = 0; c < 3; c++) o.push(...V.m3(a, b.slice(c * 3, c * 3 + 3))); return o; },
  rot: (axis, a) => { const [x, y, z] = V.norm(axis), c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, t * x * y - s * z, t * y * y + c, t * y * z + s * x, t * x * z + s * y, t * y * z - s * x, t * z * z + c]; },
};
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
// Frame-rate independent smoothing factor.
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
