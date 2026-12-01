// Persistent state helpers. Everything lives in chrome.storage.local
// (on this device only). Nothing is synced or sent anywhere.

import { DEFAULT_SETTINGS, MODES } from '../shared/constants.js';

const cache = new Map();

export async function get(key, fallback) {
  if (cache.has(key)) return cache.get(key);
  const r = await chrome.storage.local.get(key);
  const v = r[key] === undefined ? structuredClone(fallback) : r[key];
  cache.set(key, v);
  return v;
}

export async function set(key, value) {
  cache.set(key, value);
  await chrome.storage.local.set({ [key]: value });
}

export async function remove(key) {
  cache.delete(key);
  await chrome.storage.local.remove(key);
}

/** Bypass cache for large blobs (compiled lists) so we don't pin them in memory. */
export async function getRaw(key) {
  const r = await chrome.storage.local.get(key);
  return r[key];
}
export async function setRaw(key, value) { await chrome.storage.local.set({ [key]: value }); }

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const k of Object.keys(changes)) if (cache.has(k)) cache.set(k, changes[k].newValue);
});

export async function getSettings() {
  const s = await get('settings', DEFAULT_SETTINGS);
  // fill in fields added in newer versions
  return { ...structuredClone(DEFAULT_SETTINGS), ...s, custom: { ...DEFAULT_SETTINGS.custom, ...(s.custom || {}) } };
}

export async function updateSettings(patch) {
  const s = await getSettings();
  const next = { ...s, ...patch };
  await set('settings', next);
  return next;
}

/** Resolve the active feature switches for the current mode. */
export function featuresFor(settings) {
  if (settings.mode === 'custom') return { ...MODES.standard.features, ...settings.custom.features };
  return { ...MODES[settings.mode].features };
}

export function isPaused(settings) {
  if (settings.pausedUntil === -1) return true;
  return settings.pausedUntil > Date.now();
}

export function isActive(settings) {
  return settings.enabled && !isPaused(settings);
}

export async function getSites() { return get('sites', {}); }

/** Site entry for a hostname, inheriting from parent domains (example.com applies to www.example.com). */
export function siteEntry(sites, host) {
  if (!host) return null;
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const h = labels.slice(i).join('.');
    const e = sites[h];
    if (e) {
      if (e.until && e.until < Date.now()) continue;
      return { host: h, ...e };
    }
  }
  return null;
}

export async function log(kind, message, extra) {
  const l = await get('activityLog', []);
  l.unshift({ ts: Date.now(), kind, message, ...(extra ? { extra } : {}) });
  if (l.length > 200) l.length = 200;
  await set('activityLog', l);
}
