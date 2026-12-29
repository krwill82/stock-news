// Home-screen app and notifications.
import { b64u, phoneId, seal, unb64 } from './lib.js';
import { state } from './data.js';

const $ = id => document.getElementById(id);
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

(async () => {
  if (!('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register('sw.js');
  const reg = await navigator.serviceWorker.ready, b = $('pn');

  async function show() {
    if (!canPush || !state.phones) { b.hidden = true; return; }
    const blocked = Notification.permission === 'denied';
    const sub = Notification.permission === 'granted' ? await reg.pushManager.getSubscription() : null;
    const on = sub && state.phones.includes(await phoneId(sub.endpoint));
    b.hidden = !!on;
    b.disabled = blocked;
    b.textContent = blocked ? 'Notifications blocked' : sub ? 'Finish notifications' : 'Turn on notifications';
    if (on && $('setup').open) $('setup').close();
  }

  // There is no server to register with, so the phone's address is locked with the public key
  // and saved to the owner's repository by the owner.
  b.onclick = async () => {
    try {
      if (await Notification.requestPermission() !== 'granted') return;
      const c = await state.config;
      const sub = await reg.pushManager.getSubscription() ||
        await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(c.vapidPublic) });
      const code = JSON.stringify(await seal(sub.toJSON(), c.publicKey, 'subs'));
      const name = 'subs/' + b64u(crypto.getRandomValues(new Uint8Array(9))) + '.enc';
      $('gh').href = `https://github.com/${c.repo}/new/main?filename=${encodeURIComponent(name)}&value=${encodeURIComponent(code)}`;
      $('copy').onclick = async () => { await navigator.clipboard.writeText(code); $('copy').textContent = 'Copied'; };
      $('copy').textContent = 'Copy the code instead';
      $('setup').showModal();
    } catch (e) { alert('Could not turn on notifications: ' + (e.message || e)); }
    finally { show(); }
  };
  $('done').onclick = () => $('setup').close();

  // opening the app clears its notifications, and so the number on the icon
  const clear = async () => { try { (await reg.getNotifications()).forEach(n => n.close()); await navigator.clearAppBadge?.(); } catch (e) { /* not supported */ } };
  addEventListener('feedopened', show);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { clear(); show(); } });
  show(); clear();
})();
