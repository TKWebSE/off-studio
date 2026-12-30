// CI-only screenshot smoke test. No external services, credentials or real records.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, stat, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve, extname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const [before, after, output] = process.argv.slice(2).map(p => resolve(p));
assert.ok(before && after && output, 'Usage: capture-ui.mjs BASE_DIR CHANGE_DIR OUTPUT_DIR');
await mkdir(output, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
async function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(root + sep) || !(await stat(file)).isFile()) throw Error('not found');
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(await readFile(file));
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}
const wait = ms => new Promise(ok => setTimeout(ok, ms));
async function until(fn, label, attempts = 100) {
  for (let n = 0; n < attempts; n++) {
    try { const result = await fn(); if (result) return result; } catch {}
    await wait(100);
  }
  throw Error('Timed out: ' + label);
}
const profile = await mkdtemp(join(tmpdir(), 'offstudio-synthetic-'));
const change = await serve(after);
const base = await serve(before);
const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
  '--disable-background-networking', '--disable-component-update', '--disable-sync',
  '--no-first-run', '--mute-audio', '--remote-debugging-port=0',
  '--user-data-dir=' + profile, 'about:blank',
], { stdio: ['ignore', 'ignore', 'inherit'] });
let socket;
try {
  const port = await until(async () => Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]), 'Chrome startup', 450);
  const target = await until(async () => (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(t => t.type === 'page'), 'Chrome page');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.addEventListener('open', ok, { once: true }); socket.addEventListener('error', fail, { once: true }); });
  let nextId = 0;
  const pending = new Map();
  const unexpected = [];
  const errors = [];
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const { ok, fail, timer } = pending.get(message.id);
      pending.delete(message.id); clearTimeout(timer);
      if (message.error) fail(Error(JSON.stringify(message.error))); else ok(message.result);
    } else if (message.method === 'Network.requestWillBeSent') {
      const url = message.params.request.url;
      if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('data:') && !url.startsWith('blob:')) unexpected.push(url);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.text);
    }
  });
  const call = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); fail(Error('CDP timeout: ' + method)); }, 10000);
    pending.set(id, { ok, fail, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  };
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');
  await call('Network.setCacheDisabled', { cacheDisabled: true });
  await call('Network.setBypassServiceWorker', { bypass: true });
  await call('Network.setBlockedURLs', { urls: ['https://*'] });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (location.hostname === '127.0.0.1') {
      localStorage.clear();
      const day = n => new Date(Date.now() + (9 - 4) * 3600000 - n * 86400000).toISOString().slice(0,10);
      localStorage.setItem('offstudio.v1.records', JSON.stringify([
        {id:'synthetic-guitar',domain:'guitar',date:day(0),ms:45*60000},
        {id:'synthetic-piano',domain:'piano',date:day(1),ms:30*60000},
        {id:'synthetic-drums',domain:'drums',date:day(2),ms:20*60000},
        {id:'synthetic-quiz',domain:'ear',date:day(3),ms:10*60000,count:10,correct:8}
      ]));
    }
  ` });
  const dimensions = {
    desktop: { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false },
    mobile: { width: 390, height: 844, deviceScaleFactor: 1, mobile: true },
  };
  async function capture(file) {
    const png = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
    await writeFile(join(output, file + '.png'), Buffer.from(png.data, 'base64'));
    console.log('Captured ' + file);
  }
  for (const [version, origin] of [['before', base.url], ['after', change.url]]) {
    for (const [size, metrics] of Object.entries(dimensions)) {
      await call('Emulation.setDeviceMetricsOverride', metrics);
      await call('Emulation.setTouchEmulationEnabled', { enabled: metrics.mobile });
      await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await call('Page.navigate', { url: origin + '/' });
      await until(() => evaluate(`location.origin === ${JSON.stringify(origin)} && document.readyState === 'complete' && !!document.querySelector('.hero') && [...document.images].every(i=>i.complete && i.naturalWidth>0)`), 'home ' + version + ' ' + size);
      await wait(250);
      const layout = await evaluate(`({ width: innerWidth, scroll: document.documentElement.scrollWidth, cards: document.querySelectorAll('.menu-card').length, text: document.querySelector('.hero').innerText })`);
      assert.equal(layout.width, metrics.width);
      assert.ok(layout.scroll <= layout.width + 1, 'horizontal overflow ' + version + ' ' + size);
      assert.equal(layout.cards, 6);
      assert.match(layout.text, /最近7日間の練習/);
      await capture('offstudio-' + version + '-' + size);
      if (version === 'after') {
        await evaluate("document.querySelector('[data-open=metro]').click()");
        await until(() => evaluate("!!document.querySelector('#tempo') && !!document.querySelector('#playMetro')"), 'metro');
        await wait(250);
        assert.ok(await evaluate("document.querySelector('#playMetro').textContent.includes('再生')"));
        const playVisible = await evaluate("document.querySelector('#playMetro').getBoundingClientRect().bottom < innerHeight - 70");
        assert.ok(playVisible, 'Main playback control must be visible above bottom navigation');
        await capture('offstudio-after-metro-' + size);
      }
    }
  }
  assert.deepEqual(unexpected, [], 'No external requests');
  assert.deepEqual(errors, [], 'No uncaught JS errors');
} finally {
  socket?.close();
  const stopped = new Promise(ok => chrome.once('exit', ok));
  chrome.kill();
  await Promise.race([stopped, wait(2000)]);
  base.server.closeAllConnections();
  change.server.closeAllConnections();
  await Promise.all([new Promise(ok => base.server.close(ok)), new Promise(ok => change.server.close(ok))]);
  // Chromium helpers may still flush profile files just after the parent exits.
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
