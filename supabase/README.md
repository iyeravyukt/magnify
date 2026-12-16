# Backend (Supabase)

This folder holds reference copies of the backend code. Nothing here deploys automatically. Changes are applied by hand in the Supabase dashboard.

## SQL (`sql/`)

Run these once, in this order, in the SQL Editor. Each file is written to be re-runnable (if-not-exists, or-replace, drop-if-exists).

1. `lineup.sql`
2. `lineup-update.sql`
3. `lineup-update-2.sql`
4. `lineup-update-3.sql`
5. `protect-and-analytics.sql`
6. `accounts.sql`
7. `retention.sql` (new: Day-1 and Day-7 return rates, see `select * from retention;`)

## Stripe webhook (`functions/stripe-webhook/index.ts`)

This is deployed as the Edge Function **super-responder**, with JWT verification turned off. To update it, paste the file into the function's editor in the dashboard and deploy.

The Stripe webhook destination should send these events:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
