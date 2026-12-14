/**
 * Backfill firms.subscription_* fields from live Stripe subscriptions.
 *
 * Idempotent: for every firm with a stripe_subscription_id, fetches the live
 * subscription from Stripe and writes subscription_status,
 * subscription_started_at, subscription_current_period_end, trial_ends_at and
 * stripe_customer_id. Safe to re-run any time.
 *
 * Mapping mirrors lib/stripeSync.ts (current_period_end lives on subscription
 * items since Stripe API 2025-03-31.basil).
 *
 * Usage:
 *   node scripts/backfill-stripe-subscriptions.js           # dry run (prints diff)
 *   node scripts/backfill-stripe-subscriptions.js --apply   # write changes
 *
 * Needs in .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 * STRIPE_SECRET_KEY.
 */

const { createClient } = require('@supabase/supabase-js');
const Stripe = require('stripe');
require('dotenv').config({ path: '.env.local' });

const APPLY = process.argv.includes('--apply');

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2025-09-30.clover' });

const toIso = (s) => (typeof s === 'number' && s > 0 ? new Date(s * 1000).toISOString() : null);

function currentPeriodEnd(sub) {
  const ends = (sub.items?.data || [])
    .map((i) => i.current_period_end)
    .filter((n) => typeof n === 'number');
  if (ends.length) return Math.max(...ends);
  return typeof sub.current_period_end === 'number' ? sub.current_period_end : null;
}

function fieldsFor(sub) {
  return {
    subscription_status: sub.status,
    stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    subscription_started_at: toIso(sub.start_date),
    subscription_current_period_end: toIso(currentPeriodEnd(sub)),
    trial_ends_at: toIso(sub.trial_end),
  };
}

const sameInstant = (a, b) =>
  (a == null && b == null) || (a != null && b != null && new Date(a).getTime() === new Date(b).getTime());

async function main() {
  const { data: firms, error } = await sb
    .from('firms')
    .select('id, name, stripe_subscription_id, stripe_customer_id, subscription_status, subscription_started_at, subscription_current_period_end, trial_ends_at')
    .not('stripe_subscription_id', 'is', null);
  if (error) throw error;

  console.log(`${firms.length} firm(s) with a stripe_subscription_id. Mode: ${APPLY ? 'APPLY' : 'DRY RUN'}\n`);

  let changed = 0;
  let failed = 0;
  for (const firm of firms) {
    let sub;
    try {
      sub = await stripe.subscriptions.retrieve(firm.stripe_subscription_id);
    } catch (e) {
      failed++;
      console.error(`✗ ${firm.name} (${firm.id}): cannot retrieve ${firm.stripe_subscription_id}: ${e.message}`);
      continue;
    }

    const next = fieldsFor(sub);
    const diffs = Object.entries(next).filter(([k, v]) =>
      k.endsWith('_at') || k.endsWith('_end') ? !sameInstant(firm[k], v) : firm[k] !== v
    );

    if (diffs.length === 0) {
      console.log(`= ${firm.name}: up to date (${sub.status}, period end ${next.subscription_current_period_end})`);
      continue;
    }

    changed++;
    console.log(`~ ${firm.name} (${firm.id})`);
    for (const [k, v] of diffs) console.log(`    ${k}: ${firm[k]} → ${v}`);

    if (APPLY) {
      const { error: upErr } = await sb.from('firms').update(next).eq('id', firm.id);
      if (upErr) {
        failed++;
        console.error(`    ✗ update failed: ${upErr.message}`);
      } else {
        console.log('    ✓ updated');
      }
    }
  }

  console.log(`\n${changed} firm(s) ${APPLY ? 'updated' : 'would change'}, ${failed} failure(s).`);
  if (!APPLY && changed) console.log('Re-run with --apply to write.');
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
