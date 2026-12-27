import {normalizeArea} from './public/area.mjs';

const transitions={
  verify:{listed:'verified'}, revoke:{verified:'listed'},
  hide:{listed:'hidden',verified:'hidden'}, restore:{hidden:'listed'}
};
const limit=20;
function cityService({one,many,run,field,check,now,adminEmail}){
  const owner=adminEmail?.trim().toLowerCase();
  async function isAdmin(u){
    if(!owner||!u||u.demo)return false;
    // Password signup accepts unverified addresses. Only a verified Google account
    // can have a provider subject and no local password.
    return !!await one(`SELECT id FROM users WHERE id=? AND demo=0 AND email=?
      AND google_sub IS NOT NULL AND google_sub<>'' AND hash IS NULL`,u.id,owner);
  }
  const session=async u=>({signedIn:!!u&&!u.demo,isAdmin:await isAdmin(u)});
  const authorize=async u=>check(await isAdmin(u),'Only the platform administrator can do this.',403);
  async function create(u,b){
    check(u&&!u.demo,'Sign in with your own account to create a profile.',403);
    function clean(value,name,max){
      const text=field(value,name,max,2).replace(/\s+/gu,' ');
      check(normalizeArea(text).length>0 && !/[\u202a-\u202e\u2066-\u2069]/u.test(text),'Enter a valid '+name.toLowerCase()+'.');
      return text;
    }
    const city=clean(b.city,'City',80),region=clean(b.region,'State or region',80);
    const organization=clean(b.organization,'Group name',100);
    const description=field(b.description,'Description',500,10);
    const result=await run(`INSERT INTO city_profiles(owner_id,city,region,organization,description,search_text,created_at)
      VALUES(?,?,?,?,?,?,?)`,u.id,city,region,organization,description,normalizeArea([city,region,organization].join(' ')),now());
    return {id:result.lastInsertRowid};
  }
  async function listings(b,admin){
    const term=normalizeArea(String(b.q??'').slice(0,160));
    const offset=Number.isSafeInteger(b.offset)&&b.offset>=0?b.offset:0;
    const filter=admin&&['listed','verified','hidden','history'].includes(b.filter)?b.filter:'all';
    const log=filter==='history';
    const args=[],conditions=[];
    if(!admin)conditions.push("p.status<>'hidden'");
    else if(!log&&filter!=='all'){conditions.push('p.status=?');args.push(filter);}
    for(const word of term.split(' ').filter(Boolean).slice(0,10)){
      conditions.push('instr(p.search_text,?)>0');args.push(word);
    }
    const where=conditions.length?'WHERE '+conditions.join(' AND '):'';
    const source=log?'city_decisions d JOIN city_profiles p ON p.id=d.profile_id':'city_profiles p';
    const fields=log?'d.id AS event_id,d.action,d.actor_id,d.reason,d.created_at AS decided_at,d.before_status,d.after_status':
      admin?'p.owner_id,p.revision,u.name AS creator,u.email AS contact':'';
    const order=log?'d.id DESC':admin?'p.id DESC':"CASE WHEN p.status='verified' THEN 0 ELSE 1 END,p.id DESC";
    const rows=await many(`SELECT p.id,p.city,p.region,p.organization,p.description,p.status,p.created_at${fields?', '+fields:''}
      FROM ${source} ${admin&&!log?'JOIN users u ON u.id=p.owner_id':''}
      ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,...args,limit,offset);
    const total=(await one(`SELECT count(*) AS n FROM ${source} ${where}`,...args)).n;
    return {rows,total,offset,limit};
  }
  async function admin(u,b){
    await authorize(u);
    const summary=await one(`SELECT count(*) AS total,
      count(CASE WHEN status='listed' THEN 1 END) AS listed,
      count(CASE WHEN status='verified' THEN 1 END) AS verified,
      count(CASE WHEN status='hidden' THEN 1 END) AS hidden FROM city_profiles`);
    return {...await listings(b,true),summary};
  }
  async function moderate(u,b){
    await authorize(u);
    check(Number.isSafeInteger(b.id)&&Number.isSafeInteger(b.revision),'Choose a profile.');
    check(typeof b.action==='string'&&Object.hasOwn(transitions,b.action),'Invalid action.');
    const reason=field(b.reason,'Private decision note',400,3);
    const row=await one('SELECT status,revision FROM city_profiles WHERE id=?',b.id);
    check(row,'Profile unavailable.',404);
    const status=transitions[b.action][row.status];
    check(status&&b.revision===row.revision,'This profile has changed. Refresh and review it again.',409);
    const updated=await run('UPDATE city_profiles SET status=?, revision=revision+1 WHERE id=? AND revision=?',status,b.id,row.revision);
    check(updated.changes===1,'This profile has changed. Please refresh.',409);
    await run(`INSERT INTO city_decisions(profile_id,actor_id,action,reason,before_status,after_status,created_at)
      VALUES(?,?,?,?,?,?,?)`,b.id,u.id,b.action,reason,row.status,status,now());
    return {status};
  }
  return {session,isAdmin,create,admin,moderate,search:b=>listings(b,false)};
}

export {cityService};
