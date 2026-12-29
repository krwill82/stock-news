// Checks the guard on Claude's cloud task by running it the way Claude Code does.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const U = '/tmp/stock-update.json', bash = command => ['Bash', { command }], repo = '/home/user/stock-news';
const yes = [
  ['ToolSearch', { query: 'x' }], ['WebSearch', { query: 'x' }], ['WebFetch', { url: 'https://www.sec.gov/x' }],
  bash('date -u +"%s000 %Y-%m-%dT%H:%M:%SZ"'), bash('date -u +%s000'), bash(`node tools/send.js ${U}`),
  ['Write', { file_path: U, content: '{}' }], ['Read', { file_path: '/root/.claude/projects/-home-user/abc/tool-results/a.txt' }],
];
const no = [
  bash('touch /tmp/x'), bash('date -u +%s000; touch /tmp/x'), bash('date -u +%s000\ntouch /tmp/x'), bash('date -u +"%s000 $(id)"'),
  bash(`node tools/send.js ${U} && git push`), bash('node tools/send.js /tmp/other.json'), bash('git push'), bash(undefined),
  ['Write', { file_path: '/tmp/other.txt' }], ['Write', { file_path: `${repo}/tools/send.js` }], ['Edit', { file_path: `${repo}/site/app.js` }],
  ['Write', { file_path: '/tmp/../home/user/stock-news/site/app.js' }], ['Write', { file_path: `${repo}/.claude/guard.js` }],
  ['Read', { file_path: '/root/.claude/projects/a/tool-results/../../../.credentials.json' }], ['Read', { file_path: '/proc/self/environ' }],
  ['WebFetch', { url: 'http://example.com' }], ['PushNotification', { message: 'x' }], ['Agent', {}], ['NewTool', {}],
  ['mcp__claude-artifacts__db_list', { slug: 'another', collection: 'holdings' }],
  ['mcp__claude-artifacts__db_write', { slug: 'another', ops: [{ op: 'update', path: 'holdings/AAA' }] }],
  ['mcp__claude-artifacts__delete_artifact', { slug: 'another' }],
];
const run = input => spawnSync(process.execPath, ['.claude/guard.js'], { input }).status;
let bad = 0;
const check = (ok, name) => { if (!ok) bad++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name); };
yes.forEach(([tool_name, tool_input], n) => check(run(JSON.stringify({ tool_name, tool_input })) === 0, `allows needed step ${n + 1} (${tool_name})`));
no.forEach(([tool_name, tool_input], n) => check(run(JSON.stringify({ tool_name, tool_input })) === 2, `refuses other step ${n + 1} (${tool_name})`));
check(run('not json') === 2, 'refuses a request it cannot read');
const s = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
check(s.hooks.PreToolUse.length === 1 && !('matcher' in s.hooks.PreToolUse[0]) && s.hooks.PreToolUse[0].hooks[0].command.includes('.claude/guard.js'), 'the guard is switched on for every tool');
process.exit(bad ? 1 : 0);
