import {textSizes,normalizeTextSize,textSizeChoices,icon,avatar,esc,money,stamp,ago,ref,typeIcons,kindClass,postPhoto,pic,btn,ib,empty,roleBadge,bar} from './ui.mjs';
import {feedLayout,feedPost,feedControls} from './feed.mjs';
import {areaUpdates,areaView,normalizeArea} from './area.mjs';

const $ = selector => document.querySelector(selector);
const shell = $('#app'), modal = $('#modal');
let introActive=false;
let data, user, society, local, civic, page='feed', q='', busy=false;
const get = id=>data.posts.find(p=>p.id===Number(id));
const official = p=>!p.sid && user?.role==='Official' && user.demo===p.demo;
const president = ()=>user?.role==='President';
const pendingJoin = ()=>data.joinRequest?.status==='pending';
const canJoin = ()=>user?.role==='Resident' && !user.demo && !society && !pendingJoin();
const canReviewJoins = ()=>president() && !user.demo && !!society;
const isTask = p=>['Approved','In progress','Awaiting verification','Verified'].includes(p.status);
const linked = p=>p.publicId?get(p.publicId):p;
const label = p=>p.publicId?'Public · '+label(linked(p)):p.status==='Open'?(p.urgent?'Urgent':p.requested?'Review requested':'Open for voting'):p.progress===null?'Reopened':p.status;
const kindLabel=v=>v==='Is it just me?'?'Is it only me?':v;
const options=(values,sel)=>values.map(v=>`<option value="${esc(v)}" ${v===sel?'selected':''}>${esc(kindLabel(v))}</option>`).join('');
let toastTimer;
function notify(text){
  $('#toast').textContent=text;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),3200);
}
async function api(action,body){
  const res=await fetch('/api/'+action,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const value=await res.json();
  if(!res.ok) throw new Error(value.error);
  return value;
}
async function load(){
  data=await api('state');
  user=data.user; society=data.society;
  local=data.posts.filter(p=>p.sid);
  civic=data.posts.filter(p=>!p.sid);
}

const compact=window.matchMedia('(max-width: 820px)');
const publicSpace=()=>['public','publicRecords'].includes(page);
const visitorPage=target=>['public','publicRecords','area'].includes(target);
const social=()=>['feed','saved','review'].includes(page);
const discussions=new Set();
const archive=()=>['records','publicRecords'].includes(page);
// Preserve preferences for returning residents after the rename.
for (const setting of ['size','visited']) {
  const oldValue=localStorage.getItem('chapter-'+setting);
  if(oldValue!==null && localStorage.getItem('lokavaaz-'+setting)===null) localStorage.setItem('lokavaaz-'+setting,oldValue);
}
let current=null, reading=false, textSize=normalizeTextSize(localStorage.getItem('lokavaaz-size')), selectedType='', sortMode='Newest';
let drafts=new Map();
let areaDays=7, areaFilter='all';
const requestedCity=(new URLSearchParams(location.search).get('city')||'').trim().slice(0,80);
let cityFilter=normalizeArea(requestedCity);
function selectedArea(){
  if(user)return data.area||{city:society?.city||'',locality:''};
  try{return JSON.parse(localStorage.getItem('lokavaaz-area')||'null')||{city:'',locality:''};}
  catch{return {city:'',locality:''};}
}
function editArea(){
  const a=selectedArea();
  show('Choose your area',form('area',
    '<p>Choose a city and optionally a ward or neighbourhood. Your location is entered manually.</p>'+
    input('city','City','text',a.city,'required minlength="2" maxlength="60" placeholder="e.g. Bengaluru"')+
    input('locality','Ward or neighbourhood (optional)','text',a.locality,'maxlength="100" placeholder="e.g. Ward 18"')+
    '<p>Signed-in accounts remember this choice across devices. Visitors remember it on this device.</p>',
    'Save area'));
}
applyTextSize();
const titles={feed:'Colony feed',communities:'Your colony',projects:'Projects',records:'Records',saved:'Saved posts',review:'Review queue',public:'City board',publicRecords:'City records',area:'What’s new in your area',funds:'Community funds'};
function cityChoices(){
  const cities=new Map();
  if(normalizeArea(requestedCity))cities.set(normalizeArea(requestedCity),requestedCity);
  for(const p of civic||[])if(p.public_city){
    const key=normalizeArea(p.public_city);
    if(key&&!cities.has(key))cities.set(key,p.public_city);
  }
  return [...cities].sort((a,b)=>a[1].localeCompare(b[1]));
}
function cityPicker(){
  const cities=cityChoices();
  if(cityFilter&&!cities.some(([key])=>key===cityFilter))cityFilter='';
  return `<label class="cityPicker">City <select id="cityPicker" aria-label="Filter public reports by city">
    <option value="">All cities</option>${cities.map(([key,name])=>`<option value="${esc(key)}" ${key===cityFilter?'selected':''}>${esc(name)}</option>`).join('')}
  </select></label>`;
}
const lookup=(id)=>data.posts.find(p=>p.publicId===id);
const recordNo=r=>'WR-'+String(r.event).padStart(4,'0');
const shortTime=s=>new Date(s).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'});
const dayLabel=s=>new Date(s).toDateString()===new Date().toDateString()?'Today':stamp(s,false);
const statusText=p=>linked(p).status==='Verified'?'Completed':label(p);
function entries(){
  let list=publicSpace()?civic:local;
  if(publicSpace()&&cityFilter)list=list.filter(p=>normalizeArea(p.public_city)===cityFilter);
  if(page==='saved')list=list.filter(p=>p.saved);
  if(page==='projects')list=list.filter(p=>linked(p).status!=='Verified'&&(isTask(p)||p.publicId));
  if(page==='review')list=list.filter(p=>p.status==='Open').sort((a,b)=>b.urgent*2+b.requested-a.urgent*2-a.requested);
  if(page==='feed'&&selectedType)list=list.filter(p=>p.kind===selectedType);
  if(page==='projects')list=list.slice().sort((a,b)=>Number(linked(b).status==='Awaiting verification')-Number(linked(a).status==='Awaiting verification'));
  let items=archive()?list.flatMap(p=>{
    // Include a member's public referrals, without ever copying private fields into the public register.
    const work=linked(p);
    const rows=[...p.records,...(p.publicId?work.records:[])];
    return rows.map(r=>({p:get(r.pid),r,source:p, key:'r'+r.event}));
  }).sort((a,b)=>b.r.event-a.r.event):list.map(p=>({p,key:'p'+p.id}));
  if(archive()&&selectedType)items=items.filter(i=>i.r.status===selectedType);
  if(sortMode==='Most supported')items.sort((a,b)=>b.p.up-a.p.up);
  if(sortMode==='Recently updated')items.sort((a,b)=>b.p.updated.localeCompare(a.p.updated));
  const search=q.toLowerCase().trim();
  if(!search)return items;
  return items.filter(({p,r,source})=>[
    p.title,p.topic,p.body,p.kind,p.name,p.location,ref(p),statusText(p),source?.title,
    ...(r?[recordNo(r),stamp(r.completion.stamp,false),r.completion.actor,r.completion.note,r.verification?.actor,r.reopened?.note,r.status,r.cost]:
    [...p.history.map(h=>h.note),...p.comments.map(c=>c.body)])
  ].join(' ').toLowerCase().includes(search));
}
function activity(list=publicSpace()?civic:local){
  return list.flatMap(p=>p.history.map(h=>({...h,p}))).sort((a,b)=>b.stamp.localeCompare(a.stamp));
}
function syncTabs(){
  const nav=$('.bottomTabs nav');
  const group=society?[
    ['feed','home','Colony'],['public','public','City'],['projects','projects','Projects'],['records','records','Records']
  ]:[['feed','home','Colony'],['public','public','City'],['projects','projects','Projects'],['records','records','Records']];
  const signature=society?'colony':'visitor';
  if(nav.dataset.group!==signature){
    nav.innerHTML=group.map(([key,ic,text])=>btn('go:'+key,icon(ic,23)+text,'',`data-tab="${key}"`)).join('')+
      btn('more',icon('menu',23)+'More','','data-tab="more"');
    nav.dataset.group=signature;
  }
  for(const button of nav.querySelectorAll('[data-tab]')){
    const key=button.dataset.tab;
    const target=key==='feed'&&!society?'communities':key==='records'?(publicSpace()||!society?'publicRecords':'records'):key;
    const active=key==='more'?['review','saved','area','funds'].includes(page):page===target;
    button.classList.toggle('active',active);
    if(active&&key!=='more')button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
    if(key==='records'||key==='feed')button.dataset.action='go:'+target;
  }
}
function mountPage(html){
  let content=$('#appContent');
  if(!content){
    shell.innerHTML='<div id="appContent"></div><div class="bottomTabs"><nav aria-label="Main navigation"></nav></div>';
    content=$('#appContent');
  }
  content.innerHTML=html;
  syncTabs();
}
function more(){
  const item=(action,ic,text)=>btn(action,icon(ic,22)+`<span>${text}</span>`+icon('right',18),'role');
  show('More',`<div class="more-list">
    ${data.isAdmin?item('adminPortal','lock','Admin portal'):''}
    ${item('cities','search','Find your city')}
    ${item('go:area','pin','What’s new in your area')}
    ${society?'':pendingJoin()?item('go:communities','clock','View join request'):item('auth:create','building','Add community')}
    ${canReviewJoins()?item('joinRequests','users',`Join requests (${data.joinRequests.length})`):''}
    ${society?item('society','building',esc(society.name))+item('go:funds','report','Community funds')+(president()?item('go:review','medal','Waiting for approval'):'')+
      item('go:saved','saved','Saved posts')+item('history','clock','Colony timeline')+item('report','report','Term report')+
      item(publicSpace()?'go:feed':'go:public',publicSpace()?'home':'public',publicSpace()?'My colony':'City board') : ''}
    ${item('size','text','Text size: '+textSizeLabel())}${item('account','users',user?'Your account':'Sign in')}${exitButton()}</div>`);
}
function signInGate(){
  shell.classList.remove('social','reading');
  shell.innerHTML=`<main class="authGate" aria-label="Sign in to Lokavaaz">
    <section class="authCard">
      <div class="authBrand"><img src="/mark.svg" width="52" height="52" alt=""><h1>Lokavaaz</h1></div>
      <p class="authSub">Sign in to access your private colony.</p>
      ${data.googleEnabled?googleButton()+'<div class="authDivider"><span>or sign in with email</span></div>':''}
      <form data-form="login">
        ${input('email','Email','email','','required maxlength="180" autocomplete="username" placeholder="you@example.com"')}
        ${input('password','Password','password','','required minlength="8" maxlength="128" autocomplete="current-password" placeholder="8+ characters"')}
        <div class="error" role="alert"></div>
        <button class="primary wide">Sign in</button>
      </form>
      <div class="authLinks">New here? ${btn('auth:resident','Create account','link')}</div>
      ${btn('go:public',icon('public',18)+' Browse City board','link wide')}
    </section>
  </main>`;
  mountGoogleButton(shell);
}
function showIntro(){
  if(introActive)return;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  introActive=true;
  const mobile=window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-width: 1024px)').matches;
  const videoUrl=mobile?'/lokavaaz-splash-mobile.mp4':'/lokavaaz-splash-wide.mp4';
  document.body.insertAdjacentHTML('beforeend',`<section class="introSplash" aria-label="Lokavaaz introduction">
    <video class="introVideo" src="${videoUrl}" autoplay muted playsinline preload="auto" aria-hidden="true"></video>
    <button type="button" class="introPlay" hidden>Play intro</button>
    <div class="introControls">
      <button type="button" class="introSkip">Skip intro <span aria-hidden="true">→</span></button></div>
  </section>`);
  const overlay=document.querySelector('.introSplash');
  const video=overlay.querySelector('video');
  const play=overlay.querySelector('.introPlay');
  shell.inert=true;
  let timer=setTimeout(finish,10000);
  function finish(){
    if(!introActive)return;
    introActive=false;
    clearTimeout(timer);
    video.pause();
    shell.inert=false;
    overlay.inert=true;
    overlay.classList.add('leaving');
    setTimeout(()=>overlay.remove(),300);
  }
  video.addEventListener('playing',()=>{
    clearTimeout(timer);
    timer=setTimeout(finish,Number.isFinite(video.duration)?video.duration*1000+6000:30000);
    play.hidden=true;
  });
  video.addEventListener('ended',finish,{once:true});
  video.addEventListener('error',finish,{once:true});
  overlay.querySelector('.introSkip').addEventListener('click',finish);
  const tryPlay=()=>video.play().catch(error=>{
    if(error.name==='NotAllowedError'){clearTimeout(timer);play.hidden=false;return;}
    finish();
  });
  play.addEventListener('click',()=>{play.hidden=true;void tryPlay();});
  void tryPlay();
}
function colonyAddress(colony){
  return esc([colony.address,colony.city,colony.postal_code].filter(Boolean).join(', '));
}
function colonyWelcome(){
  const request=data.joinRequest;
  const city=btn('go:public',icon('public',20)+' Browse City board','link');
  if(pendingJoin())return `<h1>Request pending</h1>
    <p><b>${esc(request.name)}</b><br>${colonyAddress(request)}</p>
    <div class="notice">${icon('clock',21)}<span>${esc(request.resident_name)} · House / flat ${esc(request.house_no)}<br>Sent ${stamp(request.requested_at)}</span></div>
    <p>The community president needs to approve your request before you can see the private colony feed and projects.</p>
    <div class="actions">${city}${btn('cancelJoinRequest:'+request.id,'Cancel request','secondary')}</div>`;
  return `<h1>${page==='projects'?'Colony projects':'Your colony'}</h1>
    ${request?.status==='declined'?`<p role="status"><b>${esc(request.name)} declined your request.</b> Check your details with the president before trying again.</p>`:''}
    <p>Create a community or use an invitation code to request access. The community president reviews each request.</p>
    <div class="actions">${btn('auth:create',icon('plus',20)+' Add community','primary')}
    ${canJoin()?btn('auth:join','Join with code','secondary'):''}</div>
    <h3>Colony activity</h3><p>Once you have a colony, you can share issues, proposals and “Is it only me?” posts.</p>
    ${city}`;
}
function render(){
  if(!user&&!visitorPage(page)){ signInGate(); return; }
  if(society&&page==='communities')page='feed';
  if(!society&&!publicSpace()&&!['area','communities','projects'].includes(page))page='communities';
  const unread=data.notifications.filter(n=>!n.read).length;
  const sub=publicSpace()?'Public city reports':society?`${society.members} members · Colony`:'Local bulletin';
  const header=`<header>
    ${btn(society?'go:feed':'go:public','<img src="/mark.svg" width="38" height="38" alt=""> <span>Lokavaaz</span>','brand','aria-label="Lokavaaz home"')}
    ${btn(!society?'go:communities':publicSpace()?'more':'society',`<span>${esc(publicSpace()?'City board':society?.name||'Your colony')}<small>${sub}</small></span>`+icon('down',17),'location')}
    <div class="topright">
      <div class="textSizeControl">${btn('size','<b>Aa</b> <span>Text size</span>','size','aria-controls="textSizeChoices" aria-expanded="false" aria-label="Text size: '+textSizeLabel()+'"')}<div id="textSizeChoices" class="textSizeChoices" role="group" aria-label="Text size" hidden>${textSizeChoices(textSize)}</div></div>
      ${btn('alerts',icon('bell',21)+(unread?`<span class="alertCount" aria-hidden="true">${unread>99?'99+':unread}</span>`:''),'icon alertButton',`aria-label="${unread} unread saved post updates" title="Saved post updates"`)}
      ${btn('account',avatar(user,40)+`<span>${esc(user?.name||'Sign in')}<small>${user?.role||'Public visitor'}</small></span>`+icon('down',16),'profile','aria-label="Account and demo roles"')}
    </div></header>`;
  shell.classList.toggle('social',social());
  if(page==='communities'||(page==='projects'&&!society)){
    mountPage(header+`<main class="communityWelcome"><section class="paper">${colonyWelcome()}</section></main>`);
    return;
  }
  if(page==='area'){
    const area=selectedArea();
    const updates=areaUpdates(data.posts,society,area,areaDays);
    mountPage(header+areaView({area,society,updates,days:areaDays,filter:areaFilter}));
    return;
  }
  if(page==='funds'){
    mountPage(header+fundPage());
    return;
  }
  if(social()){
    reading=false;
    shell.classList.remove('reading');
    const projects=local.filter(p=>linked(p).status!=='Verified'&&(isTask(p)||p.publicId))
      .map(p=>({p,work:linked(p)})).sort((a,b)=>b.work.updated.localeCompare(a.work.updated));
    const records=local.flatMap(p=>linked(p).records).sort((a,b)=>b.event-a.event);
    const nearby=areaUpdates(data.posts,society,selectedArea(),7);
    const publicCount=nearby.filter(x=>!x.privatePost).length;
    const areaPreview=selectedArea().city?`${selectedArea().city} · ${publicCount} public reports · ${nearby.length-publicCount} society updates this week`:'';
    mountPage(header+feedLayout({page,title:titles[page],user,society,projects,records,q,areaPreview,
      joinCount:canReviewJoins()?data.joinRequests.length:0,
      fundCards:(data.fundraisers||[]).map(fundCard).join('')}));
    draw();
    return;
  }
  mountPage(header+`<main class="workspace"><aside class="inbox">
      <div class="tools"><label class="search">${icon('search',21)}<input id="query" type="search" placeholder="Search ${titles[page].toLowerCase()}" aria-label="Search ${titles[page].toLowerCase()}" value="${esc(q)}"></label>
      ${btn('filter',icon('tune',22),'icon '+(selectedType||sortMode!=='Newest'?'active':''),'aria-label="Filter and sort" title="Filter and sort"')}</div>
      ${selectedType||sortMode!=='Newest'?btn('clear',(selectedType||sortMode)+icon('close',16),'selection'):''}
      ${archive()?'<p class="guide">Completed work, including reports waiting for a resident to confirm.</p>':''}
      ${publicSpace()?btn('cities',icon('search',18)+' Find your city or create a profile','link wide')+cityPicker():''}
      ${publicSpace()?'<p class="guide">City reports are public. No government agency is connected.</p>':''}
      ${publicSpace()?btn('go:area',icon('pin',18)+' What’s new in your area','link'):''}
      ${publicSpace()&&user&&!society?(pendingJoin()?btn('go:communities','View join request','link'):btn('auth:create',icon('plus',18)+' Add community','link')):''}
      <div id="list"></div>
      ${publicSpace()?(!user?btn('go:communities','Sign in or join','primary compose'):''):btn('new',icon('plus',23)+'New post','primary compose')}
    </aside><section id="conversation"></section></main>`);
  draw();
}

function postMarkup(p){
  return feedPost(p,{user,work:linked(p),status:statusText(p),expanded:discussions.has(p.id),draft:drafts.get(p.id)});
}
function drawFeed(items){
  if($('#feedFunds'))$('#feedFunds').hidden=!!(q||selectedType);
  $('#feedControls').innerHTML=feedControls(page,selectedType,sortMode);
  const cards=$('#feedCards');
  if(items.length){
    cards.innerHTML=items.map(({p})=>postMarkup(p)).join('');
  }else{
    const filtered=q||selectedType;
    cards.innerHTML=empty(filtered?'No matching posts':page==='saved'?'No saved posts':page==='review'?'Nothing waiting for review':'Start a conversation',
      filtered?'Try another search or filter.':page==='saved'?'Select the bookmark on a post to find it here.':page==='review'?'New requests from residents will appear here.':'Share news, report an issue or propose an idea.')+
      (filtered?btn('clear','Show all posts','secondary'):'');
  }
}
function updateCard(id){
  const post=$('#post-'+id);
  if(!post)return;
  // Keep the loaded attachment in place when a vote or comment changes.
  const template=document.createElement('template');
  template.innerHTML=postMarkup(get(id));
  const next=template.content.firstElementChild;
  const image=post.querySelector('.photoLink');
  if(image)next.querySelector('.photoLink')?.replaceWith(image);
  post.replaceWith(next);
}
function showPost(key){
  const post=$('#post-'+Number(key.slice(1)));
  if(!post)return;
  post.focus({preventScroll:true});
  post.scrollIntoView({block:'start'});
}
function showComments(id,write=false){
  const already=discussions.has(id);
  if(!already||write)discussions.add(id);else discussions.delete(id);
  if(!already||!write)updateCard(id);
  if(write){
    const field=$('#comment-'+id);
    field.focus({preventScroll:true});
    field.scrollIntoView({block:'nearest'});
  }else{
    $(`[data-action="comments:${id}"]`).focus({preventScroll:true});
  }
}
function postOptions(id){
  const p=get(id),work=linked(p),rec=work.records[0];
  show('Post details',`<h2>${esc(p.title)}</h2>
    <p>${esc(statusText(p))} · ${esc(p.topic)} · ${stamp(p.created)}</p>
    ${jobActions(p)}
    ${rec?btn('record:'+rec.event,icon('records')+'View completed work','role'):''}
    ${p.publicId?btn('open:'+work.id,icon('public')+'View public case '+ref(work),'role'):''}
    ${btn('log:'+p.id,icon('clock')+'Post history','role')}
    ${btn('save:'+id,icon('saved',20,!!p.saved)+(p.saved?'Remove from saved posts':'Save this post'),'role')}`);
}
function draw(){
  const items=entries();
  if(social())return drawFeed(items);
  const item=items.find(i=>i.key===current)||items[0];
  current=item?.key??null;
  if(!item)reading=false;
  shell.classList.toggle('reading',reading);
  $('#list').innerHTML=items.map(i=>listRow(i,i.key===current)).join('')||
    empty(q||selectedType?'No matches':archive()?'No completed work yet':page==='projects'?'No active projects':page==='saved'?'No saved posts':'Nothing here yet',
      q||selectedType?'Try another search or clear the filter.':archive()?'When work reaches 100%, it appears here automatically.':page==='projects'?'Approved work appears here. Find completed work in Records.':'New items will appear here.');
  $('#conversation').innerHTML=item?(item.r?recordView(item):conversation(item.p)):
    `<div class="blank">${icon(archive()?'records':'chat',54)}<h2>${titles[page]}</h2>${!publicSpace()&&!archive()?btn('new','Start a new post','primary'):''}</div>`;
}
function listRow({p,r,key},active){
  const lead = r?`<span class="tile ${r.status==='Verified'?'green':'amber'}">${icon(r.status==='Verified'?'medal':'records',25)}</span>`:
    !p.sid?`<span class="tile">${icon('public',24)}</span>`:avatar(p,48);
  const name=r?recordNo(r):p.sid?p.name:ref(p);
  const status=r?r.status:page==='projects'||!p.sid?statusText(p):p.kind;
  const preview=r?esc(r.title):esc(p.title);
  const date=r?stamp(r.completion.stamp,false):ago(p.created);
  const caption=r?'':!p.sid?' · '+esc(p.topic):page==='projects'?(linked(p).progress!=null?' · '+linked(p).progress+'%':''):
    p.urgent&&p.status==='Open'?' · Urgent':p.requested&&p.status==='Open'?' · Review requested':p.comments.length?` · ${p.comments.length} ${p.comments.length===1?'reply':'replies'}`:'';
  return btn('select:'+key,`${lead}<div class="preview"><div class="row"><b>${esc(name)}</b><time>${date}</time></div><div class="subject">${preview}</div>
    <div class="caption"><span class="${r?(r.status==='Reopened'?'Issue':''):kindClass(p.kind)}">${icon(r?(r.status==='Verified'?'check':r.status==='Reopened'?'issue':'clock'):typeIcons[p.kind],16)}${esc(kindLabel(status))}</span>${caption}</div></div>`,
    'listrow '+(active?'active':''),active?'aria-current="true"':'');
}
function topLine(p,record=false){
  const profile=record?`<span class="tile">${icon('records',24)}</span>`:p.sid?avatar(p,43):`<span class="tile">${icon('public',23)}</span>`;
  const title=record?'Completed work':p.sid?p.name:ref(p);
  return `<div class="threadHead">${ib('back','left','Back to list','back')}${profile}
  <div class="threadName"><b>${esc(title)}</b>${!record&&p.role==='President'?roleBadge(p.role):''}
   <small>${record?recordNo(record):esc(p.sid?kindLabel(p.kind)+' · '+p.topic:p.topic+' · '+p.location)}</small></div>
    ${record?btn('print',icon('report',20)+'<span>Print</span>','headAction','aria-label="Print or save as PDF"'):
      `${p.sid?btn('save:'+p.id,icon('saved',21,!!p.saved)+`<span>${p.saved?'Saved':'Save'}</span>`,'headAction '+(p.saved?'selected':''),`aria-label="Save post" aria-pressed="${!!p.saved}"`):''}
      ${btn('log:'+p.id,icon('clock',21)+'<span>History</span>','headAction','aria-label="View history"')}`}</div>`;
}
function voting(p){
  const isJustMe=p.kind==='Is it just me?';
  const voteButton=(value,ico,title,n)=>btn(`vote:${p.id}:${value}`,icon(ico,21)+title+` <b>${n}</b>`,p.vote===value?'chosen':'',`aria-pressed="${p.vote===value}"`);
  return `<div class="votes">${voteButton(1,'upvote',isJustMe?'Me too':'Support',p.up)}${voteButton(-1,'downvote',isJustMe?'Just you':'Oppose',p.down)}</div>`;
}
function jobActions(p){
  const pub=!p.sid, canVerify=user?.role==='Resident' && (!pub||lookup(p.id));
  const action=(name,text,style='secondary')=>btn('act:'+name+':'+p.id,text,style);
  const a=[];
  if(!pub && p.status==='Open' && president())a.push(action('approve',p.kind==='Permission'?'Grant permission':'Approve project','primary'),action('reject','Decline'));
  if(!pub && p.status==='Open' && !p.requested && !president())a.push(action('request','Ask president to escalate'));
  if(!pub && p.status==='Declined')a.push(action('reopen','Request reconsideration'));
  if(!pub && president() && ['Approved','In progress','Open'].includes(p.status))a.push(action('escalate','Refer to government'));
  if((!pub&&president()&&['Approved','In progress'].includes(p.status))||(official(p)&&['Submitted','In progress'].includes(p.status)))a.push(action('progress','Update progress'),action('complete','Mark complete','primary'));
  if(canVerify&&p.status==='Awaiting verification')a.push(action('verify','Confirm completed work','primary'));
  if(canVerify&&['Verified','Awaiting verification'].includes(p.status))a.push(action('dispute','Report a problem'));
  if(!pub&&president()||official(p))a.push(action('note','Add record note'));
  return a.length?`<div class="actions">${a.join('')}</div>`:'';
}
function conversation(p){
  const work=linked(p), pub=!p.sid, open=p.status==='Open', rec=work.records[0];
  const approval=p.history.find(h=>h.action.startsWith('Approved by'));
  const important=p.history.find(h=>h.action!=='Completion submitted'&&h.note!==p.body);
  const update=important&&p.history.length>1;
  return `${topLine(p)}
    <div class="stream" id="scroll" tabindex="-1" aria-label="Conversation">
    <div class="channel"><div class="day">${dayLabel(p.created)}</div>
    <article class="message mainPost">
    <div class="row"><span class="category ${kindClass(p.kind)}">${icon(typeIcons[p.kind],18)}${esc(kindLabel(p.kind))}</span><time>${shortTime(p.created)}</time></div>
    <h1>${esc(p.title)}</h1>
    <p>${esc(p.body)}</p>
    ${postPhoto(p)?btn('image:'+postPhoto(p),pic(postPhoto(p)),'imageBtn'):''}
    ${p.budget!=null||p.due?`<div class="facts">${p.budget!=null?`<span>${approval?'Budget':'Estimate'} <b>${money(p.budget)}</b></span>`:''}${p.due?`<span>${p.kind==='Event'?'Event':p.kind==='Permission'?'Until':'Target'} <b>${stamp(p.due,false)}</b></span>`:''}</div>`:''}
    ${open?voting(p):p.status==='Published'?'':`<div class="row progressRow"><b>${esc(statusText(p))}</b>${isTask(work)&&work.progress!==null?`<span>${work.progress}%</span>`:''}</div>${isTask(work)&&work.progress!==null?bar(work.progress):''}`}
    ${pub?`<div class="guide">${p.demo?'Demo · ':''}Public complaint · ${esc(p.location)}</div>`:''}
    ${update?`<div class="latest"><b>${esc(important.action)}</b><p>${esc(important.note)}</p></div>`:''}
    ${rec?btn('record:'+rec.event,icon('records')+'View completed work in Records'+icon('right',18),'wide link'):''}
    ${p.publicId?btn('open:'+work.id,icon('public')+'Public case '+ref(work)+icon('right',18),'wide link'):''}
    ${pub&&lookup(p.id)?btn('open:'+lookup(p.id).id,icon('lock',16)+'View original society post','wide link'):''}
    </article>
    ${jobActions(p)}
    ${p.comments.length?`<div class="day">${p.comments.length} ${p.comments.length===1?'reply':'replies'}</div>`:''}
    ${p.comments.map(c=>`<div class="reply ${c.author===user?.id?'mine':''}">${avatar(c,34)}<div class="message"><div class="row"><b>${c.author===user?.id?'You':esc(c.name)}${c.role==='President'?roleBadge(c.role):''}</b><time title="${stamp(c.created)}">${dayLabel(c.created)==='Today'?'':dayLabel(c.created)+' · '}${shortTime(c.created)}</time></div><p>${esc(c.body)}</p></div></div>`).join('')}
    </div></div>
    ${pub?'':`<form class="replyBox" data-form="comment" data-id="${p.id}"><textarea name="body" id="comment" rows="1" maxlength="1200" aria-label="Reply" required placeholder="Write a reply…">${esc(drafts.get(p.id)||'')}</textarea><button class="primary" aria-label="Send reply">${icon('send',21)}<span>Send</span></button></form>`}`;
}
function recordView({p,r,source}){
  const personal=source.sid&&source.id!==p.id;
  const c=r.completion, v=r.verification, d=r.reopened;
  const field=(key,value)=>`<div><dt>${key}</dt><dd>${esc(value??'Not entered')}</dd></div>`;
  const row=(title,h)=>!h?'':`<section><h3>${title}</h3><small>${esc(h.actor)} · ${stamp(h.stamp)}</small><p>${esc(h.note)}</p>
    ${h.image?btn('image:'+h.image,pic(h.image,'evidence'),'imageBtn'):''}</section>`;
  return `${topLine(p,r)}<div class="stream recordStream" id="scroll" tabindex="-1" aria-label="Work record"><article class="record">
    <div class="row"><b class="category">${icon('records',20)} ${recordNo(r)}</b><span class="badge ${d?'red':v?'green':'amber'}">${esc(r.status)}</span></div>
    <h1>${esc(r.title)}</h1><p>${esc(p.sid?society.name:p.location)} · ${esc(p.topic)} · ${ref(p)}</p>
    ${personal?`<p>${icon('lock',15)} Linked to ${esc(source.title)}</p>`:''}
    <dl>${field('Reported complete',stamp(c.stamp,false))}${field('Reported by',c.actor)}
      ${field('Approved budget',r.budget==null?null:money(r.budget))}${field('Reported final cost',r.cost==null?null:money(r.cost))}
      ${r.due?field('Target date',stamp(r.due,false)):''}${v?field('Confirmed on',stamp(v.stamp,false)):''}</dl>
    ${row('Completion evidence',c)}${row('Resident confirmation',v)}${row('Problem reported again',d)}
    ${!d&&!v?'<p>A resident still needs to check this work.</p>':''}
    ${r.event===p.records[0].event&&['Verified','Awaiting verification'].includes(p.status)?jobActions(p):''}
    <div class="actions">${btn('open:'+source.id,'View original post','secondary')}${btn('log:'+p.id,'Full history','secondary')}${btn('print','Print / Save PDF','primary')}</div>
  </article></div>`;
}
function show(title,html,large=false){
  modal.className=large?'large':'';
  modal.innerHTML=`<div class="modalhead"><h3 id="modal-title">${esc(title)}</h3>${ib('close','close','Close')}</div><div class="modalbody">${html}</div>`;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
  mountGoogleButton(modal);
}
function reportView(list){
  return `<div class="card panel">
    <h3>Activity by period</h3><p>Review decisions, approvals, progress and work verified by residents. Dates refer to recorded activity.</p>
    <div class="pair">${input('from','From','date')}${input('to','Through','date')}</div>
    <div id="reportList"></div>
    ${btn('print',icon('report')+'Print / Save PDF','primary')}</div>`;
}
function reportList(){
  const from=$('[name=from]').value, to=$('[name=to]').value;
  const events=activity(local).filter(h=>{
    const d=new Date(h.stamp).toLocaleDateString('sv-SE');
    return (!from||from<=d)&&(!to||d<=to);
  });
  $('#reportList').innerHTML=`<div class="metrics">${[['Decisions',/^(Approved|Declined|Granted)/],['Verified',/^Verified/],['Reopened',/^Reopened/]].map(([k,r])=>`<span><b>${events.filter(a=>r.test(a.action)).length}</b>${k}</span>`).join('')}</div><div class="history">${timeline(events)||'<p>No records in this period.</p>'}</div>`;
}
const input=(name,label,type='text',value='',other='')=>`<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${other}></label>`;
const area=(name,label,max=1500,placeholder='')=>`<label>${label}<textarea name="${name}" maxlength="${max}" placeholder="${esc(placeholder)}" required rows="4"></textarea></label>`;
const select=(name,label,values,sel)=>`<label>${label}<select name="${name}">${options(values,sel)}</select></label>`;
const attachment=()=>input('image','Add a photo (optional)','file','','accept="image/png,image/jpeg,image/webp"')+
  `<div class="uploadPreview" hidden><img alt="Photo preview">${btn('removePhoto',icon('close',17)+'Remove photo','link')}</div>`;
const costFields=(p={})=>`<div class="pair">${input('budget','Budget (₹) · optional','number',p.budget,'min="0" max="1000000000000"')}${input('due','Target / event date','date',p.due)}</div>`;
const forms={approve:'Approve',reject:'Decline',request:'Request escalation',verify:'Verify work',dispute:'Reopen issue',progress:'Update progress',reopen:'Request reconsideration',escalate:'Refer to government',note:'Add record note'};
function form(name,html,submit,id=''){
  return `<form data-form="${name}" data-id="${id}">${html}<div class="error" role="alert"></div><div class="buttons">${btn('close','Cancel','secondary')}<button class="primary">${submit}</button></div></form>`;
}
function fundTotal(f){return f.contributions.reduce((sum,c)=>sum+Number(c.amount),0);}
function fundCard(f,details=true){
  const total=fundTotal(f), pct=Math.min(100,Math.round(total/f.target*100));
  return `<article class="paper fundCard">
    <div class="row"><span class="postType">${icon('report',17)} Fund request</span><small>${stamp(f.created,false)}</small></div>
    <h3>${esc(f.title)}</h3><p>${esc(f.purpose)}</p>
    <small>Raised by ${esc(f.creator)}</small>
    <div class="row"><b>${money(total)} collected</b><span>of ${money(f.target)}</span></div>
    ${bar(pct)}
    ${details?btn('fundOpen:'+f.id,icon('users',18)+' View contributions ('+f.contributions.length+')','secondary'):''}
  </article>`;
}
function fundPage(){
  const funds=data.fundraisers||[];
  return `<main class="communityWelcome"><section class="fundPage">
    <div class="row"><h1>Community funds</h1>${btn('fundNew',icon('plus',20)+' Raise fund','primary')}</div>
    <p class="guide">Fund requests and recorded contributions are visible to this community.</p>
    ${funds.length?funds.map(fundCard).join(''):'<div class="paper fundCard"><h3>No fund requests yet</h3><p>Raise a fund with a concern and target amount to start a record.</p></div>'}
  </section></main>`;
}
function fundNew(){
  if(!society)return;
  show('Raise a community fund',form('fundCreate',
    '<p>Describe the concern and the amount needed for your community.</p>'+
    input('title','Fund name','text','','required minlength="4" maxlength="120"')+
    area('purpose','Concern / reason for fund',1500)+
    input('target','Target amount (₹)','number','','required min="1" max="1000000000000" step="1"'),
    'Raise fund'));
}
function fundOpen(id){
  const f=data.fundraisers?.find(f=>f.id===id);
  if(!f)return;
  const rows=f.contributions.map(c=>`<div class="fundPerson"><span>${esc(c.name)}<small>Recorded ${stamp(c.recorded,false)}</small></span><b>${money(c.amount)}</b></div>`).join('');
  show(f.title,`${fundCard(f,false)}<h3>People who paid</h3>
    ${rows||'<p>No payments have been recorded yet.</p>'}
    <div class="actions">${president()?btn('fundPay:'+id,'Record payment','primary'):''}
      <button type="button" class="secondary" disabled>QR payment · Coming later</button></div>`);
}
function fundPay(id){
  const members=data.fundMembers||[];
  const choices=members.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('');
  show('Record payment',form('fundContribute',
    '<p>Enter the total amount this member has paid. Saving replaces their previous total for this fund.</p>'+
    `<label>Community member<select name="uid" required><option value="">Choose a member</option>${choices}</select></label>`+
    input('amount','Total paid (₹)','number','','required min="1" max="1000000000000" step="1"'),
    'Save payment',id));
}
function act(action,id){
  const p=get(id);
  const done=action==='complete';
  if(done) action='progress';
  const title=done?'Mark work complete':forms[action];
  const notes={approve:'Approval reason and any conditions',reject:'Why was this declined?',request:'Why should the president escalate this?',reopen:'What should be reconsidered?',progress:'Progress notes or evidence of completion',dispute:'What still needs fixing?',verify:'How did you check the work?',note:'Add context or correct the record'};
  let html=`<div class="context">${esc(p.title)}</div>`;
  if(!p.sid) html+='<p>These notes and any photo will be public. Leave out personal information.</p>';
  if(action==='approve') html+=`<p>${p.urgent?'Urgent issues can proceed without voting.':'At least one resident must support this and support must exceed opposition.'} ${p.up} support · ${p.down} oppose</p>`+costFields(p);
  if(action==='progress'){
    html+=done?'<input type="hidden" name="progress" value="100">':input('progress','Completion percentage','number',p.progress,'required min="'+(p.progress??0)+'" max="100"');
    html+='<div id="costFields">'+input('cost','Final cost in ₹ (optional)','number','','min="0" max="1000000000000"')+'</div>'+attachment()+
      '<p>At 100%, a photo or a note of at least 20 characters is needed. A resident can then confirm the work in Records.</p>';
  }
  if(action==='escalate'){
    html+=`<div class="notice">Anyone can read this City report. Leave out private details. No agency will be contacted.</div>`+
      select('department','Responsible department',data.departments,p.topic==='Water'?'Water supply':null)+
      input('city','Public city','text',society.city,'required minlength="2" maxlength="60"')+
      input('location','General area or ward','text','','required minlength="2" maxlength="100"')+input('title','Public title','text','','required minlength="4" maxlength="120"')+
      area('body','Public summary',2000,'Omit names, phone numbers and private details.')+
      '<label class="check"><input type="checkbox" name="confirm" required>I reviewed these details for public access.</label>';
  } else html+=area('note',notes[action]);
  show(title,form(action,html,done?'Save in Records':action==='escalate'?'Publish complaint':title,id));
  if(action==='progress')showCost();
}
function showCost(){ $('#costFields').hidden=Number($('[name=progress]').value)!==100; }
function compose(source){
  const kind=data.types.includes(source)?source:page==='feed'&&selectedType?selectedType:'Update';
  const isJustMe=kind==='Is it just me?';
  show(isJustMe?'Is it only me?':'New post',form('post',`<div class="sub">${icon('lock',15)} Only members of ${esc(society.name)}</div>
    <div class="pair">${select('kind','Post type',data.types,kind)}
      ${select('topic','Topic',data.topics,'Community')}</div>
    ${input('title',isJustMe?'Your statement':'Title','text','','required minlength="4" maxlength="120" placeholder="'+(isJustMe?'e.g. Is anyone else getting low water pressure?':'What would you like to share?')+'"')}
    ${area('body','Description',3000,isJustMe?'Explain what you noticed in the colony so neighbours can vote "Me too" or "Just you"…':'Add the details your neighbours need…')}
    <label id="urgent" class="check" hidden><input type="checkbox" name="urgent">Urgent issue · request immediate review</label>
    ${attachment()}<details><summary>Add a budget or date</summary>${costFields()}</details>`,isJustMe?'Raise statement':'Publish post'));
  kindChange();
}
function kindChange(){ $('#urgent').hidden=$('[name=kind]').value!=='Issue'; }
const googleMark=`<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.4H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.2 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.2a12 12 0 0 0 0 10.8l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.2 6.6l4 3.1c1-2.9 3.6-4.9 6.8-4.9z"/></svg>`;
function googleButton(){
  if(data.googleWebClientId) return '<div class="googleIdentity"><span>Loading Google sign-in…</span></div>';
  if(data.googleEnabled) return `<a class="googleBtn" href="/auth/google">${googleMark}Continue with Google</a>`;
  return '';
}
let googleReady;
async function startGoogle(){
  if(!window.google?.accounts?.id){
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://accounts.google.com/gsi/client';
      script.async=true;
      script.onload=resolve;
      script.onerror=()=>{script.remove();reject(new Error('Google sign-in could not load.'));};
      document.head.append(script);
    });
  }
  const {nonce}=await api('googleStart',{});
  const identity=window.google.accounts.id;
  identity.initialize({client_id:data.googleWebClientId,nonce,auto_select:false,callback:async response=>{
    if(busy)return;
    busy=true;
    try{await sign('googleLogin',{credential:response.credential});}
    catch(error){fail(error);}
    finally{busy=false;}
  }});
  return identity;
}
async function mountGoogleButton(root){
  const slot=root.querySelector('.googleIdentity');
  if(!slot)return;
  try{
    const identity=await (googleReady??=startGoogle());
    if(!slot.isConnected)return;
    slot.replaceChildren();
    identity.renderButton(slot,{type:'standard',size:'large',theme:'outline',shape:'rectangular',
      text:'continue_with',width:Math.max(200,Math.min(400,Math.floor(slot.clientWidth)))});
  }catch{
    googleReady=undefined;
    slot.innerHTML='<button type="button" class="link">Retry Google sign-in</button>';
    slot.querySelector('button').onclick=()=>mountGoogleButton(root);
  }
}
function account(){
  if(!user){go('communities');return;}
  show('Your account',`<div class="line identity">${avatar(user,43)}<div><b>${esc(user.name)}</b><div class="sub">${esc(society?.name||(pendingJoin()?'Colony request pending':user.role))}</div></div></div>
  ${society && user?.house_no?`<p class="sub">Resident · ${esc(user.resident_name)}<br>House / flat no. · ${esc(user.house_no)}</p>`:''}
   ${data.isAdmin?btn('adminPortal',icon('lock')+'Admin portal','secondary wide'):''}
   <hr><h4>Your community</h4><div class="actions">
   ${society?btn('society','Community details','primary'):pendingJoin()?btn('go:communities','View join request','primary'):btn('auth:create','Add community','primary')}
   ${canJoin()?btn('auth:join','Join with code','secondary'):''}${exitButton()}
   ${data.officerEnabled?btn('auth:official','Officer registration','secondary'):''}</div>
   ${btn('logout','Sign out','link')}`);
}
function auth(mode){
  const label={resident:'Create account',create:'Add community',login:'Sign in',join:'Request to join',official:'Officer registration'}[mode];
  const req='required maxlength="60"';
  if((mode==='create'||mode==='join')&&(!user||user.demo)){
    show(label,`<p>Sign in first to ${mode==='join'?'join':'add'} a community.</p>
      <div class="actions">${btn('auth:login','Sign in','primary')}${btn('auth:resident','Create account','secondary')}</div>`);
    return;
  }
  if(mode==='join'){
    show(label,form('joinCommunity',
      '<p>The community president will review your name and house or flat number. Your registered email stays linked to your account.</p>'+
      input('invite','Invitation code','text','','required maxlength="120" autocomplete="off" autocapitalize="characters" spellcheck="false"')+
      input('name','Resident name','text',user.name,'required minlength="2" maxlength="60" autocomplete="name"')+
      input('house_no','House or flat number','text','','required maxlength="40" autocomplete="off" spellcheck="false" placeholder="e.g. B-204 or 12/A"'),'Send request'));
    return;
  }
  if(mode==='create'){
    show(label,form('createCommunity',
      input('society','Community name','text','','required minlength="2" maxlength="80"')+
      input('address','Colony address (street and locality)','text','','required minlength="3" maxlength="200" autocomplete="address-line1" placeholder="e.g. 12th Main Road, Indiranagar"')+
      '<div class="pair">'+input('city','City','text','','required minlength="2" maxlength="60" autocomplete="address-level2"')+
      input('postal_code','Postal code (PIN)','text','','required inputmode="numeric" autocomplete="postal-code" pattern="[1-9][0-9]{5}" maxlength="6" placeholder="e.g. 560038" title="Enter a six-digit Indian PIN code"')+'</div>',label));
    return;
  }
  show(label,`${mode==='login'&&data.googleEnabled?`<div class="googleWrap">${googleButton()}<div class="authDivider"><span>or use email</span></div></div>`:''}`+form(mode==='login'?'login':'register',`
    <input type="hidden" name="mode" value="${mode}">
    ${mode==='resident'?'<p>Create your own colony or request to join one after signing up.</p>'+input('name','Your name','text','','required minlength="2" maxlength="60" autocomplete="name"'):''}
    ${mode==='official'?input('invite','Officer registration key','password','','required')+input('name','Your full name','text','',req):''}
    ${input('email','Email','email','','required maxlength="180" autocomplete="username"')}
    ${input('password','Password · 8+ characters','password','','required minlength="8" maxlength="128" autocomplete="'+(mode==='login'?'current':'new')+'-password"')}
    ${mode==='resident'?'<p>This is a public trial. Use a unique password and avoid sensitive personal details. Trial data may be removed.</p>':''}`,label));
}
function exitButton(){
  if(!society||user?.demo||!['Resident','President'].includes(user?.role))return '';
  return btn('exitCommunity',president()?'Disband community':'Exit community','exitCommunity');
}
function confirmExit(){
  if(!exitButton())return;
  const disband=president();
  const label=disband?'Disband community':'Exit community';
  const warning=disband?
    '<p>This permanently closes the community for everyone. All members lose access, pending requests are cancelled and the invite code stops working.</p>'+
    '<p>Accounts stay active. The database keeps the member list, posts, comments, photos, votes, funds and work history in a private archive. Public City reports stay visible.</p>'+
    input('confirmation','Type DISBAND to confirm','text','','required pattern="DISBAND" autocomplete="off" spellcheck="false"'):
    '<p>You’ll lose access to private posts, projects and funds. Your votes on open items will be removed. Past contributions, posts and comments will stay in the community.</p>'+
    '<p>Your account stays active. To return, you’ll need approval again.</p>';
  show(label,form(disband?'disbandCommunity':'leaveCommunity',
    `<h2>${esc(society.name)}</h2><p>${colonyAddress(society)}</p>${warning}`,label,society.id));
  modal.querySelector('[data-action="close"]').focus();
}
function info(){
  show(society.name,`<div class="sub">${icon('lock')} Private · ${society.members} members</div>
    <p>${colonyAddress(society)}</p>
    <p>Members can post, vote, discuss and request escalation. The president records decisions and can publish a separate summary to the public board.</p>
    ${society.demo?'<div class="notice">This is a shared demo. Create a society for a separate private space.</div>':society.invite?
      `${btn('joinRequests',icon('users')+`Join requests (${data.joinRequests.length})`,'secondary')}
      <h4>Resident invitation code</h4><div class="context row"><b>${esc(society.invite)}</b>${ib('copy','copy','Copy code')}</div>
      <p>Residents use this code to request access. You decide who joins. Resetting the code keeps pending requests and stops new requests with the old code.</p>${btn('rotate','Reset invite code','secondary')}`:
      '<p>Your president manages invitations to this society.</p>'}
    <div class="actions">${btn('account','Manage account','primary')}</div>${exitButton()}`);
}
function showJoinRequests(message=''){
  if(!canReviewJoins()){modal.close();return;}
  const rows=data.joinRequests.map(r=>`<section class="joinRequest">
    <div class="line">${avatar({name:r.resident_name},42)}
      <div><b>${esc(r.resident_name)}</b><div>House / flat ${esc(r.house_no)}</div>
      <small>Requested ${stamp(r.requested_at)}</small></div></div>
    <div class="actions">
      ${btn('reviewJoinRequest:'+r.id+':approve',icon('check',18)+' Approve','primary')}
      ${btn('reviewJoinRequest:'+r.id+':decline','Decline','secondary')}
    </div></section>`).join('');
  show('Join requests',`<div class="row"><b>${esc(society.name)}</b>${btn('joinRequests','Refresh','link')}</div>
    ${message?`<div class="notice" role="status">${esc(message)}</div>`:''}
    ${rows||'<p>No pending join requests.</p>'}<div class="error" role="alert"></div>`);
}
async function resolveJoin(action,id,decision){
  let message;
  try{
    const result=await api(action,{id,decision});
    message={approved:'Resident approved.',declined:'Request declined.',cancelled:'Request cancelled.'}[result.status];
  }catch(err){message=err.message;}
  await load();
  refresh();
  if(action==='reviewJoinRequest'&&canReviewJoins())showJoinRequests(message);
  else notify(message);
}



function timeline(events){
  return events.map(h=>btn('open:'+h.p.id,`<div><b>${esc(h.action)}</b><span>${esc(h.p.title)}</span><p>${esc(h.note)}</p><small>${esc(h.actor)} · ${stamp(h.stamp)}</small></div>`,'entry')).join('');
}
function notificationInbox(){
  if(!user){show('Recent public activity',timeline(activity(civic).slice(0,18))||'<p>No activity yet.</p>',true);return;}
  const unread=data.notifications.filter(n=>!n.read).length;
  show('Saved post updates',`<p>Your latest 100 updates and comments on saved posts appear here. Linked public cases are included.</p>
    ${unread?btn('readAll','Mark all as read','secondary'):''}
    ${data.notifications.map(n=>btn('notice:'+n.key.replace(':','-'),`<div><b>${esc(n.action)} ${!n.read?'<span class="unreadLabel">New</span>':''}</b>
      <span>${esc(n.title)}</span><small>${stamp(n.stamp)}</small></div>`,'entry notification '+(!n.read?'unread':''))).join('')||
      '<div class="notice">No updates yet. Save a society post using its bookmark to track future activity.</div>'}`,true);
}
function log(p){
  show('History · '+ref(p),`<h2>${esc(p.title)}</h2>${p.history.map(h=>`<div class="entry"><b>${esc(h.action)}</b><small>${esc(h.actor)} · ${stamp(h.stamp)}</small><p>${esc(h.note)}</p>${h.image?btn('image:'+h.image,pic(h.image,'evidence'),'imageBtn'):''}</div>`).join('')}`,true);
}
function filtersDialog(){
  const types=archive()?['Verified','Awaiting verification','Reopened']:page==='feed'?data.types:[];
  const sorts=publicSpace()?['Newest','Recently updated']:['Newest','Most supported','Recently updated'];
  show('Filter and sort',form('filters',`${types.length?select('type',archive()?'Status':'Post type',['All',...types],selectedType||'All'):''}
    ${!archive()?select('sorting','Order',sorts,sortMode):'<p>Records are ordered by completion date, newest first.</p>'}`,'Apply'));
}
function resetList(next){
  page=next;selectedType='';sortMode='Newest';q='';current=null;
}
function go(next,key){
  modal.close(); resetList(next);
  if(!society&&!publicSpace()&&!['area','communities','projects'].includes(page))page='communities';
  reading=!!key&&!social();
  current=reading?key:null;
  render();
  if(social()&&key)showPost(key);
  remember();
}
function remember(){
  const state={page,reading,current,selectedType,q,sortMode,uid:user?.id};
  const method=reading&&compact.matches&&!history.state?.reading?'pushState':'replaceState';
  state.backToList=reading&&compact.matches&&(method==='pushState'||history.state?.backToList);
  history[method](state,'','#'+page);
}
window.addEventListener('popstate',e=>{
  modal.close();
  const s=e.state;
  if(!s||s.uid!==user?.id){go(society?'feed':'public');return;}
  ({page,reading,current,selectedType,q,sortMode}=s);
  render();
});
function rememberScroll(){
  const feed=$('#feedScroll');
  const card=feed && [...feed.querySelectorAll('.post')].find(el=>el.getBoundingClientRect().bottom>feed.getBoundingClientRect().top);
  return {list:$('#list')?.scrollTop||0,chat:$('#scroll')?.scrollTop||0,feed:feed?.scrollTop||0,
    anchor:card?.id,offset:card?.getBoundingClientRect().top,searching:!!feed&&!$('.feedSearch').hidden};
}
function refresh(pos=rememberScroll()){
  render();
  if(social()&&user){
    const feed=$('#feedScroll');
    if(pos.searching)$('.feedSearch').hidden=false;
    feed.scrollTop=pos.feed||0;
    const card=pos.anchor && $('#'+pos.anchor);
    if(card)feed.scrollTop+=card.getBoundingClientRect().top-pos.offset;
    return;
  }
  if($('#list'))$('#list').scrollTop=pos.list;
  if($('#scroll'))$('#scroll').scrollTop=pos.chat;
}
function choose(key){
  modal.close();
  if(social()){showPost(key);return;}
  const top=$('#list').scrollTop;
  reading=true;current=key;draw();
  $('#list').scrollTop=top;
  remember();
  $('#scroll')?.focus({preventScroll:true});
}
function openPost(id){
  const p=get(id); if(!p)return;
  const key='p'+p.id;
  if(p.sid&&!social())go('feed',key);
  else if(entries().some(i=>i.key===key))choose(key);
  else go(p.sid?'feed':'public',key);
}
function openRecord(event){
  const key='r'+event;
  if(archive()&&entries().some(i=>i.key===key))choose(key);
  else go(publicSpace()?'publicRecords':'records',key);
}
function textSizeLabel(){return textSizes.find(s=>s.id===textSize).label;}
function applyTextSize(){
  document.documentElement.dataset.textSize=textSize;
  const level=textSizes.find(s=>s.id===textSize);
  document.documentElement.classList.toggle('largeText',level.percent>100);
}
function closeTextSize(returnFocus=false){
  const panel=$('#textSizeChoices'),button=$('.size');
  if(!panel||panel.hidden)return;
  panel.hidden=true;button?.setAttribute('aria-expanded','false');
  if(returnFocus)button?.focus();
}
function size(){
  const panel=$('#textSizeChoices'),button=$('.size');
  if(!panel)return;
  if(!panel.hidden){closeTextSize();return;}
  if(modal.open)modal.close();
  panel.hidden=false;button?.setAttribute('aria-expanded','true');
}
function setTextSize(value){
  if(!textSizes.some(s=>s.id===value))return;
  textSize=value;
  applyTextSize();
  localStorage.setItem('lokavaaz-size',textSize);
  $('.size')?.setAttribute('aria-label','Text size: '+textSizeLabel());
  document.querySelectorAll('.textSizeOption').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.action==='textSize:'+textSize)));
}

function previewPhoto(input){
  const box=input.form.querySelector('.uploadPreview');
  const file=input.files[0], error=input.form.querySelector('.error');
  box.hidden=true;
  error.textContent='';
  input.setCustomValidity('');
  if(!file)return;
  const problem=!['image/png','image/jpeg','image/webp'].includes(file.type)?'Choose a JPEG, PNG or WebP photo.':
    file.size>20*1024*1024?'Choose a photo smaller than 20 MB.':'';
  if(problem){error.textContent=problem;input.setCustomValidity(problem);return;}
  const reader=new FileReader();
  reader.onload=()=>{
    if(input.files[0]!==file)return;
    box.querySelector('img').src=reader.result;
    box.hidden=false;
  };
  reader.readAsDataURL(file);
}
async function reducePhoto(file){
  if(file.size>20*1024*1024)throw new Error('Choose a photo smaller than 20 MB.');
  const image=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    for(const limit of [1920,1440,1080]){
      const ratio=Math.min(1,limit/Math.max(image.width,image.height));
      canvas.width=Math.max(1,Math.round(image.width*ratio));
      canvas.height=Math.max(1,Math.round(image.height*ratio));
      ctx.fillStyle='white';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
      if(jpeg && jpeg.size<=2097152)return jpeg;
    }
    throw new Error('Please choose a smaller photo.');
  }finally{image.close();}
}
async function picture(file){
  if(!file?.size)return null;
  if(file.size>2097152)file=await reducePhoto(file);
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Cannot read image.'));r.readAsDataURL(file);});
}
async function sign(action,body){
  await api(action,body);
  if(action==='logout'||action==='googleLogin')googleReady=undefined;
  discussions.clear(); drafts.clear();
  localStorage.setItem('lokavaaz-visited','yes');
  await load();
  const showColony=!user||user.role==='Resident';
  go(society?'feed':showColony?'communities':'public');
  if(action==='joinCommunity'&&pendingJoin())notify('Join request sent');
  if(action==='logout')showIntro();
  if((action==='register'||action==='createCommunity') && president())info();
}
function fail(error){
  const el=(modal.open&&modal.querySelector('.error'))||shell.querySelector('.authCard .error');
  if(el)el.textContent=error.message;else notify(error.message);
}

document.addEventListener('submit',async e=>{
  e.preventDefault();
  if(busy)return;
  const f=e.target, action=f.dataset.form;
  const body=Object.fromEntries(new FormData(f));
  if(action==='filters'){
    selectedType=body.type&&body.type!=='All'?body.type:'';
    sortMode=body.sorting||'Newest';modal.close();render();remember();return;
  }
  busy=true;
  const submit=f.querySelector('button.primary');
  if(submit)submit.disabled=true;
  try{
    if(action==='fundCreate'||action==='fundContribute'){
      if(action==='fundContribute'){
        body.id=Number(f.dataset.id);
        body.uid=Number(body.uid);
      }
      await api(action,body);
      await load();
      modal.close();
      if(action==='fundCreate')go('feed');
      else{refresh();fundOpen(body.id);}
      notify(action==='fundCreate'?'Fund request recorded':'Payment total recorded');
      return;
    }
    if(action==='area'){
      body.city=body.city.trim();body.locality=(body.locality||'').trim();
      if(body.city.length<2)throw new Error('Enter a city with at least two characters.');
      if(user){await api('area',body);await load();}
      else localStorage.setItem('lokavaaz-area',JSON.stringify(body));
      areaFilter='all';modal.close();refresh();notify('Area saved');return;
    }
    if(action==='leaveCommunity'||action==='disbandCommunity'){
      await sign(action,{...body,sid:Number(f.dataset.id),confirm:true});
      notify(action==='leaveCommunity'?'You left the community.':'Community disbanded.');
      return;
    }
    if(['login','register','createCommunity','joinCommunity'].includes(action)){await sign(action,body);return;}
    if(body.image)body.image=await picture(body.image);
    if(body.confirm)body.confirm=true;
    if(body.progress!=null)body.progress=Number(body.progress);
    if(f.dataset.id)body.id=Number(f.dataset.id);
    const result=await api(action,body);
    if(action==='comment')drafts.delete(body.id);
    await load();
    modal.close();
    const p=get(result.pid);
    if(action==='post')go('feed','p'+result.pid);
    else if(action==='escalate')go('public','p'+result.pid);
    else if(action==='approve'&&p.status==='Approved')go('projects','p'+result.pid);
    else if(action==='progress'&&body.progress===100||action==='verify'){
      go(publicSpace()?'publicRecords':'records','r'+p.records[0].event);
    }else if(action==='comment'){
      if(social()&&sortMode==='Newest')updateCard(body.id);
      else refresh();
      if($('#scroll'))$('#scroll').scrollTop=$('#scroll').scrollHeight;
      if(social())showComments(body.id,true);else $('#comment')?.focus();
    }else if(page==='review'&&action==='reject')go('feed','p'+result.pid);
    else refresh({...rememberScroll(),chat:0});
    if(action!=='comment')notify(action==='post'?'Posted':action==='escalate'?'Added to public board':body.progress===100?'Work saved in Records':action==='verify'?'Completion confirmed':'Record updated');
  }catch(err){fail(err);}finally{busy=false;if(submit)submit.disabled=false;}
});
document.addEventListener('click',async e=>{
  if(!e.target.closest('.textSizeControl'))closeTextSize();
  const t=e.target.closest('[data-action]');
  if(!t||busy)return;
  const [action,key,x]=t.dataset.action.split(':');
  const id=Number(key);
  try{
    switch(action){
      case 'close':modal.close();break;
      case 'go':go(key);break;
      case 'cities':{
        const term=q||cityChoices().find(([key])=>key===cityFilter)?.[1]||'';
        location.assign('/cities.html'+(term?'?city='+encodeURIComponent(term):''));
        break;
      }
      case 'adminPortal':location.assign('/cities.html#admin');break;
      case 'editArea':editArea();break;
      case 'areaFilter':areaFilter=key;render();break;
      case 'areaDays':areaDays=Number(key);render();break;
      case 'select':choose(key);break;
      case 'back':
        if(history.state?.reading&&history.state?.backToList)history.back();
        else {reading=false;shell.classList.remove('reading');remember();}
        break;
      case 'record':openRecord(id);break;
      case 'open':openPost(id);break;
      case 'log':log(get(id));break;
      case 'image':show('Photo',pic(key,'expanded')+btn('close','Close','secondary'),true);break;
      case 'filter':filtersDialog();break;
      case 'clear':selectedType='';sortMode='Newest';q='';render();remember();break;
      case 'size':size();break;
      case 'textSize':setTextSize(key);break;
      case 'new':compose(key);break;
      case 'fundNew':fundNew();break;
      case 'fundOpen':fundOpen(id);break;
      case 'fundPay':fundPay(id);break;
      case 'project':go('projects','p'+id);break;
      case 'options':postOptions(id);break;
      case 'comment':showComments(id,true);break;
      case 'comments':showComments(id);break;
      case 'kind':
        selectedType=key;draw();remember();
        $(`[data-action="kind:${key}"]`)?.focus({preventScroll:true});
        break;
      case 'searchFeed':{
        const search=$('.feedSearch');
        search.hidden=!search.hidden;
        if(!search.hidden)$('#query').focus();
        else{q='';$('#query').value='';draw();remember();$('[data-action="searchFeed"]').focus();}
        break;
      }
      case 'removePhoto':{
        const field=modal.querySelector('input[name=image]');
        field.value='';
        previewPhoto(field);
        field.focus();
        break;
      }
      case 'act':act(key,Number(x));break;
      case 'account':account();break;
      case 'auth':auth(key);break;
      case 'society':info();break;
      case 'exitCommunity':confirmExit();break;
      case 'joinRequests':
        busy=true;await load();refresh();showJoinRequests();break;
      case 'reviewJoinRequest':case 'cancelJoinRequest':
        busy=true;await resolveJoin(action,id,x);break;
      case 'more':more();break;
      case 'history':show('Society timeline',timeline(activity(local))||'<p>No activity yet.</p>',true);break;
      case 'report':show('Term report',reportView(),true);modal.classList.add('report');reportList();break;
      case 'alerts':
        notificationInbox();
        break;
      case 'readAll':
        busy=true;await api('readNotifications',{all:true});await load();refresh();notificationInbox();
        break;
      case 'notice':{
        const n=data.notifications.find(n=>n.key===key.replace('-',':'));
        if(!n)break;
        busy=true;
        if(!n.read)await api('readNotifications',{key:n.key});
        await load();refresh();modal.close();openPost(n.pid);
        break;
      }
      case 'demo':case 'logout':
        drafts.clear();busy=true;await sign(action,{as:key});break;
      case 'vote':case 'save':{
        busy=true;
        const p=get(id), value=p.vote===Number(x)?0:Number(x);
        await api(action,{id,value,save:!p.saved});
        await load();
        modal.close();
        if(social()&&sortMode==='Newest'&&action==='vote')updateCard(id);
        else refresh();
        notify(action==='save'?(p.saved?'Post removed from saved updates':'Saved · future updates will appear in the bell'):value===0?'Vote removed':'Vote recorded');
        if(social()||current==='p'+id)$(`[data-action="${t.dataset.action}"]`)?.focus({preventScroll:true});
        break;
      }
      case 'rotate':
        if(!t.dataset.again){t.textContent='Confirm reset';t.dataset.again='yes';return;}
        busy=true;await api('rotate',{});await load();info();break;
      case 'copy':await navigator.clipboard.writeText(society.invite);notify('Invite code copied');break;
      case 'print':window.print();break;
    }
  }catch(err){fail(err);}finally{busy=false;}
});
document.addEventListener('input',e=>{
  if(e.target.id==='query'){q=e.target.value;current=null;draw();remember();}
  if(e.target.name==='progress')showCost();
  if(e.target.name==='body'&&e.target.form?.dataset.form==='comment'){
    drafts.set(Number(e.target.form.dataset.id),e.target.value);
    e.target.style.height='auto';e.target.style.height=Math.min(144,e.target.scrollHeight+2)+'px';
  }
});
document.addEventListener('change',e=>{
  if(e.target.id==='cityPicker'){cityFilter=e.target.value;current=null;reading=false;render();remember();}
  if(e.target.name==='kind')kindChange();
  if(e.target.name==='image')previewPhoto(e.target);
  if(e.target.name==='progress')showCost();
  if(['from','to'].includes(e.target.name))reportList();
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && $('#textSizeChoices') && !$('#textSizeChoices').hidden){e.preventDefault();closeTextSize(true);return;}
  if(modal.open)return;
  if(e.target.name==='body'&&e.target.form?.dataset.form==='comment'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!compact.matches){e.preventDefault();e.target.form.requestSubmit();return;}
  if(e.key==='/'&&$('#query')&&!e.target.matches('input,textarea,select')&&!(compact.matches&&reading)){e.preventDefault();if(social())$('.feedSearch').hidden=false;$('#query').focus();}
});
modal.addEventListener('click',e=>{
  const r=modal.getBoundingClientRect();
  if(e.target===modal && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))modal.close();
});
async function init(){
  try{
    await load();
    const params=new URLSearchParams(location.search);
    const authError=params.get('authError');
    if(authError){
      const messages={
        google_not_configured:'Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.',
        cancelled:'Google sign-in was cancelled.',
        invalid_state:'Google sign-in expired. Please try again.',
        existing_email:'An account already uses this email. Sign in with your original method.',
        token_failed:'Could not complete Google sign-in. Check your OAuth credentials.',
        profile_failed:'Could not read your Google profile.',
        unverified_email:'Please use a verified Google email address.'
      };
      history.replaceState(null,'',location.pathname+location.hash);
      setTimeout(()=>notify(messages[authError]||'Could not sign in with Google.'),100);
    }
    const requested=location.hash.substring(1);
    if(!user&&!visitorPage(requested)){ render(); return; }
    go(Object.hasOwn(titles,requested)?requested:'feed');
  }catch(err){shell.innerHTML=`<div class="loading">Could not open Lokavaaz. ${esc(err.message)}<br><a href="/">Try again</a></div>`;}
}
// Keep other members' actions visible without interrupting a draft or a report.
let checking=false;
async function checkForChanges(){
  if(!data || busy || checking || document.hidden) return;
  checking=true;
  const previous=data;
  try {
    const next=await api('state');
    if(busy || previous!==data)return;
    if(next.user?.id!==user?.id){ location.reload(); return; }
    if(society && next.society?.id!==society.id){
      discussions.clear();drafts.clear();
      data=next;user=next.user;society=next.society;
      local=next.posts.filter(p=>p.sid);civic=next.posts.filter(p=>!p.sid);
      go('communities');notify('Your community membership has changed.');
      return;
    }
    if(modal.open || page==='report' || document.activeElement?.matches('input,select,textarea'))return;
    if(JSON.stringify(next)!==JSON.stringify(data)){
      data=next; user=next.user; society=next.society;
      local=next.posts.filter(p=>p.sid); civic=next.posts.filter(p=>!p.sid);
      const waiting=previous.joinRequest?.status==='pending';
      if(waiting&&society&&page==='communities')go('feed');
      else refresh();
      if(waiting&&society)notify('Your request to join '+society.name+' was approved.');
      else if(waiting&&next.joinRequest?.status==='declined')notify('Your colony request was declined.');
    }
  } catch { /* Keep the current view while the local server is unavailable. */ }
  finally { checking=false; }
}
setInterval(checkForChanges,20000);
document.addEventListener('visibilitychange',checkForChanges);
window.addEventListener('pageshow',event=>{if(event.persisted)showIntro();});
showIntro();
init();
