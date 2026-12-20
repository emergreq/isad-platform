ALTER TABLE hackathons
 ADD COLUMN cover_data bytea,
 ADD COLUMN cover_mime text CHECK(cover_mime IN ('image/jpeg','image/png','image/webp')),
 ADD CONSTRAINT hackathon_cover_pair CHECK ((cover_data IS NULL) = (cover_mime IS NULL)),
 ADD CONSTRAINT hackathon_cover_size CHECK (octet_length(cover_data)<=2097152);
