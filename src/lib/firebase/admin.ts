import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getFirebaseAdminConfig } from "@/lib/env";

declare global {
  var __gfdFirebaseAdminApp: App | undefined;
}

export function getFirebaseAdminApp(): App {
  if (globalThis.__gfdFirebaseAdminApp) {
    return globalThis.__gfdFirebaseAdminApp;
  }

  const existing = getApps();
  if (existing.length > 0) {
    globalThis.__gfdFirebaseAdminApp = existing[0];
    return existing[0];
  }

  const cfg = getFirebaseAdminConfig();
  if (!cfg) {
    throw new Error(
      "Firebase Admin credentials are not configured. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY (or FIREBASE_SERVICE_ACCOUNT_KEY_BASE64)."
    );
  }

  const app = cfg.usingServiceAccount
    ? initializeApp({
        credential: cert({
          projectId: cfg.projectId,
          clientEmail: cfg.clientEmail,
          privateKey: cfg.privateKey,
        }),
        projectId: cfg.projectId,
      })
    : initializeApp({
        projectId: cfg.projectId,
      });

  globalThis.__gfdFirebaseAdminApp = app;
  return app;
}

export function getFirebaseAdminFirestore(): Firestore {
  return getFirestore(getFirebaseAdminApp());
}

export function getFirebaseAdminAuth(): Auth {
  return getAuth(getFirebaseAdminApp());
}
