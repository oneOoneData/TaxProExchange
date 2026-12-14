#!/usr/bin/env node
/**
 * Print the changed files (vs BASE, default origin/main) that match a path in
 * .github/CODEOWNERS, i.e. files that need Koen's review. Prints nothing if none.
 * Usage: node .github/scripts/gated-paths.js [base-ref]
 *
 * Also prints newly added files under app/api/ (new API routes need review).
 * Supports the subset of CODEOWNERS syntax we use: /exact/path, /dir/ prefixes, * globs.
 */
const fs = require('fs');
const { execFileSync } = require('child_process');

const base = process.argv[2] || 'origin/main';
const changed = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { encoding: 'utf8' })
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean);

const patterns = fs
  .readFileSync('.github/CODEOWNERS', 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => l.split(/\s+/)[0]);

const escape = (s) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
const toRegex = (p) => {
  const anchored = p.startsWith('/');
  let body = escape(anchored ? p.slice(1) : p).replace(/\*/g, '[^/]*');
  body = p.endsWith('/') ? `${body}.*` : `${body}(/.*)?`;
  return new RegExp(`${anchored ? '^' : '(^|/)'}${body}$`);
};
const regexes = patterns.map(toRegex);

// New API routes also need review (CLAUDE.md), even though existing ones may auto-merge.
const added = execFileSync('git', ['diff', '--name-only', '--diff-filter=A', `${base}...HEAD`], { encoding: 'utf8' })
  .split('\n')
  .map((s) => s.trim())
  .filter((f) => f.startsWith('app/api/'));

const gated = [...new Set([...changed.filter((f) => regexes.some((r) => r.test(f))), ...added])];
if (gated.length) console.log(gated.join('\n'));
