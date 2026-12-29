// Fetches the locked feed, asks for the passphrase once, and hands the stories to app.js.
import { feedKey, unlockFeed } from './lib.js';

const $ = id => document.getElementById(id);
const config = fetch('config.json').then(r => r.json());
let key = null, listener = null, last = '';
export const state = { phones: null, config };

// The phone keeps a key made from the passphrase, not the passphrase itself, and it can't be copied out.
const idb = (mode, f) => new Promise((ok, no) => {
  const o = indexedDB.open('stocknews-app', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('keys');
  o.onerror = () => no(o.error);
  o.onsuccess = () => { const r = f(o.result.transaction('keys', mode).objectStore('keys')); r.onsuccess = () => { ok(r.result); o.result.close(); }; r.onerror = () => no(r.error); };
});

function lock(message) {
  $('lock').hidden = false;
  $('lockmsg').textContent = message || '';
}

async function load() {
  let box;
  try {
    const r = await fetch('feed.enc', { cache: 'no-store' });
    if (r.status === 404) return lock('The feed isn’t ready yet. Try again in a few minutes.');
    if (!r.ok) return;
    box = await r.json();
  } catch (e) { return; }                                   // offline with nothing saved
  if (!key) { try { key = await idb('readonly', s => s.get('feed')); } catch (e) { /* ask again */ } }
  if (!key) return lock();
  if (box.d === last) return;
  let feed;
  try { feed = await unlockFeed(box, key); } catch (e) { key = null; return lock('Enter your passphrase again. It may have been changed.'); }
  last = box.d;
  $('lock').hidden = true;
  state.phones = feed.phones || [];
  listener?.({ docs: Object.values(feed.holdings).map(v => ({ id: v.ticker, data: () => v })), metadata: {} });
  dispatchEvent(new Event('feedopened'));
}

$('lockform').addEventListener('submit', async e => {
  e.preventDefault();
  const b = $('unlock'), typed = $('pass').value;
  if (!typed) return;
  b.disabled = true; $('lockmsg').textContent = 'Checking…';
  try {
    const c = await config, box = await (await fetch('feed.enc', { cache: 'no-store' })).json(), k = await feedKey(typed, c.salt, c.iterations);
    try { await unlockFeed(box, k); } catch (err) { $('lockmsg').textContent = 'That passphrase isn’t right. Capitals and spaces matter.'; return; }
    key = k; $('pass').value = '';
    await idb('readwrite', s => s.put(k, 'feed')).catch(() => {});
    await load();
  } catch (err) { $('lockmsg').textContent = 'Couldn’t reach the feed. Check your connection and try again.'; }
  finally { b.disabled = false; }
});

const db = { collection: () => ({ onSnapshot(f) { listener = f; load(); return () => {}; } }) };
window.claude = { use: async n => n === 'db' ? db : null };
setInterval(load, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
