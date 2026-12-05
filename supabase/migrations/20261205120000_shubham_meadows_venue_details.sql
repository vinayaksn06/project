update public.halls
set name = 'Shubham Meadows',
    capacity = 500,
    location_url = 'https://maps.app.goo.gl/4AcqzD1r48dv84BS6',
    photo_links = array[
      'https://maps.app.goo.gl/ZovRS6BDuZNV6EQu6',
      'https://maps.app.goo.gl/KkKVEkmNxZAiFBX17',
      'https://maps.app.goo.gl/C4ZQTJGatR8ZWbgD8'
    ]
where id = '00000000-0000-4000-8000-000000000001';
