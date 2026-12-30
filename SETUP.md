# GFD Farewell Voting — Firebase Production Setup & Deployment Guide

This checklist gets your **Ghori Fashion Designer (GFD)** voting platform live before tomorrow's event using **Firebase + Vercel** (supports hundreds of concurrent mobile QR attendees with real-time `onSnapshot` countdown sync).

---

## 1. Create Your Free Firebase Project (Spark Plan — No Blaze Needed!)

1. Go to [console.firebase.google.com](https://console.firebase.google.com) → **Create a project**.
2. Enable **only 2 free services** (Firebase Storage is **not** required because contestant photos and the GFD logo are stored as web image URLs directly in Cloud Firestore!):
   - **Authentication** → Sign-in method → enable **Email/Password**.
   - **Cloud Firestore** → Create database (choose **Production mode**, nearest region to your venue, e.g., `asia-south1` Mumbai or `eur3`).

---

## 2. Exact Credentials You Need to Provide

### A. Firebase Web SDK (public — safe for browser)
In **Project Settings → General → Your apps → Web (`</>`)**, register a web app and copy:

1. `NEXT_PUBLIC_FIREBASE_API_KEY`
2. `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
3. `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
4. `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
5. `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
6. `NEXT_PUBLIC_FIREBASE_APP_ID`

### B. Firebase Admin Service Account (PRIVATE — server-only!)
In **Project Settings → Service accounts → Generate new private key**, download the JSON file (**never commit it to Git!**) and copy:

1. `FIREBASE_PROJECT_ID` (`project_id`)
2. `FIREBASE_CLIENT_EMAIL` (`client_email`)
3. `FIREBASE_PRIVATE_KEY` (`private_key` — wrap in double quotes and keep literal `\n` escapes)
4. `FIREBASE_STORAGE_BUCKET` (same bucket string as above, e.g., `your-project.firebasestorage.app`)

*(Tip: Alternatively, you can base64-encode the entire service account JSON and set `FIREBASE_SERVICE_ACCOUNT_KEY_BASE64`.)*

### C. Server Security Secrets
Run this command **3 times** to generate random 64-character hex secrets:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Set:
- `VOTER_COOKIE_SECRET`
- `IP_HASH_SECRET`
- `DEVICE_TOKEN_SECRET`

And set your deployed domain:
- `NEXT_PUBLIC_SITE_URL` (e.g., `https://gfd-farewell-voting.vercel.app`)

Copy [`.env.example`](./.env.example) to `.env.local` for local use, and add the same variables in Vercel.

---

## 3. Deploy Firestore Security Rules

These rules lock down all private ballots, votes, voter IDs, admin records, and audit logs so clients can **only** read public status/timer and active contestants while all writes go through authenticated Next.js API routes:

```bash
firebase login
firebase use YOUR_PROJECT_ID
firebase deploy --only firestore:rules,firestore:indexes
```

---

## 4. Create Your First Administrator Account

With `.env.local` populated, run the included bootstrap script (it creates the Firebase Auth user AND adds them to Firestore `admin_users/{uid}` as `super_admin` — **no mock contestants or fake votes**):

```bash
npx tsx --env-file=.env.local scripts/bootstrap-admin.ts admin@yourdomain.com "YourStrongPassword!" "GFD Event Admin"
```

---

## 5. Deploy to Vercel

1. Push this repo to GitHub (confirm `.env.local` and any `*-firebase-adminsdk-*.json` are ignored by `.gitignore`).
2. Import the repository at [vercel.com](https://vercel.com).
3. Add all environment variables from [`.env.example`](./.env.example) under **Project Settings → Environment Variables**.
4. Click **Deploy**.
5. Set `NEXT_PUBLIC_SITE_URL` to your deployed URL and redeploy once.

---

## 6. Event-Day Pre-Flight Checklist

1. Open `https://YOUR-DOMAIN/admin/login` and sign in.
2. Go to **Brand & QR**:
   - Paste your **Ghori Fashion Designer** direct logo image web URL (or place `public/logo.png` in the repo and enter `/logo.png`).
   - Confirm **Production Public URL** matches your live domain.
   - Click **Download Event Poster (PNG)** or **Raw PNG (2048px)** and print posters.
   - Scan the QR code with a phone to verify it loads `/`.
3. Go to **Contestants** and add your real runway contestants with their direct public image web URLs (e.g., Imgur, Postimages, Cloudinary, or website links ending in `.jpg`/`.png`/`.webp`). Verify each preview loads cleanly in the modal!
4. Run a 1-minute **rehearsal test** with 2 phones: verify live countdown sync, min-2/max-3 validation, duplicate blocking, auto-close keeping results hidden, Approve → Publish, then **Reset Voting** (type `RESET`) before doors open.
5. Confirm **Duration = 5 Minutes** and **Anti-Duplicate Mode = Balanced** (safe for shared venue Wi-Fi).
