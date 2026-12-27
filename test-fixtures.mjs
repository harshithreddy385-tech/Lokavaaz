// Fictional starter data. No sample identity can join a real, private society.
export function seed(run) {
  const ago = mins => new Date(Date.now()-mins*60000).toISOString();
  const day = days => ago(-days*1440).slice(0,10);
  run("INSERT INTO societies(id,name,city,invite,demo) VALUES(1,'Greenview Residency','Bengaluru',NULL,1)");
  const names = ['Aarav Mehta','Meera Iyer','Kiran Das','Ananya Rao','Rohan Kapoor','Zoya Shah','Dev Nair','Isha Sen','Nikhil Rao'];
  for (let id=1;id<=129;id++) {
    const role=id===2?'President':id===3?'Official':'Resident';
    run('INSERT INTO users(id,sid,name,role,demo,face) VALUES (?,?,?,?,1,?)',id,id===3?null:1,names[id-1] || 'Member '+id,role,(id-1)%9+1);
  }
  function entry(id,who,kind,topic,title,body,minutes,up,down,status='Open',progress=0,budget=null,due=null,image=null) {
    const stamp=ago(minutes);
    run(`INSERT INTO posts(id,sid,author,kind,topic,title,body,status,created,updated,due,budget,progress,image,demo,location,public_city)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`,id,who?1:null,who,kind,topic,title,body,status,stamp,stamp,due,budget,progress,image,who?'':'Bengaluru · Ward 18',who?'':'Bengaluru');
    for (let i=0;i<up+down;i++) run('INSERT INTO votes VALUES(?,?,?)',id,i+5,i<up?1:-1);
    run('INSERT INTO history(pid,actor,action,note,stamp,image) VALUES(?,?,?,?,?,?)',id,who?names[who-1]:'Society representative',who?kind+' posted':'Submitted to '+topic,body,stamp,image);
  }
  function log(pid,who,action,note,mins) {
    run('INSERT INTO history(pid,actor,action,note,stamp) VALUES(?,?,?,?,?)',pid,who,action,note,ago(mins));
    run('UPDATE posts SET updated=? WHERE id=?',ago(mins),pid);
  }
  entry(1,4,'Proposal','Environment','A walking trail around our central park','Can we add a shaded walking path with benches and solar lights around the park? It would make evening walks easier for everyone, especially our seniors.',120,48,3,'Open',0,85000,null,'park');
  entry(2,5,'Issue','Water','Low water pressure in Block B','The water pressure on the upper floors has been unusually low for three mornings. Could maintenance check the supply line and overhead tank?',244,27,1);
  entry(3,2,'Update','Community','Community meeting this Sunday','Join us at the clubhouse at 10 am to discuss the park proposal and maintenance plan. Please add any questions below.',380,0,0,'Published');
  entry(4,6,'Proposal','Safety','Add a pedestrian crossing near Gate 2','A painted crossing and signs would make the entrance easier to navigate during the morning rush.',1440,33,2,'Open',0,12000);
  entry(5,7,'Event','Community','Weekend book exchange','Bring a favourite book to swap at the clubhouse on Saturday at 4 pm. Everyone is welcome.',1770,0,0,'Published',0,null,day(4));
  entry(6,7,'Proposal','Infrastructure','Solar streetlights','Replace 20 existing fixtures with solar-powered lights along the internal roads.',28800,69,6,'In progress',75,145000,day(8));
  entry(7,8,'Promise','Maintenance','Clubhouse renovation','Repair the roof and repaint the community room before the next society meeting.',24000,39,3,'In progress',40,92000,day(14));
  entry(8,9,'Issue','Water','Rainwater harvesting','Restore the two recharge pits by the north wall and reconnect the rooftop downpipes.',19800,59,3,'In progress',60,35000,day(20));
  entry(9,6,'Permission','Community','Use the courtyard for a plant swap','Requesting use of the courtyard from 9 am to noon for our monthly plant exchange.',3520,16,0,'Granted',0,null,day(12));
  entry(10,4,'Issue','Maintenance','Repair the main gate hinge','Replace the loose hinge that is stopping the gate from closing properly.',32600,20,0,'Verified',100,3200,day(-2));
  entry(11,5,'Issue','Infrastructure','Damaged road outside the east entrance','The road surface has broken up near the turn into our society. Please refer this to the roads department.',5700,21,0,'Escalated');
  entry(12,null,'Complaint','Roads & transport','Repair the road near East Park junction','A stretch of broken surface near East Park junction needs repair. Please inspect the eastbound lane.',4100,0,0,'In progress',45);
  entry(13,null,'Complaint','Water supply','Irregular water supply on Lake Road','Water supply has been intermittent across Lake Road for the last three mornings.',510,0,0,'Submitted');
  run('UPDATE posts SET publicId=12 WHERE id=11');
  log(11,names[1],'Escalated to Roads & transport','Public reference GOV-0012',4100);
  log(12,names[2],'Progress updated to 45%','Site inspection complete. The road crew is preparing the base layer.',2220);
  log(2,names[4],'Escalation requested','Please follow up with the water team if the building checks are clear.',190);
  run('UPDATE posts SET requested=1 WHERE id=2');
  for(const id of [6,7,8,10]) log(id,names[1],'Approved by president','Budget and scope approved at the committee meeting.',17500+id);
  log(6,names[1],'Progress updated to 75%','15 of 20 lights are installed. Wiring checks are in progress.',72);
  log(7,names[1],'Progress updated to 40%','Roof repairs are complete. Painting is next.',1560);
  log(8,names[1],'Progress updated to 60%','Both pits are cleared. Downpipe installation is underway.',2680);
  log(9,names[1],'Granted by president','Approved until noon. Please leave the courtyard clean.',1290);
  log(10,names[1],'Completion submitted','Maintenance log 042 records a new hinge and a closing test.',7200);
  log(10,names[4],'Verified by resident','The gate closes properly again.',2700);
  for(const [pid,user,text,minutes] of [
    [1,5,'A level surface would help wheelchair users too.',101],[1,2,'We can request two estimates and compare materials at the next meeting.',88],
    [1,6,'Could we add a bench near the banyan tree?',55],[1,7,'I would be happy to help with planting along the trail.',33],
    [2,8,'We have the same issue on the sixth floor.',210],[2,2,'I have asked maintenance to check the tank this afternoon.',150],
    [3,9,'Can we discuss cycle parking at the meeting?',205],[4,4,'Please include the crossing in the next round of road marking.',1200]
  ]) run('INSERT INTO comments(pid,author,body,created) VALUES(?,?,?,?)',pid,user,text,ago(minutes));
}
