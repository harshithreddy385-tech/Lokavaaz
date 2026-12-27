import {readReport,browse} from './view-database.mjs';
import {textSizes,normalizeTextSize,textSizeChoices} from './public/ui.mjs';
import {feedPost,feedLayout,feedControls} from './public/feed.mjs';
import {areaUpdates,areaView,normalizeArea} from './public/area.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {request} from 'node:http';
import {generateKeyPair, SignJWT} from 'jose';
import {createApp} from './server.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {basename,dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {seed} from './test-fixtures.mjs';

async function fixture(t, file = ':memory:') {
  // Sample records exist only in isolated test databases.
  const temporary = file === ':memory:' ? mkdtempSync(join(tmpdir(),'lokavaaz-test-')) : null;
  if (temporary) file=join(temporary,'test.sqlite');
  const server=createApp(file, 'pilot-officer-code');
  await server.ready;
  const db=new DatabaseSync(file);
  try {
    if (!db.prepare('SELECT id FROM societies LIMIT 1').get()) {
      db.exec('BEGIN');
      try {
        seed((sql,...args)=>db.prepare(sql).run(...args));
        db.exec(`INSERT OR IGNORE INTO work_records(event,pid,title,budget,due)
          SELECT h.id,p.id,p.title,p.budget,p.due FROM history h JOIN posts p ON p.id=h.pid
          WHERE h.action='Completion submitted'`);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
  } finally { db.close(); }
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{
    if(server.listening)await new Promise(resolve=>server.close(resolve));
    await server.closeDatabase();
    if(temporary && dirname(temporary)===tmpdir() && basename(temporary).startsWith('lokavaaz-test-')) {
      rmSync(temporary,{recursive:true,force:true});
    }
  });
  const url='http://127.0.0.1:'+server.address().port;
  const client=async as=>{
    let cookie='';
    async function send(route,body,status=200) {
      const headers = {cookie, 'Content-Type':'application/json'};
      const res=await fetch(url+route,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,headers});
      if (res.headers.has('set-cookie')) cookie=res.headers.get('set-cookie').split(';')[0];
      const obj=res.headers.get('content-type').includes('json')?await res.json():await res.arrayBuffer();
      assert.equal(res.status,status,route+' returned '+res.status+' '+(obj?.error??''));
      return obj;
    }
    const api=(name,body,status)=>send('/api/'+name,body,status);
    api.state=()=>api('state');
    api.post=async id=>(await api.state()).posts.find(p=>p.id===id);
    api.file=(name,status)=>send('/file/'+name,null,status);
    if(as)await api('demo',{as});
    return api;
  };
  client.asset=name=>fetch(url+name);
  client.stop=()=>new Promise(resolve=>server.close(resolve));
  return client;
}
const draft={title:'A tree by the gate',body:'Plant a shade tree on the west side.',kind:'Proposal',topic:'Environment'};
const decision={note:'Approved at the annual meeting.',budget:'550',due:'2028-04-01'};
const proof={progress:100,note:'The new tree was inspected and watered at the gate.'};
const report={location:'Ward A',department:'Water supply',title:'Supply issue',body:'Water pressure is low.',confirm:true};
const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const colonyFields={address:'12th Main Road, Indiranagar',postal_code:'560038'};
const register=(name,extra)=>({name,email:name+'@example.test',password:'temporary-demo',mode:'create',city:'Bengaluru',society:'Private '+name,...colonyFields,...extra});

test('communities with matching names and cities retain distinct addresses and PIN codes',async t=>{
  const c=await fixture(t), first=await c(), second=await c(), guest=await c();
  const location={city:'Bengaluru',society:'Park View',...colonyFields};
  await first('register',register('First',location));
  await second('register',register('Second',{mode:'resident'}));
  await second('createCommunity',{...location,address:'   '},400);
  for(const postal_code of [undefined,'12345','000000','56003a','5600380']){
    await second('createCommunity',{...location,postal_code},400);
  }
  assert.equal((await second.state()).society,null);
  await second('createCommunity',{...location,address:'  Church Street  ',postal_code:'560001'});
  const a=(await first.state()).society,b=(await second.state()).society;
  assert.notEqual(a.id,b.id);
  assert.equal(a.address,location.address);
  assert.equal(a.postal_code,'560038');
  assert.equal(b.address,'Church Street');
  assert.equal(b.postal_code,'560001');
  assert.equal((await guest.state()).society,null);
});

test('area preferences are private and public referrals carry a searchable city',async t=>{
  const c=await fixture(t), a=await c('resident'), b=await c('neighbor'), head=await c('president'), guest=await c();
  await a('area',{city:'  Bengaluru  ',locality:' Ward 18 '});
  assert.deepEqual((await a.state()).area,{city:'Bengaluru',locality:'Ward 18'});
  assert.equal((await b.state()).area,null);
  assert.equal((await guest.state()).area,null);
  await guest('area',{city:'Bengaluru'},401);
  await a('area',{city:'x'},400);
  await a('area',{city:'Bengaluru',locality:'x'.repeat(101)},400);
  const {pid:id}=await a('post',{...draft,kind:'Issue'});
  const {pid}=await head('escalate',{id,...report,city:'Bengaluru',location:'Ward 18'});
  const publicPost=await guest.post(pid);
  assert.equal(publicPost.public_city,'Bengaluru');
  assert.equal(publicPost.location,'Bengaluru · Ward 18');
  assert.equal(await guest.post(id),undefined);
  const state=await a.state();
  const updates=areaUpdates(state.posts,state.society,state.area);
  assert.ok(updates.some(x=>x.p.id===id && x.privatePost));
  assert.ok(!updates.some(x=>x.p.id===pid)); // The linked case appears once.
  await a('demo',{as:'resident'});
  assert.equal((await a.state()).area.city,'Bengaluru');
});

test('area updates match cities and whole localities, sort activity, and respect time windows',async t=>{
  const c=await fixture(t), resident=await c('resident');
    const state=await resident.state();
    const now=Date.now()+1000;
    assert.equal(normalizeArea(' WARD–18 '),'ward 18');
    const ward=areaUpdates(state.posts,state.society,{city:'bengaluru',locality:'Ward 18'},7,now);
    assert.ok(ward.some(x=>x.p.id===13));
    assert.ok(!areaUpdates(state.posts,state.society,{city:'Bengaluru',locality:'Ward 1'},7,now).some(x=>!x.privatePost));
    assert.deepEqual(areaUpdates(state.posts,state.society,{city:'Mumbai'},30,now),[]);
    assert.ok(areaUpdates(state.posts,state.society,{city:'Bengaluru'},30,now).length>=ward.length);
    assert.ok(ward.every((x,i)=>!i||ward[i-1].event.stamp>=x.event.stamp));
    const html=areaView({area:{city:'<City>',locality:''},society:null,updates:[],days:7,filter:'all'});
    assert.match(html,/&lt;City&gt;/);
    assert.doesNotMatch(html,/data-action="areaFilter:society"/);
});

test('saved post updates are personal, start at save time, and stay read across sessions',async t=>{
  const c=await fixture(t), a=await c('resident'), b=await c('neighbor'), head=await c('president'), guest=await c();
  const {pid:id}=await a('post',{...draft,kind:'Issue',urgent:true});
  await a('comment',{id,body:'Before the bookmark.'});
  await b('save',{id,save:true});
  assert.deepEqual((await b.state()).notifications,[]);
  await a('comment',{id,body:'A new observation.'});
  await head('approve',{id,...decision});
  await b('comment',{id,body:'My own comment.'});
  let updates=(await b.state()).notifications;
  assert.deepEqual(updates.map(n=>n.action).sort(),['Approved by president','New comment']);
  assert.ok(updates.every(n=>!n.read && n.pid===id));
  assert.deepEqual((await a.state()).notifications,[]);
  assert.deepEqual((await guest.state()).notifications,[]);
  await a('readNotifications',{key:updates[0].key},404);
  await b('readNotifications',{key:updates[0].key});
  await b('demo',{as:'neighbor'});
  updates=(await b.state()).notifications;
  assert.equal(updates.filter(n=>n.read).length,1);
  await b('readNotifications',{all:true});
  assert.ok((await b.state()).notifications.every(n=>n.read));
  await b('save',{id,save:false});
  assert.deepEqual((await b.state()).notifications,[]);
  await b('save',{id,save:true});
  assert.deepEqual((await b.state()).notifications,[]);
});

test('saved referrals include public progress without exposing private updates',async t=>{
  const c=await fixture(t), a=await c('resident'), b=await c('neighbor'), head=await c('president'), official=await c('official');
  const {pid:id}=await a('post',{...draft,kind:'Issue'});
  await b('save',{id,save:true});
  const {pid}=await head('escalate',{id,...report});
  await official('progress',{id:pid,...proof});
  const updates=(await b.state()).notifications;
  assert.ok(updates.some(n=>n.pid===pid && n.action==='Completion submitted'));
  assert.ok(updates.some(n=>n.pid===id && n.action.startsWith('Escalated')));
  assert.ok((await official.state()).notifications.every(n=>n.pid!==id));
});

test('private discussions, bookmarks, one changeable vote per user, and president decision',async t=>{
  const c=await fixture(t), a=await c('resident'), b=await c('neighbor'), head=await c('president');
  const {pid:id}=await a('post',draft);
  await a('comment',{id,body:'Add a tree guard too.'});
  await a('save',{id,save:true});
  assert.equal((await a.post(id)).saved,1);
  assert.equal((await b.post(id)).saved,0);
  assert.equal((await b.post(id)).comments.length,1);
  await a('approve',{id,...decision},403);
  await head('approve',{id,...decision},400);
  await head('vote',{id,value:1});
  await head('approve',{id,...decision},400);
  await head('vote',{id,value:0});
  await a('vote',{id,value:1});
  await a('vote',{id,value:1});
  assert.equal((await b.post(id)).up,1);
  await b('vote',{id,value:-1});
  await head('approve',{id,...decision},400);
  await b('vote',{id,value:1});
  assert.equal((await a.post(id)).down,0);
  await b('vote',{id,value:0});
  await head('approve',{id,...decision});
  await a('vote',{id,value:-1},400);
  const project=await b.post(id);
  assert.equal(project.status,'Approved');
  assert.equal(project.budget,550);
  assert.equal(project.history.length,2);
});

test('completion requires evidence and resident confirmation and may be disputed later',async t=>{
  const c=await fixture(t), a=await c('resident'), head=await c('president');
  const id=6;
  await head('progress',{id,progress:50,note:'Late update'},400);
  await head('progress',{id,progress:100,note:'Done'},400);
  await head('progress',{id,...proof});
  await head('verify',{id,note:'Checked'},403);
  await a('verify',{id,note:'Confirmed in person'});
  assert.equal((await head.post(id)).status,'Verified');
  await a('dispute',{id,note:'One lamp stopped working.'});
  await head('note',{id,note:'We are checking the wiring.'});
  const p=await a.post(id);
  assert.equal(p.status,'In progress');
  assert.ok(p.history.some(h=>h.action==='Verified by resident'));
  assert.equal(p.history[0].action,'Record note added');
});

test('a referral publishes only reviewed fields and records official updates plus resident verification',async t=>{
  const c=await fixture(t), a=await c('resident'),h=await c('president'),o=await c('official'),visitor=await c();
  const {pid:id}=await a('post',{...draft,kind:'Issue',image:photo});
  await a('request',{id,note:'Private escalation note'});
  await a('comment',{id,body:'Private discussion'});
  await a('escalate',{id,...report},403);
  await h('escalate',{id,...report,confirm:false},400);
  const {pid}=await h('escalate',{id,...report});
  await h('escalate',{id,...report},403);
  const p=await visitor.post(pid);
  assert.equal(p.title,report.title);
  assert.equal(p.image,null);
  assert.ok(!JSON.stringify(await visitor.state()).includes('Private'));
  assert.equal(await visitor.post(id),undefined);
  assert.equal((await a.post(id)).publicId,pid);
  await visitor('comment',{id:pid,body:'Hello'},401);
  await h('progress',{id:pid,...proof},403);
  await o('progress',{id:pid,...proof,image:photo});
  await a('verify',{id:pid,note:'Supply restored.'});
  const pub=await visitor.post(pid);
  assert.equal(pub.status,'Verified');
  assert.equal(pub.records.length,1);
  assert.equal(pub.records[0].verification.actor,'Reporting society resident');
  assert.equal((await a.post(id)).records.length,0);
  assert.equal((await a.post(pid)).records[0].event,pub.records[0].event);
  assert.ok(!JSON.stringify(pub).includes('Aarav'));
  assert.ok((await visitor.file(pub.history[1].image)).byteLength>0);
  assert.equal((await a.post(id)).history[0].action,'Verified by resident');
});

async function hostedClient(t,google={},adminEmail=''){
  const host='lokavaaz.example.test';
  const origin='https://'+host;
  const app=createApp(':memory:','',google,origin,adminEmail);
  await app.ready;
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(async()=>{await new Promise(resolve=>app.close(resolve));await app.closeDatabase();});
  const visit=(path,body,cookie='',extra={})=>new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:app.address().port,path,method:body?'POST':'GET',
      headers:{host,origin,cookie,'content-type':'application/json',...extra}},res=>{
      let data='';
      res.setEncoding('utf8');
      res.on('data',piece=>data+=piece);
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,
        data:res.headers['content-type'].includes('json')?JSON.parse(data):data}));
    });
    req.on('error',reject);
    req.end(body?JSON.stringify(body):undefined);
  });
  return visit;
}


test('city profiles allow duplicates, enforce owner access, rank verified groups first and retain moderation history',async t=>{
  const {privateKey,publicKey}=await generateKeyPair('RS256');
  const webClientId='directory.example.test';
  const email='platform-owner@example.test';
  const visit=await hostedClient(t,{webClientId,keys:publicKey},email);
  const cookie=r=>r.headers['set-cookie'][0].split(';')[0];
  const sign=async(email,sub)=>{
    const start=await visit('/api/googleStart',{});
    const credential=await new SignJWT({email,sub,email_verified:true,name:'Test account',
      nonce:start.data.nonce,iss:'https://accounts.google.com',aud:webClientId})
      .setProtectedHeader({alg:'RS256'}).setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return cookie(await visit('/api/googleLogin',{credential},cookie(start)));
  };
  const admin=await sign(email,'owner-subject');
  const member=await sign('group@example.test','member-subject');
  const guest=await visit('/api/directory');
  assert.deepEqual(guest.data,{signedIn:false,isAdmin:false});
  assert.equal((await visit('/api/directory',null,admin)).data.isAdmin,true);
  assert.equal((await visit('/api/state',null,member)).data.isAdmin,false);
  const profile={city:'Bengaluru',region:'Karnataka',organization:'East Residents',description:'Community news from our residents.',status:'verified',owner_id:1};
  assert.equal((await visit('/api/createCity',profile)).status,403);
  assert.equal((await visit('/api/createCity',{...profile,city:' '},member)).status,400);
  const first=await visit('/api/createCity',profile,member);
  assert.equal(first.status,200);
  const id=first.data.id;
  const second=await visit('/api/createCity',{...profile,organization:'West Residents'},member);
  const lookup=async()=> (await visit('/api/searchCities',{q:' BENGALURU ',filter:'hidden'})).data;
  const before=await lookup();
  assert.equal(before.total,2);
  assert.ok(before.rows.every(p=>p.status==='listed'));
  assert.equal(before.rows[0].id,second.data.id);
  assert.doesNotMatch(JSON.stringify(before),/@example|owner_id|creator|contact/);
  const decision={id,action:'verify',reason:'Checked documents',revision:0};
  for(const session of ['',member]){
    assert.equal((await visit('/api/cityAdmin',{},session)).status,403);
    assert.equal((await visit('/api/moderateCity',decision,session)).status,403);
  }
  assert.equal((await visit('/api/moderateCity',{...decision,reason:''},admin)).status,400);
  const change=async(action,revision)=>visit('/api/moderateCity',{...decision,action,revision},admin);
  assert.equal((await change('verify',0)).status,200);
  assert.equal((await change('hide',0)).status,409);
  const verified=await lookup();
  assert.equal(verified.rows[0].status,'verified');
  assert.equal(verified.rows[0].id,id);
  assert.equal((await visit('/api/cityAdmin',{},admin)).data.summary.verified,1);
  assert.equal((await change('revoke',1)).data.status,'listed');
  assert.equal((await change('verify',2)).data.status,'verified');
  assert.equal((await change('hide',3)).data.status,'hidden');
  assert.equal((await lookup()).total,1);
  assert.equal((await visit('/api/cityAdmin',{filter:'hidden'},admin)).data.rows[0].contact,'group@example.test');
  assert.equal((await change('restore',4)).data.status,'listed');
  assert.equal((await lookup()).total,2);
  const log=(await visit('/api/cityAdmin',{filter:'history'},admin)).data;
  assert.deepEqual(log.rows.map(r=>r.action),['restore','hide','verify','revoke','verify']);
  assert.doesNotMatch(JSON.stringify(await lookup()),/Checked documents/);
  await visit('/api/logout',{},admin);
  assert.equal((await visit('/api/cityAdmin',{},admin)).status,403);
});
test('password registration cannot impersonate the portal owner',async t=>{
  const data=register('FakeOwner',{mode:'resident'});
  const visit=await hostedClient(t,{},data.email);
  const registered=await visit('/api/register',data);
  const session=registered.headers['set-cookie'][0].split(';')[0];
  assert.equal((await visit('/api/directory',null,session)).data.isAdmin,false);
  assert.equal((await visit('/api/cityAdmin',{},session)).status,403);
  for(const name of ['cities.html','cities.mjs','cities.css']){
    assert.equal((await visit('/'+name)).status,200);
  }
});

test('web sign-in validates the Google ID token and links returning residents by subject',async t=>{
  const {privateKey,publicKey}=await generateKeyPair('RS256');
  const webClientId='web-client.example.test';
  const visit=await hostedClient(t,{webClientId,keys:publicKey});
  const settings=(await visit('/api/state')).data;
  assert.equal(settings.googleEnabled,true);
  assert.equal(settings.googleWebClientId,webClientId);
  const start=await visit('/api/googleStart',{});
  const seed=start.headers['set-cookie'][0];
  assert.match(seed,/^__Host-lokavaaz_google=.*; Secure; HttpOnly; SameSite=Strict; Path=\//);
  const cookie=seed.split(';')[0];
  const claims={email:'google@example.test',sub:'subject-1',email_verified:true,name:'New Resident',
    nonce:start.data.nonce,iss:'https://accounts.google.com',aud:webClientId};
  const login=async (overrides={},browser=cookie)=>{
    const credential=await new SignJWT({...claims,...overrides}).setProtectedHeader({alg:'RS256'})
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return visit('/api/googleLogin',{credential},browser);
  };
  assert.equal((await login({},'')).status,401);
  for(const different of [{aud:'other-client'},{iss:'https://other.example.test'},{nonce:'another-browser'},{email_verified:false}]){
    assert.equal((await login(different)).status,401);
  }
  const first=await login();
  assert.equal(first.status,200);
  assert.equal(first.data.user.role,'Resident');
  assert.equal(first.data.user.sid,null);
  const session=first.headers['set-cookie'][0].split(';')[0];
  assert.equal((await visit('/api/state',null,session)).data.user.id,first.data.user.id);
  assert.equal((await visit('/api/logout',{},session)).status,200);
  const next=await visit('/api/googleStart',{});
  const fresh=next.headers['set-cookie'][0].split(';')[0];
  const second=await login({nonce:next.data.nonce},fresh);
  assert.equal(second.data.user.id,first.data.user.id);
  assert.equal((await login({nonce:next.data.nonce,sub:'different-subject'},fresh)).status,409);
});

test('public hosting allows guest reading and individual signup without a pilot password', async t=>{
  const visit=await hostedClient(t);
  assert.equal((await visit('/api/googleStart',{})).status,403);
  const home=await visit('/');
  assert.equal(home.status,200);
  assert.equal(home.headers['www-authenticate'],undefined);
  assert.equal((await visit('/healthz')).status,200);
  assert.equal((await visit('/api/state')).data.user,null);
  const creds={name:'Maya Rao',email:'maya@example.test',mode:'resident',password:'trial-only-password'};
  assert.equal((await visit('/api/register',creds,'',{origin:'https://other.example.test'})).status,403);
  assert.equal((await visit('/api/demo',{as:'president'})).status,404);
  const created=await visit('/api/register',creds);
  assert.equal(created.status,200);
  assert.equal(created.data.user.role,'Resident');
  assert.equal(created.data.user.sid,null);
  const cookie=created.headers['set-cookie'][0];
  assert.match(cookie,/; Secure/);
  assert.match(cookie,/HttpOnly/);
  const sid=cookie.split(';')[0];
  const president=await visit('/api/createCommunity',{society:'Test Colony',city:'Pune',address:'MG Road, Camp',postal_code:'411001'},sid);
  assert.equal(president.data.user.role,'President');
  const loggedIn=president.headers['set-cookie'][0].split(';')[0];
  assert.equal((await visit('/api/post',draft,loggedIn)).status,200);
  assert.equal((await visit('/api/state')).data.posts.length,0);
  assert.equal((await visit('/api/logout',{},loggedIn)).status,200);
  assert.equal((await visit('/api/state',null,loggedIn)).data.user,null);
  const again=await visit('/api/login',creds);
  assert.equal(again.data.user.id,created.data.user.id);
  assert.equal(again.data.user.role,'President');
});

test('private society isolation, invitation rotation, login, photo access and demo separation',async t=>{
  const c=await fixture(t), h=await c(), r=await c(), other=await c(), outsider=await c(), demo=await c('official'), officer=await c();
  await h('register',register('Alice'));
  await other('register',register('Tom'));
  const first=(await h.state()).society.invite;
  await h('rotate',{});
  await r('register',register('Dev',{mode:'join',invite:first,house_no:'B-204'}),400);
  const invite=(await h.state()).society.invite;
  await r('register',register('Dev',{mode:'join',invite,house_no:'B-204'}));
  const pending=await r.state();
  assert.equal(pending.society,null);
  assert.equal(pending.joinRequest.status,'pending');
  assert.equal((await h.state()).society.members,1);
  await h('reviewJoinRequest',{id:pending.joinRequest.id,decision:'approve'});
  assert.equal((await r.state()).society.invite,undefined);
  assert.equal((await h.state()).society.members,2);
  const {pid:id}=await r('post',{...draft,image:photo});
  const p=await h.post(id);
  assert.ok((await h.file(p.image)).byteLength>0);
  await other.file(p.image,404);
  await outsider.file(p.image,404);
  assert.equal(await other.post(id),undefined);
  await other('vote',{id,value:1},404);
  await outsider('register',register('Ben',{mode:'official',invite:'invalid'}),403);
  await officer('register',register('Chris',{mode:'official',invite:'pilot-officer-code'}));
  const {pid}=await h('escalate',{id,...report});
  await demo('progress',{id:pid,...proof},403);
  await officer('progress',{id:pid,...proof});
  await other('verify',{id:pid,note:'Not in this society'},403);
  await r('logout',{});
  assert.equal(await r.post(id),undefined);
  await r('login',register('Dev'));
  assert.equal((await r.post(id)).title,draft.title);
  await r('verify',{id:pid,note:'Work checked.'});
  const noEmail={society:'Avengers',city:'Wakhanda',...colonyFields};
  const demoError=await demo('createCommunity',noEmail,403);
  assert.match(demoError.error,/Sign in with your own account/);
  const guestError=await outsider('createCommunity',noEmail,401);
  assert.match(guestError.error,/Sign in again/);
  await demo('register',{mode:'create',...noEmail},403);
  await outsider('register',{mode:'create',...noEmail},401);
  const originalUser=(await other.state()).user.id;
  const old=(await other.state()).society;
  await other('createCommunity',noEmail,409);
  await other('disbandCommunity',{sid:old.id,confirm:true,confirmation:'DISBAND'});
  const created=await other('createCommunity',noEmail);
  assert.equal(created.user.id,originalUser);
  assert.equal(created.user.role,'President');
  assert.equal((await other.state()).society.name,'Avengers');
});

test('leaving requires confirmation, revokes access and permits a fresh request',async t=>{
  const c=await fixture(t),owner=await c(),resident=await c(),demo=await c('resident');
  await owner('register',register('Owner'));
  const {society}=await owner.state();
  const join={name:'Dev',invite:society.invite,house_no:'A-12'};
  await resident('register',register('Dev',{mode:'join',...join}));
  await owner('reviewJoinRequest',{id:(await resident.state()).joinRequest.id,decision:'approve'});
  const {pid}=await resident('post',{...draft,image:photo});
  await resident('vote',{id:pid,value:1});
  const image=(await resident.post(pid)).image;
  const options={sid:society.id,confirm:true};
  await owner('leaveCommunity',options,403);
  await demo('leaveCommunity',{sid:1,confirm:true},403);
  await resident('disbandCommunity',{...options,confirmation:'DISBAND'},403);
  await resident('leaveCommunity',{sid:society.id},400);
  await resident('leaveCommunity',{...options,sid:999},409);
  await resident('createCommunity',register('Another'),409);
  await resident('leaveCommunity',options);
  const state=await resident.state();
  assert.equal(state.society,null);
  assert.equal(state.joinRequest,null);
  assert.equal(state.user.house_no,null);
  assert.equal(state.user.resident_name,null);
  assert.equal((await owner.state()).society.members,1);
  assert.equal((await owner.post(pid)).up,0);
  await resident.file(image,404);
  await resident('comment',{id:pid,body:'Hello'},404);
  await resident('joinCommunity',join);
  assert.equal((await resident.state()).joinRequest.status,'pending');
});

test('disband closes membership and invitations while preserving completed work and public cases',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'lokavaaz-closure-'));
  const file=join(dir,'test.sqlite');
  const c=await fixture(t,file),owner=await c(),resident=await c(),pending=await c(),other=await c();
  try{
    await owner('register',register('Owner'));
    await other('register',register('Other'));
    const {society,user}=await owner.state();
    const join={mode:'join',invite:society.invite,house_no:'A-12'};
    await resident('register',register('Resident',join));
    await owner('reviewJoinRequest',{id:(await resident.state()).joinRequest.id,decision:'approve'});
    await pending('register',register('Pending',join));
    const {pid}=await owner('post',draft);
    await resident('vote',{id:pid,value:1});
    await owner('approve',{id:pid,...decision});
    await owner('progress',{id:pid,...proof});
    const issue=await resident('post',{...draft,kind:'Issue',image:photo});
    const image=(await owner.post(issue.pid)).image;
    await resident('comment',{id:issue.pid,body:'The pipe is still leaking.'});
    await owner('fundCreate',{title:'Repairs',purpose:'Replace pipes',target:5000});
    const fund=(await owner.state()).fundraisers[0];
    const member=(await resident.state()).user;
    for(const amount of [100,250])await owner('fundContribute',{id:fund.id,uid:member.id,amount});
    const pub=await owner('escalate',{id:issue.pid,...report});
    const opts={sid:society.id,confirm:true,confirmation:'DISBAND'};
    await other('disbandCommunity',opts,409);
    await owner('disbandCommunity',{...opts,confirmation:''},400);
    await owner('disbandCommunity',opts);
    await resident.file(image,404);
    await owner.file(image,404);
    for(const a of [owner,resident]){
      const s=await a.state();
      assert.equal(s.society,null);
      assert.equal(s.user.role,'Resident');
      assert.equal(s.user.house_no,null);
      assert.equal(await a.post(pid),undefined);
      assert.ok(await a.post(pub.pid));
    }
    assert.equal((await pending.state()).joinRequest.status,'cancelled');
    await pending('joinCommunity',{...join,name:'Pending'},400);
    await owner('rotate',{},403);
    assert.ok((await other.state()).society);
    const db=new DatabaseSync(file);
    try{
      const closed=db.prepare('SELECT * FROM societies WHERE id=?').get(society.id);
      assert.equal(closed.invite,null);
      assert.equal(closed.disbanded_by,user.id);
      assert.ok(closed.disbanded_at);
      assert.ok(db.prepare('SELECT event FROM work_records WHERE pid=?').get(pid));
      const log=db.prepare('SELECT * FROM community_activity WHERE sid=? ORDER BY id').all(society.id);
      assert.equal(log.filter(e=>e.action==='disbandCommunity').length,1);
      assert.equal(log.filter(e=>e.action==='memberAtClosure').length,2);
      assert.equal(log.find(e=>e.action==='memberAtClosure'&&e.target_id===member.id).house_no,'A-12');
      assert.deepEqual(log.filter(e=>e.action==='fundContribute').map(e=>JSON.parse(e.details).amount),[100,250]);
      assert.throws(()=>db.prepare('DELETE FROM community_activity WHERE sid=?').run(society.id),/append only/);
      assert.throws(()=>db.prepare("UPDATE community_activity SET action='changed' WHERE sid=?").run(society.id),/append only/);
      assert.equal(db.prepare('SELECT body FROM comments WHERE pid=?').get(issue.pid).body,'The pipe is still leaking.');
      assert.equal(db.prepare('SELECT publicId FROM posts WHERE id=?').get(issue.pid).publicId,pub.pid);
      assert.equal(db.prepare('SELECT value FROM votes WHERE pid=?').get(pid).value,1);
      assert.equal(db.prepare('SELECT amount FROM fund_contributions WHERE fund_id=?').get(fund.id).amount,250);
      const fileRow=db.prepare('SELECT content FROM files WHERE id=? AND sid=?').get(image,society.id);
      assert.equal(Buffer.from(fileRow.content).toString('base64'),photo.split(',')[1]);
    }finally{db.close();}
  }finally{await c.stop();rmSync(dir,{recursive:true,force:true});}
});

test('only the target colony president can admit a resident, while City stays public',async t=>{
  const c=await fixture(t), owner=await c(), other=await c(), resident=await c(), guest=await c();
  await owner('register',register('Owner'));
  await other('register',register('Other'));
  const {society}=await owner.state();
  const {pid}=await owner('post',{...draft,kind:'Issue',image:photo});
  const image=(await owner.post(pid)).image;
  const city=await owner('escalate',{id:pid,...report,city:society.city});
  await owner('fundCreate',{title:'Street repairs',purpose:'Repair the lane',target:5000});
  await resident('register',register('Riya',{mode:'join',invite:society.invite,house_no:'12/A'}));
  const first=await resident.state();
  const id=first.joinRequest.id;
  assert.equal(first.user.sid,null);
  assert.equal(first.user.house_no,null);
  assert.equal(first.joinRequest.name,society.name);
  assert.equal(first.joinRequest.address,society.address);
  assert.equal(first.joinRequest.postal_code,society.postal_code);
  assert.equal(first.joinRequest.status,'pending');
  for(const client of [guest,resident,other]){
    const state=await client.state();
    assert.deepEqual(state.joinRequests,[]);
    assert.deepEqual(state.fundraisers,[]);
    assert.ok(!state.posts.some(p=>p.id===pid));
    assert.ok(state.posts.some(p=>p.id===city.pid && p.sid===null));
    await client.file(image,404);
  }
  const [row]=(await owner.state()).joinRequests;
  assert.equal(row.id,id);
  assert.equal(row.resident_name,'Riya');
  assert.equal(row.house_no,'12/A');
  assert.equal(row.email,undefined);
  const approve={id,decision:'approve'};
  await guest('reviewJoinRequest',approve,401);
  await resident('reviewJoinRequest',approve,403);
  await other('reviewJoinRequest',approve,409);
  await other('cancelJoinRequest',{id},409);
  await owner('reviewJoinRequest',{id,decision:'invalid'},400);
  await resident('post',draft,403);
  await resident('fundCreate',{title:'Repairs',purpose:'Lane',target:400},403);
  const details={invite:society.invite.toLowerCase(),name:'Riya Sharma',house_no:'B-204'};
  await resident('joinCommunity',details,409);
  await resident('createCommunity',{city:'Pune',society:'Park'},409);
  await owner('createCommunity',{city:'Pune',society:'Park'},409);
  await owner('reviewJoinRequest',{id,decision:'decline'});
  assert.equal((await resident.state()).joinRequest.status,'declined');
  assert.equal((await resident.state()).society,null);
  await owner('reviewJoinRequest',approve,409);
  await resident('joinCommunity',{...details,house_no:' '},400);
  await resident('joinCommunity',{...details,name:''},400);
  await resident('joinCommunity',details);
  const second=(await resident.state()).joinRequest;
  await resident('cancelJoinRequest',{id:second.id});
  assert.equal((await resident.state()).joinRequest.status,'cancelled');
  assert.deepEqual((await owner.state()).joinRequests,[]);
  await owner('reviewJoinRequest',{id:second.id,decision:'approve'},409);
  const sent=await resident('joinCommunity',details);
  assert.equal(sent.status,'pending');
  const [last]=(await owner.state()).joinRequests;
  assert.equal(last.resident_name,details.name);
  await resident('logout',{});
  await resident('login',register('Riya'));
  assert.equal((await resident.state()).joinRequest.id,last.id);
  await owner('reviewJoinRequest',{id:last.id,decision:'approve'});
  await owner('reviewJoinRequest',{id:last.id,decision:'decline'},409);
  const joined=await resident.state();
  assert.equal(joined.user.id,first.user.id);
  assert.equal(joined.user.name,'Riya');
  assert.equal(joined.user.resident_name,details.name);
  assert.equal(joined.user.house_no,details.house_no);
  assert.equal(joined.society.id,society.id);
  assert.equal(joined.society.members,2);
  assert.equal(joined.joinRequest,null);
  assert.equal(joined.fundraisers.length,1);
  assert.ok(joined.posts.some(p=>p.id===pid));
  await resident.file(image);
  assert.deepEqual((await owner.state()).joinRequests,[]);
  await resident('joinCommunity',details,409);
});

test('urgent review, decline reasons, reconsideration and permission records',async t=>{
  const c=await fixture(t), r=await c('resident'), h=await c('president');
  const {pid:id}=await r('post',{...draft,kind:'Issue',urgent:true});
  await h('approve',{id,...decision});
  assert.equal((await r.post(id)).status,'Approved');
  const {pid}=await r('post',{...draft,kind:'Permission'});
  await h('reject',{id:pid,note:''},400);
  await h('reject',{id:pid,note:'Another event is booked.'});
  await r('reopen',{id:pid,note:'We can use the next day.'});
  await r('vote',{id:pid,value:1});
  await h('approve',{id:pid,...decision});
  assert.equal((await r.post(pid)).status,'Granted');
  assert.equal((await r.post(pid)).history.length,4);
});
test('pre-existing and new completion records survive disputes, repeated work and restarts',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'lokavaaz-records-'));
  const file=join(dir,'test.sqlite');
  const c=await fixture(t,file);
  const resident=await c('resident'),head=await c('president'),guest=await c();
  const old=(await resident.post(10)).records;
  assert.equal(old.length,1);
  assert.equal(old[0].status,'Verified');
  assert.equal(old[0].budget,3200);
  assert.equal(old[0].cost,null);
  const id=6;
  await head('progress',{id,progress:88,note:'Inspection pending.'});
  assert.deepEqual((await resident.post(id)).records,[]);
  await head('progress',{id,...proof,cost:-2},400);
  assert.deepEqual((await resident.post(id)).records,[]);
  await head('progress',{id,...proof,cost:130000,image:photo});
  const first=(await resident.post(id)).records[0];
  assert.equal(first.status,'Awaiting verification');
  assert.equal(first.cost,130000);
  assert.ok(first.completion.image);
  await resident('verify',{id,note:'All lights are on.'});
  await resident('dispute',{id,note:'Two lights have failed.'});
  await head('progress',{id,...proof,cost:0});
  await resident('verify',{id,note:'New fittings checked.'});
  assert.equal(await guest.post(id),undefined);
  const records=(await resident.post(id)).records;
  assert.deepEqual(records.map(r=>r.status),['Verified','Reopened']);
  assert.equal(records[1].verification.note,'All lights are on.');
  assert.equal(records[1].reopened.note,'Two lights have failed.');
  assert.equal(records[1].event,first.event);
  assert.equal(records[0].cost,0);
  await c.stop();
  const restarted=await fixture(t,file);
  const again=await restarted('resident');
  assert.deepEqual((await again.post(10)).records,old);
  assert.deepEqual((await again.post(id)).records,records);
  await restarted.stop();
  rmSync(dir,{recursive:true,force:true});
});

test('feed shows the original post, photo and participation without a separate reader',async t=>{
  const c=await fixture(t), resident=await c('resident'), neighbor=await c('neighbor'), guest=await c();
  const {user,society,posts}=await resident.state();
  const layout=feedLayout({page:'feed',title:'Community feed',user,society,tabs:'',projects:[],records:[],q:''});
  assert.match(layout,/id="feedCards"/);
  assert.doesNotMatch(layout,/id="conversation"|class="inbox"/);
  for(const key of ['Issue','Proposal','Is it just me?'])assert.ok(layout.includes(`data-action="new:${key}"`));
  assert.match(layout,/data-action="fundNew"/);
  assert.match(feedControls('feed','Issue','Newest'),/data-action="kind:Issue" aria-pressed="true"/);
  for(const [id,name] of [[1,'park'],[2,'water'],[11,'road']]){
    const p=posts.find(r=>r.id===id);
    const view=feedPost(p,{user,work:p.publicId?posts.find(r=>r.id===p.publicId):p});
    assert.ok(view.includes(`/photos/${name}.jpg`));
    assert.ok(view.includes(p.title)&&view.includes(p.body));
  }
  const body='Water near the <gate> & stairs. Please check the pipe.';
  const {pid:id}=await resident('post',{...draft,kind:'Issue',body,image:photo});
  const p=await neighbor.post(id);
  const card=feedPost(p,{user});
  assert.match(card,/&lt;gate&gt; &amp; stairs/);
  assert.ok(card.includes(`/file/${p.image}`));
  assert.ok(card.includes(`data-action="vote:${id}:1"`));
  assert.ok(card.includes(`data-action="comment:${id}"`));
  assert.equal(await guest.post(id),undefined);
  await guest.file(p.image,404);
  await neighbor('vote',{id,value:-1});
  await neighbor('vote',{id,value:1});
  await neighbor('save',{id,save:true});
  await neighbor('comment',{id,body:'I can help.'});
  await resident('comment',{id,body:'Thank you!'});
  const state=await neighbor.state();
  const updated=state.posts.find(r=>r.id===id);
  const view=feedPost(updated,{user:state.user,expanded:true,draft:'<my draft>'});
  assert.match(view,/1 support/);
  assert.match(view,/0 oppose/);
  assert.match(view,/2 comments|Hide comments/);
  assert.match(view,/I can help\./);
  assert.match(view,/Thank you!/);
  assert.ok(view.includes(`id="comment-${id}"`));
  assert.match(view,/&lt;my draft&gt;/);
  assert.ok(view.includes(`data-action="save:${id}" title="Remove saved update tracking"`));
  assert.ok(view.includes(`data-action="vote:${id}:1" aria-pressed="true"`));
  assert.doesNotMatch(feedPost(posts.find(r=>r.id===3),{user}),/data-action="vote:/);
  assert.match(feedPost(posts.find(r=>r.id===10),{user}),/data-action="record:/);
});

test('text size offers five ordered choices with a single selected value',()=>{
  assert.deepEqual(textSizes.map(x=>x.percent),[90,100,110,120,135]);
  assert.equal(normalizeTextSize(null),'standard');
  assert.equal(normalizeTextSize('large'),'large');
  assert.equal(normalizeTextSize('invalid'),'standard');
  for(const size of textSizes){
    const html=textSizeChoices(size.id);
    assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1);
    assert.equal((html.match(/aria-pressed="false"/g)||[]).length,4);
    assert.equal((html.match(/class="textSizeDot"/g)||[]).length,5);
    assert.match(html,/aria-label="Extra large text \(135%\)"/);
    assert.match(html,new RegExp('data-action="textSize:'+size.id+'" aria-pressed="true"'));
  }
});

test('all feed scripts, styles and sample images are available from the local server',async t=>{
  const c=await fixture(t);
  for(const file of ['app.js','ui.mjs','feed.mjs','style.css','feed.css']){
    const res=await c.asset('/'+file);
    assert.equal(res.status,200);
    assert.ok(res.headers.get('content-type').startsWith(file.endsWith('.css')?'text/css':'text/javascript'));
    assert.ok((await res.text()).length>1000);
  }
  const html=await (await c.asset('/')).text();
  assert.match(html,/href="\/feed.css"/);
  for(const name of ['park','road','water','faces']){
    const res=await c.asset(`/photos/${name}.jpg`);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('content-type'),'image/jpeg');
    const bytes=Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.readUInt16BE(0),0xffd8);
    assert.equal(bytes.readUInt16BE(bytes.length-2),0xffd9);
  }
});

test('local reports separate sessions from registrations and exclude secrets',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'lokavaaz-viewer-'));
  const file=join(dir,'test.sqlite');
  const c=await fixture(t,file);
  try{
    const a=await c(), b=await c('resident');
    assert.equal(readReport(2,file).length,0);
    assert.equal(readReport(3,file).length,129);
    assert.equal(readReport(1,file)[0].Account,'Demo');
    await a('register',register('Maya'));
    const invite=(await a.state()).society.invite;
    const users=browse('users',file);
    assert.equal(users.rows[0].Name,'Maya');
    assert.equal(users.rows[0].Account,'Registered');
    assert.equal(users.list.length,10);
    for(const {name} of users.list){
      const table=browse(name,file);
      assert.ok(table.columns.length);
      assert.doesNotMatch(table.columns.join(' '),/token|password|hash|salt|invite|secret|content/i);
      assert.ok(!JSON.stringify(table).includes(invite));
    }
    assert.throws(()=>browse('users; DELETE FROM users',file),/Unknown table/);
    assert.equal(browse('sessions',file).rows.length,2);
    const sessions=readReport(1,file);
    assert.equal(sessions.length,2);
    const account=readReport(2,file)[0];
    assert.equal(account.Name,'Maya');
    assert.equal(account.Email,'Maya@example.test'.toLowerCase());
    assert.equal(account['Valid sessions'],1);
    assert.equal(readReport(1,file,Date.now()+8*86400000).length,0);
    for(let i=1;i<=7;i++){
      const rows=readReport(i,file);
      assert.ok(rows.length>0);
      for(const row of rows){
        assert.doesNotMatch(Object.keys(row).join(' '),/token|password|hash|salt|invite|secret/i);
        assert.ok(!Object.values(row).includes(invite));
      }
    }
    await a('logout',{});
    assert.equal(readReport(2,file)[0]['Valid sessions'],0);
    assert.equal(readReport(1,file).length,1);
    await b('logout',{});
    assert.deepEqual(readReport(1,file),[]);
    assert.throws(()=>readReport(8,file),/Choose/);
    assert.equal((await c.asset('/view-database.mjs')).status,404);
  }finally{
    await c.stop();
    rmSync(dir,{recursive:true,force:true});
  }
});
