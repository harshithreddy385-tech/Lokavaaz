import {btn,esc,stamp,icon,ib} from './ui.mjs';

const $=s=>document.querySelector(s);
const root=$('#directory'), modal=$('#modal');
const admin=location.hash==='#admin';
const filters={all:'All profiles',listed:'Unverified',verified:'Verified',hidden:'Hidden',history:'Decision log'};
const verbs={verify:'Verify',revoke:'Remove badge',hide:'Hide',restore:'Restore'};
const instructions={
  verify:'Confirm you checked who operates this profile. A verified badge moves it above other matching results.',
  revoke:'The profile stays in public search without a badge.',
  hide:'This removes the profile from search and clears any badge. Reports and records remain available.',
  restore:'This returns the profile to search as unverified. You can verify it separately.'
};
let session,offset=0,filter='all',generation=0,result,delay,toastTimer;
const initial=new URLSearchParams(location.search).get('city')||'';
async function api(action,data){
  const response=await fetch('/api/'+action,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
  const value=await response.json();
  if(!response.ok)throw new Error(value.error||'Request failed.');
  return value;
}
function toast(message){
  $('#toast').textContent=message;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),4000);
}
function panel(){
  document.title=(admin?'Admin portal':'City profiles')+' · Lokavaaz';
  if(session.isAdmin){
    const link=$('#switch');
    link.hidden=false;
    link.href=admin?'/cities.html':'/cities.html#admin';
    link.textContent=admin?'City profiles':'Admin portal';
  }
  if(admin&&!session.isAdmin){
    root.innerHTML=`<h1>Admin portal</h1><p>Sign in with the designated owner’s Google account to manage city profiles.</p>
      <a class="primary" href="/#communities">${session.signedIn?'Back to account':'Sign in'}</a>`;
    return;
  }
  root.innerHTML=`<section class="intro"><div>
    <div class="eyebrow">${icon(admin?'lock':'pin',17)} ${admin?'Owner access':'Public directory'}</div>
    <h1>${admin?'Admin portal':'Find your city'}</h1>
    <p>${admin?'Review each group before awarding a badge. The decision log is private.':
      'Different groups can represent the same city. Lokavaaz checks verified profiles and shows them first.'}</p></div>
    ${admin?btn('refresh',icon('clock')+'Refresh','secondary'):session.signedIn?btn('create',icon('plus')+'Create city profile','primary'):'<a href="/#communities" class="primary">Sign in to create</a>'}</section>
    ${admin?'<section id="stats" aria-label="Directory totals"></section>':''}
    <label class="search">${icon('search',23)}<input type="search" id="term" value="${esc(initial)}" maxlength="160" placeholder="Search city, state or group" aria-label="Search by city, state or group"></label>
    ${admin?`<div class="filters">${Object.entries(filters).map(([key,name])=>btn('filter:'+key,name,'','aria-pressed="'+(filter===key)+'"')).join('')}</div>`:''}
    <div id="count" aria-live="polite"></div><section id="results"></section><div id="pagination"></div>
    ${admin?'':'<p class="footnote">A badge applies to one profile. It does not certify government affiliation. City reports are shared across groups.</p>'}`;
}
function badge(status){
  if(status==='verified')return `<span class="verified"><span>${icon('check',15)}</span>Verified</span>`;
  return `<span class="status ${status}">${filters[status]}</span>`;
}
function card(p){
  if(filter==='history')return `<article class="entryCard"><div class="row"><b>${esc(verbs[p.action])} · #${p.id}</b><small>${stamp(p.decided_at)}</small></div>
    <h2>${esc(p.organization)}</h2><small>${esc(p.city)}, ${esc(p.region)} · Admin #${p.actor_id}</small>
    <p>${esc(p.reason)}</p><small>${filters[p.before_status]} → ${filters[p.after_status]}</small></article>`;
  const actions=p.status==='hidden'?['restore']:p.status==='verified'?['revoke','hide']:['verify','hide'];
  return `<article class="entryCard">
    <div class="row"><span class="place">${icon('pin',17)} ${esc(p.city)}, ${esc(p.region)}</span>${badge(p.status)}</div>
    <h2>${esc(p.organization)}</h2>
    <p>${esc(p.description)}</p>
    <small>Profile #${p.id} · Created ${stamp(p.created_at,false)}</small>
    ${admin?`<div class="creator"><b>Created by ${esc(p.creator)}</b> · User #${p.owner_id}<br>${esc(p.contact)}</div>
      <div class="controls">${actions.map(action=>btn(action+':'+p.id,verbs[action],action==='verify'?'primary':'secondary')).join('')}</div>`:
      `<a class="cityLink" href="/?city=${encodeURIComponent(p.city)}#public">View city reports ${icon('arrow',17)}</a>`}
  </article>`;
}
async function search(){
  const turn=++generation;
  const term=$('#term');
  if(!term)return;
  root.setAttribute('aria-busy','true');
  try{
    const response=await api(admin?'cityAdmin':'searchCities',{q:term.value,filter,offset});
    if(turn!==generation)return;
    if(!response.rows.length&&offset){offset=0;return search();}
    result=response;
    if(admin)$('#stats').innerHTML=Object.entries(response.summary).map(([k,n])=>`<div><strong>${n}</strong>${k==='total'?'Total profiles':filters[k]}</div>`).join('');
    const end=offset+response.rows.length;
    $('#count').textContent=response.total?`${offset+1}–${end} of ${response.total} ${filter==='history'?'decisions':'profiles'}`:'';
    $('#results').innerHTML=response.rows.map(card).join('')||`<div class="empty">${icon('building',32)}<h2>${filter==='history'?'No decisions found':'No profiles found'}</h2>
      <p>${term.value?'Try a different city or group name.':admin?'There are no items in this view.':'Be the first to add a public city profile.'}</p></div>`;
    $('#pagination').innerHTML=(offset?btn('prev','Previous','secondary'):'')+(end<response.total?btn('next','Next','secondary'):'');
  }catch(e){
    if(turn!==generation)return;
    result=null;
    if(admin)$('#stats').replaceChildren();
    $('#results').innerHTML=`<p role="alert">${esc(e.message)}</p>${btn('refresh','Try again','secondary')}`;
    $('#pagination').replaceChildren();
    $('#count').textContent='';
  }finally{if(turn===generation)root.setAttribute('aria-busy','false');}
}
function openForm(action,p){
  const create=action==='create';
  const title=create?'Create city profile':verbs[action]+' profile #'+p.id;
  const input=(key,label,max,value='')=>`<label>${label}<input name="${key}" value="${esc(value)}" required minlength="2" maxlength="${max}"></label>`;
  modal.innerHTML=`<div class="modalhead"><h3 id="modal-title">${title}</h3>${ib('close','close','Close')}</div>
    <form class="modalbody">
    ${create?`<p>These details are public. Use your group’s name and leave out private contact details.</p>
      <div class="pair">${input('city','City',80,$('#term').value.slice(0,80))}${input('region','State or region',80)}</div>
      ${input('organization','Group or organization name',100)}
      <label>About this group<textarea name="description" required minlength="10" maxlength="500" rows="4"></textarea></label>`:
    `<h2>${esc(p.organization)}</h2><p>${esc(p.city)}, ${esc(p.region)} · ${esc(p.contact)}</p>
      <p>${instructions[action]}</p><label>Private decision note<textarea name="reason" required minlength="3" maxlength="400" rows="3"></textarea></label>`}
      <div class="error" role="alert"></div><div class="buttons">${btn('close','Cancel','secondary')}<button class="primary">${create?'Publish profile':verbs[action]}</button></div></form>`;
  const form=modal.querySelector('form');
  form.onsubmit=async e=>{
    e.preventDefault();
    const button=form.querySelector('.primary');
    if(button.disabled)return;
    button.disabled=true;
    const data=Object.fromEntries(new FormData(form));
    try{
      if(create){
        await api('createCity',data);
        $('#term').value=data.city.trim();
        offset=0;
      }else await api('moderateCity',{id:p.id,revision:p.revision,action,reason:data.reason});
      modal.close();
      await search();
      toast(create?'City profile published.':'Decision saved.');
    }catch(err){form.querySelector('.error').textContent=err.message;button.disabled=false;}
  };
  modal.showModal();
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-action]');
  if(!button)return;
  const [action,id]=button.dataset.action.split(':');
  if(action==='close')return modal.close();
  if(action==='create')return openForm(action);
  if(Object.hasOwn(verbs,action)){
    const p=result?.rows.find(row=>row.id===Number(id));
    if(p)openForm(action,p);
    return;
  }
  if(action==='filter'){
    filter=id;offset=0;
    for(const b of document.querySelectorAll('.filters button'))b.setAttribute('aria-pressed',String(b===button));
  }
  if(action==='next'||action==='prev'){
    offset+=(action==='next'?1:-1)*result.limit;
    window.scrollTo(0,0);
  }
  clearTimeout(delay);search();
});
document.addEventListener('input',e=>{
  if(e.target.id!=='term')return;
  generation++;offset=0;clearTimeout(delay);delay=setTimeout(search,180);
});
window.addEventListener('hashchange',()=>location.reload());
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
async function init(){
  try{
    session=await api('directory');
    panel();
    await search();
  }catch(e){
    root.innerHTML=`<p role="alert">${esc(e.message)}</p><a href="/">Return to Lokavaaz</a>`;
  }finally{root.setAttribute('aria-busy','false');}
}
init();
