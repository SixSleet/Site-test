import { GL, Env, clamp } from './gl.js';
import { Input } from './input.js';
import { pieces } from './catalog.js';
import { Grains } from './grains.js';
import { Sound } from './sound.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const root = document.documentElement, canvas = $('#stage'), veil = $('#veil');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let G, input, env, piece, sound = new Sound();
let current = null;      // id of the open piece, null on the index
let selected = pieces[0].id, auto = true, autoAt = 0;
let t = 0, last = 0, paused = false, token = 0, shot = null, raf = 0;
let css = { w: 0, h: 0 };

/* ---------- quality ---------- */
const coarse = matchMedia('(pointer: coarse)').matches;
function firstTier() {
  if (params.has('q')) return clamp(+params.get('q') || 0, 0, 2);
  const saved = sessionStorage.getItem('tier');
  if (saved !== null) return +saved;
  const r = G.renderer.toLowerCase();
  if (/swiftshader|llvmpipe|software/.test(r)) return 0;
  if (coarse && Math.min(screen.width, screen.height) < 1100) return /adreno.*[ (][3-5]\d\d\b|mali-[t4]|mali-g[357]\d\b|powervr/.test(r) ? 0 : 1;
  if (/intel/.test(r) && !/arc/.test(r)) return 1;
  return 2;
}
// Watches real frame times. Lowers resolution first, then detail; notices when
// the display itself is capped (battery saver) and stops fighting it.
const gov = {
  tier: 1, scale: 1, sum: 0, n: 0, warm: 0, fails: 0, before: 0, locked: false, since: 0, worst: 0,
  reset(keep) { this.sum = this.n = this.worst = this.fails = this.before = this.since = 0; this.warm = 45; this.locked = false; if (!keep) this.scale = 1; },
  tick(ms) {
    if (params.has('q') || this.locked || document.hidden || ms > 900) return;
    if (this.warm > 0) { this.warm -= Math.max(1, ms / 20); return; } // counted in frames, or in time when frames are slow
    this.sum += ms; this.n++; this.since += ms; this.worst = Math.max(this.worst, ms);
    if (this.n < 40 && !(this.n > 5 && this.sum - this.worst > 900)) return;
    const avg = (this.sum - this.worst) / (this.n - 1); this.sum = this.n = this.worst = 0; // one hitch does not count
    if (avg > 21.5) {
      if (this.before && avg > this.before * 0.92) {
        if (++this.fails >= 2) {
          if (Math.abs(avg - 33.4) < 1.2 && Math.abs(this.before - 33.4) < 1.6) { this.locked = true; this.scale = 1; resize(); return; }
          if (this.tier > 0) { this.tier--; sessionStorage.setItem('tier', this.tier); reload(); return; }
        }
      }
      this.before = avg; this.since = 0;
      if (this.scale > 0.45) { this.scale = Math.max(0.45, this.scale * clamp(Math.sqrt(16.6 / avg), avg > 45 ? 0.5 : 0.7, 0.92)); this.warm = 10; resize(); }
      else if (this.tier > 0) { this.tier--; sessionStorage.setItem('tier', this.tier); reload(); }
      else this.locked = true;
    } else if (avg < 17.4 && this.scale < 1 && this.since > 9000 && !this.raised) {
      this.raised = true; this.scale = Math.min(1, this.scale * 1.15); this.warm = 10; this.before = 0; resize();
    }
  },
};

function resize() {
  css = { w: innerWidth, h: innerHeight };
  const dpr = Math.min(devicePixelRatio || 1, gov.tier === 2 ? 2 : 2.5);
  let w = css.w * dpr, h = css.h * dpr;
  const max = (piece && piece.maxPixels) || 2e6, k = Math.min(1, Math.sqrt(max / (w * h))) * gov.scale;
  w = Math.max(2, Math.round(w * k)); h = Math.max(2, Math.round(h * k));
  if (canvas.width !== w || canvas.height !== h || !piece?.sized) {
    canvas.width = w; canvas.height = h;
    if (piece) { piece.resize(w, h); piece.sized = true; }
    if (raf) draw(0);
  }
}

/* ---------- frame ---------- */
function draw(dt) {
  if (!piece || !piece.sized) return;
  const slow = calm.matches ? 0.4 : 1;
  t += dt * slow;
  piece.frame({ t, dt: dt * slow, w: canvas.width, h: canvas.height, input, css, sound, calm: calm.matches });
  if (shot) { const f = shot; shot = null; canvas.toBlob(f, 'image/png'); }
}
function step(dt) {
  if (!current && piece) {
    autoAt += dt;
    if (auto && autoAt > 5.5 && !calm.matches) select(pieces[(pieces.findIndex((p) => p.id === selected) + 1) % pieces.length].id, true);
  }
  draw(dt);
  sound.tick(dt, input);
  document.body.classList.toggle('quiet', !!current && !paused && input.idle > 4 && input.touched && $('#about').hidden && !document.activeElement?.closest?.('.chrome :focus-visible'));
  input.endFrame(dt);
}
function loop(now) {
  raf = requestAnimationFrame(loop);
  const ms = now - last; last = now;
  if (paused) { if (shot) draw(0); return; }
  gov.tick(ms);
  step(Math.min(ms / 1000, 1 / 24));
}

/* ---------- navigation ---------- */
const wait = (ms) => new Promise((r) => setTimeout(r, calm.matches ? Math.min(ms, 120) : ms));
function paint(p) {
  root.style.setProperty('--ground', p.ground); root.style.setProperty('--ink', p.ink);
  $('meta[name=theme-color]').content = p.ground;
}
function select(id, byItself) {
  selected = id; autoAt = 0; if (!byItself) auto = false;
  const p = pieces.find((x) => x.id === id);
  paint(p);
  document.querySelectorAll('#list a').forEach((a) => a.classList.toggle('on', a.dataset.id === id));
  $('#line').textContent = p.line;
  if (piece instanceof Grains) piece.show(id);
}
async function load(id) {
  const mine = ++token;
  if (piece) { env.dispose(); piece = null; }
  const e = new Env(G, { tier: gov.tier, calm: calm.matches });
  try {
    let next;
    if (id) { const mod = await import(`./pieces/${id}.js`); if (mine !== token) return false; next = new mod.default(e); }
    else next = new Grains(e, pieces);
    await e.ready();
    if (mine !== token) { e.dispose(); return false; }
    env = e; piece = next; piece.sized = false;
    input.reset(); gov.reset();
    if (!id) piece.show(selected);
    resize();
    piece.start?.();
    draw(1 / 60);
    return true;
  } catch (err) {
    e.dispose();
    if (mine === token && !G.gl.isContextLost()) { console.error(err); fail(id); }
    return false;
  }
}
const reload = () => load(current);

let chain = Promise.resolve();
// neighbours follow the address at once, so pressing next twice moves two
function neighbours() {
  const i = pieces.findIndex((x) => x.id === location.hash.slice(1)), n = pieces.length;
  if (i >= 0) {
    const prev = pieces[(i + n - 1) % n], next = pieces[(i + 1) % n];
    $('#prev').href = '#' + prev.id; $('#prev').setAttribute('aria-label', 'Previous: ' + prev.name);
    $('#next').href = '#' + next.id; $('#next').setAttribute('aria-label', 'Next: ' + next.name);
  }
}
function go() {
  neighbours();
  // read the address when our turn comes, so quick taps skip straight to the last
  chain = chain.then(() => open(pieces.find((x) => x.id === location.hash.slice(1))?.id ?? null)).catch((e) => console.error(e));
}
async function open(id) {
  if (id === current && piece) return;
  const p = pieces.find((x) => x.id === id);
  const from = piece;
  $('#fail').hidden = true;
  if (p) { select(id); }
  if (from instanceof Grains && p) { from.burst = 1; await wait(260); }
  veil.classList.add('on'); await wait(420);
  current = id; paused = false; syncPause();
  $('#about').hidden = true; $('#more').setAttribute('aria-expanded', 'false');
  $('#index').hidden = !!p; $('#piece').hidden = !p;
  document.body.classList.remove('quiet');
  document.title = p ? `${p.name} · Phenomena` : 'Phenomena';
  if (p) {
    $('#name').textContent = p.name; $('#hint').textContent = p.hint; $('#note').textContent = p.note;
  } else { auto = true; select(selected, true); }
  root.classList.toggle('solid', !!p?.solid);
  if (await load(id)) sound.scene(id);
  veil.classList.remove('on');
}
function fail(id) {
  $('#fail').hidden = false;
  $('#fail p').textContent = id
    ? 'This one could not start on your graphics chip. The others may still work.'
    : 'Phenomena needs WebGL 2 with floating-point textures. Update your browser, or turn on hardware acceleration in its settings.';
  $('#fail a').hidden = !id;
}

/* ---------- controls ---------- */
function syncPause() { const b = $('#pause'); b.textContent = paused ? 'Play' : 'Pause'; }
function togglePause() { paused = !paused; syncPause(); sound.hush(paused); if (paused) document.body.classList.remove('quiet'); }
function save() {
  shot = (blob) => {
    if (!blob) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `phenomena-${current}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
}
function toggleSound() {
  const on = sound.toggle();
  document.querySelectorAll('.sound').forEach((b) => { b.textContent = on ? 'Sound on' : 'Sound off'; b.setAttribute('aria-pressed', on); });
}
function wire() {
  const list = $('#list');
  for (const p of pieces) {
    const li = document.createElement('li'), a = document.createElement('a');
    a.href = '#' + p.id; a.dataset.id = p.id; a.textContent = p.name;
    a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') select(p.id); });
    a.addEventListener('focus', () => { if (a.matches(':focus-visible')) select(p.id); });
    li.append(a); list.append(li);
  }
  addEventListener('hashchange', go);
  // hashchange arrives late, so quick presses must not wait for it
  for (const b of [$('#prev'), $('#next')]) b.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); location.hash = b.hash; neighbours(); });
  addEventListener('resize', () => { clearTimeout(wire.r); wire.r = setTimeout(resize, 120); });
  $('#pause').onclick = togglePause; $('#save').onclick = save;
  document.querySelectorAll('.sound').forEach((b) => { b.onclick = toggleSound; });
  $('#more').onclick = () => { const a = $('#about'); a.hidden = !a.hidden; $('#more').setAttribute('aria-expanded', String(!a.hidden)); };
  $('#fail a').onclick = () => { $('#fail').hidden = true; };
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (current) {
      if (e.key === 'Escape') { if (!$('#about').hidden) $('#more').click(); else location.hash = ''; }
      else if (e.key === 'ArrowRight') $('#next').click();
      else if (e.key === 'ArrowLeft') $('#prev').click();
      else if (e.key === ' ' && !e.target.closest('button,a')) { e.preventDefault(); togglePause(); }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const i = pieces.findIndex((p) => p.id === selected), n = pieces.length, j = (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      select(pieces[j].id); list.children[j].firstChild.focus();
    }
  });
  document.addEventListener('visibilitychange', () => { last = performance.now(); gov.warm = 45; sound.hush(document.hidden || paused); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); token++; piece = null; });
  canvas.addEventListener('webglcontextrestored', () => { G = new GL(canvas); load(current); });
}

/* ---------- start ---------- */
wire();
try {
  G = new GL(canvas);
  gov.tier = firstTier();
  input = new Input(canvas);
  // On the index the text sits above the canvas; let the dust feel the pointer through it.
  $('#index').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { input.x = e.clientX / innerWidth; input.y = 1 - e.clientY / innerHeight; input.present = true; } });
  go();
  chain.then(() => {
    document.body.classList.add('ready');
    if (params.has('step')) {
      window.__step = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) step(dt); G.gl.finish(); };
      window.__app = { get piece() { return piece; }, get input() { return input; }, gl: G.gl, gov, select };
    } else { last = performance.now(); raf = requestAnimationFrame(loop); }
  });
} catch (err) { console.error(err); fail(null); }
