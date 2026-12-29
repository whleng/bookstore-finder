# bookloop

A bookstore finder for Singapore, New York City, and Chicago. The database-backed app uses Next.js and Supabase. The hosted directory, About, and Events are React pages built to match the original HTML and shared stylesheet. The directory loads published listings when a city is selected. The standalone Events page still uses fictional listings. The original HTML and scripts remain in [legacy/](legacy/) as visual and behavior references and as the GitHub Pages fallback. Both versions use the root stylesheet.

## Run the database-backed app locally

Use Node.js 22, npm, Docker with its daemon running, and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). Run from the repository root.

```sh
npm install
supabase start
supabase db reset --local
cp .env.example .env.local
```

Copy the API URL and the Publishable key (called the anon key in older CLI versions) from `supabase status` into `.env.local`. Use only the browser-safe key, never the service-role key. The reset command above targets the local database and replaces its contents with the migrations and sample fixtures.

```sh
npm run dev
```

Open [the directory](http://localhost:3000/bookstores) or [the admin workspace](http://localhost:3000/admin). The local seed provides nine fictional listings and two disposable accounts.

| Local test role | Email | Password |
| --- | --- | --- |
| Admin | `admin@bookloop.test` | `Bookloop-local-admin-123!` |
| Signed-in non-admin | `reader@bookloop.test` | `Bookloop-local-reader-123!` |

These accounts are for the local database only. See the [production admin setup](supabase/README.md#hosted-projects-later) for individually provisioned accounts.

### Import a bookstore’s Google Maps location

Paste the branch’s Google Maps place or share link in the bookstore editor, select **Look up coordinates**, and check the proposed pin. Select **Use these coordinates**, then save the listing. If the URL doesn’t identify a single pin, enter latitude and longitude manually. The lookup never uses the map’s viewport center.

The public profile’s Directions link uses the saved branch location even if the embedded map doesn’t load. No Google Maps API key is required. On an existing local stack, apply the new column with `supabase migration up --local` without resetting existing listings.

### Populate Google Maps links for existing bookstores

`scripts/backfill-google-maps-links.mjs` adds a Google Maps link to every existing bookstore with coordinates and no link, then verifies the catalog. It never scrapes Google Maps.

```sh
# Check an export or the hosted database without changing data
node scripts/backfill-google-maps-links.mjs --input bookstores.csv --verify
node scripts/backfill-google-maps-links.mjs --supabase --verify

# Fill missing links in an export (writes .with-maps-links.csv, .maps-links.sql and a JSON report)
node scripts/backfill-google-maps-links.mjs --input bookstores.csv

# Fill missing links in the hosted database (use a server-only service role key)
SUPABASE_URL=https://<project>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
  node scripts/backfill-google-maps-links.mjs --supabase
```

A CSV or JSON row needs `id`, `name`, `latitude` (or `lat`), `longitude` (or `lon`), `google_maps_url` and `publication_status`. `address` (or `street` and `unit`) and `city` (or `city_name`, plus `state`) make the search query more precise, so a directory export such as `data/us-bookstores.csv` can be used directly. By default each new link is an official Google Maps search link for the store name and address, or its coordinates when no address is known. It needs no API key. When a search link would repeat (for example, two branches without a street address in the same city), each of those rows gets an exact-coordinate link instead. If that exact-coordinate link is also already in use (for example, a duplicate pin), the row is skipped and listed under needs review. With a `GOOGLE_MAPS_API_KEY` that can use the Places API (New), add `--places` to resolve the real Google place for each store. A place is accepted only when its name matches and it is within 300 m of the saved coordinates; other matches go to the report for manual review.

`--verify` exits with status 1 if any row has no valid, unique link or no coordinates. A backfill exits with status 1 when a published row is still missing one. Existing valid links are kept unless you pass `--overwrite`. Rows without coordinates are reported as gaps and need coordinates first. For an export, run the generated `.maps-links.sql` in the Supabase SQL editor, or apply the updates directly with `--supabase`. The SQL file includes only rows with UUID ids (the Supabase key); the review CSV lists every row. Keep the service role key server-side and never commit it.

### Verify the migration

```sh
npm run typecheck
npm run build
node scripts/check-seed.mjs
node tests/google-maps.test.mjs
supabase test db
npx playwright install chromium
npm run test:e2e
```

Stop the dev server before Playwright. The suite launches its own Next.js server on port 3000 and expects the local Supabase stack to be running with the sample data. Do not point it at production.

See [the Supabase setup notes](supabase/README.md) for the database and hosted project setup.
For the later Vercel setup, select Node.js 22 and use `npm run build` as the build command so the prebuild step copies the original About photo into the public assets.

### Configure footer socials

The shared footer always links to the Bookloop outreach email. To show official
profiles, set `BOOKLOOP_INSTAGRAM_URL`, `BOOKLOOP_FACEBOOK_URL`, or
`BOOKLOOP_TIKTOK_URL` to the confirmed HTTPS profile URLs before building.
Unset or invalid URLs are omitted. Rebuild after changing deployment values so
the links update on prerendered pages.

## Run the original static prototype

Stage the original pages and the shared stylesheet together, then open [the prototype](http://localhost:8000). This is the same file layout used by GitHub Pages. The static directory loads Leaflet and map tiles over the internet.

```sh
mkdir -p legacy-site
cp legacy/* styles.css legacy-site/
python3 -m http.server 8000 --directory legacy-site
```

## Prototype data

The bookstore finder and `events.html` use fictional sample records from `legacy/prototype-data.js` and `legacy/events.js`. These are deliberately labeled as samples in the UI and exist only to make the vibe filters, map pins, city selector, event cards, and date filters testable. They are not real bookstore or event recommendations.

The `about.html` page introduces the three friends behind bookloop.

Vibe categories use OR matching among selected tags within a category, and AND matching between categories. For example, selecting “Used books” and “Sci-fi & fantasy” in Selection matches either tag; adding “Cozy” in Atmosphere then requires the bookstore to also have that atmosphere tag. Search text is applied together with the vibe filters.

## Current data sourcing status

The UI prototype does not scrape directories or fetch live bookstore/event data. For a real launch, replace the example records with verified bookstore and event information from permitted directories, APIs, or owner-submitted sources. Review each source's terms and attribution requirements, retain source links and verification dates, and don't imply independent status or details such as accessibility have been confirmed unless they have.

## Next steps

### 1. Replace sample shops with a verified indie bookstore directory

The map currently uses fictional sample listings so the prototype can demonstrate vibe filtering without presenting unverified locations as real. Replace those examples with independent-bookstore directory data. OpenStreetMap may later be used as an optional location source, but it does not distinguish independent stores from chains consistently.

- Identify reputable directories and sources for Singapore, New York City, and Chicago. Track each source's owner, URL, coverage, last-checked date, terms of use, attribution requirements, and whether automated collection is permitted.
- Review terms of service, robots.txt, copyright, and applicable privacy rules before scraping. Prefer an official API, downloadable dataset, or permission from the directory when available. Do not bypass access controls or rate limits.
- Implement a separate, source-specific import for each permitted source. Normalize records into a common bookstore format, and retain source attribution and the source record URL so entries can be checked later.
- Deduplicate against OSM and other directories using stable IDs where available, then compare normalized names, addresses, and coordinates. Flag uncertain matches for manual review rather than merging them automatically.
- Treat directory membership as evidence of indie status, not an unconditional guarantee. Record the source and date used to verify a store, and provide a way to report a closure or incorrect listing.
- Keep OSM as an optional location source or fallback, while clearly distinguishing OSM-only results from directory-verified independent bookstores.
- For a production deployment, run imports on a schedule on a backend, cache results, log source failures, and review changes before publishing. Avoid making a visitor's browser scrape directory websites directly.

### 2. Connect vibe categories to verified bookstore tags

The interactive category tabs and multi-select chips are implemented as a prototype. Connect them to a small, consistent vocabulary of reviewed bookstore tags. A first version could include:

- **Selection:** used books, sci-fi & fantasy, romance, art & design, children's books, local authors, zines & small press.
- **Atmosphere:** cozy, quiet, bright, spacious, browse-for-hours.
- **Experience:** staff picks, author events, book clubs, readings, café.
- **Practical:** budget-friendly, accessible entrance, open late.

Keep the first release focused on a manageable set of tags; categories can be adjusted based on what readers actually use. Define clear guidance for subjective tags such as “cozy” and use factual descriptions only when they have been checked.

- Display the categories as tabs in the bookstore explorer, with selectable tag chips within each tab. Make active selections obvious, allow multiple selections, and include a clear-filters action.
- Use a predictable filter rule: selected tags within one category match any of those tags; when tags are selected in multiple categories, a bookstore must match at least one selection in each selected category.
- Show the result count as filters change, and provide a helpful empty state when no bookstores match.
- Keep curated tags separate from OSM records. Associate them with a stable bookstore ID and store their source, status (for example, editor-reviewed, store-confirmed, or community-suggested), and last-updated date.
- Start with editor-curated tags for the pilot. If readers or stores can suggest tags later, queue those suggestions for review instead of publishing them immediately.
- Label tags by provenance so users can tell whether a detail was verified by a bookstore, reviewed by the project, or suggested by the community.

### 3. Replace sample events with verified upcoming events

The separate `events.html` page already demonstrates city and date filtering with fictional sample events. Replace them with verified upcoming events for Singapore, New York City, and Chicago, including links to the original event listing.

- Include the event title, bookstore, city, start date and time, timezone, event page URL, and the date the listing was last checked. Add an end time, cost, or registration link when the source provides it.
- Collect event information only from sources that permit reuse or provide an API/feed. Check source terms and attribution requirements; link visitors to the source rather than copying unnecessary description text.
- Store event records separately from bookstore records and associate each with a bookstore ID where possible. Retain the source URL and source name for verification.
- Expire or archive past events automatically. Recheck upcoming listings regularly and provide a way to report cancelled, changed, or missing events.
- Show clear loading, empty, and unavailable states for each city so a data-source outage does not look like there are no events.
- Begin with a small, manually reviewed set of event sources for each city. Automate collection only after permissions and a reliable update process are established.

### Suggested implementation order

1. Select and document permitted directory and event sources for all three cities.
2. Create normalized bookstore and event data formats, including stable IDs and source attribution.
3. Import and manually verify a small pilot dataset; keep OSM as a clearly labeled fallback.
4. Connect the existing vibe-category tabs and filters to curated tags.
5. Connect the events page to verified city-specific events, then automate refresh and expiry once the source workflow is reliable.
6. If the project grows beyond a static prototype, move imports and scheduled refreshes to a small backend with caching, monitoring, and an editorial review process.

## Contact inbox and email

The Contact Us page saves submissions privately in Supabase and shows a reference
number. Listing correction links prefill the published bookstore. Editors can review
submissions and change their status at `/admin/contact`. Apply the contact migration
to your local stack with `supabase migration up --local` without resetting your data.

Notifications stay queued by default and the inbox serves as the preview. For live
delivery, set `BOOKLOOP_CONTACT_DELIVERY=live`, a server-only
`BOOKLOOP_CONTACT_RESEND_API_KEY`, and a verified `BOOKLOOP_CONTACT_FROM` sender.
Editors can then send or retry each notification from the inbox. Notifications
go to the Bookloop outreach address, never to the submitter. Retries reuse a
[Resend idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys)
and are offered for 23 hours after the first attempt. After that, check the
provider history before sending a notification manually.
