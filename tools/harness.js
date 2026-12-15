/* Shared harness: a static server for assets/, a seeded store, and a Chrome page. */
const puppeteer=require('puppeteer-core');
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=require('path').join(__dirname,'..','assets');
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
function serve(port){return new Promise(r=>{const s=http.createServer((q,res)=>{let f=path.join(ROOT,(q.url.split('?')[0]==='/'?'/index.html':q.url.split('?')[0]));fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end('no');return;}res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream'});res.end(d);});});s.listen(port,()=>r(s));});}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function seedState(theme){return `(()=>{
  const pad=n=>n<10?'0'+n:''+n; const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  const now=new Date(); const T=iso(now); const add=n=>{const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()+n);return iso(d);};
  let k=0; const id=()=>'t'+(++k);
  const P=[{id:'p_work',name:'Work',color:'#1e88e5'},{id:'p_personal',name:'Personal',color:'#00897b'},
           {id:'p_study',name:'Study',color:'#8e24aa'},{id:'p_home',name:'Home',color:'#fb8c00'}];
  const mk=(o)=>Object.assign({id:id(),title:'',notes:'',due:null,time:null,priority:3,projectId:null,done:false,
    createdAt:Date.now()-k*1000,completedAt:null,subtasks:[],repeat:null},o);
  const tasks=[
    mk({title:'Send the invoice to Nadia',due:add(-2),priority:1,projectId:'p_work',notes:'She asked twice.'}),
    mk({title:'Morning routine',due:T,time:'07:00',priority:2,projectId:'p_personal',
        subtasks:[{id:'s1',title:'Stretch',done:true},{id:'s2',title:'Make coffee',done:false},{id:'s3',title:'Plan the day',done:false}]}),
    mk({title:'Reply to the two open emails',due:T,priority:1,projectId:'p_work'}),
    mk({title:'Read 10 pages',due:add(1),time:'21:00',priority:3,projectId:'p_study',repeat:'daily'}),
    mk({title:'Dentist appointment',due:add(3),time:'16:30',priority:2,projectId:'p_personal',notes:'Dr. Hana, second floor.'}),
    mk({title:'Submit the tax file',due:add(5),priority:1,projectId:'p_work'}),
    mk({title:'Call the landlord about the heater',due:add(9),priority:3,projectId:'p_home'}),
    mk({title:'Renew the passport',due:add(20),priority:4,projectId:'p_personal'}),
    mk({title:'Book the December flight',due:add(34),priority:2,projectId:'p_personal'}),
    mk({title:'Buy a new charger',projectId:null}),
    mk({title:'Look into piano lessons',projectId:'p_personal'}),
    mk({title:'Draft the January newsletter',projectId:'p_work'}),
    mk({title:'Fix the kitchen light',projectId:'p_home'}),
    mk({title:'Plan the January budget',projectId:'p_personal'}),
    mk({title:'Read chapter 4',projectId:'p_study'}),
    mk({title:'Book a haircut',due:T,priority:3,projectId:'p_personal',done:true,completedAt:Date.now()-60000}),
    mk({title:'Pay the internet bill',due:T,priority:2,projectId:'p_home',done:true,completedAt:Date.now()-120000}),
    mk({title:'Finish the report draft',due:add(-1),priority:1,projectId:'p_work',done:true,completedAt:Date.now()-86400000})
  ];
  localStorage.setItem('tempo.v1',JSON.stringify({version:2,projects:P,tasks:tasks,tipDismissed:true,theme:'${theme||'system'}',view:'today'}));
})()`;}
async function open(browser,theme,dpr,w,h){
  const p=await browser.newPage();
  await p.setViewport({width:w||360,height:h||780,deviceScaleFactor:dpr||1,isMobile:true,hasTouch:true});
  const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  p.errs=errs;
  await p.goto('http://localhost:8765/?t='+theme,{waitUntil:'networkidle0'});
  await p.evaluate(seedState(theme));
  await p.goto('http://localhost:8765/?t='+theme,{waitUntil:'networkidle0'});
  await wait(250);
  await p.evaluate(()=>{document.documentElement.style.setProperty('--inset-top','28px');document.documentElement.style.setProperty('--inset-bottom','20px');});
  return p;
}
module.exports={puppeteer,serve,wait,seedState,open};
