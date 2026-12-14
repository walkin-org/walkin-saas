-- One-time bootstrap after db:migrate, as the schema owner on the new dev database.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'walkin_saas_dev' THEN
    RAISE EXCEPTION 'Expected walkin_saas_dev';
  END IF;
END $$;

CREATE ROLE walkin_saas_dev_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT rds_iam TO walkin_saas_dev_app;
REVOKE ALL ON DATABASE walkin_saas_dev FROM PUBLIC;
GRANT CONNECT ON DATABASE walkin_saas_dev TO walkin_saas_dev_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public, walkin TO walkin_saas_dev_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, walkin TO walkin_saas_dev_app;
REVOKE ALL ON walkin._walkin_migrations FROM walkin_saas_dev_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public, walkin TO walkin_saas_dev_app;
COMMIT;
