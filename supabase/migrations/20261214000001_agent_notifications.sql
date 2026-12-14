-- Agent inbox: notifications from autonomous agents (GitHub autonomy loop, cron agents).
-- Written by POST /api/agent/notify; read in Claude Code sessions via scripts/agent-inbox.js.
-- Applied to production 2026-12-14.
create table if not exists public.agent_notifications (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  title text not null,
  message text not null,
  url text,
  source text,
  read_at timestamptz
);
create index if not exists agent_notifications_unread_idx
  on public.agent_notifications (created_at) where read_at is null;
-- Service role only (no policies).
alter table public.agent_notifications enable row level security;
