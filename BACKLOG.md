# TaxProExchange Backlog

Machine-readable task list for the Claude autonomy loop (`.github/workflows/claude-backlog.yml`).
Every day the workflow takes the **first unchecked item in "Open"** that has no open PR yet,
implements it on a `claude/backlog-<id>` branch, opens a PR, and checks the item off in that PR.

## Format (keep it exact; the workflow parses it)

```
- [ ] **<id>** <Title> `gate: auto|review`
  - Scope: what to change
  - Acceptance: how we know it's done
```

- `<id>`: lowercase letters, digits and dashes only. It becomes the branch name.
- `gate: auto`: the PR auto-merges once the Vercel check passes, **unless** it touches a path in
  `.github/CODEOWNERS` (billing/Stripe, auth, secrets/env, DB migrations, CI). Those always wait for Koen.
- `gate: review`: the PR always waits for Koen's review, whatever it touches.
- Put the highest-priority item first. Move finished items to "Done" with the PR link.
- Claude in CI has **no database or Stripe credentials**. Tasks that must run a migration,
  a backfill or a data fix should say so in Scope. Claude writes the script/SQL in the PR and the
  post-merge step is done from a Claude Code session.

## Open

_(empty. Add items above this line, highest priority first)_

## Done

- [x] **stripe-period-end-sync** Stripe webhook not syncing subscription_current_period_end `gate: review`
  - Scope: on customer.subscription.created/.updated/.deleted and invoice.payment_succeeded/.paid,
    write subscription_status, stripe_subscription_id, subscription_started_at,
    subscription_current_period_end (unix secs → timestamptz), trial_ends_at onto `firms`.
    Add an idempotent backfill script that pulls live subs from Stripe.
  - Acceptance: Summit/Upstream/Fermata show non-null subscription_current_period_end matching
    Stripe; a replayed subscription.updated updates the row.
  - Shipped: #39 (merged 2026-12-14); backfill applied to all 13 subscribed firms.
- [x] **paying-firm-count** Paying-firm count includes trialing firms `gate: auto`
  - Scope: in get_conversion_funnel (and any dashboard), paying = subscription_status 'active';
    report trialing (and past_due) separately.
  - Acceptance: with current data, paying = 3, trialing = 1.
  - Shipped: #40 (merged 2026-12-14); verified paying=3, trialing=1 in prod.

