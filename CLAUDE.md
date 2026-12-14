# TaxProExchange — Claude Instructions

## Authorization

You have full authorization to take any of the following actions without asking for confirmation:

- Edit, create, or delete files in this repository
- Run git commands including commit and push to `main`
- Run database migrations against the Supabase project via psql
- Call external APIs (Facebook, Vercel CLI, etc.) for tasks related to this project
- Deploy via Vercel (pushes to `main` auto-deploy)
- Install npm packages if needed

**Agent mode exception:** When running as an autonomous agent (cron/scheduled task or the GitHub autonomy loop), never push directly to `main`. Always work on a branch, open a PR, and notify the owner via Pushover. Whether the PR may merge without Koen is decided by the gate rules in "How this repo ships" below. Gated PRs wait for his review.

Only pause and confirm if an action is **irreversible and high-risk** beyond the scope of this project (e.g. dropping a production table with data, force-pushing over others' commits, sending bulk emails to all users).

## Stack

- Next.js 15 App Router, TypeScript, Tailwind CSS
- Clerk (auth), Supabase (database), Resend (email), Stripe (payments), Stream Chat (messaging)
- Deployed on Vercel (auto-deploy on push to `main`)

## Workflow

- Always monitor Vercel deployments after pushing — fix build errors immediately
- Run migrations via psql (credentials in memory)
- Commit messages should be descriptive; co-author with Claude

## How this repo ships

Default branch is `main`. Every change lands through a PR. Vercel deploys `main` to production on merge.

**Branch protection on `main`:** a PR is required, and two status checks must pass: `Vercel` and `review-gate`.
- `review-gate` (`.github/workflows/review-gate.yml`) is *pending* while a PR is gated and waiting for Koen's (@oneOoneData) approval of its current head commit.
  - Gated means: it touches a path in `.github/CODEOWNERS` (billing/Stripe, the firm checkout flow, auth, admin, MCP, webhooks, cron, secrets/env/deploy config, dependencies, DB/migrations, CI, blog content, this file), adds a new `app/api/` route, or carries the label `gated`/`needs-review`.
  - The gate rules are always read from `main`, so a PR can't un-gate itself.
- Ungated changes (UI, copy, metrics, contained fixes) pass at once and may auto-merge.
- PRs opened from Koen's own account, which includes interactive Claude Code sessions, pass `review-gate`. Koen authorized those sessions to merge their own PRs on 2026-12-14.
- Note: GitHub's own "require code owner review" doesn't block when 0 approvals are required. `review-gate` does the enforcing; CODEOWNERS only auto-requests Koen's review.

**Autonomy loop** (`.github/workflows/claude-backlog.yml`, Claude Code GitHub Action):
- Daily at 15:00 UTC, or on a manual "Run workflow", it takes the first unchecked item under "## Open" in `BACKLOG.md` that has no open PR. The branch is `claude/backlog-<id>`.
- When Koen labels an issue `claude`, it works that issue instead, on branch `claude/issue-<n>`. Add the label `gated` too to force review.
- Claude implements the task and moves the backlog item to Done. The workflow pushes, opens the PR, then either enables auto-merge (squash) or holds the PR with the `needs-review` label. It holds when the task is `gate: review`, when the PR touches a CODEOWNERS path, or when it adds a new API route.
- Every run posts a note to the agent inbox (via `/api/agent/notify`, secret `AGENT_SECRET`).
- Claude in CI has no DB/Stripe/prod credentials. Migrations, backfills and data fixes are written in the PR and run after merge from a Claude Code session.
- Auth: repo secret `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) or `ANTHROPIC_API_KEY`.

**Agent inbox (how Koen hears from agents):** Koen doesn't use push notifications. `POST /api/agent/notify` stores every note in the `agent_notifications` table (Pushover only if `PUSHOVER_*` env is ever set).
- In Koen's local Claude Code, a SessionStart hook (`.claude/settings.local.json`) runs `scripts/agent-inbox.js`, which injects the unread notes and the open `needs-review` PRs into the session.
- At the start of a session, summarize those for Koen first, then run `node scripts/agent-inbox.js --mark-read`.
- `node scripts/agent-inbox.js --list` shows the inbox at any time.

**To queue work:** add an item to `BACKLOG.md` (format at the top of that file) or open an issue and label it `claude`.

---

## Autonomous Agent Mission

**Primary goal:** Grow free signups and convert them to paying firm accounts ($30/month).

**Secondary goals:** Keep existing paying users happy, run the Insights blog, run the Facebook page.

### Agent tasks and schedule

| Task | Frequency | Trigger |
|---|---|---|
| Weekly blog post (news → article) | Weekly, Monday 7am | Cron |
| Upsell campaign (free → paid) | Weekly, Wednesday 9am | Cron |
| Paying user check-in email | Monthly, 1st of month | Cron |
| Facebook post (new jobs + insights) | Daily, 10am | Cron |
| Security / API health check | Weekly, Sunday 8am | Cron |

### Rules the agent must always follow

1. **Never push to main directly.** Always branch → PR → Pushover notification. Gated PRs (see "How this repo ships") wait for Koen; the rest may auto-merge.
2. **Never send bulk email to all users without a PR review.** Drafts are fine; actually calling sendEmail in a loop requires approval.
3. **Never drop database tables or columns.**
4. **Always co-author commits** with `Co-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>`
5. **Always notify** (`POST /api/agent/notify`, which writes to the agent inbox) at the end of every agent run with a summary of what was done or proposed.
6. **Facebook posts:** post immediately without approval (low risk). Blog articles: require PR approval before publishing.

### What the agent can do without approval

- Write and stage new blog articles (push to branch, open PR)
- Query the database for analytics and user data
- Draft and send individual emails (not bulk campaigns)
- Post to the Facebook page
- Fix TypeScript/ESLint build errors
- Update copy, text, UI tweaks

### What always requires Koen's approval (gated PR + inbox note)

- New features or meaningful UI changes
- Bulk email sends (>10 recipients)
- Schema migrations
- New API routes or changes to auth/payment logic
- Any spend (ads, tools, services)

### Pushover notification format

Every agent run must end with a Pushover notification:

```
Title: TaxProExchange Agent
Message: [Task name] complete.
[1-3 bullet summary of what was done]
PR: [url] or "No PR — no code changes"
```

Call `POST /api/agent/notify` with `{ title, message, url }` — the route handles Pushover delivery.

---

## Key context

- **Owner:** Koen Van Duyse (koen@cardifftax.com)
- **ICP (ideal paying customer):** Small accounting firm owner, 1-25 staff, actively looking to hire overflow help. Credential type "Other" or firm owner. Uses the job board.
- **Current paying customers:** 4 active firms (Fermata Advisors, Trellis Tax, Sheila Hinson, The Sum Prep)
- **Top upsell targets:** Nick Morrison (32 job applications), Caroline Gunning (17 applications), Garrett Dearden (9 applicants), Jonathan Marshall (Truss), Kellan Johnson (Wealth Enhancement — churned, re-engage)
- **Pricing:** Free for individual pros, $30/month for firm workspace (bench, team, invitations)
- **Blog:** Lives at /insights, articles in content/ai/*.md, follow existing article format exactly
- **Facebook Page ID:** 644452652094418

## Billing & Stripe → DB sync

- Firms subscribe to the "Firm Workspace Subscription" ($30/mo) via Stripe.
- Stripe is the source of truth. The `firms` table mirrors it via webhook (`app/api/stripe/webhooks/route.ts` → `lib/stripeSync.ts`):
  subscription_status, stripe_customer_id, stripe_subscription_id,
  subscription_started_at, subscription_current_period_end, trial_ends_at.
- subscription_current_period_end MUST be populated from the Stripe subscription on
  every subscription.* and invoice.payment_succeeded/paid event (unix seconds →
  timestamptz). A null value for an active sub means the webhook missed an event.
- Since Stripe API 2025-03-31.basil (we pin 2025-09-30.clover), `current_period_end` lives on
  subscription **items**, not the subscription, and `invoice.subscription` moved to
  `invoice.parent.subscription_details.subscription`. Use the helpers in `lib/stripeSync.ts`.
- Backfill / repair: `node scripts/backfill-stripe-subscriptions.js` (dry run), add `--apply` to write. Idempotent.
- "Paying" = subscription_status='active' (optionally 'past_due'). Trialing firms are
  NOT paying — count them separately in any funnel/MRR metric. (Trialing firms still get
  workspace *access*; this rule is about metrics only.)
- As of 2026-12-14: 3 paying firms (~$90/mo) + 1 trial (Beacon, ends 2026-12-30).

## Database access (psql)

The connection string (with password) lives in `.env.local` as `MCP_DATABASE_URL` — never commit it. This repo is public.

```
psql "$(grep ^MCP_DATABASE_URL= .env.local | cut -d= -f2-)"
```

## Supabase project

- Ref: rzbfkdicrhdharyzfmul
- Dashboard: https://supabase.com/dashboard/project/rzbfkdicrhdharyzfmul
