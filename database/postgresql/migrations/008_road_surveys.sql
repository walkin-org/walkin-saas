-- Scoped duties are additional staff permissions. Existing authentication remains authoritative.
CREATE TABLE walkin.staff_scopes (
  user_id uuid NOT NULL REFERENCES walkin.users(id),
  market_id uuid NOT NULL REFERENCES walkin.markets(id),
  duty text NOT NULL CHECK(duty IN ('reviewer','city_manager')),
  PRIMARY KEY(user_id,market_id)
);
CREATE TABLE walkin.road_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  road_id uuid NOT NULL REFERENCES walkin.roads(id),
  road_side text NOT NULL CHECK(road_side IN ('left','right')),
  collector_user_id uuid NOT NULL REFERENCES walkin.users(id),
  geometry_version integer NOT NULL,
  due_on date,
  status text NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned','in_progress','submitted','accepted','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id,road_id,road_side,collector_user_id,geometry_version)
);
CREATE UNIQUE INDEX road_assignment_active ON walkin.road_assignments(road_id,road_side)
  WHERE status IN ('assigned','in_progress','submitted');
CREATE INDEX road_collector_work ON walkin.road_assignments(collector_user_id,status);
CREATE FUNCTION walkin.validate_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM walkin.users u JOIN walkin.roles r ON u.role_id=r.id
     WHERE u.id=NEW.collector_user_id AND r.tag='volunteer')
    OR NOT EXISTS (SELECT 1 FROM walkin.roads WHERE id=NEW.road_id AND geometry_version=NEW.geometry_version AND path_points IS NOT NULL)
  THEN RAISE EXCEPTION 'Invalid collector or road version' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assignment_guard BEFORE INSERT OR UPDATE OF collector_user_id,road_id,geometry_version
  ON walkin.road_assignments FOR EACH ROW EXECUTE FUNCTION walkin.validate_assignment();

CREATE TABLE walkin.capture_sessions (
  id uuid PRIMARY KEY,
  assignment_id uuid NOT NULL UNIQUE,
  road_id uuid NOT NULL,
  road_side text NOT NULL,
  collector_user_id uuid NOT NULL,
  geometry_version integer NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','finished','accepted','abandoned')),
  revision integer NOT NULL DEFAULT 1,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  accepted_at timestamptz,
  expected_slots integer CHECK(expected_slots BETWEEN 1 AND 600),
  FOREIGN KEY (assignment_id,road_id,road_side,collector_user_id,geometry_version)
    REFERENCES walkin.road_assignments(id,road_id,road_side,collector_user_id,geometry_version),
  UNIQUE(id,road_id,road_side),
  CHECK(status NOT IN ('finished','accepted') OR (finished_at IS NOT NULL AND expected_slots IS NOT NULL)),
  CHECK((status='accepted')=(accepted_at IS NOT NULL))
);
CREATE INDEX sessions_by_side ON walkin.capture_sessions(road_id,road_side,accepted_at);
CREATE TABLE walkin.observations (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES walkin.capture_sessions(id),
  sequence integer NOT NULL CHECK(sequence BETWEEN 1 AND 600),
  position integer NOT NULL CHECK(position BETWEEN 1 AND 600),
  kind text NOT NULL CHECK(kind IN ('shopfront','gap','inaccessible')),
  note text,
  UNIQUE(session_id,sequence),
  UNIQUE(session_id,position) DEFERRABLE INITIALLY DEFERRED,
  UNIQUE(id,session_id,kind)
);
