create type public.contact_topic as enum ('enquiry', 'suggestion', 'correction', 'closure', 'spotlight');
create type public.contact_status as enum ('new', 'in_progress', 'resolved', 'spam');

-- The delivery fields are a durable outbox. Submitting never depends on an email provider.
create table public.contact_submissions (
  id uuid primary key default gen_random_uuid(),
  topic public.contact_topic not null,
  name text not null check (char_length(name) between 1 and 100),
  email text not null check (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
  message text not null check (char_length(message) between 10 and 5000),
  bookstore_id uuid references public.bookstores(id) on delete set null,
  bookstore_name text,
  status public.contact_status not null default 'new',
  created_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  delivered_at timestamptz,
  delivery_error boolean not null default false
);

alter table public.contact_submissions enable row level security;
revoke all on public.contact_submissions from public, anon, authenticated;
grant select, update (status, first_attempt_at, delivered_at, delivery_error)
  on public.contact_submissions to authenticated;
create policy contact_admin_read on public.contact_submissions
  for select to authenticated using ((select public.is_admin()));
create policy contact_admin_update on public.contact_submissions
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Anonymous callers can create a validated submission and only receive its receipt ID.
create function public.submit_contact(
  p_topic public.contact_topic, p_name text, p_email text, p_message text, p_bookstore_id uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  receipt uuid;
  listing_name text;
begin
  if p_bookstore_id is not null then
    select name into listing_name from public.bookstores
    where id = p_bookstore_id and publication_status = 'published';
    if not found then
      raise exception 'Listing is unavailable' using errcode = '22023';
    end if;
  end if;

  insert into public.contact_submissions (topic, name, email, message, bookstore_id, bookstore_name)
  values (p_topic, btrim(p_name), btrim(p_email), btrim(p_message), p_bookstore_id, listing_name)
  returning id into receipt;
  return receipt;
end;
$$;

revoke all on function public.submit_contact(public.contact_topic, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.submit_contact(public.contact_topic, text, text, text, uuid) to anon, authenticated;
