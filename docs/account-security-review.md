# Account creation and abuse security review (BOOK-34)

**Version:** 2 — 29 December 2026. This version replaces the first draft and adds findings from the current code, a threat model, implementation blueprints, cost notes and launch gates.
**Ticket:** BOOK-34 — Scott and Wen Hui will review the proposed registration flow for abuse and account security risks and document recommended safeguards.
**Code reviewed:** `develop` at `9c6c0c7` (after PRs #7, #8, #9, #10, #11 and #12)
**Reviewers:** Scott Switzer (author) and Wen Hui Leng (review pending)
**Team decisions used:** 29 December meeting. Reader accounts are deferred to Phase 2. Phase 1 features (contact, event and bookstore submissions, vibe votes) must work without accounts. Do not scrape Google Maps. Admin approval gates public submissions. Keep open signup disabled. Vibe votes use curated tags with an IP-based limit (BOOK-33 and BOOK-35).

## 1. Summary and recommended decisions

1. **Keep public registration off for now.** The app has no reader registration flow and no reader data tables. Only three hand-provisioned editors sign in at `/admin/login`. Nothing in Phase 1 needs a reader account.
2. **Fix the Phase 1 public write paths first.** Contact and event submissions are the only anonymous write paths. They already validate input and hide rows from the public. They have no CAPTCHA and no rate limit. Any script with the public key can create unlimited rows. Add Cloudflare Turnstile and rate limits (BOOK-33) before public launch.
3. **Move anonymous writes behind the server action.** Verify Turnstile and IP limits in the Next.js server action, then write with a server-only Supabase client. Revoke the public write functions from `anon`. If the write function stays open to `anon`, a bot can call it directly with the public key and skip both Turnstile and the IP limit. Option B in Section 6.3 keeps the current no-service-role design but is weaker.
4. **Harden the three editor accounts.** Use one generic sign-in error, add TOTP multi-factor authentication (MFA) for every admin, add a password reset path, and require long unique passwords from a password manager. An editor can delete bookstores and read the private inbox. Losing one editor account is the largest single risk today.
5. **Phase 2 reader accounts: use Supabase Auth with email and password, required email confirmation, and a 24-hour low-trust start.** Keep readers out of the admin table. Add new tables (`profiles`, `saved_bookstores`, later votes) with row-level security (RLS) and database tests. Put all reader contributions in the existing admin approval queue.
6. **Cost stays near $0.** The plan uses Supabase Auth and Postgres (already in use), Cloudflare Turnstile (free tier; confirm current limits), and the existing optional Resend integration. Add no paid web firewall, SMS or identity service. Confirm plan limits in each dashboard before launch (Section 9).

Decisions for Wen Hui are in Section 11. Each one has a recommended default so the team can move without waiting.

## 2. Scope, method and limits

**Reviewed:** the Next.js app in `app/` and `lib/`, `proxy.ts`, `next.config.ts`, all migrations in `supabase/migrations/`, `supabase/seed.sql`, `supabase/config.toml`, `supabase/README.md`, the provisioning template and the pgTAP tests in `supabase/tests/`.

**Not reviewed:** the hosted Supabase project settings, the hosted Auth settings, the Vercel project settings, the Resend account and DNS records. These were not accessible during the review. Items that depend on those settings are marked **[verify in dashboard]**. No live traffic or penetration tests were run.

**Method:** manual code review; threat model; comparison with common web security controls (OWASP ASVS and cheat sheets, NIST SP 800-63, revision 4); alignment with the 29 December meeting decisions. Each finding names the evidence in the code.

**Assumptions about the future registration flow** (the proposed flow document from Wen Hui was not available):
- Reader accounts are optional and arrive in Phase 2. They are separate from admin accounts.
- Sign-in uses Supabase Auth. Email and password come first. Google or Apple sign-in can be added later.
- An account may unlock saved bookstores, vibe votes, and faster event or photo submissions. Public content still needs moderation.
- Nothing in Phase 1 needs a reader account.

If the real flow differs, update this list before using Section 7.

## 3. Current system and what is already sound

### 3.1 Actors and trust boundaries

| Actor | How they get in | What they can do today |
| --- | --- | --- |
| Anonymous visitor | Public pages; anon key in server components; `submit_contact` and `submit_event_submission` RPCs | Read published listings, contact rows hidden, submit contact messages and pending events |
| Editor (admin) | Supabase Auth email + password at `/admin/login`; row in `public.users` with `role = 'admin'` | Full catalog, photos, inbox, event approvals, deletions |
| Reader (future) | Supabase Auth reader account; not built | Nothing yet |
| Service role | Server-only scripts (for example `scripts/backfill-google-maps-links.mjs --supabase`); not in the web app | Bypasses RLS; never send to a browser |

Trust boundaries:
- Browser to Next.js: all input is untrusted. Server actions and route handlers validate it.
- Next.js to Supabase: publishable key plus the editor's session cookie. RLS is the last line of defense.
- Next.js server to Supabase service role (recommended for public writes): trusted server code only, never bundled to the client.
- Next.js server to Resend: server-only API key.
- Next.js server to Google Maps: only allowlisted Google hosts are fetched for short links; public pages link out and do not call Google APIs.
- Supabase Postgres to Auth and Storage: `SECURITY DEFINER` functions with an empty `search_path` and narrow grants.

### 3.2 Editor accounts (the only accounts today)

Sound controls:
- **Open signup is off in local config.** `supabase/config.toml` sets `[auth] enable_signup = false`. `[auth.email]` allows the email provider for existing users and requires confirmation. Hosted projects must set the same switches in the Supabase dashboard. Local config does not change hosted settings. **[verify in dashboard]**
- **Admins are provisioned by hand.** `supabase/README.md` names only Purva, Suzy and Wen. `supabase/provision-admins.sql.example` inserts `public.users` rows (`role = 'admin'`) for confirmed Auth users. Admin accounts are not created through the public API.
- **No self-promotion.** `public.users` has RLS read-self only and grants no insert, update or delete to `authenticated`. A signed-in non-admin cannot make themselves an admin. `supabase/tests/directory.test.sql` checks this.
- **RLS helper is written safely.** `public.is_admin()` is `SECURITY DEFINER`, `set search_path = ''`, revoked from `public`, and granted only to `anon` and `authenticated`. Every admin table policy uses it.
- **Admin checks on the server.** Admin pages and every mutating server action call `requireAdmin()`. `lib/supabase.ts` checks `auth.getUser()` (server-verified) and then the `is_admin()` RPC. `proxy.ts` refreshes the session for `/admin/*` and sets `Cache-Control: private, no-store`. `/admin` is marked `force-dynamic`.
- **Browser gets no secret keys.** `.env.example` holds only the Supabase URL and publishable key. No service-role key is used in the web app, so a client bundle leak cannot expose it.
- **Race-aware photo and archive flows.** `changePublication` and `deleteBookstore` hide the shop first, then delete public photo copies, then update or delete rows. `changePhotoStatus` re-checks that the shop is still published after publishing a photo and withdraws it if not. Keep these patterns.
- **Upload limits.** `uploadPhoto` accepts JPEG, PNG or WebP only, matches the declared MIME type to the first bytes, caps size at 4 MB, requires alt text (250 chars) and stores the draft in the private `bookloop-drafts` bucket. A public copy goes to `bookloop-public` only after approval. Draft objects are not readable by `anon` or non-admin users (covered by pgTAP).
- **Google Maps link handling is tight (BOOK-15, BOOK-30).** `parseMapsUrl` accepts HTTPS Google Maps hosts only, rejects credentials and ports, and caps length at 4,096. `resolveMapsLink` fetches only allowlisted short-link hosts, at most four redirects with a 5-second timeout, which blocks server-side request forgery. `importGoogleMapsLink` requires admin. The BOOK-30 backfill builds official Maps search links from the name and address (or exact coordinates when a search link would repeat) without an API key and without scraping.

Gaps in admin security are listed in Section 4 (F2 to F5, F8, F10).

### 3.3 Anonymous public forms

| Form | Storage and visibility | Validation | Abuse controls today |
| --- | --- | --- | --- |
| Contact (`/contact` to `submit_contact`) | `contact_submissions`, admin-only. Visitor receives the receipt UUID only. | Server action: topic allowlist, name <= 100, email format, message 10 to 5,000 chars. Database: same length/email/topic/status checks; listing must be published. | Hidden honeypot field `company_website` that returns a fake receipt; RLS; no CAPTCHA or rate limit |
| Event submission (`/events/submit` to `submit_event_submission`) | `event_submissions`, admin-only. Rows start as `pending`. Visitor receives the receipt UUID only. | Server action: event-type allowlist, title <= 180, description <= 5,000, future start, http(s) URLs, name/email required, consent required. Database: consent true, listing published, email regex, URL regex, end after start, non-empty title/type. | Honeypot (fake receipt); admin approval before an event is published; no CAPTCHA or rate limit |
| Bookstore submissions | Do not exist yet. Admins create listings in `/admin`. | `lib/admin-fields.ts` limits and database constraints | Admin-only today (BOOK-25 will add submissions and approval) |
| Vibe votes (BOOK-35) | Do not exist yet. Curated `tags` table exists. | Planned: curated tags only | Planned: IP deduplication (BOOK-33), top 3 tags per category |
| Photos (BOOK-31) | Admin-only today. Private drafts; public copy after approval. | Type, size and alt-text checks in `uploadPhoto` | Admin-only; draft bucket private |

What is sound:
- Anonymous writes go through `SECURITY DEFINER` Postgres functions with `set search_path = ''` and explicit `revoke` then `grant` to `anon`. Keep this pattern for every new function.
- Both forms return only a receipt UUID. They never return table data or raw database errors.
- Contact notification email is an outbox: preview mode by default; live delivery needs `BOOKLOOP_CONTACT_DELIVERY=live`, a server-only Resend key and a verified sender. It uses Resend's idempotency key and a 23-hour retry window. It never emails the submitter. This is good design.
- Event rows stay private and pending until an editor approves them. Approval publishes a separate `events` row.

Gaps are in Section 4: no CAPTCHA, no rate limit (F1); event length limits and the future-date rule exist only in the Next.js action, so a direct RPC call can bypass them (F6); event approval is not atomic (F7).

### 3.4 Database and storage permissions

- RLS is enabled on every table. Public read policies expose only published rows and their children. Admin writes require `is_admin()`.
- Tables are revoked from `public`, `anon` and `authenticated`, then granted narrowly. `contact_submissions` even limits the `update` grant to status and delivery columns.
- Storage bucket limits: `bookloop-drafts` is private; `bookloop-public` is public by design; both allow JPEG/PNG/WebP up to 5 MiB (the app caps uploads at 4 MB). Withdrawing a public photo deletes the public object.
- pgTAP tests cover anon, signed-in non-admin and admin access for the directory, draft photo privacy, self-promotion denial, publication constraints, and anon contact write/read boundaries.
- Weak points: no pgTAP coverage for `event_submissions` or its function; no audit log; no rate-limit table; trigger functions (`track_publication`, `touch_updated_at`, `log_*` later) and `valid_timezone` keep the default `PUBLIC` execute privilege. These functions are not directly dangerous, but revoke execute on them as hygiene (F13).
- `public.user_role` has only `'admin'`. This is good for now. Do not add readers to `public.users`; use a separate profile table so `is_admin()` stays simple (Section 7.3).

### 3.5 Platform and browser protections

- `next.config.ts` sets `poweredByHeader: false`, 5 MB server-action body limit and two redirects. It does not set Content-Security-Policy (CSP), HSTS, frame protection, Referrer-Policy or Permissions-Policy. **[Gap F10]**
- Server actions keep Next.js default origin checks. Do not disable them. `proxy.ts` matches only `/admin/:path*`; new account routes must be added when they exist.
- There is no `dangerouslySetInnerHTML` and no browser Supabase client in the app. All Supabase calls run on the server (form components that use `"use client"` do not hold Supabase tokens). This reduces cross-site scripting (XSS) impact and means cookies can probably be `HttpOnly`; test it (Section 6.7).
- `webUrl()` allows only `http:` and `https:` links, blocking `javascript:` URLs in listings. Leaflet popups set text with `textContent`, not HTML. Map tiles come from `tile.openstreetmap.org`; a CSP must allow that host.
- No automated CI runs `typecheck`, `build` or the Node tests on pull requests. Only the GitHub Pages workflow exists on `main`. Checks were run by hand for this review. **[Gap F14]**

## 4. Findings in the current app

Severity: **High** = fix before public launch; **Medium** = fix before launch or within 30 days; **Low** = hardening.

| ID | Severity | Finding | Evidence | Recommended fix |
| --- | --- | --- | --- | --- |
| F1 | High | Public write functions have no CAPTCHA and no rate limit. Any script with the publishable key can create unlimited contact and event rows, filling the inbox and the database. | `app/contact/actions.ts`, `app/events/submit/actions.ts`; `submit_contact` and `submit_event_submission` are executable by `anon`; no limits in either function or table | Turnstile on both forms. Rate limits per IP and per email (BOOK-33, Section 6.2). Move writes behind a server action that checks both before writing (Section 6.3). |
| F2 | High | Admin sign-in has no extra rate limit, lockout or CAPTCHA. The app relies only on Supabase Auth's built-in limits. Passwords are the only factor. | `signIn` in `app/admin/actions.ts`; login form in `app/admin/login/page.tsx` | Add Turnstile to `/admin/login`; add per-IP and per-email attempt limits; require MFA for all admins (Section 6.5). |
| F3 | High | Admin accounts have no MFA. Three accounts control the whole directory and the inbox. | No MFA enrollment screen or assurance-level check in `requireAdmin()`; `supabase/README.md` describes password-only sign-in | Require TOTP MFA in Supabase Auth; block `/admin` until the session is at assurance level 2; write a recovery runbook. |
| F4 | Medium | Sign-in reveals whether an email belongs to an account. `error=permission` shows "This account does not have admin access." A valid non-admin can sign in far enough to see this, and the page also shows a sign-out button. | `app/admin/login/page.tsx`; `signIn` and `requireAdmin()` redirect with `error=permission` | Show one message for all failures ("That email or password didn't work."). Sign out non-admins silently and redirect to `error=credentials`. Log the permission denial on the server only. |
| F5 | Medium | No admin password reset or invitation screen. A forgotten password means using the Supabase dashboard. Built-in Supabase Auth email is not meant for production volume; custom SMTP must be configured for reset links. **[verify in dashboard]** | No reset route in `app/admin/login/`; `supabase/README.md` says there is no invitation or reset screen | Add reset request and reset password screens with exact redirect URLs, or document and test a dashboard reset runbook; configure custom SMTP (Resend) with SPF/DKIM/DMARC. |
| F6 | Medium | Event submission length limits and the future-date rule exist only in the Next.js action. A direct call to `submit_event_submission` with the anon key can insert past events and very long title, description or name values into `event_submissions`. | `app/events/submit/actions.ts` vs `20261221000000_event_submissions.sql` (only non-empty, email, URL and consent checks) | Add database checks (lengths, event-type allowlist) and a future-date check inside the function; add pgTAP tests. |
| F7 | Medium | Event approval is not atomic. The action inserts a published `events` row, then updates the submission. If the update fails, a retry can publish the event twice, and two editors approving at once can both insert. | `approveEventSubmission` in `app/admin/events/actions.ts` (select, insert, then update; no transaction or status guard on insert) | Move approval into one `SECURITY DEFINER` database function that locks the submission, requires `status = 'pending'`, inserts the event and marks the submission approved in one transaction. |
| F8 | Medium | No audit log for admin actions (publish, archive, delete, photo publish/withdraw, event approval/rejection, contact status changes). With three shared-power admins, there is no record of who changed what. | No audit table or logging in `app/admin/actions.ts`, `app/admin/contact/actions.ts`, `app/admin/events/actions.ts` | Add an append-only `admin_audit_log` table, written by triggers or action-level calls (Section 6.6). |
| F9 | Medium | No privacy policy, terms page, retention schedule or deletion path. Contact rows store names, emails and messages forever. | No policy pages in `app/`; no cleanup job or retention column in migrations | Publish privacy and terms pages; set retention and add a cleanup function; give a deletion request path (Sections 6.9 and 8). |
| F10 | Medium | No security headers or CSP; cookies are not explicitly marked `HttpOnly`; frame and cross-site protections rely on framework defaults. | `next.config.ts` has no `headers()`; `createServerClient` uses default cookie options | Add the headers in Section 6.7; test a report-only CSP that allows Turnstile and map tiles; review cookie options. |
| F11 | Low | Uploaded photos are checked by magic bytes but not re-encoded. File metadata (for example phone GPS location) stays in the image, and a malformed image passes the check. Admin-only today. | `uploadPhoto` in `app/admin/actions.ts`; draft to public copy in `changePhotoStatus` copies the original bytes | Before user uploads (BOOK-31), re-encode images on the server and strip metadata before the public copy. |
| F12 | Low | No monitoring or quota alerts. Supabase, Vercel and Resend usage can approach limits without warning. Free Supabase projects may pause after a week without activity. **[verify in dashboard]** | No alert code or runbook in the repo | Set usage alerts and a weekly check; decide when a paid Supabase plan is needed (Section 9). |
| F13 | Low | Trigger functions and `valid_timezone` keep default `PUBLIC` execute. New tables or functions without pgTAP tests can regress without notice. | `20261206000000_bookloop_directory.sql`; only `contact` and `directory` pgTAP files exist | Revoke execute from `public`, `anon` and `authenticated` on trigger functions; add pgTAP for every new function and table, including `event_submissions`. |
| F14 | Low | No CI on pull requests for typecheck, build and Node tests. | `.github/workflows/` has only `pages.yml` on `develop` | Add a pull-request workflow with `npm ci`, `npm run typecheck`, `npm run build` and `node tests/*.test.mjs`. |

## 5. Threat model and risk register

### 5.1 Assets, attackers and abuse cases

**Assets to protect:**
- Editor sessions. A stolen editor session can alter or delete every listing, publish photos and read the private inbox.
- Personal data in the inbox and event queue (names, emails, messages, submitter emails).
- Public catalog accuracy and trust. Fake events, wrong addresses or offensive photos hurt readers and bookstores.
- Service budget and domain reputation. Bulk writes, uploads and email can hit quotas or get the sending domain blocked.
- Future reader accounts and their saved data.

**Attackers:** opportunistic bots and scrapers; email spammers; account farmers (Phase 2); credential stuffers using breached password lists; malicious or curious readers; a compromised editor account; a careless insider; automated vulnerability scanners.

**Typical abuse cases to test in design:**
- A script posts 10,000 contact rows through the anon key and fills the database and inbox.
- A script calls `submit_event_submission` directly with a 1 MB description and a 1999 date.
- An attacker submits event links to a phishing page that looks like a bookstore page. An editor approves it without checking.
- A valid non-admin account probes `/admin/login` to learn who is an editor.
- A breached password opens an editor account that has no MFA.
- A reader creates 50 accounts to stuff vibe votes; or votes many times from one IP.
- An uploaded image contains a script payload or EXIF GPS data, then is published.
- A direct PostgREST call tries to read draft bookstores, other users' saves, or to call an admin function.
- A leaked service-role key is used to bypass all RLS.
- Reset emails are used to bomb an inbox, or a reset link is redirected to an attacker's domain.

### 5.2 Risk register

Likelihood and impact are rated for the planned small launch (three cities, small team).

| ID | Risk | Phase | Safeguards | Residual risk to accept |
| --- | --- | --- | --- | --- |
| R1 | Automated signups and fake accounts. A script calls the Supabase Auth sign-up endpoint with the public key. | 2 | Keep signup off until ready. Require email confirmation. Enable CAPTCHA in Supabase Auth itself (not only in our form). Keep Auth rate limits. Low-trust first 24 hours. All content moderated. Admin suspend and delete tools. | Some slow, hand-made fake accounts still pass. Cost is low if quotas and moderation hold. |
| R2 | Credential stuffing and weak passwords. Breached email/password pairs are tried against reader or admin accounts. | 1 and 2 | Minimum password length 12 (readers) and 20+ random characters in a password manager for admins. Breached-password protection if the plan includes it. Rate limits and Turnstile on sign-in. TOTP MFA for all admins. Optional Google sign-in later. | A reused password on a reader account without MFA can still be taken over; damage is limited by low privileges and moderation. |
| R3 | Account enumeration. Error messages or email behavior reveal whether an email has an account. | 1 and 2 | One generic error for all sign-in failures (fix F4). Sign-up and reset return the same response for new and existing emails. Send reset mail only when the account exists. Keep email confirmation on. | Timing differences cannot be fully hidden; do not claim they are. |
| R4 | Password reset abuse and open redirects. Reset mail bombing; reset links redirected to an attacker site. | 2 | Rate-limit reset requests per IP and per email hash. Exact allowlist of redirect URLs (production domain and the protected preview origin). Accept only relative `next` paths. Short-lived, single-use tokens. Custom SMTP with SPF/DKIM/DMARC. | A determined attacker can still send one reset mail per window to a victim. |
| R5 | Session or token theft through XSS, shared devices or script access to cookies. | 1 and 2 | Keep `@supabase/ssr` server cookie flow; no tokens in `localStorage`. No `dangerouslySetInnerHTML` (verified none). CSP. `HttpOnly` cookies where the flow allows. Short access-token lifetime, refresh rotation. "Sign out of all devices". Admin MFA and idle timeout. | A compromised browser or device can still use an active session. |
| R6 | XSS through stored content. Malicious names, descriptions or URLs run script in a reader or editor browser. | 1 | React escapes text. `webUrl()` allows only http(s). Maps links are host-allowlisted. Leaflet popups use `textContent`. Admin forms cap lengths. CSP as a second layer. | A dependency vulnerability could still allow script injection. Keep packages updated. |
| R7 | Cross-site request forgery (CSRF). Another site makes a signed-in editor perform an action. | 1 | Next.js server action origin checks (keep defaults). SameSite=Lax cookies. No state-changing GET routes. Never add `allowedOrigins: ['*']`. | Low. |
| R8 | Query injection through PostgREST filters. User input becomes filter syntax. | 1 and 2 | Use `.eq`, `.in` and parameterized RPCs. Never build `.or()` or `.filter()` strings from user input. RLS is the backstop. Validate `city` slugs (current public API compares strings, no query injection). | Low. |
| R9 | Broken access control (IDOR) on new tables. A reader reads or changes another reader's saves or profile. | 2 | RLS on every new table. Own-row policies with `(select auth.uid())`. Column-level grants so users cannot change status. pgTAP for anon, user A, user B and admin. | Missed policy on a future table. Use the test checklist every time. |
| R10 | Privilege escalation to editor. A reader gains admin rights or calls admin functions directly. | 1 and 2 | `public.users` stays the only admin list and has no write grants. Readers live in `public.profiles`. Authorization reads the database row, never `user_metadata` (users can edit it). Service-role key server-only. MFA at assurance level 2 for admin actions. | A leaked service-role key bypasses RLS. Rotate on any suspicion (Section 9). |
| R11 | Spam through anonymous forms. Scripts post contact or event rows; phishing links in event fields; fake events if an editor approves without checking. | 1 | Turnstile. Rate limits in the server action and database. Honeypot (keep). Admin approval (exists). Check source URL before approval. Use the `spam` status. Retention cleanup. | A patient human can still send a few junk rows. |
| R12 | Misleading or duplicate published events. Wrong venue, fake event, or a double-published event from a failed or repeated approval. | 1 | Admin approval with source URL check. Atomic approval function (fix F7). Editors verify the source page and venue before approval. Reject with a note. | Editor judgment. Spot-check published events. |
| R13 | Vote stuffing on vibe votes (BOOK-35). One person votes many times from the same or rotating addresses. | 1 | Curated positive tags only (no free text). Top 3 tags per category. Dedupe by HMAC-hashed IP plus bookstore plus category plus day. Cap votes per IP per day. Admin reset for one bookstore. Log bursts. | Some stuffing remains, especially on IPv6 rotation or shared networks. Tags are positive and capped, so impact is limited. Later add signed-in votes. |
| R14 | Fake or malicious bookstore submissions (BOOK-25). Fake shops, wrong address, spam names, harmful URLs. | 1 | Save as draft. Publish only after admin approval. Require a source URL. Allow only http(s). Verify the pin with the BOOK-15 import. Keep archive and reject states. | Editor time is the limiting factor. |
| R15 | Photo upload abuse (BOOK-31). Malware, oversized files, illegal or copyrighted images, EXIF location leaks, storage cost. | 1 and 2 | Private draft bucket only. First-byte and MIME check (exists). Re-encode and strip metadata before the public copy (fix F11 before reader uploads). Admin approval. Report and takedown path. Per-user quotas. Withdraw deletes the public object. | Public URLs remain valid until the object is deleted; the withdraw path must always run. |
| R16 | Editor account takeover. Phishing, reused password, no MFA, only three admins with full power. | 1 | TOTP MFA for all admins. Unique passphrases in a password manager. Generic login errors. Rate limits. Password reset path and tested recovery runbook. Remove unused admins. Audit log. Bookmark the real login page and check the domain. | Phishing a code and password together can still work; keep MFA codes out of chat. |
| R17 | Privacy and legal exposure. Collecting names, emails and IPs without notice, retention, or a deletion path (PDPA, GDPR, CCPA). | 1 and 2 | Data minimization. Hashed IPs only, short retention. Privacy policy and terms before signup. Deletion and access path. Admin-only access. Provider data agreements. Breach runbook. | Not legal advice; get counsel review before public signup. |
| R18 | Cost or denial-of-service abuse. Bulk posts, uploads, emails or reads run up quotas or slow the site. | 1 and 2 | Turnstile, rate limits, quotas and max lengths. Contact email stays in preview by default. Usage alerts. Supabase and Vercel platform protections. | A large DDoS is outside our control; rely on platform protection and do not self-host. |
| R19 | Secret leak (service-role key, Resend key, Turnstile secret, Supabase secret key). | 1 and 2 | Secrets only in server environment variables; never in the repo or client bundle. `.env*` is ignored. Keep the service role out of the app unless Section 6.3 Option A is chosen, then use `import "server-only"`. Rotate on leak; review logs. | A key pasted into chat or a log still leaks. Define the rotation steps (Section 9). |
| R20 | OAuth or magic-link account linking bugs (if added). Unverified provider email takes over an existing account. | 2 | PKCE flow. Accept only verified provider emails. Do not auto-link identities by unverified email. One account per verified email. Treat magic links with the same rate limits and CAPTCHA. | Provider-side account compromise. |
| R21 | Email deliverability and spoofing. Reset or confirmation mail goes to spam, or the domain gets blocked. | 2 | Custom SMTP (Resend) with SPF, DKIM and DMARC. Consistent sender. No user content in headers or subjects. No link tracking on auth emails. Monitor bounces. | Shared-IP reputation of the email provider. |

## 6. Phase 1: harden the app now (no reader accounts)

These controls are needed before public launch. They do not depend on the reader registration design.

### 6.1 Bots and CAPTCHA (Cloudflare Turnstile)

Use Cloudflare Turnstile on `/contact`, `/events/submit` and `/admin/login`. Turnstile is free for standard use (confirm current limits) and usually runs without a visible puzzle.

Design:
- **Client:** render the Turnstile widget with a public site key (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`). The form submits the token field `cf-turnstile-response`. Add a clear message if the widget fails to load. Keep the existing honeypot field.
- **Server action:** verify the token before any database write. Send a POST to `https://challenges.cloudflare.com/turnstile/v0/siteverify` with `secret` (`TURNSTILE_SECRET_KEY`, server-only), `response`, and optionally `remoteip`. Use a 5-second timeout. Require `success === true` and, when present in the response, the expected `hostname` (and `action` if you set one). Do not log the token or secret.
- **Failure:** return "Please complete the verification and try again." Do not insert a row. Do not reveal whether other checks passed.
- **Admin login:** Turnstile on every login is simplest. A softer option is to show it after three failures from the same IP hash; that needs the rate-limit store first. Use test keys from Cloudflare locally (one always passes, one always fails) and cover both paths in a test.

```ts
// Server-only helper, called by each public server action before the database write.
export async function verifyTurnstile(token: string, remoteIp?: string, expectedHost?: string) {
  if (!token) return false;
  const body = new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY!, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body,
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return false;
  const result = await response.json();
  if (result.success !== true) return false;
  if (expectedHost && result.hostname && result.hostname !== expectedHost) return false;
  return true;
}
```

Important: a CAPTCHA check inside a Next.js server action does not protect a Postgres function that `anon` can call directly. See Section 6.3.

Add both hosts to the CSP when you add Turnstile: `https://challenges.cloudflare.com` in `script-src`, `frame-src` and `connect-src`.

### 6.2 Rate limits (BOOK-33)

Goals: stop floods at low cost; never store raw IP addresses; keep shared networks usable; make limits impossible to skip by calling the database directly.

Layers:
1. **Supabase Auth limits (for auth endpoints).** Keep the built-in limits for sign-in, sign-up, token refresh and email sending. Check the current values in the dashboard; do not raise them without a reason. **[verify in dashboard]**
2. **App limits (Next.js server action).** Read the client IP from Vercel's request headers in server code only. Hash it with HMAC-SHA-256 using a server-only secret (`RATE_LIMIT_SECRET`, at least 32 random bytes). Use fixed windows:
   - Contact and event forms: 1 per 10 minutes and 5 per 24 hours per IP hash per form.
   - Event submissions: also 3 per hour and 10 per day per normalized email hash; cap pending rows per bookstore (for example 10) to protect the inbox.
   - Admin sign-in: 10 attempts per 15 minutes per IP hash; 5 failures per 15 minutes per email hash. Return a generic message.
   - Vibe votes (BOOK-35): one vote per IP hash, bookstore, category and day; cap total votes per IP hash per day (for example 30).
3. **Database limits (cannot be skipped).** Store counters in Postgres so a direct API caller hits the same wall. Call `enforce_rate_limit` inside the write function, or call it from the trusted server action before the write (Option A in Section 6.3).

Shared-network caveat: offices, schools and mobile carriers can put many real users behind one address. Keep daily limits generous, limit writes only (never reads or page loads), and give editors a way to clear one hash on request. IPv6 rotation defeats IP limits; email limits, Turnstile and admin approval are the backstops.

Schema sketch (adapt names to the real migration):

```sql
create table public.request_limits (
  scope text not null,
  key text not null,
  window_start timestamptz not null,
  count integer not null default 1 check (count > 0),
  primary key (scope, key, window_start)
);
create index request_limits_window_idx on public.request_limits (window_start);
alter table public.request_limits enable row level security;
revoke all on public.request_limits from public, anon, authenticated;
grant select, insert, update, delete on public.request_limits to service_role;

create function public.enforce_rate_limit(
  p_scope text, p_key text, p_window_seconds integer, p_limit integer
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  bucket timestamptz;
  hits integer;
begin
  if p_key = '' or p_window_seconds <= 0 or p_limit <= 0 then
    raise exception 'Invalid rate limit settings' using errcode = '22023';
  end if;
  bucket := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.request_limits (scope, key, window_start, count)
  values (p_scope, p_key, bucket, 1)
  on conflict (scope, key, window_start)
    do update set count = request_limits.count + 1
  returning count into hits;
  if hits > p_limit then
    raise exception 'Too many requests' using errcode = 'P0001';
  end if;
  delete from public.request_limits where window_start < now() - interval '2 days';
end;
$$;
revoke all on function public.enforce_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.enforce_rate_limit(text, text, integer, integer) to service_role;
```

Notes:
- Use `service_role` only for this function when public writes run through the server action (Option A). If Option B keeps anon RPCs, call `enforce_rate_limit` inside the write function instead and grant execute only to the owner. Do not grant it to `anon`.
- `key` is a hex HMAC-SHA-256 value, never an email or IP. Example helper: `createHmac("sha256", secret).update(value.trim().toLowerCase()).digest("hex")`. Rotate the secret if it leaks; old counters then expire within two days.
- Pruning inside every call is acceptable at this scale thanks to the index. If call volume grows, move pruning to a scheduled job (`pg_cron`) once per hour.
- Return a neutral message to the visitor: "Too many requests. Please wait a few minutes and try again." Do not show the window or remaining count.
- Add pgTAP tests: first N calls pass, call N+1 raises, a new window passes, old rows are deleted, and a different key is independent. Add an action-level test with the local stack.

### 6.3 Make the public write path bypass-proof

Today `submit_contact` and `submit_event_submission` are executable by `anon`. The browser calls them through server actions, but an attacker can call the Supabase REST endpoint directly with the publishable key and skip all Next.js checks (Turnstile, IP limit, honeypot, length checks, future date).

**Option A — recommended.**
1. Keep the forms posting to their Next.js server actions.
2. In the action: read and trim fields; check the honeypot (return a fake receipt as today); check lengths and formats; verify Turnstile; compute the IP hash and enforce app limits; then insert through a server-only Supabase client that uses the service-role key (new `lib/supabase-admin.ts` with `import "server-only"` at the top). Set only explicit columns; never spread raw form data; force `status`/`publication_status` defaults.
3. Revoke execute on the public write functions from `public`, `anon` and `authenticated`, then grant execute to `service_role` only. Call the trusted function with the service role, or insert directly and let table constraints and the service-role write handle it. Keep the database checks and defaults so a coding mistake in the action cannot publish or misroute content.
4. Keep `requireAdmin()` flows unchanged (they use the editor's session and RLS).

Benefits: Turnstile and rate limits cannot be skipped; the server can also enforce email-domain rules or reject suspicious input. Costs: the service-role key enters the web app's server environment. That is acceptable only if it stays in server actions/route handlers marked server-only, never in a client component, never logged. Remove it from any error output. Use separate environment variables for Preview and Production.

**Option B — no service-role key in the web app.**
Keep anon-executable RPCs and move all protection into Postgres: rate-limit checks inside the functions using `request.headers` for an IP hash, plus table constraints (F6). Turnstile must still be verified somewhere. Postgres can call Cloudflare's siteverify through `pg_net`, or you accept that Turnstile only protects the browser path. Direct RPC callers can forge forwarding headers in many setups, so treat the DB IP hash as best-effort and rely on per-email limits, global caps and admin approval. This keeps the current secret model but is weaker against a direct API attacker.

Decision requested in Section 11. Either option removes finding F1's bypass. Whichever you pick, add pgTAP tests that call the RPC or table as `anon` and confirm it is denied when not allowed.

### 6.4 Event submission checks and atomic approval

Add the missing database checks so direct callers cannot bypass the action:

- `title`: trim, 1 to 180 characters.
- `description`: at most 5,000 characters.
- `submitted_by_name`: trim, 1 to 100 characters.
- `submitted_by_email`: length at most 254 (the regex check exists).
- `source_url`, `rsvp_url`, `venue_name`, `venue_address`: cap at 2,048 / 2,048 / 150 / 400 characters; keep the http(s) regex.
- `event_type`: allowlist the same values as `eventSubmissionTypes` (`author-events`, `book-clubs`, `readings`, `poetry-open-mic`, `kids-storytime`, `workshops`, `community-fundraisers`, `other`). Keep the list in one place in the migration or a lookup table; if the app list changes, update both.
- `starts_at`: reject past times inside `submit_event_submission` (`if p_starts_at <= now() then raise exception ...`). A `CHECK` constraint cannot use `now()` because it is not immutable.
- Add check constraints for the text lengths in `event_submissions` as well, so the rule holds even if a new function is added later.

Make approval one transaction. Replace the two server-action writes with a function such as:

```sql
create function public.approve_event_submission(p_id uuid, p_note text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  sub public.event_submissions%rowtype;
  event_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into sub from public.event_submissions where id = p_id for update;
  if not found or sub.status <> 'pending' then
    raise exception 'This submission is no longer pending' using errcode = '22023';
  end if;
  if sub.starts_at <= now() then
    raise exception 'The event date has passed; reject this submission instead' using errcode = '22023';
  end if;
  insert into public.events (
    bookstore_id, city_id, title, event_type, venue_name, venue_address,
    starts_at, ends_at, venue_timezone, source_url, rsvp_url, event_status, publication_status
  ) values (
    sub.bookstore_id, sub.city_id, sub.title, sub.event_type, sub.venue_name, sub.venue_address,
    sub.starts_at, sub.ends_at, sub.venue_timezone, sub.source_url, sub.rsvp_url, 'scheduled', 'published'
  ) returning id into event_id;
  update public.event_submissions
  set status = 'approved', review_note = nullif(btrim(p_note), ''), reviewed_at = now()
  where id = p_id;
  return event_id;
end;
$$;
revoke all on function public.approve_event_submission(uuid, text) from public, anon;
grant execute on function public.approve_event_submission(uuid, text) to authenticated;
```

Notes:
- `public.is_admin()` must be evaluated in the function; an authenticated non-admin calling the RPC directly is rejected, not just hidden by the UI.
- The row lock (`for update`) plus the status check prevents double publishing from double clicks or two editors.
- Update `app/admin/events/actions.ts` to call this RPC and keep `review_note` length capped (for example 1,000 characters).
- Add a pgTAP test: anon denied; non-admin denied; admin approves once; second call fails; a past-date submission cannot be approved; approval is rolled back if the insert fails.

### 6.5 Admin sign-in, MFA and recovery

1. **Generic errors (fix F4).** Change `signIn` so every failure path — missing fields, wrong credentials, Supabase error, and non-admin account — redirects to `/admin/login?error=credentials`. In `login/page.tsx`, remove the `permission` message and the sign-out button branch. Change `requireAdmin()` to redirect non-admins to `/admin/login?error=credentials`. Log the permission denial on the server with the user id only.
2. **TOTP MFA for all admins.** Enable MFA in Supabase Auth (TOTP authenticator app; no SMS). Add `/admin/mfa` to enroll and verify a factor. Supabase's `@supabase/ssr` flow supports enrollment through `supabase.auth.mfa.enroll`, `challenge` and `verify`. Enforce it in `requireAdmin()`:

```ts
const { data: aal } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
// aal2 means a verified factor was used in this session. aal1 means no factor is enrolled or verified.
if (aal?.currentLevel !== "aal2") redirect("/admin/mfa");
```

   `/admin/mfa` must show enrollment when no verified factor exists (for example `nextLevel === "aal1"`) and the verification challenge when one exists (`nextLevel === "aal2"`). Every admin must have a verified factor; the gate is not met until all three enroll. Do not stop at the UI. Admin writes also pass through PostgREST and RLS. Check whether the hosted project puts the authentication assurance level (`aal`) in the JWT and add an RLS check (for example in `is_admin()` or each admin policy) so an `aal1` token cannot write. **[verify claim name in hosted project]** If the claim is not available, keep an admin allowlist in the server actions and revoke direct table write grants from `authenticated`, routing all admin writes through tested `SECURITY DEFINER` functions. Test the chosen approach locally.

   Recovery: the standard Supabase Auth MFA flow does not document self-service recovery codes for a lost TOTP factor. **[verify in dashboard]** Write a runbook: another admin removes the lost factor in the Supabase dashboard after identity confirmation, the admin signs in and enrolls a new factor. Enroll a second device for each admin if the team agrees. Never store TOTP secrets in chat or the repo.
3. **Password reset.** Add `/admin/forgot-password` and `/admin/reset-password`. Call `resetPasswordForEmail` with `redirectTo` set to the exact production URL (no open redirect). Configure custom SMTP first: Supabase's built-in email sender is for testing and has a very low hourly limit. **[verify in dashboard]** Alternatively, document a tested dashboard reset runbook for the three admins and keep it current. Either way, store admin passwords in a password manager as long unique passphrases (20+ characters).
4. **Session limits.** Set a short access-token lifetime (one hour or less) and keep refresh-token rotation on. Check Supabase Auth session controls for time-boxed sessions and inactivity timeout, and set an admin session limit (for example 8 hours). **[verify in dashboard]** Add a "Sign out of all devices" action for admins (global sign-out).
5. **Fewer, named admins.** Keep exactly the three named admins. Remove an admin row and disable the Auth user the same day a person leaves the project. Use the provisioning SQL only in a trusted session, never through the app or API.

### 6.6 Audit log

Create an append-only admin audit log. Triggers capture changes even if someone edits through the API; action-level entries capture intent such as "approve event". Keep detail free of secrets and message bodies.

```sql
create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) <= 60),
  target_table text not null check (char_length(target_table) <= 60),
  target_id text,
  detail jsonb not null default '{}' check (jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default now()
);
create index admin_audit_created_idx on public.admin_audit_log (created_at desc);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public, anon, authenticated;
grant select on public.admin_audit_log to authenticated;
grant all on public.admin_audit_log to service_role;
create policy admin_audit_read on public.admin_audit_log
  for select to authenticated using ((select public.is_admin()));
```

Add `SECURITY DEFINER` trigger functions (empty `search_path`, execute revoked from `public`, `anon` and `authenticated`) that insert `(select auth.uid())`, `lower(tg_op)`, table name, row id and a small detail object. Apply them to `bookstores`, `bookstore_photos`, `events`, `event_submissions` and `contact_submissions` (status changes only). `actor_id` stays null for service-role or migration changes; that is useful information. Keep update and delete grants off the table so it is append-only through the API. Add an admin-only page later if the team needs to read it in the UI; SQL in the Supabase dashboard is enough at first. Set a 24-month retention rule (Section 8).

### 6.7 Browser and header protections

Add headers in `next.config.ts` (`headers()` for all routes):
- `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (after confirming every subdomain is HTTPS).
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- `X-Frame-Options: DENY` and/or CSP `frame-ancestors 'none'` (the site should not sit in another site's frame).
- `Permissions-Policy: camera=(), microphone=(), geolocation=()` (Leaflet does not use browser geolocation here).
- Content-Security-Policy: start in report-only mode, fix violations, then enforce. The policy must allow Next.js scripts/styles, Turnstile (`https://challenges.cloudflare.com` in `script-src`, `frame-src` and `connect-src`), map tiles (`https://tile.openstreetmap.org` and `https://*.tile.openstreetmap.org` in `img-src`) and images from the Supabase public storage host (`img-src`). Avoid `'unsafe-eval'` in production. Next.js may need a nonce for strict script CSP; if that is too much for launch, enforce the other headers first and keep CSP report-only until it is clean.

Cookies: the app has no browser Supabase client (verified). Try adding `cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" }` to `createServerClient` in `lib/supabase.ts` and `proxy.ts`. Confirm sign-in, session refresh and sign-out still work locally and in a Vercel preview. If any client code later needs the session in the browser, revisit this with a documented reason. Never store tokens in `localStorage`.

Keep Next.js server action origin checks. If previews need extra origins, list them exactly; never use `*`.

### 6.8 Database privilege hygiene

- Revoke execute from `public`, `anon` and `authenticated` on trigger functions (`track_publication`, `touch_updated_at`, new audit triggers) and on `valid_timezone`. Check constraints run as the table owner and keep working after this revoke; test with `supabase test db`.
- Keep `set search_path = ''` on every `SECURITY DEFINER` function and fully qualify every name inside it. Keep explicit `revoke all` followed by narrow `grant execute`.
- Never put `is_admin()` or any admin check only in the UI. Server actions check; RLS policies check; RPCs check inside.
- Add pgTAP tests for `event_submissions` (anon denied, non-admin denied, admin approve/reject, validation limits) and for the new rate-limit and audit functions.
- Run `supabase test db` with Docker before merging each Phase 1 database change. Docker was not running during this review, so the database tests were not executed here.

### 6.9 Privacy, retention and moderation basics (Phase 1)

- Publish **Privacy Policy** and **Terms** pages before public launch. Link them in the footer and on every form. Until reader accounts exist, cover the contact and event forms, cookies, server logs, email providers and the data-request contact (`bookloop.outreach@gmail.com`). Add the account sections in Phase 2.
- Add a **retention cleanup** (database function called by a scheduled job or an admin button; pg_cron is available on Supabase, confirm plan limits):
  - `request_limits`: delete rows older than 2 days (the function does this already).
  - Contact submissions: delete or anonymize 12 months after `status` becomes `resolved` or `spam`; suggest 24 months for open rows, or earlier if the team prefers.
  - Event submissions: delete rejected rows after 90 days; delete approved or pending rows 12 months after the event date.
  - Admin audit log: keep 24 months.
  Set exact periods in the policy and in one migration so they match.
- Give the inbox a usable **spam workflow**: editors mark rows `spam` (exists); add one click to hide all spam from the default view; do not delete rows while an abuse case is open.
- The contact notification address is a Gmail mailbox (`bookloop.outreach@gmail.com`). Turn on two-step verification, limit who can sign in, and keep its recovery options current. The notification email contains submitter names and emails, so treat that inbox as personal data.
- Event approval: verify the source URL and venue before publishing. Reject suspicious rows with a note. Add a report path for readers ("Report this event") that feeds the contact inbox with a `correction` topic until a dedicated report table exists.

## 7. Phase 2: reader registration blueprint

Use this section when the team builds reader accounts. Keep signup disabled until the Phase 2 gates in Section 10 pass.

### 7.1 Recommended flow

1. **Entry.** Reading, searching and (per BOOK-35) anonymous vibe votes do not need an account. Show "Create account" only where an account adds value: saving bookstores, verified votes, and faster submissions. Every account screen links to Privacy Policy and Terms.
2. **Sign up.** Ask for email, password (minimum 12 characters, paste and password managers allowed) and the Turnstile challenge. Submit through a Next.js server action that calls Supabase Auth `signUp` with `emailRedirectTo` set to the exact `/auth/confirm` URL on the production origin. **Enable CAPTCHA in Supabase Auth settings too**, so the Auth endpoint itself verifies the Turnstile token; verifying only in our action leaves the public Auth endpoint open to direct calls. **[verify in dashboard]**
3. **Confirm email.** Supabase sends a confirmation link. With email confirmation on, the user gets no session until the link is used. Show "Check your email" without saying whether the address was new or already registered.
4. **First sign-in.** A trigger on `auth.users` creates one `public.profiles` row. The profile has an optional display name (1 to 50 characters, plain text) and status `active`. Never ask for birth date, phone or address.
5. **Low-trust start (24 hours).** New accounts can browse and save bookstores. They cannot cast counted vibe votes until 24 hours after `created_at`; they can still submit events or bookstore suggestions, which enter the admin queue where editors see the submitter's account age and recent history. This reduces the value of bulk fake accounts without blocking real readers for long.
6. **Normal use.** Signed-in votes count once per user per bookstore and category (only if the team decides signed-in votes should be separate from anonymous votes; see Section 11). All public content still needs approval.
7. **Reset and recovery.** `/forgot-password` calls `resetPasswordForEmail`; the reset screen accepts a new password and then signs out other sessions. Reset responses are always the same, whether or not the email exists.
8. **Sign out and delete.** Provide "Sign out", "Sign out of all devices", and (at first) a "Delete my account" request link to the contact form. Add self-service deletion when volume needs it: a server action calls a `delete_my_data()` function, then removes the Auth user with the Admin API (service role, server-only) and signs the user out.

### 7.2 Supabase Auth settings

Check each row in the hosted dashboard before enabling signup. Local `config.toml` is not enough.

| Setting | Recommended value | Why |
| --- | --- | --- |
| Allow new users to sign up | Off until launch; on only for Phase 2 (or a team-only allowlist first) | Keeps the account surface closed while the app is Phase 1 |
| Email confirmations | On | Proves the person controls the email; blocks mass fake signups |
| CAPTCHA protection | On with Turnstile site key and secret, when the plan supports it **[verify]** | Protects Auth endpoints even from direct calls |
| Minimum password length | 12 (or 15 if the team prefers) | Length beats forced symbols; allow passphrases and paste |
| Password requirements | Optional; avoid forced periodic rotation | Follow NIST SP 800-63 (revision 4) |
| Leaked password protection | On if available on the plan **[verify]** | Blocks passwords found in breaches |
| JWT expiry | 3,600 seconds or less | Limits stolen-token lifetime |
| Refresh token rotation | On; keep the dashboard default reuse interval **[verify]** | Detects token replay |
| Time-boxed sessions / inactivity timeout | On if available; readers 7 days, admins 8 hours **[verify]** | Limits shared-device exposure |
| Site URL and redirect URLs | Exact production origin and `/auth/confirm`; exact preview origin or protected preview pattern; no unrelated origins | Stops open redirects and token leaks |
| Custom SMTP | Resend with verified domain; SPF, DKIM, DMARC set | Built-in email is test-only and rate limited **[verify]** |
| Anonymous sign-ins | Off | Phase 1 uses anonymous RPCs, not anonymous Auth users |
| Email change | Double confirmation (old and new address) if available | Prevents silent account takeover |
| OAuth providers | Off at first; add Google with PKCE later | Fewer passwords, but new linking risks (R20) |
| MFA | Required for admins; optional for readers later | Admin accounts are the high-value target |

Auth rate limits: keep Supabase's built-in limits on. Add our own app limits for sign-up, sign-in and reset per IP hash (Section 6.2). Do not raise provider limits to hide abuse; find and block the source.

### 7.3 Data model and RLS for reader accounts

Keep `public.users` as the admin allowlist. Do not add readers there. Reader data goes in new tables. This keeps `is_admin()` unchanged and makes "reader cannot become admin" a structural rule, not only a policy.

**`public.profiles`** (one row per Auth user, created by trigger):

```sql
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 50),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  suspended_until timestamptz,
  suspension_reason text
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant all on public.profiles to service_role;
create policy profiles_read_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and status = 'active')
  with check (id = (select auth.uid()));
create policy profiles_admin on public.profiles
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
```

Notes: `grant update (display_name)` stops users from changing `status` or `suspended_until`. Editors change status through an admin-checked `SECURITY DEFINER` function such as `set_reader_status(p_user uuid, p_status text, p_until timestamptz, p_reason text)`; do not grant direct status updates to `authenticated`. The trigger on `auth.users` also fires for seeded local users; adjust `seed.sql` expectations or create the profile on first sign-in if the team prefers not to trigger on the `auth` schema. Test both locally. Suspended users can still sign in and read their data unless the app blocks it, but RLS and RPC checks stop writes. Add an app-level `requireReader()` helper that loads the profile, rejects `suspended`, and never trusts `user_metadata`.

**`public.saved_bookstores`** (private saves):

```sql
create table public.saved_bookstores (
  user_id uuid not null references auth.users(id) on delete cascade,
  bookstore_id uuid not null references public.bookstores(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, bookstore_id)
);
alter table public.saved_bookstores enable row level security;
revoke all on public.saved_bookstores from public, anon, authenticated;
grant select, insert, delete on public.saved_bookstores to authenticated;
grant all on public.saved_bookstores to service_role;
create policy saved_read_own on public.saved_bookstores
  for select to authenticated using (user_id = (select auth.uid()));
create policy saved_insert_own on public.saved_bookstores
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.bookstores b where b.id = bookstore_id and b.publication_status = 'published')
  );
create policy saved_delete_own on public.saved_bookstores
  for delete to authenticated using (user_id = (select auth.uid()));
```

**Votes (BOOK-35 / Phase 2).** Keep the anonymous vote design from BOOK-35 (curated tag, one vote per IP hash/bookstore/category/day, top 3 tags per category). If signed-in votes are added, use a separate `public.reader_votes` table with `unique (user_id, bookstore_id, tag_id)` and one vote per user per bookstore per category. Cast votes through a `SECURITY DEFINER` function that checks: profile `active`, account age at least 24 hours, tag exists, bookstore is published, and the user has not voted in that category for that bookstore yet. Revoke direct insert from `authenticated`; only execute on the function.

**Link submissions to accounts when signed in.** Add nullable `submitted_by uuid references auth.users(id) on delete set null` to `contact_submissions`, `event_submissions` and the future bookstore submission table. Fill it from `auth.uid()` inside the write function or server action; never accept it from the form. Editors can see it; other users cannot.

**General rules for every new table:**
- Enable RLS and revoke all from `public`, `anon` and `authenticated` before granting.
- `anon` gets no reader-table access at all.
- Own-row policies compare `user_id`/`id` with `(select auth.uid())`, wrapped in `select` for performance.
- Add pgTAP cases: anon denied; user A can read/write own; user A cannot read/update/delete user B's rows; user cannot set status; suspended user cannot insert; admin can manage.
- No `SECURITY DEFINER` function without `set search_path = ''`, fully qualified names, and revoke/grant.

### 7.4 Abuse controls and trust levels for reader accounts

| Control | Suggested rule | Where enforced |
| --- | --- | --- |
| Email confirmation | Required before any write | Supabase Auth setting plus `email_confirmed_at` check in server action/RPC |
| Low-trust window | Votes disabled for 24 hours after sign-up; saves allowed | RPC checks `profiles.created_at` |
| Saves | Private, own rows only; cap at 500 per user | RLS plus count check in the save action |
| Vibe votes | One signed-in vote per user per bookstore per category; curated tags only | `cast_vote` RPC with unique index and trust check |
| Event submissions | 5 pending per user, 10 per day per user; admin approval required | Server action plus database rate limit and pending-count check |
| Bookstore suggestions (BOOK-25) | Draft only; 3 per day per user; source URL required | Action/RPC plus admin approval |
| Photo uploads (BOOK-31) | Private draft bucket; 3 per day per user; re-encoded; admin approval | Server action plus storage policy and rate limit |
| Contact messages | 5 per day per user (same public limit) | Rate limit |
| CAPTCHA | Sign-up, sign-in and reset always; add to submissions if abuse appears | Supabase Auth CAPTCHA plus action verification |
| Account suspension | Admin sets `status = 'suspended'`, optional `suspended_until`; hide content; end sessions | Admin-only action/RPC; RLS and RPC checks block writes |
| Ban evasion | Suspending sets a flag; block the same email hash from new signups only through manual review | Admin process |

Suspension behavior: suspended accounts can still sign in to see a message and request deletion, but they cannot write. Public content they submitted stays hidden until an editor reviews it. Keep a short reason and the admin name in the audit log, not in a public field.

### 7.5 Sessions and account lifecycle

- **Cookies only.** Continue with `@supabase/ssr` server cookies; no tokens in `localStorage`. Add `/account` routes to `proxy.ts` when built and keep `Cache-Control: private, no-store`.
- **Verify with Auth, not just the cookie.** For authorization, call `auth.getUser()` on the server, not `getSession()` alone. For reader actions, load `public.profiles` and reject `suspended`.
- **Sign out everywhere.** Use Supabase global sign-out after password change, email change, or suspected compromise. Short JWT lifetime limits the window for stolen tokens.
- **Account deletion.** At first, offer a request form (contact page topic) with a documented admin runbook: delete or anonymize rows, then delete the Auth user in the Supabase dashboard after identity confirmation, within the period promised in the Privacy Policy. Later, build self-service deletion: server action verifies the user, calls a `delete_my_data()` RPC that removes or anonymizes saves, votes and pending submissions, calls the Auth Admin API to delete the user (service role, server-only), then signs out. Keep approved public content unless the user asks to remove it, and say so in the policy.
- **Data export.** On request, provide a JSON copy of profile fields, saves and own submissions. Later add a self-service download.
- **Inactive accounts.** Plan a policy (for example, delete accounts with no sign-in for 24 months after a warning email). Do not add it before launch; document the decision in the Privacy Policy if adopted.
- **Admin tools.** Build a small `/admin/readers` view: search by email hash or user id, see status, suspend/unsuspend, sign out all sessions, view recent submissions. No bulk email to readers without consent (PDPA Do Not Call / CAN-SPAM).

### 7.6 OAuth, magic links and email

Add these only after the email-and-password flow is stable and tested.

- **Google sign-in.** Use Supabase's OAuth flow with PKCE. Accept only verified email addresses from the provider. Do not auto-link a new identity to an existing account by matching an unverified email. If the email already exists, require the user to sign in with the original method and link from account settings.
- **Magic links.** Same CAPTCHA, rate limits and generic responses. Short expiry, single use, exact redirect allowlist. Do not treat a magic-link request as proof that the email exists in the response.
- **Auth email deliverability.** Use custom SMTP (Resend) with a verified domain and SPF, DKIM and DMARC. Use a consistent sender (for example `Bookloop <no-reply@yourdomain>`). Never put display names or other user input in headers or subjects. Disable click tracking on auth emails (it rewrites links and can leak tokens). The contact outbox already uses Resend and an idempotency key; reuse the same verified domain.
- **Bounce and complaint handling.** Check Resend logs weekly. Pause signups if bounce rates rise (a sign of list-bombing).

### 7.7 Moderation and admin tools for Phase 2

Before enabling signup, add:
- A unified pending queue for event submissions, bookstore suggestions (BOOK-25) and photos (BOOK-31), with the submitter's account age and recent history shown.
- Suspend/unsuspend and "hide all content from this user" actions; every action writes to the audit log.
- A report link on public pages that creates a row in the contact inbox (or a dedicated `content_reports` table) with the page URL and reason.
- A simple abuse dashboard or saved SQL queries: pending count, new accounts per day, rejected submissions, rate-limit rejections. No paid analytics tool is needed.

## 8. Privacy, retention and legal checklist

This section is a product and engineering checklist, not legal advice. Have counsel review the policy before public signup.

**Data inventory**

| Data | Purpose | Where | Retention (suggested) | Access |
| --- | --- | --- | --- | --- |
| Contact name, email, message, topic, listing | Reply to reader or bookstore; verify corrections | `contact_submissions`; optional notification email to Bookloop | 12 months after resolved or spam; 24 months if open | Admins; email inbox |
| Event submitter name, email; event details | Moderate and publish events | `event_submissions` | Rejected 90 days; others 12 months after event | Admins |
| Rate-limit hashes (HMAC of IP or email) | Stop abuse | `request_limits` | 2 days | Service role / server only |
| Admin audit log | Security and accountability | `admin_audit_log` | 24 months | Admins |
| Reader email, profile, saves, votes (Phase 2) | Provide account features | Supabase Auth; `profiles`, `saved_bookstores`, votes | Account lifetime; deleted within 30 days of request | Own rows; admins for support |
| Email delivery logs | Deliver notifications and auth mail | Resend; Gmail inbox | Provider retention **[verify]**; delete handled mail as policy allows | Limited team access |
| Platform request logs | Operations and security | Vercel, Supabase | Provider retention **[verify]** | Team account holders |

**Checklist**
- [ ] Privacy Policy and Terms published, linked in the footer and on every form and account screen.
- [ ] Policy names the data controller and a contact address; lists Supabase, Vercel, Resend and Cloudflare Turnstile as processors; states that data is not sold.
- [ ] Lawful basis stated for each purpose (consent for submissions; legitimate interest for security rate limits). Singapore PDPA: purpose notification, Do Not Call for marketing, breach notification duties. GDPR (EU visitors): access, rectification, erasure, portability, objection; data processing agreements with providers. CCPA/CPRA (California): notice at collection, deletion, correction; no sale/share. Confirm with counsel which laws apply to the operating entity.
- [ ] Not directed to children under 13; state that and remove accounts if discovered (COPPA). If the team later targets teen readers, do a dedicated review.
- [ ] Data request path: `bookloop.outreach@gmail.com` or the contact form; verify identity; respond within the legal window (for example 30 days under GDPR, 45 days under CCPA).
- [ ] Deletion runbook for contact rows, event rows, reader accounts and Auth users. Test it once on a local or staging copy.
- [ ] No raw IP addresses in tables, logs or error messages; hashed IPs only, short retention.
- [ ] No marketing email to submitters or readers without separate consent and an opt-out; contact notifications only go to the Bookloop inbox.
- [ ] Backups follow the same retention; deleting a row also expires it from backups within the backup window.
- [ ] Update the policy when new features (votes, photos, accounts, Google sign-in) ship.

## 9. Cost, operations and incident response

### 9.1 Cost of the recommended controls

| Component | Current use | Extra cost for this plan | Check in the dashboard before launch |
| --- | --- | --- | --- |
| Supabase (Auth, Postgres, Storage) | Existing project | $0 extra for RLS, MFA (TOTP), rate-limit table, audit log and pgTAP tests while within plan limits | Current plan; database, storage, egress and monthly active user limits; whether MFA, leaked-password protection, CAPTCHA in Auth, custom SMTP and configurable rate limits are included **[verify]**; backup and point-in-time recovery coverage **[verify]**; project pause policy on the free plan **[verify]** |
| Vercel (Next.js hosting) | Existing project | $0 extra for security headers, server actions, Turnstile verification and app-level rate limits | Whether WAF custom rules/rate limiting need a paid plan **[verify]**; do not make a paid WAF a launch dependency. Function logs and bandwidth use |
| Cloudflare Turnstile | Not connected yet | Free for standard use **[verify current limits]** | Site key and secret key; allowed hostnames; analytics retention |
| Resend (transactional email) | Optional for contact notifications; preview by default | $0 at low volume on the free tier **[verify current quota]** | Verified domain, SPF/DKIM/DMARC status, daily and monthly quota. Needed for custom SMTP auth email in Phase 2 |
| Google Maps Places API | Optional `--places` flag in the BOOK-30 backfill only; not used for auth | $0 by default (the default backfill needs no key) | Billing is per request if Places is ever enabled; keep the key server-only and quota-capped |
| SMS or phone verification | Not proposed | Avoid | Costs money and adds SIM-swap risk. Use TOTP authenticator apps instead |

Budget rule: stay on the free tiers while building and during the small launch. Move to a paid Supabase plan when backups, pause behavior or limits block launch, not before. Add no new paid service for security; every safeguard here is code or a free tier.

### 9.2 Monitoring and weekly checks

- **Alerts (email or dashboard):** Supabase database size, storage, egress and MAU at 70% of plan limit; Vercel error rate and function invocations; Resend bounce and complaint rate; Cloudflare Turnstile challenge rate. Confirm which alerts each dashboard can send. **[verify]**
- **Weekly (10 minutes):** review new contact and event rows for spam patterns; check failed admin sign-in counts; check pending queues; review Supabase Auth logs for strange sign-ups when Phase 2 is live; check Resend delivery failures.
- **Monthly:** review admin accounts (still three, still active); review `admin_audit_log` for unexpected deletions or archives; update dependencies (`npm outdated`, Dependabot alerts); export a backup and check its size.
- **Quarterly:** restore a backup to a test project and confirm it works; review this document and the Privacy Policy; rotate non-urgent secrets (Resend key, Turnstile secret) if team access changed.

### 9.3 Backups

- Confirm what automatic backups the current Supabase plan includes **[verify]**. Do not assume point-in-time recovery on a free plan.
- Keep a weekly logical export (database dump or CSV export of all tables) in a private, access-controlled location outside the repo. Test a restore at least once before launch and quarterly after.
- Store secrets only in Vercel/Supabase environment settings and each provider's dashboard. `.env*` files stay out of git (`.gitignore` already covers them). Never paste a key into Linear, Drive or GitHub issues.

### 9.4 Incident response runbook (one page)

1. **Leaked secret (service-role key, Supabase secret key, Resend key, Turnstile secret, `RATE_LIMIT_SECRET`).** Rotate it in the provider dashboard first. Update Vercel environment variables and redeploy. Revoke old keys. If the Supabase service-role key or Auth secret leaked, check Auth logs and database logs for unexpected reads or writes. If admin sessions may be exposed, sign out all users and reset admin passwords. Record what happened and who knew the key.
2. **Admin account takeover.** Remove the `public.users` admin row and ban/disable the Auth user in the Supabase dashboard. Sign out all of that user's sessions. Review `admin_audit_log` and recent edits; revert wrong changes; check inbox rows for data access. Reset the admin's password and MFA after confirming identity. If personal data was exposed, follow the breach notice steps.
3. **Spam flood or bot attack.** If needed, temporarily turn off the affected form (add a server-side switch) and tighten the rate limit or Turnstile requirement. Mark bulk rows `spam`; clean with a reviewed SQL statement (do not delete evidence before review if an attack is ongoing). Add IP hashes to a temporary deny list, or block at Cloudflare/Vercel if available. Keep admin approval on.
4. **Harmful or illegal content / takedown.** Unpublish or archive the item and delete public photo copies first (the existing `changePublication`/`deleteBookstore` flows do this). Preserve a private record for audit and legal requests. Reply to the reporter. Consult counsel before notifying authorities if required.
5. **Database or email outage.** The site shows its existing error and empty states. Do not disable validation to "keep things working." Keep contact email in preview mode if Resend is down (queue still saves rows). Restore from backup only after confirming the failure is data loss, not a provider outage.
6. **Breach notification.** With counsel, check deadlines and audiences under applicable law (for example Singapore PDPA, GDPR 72-hour rule where it applies, California breach rules). Tell affected users what happened, what data was involved, and what to do. Do not hide an incident to protect reputation.

## 10. Test plan and launch gates

### 10.1 Phase 1 gates (before public launch; no accounts needed)

- [ ] Turnstile on `/contact`, `/events/submit` and `/admin/login`; server verification with hostname check; test keys cover pass and fail; CSP allows Turnstile.
- [ ] Rate limits live with hashed IPs: 1 per 10 minutes and 5 per day per IP per form; 3 per hour and 10 per day per email; 10 login attempts per 15 minutes per IP; neutral error message; shared-network unlock path documented; `request_limits` rows pruned after 2 days.
- [ ] Public write path bypass closed: either Option A (public write functions revoked from `anon`, server action verifies Turnstile and limits before service-role write) or Option B (DB rate limits and checks inside anon functions, Turnstile acceptable risk approved). Test a direct `anon` RPC or table call and confirm the expected denial.
- [ ] Event submission database checks added (lengths, type allowlist, future date); `approve_event_submission` RPC is atomic and tested; double click cannot duplicate.
- [ ] Admin login shows one generic error for every failure; no `error=permission` message or sign-out button.
- [ ] TOTP MFA enrolled for all three admins; `requireAdmin()` blocks until assurance level 2; direct-API admin writes require MFA (or admin writes are routed through reviewed RPCs); recovery runbook written and tested by one admin.
- [ ] Admin password reset path (screen or tested dashboard runbook); custom SMTP or an accepted plan limitation; admin passwords unique and 20+ characters.
- [ ] `admin_audit_log` in place for bookstores, photos, events, event approvals and contact status; append-only grants; admin-only read.
- [ ] Security headers added (HSTS, nosniff, Referrer-Policy, frame denial, Permissions-Policy); CSP report-only clean, then enforced; cookie options reviewed.
- [ ] Hosted Supabase settings verified: signup off, confirmations on, redirect URLs exact, Auth rate limits reviewed, MFA/CAPTCHA/leaked-password settings set as plan allows.
- [ ] Privacy Policy and Terms published; retention function and schedule set; data-request path live; Gmail 2-step verification on.
- [ ] Trigger functions revoked from public; pgTAP covers `event_submissions`, rate limits and audit; `supabase test db` passes locally.
- [ ] CI runs `npm ci`, `npm run typecheck`, `npm run build` and the Node tests on pull requests to `develop`.
- [ ] Usage alerts set; weekly backup export and one restore test done; incident runbook agreed.

### 10.2 Phase 2 gates (before enabling reader signup)

- [ ] Supabase Auth CAPTCHA enabled in the dashboard and verified; confirmation email arrives from the custom domain with SPF/DKIM/DMARC pass.
- [ ] Password policy (minimum 12, paste allowed, breached-password protection if available) and generic responses for sign-up, sign-in and reset.
- [ ] Redirect allowlist exact; all `next` redirects are relative paths; no open redirect on reset or confirmation.
- [ ] `profiles`, `saved_bookstores` (and votes, if account votes launch) have RLS and pgTAP tests for anon, user A, user B, suspended user and admin.
- [ ] Trust window (24 hours for counted votes) and per-user quotas enforced in actions and RPCs.
- [ ] Admin moderation tools: pending queue with account age, suspend/unsuspend, hide content, sign out all sessions, audit entries.
- [ ] Account deletion request path and runbook live; data export path documented.
- [ ] Privacy Policy and Terms updated with account data, retention, processors, legal bases and deletion.
- [ ] Rate-limit and abuse monitoring covers sign-ups and votes; alert thresholds set.
- [ ] Team allowlist pilot (the three admins plus a few friendly readers) passes before public signup turns on.

### 10.3 Automated test cases to add

| Layer | Test | Expected result |
| --- | --- | --- |
| pgTAP (`supabase/tests/`) | `anon` calls `submit_contact` / `submit_event_submission` under Option A | Permission denied (function not executable by `anon`) |
| pgTAP | Event validation: long title, past date, bad type, bad URL, no consent | Rejected with the right error code |
| pgTAP | `approve_event_submission` as anon, non-admin, admin twice | Denied, denied, one event then "no longer pending" |
| pgTAP | `enforce_rate_limit` at the limit, over the limit, next window | Pass, raise, pass |
| pgTAP | Audit trigger on bookstore update/delete | Row written with actor id and target id |
| pgTAP | Reader tables (Phase 2): anon, user A, user B, suspended, admin | Only allowed rows and actions succeed |
| Node test | Turnstile verify helper with pass, fail, timeout, wrong hostname | Only pass returns true |
| Node test | Rate-limit helper (HMAC stability, window math) | Deterministic keys and windows |
| Playwright (local stack) | Contact and event forms with Turnstile test keys; admin login generic error; MFA redirect | Forms succeed or show the neutral error; no data written on failure |
| Manual/local | Direct PostgREST call with anon key to each public write endpoint | Blocked as designed |

Existing checks to keep green: `node tests/google-maps.test.mjs`, `node tests/backfill-google-maps-links.test.mjs`, `npm run typecheck`, `npm run build`, `supabase test db`.

Note: this review did not run `supabase test db` or Playwright because Docker and the local Supabase stack were not running. Run them before merging Phase 1 database changes.

## 11. Decisions needed from Wen Hui

Each item has a recommended default. If Wen Hui agrees, the team can proceed without a meeting.

| # | Decision | Recommended default | Why it matters |
| --- | --- | --- | --- |
| D1 | Public write path: Option A (server action plus server-only service-role write; public write functions revoked from `anon`) or Option B (anon functions with database rate limits; no service role in the web app)? | **Option A** | Makes Turnstile and IP limits impossible to skip with a direct API call. The service-role key stays server-only. |
| D2 | Supabase plan: stay on the current plan and accept its limits, or move to a paid plan at launch? | **Stay as low as the plan allows while building; decide Pro only when backups, pause behavior or limits block launch** | Keeps cost near $0; avoids a surprise pause or missing backup at launch. Check current plan quotas. |
| D3 | Sign-up method for Phase 2: email and password first, or Google sign-in first? | **Email and password first; add Google later** | Fewer providers, simpler abuse controls, no extra secrets. |
| D4 | New-account trust: allow votes immediately, or wait 24 hours? | **Wait 24 hours for counted votes; allow saves and moderated submissions right away** | Low cost, low friction; cuts the value of bulk fake accounts. |
| D5 | Do reader accounts replace anonymous vibe votes, or sit beside them? | **Keep anonymous votes (BOOK-35) for Phase 1; in Phase 2 count signed-in votes separately once per user per bookstore and category** | Read-only readers keep voting; signed-in votes are more trustworthy. Needs simple UI ("verified readers"). |
| D6 | CAPTCHA provider: Cloudflare Turnstile or hCaptcha? | **Cloudflare Turnstile** | Free tier; Cloudflare account already connected to the team. |
| D7 | Retention: contact and event rows 12 months (rejected events 90 days), rate-limit hashes 2 days, audit log 24 months? | **Adopt these as written in Section 8** | Keeps the privacy policy simple and limits breach impact. |
| D8 | Who writes the Privacy Policy and Terms, and who answers data requests? | **Scott drafts with counsel/checklist; Wen Hui reviews; `bookloop.outreach@gmail.com` receives requests** | Required before public signup and public launch. |
| D9 | Admin MFA: require TOTP for all three admins before launch? | **Yes; TOTP for all admins with a tested recovery runbook** | Biggest reduction in risk for the smallest effort. |
| D10 | Beta: enable reader signup first for a small allowlist, or open to everyone at once? | **Small allowlist pilot first** | Catch flow and email problems before bots find it. |
| D11 | Support phone MFA or SMS? | **No; TOTP only** | Avoids cost and SIM-swap risk. |

## 12. Roadmap and ticket mapping

Existing tickets: BOOK-25 (bookstore submissions with approval), BOOK-28 (event submission), BOOK-31 (photo storage), BOOK-33 (one-per-IP limit, Wen Hui), BOOK-35 (anonymous vibe votes, Wen Hui). BOOK-15 and BOOK-30 are merged (PRs #9 and #12).

| Order | Work | Ticket / owner | Acceptance criteria | Size |
| --- | --- | --- | --- | --- |
| 1 | Turnstile on public forms and admin login; server verification; test keys | New ticket (Scott or Wen Hui) | Both forms and login reject a missing or failed token; CSP allows Turnstile; local Playwright covers pass/fail | S |
| 2 | Rate limits with hashed IPs and emails (BOOK-33), plus Option A write path | BOOK-33 (Wen Hui) + server-action change (Scott) | Anonymous direct RPC/table writes denied; 6th contact request in 24 h rejected with neutral message; counters pruned after 2 days | M |
| 3 | Event submission DB checks and atomic approval function | New ticket (small backend change) | pgTAP covers limits, past date, anon/non-admin deny, double approval | S |
| 4 | Admin sign-in: generic error, TOTP MFA with assurance-level check, password reset, session limit | New ticket (Scott and Wen Hui; each admin enrolls MFA) | No enumeration message; `/admin` requires AAL2; reset works from custom domain; recovery tested | M |
| 5 | Audit log table and triggers | New ticket | Publish, archive, delete, photo approve/withdraw and event approvals write rows; admin-only read | S |
| 6 | Security headers, CSP report-only then enforced, cookie flags | New ticket | Header check passes; maps, images and Turnstile still work; no CSP violations in normal use | S |
| 7 | Privacy Policy and Terms pages; retention function and schedule; contact spam view; CI workflow | New tickets | Pages linked everywhere; cleanup removes old rows; PR CI runs typecheck, build and Node tests | S to M |
| 8 | Phase 2: profiles and saved_bookstores tables, RLS, pgTAP; signup, confirm, reset, login screens | New Phase 2 tickets | pgTAP passes for anon/A/B/suspended/admin; auth screens show generic responses; redirect allowlist exact | M |
| 9 | Phase 2: trust window, quotas, moderation and suspension tools, account deletion request path | New Phase 2 tickets | New accounts cannot cast counted votes for 24 h; editors can suspend and hide content; deletion runbook tested | M |
| 10 | Later: Google sign-in, self-service deletion/export, reader MFA, anomaly alerts | Backlog | Only after the Phase 2 pilot is stable | S to M |

No paid service is needed for any item. If the team wants a paid WAF or SMS later, treat it as an upgrade after real usage, not a prerequisite.

## 13. Sign-off and references

**Review status:** Version 2 written and delivered on 29 December 2026. Wen Hui Leng to review and add comments. Re-review after Phase 1 controls ship and again before reader signup turns on.

**What changed from version 1:** added findings F1 to F14 with code evidence; added the threat model and extended risk register (R1 to R21); added concrete Phase 1 designs (Turnstile helper, rate-limit SQL, atomic event approval, admin MFA check, audit log table); added Phase 2 SQL sketches for profiles and saves; added privacy data inventory, cost table, incident runbook, launch gates and test cases; added recommended decisions.

**References (read before implementation; plan limits change, so confirm in the dashboards):**
- Supabase Auth: https://supabase.com/docs/guides/auth (rate limits, CAPTCHA, password security, MFA, sessions, redirect URLs, SMTP)
- Supabase row-level security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase storage access control: https://supabase.com/docs/guides/storage/security/access-control
- Cloudflare Turnstile: https://developers.cloudflare.com/turnstile/
- Resend (email API and SMTP): https://resend.com/docs
- Next.js security headers and server actions: https://nextjs.org/docs/app/api-reference/config/next-config-js/headers and https://nextjs.org/docs/app/api-reference/functions/server-actions
- OWASP ASVS and cheat sheets: https://owasp.org/www-project-application-security-verification-standard/ and https://cheatsheetseries.owasp.org/
- NIST SP 800-63 (Digital Identity Guidelines, revision 4; passwords and authenticators): https://pages.nist.gov/800-63-4/
- Singapore PDPA: https://www.pdpc.gov.sg/ ; GDPR: https://gdpr-info.eu/ ; California CCPA/CPRA: https://oag.ca.gov/privacy/ccpa

**Related tickets:** BOOK-25, BOOK-28, BOOK-31, BOOK-33, BOOK-35, BOOK-15, BOOK-30. Suggested follow-up tickets are listed in Section 12.

