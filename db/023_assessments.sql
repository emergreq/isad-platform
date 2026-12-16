CREATE TABLE assessments (
 id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 offering_id integer NOT NULL REFERENCES offerings,
 kind text NOT NULL CHECK(kind IN ('homework','coursework','exam','test')),
 title text NOT NULL, description text NOT NULL DEFAULT '', due_at timestamptz NOT NULL,
 max_points numeric(8,2) NOT NULL DEFAULT 100 CHECK(max_points>0),
 homework_id integer UNIQUE REFERENCES homework, event_id integer UNIQUE REFERENCES calendar_events,
 created_by integer NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE assessment_results (
 assessment_id integer REFERENCES assessments, student_id integer REFERENCES users,
 answer text NOT NULL DEFAULT '', url text NOT NULL DEFAULT '', submitted_at timestamptz,
 decision text NOT NULL DEFAULT 'submitted' CHECK(decision IN ('submitted','accepted','revision','rejected')),
 points numeric(8,2), grade smallint CHECK(grade BETWEEN 2 AND 5), feedback text NOT NULL DEFAULT '',
 reviewed_by integer REFERENCES users, reviewed_at timestamptz,
 version integer NOT NULL DEFAULT 1, PRIMARY KEY(assessment_id,student_id),
 CHECK(points IS NULL OR points>=0), CHECK(NOT(decision='accepted' AND grade=2))
);
CREATE TABLE assessment_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, assessment_id integer NOT NULL REFERENCES assessments,
 student_id integer NOT NULL REFERENCES users, actor_id integer NOT NULL REFERENCES users,
 action text NOT NULL, snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE debts ADD COLUMN assessment_id integer REFERENCES assessments;
CREATE INDEX debts_by_assessment ON debts(assessment_id,student_id) WHERE NOT closed;
CREATE FUNCTION sync_homework_assessment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO assessments(offering_id,kind,title,description,due_at,homework_id,created_by)
 SELECT s.offering_id,'homework',NEW.title,NEW.description,NEW.due_at,NEW.id,o.teacher_id FROM sessions s JOIN offerings o ON o.id=s.offering_id WHERE s.id=NEW.session_id
 ON CONFLICT(homework_id) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,due_at=EXCLUDED.due_at;
 RETURN NEW;
END $$;
CREATE TRIGGER homework_assessment AFTER INSERT OR UPDATE ON homework FOR EACH ROW EXECUTE FUNCTION sync_homework_assessment();
INSERT INTO assessments(offering_id,kind,title,description,due_at,homework_id,created_by)
 SELECT s.offering_id,'homework',h.title,h.description,h.due_at,h.id,o.teacher_id FROM homework h JOIN sessions s ON s.id=h.session_id JOIN offerings o ON o.id=s.offering_id;
CREATE FUNCTION sync_event_assessment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='coursework' THEN
 INSERT INTO assessments(offering_id,kind,title,description,due_at,event_id,created_by)
 VALUES(NEW.offering_id,'coursework',NEW.title,NEW.description,COALESCE(NEW.starts_at,NEW.event_date::timestamp AT TIME ZONE 'Europe/Moscow'),NEW.id,NEW.created_by)
 ON CONFLICT(event_id) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,due_at=EXCLUDED.due_at;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER coursework_assessment AFTER INSERT OR UPDATE ON calendar_events FOR EACH ROW EXECUTE FUNCTION sync_event_assessment();
INSERT INTO assessments(offering_id,kind,title,description,due_at,event_id,created_by)
 SELECT offering_id,'coursework',title,description,COALESCE(starts_at,event_date::timestamp AT TIME ZONE 'Europe/Moscow'),id,created_by FROM calendar_events WHERE kind='coursework';
CREATE FUNCTION validate_assessment_result() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE maximum numeric;
BEGIN
 SELECT max_points INTO maximum FROM assessments WHERE id=NEW.assessment_id FOR SHARE;
 IF NEW.points>maximum THEN RAISE EXCEPTION 'Баллы превышают максимум' USING ERRCODE='23514'; END IF;
 IF NEW.decision='accepted' AND NEW.grade IS DISTINCT FROM 2 THEN
 WITH closed AS (UPDATE debts SET closed=true WHERE assessment_id=NEW.assessment_id AND student_id=NEW.student_id AND NOT closed RETURNING id)
 INSERT INTO debt_events(debt_id,actor_id,event,note) SELECT id,NEW.reviewed_by,'closed','Работа принята преподавателем' FROM closed;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assessment_result_check BEFORE INSERT OR UPDATE ON assessment_results FOR EACH ROW EXECUTE FUNCTION validate_assessment_result();
