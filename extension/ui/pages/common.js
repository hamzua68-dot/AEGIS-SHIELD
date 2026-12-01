import { h } from '../lib/ui.js';

export function head(title, desc, ...actions) {
  return h('div.page-head', h('div', h('h1', title), desc ? h('p', desc) : null), actions.length ? h('div.row.wrap', actions) : null);
}
export function section(title, ...right) {
  return h('div.section-title', h('h2', title), right.length ? h('div.row', right) : null);
}
export function kpi(label, value, desc) {
  return h('div.card.kpi', h('div.label', label), h('div.v', value), desc ? h('div.d', desc) : null);
}
export function notice(iconEl, ...content) {
  return h('div.notice', iconEl, h('div', content));
}
