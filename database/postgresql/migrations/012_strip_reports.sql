CREATE TABLE walkin.place_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  capture_id uuid NOT NULL REFERENCES walkin.captures(id),
  reporter_user_id uuid REFERENCES walkin.users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK(kind IN ('privacy','closed','wrong_photo','wrong_position','wrong_name','other')),
  note text,
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  UNIQUE(capture_id,reporter_user_id,kind)
);
CREATE INDEX reports_queue ON walkin.place_reports(created_at) WHERE status='open';
CREATE TABLE walkin.survey_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor uuid NOT NULL REFERENCES walkin.users(id),
  action text NOT NULL,
  subject uuid NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX survey_decisions ON walkin.survey_audit(subject,created_at);
-- Installation-specific runtime role is absent in embedded tests and other installations.
DO $$
BEGIN
  IF current_database()='walkin_saas_dev' AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname='walkin_saas_dev_app') THEN
    GRANT SELECT,INSERT,UPDATE ON walkin.shop_frontages,walkin.road_assignments,walkin.capture_sessions,
      walkin.observations,walkin.captures,walkin.capture_jobs,walkin.notifications,walkin.place_reports TO walkin_saas_dev_app;
    GRANT SELECT,INSERT ON walkin.capture_checks,walkin.survey_audit,walkin.strip_versions,walkin.strip_entries TO walkin_saas_dev_app;
    GRANT SELECT,INSERT,UPDATE,DELETE ON walkin.staff_scopes TO walkin_saas_dev_app;
    GRANT SELECT,INSERT,UPDATE(purged_at) ON walkin.image_variants TO walkin_saas_dev_app;
    GRANT SELECT ON walkin.visible_frontages TO walkin_saas_dev_app;
  END IF;
END $$;
