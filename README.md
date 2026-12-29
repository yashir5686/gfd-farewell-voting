# Ghori Fashion Designer (GFD) — Farewell Event & Fashion Show Voting Website

A production-ready, mobile-first, QR-based live voting platform built for **Ghori Fashion Designer** using Next.js (App Router, TypeScript), Tailwind CSS v4, Supabase PostgreSQL, Supabase Auth, Supabase Storage, and Supabase Realtime.

## Key Capabilities

- **Luxury Runway Public UI (`/`, `/vote`, `/results`)**: Obsidian black, ivory white, and champagne gold editorial aesthetic with fluid animations, responsive mobile-first layouts, and uploadable GFD logo support.
- **Strict Ballot Integrity**: Every attendee gets 3 votes, must select at least 2 (maximum 3) **different** contestants, cannot duplicate a contestant, and submits one final locked ballot with a unique receipt code (`GFD-XXXX-XXXX`). Unused votes are forfeited.
- **Layered Anti-Duplicate Protection (Venue Wi-Fi Safe)**:
  - HMAC-SHA-256 signed HTTP-only persistent voter cookie (`gfd_vid`).
  - Server-signed persistent device token mirrored in `localStorage` and `IndexedDB`.
  - Browser fingerprint signal re-hashed server-side.
  - HMAC-hashed IP tracking with configurable retention expiry (`IP_RETENTION_HOURS`, default 48h) and one-click purge — raw IPs are never stored.
  - Atomic PostgreSQL RPC (`cast_ballot_atomic`) with row-level `FOR UPDATE` locking and composite `UNIQUE` constraints to eliminate race-condition duplicates.
  - Configurable **Balanced** (recommended for shared venue Wi-Fi) vs **Strict** mode, DB-backed rate limiting, and an honest limitations panel in the admin dashboard.
- **Server-Synchronized 5-Minute Timer**: Driven strictly by PostgreSQL server time (`NOW()`). Syncs across all devices via Supabase Realtime + resilient polling fallback + wake refetch on mobile unlock. Automatically closes voting when the clock hits zero and rejects late submissions server-side.
- **Hidden-Until-Approved Results & Winner Controls (`/admin`)**:
  - Results **never** auto-publish when voting ends. Public shows *"Voting has ended. Results will be announced shortly."*
  - Strictly separated **Actual Voting Results** (read-only immutable DB totals) and **Official Published Results** (override ranks, custom award titles, exclude contestants, toggle public visibility, toggle public vote counts).
  - Full **Preview → Approve → Publish → Unpublish → Keep Hidden** workflow with an append-only immutable PostgreSQL `audit_logs` table.
- **Complete Admin Control Room (`/admin`)**: Overview KPIs, contestant CRUD/upload/reorder/deactivation (deletion locked after voting starts), live voting controls, restart/confirmed `RESET`, suspicious attempts viewer, formula-safe CSV exports, GFD branding & logo uploader, and high-resolution print-ready **QR Code & Event Poster generator**.

## Commands

```bash
npm install        # Install dependencies
npm run typecheck  # TypeScript strict check
npm run lint       # ESLint check
npm test           # Run full real-PostgreSQL (PGlite), security & concurrency suite
npm run build      # Production build
npm run dev        # Start development server
```

## Quick Setup

See **[SETUP.md](./SETUP.md)** for the exact Supabase SQL migration, admin account setup, required environment variables, Vercel deployment steps, and event-day checklist.

## Project Structure

```text
supabase/
  migrations/0001_initial_schema.sql  # Complete PostgreSQL schema, triggers, RLS, RPCs, Storage buckets
  admin-bootstrap.sql                 # Links your real Supabase Auth user into admin_users
src/
  app/
    page.tsx                          # Public GFD landing page
    vote/page.tsx                     # Mobile-first voting ballot & confirmation receipt
    results/page.tsx                  # Gated public winner announcement podium
    admin/login/page.tsx              # Protected admin sign-in
    admin/page.tsx                    # Server-protected admin dashboard entry
    api/                              # Public, auth, and protected admin API routes
  components/                         # BrandLogo, CountdownClock, PublicHeader, admin tabs
  hooks/useLiveVotingState.ts         # Server-clock offset + Realtime + polling sync
  lib/                                # Crypto, Zod validation, DB adapters, auth, storage
tests/
  run-all.ts                          # Automated PostgreSQL, security & concurrency test suite
```

## Production URL & QR Code

After deploying to Vercel (or your custom domain), set `NEXT_PUBLIC_SITE_URL` or update **Admin → Brand & QR → Production Public URL**. Download the permanent high-resolution QR poster PNG or SVG directly from the admin panel.
