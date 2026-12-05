-- The activity table is your audit log. Block UPDATE and DELETE at the DB level.
CREATE OR REPLACE FUNCTION activity_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'activity is an audit log and is append-only (attempted %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_activity_no_update ON activity;
CREATE TRIGGER trg_activity_no_update BEFORE UPDATE OR DELETE ON activity
FOR EACH ROW EXECUTE FUNCTION activity_append_only();
