-- Profile, provider linkage, consent, addresses, push, and rewards.

CREATE TABLE walkin.user_profiles (
  user_id uuid PRIMARY KEY REFERENCES walkin.users(id) ON DELETE CASCADE,
  date_of_birth date CHECK (isfinite(date_of_birth)),
  avatar_key text,
  location_label text,
  locale text,
  timezone text,
  push_enabled boolean NOT NULL DEFAULT false,
  privacy_json jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(privacy_json) = 'object'),
  referral_code text CHECK (length(btrim(referral_code)) > 0)
);

CREATE TABLE walkin.user_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('email','google','apple','phone')),
  issuer text NOT NULL CHECK (length(btrim(issuer)) > 0),
  subject text NOT NULL CHECK (length(btrim(subject)) > 0),
  linked_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (issuer, subject)
);

CREATE TABLE walkin.user_consents (
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  policy text NOT NULL CHECK (policy IN ('terms','privacy')),
  policy_version text NOT NULL CHECK (length(btrim(policy_version)) > 0),
  accepted_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, policy, policy_version)
);

CREATE TABLE walkin.user_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  label text,
  address_line1 text NOT NULL CHECK (length(btrim(address_line1)) > 0),
  address_line2 text,
  city text NOT NULL CHECK (length(btrim(city)) > 0),
  region text,
  postal_code text,
  country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  is_default boolean NOT NULL DEFAULT false
);

CREATE TABLE walkin.push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  installation_id text NOT NULL,
  provider text NOT NULL CHECK (provider IN ('fcm','apns')),
  token text NOT NULL CHECK (length(btrim(token)) > 0),
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at timestamptz,
  UNIQUE (provider, installation_id),
  UNIQUE (provider, token)
);

CREATE TABLE walkin.user_referrals (
  referred_user_id uuid PRIMARY KEY REFERENCES walkin.users(id) ON DELETE CASCADE,
  referrer_user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  qualified_at timestamptz,
  CHECK (referrer_user_id <> referred_user_id),
  CHECK (qualified_at IS NULL OR qualified_at >= created_at)
);

CREATE TABLE walkin.user_reward_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('activity','referral','adjustment')),
  source_key text NOT NULL CHECK (length(btrim(source_key)) > 0),
  points_delta bigint NOT NULL DEFAULT 0,
  activity_day date NOT NULL CHECK (isfinite(activity_day)),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, event_type, source_key)
);

CREATE UNIQUE INDEX user_profiles_referral_code_unique ON walkin.user_profiles (lower(referral_code)) WHERE referral_code IS NOT NULL;
CREATE INDEX user_identities_by_user ON walkin.user_identities (user_id, provider);
CREATE UNIQUE INDEX user_addresses_one_default ON walkin.user_addresses (user_id) WHERE is_default;
CREATE INDEX user_addresses_by_user ON walkin.user_addresses (user_id, id);
CREATE INDEX push_devices_by_user ON walkin.push_devices (user_id, revoked_at);
CREATE INDEX user_referrals_by_referrer ON walkin.user_referrals (referrer_user_id, qualified_at);
CREATE INDEX user_reward_events_by_day ON walkin.user_reward_events (user_id, event_type, activity_day);

