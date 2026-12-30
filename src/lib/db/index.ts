import { getBackendMode } from "@/lib/env";
import { createFirestoreAdapter } from "./firestore-adapter";
import type { DatabaseAdapter } from "./types";

export class BackendNotConfiguredError extends Error {
  constructor() {
    super(
      "Firebase backend is not configured. Add FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY, and NEXT_PUBLIC_FIREBASE_* values to your environment."
    );
    this.name = "BackendNotConfiguredError";
  }
}

export async function getDb(): Promise<DatabaseAdapter> {
  if (getBackendMode() !== "firebase") {
    throw new BackendNotConfiguredError();
  }
  return createFirestoreAdapter();
}

export type { DatabaseAdapter } from "./types";
