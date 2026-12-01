// Aegis Shield — "Report a Missed Ad" element picker (isolated world, injected on demand).
// Everything is analysed locally; only structural features go to the
// extension's own background worker. Nothing is uploaded anywhere.
(() => {
  if (window.__aegisPicker) { window.__aegisPicker.focus(); return; }
  const S = globalThis.AegisSignals;
  const host = document.createElement('aegis-picker');
  host.setAttribute('data-aegis-ui', '');
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host{all:initial}
    *{box-sizing:border-box;font-family:"Segoe UI Variable","Segoe UI",system-ui,-apple-system,Roboto,sans-serif}
    .hl{position:fixed;pointer-events:none;border:2px solid #22d3ee;background:rgba(34,211,238,.14);border-radius:4px;transition:all .08s ease-out;box-shadow:0 0 0 9999px rgba(3,7,12,.25)}
    .hl.sel{border-color:#f59e0b;background:rgba(245,158,11,.16)}
    .tag{position:fixed;pointer-events:none;background:#0b1118;color:#cfe9f1;font:12px/1.3 ui-monospace,Consolas,monospace;padding:4px 8px;border-radius:6px;border:1px solid #1f2b38;max-width:420px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .bar{position:fixed;left:50%;top:14px;transform:translateX(-50%);pointer-events:auto;background:#0b1118;color:#e8eef5;border:1px solid #223041;border-radius:999px;padding:8px 10px 8px 16px;display:flex;gap:12px;align-items:center;font-size:13px;box-shadow:0 10px 30px rgba(0,0,0,.45)}
    .bar b{color:#22d3ee;font-weight:600}
    .panel{position:fixed;right:16px;bottom:16px;width:min(440px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;pointer-events:auto;background:#0d131b;color:#e8eef5;border:1px solid #223041;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.55);padding:18px;font-size:13px;line-height:1.45}
    h3{margin:0 0 4px;font-size:15px;font-weight:650;letter-spacing:.01em}
    .muted{color:#8b98a9}
    .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    .chip{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600}
    .c-high{background:rgba(52,211,153,.14);color:#34d399}.c-medium{background:rgba(245,158,11,.14);color:#fbbf24}.c-low{background:rgba(148,163,184,.14);color:#cbd5e1}
    .r-low{color:#34d399}.r-medium{color:#fbbf24}.r-high{color:#fb7185}
    ul{margin:6px 0 0;padding-left:18px}li{margin:2px 0}
    input[type=text]{width:100%;background:#070b10;color:#e8eef5;border:1px solid #223041;border-radius:10px;padding:9px 11px;font:12.5px ui-monospace,Consolas,monospace;outline:none}
    input[type=text]:focus{border-color:#22d3ee}
    .sec{margin-top:14px;padding-top:12px;border-top:1px solid #1a2532}
    .lbl{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#8b98a9;margin-bottom:6px;font-weight:600}
    button{cursor:pointer;border-radius:10px;border:1px solid #223041;background:#141c26;color:#e8eef5;padding:8px 13px;font-size:13px;font-weight:600}
    button:hover{border-color:#2f4256}
    button.primary{background:#22d3ee;color:#04222a;border-color:#22d3ee}
    button.primary:hover{background:#67e8f9}
    button.ghost{background:transparent;border-color:transparent;color:#8b98a9}
    .match{background:#0f1a24;border:1px solid #1d2b3a;border-radius:10px;padding:8px 10px;margin-top:6px}
    code{font:12px ui-monospace,Consolas,monospace;color:#a5f3fc;word-break:break-all}
    label.cb{display:flex;gap:8px;align-items:flex-start;margin-top:6px}
    .toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);pointer-events:auto;background:#0d131b;color:#e8eef5;border:1px solid #223041;border-radius:12px;padding:10px 12px 10px 16px;display:flex;gap:14px;align-items:center;box-shadow:0 10px 30px rgba(0,0,0,.45);font-size:13px}
  </style>
  <div class="hl" hidden></div><div class="tag" hidden></div>
  <div class="bar"><span><b>Report a missed ad</b> — click the ad. <span class="muted">↑ larger · ↓ smaller · Esc cancel</span></span><button class="ghost" data-act="cancel">Cancel</button></div>`;
  document.documentElement.appendChild(host);

  const hl = root.querySelector('.hl'), tag = root.querySelector('.tag'), bar = root.querySelector('.bar');
  let target = null, selected = null, picking = true, previewStyle = null, chain = [];
  const send = (m) => chrome.runtime.sendMessage(m);

  function place(el, cls) {
    if (!el) { hl.hidden = tag.hidden = true; return; }
    const r = el.getBoundingClientRect();
    Object.assign(hl.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    hl.className = 'hl' + (cls ? ' ' + cls : '');
    hl.hidden = false;
    tag.hidden = false;
    tag.textContent = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${[...el.classList].slice(0, 2).map((c) => '.' + c).join('')}  ${Math.round(r.width)}×${Math.round(r.height)}`;
    Object.assign(tag.style, { left: Math.max(4, r.left) + 'px', top: Math.max(4, r.top - 28) + 'px' });
  }
  const under = (x, y) => document.elementsFromPoint(x, y).find((e) => e !== host && !host.contains(e) && e !== document.documentElement && e !== document.body);

  const onMove = (e) => { if (!picking) return; target = under(e.clientX, e.clientY); chain = []; place(target); };
  const onClick = (e) => {
    if (!picking) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    const t = target || under(e.clientX, e.clientY);
    if (t) choose(t);
  };
  const swallow = (e) => { if (picking) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); cleanup(); return; }
    const cur = picking ? target : selected;
    if (!cur) return;
    if (e.key === 'ArrowUp' && cur.parentElement && cur.parentElement !== document.body) { e.preventDefault(); chain.push(cur); setCur(cur.parentElement); }
    if (e.key === 'ArrowDown' && chain.length) { e.preventDefault(); setCur(chain.pop()); }
  };
  function setCur(el) { if (picking) { target = el; place(el); } else { choose(el, true); } }

  addEventListener('mousemove', onMove, true);
  addEventListener('click', onClick, true);
  ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick'].forEach((t) => addEventListener(t, swallow, true));
  addEventListener('keydown', onKey, true);
  bar.querySelector('[data-act=cancel]').onclick = () => cleanup();

  function cleanup() {
    removeEventListener('mousemove', onMove, true);
    removeEventListener('click', onClick, true);
    ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick'].forEach((t) => removeEventListener(t, swallow, true));
    removeEventListener('keydown', onKey, true);
    if (previewStyle) previewStyle.remove();
    host.remove();
    delete window.__aegisPicker;
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let panel = null;

  async function choose(el, keepChain) {
    picking = false;
    selected = el;
    if (!keepChain) chain = [];
    bar.hidden = true;
    place(el, 'sel');
    const cand = S.describe(el, 'ad');
    if (!panel) { panel = document.createElement('div'); panel.className = 'panel'; root.appendChild(panel); }
    panel.innerHTML = '<h3>Analysing element…</h3><div class="muted">Checking your filters and every trusted list stored on this device.</div>';
    let res;
    try { res = await send({ type: 'picker:analyze', url: location.href, candidate: cand }); } catch (e) { res = { error: String(e) }; }
    if (!res || res.error) { panel.innerHTML = `<h3>Analysis failed</h3><div class="muted">${esc(res?.error || 'Extension not reachable')}</div><div class="row" style="margin-top:12px"><button data-act="close">Close</button></div>`; panel.querySelector('[data-act=close]').onclick = cleanup; return; }
    render(el, cand, res);
  }

  function existingMatches(el, listMatches) {
    const out = [];
    const seen = new Set();
    for (const m of listMatches) {
      if (seen.has(m.selector)) continue;
      let hit = false;
      try { hit = el.matches(m.selector) || !!el.closest(m.selector) || !!el.querySelector(m.selector); } catch { /* invalid */ }
      if (hit) { seen.add(m.selector); out.push(m); }
      if (out.length >= 4) break;
    }
    return out;
  }

  function render(el, cand, res) {
    const a = res.analysis;
    const host = location.hostname.replace(/^www\./, '');
    const existing = existingMatches(el, res.listMatches || []);
    const hostOpts = (res.hostFindings || []).filter((h) => h.thirdParty && !h.activeRule);
    const activeHosts = (res.hostFindings || []).filter((h) => h.activeRule);
    const conf = a.confidence;
    panel.innerHTML = `
      <div class="row" style="justify-content:space-between"><h3>${esc(a.description)}</h3><span class="chip c-${conf}">${conf[0].toUpperCase() + conf.slice(1)} confidence · ${Math.round(a.score * 100)}%</span></div>
      <div class="lbl" style="margin-top:10px">Why</div>
      <ul>${a.reasons.length ? a.reasons.map((r) => `<li>${esc(r)}</li>`).join('') : '<li class="muted">No typical ad signals found — you know this page better than the heuristics do.</li>'}</ul>
      ${existing.length ? `<div class="sec"><div class="lbl">Existing rules that target this</div>${existing.map((m, i) => `<div class="match"><div><code>${esc(m.selector)}</code></div><div class="muted">${esc(m.listName)} — ${m.listId === 'custom' ? 'your rule' : 'available in a trusted list'}</div><button style="margin-top:6px" data-use="${i}">Use this rule</button></div>`).join('')}</div>` : ''}
      ${activeHosts.length ? `<div class="sec"><div class="lbl">Already blocked network sources</div>${activeHosts.map((h) => `<div class="muted">• ${esc(h.host)} — blocked by ${esc(h.activeRule.source)}</div>`).join('')}<div class="muted" style="margin-top:4px">The leftover box can be hidden with the rule below.</div></div>` : ''}
      <div class="sec"><div class="lbl">Proposed rule (editable)</div>
        <input type="text" id="rule" value="${esc(a.rule || (host + '##' + (cand.selector || '')))}" spellcheck="false">
        <div class="row" style="justify-content:space-between;margin-top:6px"><span class="muted" id="mc"></span><span id="risk" class="r-${a.risk.level}">Risk: ${a.risk.level}</span></div>
        <div class="muted" id="risknotes">${a.risk.notes.map(esc).join(' ')}</div>
        ${hostOpts.map((h, i) => `<label class="cb"><input type="checkbox" data-host="${i}" ${h.availableRule ? 'checked' : ''}><span>Also block <b>${esc(h.host)}</b> on all sites${h.availableRule ? ` <span class="muted">(listed in ${esc(h.availableRule.source)} as ${esc(h.availableRule.cat)})</span>` : ' <span class="muted">(not on any list — only if you are sure)</span>'}</span></label>`).join('')}
      </div>
      <div class="row sec" style="justify-content:space-between">
        <div class="row"><button data-act="larger" title="Select the parent element">Larger</button><button data-act="preview">Preview</button><button data-act="more" title="Download more trusted lists and search them">Search more lists</button></div>
        <div class="row"><button class="ghost" data-act="cancel">Cancel</button><button class="primary" data-act="save">Block element</button></div>
      </div>
      <div class="muted" style="margin-top:10px;font-size:11.5px">Saved as a local rule you can edit or undo anytime in Dashboard → Custom Rules. Nothing about this page leaves your computer.</div>`;
    const input = panel.querySelector('#rule');
    const mc = panel.querySelector('#mc');
    const selOf = () => { const v = input.value.trim(); const i = v.indexOf('##'); return i >= 0 ? v.slice(i + 2) : null; };
    const updateCount = () => {
      const s = selOf();
      let n = 0, ok = true;
      try { n = s ? document.querySelectorAll(s).length : 0; } catch { ok = false; }
      mc.textContent = !s ? 'Rule is not an element-hiding rule.' : ok ? `Matches ${n} element${n === 1 ? '' : 's'} on this page` : 'Invalid selector';
      mc.style.color = ok && n > 0 && n <= 8 ? '' : '#fbbf24';
      return ok;
    };
    updateCount();
    input.addEventListener('input', () => { updateCount(); if (previewStyle) doPreview(true); });
    existing.forEach((m, i) => {
      panel.querySelector(`[data-use="${i}"]`).onclick = () => { input.value = (m.scope === '*' ? '' : host) + '##' + m.selector; updateCount(); };
    });
    let tested = false;
    function doPreview(force) {
      if (previewStyle && !force) { previewStyle.remove(); previewStyle = null; panel.querySelector('[data-act=preview]').textContent = 'Preview'; place(selected, 'sel'); return; }
      const s = selOf();
      if (!s) return;
      if (!previewStyle) { previewStyle = document.createElement('style'); previewStyle.setAttribute('data-aegis-ui', ''); document.documentElement.appendChild(previewStyle); }
      previewStyle.textContent = `${s}{display:none!important}`;
      tested = true;
      hl.hidden = tag.hidden = true;
      panel.querySelector('[data-act=preview]').textContent = 'Stop preview';
    }
    panel.querySelector('[data-act=preview]').onclick = () => doPreview(false);
    panel.querySelector('[data-act=larger]').onclick = () => { if (selected.parentElement && selected.parentElement !== document.body) { chain.push(selected); choose(selected.parentElement, true); } };
    panel.querySelector('[data-act=cancel]').onclick = cleanup;
    panel.querySelector('[data-act=more]').onclick = async (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'Downloading lists…';
      const r = await send({ type: 'picker:fetch-more' });
      ev.target.textContent = r?.fetched ? `Searched ${r.fetched} more lists` : 'All lists already searched';
      if (r?.fetched) choose(selected, true);
    };
    panel.querySelector('[data-act=save]').onclick = async (ev) => {
      if (!updateCount()) return;
      const rules = [input.value.trim()];
      panel.querySelectorAll('input[data-host]:checked').forEach((cb) => {
        const h = hostOpts[+cb.dataset.host];
        rules.push(`||${h.availableRule ? h.availableRule.domain : S.base(h.host)}^$third-party`);
      });
      ev.target.disabled = true;
      const r = await send({ type: 'picker:save', url: location.href, rules, selector: selOf(), reason: `Reported missed ad: ${a.description}`, confidence: a.confidence, signals: a.signals, tested, adHosts: cand.hosts });
      if (r?.error) { ev.target.disabled = false; mc.textContent = r.error; mc.style.color = '#fb7185'; return; }
      if (previewStyle) { previewStyle.remove(); previewStyle = null; }
      panel.remove(); panel = null; hl.hidden = tag.hidden = true;
      const t = document.createElement('div');
      t.className = 'toast';
      t.innerHTML = `<span>✓ Blocked. ${rules.length > 1 ? rules.length + ' rules saved.' : 'Rule saved.'}</span><button data-act="undo">Undo</button><button class="ghost" data-act="x">Close</button>`;
      root.appendChild(t);
      const timer = setTimeout(cleanup, 9000);
      t.querySelector('[data-act=x]').onclick = () => { clearTimeout(timer); cleanup(); };
      t.querySelector('[data-act=undo]').onclick = async () => {
        clearTimeout(timer);
        await send({ type: 'picker:undo', ruleIds: r.ruleIds, selector: selOf() });
        t.innerHTML = '<span>Undone — the rule was removed.</span>';
        setTimeout(cleanup, 3000);
      };
    };
  }

  window.__aegisPicker = { focus() {} };
})();
