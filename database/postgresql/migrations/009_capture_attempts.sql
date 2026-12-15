CREATE TABLE walkin.captures (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL,
  observation_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'shopfront' CHECK(kind='shopfront'),
  FOREIGN KEY(observation_id,session_id,kind) REFERENCES walkin.observations(id,session_id,kind),
  attempt integer NOT NULL DEFAULT 1 CHECK(attempt>0),
  replaces_capture_id uuid UNIQUE,
  UNIQUE(observation_id,attempt),
  UNIQUE(id,observation_id),
  FOREIGN KEY(replaces_capture_id,observation_id) REFERENCES walkin.captures(id,observation_id),
  CHECK((attempt=1)=(replaces_capture_id IS NULL) AND replaces_capture_id IS DISTINCT FROM id),
  shop_name text NOT NULL CHECK(length(trim(shop_name)) BETWEEN 1 AND 160),
  captured_at timestamptz NOT NULL,
  latitude double precision CHECK(latitude BETWEEN -90 AND 90),
  longitude double precision CHECK(longitude BETWEEN -180 AND 180),
  accuracy_m double precision CHECK(accuracy_m BETWEEN 0 AND 10000),
  heading_deg double precision CHECK(heading_deg>=0 AND heading_deg<360),
  CHECK(num_nulls(latitude,longitude,accuracy_m) IN (0,3)),
  request_hash text NOT NULL CHECK(request_hash ~ '^[0-9a-f]{64}$'),
  original_key text NOT NULL UNIQUE CHECK(original_key='captures/'||id::text||'/original'),
  sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer NOT NULL CHECK(byte_size BETWEEN 1 AND 10485760),
  mime text NOT NULL CHECK(mime IN ('image/jpeg','image/png')),
  uploaded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'uploading' CHECK(status IN
    ('uploading','pending','flagged','needs_review','verified','replaced','withdrawn')),
  offset_m double precision CHECK(offset_m>=0 AND offset_m<=100000),
  perceptual_hash text,
  decision_reason text,
  reviewed_by uuid REFERENCES walkin.users(id),
  reviewed_at timestamptz,
  privacy_cleared boolean NOT NULL DEFAULT false,
  masks jsonb CHECK(jsonb_typeof(masks)='array'),
  CHECK(status='uploading' OR uploaded_at IS NOT NULL),
  CHECK(status<>'verified' OR (privacy_cleared AND masks IS NOT NULL AND reviewed_by IS NOT NULL
    AND reviewed_at IS NOT NULL AND offset_m IS NOT NULL AND decision_reason IS NOT NULL))
);
CREATE INDEX capture_queue ON walkin.captures(status,created_at,id);
CREATE INDEX session_captures ON walkin.captures(session_id,status);
CREATE UNIQUE INDEX current_attempt ON walkin.captures(observation_id) WHERE status<>'replaced';
CREATE FUNCTION walkin.validate_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status<>'uploading' OR (NEW.attempt>1 AND NOT EXISTS (
    SELECT 1 FROM walkin.captures c WHERE c.id=NEW.replaces_capture_id AND c.attempt=NEW.attempt-1 AND c.status='replaced'
  )) THEN RAISE EXCEPTION 'Invalid capture attempt' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER capture_insert BEFORE INSERT ON walkin.captures FOR EACH ROW EXECUTE FUNCTION walkin.validate_attempt();

CREATE TABLE walkin.capture_checks (
  capture_id uuid NOT NULL REFERENCES walkin.captures(id),
  revision integer NOT NULL,
  check_code text NOT NULL,
  result text NOT NULL CHECK(result IN ('pass','fail','inconclusive','error')),
  score double precision,
  threshold double precision,
  algorithm_version text NOT NULL,
  detail_json jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY(capture_id,revision,check_code)
);
-- Durable outbox. Commit the work item and the pending capture together.
CREATE TABLE walkin.capture_jobs (
  capture_id uuid NOT NULL REFERENCES walkin.captures(id),
  revision integer NOT NULL,
  state text NOT NULL DEFAULT 'ready' CHECK(state IN ('ready','working','done','dead')),
  tries integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  lease uuid,
  last_error text,
  PRIMARY KEY(capture_id,revision)
);
CREATE INDEX capture_work ON walkin.capture_jobs(available_at) WHERE state IN ('ready','working');
CREATE TABLE walkin.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES walkin.users(id),
  capture_id uuid NOT NULL REFERENCES walkin.captures(id),
  revision integer NOT NULL,
  kind text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE(capture_id,revision,kind)
);
CREATE INDEX capture_notifications ON walkin.notifications(user_id,created_at DESC);
