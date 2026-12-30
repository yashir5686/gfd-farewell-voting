"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";

export interface PublicFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  useEmulator?: boolean;
}

let emulatorConnected = false;

export function getFirebaseClientApp(config: PublicFirebaseConfig): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  return initializeApp({
    apiKey: config.apiKey,
    authDomain: config.authDomain,
    projectId: config.projectId,
    storageBucket: config.storageBucket,
    messagingSenderId: config.messagingSenderId,
    appId: config.appId,
  });
}

export function getFirebaseClientFromEnv(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
} | null {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim();
  if (!apiKey || !projectId || !appId) {
    return null;
  }

  const useEmulator = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true";
  const app = getFirebaseClientApp({
    apiKey,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket:
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || `${projectId}.firebasestorage.app`,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() || "",
    appId,
    useEmulator,
  });

  const auth = getAuth(app);
  const db = getFirestore(app);

  if (useEmulator && !emulatorConnected && typeof window !== "undefined") {
    emulatorConnected = true;
    const host = window.location.hostname || "127.0.0.1";
    try {
      connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
      connectFirestoreEmulator(db, host, 8080);
    } catch {
      // Already connected during HMR
    }
  }

  return { app, auth, db };
}

export function getFirebaseClientRealtime(config: PublicFirebaseConfig): Firestore {
  const app = getFirebaseClientApp(config);
  const db = getFirestore(app);
  if (config.useEmulator && !emulatorConnected && typeof window !== "undefined") {
    emulatorConnected = true;
    const host = window.location.hostname || "127.0.0.1";
    try {
      connectFirestoreEmulator(db, host, 8080);
    } catch {
      // Ignore duplicate connect
    }
  }
  return db;
}
