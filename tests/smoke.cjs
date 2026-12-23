// Opens every piece on a desktop and a phone, plays with it using real input,
// and fails on console errors, GL errors, missing files or a blank canvas.
// Usage: node tests/smoke.cjs [tier] [ids]  (needs Playwright with Chromium)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), tier = process.argv[2] ?? '0';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
// served from a sub-path, as project sites on GitHub Pages are
const server = http.createServer((q, r) => {
  const p = decodeURI(q.url.split('?')[0]); if (!p.startsWith('/Site-test/')) { r.writeHead(404); return r.end(); }
  let f = path.join(root, p.slice(10)); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(d); });
});
const ids = ['index', 'aurora', 'planet', 'galaxy', 'cloud', 'smoke', 'gravity', 'flock', 'ink', 'light', 'sea', 'growth', 'diamond'];
const devices = {
  desktop: { viewport: { width: 640, height: 360 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}/Site-test/`;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0;
  const only = process.argv[3];
  let jobs = Object.keys(devices).flatMap((d) => ids.map((id) => [d, id]));
  jobs.push(['desktop', 'tour']);
  if (only) jobs = jobs.filter((j) => only.split(',').includes(j[1]));
  const run = async ([d, id]) => {
    const errs = [], ctx = await browser.newContext(devices[d]), page = await ctx.newPage(), t0 = Date.now();
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall|Performance/.test(m.text()))) errs.push(m.text().slice(0, 300)); });
    page.on('response', (r) => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
    try {
      const { width: W, height: H } = devices[d].viewport;
      await page.goto(`${base}?step&q=${tier}${id === 'index' || id === 'tour' ? '' : '#' + id}`);
      await page.waitForFunction(() => window.__app && document.body.classList.contains('ready'), null, { timeout: 60000 });
      const step = (n) => page.evaluate((k) => window.__step(k, 0.03), n);
      if (id === 'tour') { // keyboard, history, pause, notes, fast switching
        // a name rested on wakes up; clicking another one while it does must win
        await step(12); await page.evaluate(() => window.__app.select('flock'));
        await page.click('#list a[data-id=planet]', { force: true }); await page.waitForFunction(() => document.querySelector('#name').textContent === 'Planet', null, { timeout: 500, polling: 20 }).catch(() => errs.push('the page waited for the loader'));
        await page.goBack();
        const on = (x) => page.waitForFunction((y) => location.hash === (y ? '#' + y : '') && document.title.startsWith(y ? y[0].toUpperCase() + y.slice(1) : 'Phenomena') && !document.querySelector('#veil').classList.contains('on') && (!y || window.__app.live === y), x, { timeout: 30000 });
        await page.click('#list a[data-id=sea]', { force: true }); await on('sea'); await step(2);
        await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await on('diamond'); await step(2);
        await page.click('#more'); if (!(await page.isVisible('#note'))) errs.push('note did not open');
        await page.keyboard.press('Escape'); await page.click('#pause'); if ((await page.textContent('#pause')) !== 'Play') errs.push('pause label');
        await page.click('.top .sound'); if ((await page.textContent('.top .sound')) !== 'Sound on') errs.push('sound label'); await step(3);
        const dl = page.waitForEvent('download', { timeout: 10000 }); await page.click('#save'); await step(1); await dl;
        await page.setViewportSize({ width: 500, height: 640 }); await page.waitForTimeout(250); await step(2);
        await page.keyboard.press('Escape'); await on(''); await step(3);
        await page.goBack(); await on('diamond'); await step(40); // the still takes 1.1 s to give way
      } else {
        // a still covers the piece until it runs; make sure the piece itself is what gets tested
        if (id !== 'index') { await page.waitForFunction((x) => window.__app.live === x, id, { timeout: 60000 }); await page.evaluate(() => { window.__app.wall.alpha = 0; }); }
        await step(4);
        if (id === 'index' && tier !== '0') { // the first world must come alive behind the names
          await step(12); await page.waitForFunction(() => window.__app.live === 'aurora', null, { timeout: 60000 }); await step(45);
          if (await page.evaluate(() => window.__app.wall.alpha > 0)) errs.push('the still never gave way');
        }
        if (d === 'phone') { await page.touchscreen.tap(W / 2, H * 0.4); await step(2); }
        else { await page.mouse.move(W * 0.6, H * 0.3); await page.mouse.down(); for (let i = 1; i < 5; i++) { await page.mouse.move(W * (0.6 + i * 0.05), H * (0.3 + i * 0.05)); await step(1); } await page.mouse.up(); await page.mouse.wheel(0, -200); await step(3); }
      }
      const r = await page.evaluate(() => {
        const g = window.__app.gl; window.__step(1, 0.03); const w = g.drawingBufferWidth, h = g.drawingBufferHeight, p = new Uint8Array(w * h * 4);
        g.bindFramebuffer(g.FRAMEBUFFER, null); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, p);
        const seen = new Set(); for (let i = 0; i < p.length; i += 404) seen.add((p[i] >> 3) << 10 | (p[i + 1] >> 3) << 5 | p[i + 2] >> 3);
        return { still: !!window.__app.live && window.__app.wall.alpha > 0, err: g.getError(), colours: seen.size, over: document.documentElement.scrollWidth > innerWidth };
      });
      if (r.still) errs.push('the still covers the live piece'); if (r.err) errs.push('GL error ' + r.err); if (r.colours < 12) errs.push('blank canvas, colours: ' + r.colours); if (r.over) errs.push('page overflows sideways');
    } catch (e) { errs.push(e.message.split('\n')[0]); }
    await ctx.close(); if (errs.length) bad++;
    console.log(errs.length ? 'FAIL' : 'ok  ', d.padEnd(8), id.padEnd(8), ((Date.now() - t0) / 1000).toFixed(1) + 's', [...new Set(errs)].join(' | '));
  };
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await run(jobs.shift()); }));
  await browser.close(); server.close(); process.exit(bad ? 1 : 0);
})();
