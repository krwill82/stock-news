// Run by GitHub after a push: one notification for each new story, and a welcome for a new phone.
import { execFileSync } from 'node:child_process';
import { encryptPush, notifications, pushHeaders } from '../site/lib.js';
import { config, list, updates, phones } from './store.js';

const before = process.env.BEFORE || '';
if (!/^[0-9a-f]{40}$/.test(before) || /^0+$/.test(before)) { console.log('Nothing to compare with'); process.exit(0); }
const added = new Set(execFileSync('git', ['diff', '--name-only', '--diff-filter=A', before, 'HEAD', '--', 'inbox', 'subs'], { encoding: 'utf8' })
  .split('\n').filter(Boolean));
const vapid = JSON.parse(process.env.VAPID_PRIVATE_KEY);

async function send(subs, messages) {
  let ok = 0, gone = 0, failed = 0;
  for (const m of messages) for (const s of subs) {
    if (s.gone) continue;
    try {
      const r = await fetch(s.endpoint, { method: 'POST', headers: await pushHeaders(s.endpoint, vapid, config.contact), body: await encryptPush(s, m), signal: AbortSignal.timeout(15000) });
      if (r.ok) ok++;
      else if (r.status === 404 || r.status === 410) { s.gone = true; gone++; }
      else { failed++; console.log(`::warning::A notification was refused with status ${r.status}`); }
    } catch (e) { failed++; }
  }
  console.log(`${messages.length} message(s): ${ok} sent, ${failed} failed, ${gone} phone(s) no longer subscribed`);
  if (failed) process.exitCode = 1;
}

const subs = list('subs'), inbox = list('inbox');
const newPhones = await phones(subs.filter(f => added.has(f)));
if (newPhones.length) await send(newPhones, [{ title: 'Notifications are working', body: 'New stories will arrive like this.', tag: 'welcome' }]);

const due = notifications(await updates(inbox.filter(f => !added.has(f))), await updates(inbox.filter(f => added.has(f))), Date.now());
if (due.length) await send(await phones(subs), due);
else console.log('No new stories');
