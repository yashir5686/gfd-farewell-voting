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

export interface RateLimitResult {
  allowed: boolean;
  hits: number;
  remaining: number;
  resetAt: string;
}

export interface CastBallotInput {
  sessionId: string;
  cookieTokenHash: string;
  deviceTokenHash: string | null;
  browserFingerprintHash: string | null;
  ipHash: string | null;
  userAgentHash: string | null;
  contestantIds: string[];
  receiptCode: string;
  ipRetentionHours: number;
}

export interface CastBallotResult {
  ok: boolean;
  code: string;
  message: string;
  ballotId?: string;
  receiptCode?: string;
  voteCount?: number;
  submittedAt?: string;
  serverNow: string;
  endsAt?: string;
  status?: string;
  riskFlags?: string[];
}

export interface ExistingVoterBallot {
  hasVoted: boolean;
  receiptCode: string | null;
  submittedAt: string | null;
}

export interface AuditLogInput {
  adminId: string | null;
  adminEmail: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  reason?: string | null;
  ipHash?: string | null;
}

export interface OfficialResultUpdateItem {
  contestant_id: string;
  official_rank: number | null;
  award_label: string | null;
  is_excluded: boolean;
  is_visible_public: boolean;
  override_reason: string | null;
  actual_votes_at_publish?: number | null;
}

export interface DatabaseAdapter {
  mode: "supabase" | "local_pg";

  getServerNow(): Promise<string>;
  closeExpiredSessions(): Promise<number>;
  checkRateLimit(bucketKey: string, maxHits: number, windowSeconds: number): Promise<RateLimitResult>;
  purgeExpiredIpHashes(): Promise<Record<string, number>>;

  getAdminById(id: string): Promise<AdminUser | null>;
  getAdminByEmail(email: string): Promise<AdminUser | null>;
  upsertLocalAdmin?(id: string, email: string, fullName: string): Promise<AdminUser>;

  getEventSettings(): Promise<EventSettings>;
  updateEventSettings(
    patch: Partial<
      Pick<
        EventSettings,
        | "brand_name"
        | "event_title"
        | "welcome_message"
        | "logo_url"
        | "logo_storage_path"
        | "public_base_url"
      >
    >,
    adminId: string
  ): Promise<EventSettings>;

  getCurrentSession(): Promise<VotingSession>;
  updateSession(
    sessionId: string,
    patch: Partial<
      Pick<
        VotingSession,
        | "title"
        | "status"
        | "duration_seconds"
        | "started_at"
        | "ends_at"
        | "stopped_at"
        | "closed_at"
        | "results_status"
        | "approved_at"
        | "approved_by"
        | "published_at"
        | "published_by"
        | "show_vote_counts_public"
        | "min_votes"
        | "max_votes"
        | "strict_fingerprint_mode"
        | "has_ever_started"
      >
    >
  ): Promise<VotingSession>;
  refreshActualVoteSnapshot(sessionId: string): Promise<void>;
  resetVotingSession(
    sessionId: string,
    adminId: string,
    adminEmail: string,
    reason: string,
    ipHash: string | null
  ): Promise<{ ok: boolean; ballotsDeleted?: number; votesDeleted?: number; votersDeleted?: number; message?: string }>;

  listContestants(activeOnly?: boolean): Promise<Contestant[]>;
  getContestantById(id: string): Promise<Contestant | null>;
  countVotesForContestant(contestantId: string): Promise<number>;
  countResultsRefsForContestant(contestantId: string): Promise<number>;
  createContestant(data: {
    name: string;
    subtitle: string | null;
    bio: string | null;
    photo_url: string | null;
    photo_storage_path: string | null;
    display_order: number;
    is_active: boolean;
    created_by: string;
  }): Promise<Contestant>;
  updateContestant(
    id: string,
    patch: Partial<
      Pick<
        Contestant,
        "name" | "subtitle" | "bio" | "photo_url" | "photo_storage_path" | "display_order" | "is_active"
      >
    >
  ): Promise<Contestant>;
  deleteContestant(id: string): Promise<void>;
  reorderContestants(orderedIds: string[]): Promise<Contestant[]>;

  upsertVoterIdentifier(input: {
    sessionId: string;
    cookieTokenHash: string;
    deviceTokenHash: string | null;
    browserFingerprintHash: string | null;
    ipHash: string | null;
    userAgentHash: string | null;
    ipRetentionHours: number;
  }): Promise<{ id: string; hasVoted: boolean }>;
  getExistingVoterBallot(
    sessionId: string,
    cookieTokenHash: string,
    deviceTokenHash: string | null
  ): Promise<ExistingVoterBallot>;
  castBallotAtomic(input: CastBallotInput): Promise<CastBallotResult>;

  getActualVoteTotals(sessionId: string): Promise<ActualVoteTotal[]>;
  getPublishedResults(sessionId: string): Promise<PublishedResultRow[]>;
  replacePublishedResults(
    sessionId: string,
    items: OfficialResultUpdateItem[],
    adminId: string
  ): Promise<PublishedResultRow[]>;

  logVoteAttempt(input: {
    sessionId: string | null;
    cookieTokenHash?: string | null;
    deviceTokenHash?: string | null;
    browserFingerprintHash?: string | null;
    ipHash?: string | null;
    attemptType: VoteAttemptRow["attempt_type"];
    severity: VoteAttemptRow["severity"];
    reason: string;
    metadata?: Record<string, unknown>;
    ipRetentionHours?: number;
  }): Promise<void>;

  getOverviewCounts(sessionId: string): Promise<{
    totalContestants: number;
    activeContestants: number;
    totalVoterIdentifiers: number;
    totalBallots: number;
    totalVotesCast: number;
    suspiciousAttempts: number;
    blockedDuplicates: number;
    lateAttempts: number;
    ipHashesRetained: number;
  }>;
  getRecentBallots(sessionId: string, limit?: number): Promise<BallotActivityRow[]>;
  getVoteAttempts(sessionId: string, limit?: number, suspiciousOnly?: boolean): Promise<VoteAttemptRow[]>;
  getAllBallotsForExport(sessionId: string): Promise<BallotActivityRow[]>;

  appendAuditLog(input: AuditLogInput): Promise<void>;
  listAuditLogs(limit?: number): Promise<AuditLogRow[]>;
}
