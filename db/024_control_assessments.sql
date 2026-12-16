CREATE OR REPLACE FUNCTION sync_event_assessment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind IN ('coursework','test') THEN
 INSERT INTO assessments(offering_id,kind,title,description,due_at,event_id,created_by)
 VALUES(NEW.offering_id,NEW.kind,NEW.title,NEW.description,COALESCE(NEW.starts_at,NEW.event_date::timestamp AT TIME ZONE 'Europe/Moscow'),NEW.id,NEW.created_by)
 ON CONFLICT(event_id) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,due_at=EXCLUDED.due_at;
 END IF;
 RETURN NEW;
END $$;
INSERT INTO assessments(offering_id,kind,title,description,due_at,event_id,created_by)
 SELECT offering_id,'test',title,description,COALESCE(starts_at,event_date::timestamp AT TIME ZONE 'Europe/Moscow'),id,created_by FROM calendar_events WHERE kind='test'
 ON CONFLICT(event_id) DO NOTHING;
