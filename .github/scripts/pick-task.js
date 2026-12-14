#!/usr/bin/env node
/**
 * Decide what the Claude autonomy loop works on this run.
 *
 * - issues (labeled `claude`): the issue itself → branch claude/issue-<n>
 * - schedule / workflow_dispatch: first unchecked item under "## Open" in BACKLOG.md
 *   whose branch (claude/backlog-<id>) has no open PR → branch claude/backlog-<id>
 *
 * Writes the task text to .claude-task.md (read by Claude, deleted before commit) and
 * sets step outputs: found, kind, id, branch, title, gate.
 *
 * Env: EVENT_NAME, ISSUE_NUMBER, ISSUE_TITLE, ISSUE_BODY, ISSUE_LABELS (json array of names),
 *      OPEN_PR_HEADS (newline-separated head branch names of open PRs), GITHUB_OUTPUT.
 * Issue text arrives via env, never via shell interpolation.
 */
const fs = require('fs');

function setOutputs(o) {
  const lines = Object.entries(o).map(([k, v]) => `${k}=${String(v).replace(/[\r\n]+/g, ' ')}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}

const openHeads = new Set((process.env.OPEN_PR_HEADS || '').split('\n').map((s) => s.trim()).filter(Boolean));

if (process.env.EVENT_NAME === 'issues') {
  const n = process.env.ISSUE_NUMBER;
  const title = process.env.ISSUE_TITLE || `Issue #${n}`;
  const labels = JSON.parse(process.env.ISSUE_LABELS || '[]');
  const branch = `claude/issue-${n}`;
  if (openHeads.has(branch)) {
    console.log(`An open PR already exists for ${branch}; nothing to do.`);
    setOutputs({ found: 'false' });
    process.exit(0);
  }
  fs.writeFileSync(
    '.claude-task.md',
    `# Task: GitHub issue #${n}: ${title}\n\n${process.env.ISSUE_BODY || '(no description)'}\n`
  );
  setOutputs({
    found: 'true',
    kind: 'issue',
    id: `issue-${n}`,
    branch,
    title,
    gate: labels.includes('gated') ? 'review' : 'auto',
  });
  process.exit(0);
}

// Backlog mode
const md = fs.readFileSync('BACKLOG.md', 'utf8').replace(/\r\n/g, '\n');
const openStart = md.indexOf('\n## Open');
if (openStart === -1) {
  console.log('BACKLOG.md has no "## Open" section.');
  setOutputs({ found: 'false' });
  process.exit(0);
}
const rest = md.slice(openStart + 1);
const nextSection = rest.indexOf('\n## ', 1);
const openSection = nextSection === -1 ? rest : rest.slice(0, nextSection);

const itemRe = /^- \[ \] \*\*([a-z0-9-]+)\*\*\s*(.*)$/;
const lines = openSection.split('\n');
const items = [];
for (let i = 0; i < lines.length; i++) {
  const m = lines[i].match(itemRe);
  if (!m) continue;
  const body = [lines[i]];
  for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]); j++) body.push(lines[j]);
  const gateMatch = m[2].match(/`gate:\s*(auto|review)`/);
  items.push({
    id: m[1],
    title: m[2].replace(/`gate:[^`]*`/, '').trim(),
    gate: gateMatch ? gateMatch[1] : 'review', // no flag → safest default
    text: body.join('\n'),
  });
}

const next = items.find((it) => !openHeads.has(`claude/backlog-${it.id}`));
if (!next) {
  console.log(items.length ? 'Every open backlog item already has an open PR.' : 'Backlog is empty.');
  setOutputs({ found: 'false' });
  process.exit(0);
}

fs.writeFileSync(
  '.claude-task.md',
  `# Task: BACKLOG.md item \`${next.id}\`\n\n${next.text}\n\n` +
    `When done, move this item from "## Open" to the top of "## Done" in BACKLOG.md, ` +
    `change \`- [ ]\` to \`- [x]\`, and add a line \`  - Shipped: PR pending (claude/backlog-${next.id})\`.\n`
);
setOutputs({
  found: 'true',
  kind: 'backlog',
  id: next.id,
  branch: `claude/backlog-${next.id}`,
  title: next.title,
  gate: next.gate,
});
