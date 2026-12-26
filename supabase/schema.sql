
-- SHOP HC ONLINE — run once in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Shop HC',
  business_type text not null default 'household_business',
  created_at timestamptz not null default now()
);

create table if not exists public.shop_members (
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now(),
  primary key(shop_id,user_id),
  unique(user_id)
);

create or replace function public.is_shop_member(p_shop_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.shop_members m where m.shop_id=p_shop_id and m.user_id=auth.uid()) $$;

create table if not exists public.cash_transactions (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.shops(id),
 occurred_at date not null, description text not null, direction text not null check(direction in ('in','out','transfer')),
 category text, amount numeric(18,2) not null check(amount>0), contributor text,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.ad_transactions (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.shops(id),
 occurred_at date not null, kind text not null check(kind in ('topup','spend')),
 amount numeric(18,2) not null check(amount>0), contributor text, note text,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);

-- Every ad event also creates its linked cash-ledger entry exactly once.
alter table public.cash_transactions
  add column if not exists source_ad_id uuid unique references public.ad_transactions(id);

create or replace function public.sync_ad_to_cash()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
  insert into public.cash_transactions(
    shop_id, occurred_at, description, direction, category, amount, contributor, created_by, source_ad_id
  ) values (
    new.shop_id,
    new.occurred_at,
    case when new.kind='topup' then 'Nạp ví quảng cáo chung' else 'Facebook Ads tiêu thực tế' end,
    case when new.kind='topup' then 'transfer' else 'out' end,
    case when new.kind='topup' then 'ad_wallet_topup' else 'advertising_expense' end,
    new.amount,
    new.contributor,
    new.created_by,
    new.id
  );
  return new;
end $$;
drop trigger if exists sync_ad_transaction_to_cash on public.ad_transactions;
create trigger sync_ad_transaction_to_cash after insert on public.ad_transactions
for each row execute function public.sync_ad_to_cash();

create table if not exists public.products (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.shops(id),
 sku text not null, name text not null, unit text not null default 'cái',
 cost_price numeric(18,2) not null default 0, min_stock integer not null default 0,
 on_hand integer not null default 0, created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(), unique(shop_id,sku)
);
create table if not exists public.stock_movements (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.shops(id),
 product_id uuid not null references public.products(id), occurred_at date not null,
 movement_type text not null check(movement_type in ('receipt','sale','customer_return','damaged','adjustment_in','adjustment_out')),
 quantity integer not null check(quantity>0), reference text, note text,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.orders (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.shops(id),
 order_code text not null, occurred_at date not null, customer_name text, status text not null default 'new',
 total_amount numeric(18,2) not null default 0, shipping_fee numeric(18,2) not null default 0,
 return_reason text, created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(shop_id,order_code)
);
create table if not exists public.order_items (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.shops(id),
 order_id uuid not null references public.orders(id) on delete cascade, product_id uuid references public.products(id),
 quantity integer not null check(quantity>0), unit_price numeric(18,2) not null default 0,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.documents (
 id uuid primary key default gen_random_uuid(), shop_id uuid not null references public.shops(id),
 occurred_at date not null, document_group text not null, title text not null, reference_no text,
 storage_path text, status text not null default 'needs_review', notes text,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.audit_logs (
 id bigint generated always as identity primary key, shop_id uuid not null,
 table_name text not null, record_id text not null, action text not null check(action in ('INSERT','UPDATE','DELETE')),
 actor_id uuid, occurred_at timestamptz not null default now(), old_data jsonb, new_data jsonb
);

-- Audit rows are append-only. App users cannot directly update/delete them.
alter table public.audit_logs enable row level security;
create policy "members read audit" on public.audit_logs for select using (public.is_shop_member(shop_id));
revoke insert, update, delete, truncate on public.audit_logs from anon, authenticated;

create or replace function public.write_audit_log()
returns trigger language plpgsql security definer set search_path=public
as $$
declare v_old jsonb; v_new jsonb; v_shop uuid; v_id text;
begin
 if TG_OP='DELETE' then v_old=to_jsonb(OLD); v_shop=(v_old->>'shop_id')::uuid; v_id=v_old->>'id';
 elsif TG_OP='UPDATE' then v_old=to_jsonb(OLD); v_new=to_jsonb(NEW); v_shop=(v_new->>'shop_id')::uuid; v_id=v_new->>'id';
 else v_new=to_jsonb(NEW); v_shop=(v_new->>'shop_id')::uuid; v_id=v_new->>'id'; end if;
 insert into public.audit_logs(shop_id,table_name,record_id,action,actor_id,old_data,new_data)
 values(v_shop,TG_TABLE_NAME,v_id,TG_OP,auth.uid(),v_old,v_new);
 if TG_OP='DELETE' then return OLD; else return NEW; end if;
end $$;

do $$ declare t text; begin
 foreach t in array array['cash_transactions','ad_transactions','products','stock_movements','orders','order_items','documents'] loop
  execute format('drop trigger if exists audit_%I on public.%I',t,t);
  execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.write_audit_log()',t,t);
 end loop;
end $$;

-- All business tables are shared by both members of the same shop.
do $$ declare t text; begin
 foreach t in array array['cash_transactions','ad_transactions','products','stock_movements','orders','order_items','documents'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('drop policy if exists members_select on public.%I',t);
  execute format('create policy members_select on public.%I for select using (public.is_shop_member(shop_id))',t);
  execute format('drop policy if exists members_insert on public.%I',t);
  execute format('create policy members_insert on public.%I for insert with check (public.is_shop_member(shop_id) and created_by=auth.uid())',t);
  execute format('drop policy if exists members_update on public.%I',t);
  execute format('create policy members_update on public.%I for update using (public.is_shop_member(shop_id)) with check (public.is_shop_member(shop_id))',t);
  execute format('drop policy if exists members_delete on public.%I',t);
  execute format('create policy members_delete on public.%I for delete using (public.is_shop_member(shop_id))',t);
 end loop;
end $$;

alter table public.shops enable row level security;
create policy "members read own shop" on public.shops for select using (public.is_shop_member(id));
alter table public.shop_members enable row level security;
create policy "members read membership" on public.shop_members for select using (public.is_shop_member(shop_id));

-- Private bucket for tax and purchase documents.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('shop-hc-documents','shop-hc-documents',false,10485760,array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;
create policy "members upload shop documents" on storage.objects for insert to authenticated
with check (bucket_id='shop-hc-documents' and (storage.foldername(name))[1] in (select shop_id::text from public.shop_members where user_id=auth.uid()));
create policy "members read shop documents" on storage.objects for select to authenticated
using (bucket_id='shop-hc-documents' and (storage.foldername(name))[1] in (select shop_id::text from public.shop_members where user_id=auth.uid()));
create policy "members update shop documents" on storage.objects for update to authenticated
using (bucket_id='shop-hc-documents' and (storage.foldername(name))[1] in (select shop_id::text from public.shop_members where user_id=auth.uid()))
with check (bucket_id='shop-hc-documents' and (storage.foldername(name))[1] in (select shop_id::text from public.shop_members where user_id=auth.uid()));
