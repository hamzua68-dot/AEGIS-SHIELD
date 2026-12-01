// Quick smoke check: extension loads, service worker starts, API answers.
import { launch, sleep } from './cdp.mjs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const ext = resolve(dirname(fileURLToPath(import.meta.url)), '../../extension');
const b = await launch();
try {
  const { id } = await b.send('Extensions.loadUnpacked', { path: ext });
  console.log('extension id', id);
  const sw = await b.attach((await b.waitTarget((t) => t.type === 'service_worker' && t.url.includes(id))).targetId);
  await sleep(1500);
  console.log(JSON.stringify(await sw.eval('__aegis.API.getOverview().then(o => ({active:o.active, mode:o.settings.mode, counts:o.counts, lists:o.lists}))'), null, 1));
  console.log(JSON.stringify(await sw.eval('chrome.scripting.getRegisteredContentScripts().then(s=>s.map(x=>x.id))')));
} catch (e) { console.error('SMOKE FAIL', e); process.exitCode = 1; }
finally { await b.close(); }
