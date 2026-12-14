/**
 * Agent inbox: what the autonomous agents have reported since Koen last looked.
 *
 * Sources: unread rows in public.agent_notifications (written by POST /api/agent/notify)
 * plus open PRs labeled `needs-review` (waiting for Koen's approval).
 *
 *   node scripts/agent-inbox.js              # SessionStart hook mode: JSON for Claude Code, silent if empty
 *   node scripts/agent-inbox.js --list       # plain text
 *   node scripts/agent-inbox.js --mark-read  # mark all unread notifications as read
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env.local. Never throws:
 * a broken inbox must not break session start.
 */
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env.local'), quiet: true });

const mode = process.argv.includes('--mark-read') ? 'mark' : process.argv.includes('--list') ? 'list' : 'hook';

function prsWaiting() {
  try {
    const out = execFileSync(
      'gh',
      ['pr', 'list', '--repo', 'oneOoneData/TaxProExchange', '--state', 'open', '--label', 'needs-review',
        '--json', 'number,title,url,createdAt'],
      { encoding: 'utf8', cwd: ROOT, timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    return JSON.parse(out || '[]');
  } catch {
    return null; // gh missing/offline
  }
}

async function main() {
  const { createClient } = require('@supabase/supabase-js');
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (mode === 'mark') {
    const { data, error } = await sb
      .from('agent_notifications')
      .update({ read_at: new Date().toISOString() })
      .is('read_at', null)
      .select('id');
    if (error) throw error;
    console.log(`Marked ${data.length} notification(s) as read.`);
    return;
  }

  const { data: notes, error } = await sb
    .from('agent_notifications')
    .select('id, created_at, title, message, url, source')
    .is('read_at', null)
    .order('created_at', { ascending: true })
    .limit(100);
  if (error) throw error;
  const prs = prsWaiting();

  const lines = [];
  if (notes.length) {
    lines.push(`Unread agent notifications (${notes.length}):`);
    for (const n of notes) {
      const when = new Date(n.created_at).toISOString().slice(0, 16).replace('T', ' ');
      lines.push(`- [${when} UTC] ${n.title}: ${n.message}${n.url ? ` (${n.url})` : ''}`);
    }
  }
  if (prs && prs.length) {
    lines.push(`PRs waiting for Koen's approval (${prs.length}):`);
    for (const p of prs) lines.push(`- #${p.number} ${p.title} (${p.url})`);
  }

  if (mode === 'list') {
    console.log(lines.length ? lines.join('\n') : 'Inbox empty: no unread notifications, no PRs waiting.');
    return;
  }

  if (!lines.length) return; // hook mode, nothing to say
  const count = notes.length + (prs ? prs.length : 0);
  console.log(
    JSON.stringify({
      systemMessage: `📬 Agent inbox: ${notes.length} unread note(s), ${prs ? prs.length : '?'} PR(s) waiting for you`,
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext:
          `AGENT INBOX for Koen (${count} item(s)). Before anything else in your first reply, give Koen a short ` +
          `plain-language summary of these: what happened, and what needs his action. After summarizing, run ` +
          `\`node scripts/agent-inbox.js --mark-read\` so they aren't repeated next session ` +
          `(PRs stay listed until they are merged or closed).\n\n` + lines.join('\n'),
      },
    })
  );
}

main().catch((e) => {
  if (mode !== 'hook') {
    console.error(e.message || e);
    process.exit(1);
  }
  console.log(JSON.stringify({ systemMessage: `Agent inbox unavailable: ${e.message || e}` }));
});
