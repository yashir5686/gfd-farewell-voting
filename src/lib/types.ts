export type SessionStatus = "draft" | "active" | "stopped" | "closed" | "archived";
export type ResultsStatus = "hidden" | "approved" | "published" | "unpublished";
export type AdminRole = "super_admin" | "admin";
export type AttemptType =
  | "accepted"
  | "duplicate_cookie"
  | "duplicate_device_token"
  | "duplicate_fingerprint_signal"
  | "high_ip_velocity"
  | "late_submission"
  | "voting_inactive"
  | "invalid_ballot"
  | "rate_limited";
export type AttemptSeverity = "info" | "warning" | "high";

export interface EventSettings {
  id: number;
  brand_name: string;
  event_title: string;
  welcome_message: string;
  logo_url: string | null;
  logo_storage_path: string | null;
  public_base_url: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface VotingSession {
  id: string;
  session_number: number;
  title: string;
  status: SessionStatus;
  duration_seconds: number;
  started_at: string | null;
  ends_at: string | null;
  stopped_at: string | null;
  closed_at: string | null;
  results_status: ResultsStatus;
  approved_at: string | null;
  approved_by: string | null;
  published_at: string | null;
  published_by: string | null;
  show_vote_counts_public: boolean;
  min_votes: number;
  max_votes: number;
  strict_fingerprint_mode: boolean;
  has_ever_started: boolean;
  is_current: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Contestant {
  id: string;
  name: string;
  subtitle: string | null;
  bio: string | null;
  photo_url: string | null;
  photo_storage_path: string | null;
  display_order: number;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicContestant {
  id: string;
  name: string;
  subtitle: string | null;
  bio: string | null;
  photo_url: string | null;
  display_order: number;
}

export interface ActualVoteTotal {
  session_id: string;
  contestant_id: string;
  contestant_name: string;
  contestant_subtitle: string | null;
  photo_url: string | null;
  display_order: number;
  is_active: boolean;
  actual_votes: number;
  natural_rank: number;
  vote_percentage: number;
}

export interface PublishedResultRow {
  id: string;
  session_id: string;
  contestant_id: string;
  official_rank: number | null;
  award_label: string | null;
  is_excluded: boolean;
  is_visible_public: boolean;
  actual_votes_at_publish: number | null;
  override_reason: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface PublicResultItem {
  contestant_id: string;
  name: string;
  subtitle: string | null;
  photo_url: string | null;
  official_rank: number;
  award_label: string | null;
  votes?: number;
}

export interface PublicStateResponse {
  configured: boolean;
  mode: "firebase" | "unconfigured";
  serverNow: string;
  serverNowMs: number;
  settings: {
    brandName: string;
    eventTitle: string;
    welcomeMessage: string;
    logoUrl: string | null;
    publicBaseUrl: string | null;
  };
  session: {
    id: string;
    title: string;
    status: SessionStatus;
    durationSeconds: number;
    startedAt: string | null;
    endsAt: string | null;
    stoppedAt: string | null;
    closedAt: string | null;
    remainingMs: number;
    resultsStatus: ResultsStatus;
    showVoteCountsPublic: boolean;
    minVotes: number;
    maxVotes: number;
  };
  contestants: PublicContestant[];
  voter: {
    hasVoted: boolean;
    receiptCode: string | null;
    submittedAt: string | null;
    deviceToken: string;
  };
  realtime: {
    enabled: boolean;
    firebase?: {
      apiKey: string;
      authDomain: string;
      projectId: string;
      storageBucket: string;
      messagingSenderId: string;
      appId: string;
      useEmulator?: boolean;
    };
  };
}

export interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  role: AdminRole;
  is_active: boolean;
}

export interface VoteAttemptRow {
  id: string;
  session_id: string | null;
  voter_id: string | null;
  attempt_type: AttemptType;
  severity: AttemptSeverity;
  reason: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface BallotActivityRow {
  id: string;
  receipt_code: string;
  vote_count: number;
  risk_score: number;
  risk_flags: string[];
  submitted_at: string;
  ip_hash_prefix: string | null;
}

export interface AuditLogRow {
  id: string;
  admin_id: string | null;
  admin_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export interface AdminOverviewStats {
  totalContestants: number;
  activeContestants: number;
  totalVoterIdentifiers: number;
  totalBallots: number;
  totalVotesCast: number;
  suspiciousAttempts: number;
  blockedDuplicates: number;
  lateAttempts: number;
  ipHashesRetained: number;
}
