// Checks that run before every publish. Everything here is made up: no real keys, stocks or news.
import * as L from '../site/lib.js';

export async function run() {
  const results = [], S = globalThis.crypto.subtle;
  const check = (name, ok) => results.push([name, !!ok]);
  const fails = async f => { try { await f(); return false; } catch (e) { return true; } };

  const kp = await S.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
  const pub = L.b64(await S.exportKey('spki', kp.publicKey)), priv = await L.importPrivate(L.b64(await S.exportKey('pkcs8', kp.privateKey)));
  const box = await L.seal({ a: 'secret → text' }, pub, 'inbox');
  check('locked update opens with the private key', (await L.unseal(box, priv, 'inbox')).a === 'secret → text');
  check('locked update does not show its text', !JSON.stringify(box).includes('secret') && !atob(box.d).includes('secret'));
  check('an update cannot pass as a phone', await fails(() => L.unseal(box, priv, 'subs')));
  const altered = L.unb64(box.d); altered[5] ^= 1;
  check('an altered update is refused', await fails(() => L.unseal({ ...box, d: L.b64(altered) }, priv, 'inbox')));
  check('small and larger updates are the same size', (await L.seal({ a: 'x'.repeat(3000) }, pub, 'inbox')).d.length === box.d.length);

  const salt = L.b64(new Uint8Array(16).fill(7)), key = await L.feedKey('example words for testing', salt, 1000);
  const feedBox = await L.lockFeed({ holdings: {} }, key);
  check('feed opens with the passphrase', (await L.unlockFeed(feedBox, await L.feedKey(' example words for testing ', salt, 1000))).holdings);
  check('feed stays shut with a wrong passphrase', await fails(async () => L.unlockFeed(feedBox, await L.feedKey('Example words for testing', salt, 1000))));

  const now = Date.UTC(2026, 5, 15, 12), t = d => now - d * 864e5;
  const st = (...x) => x.map(ticker => ({ ticker, name: ticker + ' Inc', fetchedAt: now }));
  const A = { ticker: 'AAA', headline: 'First story', url: 'https://www.example.com/one?x=1', date: '2026-06-14', time: '10:00', kind: 'official', why: 'Because', seen: t(1) };
  const base = { seed: true, generatedAt: t(1), stocks: st('AAA', 'BBB'), items: [A, { ticker: 'BBB', headline: 'B story', date: '2026-06-13', seen: t(2) }] };
  const upd = (items, stocks = st('AAA', 'BBB')) => ({ generatedAt: now, stocks, items });
  const feed = (...u) => L.buildFeed(u, now).holdings;

  let f = feed(base, upd([{ ...A, url: 'https://example.com/one/', headline: 'First story, updated', why: '', seen: now }]));
  check('same address updates the story', f.AAA.items.length === 1 && f.AAA.items[0].headline === 'First story, updated');
  check('an update keeps the old reason and first-seen time', f.AAA.items[0].why === 'Because' && f.AAA.items[0].seen === t(1));
  const sec = p => ({ ticker: 'AAA', kind: 'sec', headline: 'Filing ' + p, date: '2026-06-14', seen: now, url: 'https://www.sec.gov/Archives/edgar/data/' + p });
  f = feed(base, upd([sec('1/000121390026133286/ownership.xml'), sec('2/000121390026133286/0001213900-26-133286-index.htm')]));
  check('one filing at two addresses is one story', f.AAA.items.length === 2);
  check('a removed stock disappears', !feed(base, upd([], st('AAA'))).BBB);
  check('a story older than 14 days is dropped', feed(base, upd([{ ticker: 'AAA', headline: 'Old', date: '2026-05-20', seen: now }])).AAA.items.length === 1);
  check('only https links are kept', feed(base, upd([{ ticker: 'AAA', headline: 'Link', date: '2026-06-15', url: 'javascript:alert(1)', seen: now }])).AAA.items[0].url === '');

  const n = (...u) => L.notifications([base], u, now);
  const two = [{ ticker: 'AAA', headline: 'Second story', date: '2026-06-15', summary: 'Plain', seen: now }, { ticker: 'BBB', headline: 'Third story', date: '2026-06-15', alert: 'CEO leaving', seen: now }];
  check('the first load sends nothing', L.notifications([], [base], now).length === 0);
  check('each new story sends one notification', n(upd(two)).length === 2);
  check('big news is marked', n(upd(two)).some(m => m.body === 'Big news: CEO leaving'));
  check('a repeated story sends nothing', n(upd([A])).length === 0 && L.notifications([base, upd(two)], [upd(two)], now).length === 0);
  const many = [1, 2, 3].map(x => ({ ticker: 'CCC', headline: 'New stock story ' + x, date: '2026-06-15', seen: now }));
  check('a newly added stock sends one notification', n(upd(many, st('AAA', 'BBB', 'CCC'))).length === 1);

  check('a good update passes', L.problems(upd(two)).length === 0);
  check('a broken update is refused', L.problems({ stocks: [], items: [{}] }).length === 2 && L.problems(upd([{ ticker: 'ZZZ', headline: 'x' }])).length === 1);

  const ec = await S.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const h = await L.pushHeaders('https://fcm.googleapis.com/fcm/send/x', await S.exportKey('jwk', ec.privateKey), 'https://example.com');
  const [, jwt] = /^vapid t=([^,]+), k=/.exec(h.Authorization), [a, b, sig] = jwt.split('.');
  check('the sender signature is valid', await S.verify({ name: 'ECDSA', hash: 'SHA-256' }, ec.publicKey, L.unb64(sig), new TextEncoder().encode(a + '.' + b)));
  const sub = e => ({ endpoint: e, keys: { p256dh: L.b64u(new Uint8Array(65)), auth: L.b64u(new Uint8Array(16)) } });
  check('only real push services are used', L.goodSubscription(sub('https://fcm.googleapis.com/x')) && !L.goodSubscription(sub('https://example.com/x')) && !L.goodSubscription(sub('https://fcm.googleapis.com.example.com/x')));
  return results;
}

if (typeof process !== 'undefined' && process.argv) {
  const r = await run();
  for (const [name, ok] of r) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (r.some(x => !x[1])) process.exit(1);
}
