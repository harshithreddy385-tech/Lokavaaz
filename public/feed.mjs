import {icon,avatar,esc,money,stamp,ago,ref,typeIcons,kindClass,postPhoto,pic,btn,ib,roleBadge,bar} from './ui.mjs';

function sideMenu(page,user,society){
  const tab=(action,ic,title)=>btn(action,icon(ic,22)+title,'sideLink',action==='go:'+page?'aria-current="page"':'');
  return `<aside class="feedMenu">
    ${tab('go:feed','home','Colony feed')}
    ${tab('go:area','pin','What’s new nearby')}
    ${tab('go:projects','projects','Projects')}
    ${tab('go:funds','report','Community funds')}
    ${tab('go:records','records','Records')}
    ${tab('go:saved','saved','Saved posts')}
    ${user.role==='President'&&!user.demo?tab('joinRequests','users','Join requests'):''}
    ${user.role==='President'?tab('go:review','medal','Review queue'):''}
    <hr>
    ${tab('history','clock','Colony timeline')}
    ${tab('go:public','public','City board')}
    ${tab('cities','search','Find your city')}
    ${tab('society','building','Community details')}
    ${tab('more','menu','More')}
    ${btn('new',icon('plus',22)+'Create post','primary wide')}
  </aside>`;
}
function highlights(projects,records){
  const jobs=projects.slice(0,3).map(({p,work})=>{
    const pct=work.progress;
    return btn('project:'+p.id,`<span class="row"><b>${esc(p.title)}</b><strong>${pct==null?'':pct+'%'}</strong></span>
      ${pct==null?`<small>${esc(work.status)}</small>`:bar(pct)}`,'jobLink');
  }).join('');
  const done=records.slice(0,2).map(r=>btn('record:'+r.event,`<span class="doneIcon">${icon('check',17)}</span>
    <span><b>${esc(r.title)}</b><small>${esc(r.status)} · ${stamp(r.completion.stamp,false)}</small></span>`,'recordLink')).join('');
  return `<aside class="feedAside">
    <section class="paper"><div class="row"><h3>Active projects</h3>${btn('go:projects','See all','asideLink')}</div>
      ${jobs||'<p>New projects appear here after approval.</p>'}</section>
    <section class="paper"><div class="row"><h3>Recent records</h3>${btn('go:records','See all','asideLink')}</div>
      ${done||'<p>Completed work will appear here.</p>'}</section>
  </aside>`;
}

function composer(user){
  return `<section class="composer paper" aria-label="Create a post">
    <div class="line">${avatar(user,44)}${btn('new','What’s happening in your colony?','startPost')}</div>
    <div class="quickPost">
      ${btn('new:Issue',icon('issue',22)+'Report issue')}
      ${btn('new:Proposal',icon('bulb',22)+'Propose idea')}
      ${btn('fundNew',icon('report',22)+'Raise fund')}
      ${btn('new:Is it just me?',icon('question',22)+'Is it only me?')}
    </div>
  </section>`;
}

function feedLayout({page,title,user,society,projects,records,q,areaPreview,joinCount=0,fundCards=''}){
  return `<main id="feedScroll" aria-label="Colony feed">
      <div class="feedLayout">
        ${sideMenu(page,user,society)}
        <section class="news">
          ${joinCount&&page!=='saved'?btn('joinRequests',`<span class="areaTeaserIcon">${icon('users',22)}</span>
            <span><b>${joinCount===1?'1 resident wants to join':joinCount+' residents want to join'}</b>
            <small>Review join requests</small></span>${icon('right',19)}`,'areaTeaser'):''}
          ${page==='feed'?`<h1 class="visuallyHidden">Colony feed</h1>
            ${btn('go:area',`<span class="areaTeaserIcon">${icon('pin',22)}</span><span><b>What’s new in your area</b>
              <small>${esc(areaPreview||'See recent local activity')}</small></span>${icon('right',19)}`,'areaTeaser')}
            ${composer(user)}`:
            `<div class="row"><h1>${esc(title)}</h1>${btn('go:feed','Back to feed','link')}</div>
              ${page==='saved'?'<p class="guide">Saved posts are private to you. New comments and decisions appear in the notification bell.</p>':''}`}
          <div id="feedControls"></div>
          <div class="feedSearch" ${q?'':'hidden'}>
            <label class="search">${icon('search',20)}<input id="query" type="search" placeholder="Search posts or neighbours" value="${esc(q)}" aria-label="Search posts or neighbours"></label>
            ${ib('searchFeed','close','Close search')}
          </div>
          ${page==='feed'&&fundCards?`<section id="feedFunds" class="fundSection"><h2>Raised funds</h2>${fundCards}</section>`:''}
          <div id="feedCards"></div>
        </section>
        ${highlights(projects,records)}
      </div>
    </main>`;
}

function feedControls(page,type,sort){
  const choices=[['','All posts'],['Issue','Issues'],['Proposal','Proposals'],['Is it just me?','Is it only me?']];
  if(type&&!choices.some(([kind])=>kind===type))choices.push([type,type+'s']);
  const filters=choices.map(([kind,label])=>btn('kind:'+kind,label,'typeFilter',`aria-pressed="${type===kind}"`)).join('');
  return `<div class="filterRow">
    ${page==='feed'?`<div class="typeFilters" role="group" aria-label="Show posts by type">${filters}</div>`:''}
    <div class="filterButtons">${ib('searchFeed','search','Search feed')}${ib('filter','tune','Filter and sort',sort!=='Newest'||type?'active':'')}</div>
  </div>${sort!=='Newest'?btn('clear',esc(sort)+icon('close',16),'resetOrder'):''}`;
}

function byline(p){
  return `<div class="byline">
    ${avatar(p,46)}
    <div class="author"><b>${esc(p.name)}</b>${roleBadge(p.role)}
      <small><time title="${stamp(p.created)}">${ago(p.created)}</time> · ${icon('lock',13)} ${esc(p.topic)}</small>
    </div>
    <span class="postType ${kindClass(p.kind)}">${icon(typeIcons[p.kind],17)}${esc(p.kind==='Is it just me?'?'Is it only me?':p.kind)}</span>
    ${btn('save:'+p.id,icon('saved',21,!!p.saved),'icon savePost',`title="${p.saved?'Remove saved update tracking':'Save and track updates'}" aria-label="${p.saved?'Remove saved post':'Save and track updates'}" aria-pressed="${!!p.saved}"`)}
    ${ib('options:'+p.id,'more','Post actions and history')}
  </div>`;
}

function facts(p,work,status){
  const details=[];
  if(p.budget!=null)details.push(icon('tag',16)+(p.status==='Open'?'Estimate ':'Budget ')+money(p.budget));
  if(p.due)details.push(icon('calendar',16)+(p.kind==='Event'?'':p.kind==='Permission'?'Until ':'Due ')+stamp(p.due,false));
  if(p.status==='Open'&&(p.urgent||p.requested))details.push(icon('clock',16)+esc(status));
  const rec=work.records[0];
  const running=work.progress!=null && ['Approved','In progress','Awaiting verification','Verified'].includes(work.status);
  return `${details.length?`<div class="postFacts">${details.map(d=>`<span>${d}</span>`).join('')}</div>`:''}
    ${['Open','Published'].includes(p.status)?'':`<div class="projectState">
      <div class="row"><b>${esc(status)}</b>${running?`<b>${work.progress}%</b>`:''}</div>
      ${running?bar(work.progress):''}
      ${work.history.length>1?`<p>${esc(work.history[0].note)}</p>`:''}
      ${rec?btn('record:'+rec.event,icon('records',18)+'View completed work','link'):''}
      ${p.publicId?btn('open:'+work.id,icon('public',18)+'Public case '+ref(work),'link'):''}
    </div>`}`;
}

function comments(p,user,expanded,draft){
  if(!expanded&&!p.comments.length)return `<div id="comments-${p.id}"></div>`;
  const visible=expanded?p.comments:p.comments.slice(-1);
  const preview=visible.map(c=>`<div class="postComment">
    ${avatar(c,34)}
    <div><b>${esc(c.name)}</b>${roleBadge(c.role)} <time title="${stamp(c.created)}">${ago(c.created)}</time>
    <p>${esc(c.body)}</p></div>
  </div>`).join('');
  return `<div id="comments-${p.id}" class="comments">
    ${preview}
    ${expanded?`<form class="commentForm" data-form="comment" data-id="${p.id}">${avatar(user,34)}
      <textarea id="comment-${p.id}" name="body" rows="1" maxlength="1200" required placeholder="Write a comment…" aria-label="Write a comment">${esc(draft)}</textarea>
      <button class="primary" aria-label="Post comment">${icon('send',18)}<span>Post</span></button></form>`:''}
  </div>`;
}

function participation(p,user,expanded){
  const open=p.status==='Open', count=p.comments.length, president=user.role==='President';
  const isJustMe=p.kind==='Is it just me?';
  const upLabel=isJustMe?'Me too':'Support', downLabel=isJustMe?'Just you':'Oppose';
  const control=`aria-expanded="${expanded}" aria-controls="comments-${p.id}"`;
  const vote=(value,name,text)=>btn(`vote:${p.id}:${value}`,icon(name,21,p.vote===value)+text,name,`aria-pressed="${p.vote===value}"`);
  const review=president && open;
  return `<div class="engagement">
    ${open||p.up+p.down>0?`<div class="voteTotals"><span>${icon('like',14)}</span>${p.up} ${upLabel.toLowerCase()} <span>${icon('dislike',14)}</span>${p.down} ${downLabel.toLowerCase()}</div>`:''}
    ${btn('comments:'+p.id,expanded?'Hide comments':`${count} ${count===1?'comment':'comments'}`,'commentCount',control)}
  </div>
  <div class="postActions">
    ${open?vote(1,'like',upLabel)+vote(-1,'dislike',downLabel):''}
    ${btn('comment:'+p.id,icon('chat',21)+'Comment','',control)}
    ${btn('options:'+p.id,icon(review?'medal':'report',20)+(review?'Review':'Details'),'detailsBtn')}
  </div>`;
}

function feedPost(p,{user,work=p,status=p.status,expanded=false,draft=''}){
  const photo=postPhoto(p);
  return `<article id="post-${p.id}" tabindex="-1" class="post paper" aria-labelledby="title-${p.id}">
    ${byline(p)}
    <div class="postBody">
      <h2 id="title-${p.id}">${esc(p.title)}</h2>
      <p>${esc(p.body)}</p>
      ${facts(p,work,status)}
    </div>
    ${photo?btn('image:'+photo,pic(photo,'postPhoto',p.title),'photoLink','aria-label="Enlarge photo"'):''}
    <div class="postFooter">
      ${participation(p,user,expanded)}
      ${comments(p,user,expanded,draft)}
    </div>
  </article>`;
}

export {feedLayout,feedPost,feedControls};
