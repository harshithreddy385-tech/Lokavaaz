import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './database.mjs';
import { cityService } from './cities.mjs';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { promisify } from 'node:util';
import { networkInterfaces } from 'node:os';
import { readFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const token = () => randomBytes(24).toString('hex');
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const googleNonce = seed => createHash('sha256').update(seed).digest('hex');
const googleCookie = '__Host-lokavaaz_google';
const nonceCookie = seed => googleCookie+'='+seed+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(seed?3600:0);
const deriveKey = promisify(scrypt);
// Preserve existing local hashes. The prefix identifies the settings for new accounts.
const passwordHash = (password,salt) => deriveKey(password,salt,64,
  salt.startsWith('v2:') ? {N:32768,r:8,p:3,maxmem:64*1024*1024} : {});
const code = () => randomBytes(6).toString('hex').toUpperCase();
const now = () => new Date().toISOString();
const departments = ['Water supply', 'Roads & transport', 'Electricity', 'Sanitation', 'Parks', 'General administration'];
const types = ['Proposal', 'Issue', 'Update', 'Event', 'Permission', 'Promise', 'Is it just me?'];
const topics = ['Infrastructure', 'Water', 'Safety', 'Community', 'Environment', 'Maintenance', 'Other'];
function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}
function field(value, name, max = 120, min = 1) {
  const s = typeof value === 'string' ? value.trim() : '';
  check(s.length >= min && s.length <= max, name + ' must have ' + min + '–' + max + ' characters.');
  return s;
}
function residentDetails(body) {
  const name = field(body.name,'Resident name',60,2);
  const house = field(body.house_no,'House or flat number',40);
  check(!/[\x00-\x1f\x7f]/.test(name + house),'Enter a single line for each resident detail.');
  return {name, house};
}
function deadline(value) {
  if (!value) return null;
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0,10) === value, 'Choose a valid date.');
  return value;
}
function amount(n) {
  if (n == null || n === '') return null;
  check(Number.isSafeInteger(+n) && +n >= 0 && +n <= 1e12, 'Enter a whole rupee amount.');
  return +n;
}

export function createApp(file = ':memory:', officerKey = '', google = {}, publicUrl = '', adminEmail=process.env.LOKAVAAZ_ADMIN_EMAIL) {
  const site = publicUrl ? new URL(publicUrl) : null;
  if(site && (site.protocol!=='https:' || site.username || site.password || site.pathname!=='/' || site.search || site.hash)){
    throw new Error('PUBLIC_URL must be the HTTPS origin of the web app.');
  }
  const secureCookie = site ? '; Secure' : '';
  const hostedHosts=new Set(site?[site.host]:[]);
  if(site && process.env.VERCEL==='1'){
    for(const name of [process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL]){
      if(name)hostedHosts.add(name.toLowerCase());
    }
  }
  const googleClientId = (google.clientId || '').trim();
  const googleClientSecret = (google.clientSecret || '').trim();
  const googleRedirectUri = site ? site.origin+'/auth/google/callback' : (google.redirectUri || '').trim();
  const googleWebClientId = site ? (google.webClientId || '').trim() : '';
  const googleRedirectEnabled = Boolean(googleClientId && googleClientSecret);
  const googleEnabled = Boolean(googleWebClientId || googleRedirectEnabled);
  let store;
  const one = (sql,...args) => store.one(sql,...args);
  const many = (sql,...args) => store.many(sql,...args);
  const run = (sql,...args) => store.run(sql,...args);
  const transact = fn => store.transact(fn);
  const directory=cityService({one,many,run,field,check,now,adminEmail});
  const ready = (async () => {
    store = await openDatabase(file);
    if (store.postgres) {
      await store.transact(async () => {
        await store.lockInit();
        await store.exec(readFileSync(new URL('./postgres.sql',import.meta.url),'utf8'));
      });
    } else {
    await store.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS societies(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, invite TEXT UNIQUE, demo INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, sid INTEGER REFERENCES societies, name TEXT, role TEXT, email TEXT UNIQUE, salt TEXT,
      hash BLOB, demo INTEGER DEFAULT 0, face INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS community_join_requests(
      id INTEGER PRIMARY KEY, uid INTEGER NOT NULL REFERENCES users(id), sid INTEGER NOT NULL REFERENCES societies(id),
      resident_name TEXT NOT NULL, house_no TEXT NOT NULL, requested_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined','cancelled')),
      reviewed_by INTEGER REFERENCES users(id), resolved_at TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS one_pending_join ON community_join_requests(uid) WHERE status='pending';
    CREATE INDEX IF NOT EXISTS colony_pending_joins ON community_join_requests(sid,id) WHERE status='pending';
    CREATE INDEX IF NOT EXISTS resident_join_history ON community_join_requests(uid,id);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER REFERENCES users, expires INTEGER);
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, sid INTEGER REFERENCES societies, mime TEXT, content BLOB);
    CREATE TABLE IF NOT EXISTS posts(
      id INTEGER PRIMARY KEY, sid INTEGER REFERENCES societies, author INTEGER REFERENCES users, kind TEXT, topic TEXT,
      title TEXT, body TEXT, status TEXT, created TEXT, due TEXT, budget INTEGER, progress INTEGER DEFAULT 0,
      image TEXT, urgent INTEGER DEFAULT 0, requested INTEGER DEFAULT 0, publicId INTEGER UNIQUE REFERENCES posts,
      demo INTEGER DEFAULT 0, location TEXT DEFAULT '', updated TEXT);
    CREATE TABLE IF NOT EXISTS votes(pid INTEGER REFERENCES posts, uid INTEGER REFERENCES users, value INTEGER, PRIMARY KEY(pid,uid));
    CREATE TABLE IF NOT EXISTS saved(pid INTEGER REFERENCES posts, uid INTEGER REFERENCES users, PRIMARY KEY(pid,uid));
    CREATE TABLE IF NOT EXISTS saved_watch(
      pid INTEGER, uid INTEGER, history_after INTEGER NOT NULL, comment_after INTEGER NOT NULL,
      PRIMARY KEY(pid,uid), FOREIGN KEY(pid,uid) REFERENCES saved(pid,uid) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS notification_reads(
      uid INTEGER REFERENCES users, event TEXT NOT NULL, PRIMARY KEY(uid,event));
    CREATE TABLE IF NOT EXISTS area_preferences(
      uid INTEGER PRIMARY KEY REFERENCES users, city TEXT NOT NULL, locality TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY, pid INTEGER REFERENCES posts, author INTEGER REFERENCES users, body TEXT, created TEXT);
    CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, pid INTEGER REFERENCES posts, actor TEXT, action TEXT, note TEXT, stamp TEXT, image TEXT);
    CREATE TABLE IF NOT EXISTS work_records(
      event INTEGER PRIMARY KEY REFERENCES history(id), pid INTEGER NOT NULL REFERENCES posts(id),
      title TEXT NOT NULL, budget INTEGER, cost INTEGER, due TEXT);
    CREATE TABLE IF NOT EXISTS fundraisers(
      id INTEGER PRIMARY KEY, sid INTEGER NOT NULL REFERENCES societies(id),
      created_by INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL,
      purpose TEXT NOT NULL, target INTEGER NOT NULL, created TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS fund_contributions(
      fund_id INTEGER NOT NULL REFERENCES fundraisers(id), uid INTEGER NOT NULL REFERENCES users(id),
      amount INTEGER NOT NULL, recorded TEXT NOT NULL, PRIMARY KEY(fund_id,uid));
    CREATE INDEX IF NOT EXISTS fundraisers_society ON fundraisers(sid);
    CREATE INDEX IF NOT EXISTS record_post ON work_records(pid);
    CREATE TRIGGER IF NOT EXISTS preserve_work BEFORE UPDATE ON work_records BEGIN SELECT RAISE(ABORT,'Work records are append only'); END;
    CREATE TRIGGER IF NOT EXISTS keep_work BEFORE DELETE ON work_records BEGIN SELECT RAISE(ABORT,'Work records are append only'); END;
    CREATE INDEX IF NOT EXISTS society_posts ON posts(sid);
    CREATE TABLE IF NOT EXISTS city_profiles (
      id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id),
      city TEXT NOT NULL, region TEXT NOT NULL, organization TEXT NOT NULL, description TEXT NOT NULL,
      search_text TEXT NOT NULL, created_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'listed' CHECK (status IN ('listed','verified','hidden'))
    );
    CREATE INDEX IF NOT EXISTS city_status ON city_profiles(status,id);
    CREATE INDEX IF NOT EXISTS city_creator ON city_profiles(owner_id);
    CREATE TABLE IF NOT EXISTS city_decisions (
      id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES city_profiles(id),
      actor_id INTEGER NOT NULL REFERENCES users(id), action TEXT NOT NULL, reason TEXT NOT NULL,
      before_status TEXT NOT NULL, after_status TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS city_history ON city_decisions(profile_id,id);
    CREATE TRIGGER IF NOT EXISTS protect_city_decisions BEFORE UPDATE ON city_decisions
      BEGIN SELECT RAISE(ABORT,'City decisions are append only'); END;
    CREATE TRIGGER IF NOT EXISTS keep_city_decisions BEFORE DELETE ON city_decisions
      BEGIN SELECT RAISE(ABORT,'City decisions are append only'); END;
    CREATE TABLE IF NOT EXISTS community_activity (
      id INTEGER PRIMARY KEY, sid INTEGER NOT NULL REFERENCES societies(id),
      actor_id INTEGER NOT NULL REFERENCES users(id), action TEXT NOT NULL, stamp TEXT NOT NULL,
      target_id INTEGER, details TEXT, member_name TEXT, member_role TEXT, house_no TEXT);
    CREATE INDEX IF NOT EXISTS activity_by_community ON community_activity(sid,id);
    CREATE TRIGGER IF NOT EXISTS preserve_community_activity BEFORE UPDATE ON community_activity
      BEGIN SELECT RAISE(ABORT,'Community activity is append only'); END;
    CREATE TRIGGER IF NOT EXISTS keep_community_activity BEFORE DELETE ON community_activity
      BEGIN SELECT RAISE(ABORT,'Community activity is append only'); END;
    CREATE INDEX IF NOT EXISTS activity ON history(pid);
    CREATE INDEX IF NOT EXISTS discussion ON comments(pid);
    CREATE TRIGGER IF NOT EXISTS watch_saved AFTER INSERT ON saved BEGIN
      INSERT INTO saved_watch VALUES(NEW.pid,NEW.uid,
        (SELECT coalesce(max(id),0) FROM history),(SELECT coalesce(max(id),0) FROM comments));
    END;
    CREATE TRIGGER IF NOT EXISTS preserve_log BEFORE UPDATE ON history BEGIN SELECT RAISE(ABORT,'History is append only'); END;
    CREATE TRIGGER IF NOT EXISTS keep_log BEFORE DELETE ON history BEGIN SELECT RAISE(ABORT,'History is append only'); END;
  `);
      if (!(await many('PRAGMA table_info(posts)')).some(c=>c.name==='public_city')) {
        await store.exec("ALTER TABLE posts ADD COLUMN public_city TEXT NOT NULL DEFAULT ''");
      }
      const societyColumns = new Set((await many('PRAGMA table_info(societies)')).map(c=>c.name));
      if (!societyColumns.has('address')) await store.exec('ALTER TABLE societies ADD COLUMN address TEXT');
      if (!societyColumns.has('postal_code')) await store.exec('ALTER TABLE societies ADD COLUMN postal_code TEXT');
      if (!societyColumns.has('disbanded_at')) await store.exec('ALTER TABLE societies ADD COLUMN disbanded_at TEXT');
      if (!societyColumns.has('disbanded_by')) await store.exec('ALTER TABLE societies ADD COLUMN disbanded_by INTEGER REFERENCES users(id)');
      const userColumns = new Set((await many('PRAGMA table_info(users)')).map(c=>c.name));
      if (!userColumns.has('google_sub')) {
        await store.exec('ALTER TABLE users ADD COLUMN google_sub TEXT');
        await store.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL');
      }
      if (!userColumns.has('resident_name')) await store.exec('ALTER TABLE users ADD COLUMN resident_name TEXT');
      if (!userColumns.has('house_no')) await store.exec('ALTER TABLE users ADD COLUMN house_no TEXT');
    }
    await run(`UPDATE posts SET public_city=trim(substr(location,1,instr(location,' · ')-1))
      WHERE sid IS NULL AND public_city='' AND instr(location,' · ')>0`);
    await run(`INSERT OR IGNORE INTO saved_watch
      SELECT pid,uid,(SELECT coalesce(max(id),0) FROM history),(SELECT coalesce(max(id),0) FROM comments) FROM saved WHERE 1=1`);
    await run(`INSERT OR IGNORE INTO work_records(event,pid,title,budget,due)
      SELECT h.id,p.id,p.title,p.budget,p.due FROM history h JOIN posts p ON p.id=h.pid
      WHERE h.action='Completion submitted'`);
  })().catch(async error => {
    await store?.close();
    throw error;
  });
  ready.catch(()=>{});
  const member = async (id) => (await one('SELECT id,sid,name,role,face,demo,resident_name,house_no FROM users WHERE id=?', id));
  async function record(pid, actor, action, note='', image=null) {
    const stamp = now();
    const entry=(await run('INSERT INTO history(pid,actor,action,note,stamp,image) VALUES(?,?,?,?,?,?)',pid,actor,action,note,stamp,image));
    (await run('UPDATE posts SET updated=? WHERE id=?',stamp,pid));
    return entry.lastInsertRowid;
  }

  // Public records are separate rows. Never join private titles, authors, attachments or votes into a public row.
  async function state(u) {
    const sid = u?.sid ?? -1;
    const uid = u?.id ?? -1;
    const society = (await one('SELECT id,name,city,address,postal_code,demo,(SELECT count(*) FROM users WHERE sid=s.id) AS members FROM societies s WHERE id=?',sid));
    if (society && u.role === 'President' && !u.demo) society.invite = (await one('SELECT invite FROM societies WHERE id=?',sid)).invite;
    const posts = (await many(`SELECT p.*, a.name,a.face,a.role,
        (SELECT count(*) FROM votes WHERE pid=p.id AND value=1) AS up,
        (SELECT count(*) FROM votes WHERE pid=p.id AND value=-1) AS down,
        (SELECT value FROM votes WHERE pid=p.id AND uid=?) AS vote,
        EXISTS(SELECT 1 FROM saved WHERE pid=p.id AND uid=?) AS saved
        FROM posts p LEFT JOIN users a ON a.id=p.author
        WHERE p.sid=? OR p.sid IS NULL ORDER BY p.created DESC,p.id DESC`,uid,uid,sid));
    for (const p of posts) {
      p.history = (await many('SELECT * FROM history WHERE pid=? ORDER BY id DESC',p.id));
      // Records inherit the parent post's read permissions. For referrals, only
      // the public post owns the completion. The private view can link to it.
      p.records = (await many('SELECT * FROM work_records WHERE pid=? ORDER BY event DESC',p.id));
      let before=Infinity;
      for (const snapshot of p.records) {
        const period=p.history.filter(h=>h.id>=snapshot.event && h.id<before);
        snapshot.completion=period.at(-1);
        snapshot.verification=period.find(h=>h.action==='Verified by resident');
        snapshot.reopened=period.find(h=>h.action==='Reopened by resident');
        snapshot.status=snapshot.reopened?'Reopened':snapshot.verification?'Verified':'Awaiting verification';
        before=snapshot.event;
      }
      p.comments = p.sid ? (await many('SELECT c.*,u.name,u.face,u.role FROM comments c JOIN users u ON c.author=u.id WHERE pid=? ORDER BY c.id',p.id)) : [];
    }
    const notifications = u ? (await savedUpdates(u,posts)) : [];
    const area = u ? (await one('SELECT city,locality FROM area_preferences WHERE uid=?',u.id)) ?? null : null;
    const fundraisers = society ? await many(`SELECT f.*,u.name AS creator FROM fundraisers f
      JOIN users u ON u.id=f.created_by WHERE f.sid=? ORDER BY f.created DESC,f.id DESC`,sid) : [];
    for (const fund of fundraisers) {
      fund.contributions = await many(`SELECT c.uid,c.amount,c.recorded,u.name FROM fund_contributions c
        JOIN users u ON u.id=c.uid WHERE c.fund_id=? ORDER BY u.name`,fund.id);
    }
    const fundMembers = society && u.role==='President' ?
      await many('SELECT id,name FROM users WHERE sid=? ORDER BY name',sid) : [];
    const joinRequest = u && !society && !u.demo && u.role==='Resident' ?
      await one(`SELECT r.id,r.status,r.requested_at,r.resident_name,r.house_no,s.name,s.city,s.address,s.postal_code
        FROM community_join_requests r JOIN societies s ON s.id=r.sid
        WHERE r.uid=? ORDER BY r.id DESC LIMIT 1`,uid) : null;
    const joinRequests = society && !u.demo && u.role==='President' ?
      await many(`SELECT id,resident_name,house_no,requested_at FROM community_join_requests
        WHERE sid=? AND status='pending' ORDER BY id`,sid) : [];
    return { user:u ?? null, society:society ?? null, posts, notifications, area, fundraisers, fundMembers,
      joinRequest:joinRequest?.status==='approved' ? null : joinRequest ?? null, joinRequests,
      departments, types, topics, officerEnabled:!!officerKey, googleEnabled, googleWebClientId,
      isAdmin:await directory.isAdmin(u) };
  }

  async function savedUpdates(u,posts) {
    const visible = new Map(posts.map(p=>[p.id,p]));
    const reads = new Set((await many('SELECT event FROM notification_reads WHERE uid=?',u.id)).map(r=>r.event));
    const updates = new Map();
    for (const watch of (await many('SELECT * FROM saved_watch WHERE uid=?',u.id))) {
      const saved = visible.get(watch.pid);
      if (!saved) continue;
      // A private referral also tracks its separately published public case.
      for (const p of [saved,visible.get(saved.publicId)].filter(Boolean)) {
        for (const h of p.history) {
          if (h.id <= watch.history_after) continue;
          const key = 'h:'+h.id;
          updates.set(key,{key,pid:p.id,title:p.title,action:h.action,stamp:h.stamp,read:reads.has(key)});
        }
        for (const c of p.comments) {
          if (c.id <= watch.comment_after || c.author === u.id) continue;
          const key = 'c:'+c.id;
          updates.set(key,{key,pid:p.id,title:p.title,action:'New comment',stamp:c.created,read:reads.has(key)});
        }
      }
    }
    return [...updates.values()].sort((a,b)=>b.stamp.localeCompare(a.stamp)||b.key.localeCompare(a.key)).slice(0,100);
  }

  async function attach(data, sid) {
    if (!data) return null;
    check(typeof data === 'string','Invalid picture.');
    const match = /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(data);
    check(match, 'Use a PNG, JPEG or WebP image.');
    const content = Buffer.from(match[2],'base64');
    const hex = content.subarray(0,12).toString('hex');
    check(content.length <= 2*1024*1024 && ({jpeg:hex.startsWith('ffd8ff'),png:hex.startsWith('89504e470d0a1a0a'),webp:hex.startsWith('52494646') && hex.endsWith('57454250')})[match[1]],'Invalid picture or larger than 2 MB.');
    const id = token();
    (await run('INSERT INTO files VALUES(?,?,?,?)',id,sid,'image/'+match[1],content));
    return id;
  }
  // Membership changes run in one transaction. SQLite already holds a write lock.
  // Audit only community actions. Never copy raw requests, passwords or invitation codes.
  const audit = (sid,actor,action,target=null,details=null,stamp=now()) =>
    run('INSERT INTO community_activity(sid,actor_id,action,stamp,target_id,details) VALUES(?,?,?,?,?,?)',
      sid,actor,action,stamp,target,details===null?null:JSON.stringify(details));
  const membershipAccount = id => one(`SELECT id,sid,role,demo FROM users WHERE id=?${store.postgres?' FOR UPDATE':''}`,id);
  const pendingMembership = uid => one("SELECT id FROM community_join_requests WHERE uid=? AND status='pending'",uid);
  async function requestMembership(uid, body) {
    const applicant = await membershipAccount(uid);
    check(applicant && !applicant.demo && applicant.role==='Resident','Sign in with your own resident account to join a community.',403);
    check(applicant.sid == null,'You already belong to a community.',409);
    // Check before locking the president, who may be reviewing this request concurrently.
    const duplicate='You already have a pending request. Check the Colony tab.';
    check(!await pendingMembership(uid),duplicate,409);
    const resident = residentDetails(body);
    const invite = field(body.invite,'Invitation code').toUpperCase();
    const target = await one(`SELECT s.id FROM societies s JOIN users owner ON owner.sid=s.id
      WHERE s.invite=? AND s.demo=0 AND s.disbanded_at IS NULL AND owner.role='President' AND owner.demo=0${store.postgres?' FOR UPDATE OF owner':''}`,invite);
    check(target,'Check the invitation code with your community president.');
    const result = await run(`INSERT INTO community_join_requests(uid,sid,resident_name,house_no,requested_at)
      VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING`,uid,target.id,resident.name,resident.house,now());
    check(result.changes===1,duplicate,409);
    await audit(target.id,uid,'joinCommunity',target.id);
    return {status:'pending'};
  }
  async function reviewMembership(uid, body) {
    const owner = await membershipAccount(uid);
    check(owner?.sid && !owner.demo && owner.role==='President','Only the community president can review join requests.',403);
    check(Number.isSafeInteger(body.id) && ['approve','decline'].includes(body.decision),'Choose a request and a decision.');
    const status = body.decision==='approve' ? 'approved' : 'declined';
    const result = await run(`UPDATE community_join_requests SET status=?,reviewed_by=?,resolved_at=?
      WHERE id=? AND sid=? AND status='pending'`,status,uid,now(),body.id,owner.sid);
    check(result.changes===1,'This request is no longer pending.',409);
    if (status==='approved') {
      const request = await one('SELECT uid,resident_name,house_no FROM community_join_requests WHERE id=?',body.id);
      const linked = await run(`UPDATE users SET sid=?,resident_name=?,house_no=?
        WHERE id=? AND sid IS NULL AND role='Resident' AND demo=0`,owner.sid,request.resident_name,request.house_no,request.uid);
      check(linked.changes===1,'This resident can no longer join the community.',409);
    }
    return {status};
  }
  async function createSociety(b) {
    const name = field(b.society,'Community name',80,2);
    const address = field(b.address,'Colony address',200,3);
    const city = field(b.city,'City',60,2);
    const postalCode = typeof b.postal_code === 'string' ? b.postal_code.trim() : '';
    check(/^[1-9][0-9]{5}$/.test(postalCode),'Enter a six-digit Indian PIN code.');
    const result = await run('INSERT INTO societies(name,address,city,postal_code,invite) VALUES(?,?,?,?,?)',
      name,address,city,postalCode,code());
    return result.lastInsertRowid;
  }
  async function account(action, b, u = null) {
    if (action === 'demo') {
      check(!site,'Demo accounts are disabled.',404);
      const id = {resident:1,president:2,official:3,neighbor:4}[b.as];
      check(Number.isInteger(id), 'Unknown demo.');
      const demoUser = await member(id);
      check(demoUser?.demo,'Demo account unavailable.',404);
      return demoUser;
    }
    if (action === 'logout') return null;
    if (action === 'createCommunity' || (action === 'register' && b.mode === 'create' && (b.email == null || String(b.email).trim() === ''))) {
      check(u, 'Your session has expired. Sign in again to add a community.', 401);
      check(!u.demo, 'Sign in with your own account to add a community.', 403);
      const current = await membershipAccount(u.id);
      check(current && current.sid===u.sid,'Your community changed. Refresh and try again.',409);
      check(!await pendingMembership(u.id),
        'Cancel your pending request in Colony before adding a community.',409);
      check(current.sid==null,'Leave or disband your current community before creating another.',409);
      const sid = await createSociety(b);
      await audit(sid,u.id,'createCommunity');
      await run('UPDATE users SET sid=?, role=?, resident_name=NULL, house_no=NULL WHERE id=?', sid, 'President', u.id);
      return (await member(u.id));
    }
    const email = field(b.email,'Email',180).toLowerCase();
    check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email.');
    const password = field(b.password,'Password',128,8);
    if (action === 'login') {
      const row = (await one('SELECT * FROM users WHERE email=?',email));
      const hash = await passwordHash(password,row?.salt || 'v2:unused');
      check(row && row.hash && timingSafeEqual(hash,row.hash),'Incorrect email or password.',401);
      return (await member(row.id));
    }
    const name = field(b.name,'Name',60,2);
    check(!(await one('SELECT id FROM users WHERE email=?',email)),'This email is registered. Sign in instead.');
    let sid = null, role;
    if (b.mode === 'create') {
      sid = await createSociety(b);
      role = 'President';
    } else if (b.mode === 'join' || b.mode === 'resident') {
      role = 'Resident';
    } else {
      check(b.mode === 'official' && officerKey && b.invite === officerKey, 'Officer registration requires a valid server key.',403);
      role = 'Official';
    }
    const salt = 'v2:'+token();
    const inserted = await run('INSERT INTO users(sid,name,role,email,salt,hash) VALUES (?,?,?,?,?,?)',
      sid,name,role,email,salt,await passwordHash(password,salt));
    if (b.mode==='join') await requestMembership(inserted.lastInsertRowid,b);
    if (sid) await audit(sid,inserted.lastInsertRowid,'createCommunity');
    return await member(inserted.lastInsertRowid);
  }

  async function endMembership(action, b, u) {
    const disband = action==='disbandCommunity';
    check(!u.demo && u.sid && u.role===(disband?'President':'Resident'),
      disband?'Only the community president can disband it.':'Only a resident can leave a community.',403);
    check(b.sid===u.sid,'Your community changed. Refresh and try again.',409);
    check(b.confirm===true,'Confirm your choice before continuing.');
    if(disband)check(b.confirmation==='DISBAND','Type DISBAND to confirm.');
    const stamp=now();
    if(disband && store.postgres) await many('SELECT id FROM users WHERE sid=? ORDER BY id FOR UPDATE',u.sid);
    // Capture roles and addresses before removing access. The original files, posts,
    // conversations, votes, funds and work records stay linked to the archived society.
    const snapshot=await run(`INSERT INTO community_activity
      (sid,actor_id,action,stamp,target_id,member_name,member_role,house_no)
      SELECT sid,?,?,?,id,coalesce(resident_name,name),role,house_no FROM users
      WHERE sid=?${disband?'':' AND id=?'}`,u.id,disband?'memberAtClosure':'leaveCommunity',stamp,
      u.sid,...(disband?[]:[u.id]));
    if (disband) {
      const closed=await run(`UPDATE societies SET disbanded_at=?,disbanded_by=?,invite=NULL
        WHERE id=? AND demo=0 AND disbanded_at IS NULL`,stamp,u.id,u.sid);
      check(closed.changes===1,'This community has already closed.',409);
      const cancelled=await run(`UPDATE community_join_requests SET status='cancelled',resolved_at=?,reviewed_by=?
        WHERE sid=? AND status='pending'`,stamp,u.id,u.sid);
      await audit(u.sid,u.id,'disbandCommunity',u.sid,{members:snapshot.changes,cancelledRequests:cancelled.changes},stamp);
      await run("UPDATE users SET sid=NULL,role='Resident',resident_name=NULL,house_no=NULL WHERE sid=?",u.sid);
      return {status:'disbanded'};
    }
    // Keep decisions that have already closed, but only current members vote on open items.
    await run(`INSERT INTO community_activity(sid,actor_id,action,stamp,target_id,details)
      SELECT p.sid,v.uid,'voteWithdrawnOnExit',?,p.id,CAST(v.value AS TEXT) FROM votes v
      JOIN posts p ON p.id=v.pid WHERE v.uid=? AND p.sid=? AND p.status='Open'`,stamp,u.id,u.sid);
    await run("DELETE FROM votes WHERE uid=? AND pid IN (SELECT id FROM posts WHERE sid=? AND status='Open')",u.id,u.sid);
    await run('UPDATE users SET sid=NULL,resident_name=NULL,house_no=NULL WHERE id=? AND sid=?',u.id,u.sid);
    return {status:'left'};
  }
  async function change(action, b, u) {
    check(u,'Sign in to continue.',401);
    // Recheck inside the write transaction, even if the request began before a departure.
    const current=await membershipAccount(u.id);
    check(current && current.sid===u.sid && current.role===u.role,'Your membership changed. Refresh and try again.',409);
    if (action==='leaveCommunity'||action==='disbandCommunity') return endMembership(action,b,current);
    if (action === 'joinCommunity') return requestMembership(u.id,b);
    if (action === 'reviewJoinRequest') return reviewMembership(u.id,b);
    if (action === 'cancelJoinRequest') {
      check(Number.isSafeInteger(b.id),'Choose a request.');
      const cancelled = await run(`UPDATE community_join_requests SET status='cancelled',resolved_at=?
        WHERE id=? AND uid=? AND status='pending'`,now(),b.id,u.id);
      check(cancelled.changes===1,'This request is no longer pending.',409);
      const request=await one('SELECT sid FROM community_join_requests WHERE id=?',b.id);
      await audit(request.sid,u.id,action,b.id);
      return {status:'cancelled'};
    }
    if (action === 'fundCreate') {
      check(u.sid,'Join a community to request a fund.',403);
      const title = field(b.title,'Fund name',120,4);
      const purpose = field(b.purpose,'Purpose',1500,4);
      const target = amount(b.target);
      check(target > 0,'Enter a target greater than zero.');
      const fund=await run('INSERT INTO fundraisers(sid,created_by,title,purpose,target,created) VALUES(?,?,?,?,?,?)',
        u.sid,u.id,title,purpose,target,now());
      if(!u.demo)await audit(u.sid,u.id,action,fund.lastInsertRowid);
      return {};
    }
    if (action === 'fundContribute') {
      check(u.sid && u.role==='President','Only the community president can record payments.',403);
      check(Number.isSafeInteger(b.id) && Number.isSafeInteger(b.uid),'Choose a fund and member.');
      const fund = await one('SELECT id FROM fundraisers WHERE id=? AND sid=?',b.id,u.sid);
      const payer = await one('SELECT id FROM users WHERE id=? AND sid=?',b.uid,u.sid);
      check(fund && payer,'Fund or community member not found.',404);
      const paid = amount(b.amount);
      check(paid > 0,'Enter a payment greater than zero.');
      await run(`INSERT INTO fund_contributions(fund_id,uid,amount,recorded) VALUES(?,?,?,?)
        ON CONFLICT(fund_id,uid) DO UPDATE SET amount=excluded.amount,recorded=excluded.recorded`,
        b.id,b.uid,paid,now());
      return {};
    }
    if (action === 'area') {
      const city = field(b.city,'City',60,2);
      const locality = typeof b.locality === 'string' ? b.locality.trim() : '';
      check(locality.length <= 100,'Locality must have at most 100 characters.');
      (await run(`INSERT INTO area_preferences VALUES(?,?,?) ON CONFLICT(uid)
        DO UPDATE SET city=excluded.city,locality=excluded.locality`,u.id,city,locality));
      return {};
    }
    if (action === 'readNotifications') {
      const available = (await savedUpdates(u,(await state(u)).posts));
      check(b.all === true || (typeof b.key === 'string' && available.some(n=>n.key===b.key)),
        'Notification not found.',404);
      for (const n of available) if (b.all === true || n.key === b.key)
        (await run('INSERT OR IGNORE INTO notification_reads VALUES(?,?)',u.id,n.key));
      return {};
    }
    const pres = u.role === 'President';
    const resident = u.role === 'Resident';
    if (action === 'rotate') {
      check(pres && !u.demo, 'Only the society president can reset the code.',403);
      (await run('UPDATE societies SET invite=? WHERE id=?',code(),u.sid));
      return {};
    }
    if (action === 'post') {
      check(u.sid, 'Only members can post.',403);
      check(types.includes(b.kind) && topics.includes(b.topic),'Choose a valid type and topic.');
      const status = ['Update','Event'].includes(b.kind) ? 'Published' : 'Open';
      const title = field(b.title,'Title',120,4);
      const body = field(b.body,'Description',3000,4);
      const image = (await attach(b.image,u.sid));
      const urgent = +(b.kind === 'Issue' && !!b.urgent);
      const pid = (await run(`INSERT INTO posts(sid,author,kind,topic,title,body,status,created,urgent,image,due,budget,demo)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,u.sid,u.id,b.kind,b.topic,title,body,status,now(),urgent,image,deadline(b.due),amount(b.budget),u.demo)).lastInsertRowid;
      const initial = [body, b.budget != null && b.budget !== '' ? 'Original estimate ₹'+amount(b.budget).toLocaleString('en-IN') : '', b.due ? 'Original date '+b.due : ''].filter(Boolean);
      (await record(pid,u.name,urgent ? 'Urgent issue reported' : b.kind+' posted',initial.join('\n'),image));
      return {pid};
    }

    check(Number.isInteger(b.id),'Choose a post.');
    const p = (await one('SELECT * FROM posts WHERE id=?',b.id));
    check(p && (p.sid == null || p.sid === u.sid),'Record not found.',404);
    const id = p.id;
    const source = p.sid ? null : (await one('SELECT * FROM posts WHERE publicId=?',id));
    const official = u.role === 'Official' && !p.sid && u.demo === p.demo;
    const privateOnly = () => check(p.sid && p.sid === u.sid,'Members only.',403);
    const decision = () => check(pres && p.sid === u.sid && p.status === 'Open','Requires a pending post and president approval.',403);
    const note = () => field(b.note,'Explanation',1500,3);
    const modify = async (status,progress=p.progress) => (await run('UPDATE posts SET status=?,progress=? WHERE id=?',status,progress,id));
    if (action === 'save') {
      if (b.save) (await run('INSERT OR IGNORE INTO saved VALUES(?,?)',id,u.id));
      else (await run('DELETE FROM saved WHERE pid=? AND uid=?',id,u.id));
    } else if (action === 'comment') {
      privateOnly();
      (await run('INSERT INTO comments(pid,author,body,created) VALUES(?,?,?,?)',id,u.id,field(b.body,'Comment',1200),now()));
    } else if (action === 'vote') {
      privateOnly();
      check(p.status === 'Open' && [-1,0,1].includes(b.value),'Voting is closed or the vote is invalid.');
      if (!b.value) (await run('DELETE FROM votes WHERE pid=? AND uid=?',id,u.id));
      else (await run('INSERT INTO votes VALUES(?,?,?) ON CONFLICT(pid,uid) DO UPDATE SET value=excluded.value',id,u.id,b.value));
    } else if (action === 'request') {
      privateOnly();
      check(!p.requested && p.status === 'Open','Already requested or reviewed.');
      (await run('UPDATE posts SET requested=1 WHERE id=?',id));
      (await record(id,u.name,'Escalation requested',note()));
    } else if (action === 'reject') {
      decision();
      (await modify('Declined'));
      (await record(id,u.name,'Declined by president',note()));
    } else if (action === 'reopen') {
      privateOnly();
      check(p.status === 'Declined','Only declined requests may return to review.');
      (await modify('Open'));
      (await record(id,u.name,'Reconsideration requested',note()));
    } else if (action === 'approve') {
      decision();
      const tally = (await one(`SELECT count(*) FILTER(WHERE value=1) AS up, count(*) FILTER(WHERE value=-1) AS down,
        count(*) FILTER(WHERE value=1 AND users.role='Resident') AS residents
        FROM votes JOIN users ON votes.uid=users.id WHERE pid=?`,id));
      check(p.urgent || (tally.residents && tally.up>tally.down), 'At least one resident must support the proposal and support must exceed opposition. Urgent issues can proceed immediately.');
      const budget = amount(b.budget), due = deadline(b.due);
      const state = p.kind === 'Permission' ? 'Granted' : 'Approved';
      (await run('UPDATE posts SET status=?,budget=?,due=? WHERE id=?',state,budget,due,id));
      (await record(id,u.name,state+' by president',note()+(budget == null ? '' : ' · ₹'+budget.toLocaleString('en-IN'))+(due ? ' · '+due : '')+' · '+tally.up+' support, '+tally.down+' oppose'));
    } else if (action === 'escalate') {
      privateOnly();
      check(pres && ['Open','Approved','In progress'].includes(p.status) && !p.publicId,'Only the president can refer an active request.',403);
      check(departments.includes(b.department) && b.confirm === true,'Confirm the public details and department.');
      const title = field(b.title,'Public title',120,4);
      const body = field(b.body,'Public summary',2000,4);
      const area = field(b.location,'Public area',100,2);
      const city = b.city ? field(b.city,'Public city',60,2) : '';
      const pid = (await run(`INSERT INTO posts(kind,topic,title,body,location,public_city,status,created,demo) VALUES('Complaint',?,?,?, ?,?,'Submitted',?,?)`,
        b.department,title,body,city?city+' · '+area:area,city,now(),u.demo)).lastInsertRowid;
      (await run("UPDATE posts SET status='Escalated',publicId=? WHERE id=?",pid,id));
      (await record(pid,'Society representative','Submitted to '+b.department,body));
      (await record(id,u.name,'Escalated to '+b.department,'Public reference GOV-'+String(pid).padStart(4,'0')));
      return {pid};
    } else if (action === 'progress') {
      check((pres && p.sid && ['Approved','In progress'].includes(p.status)) ||
        (official && ['Submitted','In progress'].includes(p.status)), 'You cannot update this project.',403);
      const pct = b.progress;
      check(Number.isInteger(pct) && pct>=p.progress && pct<=100, 'Choose progress between '+p.progress+' and 100.');
      const image = (await attach(b.image,p.sid));
      const text = note();
      if (pct === 100) check(image || text.length >= 20, 'Add a photo or at least 20 characters describing the completion evidence.');
      (await modify(pct === 100 ? 'Awaiting verification' : 'In progress',pct));
      const event=(await record(id,u.name,pct === 100 ? 'Completion submitted' : 'Progress updated to '+pct+'%',text,image));
      if (pct===100) {
        (await run('INSERT INTO work_records(event,pid,title,budget,cost,due) VALUES(?,?,?,?,?,?)',
          event,id,p.title,p.budget,amount(b.cost),p.due));
      }
      if (source) (await record(source.id,'Government desk','Public update · '+pct+'%',text));
    } else if (action === 'verify' || action === 'dispute') {
      check(resident && (p.sid || source?.sid === u.sid),'Only a resident of the reporting society may review this work.',403);
      check(p.status === 'Awaiting verification' || (p.status === 'Verified' && action === 'dispute'),'No completion to review.');
      const ok = action === 'verify';
      const text = note();
      const label = ok ? 'Verified by resident' : 'Reopened by resident';
      // Reopened work needs a fresh progress report. Do not invent a completion estimate.
      (await modify(ok ? 'Verified' : 'In progress',ok ? 100 : null));
      (await record(id,p.sid ? u.name : 'Reporting society resident',label,text));
      if (source) (await record(source.id,u.name,label,text));
    } else if (action === 'note') {
      check((p.sid && pres) || official,'Only the responsible office can add a correction.',403);
      (await record(id,u.name,'Record note added',note()));
    } else check(false,'Unknown action.',404);
    return {pid:id};
  }
  async function googleUser(profile) {
    const email = field(profile.email, 'Email', 180).toLowerCase();
    const sub = field(profile.sub, 'Google account ID', 255);
    const name = field((profile.name || email.split('@')[0]).slice(0, 60), 'Name', 60, 2);
    const existing = await one('SELECT * FROM users WHERE google_sub=?', sub);
    if (existing) return await member(existing.id);
    // A matching email entered at password signup does not prove account ownership.
    if(await one('SELECT id FROM users WHERE email=?',email))return null;
    const inserted = await run('INSERT INTO users(name,role,email,google_sub) VALUES (?,?,?,?)', name, 'Resident', email, sub);
    return await member(inserted.lastInsertRowid);
  }
  const redirect = (res, location, cookies) => {
    const headers = { Location: location, 'Cache-Control': 'no-store' };
    if (cookies) headers['Set-Cookie'] = cookies;
    res.writeHead(302, headers);
    res.end();
  };
  const assets = {'/':'index.html','/index.html':'index.html','/app.js':'app.js','/style.css':'style.css','/park.svg':'park.svg','/mark.svg':'mark.svg',
    '/ui.mjs':'ui.mjs','/feed.mjs':'feed.mjs','/area.mjs':'area.mjs','/feed.css':'feed.css'};
  for(const name of ['park','road','water','faces']) assets['/photos/'+name+'.jpg']='photos/'+name+'.jpg';
  for(const path of ['cities.html','cities.css','cities.mjs'])assets['/'+path]=path;
  const allowedHosts = new Set(['localhost','127.0.0.1']);
  if (process.env.LOKAVAAZ_LAN === '1') {
    for (const addresses of Object.values(networkInterfaces())) {
      for (const address of addresses || []) {
        if (address.family === 'IPv4' && !address.internal) allowedHosts.add(address.address.toLowerCase());
      }
    }
  }
  for (const host of (process.env.LOKAVAAZ_ALLOWED_HOSTS || '').split(',')) {
    const normalized = host.trim().toLowerCase();
    if (/^[a-z0-9.-]+$/.test(normalized)) allowedHosts.add(normalized);
  }
  const limits=new Map();
  function throttle(key,max,windowMs){
    const time=Date.now();
    let bucket=limits.get(key);
    if(!bucket || time>=bucket.until){
      if(limits.size>=10000){
        for(const [k,v] of limits)if(v.until<=time)limits.delete(k);
        check(limits.size<10000,'Too many requests. Try again later.',429);
      }
      bucket={count:0,until:time+windowMs};
      limits.set(key,bucket);
    }
    check(++bucket.count<=max,'Too many requests. Try again later.',429);
  }
  const server = createServer(async (req,res) => {
    if(site)res.setHeader('Strict-Transport-Security','max-age=31536000');
    const send = (status,body,mime='application/json') => {
      res.writeHead(status,{'Content-Type':mime,'Cache-Control':mime==='image/jpeg' && req.url.startsWith('/photos/')?'public, max-age=3600':'no-store','X-Content-Type-Options':'nosniff',
        'Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
        'Referrer-Policy':'no-referrer'});
      res.end(mime === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      await ready;
      const hostHeader = (req.headers.host || '').toLowerCase();
      const hostMatch = /^([a-z0-9.-]+)(?::\d{1,5})?$/.exec(hostHeader);
      const parsedUrl = new URL(req.url,'http://localhost');
      const url = parsedUrl.pathname;
      if(url==='/healthz' && ['GET','HEAD'].includes(req.method)){
        await one('SELECT 1 AS ok');
        return send(200,{ok:true});
      }
      check(site ? hostedHosts.has(hostHeader) : hostMatch && allowedHosts.has(hostMatch[1]),'Use the configured website address.',403);
      const client=site && process.env.VERCEL==='1'
        ? req.headers['x-vercel-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress
        : req.socket.remoteAddress;
      const splashFiles = {
        '/lokavaaz-splash.mp4':'lokavaaz-splash.mp4',
        '/lokavaaz-splash-wide.mp4':'lokavaaz-splash-wide.mp4',
        '/lokavaaz-splash-mobile.mp4':'lokavaaz-splash-mobile.mp4'
      };
      if ((req.method === 'GET' || req.method === 'HEAD') && Object.hasOwn(splashFiles,url)) {
        const video = readFileSync(new URL('public/'+splashFiles[url],import.meta.url));
        const headers = {'Content-Type':'video/mp4','Accept-Ranges':'bytes','Cache-Control':'no-cache'};
        const range = req.headers.range;
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          let start, end;
          if (match && (match[1] || match[2])) {
            start = match[1] ? Number(match[1]) : Math.max(0,video.length-Number(match[2]));
            end = match[1] && match[2] ? Math.min(Number(match[2]),video.length-1) : video.length-1;
          }
          if (start == null || start > end || start >= video.length) {
            res.writeHead(416,{'Content-Range':`bytes */${video.length}`});
            return res.end();
          }
          res.writeHead(206,{...headers,'Content-Range':`bytes ${start}-${end}/${video.length}`,'Content-Length':end-start+1});
          return res.end(req.method === 'HEAD' ? undefined : video.subarray(start,end+1));
        }
        res.writeHead(200,{...headers,'Content-Length':video.length});
        return res.end(req.method === 'HEAD' ? undefined : video);
      }
      if (req.method === 'GET' && url === '/auth/google') {
        if (!googleRedirectEnabled) return redirect(res, googleWebClientId ? '/' : '/?authError=google_not_configured');
        const oauthState = token();
        const redirectUri = googleRedirectUri || `http://${req.headers.host}/auth/google/callback`;
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.searchParams.set('client_id', googleClientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', 'openid email profile');
        authUrl.searchParams.set('state', oauthState);
        authUrl.searchParams.set('prompt', 'select_account');
        return redirect(res, authUrl.toString(),
          `lokavaaz_oauth_state=${oauthState}; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=600${secureCookie}`);
      }
      if (req.method === 'GET' && url === '/auth/google/callback') {
        const clearState = 'lokavaaz_oauth_state=; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=0'+secureCookie;
        if (!googleRedirectEnabled) return redirect(res, '/?authError=google_not_configured', clearState);
        if (parsedUrl.searchParams.get('error')) return redirect(res, '/?authError=cancelled', clearState);
        const oauthCode = parsedUrl.searchParams.get('code') || '';
        const returnedState = parsedUrl.searchParams.get('state') || '';
        const cookieState = (req.headers.cookie || '').match(/(?:^|; *)lokavaaz_oauth_state=([a-f0-9]+)/)?.[1] || '';
        const validState = /^[a-f0-9]{48}$/.test(returnedState) && returnedState.length === cookieState.length &&
          timingSafeEqual(Buffer.from(returnedState), Buffer.from(cookieState));
        if (!oauthCode || !validState) return redirect(res, '/?authError=invalid_state', clearState);
        const redirectUri = googleRedirectUri || `http://${req.headers.host}/auth/google/callback`;
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code: oauthCode,
            client_id: googleClientId,
            client_secret: googleClientSecret,
            redirect_uri: redirectUri,
            grant_type: 'authorization_code'
          })
        });
        if (!tokenRes.ok) return redirect(res, '/?authError=token_failed', clearState);
        const tokenData = await tokenRes.json();
        const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });
        if (!profileRes.ok) return redirect(res, '/?authError=profile_failed', clearState);
        const profile = await profileRes.json();
        if (!profile.email_verified || !profile.email || !profile.sub) {
          return redirect(res, '/?authError=unverified_email', clearState);
        }
        const user = await transact(async () => await googleUser(profile));
        if(!user)return redirect(res,'/?authError=existing_email',clearState);
        const sid = token(), ttl = 60*60*24*7;
        const oldKey = (req.headers.cookie || '').match(/(?:^|; *)lokavaaz=([a-f0-9]+)/)?.[1] || '';
        await run('DELETE FROM sessions WHERE token=? OR expires<=?', oldKey, Date.now());
        await run('INSERT INTO sessions VALUES(?,?,?)', sid, user.id, Date.now()+ttl*1000);
        return redirect(res, user.sid ? '/#feed' : '/#public', [
          `lokavaaz=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ttl}${secureCookie}`,
          'chapter=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+secureCookie,
          clearState
        ]);
      }
      if (['GET','HEAD'].includes(req.method) && Object.hasOwn(assets,url)) {
        const path = assets[url];
        return send(200,readFileSync(new URL('public/'+path,import.meta.url)),{html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css',svg:'image/svg+xml',jpg:'image/jpeg'}[path.split('.').pop()]);
      }
      const cookies = req.headers.cookie || '';
      const key = cookies.match(/(?:^|; *)lokavaaz=([a-f0-9]+)/)?.[1]
        ?? cookies.match(/(?:^|; *)chapter=([a-f0-9]+)/)?.[1] ?? '';
      const uid = (await one('SELECT uid FROM sessions WHERE token=? AND expires>?',key,Date.now()))?.uid;
      const u = uid ? (await member(uid)) : null;
      if(req.method==='GET' && url==='/api/directory')return send(200,await directory.session(u));
      if (req.method === 'GET' && url === '/api/state') return send(200,(await state(u)));
      if (req.method === 'GET' && url.startsWith('/file/')) {
        const f = (await one('SELECT * FROM files WHERE id=? AND (sid IS NULL OR sid=?)',url.slice(6),u?.sid ?? -1));
        check(f,'File not found.',404);
        return send(200,f.content,f.mime);
      }
      check(req.method === 'POST' && url.startsWith('/api/'),'Not found',404);
      check(site ? req.headers.origin==='https://'+hostHeader : !req.headers.origin || req.headers.origin === 'http://'+req.headers.host,'Invalid origin.',403);
      check(req.headers['content-type'] === 'application/json','JSON required.',415);
      const action=url.slice(5);
      if(action==='searchCities'||action==='cityAdmin'||action==='createCity'||action==='moderateCity'){
        if(site) throttle('directory:'+client,180,60000);
        if(action==='createCity')throttle('createCity:'+uid,10,600000);
      }
      if(site){
        throttle('write:'+client,120,60000);
        if(['login','register','googleLogin'].includes(action))throttle('auth:'+client,20,60000);
        if(action==='register')throttle('registration:'+client,10,600000);
        if(action==='joinCommunity'||action==='createCommunity')throttle('community:'+uid,12,600000);
      }
      const maxBytes=['post','progress'].includes(action)?3000000:65536;
      let b=req.body;
      if(b===undefined){
        const chunks = [];
        let bytes = 0;
        for await(const chunk of req) {
          bytes += chunk.length;
          check(bytes <= maxBytes,'Request too large.',413);
          chunks.push(chunk);
        }
        b=Buffer.concat(chunks).toString();
      } else {
        check(Buffer.byteLength(typeof b==='string'?b:JSON.stringify(b))<=maxBytes,'Request too large.',413);
      }
      if(typeof b==='string'){
        try { b=JSON.parse(b); } catch { check(false,'Invalid JSON.'); }
      }
      check(b && typeof b==='object','Invalid request.');
      if(action==='searchCities')return send(200,await directory.search(b));
      if(action==='cityAdmin')return send(200,await directory.admin(u,b));
      if(action==='createCity')return send(200,await transact(()=>directory.create(u,b)));
      if(action==='moderateCity')return send(200,await transact(()=>directory.moderate(u,b)));
      if(site && action==='login' && typeof b.email==='string')throttle('login:'+b.email.trim().toLowerCase().slice(0,180),12,300000);
      // Bind the signed Google ID token to this browser, even across serverless instances.
      let googleProfile;
      if(action==='googleStart'||action==='googleLogin'){
        check(googleWebClientId && hostHeader===site.host,'Google sign-in is unavailable here.',403);
        const seed=cookies.match(/(?:^|;\s*)__Host-lokavaaz_google=([a-f0-9]{48})(?:;|$)/)?.[1];
        if(action==='googleStart'){
          const value=seed || token();
          res.setHeader('Set-Cookie',nonceCookie(value));
          return send(200,{nonce:googleNonce(value)});
        }
        check(seed,'Refresh the page and try Google sign-in again.',401);
        const credential=field(b.credential,'Google credential',8192);
        let profile;
        try {
          ({payload:profile}=await jwtVerify(credential,google.keys || googleKeys,{
            algorithms:['RS256'],issuer:['https://accounts.google.com','accounts.google.com'],
            audience:googleWebClientId,requiredClaims:['sub','exp','iat','nonce'],maxTokenAge:'10m',clockTolerance:10
          }));
        }catch{
          return send(401,{error:'Google could not verify this sign-in. Please try again.'});
        }
        check(profile.nonce===googleNonce(seed),'Refresh the page and try Google sign-in again.',401);
        check(!profile.azp || profile.azp===googleWebClientId,'Unexpected Google client.',401);
        check(profile.email_verified===true && profile.email && profile.sub,'Please use a verified Google email address.',401);
        googleProfile=profile;
      }
      if (['register','login','logout','demo','createCommunity','googleLogin'].includes(action)) {
        const user = await transact(()=>googleProfile ? googleUser(googleProfile) : account(action,b,u));
        if(googleProfile)check(user,'This email already has a Lokavaaz account. Sign in with your original method.',409);
        const sid = token(), ttl = 60*60*24*7;
        (await run('DELETE FROM sessions WHERE token=? OR expires<=?',key,Date.now()));
        if (user) (await run('INSERT INTO sessions VALUES(?,?,?)',sid,user.id,Date.now()+ttl*1000));
        res.setHeader('Set-Cookie',['lokavaaz='+sid+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+(user ? ttl : 0)+secureCookie,
          'chapter=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+secureCookie,
          ...(googleWebClientId && (googleProfile || action==='logout') ? [nonceCookie('')] : [])]);
        return send(200,{user});
      }
      return send(200,(await transact(async()=>{
        const last = (await one('SELECT coalesce(max(id),0) AS id FROM history')).id;
        const result = (await change(action,b,u));
        if(u.sid && !u.demo && !['area','readNotifications','leaveCommunity','disbandCommunity','fundCreate'].includes(action)){
          const details=action==='vote'?{value:b.value}:action==='save'?{saved:!!b.save}:
            action==='fundContribute'?{member:b.uid,amount:amount(b.amount)}:
            action==='reviewJoinRequest'?{decision:b.decision}:action==='escalate'?{publicId:result.pid}:null;
          const target=action==='rotate'?u.sid:action==='post'?result.pid:b.id;
          await audit(u.sid,u.id,action,target,details);
        }
        // Actions you just performed are already read in your own inbox.
        (await run(`INSERT OR IGNORE INTO notification_reads(uid,event)
          SELECT ?, 'h:' || h.id FROM history h WHERE h.id>? AND EXISTS (
            SELECT 1 FROM saved_watch w JOIN posts p ON p.id=w.pid
            WHERE w.uid=? AND (w.pid=h.pid OR p.publicId=h.pid))`,u.id,last,u.id));
        return result;
      })));
    } catch(e) {
      if (!e.status) console.error(site ? 'Server error: '+(e.code||e.name) : e);
      send(e.status || 500, {error:e.status ? e.message : 'Could not complete that request.'});
    }
  });
  let closed=false;
  server.closeDatabase=async()=>{
    if (!closed) { closed=true; await store.close(); }
  };
  server.on('close',()=>{ void ready.then(()=>server.closeDatabase()).catch(()=>{}); });
  server.ready=ready;
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const publicUrl=process.env.PUBLIC_URL || '';
  if (process.env.NODE_ENV === 'production' && !publicUrl) {
    throw new Error('Set PUBLIC_URL to the public HTTPS origin.');
  }
  if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required in production.');
  }
  const dir=fileURLToPath(new URL('./data/',import.meta.url));
  if (!process.env.DATABASE_URL) mkdirSync(dir,{recursive:true});
  const port=Number(process.env.PORT || 4173);
  const lan=process.argv.includes('--lan');
  const bind=process.env.LOKAVAAZ_HOST || (lan || process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  if (lan) process.env.LOKAVAAZ_LAN='1';
  const file=dir+'/lokavaaz.sqlite';
  // Copy the previous installation once, including any committed WAL entries.
  const previous=dir+'/chapter.sqlite';
  if (!process.env.DATABASE_URL && !existsSync(file) && existsSync(previous)) {
    const source=new DatabaseSync(previous,{readOnly:true});
    const temp=file+'.'+token()+'.tmp';
    try { source.prepare('VACUUM INTO ?').run(temp); }
    finally { source.close(); }
    renameSync(temp,file);
  }
  const envPath = fileURLToPath(new URL('./.env', import.meta.url));
  if (existsSync(envPath)) {
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  const app=createApp(process.env.DATABASE_URL || file,process.env.LOKAVAAZ_OFFICER_KEY ?? process.env.CHAPTER_OFFICER_KEY,{
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: process.env.GOOGLE_REDIRECT_URI
  },publicUrl);
  try {
    await app.ready;
  } catch (error) {
    console.error('Database initialization failed. Check DATABASE_URL and PGPASSWORD in .env.');
    console.error(error.message);
    process.exitCode=1;
  }
  if (!process.exitCode) {
  app.on('error',e=>{
    console.error(e.code === 'EADDRINUSE' ? 'Port is in use. Check http://127.0.0.1:'+port+' or set PORT.' : e);
    process.exitCode=1;
    void app.closeDatabase();
  });
  app.listen(port,bind,()=>{
    console.log(`Lokavaaz is running on port ${port} · Keep this window open.`);
    if (bind === '0.0.0.0' || bind === '::') {
      const addresses = [...new Set(Object.values(networkInterfaces()).flatMap(items =>
        (items || []).filter(item => item.family === 'IPv4' && !item.internal).map(item => item.address)))];
      for (const address of addresses) console.log(`On this network: http://${address}:${port}`);
    } else console.log(`Open http://${bind}:${port}`);
  });
  }
}
