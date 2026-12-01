// Aegis Shield — pop-up / pop-under guard (MAIN world).
// Blocks window.open() calls to other sites when the click that triggered them
// was not on a link or button (the classic "click anywhere -> ad tab" trick).
// Real pop-ups such as "Sign in with…" are opened from buttons and still work.
(() => {
  if (window.__aegisPG) return;
  window.__aegisPG = true;
  let lastClick = null, lastClickTs = 0;
  addEventListener('click', (e) => { lastClick = e.target; lastClickTs = Date.now(); }, true);
  addEventListener('pointerdown', (e) => { lastClick = e.target; lastClickTs = Date.now(); }, true);
  const interactive = 'a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[role=menuitem],[role=tab],[onclick],[contenteditable]';
  const orig = window.open;
  const sameSite = (u) => {
    try {
      const h = new URL(u, location.href).hostname;
      const base = (x) => x.split('.').slice(-2).join('.');
      return base(h) === base(location.hostname);
    } catch (e) { return true; }
  };
  window.open = function (url, ...rest) {
    try {
      const recent = Date.now() - lastClickTs < 1500;
      const onControl = lastClick && lastClick.closest && lastClick.closest(interactive);
      if (url && !sameSite(String(url)) && (!recent || !onControl)) {
        window.postMessage({ __aegis: 'popup-blocked' }, '*');
        return null;
      }
    } catch (e) { /* fall through */ }
    return orig.call(this, url, ...rest);
  };
})();
