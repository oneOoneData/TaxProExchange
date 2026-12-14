/**
 * Stripe → firms table sync.
 *
 * Stripe is the source of truth for billing. This module maps a Stripe
 * Subscription onto the `firms` columns that mirror it, and resolves which
 * firm a subscription belongs to.
 *
 * Backfill: `scripts/backfill-stripe-subscriptions.js` re-syncs every firm from
 * Stripe (dry run by default, `--apply` to write).
 *
 * API version note (2025-03-31.basil and later, incl. 2025-09-30.clover which
 * lib/stripe.ts pins): `current_period_end` / `current_period_start` were
 * REMOVED from the Subscription object and now live on each subscription item.
 * Likewise `invoice.subscription` moved to
 * `invoice.parent.subscription_details.subscription`. Reading the old fields
 * silently returns undefined — which is why subscription_current_period_end
 * stayed NULL for every paying firm.
 */

import Stripe from 'stripe';

export type FirmSubscriptionFields = {
  subscription_status: string;
  stripe_subscription_id: string;
  stripe_customer_id: string;
  subscription_started_at: string | null;
  subscription_current_period_end: string | null;
  trial_ends_at: string | null;
};

const toIso = (unixSeconds: number | null | undefined): string | null =>
  typeof unixSeconds === 'number' && unixSeconds > 0
    ? new Date(unixSeconds * 1000).toISOString()
    : null;

/** Latest period end across the subscription's items (falls back to the legacy top-level field). */
export function getCurrentPeriodEnd(sub: Stripe.Subscription): number | null {
  const itemEnds = (sub.items?.data ?? [])
    .map((item) => (item as any).current_period_end as number | undefined)
    .filter((n): n is number => typeof n === 'number');
  if (itemEnds.length > 0) return Math.max(...itemEnds);
  const legacy = (sub as any).current_period_end;
  return typeof legacy === 'number' ? legacy : null;
}

/** Subscription id referenced by an invoice, across old and new API shapes. */
export function getInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const fromParent = (invoice as any).parent?.subscription_details?.subscription;
  const legacy = (invoice as any).subscription;
  const ref = fromParent ?? legacy;
  if (!ref) return null;
  return typeof ref === 'string' ? ref : ref.id ?? null;
}

export function subscriptionToFirmFields(sub: Stripe.Subscription): FirmSubscriptionFields {
  return {
    subscription_status: sub.status,
    stripe_subscription_id: sub.id,
    stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    subscription_started_at: toIso(sub.start_date),
    subscription_current_period_end: toIso(getCurrentPeriodEnd(sub)),
    trial_ends_at: toIso(sub.trial_end),
  };
}

/**
 * Find the firm for a subscription: metadata.firm_id first (set at checkout),
 * then stripe_subscription_id, then stripe_customer_id.
 */
export async function resolveFirmForSubscription(
  sub: Stripe.Subscription,
  supabase: any
): Promise<{ id: string; subscription_status: string | null } | null> {
  const metaFirmId = sub.metadata?.firm_id;
  if (metaFirmId) {
    const { data } = await supabase
      .from('firms')
      .select('id, subscription_status')
      .eq('id', metaFirmId)
      .maybeSingle();
    if (data) return data;
  }

  const { data: bySub } = await supabase
    .from('firms')
    .select('id, subscription_status')
    .eq('stripe_subscription_id', sub.id)
    .maybeSingle();
  if (bySub) return bySub;

  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const { data: byCustomer } = await supabase
    .from('firms')
    .select('id, subscription_status')
    .eq('stripe_customer_id', customerId)
    .limit(1);
  return byCustomer?.[0] ?? null;
}

/**
 * Write the subscription's current state onto its firm. Idempotent: replaying
 * the same (or a newer) subscription object just rewrites the same values.
 */
export async function syncFirmFromSubscription(
  sub: Stripe.Subscription,
  supabase: any
): Promise<{ firmId: string; previousStatus: string | null; fields: FirmSubscriptionFields } | null> {
  const firm = await resolveFirmForSubscription(sub, supabase);
  if (!firm) {
    console.error('[Stripe Sync] No firm found for subscription', sub.id);
    return null;
  }

  const fields = subscriptionToFirmFields(sub);
  const { error } = await supabase.from('firms').update(fields).eq('id', firm.id);
  if (error) {
    console.error('[Stripe Sync] Error updating firm', firm.id, error);
    throw new Error(`Failed to sync firm ${firm.id}: ${error.message}`);
  }

  return { firmId: firm.id, previousStatus: firm.subscription_status, fields };
}
