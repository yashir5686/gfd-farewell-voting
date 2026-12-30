/**
 * One-time administrator bootstrap script for Ghori Fashion Designer (GFD).
 *
 * Usage (with .env.local configured):
 *   npx tsx --env-file=.env.local scripts/bootstrap-admin.ts admin@yourdomain.com "YourStrongPassword!" "GFD Event Admin"
 *
 * Creates (or updates) the user in Firebase Auth AND grants active super_admin
 * access in Firestore collection `admin_users/{uid}`.
 * Does NOT create mock contestants or fake votes.
 */

import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "../src/lib/firebase/admin";

async function main() {
  const [emailArg, passwordArg, fullNameArg] = process.argv.slice(2);
  if (!emailArg || !passwordArg) {
    console.error(
      'Usage: npx tsx --env-file=.env.local scripts/bootstrap-admin.ts <email> <password> ["Full Name"]'
    );
    process.exit(1);
  }

  const email = emailArg.trim().toLowerCase();
  const fullName = (fullNameArg || "GFD Event Administrator").trim();

  const auth = getFirebaseAdminAuth();
  const db = getFirebaseAdminFirestore();

  let uid: string;
  try {
    const existing = await auth.getUserByEmail(email);
    uid = existing.uid;
    await auth.updateUser(uid, {
      password: passwordArg,
      displayName: fullName,
      emailVerified: true,
    });
    console.log(`Updated existing Firebase Auth user: ${email} (${uid})`);
  } catch {
    const created = await auth.createUser({
      email,
      password: passwordArg,
      displayName: fullName,
      emailVerified: true,
    });
    uid = created.uid;
    console.log(`Created Firebase Auth user: ${email} (${uid})`);
  }

  const now = new Date().toISOString();
  await db.collection("admin_users").doc(uid).set(
    {
      id: uid,
      email,
      full_name: fullName,
      role: "super_admin",
      is_active: true,
      created_at: now,
      updated_at: now,
    },
    { merge: true }
  );

  console.log(`Granted active super_admin access in Firestore admin_users/${uid}.`);
}

main().catch((err) => {
  console.error("Bootstrap failed:", err);
  process.exit(1);
});
