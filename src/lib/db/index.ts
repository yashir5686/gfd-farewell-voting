import { getBackendMode } from "@/lib/env";
import { createSupabaseAdapter } from "./supabase-adapter";
import { createPgliteAdapter } from "./pglite-adapter";
import type { DatabaseAdapter } from "./types";

export class BackendNotConfiguredError extends Error {
  constructor() {
    super(
      "Database backend is not configured. Add NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY to your environment."
    );
    this.name = "BackendNotConfiguredError";
  }
}

export async function getDb(): Promise<DatabaseAdapter> {
  const mode = getBackendMode();
  if (mode === "supabase") {
    return createSupabaseAdapter();
  }
  if (mode === "local_pg") {
    return createPgliteAdapter();
  }
  throw new BackendNotConfiguredError();
}

export type { DatabaseAdapter } from "./types";
