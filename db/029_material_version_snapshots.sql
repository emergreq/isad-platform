ALTER TABLE public.material_history
    ADD COLUMN snapshot jsonb;

-- NULL means this old version has no reliable snapshot of the card or its files.
CREATE TABLE public.material_version_files (
    material_history_id bigint NOT NULL REFERENCES public.material_history(id) ON DELETE CASCADE,
    file_id uuid NOT NULL REFERENCES public.stored_files(id),
    PRIMARY KEY (material_history_id, file_id)
);
