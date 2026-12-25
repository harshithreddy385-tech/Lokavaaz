import pg from 'pg';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Run with node --env-file=.env remove-demo-data.mjs --apply
if (!process.argv.includes('--apply') || !process.env.DATABASE_URL) {
  throw new Error('A PostgreSQL DATABASE_URL and --apply are required.');
}
if (!/^postgres(?:ql)?:\/\//i.test(process.env.DATABASE_URL)) {
  throw new Error('This cleanup only supports PostgreSQL.');
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
let client;
try {
  client = await pool.connect();
  await client.query('BEGIN');
  await client.query(`LOCK TABLE societies, users, sessions, files, posts, votes, saved,
    saved_watch, notification_reads, area_preferences, comments, history, work_records
    IN ACCESS EXCLUSIVE MODE`);
  const query = (sql) => client.query(sql);
  const { rows: [guard] } = await query(`SELECT
    (SELECT count(*) FROM users WHERE demo=1 AND
      (email IS NOT NULL OR google_sub IS NOT NULL OR hash IS NOT NULL)) AS linked_accounts,
    (SELECT count(*) FROM users u JOIN societies s ON s.id=u.sid WHERE u.demo=1 AND coalesce(s.demo,0)=0) AS mixed_users,
    (SELECT count(*) FROM posts p LEFT JOIN users u ON u.id=p.author
      LEFT JOIN societies s ON s.id=p.sid WHERE coalesce(p.demo,0)=0 AND (u.demo=1 OR s.demo=1)) AS mixed_posts,
    (SELECT count(*) FROM posts p JOIN users u ON u.id=p.author WHERE p.demo=1 AND coalesce(u.demo,0)=0) AS real_authors,
    (SELECT count(*) FROM posts p JOIN posts d ON d.id=p.publicId WHERE coalesce(p.demo,0)=0 AND d.demo=1) AS real_links,
    (SELECT count(*) FROM comments c JOIN users u ON u.id=c.author JOIN posts p ON p.id=c.pid
      WHERE (u.demo=1) IS DISTINCT FROM (p.demo=1)) AS mixed_comments,
    (SELECT count(*) FROM votes v JOIN users u ON u.id=v.uid JOIN posts p ON p.id=v.pid
      WHERE (u.demo=1) IS DISTINCT FROM (p.demo=1)) AS mixed_votes,
    (SELECT count(*) FROM saved v JOIN users u ON u.id=v.uid JOIN posts p ON p.id=v.pid
      WHERE (u.demo=1) IS DISTINCT FROM (p.demo=1)) AS mixed_saves,
    (SELECT count(*) FROM files f JOIN societies s ON s.id=f.sid WHERE s.demo=1) AS colony_files`);
  if (Object.values(guard).some(n => Number(n) !== 0)) {
    throw new Error('Cleanup stopped because sample and real records overlap. No changes were made.');
  }
  const selections = {
    societies: 'SELECT * FROM societies WHERE demo=1',
    users: 'SELECT id,sid,name,role,demo,face FROM users WHERE demo=1',
    memberships: 'SELECT id,sid FROM users WHERE coalesce(demo,0)=0 AND sid IN (SELECT id FROM societies WHERE demo=1)',
    posts: 'SELECT * FROM posts WHERE demo=1',
    comments: 'SELECT * FROM comments WHERE pid IN (SELECT id FROM posts WHERE demo=1)',
    votes: 'SELECT * FROM votes WHERE pid IN (SELECT id FROM posts WHERE demo=1)',
    saved: 'SELECT * FROM saved WHERE pid IN (SELECT id FROM posts WHERE demo=1)',
    saved_watch: 'SELECT * FROM saved_watch WHERE pid IN (SELECT id FROM posts WHERE demo=1)',
    history: 'SELECT * FROM history WHERE pid IN (SELECT id FROM posts WHERE demo=1)',
    work_records: 'SELECT * FROM work_records WHERE pid IN (SELECT id FROM posts WHERE demo=1)',
    area_preferences: 'SELECT * FROM area_preferences WHERE uid IN (SELECT id FROM users WHERE demo=1)',
    notification_reads: 'SELECT * FROM notification_reads WHERE uid IN (SELECT id FROM users WHERE demo=1)'
  };
  const backup = {};
  for (const [name, sql] of Object.entries(selections)) backup[name] = (await query(sql)).rows;
  await mkdir(resolve('data'), { recursive: true });
  const path = resolve('data', 'demo-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
  await writeFile(path, JSON.stringify(backup, null, 2), { flag: 'wx', mode: 0o600 });
  await query('UPDATE users SET sid=NULL WHERE coalesce(demo,0)=0 AND sid IN (SELECT id FROM societies WHERE demo=1)');
  await query('DELETE FROM saved WHERE pid IN (SELECT id FROM posts WHERE demo=1)');
  await query('DELETE FROM votes WHERE pid IN (SELECT id FROM posts WHERE demo=1)');
  await query('DELETE FROM comments WHERE pid IN (SELECT id FROM posts WHERE demo=1)');
  // The app normally keeps history append-only. Restore those triggers before committing.
  await query('ALTER TABLE work_records DISABLE TRIGGER preserve_work');
  await query('ALTER TABLE history DISABLE TRIGGER preserve_log');
  await query('DELETE FROM work_records WHERE pid IN (SELECT id FROM posts WHERE demo=1)');
  await query('DELETE FROM history WHERE pid IN (SELECT id FROM posts WHERE demo=1)');
  await query('ALTER TABLE history ENABLE TRIGGER preserve_log');
  await query('ALTER TABLE work_records ENABLE TRIGGER preserve_work');
  await query('DELETE FROM posts WHERE demo=1');
  await query('DELETE FROM sessions WHERE uid IN (SELECT id FROM users WHERE demo=1)');
  await query('DELETE FROM notification_reads WHERE uid IN (SELECT id FROM users WHERE demo=1)');
  await query('DELETE FROM area_preferences WHERE uid IN (SELECT id FROM users WHERE demo=1)');
  await query('DELETE FROM users WHERE demo=1');
  await query('DELETE FROM societies WHERE demo=1');
  await query('COMMIT');
  console.log('Removed sample records.', Object.fromEntries(Object.entries(backup).map(([k,v]) => [k,v.length])));
  console.log('Local backup:', path);
} catch (error) {
  if (client) await client.query('ROLLBACK').catch(() => {});
  console.error('Cleanup failed:', error.message);
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
