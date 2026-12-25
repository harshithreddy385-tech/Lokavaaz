import { DatabaseSync } from 'node:sqlite';
import { createInterface } from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

const file=fileURLToPath(new URL('./data/lokavaaz.sqlite',import.meta.url));

// Select only display fields. Never load authentication secrets or file contents.
const accounts=`SELECT u.id AS ID,u.name AS Name,u.email AS Email,u.role AS Role,
  COALESCE(s.name,'Government desk') AS Society,
  (SELECT COUNT(*) FROM sessions x WHERE x.uid=u.id AND x.expires>?) AS "Valid sessions"
  FROM users u LEFT JOIN societies s ON s.id=u.sid`;
const reports=[
  {
    name:'Current logins',empty:'No unexpired sessions.',
    // Sessions have a seven-day lifetime. No separate login event is stored.
    sql:`SELECT u.name AS Name,u.role AS Role,
      CASE u.demo WHEN 1 THEN 'Demo' ELSE 'Registered' END AS Account,
      COALESCE(s.name,'Government desk') AS Society,
      datetime(x.expires/1000,'unixepoch','-7 days','localtime') AS "Session start (estimated)",
      datetime(x.expires/1000,'unixepoch','localtime') AS "Expires",
      u.id AS "User ID", u.email AS Email
      FROM sessions x JOIN users u ON x.uid=u.id LEFT JOIN societies s ON s.id=u.sid
      WHERE x.expires>? ORDER BY x.expires DESC`
  },
  {name:'Registered accounts',empty:'No registered accounts yet. Demo accounts are in option 3.',
    sql:accounts+' WHERE u.demo=0 ORDER BY u.id DESC'},
  {name:'Demo accounts',sql:accounts+' WHERE u.demo=1 ORDER BY u.id'},
  {name:'Societies',sql:`SELECT s.name AS Society,s.city AS City,
    CASE s.demo WHEN 1 THEN 'Demo' ELSE 'Registered' END AS Type,
    (SELECT COUNT(*) FROM users WHERE sid=s.id) AS Members,
    (SELECT COUNT(*) FROM posts WHERE sid=s.id) AS Posts
    FROM societies s ORDER BY s.id DESC`},
  {name:'Posts, votes and comment counts',sql:`SELECT p.id AS ID,p.title AS Title,p.kind AS Type,
    p.status AS Status,COALESCE(s.name,'Public board') AS Society,
    (SELECT COUNT(*) FROM votes WHERE pid=p.id AND value=1) AS Support,
    (SELECT COUNT(*) FROM votes WHERE pid=p.id AND value=-1) AS Oppose,
    (SELECT COUNT(*) FROM comments WHERE pid=p.id) AS Comments,
    datetime(p.created,'localtime') AS Posted
    FROM posts p LEFT JOIN societies s ON s.id=p.sid ORDER BY p.created DESC`},
  {name:'Work records',sql:`SELECT r.event AS Record,r.title AS Work,
    COALESCE(s.name,'Public board') AS Society,datetime(h.stamp,'localtime') AS "Reported complete",
    r.budget AS Budget,r.cost AS "Reported cost"
    FROM work_records r JOIN history h ON h.id=r.event JOIN posts p ON p.id=r.pid
    LEFT JOIN societies s ON s.id=p.sid ORDER BY r.event DESC`},
  {name:'Post and project activity',sql:`SELECT datetime(h.stamp,'localtime') AS Time,
    h.action AS Action,p.title AS Title,COALESCE(s.name,'Public board') AS Society,h.pid AS "Post ID"
    FROM history h JOIN posts p ON h.pid=p.id LEFT JOIN societies s ON s.id=p.sid
    ORDER BY h.stamp DESC,h.id DESC`}
];


// Display queries only. Table names from the window are never interpolated into SQL.
const tables={
  users:{
    label:'Users',
    hint:'Registered users appear first. Demo accounts have no email address.',
    sql:accounts.replace('u.email AS Email', "CASE u.demo WHEN 1 THEN 'Demo' ELSE 'Registered' END AS Account, u.email AS Email")+' ORDER BY u.demo,u.id'},
  sessions:{
    label:'Logins',
    hint:'Only valid sessions appear. Start times use the seven-day expiry. A session can outlast a browser window.',
    sql:reports[0].sql},
  societies:{label:'Societies',sql:reports[3].sql.replace('SELECT s.name','SELECT s.id AS ID,s.name')},
  posts:{
    label:'Posts',
    sql:`SELECT p.id AS ID,p.title AS Title,p.kind AS Type,p.status AS Status,u.name AS Author,
      p.topic AS Topic,p.body AS Description,COALESCE(s.name,'Public board') AS Society,
      p.location AS Location,p.progress AS Progress,p.budget AS Budget,p.due AS Due,
      datetime(p.created,'localtime') AS Posted,datetime(p.updated,'localtime') AS Updated,
      p.publicId AS "Public ID",p.urgent AS Urgent,p.requested AS Requested
      FROM posts p LEFT JOIN users u ON p.author=u.id LEFT JOIN societies s ON s.id=p.sid ORDER BY p.created DESC`},
  comments:{
    label:'Comments',
    sql:`SELECT c.id AS ID,u.name AS Author,c.body AS Comment,p.title AS Post,
      datetime(c.created,'localtime') AS Posted,c.pid AS "Post ID"
      FROM comments c JOIN users u ON c.author=u.id JOIN posts p ON c.pid=p.id ORDER BY c.id DESC`},
  votes:{
    label:'Votes',hint:'Totals by post. Individual voting choices stay private.',
    sql:`SELECT p.id AS "Post ID",p.title AS Post,count(*) AS Votes,
      sum(v.value=1) AS Support,sum(v.value=-1) AS Oppose
      FROM votes v JOIN posts p ON v.pid=p.id GROUP BY v.pid ORDER BY p.created DESC`},
  saved:{
    label:'Bookmarks',hint:'Totals by post. Individual bookmark lists stay private.',
    sql:`SELECT p.id AS "Post ID",p.title AS Post,count(*) AS Bookmarks
      FROM saved b JOIN posts p ON b.pid=p.id GROUP BY b.pid ORDER BY p.created DESC`},
  history:{
    label:'Activity',
    sql:`SELECT h.id AS ID,datetime(h.stamp,'localtime') AS Time,h.action AS Action,
      h.actor AS Author,p.title AS Post,h.note AS Note,h.pid AS "Post ID"
      FROM history h JOIN posts p ON h.pid=p.id ORDER BY h.stamp DESC,h.id DESC`},
  work_records:{
    label:'Work records',
    sql:`SELECT w.event AS Record,w.title AS Work,h.actor AS "Reported by",
      datetime(h.stamp,'localtime') AS "Reported complete",w.budget AS Budget,
      w.cost AS Cost,w.due AS Due,w.pid AS "Post ID",h.note AS Evidence
      FROM work_records w JOIN history h ON h.id=w.event ORDER BY w.event DESC`},
  files:{
    label:'Photos',hint:'Uploaded photo details. The built-in demo pictures live in the app folder.',
    sql:`SELECT f.mime AS Format,length(f.content) AS Bytes,COALESCE(s.name,'Public board') AS Society,
      (SELECT title FROM posts WHERE image=f.id LIMIT 1) AS Post,
      (SELECT action FROM history WHERE image=f.id LIMIT 1) AS Activity
      FROM files f LEFT JOIN societies s ON s.id=f.sid ORDER BY f.rowid DESC`}
};
function browse(key,dbFile=file){
  if(!Object.hasOwn(tables,key))throw new Error('Unknown table');
  const db=new DatabaseSync(dbFile,{readOnly:true});
  try{
    const table=tables[key], statement=db.prepare(table.sql);
    const columns=statement.columns().map(c=>c.name);
    const rows=statement.all(...(table.sql.includes('?')?[Date.now()]:[]));
    const list=Object.entries(tables).map(([name,{label}])=>({name,label}));
    return {list,key,label:table.label,hint:table.hint||'Select a row to read all fields below. Click a column heading to sort.',columns,rows};
  }finally{db.close();}
}

function readReport(number,dbFile=file,now=Date.now()){
  if(!Number.isInteger(number)||number<1||number>reports.length)throw new Error('Choose a listed report.');
  const {sql}=reports[number-1];
  const db=new DatabaseSync(dbFile,{readOnly:true});
  try{
    const query=db.prepare(sql);
    return sql.includes('?')?query.all(now):query.all();
  }finally{db.close();}
}

// Send data through standard input only. No temporary export or web server.
const gridScript=`
  $ErrorActionPreference = 'Stop'
  [Console]::InputEncoding = [System.Text.Encoding]::UTF8
  $report = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
  $report.rows | Out-GridView -Title $report.title -Wait
`;
function showReport(number,grid){
  const report=reports[number-1];
  const rows=readReport(number);
  if(!rows.length){console.log(report.empty||'No records yet.');return;}
  const title='Lokavaaz  |  '+report.name+'  |  '+rows.length+' rows  |  Read only';
  console.log(title);
  if(grid && process.platform==='win32'){
    const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const result=spawnSync(exe,['-NoProfile','-STA','-Command',gridScript],{
      input:JSON.stringify({title,rows}),encoding:'utf8'
    });
    if(result.status===0)return;
    console.log('Grid unavailable. Showing the table here.');
  }
  console.table(rows);
}
async function main(){
  if(process.argv[2]==='--table'){
    process.stdout.write(JSON.stringify(browse(process.argv[3])));
    return;
  }
  console.log('\n  LOKAVAAZ    |    Local database    |    Read only\n');
  console.log('  Current logins are unexpired sessions. One person can have several.');
  console.log('  Times are local. Session starts are estimated from the 7-day expiry.');
  console.log('  This is not an online indicator or a history of previous logins.\n');
  const choice=process.argv[2];
  if(choice!==undefined){showReport(Number(choice),false);return;}
  const menu=reports.map((r,i)=>`    ${i+1}    ${r.name}`).join('\n');
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  try{
    while(true){
      console.log(menu+'\n    0    Exit\n');
      const n=(await prompt.question('  Choose a number and press Enter > ')).trim();
      if(['0','q','exit'].includes(n.toLowerCase()))break;
      if(!/^[1-7]$/.test(n)){console.log('Choose 1 to 7 or 0 to exit.');continue;}
      console.log('  Close the table to return. Choose the same number to refresh.');
      showReport(Number(n),true);
      console.log('');
    }
  }finally{prompt.close();}
}

export {readReport,browse};
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(err=>{
    console.error('Could not open this report. Run start.cmd once to create the database.');
    console.error(err.message);
    process.exitCode=1;
  });
}
