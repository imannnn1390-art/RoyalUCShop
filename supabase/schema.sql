create table if not exists public.orders (
  id uuid primary key,
  invoice_number text not null unique,
  invoice_date text not null,
  player_id text not null,
  items jsonb,
  uc_amount integer not null,
  amount_toman integer not null,
  amount_rial bigint not null,
  payment_method text,
  status text not null,
  fulfillment_status text not null default 'unfulfilled',
  payment_reference text unique,
  transfer_reference text,
  receipt_path text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table public.orders add column if not exists items jsonb;
alter table public.orders add column if not exists payment_method text;
alter table public.orders add column if not exists transfer_reference text;
alter table public.orders add column if not exists receipt_path text;
alter table public.orders add column if not exists fulfillment_status text not null default 'unfulfilled';

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'pack_id'
  ) then
    execute $migration$
      update public.orders
      set items = jsonb_build_array(jsonb_build_object(
        'pack_id', pack_id,
        'quantity', 1,
        'uc_per_pack', case pack_id when '60' then 60 when '325' then 325 when '660' then 660 when '1800' then 1800 else 0 end,
        'bonus_per_pack', case pack_id when '325' then 25 when '660' then 60 when '1800' then 180 else 0 end,
        'unit_price_toman', amount_toman,
        'line_total_toman', amount_toman
      ))
      where items is null
    $migration$;
    alter table public.orders drop column pack_id;
  end if;
end
$$;

update public.orders set payment_method = 'pasargad' where payment_method is null;
update public.orders set fulfillment_status = 'unfulfilled' where fulfillment_status is null;
alter table public.orders alter column items set not null;
alter table public.orders alter column payment_method set not null;
alter table public.orders alter column fulfillment_status set default 'unfulfilled';
alter table public.orders alter column fulfillment_status set not null;

alter table public.orders drop constraint if exists orders_items_check;
alter table public.orders drop constraint if exists orders_amount_rial_check;
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders drop constraint if exists orders_fulfillment_status_check;
alter table public.orders drop constraint if exists card_transfer_pending_has_proof;
alter table public.orders drop constraint if exists paid_order_has_reference;
alter table public.orders alter column amount_rial type bigint using amount_rial::bigint;

alter table public.orders
  add constraint orders_items_check
    check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  add constraint orders_amount_rial_check
    check (amount_toman > 0 and amount_rial = amount_toman::bigint * 10),
  add constraint orders_payment_method_check
    check (payment_method in ('pasargad', 'card_transfer')),
  add constraint orders_status_check
    check (status in ('pending', 'pending_verification', 'paid', 'payment_failed')),
  add constraint orders_fulfillment_status_check
    check (fulfillment_status in ('unfulfilled', 'fulfilled')),
  add constraint card_transfer_pending_has_proof
    check (
      status <> 'pending_verification' or
      (payment_method = 'card_transfer' and transfer_reference is not null and receipt_path is not null)
    ),
  add constraint paid_order_has_reference
    check (
      status <> 'paid' or
      (payment_method = 'pasargad' and payment_reference is not null) or
      (payment_method = 'card_transfer' and transfer_reference is not null and receipt_path is not null)
    );

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_status_created_at_idx on public.orders (status, created_at desc);

alter table public.orders enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-receipts',
  'payment-receipts',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
