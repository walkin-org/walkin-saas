-- Keep validation errors on their original submission and expose one row per error.

CREATE VIEW walkin.collection_validation_errors AS
SELECT
  collection.id AS submission_id,
  collection.collector_user_id,
  collection.shop_id,
  collection.collection_type,
  collection.validated_at AS logged_at,
  entry.ordinality - 1 AS error_index,
  entry.value ->> 'code' AS code,
  entry.value ->> 'field' AS field,
  CASE
    WHEN jsonb_typeof(entry.value) = 'string' THEN entry.value #>> '{}'
    ELSE entry.value ->> 'message'
  END AS message
FROM walkin.data_collections AS collection
CROSS JOIN LATERAL jsonb_array_elements(collection.error_logs_validation) WITH ORDINALITY AS entry(value, ordinality)
WHERE collection.validation_data IS FALSE;

CREATE FUNCTION walkin.check_validation_errors() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF jsonb_typeof(NEW.error_logs_validation) IS DISTINCT FROM 'array' OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(NEW.error_logs_validation) AS entry(value)
    WHERE jsonb_typeof(entry.value) IS DISTINCT FROM 'object'
      OR jsonb_typeof(entry.value -> 'code') IS DISTINCT FROM 'string'
      OR length(btrim(entry.value ->> 'code')) = 0
      OR coalesce(jsonb_typeof(entry.value -> 'field'), 'string') <> 'string'
      OR coalesce(jsonb_typeof(entry.value -> 'message'), 'string') <> 'string'
  ) THEN
    RAISE EXCEPTION 'Validation errors require a non-empty code and optional text field and message'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER data_collections_check_errors_on_insert
BEFORE INSERT ON walkin.data_collections
FOR EACH ROW EXECUTE FUNCTION walkin.check_validation_errors();

CREATE TRIGGER data_collections_check_errors_on_update
BEFORE UPDATE OF error_logs_validation ON walkin.data_collections
FOR EACH ROW
WHEN (NEW.error_logs_validation IS DISTINCT FROM OLD.error_logs_validation)
EXECUTE FUNCTION walkin.check_validation_errors();

