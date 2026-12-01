// Minimal Chrome DevTools Protocol client over --remote-debugging-pipe.
// Loads the unpacked extension with Extensions.loadUnpacked (works with
// branded Chrome 137+, which no longer accepts --load-extension).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean);

export async function launch({ headless = true, extraArgs = [] } = {}) {
  const chrome = CANDIDATES.find((p) => existsSync(p));
  if (!chrome) throw new Error('Chrome not found; set CHROME_PATH');
  const userDir = mkdtempSync(join(tmpdir(), 'aegis-e2e-'));
  const args = [
    ...(headless ? ['--headless=new'] : []), `--user-data-dir=${userDir}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update',
    '--window-size=1280,900', ...extraArgs, 'about:blank',
  ];
  const proc = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const out = proc.stdio[3], inp = proc.stdio[4];
  let buf = '', id = 0;
  const pending = new Map();
  const listeners = [];
  inp.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\0')) >= 0) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message + ' ' + (m.error.data || ''))) : p.resolve(m.result); }
      else if (m.method) for (const l of listeners) l(m);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, { resolve, reject });
    out.write(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  });
  const browser = {
    send, on: (fn) => listeners.push(fn), proc,
    async close() { try { await send('Browser.close'); } catch { /* */ } setTimeout(() => { try { proc.kill(); rmSync(userDir, { recursive: true, force: true }); } catch { /* */ } }, 1500); },
    async attach(targetId) {
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const s = {
        sessionId,
        send: (m, p) => send(m, p, sessionId),
        async eval(expr, { awaitPromise = true } = {}) {
          const r = await send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true }, sessionId);
          if (r.exceptionDetails) throw new Error('Eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
          return r.result.value;
        },
      };
      await s.send('Runtime.enable').catch(() => {});
      return s;
    },
    async targets() { return (await send('Target.getTargets')).targetInfos; },
    async waitTarget(pred, ms = 15000) {
      const end = Date.now() + ms;
      while (Date.now() < end) { const t = (await browser.targets()).find(pred); if (t) return t; await sleep(200); }
      throw new Error('target not found');
    },
    async newPage(url) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const page = await browser.attach(targetId);
      page.targetId = targetId;
      await page.send('Page.enable');
      page.goto = async (u, wait = 1500) => { await page.send('Page.navigate', { url: u }); await sleep(wait); };
      page.screenshot = async () => Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
      if (url) await page.goto(url);
      return page;
    },
  };
  return browser;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
