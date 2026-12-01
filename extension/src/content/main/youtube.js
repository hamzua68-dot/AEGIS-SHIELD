// Aegis Shield — YouTube ad filtering (MAIN world, document_start).
// Removes ad descriptors from YouTube player data before the player reads
// them, so pre-roll / mid-roll / post-roll ads are never scheduled.
// Fallbacks (skip button, fast-forward) live in the content script.
// Limitation: ads stitched into the video stream server-side cannot be removed.
(() => {
  if (window.__aegisYT) return;
  window.__aegisYT = true;
  const KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams'];
  const prune = (o) => {
    if (!o || typeof o !== 'object') return o;
    try {
      for (const k of KEYS) if (k in o) delete o[k];
      if (o.playerResponse && typeof o.playerResponse === 'object') for (const k of KEYS) delete o.playerResponse[k];
      if (Array.isArray(o)) for (const x of o) if (x && x.playerResponse) for (const k of KEYS) delete x.playerResponse[k];
    } catch (e) { /* never break the player */ }
    return o;
  };
  const parse = JSON.parse;
  JSON.parse = function (...a) { return prune(parse.apply(this, a)); };
  const rjson = Response.prototype.json;
  Response.prototype.json = function (...a) { return rjson.apply(this, a).then(prune); };
  for (const name of ['ytInitialPlayerResponse', 'ytInitialData']) {
    let v = window[name];
    try {
      Object.defineProperty(window, name, { configurable: true, get: () => v, set: (x) => { v = prune(x); } });
    } catch (e) { /* already defined */ }
  }
})();
