ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('student','headman','teacher','coordinator','curator'));

CREATE TABLE group_curators (
  group_id integer PRIMARY KEY REFERENCES groups,
  curator_id integer NOT NULL REFERENCES users,
  assigned_by integer NOT NULL REFERENCES users,
  assigned_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX group_curators_user ON group_curators(curator_id);
