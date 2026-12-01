// Shared UI helpers: background API calls, DOM builder, formatting, icons, toasts.

export async function api(method, ...args) {
  const r = await chrome.runtime.sendMessage({ type: 'api', method, args });
  if (r && r.error) throw new Error(r.error);
  return r;
}

/** Tiny hyperscript: h('div.card.pad', {onclick}, children...) */
export function h(tag, props, ...kids) {
  const m = tag.match(/^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement(m[1] || 'div');
  for (const p of (m[2] || '').match(/[.#][\w-]+/g) || []) p[0] === '.' ? el.classList.add(p.slice(1)) : (el.id = p.slice(1));
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export const fmt = (n) => (n == null ? '—' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : n.toLocaleString());
export function ago(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 0) { const m = Math.round(-s / 60); return m < 60 ? `in ${m} min` : `in ${Math.round(m / 60)} h`; }
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' d ago';
}
export const dateTime = (ts) => new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function switchEl(checked, onchange, { disabled, label } = {}) {
  const input = h('input', { type: 'checkbox', checked: !!checked, disabled: !!disabled, 'aria-label': label || 'Toggle' });
  input.addEventListener('change', () => onchange(input.checked, input));
  return h('label.switch', input, h('span.track'));
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme || 'dark';
}

let toastWrap;
export function toast(msg, { action, onAction, bad, ms = 4500 } = {}) {
  if (!toastWrap) { toastWrap = h('div.toast-wrap'); document.body.append(toastWrap); }
  const t = h('div.toast' + (bad ? '.bad' : ''), h('span', msg));
  if (action) t.append(h('button.btn.sm', { onclick: async () => { t.remove(); await onAction(); } }, action));
  toastWrap.append(t);
  setTimeout(() => t.remove(), ms);
}

export async function guarded(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message || String(e), { bad: true }); throw e; }
}

const P = {
  shield: 'M12 2.5 4.5 5.5v6c0 4.6 3.1 8.6 7.5 10 4.4-1.4 7.5-5.4 7.5-10v-6L12 2.5Z',
  check: 'm8.5 12.5 2.5 2.5 5-5.5',
  gear: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Zm7.4-2.2.1-1-.1-1 2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6-.1 1 .1 1-2 1.6 2 3.4 2.4-1c.5.4 1.1.7 1.7 1l.4 2.5h4l.4-2.5c.6-.3 1.2-.6 1.7-1l2.4 1 2-3.4-2-1.6Z',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-4h.01',
  pause: 'M9 5v14M15 5v14',
  play: 'm8 5 11 7-11 7V5Z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  code: 'm8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  bars: 'M5 20V10M12 20V4M19 20v-7',
  refresh: 'M20 11a8 8 0 0 0-14.5-4.5L4 8m0-4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16m0 4v-4h-4',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5v-5m0-3h.01',
  home: 'M4 11 12 4l8 7v9H4v-9Z',
  sliders: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6',
  alert: 'M12 3 2.5 20h19L12 3Zm0 7v4m0 3h.01',
  x: 'M6 6l12 12M18 6 6 18',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  download: 'M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5M5 20h14',
  upload: 'M12 20V9m0 0 4.5 4.5M12 9l-4.5 4.5M5 4h14',
  wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
};
export function icon(name, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  for (const d of (P[name] || P.info).split(/(?=M)/)) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}

export function logo(size = 28) {
  const img = h('img', { src: chrome.runtime.getURL('icons/icon-128.png'), width: size, height: size, alt: '' });
  return img;
}

export function confChip(c) {
  const map = { high: 'good', medium: 'warn', low: '' };
  return h('span.chip' + (map[c] ? '.' + map[c] : ''), `${c[0].toUpperCase() + c.slice(1)} confidence`);
}
export function riskChip(level) {
  const map = { low: 'good', medium: 'warn', high: 'bad' };
  return h('span.chip.' + map[level], `${level[0].toUpperCase() + level.slice(1)} risk`);
}

export function download(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const i = h('input', { type: 'file', accept });
    i.onchange = async () => resolve(i.files[0] ? await i.files[0].text() : null);
    i.click();
  });
}

/** Single-series bar chart (SVG) with hover tooltips. data: [{label, value, detail}] */
export function barChart(data, { height = 180, unit = '' } = {}) {
  const wrap = h('div.chart', { style: { position: 'relative' } });
  const W = 720, H = height, padB = 26, padT = 10, padL = 36;
  const max = Math.max(1, ...data.map((d) => d.value));
  const nice = niceMax(max);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('role', 'img');
  svg.style.display = 'block';
  const ns = (t, a) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
  const plotH = H - padB - padT;
  for (let i = 0; i <= 3; i++) {
    const y = padT + plotH - (plotH * i) / 3;
    svg.append(ns('line', { x1: padL, x2: W, y1: y, y2: y, stroke: 'var(--border)', 'stroke-width': 1 }));
    const t = ns('text', { x: padL - 8, y: y + 4, 'text-anchor': 'end', fill: 'var(--muted)', 'font-size': 11 });
    t.textContent = fmt(Math.round((nice * i) / 3));
    svg.append(t);
  }
  const n = data.length;
  const slot = (W - padL) / n;
  const bw = Math.max(4, Math.min(28, slot - 6));
  const tip = h('div.tooltip.hidden');
  data.forEach((d, i) => {
    const x = padL + slot * i + (slot - bw) / 2;
    const bh = (d.value / nice) * plotH;
    const y = padT + plotH - bh;
    if (d.value > 0) {
      const r = Math.min(4, bw / 2, bh);
      svg.append(ns('path', { d: `M${x},${padT + plotH} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${padT + plotH} Z`, fill: 'var(--accent)' }));
    }
    if (n <= 16 || i % Math.ceil(n / 10) === 0) {
      const t = ns('text', { x: x + bw / 2, y: H - 8, 'text-anchor': 'middle', fill: 'var(--muted)', 'font-size': 11 });
      t.textContent = d.label;
      svg.append(t);
    }
    const hit = ns('rect', { x: padL + slot * i, y: padT, width: slot, height: plotH, fill: 'transparent' });
    hit.addEventListener('mousemove', (e) => { tip.classList.remove('hidden'); tip.textContent = `${d.full || d.label}: ${d.value.toLocaleString()} ${unit}${d.detail ? ' · ' + d.detail : ''}`; tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY - 34 + 'px'; });
    hit.addEventListener('mouseleave', () => tip.classList.add('hidden'));
    svg.append(hit);
  });
  wrap.append(svg, tip);
  return wrap;
}
function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 3, 5, 7.5, 10]) if (m * p >= v) return Math.max(3, m * p);
  return v;
}

/** Horizontal magnitude bars: [{label, value, note}] */
export function hBars(items) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return h('div.hbars', items.map((i) => h('div.hbar',
    h('div.spread.small', h('span.ellipsis', i.label), h('span.num.text-2', i.value.toLocaleString())),
    h('div.hbar-track', h('div.hbar-fill', { style: { width: Math.max(1.5, (i.value / max) * 100) + '%' } })),
    i.note ? h('div.tiny.muted', i.note) : null)));
}
