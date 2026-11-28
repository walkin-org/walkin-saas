-- Walkin core. The migration runner creates the walkin schema first.

CREATE TABLE walkin.roles (
  id uuid PRIMARY KEY,
  tag text NOT NULL UNIQUE CHECK (tag IN ('user','business','volunteer','admin','super_admin')),
  name text NOT NULL
);

INSERT INTO walkin.roles (id, tag, name) VALUES
  ('f93fb6da-dc45-4044-8769-e0264bbe6100', 'user', 'User'),
  ('f93fb6da-dc45-4044-8769-e0264bbe6101', 'business', 'Business'),
  ('f93fb6da-dc45-4044-8769-e0264bbe6102', 'volunteer', 'Volunteer'),
  ('f93fb6da-dc45-4044-8769-e0264bbe6103', 'admin', 'Admin'),
  ('f93fb6da-dc45-4044-8769-e0264bbe6104', 'super_admin', 'Super Admin');

CREATE TABLE walkin.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  display_name text NOT NULL CHECK (length(btrim(display_name)) > 0),
  device text,
  role_id uuid NOT NULL DEFAULT 'f93fb6da-dc45-4044-8769-e0264bbe6100' REFERENCES walkin.roles(id),
  auth_token_hash text CHECK (auth_token_hash ~ '^[0-9a-f]{64}$'),
  session_id uuid UNIQUE,
  last_login_at timestamptz,
  session_expires_at timestamptz,
  CONSTRAINT users_session_fields CHECK (
    (session_id IS NULL AND auth_token_hash IS NULL AND session_expires_at IS NULL)
    OR (session_id IS NOT NULL AND auth_token_hash IS NOT NULL AND last_login_at IS NOT NULL
      AND session_expires_at IS NOT NULL AND session_expires_at > last_login_at)
  )
);

CREATE TABLE walkin.roads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  location text NOT NULL CHECK (length(btrim(location)) > 0),
  latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);

CREATE TABLE walkin.shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  gst_number text,
  owner_name text,
  owner_user_id uuid REFERENCES walkin.users(id),
  road_id uuid REFERENCES walkin.roads(id),
  shop_no text,
  order_in_map integer CHECK (order_in_map >= 0),
  opening_hours_json jsonb CHECK (jsonb_typeof(opening_hours_json) = 'object'),
  CHECK (order_in_map IS NULL OR road_id IS NOT NULL)
);

CREATE TABLE walkin.shop_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES walkin.shops(id),
  front_image_key text CHECK (length(btrim(front_image_key)) > 0),
  front_image_versions_json jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(front_image_versions_json) = 'object'),
  other_images_json jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(other_images_json) = 'array'),
  UNIQUE (shop_id, id),
  CHECK (front_image_key IS NOT NULL OR (front_image_versions_json = '{}' AND other_images_json <> '[]'))
);

CREATE TABLE walkin.shop_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES walkin.shops(id),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  quantity_available bigint CHECK (quantity_available >= 0),
  price_minor bigint NOT NULL CHECK (price_minor >= 0),
  sale_price_minor bigint CHECK (sale_price_minor BETWEEN 0 AND price_minor),
  discount_minor bigint GENERATED ALWAYS AS (price_minor - coalesce(sale_price_minor, price_minor)) STORED,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$')
);

CREATE TABLE walkin.data_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collector_user_id uuid NOT NULL REFERENCES walkin.users(id),
  shop_id uuid NOT NULL REFERENCES walkin.shops(id),
  collection_type text NOT NULL CHECK (collection_type IN ('image','shop_data')),
  shop_image_id uuid UNIQUE,
  shop_data_json jsonb CHECK (jsonb_typeof(shop_data_json) = 'object'),
  validation_data boolean,
  error_logs_validation jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(error_logs_validation) = 'array'),
  submitted_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  validated_at timestamptz,
  FOREIGN KEY (shop_id, shop_image_id) REFERENCES walkin.shop_images(shop_id, id),
  CHECK (
    (collection_type = 'image' AND shop_image_id IS NOT NULL AND shop_data_json IS NULL)
    OR (collection_type = 'shop_data' AND shop_image_id IS NULL AND shop_data_json IS NOT NULL)
  ),
  CHECK ((validation_data IS NULL) = (validated_at IS NULL)),
  CHECK (CASE WHEN validation_data IS FALSE THEN error_logs_validation <> '[]'
    ELSE error_logs_validation = '[]' END)
);

CREATE UNIQUE INDEX users_email_unique ON walkin.users (lower(email));
CREATE INDEX users_by_role ON walkin.users (role_id);
CREATE INDEX shops_by_road ON walkin.shops (road_id, order_in_map, id);
CREATE INDEX shops_by_owner ON walkin.shops (owner_user_id);
CREATE INDEX shop_products_by_shop ON walkin.shop_products (shop_id, id);
CREATE INDEX data_collections_by_collector ON walkin.data_collections (collector_user_id, submitted_at, id);
CREATE INDEX data_collections_by_validation ON walkin.data_collections (validation_data, submitted_at, id);
CREATE INDEX data_collections_by_shop ON walkin.data_collections (shop_id, submitted_at, id);

CREATE FUNCTION walkin.check_collection_insert() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM 1 FROM walkin.users JOIN walkin.roles ON roles.id = users.role_id
    WHERE users.id = NEW.collector_user_id AND roles.tag = 'volunteer'
    FOR SHARE OF users, roles;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A collection must be submitted by a volunteer' USING ERRCODE = '23514';
  END IF;
  IF NEW.shop_image_id IS NOT NULL THEN
    -- Serialize submissions against concurrent capture edits.
    PERFORM 1 FROM walkin.shop_images WHERE id = NEW.shop_image_id AND shop_id = NEW.shop_id FOR SHARE;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER data_collections_require_volunteer
BEFORE INSERT ON walkin.data_collections
FOR EACH ROW EXECUTE FUNCTION walkin.check_collection_insert();

CREATE FUNCTION walkin.reject_evidence_edit() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'Collection submitter and evidence are immutable' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER data_collections_keep_submission
BEFORE UPDATE ON walkin.data_collections
FOR EACH ROW
WHEN (
  ROW(NEW.id, NEW.collector_user_id, NEW.shop_id, NEW.collection_type, NEW.shop_image_id, NEW.shop_data_json, NEW.submitted_at)
  IS DISTINCT FROM
  ROW(OLD.id, OLD.collector_user_id, OLD.shop_id, OLD.collection_type, OLD.shop_image_id, OLD.shop_data_json, OLD.submitted_at)
)
EXECUTE FUNCTION walkin.reject_evidence_edit();

CREATE FUNCTION walkin.check_shop_image_edit() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM walkin.data_collections WHERE shop_image_id = OLD.id) THEN
    RAISE EXCEPTION 'A submitted image capture is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER shop_images_keep_submitted_capture
BEFORE UPDATE ON walkin.shop_images
FOR EACH ROW EXECUTE FUNCTION walkin.check_shop_image_edit();

