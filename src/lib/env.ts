import crypto from "crypto";

export type BackendMode = "firebase" | "unconfigured";

let cachedDevSecrets: {
  voterCookie: string;
  ipHash: string;
  deviceToken: string;
} | null = null;

function getProcessLocalDevSecrets() {
  if (!cachedDevSecrets) {
    const seed = process.cwd() + "|gfd-local-dev-only";
    const derive = (label: string) =>
      crypto.createHash("sha256").update(`${seed}|${label}`).digest("hex");
    cachedDevSecrets = {
      voterCookie: derive("voter-cookie"),
      ipHash: derive("ip-hash"),
      deviceToken: derive("device-token"),
    };
  }
  return cachedDevSecrets;
}

export function isFirebaseEmulatorMode(): boolean {
  return Boolean(
    process.env.FIRESTORE_EMULATOR_HOST?.trim() ||
      process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true"
  );
}

export function getFirebaseClientConfig() {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() || "";
  const authDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() || "";
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || "";
  const storageBucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() || "";
  const messagingSenderId = process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() || "";
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() || "";

  if (!apiKey || !projectId || !appId) {
    return null;
  }

  return {
    apiKey,
    authDomain: authDomain || `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: storageBucket || `${projectId}.firebasestorage.app`,
    messagingSenderId,
    appId,
    useEmulator: isFirebaseEmulatorMode(),
  };
}

export function getFirebaseAdminConfig() {
  const base64Json = process.env.FIREBASE_SERVICE_ACCOUNT_KEY_BASE64?.trim();
  if (base64Json) {
    try {
      const parsed = JSON.parse(Buffer.from(base64Json, "base64").toString("utf8")) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          privateKey: parsed.private_key.replace(/\\n/g, "\n"),
          storageBucket:
            process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
            process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ||
            `${parsed.project_id}.firebasestorage.app`,
          usingServiceAccount: true,
        };
      }
    } catch {
      // Fall through to individual vars
    }
  }

  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    "";
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim() || "";
  const privateKeyRaw = process.env.FIREBASE_PRIVATE_KEY?.trim() || "";
  const storageBucket =
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ||
    (projectId ? `${projectId}.firebasestorage.app` : "");

  if (projectId && isFirebaseEmulatorMode()) {
    return {
      projectId,
      clientEmail: clientEmail || "",
      privateKey: "",
      storageBucket,
      usingServiceAccount: false,
    };
  }

  if (!projectId || !clientEmail || !privateKeyRaw) {
    return null;
  }

  return {
    projectId,
    clientEmail,
    privateKey: privateKeyRaw.replace(/\\n/g, "\n"),
    storageBucket,
    usingServiceAccount: true,
  };
}

export function getBackendMode(): BackendMode {
  return getFirebaseAdminConfig() ? "firebase" : "unconfigured";
}

export function getSecuritySecrets() {
  const isStrictProd =
    getBackendMode() === "firebase" &&
    process.env.NODE_ENV === "production" &&
    !isFirebaseEmulatorMode();

  const voterCookie = process.env.VOTER_COOKIE_SECRET?.trim();
  const ipHash = process.env.IP_HASH_SECRET?.trim();
  const deviceToken = process.env.DEVICE_TOKEN_SECRET?.trim();

  if (isStrictProd && (!voterCookie || !ipHash || !deviceToken)) {
    throw new Error(
      "Missing required production security secrets: VOTER_COOKIE_SECRET, IP_HASH_SECRET, and DEVICE_TOKEN_SECRET."
    );
  }

  const fallback = getProcessLocalDevSecrets();
  return {
    voterCookie: voterCookie || fallback.voterCookie,
    ipHash: ipHash || fallback.ipHash,
    deviceToken: deviceToken || fallback.deviceToken,
  };
}

export function getIpRetentionHours(): number {
  const parsed = Number.parseInt(process.env.IP_RETENTION_HOURS || "48", 10);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > 720) return 48;
  return parsed;
}

export function getPublicSiteUrl(fallbackOrigin?: string, dbOverride?: string | null): string {
  const candidate =
    dbOverride?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    fallbackOrigin?.trim() ||
    "http://localhost:3000";

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "http://localhost:3000";
    }
    return parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, ""));
  } catch {
    return "http://localhost:3000";
  }
}
