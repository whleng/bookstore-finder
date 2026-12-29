# Account creation security review (BOOK-34)

**Status:** Draft for Scott and Wen Hui, 29 December 2026
**Ticket:** BOOK-34 — Review security risks in account creation
**Code reviewed:** `develop` at `d56ef9d` (after PR #7, #8, #9, #10 and #11)

## 1. Why this review exists

The 29 December team meeting deferred reader accounts to Phase 2. It also decided that the first public features (vibe votes, event submissions, bookstore submissions and contact messages) should work without accounts.

This review covers both stages:

1. Abuse and security controls for the anonymous features that ship before accounts.
2. Requirements for the reader registration flow when it is designed and built.

There is no public registration flow in the codebase yet. Section 3 lists the assumptions about that flow. Section 8 lists questions for Wen Hui.

## 2. Current state (29 December 2026)

### Editor accounts (the only accounts today)

- Editors sign in with email and password at `/admin/login` through Supabase Auth. Open signup is disabled in `supabase/config.toml` (`[auth] enable_signup = false`). Email confirmation is on for the email provider.
- Accounts are created by hand in the Supabase dashboard. `supabase/provision-admins.sql.example` gives `public.users` rows with `role = 'admin'`.
- Row-level security uses `public.is_admin()`. Public pages use the browser-safe publishable key. The app never uses the service-role key. Draft bookstores and draft photos stay private.
- Admin pages and server actions call `requireAdmin()`. `proxy.ts` refreshes the session for `/admin/*` and sets `Cache-Control: private, no-store`.
- **Gaps:** no MFA, no rate limit or CAPTCHA on `/admin/login`, no password reset or invitation screen, and `/admin/login` shows "This account does not have admin access." for a valid non-admin account. That message confirms that the account exists.

### Anonymous public forms

| Form | Storage and visibility | Validation | Abuse controls |
| --- | --- | --- | --- |
| Contact (`/contact` → `submit_contact`) | `contact_submissions`, admin-only. The visitor gets a receipt ID only. | Topic allowlist, name ≤ 100, email format, message 10–5,000, listing must be published | Hidden honeypot field `company_website` |
| Event submission (`/events/submit` → `submit_event_submission`) | `event_submissions`, admin-only. Rows start as `pending`. An admin must approve before an event is published. | Event type allowlist, title ≤ 180, description ≤ 5,000, future start, URLs must be http(s), name and email required, consent required | Honeypot field, admin approval |
| Bookstore submissions | Do not exist yet. Admins create listings in `/admin`. | `lib/admin-fields.ts` and database constraints | Admin-only (BOOK-25 will add submissions and approval) |
| Vibe votes (BOOK-35) | Do not exist yet. The curated `tags` table exists. | Planned: curated list only | Planned: IP deduplication (BOOK-33), top 3 tags per category |
| Photos (BOOK-31) | Admin-only today. `bookloop-drafts` is private. `bookloop-public` is public. | First-byte and MIME check (JPEG, PNG, WebP), 4 MB limit, alt text required | Drafts stay private until an admin publishes them |

Anonymous writes go through `SECURITY DEFINER` Postgres functions with `set search_path = ''` and explicit `revoke`/`grant`. This is the right pattern. Keep it for every new function.

**Missing today:** CAPTCHA, per-IP and per-email rate limits, automatic spam handling in the contact inbox (the `spam` status exists, but there is no rule), retention limits and a privacy policy page.

## 3. Proposed registration flow: assumptions to confirm

Based on the meeting notes, this review assumes:

- Reader accounts are optional and arrive in Phase 2. They are separate from admin accounts.
- Sign-in uses Supabase Auth. Email and password come first. Magic link or OAuth can be added later.
- An account may let a reader save bookstores, vote on vibes and submit events or photos. Public content still needs moderation.
- Nothing in Phase 1 needs a reader account.

If the proposed flow is different, update this list before using Section 6.

## 4. Risks and recommended safeguards

| # | Risk | How it can happen | Impact | Recommended safeguards |
| --- | --- | --- | --- | --- |
| R1 | Automated signups and fake accounts | A script calls the Supabase Auth sign-up endpoint with the public key | Spam votes and submissions, scraping, storage cost, fake activity | Keep signup disabled until the flow is ready. Require email confirmation. Add CAPTCHA on sign-up and sign-in. Keep Supabase Auth rate limits. Limit new accounts (read-only for 24 hours). Put all user content in a moderation queue. Add ban and delete tools for admins. |
| R2 | Weak or reused passwords, credential stuffing | Tested password lists from other breaches; simple guesses | Account takeover, then abuse through that account | Minimum length 12. Block known-breached passwords when the Supabase plan allows it. Rate-limit failed sign-ins. Add CAPTCHA after repeated failures. Offer OAuth (Google, Apple) to reduce password use. Require MFA for admins. |
| R3 | Account enumeration | Sign-up says "email already registered"; reset mail is sent only for real accounts; login errors differ | Attackers learn who has an account | Use the same response for new and existing emails during sign-up and reset. Send reset email only when the account exists. Use one login error for wrong password and wrong email. Fix the admin login message noted in Section 2. |
| R4 | Password reset abuse and open redirects | Reset mail bombing; reset links that redirect to an attacker site | Inbox spam, token theft | Set Supabase redirect URLs to exact site and preview origins. Accept only relative `next` paths after sign-in. Keep reset tokens short-lived and single-use (Supabase default). Rate-limit reset requests. |
| R5 | Session or token theft | XSS, script access to cookies, shared devices | Impersonation | Keep the `@supabase/ssr` cookie flow. Do not store tokens in `localStorage`. Avoid `dangerouslySetInnerHTML` (React escapes text by default). Keep access tokens short-lived and refresh token rotation on. Add "sign out of all devices". Expire idle admin sessions. |
| R6 | Spam through anonymous forms (today) | A script posts many contact or event rows; phishing links in event fields; fake events if an editor approves without checking | Editor inbox flooded, database cost, misleading public events | CAPTCHA and rate limits (BOOK-33). Keep the honeypot. Keep event approval (exists). Keep server-side validation (exists). Check the source URL before approval. Use the `spam` status. Set a retention period. |
| R7 | Vote stuffing on vibe votes (BOOK-35) | Anonymous script votes many times; IP limits can fail behind shared NAT or rotating IPv6 | False tag counts, loss of trust | Curated positive tags only (no free text). Top 3 tags per category. Dedupe by hashed IP + bookstore + tag + day. Cap votes per IP per day. Log bursts and let admins remove votes. Accept some fraud risk: tags are positive and capped. Later, let verified accounts vote once per bookstore and tag. |
| R8 | Fake or malicious bookstore submissions (BOOK-25) | Fake shops, wrong address, spam names, malicious URLs | Wrong public data, phishing links, reputation harm | Save submissions as drafts. Publish only after admin approval. Require a source URL. Allow only http(s) URLs. Render text as plain text (React does). Check the Google Maps pin with the BOOK-15 import. Keep an archive and reject path. |
| R9 | Photo upload abuse (BOOK-31) | Malware, oversized files, copyrighted or illegal images, storage cost | Cost, legal risk, harmful images on the public site | Keep uploads in the private bucket. Check type and size (exists for admin uploads). Re-encode images and strip EXIF before publishing. Require admin approval to publish. Allow a report and takedown path. Cap uploads per user or IP. Never upload user files straight to the public bucket. |
| R10 | Editor account takeover | Phishing, reused password; only three admins; no MFA; admins can delete bookstores and photos | Full control of the directory and inbox | Unique passwords in a password manager. MFA for every admin. Remove unused accounts. Generic login errors and rate limiting. Add an audit log for publish, archive and delete actions. Keep the delete confirmation (exists). Plan password recovery before launch. |
| R11 | Personal data and legal liability | Collecting names, emails, IPs and (later) accounts without a policy or retention | Privacy-law exposure (PDPA in Singapore; GDPR or CCPA where users are), loss of trust | Collect only what is needed. Publish a privacy policy and terms before public signup. Store hashed IPs, not raw IPs. Set retention periods and delete old rows. Give a deletion path for submissions and accounts. Limit inbox access to admins. Keep secrets in deployment settings. |
| R12 | Cost and denial-of-service abuse | Bulk form posts, image uploads, email notifications | Supabase, Vercel or Resend bills; slow site | CAPTCHA, rate limits, quotas and max lengths (exists). Keep contact email in preview mode until needed (exists). Monitor usage. Do not email submitters by default. |
| R13 | Broken database permissions | New tables or functions without RLS, or functions open to `public` | Data leaks or unauthorized writes | RLS on every table. `SECURITY DEFINER` functions keep `set search_path = ''` and narrow grants. Add cases to `supabase/tests/` for anon, user A, user B and admin. Never put the service-role key in the app. |
| R14 | Harmful or misleading public content | Fake events, offensive names or photos | Reputation harm | Moderation queue, report link, admin remove and ban, clear terms, no free-text tags. |

## 5. Priority plan

### P0 — do before public launch (no accounts needed)

1. **CAPTCHA** on `/contact` and `/events/submit`. Use Cloudflare Turnstile or hCaptcha. Verify the token on the server in the action. Return a clear retry message when it fails.
2. **Rate limits in Postgres (BOOK-33).** Store a salted hash of the IP address, not the IP. Start with 1 submission per IP per form per 10 minutes and 5 per day, and 3 per hour per email address. Apply the same limit inside the database function so a direct API call cannot skip it.
3. **Keep admin approval** for events (exists), bookstore submissions (BOOK-25), photos (BOOK-31) and any new public content.
4. **Harden admin sign-in.** Rate-limit `/admin/login`. Show one error for bad credentials and non-admin accounts. Use long unique passwords from a password manager. Add MFA for admins when the Supabase plan supports it.
5. **Keep open signup disabled** in Supabase Auth. Create admin users by hand.
6. **Publish a privacy page** and a data-removal contact. Write down retention: for example, delete or anonymize contact and event submissions after 12 months, and IP hashes after 30 days.
7. **Keep the service-role key out** of the app, the browser and the repo. Use it only in local admin scripts.

### P1 — when the reader registration flow is built

1. Require email confirmation before any write.
2. Add CAPTCHA to sign-up, sign-in and reset requests.
3. Password policy: at least 12 characters. Block breached passwords when available. Allow paste and password managers.
4. Use generic responses for sign-up, login and reset so they do not reveal whether an email exists.
5. Turn on Supabase Auth rate limits and add our own limits on top. Offer OAuth (Google, Apple) as an option.
6. Keep sessions in `@supabase/ssr` cookies. Do not use `localStorage` for tokens. Add "sign out of all devices".
7. Throttle new accounts: for example, no votes or public submissions for the first 24 hours.
8. Add RLS and database tests for every new table (profiles, votes, saves). A reader can read and change only their own rows.
9. Add moderation tools: report content, ban or suspend an account, delete content, keep a note of the reason.
10. Collect the minimum data (email, optional display name). Add self-service account deletion or a clear request path. Publish privacy policy and terms.

### P2 — later

Optional MFA for all readers. Anomaly alerts on signup and vote spikes. Periodic review of admin accounts. Backup and restore checks.

## 6. Details worth deciding now

### IP limit design (BOOK-33)

- Hash the IP with HMAC-SHA-256 using a server secret and a daily salt. Store the hash and the time window only. Do not log raw IP addresses.
- On Vercel, read the client address from the platform request headers. Do not trust arbitrary client-supplied forwarding headers.
- Shared networks (offices, schools, mobile carriers) can hit the limit. Return a neutral "try again later" message, keep the form usable, and let an admin clear a limit for a specific case.
- Do not block reads or pages. Limit writes only.
- Suggested windows: 1 per 10 minutes and 5 per day per IP per form. For vibe votes: one vote per bookstore and category per IP per day.

### Vibe votes (BOOK-35)

- Curated list only. No free text.
- One row per vote. Dedupe on (hashed IP, bookstore, tag, day) with a unique index.
- Keep the top 3 tags per category in the display query.
- Let admins reset votes for one bookstore.
- In Phase 2, add a unique constraint on (user, bookstore, tag) for account votes.

### Photos (BOOK-31)

- Re-encode every uploaded image on the server before it reaches the public bucket. This removes hidden payloads and EXIF location data.
- Keep the private draft bucket as the only upload target.
- Publish a copy to the public bucket only after admin approval. Keep the current withdraw path that deletes the public copy.
- Add a report link and a takedown process before opening user uploads.

### Admin sign-in

- Change the non-admin message to the same text as bad credentials, or keep it only after an explicit approval step. Today it confirms that the account exists.
- Add per-IP and per-email limits to the `signIn` action.
- Plan password reset before launch. Today an admin who forgets a password has no self-service path.

## 7. Test checklist before enabling signup

- [ ] Supabase Auth CAPTCHA is on and verified on the server.
- [ ] Email confirmation is required before writes.
- [ ] Auth rate limits are set. Repeated failed sign-ins are limited.
- [ ] Minimum password length 12. Breached-password protection is on when available.
- [ ] Sign-up, sign-in and reset responses do not reveal whether an email exists.
- [ ] Reset redirect URLs are exact (site and Vercel preview). `next` must be a relative path.
- [ ] Every new table has RLS. `supabase test db` covers anon, user A, user B and admin.
- [ ] Anonymous forms have CAPTCHA and the IP limit inside the database function. The honeypot stays.
- [ ] Vibe votes dedupe and cap as planned. Admin can reset votes.
- [ ] Event and bookstore submissions stay pending until an admin approves them.
- [ ] Photos stay in the private bucket until approved. Withdraw removes the public copy.
- [ ] Admin accounts use MFA. Unused admin accounts are removed.
- [ ] Admin actions (publish, archive, delete) are logged.
- [ ] Privacy policy, terms and a deletion path are published.
- [ ] No service-role key or other secret is in the browser bundle or the repo.

## 8. Questions for Wen Hui

1. What is the proposed registration flow: email and password in Supabase Auth, magic link, or OAuth?
2. What does a reader account unlock (saved shops, vibe votes, event submissions, photo uploads)?
3. Does Phase 1 need accounts at all? Recommendation: ship anonymous, moderated features first.
4. Which Supabase plan do we use? It decides MFA, leaked-password protection and built-in CAPTCHA.
5. Who writes the privacy policy and terms, and who answers data-removal requests?
6. What retention periods do we choose for contact rows, event submissions and IP hashes?
7. Do we keep public signup disabled until the Section 7 checklist passes?

## 9. Related tickets

| Ticket | Link to this review |
| --- | --- |
| BOOK-25 | Admin approval for bookstore submissions (R8) |
| BOOK-28 | Event submission prototype and approval (R6) |
| BOOK-31 | Image storage per bookstore (R9) |
| BOOK-33 | One-submission-per-IP rule (P0, Section 6) |
| BOOK-35 | Anonymous vibe votes (R7) |

Suggested follow-up tickets: add CAPTCHA to public forms; rate-limit public forms and admin sign-in; require MFA for admins; publish privacy policy and terms; add an admin audit log.
