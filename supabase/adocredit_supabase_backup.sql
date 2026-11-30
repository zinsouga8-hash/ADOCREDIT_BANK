-- ==============================================================================
-- ADOCREDIT BANK — Script SQL Supabase complet (Schéma + Sauvegarde des données)
-- Exécuter dans Supabase -> SQL Editor
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ------------------------------------------------------------------------------
-- 1. TABLES PRINCIPALES DE LA PLATEFORME
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  code VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_code VARCHAR(32) NOT NULL UNIQUE,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(40) NOT NULL,
  birth_date DATE NOT NULL,
  country VARCHAR(100) NOT NULL,
  address TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  pin_hash TEXT NOT NULL DEFAULT '',
  preferred_currency VARCHAR(8) NOT NULL DEFAULT 'MUR',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(32) NOT NULL DEFAULT 'pending_verification', -- pending_verification | pending_approval | inactive | active | rejected | suspended | disabled
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ NULL,
  kyc_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS kyc_data JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  assigned_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NULL REFERENCES users(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  purpose VARCHAR(40) NOT NULL, -- email_verification | password_reset | transfer_verification
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_email_purpose ON otp_codes(email, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_number VARCHAR(36) NOT NULL UNIQUE,
  iban_sim VARCHAR(44) NOT NULL UNIQUE,
  account_type VARCHAR(32) NOT NULL,          -- checking | savings | secondary | multicurrency
  currency VARCHAR(8) NOT NULL DEFAULT 'MUR',
  label VARCHAR(120) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending_approval', -- pending_approval | inactive | active | rejected | suspended | closed
  security_codes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS security_codes_json JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS account_balances (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  available_balance_cents BIGINT NOT NULL DEFAULT 0 CHECK (available_balance_cents >= 0),
  ledger_balance_cents BIGINT NOT NULL DEFAULT 0 CHECK (ledger_balance_cents >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  card_uid VARCHAR(36) NOT NULL UNIQUE,
  masked_pan_sim VARCHAR(32) NOT NULL,
  card_type VARCHAR(32) NOT NULL,             -- virtual | debit | prepaid | premium
  tier_label VARCHAR(64) NOT NULL,
  holder_name VARCHAR(120) NOT NULL,
  expiry_sim VARCHAR(10) NOT NULL,
  daily_limit_cents BIGINT NOT NULL DEFAULT 15000000,
  monthly_limit_cents BIGINT NOT NULL DEFAULT 60000000,
  status VARCHAR(24) NOT NULL DEFAULT 'pending', -- pending | active | blocked | deactivated | replaced | rejected
  replaced_from_card_id UUID NULL REFERENCES cards(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cards_user ON cards(user_id);
CREATE INDEX IF NOT EXISTS idx_cards_account ON cards(account_id);

CREATE TABLE IF NOT EXISTS beneficiaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  bank_name VARCHAR(140) NOT NULL,
  country VARCHAR(100) NOT NULL,
  account_ref_sim VARCHAR(64) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'MUR',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_beneficiaries_user ON beneficiaries(user_id);

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_account_id UUID NULL REFERENCES accounts(id) ON DELETE SET NULL,
  to_account_id UUID NULL REFERENCES accounts(id) ON DELETE SET NULL,
  beneficiary_id UUID NULL REFERENCES beneficiaries(id) ON DELETE SET NULL,
  card_id UUID NULL REFERENCES cards(id) ON DELETE SET NULL,
  operation_type VARCHAR(40) NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  currency VARCHAR(8) NOT NULL,
  exchange_rate NUMERIC(14, 6) NOT NULL DEFAULT 1.0,
  converted_amount_cents BIGINT NOT NULL CHECK (converted_amount_cents > 0),
  target_currency VARCHAR(8) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'completed', -- pending | processing | completed | rejected | cancelled
  beneficiary_full_name VARCHAR(160) NOT NULL DEFAULT '',
  bank_name VARCHAR(160) NOT NULL DEFAULT '',
  bank_country VARCHAR(100) NOT NULL DEFAULT '',
  iban VARCHAR(64) NOT NULL DEFAULT '',
  account_number VARCHAR(64) NOT NULL DEFAULT '',
  bic_swift VARCHAR(24) NOT NULL DEFAULT '',
  bank_address TEXT NOT NULL DEFAULT '',
  optional_reference VARCHAR(120) NOT NULL DEFAULT '',
  idempotency_key VARCHAR(100) NULL,
  progress_stage VARCHAR(32) NULL,
  pending_reason TEXT NOT NULL DEFAULT '',
  verification_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  review_note TEXT NOT NULL DEFAULT '',
  reversed_by_tx_id UUID NULL REFERENCES transactions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS beneficiary_full_name VARCHAR(160) NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS bank_name VARCHAR(160) NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS bank_country VARCHAR(100) NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS iban VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS account_number VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS bic_swift VARCHAR(24) NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS bank_address TEXT NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS optional_reference VARCHAR(120) NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(100) NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS progress_stage VARCHAR(32) NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS pending_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS verification_data JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_from ON transactions(from_account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_to ON transactions(to_account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_idempotency ON transactions(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS financing_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id UUID NULL REFERENCES accounts(id) ON DELETE SET NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'MUR',
  duration_months INTEGER NOT NULL CHECK (duration_months > 0),
  purpose TEXT NOT NULL,
  employment_info TEXT NOT NULL,
  monthly_income_cents BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'submitted',
  admin_comment TEXT NOT NULL DEFAULT '',
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financing_user ON financing_requests(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(48) NOT NULL,
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  email_sent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_type VARCHAR(48) NOT NULL,
  title VARCHAR(200) NOT NULL,
  reference VARCHAR(64) NOT NULL UNIQUE,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject VARCHAR(200) NOT NULL,
  category VARCHAR(64) NOT NULL,
  message TEXT NOT NULL,
  zoho_forwarded BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  target_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  action_type VARCHAR(80) NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  actor_email VARCHAR(255) NOT NULL DEFAULT '',
  action VARCHAR(100) NOT NULL,
  operation_type VARCHAR(64) NOT NULL,
  outcome VARCHAR(32) NOT NULL,
  ip_address VARCHAR(64) NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(100) PRIMARY KEY,
  value_json JSONB NOT NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------------------------
-- 2. RÔLES ET PERMISSIONS DE RÉFÉRENCE
-- ------------------------------------------------------------------------------
INSERT INTO roles (code, name, description) VALUES
  ('client', 'Client', 'Client standard ADOCREDIT BANK'),
  ('super_admin', 'Super Administrateur', 'Contrôle intégral, approbation des comptes, opérations et sauvegardes'),
  ('admin', 'Administrateur', 'Gestion générale des clients, comptes, cartes, transactions et financements'),
  ('account_manager', 'Gestionnaire de Comptes', 'Création, activation, suspension et régularisation des comptes'),
  ('card_manager', 'Gestionnaire de Cartes', 'Approbation, blocage, déblocage et plafonds des cartes'),
  ('tx_manager', 'Gestionnaire des Transactions', 'Examen, approbation, refus et régularisation des transactions'),
  ('financing_manager', 'Gestionnaire des Financements', 'Analyse, commentaire et décision sur les dossiers de financement'),
  ('auditor', 'Auditeur Lecture Seule', 'Consultation des journaux, statistiques et historiques sans modification')
ON CONFLICT (code) DO NOTHING;

INSERT INTO permissions (code, description) VALUES
  ('admin:dashboard', 'Consulter le tableau de bord administrateur'),
  ('clients:read', 'Consulter les fiches clients'),
  ('clients:write', 'Modifier le statut ou le profil autorisé des clients'),
  ('accounts:read', 'Consulter les comptes bancaires'),
  ('accounts:write', 'Créer, modifier et régulariser les comptes'),
  ('cards:read', 'Consulter toutes les cartes'),
  ('cards:write', 'Approuver, bloquer et modifier les plafonds des cartes'),
  ('transactions:read', 'Consulter toutes les transactions'),
  ('transactions:write', 'Approuver, refuser ou régulariser les transactions'),
  ('financing:read', 'Consulter les demandes de financement'),
  ('financing:write', 'Examiner, commenter et statuer sur les financements'),
  ('audit:read', 'Consulter les journaux d audit et actions admin'),
  ('admins:manage', 'Gérer les paramètres de gouvernance et de sécurité'),
  ('system:backup', 'Exporter les sauvegardes et modifier les paramètres système')
ON CONFLICT (code) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 3. INFRASTRUCTURE DE SAUVEGARDE (SNAPSHOTS DANS SUPABASE)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_backups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  backup_label VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  users_snapshot JSONB NOT NULL,
  accounts_snapshot JSONB NOT NULL,
  cards_snapshot JSONB NOT NULL,
  beneficiaries_snapshot JSONB NOT NULL,
  transactions_snapshot JSONB NOT NULL,
  financing_snapshot JSONB NOT NULL,
  notifications_snapshot JSONB NOT NULL,
  documents_snapshot JSONB NOT NULL,
  support_tickets_snapshot JSONB NOT NULL,
  admin_actions_snapshot JSONB NOT NULL,
  audit_logs_snapshot JSONB NOT NULL,
  settings_snapshot JSONB NOT NULL
);

CREATE OR REPLACE FUNCTION create_adocredit_backup(p_label VARCHAR DEFAULT 'Sauvegarde manuelle')
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_backup_id UUID;
BEGIN
  INSERT INTO platform_backups (
    backup_label,
    users_snapshot,
    accounts_snapshot,
    cards_snapshot,
    beneficiaries_snapshot,
    transactions_snapshot,
    financing_snapshot,
    notifications_snapshot,
    documents_snapshot,
    support_tickets_snapshot,
    admin_actions_snapshot,
    audit_logs_snapshot,
    settings_snapshot
  )
  SELECT
    p_label,
    COALESCE((SELECT jsonb_agg(to_jsonb(u) - 'password_hash' - 'pin_hash') FROM users u), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(a) || jsonb_build_object('available_balance_cents', ab.available_balance_cents, 'ledger_balance_cents', ab.ledger_balance_cents))
              FROM accounts a LEFT JOIN account_balances ab ON ab.account_id = a.id), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(c)) FROM cards c), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(b)) FROM beneficiaries b), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(t)) FROM transactions t), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(f)) FROM financing_requests f), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(n)) FROM notifications n), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM documents d), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(st)) FROM support_tickets st), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(aa)) FROM admin_actions aa), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(al)) FROM audit_logs al), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(ss)) FROM system_settings ss), '[]'::jsonb)
  RETURNING id INTO v_backup_id;

  RETURN v_backup_id;
END;
$$;

-- Exécuter un instantané immédiat de sauvegarde dans Supabase :
SELECT create_adocredit_backup('Sauvegarde initiale ADOCREDIT BANK');
