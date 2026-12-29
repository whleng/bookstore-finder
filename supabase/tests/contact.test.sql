begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

set local role anon;
select ok(public.submit_contact('correction', ' Contact Test ', 'contact@example.test',
  'Address update for the listing.', 'b0000000-0000-4000-8000-000000000001') is not null,
  'anonymous submission returns a receipt');
select throws_ok(
  $$select public.submit_contact('enquiry', 'Test', 'bad-email', 'This is a message.', null)$$,
  '23514', null, 'invalid email is rejected in the database');
select throws_ok(
  $$select public.submit_contact('correction', 'Test', 'contact@example.test', 'This is a message.', gen_random_uuid())$$,
  '22023', null, 'an unavailable listing cannot be attached');
select throws_ok(
  $$select email from public.contact_submissions$$,
  '42501', null, 'anonymous visitors cannot read submissions');
select throws_ok(
  $$insert into public.contact_submissions(topic,name,email,message) values ('enquiry','Test','contact@example.test','A test message')$$,
  '42501', null, 'anonymous visitors must use the validated submission function');

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
select is_empty($$select id from public.contact_submissions$$, 'signed-in non-admins cannot read submissions');
select is_empty($$update public.contact_submissions set status = 'resolved' returning id$$, 'non-admins cannot change status');

set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
select is((select bookstore_name from public.contact_submissions where name = 'Contact Test'),
  (select name from public.bookstores where id = 'b0000000-0000-4000-8000-000000000001'),
  'the editor sees the verified listing context');
select ok((select status = 'new' and first_attempt_at is null and delivered_at is null
  from public.contact_submissions where name = 'Contact Test'), 'new submissions have a queued notification');
select results_eq(
  $$update public.contact_submissions set status = 'resolved' where name = 'Contact Test' returning status::text$$,
  $$values ('resolved'::text)$$,
  'the editor can resolve a submission');

select * from finish();
rollback;
