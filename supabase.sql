-- TAJER WEB - Production-oriented initial schema
-- Run the WHOLE file once in Supabase SQL Editor. Never expose service_role in browser code.
create extension if not exists pgcrypto;
create table if not exists public.profiles(
 id uuid primary key references auth.users(id) on delete cascade,
 full_name text not null default '', email text not null default '', role text not null default 'merchant' check(role in ('merchant','admin')),
 created_at timestamptz not null default now()
);
create table if not exists public.stores(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null unique references public.profiles(id) on delete cascade,
 name text not null, slug text not null unique, description text not null default '', whatsapp text not null default '',
 theme_color text not null default '#176b61', secondary_color text not null default '#d9a441',
 font_family text not null default 'Cairo' check(font_family in ('Cairo','Tajawal','IBM Plex Sans Arabic')),
 card_style text not null default 'rounded' check(card_style in ('rounded','square')), banner_text text not null default '',
 published boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.products(
 id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id) on delete cascade,
 name text not null, description text not null default '', price numeric(12,2) not null default 0 check(price>=0),
 image_url text not null default '', stock integer not null default 0 check(stock>=0), category text not null default '',
 active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists public.plans(
 code text primary key, name text not null, price_egp numeric(10,2) not null default 0 check(price_egp>=0),
 duration_days integer not null default 30 check(duration_days between 1 and 36500), product_limit integer, features jsonb not null default '{}'::jsonb,
 active boolean not null default true, created_at timestamptz not null default now()
);
insert into public.plans(code,name,price_egp,duration_days,product_limit,features) values
 ('free','مجاني',0,36500,10,'{"custom_design":false,"remove_branding":false}'::jsonb),
 ('starter','أساسي',59,30,100,'{"custom_design":true,"remove_branding":false}'::jsonb),
 ('business','أعمال',99,30,500,'{"custom_design":true,"remove_branding":false,"reports":true}'::jsonb),
 ('premium','احترافي',149,30,null,'{"custom_design":true,"remove_branding":true,"reports":true}'::jsonb)
on conflict(code) do nothing;
create table if not exists public.subscriptions(
 user_id uuid primary key references public.profiles(id) on delete cascade, plan text not null default 'free' references public.plans(code),
 status text not null default 'active' check(status in ('active','inactive','expired')),
 starts_at timestamptz not null default now(), expires_at timestamptz, updated_at timestamptz not null default now()
);
create table if not exists public.orders(
 id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id) on delete cascade,
 customer_name text not null, customer_phone text not null, customer_address text not null default '',
 items jsonb not null default '[]'::jsonb, total numeric(12,2) not null check(total>=0),
 status text not null default 'new' check(status in ('new','processing','shipped','completed','cancelled')),
 created_at timestamptz not null default now()
);
create table if not exists public.store_events(
 id bigint generated always as identity primary key, store_id uuid not null references public.stores(id) on delete cascade,
 event_type text not null check(event_type in ('view','product_view')), created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public,auth as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role='admin'); $$;
create or replace function public.owns_store(target_store uuid) returns boolean language sql stable security definer set search_path=public,auth as $$
 select exists(select 1 from public.stores where id=target_store and owner_id=auth.uid()); $$;
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.profiles(id,full_name,email,role) values(new.id,coalesce(new.raw_user_meta_data->>'full_name',''),coalesce(new.email,''),case when lower(coalesce(new.email,''))='eshramahmed080@gmail.com' then 'admin' else 'merchant' end);
 insert into public.subscriptions(user_id,plan,status,expires_at) values(new.id,'free','active',null);
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.orders enable row level security;
alter table public.store_events enable row level security;
-- Policies are dropped/recreated to make this script safely rerunnable.
drop policy if exists profiles_select_self_admin on public.profiles;
create policy profiles_select_self_admin on public.profiles for select to authenticated using(id=auth.uid() or public.is_admin());
drop policy if exists stores_owner_all on public.stores;
create policy stores_owner_all on public.stores for all to authenticated using(owner_id=auth.uid() or public.is_admin()) with check(owner_id=auth.uid() or public.is_admin());
drop policy if exists stores_public_read on public.stores;
create policy stores_public_read on public.stores for select to anon,authenticated using(published and exists(select 1 from public.subscriptions sub where sub.user_id=owner_id and sub.status='active' and (sub.expires_at is null or sub.expires_at>now())));
drop policy if exists products_owner_all on public.products;
create policy products_owner_all on public.products for all to authenticated using(public.owns_store(store_id) or public.is_admin()) with check(public.owns_store(store_id) or public.is_admin());
drop policy if exists products_public_read on public.products;
create policy products_public_read on public.products for select to anon,authenticated using(active and exists(select 1 from public.stores s join public.subscriptions sub on sub.user_id=s.owner_id where s.id=store_id and s.published and sub.status='active' and (sub.expires_at is null or sub.expires_at>now())));
drop policy if exists plans_public_read on public.plans;
create policy plans_public_read on public.plans for select to anon,authenticated using(active);
drop policy if exists plans_admin_all on public.plans;
create policy plans_admin_all on public.plans for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists subscriptions_read_self_admin on public.subscriptions;
create policy subscriptions_read_self_admin on public.subscriptions for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists orders_owner_read on public.orders;
create policy orders_owner_read on public.orders for select to authenticated using(public.owns_store(store_id) or public.is_admin());
drop policy if exists orders_owner_update on public.orders;
create policy orders_owner_update on public.orders for update to authenticated using(public.owns_store(store_id) or public.is_admin()) with check(public.owns_store(store_id) or public.is_admin());
drop policy if exists events_owner_read on public.store_events;
create policy events_owner_read on public.store_events for select to authenticated using(public.owns_store(store_id) or public.is_admin());

create or replace function public.admin_set_subscription(target_user_id uuid,target_plan text,target_status text,duration_days integer)
returns void language plpgsql security definer set search_path=public,auth as $$
begin
 if not public.is_admin() then raise exception 'not authorized'; end if;
 if not exists(select 1 from public.plans where code=target_plan) then raise exception 'unknown plan'; end if;
 if target_status not in ('active','inactive','expired') or duration_days<1 or duration_days>36500 then raise exception 'invalid subscription values'; end if;
 insert into public.subscriptions(user_id,plan,status,starts_at,expires_at,updated_at)
 values(target_user_id,target_plan,target_status,now(),case when target_status='active' then now()+make_interval(days=>duration_days) else null end,now())
 on conflict(user_id) do update set plan=excluded.plan,status=excluded.status,starts_at=now(),expires_at=excluded.expires_at,updated_at=now();
end; $$;
revoke all on function public.admin_set_subscription(uuid,text,text,integer) from public;
grant execute on function public.admin_set_subscription(uuid,text,text,integer) to authenticated;

-- Public-safe views expose only fields intended for storefront display.
create or replace view public.public_stores with (security_invoker=false) as
 select s.id,s.name,s.slug,s.description,s.whatsapp,s.theme_color,s.secondary_color,s.font_family,s.card_style,s.banner_text
 from public.stores s join public.subscriptions sub on sub.user_id=s.owner_id
 where s.published and sub.status='active' and (sub.expires_at is null or sub.expires_at>now());
create or replace view public.public_products with (security_invoker=false) as
 select p.id,p.store_id,p.name,p.description,p.price,p.image_url,p.stock,p.category,p.created_at
 from public.products p join public.stores s on s.id=p.store_id join public.subscriptions sub on sub.user_id=s.owner_id
 where p.active and s.published and sub.status='active' and (sub.expires_at is null or sub.expires_at>now());
create or replace view public.admin_users_view with (security_invoker=true) as
 select p.id as user_id,p.full_name,p.email,p.role,p.created_at,s.name as store_name,sub.plan,sub.status as subscription_status,sub.expires_at
 from public.profiles p left join public.stores s on s.owner_id=p.id left join public.subscriptions sub on sub.user_id=p.id;
grant select on public.public_stores,public.public_products to anon,authenticated;
grant select on public.admin_users_view to authenticated;

-- Guest order creation is validated server-side. No guest SELECT permission is granted.
create or replace function public.place_store_order(target_slug text,customer text,phone text,address text,cart jsonb)
returns uuid language plpgsql security definer set search_path=public,auth as $$
declare st public.stores%rowtype; line jsonb; total_value numeric(12,2):=0; order_items jsonb:='[]'::jsonb; product_row public.products%rowtype; qty integer; new_order_id uuid;
begin
 select s.* into st from public.stores s join public.subscriptions sub on sub.user_id=s.owner_id where s.slug=target_slug and s.published and sub.status='active' and (sub.expires_at is null or sub.expires_at>now());
 if st.id is null then raise exception 'store unavailable'; end if;
 if length(trim(customer))<2 or length(regexp_replace(phone,'\D','','g'))<8 or jsonb_typeof(cart)<>'array' or jsonb_array_length(cart)=0 or jsonb_array_length(cart)>30 then raise exception 'invalid order'; end if;
 for line in select * from jsonb_array_elements(cart) loop
  qty:=greatest(1,least(100,coalesce((line->>'quantity')::integer,1)));
  select * into product_row from public.products where id=(line->>'product_id')::uuid and store_id=st.id and active;
  if product_row.id is null then raise exception 'product unavailable'; end if;
  if product_row.stock>0 and product_row.stock<qty then raise exception 'insufficient stock for %',product_row.name; end if;
  total_value:=total_value+product_row.price*qty;
  order_items:=order_items||jsonb_build_array(jsonb_build_object('product_id',product_row.id,'name',product_row.name,'price',product_row.price,'quantity',qty));
 end loop;
 insert into public.orders(store_id,customer_name,customer_phone,customer_address,items,total) values(st.id,trim(customer),trim(phone),coalesce(address,''),order_items,total_value) returning id into new_order_id;
 return new_order_id;
end; $$;
revoke all on function public.place_store_order(text,text,text,text,jsonb) from public;
grant execute on function public.place_store_order(text,text,text,text,jsonb) to anon,authenticated;

-- The owner email is promoted by the signup trigger above. If the owner account
-- already existed before running this SQL, run this one-time statement instead:
-- update public.profiles set role='admin' where lower(email)='eshramahmed080@gmail.com';
