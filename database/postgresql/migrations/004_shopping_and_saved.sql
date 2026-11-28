-- Consumer basket, follows, favorites and saved collections.

CREATE TABLE walkin.basket_items (
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES walkin.shop_products(id),
  quantity bigint NOT NULL CHECK (quantity > 0),
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE walkin.shop_follows (
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  shop_id uuid NOT NULL REFERENCES walkin.shops(id),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, shop_id)
);

CREATE TABLE walkin.product_favorites (
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES walkin.shop_products(id),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE walkin.collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES walkin.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  kind text NOT NULL DEFAULT 'named' CHECK (kind IN ('named','saved')),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','shared')),
  share_token_hash text UNIQUE CHECK (share_token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((visibility = 'shared') = (share_token_hash IS NOT NULL)),
  CHECK (kind = 'named' OR visibility = 'private')
);

CREATE TABLE walkin.collection_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES walkin.collections(id) ON DELETE CASCADE,
  market_id uuid REFERENCES walkin.markets(id),
  shop_id uuid REFERENCES walkin.shops(id),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (collection_id, market_id),
  UNIQUE (collection_id, shop_id),
  CHECK ((market_id IS NULL) <> (shop_id IS NULL))
);

CREATE UNIQUE INDEX collections_one_saved_per_user ON walkin.collections (user_id) WHERE kind = 'saved';
CREATE INDEX collections_by_user ON walkin.collections (user_id, created_at, id);
CREATE INDEX basket_items_by_product ON walkin.basket_items (product_id);
CREATE INDEX shop_follows_by_shop ON walkin.shop_follows (shop_id);
CREATE INDEX product_favorites_by_product ON walkin.product_favorites (product_id);
CREATE INDEX collection_items_by_market ON walkin.collection_items (market_id) WHERE market_id IS NOT NULL;
CREATE INDEX collection_items_by_shop ON walkin.collection_items (shop_id) WHERE shop_id IS NOT NULL;

