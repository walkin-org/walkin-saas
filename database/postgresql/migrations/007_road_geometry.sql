-- A directed path defines the start, left and right. Store an ordered snapshot per survey.
ALTER TABLE walkin.roads
  ADD COLUMN start_label text,
  ADD COLUMN end_label text,
  ADD COLUMN path_points jsonb CHECK (jsonb_typeof(path_points)='array' AND jsonb_array_length(path_points) BETWEEN 2 AND 500),
  ADD COLUMN length_m double precision CHECK (length_m BETWEEN 1 AND 100000),
  ADD COLUMN geometry_version integer NOT NULL DEFAULT 0,
  ADD COLUMN strip_version integer NOT NULL DEFAULT 0,
  ADD COLUMN resurvey_after_days integer NOT NULL DEFAULT 180 CHECK (resurvey_after_days>0),
  ADD CONSTRAINT strip_geometry_complete CHECK (path_points IS NULL OR
    (market_id IS NOT NULL AND length_m IS NOT NULL AND start_label IS NOT NULL AND end_label IS NOT NULL));

CREATE TABLE walkin.shop_frontages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES walkin.shops(id),
  road_id uuid NOT NULL REFERENCES walkin.roads(id),
  road_side text NOT NULL CHECK(road_side IN ('left','right')),
  floor_label text NOT NULL DEFAULT '',
  unit_label text NOT NULL DEFAULT '',
  UNIQUE (shop_id,road_id,road_side,floor_label,unit_label),
  UNIQUE (id,road_id,road_side)
);
CREATE INDEX frontages_by_road ON walkin.shop_frontages(road_id,road_side);

-- A generic road edit must not silently transfer survey access between markets.
CREATE FUNCTION walkin.keep_survey_market() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.path_points IS NOT NULL AND OLD.market_id IS DISTINCT FROM NEW.market_id THEN
    RAISE EXCEPTION 'Create a new road to change survey market' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER survey_market BEFORE UPDATE OF market_id ON walkin.roads
  FOR EACH ROW EXECUTE FUNCTION walkin.keep_survey_market();
