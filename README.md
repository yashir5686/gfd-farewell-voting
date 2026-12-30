# Ghori Fashion Designer (GFD) — Farewell Event & Fashion Show Voting Website

A production-ready, mobile-first, QR-based live voting platform built for **Ghori Fashion Designer** using Next.js 16 (App Router, TypeScript), Tailwind CSS v4, **Firebase Cloud Firestore**, **Firebase Authentication**, and **Firestore Realtime (`onSnapshot`)**. Runs completely on the **free Firebase Spark plan** (no Blaze upgrade required — contestant portraits and the GFD logo are saved as validated web image URLs directly in Firestore).

## Key Capabilities

- **Luxury Runway Public UI (`/`, `/vote`, `/results`)**: Obsidian black, ivory white, and champagne gold editorial aesthetic with fluid animations, responsive mobile-first layout, and uploadable GFD logo support.
- **Strict Ballot Integrity**: Every attendee receives 3 votes, must select 2–3 **different** contestants, cannot duplicate a contestant, and submits one final locked ballot with a unique receipt code (`GFD-XXXX-XXXX`). Unused votes are forfeited.
- **Layered Anti-Duplicate Protection (Venue Wi-Fi Safe)**:
  - HMAC-SHA-256 signed HTTP-only persistent voter cookie (`gfd_vid`).
  - Server-signed persistent device token mirrored in `localStorage` and `IndexedDB`.
  - Browser fingerprint signal re-hashed server-side.
  - HMAC-hashed IP tracking with configurable retention expiry (`IP_RETENTION_HOURS`, default 48h) and one-click purge — raw IPs are never stored.
  - Atomic **Firestore `runTransaction()`** with deterministic document-ID locks (`ballots/{cookieTokenHash}` and `device_locks/{deviceTokenHash}`) eliminating race-condition duplicates.
  - Configurable **Balanced** (recommended for shared venue Wi-Fi) vs **Strict** mode, atomic Firestore rate limits, and an honest limitations panel in the admin dashboard.
- **Server-Synchronized 5-Minute Timer**: Driven strictly by backend server clock timestamps in Firestore `voting_sessions/current`. Syncs across all devices via Firestore Realtime (`onSnapshot`) + polling fallback + `visibilitychange` refresh on mobile wake. Automatically closes voting when time expires and rejects late submissions server-side.
- **Hidden-Until-Approved Results & Winner Controls (`/admin`)**:
  - Results **never** auto-publish when voting ends. Public shows *"Voting has ended. Results will be announced shortly."*
  - Strictly separated **Actual Voting Results** (read-only immutable vote aggregation) and **Official Published Results** (override ranks, custom award titles, exclusions, public visibility, toggle public vote counts).
  - Full **Preview → Approve → Publish → Unpublish → Keep Hidden** workflow with an append-only `audit_logs` collection protected by locked Firestore Security Rules.
- **Complete Admin Control Room (`/admin`)**: Overview KPIs, contestant CRUD/image URL preview/reorder/deactivation (deletion locked after voting starts), live voting controls, restart/confirmed `RESET`, suspicious attempts viewer, formula-safe CSV exports, GFD branding & logo URL config, and print-ready **QR Code & Event Poster generator**.

## Commands

```bash
npm install        # Install dependencies
npm run typecheck  # TypeScript strict check
npm run lint       # ESLint check
npm test           # Run Firestore transaction, security & concurrency suite
npm run build      # Production build
npm run dev        # Start development server
```

## Quick Setup

See **[SETUP.md](./SETUP.md)** for Firebase project setup, required credentials, security rules deployment, admin bootstrap command, Vercel deployment, and the event-day checklist.

## Project Structure

```text
firebase.json                         # Firebase Rules, Indexes & Emulator config
firestore.rules                       # Cloud Firestore Security Rules (default-deny)
firestore.indexes.json                # Firestore indexes manifest
scripts/
  bootstrap-admin.ts                  # Creates Firebase Auth admin + Firestore admin_users/{uid}
src/
  app/
    page.tsx                          # Public GFD landing page
    vote/page.tsx                     # Mobile-first voting ballot & confirmation receipt
    results/page.tsx                  # Gated public winner announcement podium
    admin/login/page.tsx              # Firebase Auth -> HttpOnly session cookie login
    admin/page.tsx                    # Server-protected admin dashboard entry
    api/                              # Public, auth, and protected admin API routes
  components/                         # BrandLogo, CountdownClock, PublicHeader, admin tabs
  hooks/useLiveVotingState.ts         # Server-clock offset + Firestore onSnapshot + polling
  lib/
    firebase/admin.ts                 # Server-only Firebase Admin SDK singleton
    firebase/client.ts                # Public Firebase Client SDK (Auth + Realtime)
    db/firestore-adapter.ts           # Complete transactional Cloud Firestore adapter
tests/
  mock-firestore.ts                   # Optimistic-locking Firestore test double (test-only)
  run-all.ts                          # Automated security, rules & concurrency test suite
```
