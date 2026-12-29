// Runs before every tool Claude's cloud task uses here, and refuses anything the hourly refresh doesn't need.
// So even if a web page tricked the task, it could not change the app, run other commands or touch other data.
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const UPDATE = '/tmp/stock-update.json';
const FEED = '202fee30bd0edcb3ffe99c1396397eff0911187fb6637875499df4408e462972';                                  // hash of the private feed's id
const isFeed = s => createHash('sha256').update(String(s)).digest('hex') === FEED;
const COMMANDS = [
  /^date -u \+(%s000|"%s000( %Y-%m-%dT%H:%M:%SZ)?"|'%s000( %Y-%m-%dT%H:%M:%SZ)?')$/,
  /^(cd \/home\/user\/stock-news && )?node tools\/send\.js \/tmp\/stock-update\.json$/,
];
const SAVED = /^\/[\w./-]+\/\.claude\/projects\/[\w./-]+\/tool-results\/[\w.-]+$/;   // long results Claude Code saves to a file

export function allowed(tool, i = {}) {
  switch (tool) {
    case 'ToolSearch': case 'WebSearch': return true;
    case 'WebFetch': return /^https:\/\//.test(i.url);
    case 'Bash': return COMMANDS.some(c => c.test(String(i.command).trim()));
    case 'Write': case 'Edit': return i.file_path === UPDATE;
    case 'Read': return i.file_path === UPDATE || (SAVED.test(i.file_path) && !i.file_path.includes('..'));
    case 'mcp__claude-artifacts__db_list': return isFeed(i.slug) && i.collection === 'holdings';
    case 'mcp__claude-artifacts__db_write': return isFeed(i.slug) && Array.isArray(i.ops) && i.ops.length > 0 &&
      i.ops.every(o => o.op === 'update' && /^holdings\/[A-Z0-9_]+$/.test(o.path));
    default: return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // exit code 2 refuses the tool, and so does any error in here
  try {
    let text = '';
    for await (const part of process.stdin) text += part;
    const call = JSON.parse(text);
    if (allowed(call.tool_name, call.tool_input)) process.exit(0);
    console.error('Refused: the hourly refresh does not need this. Do not try another way.');
  } catch (e) { console.error('Refused: the request could not be checked.'); }
  process.exit(2);
}
