# Bookloop database

Run from the repository root with the Supabase CLI and a running Docker daemon.

```sh
supabase start
supabase db reset --local
supabase test db
```

The reset removes edits to the local database and reapplies the migration and seed. The seed contains nine fictional branches, their original tags, and two synthetic users. The authentication configuration disables open signup.

| Local fixture | Email | Password |
| --- | --- | --- |
| Admin | `admin@bookloop.test` | `Bookloop-local-admin-123!` |
| Non-admin | `reader@bookloop.test` | `Bookloop-local-reader-123!` |

The public profile for the Singapore fixture is at `/bookstores/singapore/sg-paper-garden`. The app uses the local API URL and publishable or anon key listed by `supabase status`, not the service-role key.

## Hosted projects later

Apply migrations without seed data. In particular, do not pass `--include-seed` when deploying the migration to production. Disable open signup in hosted Supabase Auth separately. Create only Purva, Suzy, and Wen as confirmed email-and-password users in the Supabase dashboard, with individual passwords handled privately. The current app has a password sign-in screen but no invitation acceptance or password reset screen. After obtaining their Auth UUIDs, use [the provisioning template](provision-admins.sql.example) in a trusted SQL session.

The placeholder values must be replaced with the invited identities' actual UUIDs. No production emails, passwords, or identities are committed here. The production catalog starts empty except for city and tag lookup data. Before public signup or reader accounts are enabled, use [the account creation security review](../docs/account-security-review.md).

## Photo visibility

The draft bucket is private and admin-only. The published bucket is public by design, so a copied object's direct URL remains public until the approved copy is deleted. Database visibility rules separately control whether the image is discoverable through shop and photo records. Delete the approved copy to withdraw the asset at its direct URL.
