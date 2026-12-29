// Reads the encrypted files in inbox/ (hourly updates) and subs/ (phones that want notifications).
// This repository's logs are public: never print a stock, a headline or a phone's address.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { importPrivate, unseal, goodSubscription } from '../site/lib.js';

export const config = JSON.parse(readFileSync('site/config.json', 'utf8'));
export const list = dir => (existsSync(dir) ? readdirSync(dir) : []).filter(f => /^[\w-]+\.enc$/.test(f)).sort().map(f => `${dir}/${f}`);

let priv;
export async function readAll(files, purpose) {
  priv ??= await importPrivate(process.env.INBOX_PRIVATE_KEY);
  const out = [];
  let bad = 0;
  for (const f of files) {
    try { out.push(await unseal(JSON.parse(readFileSync(f, 'utf8')), priv, purpose)); } catch (e) { bad++; }
  }
  if (bad) console.log(`::warning::${bad} file(s) in ${purpose} could not be opened and were skipped`);
  return out;
}
export const updates = files => readAll(files, 'inbox');
export const phones = async files => (await readAll(files, 'subs')).filter(goodSubscription);
