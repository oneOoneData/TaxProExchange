/**
 * API Route: Stripe Webhooks
 * POST /api/stripe/webhooks
 * 
 * Handles Stripe webhook events for subscription management
 */

import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import Stripe from 'stripe';
import { stripe } from '@/lib/stripe';
import { supabaseService } from '@/lib/supabaseService';
import { getInvoiceSubscriptionId, syncFirmFromSubscription } from '@/lib/stripeSync';

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';

export async function POST(req: NextRequest) {
  try {
    const body = await req.text();
    const headersList = await headers();
    const signature = headersList.get('stripe-signature');

    if (!signature) {
      console.error('[Stripe Webhook] Missing signature');
      return NextResponse.json(
        { error: 'Missing stripe-signature header' },
        { status: 400 }
      );
    }

    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err: any) {
      console.error('[Stripe Webhook] Signature verification failed:', err.message);
      return NextResponse.json(
        { error: `Webhook signature verification failed: ${err.message}` },
        { status: 400 }
      );
    }

    console.log('[Stripe Webhook] Processing event:', event.type);

    const supabase = supabaseService();

    // Handle different event types
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        await handleCheckoutSessionCompleted(session, supabase);
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        await handleSubscriptionUpdate(subscription, supabase, event.id);
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        await handleSubscriptionDeleted(subscription, supabase, event.id);
        break;
      }

      case 'invoice.payment_succeeded':
      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;
        await handleInvoicePaymentSucceeded(invoice, supabase, event.id);
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        await handleInvoicePaymentFailed(invoice, supabase, event.id);
        break;
      }

      default:
        console.log('[Stripe Webhook] Unhandled event type:', event.type);
    }

    return NextResponse.json({ received: true });

  } catch (error: any) {
    console.error('[Stripe Webhook] Error:', error);
    return NextResponse.json(
      { error: 'Webhook handler failed' },
      { status: 500 }
    );
  }
}

/**
 * Fetch the live subscription so out-of-order or replayed events always write
 * Stripe's current state, not a stale snapshot.
 */
async function fetchSubscription(subscriptionId: string): Promise<Stripe.Subscription> {
  return stripe.subscriptions.retrieve(subscriptionId);
}

async function logEvent(supabase: any, row: Record<string, unknown>) {
  const { error } = await supabase.from('firm_subscription_events').insert(row);
  if (error) console.error('[Stripe Webhook] Error logging subscription event:', error);
}

/**
 * Handle checkout session completed
 */
async function handleCheckoutSessionCompleted(
  session: Stripe.Checkout.Session,
  supabase: any
) {
  const firmId = session.metadata?.firm_id;

  if (!firmId) {
    console.error('[Stripe Webhook] No firm_id in checkout session metadata');
    return;
  }

  const customerId = session.customer as string;
  const subscriptionId = session.subscription as string;

  // Link the firm to its Stripe customer + subscription first so the sync
  // below can resolve it even if subscription metadata is missing.
  const { error } = await supabase
    .from('firms')
    .update({
      stripe_customer_id: customerId,
      stripe_subscription_id: subscriptionId,
    })
    .eq('id', firmId);

  if (error) {
    console.error('[Stripe Webhook] Error linking firm after checkout:', error);
    throw new Error(`Failed to link firm ${firmId}`);
  }

  let newStatus = 'active';
  if (subscriptionId) {
    const subscription = await fetchSubscription(subscriptionId);
    const result = await syncFirmFromSubscription(subscription, supabase);
    if (result) newStatus = result.fields.subscription_status;
  }

  console.log('[Stripe Webhook] Firm subscription activated:', firmId, newStatus);

  await logEvent(supabase, {
    firm_id: firmId,
    event_type: 'checkout.completed',
    stripe_event_id: session.id,
    new_status: newStatus,
    metadata: { customer_id: customerId, subscription_id: subscriptionId },
  });
}

/**
 * Handle subscription created/updated
 */
async function handleSubscriptionUpdate(
  eventSubscription: Stripe.Subscription,
  supabase: any,
  eventId: string
) {
  const subscription = await fetchSubscription(eventSubscription.id);
  const result = await syncFirmFromSubscription(subscription, supabase);
  if (!result) return;

  console.log('[Stripe Webhook] Subscription synced:', result.firmId, subscription.status,
    'period_end', result.fields.subscription_current_period_end);

  await logEvent(supabase, {
    firm_id: result.firmId,
    event_type: 'subscription.updated',
    stripe_event_id: eventId,
    previous_status: result.previousStatus || 'inactive',
    new_status: subscription.status,
    metadata: {
      subscription_id: subscription.id,
      current_period_end: result.fields.subscription_current_period_end,
    },
  });
}

/**
 * Handle subscription deleted
 */
async function handleSubscriptionDeleted(
  eventSubscription: Stripe.Subscription,
  supabase: any,
  eventId: string
) {
  // A deleted subscription is still retrievable (status 'canceled').
  const subscription = await fetchSubscription(eventSubscription.id);
  const result = await syncFirmFromSubscription(subscription, supabase);
  if (!result) return;

  console.log('[Stripe Webhook] Subscription canceled:', result.firmId);

  await logEvent(supabase, {
    firm_id: result.firmId,
    event_type: 'subscription.deleted',
    stripe_event_id: eventId,
    previous_status: result.previousStatus || 'active',
    new_status: subscription.status,
    metadata: { subscription_id: subscription.id },
  });
}

/**
 * Handle invoice paid / payment succeeded — renewals advance the period end.
 */
async function handleInvoicePaymentSucceeded(
  invoice: Stripe.Invoice,
  supabase: any,
  eventId: string
) {
  const subscriptionId = getInvoiceSubscriptionId(invoice);
  if (!subscriptionId) return;

  const subscription = await fetchSubscription(subscriptionId);
  const result = await syncFirmFromSubscription(subscription, supabase);
  if (!result) return;

  await logEvent(supabase, {
    firm_id: result.firmId,
    event_type: 'payment.succeeded',
    stripe_event_id: eventId,
    previous_status: result.previousStatus,
    new_status: subscription.status,
    metadata: {
      invoice_id: invoice.id,
      amount: invoice.amount_paid,
      current_period_end: result.fields.subscription_current_period_end,
    },
  });

  console.log('[Stripe Webhook] Payment succeeded for firm:', result.firmId);
}

/**
 * Handle invoice payment failed
 */
async function handleInvoicePaymentFailed(
  invoice: Stripe.Invoice,
  supabase: any,
  eventId: string
) {
  const subscriptionId = getInvoiceSubscriptionId(invoice);
  if (!subscriptionId) return;

  // Stripe moves the subscription to past_due itself; mirror whatever it says.
  const subscription = await fetchSubscription(subscriptionId);
  const result = await syncFirmFromSubscription(subscription, supabase);
  if (!result) return;

  await logEvent(supabase, {
    firm_id: result.firmId,
    event_type: 'payment.failed',
    stripe_event_id: eventId,
    previous_status: result.previousStatus,
    new_status: subscription.status,
    metadata: {
      invoice_id: invoice.id,
      amount_due: invoice.amount_due,
    },
  });

  console.log('[Stripe Webhook] Payment failed for firm:', result.firmId, subscription.status);
}
