import { pool, transaction } from "./db.js";
import { readFile, readdir } from "node:fs/promises";
await pool.query(
  "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
);
// These migrations were already published on db-improvements under earlier numbers.
const previousNames = {
  "032_contact_ownership.sql": "029_contact_ownership.sql",
  "033_student_retake_registration.sql": "030_student_retake_registration.sql",
  "025_materials_version_positive.sql": "019_materials_version_positive.sql",
  "026_headman_assignments_daterange_intersections_fix.sql": "020_headman_assignments_daterange_intersections_fix.sql",
  "027_stored_files_purpose.sql": "021_stored_files_purpose.sql",
  "028_headman_membership_period.sql": "022_headman_membership_period.sql",
};

for (const file of (await readdir(new URL("../db/", import.meta.url)))
  .filter((x) => /^\d+.*\.sql$/.test(x))
  .sort()) {
  await transaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(472315)");
    if (
      !(await c.query("SELECT 1 FROM schema_migrations WHERE name = ANY($1::text[])", [[file, previousNames[file] ?? file]]))
        .rowCount
    ) {
      await c.query(
        await readFile(new URL("../db/" + file, import.meta.url), "utf8"),
      );
      await c.query("INSERT INTO schema_migrations(name) VALUES($1)", [file]);
      console.log("Applied", file);
    }
  });
}
await pool.end();
