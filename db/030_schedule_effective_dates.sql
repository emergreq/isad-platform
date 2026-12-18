ALTER TABLE public.schedule_imports
    ADD COLUMN effective_from date;

-- Older publications had no start date. They remain the fallback template.
CREATE INDEX schedule_imports_effective_date_idx
    ON public.schedule_imports (effective_from DESC NULLS LAST, published_at DESC, id DESC)
    WHERE published_at IS NOT NULL;
