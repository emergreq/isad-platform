ALTER TABLE retakes ADD COLUMN reserve_of integer REFERENCES retakes(id);
ALTER TABLE retakes ADD CONSTRAINT retake_reserve_kind CHECK (reserve_of IS NULL OR (kind = 'retake' AND reserve_of <> id));
CREATE UNIQUE INDEX retake_one_reserve ON retakes(reserve_of) WHERE reserve_of IS NOT NULL;
