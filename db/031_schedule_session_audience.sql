ALTER TABLE public.sessions
    ADD COLUMN schedule_audience jsonb
    CHECK (schedule_audience IS NULL OR jsonb_typeof(schedule_audience) = 'array');
