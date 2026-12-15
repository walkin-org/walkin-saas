-- Existing approvals retain their three sizes. Future approvals require the complete five.
ALTER TABLE walkin.image_variants DROP CONSTRAINT image_variants_variant_check,
  ADD CONSTRAINT image_variants_variant_check CHECK (variant IN ('placeholder','thumb','small','tile','full'));
ALTER TABLE walkin.captures ADD COLUMN rendition_count smallint NOT NULL DEFAULT 3 CHECK (rendition_count IN (3,5));

CREATE OR REPLACE FUNCTION walkin.guard_decision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE survey walkin.capture_sessions%ROWTYPE;
BEGIN
  IF (OLD.id,OLD.session_id,OLD.observation_id,OLD.attempt,OLD.replaces_capture_id,OLD.original_key,OLD.sha256,OLD.byte_size,OLD.mime,OLD.shop_name,OLD.captured_at)
    IS DISTINCT FROM (NEW.id,NEW.session_id,NEW.observation_id,NEW.attempt,NEW.replaces_capture_id,NEW.original_key,NEW.sha256,NEW.byte_size,NEW.mime,NEW.shop_name,NEW.captured_at)
    THEN RAISE EXCEPTION 'Immutable capture' USING ERRCODE='23514'; END IF;
  IF OLD.status<>NEW.status AND NOT (
    (OLD.status='uploading' AND NEW.status='pending') OR
    (OLD.status='pending' AND NEW.status IN ('needs_review','flagged')) OR
    (OLD.status IN ('needs_review','flagged') AND NEW.status IN ('verified','flagged','pending','replaced')) OR
    (OLD.status='verified' AND NEW.status='withdrawn')
  ) THEN RAISE EXCEPTION 'Invalid capture transition' USING ERRCODE='23514'; END IF;
  IF OLD.status IN ('withdrawn','replaced') OR (OLD.status='verified' AND NEW.status='verified') THEN
    RAISE EXCEPTION 'Decision is final' USING ERRCODE='23514';
  END IF;
  IF NEW.status='verified' THEN
    NEW.rendition_count:=5;
    SELECT * INTO STRICT survey FROM walkin.capture_sessions WHERE id=NEW.session_id;
    IF survey.status NOT IN ('finished','accepted') OR survey.collector_user_id=NEW.reviewed_by
      OR NOT EXISTS (SELECT 1 FROM walkin.shop_frontages f JOIN walkin.roads r ON r.id=f.road_id
        WHERE f.id=NEW.frontage_id AND f.road_id=survey.road_id AND f.road_side=survey.road_side
          AND r.geometry_version=survey.geometry_version AND NEW.offset_m+coalesce(NEW.frontage_m,0)<=r.length_m)
      OR (SELECT count(*) FROM walkin.image_variants WHERE capture_id=NEW.id AND purged_at IS NULL)<>5
      OR (SELECT count(*) FROM walkin.capture_checks WHERE capture_id=NEW.id AND revision=survey.revision
          AND check_code IN ('resolution','sharpness','exposure','duplicate','location','sequence')
          AND result IN ('pass','inconclusive'))<>6
    THEN RAISE EXCEPTION 'Incomplete or mismatched review' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE VIEW walkin.visible_frontages AS
SELECT e.*,f.shop_id,f.floor_label,f.unit_label,sh.name,c.offset_m,c.frontage_m,assets.image_bytes
FROM walkin.strip_entries e
JOIN walkin.roads r ON r.id=e.road_id AND r.strip_version=e.version
JOIN walkin.markets m ON m.id=r.market_id AND m.status='published'
JOIN walkin.shop_frontages f ON f.id=e.frontage_id
JOIN walkin.shops sh ON sh.id=f.shop_id AND sh.status='published'
JOIN walkin.roads primary_road ON primary_road.id=sh.road_id AND primary_road.market_id=r.market_id
JOIN walkin.captures c ON c.id=e.capture_id AND c.status='verified' AND c.privacy_cleared
JOIN LATERAL (
  SELECT count(*) AS copies, jsonb_object_agg(v.variant,v.byte_size) AS image_bytes
  FROM walkin.image_variants v WHERE v.capture_id=c.id AND v.purged_at IS NULL
) assets ON assets.copies=c.rendition_count
  AND assets.image_bytes ?& ARRAY['thumb','tile','full'];

-- Rotate cached JSON so old and new photos advertise only sizes actually on disk.
SELECT walkin.refresh_strip_cache(id) FROM walkin.roads WHERE strip_version>0 ORDER BY id;
