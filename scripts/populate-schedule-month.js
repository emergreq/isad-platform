import {Readable} from 'node:stream';
import {pool} from '../server/db.js';
import {journalCalendar} from '../server/journal-calendar.js';
const month=process.argv[2];if(!/^\d{4}-\d{2}$/.test(month||''))throw Error('Usage: node scripts/populate-schedule-month.js YYYY-MM');
try{
 const actor=(await pool.query("SELECT id,role FROM users WHERE role='coordinator' AND disabled_at IS NULL ORDER BY id LIMIT 1")).rows[0];if(!actor)throw Error('Coordinator required');
 const offerings=(await pool.query("SELECT o.id,c.title FROM offerings o JOIN users u ON u.id=o.teacher_id JOIN courses c ON c.id=o.course_id WHERE u.role='teacher' AND u.disabled_at IS NULL ORDER BY o.id")).rows;
 for(const o of offerings){const before=(await pool.query('SELECT count(*)::int n FROM sessions WHERE offering_id=$1',[o.id])).rows[0].n;
  const calendar=await journalCalendar({method:'GET',url:`/api/offerings/${o.id}/journal-calendar?month=${month}`},actor);
  for(const slot of calendar.classes.filter(s=>s.scheduled)){
   const req=Readable.from([Buffer.from(JSON.stringify({month,slot_key:slot.slot_key}))]);req.method='POST';req.url=`/api/offerings/${o.id}/journal-calendar/open`;await journalCalendar(req,actor);
  }
  const after=(await pool.query('SELECT count(*)::int n FROM sessions WHERE offering_id=$1',[o.id])).rows[0].n;
  console.log(JSON.stringify({offering_id:o.id,course:o.title,created:after-before,month}));
 }
 const remaining=(await pool.query("SELECT count(*)::int n FROM groups WHERE name IN ('ИСАД-101','ИСАД-102')")).rows[0].n;console.log(JSON.stringify({legacy_groups:remaining}));
}finally{await pool.end();}

