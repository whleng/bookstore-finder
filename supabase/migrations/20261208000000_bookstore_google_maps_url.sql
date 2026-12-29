alter table public.bookstores
  add column google_maps_url text check (char_length(google_maps_url) <= 4096);
