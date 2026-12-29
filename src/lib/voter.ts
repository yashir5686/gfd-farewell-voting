import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  createSignedToken,
  extractClientIp,
  hashFingerprint,
  hashIpAddress,
  hashUserAgent,
  sha256Hex,
  verifySignedToken,
} from "@/lib/crypto";
import { getSecuritySecrets } from "@/lib/env";

export const VOTER_COOKIE_NAME = "gfd_vid";
export const VOTER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

export interface VoterSignals {
  cookieToken: string;
  cookieTokenHash: string;
  isNewCookie: boolean;
  deviceToken: string;
  deviceTokenHash: string | null;
  isNewDeviceToken: boolean;
  fingerprintHash: string | null;
  ipHash: string | null;
  userAgentHash: string | null;
}

export function resolveVoterSignals(
  request: NextRequest,
  body?: { deviceToken?: string | null; fingerprint?: string | null }
): VoterSignals {
  const secrets = getSecuritySecrets();

  // 1. HTTP-only signed cookie
  const rawCookie = request.cookies.get(VOTER_COOKIE_NAME)?.value;
  const verifiedCookiePayload = verifySignedToken(secrets.voterCookie, rawCookie);
  let cookieToken: string;
  let isNewCookie = false;

  if (verifiedCookiePayload && rawCookie) {
    cookieToken = rawCookie;
  } else {
    cookieToken = createSignedToken(secrets.voterCookie, 24);
    isNewCookie = true;
  }

  // 2. Persistent client device token (backed up in localStorage + IndexedDB on client)
  const rawDevice = body?.deviceToken || request.headers.get("x-gfd-device-token");
  const verifiedDevicePayload = verifySignedToken(secrets.deviceToken, rawDevice);
  let deviceToken: string;
  let deviceTokenHash: string | null;
  let isNewDeviceToken = false;

  if (verifiedDevicePayload && rawDevice) {
    deviceToken = rawDevice;
    deviceTokenHash = sha256Hex(rawDevice);
  } else {
    deviceToken = createSignedToken(secrets.deviceToken, 24);
    deviceTokenHash = sha256Hex(deviceToken);
    isNewDeviceToken = true;
  }

  // 3. Browser fingerprint signal (re-hashed with server pepper)
  const rawFp = body?.fingerprint || request.headers.get("x-gfd-fingerprint");
  const fingerprintHash = hashFingerprint(secrets.ipHash, rawFp);

  // 4. Client IP (HMAC-SHA-256 only; raw IP is NEVER stored)
  const clientIp = extractClientIp(request.headers);
  const ipHash = hashIpAddress(secrets.ipHash, clientIp);

  // 5. User-Agent hash
  const ua = request.headers.get("user-agent");
  const userAgentHash = hashUserAgent(secrets.ipHash, ua);

  return {
    cookieToken,
    cookieTokenHash: sha256Hex(cookieToken),
    isNewCookie,
    deviceToken,
    deviceTokenHash,
    isNewDeviceToken,
    fingerprintHash,
    ipHash,
    userAgentHash,
  };
}

export function isHttpsRequest(request?: NextRequest): boolean {
  if (!request) return process.env.NODE_ENV === "production";
  const forwarded = request.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0].trim().toLowerCase() === "https";
  return request.nextUrl.protocol === "https:";
}

export function attachVoterCookie(
  response: NextResponse,
  cookieToken: string,
  request?: NextRequest
): void {
  response.cookies.set(VOTER_COOKIE_NAME, cookieToken, {
    httpOnly: true,
    secure: isHttpsRequest(request),
    sameSite: "lax",
    path: "/",
    maxAge: VOTER_COOKIE_MAX_AGE,
  });
}

export function getPublicCookieHashFromRequest(request: NextRequest): string | null {
  const secrets = getSecuritySecrets();
  const rawCookie = request.cookies.get(VOTER_COOKIE_NAME)?.value;
  if (!verifySignedToken(secrets.voterCookie, rawCookie) || !rawCookie) return null;
  return sha256Hex(rawCookie);
}
