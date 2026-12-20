-- External assignment deadlines also have an assessment journal.
-- For date-only deadlines the full final day remains available.
CREATE OR REPLACE FUNCTION sync_event_assessment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind IN ('coursework','test','deadline') THEN
 INSERT INTO assessments(offering_id,kind,title,description,due_at,event_id,created_by,created_at)
 VALUES(NEW.offering_id,CASE WHEN NEW.kind='deadline' THEN 'homework' ELSE NEW.kind END,NEW.title,NEW.description,
 COALESCE(NEW.starts_at,CASE WHEN NEW.kind='deadline' THEN ((NEW.event_date+1)::timestamp AT TIME ZONE 'Europe/Moscow')-interval '1 second' ELSE NEW.event_date::timestamp AT TIME ZONE 'Europe/Moscow' END),
 NEW.id,NEW.created_by,NEW.created_at)
 ON CONFLICT(event_id) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,due_at=EXCLUDED.due_at;
 END IF;
 RETURN NEW;
END $$;

INSERT INTO assessments(offering_id,kind,title,description,due_at,event_id,created_by,created_at)
 SELECT offering_id,'homework',title,description,COALESCE(starts_at,((event_date+1)::timestamp AT TIME ZONE 'Europe/Moscow')-interval '1 second'),id,created_by,created_at
 FROM calendar_events WHERE kind='deadline'
 ON CONFLICT(event_id) DO NOTHING;