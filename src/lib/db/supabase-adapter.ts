import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/env";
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

let cachedAdminClient: SupabaseClient | null = null;

export function getSupabaseServiceClient(): SupabaseClient {
  if (!cachedAdminClient) {
    const cfg = getSupabaseConfig();
    cachedAdminClient = createClient(cfg.url, cfg.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return cachedAdminClient;
}

function throwIfError(error: { message: string } | null, context: string): void {
  if (error) {
    throw new Error(`Supabase error (${context}): ${error.message}`);
  }
}

export function createSupabaseAdapter(): DatabaseAdapter {
  const client = () => getSupabaseServiceClient();

  return {
    mode: "supabase",

    async getServerNow(): Promise<string> {
      return new Date().toISOString();
    },

    async closeExpiredSessions(): Promise<number> {
      const { data, error } = await client().rpc("close_expired_sessions");
      throwIfError(error, "close_expired_sessions");
      return Number(data ?? 0);
    },

    async checkRateLimit(
      bucketKey: string,
      maxHits: number,
      windowSeconds: number
    ): Promise<RateLimitResult> {
      const { data, error } = await client().rpc("check_rate_limit", {
        p_bucket_key: bucketKey,
        p_max_hits: maxHits,
        p_window_seconds: windowSeconds,
      });
      throwIfError(error, "check_rate_limit");
      return data as RateLimitResult;
    },

    async purgeExpiredIpHashes(): Promise<Record<string, number>> {
      const { data, error } = await client().rpc("purge_expired_ip_hashes");
      throwIfError(error, "purge_expired_ip_hashes");
      return (data ?? {}) as Record<string, number>;
    },

    async getAdminById(id: string): Promise<AdminUser | null> {
      const { data, error } = await client()
        .from("admin_users")
        .select("id, email, full_name, role, is_active")
        .eq("id", id)
        .maybeSingle();
      throwIfError(error, "getAdminById");
      return (data as AdminUser) || null;
    },

    async getAdminByEmail(email: string): Promise<AdminUser | null> {
      const { data, error } = await client()
        .from("admin_users")
        .select("id, email, full_name, role, is_active")
        .ilike("email", email)
        .maybeSingle();
      throwIfError(error, "getAdminByEmail");
      return (data as AdminUser) || null;
    },

    async getEventSettings(): Promise<EventSettings> {
      const { data, error } = await client()
        .from("event_settings")
        .select("*")
        .eq("id", 1)
        .single();
      throwIfError(error, "getEventSettings");
      return data as EventSettings;
    },

    async updateEventSettings(patch, adminId): Promise<EventSettings> {
      const { data, error } = await client()
        .from("event_settings")
        .update({ ...patch, updated_by: adminId, updated_at: new Date().toISOString() })
        .eq("id", 1)
        .select("*")
        .single();
      throwIfError(error, "updateEventSettings");
      return data as EventSettings;
    },

    async getCurrentSession(): Promise<VotingSession> {
      await this.closeExpiredSessions();
      const { data, error } = await client()
        .from("voting_sessions")
        .select("*")
        .eq("is_current", true)
        .single();
      throwIfError(error, "getCurrentSession");
      return data as VotingSession;
    },

    async updateSession(sessionId, patch): Promise<VotingSession> {
      const { data, error } = await client()
        .from("voting_sessions")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", sessionId)
        .select("*")
        .single();
      throwIfError(error, "updateSession");
      return data as VotingSession;
    },

    async refreshActualVoteSnapshot(sessionId: string): Promise<void> {
      const { error } = await client().rpc("refresh_actual_vote_snapshot", {
        p_session_id: sessionId,
      });
      throwIfError(error, "refresh_actual_vote_snapshot");
    },

    async resetVotingSession(sessionId, adminId, adminEmail, reason, ipHash) {
      const { data, error } = await client().rpc("reset_voting_session", {
        p_session_id: sessionId,
        p_admin_id: adminId,
        p_admin_email: adminEmail,
        p_reason: reason,
        p_ip_hash: ipHash,
      });
      throwIfError(error, "reset_voting_session");
      return data as {
        ok: boolean;
        ballotsDeleted?: number;
        votesDeleted?: number;
        votersDeleted?: number;
        message?: string;
      };
    },

    async listContestants(activeOnly = false): Promise<Contestant[]> {
      let query = client()
        .from("contestants")
        .select("*")
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: true });
      if (activeOnly) {
        query = query.eq("is_active", true);
      }
      const { data, error } = await query;
      throwIfError(error, "listContestants");
      return (data ?? []) as Contestant[];
    },

    async getContestantById(id: string): Promise<Contestant | null> {
      const { data, error } = await client()
        .from("contestants")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      throwIfError(error, "getContestantById");
      return (data as Contestant) || null;
    },

    async countVotesForContestant(contestantId: string): Promise<number> {
      const { count, error } = await client()
        .from("votes")
        .select("id", { count: "exact", head: true })
        .eq("contestant_id", contestantId);
      throwIfError(error, "countVotesForContestant");
      return count ?? 0;
    },

    async countResultsRefsForContestant(contestantId: string): Promise<number> {
      const [{ count: snapCount, error: e1 }, { count: pubCount, error: e2 }] =
        await Promise.all([
          client()
            .from("actual_vote_snapshots")
            .select("id", { count: "exact", head: true })
            .eq("contestant_id", contestantId),
          client()
            .from("published_results")
            .select("id", { count: "exact", head: true })
            .eq("contestant_id", contestantId),
        ]);
      throwIfError(e1, "countSnapshotRefs");
      throwIfError(e2, "countPublishedRefs");
      return (snapCount ?? 0) + (pubCount ?? 0);
    },

    async createContestant(input): Promise<Contestant> {
      const { data, error } = await client()
        .from("contestants")
        .insert(input)
        .select("*")
        .single();
      throwIfError(error, "createContestant");
      return data as Contestant;
    },

    async updateContestant(id, patch): Promise<Contestant> {
      const { data, error } = await client()
        .from("contestants")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id)
        .select("*")
        .single();
      throwIfError(error, "updateContestant");
      return data as Contestant;
    },

    async deleteContestant(id: string): Promise<void> {
      const { error } = await client().from("contestants").delete().eq("id", id);
      throwIfError(error, "deleteContestant");
    },

    async reorderContestants(orderedIds: string[]): Promise<Contestant[]> {
      await Promise.all(
        orderedIds.map((id, index) =>
          client()
            .from("contestants")
            .update({ display_order: index + 1, updated_at: new Date().toISOString() })
            .eq("id", id)
        )
      );
      return this.listContestants(false);
    },

    async upsertVoterIdentifier(input) {
      const ipExpiry = input.ipHash
        ? new Date(Date.now() + Math.max(1, input.ipRetentionHours) * 3600 * 1000).toISOString()
        : null;

      const { data: existing, error: fetchErr } = await client()
        .from("voter_identifiers")
        .select("id, has_voted")
        .eq("session_id", input.sessionId)
        .eq("cookie_token_hash", input.cookieTokenHash)
        .maybeSingle();
      throwIfError(fetchErr, "fetchVoterIdentifier");

      if (existing) {
        await client()
          .from("voter_identifiers")
          .update({
            ...(input.deviceTokenHash ? { device_token_hash: input.deviceTokenHash } : {}),
            ...(input.browserFingerprintHash
              ? { browser_fingerprint_hash: input.browserFingerprintHash }
              : {}),
            ...(input.ipHash ? { ip_hash: input.ipHash, ip_expires_at: ipExpiry } : {}),
            ...(input.userAgentHash ? { user_agent_hash: input.userAgentHash } : {}),
            last_seen_at: new Date().toISOString(),
          })
          .eq("id", existing.id);
        return { id: existing.id as string, hasVoted: Boolean(existing.has_voted) };
      }

      const { data: inserted, error: insertErr } = await client()
        .from("voter_identifiers")
        .upsert(
          {
            session_id: input.sessionId,
            cookie_token_hash: input.cookieTokenHash,
            device_token_hash: input.deviceTokenHash,
            browser_fingerprint_hash: input.browserFingerprintHash,
            ip_hash: input.ipHash,
            ip_expires_at: ipExpiry,
            user_agent_hash: input.userAgentHash,
            last_seen_at: new Date().toISOString(),
          },
          { onConflict: "session_id,cookie_token_hash" }
        )
        .select("id, has_voted")
        .single();
      throwIfError(insertErr, "upsertVoterIdentifier");
      if (!inserted) {
        throw new Error("Supabase error (upsertVoterIdentifier): no row returned");
      }
      return { id: inserted.id as string, hasVoted: Boolean(inserted.has_voted) };
    },

    async getExistingVoterBallot(
      sessionId: string,
      cookieTokenHash: string,
      deviceTokenHash: string | null
    ): Promise<ExistingVoterBallot> {
      const { data: byCookie, error: e1 } = await client()
        .from("ballots")
        .select("receipt_code, submitted_at")
        .eq("session_id", sessionId)
        .eq("cookie_token_hash", cookieTokenHash)
        .maybeSingle();
      throwIfError(e1, "ballotByCookie");
      if (byCookie) {
        return {
          hasVoted: true,
          receiptCode: byCookie.receipt_code as string,
          submittedAt: byCookie.submitted_at as string,
        };
      }

      if (deviceTokenHash) {
        const { data: byDevice, error: e2 } = await client()
          .from("ballots")
          .select("receipt_code, submitted_at")
          .eq("session_id", sessionId)
          .eq("device_token_hash", deviceTokenHash)
          .maybeSingle();
        throwIfError(e2, "ballotByDevice");
        if (byDevice) {
          return {
            hasVoted: true,
            receiptCode: byDevice.receipt_code as string,
            submittedAt: byDevice.submitted_at as string,
          };
        }
      }

      return { hasVoted: false, receiptCode: null, submittedAt: null };
    },

    async castBallotAtomic(input: CastBallotInput): Promise<CastBallotResult> {
      const { data, error } = await client().rpc("cast_ballot_atomic", {
        p_session_id: input.sessionId,
        p_cookie_token_hash: input.cookieTokenHash,
        p_device_token_hash: input.deviceTokenHash,
        p_browser_fingerprint_hash: input.browserFingerprintHash,
        p_ip_hash: input.ipHash,
        p_user_agent_hash: input.userAgentHash,
        p_contestant_ids: input.contestantIds,
        p_receipt_code: input.receiptCode,
        p_ip_retention_hours: input.ipRetentionHours,
      });
      throwIfError(error, "cast_ballot_atomic");
      return data as CastBallotResult;
    },

    async getActualVoteTotals(sessionId: string): Promise<ActualVoteTotal[]> {
      const { data, error } = await client()
        .from("actual_vote_totals")
        .select("*")
        .eq("session_id", sessionId)
        .order("natural_rank", { ascending: true })
        .order("display_order", { ascending: true });
      throwIfError(error, "getActualVoteTotals");
      return (data ?? []).map((row) => ({
        ...row,
        actual_votes: Number(row.actual_votes ?? 0),
        natural_rank: Number(row.natural_rank ?? 1),
        vote_percentage: Number(row.vote_percentage ?? 0),
      })) as ActualVoteTotal[];
    },

    async getPublishedResults(sessionId: string): Promise<PublishedResultRow[]> {
      const { data, error } = await client()
        .from("published_results")
        .select("*")
        .eq("session_id", sessionId)
        .order("official_rank", { ascending: true, nullsFirst: false });
      throwIfError(error, "getPublishedResults");
      return (data ?? []) as PublishedResultRow[];
    },

    async replacePublishedResults(
      sessionId: string,
      items: OfficialResultUpdateItem[],
      adminId: string
    ): Promise<PublishedResultRow[]> {
      // Clear previous rows first so unique partial rank index never collides during rank swaps
      const { error: delErr } = await client()
        .from("published_results")
        .delete()
        .eq("session_id", sessionId);
      throwIfError(delErr, "deletePublishedResults");

      if (items.length === 0) return [];

      const rows = items.map((item) => ({
        session_id: sessionId,
        contestant_id: item.contestant_id,
        official_rank: item.is_excluded ? null : item.official_rank,
        award_label: item.award_label ?? null,
        is_excluded: item.is_excluded,
        is_visible_public: item.is_excluded ? false : item.is_visible_public,
        actual_votes_at_publish: item.actual_votes_at_publish ?? null,
        override_reason: item.override_reason ?? null,
        updated_by: adminId,
        updated_at: new Date().toISOString(),
      }));

      const { data, error } = await client()
        .from("published_results")
        .insert(rows)
        .select("*")
        .order("official_rank", { ascending: true, nullsFirst: false });
      throwIfError(error, "insertPublishedResults");
      return (data ?? []) as PublishedResultRow[];
    },

    async logVoteAttempt(input): Promise<void> {
      const ipExpiry = input.ipHash
        ? new Date(Date.now() + Math.max(1, input.ipRetentionHours ?? 48) * 3600 * 1000).toISOString()
        : null;
      await client().from("vote_attempts").insert({
        session_id: input.sessionId,
        cookie_token_hash: input.cookieTokenHash ?? null,
        device_token_hash: input.deviceTokenHash ?? null,
        browser_fingerprint_hash: input.browserFingerprintHash ?? null,
        ip_hash: input.ipHash ?? null,
        attempt_type: input.attemptType,
        severity: input.severity,
        reason: input.reason,
        metadata: input.metadata ?? {},
        ip_expires_at: ipExpiry,
      });
    },

    async getOverviewCounts(sessionId: string) {
      const [
        totalContestants,
        activeContestants,
        totalVoterIdentifiers,
        totalBallots,
        totalVotesCast,
        suspiciousAttempts,
        blockedDuplicates,
        lateAttempts,
        ipHashesRetained,
      ] = await Promise.all([
        client().from("contestants").select("id", { count: "exact", head: true }),
        client()
          .from("contestants")
          .select("id", { count: "exact", head: true })
          .eq("is_active", true),
        client()
          .from("voter_identifiers")
          .select("id", { count: "exact", head: true })
          .eq("session_id", sessionId),
        client()
          .from("ballots")
          .select("id", { count: "exact", head: true })
          .eq("session_id", sessionId),
        client()
          .from("votes")
          .select("id", { count: "exact", head: true })
          .eq("session_id", sessionId),
        client()
          .from("vote_attempts")
          .select("id", { count: "exact", head: true })
          .eq("session_id", sessionId)
          .in("severity", ["warning", "high"]),
        client()
          .from("vote_attempts")
          .select("id", { count: "exact", head: true })
          .eq("session_id", sessionId)
          .in("attempt_type", [
            "duplicate_cookie",
            "duplicate_device_token",
            "duplicate_fingerprint_signal",
          ]),
        client()
          .from("vote_attempts")
          .select("id", { count: "exact", head: true })
          .eq("session_id", sessionId)
          .eq("attempt_type", "late_submission"),
        client()
          .from("ballots")
          .select("id", { count: "exact", head: true })
          .eq("session_id", sessionId)
          .not("ip_hash", "is", null),
      ]);

      return {
        totalContestants: totalContestants.count ?? 0,
        activeContestants: activeContestants.count ?? 0,
        totalVoterIdentifiers: totalVoterIdentifiers.count ?? 0,
        totalBallots: totalBallots.count ?? 0,
        totalVotesCast: totalVotesCast.count ?? 0,
        suspiciousAttempts: suspiciousAttempts.count ?? 0,
        blockedDuplicates: blockedDuplicates.count ?? 0,
        lateAttempts: lateAttempts.count ?? 0,
        ipHashesRetained: ipHashesRetained.count ?? 0,
      };
    },

    async getRecentBallots(sessionId: string, limit = 50): Promise<BallotActivityRow[]> {
      const { data, error } = await client()
        .from("ballots")
        .select("id, receipt_code, vote_count, risk_score, risk_flags, submitted_at, ip_hash")
        .eq("session_id", sessionId)
        .order("submitted_at", { ascending: false })
        .limit(limit);
      throwIfError(error, "getRecentBallots");
      return (data ?? []).map((b) => ({
        id: b.id as string,
        receipt_code: b.receipt_code as string,
        vote_count: Number(b.vote_count),
        risk_score: Number(b.risk_score ?? 0),
        risk_flags: Array.isArray(b.risk_flags) ? (b.risk_flags as string[]) : [],
        submitted_at: b.submitted_at as string,
        ip_hash_prefix: b.ip_hash ? String(b.ip_hash).slice(0, 10) : null,
      }));
    },

    async getVoteAttempts(
      sessionId: string,
      limit = 100,
      suspiciousOnly = false
    ): Promise<VoteAttemptRow[]> {
      let query = client()
        .from("vote_attempts")
        .select("id, session_id, voter_id, attempt_type, severity, reason, metadata, created_at")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (suspiciousOnly) {
        query = query.in("severity", ["warning", "high"]);
      }
      const { data, error } = await query;
      throwIfError(error, "getVoteAttempts");
      return (data ?? []) as VoteAttemptRow[];
    },

    async getAllBallotsForExport(sessionId: string): Promise<BallotActivityRow[]> {
      const { data, error } = await client()
        .from("ballots")
        .select("id, receipt_code, vote_count, risk_score, risk_flags, submitted_at, ip_hash")
        .eq("session_id", sessionId)
        .order("submitted_at", { ascending: true });
      throwIfError(error, "getAllBallotsForExport");
      return (data ?? []).map((b) => ({
        id: b.id as string,
        receipt_code: b.receipt_code as string,
        vote_count: Number(b.vote_count),
        risk_score: Number(b.risk_score ?? 0),
        risk_flags: Array.isArray(b.risk_flags) ? (b.risk_flags as string[]) : [],
        submitted_at: b.submitted_at as string,
        ip_hash_prefix: b.ip_hash ? String(b.ip_hash).slice(0, 10) : null,
      }));
    },

    async appendAuditLog(input: AuditLogInput): Promise<void> {
      const { error } = await client().from("audit_logs").insert({
        admin_id: input.adminId,
        admin_email: input.adminEmail,
        action: input.action,
        entity_type: input.entityType,
        entity_id: input.entityId ?? null,
        previous_value: input.previousValue ?? null,
        new_value: input.newValue ?? null,
        reason: input.reason ?? null,
        ip_hash: input.ipHash ?? null,
      });
      throwIfError(error, "appendAuditLog");
    },

    async listAuditLogs(limit = 150): Promise<AuditLogRow[]> {
      const { data, error } = await client()
        .from("audit_logs")
        .select(
          "id, admin_id, admin_email, action, entity_type, entity_id, previous_value, new_value, reason, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(limit);
      throwIfError(error, "listAuditLogs");
      return (data ?? []) as AuditLogRow[];
    },
  };
}
