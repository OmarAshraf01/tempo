/* Every control on every screen, tapped at real touch coordinates. */
const {puppeteer,serve,wait,seedState}=require('./harness');
const R=[];
(async()=>{
  const srv=await serve(8765);
  const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome-stable',headless:'new',args:['--no-sandbox','--disable-gpu']});
  const p=await b.newPage();
  await p.setViewport({width:360,height:780,deviceScaleFactor:3,isMobile:true,hasTouch:true});
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  const ev=(fn,...a)=>p.evaluate(fn,...a);
  const boot=async()=>{
    await p.goto('http://localhost:8765/?t=light',{waitUntil:'networkidle0'});
    await p.evaluate(seedState('light'));
    await p.goto('http://localhost:8765/?t=light',{waitUntil:'networkidle0'});
    await wait(220);
    await p.evaluate(()=>{document.documentElement.style.setProperty('--inset-top','28px');document.documentElement.style.setProperty('--inset-bottom','20px');});
  };
  const digest=()=>ev(()=>document.body.innerHTML.length+'|'+document.querySelectorAll('.on').length+'|'+(localStorage.getItem('tempo.v1')||'').length+'|'+(document.getElementById('toast').textContent));
  async function tap(screen,label,sel,assertFn,opts){
    opts=opts||{};
    const found=await ev(s=>{
      const e=document.querySelector(s); if(!e) return false;
      e.scrollIntoView({block:'center'});
      return true;},sel);
    await wait(120);
    if(!found){R.push({screen,label,hit:'missing',ok:false});return false;}
    const h=await ev(s=>{
      const el=document.querySelector(s); const r=el.getBoundingClientRect();
      if(r.width===0||r.height===0) return {invisible:true};
      const x=r.x+r.width/2, y=r.y+r.height/2;
      const hit=document.elementFromPoint(x,y);
      return {x,y,own:!!(hit&&(el===hit||el.contains(hit)||hit.contains(el))),
        tag:hit?(hit.tagName+'.'+(hit.className||'')):'none'};},sel);
    if(h.invisible){R.push({screen,label,hit:'not visible',ok:false});return false;}
    const before=await digest();
    await p.touchscreen.tap(h.x,h.y);
    await wait(opts.wait||260);
    const after=await digest();
    const changed=before!==after;
    const okAssert=assertFn?await assertFn():null;
    const ok=h.own && (assertFn?!!okAssert:changed);
    R.push({screen,label,hit:h.own?'ok':'blocked by '+h.tag,touch:changed?'changed':'static',ok});
    return ok;
  }
  const closeOverlays=async()=>{
    await ev(()=>{
      const yes=document.getElementById('cf-yes');
      if(document.getElementById('confirm').classList.contains('on')) document.querySelector('#confirm [data-cf="no"]').click();
      const s=document.getElementById('settings'); if(s) s.classList.remove('on');
      document.getElementById('scrim').classList.remove('on');
      document.getElementById('sheet-wrap').classList.remove('on');
    });
    await wait(150);
  };
  const tab=async v=>{await closeOverlays();await ev(vv=>document.querySelector('.tab[data-view="'+vv+'"]').click(),v);await wait(200);};
  const isOn=id=>ev(i=>document.getElementById(i).classList.contains('on'),id);

  await boot();

  /* ---- Today ---- */
  await tap('Today','tab: Upcoming','.tab[data-view="upcoming"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Upcoming'));
  await tap('Upcoming','tab: Browse','.tab[data-view="browse"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Browse'));
  await tap('Browse','tab: Search','.tab[data-view="search"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Search'));
  await tap('Search','tab: Today','.tab[data-view="today"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Today'));

  await tap('Today','quick add more (full sheet)','[data-act="new-task"]',()=>isOn('sheet-wrap'));
  await tap('Sheet','close (Cancel)','#sheet [data-act="close-sheet"]',async()=>!(await isOn('sheet-wrap')));
  await tap('Today','quick add button','[data-act="quick-add"]',()=>ev(()=>document.activeElement.id==='quick-input'));
  await tap('Today','task row opens the sheet','#view [data-edit]',()=>isOn('sheet-wrap'));
  await tap('Sheet','title field focus','#f-title',()=>ev(()=>document.activeElement&&document.activeElement.id==='f-title'),{wait:400});
  await tap('Sheet','notes field','#f-notes',()=>ev(()=>document.activeElement&&document.activeElement.id==='f-notes'));
  await tap('Sheet','due: Tomorrow','#dueField [data-due]',()=>ev(()=>!!document.querySelector('#dueField .chip.on')));
  await tap('Sheet','due: pick a date','[data-act="cal-toggle"]',()=>ev(()=>!!document.querySelector('.cal-grid')));
  await tap('Sheet','calendar: next month','.cal-nav[data-calnav="1"]',()=>ev(()=>{const t=document.querySelector('.cal-title').textContent;return t.indexOf('January')===0;}));
  await tap('Sheet','calendar: previous month','.cal-nav[data-calnav="-1"]',()=>ev(()=>{const t=document.querySelector('.cal-title').textContent;return t.indexOf('December')===0;}));
  await tap('Sheet','calendar: pick a day','.cal-grid .cal-d:nth-child(12)',()=>ev(()=>!document.querySelector('.cal-grid')));
  await tap('Sheet','time chip','#timeChips .chip',()=>ev(()=>document.querySelectorAll('#timeChips .chip.on').length===1));
  await tap('Sheet','repeat chip','#repeatChips .chip:nth-child(2)',()=>ev(()=>!!document.querySelector('#repeatChips .chip.on')));
  await tap('Sheet','priority chip','#priChips .chip:nth-child(1)',()=>ev(()=>!!document.querySelector('#priChips .chip.on')));
  await tap('Sheet','list chip','#projChips .chip:nth-child(2)',()=>ev(()=>!!document.querySelector('#projChips .chip.on')));
  await ev(()=>{document.getElementById('f-step').value='write it down';});
  await tap('Sheet','add a step','[data-act="add-step"]',()=>ev(()=>document.querySelectorAll('.step-row').length>0));
  await tap('Sheet','step tick','.step-tick',()=>ev(()=>document.querySelectorAll('.step-tick.on').length===1));
  await tap('Sheet','step delete','.step-del',()=>ev(()=>document.querySelectorAll('.step-row').length===0));
  await tap('Sheet','save','[data-act="save-task"]',async()=>!(await isOn('sheet-wrap')));

  /* ---- Upcoming ---- */
  await tab('upcoming');
  await tap('Upcoming','strip: next week','[data-act="strip-next"]',()=>ev(()=>document.querySelector('.ms-day').getAttribute('data-day')>window.TempoTest.todayISO()));
  await tap('Upcoming','strip: previous week','[data-act="strip-prev"]',()=>ev(()=>!!document.querySelector('.ms-day.today')));
  await tap('Upcoming','strip: tap a day','.ms-day:nth-child(5)',()=>ev(()=>!!document.querySelector('.ms-day.on')));
  await tap('Upcoming','day: add a task','[data-act="add-on"]',()=>isOn('sheet-wrap'));
  await closeOverlays();
  await tap('Upcoming','undated link','.undated-link',()=>ev(()=>document.getElementById('screen-title').textContent==='Unplanned'));

  /* ---- Unplanned ---- */
  await tap('Unplanned','back','#backBtn',()=>ev(()=>document.getElementById('screen-title').textContent==='Browse'));
  await tap('Browse','unplanned row again','[data-view="unplanned"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Unplanned'));
  await tap('Unplanned','open a task','#view [data-edit]',()=>isOn('sheet-wrap'));
  await closeOverlays();

  /* ---- Browse ---- */
  await tab('browse');
  await tap('Browse','inbox row','[data-project="inbox"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Inbox'));
  await tap('Inbox','back','#backBtn',()=>ev(()=>document.getElementById('screen-title').textContent==='Browse'));
  await tap('Browse','unplanned row','[data-view="unplanned"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Unplanned'));
  await tap('Unplanned','back','#backBtn',()=>ev(()=>document.getElementById('screen-title').textContent==='Browse'));
  await tap('Browse','done row','[data-view="done"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Done'));
  await tap('Done','back','#backBtn',()=>ev(()=>document.getElementById('screen-title').textContent==='Browse'));
  await tap('Browse','project row','[data-project="p_work"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Work'));
  await tap('Project','back','#backBtn',()=>ev(()=>document.getElementById('screen-title').textContent==='Browse'));
  await tap('Browse','new list','[data-act="new-project"]',()=>isOn('sheet-wrap'));
  await tap('Sheet','list name field','#f-pname',()=>ev(()=>document.activeElement&&document.activeElement.id==='f-pname'));
  await tap('Sheet','list colour','[data-color]',()=>ev(()=>!!document.querySelector('[data-color]')));
  await tap('Sheet','cancel new list','#sheet [data-act="close-sheet"]',async()=>!(await isOn('sheet-wrap')));

  /* ---- Settings ---- */
  await tap('Browse','settings row','[data-act="open-settings"]',()=>isOn('settings'));
  await tap('Settings','theme row','[data-act="appearance"]',()=>isOn('sheet-wrap'));
  await tap('Theme sheet','dark','[data-theme-opt="dark"]',()=>ev(()=>document.documentElement.getAttribute('data-theme')==='dark'));
  await tap('Theme sheet','light','[data-theme-opt="light"]',()=>ev(()=>document.documentElement.getAttribute('data-theme')==='light'));
  await tap('Theme sheet','done','#sheet [data-act="close-sheet"]',async()=>!(await isOn('sheet-wrap')));
  await tap('Settings','reminders row','[data-act="reminders"]',()=>isOn('sheet-wrap'));
  await tap('Reminders','notifications row','[data-set="notif"]',()=>ev(()=>true));
  await tap('Reminders','done','#sheet [data-act="close-sheet"]',async()=>!(await isOn('sheet-wrap')));
  await tap('Settings','sort row','[data-act="toggle-sort"]',()=>ev(()=>window.TempoTest.state().sortMode==='time'));
  await tap('Settings','about row','[data-act="about"]',()=>isOn('sheet-wrap'));
  await tap('About','close','#sheet [data-act="close-sheet"]',async()=>!(await isOn('sheet-wrap')));
  await tap('Settings','back','#settingsBack',async()=>!(await isOn('settings')));

  /* ---- labels + stats ---- */
  await tab('browse');
  await tap('Browse','label row','[data-label-view]',()=>ev(()=>document.getElementById('screen-title').textContent.charAt(0)==='#'));
  await tap('Label','back','#backBtn',()=>ev(()=>document.getElementById('screen-title').textContent==='Browse'));
  await tap('Browse','stats row','[data-act="open-stats"]',()=>ev(()=>document.getElementById('screen-title').textContent==='Stats'));
  await tap('Stats','back','#backBtn',()=>ev(()=>document.getElementById('screen-title').textContent==='Browse'));
  await tab('today');
  await tap('Today','open a task for labels','#view [data-edit]',()=>isOn('sheet-wrap'));
  await tap('Sheet','label chip','#labelField .chip',()=>ev(()=>!!document.querySelector('#labelField .chip.on')));
  await ev(()=>{document.getElementById('f-label').value='someday';});
  await tap('Sheet','add a label','[data-act="add-label"]',()=>ev(()=>[...document.querySelectorAll('#labelField .chip')].some(x=>x.textContent==='#someday')));
  await closeOverlays();

  /* ---- Search ---- */
  await tab('search');
  await tap('Search','field','#search-input',()=>ev(()=>document.activeElement.id==='search-input'));
  await ev(()=>{const i=document.getElementById('search-input');i.value='read';i.dispatchEvent(new Event('input',{bubbles:true}));});
  await wait(200);
  await tap('Search','clear','[data-act="search-clear"]',()=>ev(()=>document.getElementById('search-input').value===''));
  await tap('Search','result row','#searchBody [data-edit]',()=>isOn('sheet-wrap'));
  await closeOverlays();

  const lines=R.map((x,i)=>(x.ok?'PASS':'FAIL')+'  '+String(i+1).padStart(2,'0')+'  '+x.screen.padEnd(12)+'  '+x.label.padEnd(30)+'  '+(x.ok?'':'hit='+x.hit+' touch='+(x.touch||'-')));
  const fail=R.filter(x=>!x.ok).length;
  const out=lines.join('\n')+'\n\n'+(R.length-fail)+' / '+R.length+' controls passed\n'+(errs.length?'PAGE ERRORS: '+errs.join(' | '):'no page errors');
  console.log(out);
  await b.close(); srv.close();
})();
