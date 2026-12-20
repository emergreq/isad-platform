ALTER TABLE contacts DROP CONSTRAINT IF EXISTS chk_contacts_reachable;
ALTER TABLE contacts ADD CONSTRAINT chk_contacts_reachable
  CHECK (btrim(email) <> '' OR btrim(telegram) <> '' OR btrim(phone) <> '') NOT VALID;
