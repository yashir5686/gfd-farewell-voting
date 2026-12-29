-- ==============================================================================
-- Ghori Fashion Designer (GFD) — Farewell Event & Fashion Show Voting Platform
-- Complete PostgreSQL Schema (Supabase PostgreSQL 15+ & PGlite Compatible)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. Core Tables
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS admin_users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) BETWEEN 1 AND 120),
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin')),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Link admin_users.id to Supabase auth.users(id) when running inside Supabase
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'auth' AND table_name = 'users'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'fk_admin_users_auth_users'
    ) THEN
      ALTER TABLE admin_users
        ADD CONSTRAINT fk_admin_users_auth_users
        FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS event_settings (
  id INT PRIMARY KEY CHECK (id = 1),
  brand_name TEXT NOT NULL DEFAULT 'Ghori Fashion Designer',
  event_title TEXT NOT NULL DEFAULT 'Farewell Event & Fashion Show',
  welcome_message TEXT NOT NULL DEFAULT 'Welcome to an evening of couture, craft, and celebration. Scan, admire the runway, and cast your official audience vote for the standout designs of our Farewell Showcase.',
  logo_url TEXT,
  logo_storage_path TEXT,
  public_base_url TEXT,
  updated_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO event_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS voting_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_number INT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT 'Farewell Fashion Show Voting',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'stopped', 'closed', 'archived')),
  duration_seconds INT NOT NULL DEFAULT 300 CHECK (duration_seconds BETWEEN 30 AND 86400),
  started_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  stopped_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  results_status TEXT NOT NULL DEFAULT 'hidden' CHECK (results_status IN ('hidden', 'approved', 'published', 'unpublished')),
  approved_at TIMESTAMPTZ,
  approved_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  published_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  show_vote_counts_public BOOLEAN NOT NULL DEFAULT false,
  min_votes INT NOT NULL DEFAULT 2 CHECK (min_votes >= 1),
  max_votes INT NOT NULL DEFAULT 3 CHECK (max_votes >= min_votes),
  strict_fingerprint_mode BOOLEAN NOT NULL DEFAULT false,
  has_ever_started BOOLEAN NOT NULL DEFAULT false,
  is_current BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_single_current_session
  ON voting_sessions (is_current)
  WHERE is_current = true;

-- Ensure one default draft voting session exists on initial install (no mock contestants or votes!)
INSERT INTO voting_sessions (session_number, title, status, duration_seconds, is_current)
VALUES (1, 'Farewell Event & Fashion Show', 'draft', 300, true)
ON CONFLICT (session_number) DO NOTHING;

CREATE TABLE IF NOT EXISTS contestants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  subtitle TEXT CHECK (subtitle IS NULL OR char_length(subtitle) <= 180),
  bio TEXT CHECK (bio IS NULL OR char_length(bio) <= 600),
  photo_url TEXT,
  photo_storage_path TEXT,
  display_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contestants_order
  ON contestants (is_active, display_order ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS voter_identifiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES voting_sessions(id) ON DELETE CASCADE,
  cookie_token_hash TEXT NOT NULL,
  device_token_hash TEXT,
  browser_fingerprint_hash TEXT,
  ip_hash TEXT,
  ip_expires_at TIMESTAMPTZ,
  user_agent_hash TEXT,
  risk_score INT NOT NULL DEFAULT 0,
  risk_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_voted BOOLEAN NOT NULL DEFAULT false,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, cookie_token_hash)
);

CREATE INDEX IF NOT EXISTS idx_voter_identifiers_device
  ON voter_identifiers (session_id, device_token_hash)
  WHERE device_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_voter_identifiers_fp_ip
  ON voter_identifiers (session_id, browser_fingerprint_hash, ip_hash)
  WHERE browser_fingerprint_hash IS NOT NULL AND ip_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_voter_identifiers_ip_expiry
  ON voter_identifiers (ip_expires_at)
  WHERE ip_hash IS NOT NULL AND ip_expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS ballots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES voting_sessions(id) ON DELETE CASCADE,
  voter_id UUID NOT NULL REFERENCES voter_identifiers(id) ON DELETE RESTRICT,
  cookie_token_hash TEXT NOT NULL,
  device_token_hash TEXT,
  browser_fingerprint_hash TEXT,
  ip_hash TEXT,
  user_agent_hash TEXT,
  vote_count INT NOT NULL CHECK (vote_count >= 1 AND vote_count <= 10),
  receipt_code TEXT NOT NULL UNIQUE,
  risk_score INT NOT NULL DEFAULT 0,
  risk_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  ip_expires_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, voter_id),
  UNIQUE (session_id, cookie_token_hash)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ballots_unique_device
  ON ballots (session_id, device_token_hash)
  WHERE device_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ballots_session_submitted
  ON ballots (session_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_ballots_ip_submitted
  ON ballots (session_id, ip_hash, submitted_at DESC)
  WHERE ip_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ballots_fp_ip_ua
  ON ballots (session_id, browser_fingerprint_hash, ip_hash, user_agent_hash)
  WHERE browser_fingerprint_hash IS NOT NULL AND ip_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES voting_sessions(id) ON DELETE CASCADE,
  ballot_id UUID NOT NULL REFERENCES ballots(id) ON DELETE CASCADE,
  voter_id UUID NOT NULL REFERENCES voter_identifiers(id) ON DELETE RESTRICT,
  contestant_id UUID NOT NULL REFERENCES contestants(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ballot_id, contestant_id),
  UNIQUE (session_id, voter_id, contestant_id)
);

CREATE INDEX IF NOT EXISTS idx_votes_session_contestant
  ON votes (session_id, contestant_id);

CREATE TABLE IF NOT EXISTS actual_vote_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES voting_sessions(id) ON DELETE CASCADE,
  contestant_id UUID NOT NULL REFERENCES contestants(id) ON DELETE RESTRICT,
  actual_votes INT NOT NULL CHECK (actual_votes >= 0),
  natural_rank INT NOT NULL CHECK (natural_rank >= 1),
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, contestant_id)
);

CREATE TABLE IF NOT EXISTS published_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES voting_sessions(id) ON DELETE CASCADE,
  contestant_id UUID NOT NULL REFERENCES contestants(id) ON DELETE RESTRICT,
  official_rank INT CHECK (official_rank IS NULL OR official_rank >= 1),
  award_label TEXT CHECK (award_label IS NULL OR char_length(award_label) <= 80),
  is_excluded BOOLEAN NOT NULL DEFAULT false,
  is_visible_public BOOLEAN NOT NULL DEFAULT true,
  actual_votes_at_publish INT,
  override_reason TEXT CHECK (override_reason IS NULL OR char_length(override_reason) <= 500),
  updated_by UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, contestant_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_official_rank
  ON published_results (session_id, official_rank)
  WHERE official_rank IS NOT NULL AND is_excluded = false;

CREATE TABLE IF NOT EXISTS vote_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID REFERENCES voting_sessions(id) ON DELETE CASCADE,
  voter_id UUID REFERENCES voter_identifiers(id) ON DELETE SET NULL,
  cookie_token_hash TEXT,
  device_token_hash TEXT,
  browser_fingerprint_hash TEXT,
  ip_hash TEXT,
  attempt_type TEXT NOT NULL CHECK (attempt_type IN (
    'accepted',
    'duplicate_cookie',
    'duplicate_device_token',
    'duplicate_fingerprint_signal',
    'high_ip_velocity',
    'late_submission',
    'voting_inactive',
    'invalid_ballot',
    'rate_limited'
  )),
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'high')),
  reason TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vote_attempts_session_created
  ON vote_attempts (session_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vote_attempts_severity
  ON vote_attempts (session_id, severity, created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hit_count INT NOT NULL DEFAULT 1,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_expires
  ON rate_limits (expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES admin_users(id) ON DELETE SET NULL,
  admin_email TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  previous_value JSONB,
  new_value JSONB,
  reason TEXT,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created
  ON audit_logs (created_at DESC);

-- ------------------------------------------------------------------------------
-- 2. Immutability Triggers (Protect votes, ballots, and audit logs)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

CREATE OR REPLACE FUNCTION prevent_vote_ballot_update()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Only allow nulling expired IP hashes on ballots; never alter vote counts or ownership
    IF TG_TABLE_NAME = 'ballots'
       AND current_setting('gfd.allow_ip_purge', true) = 'true'
       AND NEW.session_id = OLD.session_id
       AND NEW.voter_id = OLD.voter_id
       AND NEW.cookie_token_hash = OLD.cookie_token_hash
       AND NEW.vote_count = OLD.vote_count
       AND NEW.receipt_code = OLD.receipt_code
       AND NEW.submitted_at = OLD.submitted_at THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION '% records are immutable and cannot be updated', TG_TABLE_NAME;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF current_setting('gfd.allow_session_reset', true) = 'true' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION '% records cannot be deleted outside an authorized session reset', TG_TABLE_NAME;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ballots_immutable ON ballots;
CREATE TRIGGER trg_ballots_immutable
  BEFORE UPDATE OR DELETE ON ballots
  FOR EACH ROW EXECUTE FUNCTION prevent_vote_ballot_update();

DROP TRIGGER IF EXISTS trg_votes_immutable ON votes;
CREATE TRIGGER trg_votes_immutable
  BEFORE UPDATE OR DELETE ON votes
  FOR EACH ROW EXECUTE FUNCTION prevent_vote_ballot_update();

-- ------------------------------------------------------------------------------
-- 3. Authoritative Live Actual Vote Totals View
-- ------------------------------------------------------------------------------

CREATE OR REPLACE VIEW actual_vote_totals AS
SELECT
  s.id AS session_id,
  c.id AS contestant_id,
  c.name AS contestant_name,
  c.subtitle AS contestant_subtitle,
  c.photo_url,
  c.display_order,
  c.is_active,
  COUNT(v.id)::INT AS actual_votes,
  RANK() OVER (
    PARTITION BY s.id
    ORDER BY COUNT(v.id) DESC, c.display_order ASC, c.created_at ASC
  )::INT AS natural_rank,
  CASE
    WHEN SUM(COUNT(v.id)) OVER (PARTITION BY s.id) > 0
      THEN ROUND((COUNT(v.id)::NUMERIC * 100.0) / SUM(COUNT(v.id)) OVER (PARTITION BY s.id), 2)
    ELSE 0::NUMERIC
  END AS vote_percentage
FROM voting_sessions s
CROSS JOIN contestants c
LEFT JOIN votes v
  ON v.session_id = s.id AND v.contestant_id = c.id
GROUP BY s.id, c.id, c.name, c.subtitle, c.photo_url, c.display_order, c.is_active, c.created_at;

-- ------------------------------------------------------------------------------
-- 4. Atomic Server-Clock RPC Functions
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION refresh_actual_vote_snapshot(p_session_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  DELETE FROM actual_vote_snapshots WHERE session_id = p_session_id;

  INSERT INTO actual_vote_snapshots (session_id, contestant_id, actual_votes, natural_rank, snapshot_at)
  SELECT
    p_session_id,
    c.id,
    COUNT(v.id)::INT AS actual_votes,
    RANK() OVER (ORDER BY COUNT(v.id) DESC, c.display_order ASC, c.created_at ASC)::INT AS natural_rank,
    NOW()
  FROM contestants c
  LEFT JOIN votes v
    ON v.session_id = p_session_id AND v.contestant_id = c.id
  GROUP BY c.id, c.display_order, c.created_at;
END;
$$;

CREATE OR REPLACE FUNCTION close_expired_sessions()
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_rec RECORD;
  v_count INT := 0;
BEGIN
  FOR v_rec IN
    SELECT id, ends_at
    FROM voting_sessions
    WHERE status = 'active'
      AND ends_at IS NOT NULL
      AND NOW() >= ends_at
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE voting_sessions
    SET
      status = 'closed',
      closed_at = COALESCE(closed_at, v_rec.ends_at),
      updated_at = NOW()
    WHERE id = v_rec.id;

    PERFORM refresh_actual_vote_snapshot(v_rec.id);
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION check_rate_limit(
  p_bucket_key TEXT,
  p_max_hits INT,
  p_window_seconds INT
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_row rate_limits%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_new_expiry TIMESTAMPTZ := v_now + make_interval(secs => p_window_seconds);
BEGIN
  INSERT INTO rate_limits (bucket_key, window_start, hit_count, expires_at)
  VALUES (p_bucket_key, v_now, 1, v_new_expiry)
  ON CONFLICT (bucket_key) DO UPDATE SET
    window_start = CASE
      WHEN rate_limits.expires_at <= v_now THEN v_now
      ELSE rate_limits.window_start
    END,
    hit_count = CASE
      WHEN rate_limits.expires_at <= v_now THEN 1
      ELSE rate_limits.hit_count + 1
    END,
    expires_at = CASE
      WHEN rate_limits.expires_at <= v_now THEN v_new_expiry
      ELSE rate_limits.expires_at
    END
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'allowed', v_row.hit_count <= p_max_hits,
    'hits', v_row.hit_count,
    'remaining', GREATEST(0, p_max_hits - v_row.hit_count),
    'resetAt', v_row.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION purge_expired_ip_hashes()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_voters INT := 0;
  v_ballots INT := 0;
  v_attempts INT := 0;
  v_rates INT := 0;
BEGIN
  PERFORM set_config('gfd.allow_ip_purge', 'true', true);

  UPDATE voter_identifiers
  SET ip_hash = NULL, ip_expires_at = NULL
  WHERE ip_hash IS NOT NULL AND ip_expires_at IS NOT NULL AND ip_expires_at <= NOW();
  GET DIAGNOSTICS v_voters = ROW_COUNT;

  UPDATE ballots
  SET ip_hash = NULL, ip_expires_at = NULL
  WHERE ip_hash IS NOT NULL AND ip_expires_at IS NOT NULL AND ip_expires_at <= NOW();
  GET DIAGNOSTICS v_ballots = ROW_COUNT;

  UPDATE vote_attempts
  SET ip_hash = NULL, ip_expires_at = NULL
  WHERE ip_hash IS NOT NULL AND ip_expires_at IS NOT NULL AND ip_expires_at <= NOW();
  GET DIAGNOSTICS v_attempts = ROW_COUNT;

  DELETE FROM rate_limits WHERE expires_at <= NOW();
  GET DIAGNOSTICS v_rates = ROW_COUNT;

  RETURN jsonb_build_object(
    'votersPurged', v_voters,
    'ballotsPurged', v_ballots,
    'attemptsPurged', v_attempts,
    'rateLimitsDeleted', v_rates
  );
END;
$$;

CREATE OR REPLACE FUNCTION cast_ballot_atomic(
  p_session_id UUID,
  p_cookie_token_hash TEXT,
  p_device_token_hash TEXT,
  p_browser_fingerprint_hash TEXT,
  p_ip_hash TEXT,
  p_user_agent_hash TEXT,
  p_contestant_ids UUID[],
  p_receipt_code TEXT,
  p_ip_retention_hours INT DEFAULT 48
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_session voting_sessions%ROWTYPE;
  v_voter voter_identifiers%ROWTYPE;
  v_ballot_id UUID;
  v_now TIMESTAMPTZ := NOW();
  v_ip_expiry TIMESTAMPTZ := v_now + make_interval(hours => GREATEST(1, p_ip_retention_hours));
  v_input_count INT;
  v_distinct_count INT;
  v_valid_active_count INT;
  v_existing_ballot RECORD;
  v_fp_match_count INT := 0;
  v_ip_velocity_count INT := 0;
  v_risk_score INT := 0;
  v_risk_flags JSONB := '[]'::jsonb;
  v_cid UUID;
BEGIN
  -- 1. Lock the voting session row to serialize state checks against stop/expire/reset
  SELECT * INTO v_session
  FROM voting_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'SESSION_NOT_FOUND',
      'message', 'No active voting session was found.',
      'serverNow', v_now
    );
  END IF;

  -- 2. Enforce server clock expiration
  IF v_session.status = 'active' AND v_session.ends_at IS NOT NULL AND v_now >= v_session.ends_at THEN
    UPDATE voting_sessions
    SET status = 'closed', closed_at = v_session.ends_at, updated_at = v_now
    WHERE id = v_session.id;

    PERFORM refresh_actual_vote_snapshot(v_session.id);

    INSERT INTO vote_attempts (
      session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
      ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
    ) VALUES (
      v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
      p_ip_hash, 'late_submission', 'warning',
      'Ballot rejected because voting timer expired on server.',
      jsonb_build_object('endsAt', v_session.ends_at, 'serverNow', v_now),
      v_ip_expiry
    );

    RETURN jsonb_build_object(
      'ok', false,
      'code', 'VOTING_EXPIRED',
      'message', 'Voting time has expired. Your ballot could not be accepted.',
      'serverNow', v_now,
      'endsAt', v_session.ends_at
    );
  END IF;

  -- 3. Require active status
  IF v_session.status <> 'active' THEN
    INSERT INTO vote_attempts (
      session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
      ip_hash, attempt_type, severity, reason, ip_expires_at
    ) VALUES (
      v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
      p_ip_hash, 'voting_inactive', 'info',
      'Ballot rejected because voting status is ' || v_session.status,
      v_ip_expiry
    );

    RETURN jsonb_build_object(
      'ok', false,
      'code', 'VOTING_NOT_ACTIVE',
      'message', CASE
        WHEN v_session.status = 'draft' THEN 'Voting has not started yet.'
        ELSE 'Voting is currently closed.'
      END,
      'status', v_session.status,
      'serverNow', v_now
    );
  END IF;

  -- 4. Validate ballot vote counts & no duplicate contestants
  v_input_count := COALESCE(array_length(p_contestant_ids, 1), 0);
  SELECT COUNT(DISTINCT x)::INT INTO v_distinct_count
  FROM unnest(COALESCE(p_contestant_ids, ARRAY[]::UUID[])) AS x
  WHERE x IS NOT NULL;

  IF v_input_count <> v_distinct_count THEN
    INSERT INTO vote_attempts (
      session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
      ip_hash, attempt_type, severity, reason, ip_expires_at
    ) VALUES (
      v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
      p_ip_hash, 'invalid_ballot', 'warning',
      'Duplicate contestant detected inside submitted ballot.',
      v_ip_expiry
    );

    RETURN jsonb_build_object(
      'ok', false,
      'code', 'DUPLICATE_CONTESTANT',
      'message', 'You can vote for each contestant only once.',
      'serverNow', v_now
    );
  END IF;

  IF v_distinct_count < v_session.min_votes OR v_distinct_count > v_session.max_votes THEN
    INSERT INTO vote_attempts (
      session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
      ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
    ) VALUES (
      v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
      p_ip_hash, 'invalid_ballot', 'info',
      'Vote count outside allowed range.',
      jsonb_build_object('count', v_distinct_count, 'min', v_session.min_votes, 'max', v_session.max_votes),
      v_ip_expiry
    );

    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INVALID_VOTE_COUNT',
      'message', format('Please select between %s and %s different contestants.', v_session.min_votes, v_session.max_votes),
      'serverNow', v_now
    );
  END IF;

  -- 5. Verify every contestant exists and is active
  SELECT COUNT(*)::INT INTO v_valid_active_count
  FROM contestants
  WHERE id = ANY(p_contestant_ids) AND is_active = true;

  IF v_valid_active_count <> v_distinct_count THEN
    INSERT INTO vote_attempts (
      session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
      ip_hash, attempt_type, severity, reason, ip_expires_at
    ) VALUES (
      v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
      p_ip_hash, 'invalid_ballot', 'warning',
      'Ballot referenced missing or inactive contestant.',
      v_ip_expiry
    );

    RETURN jsonb_build_object(
      'ok', false,
      'code', 'INVALID_CONTESTANT',
      'message', 'One or more selected contestants are unavailable. Please refresh and try again.',
      'serverNow', v_now
    );
  END IF;

  -- 6. Layer A: Check existing ballot by signed HTTP-only cookie hash
  SELECT id, receipt_code, submitted_at INTO v_existing_ballot
  FROM ballots
  WHERE session_id = v_session.id AND cookie_token_hash = p_cookie_token_hash
  LIMIT 1;

  IF FOUND THEN
    INSERT INTO vote_attempts (
      session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
      ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
    ) VALUES (
      v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
      p_ip_hash, 'duplicate_cookie', 'warning',
      'Repeat ballot blocked by signed voter cookie.',
      jsonb_build_object('originalReceipt', v_existing_ballot.receipt_code),
      v_ip_expiry
    );

    RETURN jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_VOTED',
      'message', 'A ballot has already been submitted from this browser.',
      'receiptCode', v_existing_ballot.receipt_code,
      'submittedAt', v_existing_ballot.submitted_at,
      'serverNow', v_now
    );
  END IF;

  -- 7. Layer B: Check existing ballot by persistent device token hash (localStorage + IndexedDB backup)
  IF p_device_token_hash IS NOT NULL AND p_device_token_hash <> '' THEN
    SELECT id, receipt_code, submitted_at INTO v_existing_ballot
    FROM ballots
    WHERE session_id = v_session.id AND device_token_hash = p_device_token_hash
    LIMIT 1;

    IF FOUND THEN
      INSERT INTO vote_attempts (
        session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
        ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
      ) VALUES (
        v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
        p_ip_hash, 'duplicate_device_token', 'high',
        'Repeat ballot blocked by persistent device identifier (cookie cleared or switched).',
        jsonb_build_object('originalReceipt', v_existing_ballot.receipt_code),
        v_ip_expiry
      );

      RETURN jsonb_build_object(
        'ok', false,
        'code', 'ALREADY_VOTED',
        'message', 'A ballot has already been submitted from this device.',
        'receiptCode', v_existing_ballot.receipt_code,
        'submittedAt', v_existing_ballot.submitted_at,
        'serverNow', v_now
      );
    END IF;
  END IF;

  -- 8. Layer C: Fingerprint + IP + UA heuristic (shared Wi-Fi aware!)
  IF p_browser_fingerprint_hash IS NOT NULL AND p_browser_fingerprint_hash <> '' AND p_ip_hash IS NOT NULL THEN
    SELECT COUNT(*)::INT INTO v_fp_match_count
    FROM ballots
    WHERE session_id = v_session.id
      AND browser_fingerprint_hash = p_browser_fingerprint_hash
      AND ip_hash = p_ip_hash
      AND user_agent_hash IS NOT DISTINCT FROM p_user_agent_hash;

    IF v_fp_match_count > 0 THEN
      v_risk_score := v_risk_score + 60;
      v_risk_flags := v_risk_flags || jsonb_build_array('shared_fingerprint_ip_ua');

      IF v_session.strict_fingerprint_mode THEN
        INSERT INTO vote_attempts (
          session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
          ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
        ) VALUES (
          v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
          p_ip_hash, 'duplicate_fingerprint_signal', 'high',
          'Blocked by strict fingerprint mode (matching browser fingerprint, IP, and UA already voted).',
          jsonb_build_object('priorMatches', v_fp_match_count),
          v_ip_expiry
        );

        RETURN jsonb_build_object(
          'ok', false,
          'code', 'POSSIBLE_DUPLICATE_BLOCKED',
          'message', 'Strict duplicate protection detected a matching device signature on this network. Please contact an event administrator if you have not voted yet.',
          'serverNow', v_now
        );
      ELSE
        -- Balanced venue Wi-Fi mode: flag suspicious match for admin review without falsely blocking identical phones
        INSERT INTO vote_attempts (
          session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
          ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
        ) VALUES (
          v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
          p_ip_hash, 'duplicate_fingerprint_signal', 'warning',
          'Same browser fingerprint, IP, and UA matched an existing ballot (flagged, allowed in balanced Wi-Fi mode).',
          jsonb_build_object('priorMatches', v_fp_match_count),
          v_ip_expiry
        );
      END IF;
    END IF;
  END IF;

  -- 9. Layer D: Check IP submission velocity (audit signal; never hard-blocks normal event tables)
  IF p_ip_hash IS NOT NULL THEN
    SELECT COUNT(*)::INT INTO v_ip_velocity_count
    FROM ballots
    WHERE session_id = v_session.id
      AND ip_hash = p_ip_hash
      AND submitted_at >= (v_now - INTERVAL '2 minutes');

    IF v_ip_velocity_count >= 15 THEN
      v_risk_score := v_risk_score + 25;
      v_risk_flags := v_risk_flags || jsonb_build_array('high_ip_velocity');

      INSERT INTO vote_attempts (
        session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
        ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
      ) VALUES (
        v_session.id, p_cookie_token_hash, p_device_token_hash, p_browser_fingerprint_hash,
        p_ip_hash, 'high_ip_velocity', 'warning',
        'High ballot submission velocity from the same hashed network IP within 2 minutes.',
        jsonb_build_object('recentBallotsFromIp', v_ip_velocity_count),
        v_ip_expiry
      );
    END IF;
  END IF;

  -- 10. Upsert & lock voter_identifiers row
  INSERT INTO voter_identifiers (
    session_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
    ip_hash, ip_expires_at, user_agent_hash, risk_score, risk_flags, has_voted, first_seen_at, last_seen_at
  ) VALUES (
    v_session.id, p_cookie_token_hash, NULLIF(p_device_token_hash, ''), NULLIF(p_browser_fingerprint_hash, ''),
    p_ip_hash, CASE WHEN p_ip_hash IS NOT NULL THEN v_ip_expiry ELSE NULL END,
    p_user_agent_hash, v_risk_score, v_risk_flags, false, v_now, v_now
  )
  ON CONFLICT (session_id, cookie_token_hash) DO UPDATE SET
    device_token_hash = COALESCE(NULLIF(EXCLUDED.device_token_hash, ''), voter_identifiers.device_token_hash),
    browser_fingerprint_hash = COALESCE(NULLIF(EXCLUDED.browser_fingerprint_hash, ''), voter_identifiers.browser_fingerprint_hash),
    ip_hash = COALESCE(EXCLUDED.ip_hash, voter_identifiers.ip_hash),
    ip_expires_at = COALESCE(EXCLUDED.ip_expires_at, voter_identifiers.ip_expires_at),
    user_agent_hash = COALESCE(EXCLUDED.user_agent_hash, voter_identifiers.user_agent_hash),
    last_seen_at = v_now
  RETURNING * INTO v_voter;

  -- Re-lock explicitly and verify
  SELECT * INTO v_voter
  FROM voter_identifiers
  WHERE id = v_voter.id
  FOR UPDATE;

  IF v_voter.has_voted THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_VOTED',
      'message', 'A ballot has already been submitted for this voter identifier.',
      'serverNow', v_now
    );
  END IF;

  -- 11. Atomic insert into ballots + votes with race-condition constraint trap
  BEGIN
    INSERT INTO ballots (
      session_id, voter_id, cookie_token_hash, device_token_hash,
      browser_fingerprint_hash, ip_hash, user_agent_hash, vote_count,
      receipt_code, risk_score, risk_flags, ip_expires_at, submitted_at
    ) VALUES (
      v_session.id, v_voter.id, p_cookie_token_hash, NULLIF(p_device_token_hash, ''),
      NULLIF(p_browser_fingerprint_hash, ''), p_ip_hash, p_user_agent_hash, v_distinct_count,
      p_receipt_code, v_risk_score, v_risk_flags,
      CASE WHEN p_ip_hash IS NOT NULL THEN v_ip_expiry ELSE NULL END,
      v_now
    )
    RETURNING id INTO v_ballot_id;

    FOREACH v_cid IN ARRAY p_contestant_ids LOOP
      INSERT INTO votes (session_id, ballot_id, voter_id, contestant_id, created_at)
      VALUES (v_session.id, v_ballot_id, v_voter.id, v_cid, v_now);
    END LOOP;

    UPDATE voter_identifiers
    SET
      has_voted = true,
      risk_score = GREATEST(risk_score, v_risk_score),
      risk_flags = v_risk_flags,
      last_seen_at = v_now
    WHERE id = v_voter.id;

    INSERT INTO vote_attempts (
      session_id, voter_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
      ip_hash, attempt_type, severity, reason, metadata, ip_expires_at
    ) VALUES (
      v_session.id, v_voter.id, p_cookie_token_hash, NULLIF(p_device_token_hash, ''),
      NULLIF(p_browser_fingerprint_hash, ''), p_ip_hash, 'accepted', 'info',
      'Ballot recorded successfully.',
      jsonb_build_object('ballotId', v_ballot_id, 'receiptCode', p_receipt_code, 'voteCount', v_distinct_count, 'riskFlags', v_risk_flags),
      CASE WHEN p_ip_hash IS NOT NULL THEN v_ip_expiry ELSE NULL END
    );

  EXCEPTION WHEN unique_violation THEN
    INSERT INTO vote_attempts (
      session_id, voter_id, cookie_token_hash, device_token_hash, browser_fingerprint_hash,
      ip_hash, attempt_type, severity, reason, ip_expires_at
    ) VALUES (
      v_session.id, v_voter.id, p_cookie_token_hash, NULLIF(p_device_token_hash, ''),
      NULLIF(p_browser_fingerprint_hash, ''), p_ip_hash, 'duplicate_cookie', 'high',
      'Concurrent duplicate ballot blocked by database unique constraint.',
      CASE WHEN p_ip_hash IS NOT NULL THEN v_ip_expiry ELSE NULL END
    );

    RETURN jsonb_build_object(
      'ok', false,
      'code', 'ALREADY_VOTED',
      'message', 'A ballot has already been submitted from this browser or device.',
      'serverNow', v_now
    );
  END;

  RETURN jsonb_build_object(
    'ok', true,
    'code', 'BALLOT_SUBMITTED',
    'message', 'Your votes have been recorded. Thank you for voting!',
    'ballotId', v_ballot_id,
    'receiptCode', p_receipt_code,
    'voteCount', v_distinct_count,
    'submittedAt', v_now,
    'serverNow', v_now,
    'riskFlags', v_risk_flags
  );
END;
$$;

CREATE OR REPLACE FUNCTION reset_voting_session(
  p_session_id UUID,
  p_admin_id UUID,
  p_admin_email TEXT,
  p_reason TEXT,
  p_ip_hash TEXT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_session voting_sessions%ROWTYPE;
  v_prev_ballots INT;
  v_prev_votes INT;
  v_prev_voters INT;
BEGIN
  SELECT * INTO v_session FROM voting_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Voting session not found.');
  END IF;

  SELECT COUNT(*)::INT INTO v_prev_ballots FROM ballots WHERE session_id = p_session_id;
  SELECT COUNT(*)::INT INTO v_prev_votes FROM votes WHERE session_id = p_session_id;
  SELECT COUNT(*)::INT INTO v_prev_voters FROM voter_identifiers WHERE session_id = p_session_id;

  PERFORM set_config('gfd.allow_session_reset', 'true', true);

  DELETE FROM votes WHERE session_id = p_session_id;
  DELETE FROM ballots WHERE session_id = p_session_id;
  DELETE FROM voter_identifiers WHERE session_id = p_session_id;
  DELETE FROM actual_vote_snapshots WHERE session_id = p_session_id;
  DELETE FROM published_results WHERE session_id = p_session_id;
  DELETE FROM vote_attempts WHERE session_id = p_session_id;

  UPDATE voting_sessions
  SET
    status = 'draft',
    started_at = NULL,
    ends_at = NULL,
    stopped_at = NULL,
    closed_at = NULL,
    results_status = 'hidden',
    approved_at = NULL,
    approved_by = NULL,
    published_at = NULL,
    published_by = NULL,
    has_ever_started = false,
    updated_at = NOW()
  WHERE id = p_session_id;

  INSERT INTO audit_logs (
    admin_id, admin_email, action, entity_type, entity_id,
    previous_value, new_value, reason, ip_hash
  ) VALUES (
    p_admin_id, p_admin_email, 'session.reset', 'voting_session', p_session_id::TEXT,
    jsonb_build_object(
      'status', v_session.status,
      'results_status', v_session.results_status,
      'ballots_deleted', v_prev_ballots,
      'votes_deleted', v_prev_votes,
      'voters_deleted', v_prev_voters
    ),
    jsonb_build_object('status', 'draft', 'results_status', 'hidden'),
    COALESCE(NULLIF(trim(p_reason), ''), 'Admin confirmed full voting session reset.'),
    p_ip_hash
  );

  RETURN jsonb_build_object(
    'ok', true,
    'ballotsDeleted', v_prev_ballots,
    'votesDeleted', v_prev_votes,
    'votersDeleted', v_prev_voters
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Row Level Security (RLS) — Default Deny + Explicit Public Read Policies
-- ------------------------------------------------------------------------------

ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE voting_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE contestants ENABLE ROW LEVEL SECURITY;
ALTER TABLE voter_identifiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE actual_vote_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE published_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE vote_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Note: Next.js API routes use SUPABASE_SERVICE_ROLE_KEY strictly on the server
-- (which bypasses RLS). Anonymous/client browser Supabase connections can ONLY
-- read non-sensitive public tables needed for Supabase Realtime sync.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    DROP POLICY IF EXISTS public_read_event_settings ON event_settings;
    CREATE POLICY public_read_event_settings ON event_settings
      FOR SELECT TO anon, authenticated USING (true);

    DROP POLICY IF EXISTS public_read_current_session ON voting_sessions;
    CREATE POLICY public_read_current_session ON voting_sessions
      FOR SELECT TO anon, authenticated USING (is_current = true);

    DROP POLICY IF EXISTS public_read_active_contestants ON contestants;
    CREATE POLICY public_read_active_contestants ON contestants
      FOR SELECT TO anon, authenticated USING (is_active = true);

    -- Prevent anon/authenticated from invoking privileged SECURITY DEFINER RPCs directly
    REVOKE ALL ON FUNCTION close_expired_sessions() FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION refresh_actual_vote_snapshot(UUID) FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION cast_ballot_atomic(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[], TEXT, INT) FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION check_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION purge_expired_ip_hashes() FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION reset_voting_session(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      GRANT EXECUTE ON FUNCTION close_expired_sessions() TO service_role;
      GRANT EXECUTE ON FUNCTION refresh_actual_vote_snapshot(UUID) TO service_role;
      GRANT EXECUTE ON FUNCTION cast_ballot_atomic(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[], TEXT, INT) TO service_role;
      GRANT EXECUTE ON FUNCTION check_rate_limit(TEXT, INT, INT) TO service_role;
      GRANT EXECUTE ON FUNCTION purge_expired_ip_hashes() TO service_role;
      GRANT EXECUTE ON FUNCTION reset_voting_session(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
    END IF;
  END IF;

  -- Enable Supabase Realtime on safe public status tables
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND tablename = 'voting_sessions'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE voting_sessions;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND tablename = 'contestants'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE contestants;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND tablename = 'event_settings'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE event_settings;
    END IF;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 6. Supabase Storage Buckets (contestant-photos & brand-assets)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('contestant-photos', 'contestant-photos', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
      ('brand-assets', 'brand-assets', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'])
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
