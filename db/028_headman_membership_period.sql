LOCK TABLE public.memberships, public.headman_assignments IN SHARE ROW EXCLUSIVE MODE;

-- A single membership must cover the entire assignment, including open ends.
CREATE FUNCTION public.uncovered_headman_assignment(user_to_check integer DEFAULT NULL)
RETURNS integer
LANGUAGE sql STABLE
AS $$
    SELECT a.id
    FROM public.headman_assignments a
    WHERE (user_to_check IS NULL OR a.user_id = user_to_check)
      AND NOT EXISTS (
          SELECT 1
          FROM public.memberships m
          WHERE m.user_id = a.user_id
            AND m.group_id = a.group_id
            AND daterange(m.starts_on, m.ends_on, '[]')
                @> daterange(a.starts_on, a.ends_on, '[]')
      )
    ORDER BY a.id
    LIMIT 1
$$;

CREATE FUNCTION public.assert_headman_membership(user_to_check integer DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
    assignment_id integer := public.uncovered_headman_assignment(user_to_check);
BEGIN
    IF assignment_id IS NOT NULL THEN
        RAISE EXCEPTION 'Назначение старосты % должно входить в один период членства в группе', assignment_id
            USING ERRCODE = '23514', CONSTRAINT = 'headman_assignment_inside_membership';
    END IF;
END;
$$;

SELECT public.assert_headman_membership();

-- Update the shared user row to serialize writes in both tables.
-- At repeatable read, a concurrent change forces a retry instead of using an old snapshot.
CREATE FUNCTION public.serialize_headman_membership_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    old_user integer;
    new_user integer;
    affected_user integer;
BEGIN
    IF TG_OP <> 'INSERT' THEN old_user := OLD.user_id; END IF;
    IF TG_OP <> 'DELETE' THEN new_user := NEW.user_id; END IF;
    FOR affected_user IN
        SELECT DISTINCT user_id
        FROM unnest(ARRAY[old_user, new_user]) AS ids(user_id)
        WHERE user_id IS NOT NULL
        ORDER BY user_id
    LOOP
        UPDATE public.users SET name = name WHERE id = affected_user;
    END LOOP;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE FUNCTION public.check_headman_membership_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'TRUNCATE' THEN
        PERFORM public.assert_headman_membership();
    ELSE
        IF TG_OP <> 'INSERT' THEN
            PERFORM public.assert_headman_membership(OLD.user_id);
        END IF;
        IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.user_id <> OLD.user_id) THEN
            PERFORM public.assert_headman_membership(NEW.user_id);
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER serialize_membership_change
BEFORE INSERT OR UPDATE OR DELETE ON public.memberships
FOR EACH ROW EXECUTE FUNCTION public.serialize_headman_membership_change();

CREATE TRIGGER serialize_headman_assignment_change
BEFORE INSERT OR UPDATE OR DELETE ON public.headman_assignments
FOR EACH ROW EXECUTE FUNCTION public.serialize_headman_membership_change();

CREATE CONSTRAINT TRIGGER check_headman_after_membership_change
AFTER INSERT OR UPDATE OR DELETE ON public.memberships
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.check_headman_membership_change();

CREATE CONSTRAINT TRIGGER check_headman_after_assignment_change
AFTER INSERT OR UPDATE OR DELETE ON public.headman_assignments
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.check_headman_membership_change();

CREATE TRIGGER check_headman_after_membership_truncate
AFTER TRUNCATE ON public.memberships
FOR EACH STATEMENT EXECUTE FUNCTION public.check_headman_membership_change();
