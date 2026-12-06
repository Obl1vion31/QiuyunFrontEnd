-- 只升级来源格式保护，不改写任何现有月份或人数。
CREATE OR REPLACE FUNCTION qiuyun_guard_monthly_private_sources() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.data->>'schemaVersion' = '3' AND NEW.data->>'schemaVersion' IS DISTINCT FROM '3')
    OR (OLD.data->>'schemaVersion' = '2' AND COALESCE(NEW.data->>'schemaVersion', '') NOT IN ('2', '3')) THEN
    RAISE EXCEPTION 'Private source format cannot be downgraded; refresh the application.'
      USING ERRCODE = '23514', CONSTRAINT = 'operations_monthly_private_sources_no_downgrade';
  END IF;
  RETURN NEW;
END;
$$;
