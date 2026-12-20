-- A student belongs to at most one academic group on any given day.
-- Existing inconsistent periods must be corrected before applying this migration.
ALTER TABLE public.memberships
    ADD CONSTRAINT memberships_no_overlapping_periods
    EXCLUDE USING gist (
        user_id WITH =,
        daterange(starts_on, ends_on, '[]') WITH &&
    );
