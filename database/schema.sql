CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$ BEGIN CREATE TYPE account_role AS ENUM ('fan','creator','admin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE account_status AS ENUM ('pending','active','suspended','closed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE subscription_status AS ENUM ('incomplete','active','past_due','canceled','expired'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE post_visibility AS ENUM ('public','subscribers','pay_per_view'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE transaction_status AS ENUM ('pending','succeeded','failed','refunded','disputed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE payout_status AS ENUM ('requested','under_review','approved','paid','rejected'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE IF NOT EXISTS users (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),email VARCHAR(255) NOT NULL UNIQUE,password_hash TEXT,
 role account_role NOT NULL DEFAULT 'fan',status account_status NOT NULL DEFAULT 'pending',
 email_verified_at TIMESTAMPTZ,avatar_url TEXT,avatar_storage_key TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),google_sub TEXT UNIQUE
);
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_storage_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub_unique ON users(google_sub) WHERE google_sub IS NOT NULL;
CREATE TABLE IF NOT EXISTS creator_profiles (
 user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,username VARCHAR(40) NOT NULL UNIQUE,
 display_name VARCHAR(80) NOT NULL,bio TEXT,avatar_url TEXT,cover_url TEXT,
 monthly_price_cents INTEGER NOT NULL DEFAULT 0 CHECK(monthly_price_cents>=0),currency CHAR(3) NOT NULL DEFAULT 'USD',
 identity_status VARCHAR(24) NOT NULL DEFAULT 'not_started',age_verified_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS creator_favorites (
 fan_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 creator_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY (fan_id, creator_id),
 CHECK (fan_id <> creator_id)
);
CREATE INDEX IF NOT EXISTS idx_creator_favorites_creator ON creator_favorites(creator_id,created_at DESC);
CREATE TABLE IF NOT EXISTS subscriptions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),fan_id UUID NOT NULL REFERENCES users(id),creator_id UUID NOT NULL REFERENCES users(id),
 provider_subscription_id TEXT UNIQUE,amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),currency CHAR(3) NOT NULL DEFAULT 'USD',
 status subscription_status NOT NULL DEFAULT 'incomplete',current_period_start TIMESTAMPTZ,current_period_end TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(fan_id,creator_id)
);
CREATE TABLE IF NOT EXISTS posts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),creator_id UUID NOT NULL REFERENCES users(id),caption TEXT,
 media_storage_key TEXT NOT NULL,visibility post_visibility NOT NULL DEFAULT 'subscribers',
 price_cents INTEGER CHECK(price_cents IS NULL OR price_cents>=0),published_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS caption TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS media_storage_key TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS visibility post_visibility NOT NULL DEFAULT 'subscribers';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS price_cents INTEGER;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE TABLE IF NOT EXISTS transactions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),user_id UUID NOT NULL REFERENCES users(id),creator_id UUID REFERENCES users(id),
 provider_payment_id TEXT UNIQUE,gross_cents INTEGER NOT NULL CHECK(gross_cents>=0),platform_fee_cents INTEGER NOT NULL CHECK(platform_fee_cents>=0),
 creator_share_cents INTEGER NOT NULL CHECK(creator_share_cents>=0),currency CHAR(3) NOT NULL DEFAULT 'USD',
 status transaction_status NOT NULL DEFAULT 'pending',transaction_type VARCHAR(32) NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(platform_fee_cents+creator_share_cents=gross_cents)
);
CREATE TABLE IF NOT EXISTS payouts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),creator_id UUID NOT NULL REFERENCES users(id),amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
 currency CHAR(3) NOT NULL DEFAULT 'USD',status payout_status NOT NULL DEFAULT 'requested',provider_transfer_id TEXT UNIQUE,
 reviewed_by UUID REFERENCES users(id),requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),paid_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS support_tickets (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 category VARCHAR(40) NOT NULL CHECK(category IN ('account','login','profile','posts','payments','security','other')),
 subject VARCHAR(120) NOT NULL,
 message TEXT NOT NULL CHECK(char_length(message) BETWEEN 10 AND 4000),
 status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','answered','resolved','closed')),
 staff_reply TEXT,
 replied_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_created ON support_tickets(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created ON support_tickets(status,created_at DESC);
CREATE TABLE IF NOT EXISTS reports (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),reporter_id UUID NOT NULL REFERENCES users(id),post_id UUID REFERENCES posts(id),
 reported_user_id UUID REFERENCES users(id),reason VARCHAR(80) NOT NULL,details TEXT,status VARCHAR(24) NOT NULL DEFAULT 'open',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role,status);
CREATE INDEX IF NOT EXISTS idx_posts_creator_published ON posts(creator_id,published_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_public_published ON posts(visibility,published_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_creator_status ON subscriptions(creator_id,status);
CREATE INDEX IF NOT EXISTS idx_transactions_created ON transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payouts_creator_status ON payouts(creator_id,status);

-- Solicitudes de creadores: solo residentes en República Dominicana pueden ser aprobados.
CREATE TABLE IF NOT EXISTS creator_applications (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
 country_code CHAR(2) NOT NULL DEFAULT 'DO' CHECK(country_code='DO'),
 province VARCHAR(80) NOT NULL,
 municipality VARCHAR(80) NOT NULL,
 residency_confirmed BOOLEAN NOT NULL DEFAULT FALSE CHECK(residency_confirmed=TRUE),
 status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 reviewed_by UUID REFERENCES users(id),
 reviewed_at TIMESTAMPTZ,
 review_note TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_creator_applications_status ON creator_applications(status,created_at DESC);
ALTER TABLE creator_profiles ADD COLUMN IF NOT EXISTS country_code CHAR(2) NOT NULL DEFAULT 'DO';

ALTER TABLE creator_profiles ADD COLUMN IF NOT EXISTS cover_storage_key TEXT;


-- Mensajería privada y notificaciones de WORLDFANSX.
CREATE TABLE IF NOT EXISTS conversations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 participant_low UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 participant_high UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(participant_low < participant_high),
 UNIQUE(participant_low,participant_high)
);
CREATE TABLE IF NOT EXISTS direct_messages (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 body TEXT NOT NULL CHECK(char_length(body) BETWEEN 1 AND 3000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_direct_messages_conversation ON direct_messages(conversation_id,created_at DESC);
CREATE TABLE IF NOT EXISTS notifications (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
 type VARCHAR(32) NOT NULL,
 title VARCHAR(120) NOT NULL,
 body VARCHAR(240) NOT NULL,
 target_url TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id,created_at DESC);
