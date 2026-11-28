-- DeYalo Factory OS V1 - Supabase schema
-- Run once in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 email text,
 full_name text not null default '',
 role text not null default 'worker' check(role in ('ceo','production_manager','worker')),
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.inventory (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 category text not null default 'خامة',
 quantity numeric(12,2) not null default 0 check(quantity>=0),
 unit text,
 unit_cost numeric(12,2) not null default 0,
 reorder_level numeric(12,2) not null default 0,
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.stock_movements (
 id uuid primary key default gen_random_uuid(),
 inventory_id uuid not null references public.inventory(id),
 movement_type text not null check(movement_type in ('in','out','adjustment')),
 quantity numeric(12,2) not null check(quantity>0),
 reference text,
 notes text,
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.production_orders (
 id uuid primary key default gen_random_uuid(),
 model text not null check(model in ('Hoodie','Bomber','Zip-up','Varsity','Puffer')),
 quantity integer not null check(quantity>0),
 sizes text,
 due_date date,
 notes text,
 status text not null default 'pending' check(status in ('pending','cutting','sewing','finishing','qc','completed','cancelled')),
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.production_updates (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.production_orders(id) on delete cascade,
 stage text not null,
 completed_quantity integer not null default 0 check(completed_quantity>=0),
 notes text,
 updated_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.finance_entries (
 id uuid primary key default gen_random_uuid(),
 entry_type text not null check(entry_type in ('expense','income','owner_injection')),
 amount numeric(12,2) not null check(amount>0),
 description text not null,
 category text,
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.sales (
 id uuid primary key default gen_random_uuid(),
 product text not null,
 quantity integer not null check(quantity>0),
 unit_price numeric(12,2) not null check(unit_price>0),
 total numeric(12,2) not null check(total>0),
 customer_name text,
 payment_method text not null default 'cash',
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.daily_closings (
 id uuid primary key default gen_random_uuid(),
 closing_date date not null unique,
 opening_cash numeric(12,2) not null default 0,
 cash_sales numeric(12,2) not null default 0,
 other_income numeric(12,2) not null default 0,
 expenses numeric(12,2) not null default 0,
 counted_cash numeric(12,2) not null default 0,
 variance numeric(12,2) not null default 0,
 notes text,
 closed_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.profiles(id,email,full_name,role)
 values(new.id,new.email,coalesce(new.raw_user_meta_data->>'full_name',''),'worker')
 on conflict(id) do nothing;
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.current_role()
returns text language sql stable security definer set search_path=public as $$
 select role from public.profiles where id=auth.uid() and active=true limit 1;
$$;
create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path=public as $$
 select coalesce(public.current_role() in ('ceo','production_manager'),false);
$$;

alter table public.profiles enable row level security;
alter table public.inventory enable row level security;
alter table public.stock_movements enable row level security;
alter table public.production_orders enable row level security;
alter table public.production_updates enable row level security;
alter table public.finance_entries enable row level security;
alter table public.sales enable row level security;
alter table public.daily_closings enable row level security;

-- Profiles
drop policy if exists "profile self or ceo read" on public.profiles;
create policy "profile self or ceo read" on public.profiles for select to authenticated
using(id=auth.uid() or public.current_role()='ceo');
drop policy if exists "ceo update profiles" on public.profiles;
create policy "ceo update profiles" on public.profiles for update to authenticated
using(public.current_role()='ceo') with check(public.current_role()='ceo');

-- Inventory and stock movements: signed-in team can read; managers write.
do $$ declare t text; begin
 foreach t in array array['inventory','stock_movements'] loop
  execute format('drop policy if exists "team read %1$s" on public.%1$s',t);
  execute format('create policy "team read %1$s" on public.%1$s for select to authenticated using(true)',t);
  execute format('drop policy if exists "manager insert %1$s" on public.%1$s',t);
  execute format('create policy "manager insert %1$s" on public.%1$s for insert to authenticated with check(public.is_manager())',t);
  execute format('drop policy if exists "manager update %1$s" on public.%1$s',t);
  execute format('create policy "manager update %1$s" on public.%1$s for update to authenticated using(public.is_manager()) with check(public.is_manager())',t);
 end loop;
end $$;

-- Production: team can read and add progress updates; managers create and change orders.
drop policy if exists "team read production" on public.production_orders;
create policy "team read production" on public.production_orders for select to authenticated using(true);
drop policy if exists "manager insert production" on public.production_orders;
create policy "manager insert production" on public.production_orders for insert to authenticated with check(public.is_manager());
drop policy if exists "manager update production" on public.production_orders;
create policy "manager update production" on public.production_orders for update to authenticated using(public.is_manager()) with check(public.is_manager());
drop policy if exists "team read updates" on public.production_updates;
create policy "team read updates" on public.production_updates for select to authenticated using(true);
drop policy if exists "team insert updates" on public.production_updates;
create policy "team insert updates" on public.production_updates for insert to authenticated with check(exists(select 1 from public.production_orders p where p.id=order_id));

-- Financial records, sales, and daily close are manager-only.
do $$ declare t text; begin
 foreach t in array array['finance_entries','sales','daily_closings'] loop
  execute format('drop policy if exists "manager read %1$s" on public.%1$s',t);
  execute format('create policy "manager read %1$s" on public.%1$s for select to authenticated using(public.is_manager())',t);
  execute format('drop policy if exists "manager insert %1$s" on public.%1$s',t);
  execute format('create policy "manager insert %1$s" on public.%1$s for insert to authenticated with check(public.is_manager())',t);
 end loop;
end $$;

-- After registering the owner's account, promote it:
-- update public.profiles set role='ceo', full_name='Owner Name' where email='YOUR_EMAIL';
-- Promote production manager:
-- update public.profiles set role='production_manager', full_name='Manager Name' where email='MANAGER_EMAIL';
