import crypto from "crypto";
import type {
  CollectionReference,
  DocumentData,
  DocumentReference,
  Firestore,
  QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { sha256Hex } from "@/lib/crypto";
import type {
  ActualVoteTotal,
  AdminUser,
  AuditLogRow,
  BallotActivityRow,
  Contestant,
  EventSettings,
  PublishedResultRow,
  VoteAttemptRow,
  VotingSession,
} from "@/lib/types";
import type {
  AuditLogInput,
  CastBallotInput,
  CastBallotResult,
  DatabaseAdapter,
  ExistingVoterBallot,
  OfficialResultUpdateItem,
  RateLimitResult,
} from "./types";

const DEFAULT_WELCOME =
  "Welcome to an evening of couture, craft, and celebration. Scan, admire the runway, and cast your official audience vote for the standout designs of our Farewell Showcase.";

const BATCH_LIMIT = 400;

function nowIso(): string {
  return new Date().toISOString();
}

function sessionSubcollection(db: Firestore, sessionId: string, name: string): CollectionReference {
  return db.collection("voting_sessions").doc(sessionId).collection(name);
}

async function deleteAllInCollection(db: Firestore, col: CollectionReference): Promise<number> {
  let deleted = 0;
  while (true) {
    const snap = await col.limit(BATCH_LIMIT).get();
    if (snap.empty) break;
    const batch = db.batch();
    for (const doc of snap.docs) {
      batch.delete(doc.ref);
    }
    await batch.commit();
    deleted += snap.size;
    if (snap.size < BATCH_LIMIT) break;
  }
  return deleted;
}

function rankActualTotals(
  sessionId: string,
  contestants: Contestant[],
  voteDocs: Array<{ contestant_id: string }>
): ActualVoteTotal[] {
  const counts = new Map<string, number>();
  for (const c of contestants) counts.set(c.id, 0);
  for (const v of voteDocs) {
    counts.set(v.contestant_id, (counts.get(v.contestant_id) ?? 0) + 1);
  }

  const totalVotes = Array.from(counts.values()).reduce((sum, n) => sum + n, 0);

  const sorted = [...contestants].sort((a, b) => {
    const diff = (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0);
    if (diff !== 0) return diff;
    if (a.display_order !== b.display_order) return a.display_order - b.display_order;
    return a.created_at.localeCompare(b.created_at);
  });

  let currentRank = 1;
  return sorted.map((c, idx) => {
    const voteCount = counts.get(c.id) ?? 0;
    if (idx > 0) {
      const prevVotes = counts.get(sorted[idx - 1].id) ?? 0;
      if (voteCount < prevVotes) {
        currentRank = idx + 1;
      }
    }
    const pct = totalVotes > 0 ? Math.round((voteCount * 10000) / totalVotes) / 100 : 0;
    return {
      session_id: sessionId,
      contestant_id: c.id,
      contestant_name: c.name,
      contestant_subtitle: c.subtitle,
      photo_url: c.photo_url,
      display_order: c.display_order,
      is_active: c.is_active,
      actual_votes: voteCount,
      natural_rank: currentRank,
      vote_percentage: pct,
    };
  });
}

function defaultSettings(ts: string): EventSettings {
  return {
    id: 1,
    brand_name: "Ghori Fashion Designer",
    event_title: "Farewell Event & Fashion Show",
    welcome_message: DEFAULT_WELCOME,
    logo_url: null,
    logo_storage_path: null,
    public_base_url: null,
    updated_by: null,
    updated_at: ts,
  };
}

function defaultSession(ts: string): VotingSession {
  return {
    id: crypto.randomUUID(),
    session_number: 1,
    title: "Farewell Event & Fashion Show",
    status: "draft",
    duration_seconds: 300,
    started_at: null,
    ends_at: null,
    stopped_at: null,
    closed_at: null,
    results_status: "hidden",
    approved_at: null,
    approved_by: null,
    published_at: null,
    published_by: null,
    show_vote_counts_public: false,
    min_votes: 2,
    max_votes: 3,
    strict_fingerprint_mode: false,
    has_ever_started: false,
    is_current: true,
    created_by: null,
    created_at: ts,
    updated_at: ts,
  };
}

/**
 * Strips `undefined` keys so Firestore doesn't reject writes.
 */
function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as Partial<T>;
}

/**
 * Creates a production Cloud Firestore adapter.
 * Accepts an optional injected Firestore instance for isolated automated testing.
 */
export function createFirestoreAdapter(injectedDb?: Firestore): DatabaseAdapter {
  const db = injectedDb ?? getFirebaseAdminFirestore();

  const settingsRef = (): DocumentReference => db.collection("event_settings").doc("default");
  const currentSessionRef = (): DocumentReference =>
    db.collection("voting_sessions").doc("current");

  const ensureCurrentSession = async (): Promise<VotingSession> => {
    const ref = currentSessionRef();
    const snap = await ref.get();
    if (snap.exists) {
      return snap.data() as VotingSession;
    }
    const created = defaultSession(nowIso());
    await db.runTransaction(async (tx) => {
      const check = await tx.get(ref);
      if (!check.exists) {
        tx.set(ref, created);
      }
    });
    const after = await ref.get();
    return after.data() as VotingSession;
  };

  const computeAndWriteSnapshot = async (sessionId: string): Promise<void> => {
    const [contestantsSnap, votesSnap] = await Promise.all([
      db.collection("contestants").get(),
      sessionSubcollection(db, sessionId, "votes").get(),
    ]);
    const contestants = contestantsSnap.docs.map((d) => d.data() as Contestant);
    const votes = votesSnap.docs.map((d) => d.data() as { contestant_id: string });
    const totals = rankActualTotals(sessionId, contestants, votes);

    const snapCol = sessionSubcollection(db, sessionId, "actual_vote_snapshots");
    await deleteAllInCollection(db, snapCol);
    if (totals.length === 0) return;

    const ts = nowIso();
    for (let i = 0; i < totals.length; i += BATCH_LIMIT) {
      const chunk = totals.slice(i, i + BATCH_LIMIT);
      const batch = db.batch();
      for (const row of chunk) {
        batch.set(snapCol.doc(row.contestant_id), {
          id: row.contestant_id,
          session_id: sessionId,
          contestant_id: row.contestant_id,
          actual_votes: row.actual_votes,
          natural_rank: row.natural_rank,
          snapshot_at: ts,
        });
      }
      await batch.commit();
    }
  };

  return {
    mode: "firebase",

    async getServerNow(): Promise<string> {
      return nowIso();
    },

    async closeExpiredSessions(): Promise<number> {
      const ref = currentSessionRef();
      let closedSessionId: string | null = null;

      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return;
        const session = snap.data() as VotingSession;
        if (session.status !== "active" || !session.ends_at) return;

        const nowMs = Date.now();
        const endsMs = new Date(session.ends_at).getTime();
        if (nowMs >= endsMs) {
          tx.update(ref, {
            status: "closed",
            closed_at: session.closed_at || session.ends_at,
            updated_at: new Date(nowMs).toISOString(),
          });
          closedSessionId = session.id;
        }
      });

      if (closedSessionId) {
        await computeAndWriteSnapshot(closedSessionId);
        return 1;
      }
      return 0;
    },

    async checkRateLimit(
      bucketKey: string,
      maxHits: number,
      windowSeconds: number
    ): Promise<RateLimitResult> {
      const docId = sha256Hex(bucketKey);
      const ref = db.collection("rate_limits").doc(docId);

      return db.runTransaction(async (tx) => {
        const nowMs = Date.now();
        const snap = await tx.get(ref);
        const existing = snap.exists
          ? (snap.data() as {
              window_start: string;
              hit_count: number;
              expires_at: string;
            })
          : null;

        const expired = !existing || new Date(existing.expires_at).getTime() <= nowMs;
        const nextCount = expired ? 1 : Number(existing.hit_count || 0) + 1;
        const windowStart = expired ? new Date(nowMs).toISOString() : existing.window_start;
        const expiresAt = expired
          ? new Date(nowMs + windowSeconds * 1000).toISOString()
          : existing.expires_at;

        tx.set(ref, {
          bucket_key: docId,
          window_start: windowStart,
          hit_count: nextCount,
          expires_at: expiresAt,
        });

        return {
          allowed: nextCount <= maxHits,
          hits: nextCount,
          remaining: Math.max(0, maxHits - nextCount),
          resetAt: expiresAt,
        };
      });
    },

    async purgeExpiredIpHashes(): Promise<Record<string, number>> {
      const session = await ensureCurrentSession();
      const nowMs = Date.now();

      const purgeSubcol = async (name: string): Promise<number> => {
        const col = sessionSubcollection(db, session.id, name);
        const snap = await col.get();
        const expiredDocs: QueryDocumentSnapshot<DocumentData>[] = [];
        for (const doc of snap.docs) {
          const data = doc.data();
          if (data.ip_hash && data.ip_expires_at && new Date(String(data.ip_expires_at)).getTime() <= nowMs) {
            expiredDocs.push(doc);
          }
        }
        for (let i = 0; i < expiredDocs.length; i += BATCH_LIMIT) {
          const batch = db.batch();
          for (const d of expiredDocs.slice(i, i + BATCH_LIMIT)) {
            batch.update(d.ref, { ip_hash: null, ip_expires_at: null });
          }
          await batch.commit();
        }
        return expiredDocs.length;
      };

      const [votersPurged, ballotsPurged, attemptsPurged] = await Promise.all([
        purgeSubcol("voter_identifiers"),
        purgeSubcol("ballots"),
        purgeSubcol("vote_attempts"),
      ]);

      // Clean expired rate limit documents
      const rlSnap = await db.collection("rate_limits").get();
      const expiredRl = rlSnap.docs.filter((d) => {
        const exp = d.data().expires_at;
        return exp && new Date(String(exp)).getTime() <= nowMs;
      });
      for (let i = 0; i < expiredRl.length; i += BATCH_LIMIT) {
        const batch = db.batch();
        for (const d of expiredRl.slice(i, i + BATCH_LIMIT)) batch.delete(d.ref);
        await batch.commit();
      }

      return {
        votersPurged,
        ballotsPurged,
        attemptsPurged,
        rateLimitsDeleted: expiredRl.length,
      };
    },

    async getAdminById(id: string): Promise<AdminUser | null> {
      const snap = await db.collection("admin_users").doc(id).get();
      if (!snap.exists) return null;
      return snap.data() as AdminUser;
    },

    async getAdminByEmail(email: string): Promise<AdminUser | null> {
      const snap = await db
        .collection("admin_users")
        .where("email", "==", email.trim().toLowerCase())
        .limit(1)
        .get();
      if (snap.empty) return null;
      return snap.docs[0].data() as AdminUser;
    },

    async getEventSettings(): Promise<EventSettings> {
      const ref = settingsRef();
      const snap = await ref.get();
      if (snap.exists) {
        return snap.data() as EventSettings;
      }
      const created = defaultSettings(nowIso());
      await db.runTransaction(async (tx) => {
        const check = await tx.get(ref);
        if (!check.exists) tx.set(ref, created);
      });
      const after = await ref.get();
      return after.data() as EventSettings;
    },

    async updateEventSettings(patch, adminId): Promise<EventSettings> {
      const ref = settingsRef();
      await this.getEventSettings();
      const cleanPatch = stripUndefined({
        ...patch,
        updated_by: adminId,
        updated_at: nowIso(),
      });
      await ref.update(cleanPatch);
      return (await ref.get()).data() as EventSettings;
    },

    async getCurrentSession(): Promise<VotingSession> {
      await ensureCurrentSession();
      await this.closeExpiredSessions();
      return (await currentSessionRef().get()).data() as VotingSession;
    },

    async updateSession(sessionId, patch): Promise<VotingSession> {
      const ref = currentSessionRef();
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) throw new Error("Voting session not found.");
        const current = snap.data() as VotingSession;
        if (current.id !== sessionId) {
          throw new Error("Voting session changed concurrently. Please refresh and retry.");
        }
        const updated: VotingSession = {
          ...current,
          ...stripUndefined(patch),
          updated_at: nowIso(),
        };
        tx.set(ref, updated);
        return updated;
      });
    },

    async refreshActualVoteSnapshot(sessionId: string): Promise<void> {
      await computeAndWriteSnapshot(sessionId);
    },

    async resetVotingSession(sessionId, adminId, adminEmail, reason, ipHash) {
      const sessionSnap = await currentSessionRef().get();
      if (!sessionSnap.exists) {
        return { ok: false, message: "Voting session not found." };
      }
      const session = sessionSnap.data() as VotingSession;
      if (session.id !== sessionId) {
        return { ok: false, message: "Session identifier mismatch." };
      }

      const [
        votesDeleted,
        ballotsDeleted,
        votersDeleted,
      ] = await Promise.all([
        deleteAllInCollection(db, sessionSubcollection(db, sessionId, "votes")),
        deleteAllInCollection(db, sessionSubcollection(db, sessionId, "ballots")),
        deleteAllInCollection(db, sessionSubcollection(db, sessionId, "voter_identifiers")),
        deleteAllInCollection(db, sessionSubcollection(db, sessionId, "device_locks")),
        deleteAllInCollection(db, sessionSubcollection(db, sessionId, "actual_vote_snapshots")),
        deleteAllInCollection(db, sessionSubcollection(db, sessionId, "published_results")),
        deleteAllInCollection(db, sessionSubcollection(db, sessionId, "vote_attempts")),
      ]);

      const ts = nowIso();
      await currentSessionRef().update({
        status: "draft",
        started_at: null,
        ends_at: null,
        stopped_at: null,
        closed_at: null,
        results_status: "hidden",
        approved_at: null,
        approved_by: null,
        published_at: null,
        published_by: null,
        has_ever_started: false,
        updated_at: ts,
      });

      await this.appendAuditLog({
        adminId,
        adminEmail,
        action: "session.reset",
        entityType: "voting_session",
        entityId: sessionId,
        previousValue: {
          status: session.status,
          results_status: session.results_status,
          ballots_deleted: ballotsDeleted,
          votes_deleted: votesDeleted,
          voters_deleted: votersDeleted,
        },
        newValue: { status: "draft", results_status: "hidden" },
        reason: reason.trim() || "Admin confirmed full voting session reset.",
        ipHash,
      });

      return { ok: true, ballotsDeleted, votesDeleted, votersDeleted };
    },

    async listContestants(activeOnly = false): Promise<Contestant[]> {
      const snap = await db.collection("contestants").get();
      let list = snap.docs.map((d) => d.data() as Contestant);
      if (activeOnly) {
        list = list.filter((c) => c.is_active);
      }
      return list.sort((a, b) => {
        if (a.display_order !== b.display_order) return a.display_order - b.display_order;
        return a.created_at.localeCompare(b.created_at);
      });
    },

    async getContestantById(id: string): Promise<Contestant | null> {
      const snap = await db.collection("contestants").doc(id).get();
      if (!snap.exists) return null;
      return snap.data() as Contestant;
    },

    async countVotesForContestant(contestantId: string): Promise<number> {
      const session = await ensureCurrentSession();
      const snap = await sessionSubcollection(db, session.id, "votes")
        .where("contestant_id", "==", contestantId)
        .get();
      return snap.size;
    },

    async countResultsRefsForContestant(contestantId: string): Promise<number> {
      const session = await ensureCurrentSession();
      const [s1, s2] = await Promise.all([
        sessionSubcollection(db, session.id, "actual_vote_snapshots").doc(contestantId).get(),
        sessionSubcollection(db, session.id, "published_results").doc(contestantId).get(),
      ]);
      return (s1.exists ? 1 : 0) + (s2.exists ? 1 : 0);
    },

    async createContestant(input): Promise<Contestant> {
      const ref = db.collection("contestants").doc();
      const ts = nowIso();
      const record: Contestant = {
        id: ref.id,
        name: input.name,
        subtitle: input.subtitle,
        bio: input.bio,
        photo_url: input.photo_url,
        photo_storage_path: input.photo_storage_path,
        display_order: input.display_order,
        is_active: input.is_active,
        created_by: input.created_by,
        created_at: ts,
        updated_at: ts,
      };
      await ref.set(record);
      return record;
    },

    async updateContestant(id, patch): Promise<Contestant> {
      const ref = db.collection("contestants").doc(id);
      const cleanPatch = stripUndefined({ ...patch, updated_at: nowIso() });
      await ref.update(cleanPatch);
      return (await ref.get()).data() as Contestant;
    },

    async deleteContestant(id: string): Promise<void> {
      await db.collection("contestants").doc(id).delete();
    },

    async reorderContestants(orderedIds: string[]): Promise<Contestant[]> {
      const ts = nowIso();
      for (let i = 0; i < orderedIds.length; i += BATCH_LIMIT) {
        const batch = db.batch();
        const slice = orderedIds.slice(i, i + BATCH_LIMIT);
        slice.forEach((id, idx) => {
          batch.update(db.collection("contestants").doc(id), {
            display_order: i + idx + 1,
            updated_at: ts,
          });
        });
        await batch.commit();
      }
      return this.listContestants(false);
    },

    async upsertVoterIdentifier(input) {
      const ref = sessionSubcollection(db, input.sessionId, "voter_identifiers").doc(
        input.cookieTokenHash
      );
      const ts = nowIso();
      const ipExpiry = input.ipHash
        ? new Date(Date.now() + Math.max(1, input.ipRetentionHours) * 3600 * 1000).toISOString()
        : null;

      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists) {
          const data = snap.data() as Record<string, unknown>;
          const updatePatch = stripUndefined({
            device_token_hash: input.deviceTokenHash || undefined,
            browser_fingerprint_hash: input.browserFingerprintHash || undefined,
            ip_hash: input.ipHash || undefined,
            ip_expires_at: input.ipHash ? ipExpiry : undefined,
            user_agent_hash: input.userAgentHash || undefined,
            last_seen_at: ts,
          });
          tx.update(ref, updatePatch);
          return { id: ref.id, hasVoted: Boolean(data.has_voted) };
        }

        tx.set(ref, {
          id: ref.id,
          session_id: input.sessionId,
          cookie_token_hash: input.cookieTokenHash,
          device_token_hash: input.deviceTokenHash,
          browser_fingerprint_hash: input.browserFingerprintHash,
          ip_hash: input.ipHash,
          ip_expires_at: ipExpiry,
          user_agent_hash: input.userAgentHash,
          risk_score: 0,
          risk_flags: [],
          has_voted: false,
          first_seen_at: ts,
          last_seen_at: ts,
        });
        return { id: ref.id, hasVoted: false };
      });
    },

    async getExistingVoterBallot(
      sessionId: string,
      cookieTokenHash: string,
      deviceTokenHash: string | null
    ): Promise<ExistingVoterBallot> {
      const byCookie = await sessionSubcollection(db, sessionId, "ballots")
        .doc(cookieTokenHash)
        .get();
      if (byCookie.exists) {
        const b = byCookie.data() as { receipt_code: string; submitted_at: string };
        return {
          hasVoted: true,
          receiptCode: b.receipt_code,
          submittedAt: b.submitted_at,
        };
      }

      if (deviceTokenHash) {
        const lock = await sessionSubcollection(db, sessionId, "device_locks")
          .doc(deviceTokenHash)
          .get();
        if (lock.exists) {
          const l = lock.data() as { receipt_code: string; submitted_at: string };
          return {
            hasVoted: true,
            receiptCode: l.receipt_code,
            submittedAt: l.submitted_at,
          };
        }
      }

      return { hasVoted: false, receiptCode: null, submittedAt: null };
    },

    async castBallotAtomic(input: CastBallotInput): Promise<CastBallotResult> {
      let sessionJustExpired = false;

      const result = await db.runTransaction(async (tx): Promise<CastBallotResult> => {
        const nowMs = Date.now();
        const serverNow = new Date(nowMs).toISOString();
        const ipExpiry = input.ipHash
          ? new Date(nowMs + Math.max(1, input.ipRetentionHours) * 3600 * 1000).toISOString()
          : null;

        const sessRef = currentSessionRef();
        const ballotsCol = sessionSubcollection(db, input.sessionId, "ballots");
        const deviceLocksCol = sessionSubcollection(db, input.sessionId, "device_locks");
        const votersCol = sessionSubcollection(db, input.sessionId, "voter_identifiers");
        const votesCol = sessionSubcollection(db, input.sessionId, "votes");
        const attemptsCol = sessionSubcollection(db, input.sessionId, "vote_attempts");

        const ballotRef = ballotsCol.doc(input.cookieTokenHash);
        const deviceLockRef = input.deviceTokenHash
          ? deviceLocksCol.doc(input.deviceTokenHash)
          : null;
        const voterRef = votersCol.doc(input.cookieTokenHash);

        // Dedup IDs only for lookup safety; we explicitly check duplicates below
        const uniqueInputIds = Array.from(new Set(input.contestantIds.filter(Boolean)));

        // === PHASE 1: ALL READS FIRST (Firestore transaction requirement) ===
        const [sessSnap, ballotSnap, deviceLockSnap, voterSnap, ...contestantSnaps] =
          await Promise.all([
            tx.get(sessRef),
            tx.get(ballotRef),
            deviceLockRef ? tx.get(deviceLockRef) : Promise.resolve(null),
            tx.get(voterRef),
            ...uniqueInputIds.map((cid) => tx.get(db.collection("contestants").doc(cid))),
          ]);

        // Optional single-field queries (zero composite index required!)
        const [fpCandidatesSnap, ipVelocitySnap] = await Promise.all([
          input.browserFingerprintHash && input.ipHash
            ? tx.get(
                ballotsCol.where("browser_fingerprint_hash", "==", input.browserFingerprintHash)
              )
            : Promise.resolve(null),
          input.ipHash
            ? tx.get(ballotsCol.where("ip_hash", "==", input.ipHash))
            : Promise.resolve(null),
        ]);

        const logAttemptTx = (
          attemptType: VoteAttemptRow["attempt_type"],
          severity: VoteAttemptRow["severity"],
          reason: string,
          metadata: Record<string, unknown> = {},
          voterId: string | null = null
        ) => {
          const ref = attemptsCol.doc();
          tx.set(ref, {
            id: ref.id,
            session_id: input.sessionId,
            voter_id: voterId,
            cookie_token_hash: input.cookieTokenHash,
            device_token_hash: input.deviceTokenHash,
            browser_fingerprint_hash: input.browserFingerprintHash,
            ip_hash: input.ipHash,
            attempt_type: attemptType,
            severity,
            reason,
            metadata,
            ip_expires_at: ipExpiry,
            created_at: serverNow,
          });
        };

        // === PHASE 2: VALIDATION ===
        if (!sessSnap.exists) {
          return {
            ok: false,
            code: "SESSION_NOT_FOUND",
            message: "No active voting session was found.",
            serverNow,
          };
        }

        const session = sessSnap.data() as VotingSession;
        if (session.id !== input.sessionId) {
          return {
            ok: false,
            code: "SESSION_NOT_FOUND",
            message: "Voting session changed. Please refresh the page.",
            serverNow,
          };
        }

        // Enforce server clock expiration
        if (session.status === "active" && session.ends_at) {
          const endsMs = new Date(session.ends_at).getTime();
          if (nowMs >= endsMs) {
            tx.update(sessRef, {
              status: "closed",
              closed_at: session.closed_at || session.ends_at,
              updated_at: serverNow,
            });
            sessionJustExpired = true;
            logAttemptTx(
              "late_submission",
              "warning",
              "Ballot rejected because voting timer expired on server.",
              { endsAt: session.ends_at, serverNow }
            );
            return {
              ok: false,
              code: "VOTING_EXPIRED",
              message: "Voting time has expired. Your ballot could not be accepted.",
              serverNow,
              endsAt: session.ends_at,
            };
          }
        }

        if (session.status !== "active") {
          logAttemptTx(
            "voting_inactive",
            "info",
            `Ballot rejected because voting status is ${session.status}`
          );
          return {
            ok: false,
            code: "VOTING_NOT_ACTIVE",
            message:
              session.status === "draft"
                ? "Voting has not started yet."
                : "Voting is currently closed.",
            status: session.status,
            serverNow,
          };
        }

        // Validate unique contestant IDs
        if (uniqueInputIds.length !== input.contestantIds.length) {
          logAttemptTx(
            "invalid_ballot",
            "warning",
            "Duplicate contestant detected inside submitted ballot."
          );
          return {
            ok: false,
            code: "DUPLICATE_CONTESTANT",
            message: "You can vote for each contestant only once.",
            serverNow,
          };
        }

        // Validate vote count bounds
        if (
          uniqueInputIds.length < session.min_votes ||
          uniqueInputIds.length > session.max_votes
        ) {
          logAttemptTx("invalid_ballot", "info", "Vote count outside allowed range.", {
            count: uniqueInputIds.length,
            min: session.min_votes,
            max: session.max_votes,
          });
          return {
            ok: false,
            code: "INVALID_VOTE_COUNT",
            message: `Please select between ${session.min_votes} and ${session.max_votes} different contestants.`,
            serverNow,
          };
        }

        // Validate every contestant exists and is active
        for (const cSnap of contestantSnaps) {
          if (!cSnap.exists || !(cSnap.data() as Contestant).is_active) {
            logAttemptTx(
              "invalid_ballot",
              "warning",
              "Ballot referenced missing or inactive contestant."
            );
            return {
              ok: false,
              code: "INVALID_CONTESTANT",
              message:
                "One or more selected contestants are unavailable. Please refresh and try again.",
              serverNow,
            };
          }
        }

        // Layer A: Signed HTTP-only cookie uniqueness lock
        if (ballotSnap.exists) {
          const prev = ballotSnap.data() as { receipt_code: string; submitted_at: string };
          logAttemptTx("duplicate_cookie", "warning", "Repeat ballot blocked by signed voter cookie.", {
            originalReceipt: prev.receipt_code,
          });
          return {
            ok: false,
            code: "ALREADY_VOTED",
            message: "A ballot has already been submitted from this browser.",
            receiptCode: prev.receipt_code,
            submittedAt: prev.submitted_at,
            serverNow,
          };
        }

        // Layer B: Persistent device token lock (survives cleared cookies via localStorage/IndexedDB)
        if (deviceLockSnap && deviceLockSnap.exists) {
          const prev = deviceLockSnap.data() as { receipt_code: string; submitted_at: string };
          logAttemptTx(
            "duplicate_device_token",
            "high",
            "Repeat ballot blocked by persistent device identifier (cookie cleared or switched).",
            { originalReceipt: prev.receipt_code }
          );
          return {
            ok: false,
            code: "ALREADY_VOTED",
            message: "A ballot has already been submitted from this device.",
            receiptCode: prev.receipt_code,
            submittedAt: prev.submitted_at,
            serverNow,
          };
        }

        // Also check voter_identifiers.has_voted defense-in-depth
        if (voterSnap.exists && Boolean(voterSnap.data()?.has_voted)) {
          return {
            ok: false,
            code: "ALREADY_VOTED",
            message: "A ballot has already been submitted for this voter identifier.",
            serverNow,
          };
        }

        // Layer C: Fingerprint + IP + UA heuristic (venue Wi-Fi aware!)
        let riskScore = 0;
        const riskFlags: string[] = [];

        if (fpCandidatesSnap && input.ipHash) {
          const fpMatchCount = fpCandidatesSnap.docs.filter((d) => {
            const data = d.data();
            return (
              data.ip_hash === input.ipHash &&
              (data.user_agent_hash ?? null) === (input.userAgentHash ?? null)
            );
          }).length;

          if (fpMatchCount > 0) {
            riskScore += 60;
            riskFlags.push("shared_fingerprint_ip_ua");

            if (session.strict_fingerprint_mode) {
              logAttemptTx(
                "duplicate_fingerprint_signal",
                "high",
                "Blocked by strict fingerprint mode (matching browser fingerprint, IP, and UA already voted).",
                { priorMatches: fpMatchCount }
              );
              return {
                ok: false,
                code: "POSSIBLE_DUPLICATE_BLOCKED",
                message:
                  "Strict duplicate protection detected a matching device signature on this network. Please contact an event administrator if you have not voted yet.",
                serverNow,
              };
            }

            logAttemptTx(
              "duplicate_fingerprint_signal",
              "warning",
              "Same browser fingerprint, IP, and UA matched an existing ballot (flagged, allowed in balanced Wi-Fi mode).",
              { priorMatches: fpMatchCount }
            );
          }
        }

        // Layer D: High IP velocity signal
        if (ipVelocitySnap) {
          const cutoffMs = nowMs - 2 * 60 * 1000;
          const recentFromIp = ipVelocitySnap.docs.filter((d) => {
            const sub = d.data().submitted_at;
            return sub && new Date(String(sub)).getTime() >= cutoffMs;
          }).length;

          if (recentFromIp >= 15) {
            riskScore += 25;
            riskFlags.push("high_ip_velocity");
            logAttemptTx(
              "high_ip_velocity",
              "warning",
              "High ballot submission velocity from the same hashed network IP within 2 minutes.",
              { recentBallotsFromIp: recentFromIp }
            );
          }
        }

        // === PHASE 3: ATOMIC WRITES ===
        const ballotId = input.cookieTokenHash;
        tx.set(ballotRef, {
          id: ballotId,
          session_id: input.sessionId,
          voter_id: input.cookieTokenHash,
          cookie_token_hash: input.cookieTokenHash,
          device_token_hash: input.deviceTokenHash,
          browser_fingerprint_hash: input.browserFingerprintHash,
          ip_hash: input.ipHash,
          user_agent_hash: input.userAgentHash,
          vote_count: uniqueInputIds.length,
          receipt_code: input.receiptCode,
          risk_score: riskScore,
          risk_flags: riskFlags,
          ip_expires_at: ipExpiry,
          submitted_at: serverNow,
        });

        if (deviceLockRef && input.deviceTokenHash) {
          tx.set(deviceLockRef, {
            ballot_id: ballotId,
            receipt_code: input.receiptCode,
            submitted_at: serverNow,
          });
        }

        for (const cid of uniqueInputIds) {
          const voteRef = votesCol.doc(`${ballotId}_${cid}`);
          tx.set(voteRef, {
            id: voteRef.id,
            session_id: input.sessionId,
            ballot_id: ballotId,
            voter_id: input.cookieTokenHash,
            contestant_id: cid,
            created_at: serverNow,
          });
        }

        tx.set(voterRef, {
          id: input.cookieTokenHash,
          session_id: input.sessionId,
          cookie_token_hash: input.cookieTokenHash,
          device_token_hash: input.deviceTokenHash,
          browser_fingerprint_hash: input.browserFingerprintHash,
          ip_hash: input.ipHash,
          ip_expires_at: ipExpiry,
          user_agent_hash: input.userAgentHash,
          risk_score: riskScore,
          risk_flags: riskFlags,
          has_voted: true,
          first_seen_at: voterSnap.exists
            ? String(voterSnap.data()?.first_seen_at || serverNow)
            : serverNow,
          last_seen_at: serverNow,
        });

        logAttemptTx(
          "accepted",
          "info",
          "Ballot recorded successfully.",
          {
            ballotId,
            receiptCode: input.receiptCode,
            voteCount: uniqueInputIds.length,
            riskFlags,
          },
          input.cookieTokenHash
        );

        return {
          ok: true,
          code: "BALLOT_SUBMITTED",
          message: "Your votes have been recorded. Thank you for voting!",
          ballotId,
          receiptCode: input.receiptCode,
          voteCount: uniqueInputIds.length,
          submittedAt: serverNow,
          serverNow,
          riskFlags,
        };
      });

      if (sessionJustExpired) {
        await computeAndWriteSnapshot(input.sessionId);
      }

      return result;
    },

    async getActualVoteTotals(sessionId: string): Promise<ActualVoteTotal[]> {
      const [contestants, votesSnap] = await Promise.all([
        this.listContestants(false),
        sessionSubcollection(db, sessionId, "votes").get(),
      ]);
      const voteDocs = votesSnap.docs.map((d) => d.data() as { contestant_id: string });
      return rankActualTotals(sessionId, contestants, voteDocs);
    },

    async getPublishedResults(sessionId: string): Promise<PublishedResultRow[]> {
      const snap = await sessionSubcollection(db, sessionId, "published_results").get();
      const rows = snap.docs.map((d) => d.data() as PublishedResultRow);
      return rows.sort((a, b) => {
        if (a.official_rank === null && b.official_rank === null) return 0;
        if (a.official_rank === null) return 1;
        if (b.official_rank === null) return -1;
        return a.official_rank - b.official_rank;
      });
    },

    async replacePublishedResults(
      sessionId: string,
      items: OfficialResultUpdateItem[],
      adminId: string
    ): Promise<PublishedResultRow[]> {
      // Enforce unique official ranks among non-excluded items
      const seenRanks = new Set<number>();
      for (const item of items) {
        if (!item.is_excluded && item.official_rank !== null) {
          if (seenRanks.has(item.official_rank)) {
            throw new Error(
              `Duplicate official rank #${item.official_rank}. Each included contestant must have a unique rank.`
            );
          }
          seenRanks.add(item.official_rank);
        }
      }

      const col = sessionSubcollection(db, sessionId, "published_results");
      await deleteAllInCollection(db, col);
      if (items.length === 0) return [];

      const ts = nowIso();
      for (let i = 0; i < items.length; i += BATCH_LIMIT) {
        const batch = db.batch();
        for (const item of items.slice(i, i + BATCH_LIMIT)) {
          const ref = col.doc(item.contestant_id);
          batch.set(ref, {
            id: item.contestant_id,
            session_id: sessionId,
            contestant_id: item.contestant_id,
            official_rank: item.is_excluded ? null : item.official_rank,
            award_label: item.award_label ?? null,
            is_excluded: item.is_excluded,
            is_visible_public: item.is_excluded ? false : item.is_visible_public,
            actual_votes_at_publish: item.actual_votes_at_publish ?? null,
            override_reason: item.override_reason ?? null,
            updated_by: adminId,
            updated_at: ts,
          });
        }
        await batch.commit();
      }

      return this.getPublishedResults(sessionId);
    },

    async logVoteAttempt(input): Promise<void> {
      if (!input.sessionId) return;
      const col = sessionSubcollection(db, input.sessionId, "vote_attempts");
      const ref = col.doc();
      const ts = nowIso();
      const ipExpiry = input.ipHash
        ? new Date(Date.now() + Math.max(1, input.ipRetentionHours ?? 48) * 3600 * 1000).toISOString()
        : null;

      await ref.set({
        id: ref.id,
        session_id: input.sessionId,
        voter_id: null,
        cookie_token_hash: input.cookieTokenHash ?? null,
        device_token_hash: input.deviceTokenHash ?? null,
        browser_fingerprint_hash: input.browserFingerprintHash ?? null,
        ip_hash: input.ipHash ?? null,
        attempt_type: input.attemptType,
        severity: input.severity,
        reason: input.reason,
        metadata: input.metadata ?? {},
        ip_expires_at: ipExpiry,
        created_at: ts,
      });
    },

    async getOverviewCounts(sessionId: string) {
      const [contestantsSnap, votersSnap, ballotsSnap, votesSnap, attemptsSnap] =
        await Promise.all([
          db.collection("contestants").get(),
          sessionSubcollection(db, sessionId, "voter_identifiers").get(),
          sessionSubcollection(db, sessionId, "ballots").get(),
          sessionSubcollection(db, sessionId, "votes").get(),
          sessionSubcollection(db, sessionId, "vote_attempts").get(),
        ]);

      const activeContestants = contestantsSnap.docs.filter(
        (d) => Boolean(d.data().is_active)
      ).length;
      const ipHashesRetained = ballotsSnap.docs.filter(
        (d) => d.data().ip_hash !== null && d.data().ip_hash !== undefined
      ).length;
      const suspiciousAttempts = attemptsSnap.docs.filter((d) =>
        ["warning", "high"].includes(String(d.data().severity))
      ).length;
      const blockedDuplicates = attemptsSnap.docs.filter((d) =>
        ["duplicate_cookie", "duplicate_device_token", "duplicate_fingerprint_signal"].includes(
          String(d.data().attempt_type)
        )
      ).length;
      const lateAttempts = attemptsSnap.docs.filter(
        (d) => String(d.data().attempt_type) === "late_submission"
      ).length;

      return {
        totalContestants: contestantsSnap.size,
        activeContestants,
        totalVoterIdentifiers: votersSnap.size,
        totalBallots: ballotsSnap.size,
        totalVotesCast: votesSnap.size,
        suspiciousAttempts,
        blockedDuplicates,
        lateAttempts,
        ipHashesRetained,
      };
    },

    async getRecentBallots(sessionId: string, limit = 50): Promise<BallotActivityRow[]> {
      const snap = await sessionSubcollection(db, sessionId, "ballots")
        .orderBy("submitted_at", "desc")
        .limit(limit)
        .get();
      return snap.docs.map((d) => {
        const b = d.data();
        return {
          id: String(b.id || d.id),
          receipt_code: String(b.receipt_code || ""),
          vote_count: Number(b.vote_count || 0),
          risk_score: Number(b.risk_score || 0),
          risk_flags: Array.isArray(b.risk_flags) ? (b.risk_flags as string[]) : [],
          submitted_at: String(b.submitted_at || ""),
          ip_hash_prefix: b.ip_hash ? String(b.ip_hash).slice(0, 10) : null,
        };
      });
    },

    async getVoteAttempts(
      sessionId: string,
      limit = 100,
      suspiciousOnly = false
    ): Promise<VoteAttemptRow[]> {
      const snap = await sessionSubcollection(db, sessionId, "vote_attempts")
        .orderBy("created_at", "desc")
        .limit(suspiciousOnly ? limit * 3 : limit)
        .get();
      let rows = snap.docs.map((d) => {
        const a = d.data();
        return {
          id: String(a.id || d.id),
          session_id: (a.session_id as string | null) ?? null,
          voter_id: (a.voter_id as string | null) ?? null,
          attempt_type: a.attempt_type as VoteAttemptRow["attempt_type"],
          severity: a.severity as VoteAttemptRow["severity"],
          reason: String(a.reason || ""),
          metadata: (a.metadata as Record<string, unknown>) || {},
          created_at: String(a.created_at || ""),
        };
      });
      if (suspiciousOnly) {
        rows = rows.filter((r) => r.severity === "warning" || r.severity === "high");
      }
      return rows.slice(0, limit);
    },

    async getAllBallotsForExport(sessionId: string): Promise<BallotActivityRow[]> {
      const snap = await sessionSubcollection(db, sessionId, "ballots")
        .orderBy("submitted_at", "asc")
        .get();
      return snap.docs.map((d) => {
        const b = d.data();
        return {
          id: String(b.id || d.id),
          receipt_code: String(b.receipt_code || ""),
          vote_count: Number(b.vote_count || 0),
          risk_score: Number(b.risk_score || 0),
          risk_flags: Array.isArray(b.risk_flags) ? (b.risk_flags as string[]) : [],
          submitted_at: String(b.submitted_at || ""),
          ip_hash_prefix: b.ip_hash ? String(b.ip_hash).slice(0, 10) : null,
        };
      });
    },

    async appendAuditLog(input: AuditLogInput): Promise<void> {
      const ref = db.collection("audit_logs").doc();
      await ref.set({
        id: ref.id,
        admin_id: input.adminId,
        admin_email: input.adminEmail,
        action: input.action,
        entity_type: input.entityType,
        entity_id: input.entityId ?? null,
        previous_value: input.previousValue ?? null,
        new_value: input.newValue ?? null,
        reason: input.reason ?? null,
        ip_hash: input.ipHash ?? null,
        created_at: nowIso(),
      });
    },

    async listAuditLogs(limit = 150): Promise<AuditLogRow[]> {
      const snap = await db
        .collection("audit_logs")
        .orderBy("created_at", "desc")
        .limit(limit)
        .get();
      return snap.docs.map((d) => {
        const l = d.data();
        return {
          id: String(l.id || d.id),
          admin_id: (l.admin_id as string | null) ?? null,
          admin_email: (l.admin_email as string | null) ?? null,
          action: String(l.action || ""),
          entity_type: String(l.entity_type || ""),
          entity_id: (l.entity_id as string | null) ?? null,
          previous_value: (l.previous_value as Record<string, unknown> | null) ?? null,
          new_value: (l.new_value as Record<string, unknown> | null) ?? null,
          reason: (l.reason as string | null) ?? null,
          created_at: String(l.created_at || ""),
        };
      });
    },
  };
}
