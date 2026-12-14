--расширение чтобы гист работал с интом
CREATE EXTENSION IF NOT EXISTS btree_gist;


--запрет на пересечение промежутков назначений старост
ALTER TABLE public.headman_assignments
ADD CONSTRAINT forbid_assignments_daterange_intersections
EXCLUDE USING gist (
    group_id WITH =,
    daterange(starts_on, ends_on, '[]') WITH &&
);