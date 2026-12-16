CREATE TABLE schedule_calendar_config (
 id boolean PRIMARY KEY DEFAULT true CHECK(id),
 anchor_monday date NOT NULL CHECK(extract(isodow FROM anchor_monday)=1),
 anchor_week text NOT NULL CHECK(anchor_week IN ('upper','lower')),
 updated_by integer NOT NULL REFERENCES users,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sessions ADD COLUMN schedule_slot_key text;
CREATE UNIQUE INDEX sessions_schedule_slot ON sessions(offering_id,schedule_slot_key) WHERE schedule_slot_key IS NOT NULL;
