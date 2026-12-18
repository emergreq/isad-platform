ALTER TABLE contacts ADD COLUMN user_id integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE contacts ADD COLUMN phone text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX contacts_user_id_unique ON contacts(user_id) WHERE user_id IS NOT NULL;
