ALTER TABLE walkin.captures ADD COLUMN frontage_id uuid REFERENCES walkin.shop_frontages(id),
  ADD COLUMN frontage_m double precision CHECK(frontage_m>0 AND frontage_m<=100000),
  ADD CONSTRAINT verified_frontage CHECK(status<>'verified' OR frontage_id IS NOT NULL),
  ADD UNIQUE(id,frontage_id);
CREATE TABLE walkin.image_variants (
  capture_id uuid NOT NULL REFERENCES walkin.captures(id),
  variant text NOT NULL CHECK(variant IN ('thumb','tile','full')),
  storage_key text NOT NULL UNIQUE CHECK(storage_key LIKE 'derivatives/'||capture_id::text||'/%'),
  purged_at timestamptz,
  width integer NOT NULL CHECK(width>0),
  height integer NOT NULL CHECK(height>0),
  byte_size integer NOT NULL CHECK(byte_size>0),
  PRIMARY KEY(capture_id,variant)
);
CREATE FUNCTION walkin.guard_decision() RETURNS trigger LANGUAGE plpgsql AS $$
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
    SELECT * INTO STRICT survey FROM walkin.capture_sessions WHERE id=NEW.session_id;
    IF survey.status NOT IN ('finished','accepted') OR survey.collector_user_id=NEW.reviewed_by
      OR NOT EXISTS (SELECT 1 FROM walkin.shop_frontages f JOIN walkin.roads r ON r.id=f.road_id
        WHERE f.id=NEW.frontage_id AND f.road_id=survey.road_id AND f.road_side=survey.road_side
          AND r.geometry_version=survey.geometry_version AND NEW.offset_m+coalesce(NEW.frontage_m,0)<=r.length_m)
      OR (SELECT count(*) FROM walkin.image_variants WHERE capture_id=NEW.id)<>3
      OR (SELECT count(*) FROM walkin.capture_checks WHERE capture_id=NEW.id AND revision=survey.revision
          AND check_code IN ('resolution','sharpness','exposure','duplicate','location','sequence')
          AND result IN ('pass','inconclusive'))<>6
    THEN RAISE EXCEPTION 'Incomplete or mismatched review' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capture_decision BEFORE UPDATE ON walkin.captures FOR EACH ROW EXECUTE FUNCTION walkin.guard_decision();
