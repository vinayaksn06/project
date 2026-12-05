create extension if not exists btree_gist with schema extensions;
set search_path = public, extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  role text not null default 'member' check (role in ('member', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.halls (
  id uuid primary key,
  name text not null unique,
  capacity integer not null check (capacity > 0),
  details text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.halls (id, name, capacity, details)
values
  ('00000000-0000-4000-8000-000000000001', 'Main Hall', 150, 'Ground floor'),
  ('00000000-0000-4000-8000-000000000002', 'Garden Room', 50, 'Garden wing'),
  ('00000000-0000-4000-8000-000000000003', 'Studio 2', 25, 'First floor')
on conflict (id) do nothing;

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  hall_id uuid not null references public.halls(id),
  event_name text not null check (length(trim(event_name)) between 2 and 160),
  contact_name text not null check (length(trim(contact_name)) between 2 and 120),
  contact_email text not null,
  guest_count integer not null check (guest_count > 0),
  booking_date date not null,
  starts_at time not null,
  ends_at time not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined', 'cancelled')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  exclude using gist (
    hall_id with =,
    tsrange(booking_date + starts_at, booking_date + ends_at, '[)') with &&
  ) where (status in ('pending', 'confirmed'))
);

create table if not exists public.maintenance (
  id uuid primary key default gen_random_uuid(),
  hall_id uuid not null references public.halls(id),
  task_name text not null check (length(trim(task_name)) between 2 and 160),
  details text not null default '',
  booking_date date not null,
  starts_at time not null,
  ends_at time not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index if not exists bookings_user_date_idx
  on public.bookings (user_id, booking_date desc);
create index if not exists maintenance_hall_date_idx
  on public.maintenance (hall_id, booking_date);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function public.create_member_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  member_name text;
begin
  member_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, full_name)
  values (new.id, member_name);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_member_profile();

create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
    and not public.is_admin()
    and (select auth.uid()) is not null then
    raise exception 'Only an administrator can change account roles'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

create or replace function public.guard_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  hall_capacity integer;
begin
  if new.status in ('pending', 'confirmed') then
    perform pg_advisory_xact_lock(hashtext(new.hall_id::text), 0);

    select capacity
      into hall_capacity
      from public.halls
      where id = new.hall_id and is_active
      for share;

    if hall_capacity is null then
      raise exception 'This hall is not available for bookings'
        using errcode = '23514';
    end if;

    if new.guest_count > hall_capacity then
      raise exception 'Guest count exceeds this hall capacity'
        using errcode = '23514';
    end if;

    if (new.booking_date + new.starts_at)
      <= (now() at time zone 'Asia/Kolkata') then
      raise exception 'Bookings must start in the future'
        using errcode = '23514';
    end if;

    if exists (
      select 1
      from public.maintenance m
      where m.hall_id = new.hall_id
        and m.booking_date = new.booking_date
        and new.starts_at < m.ends_at
        and m.starts_at < new.ends_at
    ) then
      raise exception 'This time overlaps scheduled maintenance'
        using errcode = '23P01';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if not public.is_admin() then
      if new.user_id is distinct from (select auth.uid()) then
        raise exception 'Bookings can only be created for the signed-in member'
          using errcode = '42501';
      end if;

      if new.status <> 'pending' then
        raise exception 'New member bookings must be pending'
          using errcode = '42501';
      end if;

      select full_name
        into new.contact_name
        from public.profiles
        where id = (select auth.uid());

      select email
        into new.contact_email
        from auth.users
        where id = (select auth.uid());
    end if;
  elsif not public.is_admin() then
    if old.user_id is distinct from (select auth.uid())
      or old.status not in ('pending', 'confirmed')
      or new.status <> 'cancelled'
      or new.user_id is distinct from old.user_id
      or new.hall_id is distinct from old.hall_id
      or new.event_name is distinct from old.event_name
      or new.contact_name is distinct from old.contact_name
      or new.contact_email is distinct from old.contact_email
      or new.guest_count is distinct from old.guest_count
      or new.booking_date is distinct from old.booking_date
      or new.starts_at is distinct from old.starts_at
      or new.ends_at is distinct from old.ends_at
      or new.notes is distinct from old.notes then
      raise exception 'Members may only cancel their own active bookings'
        using errcode = '42501';
    end if;

    if (old.booking_date + old.starts_at)
      <= (now() at time zone 'Asia/Kolkata') then
      raise exception 'Bookings can only be cancelled before the event starts'
        using errcode = '42501';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_booking on public.bookings;
create trigger guard_booking
  before insert or update on public.bookings
  for each row execute function public.guard_booking();

create or replace function public.guard_maintenance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.hall_id::text), 0);

  if exists (
    select 1
    from public.bookings b
    where b.hall_id = new.hall_id
      and b.booking_date = new.booking_date
      and b.status in ('pending', 'confirmed')
      and new.starts_at < b.ends_at
      and b.starts_at < new.ends_at
  ) then
    raise exception 'Maintenance overlaps an active booking'
      using errcode = '23P01';
  end if;

  if exists (
    select 1
    from public.maintenance m
    where m.hall_id = new.hall_id
      and m.booking_date = new.booking_date
      and m.id <> new.id
      and new.starts_at < m.ends_at
      and m.starts_at < new.ends_at
  ) then
    raise exception 'Maintenance overlaps another scheduled task'
      using errcode = '23P01';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_maintenance on public.maintenance;
create trigger guard_maintenance
  before insert or update on public.maintenance
  for each row execute function public.guard_maintenance();

create or replace function public.get_public_availability(
  p_start_date date,
  p_end_date date
)
returns table (
  hall_id uuid,
  booking_date date,
  starts_at time,
  ends_at time,
  status text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_start_date is null
    or p_end_date is null
    or p_end_date < p_start_date
    or p_end_date > p_start_date + 31 then
    raise exception 'Availability range must be between 1 and 32 days'
      using errcode = '22023';
  end if;

  return query
  select b.hall_id, b.booking_date, b.starts_at, b.ends_at, b.status
  from public.bookings b
  where b.status in ('pending', 'confirmed')
    and b.booking_date between p_start_date and p_end_date
  union all
  select m.hall_id, m.booking_date, m.starts_at, m.ends_at, 'maintenance'::text
  from public.maintenance m
  where m.booking_date between p_start_date and p_end_date;
end;
$$;

alter table public.profiles enable row level security;
alter table public.halls enable row level security;
alter table public.bookings enable row level security;
alter table public.maintenance enable row level security;

drop policy if exists "Members and admins read profiles" on public.profiles;
create policy "Members and admins read profiles"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "Members update own profile" on public.profiles;
create policy "Members update own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "Authenticated users read active halls" on public.halls;
create policy "Authenticated users read active halls"
  on public.halls for select to authenticated
  using (is_active or (select public.is_admin()));

drop policy if exists "Admins manage halls" on public.halls;
create policy "Admins manage halls"
  on public.halls for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Members read own bookings and admins read all" on public.bookings;
create policy "Members read own bookings and admins read all"
  on public.bookings for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "Members create own pending bookings" on public.bookings;
create policy "Members create own pending bookings"
  on public.bookings for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'pending'
  );

drop policy if exists "Members cancel own bookings" on public.bookings;
create policy "Members cancel own bookings"
  on public.bookings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and status = 'cancelled');

drop policy if exists "Admins manage bookings" on public.bookings;
create policy "Admins manage bookings"
  on public.bookings for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins manage maintenance" on public.maintenance;
create policy "Admins manage maintenance"
  on public.maintenance for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.halls to authenticated;
grant insert, select, update, delete on public.bookings to authenticated;
grant select, insert, update, delete on public.maintenance to authenticated;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.get_public_availability(date, date) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.get_public_availability(date, date) to authenticated;
