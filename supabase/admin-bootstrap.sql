-- ==============================================================================
-- Ghori Fashion Designer (GFD) — Administrator Bootstrap Template
-- Run this in Supabase SQL Editor AFTER creating your admin user in
-- Authentication -> Users (Add User).
-- Replace the placeholders below with your real admin email and full name.
-- (This script does NOT create mock contestants or fake vote counts.)
-- ==============================================================================

INSERT INTO admin_users (id, email, full_name, role, is_active)
SELECT
  u.id,
  u.email,
  'GFD Event Administrator',
  'super_admin',
  true
FROM auth.users u
WHERE lower(u.email) = lower('yashir5686@gmail.com')
ON CONFLICT (email) DO UPDATE SET
  id = EXCLUDED.id,
  is_active = true,
  updated_at = NOW();
