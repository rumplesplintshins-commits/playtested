begin;

create table public.zoho_mail_connections (
  id boolean primary key default true check (id),
  account_id text not null,
  email_address text not null,
  refresh_token_ciphertext text not null,
  refresh_token_iv text not null,
  refresh_token_tag text not null,
  connected_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.zoho_mail_connections enable row level security;
revoke all on public.zoho_mail_connections from public, anon, authenticated;
grant select, insert, update, delete on public.zoho_mail_connections to service_role;

commit;
