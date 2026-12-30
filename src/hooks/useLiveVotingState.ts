"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { getFirebaseClientRealtime } from "@/lib/firebase/client";
import type { PublicStateResponse } from "@/lib/types";
import {
  clearStoredReceipt,
  computeBrowserFingerprint,
  getStoredDeviceToken,
  getStoredReceipt,
  persistDeviceToken,
} from "@/lib/client-voter";

export function useLiveVotingState() {
  const [state, setState] = useState<PublicStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [deviceToken, setDeviceToken] = useState<string>("");
  const [fingerprint, setFingerprint] = useState<string>("");
  const [localReceipt, setLocalReceipt] = useState<{
    receiptCode: string;
    submittedAt: string;
  } | null>(null);

  const clockOffsetRef = useRef<number>(0);
  const endsAtMsRef = useRef<number | null>(null);
  const statusRef = useRef<string>("draft");
  const expiredRefetchSentRef = useRef<boolean>(false);
  const identifiedRef = useRef<boolean>(false);

  const fetchState = useCallback(async () => {
    try {
      const storedToken = await getStoredDeviceToken();
      const headers: Record<string, string> = {};
      if (storedToken) headers["x-gfd-device-token"] = storedToken;

      const res = await fetch("/api/state", {
        cache: "no-store",
        headers,
      });

      if (!res.ok) {
        throw new Error("Could not load event status.");
      }

      const data = (await res.json()) as PublicStateResponse;
      clockOffsetRef.current = data.serverNowMs - Date.now();
      endsAtMsRef.current = data.session.endsAt ? new Date(data.session.endsAt).getTime() : null;
      statusRef.current = data.session.status;
      if (data.session.status === "active") {
        expiredRefetchSentRef.current = false;
      }

      if (data.voter.deviceToken) {
        const tokenToKeep = storedToken || data.voter.deviceToken;
        setDeviceToken(tokenToKeep);
        if (!storedToken) {
          await persistDeviceToken(tokenToKeep);
        }
      }

      if (data.configured && data.session.id !== "unconfigured") {
        if (data.voter.hasVoted && data.voter.receiptCode) {
          setLocalReceipt({
            receiptCode: data.voter.receiptCode,
            submittedAt: data.voter.submittedAt || "",
          });
        } else {
          const storedRec = await getStoredReceipt(data.session.id);
          if (storedRec && data.session.status === "draft") {
            await clearStoredReceipt();
            setLocalReceipt(null);
          } else {
            setLocalReceipt(storedRec);
          }
        }
      }

      const serverAlignedNow = Date.now() + clockOffsetRef.current;
      if (data.session.status === "active" && endsAtMsRef.current !== null) {
        setRemainingMs(Math.max(0, endsAtMsRef.current - serverAlignedNow));
      } else {
        setRemainingMs(0);
      }

      setState(data);
      setError(null);

      if (data.configured && !identifiedRef.current) {
        identifiedRef.current = true;
        const fp = await computeBrowserFingerprint();
        setFingerprint(fp);
        const tokenNow = storedToken || data.voter.deviceToken;
        fetch("/api/voter/identify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceToken: tokenNow, fingerprint: fp }),
        })
          .then(async (r) => {
            if (!r.ok) return;
            const idRes = (await r.json()) as {
              deviceToken?: string;
              hasVoted?: boolean;
              receiptCode?: string | null;
              submittedAt?: string | null;
            };
            if (idRes.deviceToken && !storedToken) {
              setDeviceToken(idRes.deviceToken);
              await persistDeviceToken(idRes.deviceToken);
            }
            if (idRes.hasVoted && idRes.receiptCode) {
              setLocalReceipt({
                receiptCode: idRes.receiptCode,
                submittedAt: idRes.submittedAt || "",
              });
              setState((prev) =>
                prev
                  ? {
                      ...prev,
                      voter: {
                        ...prev.voter,
                        hasVoted: true,
                        receiptCode: idRes.receiptCode || prev.voter.receiptCode,
                        submittedAt: idRes.submittedAt || prev.voter.submittedAt,
                      },
                    }
                  : prev
              );
            }
          })
          .catch(() => {
            // Non-fatal
          });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network connection error.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial fetch + polling fallback + mobile wake refetch
  useEffect(() => {
    const initial = window.setTimeout(() => {
      void fetchState();
    }, 0);
    const interval = window.setInterval(() => {
      void fetchState();
    }, 3500);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchState();
      }
    };
    const onOnline = () => void fetchState();

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);

    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [fetchState]);

  // High-frequency server-offset countdown tick (every 250ms)
  useEffect(() => {
    const tick = window.setInterval(() => {
      if (statusRef.current !== "active" || endsAtMsRef.current === null) {
        setRemainingMs(0);
        return;
      }
      const next = Math.max(0, endsAtMsRef.current - (Date.now() + clockOffsetRef.current));
      setRemainingMs(next);
      if (next <= 0 && !expiredRefetchSentRef.current) {
        expiredRefetchSentRef.current = true;
        void fetchState();
      }
    }, 250);
    return () => window.clearInterval(tick);
  }, [fetchState]);

  // Firestore Realtime onSnapshot subscription for instant push across all devices
  const rtEnabled = state?.realtime?.enabled;
  const rtFirebase = state?.realtime?.firebase;
  const rtProjectId = rtFirebase?.projectId;

  useEffect(() => {
    if (!rtEnabled || !rtFirebase || !rtProjectId) return;
    try {
      const db = getFirebaseClientRealtime(rtFirebase);
      const unsubSession = onSnapshot(
        doc(db, "voting_sessions", "current"),
        () => void fetchState(),
        () => undefined
      );
      const unsubSettings = onSnapshot(
        doc(db, "event_settings", "default"),
        () => void fetchState(),
        () => undefined
      );
      const unsubContestants = onSnapshot(
        query(collection(db, "contestants"), where("is_active", "==", true)),
        () => void fetchState(),
        () => undefined
      );

      return () => {
        unsubSession();
        unsubSettings();
        unsubContestants();
      };
    } catch {
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rtEnabled, rtProjectId, fetchState]);

  const markVotedLocally = useCallback((receiptCode: string, submittedAt: string) => {
    setLocalReceipt({ receiptCode, submittedAt });
    setState((prev) =>
      prev
        ? {
            ...prev,
            voter: {
              ...prev.voter,
              hasVoted: true,
              receiptCode,
              submittedAt,
            },
          }
        : prev
    );
  }, []);

  return {
    state,
    loading,
    error,
    remainingMs,
    deviceToken,
    fingerprint,
    localReceipt,
    refetch: fetchState,
    markVotedLocally,
  };
}
