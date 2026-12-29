# GFD Farewell Voting — Production Deployment & Credentials Guide

This checklist gets your **Ghori Fashion Designer (GFD)** voting platform live before tomorrow's event using **Supabase + Vercel** (recommended for hundreds of simultaneous mobile QR attendees).

---

## 1. Exact Credentials You Need to Provide

Create a free project at [supabase.com](https://supabase.com), then collect these **3 Supabase values** (Project Settings → API):

1. `NEXT_PUBLIC_SUPABASE_URL` — your project URL (`https://xxxx.supabase.co`)
2. `NEXT_PUBLIC_SUPABASE_ANON_KEY` — your publishable `anon` key
3. `SUPABASE_SERVICE_ROLE_KEY` — your private `service_role` secret key (**server-only — NEVER expose in browser code or commit to Git**)

Also generate **3 random 64-character hex security secrets** by running this command 3 times:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Set them as:
- `VOTER_COOKIE_SECRET`
- `IP_HASH_SECRET`
- `DEVICE_TOKEN_SECRET`

And set your final public domain:
- `NEXT_PUBLIC_SITE_URL` (e.g., `https://gfd-farewell-voting.vercel.app`)

---

## 2. Set Up Supabase Database & Storage (5 Minutes)

1. Open **Supabase Dashboard → SQL Editor → New Query**.
2. Paste the full contents of [`supabase/migrations/0001_initial_schema.sql`](./supabase/migrations/0001_initial_schema.sql) and click **Run**.
   - This creates all 12 tables, strict unique/check constraints, immutability triggers on `votes`, `ballots`, and `audit_logs`, the live `actual_vote_totals` view, all atomic PL/pgSQL RPC functions (`cast_ballot_atomic`, `close_expired_sessions`, `check_rate_limit`, `purge_expired_ip_hashes`, `reset_voting_session`), Row Level Security policies, Supabase Realtime publication entries, and both public Storage buckets (`contestant-photos` and `brand-assets`).
3. Verify under **Storage** that `contestant-photos` and `brand-assets` buckets exist and are marked **Public**.
   - All writes/uploads happen exclusively through the authenticated Next.js `/api/admin/upload` route with magic-byte validation and `sharp` re-encoding.

---

## 3. Create Your Administrator Account

1. Open **Supabase Dashboard → Authentication → Users → Add User → Create new user**.
2. Enter your real admin email and a strong password. Check **Auto Confirm User**.
3. Open **SQL Editor**, paste [`supabase/admin-bootstrap.sql`](./supabase/admin-bootstrap.sql), replace `REPLACE_WITH_YOUR_ADMIN_EMAIL@example.com` with your email, and click **Run**.
4. Only users listed in `admin_users` with `is_active = true` can sign in to `/admin`.

---

## 4. Deploy to Vercel

1. Push this repository to GitHub (confirm `.env.local` and `.local-data/` are ignored by `.gitignore`).
2. Import the repository at [vercel.com](https://vercel.com).
3. Add all environment variables from [`.env.example`](./.env.example) under **Project Settings → Environment Variables**.
   - Do **NOT** set `ENABLE_LOCAL_PG` in Vercel production.
4. Click **Deploy**.
5. Once deployed, copy your production URL (e.g., `https://gfd-farewell-voting.vercel.app`) and set `NEXT_PUBLIC_SITE_URL` (and redeploy once so env vars apply).

---

## 5. Event-Day Pre-Flight Checklist

1. Visit `https://YOUR-DOMAIN/admin/login` and sign in.
2. Open **Brand & QR**:
   - Upload the official **Ghori Fashion Designer** logo asset (PNG/JPEG/WebP/SVG).
   - Confirm **Production Public URL** matches your deployed URL.
   - Click **Download Event Poster (PNG)** or **Raw PNG (2048px)** and print posters for the venue.
   - Scan the printed QR code with a phone to verify it opens `/`.
3. Open **Contestants**:
   - Add each real fashion show contestant, upload their portrait photo, verify order, and confirm they are **Active**.
4. Perform a quick **Rehearsal Test**:
   - Start a 1-minute voting round in **Voting Control**.
   - Submit test votes from 2 phones.
   - Confirm the countdown syncs and closes automatically, keeping results hidden.
   - Test **Approve → Publish** in **Results** (and optionally override preview).
   - Go to **Voting Control → Reset Voting** (type `RESET`) to wipe rehearsal votes cleanly before doors open!
5. Before opening live voting, confirm **Duration = 5 Minutes** and **Anti-Duplicate Mode = Balanced** (safe for guests sharing venue Wi-Fi).

---

## 6. Optional Local Testing Without Supabase Keys

If you want to run the full website locally before creating your Supabase project, set `ENABLE_LOCAL_PG=true` along with `LOCAL_ADMIN_EMAIL` and `LOCAL_ADMIN_PASSWORD` in `.env.local`. This runs the exact same `supabase/migrations/0001_initial_schema.sql` schema using embedded PGlite stored in `.local-data/pglite`. Remember to switch to Supabase credentials for tomorrow's live event.
