ALTER TABLE applications ADD COLUMN resume_file_id uuid REFERENCES stored_files;
ALTER TABLE applications ADD COLUMN profile_snapshot jsonb;
CREATE INDEX applications_resume ON applications(resume_file_id) WHERE resume_file_id IS NOT NULL;

UPDATE applications a SET resume_file_id=p.resume_file_id
FROM user_profiles p JOIN stored_files f ON f.id=p.resume_file_id
WHERE p.user_id=a.user_id AND f.owner_id=a.user_id AND f.material_id IS NULL
AND f.purpose='personal' AND f.mime='application/pdf' AND NOT f.archived;

UPDATE applications a SET profile_snapshot=jsonb_build_object(
 'bio',COALESCE((SELECT bio FROM user_profiles WHERE user_id=a.user_id),''),
 'skills',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) ORDER BY s.name) FROM user_skills us JOIN skills s ON s.id=us.skill_id WHERE us.user_id=a.user_id),'[]'::jsonb),
 'topics',COALESCE((SELECT to_jsonb(topics) FROM project_interests WHERE user_id=a.user_id),'[]'::jsonb),
 'roles',COALESCE((SELECT to_jsonb(roles) FROM project_interests WHERE user_id=a.user_id),'[]'::jsonb)
);
