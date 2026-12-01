// Converts compiled filter lists into declarativeNetRequest dynamic rules,
// honouring Chrome's rule-count budget. Pure module, unit-testable.

import { PRIORITY } from './constants.js';
import { ALL_TYPES } from './filter-parser.js';

const DOMAIN_CHUNK = 1000;

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/**
 * @param {Array<{id:string, category:string, compiled:object}>} lists - in priority order
 * @param {{startId:number, budget:number, maxRegex:number}} opts
 * @returns {{rules:object[], meta:Object<number,{list:string,category:string}>, report:object}}
 */
export function buildListRules(lists, { startId, budget, maxRegex = 200 }) {
  const rules = [];
  const meta = {};
  const report = { perList: {}, duplicates: 0, conflicts: [], skippedForBudget: 0, regexSkipped: 0, total: 0 };
  let nextId = startId;
  let regexCount = 0;
  const seenDomain = new Map();   // domain -> listId (block)
  const allowDomain = new Map();  // domain -> listId
  const seenRule = new Set();

  const push = (rule, listId, category) => {
    if (rules.length >= budget) { report.skippedForBudget++; return false; }
    rule.id = nextId++;
    rules.push(rule);
    meta[rule.id] = { list: listId, category };
    report.perList[listId].rules++;
    return true;
  };

  // Pass 1: collect allow-domains so we can detect conflicts.
  for (const l of lists) for (const d of l.compiled.net.allowDomains) if (!allowDomain.has(d)) allowDomain.set(d, l.id);

  for (const l of lists) {
    const isThreat = l.category === 'threat';
    const net = l.compiled.net;
    report.perList[l.id] = { rules: 0, filters: 0, dropped: 0 };
    const pr = isThreat ? PRIORITY.THREAT_BLOCK : PRIORITY.LIST_BLOCK;

    const takeDomains = (arr, tag) => {
      const fresh = [];
      for (const d of arr) {
        const k = d + tag;
        if (seenDomain.has(k)) { report.duplicates++; continue; }
        seenDomain.set(k, l.id);
        if (allowDomain.has(d) && report.conflicts.length < 50) report.conflicts.push({ domain: d, blockedBy: l.id, allowedBy: allowDomain.get(d) });
        fresh.push(d);
      }
      report.perList[l.id].filters += fresh.length;
      return fresh;
    };

    const all = takeDomains(net.domainsAll, '|all');
    for (const c of chunk(all, DOMAIN_CHUNK)) {
      if (!push({ priority: isThreat ? PRIORITY.THREAT_BLOCK : PRIORITY.LIST_BLOCK, action: { type: 'block' }, condition: { requestDomains: c, resourceTypes: ALL_TYPES.slice() } }, l.id, l.category)) report.perList[l.id].dropped += c.length;
    }
    const any = takeDomains(net.domainsAny, '');
    for (const c of chunk(any, DOMAIN_CHUNK)) {
      const cond = { requestDomains: c };
      if (isThreat) cond.resourceTypes = ALL_TYPES.slice();
      if (!push({ priority: pr, action: { type: 'block' }, condition: cond }, l.id, l.category)) report.perList[l.id].dropped += c.length;
    }
    const tp = takeDomains(net.domains3p, '|3p');
    for (const c of chunk(tp, DOMAIN_CHUNK)) {
      if (!push({ priority: pr, action: { type: 'block' }, condition: { requestDomains: c, domainType: 'thirdParty' } }, l.id, l.category)) report.perList[l.id].dropped += c.length;
    }
    const al = net.allowDomains.filter((d) => allowDomain.get(d) === l.id);
    for (const c of chunk(al, DOMAIN_CHUNK)) {
      push({ priority: PRIORITY.LIST_ALLOW, action: { type: 'allow' }, condition: { requestDomains: c } }, l.id, l.category);
    }

    for (const r of net.rules) {
      report.perList[l.id].filters++;
      if (r.re) { if (regexCount >= maxRegex) { report.regexSkipped++; report.perList[l.id].dropped++; continue; } }
      const key = r.a + '|' + JSON.stringify(r.c);
      if (seenRule.has(key)) { report.duplicates++; continue; }
      seenRule.add(key);
      let priority = r.a === 'block' ? (r.i ? PRIORITY.LIST_IMPORTANT : pr) : PRIORITY.LIST_ALLOW;
      if (isThreat && r.a === 'block') priority = PRIORITY.THREAT_BLOCK;
      const rule = { priority, action: { type: r.a }, condition: structuredClone(r.c) };
      if (rule.action.type === 'allowAllRequests' && !rule.condition.resourceTypes) rule.condition.resourceTypes = ['main_frame', 'sub_frame'];
      if (push(rule, l.id, l.category)) { if (r.re) regexCount++; }
      else report.perList[l.id].dropped++;
    }
  }
  report.total = rules.length;
  return { rules, meta, report };
}

/** Custom (user) rules -> DNR, using the same compiled format. */
export function buildCustomRules(compiledEntries, { startId, endId }) {
  // compiledEntries: [{ruleId(custom rule id), compiled}]
  const rules = [];
  const meta = {};
  let id = startId;
  for (const { ruleId, compiled } of compiledEntries) {
    const net = compiled.net;
    const add = (r) => { if (id > endId) return; r.id = id++; rules.push(r); meta[r.id] = { custom: ruleId, category: 'ad' }; };
    if (net.domainsAny.length) add({ priority: PRIORITY.CUSTOM_BLOCK, action: { type: 'block' }, condition: { requestDomains: net.domainsAny } });
    if (net.domains3p.length) add({ priority: PRIORITY.CUSTOM_BLOCK, action: { type: 'block' }, condition: { requestDomains: net.domains3p, domainType: 'thirdParty' } });
    if (net.domainsAll.length) add({ priority: PRIORITY.CUSTOM_BLOCK, action: { type: 'block' }, condition: { requestDomains: net.domainsAll, resourceTypes: ALL_TYPES.slice() } });
    if (net.allowDomains.length) add({ priority: PRIORITY.CUSTOM_ALLOW, action: { type: 'allow' }, condition: { requestDomains: net.allowDomains } });
    for (const r of net.rules) {
      const rule = { priority: r.a === 'block' ? PRIORITY.CUSTOM_BLOCK : PRIORITY.CUSTOM_ALLOW, action: { type: r.a }, condition: structuredClone(r.c) };
      if (r.a === 'allowAllRequests' && !rule.condition.resourceTypes) rule.condition.resourceTypes = ['main_frame', 'sub_frame'];
      add(rule);
    }
  }
  return { rules, meta };
}
