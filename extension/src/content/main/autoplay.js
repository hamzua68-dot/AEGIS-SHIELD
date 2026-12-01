// Aegis Shield — stop media that autoplays WITH SOUND before you interact (MAIN world).
// Muted previews keep playing; anything you start yourself plays normally.
(() => {
  if (window.__aegisAP) return;
  window.__aegisAP = true;
  const activated = () => (navigator.userActivation ? navigator.userActivation.hasBeenActive : true);
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) {
    if (!activated() && !this.muted && this.volume > 0) {
      return Promise.reject(new DOMException('Autoplay with sound blocked by Aegis Shield', 'NotAllowedError'));
    }
    return play.apply(this, a);
  };
  addEventListener('play', (e) => {
    const m = e.target;
    if (m instanceof HTMLMediaElement && !activated() && !m.muted && m.volume > 0) m.pause();
  }, true);
})();
