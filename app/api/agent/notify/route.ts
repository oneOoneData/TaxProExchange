import { NextRequest, NextResponse } from 'next/server';
import { supabaseService } from '@/lib/supabaseService';

// Records an agent notification in the agent_notifications inbox (read by Koen's
// Claude Code sessions via scripts/agent-inbox.js), and also sends a Pushover push
// if PUSHOVER_* env vars are ever configured.
// Used by the autonomous agents to request approval or report status.
// Protected by AGENT_SECRET env var.
export async function POST(request: NextRequest) {
  const secret = request.headers.get('x-agent-secret');
  const expectedSecret = process.env.AGENT_SECRET?.replace(/^﻿/, '').trim();
  if (secret !== expectedSecret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { title, message, url, source } = await request.json();

  if (!title || !message) {
    return NextResponse.json({ error: 'title and message required' }, { status: 400 });
  }

  const { error: inboxError } = await supabaseService()
    .from('agent_notifications')
    .insert({ title, message, url: url || null, source: source || null });
  if (inboxError) {
    console.error('[Agent notify] Failed to store in inbox:', inboxError);
    return NextResponse.json({ error: 'Failed to store notification' }, { status: 500 });
  }

  const pushoverToken = process.env.PUSHOVER_APP_TOKEN;
  const pushoverUser = process.env.PUSHOVER_USER_KEY;

  if (!pushoverToken || !pushoverUser) {
    return NextResponse.json({ success: true, channel: 'inbox' });
  }

  const body: Record<string, string> = {
    token: pushoverToken,
    user: pushoverUser,
    title: `[TaxProExchange] ${title}`,
    message,
    priority: '0',
  };

  if (url) {
    body.url = url;
    body.url_title = 'View PR / Details';
  }

  const res = await fetch('https://api.pushover.net/1/messages.json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text();
    console.error('Pushover error:', err);
    return NextResponse.json({ error: 'Pushover delivery failed' }, { status: 500 });
  }

  return NextResponse.json({ success: true, channel: 'inbox+pushover' });
}
