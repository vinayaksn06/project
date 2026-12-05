grant delete on public.bookings to authenticated;
alter table public.bookings enable row level security;
alter table public.maintenance enable row level security;

grant select, insert, update, delete on public.bookings to authenticated;
grant select, insert, update, delete on public.maintenance to authenticated;

alter policy "Admins manage bookings" on public.bookings
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

alter policy "Admins manage maintenance" on public.maintenance
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
