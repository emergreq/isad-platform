-- Older uploads inherited the personal default even for attached materials.
UPDATE public.stored_files
SET purpose = 'library'
WHERE material_id IS NOT NULL AND purpose = 'personal';

ALTER TABLE public.stored_files
ADD CONSTRAINT stored_files_purpose_material_check CHECK (
    (purpose = 'library' AND material_id IS NOT NULL)
    OR (purpose IN ('personal', 'schedule') AND material_id IS NULL)
);
