ALTER TABLE assessments
 ADD COLUMN submission_format text NOT NULL DEFAULT 'standard'
 CHECK (submission_format IN ('standard','contest')),
 ADD COLUMN contest_url text NOT NULL DEFAULT '';

ALTER TABLE assessment_results
 ADD COLUMN contest_participant_id text,
 ADD COLUMN contest_participant_name text,
 ADD CONSTRAINT contest_participant_fields CHECK (
   (contest_participant_id IS NULL AND contest_participant_name IS NULL)
   OR (contest_participant_id IS NOT NULL AND contest_participant_name IS NOT NULL
       AND length(btrim(contest_participant_id)) BETWEEN 1 AND 120
       AND length(btrim(contest_participant_name)) > 0)
 );

-- Existing Yandex Contest assignments retain their category and submitted results.
UPDATE assessments a
 SET submission_format='contest'
 FROM calendar_events e
 WHERE a.event_id=e.id AND a.kind IN ('homework','test')
 AND e.url ~* '^https://(official\.)?contest\.yandex\.ru/contest/[0-9]+(/|$|\?)';
