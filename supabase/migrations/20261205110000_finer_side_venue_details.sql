alter table public.halls
  add column if not exists location_url text,
  add column if not exists photo_links text[] not null default '{}';

update public.halls
set name = 'The Finer Side',
    capacity = 300,
    location_url = 'https://maps.app.goo.gl/tm6wDfu3A6hRKTJo6',
    photo_links = array[
      'https://maps.app.goo.gl/tt4dMsGjqtLChUcL9',
      'https://maps.app.goo.gl/84iHaWZVQf3UvjBs8'
    ]
where id = '00000000-0000-4000-8000-000000000002';
