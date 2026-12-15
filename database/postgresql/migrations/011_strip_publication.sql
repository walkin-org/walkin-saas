-- A road revision switches both sides in one commit. Old revisions are never addressed by consumers.
CREATE TABLE walkin.strip_versions (
  road_id uuid NOT NULL REFERENCES walkin.roads(id),
  version integer NOT NULL CHECK(version>0),
  published_at timestamptz NOT NULL DEFAULT now(),
  actor uuid NOT NULL REFERENCES walkin.users(id),
  PRIMARY KEY(road_id,version)
);
CREATE TABLE walkin.strip_entries (
  road_id uuid NOT NULL,
  version integer NOT NULL,
  road_side text NOT NULL CHECK(road_side IN ('left','right')),
  position integer NOT NULL CHECK(position>0),
  frontage_id uuid NOT NULL,
  capture_id uuid NOT NULL,
  PRIMARY KEY(road_id,version,road_side,position),
  UNIQUE(road_id,version,frontage_id),
  FOREIGN KEY (road_id,version) REFERENCES walkin.strip_versions(road_id,version),
  FOREIGN KEY (frontage_id,road_id,road_side) REFERENCES walkin.shop_frontages(id,road_id,road_side),
  FOREIGN KEY (capture_id,frontage_id) REFERENCES walkin.captures(id,frontage_id)
);
CREATE INDEX strip_by_capture ON walkin.strip_entries(capture_id);
CREATE FUNCTION walkin.check_strip_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM walkin.captures c
    JOIN walkin.capture_sessions s ON s.id=c.session_id
    JOIN walkin.shop_frontages f ON f.id=c.frontage_id
    JOIN walkin.shops sh ON sh.id=f.shop_id
    JOIN walkin.roads r ON r.id=f.road_id
    JOIN walkin.roads primary_road ON primary_road.id=sh.road_id AND primary_road.market_id=r.market_id
    JOIN walkin.markets m ON m.id=r.market_id
    WHERE c.id=NEW.capture_id AND c.status='verified' AND c.privacy_cleared
      AND s.status='accepted' AND s.road_side=NEW.road_side AND s.road_id=NEW.road_id
      AND sh.status='published' AND m.status='published')
  THEN RAISE EXCEPTION 'Strip cannot include this capture' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER publish_guard BEFORE INSERT OR UPDATE ON walkin.strip_entries FOR EACH ROW EXECUTE FUNCTION walkin.check_strip_entry();

-- Shared by the manifest and image handlers. Withdrawals and parent archives take effect on the next request.
CREATE VIEW walkin.visible_frontages AS
SELECT e.*,f.shop_id,f.floor_label,f.unit_label,sh.name,c.offset_m,c.frontage_m
FROM walkin.strip_entries e
JOIN walkin.roads r ON r.id=e.road_id AND r.strip_version=e.version
JOIN walkin.markets m ON m.id=r.market_id AND m.status='published'
JOIN walkin.shop_frontages f ON f.id=e.frontage_id
JOIN walkin.shops sh ON sh.id=f.shop_id AND sh.status='published'
JOIN walkin.roads primary_road ON primary_road.id=sh.road_id AND primary_road.market_id=r.market_id
JOIN walkin.captures c ON c.id=e.capture_id AND c.status='verified' AND c.privacy_cleared
WHERE (SELECT count(*) FROM walkin.image_variants v WHERE v.capture_id=c.id AND v.purged_at IS NULL)=3;
