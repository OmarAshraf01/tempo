/* Tempo test suite. Runs the real app in Chrome and checks behaviour, not markup. */
const {puppeteer,serve,wait}=require('./harness');
const R=[]; let fails=0;
function ok(name,cond,detail){R.push({name,pass:!!cond,detail:cond?'':(detail||'')});if(!cond)fails++;}
function eq(name,actual,expected){
  const a=JSON.stringify(actual), e=JSON.stringify(expected);
  ok(name,a===e,'got '+a+' want '+e);
}
const SEED=`(()=>{
  const pad=n=>n<10?'0'+n:''+n; const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  const now=new Date(); const T=iso(now); const add=n=>iso(new Date(now.getFullYear(),now.getMonth(),now.getDate()+n));
  const mk=(o)=>Object.assign({id:'k'+Math.random().toString(36).slice(2,8),title:'',notes:'',due:null,time:null,
    priority:3,projectId:null,done:false,createdAt:Date.now(),completedAt:null,subtasks:[],repeat:null},o);
  const P=[{id:'p_work',name:'Work',color:'#1e88e5'},{id:'p_home',name:'Home',color:'#fb8c00'}];
  const tasks=[
    mk({id:'a1',title:'Overdue thing',due:add(-2),priority:1,projectId:'p_work'}),
    mk({id:'a2',title:'Today thing',due:T,time:'09:00',priority:2,projectId:'p_home',labels:['errand','home']}),
    mk({id:'a3',title:'Tomorrow thing',due:add(1),priority:3,projectId:'p_work',labels:['errand']}),
    mk({id:'a4',title:'Undated inbox',projectId:null,labels:['errand']}),
    mk({id:'a5',title:'Undated home',projectId:'p_home'}),
    mk({id:'a6',title:'Daily standup',due:T,time:'08:00',repeat:'daily',projectId:'p_work'})
  ];
  localStorage.setItem('tempo.v1',JSON.stringify({version:2,projects:P,tasks:tasks,tipDismissed:true,theme:'light',view:'today'}));
})()`;

(async()=>{
  const srv=await serve(8765);
  const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:'new',args:['--no-sandbox','--disable-gpu']});
  const p=await b.newPage();
  await p.setViewport({width:360,height:780,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  const errs=[]; p.on('pageerror',e=>errs.push('pageerror: '+e.message));
  p.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text());});
  const load=async()=>{await p.goto('http://localhost:8765/?t=light',{waitUntil:'networkidle0'});await wait(160);};
  await p.goto('http://localhost:8765/?t=light',{waitUntil:'networkidle0'});
  await p.evaluate(SEED);
  await load();
  const ev=(fn,...a)=>p.evaluate(fn,...a);

  /* ---------- parsing ---------- */
  const Q=(t)=>ev(s=>window.TempoTest.parseQuick(s),t);
  const T=await ev(()=>window.TempoTest.todayISO());
  const ADD=(n)=>ev((s,n)=>window.TempoTest.addDays(s,n),T,n);
  const DOW=(n)=>ev((s,n)=>{const d=window.TempoTest.parseISO(window.TempoTest.addDays(s,n));return d.getDay();},T,n);
  let r;
  r=await Q('Dentist Friday at 4pm');
  eq('parse: title trimmed of the date',r.title,'Dentist');
  eq('parse: "at 4pm" becomes 16:00',r.time,'16:00');
  eq('parse: "Friday" is the next Friday',r.due,await ADD(((5-await DOW(0))+7)%7));

  r=await Q('buy milk tomorrow');
  eq('parse: "tomorrow"',r.due,await ADD(1));
  eq('parse: words kept in title',r.title,'Buy milk');

  r=await Q('call mom p1');
  eq('parse: p1 priority',r.priority,1);
  eq('parse: p1 removed from title',r.title,'Call mom');

  r=await Q('pay bill !!');
  eq('parse: "!!" is P1',r.priority,1);

  r=await Q('gym every day');
  eq('parse: every day repeats daily',r.repeat,'daily');
  eq('parse: a repeat with no date starts today',r.due,T);

  r=await Q('standup at 9:30');
  eq('parse: 24h time',r.time,'09:30');

  r=await Q('submit #work');
  eq('parse: #work picks the list',r.projectId,'p_work');
  eq('parse: #work removed from title',r.title,'Submit');

  r=await Q('in 3 days');
  eq('parse: "in 3 days"',r.due,await ADD(3));

  r=await Q('plan next week');
  eq('parse: "next week"',r.due,await ADD(7));

  r=await Q('review every monday');
  eq('parse: every monday repeats weekly',r.repeat,'weekly');
  ok('parse: every monday due is a Monday',await ev(d=>window.TempoTest.parseISO(d).getDay(),r.due)===1);

  /* ---------- dates ---------- */
  eq('date: addDays across a month end','2026-01-31'==='2026-01-31'?await ev(()=>window.TempoTest.addDays('2026-01-31',1)):null,'2026-02-01');
  eq('date: addDays across a year end',await ev(()=>window.TempoTest.addDays('2026-12-31',1)),'2027-01-01');
  eq('date: diffDays over a month',await ev(()=>window.TempoTest.diffDays('2026-12-16','2027-01-05')),20);
  eq('date: nextDue daily',await ev(()=>window.TempoTest.nextDue('2026-12-16','daily')),'2026-12-17');
  eq('date: nextDue weekly',await ev(()=>window.TempoTest.nextDue('2026-12-16','weekly')),'2026-12-23');
  eq('date: nextDue monthly',await ev(()=>window.TempoTest.nextDue('2026-12-16','monthly')),'2027-01-16');
  eq('date: monthly clamps a short month',await ev(()=>window.TempoTest.nextDue('2026-01-31','monthly')),'2026-02-28');
  eq('date: week starts Monday',await ev(()=>window.TempoTest.weekStartOf('2026-12-16')),'2026-12-14');
  eq('time: 00:00',await ev(()=>window.TempoTest.fmtTime('00:00')),'12:00 AM');
  eq('time: 12:00',await ev(()=>window.TempoTest.fmtTime('12:00')),'12:00 PM');
  eq('time: 13:05',await ev(()=>window.TempoTest.fmtTime('13:05')),'1:05 PM');

  /* ---------- filters ---------- */
  eq('filter: tasksForDate returns only that day',await ev(d=>window.TempoTest.tasksForDate(d).map(t=>t.id),T),['a6','a2']);
  eq('filter: overdue excludes today and done',await ev(()=>window.TempoTest.overdueTasks().map(t=>t.id)),['a1']);
  eq('filter: priority sort puts P1 first',await ev(()=>window.TempoTest.sortTasks(window.TempoTest.activeTasks())[0].id),'a1');
  eq('filter: time sort puts the earliest time first',await ev(()=>{const s=window.TempoTest.state();s.sortMode='time';const out=window.TempoTest.sortTasks(window.TempoTest.activeTasks()).filter(t=>t.due).map(t=>t.id);s.sortMode='priority';return out;}),['a1','a6','a2','a3']);

  /* ---------- ui: navigation ---------- */
  const tabs=await ev(()=>[...document.querySelectorAll('.tab')].map(t=>t.getAttribute('data-view')));
  eq('nav: four tabs',tabs,['today','upcoming','browse','search']);
  const title=()=>ev(()=>document.getElementById('screen-title').textContent);
  for(const [v,want] of [['upcoming','Upcoming'],['browse','Browse'],['search','Search'],['today','Today']]){
    await ev(vv=>document.querySelector('.tab[data-view="'+vv+'"]').click(),v);
    await wait(120);
    eq('nav: '+v+' tab shows '+want,await title(),want);
  }

  /* ---------- ui: month strip ---------- */
  await ev(()=>document.querySelector('.tab[data-view="upcoming"]').click());
  await wait(150);
  eq('strip: seven days',await ev(()=>document.querySelectorAll('.ms-day').length),7);
  eq('strip: today is marked',await ev(()=>document.querySelectorAll('.ms-day.today').length),1);
  const strip0=await ev(()=>[...document.querySelectorAll('.ms-day')].map(x=>x.getAttribute('data-day')));
  await ev(()=>document.querySelector('[data-act="strip-next"]').click());
  await wait(150);
  const strip1=await ev(()=>[...document.querySelectorAll('.ms-day')].map(x=>x.getAttribute('data-day')));
  eq('strip: next week shifts seven days',await ev((a,b)=>window.TempoTest.diffDays(a[0],b[0]),strip0,strip1),7);
  await ev(()=>document.querySelector('[data-act="strip-prev"]').click());
  await wait(150);
  eq('strip: previous week comes back',await ev(()=>[...document.querySelectorAll('.ms-day')].map(x=>x.getAttribute('data-day'))),strip0);

  const target=await ADD(3);
  const hit=await ev(d=>{const el=document.querySelector('.ms-day[data-day="'+d+'"]');return el?true:false;},target);
  ok('strip: the tapped day is in the strip',hit);
  await ev(d=>document.querySelector('.ms-day[data-day="'+d+'"]').click(),target);
  await wait(250);
  ok('strip: tapping a day marks it',await ev(d=>!!document.querySelector('.ms-day[data-day="'+d+'"].on'),target));
  ok('strip: tapping a day shows its section',await ev(d=>!!document.getElementById('day-'+d),target));

  /* ---------- ui: add on a day ---------- */
  await ev(d=>document.querySelector('#day-'+d+' [data-act="add-on"]').click(),target);
  await wait(250);
  ok('day add: the sheet opens',await ev(()=>document.getElementById('sheet-wrap').classList.contains('on')));
  eq('day add: the due chip matches the day',await ev(()=>{const c=document.querySelector('#dueField .chip.on');return c?c.textContent.trim():null;}),
    await ev(d=>window.TempoTest.shortDate(d),target));
  await ev(()=>document.querySelector('#sheet [data-act="close-sheet"]').click());
  await wait(200);

  /* ---------- ui: unplanned ---------- */
  await ev(()=>document.querySelector('.tab[data-view="browse"]').click());
  await wait(150);
  eq('browse: unplanned count',await ev(()=>document.querySelector('[data-view="unplanned"] .proj-val').textContent),'2');
  await ev(()=>document.querySelector('[data-view="unplanned"]').click());
  await wait(200);
  eq('unplanned: title',await title(),'Unplanned');
  eq('unplanned: only undated tasks',await ev(()=>[...document.querySelectorAll('#view .tl-title')].map(x=>x.textContent)),['Undated inbox','Undated home']);

  /* ---------- ui: browse counts ---------- */
  await ev(()=>document.querySelector('.tab[data-view="browse"]').click());
  await wait(150);
  eq('browse: inbox count',await ev(()=>document.querySelector('[data-project="inbox"] .proj-sub').textContent),'1 task');
  eq('browse: lists listed',await ev(()=>document.querySelectorAll('[data-project="p_work"],[data-project="p_home"]').length),2);

  /* ---------- ui: search ---------- */
  await ev(()=>document.querySelector('.tab[data-view="search"]').click());
  await wait(150);
  await ev(()=>{const i=document.getElementById('search-input');i.value='undated';i.dispatchEvent(new Event('input',{bubbles:true}));});
  await wait(200);
  eq('search: filters as you type',await ev(()=>document.querySelectorAll('#searchBody .tl-row').length),2);
  await ev(()=>{const i=document.getElementById('search-input');i.value='zzzz';i.dispatchEvent(new Event('input',{bubbles:true}));});
  await wait(200);
  eq('search: no match state',await ev(()=>document.querySelectorAll('#searchBody .tl-row').length),0);
  ok('search: shows a no-match message',await ev(()=>document.getElementById('searchBody').textContent.indexOf('No match')>=0));
  await ev(()=>document.querySelector('[data-act="search-clear"]').click());
  await wait(200);
  eq('search: clear empties the field',await ev(()=>document.getElementById('search-input').value),'');

  /* ---------- ui: quick add ---------- */
  await ev(()=>document.querySelector('.tab[data-view="today"]').click());
  await wait(150);
  await ev(()=>{const i=document.getElementById('quick-input');i.value='Quick added thing';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-act="quick-add"]').click();});
  await wait(250);
  eq('quick add: lands on today',await ev(()=>{const s=window.TempoTest.state();const t=s.tasks.filter(x=>x.title==='Quick added thing')[0];return t?t.due:null;}),T);
  ok('quick add: visible on Today',await ev(()=>document.getElementById('view').textContent.indexOf('Quick added thing')>=0));

  /* ---------- ui: sheet with calendar ---------- */
  await ev(()=>document.querySelector('[data-act="new-task"]').click());
  await wait(300);
  await ev(()=>{document.getElementById('f-title').value='calendar picked';});
  await ev(()=>document.querySelector('[data-act="cal-toggle"]').click());
  await wait(200);
  ok('sheet: the calendar opens',await ev(()=>!!document.querySelector('.cal-grid')));
  const pick=await ev(()=>{const cells=[...document.querySelectorAll('.cal-d:not(.out)')];const last=cells[cells.length-1];return last.getAttribute('data-cal');});
  await ev(d=>document.querySelector('.cal-d[data-cal="'+d+'"]').click(),pick);
  await wait(200);
  ok('sheet: picking a day closes the calendar',await ev(()=>!document.querySelector('.cal-grid')));
  await ev(()=>document.querySelector('[data-act="save-task"]').click());
  await wait(300);
  eq('sheet: saved with the picked date',await ev(()=>{const s=window.TempoTest.state();const t=s.tasks.filter(x=>x.title==='calendar picked')[0];return t?t.due:null;}),pick);

  /* ---------- ui: complete + repeat ---------- */
  const before=await ev(()=>window.TempoTest.state().tasks.filter(t=>t.done).length);
  await ev(()=>document.querySelector('[data-toggle="a2"]').click());
  await wait(250);
  eq('complete: done count rises',await ev(()=>window.TempoTest.state().tasks.filter(t=>t.done).length),before+1);
  ok('complete: the row is marked done',await ev(()=>{const r=document.querySelector('#view [data-toggle="a2"]');return !!(r&&r.closest('.tl-row').classList.contains('done'));}));
  const n0=await ev(()=>window.TempoTest.state().tasks.length);
  await ev(()=>document.querySelector('[data-toggle="a6"]').click());
  await wait(250);
  eq('repeat: completing spawns the next one',await ev(()=>window.TempoTest.state().tasks.length),n0+1);
  eq('repeat: the new one is dated tomorrow',await ev(()=>{const s=window.TempoTest.state();const t=s.tasks.filter(x=>x.title==='Daily standup'&&!x.done)[0];return t.due;}),await ADD(1));

  /* ---------- ui: delete ---------- */
  const delId=await ev(()=>{const s=window.TempoTest.state();const t=s.tasks.filter(x=>x.title==='Quick added thing')[0];return t?t.id:null;});
  await ev(id=>document.querySelector('#view [data-edit="'+id+'"]').click(),delId);
  await wait(300);
  await ev(()=>document.querySelector('[data-act="delete-task"]').click());
  await wait(200);
  await ev(()=>document.querySelector('#cf-yes').click());
  await wait(250);
  eq('delete: task removed',await ev(()=>window.TempoTest.state().tasks.filter(t=>t.title==='Quick added thing').length),0);

  /* ---------- persistence ---------- */
  const snapshot=await ev(()=>window.TempoTest.state().tasks.length);
  await p.reload({waitUntil:'networkidle0'});
  await wait(250);
  eq('persistence: tasks survive a reload',await ev(()=>window.TempoTest.state().tasks.length),snapshot);
  ok('persistence: the picked-date task is still there',await ev(()=>window.TempoTest.state().tasks.some(t=>t.title==='calendar picked')));

  /* ---------- labels ---------- */
  await ev(()=>document.querySelector('.tab[data-view="browse"]').click());
  await wait(150);
  eq('labels: browse lists every label',await ev(()=>[...document.querySelectorAll('[data-label-view] .proj-name')].map(x=>x.textContent)),['errand']);
  eq('labels: the count is open tasks only',await ev(()=>document.querySelector('[data-label-view="errand"] .proj-sub').textContent),'2 open');
  await ev(()=>document.querySelector('[data-label-view="errand"]').click());
  await wait(200);
  eq('labels: the label view shows its tasks',await ev(()=>[...document.querySelectorAll('#view .tl-title')].map(x=>x.textContent)),['Tomorrow thing','Undated inbox','Today thing']);
  ok('labels: the finished one is marked done',await ev(()=>{const r=[...document.querySelectorAll('#view .tl-row')].filter(x=>x.textContent.indexOf('Today thing')>=0)[0];return !!(r&&r.classList.contains('done'));}));
  eq('labels: title carries the label',await ev(()=>document.getElementById('screen-title').textContent),'#errand');
  await ev(()=>document.querySelector('#backBtn').click());
  await wait(200);
  eq('labels: back returns to Browse',await ev(()=>document.getElementById('screen-title').textContent),'Browse');

  /* ---------- label parsing ---------- */
  r=await Q('call the bank @errand');
  eq('parse: @label is read',r.labels,['errand']);
  eq('parse: @label leaves the title',r.title,'Call the bank');

  /* ---------- sheet labels ---------- */
  await ev(()=>document.querySelector('.tab[data-view="today"]').click());
  await wait(150);
  await ev(()=>document.querySelector('[data-edit="a2"]').click());
  await wait(300);
  eq('sheet: labels load on an existing task',await ev(()=>[...document.querySelectorAll('#labelField .chip.on')].map(x=>x.textContent)),['#errand','#home']);
  await ev(()=>document.querySelector('[data-label="errand"]').click());
  await wait(150);
  eq('sheet: tapping a label removes it',await ev(()=>[...document.querySelectorAll('#labelField .chip.on')].map(x=>x.textContent)),['#home']);
  await ev(()=>{document.getElementById('f-label').value='urgent';document.querySelector('[data-act="add-label"]').click();});
  await wait(150);
  ok('sheet: a new label is added',await ev(()=>[...document.querySelectorAll('#labelField .chip')].some(x=>x.textContent==='#urgent')));
  await ev(()=>document.querySelector('[data-act="save-task"]').click());
  await wait(250);
  eq('sheet: labels saved on the task',await ev(()=>window.TempoTest.state().tasks.filter(t=>t.id==='a2')[0].labels),['home','urgent']);

  /* ---------- stats ---------- */
  await ev(()=>document.querySelector('.tab[data-view="browse"]').click());
  await wait(150);
  await ev(()=>document.querySelector('[data-act="open-stats"]').click());
  await wait(250);
  eq('stats: title',await ev(()=>document.getElementById('screen-title').textContent),'Stats');
  eq('stats: fourteen bars',await ev(()=>document.querySelectorAll('.bar-col').length),14);
  eq('stats: all-time matches the store',await ev(()=>{const s=window.TempoTest.state();return document.querySelectorAll('.stat b')[3].textContent;}),String(await ev(()=>window.TempoTest.state().tasks.filter(t=>t.done).length)));
  ok('stats: a bar per list',await ev(()=>document.querySelectorAll('.stat-row').length>=3));
  await ev(()=>document.querySelector('#backBtn').click());
  await wait(200);
  eq('stats: back returns to Browse',await ev(()=>document.getElementById('screen-title').textContent),'Browse');

  /* ---------- import ---------- */
  await ev(()=>window.tempoImport(JSON.stringify({version:2,projects:[{id:'p_x',name:'X',color:'#00897b'}],tasks:[{id:'z1',title:'imported',due:null,time:null,priority:3,projectId:'p_x',done:false,createdAt:1,completedAt:null,subtasks:[]}],tipDismissed:true,theme:'light'})));
  await wait(250);
  eq('import: replaces the store',await ev(()=>window.TempoTest.state().tasks.length),1);

  /* ---------- errors ---------- */
  await ev(()=>{document.getElementById('settings').classList.remove('on');});
  for(const v of ['today','upcoming','browse','search']){
    await ev(vv=>document.querySelector('.tab[data-view="'+vv+'"]').click(),v);
    await wait(150);
  }
  eq('runtime: no page or console errors',errs,[]);

  /* ---------- report ---------- */
  const lines=R.map((x,i)=>(x.pass?'PASS':'FAIL')+'  '+String(i+1).padStart(2,'0')+'  '+x.name+(x.pass?'':'   <- '+x.detail));
  const out=lines.join('\n')+'\n\n'+(R.length-fails)+' passed, '+fails+' failed, '+R.length+' total\n';
  console.log(out);
  await b.close(); srv.close();
  process.exit(fails?1:0);
})();
