const paths = {
  like:'M7 10v11H3V10h4zm0 0c4-3 5-6 5-8 3 0 4 2 3 7h4a2 2 0 0 1 2 2.5l-1.8 7A3 3 0 0 1 16.3 21H7',
  dislike:'M7 14V3H3v11h4zm0 0c4 3 5 6 5 8 3 0 4-2 3-7h4a2 2 0 0 0 2-2.5l-1.8-7A3 3 0 0 0 16.3 3H7',
  news:'M3 3h18v18H3zM7 7h4v4H7zM15 7h2m-2 4h2M7 15h10M7 18h6',
  tune:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  send:'M3 4 22 12 3 20l3-8zm3 8h15',
  text:'M4 6h16m-8 1v13m-4 0h8',
  records:'M3 4h18v5H3zM5 9v11h14V9m-9 4h4',
  home:'M3 10 12 3l9 7v10h-6v-7H9v7H3z',
  feed:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  bulb:'M9 18c0-5-4-4-4-9a7 7 0 0 1 14 0c0 5-4 4-4 9zM10 21h4',
  projects:'M3 4h18v16H3zM8 9v6m4-6v3m4-3v8',
  clock:'M3 11a9 9 0 1 1 2 7M3 4v7h6m3-4v6l4 2',
  saved:'M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z',
  public:'M2 9 12 3l10 6H2zm3 3v6m5-6v6m4-6v6m5-6v6M2 21h20',
  users:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M8 3a4 4 0 1 0 .1 0M16 3a4 4 0 0 1 0 8m1 4q5 0 5 6',
  swap:'m4 7 4-4M4 7l4 4M4 7h15m1 10-4 4m4-4-4-4m4 4H5',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  down:'m6 9 6 6 6-6', right:'m9 6 6 6-6 6', left:'m15 6-6 6 6 6',
  bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0zm-2 6 5 5',
  plus:'M5 12h14M12 5v14', close:'m6 6 12 12M18 6 6 18',
  sort:'M4 6h16M4 12h11M4 18h6', chat:'M21 11a9 9 0 0 1-9 9q-2 0-4-1l-5 2 1-6a9 9 0 1 1 17-4Z',
  upvote:'M12 21V4m-7 7 7-7 7 7', downvote:'M12 3v17m-7-7 7 7 7-7',
  report:'M5 3h10l4 4v14H5zM9 11h6m-6 5h6M14 3v5h5',
  building:'M4 21V3h11v18m0-13h5v13M2 21h20M8 7h3m-3 4h3m-3 4h3',
  check:'m4 12 5 5L20 6', issue:'M12 3 1.8 20h20.4ZM12 9v4m0 3v.2',
  arrow:'M4 12h16m-6-6 6 6-6 6', globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-8 10 0 20 8-10 0-20',
  bolt:'M13 2 4 14h7l-1 8 10-13h-8z',
  water:'M12 2c-2 5-7 9-7 13a7 7 0 0 0 14 0c0-4-5-8-7-13Z',
  tool:'M13 10a6 6 0 0 1 7-7l-4 4 2 2 4-4a6 6 0 0 1-7 8L6 22l-4-4z',
  pin:'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  tag:'M3 3h10l9 9-10 10-9-9zM8 8h.2',
  megaphone:'M3 9h6l11-5v15L9 14H3zM9 9v5l2 6H7l-2-6',
  calendar:'M3 5h18v16H3zM3 10h18M8 3v4m8-4v4',
  medal:'m8 15-2 7 6-3 6 3-2-7M19 9a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-10 0 2 2 4-4',
  more:'M5 12h.3m6.5 0h.3m6.5 0h.3',menu:'M3 5h18M3 12h18M3 19h18',
  photo:'M3 4h18v16H3zM3 17l5-5 5 5 3-3 5 5M16 9a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  question:'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zm-2.5-12a2.5 2.5 0 0 1 5 0c0 1.7-2.5 2-2.5 4m0 3h.1',
  copy:'M9 9h12v12H9zM5 15H3V3h12v2', share:'M12 15V3m-4 4 4-4 4 4M5 13v8h14v-8'
};
function icon(name,size=19,filled=false) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled?'currentColor':'none'}" stroke="currentColor" stroke-width="${name==='more'?3.4:1.85}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
function avatar(a, size=38) {
  if(!a) return `<span class="tile">${icon('users')}</span>`;
  if(!a.face) return `<span class="initial" style="width:${size}px;height:${size}px">${esc(a.name.split(' ').slice(0,2).map(s=>s[0]).join(''))}</span>`;

  const index=a.face-1;
  return `<span class="avatar portrait" aria-hidden="true" style="--size:${size}px;background-position:${index%3*50}% ${Math.floor(index/3)*50}%"></span>`;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n=>'₹'+Number(n).toLocaleString('en-IN');
const stamp = (s,time=true) => new Date(s.length===10?s+'T12:00':s).toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',...(time?{hour:'numeric',minute:'2-digit'}:{})});
const ago = s => {
  const m=Math.floor((Date.now()-Date.parse(s))/60000);
  return m<1?'Just now':m<60?m+'m ago':m<1440?Math.floor(m/60)+'h ago':m<10080?Math.floor(m/1440)+'d ago':stamp(s,false);
};
const ref = p => (p.sid?'POST-':'GOV-')+String(p.id).padStart(4,'0');
const typeIcons={Proposal:'bulb',Issue:'issue',Update:'megaphone',Event:'calendar',Permission:'report',Promise:'medal',Complaint:'public','Is it just me?':'question'};
const kindClass=kind=>kind==='Is it just me?'?'JustMe':kind;

const descriptions={
  park:'Dirt path through the society garden under a large tree',
  water:'A thin stream of water from a tap above a bucket',
  road:'Potholes on the road near the society entrance'
};
function postPhoto(p){
  if (p.image) return p.image;
  if (p.demo && p.sid===1) return ({2:'water',11:'road'})[p.id];
}
function pic(key,cls='cover',description='Attached photo'){
  const sample=Object.hasOwn(descriptions,key);
  const url=sample?`/photos/${key}.jpg`:'/file/'+encodeURIComponent(key);
  const size=sample?'width="1240" height="620"':'';
  return `<img src="${url}" class="${cls}" ${size} alt="${esc(sample?descriptions[key]:description)}" ${cls==='postPhoto'?'loading="lazy"':''}>`;
}
function btn(action,text,cls='',x='') { return `<button type="button" class="${cls}" data-action="${action}" ${x}>${text}</button>`; }
const ib = (action,ico,desc,cls='')=>btn(action,icon(ico,20),`icon ${cls}`,`aria-label="${desc}" title="${desc}"`);
function empty(heading,text) { return `<div class="card empty">${icon('feed',29)}<h3>${heading}</h3><p>${text}</p></div>`; }
const roleBadge=role=>role==='President'?'<span class="roleTag">President</span>':'';
function bar(n){return `<div class="progress"><i style="width:${n}%"></i></div>`;}

const textSizes = Object.freeze([
  {id:'small',label:'Small',percent:90},
  {id:'standard',label:'Standard',percent:100},
  {id:'comfortable',label:'Comfortable',percent:110},
  {id:'large',label:'Large',percent:120},
  {id:'extra-large',label:'Extra large',percent:135}
]);
function normalizeTextSize(value){return textSizes.some(s=>s.id===value)?value:'standard';}
function textSizeChoices(value){
  const active=normalizeTextSize(value);
  return textSizes.map(s=>btn('textSize:'+s.id,
    '<span class="textSizeDot" aria-hidden="true"></span>',
    'textSizeOption','aria-pressed="'+(s.id===active)+'" aria-label="'+s.label+' text ('+s.percent+'%)" title="'+s.label+' text ('+s.percent+'%)"')).join('');
}

export {textSizes,normalizeTextSize,textSizeChoices,icon,avatar,esc,money,stamp,ago,ref,typeIcons,kindClass,postPhoto,pic,btn,ib,empty,roleBadge,bar};
