-- Run as the staging owner with psql -v worker=YOUR_EXISTING_WORKER_LOGIN
-- The login must already have rds_iam and CONNECT on the intended database.
\set ON_ERROR_STOP on
BEGIN;
GRANT USAGE ON SCHEMA walkin TO :"worker";
GRANT SELECT ON walkin.visible_frontages, walkin.observations, walkin.roads, walkin.capture_sessions,
  walkin.captures, walkin.image_variants, walkin.capture_jobs, walkin.strip_cache_jobs TO :"worker";
-- Row locks in the verifier require an UPDATE privilege on each locked table.
GRANT UPDATE (id) ON walkin.roads, walkin.capture_sessions TO :"worker";
GRANT UPDATE (status, perceptual_hash, offset_m, decision_reason) ON walkin.captures TO :"worker";
GRANT UPDATE (purged_at) ON walkin.image_variants TO :"worker";
GRANT UPDATE ON walkin.capture_jobs TO :"worker";
GRANT UPDATE, DELETE ON walkin.strip_cache_jobs TO :"worker";
GRANT INSERT ON walkin.capture_checks, walkin.notifications TO :"worker";
COMMIT;
