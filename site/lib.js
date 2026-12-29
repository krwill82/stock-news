// Shared by the app (in the browser) and the tools (in Node): encryption, merging and web push.
// Uses only what browsers and Node have built in, so there are no packages to trust.
const S = globalThis.crypto.subtle;
const te = new TextEncoder(), td = new TextDecoder();
const rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n));

export const b64 = u => { let s = ''; for (const c of new Uint8Array(u)) s += String.fromCharCode(c); return btoa(s); };
export const b64u = u => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

// Pad to a multiple of 4 KB so the size of a file doesn't show how much news there was.
const pack = (obj, block = 4096) => { const t = te.encode(JSON.stringify(obj)); return join(t, new Uint8Array((block - t.length % block) % block).fill(32)); };
const unpack = buf => JSON.parse(td.decode(buf));

// ---------- locked with the public key: only GitHub's secret can open it ----------
export async function seal(obj, publicKey, purpose) {
  const pub = await S.importKey('spki', unb64(publicKey), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const raw = rand(32), iv = rand(12);
  const key = await S.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const d = await S.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(purpose) }, key,
    pack(obj, purpose === 'subs' ? 256 : 4096));           // a phone's code has to fit in a link
  return { v: 1, k: b64(await S.encrypt('RSA-OAEP', pub, raw)), iv: b64(iv), d: b64(d) };
}
export const importPrivate = pkcs8 => S.importKey('pkcs8', unb64(pkcs8), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
export async function unseal(box, priv, purpose) {
  const key = await S.importKey('raw', await S.decrypt('RSA-OAEP', priv, unb64(box.k)), 'AES-GCM', false, ['decrypt']);
  return unpack(await S.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: te.encode(purpose) }, key, unb64(box.d)));
}

// ---------- locked with the passphrase: what the phone opens ----------
export async function feedKey(passphrase, salt, iterations) {
  const base = await S.importKey('raw', te.encode(passphrase.normalize('NFKC').trim()), 'PBKDF2', false, ['deriveKey']);
  return S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function lockFeed(feed, key) {
  const iv = rand(12);
  return { v: 1, iv: b64(iv), d: b64(await S.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode('feed') }, key, pack(feed))) };
}
export const unlockFeed = async (box, key) =>
  unpack(await S.decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: te.encode('feed') }, key, unb64(box.d)));

export const phoneId = async endpoint => b64u((await S.digest('SHA-256', te.encode(endpoint))).slice(0, 12));

// ---------- merging (same rules as the hourly task) ----------
const KEEP_DAYS = 14, MAX_ITEMS = 40;
const KINDS = ['sec', 'official', 'reporting', 'analyst', 'unconfirmed'];
const TEXT = { headline: 300, outlet: 80, summary: 600, why: 900, alert: 200, firm: 80, rating: 80, target: 60, conflict: 300, form: 30 };
const KEEP_OLD = ['time', 'url', 'firm', 'rating', 'target', 'conflict', 'form', 'view', 'why', 'alert'];

const urlKey = i => String(i.url || '').toLowerCase().replace(/^https:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
const headKey = i => String(i.headline || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const accession = i => (/^https:\/\/www\.sec\.gov\/.*\/(\d{18})(\/|$)/.exec(i.url || '') || [])[1];
const same = (a, b) => (urlKey(a) && urlKey(a) === urlKey(b)) || (headKey(a) && headKey(a) === headKey(b)) ||
  (accession(a) && accession(a) === accession(b));

function clean(n, now) {
  const i = { kind: KINDS.includes(n.kind) ? n.kind : 'reporting' };
  for (const [k, max] of Object.entries(TEXT)) if (n[k] != null) i[k] = String(n[k]).slice(0, max);
  i.date = /^\d{4}-\d\d-\d\d$/.test(n.date) ? n.date : '';
  i.time = /^\d\d:\d\d$/.test(n.time) ? n.time : '';
  i.url = /^https:\/\//.test(n.url || '') ? String(n.url).slice(0, 800) : '';
  i.view = ['bullish', 'bearish', 'mixed', 'neutral'].includes(n.view) ? n.view : '';
  i.seen = Number.isFinite(n.seen) ? n.seen : now;
  return i;
}
export function itemTime(i) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(i.date || '');
  if (!m) return i.seen || 0;
  const t = /^(\d\d):(\d\d)$/.exec(i.time || '') || [0, 12, 0];
  return Date.UTC(+m[1], m[2] - 1, +m[3], +t[1], +t[2]);
}

/** Rebuild the feed from updates, oldest first. */
export function buildFeed(updates, now) {
  const H = new Map();
  let updatedAt = 0;
  for (const u of updates) {
    const at = u.generatedAt || now;
    updatedAt = Math.max(updatedAt, at);
    // every update lists all the stocks in the feed, so one that is missing was removed
    const listed = new Set(u.stocks.map(s => s.ticker));
    for (const t of [...H.keys()]) if (!listed.has(t)) H.delete(t);
    for (const s of u.stocks) {
      const h = H.get(s.ticker) || { ticker: s.ticker, name: '', items: [] };
      if (s.name) h.name = String(s.name).slice(0, 80);
      h.fetchedAt = s.fetchedAt || at;
      h.added = s.added || 0;
      H.set(s.ticker, h);
    }
    for (const n of u.items || []) {
      const h = H.get(n.ticker);
      if (!h || !n.headline) continue;
      const i = clean(n, at), old = h.items.find(o => same(o, i));
      if (!old) { h.items.push(i); continue; }
      for (const [k, v] of Object.entries(i)) if (k !== 'seen' && (v || !KEEP_OLD.includes(k))) old[k] = v;
    }
  }
  const cut = now - KEEP_DAYS * 864e5, holdings = {};
  for (const h of H.values()) {
    h.items = h.items.filter(i => itemTime(i) >= cut).sort((a, b) => itemTime(b) - itemTime(a)).slice(0, MAX_ITEMS);
    holdings[h.ticker] = h;
  }
  return { updatedAt, holdings };
}

/** The notifications due when the updates in `added` arrive on top of `before`. */
export function notifications(before, added, now) {
  if (!added.length || added.every(u => u.seed)) return [];
  const old = buildFeed(before, now).holdings, cur = buildFeed([...before, ...added], now).holdings, out = [];
  for (const h of Object.values(cur)) {
    const had = old[h.ticker];
    const fresh = h.items.filter(i => !had || !had.items.some(o => same(o, i)));
    if (!fresh.length) continue;
    if (!had || !had.items.length) {
      if (fresh.length > 1) { out.push({ title: `${h.ticker}: ${fresh.length} stories added to your feed`, body: h.name, tag: h.ticker }); continue; }
    }
    for (const i of fresh.reverse()) out.push({
      title: `${h.ticker}: ${i.headline}`.slice(0, 140),
      body: (i.alert ? 'Big news: ' + i.alert : i.summary || '').slice(0, 220),
      tag: (h.ticker + headKey(i)).slice(0, 60),
    });
  }
  return out;
}

/** Check an update written by the hourly task. Returns a list of problems. */
export function problems(u) {
  const p = [];
  if (!u || typeof u !== 'object') return ['not an object'];
  if (!Array.isArray(u.stocks) || !u.stocks.length) p.push('"stocks" must list every stock in the feed');
  else if (u.stocks.some(s => !s || typeof s.ticker !== 'string' || !s.ticker)) p.push('every stock needs a "ticker"');
  if (!Array.isArray(u.items)) p.push('"items" must be a list (it can be empty)');
  else u.items.forEach((i, n) => {
    if (!i || !i.headline || !i.ticker) p.push(`item ${n + 1} needs "ticker" and "headline"`);
    else if (Array.isArray(u.stocks) && !u.stocks.some(s => s && s.ticker === i.ticker)) p.push(`item ${n + 1}: its ticker is not in "stocks"`);
  });
  return p;
}

// ---------- web push (RFC 8291 encryption, RFC 8292 sender signature) ----------
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
export const goodSubscription = s => {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.test(u.hostname) && unb64(s.keys.p256dh).length === 65 && unb64(s.keys.auth).length === 16;
  } catch (e) { return false; }
};
async function hkdf(salt, ikm, info, length) {
  const k = await S.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, length * 8));
}
export async function encryptPush(sub, payload) {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const theirs = unb64(sub.keys.p256dh), auth = unb64(sub.keys.auth), salt = rand(16);
  const mine = await S.generateKey(curve, true, ['deriveBits']);
  const mineRaw = new Uint8Array(await S.exportKey('raw', mine.publicKey));
  const shared = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', theirs, curve, false, []) }, mine.privateKey, 256));
  const ikm = await hkdf(auth, shared, join(te.encode('WebPush: info\0'), theirs, mineRaw), 32);
  const key = await S.importKey('raw', await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, key, join(te.encode(JSON.stringify(payload)), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), mineRaw, body);
}
export async function pushHeaders(endpoint, vapidJwk, contact) {
  const { x, y } = vapidJwk, part = o => b64u(te.encode(JSON.stringify(o)));
  const unsigned = part({ typ: 'JWT', alg: 'ES256' }) + '.' +
    part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact });
  const key = await S.importKey('jwk', vapidJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await S.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(unsigned));
  return {
    Authorization: `vapid t=${unsigned}.${b64u(sig)}, k=${b64u(join(new Uint8Array([4]), unb64(x), unb64(y)))}`,
    'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high',
  };
}
