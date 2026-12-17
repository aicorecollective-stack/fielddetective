-- FieldDetective: daily AI quota + paid extra credits.
-- Run once in Supabase → SQL Editor. Safe to re-run.

create table if not exists ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  used int not null default 0,
  primary key (user_id, day)
);

create table if not exists ai_credits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  balance int not null default 0 check (balance >= 0)
);

create table if not exists ai_orders (
  order_code text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  pack_id text not null,
  credits int not null,
  amount_cents int not null,
  status text not null default 'pending',   -- pending | paid
  transaction_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table ai_usage   enable row level security;
alter table ai_credits enable row level security;
alter table ai_orders  enable row level security;

-- users may read their own rows; all writes go through the server (service role) only
drop policy if exists "own usage"   on ai_usage;
drop policy if exists "own credits" on ai_credits;
drop policy if exists "own orders"  on ai_orders;
create policy "own usage"   on ai_usage   for select using (auth.uid() = user_id);
create policy "own credits" on ai_credits for select using (auth.uid() = user_id);
create policy "own orders"  on ai_orders  for select using (auth.uid() = user_id);

-- Take one AI use: free daily allowance first, then a paid credit. Returns 'free' | 'credit' | 'none'.
create or replace function consume_ai(p_user uuid, p_day date, p_limit int) returns text
language plpgsql security definer set search_path = public as $$
begin
  insert into ai_usage(user_id, day, used) values (p_user, p_day, 0) on conflict do nothing;
  update ai_usage set used = used + 1 where user_id = p_user and day = p_day and used < p_limit;
  if found then return 'free'; end if;
  update ai_credits set balance = balance - 1 where user_id = p_user and balance > 0;
  if found then return 'credit'; end if;
  return 'none';
end $$;

-- Give back a use when the AI call itself failed.
create or replace function refund_ai(p_user uuid, p_day date, p_source text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_source = 'free' then
    update ai_usage set used = greatest(used - 1, 0) where user_id = p_user and day = p_day;
  elsif p_source = 'credit' then
    insert into ai_credits(user_id, balance) values (p_user, 1)
      on conflict (user_id) do update set balance = ai_credits.balance + 1;
  end if;
end $$;

-- Mark an order paid and add its credits. Idempotent: a second call for the same order adds nothing.
create or replace function complete_ai_order(p_order text, p_tx text) returns int
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  update ai_orders set status = 'paid', transaction_id = p_tx, paid_at = now()
    where order_code = p_order and status = 'pending'
    returning user_id, credits into o;
  if not found then return 0; end if;
  insert into ai_credits(user_id, balance) values (o.user_id, o.credits)
    on conflict (user_id) do update set balance = ai_credits.balance + o.credits;
  return o.credits;
end $$;

revoke all on function consume_ai(uuid, date, int)  from public, anon, authenticated;
revoke all on function refund_ai(uuid, date, text)  from public, anon, authenticated;
revoke all on function complete_ai_order(text, text) from public, anon, authenticated;
grant execute on function consume_ai(uuid, date, int)  to service_role;
grant execute on function refund_ai(uuid, date, text)  to service_role;
grant execute on function complete_ai_order(text, text) to service_role;
