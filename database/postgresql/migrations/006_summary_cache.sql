-- Cache source-backed summaries without fixing a provider or product target.

CREATE TABLE walkin.ai_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_kind text NOT NULL CHECK (target_kind IN ('market','shop','product','shop_reviews')),
  market_id uuid REFERENCES walkin.markets(id) ON DELETE CASCADE,
  shop_id uuid REFERENCES walkin.shops(id) ON DELETE CASCADE,
  product_id uuid REFERENCES walkin.shop_products(id) ON DELETE CASCADE,
  source_revision text NOT NULL CHECK (length(btrim(source_revision)) > 0),
  model_key text NOT NULL CHECK (length(btrim(model_key)) > 0),
  prompt_version text NOT NULL CHECK (length(btrim(prompt_version)) > 0),
  locale text NOT NULL CHECK (length(btrim(locale)) > 0),
  summary_text text NOT NULL CHECK (length(btrim(summary_text)) > 0),
  generated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz,
  CHECK (
    (target_kind = 'market' AND market_id IS NOT NULL AND shop_id IS NULL AND product_id IS NULL)
    OR (target_kind IN ('shop','shop_reviews') AND shop_id IS NOT NULL AND market_id IS NULL AND product_id IS NULL)
    OR (target_kind = 'product' AND product_id IS NOT NULL AND market_id IS NULL AND shop_id IS NULL)
  ),
  CHECK (expires_at IS NULL OR expires_at > generated_at)
);

CREATE UNIQUE INDEX ai_summaries_cache_identity
  ON walkin.ai_summaries (target_kind, coalesce(market_id, shop_id, product_id), source_revision, model_key, prompt_version, locale);
CREATE INDEX ai_summaries_by_market ON walkin.ai_summaries (market_id) WHERE market_id IS NOT NULL;
CREATE INDEX ai_summaries_by_shop ON walkin.ai_summaries (shop_id) WHERE shop_id IS NOT NULL;
CREATE INDEX ai_summaries_by_product ON walkin.ai_summaries (product_id) WHERE product_id IS NOT NULL;

