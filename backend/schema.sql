CREATE TABLE IF NOT EXISTS accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issuer text NOT NULL,
  subject text NOT NULL,
  email text NOT NULL,
  UNIQUE (issuer, subject)
);
CREATE TABLE IF NOT EXISTS login_attempts (
  browser_hash text PRIMARY KEY,
  state text NOT NULL,
  verifier text NOT NULL,
  nonce text NOT NULL,
  expires timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  expires timestamptz NOT NULL DEFAULT now() + interval '8 hours'
);
CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  data jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS project_members (
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  role text NOT NULL CONSTRAINT project_members_role_check_v2 CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
  PRIMARY KEY (project_id, account_id)
);
CREATE INDEX IF NOT EXISTS membership_by_account ON project_members(account_id, project_id);
CREATE TABLE IF NOT EXISTS invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CONSTRAINT invitations_role_check_v2 CHECK (role IN ('admin', 'editor', 'viewer')),
  expires timestamptz NOT NULL DEFAULT now() + interval '7 days',
  UNIQUE (project_id, email)
);
-- Replace the original constraints once on existing databases.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'project_members'::regclass AND conname = 'project_members_role_check') THEN
    ALTER TABLE project_members
      DROP CONSTRAINT project_members_role_check,
      ADD CONSTRAINT project_members_role_check_v2 CHECK (role IN ('owner', 'admin', 'editor', 'viewer'));
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'invitations'::regclass AND conname = 'invitations_role_check') THEN
    ALTER TABLE invitations
      DROP CONSTRAINT invitations_role_check,
      ADD CONSTRAINT invitations_role_check_v2 CHECK (role IN ('admin', 'editor', 'viewer'));
  END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS invitation_by_email ON invitations(email);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE INDEX IF NOT EXISTS login_attempt_expiry ON login_attempts(expires);
CREATE TABLE IF NOT EXISTS process_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
  name text NOT NULL,
  phases jsonb NOT NULL,
  UNIQUE (account_id, name)
);
