// Run by GitHub: builds the site in _site/, with the feed locked by the owner's passphrase.
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { buildFeed, feedKey, lockFeed, phoneId } from '../site/lib.js';
import { config, list, updates, phones } from './store.js';

rmSync('_site', { recursive: true, force: true });
cpSync('site', '_site', { recursive: true });

const pass = process.env.FEED_PASSPHRASE;
if (!pass) {
  console.log('::warning::No passphrase has been set yet, so the app was published without its feed');
} else {
  const all = await updates(list('inbox'));
  if (!all.length) throw new Error('There are no updates to publish');
  const feed = buildFeed(all, Date.now());
  feed.phones = await Promise.all((await phones(list('subs'))).map(s => phoneId(s.endpoint)));
  writeFileSync('_site/feed.enc', JSON.stringify(await lockFeed(feed, await feedKey(pass, config.salt, config.iterations))));
  console.log(`Published the feed from ${all.length} update(s), for ${feed.phones.length} phone(s)`);
}
