-- Keep teaching history when an obsolete account is disabled.
ALTER TABLE users ADD COLUMN disabled_at timestamptz;
