-- добавляет проверку что версия положительная в таблицы materials и material_history
ALTER TABLE public.materials
ADD CONSTRAINT materials_version_positive_check CHECK(version > 0);

ALTER TABLE public.material_history
ADD CONSTRAINT material_history_version_positive_check CHECK(version > 0);
