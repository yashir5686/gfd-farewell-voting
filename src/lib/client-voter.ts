"use client";

const STORAGE_KEY = "gfd_device_token_v1";
const RECEIPT_KEY = "gfd_ballot_receipt_v1";
const IDB_NAME = "gfd_voting_store";
const IDB_STORE = "kv";

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, value: string): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getStoredDeviceToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  let token: string | null = null;
  try {
    token = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    token = null;
  }
  if (!token) {
    token = await idbGet(STORAGE_KEY);
    if (token) {
      try {
        window.localStorage.setItem(STORAGE_KEY, token);
      } catch {
        // ignore storage quota errors
      }
    }
  }
  return token;
}

export async function persistDeviceToken(token: string): Promise<void> {
  if (typeof window === "undefined" || !token) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, token);
  } catch {
    // ignore
  }
  await idbSet(STORAGE_KEY, token);
}

export async function persistReceiptLocally(sessionId: string, receiptCode: string, submittedAt: string): Promise<void> {
  if (typeof window === "undefined") return;
  const payload = JSON.stringify({ sessionId, receiptCode, submittedAt });
  try {
    window.localStorage.setItem(RECEIPT_KEY, payload);
  } catch {
    // ignore
  }
  await idbSet(RECEIPT_KEY, payload);
}

export async function getStoredReceipt(sessionId: string): Promise<{ receiptCode: string; submittedAt: string } | null> {
  if (typeof window === "undefined") return null;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(RECEIPT_KEY);
  } catch {
    raw = null;
  }
  if (!raw) raw = await idbGet(RECEIPT_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { sessionId?: string; receiptCode?: string; submittedAt?: string };
    if (parsed.sessionId === sessionId && parsed.receiptCode) {
      return {
        receiptCode: parsed.receiptCode,
        submittedAt: parsed.submittedAt || "",
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearStoredReceipt(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(RECEIPT_KEY);
  } catch {
    // ignore
  }
  await idbSet(RECEIPT_KEY, "");
}

/**
 * Generates a lightweight, non-invasive SHA-256 browser environment signal.
 * Never treated as sole proof of identity (honors shared venue Wi-Fi & identical phones).
 */
export async function computeBrowserFingerprint(): Promise<string> {
  if (typeof window === "undefined") return "";
  const nav = window.navigator;
  const screenObj = window.screen;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const parts = [
    screenObj?.width ?? 0,
    screenObj?.height ?? 0,
    screenObj?.colorDepth ?? 0,
    window.devicePixelRatio ?? 1,
    tz,
    nav.language || "",
    (nav.languages || []).join(","),
    nav.platform || "",
    nav.hardwareConcurrency ?? 0,
    nav.maxTouchPoints ?? 0,
  ].join("|");

  try {
    const encoded = new TextEncoder().encode(parts);
    const digest = await window.crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    // Fallback deterministic simple hash if subtle crypto unavailable (e.g. non-HTTPS LAN test)
    let hash = 2166136261;
    for (let i = 0; i < parts.length; i++) {
      hash ^= parts.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return `fnv-${(hash >>> 0).toString(16).padStart(8, "0")}-${parts.length}`;
  }
}
