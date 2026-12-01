begin;

create table public.zoho_mail_send_ledger (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique check (length(idempotency_key) between 16 and 128),
  recipient text not null,
  subject text not null,
  status text not null check (status in ('sending','sent','failed','unknown')),
  provider_message_id text,
  created_at timestamptz not null default clock_timestamp(),
  sent_at timestamptz
);

alter table public.zoho_mail_send_ledger enable row level security;
revoke all on public.zoho_mail_send_ledger from public, anon, authenticated;
grant select, insert, update on public.zoho_mail_send_ledger to service_role;

commit;
