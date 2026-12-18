export async function captureMaterialVersion(client, materialId, actorId) {
  // The caller holds the material row lock or just created the row.
  await client.query(
    `WITH captured AS (
       INSERT INTO material_history (material_id, version, title, url, changed_by, snapshot)
       SELECT m.id, m.version, m.title, m.url, $2, to_jsonb(m) - 'import_key'
       FROM materials m WHERE m.id = $1
       ON CONFLICT (material_id, version) DO UPDATE SET
         title = EXCLUDED.title,
         url = EXCLUDED.url,
         snapshot = EXCLUDED.snapshot
       WHERE material_history.snapshot IS NULL
       RETURNING id
     )
     INSERT INTO material_version_files (material_history_id, file_id)
     SELECT captured.id, f.id
     FROM captured CROSS JOIN stored_files f
     WHERE f.material_id = $1 AND NOT f.archived`,
    [materialId, actorId],
  );
}
