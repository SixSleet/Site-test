// Redraws stills/ from the pieces themselves. The index shows a still until the
// live piece is ready, so run this after changing how a piece looks.
// Usage: node tests/stills.cjs [ids]  (needs Playwright with Chromium; slow without a GPU)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const server = http.createServer((q, r) => {
  let f = path.join(root, decodeURI(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(d); });
});
// frames to run, seconds per frame, and what to set beforehand (P is the piece)
const shots = {
  aurora: [6, 0.4, 'P.yaw = innerWidth > innerHeight ? 0.06 : 0'], earth: [2, 0.02, 'const { w, h } = __app.size; for (let i = 0; i < 588; i++) P.frame({ t: i / 30, dt: 1 / 30, w, h, input: __app.input, blind: true })'], galaxy: [2, 0.03, 'for (let i = 0; i < (innerWidth > innerHeight ? 18 : 60); i++) P.advance(0.1)'], cloud: [18, 0.02], smoke: [14, 0.033, 'for (let i = 0; i < (innerWidth < innerHeight ? 200 : 120); i++) P.simulate(1 / 30, null)'], gravity: [6, 0.03],
  flock: [40, 0.03], ink: [32, 0.1, 'P.kind = -1; P.pi = -1; P.fresh()'], light: [8, 0.04], sea: [8, 0.05],
  growth: [3, 0.033, 'for (let i = 0; i < 30; i++) P.step(1, null)'], diamond: [30, 0.033],
};
(async () => {
  await new Promise((r) => server.listen(0, r));
  const jobs = (process.argv[2] ? process.argv[2].split(',') : Object.keys(shots)).flatMap((id) => [[id, 1600, 900], [id, 750, 1334]]);
  let bad = 0;
  const shoot = async (browser, [id, width, height]) => {
    const [n, dt, js = ''] = shots[id], name = `${id}${height > width ? '-tall' : ''}.webp`, page = await browser.newPage({ viewport: { width, height } }), t0 = Date.now();
    page.setDefaultTimeout(240000);
    try {
      await page.goto(`http://localhost:${server.address().port}/?step&q=${process.env.TIER || 2}&b=1.6#${id}`);
      await page.waitForFunction((x) => window.__app?.live === x, id);
      const data = await page.evaluate(async ([n, dt, js]) => {
        const P = window.__app.piece; window.__app.wall.alpha = 0; eval(js); window.__step(n, dt);
        const blob = await new Promise((r) => { window.__step(1, 0.001); document.querySelector('#stage').toBlob(r, 'image/webp', 0.82); });
        return [...new Uint8Array(await blob.arrayBuffer())];
      }, [n, dt, js]);
      fs.writeFileSync(path.join(root, 'stills', name), Buffer.from(data));
      console.log(name, Math.round(data.length / 1024) + ' KB', ((Date.now() - t0) / 1000).toFixed(0) + ' s');
    } catch (e) { bad++; console.log('FAIL', name, e.message.split('\n')[0]); }
    await page.close();
  };
  // one browser each, so a heavy piece does not hold up the others
  await Promise.all([0, 1].map(async () => {
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    while (jobs.length) await shoot(browser, jobs.shift());
    await browser.close();
  }));
  server.close(); process.exit(bad ? 1 : 0);
})();
