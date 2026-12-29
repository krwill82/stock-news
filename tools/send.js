// Run by the hourly Claude task: node tools/send.js /tmp/stock-update.json
// Locks the update with the public key and pushes only the locked copy. The readable file is then deleted.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { problems, seal } from '../site/lib.js';

const file = resolve(process.argv[2] || '');
process.chdir(dirname(dirname(fileURLToPath(import.meta.url))));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

let update;
try { update = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error('The update file is not valid JSON: ' + e.message); process.exit(2); }
const bad = problems(update);
if (bad.length) { console.error('The update file has problems:\n- ' + bad.join('\n- ')); process.exit(2); }

const now = Date.now();
update.generatedAt = now;
delete update.seed;
const { publicKey } = JSON.parse(readFileSync('site/config.json', 'utf8'));
mkdirSync('inbox', { recursive: true });
writeFileSync(`inbox/${now}.enc`, JSON.stringify(await seal(update, publicKey, 'inbox')));
rmSync(file);

// stories are kept for 14 days, so older updates are no longer needed
for (const f of readdirSync('inbox')) if (/^\d{13}\.enc$/.test(f) && +f.slice(0, 13) < now - 16 * 864e5) rmSync(`inbox/${f}`);
git('add', '-A', '--', 'inbox');
git('commit', '-m', 'Update', '--', 'inbox');
for (let n = 1; ; n++) {
  try { git('push', 'origin', 'HEAD:main'); break; } catch (e) {
    if (n === 3) { console.error('Could not push: ' + (e.stderr || e.message)); process.exit(3); }
    git('pull', '--rebase', 'origin', 'main');
  }
}
console.log(`Sent: ${update.stocks.length} stock(s), ${update.items.length} item(s), encrypted`);
