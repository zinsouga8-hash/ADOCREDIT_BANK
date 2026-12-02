-- ==============================================================================
-- ADOCREDIT BANK — Schéma PostgreSQL complet (Supabase PostgreSQL)
-- Environnement de simulation bancaire (aucune donnée bancaire réelle)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. RÔLES ET PERMISSIONS (RBAC)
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

-- 2. UTILISATEURS & SESSIONS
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
  preferred_currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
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

-- 3. COMPTES BANCAIRES FICTIFS & SOLDES
CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_number VARCHAR(36) NOT NULL UNIQUE, -- Format fictif ADOC-XXXX
  iban_sim VARCHAR(44) NOT NULL UNIQUE,       -- Identifiant fictif personnalisé FR76 + 17 chiffres
  account_type VARCHAR(32) NOT NULL,          -- checking | savings | secondary | multicurrency
  currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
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

-- 4. CARTES BANCAIRES SIMULÉES (AUCUN PAN RÉEL — CVV DÉMO MASQUÉ & SOLDE DÉMO)
CREATE TABLE IF NOT EXISTS cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  card_uid VARCHAR(36) NOT NULL UNIQUE,
  masked_pan_sim VARCHAR(32) NOT NULL,        -- Ex: ADOC •••• •••• 4821
  card_type VARCHAR(32) NOT NULL,             -- virtual | debit | prepaid | premium
  tier_label VARCHAR(64) NOT NULL,
  holder_name VARCHAR(120) NOT NULL,
  expiry_sim VARCHAR(10) NOT NULL,            -- Ex: 12/29
  cvv_sim VARCHAR(4) NOT NULL DEFAULT '',     -- Code de démonstration fictif masqué
  balance_cents BIGINT NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  daily_limit_cents BIGINT NOT NULL DEFAULT 15000000,
  monthly_limit_cents BIGINT NOT NULL DEFAULT 60000000,
  status VARCHAR(24) NOT NULL DEFAULT 'pending', -- pending | active | blocked | deactivated | replaced | rejected
  replaced_from_card_id UUID NULL REFERENCES cards(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE cards ADD COLUMN IF NOT EXISTS cvv_sim VARCHAR(4) NOT NULL DEFAULT '';
ALTER TABLE cards ADD COLUMN IF NOT EXISTS balance_cents BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_cards_user ON cards(user_id);
CREATE INDEX IF NOT EXISTS idx_cards_account ON cards(account_id);

-- 4B. OPÉRATIONS SUR CARTE (CRÉDITS / DÉBITS ADMIN & RECHARGEMENTS)
CREATE TABLE IF NOT EXISTS card_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  card_id UUID NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id UUID NULL REFERENCES accounts(id) ON DELETE SET NULL,
  operation_type VARCHAR(40) NOT NULL, -- admin_credit | admin_debit | account_topup | deposit_topup | merchant_payment
  direction VARCHAR(12) NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
  balance_after_cents BIGINT NOT NULL CHECK (balance_after_cents >= 0),
  description TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'completed', -- completed | rejected
  idempotency_key VARCHAR(100) NULL,
  admin_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  linked_transaction_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_card_tx_card ON card_transactions(card_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_card_tx_user ON card_transactions(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_card_tx_idempotency ON card_transactions(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- 4C. SUIVI DE LIVRAISON DE CARTE (6 ÉTAPES)
CREATE TABLE IF NOT EXISTS delivery_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  card_id UUID NOT NULL UNIQUE REFERENCES cards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_name VARCHAR(160) NOT NULL,
  shipping_address TEXT NOT NULL DEFAULT '',
  current_step INTEGER NOT NULL DEFAULT 1 CHECK (current_step BETWEEN 1 AND 6),
  status VARCHAR(24) NOT NULL DEFAULT 'pending', -- pending | in_progress | shipped | delivered
  tracking_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_user ON delivery_requests(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS delivery_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_request_id UUID NOT NULL REFERENCES delivery_requests(id) ON DELETE CASCADE,
  step_number INTEGER NOT NULL CHECK (step_number BETWEEN 1 AND 6),
  step_key VARCHAR(40) NOT NULL,
  title VARCHAR(140) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'pending', -- pending | in_progress | completed
  completed_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (delivery_request_id, step_number)
);

-- 5. BÉNÉFICIAIRES
CREATE TABLE IF NOT EXISTS beneficiaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  bank_name VARCHAR(140) NOT NULL,
  country VARCHAR(100) NOT NULL,
  account_ref_sim VARCHAR(64) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_beneficiaries_user ON beneficiaries(user_id);

-- 6. MOTEUR DE TRANSACTIONS
CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  from_account_id UUID NULL REFERENCES accounts(id) ON DELETE SET NULL,
  to_account_id UUID NULL REFERENCES accounts(id) ON DELETE SET NULL,
  beneficiary_id UUID NULL REFERENCES beneficiaries(id) ON DELETE SET NULL,
  card_id UUID NULL REFERENCES cards(id) ON DELETE SET NULL,
  operation_type VARCHAR(40) NOT NULL, -- deposit | withdrawal | internal_transfer | beneficiary_transfer | international_transfer | merchant_payment | financing_disbursement | admin_adjustment | regularization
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
  progress_stage VARCHAR(32) NULL, -- prepared | authenticating | verifying | pending | validated | completed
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

-- 7. FINANCEMENTS & CRÉDITS SIMULÉS
CREATE TABLE IF NOT EXISTS financing_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id UUID NULL REFERENCES accounts(id) ON DELETE SET NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
  duration_months INTEGER NOT NULL CHECK (duration_months > 0),
  purpose TEXT NOT NULL,
  employment_info TEXT NOT NULL,
  monthly_income_cents BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'submitted', -- draft | submitted | under_review | approved | rejected | completed
  admin_comment TEXT NOT NULL DEFAULT '',
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financing_user ON financing_requests(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public_loan_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) NOT NULL,
  phone VARCHAR(48) NOT NULL,
  offer_id VARCHAR(40) NOT NULL,
  offer_title VARCHAR(120) NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
  duration_months INTEGER NOT NULL CHECK (duration_months > 0),
  annual_rate_percent NUMERIC(6, 2) NOT NULL DEFAULT 2.00,
  estimated_monthly_cents BIGINT NOT NULL DEFAULT 0,
  monthly_income_cents BIGINT NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'new', -- new | contacted | approved | rejected
  admin_comment TEXT NOT NULL DEFAULT '',
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public_loan_requests ADD COLUMN IF NOT EXISTS monthly_income_cents BIGINT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_public_loans_created ON public_loan_requests(created_at DESC);

-- 8. NOTIFICATIONS, DOCUMENTS & ASSISTANCE ZOHO MAIL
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
  doc_type VARCHAR(48) NOT NULL, -- statement | tx_receipt | financing_dossier | monthly_summary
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

-- 9. JOURNALISATION D'AUDIT, ACTIONS ADMIN & PARAMÈTRES SYSTÈME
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
  outcome VARCHAR(32) NOT NULL, -- success | denied | error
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

-- ==============================================================================
-- DONNÉES DE RÉFÉRENCE (RÔLES & PERMISSIONS RBAC)
-- ==============================================================================
INSERT INTO roles (code, name, description) VALUES
  ('client', 'Client', 'Client standard de la plateforme de simulation ADOCREDIT BANK'),
  ('super_admin', 'Super Administrateur', 'Contrôle intégral, gestion des administrateurs, permissions et sauvegardes'),
  ('admin', 'Administrateur', 'Gestion générale des clients, comptes, cartes, transactions et financements'),
  ('account_manager', 'Gestionnaire de Comptes', 'Création, activation, suspension et régularisation des comptes'),
  ('card_manager', 'Gestionnaire de Cartes', 'Approbation, blocage, déblocage et plafonds des cartes simulées'),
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
  ('admins:manage', 'Créer des administrateurs et gérer les rôles/permissions'),
  ('system:backup', 'Exporter les sauvegardes et modifier les paramètres système')
ON CONFLICT (code) DO NOTHING;

-- 10. MOYENS DE DÉPÔT & DEMANDES DE DÉPÔT (VALIDATION ADMIN OBLIGATOIRE)
CREATE TABLE IF NOT EXISTS deposit_methods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(140) NOT NULL,
  short_description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  display_info TEXT NOT NULL DEFAULT '',
  currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
  status VARCHAR(20) NOT NULL DEFAULT 'active', -- active | inactive
  is_usdt_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deposit_methods_status ON deposit_methods(status, created_at DESC);

CREATE TABLE IF NOT EXISTS deposit_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(48) NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  method_id UUID NOT NULL REFERENCES deposit_methods(id) ON DELETE RESTRICT,
  method_name VARCHAR(140) NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
  comment TEXT NOT NULL DEFAULT '',
  proof_file_name VARCHAR(255) NULL,
  proof_mime_type VARCHAR(100) NULL,
  proof_size_bytes INTEGER NOT NULL DEFAULT 0,
  proof_base64_data TEXT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending_validation', -- pending_validation | approved | rejected | info_requested
  admin_comment TEXT NOT NULL DEFAULT '',
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by_label VARCHAR(160) NOT NULL DEFAULT '',
  reviewed_at TIMESTAMPTZ NULL,
  transaction_id UUID NULL REFERENCES transactions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deposit_requests_user ON deposit_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deposit_requests_status ON deposit_requests(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_deposit_requests_tx_once ON deposit_requests(transaction_id) WHERE transaction_id IS NOT NULL;

-- Vues de compatibilité nominative
CREATE OR REPLACE VIEW virtual_cards AS SELECT * FROM cards;
CREATE OR REPLACE VIEW account_transactions AS SELECT * FROM transactions;

-- 11. SÉCURITÉ ROW-LEVEL SECURITY (RLS) POUR SUPABASE DATA API
DO $$
BEGIN
  ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
  ALTER TABLE account_balances ENABLE ROW LEVEL SECURITY;
  ALTER TABLE cards ENABLE ROW LEVEL SECURITY;
  ALTER TABLE card_transactions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE deposit_methods ENABLE ROW LEVEL SECURITY;
  ALTER TABLE deposit_requests ENABLE ROW LEVEL SECURITY;
  ALTER TABLE delivery_requests ENABLE ROW LEVEL SECURITY;
  ALTER TABLE delivery_steps ENABLE ROW LEVEL SECURITY;
  ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
EXCEPTION WHEN others THEN
  NULL;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'cards' AND policyname = 'cards_owner_read') THEN
    CREATE POLICY cards_owner_read ON cards FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'card_transactions' AND policyname = 'card_tx_owner_read') THEN
    CREATE POLICY card_tx_owner_read ON card_transactions FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'deposit_methods' AND policyname = 'deposit_methods_active_read') THEN
    CREATE POLICY deposit_methods_active_read ON deposit_methods FOR SELECT USING (status = 'active');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'deposit_requests' AND policyname = 'deposit_requests_owner_read') THEN
    CREATE POLICY deposit_requests_owner_read ON deposit_requests FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'delivery_requests' AND policyname = 'delivery_requests_owner_read') THEN
    CREATE POLICY delivery_requests_owner_read ON delivery_requests FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'transactions' AND policyname = 'transactions_owner_read') THEN
    CREATE POLICY transactions_owner_read ON transactions FOR SELECT USING (auth.uid() = user_id);
  END IF;
EXCEPTION WHEN others THEN
  NULL;
END $$;

