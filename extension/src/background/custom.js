// Custom (user-owned) rules: create, edit, delete, import/export, temporary
// rules and undo. Stored locally; compiled with the same parser as lists.

import { parseFilterList, validateRuleLine } from '../shared/filter-parser.js';
import * as S from './state.js';

const newId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export async function getRules() { return S.get('custom', []); }

async function saveRules(rules, historyEntry) {
  await S.set('custom', rules);
  if (historyEntry) {
    const h = await S.get('customHistory', []);
    h.unshift({ ts: Date.now(), ...historyEntry });
    if (h.length > 50) h.length = 50;
    await S.set('customHistory', h);
  }
}

/** Active (enabled, unexpired) rules compiled, for the engine. */
export async function compiledActive() {
  const now = Date.now();
  const rules = (await getRules()).filter((r) => r.enabled && (!r.expiresAt || r.expiresAt > now));
  return rules.map((r) => ({ ruleId: r.id, raw: r.raw, compiled: parseFilterList(r.raw, { category: 'custom' }) }));
}

/**
 * Add one or many rule lines.
 * meta: {source, reason, confidence, expiresAt, host, suggestionId, tested}
 */
export async function addRules(text, meta = {}) {
  const rules = await getRules();
  const existing = new Set(rules.map((r) => r.raw));
  const added = [], errors = [], skipped = [];
  for (const line of String(text).split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith('!')) continue;
    const v = validateRuleLine(raw);
    if (!v.ok) { errors.push({ line: raw, error: v.error }); continue; }
    if (existing.has(raw)) { skipped.push(raw); continue; }
    existing.add(raw);
    const r = {
      id: newId(), raw, kind: v.kind, explain: v.explain, enabled: true, createdAt: Date.now(),
      source: meta.source || 'manual', reason: meta.reason || '', confidence: meta.confidence || null,
      expiresAt: meta.expiresAt || null, suggestionId: meta.suggestionId || null, tested: !!meta.tested,
    };
    rules.push(r);
    added.push(r);
  }
  if (added.length) await saveRules(rules, { op: 'add', ids: added.map((r) => r.id), label: added.length === 1 ? added[0].raw : `${added.length} rules` });
  return { added, errors, skipped };
}

export async function updateRule(id, patch) {
  const rules = await getRules();
  const r = rules.find((x) => x.id === id);
  if (!r) throw new Error('Rule not found');
  const before = { ...r };
  if (patch.raw !== undefined && patch.raw.trim() !== r.raw) {
    const raw = patch.raw.trim();
    const v = validateRuleLine(raw);
    if (!v.ok) throw new Error(v.error);
    r.raw = raw; r.kind = v.kind; r.explain = v.explain; r.tested = false;
  }
  if (patch.enabled !== undefined) r.enabled = !!patch.enabled;
  if (patch.expiresAt !== undefined) r.expiresAt = patch.expiresAt || null;
  if (patch.note !== undefined) r.note = String(patch.note).slice(0, 300);
  await saveRules(rules, { op: 'update', before, label: before.raw });
  return r;
}

export async function deleteRules(ids) {
  const rules = await getRules();
  const removed = rules.filter((r) => ids.includes(r.id));
  if (!removed.length) return 0;
  await saveRules(rules.filter((r) => !ids.includes(r.id)), { op: 'delete', removed, label: removed.length === 1 ? removed[0].raw : `${removed.length} rules` });
  return removed.length;
}

export async function getHistory() { return S.get('customHistory', []); }

/** Undo the most recent change to custom rules. */
export async function undoLast() {
  const h = await S.get('customHistory', []);
  const last = h.shift();
  if (!last) return null;
  let rules = await getRules();
  if (last.op === 'add') rules = rules.filter((r) => !last.ids.includes(r.id));
  else if (last.op === 'delete') rules = [...rules, ...last.removed];
  else if (last.op === 'update') rules = rules.map((r) => (r.id === last.before.id ? last.before : r));
  await S.set('custom', rules);
  await S.set('customHistory', h);
  return last;
}

export async function exportText() {
  const rules = await getRules();
  const lines = ['! Title: Aegis Shield – my custom rules', `! Exported: ${new Date().toISOString()}`, ''];
  for (const r of rules) {
    if (r.reason) lines.push(`! ${r.reason.replace(/\n/g, ' ')}`);
    lines.push((r.enabled ? '' : '! (disabled) ') + r.raw);
  }
  return lines.join('\n');
}

export async function purgeExpired() {
  const rules = await getRules();
  const now = Date.now();
  const keep = rules.filter((r) => !r.expiresAt || r.expiresAt > now);
  if (keep.length !== rules.length) { await S.set('custom', keep); return rules.length - keep.length; }
  return 0;
}

/** Remove every custom rule that targets a host (used by "restore default filtering"). */
export async function rulesForHost(host) {
  const rules = await getRules();
  return rules.filter((r) => r.raw.startsWith(host + '#') || r.raw.includes('domain=' + host) || r.raw.includes('||' + host));
}
