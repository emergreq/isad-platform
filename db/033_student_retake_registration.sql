ALTER TABLE retake_registrations
  ADD COLUMN registered_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN registered_by integer REFERENCES users(id),
  ADD COLUMN registration_method text NOT NULL DEFAULT 'staff'
    CHECK (registration_method IN ('staff','student'));
CREATE INDEX retake_registrations_by_retake ON retake_registrations(retake_id, registered_at);
