// Aegis Shield — silence website notification-permission prompts (MAIN world).
// Sites asking without you clicking anything get "default" (as if dismissed).
// If you click a button that asks for notifications, the real prompt appears.
(() => {
  if (!window.Notification || window.__aegisNP) return;
  window.__aegisNP = true;
  const orig = Notification.requestPermission.bind(Notification);
  Notification.requestPermission = function (cb) {
    const activated = navigator.userActivation ? navigator.userActivation.isActive : false;
    if (activated || Notification.permission !== 'default') return orig(cb);
    const p = Promise.resolve('default');
    if (typeof cb === 'function') p.then(cb);
    return p;
  };
})();
