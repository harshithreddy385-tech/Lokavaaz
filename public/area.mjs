import {icon,esc,stamp,ago,btn} from './ui.mjs';

// Match whole words so, for example, Ward 1 does not match Ward 18.
export function normalizeArea(value) {
  return String(value??'').normalize('NFKC').toLocaleLowerCase('en')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
}

export function areaUpdates(posts, society, area, days=7, now=Date.now()) {
  const city=normalizeArea(area?.city), locality=normalizeArea(area?.locality);
  if(!city)return [];
  const byId=new Map(posts.map(p=>[p.id,p]));
  const ownCity=society && normalizeArea(society.city)===city;
  const privateLinks=new Set(ownCity?posts.filter(p=>p.sid===society.id && p.publicId).map(p=>p.publicId):[]);
  const cutoff=now-days*86400000;
  return posts.flatMap(p=>{
    const privatePost=!!p.sid;
    if(privatePost) {
      if(!ownCity || p.sid!==society.id) return [];
    } else {
      if(privateLinks.has(p.id) || normalizeArea(p.public_city)!==city) return [];
      if(locality && !(' '+normalizeArea(p.location)+' ').includes(' '+locality+' ')) return [];
    }
    const linked=privatePost && byId.get(p.publicId);
    const events=[
      ...p.history.map(h=>({stamp:h.stamp,action:h.action,note:h.note})),
      ...p.comments.map(c=>({stamp:c.created,action:'New discussion',note:c.body})),
      ...(linked?linked.history.map(h=>({stamp:h.stamp,action:h.action,note:h.note})):[])
    ].filter(e=>Number.isFinite(Date.parse(e.stamp)) && Date.parse(e.stamp)>=cutoff && Date.parse(e.stamp)<=now)
      .sort((a,b)=>b.stamp.localeCompare(a.stamp));
    return events.length?[{p,event:events[0],privatePost}]:[];
  }).sort((a,b)=>b.event.stamp.localeCompare(a.event.stamp)||b.p.id-a.p.id);
}

export function areaView({area,society,updates,days,filter}) {
  const visible=updates.filter(x=>filter==='public'?!x.privatePost:filter==='society'?x.privatePost:true);
  const publicCount=updates.filter(x=>!x.privatePost).length;
  const societyCount=updates.length-publicCount;
  const choices=[['all','All updates'],['public','City reports'],...(society?[['society','My colony']]:[])];
  return `<main class="areaPage" aria-label="What's new in your area">
    <div class="areaWrap">
      <div class="areaBack">${btn(society?'go:feed':'go:public',icon('left',18)+(society?'Back to feed':'Public board'),'link')}</div>
      <section class="areaHero">
        <div class="areaPin">${icon('pin',27)}</div>
        <div><p class="areaEyebrow">Local bulletin</p><h1>What’s new in your area</h1>
          <p>Recent civic reports and community activity in your selected city.</p></div>
        ${btn('editArea',icon('pin',18)+(area?.city?'Change area':'Choose area'),'secondary areaEdit')}
      </section>
      ${area?.city?`<div class="areaLocation">${icon('pin',17)} <b>${esc(area.city)}</b>${area.locality?' · '+esc(area.locality):''}</div>
      <div class="areaToolbar">
        <div class="typeFilters" role="group" aria-label="Update type">
          ${choices.map(([key,label])=>btn('areaFilter:'+key,esc(label),'typeFilter',`aria-pressed="${filter===key}"`)).join('')}
        </div>
        <div class="areaRange" role="group" aria-label="Time range">
          ${[7,30].map(n=>btn('areaDays:'+n,n+' days','typeFilter',`aria-pressed="${days===n}"`)).join('')}
        </div>
      </div>
      <p class="areaSummary">${publicCount} public ${publicCount===1?'report':'reports'} · ${societyCount} colony ${societyCount===1?'post':'posts'} with activity in the last ${days} days.</p>
      ${area.locality?'<p class="areaNote">Locality filters public reports. Colony activity covers your own colony in this city.</p>':''}
      <div class="areaList">${visible.slice(0,50).map(({p,event,privatePost})=>btn('open:'+p.id,
        `<span class="areaTile">${icon(privatePost?'building':'public',22)}</span>
        <span class="areaCardBody"><span class="areaCardMeta">${privatePost?'Your colony':'Public report'}${p.demo?' · Demo':''} · ${ago(event.stamp)}</span>
        <b>${esc(p.title)}</b><span class="areaAction">${esc(event.action)}</span>
        <span class="areaSnippet">${esc(event.note?.slice(0,180)||p.body.slice(0,180))}${(event.note||p.body).length>180?'…':''}</span>
        <small>${esc(privatePost?society.name:p.location)} · ${esc(p.status)} · ${stamp(event.stamp,false)}</small></span>${icon('right',18)}`,'areaCard')).join('')||
        '<div class="areaEmpty"><h2>No recent updates here</h2><p>Try 30 days or change your area to see more reports.</p></div>'}</div>`:
        '<div class="areaEmpty"><h2>Choose your city</h2><p>Set a city to see public reports and activity from your colony.</p></div>'}
    </div></main>`;
}
