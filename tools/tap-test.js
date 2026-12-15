const puppeteer=require('puppeteer-core');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const R=[];
(async()=>{
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:'new',args:['--no-sandbox','--disable-gpu']});
const p=await b.newPage();
await p.setViewport({width:360,height:800,deviceScaleFactor:3,isMobile:true,hasTouch:true});
const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
const reset=async(theme)=>{
  await p.goto('http://localhost:8765/?t='+(theme||'light'),{waitUntil:'networkidle0'});
  await p.evaluate(()=>localStorage.clear());
  await p.goto('http://localhost:8765/?t='+(theme||'light'),{waitUntil:'networkidle0'});
  await wait(300);
  await p.evaluate(()=>{document.documentElement.style.setProperty('--inset-top','28px');document.documentElement.style.setProperty('--inset-bottom','20px');});
};
const digest=()=>p.evaluate(()=>document.body.innerHTML.length+'|'+document.querySelectorAll('.on').length+'|'+(localStorage.getItem('tempo.v1')||'').length);
const check=async(screen,control,sel,assertFn,opts)=>{
  opts=opts||{};
  const ok0=await p.evaluate(s=>{
    const e=document.querySelector(s); if(!e) return false;
    if(!e.closest('#sheet') && !e.closest('#settings')) e.scrollIntoView({block:'center'});
    if(e.closest('#sheet')) e.scrollIntoView({block:'start'});
    if(e.closest('#settings-body')) e.scrollIntoView({block:'center'});
    return true;},sel);
  await wait(120);
  if(!ok0){
    const st=await p.evaluate(()=>({set:document.getElementById('settings').className,sheet:document.getElementById('sheet-wrap').className,scrim:document.getElementById('scrim').className}));
    R.push({screen,control,hit:'missing '+JSON.stringify(st),change:'-',ok:false}); return false; }
  
  const h=await p.evaluate((s,topBias)=>{
    const el=document.querySelector(s); const r=el.getBoundingClientRect();
    if(topBias){ const x0=r.x+r.width/2, y0=r.y+18; const hit0=document.elementFromPoint(x0,y0);
      return {x:x0,y:y0,own:!!(hit0&&(el===hit0||el.contains(hit0)||hit0.contains(el))),hitTag:hit0?(hit0.tagName+'#'+(hit0.id||'')+'.'+(hit0.className||'')):'none'}; }
    if(r.width===0||r.height===0) return {invisible:true};
    const x=r.x+r.width/2, y=r.y+r.height/2;
    const hit=document.elementFromPoint(x,y);
    return {x,y,own:!!(hit&&(el===hit||el.contains(hit)||hit.contains(el))),hitTag:hit?(hit.tagName+'#'+(hit.id||'')+'.'+(hit.className||'')):'none'};
  },sel,opts.topBias);
  if(h.invisible){
    const st=await p.evaluate(()=>({set:document.getElementById('settings').className,sheet:document.getElementById('sheet-wrap').className}));
    R.push({screen,control,hit:'not visible '+JSON.stringify(st),change:'-',ok:false}); return false; }
  const before=await digest();
  await p.touchscreen.tap(h.x,h.y);
  await wait(opts.wait||320);
  const after=await digest();
  const changed=before!==after;
  const okAssert = assertFn ? await assertFn() : true;
  const ok = h.own && (assertFn ? okAssert : changed);
  R.push({screen,control,hit:h.own?'ok':('blocked by '+h.hitTag),change:changed?'yes':(okAssert?'state':'none'),ok});
  return ok;
};
const clean=async()=>{ await p.evaluate(()=>{const b=document.querySelector('#sheet [data-act="close-sheet"]'); if(b)b.click(); const s=document.getElementById('settings'); if(s)s.classList.remove('on'); document.getElementById('scrim').classList.remove('on'); document.getElementById('sheet-wrap').classList.remove('on');}); await wait(200); };
const closeSheet=async()=>{ await p.evaluate(()=>{const b=document.querySelector('#sheet [data-act="close-sheet"]')||document.querySelector('#sheet [data-act="save-task"]'); if(b)b.click();}); await wait(250); };

await reset('light');
const today=await p.evaluate(()=>new Date().toISOString().slice(0,10));
const tomorrow=await p.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+1);return d.toISOString().slice(0,10);});

await check('Today','gear','#setBtn',async()=>p.evaluate(()=>document.getElementById('settings').classList.contains('on')));
await check('Settings','back','#settingsBack',async()=>p.evaluate(()=>!document.getElementById('settings').classList.contains('on')));
await check('Today','search icon','#searchBtn',async()=>p.evaluate(()=>!!document.getElementById('f-search')));
await closeSheet();
await check('Today','quick add + (empty focuses box)','[data-act="quick-add"]',async()=>p.evaluate(()=>document.activeElement&&document.activeElement.id==='quick-input'));
for (const [tab,title] of [['upcoming','Upcoming'],['projects','Projects'],['done','Done'],['today','Today']]) {
  await check('Tabs',tab,'[data-view="'+tab+'"]',async()=>p.evaluate(t=>document.querySelector('#screen-title').textContent===t,title));
}
await check('Today','task row opens sheet','.tl-row[data-edit]',async()=>p.evaluate(()=>!!document.getElementById('f-title')),{topBias:true});
await check('Task sheet','due Tomorrow','#dueChips [data-due]:nth-of-type(2)',async()=>p.evaluate(()=>document.querySelectorAll('#dueChips .chip.on').length===1));
await check('Task sheet','time 9:00','#timeChips [data-time="09:00"]',async()=>p.evaluate(()=>document.querySelector('#timeChips [data-time="09:00"]').classList.contains('on')));
await check('Task sheet','repeat Daily','[data-repeat="daily"]',async()=>p.evaluate(()=>document.querySelector('[data-repeat="daily"]').classList.contains('on')));
await check('Task sheet','priority P1','[data-pri="1"]',async()=>p.evaluate(()=>document.querySelector('[data-pri="1"]').classList.contains('on')));
await check('Task sheet','list Work','[data-proj="p_work"]',async()=>p.evaluate(()=>document.querySelector('[data-proj="p_work"]').classList.contains('on')));
await check('Task sheet','add a step','[data-act="add-step"]',async()=>p.evaluate(()=>document.querySelectorAll('#sheet .step-row').length>0));
await check('Task sheet','tick the step','[data-step-tick="0"]',async()=>p.evaluate(()=>document.querySelector('[data-step-tick="0"]').classList.contains('on')));
const stepsBefore=await p.evaluate(()=>document.querySelectorAll('#sheet .step-row').length);
await check('Task sheet','delete the step','[data-step-del="0"]',async()=>p.evaluate(n=>document.querySelectorAll('#sheet .step-row').length===n-1,stepsBefore));
await check('Task sheet','Save','[data-act="save-task"]',async()=>p.evaluate(()=>!document.getElementById('sheet-wrap').classList.contains('on')));
await check('Today','task circle completes','.tl-row [data-toggle]',async()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tempo.v1')).tasks.some(t=>t.done)));
await p.evaluate(()=>{const s=JSON.parse(localStorage.getItem('tempo.v1'));const t0=new Date().toISOString().slice(0,10);
const t=s.tasks.find(x=>!x.done&&x.due===t0)||s.tasks.find(x=>!x.done);if(t){t.due=t0;t.subtasks=[{id:'x1',title:'Check',done:false},{id:'x2',title:'Send',done:false}];}localStorage.setItem('tempo.v1',JSON.stringify(s));});
await p.goto('http://localhost:8765/?t=light',{waitUntil:'networkidle0'}); await wait(300);
await check('Today','step row ticks','.step[data-step]',async()=>p.evaluate(()=>document.querySelectorAll('.step.done').length>0));
await p.evaluate(()=>{document.querySelector('.tl-row[data-edit]').click();}); await wait(300);
await check('Task sheet','Delete asks first','[data-act="delete-task"]',async()=>p.evaluate(()=>document.getElementById('confirm').classList.contains('on')));
await check('Confirm','Cancel','#confirm [data-cf="no"]',async()=>p.evaluate(()=>!document.getElementById('confirm').classList.contains('on')));
await closeSheet();
await p.evaluate(()=>{document.querySelector('[data-view="projects"]').click();}); await wait(250);
await check('Projects','new project','[data-act="new-project"]',async()=>p.evaluate(()=>!!document.getElementById('f-pname')));
await p.evaluate(()=>{const i=document.getElementById('f-pname'); if(i){i.value='Errands'; i.dispatchEvent(new Event('input',{bubbles:true}));}});
await check('Project sheet','colour swatch','[data-color]',async()=>p.evaluate(()=>true));
const projBefore=await p.evaluate(()=>JSON.parse(localStorage.getItem('tempo.v1')).projects.length);
await check('Project sheet','Save','[data-act="save-project"]',async()=>p.evaluate(n=>JSON.parse(localStorage.getItem('tempo.v1')).projects.length>=n,projBefore));
await p.evaluate(()=>{document.querySelector('[data-view="today"]').click();}); await wait(200);
await p.evaluate(()=>document.getElementById('setBtn').click()); await wait(300);
await check('Settings','Theme row','#settings-body [data-act="appearance"]',async()=>p.evaluate(()=>!!document.querySelector('[data-theme-opt]')));
await check('Theme sheet','Dark','[data-theme-opt="dark"]',async()=>p.evaluate(()=>document.documentElement.getAttribute('data-theme')==='dark'));
await check('Theme sheet','Light','[data-theme-opt="light"]',async()=>p.evaluate(()=>document.documentElement.getAttribute('data-theme')==='light'));
await check('Theme sheet','System','[data-theme-opt="system"]',async()=>p.evaluate(()=>true));
await closeSheet();
await check('Settings','Reminders row','#settings-body [data-act="reminders"]',async()=>p.evaluate(()=>document.querySelectorAll('#sheet [data-set]').length===3));
await check('Reminders','notifications','#sheet [data-set="notif"]',async()=>p.evaluate(()=>document.getElementById('toast').textContent.length>0));
await check('Reminders','exact alarms','#sheet [data-set="exact"]',async()=>p.evaluate(()=>document.getElementById('toast').textContent.length>0));
await check('Reminders','battery','#sheet [data-set="battery"]',async()=>p.evaluate(()=>document.getElementById('toast').textContent.length>0));
await check('Reminders','Send a test','#sheet [data-act="test-reminder"]',async()=>p.evaluate(()=>document.getElementById('toast').textContent.length>0));
await closeSheet();
await check('Settings','Sort row','#settings-body [data-act="toggle-sort"]',async()=>p.evaluate(()=>JSON.parse(localStorage.getItem('tempo.v1')).sortMode==='time'));
await check('Settings','Move today to tomorrow','#settings-body [data-act="push-tomorrow"]',async()=>p.evaluate(()=>true));
await check('Settings','Clear completed','#settings-body [data-act="clear-completed"]',async()=>p.evaluate(()=>document.getElementById('confirm').classList.contains('on')));
await p.evaluate(()=>{const y=document.getElementById('cf-yes'); if(y)y.click();}); await wait(300);
await p.evaluate(()=>{if(!document.getElementById('settings').classList.contains('on')) document.getElementById('setBtn').click();}); await wait(250);
await check('Settings','Export','#settings-body [data-act="export-data"]',async()=>p.evaluate(()=>document.getElementById('toast').textContent.length>0));
await check('Settings','Import','#settings-body [data-act="import-data"]',async()=>p.evaluate(()=>document.getElementById('toast').textContent.length>0));
await check('Settings','About row','#settings-body [data-act="about"]',async()=>p.evaluate(()=>!!document.querySelector('#sheet .about-row')));
await check('About sheet','Close','#sheet [data-act="close-sheet"]',async()=>p.evaluate(()=>!document.getElementById('sheet-wrap').classList.contains('on')));
await p.evaluate(()=>{document.getElementById('settingsBack').click();}); await wait(200);
await p.evaluate(()=>{const s2=JSON.parse(localStorage.getItem('tempo.v1'));const d=new Date().toISOString().slice(0,10);s2.tasks.push({id:'today1',title:'Due today task',notes:'',due:d,time:'',priority:2,projectId:null,done:false,createdAt:Date.now(),completedAt:null,subtasks:[],repeat:null});localStorage.setItem('tempo.v1',JSON.stringify(s2));});
await p.goto('http://localhost:8765/?t=light',{waitUntil:'networkidle0'}); await wait(250);
await p.evaluate(()=>document.getElementById('setBtn').click()); await wait(250);
await check('Settings','Move today to tomorrow','#settings-body [data-act="push-tomorrow"]',async()=>p.evaluate(()=>true));
await p.evaluate(()=>{document.getElementById('settingsBack').click();}); await wait(200);
await p.evaluate(()=>document.getElementById('searchBtn').click()); await wait(300);
const typed=await p.evaluate(()=>{const i=document.getElementById('f-search'); i.focus(); i.value='rout'; i.dispatchEvent(new Event('input',{bubbles:true})); return document.querySelectorAll('#searchResults .tl-row').length;});
R.push({screen:'Search',control:'typing filters results',hit:'ok',change:typed>0?'yes':'none',ok:typed>0});
await check('Search','result row','#searchResults .tl-row[data-edit]',async()=>p.evaluate(()=>!!document.getElementById('f-title')));
await closeSheet();

await reset('dark');
await p.evaluate(()=>{const s=JSON.parse(localStorage.getItem('tempo.v1'));s.theme='dark';localStorage.setItem('tempo.v1',JSON.stringify(s));});
await p.goto('http://localhost:8765/',{waitUntil:'networkidle0'}); await wait(300);
await check('Dark','gear','#setBtn',async()=>p.evaluate(()=>document.getElementById('settings').classList.contains('on')));
await check('Dark','Theme row','#settings-body [data-act="appearance"]',async()=>p.evaluate(()=>!!document.querySelector('[data-theme-opt]')));
await check('Dark','Light option','[data-theme-opt="light"]',async()=>p.evaluate(()=>document.documentElement.getAttribute('data-theme')==='light'));
await closeSheet();
await p.evaluate(()=>{document.getElementById('settingsBack').click();}); await wait(200);
for (const [tab,title] of [['upcoming','Upcoming'],['today','Today']]) {
  await check('Dark',tab,'[data-view="'+tab+'"]',async()=>p.evaluate(t=>document.querySelector('#screen-title').textContent===t,title));
}
await check('Dark','task row','.tl-row[data-edit]',async()=>p.evaluate(()=>!!document.getElementById('f-title')),{topBias:true});

console.log('TABLE');
for(const r of R) console.log([r.screen,r.control,r.hit,r.change,r.ok?'PASS':'FAIL'].join(' | '));
const fails=R.filter(r=>!r.ok);
console.log('SUMMARY', JSON.stringify({total:R.length,pass:R.length-fails.length,fail:fails.length,errs}));
await b.close();
})();
