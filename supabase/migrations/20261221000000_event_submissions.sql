create type public.event_submission_status as enum ('pending', 'approved', 'rejected');

create table public.event_submissions (
  id uuid primary key default gen_random_uuid(),
  bookstore_id uuid not null references public.bookstores(id) on delete cascade,
  city_id uuid not null references public.cities(id),
  store_name text not null,
  title text not null check (btrim(title) <> ''),
  event_type text not null check (btrim(event_type) <> ''),
  description text,
  venue_name text,
  venue_address text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  venue_timezone text not null check (public.valid_timezone(venue_timezone)),
  source_url text check (source_url is null or source_url ~* '^https?://[^[:space:]]+$'),
  rsvp_url text check (rsvp_url is null or rsvp_url ~* '^https?://[^[:space:]]+$'),
  submitted_by_name text not null check (btrim(submitted_by_name) <> ''),
  submitted_by_email text not null check (submitted_by_email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  consent boolean not null default false check (consent),
  status public.event_submission_status not null default 'pending',
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);

create index event_submissions_status_created_idx
  on public.event_submissions(status, created_at desc);
create index event_submissions_bookstore_idx
  on public.event_submissions(bookstore_id);

alter table public.event_submissions enable row level security;
revoke all on public.event_submissions from public, anon, authenticated;
grant select, update, delete on public.event_submissions to authenticated;
grant all on public.event_submissions to service_role;

create policy event_submissions_admin on public.event_submissions
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create function public.submit_event_submission(
  p_bookstore_id uuid,
  p_title text,
  p_event_type text,
  p_description text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_venue_name text,
  p_venue_address text,
  p_source_url text,
  p_rsvp_url text,
  p_submitter_name text,
  p_submitter_email text,
  p_consent boolean
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  receipt uuid;
  shop public.bookstores%rowtype;
begin
  if not p_consent then
    raise exception 'Consent is required' using errcode = '22023';
  end if;

  select * into shop
  from public.bookstores
  where id = p_bookstore_id
    and publication_status = 'published';
  if not found then
    raise exception 'Listing is unavailable' using errcode = '22023';
  end if;

  if btrim(p_title) = '' or btrim(p_event_type) = '' then
    raise exception 'Event details are required' using errcode = '22023';
  end if;

  insert into public.event_submissions (
    bookstore_id, city_id, store_name, title, event_type, description,
    venue_name, venue_address, starts_at, ends_at, venue_timezone,
    source_url, rsvp_url, submitted_by_name, submitted_by_email, consent
  )
  select
    shop.id, shop.city_id, shop.name, btrim(p_title), btrim(p_event_type),
    nullif(btrim(p_description), ''),
    coalesce(nullif(btrim(p_venue_name), ''), shop.name),
    nullif(btrim(p_venue_address), ''), p_starts_at, p_ends_at,
    (select default_timezone from public.cities where id = shop.city_id),
    nullif(btrim(p_source_url), ''), nullif(btrim(p_rsvp_url), ''),
    btrim(p_submitter_name), btrim(p_submitter_email), true
  returning id into receipt;

  return receipt;
end;
$$;

revoke all on function public.submit_event_submission(
  uuid, text, text, text, timestamptz, timestamptz, text, text,
  text, text, text, text, boolean
) from public, anon, authenticated;
grant execute on function public.submit_event_submission(
  uuid, text, text, text, timestamptz, timestamptz, text, text,
  text, text, text, text, boolean
) to anon, authenticated;
