import fs from "fs";
import path from "path";
import type { PGlite } from "@electric-sql/pglite";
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

declare global {
  var __gfdPglitePromise: Promise<PGlite> | undefined;
}

const DATA_DIR = path.join(process.cwd(), ".local-data", "pglite");
const MIGRATION_FILE = path.join(
  process.cwd(),
  "supabase",
  "migrations",
  "0001_initial_schema.sql"
);

function serializeRows<T>(rows: unknown[]): T[] {
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(row as Record<string, unknown>)) {
      if (val instanceof Date) {
        out[key] = val.toISOString();
      } else {
        out[key] = val;
      }
    }
    return out as T;
  });
}

async function initPglite(): Promise<PGlite> {
  if (!globalThis.__gfdPglitePromise) {
    globalThis.__gfdPglitePromise = (async () => {
      const { PGlite: PGliteCtor } = await import("@electric-sql/pglite");
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const db = new PGliteCtor(DATA_DIR);
      await db.waitReady;

      const migrationSql = fs.readFileSync(MIGRATION_FILE, "utf8");
      // Strip CREATE EXTENSION pgcrypto if PGlite uses built-in gen_random_uuid()
      const cleaned = migrationSql.replace(
        /CREATE EXTENSION IF NOT EXISTS pgcrypto;/i,
        "-- gen_random_uuid() built into PostgreSQL 15+"
      );
      await db.exec(cleaned);
      return db;
    })();
  }
  return globalThis.__gfdPglitePromise;
}

export async function createPgliteAdapter(): Promise<DatabaseAdapter> {
  const db = await initPglite();
  return buildAdapterFromPglite(db);
}

/**
 * Also exported for isolated automated test suites (in-memory real PostgreSQL).
 */
export async function createMemoryPgliteAdapter(): Promise<{
  adapter: DatabaseAdapter;
  db: PGlite;
}> {
  const { PGlite: PGliteCtor } = await import("@electric-sql/pglite");
  const db = new PGliteCtor();
  await db.waitReady;
  const migrationSql = fs
    .readFileSync(MIGRATION_FILE, "utf8")
    .replace(
      /CREATE EXTENSION IF NOT EXISTS pgcrypto;/i,
      "-- gen_random_uuid() built into PostgreSQL 15+"
    );
  await db.exec(migrationSql);
  return { adapter: buildAdapterFromPglite(db), db };
}

function buildAdapterFromPglite(db: PGlite): DatabaseAdapter {
  const queryRows = async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
    const res = await db.query(sql, params);
    return serializeRows<T>(res.rows);
  };

  const queryOne = async <T>(sql: string, params?: unknown[]): Promise<T | null> => {
    const rows = await queryRows<T>(sql, params);
    return rows[0] ?? null;
  };

  return {
    mode: "local_pg",

    async getServerNow(): Promise<string> {
      const row = await queryOne<{ now: string }>("SELECT NOW() AS now");
      return row?.now ?? new Date().toISOString();
    },

    async closeExpiredSessions(): Promise<number> {
      const row = await queryOne<{ closed: number }>(
        "SELECT close_expired_sessions() AS closed"
      );
      return Number(row?.closed ?? 0);
    },

    async checkRateLimit(bucketKey, maxHits, windowSeconds): Promise<RateLimitResult> {
      const row = await queryOne<{ res: RateLimitResult }>(
        "SELECT check_rate_limit($1, $2, $3) AS res",
        [bucketKey, maxHits, windowSeconds]
      );
      return row!.res;
    },

    async purgeExpiredIpHashes(): Promise<Record<string, number>> {
      const row = await queryOne<{ res: Record<string, number> }>(
        "SELECT purge_expired_ip_hashes() AS res"
      );
      return row?.res ?? {};
    },

    async getAdminById(id: string): Promise<AdminUser | null> {
      return queryOne<AdminUser>(
        "SELECT id, email, full_name, role, is_active FROM admin_users WHERE id = $1",
        [id]
      );
    },

    async getAdminByEmail(email: string): Promise<AdminUser | null> {
      return queryOne<AdminUser>(
        "SELECT id, email, full_name, role, is_active FROM admin_users WHERE lower(email) = lower($1)",
        [email]
      );
    },

    async upsertLocalAdmin(id: string, email: string, fullName: string): Promise<AdminUser> {
      const row = await queryOne<AdminUser>(
        `INSERT INTO admin_users (id, email, full_name, role, is_active)
         VALUES ($1, lower($2), $3, 'super_admin', true)
         ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name, is_active = true, updated_at = NOW()
         RETURNING id, email, full_name, role, is_active`,
        [id, email, fullName]
      );
      return row!;
    },

    async getEventSettings(): Promise<EventSettings> {
      const row = await queryOne<EventSettings>(
        "SELECT * FROM event_settings WHERE id = 1"
      );
      return row!;
    },

    async updateEventSettings(patch, adminId): Promise<EventSettings> {
      const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
      const sets = entries.map(([k], i) => `${k} = $${i + 1}`);
      const values = entries.map(([, v]) => v);
      sets.push(`updated_by = $${values.length + 1}`);
      values.push(adminId);
      sets.push(`updated_at = NOW()`);

      const row = await queryOne<EventSettings>(
        `UPDATE event_settings SET ${sets.join(", ")} WHERE id = 1 RETURNING *`,
        values
      );
      return row!;
    },

    async getCurrentSession(): Promise<VotingSession> {
      await this.closeExpiredSessions();
      const row = await queryOne<VotingSession>(
        "SELECT * FROM voting_sessions WHERE is_current = true LIMIT 1"
      );
      return row!;
    },

    async updateSession(sessionId, patch): Promise<VotingSession> {
      const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
      const sets = entries.map(([k], i) => `${k} = $${i + 1}`);
      const values: unknown[] = entries.map(([, v]) => v);
      sets.push(`updated_at = NOW()`);
      values.push(sessionId);

      const row = await queryOne<VotingSession>(
        `UPDATE voting_sessions SET ${sets.join(", ")} WHERE id = $${values.length} RETURNING *`,
        values
      );
      return row!;
    },

    async refreshActualVoteSnapshot(sessionId: string): Promise<void> {
      await db.query("SELECT refresh_actual_vote_snapshot($1)", [sessionId]);
    },

    async resetVotingSession(sessionId, adminId, adminEmail, reason, ipHash) {
      const row = await queryOne<{
        res: {
          ok: boolean;
          ballotsDeleted?: number;
          votesDeleted?: number;
          votersDeleted?: number;
          message?: string;
        };
      }>("SELECT reset_voting_session($1, $2, $3, $4, $5) AS res", [
        sessionId,
        adminId,
        adminEmail,
        reason,
        ipHash,
      ]);
      return row!.res;
    },

    async listContestants(activeOnly = false): Promise<Contestant[]> {
      return queryRows<Contestant>(
        activeOnly
          ? "SELECT * FROM contestants WHERE is_active = true ORDER BY display_order ASC, created_at ASC"
          : "SELECT * FROM contestants ORDER BY display_order ASC, created_at ASC"
      );
    },

    async getContestantById(id: string): Promise<Contestant | null> {
      return queryOne<Contestant>("SELECT * FROM contestants WHERE id = $1", [id]);
    },

    async countVotesForContestant(contestantId: string): Promise<number> {
      const row = await queryOne<{ count: string }>(
        "SELECT COUNT(*)::TEXT AS count FROM votes WHERE contestant_id = $1",
        [contestantId]
      );
      return Number(row?.count ?? 0);
    },

    async countResultsRefsForContestant(contestantId: string): Promise<number> {
      const row = await queryOne<{ count: string }>(
        `SELECT (
           (SELECT COUNT(*) FROM actual_vote_snapshots WHERE contestant_id = $1) +
           (SELECT COUNT(*) FROM published_results WHERE contestant_id = $1)
         )::TEXT AS count`,
        [contestantId]
      );
      return Number(row?.count ?? 0);
    },

    async createContestant(input): Promise<Contestant> {
      const row = await queryOne<Contestant>(
        `INSERT INTO contestants (name, subtitle, bio, photo_url, photo_storage_path, display_order, is_active, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          input.name,
          input.subtitle,
          input.bio,
          input.photo_url,
          input.photo_storage_path,
          input.display_order,
          input.is_active,
          input.created_by,
        ]
      );
      return row!;
    },

    async updateContestant(id, patch): Promise<Contestant> {
      const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
      const sets = entries.map(([k], i) => `${k} = $${i + 1}`);
      const values: unknown[] = entries.map(([, v]) => v);
      sets.push(`updated_at = NOW()`);
      values.push(id);

      const row = await queryOne<Contestant>(
        `UPDATE contestants SET ${sets.join(", ")} WHERE id = $${values.length} RETURNING *`,
        values
      );
      return row!;
    },

    async deleteContestant(id: string): Promise<void> {
      await db.query("DELETE FROM contestants WHERE id = $1", [id]);
    },

    async reorderContestants(orderedIds: string[]): Promise<Contestant[]> {
      await db.transaction(async (tx) => {
        for (let i = 0; i < orderedIds.length; i++) {
          await tx.query(
            "UPDATE contestants SET display_order = $1, updated_at = NOW() WHERE id = $2",
            [i + 1, orderedIds[i]]
          );
        }
      });
      return this.listContestants(false);
    },

    async upsertVoterIdentifier(input) {
      const row = await queryOne<{ id: string; has_voted: boolean }>(
        `INSERT INTO voter_identifiers (
           session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
           ip_hash, ip_expires_at, user_agent_hash, last_seen_at
         ) VALUES (
           $1, $2, $3, $4,
           $5, CASE WHEN $5::TEXT IS NOT NULL THEN NOW() + make_interval(hours => GREATEST(1, $7)) ELSE NULL END,
           $6, NOW()
         )
         ON CONFLICT (session_id, cookie_token_hash) DO UPDATE SET
           device_token_hash = COALESCE(EXCLUDED.device_token_hash, voter_identifiers.device_token_hash),
           browser_fingerprint_hash = COALESCE(EXCLUDED.browser_fingerprint_hash, voter_identifiers.browser_fingerprint_hash),
           ip_hash = COALESCE(EXCLUDED.ip_hash, voter_identifiers.ip_hash),
           ip_expires_at = COALESCE(EXCLUDED.ip_expires_at, voter_identifiers.ip_expires_at),
           user_agent_hash = COALESCE(EXCLUDED.user_agent_hash, voter_identifiers.user_agent_hash),
           last_seen_at = NOW()
         RETURNING id, has_voted`,
        [
          input.sessionId,
          input.cookieTokenHash,
          input.deviceTokenHash,
          input.browserFingerprintHash,
          input.ipHash,
          input.userAgentHash,
          input.ipRetentionHours,
        ]
      );
      return { id: row!.id, hasVoted: Boolean(row!.has_voted) };
    },

    async getExistingVoterBallot(
      sessionId: string,
      cookieTokenHash: string,
      deviceTokenHash: string | null
    ): Promise<ExistingVoterBallot> {
      const byCookie = await queryOne<{ receipt_code: string; submitted_at: string }>(
        "SELECT receipt_code, submitted_at FROM ballots WHERE session_id = $1 AND cookie_token_hash = $2 LIMIT 1",
        [sessionId, cookieTokenHash]
      );
      if (byCookie) {
        return {
          hasVoted: true,
          receiptCode: byCookie.receipt_code,
          submittedAt: byCookie.submitted_at,
        };
      }

      if (deviceTokenHash) {
        const byDevice = await queryOne<{ receipt_code: string; submitted_at: string }>(
          "SELECT receipt_code, submitted_at FROM ballots WHERE session_id = $1 AND device_token_hash = $2 LIMIT 1",
          [sessionId, deviceTokenHash]
        );
        if (byDevice) {
          return {
            hasVoted: true,
            receiptCode: byDevice.receipt_code,
            submittedAt: byDevice.submitted_at,
          };
        }
      }

      return { hasVoted: false, receiptCode: null, submittedAt: null };
    },

    async castBallotAtomic(input: CastBallotInput): Promise<CastBallotResult> {
      const row = await queryOne<{ res: CastBallotResult }>(
        `SELECT cast_ballot_atomic($1::uuid, $2, $3, $4, $5, $6, $7::uuid[], $8, $9) AS res`,
        [
          input.sessionId,
          input.cookieTokenHash,
          input.deviceTokenHash,
          input.browserFingerprintHash,
          input.ipHash,
          input.userAgentHash,
          input.contestantIds,
          input.receiptCode,
          input.ipRetentionHours,
        ]
      );
      return row!.res;
    },

    async getActualVoteTotals(sessionId: string): Promise<ActualVoteTotal[]> {
      const rows = await queryRows<ActualVoteTotal>(
        `SELECT * FROM actual_vote_totals
         WHERE session_id = $1
         ORDER BY natural_rank ASC, display_order ASC`,
        [sessionId]
      );
      return rows.map((row) => ({
        ...row,
        actual_votes: Number(row.actual_votes ?? 0),
        natural_rank: Number(row.natural_rank ?? 1),
        vote_percentage: Number(row.vote_percentage ?? 0),
      }));
    },

    async getPublishedResults(sessionId: string): Promise<PublishedResultRow[]> {
      return queryRows<PublishedResultRow>(
        `SELECT * FROM published_results
         WHERE session_id = $1
         ORDER BY official_rank ASC NULLS LAST`,
        [sessionId]
      );
    },

    async replacePublishedResults(
      sessionId: string,
      items: OfficialResultUpdateItem[],
      adminId: string
    ): Promise<PublishedResultRow[]> {
      await db.transaction(async (tx) => {
        await tx.query("DELETE FROM published_results WHERE session_id = $1", [sessionId]);
        for (const item of items) {
          await tx.query(
            `INSERT INTO published_results (
               session_id, contestant_id, official_rank, award_label,
               is_excluded, is_visible_public, actual_votes_at_publish,
               override_reason, updated_by, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
            [
              sessionId,
              item.contestant_id,
              item.is_excluded ? null : item.official_rank,
              item.award_label ?? null,
              item.is_excluded,
              item.is_excluded ? false : item.is_visible_public,
              item.actual_votes_at_publish ?? null,
              item.override_reason ?? null,
              adminId,
            ]
          );
        }
      });
      return this.getPublishedResults(sessionId);
    },

    async logVoteAttempt(input): Promise<void> {
      await db.query(
        `INSERT INTO vote_attempts (
           session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
           ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb,
           CASE WHEN $5::TEXT IS NOT NULL THEN NOW() + make_interval(hours => GREATEST(1, $10)) ELSE NULL END
         )`,
        [
          input.sessionId,
          input.cookieTokenHash ?? null,
          input.deviceTokenHash ?? null,
          input.browserFingerprintHash ?? null,
          input.ipHash ?? null,
          input.attemptType,
          input.severity,
          input.reason,
          JSON.stringify(input.metadata ?? {}),
          input.ipRetentionHours ?? 48,
        ]
      );
    },

    async getOverviewCounts(sessionId: string) {
      const row = await queryOne<Record<string, string>>(
        `SELECT
           (SELECT COUNT(*) FROM contestants)::TEXT AS total_contestants,
           (SELECT COUNT(*) FROM contestants WHERE is_active = true)::TEXT AS active_contestants,
           (SELECT COUNT(*) FROM voter_identifiers WHERE session_id = $1)::TEXT AS total_voter_identifiers,
           (SELECT COUNT(*) FROM ballots WHERE session_id = $1)::TEXT AS total_ballots,
           (SELECT COUNT(*) FROM votes WHERE session_id = $1)::TEXT AS total_votes_cast,
           (SELECT COUNT(*) FROM vote_attempts WHERE session_id = $1 AND severity IN ('warning', 'high'))::TEXT AS suspicious_attempts,
           (SELECT COUNT(*) FROM vote_attempts WHERE session_id = $1 AND attempt_type IN ('duplicate_cookie', 'duplicate_device_token', 'duplicate_fingerprint_signal'))::TEXT AS blocked_duplicates,
           (SELECT COUNT(*) FROM vote_attempts WHERE session_id = $1 AND attempt_type = 'late_submission')::TEXT AS late_attempts,
           (SELECT COUNT(*) FROM ballots WHERE session_id = $1 AND ip_hash IS NOT NULL)::TEXT AS ip_hashes_retained`,
        [sessionId]
      );

      return {
        totalContestants: Number(row?.total_contestants ?? 0),
        activeContestants: Number(row?.active_contestants ?? 0),
        totalVoterIdentifiers: Number(row?.total_voter_identifiers ?? 0),
        totalBallots: Number(row?.total_ballots ?? 0),
        totalVotesCast: Number(row?.total_votes_cast ?? 0),
        suspiciousAttempts: Number(row?.suspicious_attempts ?? 0),
        blockedDuplicates: Number(row?.blocked_duplicates ?? 0),
        lateAttempts: Number(row?.late_attempts ?? 0),
        ipHashesRetained: Number(row?.ip_hashes_retained ?? 0),
      };
    },

    async getRecentBallots(sessionId: string, limit = 50): Promise<BallotActivityRow[]> {
      const rows = await queryRows<{
        id: string;
        receipt_code: string;
        vote_count: number;
        risk_score: number;
        risk_flags: string[];
        submitted_at: string;
        ip_hash: string | null;
      }>(
        `SELECT id, receipt_code, vote_count, risk_score, risk_flags, submitted_at, ip_hash
         FROM ballots
         WHERE session_id = $1
         ORDER BY submitted_at DESC
         LIMIT $2`,
        [sessionId, limit]
      );
      return rows.map((b) => ({
        id: b.id,
        receipt_code: b.receipt_code,
        vote_count: Number(b.vote_count),
        risk_score: Number(b.risk_score ?? 0),
        risk_flags: Array.isArray(b.risk_flags) ? b.risk_flags : [],
        submitted_at: b.submitted_at,
        ip_hash_prefix: b.ip_hash ? String(b.ip_hash).slice(0, 10) : null,
      }));
    },

    async getVoteAttempts(
      sessionId: string,
      limit = 100,
      suspiciousOnly = false
    ): Promise<VoteAttemptRow[]> {
      return queryRows<VoteAttemptRow>(
        suspiciousOnly
          ? `SELECT id, session_id, voter_id, attempt_type, severity, reason, metadata, created_at
             FROM vote_attempts
             WHERE session_id = $1 AND severity IN ('warning', 'high')
             ORDER BY created_at DESC
             LIMIT $2`
          : `SELECT id, session_id, voter_id, attempt_type, severity, reason, metadata, created_at
             FROM vote_attempts
             WHERE session_id = $1
             ORDER BY created_at DESC
             LIMIT $2`,
        [sessionId, limit]
      );
    },

    async getAllBallotsForExport(sessionId: string): Promise<BallotActivityRow[]> {
      const rows = await queryRows<{
        id: string;
        receipt_code: string;
        vote_count: number;
        risk_score: number;
        risk_flags: string[];
        submitted_at: string;
        ip_hash: string | null;
      }>(
        `SELECT id, receipt_code, vote_count, risk_score, risk_flags, submitted_at, ip_hash
         FROM ballots
         WHERE session_id = $1
         ORDER BY submitted_at ASC`,
        [sessionId]
      );
      return rows.map((b) => ({
        id: b.id,
        receipt_code: b.receipt_code,
        vote_count: Number(b.vote_count),
        risk_score: Number(b.risk_score ?? 0),
        risk_flags: Array.isArray(b.risk_flags) ? b.risk_flags : [],
        submitted_at: b.submitted_at,
        ip_hash_prefix: b.ip_hash ? String(b.ip_hash).slice(0, 10) : null,
      }));
    },

    async appendAuditLog(input: AuditLogInput): Promise<void> {
      await db.query(
        `INSERT INTO audit_logs (
           admin_id, admin_email, action, entity_type, entity_id,
           previous_value, new_value, reason, ip_hash
         ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
        [
          input.adminId,
          input.adminEmail,
          input.action,
          input.entityType,
          input.entityId ?? null,
          input.previousValue ? JSON.stringify(input.previousValue) : null,
          input.newValue ? JSON.stringify(input.newValue) : null,
          input.reason ?? null,
          input.ipHash ?? null,
        ]
      );
    },

    async listAuditLogs(limit = 150): Promise<AuditLogRow[]> {
      return queryRows<AuditLogRow>(
        `SELECT id, admin_id, admin_email, action, entity_type, entity_id, previous_value, new_value, reason, created_at
         FROM audit_logs
         ORDER BY created_at DESC
         LIMIT $1`,
        [limit]
      );
    },
  };
}
