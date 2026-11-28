-- Discovery, catalog details and versioned market scenes.

CREATE TABLE walkin.markets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  city text NOT NULL CHECK (length(btrim(city)) > 0),
  area text,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  timezone text NOT NULL CHECK (length(btrim(timezone)) > 0),
  cover_image_key text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived'))
);

CREATE TABLE walkin.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (length(btrim(code)) > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0)
);

ALTER TABLE walkin.roads ADD COLUMN market_id uuid REFERENCES walkin.markets(id);

ALTER TABLE walkin.shops
  ADD COLUMN latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN longitude double precision CHECK (longitude BETWEEN -180 AND 180),
  ADD COLUMN description text,
  ADD COLUMN address text,
  ADD COLUMN phone text,
  ADD COLUMN price_level integer CHECK (price_level BETWEEN 1 AND 4),
  ADD COLUMN cover_image_key text,
  ADD COLUMN avatar_image_key text,
  ADD COLUMN building_model_key text,
  ADD COLUMN rating double precision CHECK (rating BETWEEN 0 AND 5),
  ADD COLUMN rating_count integer NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  ADD COLUMN rating_source text,
  ADD COLUMN status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  ADD CONSTRAINT shops_coordinate_pair CHECK ((latitude IS NULL) = (longitude IS NULL)),
  ADD CONSTRAINT shops_rating_provenance CHECK (
    (rating_count = 0 AND rating IS NULL AND rating_source IS NULL)
    OR (rating_count > 0 AND rating IS NOT NULL AND rating_source IS NOT NULL AND length(btrim(rating_source)) > 0)
  );

CREATE TABLE walkin.shop_categories (
  shop_id uuid NOT NULL REFERENCES walkin.shops(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES walkin.categories(id),
  PRIMARY KEY (shop_id, category_id)
);

ALTER TABLE walkin.shop_products
  ADD COLUMN category_id uuid REFERENCES walkin.categories(id),
  ADD COLUMN subtitle text,
  ADD COLUMN image_key text,
  ADD COLUMN badges_json jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(badges_json) = 'array'),
  ADD COLUMN is_active boolean NOT NULL DEFAULT true;

CREATE TABLE walkin.rush_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid REFERENCES walkin.markets(id),
  shop_id uuid REFERENCES walkin.shops(id),
  level text NOT NULL CHECK (level IN ('low','mild','busy')),
  source_kind text NOT NULL CHECK (source_kind IN ('manual','estimate','sensor','partner')),
  source_label text NOT NULL CHECK (length(btrim(source_label)) > 0),
  observed_at timestamptz NOT NULL,
  expires_at timestamptz,
  CHECK ((market_id IS NULL) <> (shop_id IS NULL)),
  CHECK (expires_at IS NULL OR expires_at > observed_at)
);

CREATE TABLE walkin.market_scenes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id uuid NOT NULL REFERENCES walkin.markets(id),
  revision integer NOT NULL CHECK (revision > 0),
  render_mode text NOT NULL CHECK (render_mode IN ('street_view','panorama','stylized','custom_3d')),
  layout_key text,
  manifest_json jsonb NOT NULL CHECK (jsonb_typeof(manifest_json) = 'object'),
  published_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (market_id, revision)
);

CREATE INDEX markets_discovery ON walkin.markets (status, latitude, longitude);
CREATE UNIQUE INDEX categories_code_unique ON walkin.categories (lower(code));
CREATE INDEX roads_by_market ON walkin.roads (market_id, id);
CREATE INDEX shops_discovery ON walkin.shops (status, latitude, longitude);
CREATE INDEX shops_by_rating ON walkin.shops (status, rating DESC NULLS LAST, id);
CREATE INDEX shop_categories_by_category ON walkin.shop_categories (category_id, shop_id);
CREATE INDEX shop_products_by_category ON walkin.shop_products (category_id, shop_id, is_active, id);
CREATE INDEX rush_observations_by_market ON walkin.rush_observations (market_id, observed_at DESC, id) WHERE market_id IS NOT NULL;
CREATE INDEX rush_observations_by_shop ON walkin.rush_observations (shop_id, observed_at DESC, id) WHERE shop_id IS NOT NULL;

CREATE FUNCTION walkin.reject_market_scene_update() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'Publish a new market scene revision to change its layout or manifest' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER market_scenes_keep_published_revision
BEFORE UPDATE ON walkin.market_scenes
FOR EACH ROW EXECUTE FUNCTION walkin.reject_market_scene_update();

