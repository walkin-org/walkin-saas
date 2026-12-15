-- Durable publication outbox. The current generation changes in the same transaction as visibility.
CREATE TABLE walkin.strip_cache_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  road_id uuid NOT NULL REFERENCES walkin.roads(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK(version>0),
  retired boolean NOT NULL DEFAULT false,
  state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','working','ready','dead')),
  available_at timestamptz NOT NULL DEFAULT now(),
  tries integer NOT NULL DEFAULT 0,
  lease uuid,
  digests jsonb,
  last_error text,
  CHECK ((state='working')=(lease IS NOT NULL)),
  CHECK (state<>'ready' OR digests IS NOT NULL)
);
CREATE UNIQUE INDEX current_strip_cache ON walkin.strip_cache_jobs(road_id) WHERE NOT retired;
CREATE INDEX pending_strip_cache ON walkin.strip_cache_jobs(available_at) WHERE state IN ('queued','working');

CREATE FUNCTION walkin.refresh_strip_cache(target uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE current_version integer;
BEGIN
  SELECT strip_version INTO current_version FROM walkin.roads WHERE id=target FOR UPDATE;
  IF current_version IS NULL OR current_version=0 THEN RETURN; END IF;
  -- A running builder must finish or lose its lease before its prefix can be removed.
  UPDATE walkin.strip_cache_jobs SET retired=true,tries=0,
    state=CASE WHEN state='working' THEN 'working' ELSE 'queued' END,
    available_at=CASE WHEN state='working' THEN available_at ELSE now() END
    WHERE road_id=target AND NOT retired;
  INSERT INTO walkin.strip_cache_jobs(road_id,version) VALUES(target,current_version);
END $$;

CREATE FUNCTION walkin.schedule_strip_cache() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
  IF TG_TABLE_NAME='roads' THEN
    PERFORM walkin.refresh_strip_cache(NEW.id);
  ELSIF TG_TABLE_NAME='shops' THEN
    FOR target IN SELECT DISTINCT road_id FROM walkin.shop_frontages WHERE shop_id=NEW.id ORDER BY road_id
    LOOP PERFORM walkin.refresh_strip_cache(target); END LOOP;
  ELSE
    FOR target IN SELECT id FROM walkin.roads WHERE market_id=NEW.id AND strip_version>0 ORDER BY id
    LOOP PERFORM walkin.refresh_strip_cache(target); END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER road_cache_after_publish AFTER UPDATE OF strip_version ON walkin.roads
  FOR EACH ROW WHEN (OLD.strip_version IS DISTINCT FROM NEW.strip_version) EXECUTE FUNCTION walkin.schedule_strip_cache();
CREATE TRIGGER shop_cache_after_edit AFTER UPDATE OF name,status,road_id ON walkin.shops
  FOR EACH ROW WHEN ((OLD.name,OLD.status,OLD.road_id) IS DISTINCT FROM (NEW.name,NEW.status,NEW.road_id))
  EXECUTE FUNCTION walkin.schedule_strip_cache();
CREATE TRIGGER market_cache_after_edit AFTER UPDATE OF status ON walkin.markets
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION walkin.schedule_strip_cache();

INSERT INTO walkin.strip_cache_jobs(road_id,version)
  SELECT id,strip_version FROM walkin.roads WHERE strip_version>0;
DO $$
BEGIN
  IF current_database()='walkin_saas_dev' AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname='walkin_saas_dev_app') THEN
    GRANT SELECT,INSERT,UPDATE,DELETE ON walkin.strip_cache_jobs TO walkin_saas_dev_app;
  END IF;
END $$;
