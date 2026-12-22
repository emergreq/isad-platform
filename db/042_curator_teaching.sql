-- Curator visibility follows current membership in a curated group and the subject's audience.
CREATE FUNCTION curator_has_student(p_curator integer,p_student integer,p_offering integer)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM group_curators gc
    JOIN memberships m ON m.group_id=gc.group_id
    JOIN users u ON u.id=m.user_id
    WHERE gc.curator_id=p_curator AND m.user_id=p_student
      AND u.disabled_at IS NULL AND u.role IN ('student','headman')
      AND m.starts_on<=msk_today() AND (m.ends_on IS NULL OR m.ends_on>=msk_today())
      AND offering_has_group(p_offering,m.group_id)
  )
$$;

CREATE OR REPLACE FUNCTION can_manage_offering(p_user integer,p_offering integer)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM users u WHERE u.id=p_user
      AND (u.role='coordinator' OR (u.role IN ('teacher','curator')
        AND EXISTS(SELECT 1 FROM offerings o WHERE o.id=p_offering AND o.teacher_id=u.id)))
  )
$$;
