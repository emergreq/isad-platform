import {pool} from './db.js';
import {json,text} from './mvp-utils.js';
import {recommendProjects} from './project-recommendations.js';

export async function projectAssistantRoute(req,user){
  const query=text((await json(req)).query,1500);
  const [positions,skills,preferences]=await Promise.all([
    pool.query(`SELECT p.id,p.title,p.description,r.id role_id,r.title position,r.skills,
      r.capacity-(SELECT count(*)::int FROM project_members pm WHERE pm.role_id=r.id) free_places
      FROM projects p JOIN project_roles r ON r.project_id=p.id
      WHERE p.owner_id<>$1
        AND NOT EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id=p.id AND pm.user_id=$1)
        AND NOT EXISTS(SELECT 1 FROM applications a WHERE a.role_id=r.id AND a.user_id=$1)
      ORDER BY p.id DESC,r.id`,[user.id]),
    pool.query('SELECT s.name FROM user_skills us JOIN skills s ON s.id=us.skill_id WHERE us.user_id=$1',[user.id]),
    pool.query('SELECT topics,roles FROM project_interests WHERE user_id=$1',[user.id]),
  ]);
  return recommendProjects(query,positions.rows,skills.rows.map(s=>s.name),preferences.rows[0]||{topics:[],roles:[]});
}
