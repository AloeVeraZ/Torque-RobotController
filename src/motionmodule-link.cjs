'use strict';
// MotionModule (a Raspberry Pi robot controller, github.com/AloeVeraZ/MotionModule) as Torque's live link, in the main process
// (the page's CSP keeps it off other hosts). Everything goes over MotionModule's own HTTP API on port 80:
//   GET  /healthz, /api/status, /api/programs, /api/hardware-file, /api/drive/controls, / (the page that holds the token)
//   POST /api/stop (no token), /api/drive/control, /api/motors/test, /api/servos/set, /api/servos/release,
//        /api/programs/select, /api/projects/deploy (each with the X-MotionModule-Token header)
// The token is made new each time MotionModule's service starts, so it is read again after a 403 or a restart.
//
// runDebug(host, ...) is the same thing to the rest of Torque as src/robot-link.cjs runDebug is for a Control Hub: a manifest,
// then frames 25 times a second in Torque Debug's shape, and Torque Debug's command lines (M, S, E, X, P). MotionModule has no
// encoders and no current sensing, so a motor's pos, vel and amps are null and its read count never goes up: Setup's motor
// check (ui/motor-check.js) answers Couldn't tell. The built-in IMU is an I2C device named imu, read as Torque Debug reads a
// Control Hub's: yaw left positive in degrees, wx/wy/wz in degrees a second.
//
// Safety: every power is limited to 85 % (and to MotionModule's own 50 % when its bench test has to be used instead of
// Torque's program); POST /api/stop goes on every way a run ends (stopped, lost, time, a failed command), and when /api/status
// stops answering for a second the run ends as lost, with a stop; MotionModule's own watchdog (500 ms) stops the motors if
// Torque goes quiet, so held powers are sent again every 100 ms; and nothing is sent unless a page asked for it.
//
// Test runs (DECK_HEADLESS=1, or DECK_NO_MOTIONMODULE=1 from tests/no-robot.cjs) reach only this computer's own addresses.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net'),dns=require('node:dns');

const MAX_POWER=0.85,TEST_POWER=0.5,OWN_NAME='Torque',OWN_ID='teleop/Torque';
const DEFAULT_HOSTS=['motionmodule.local','10.42.0.1'];
// A real timer: it keeps Node running while Torque waits (an unref'd one let a script exit part way through a restart).
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const finite=v=>typeof v==='number'&&Number.isFinite(v);

// ---- where requests may go
// host or host:port. A test run reaches only loopback (127.x, ::1, localhost).
function checkHost(host){const h=String(host||'').trim();
  const m=/^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9]([A-Za-z0-9-]{0,62}\.)*[A-Za-z0-9-]{1,63})(:(\d{1,5}))?$/.exec(h);
  if(!m||m[4]&&!(+m[4]>0&&+m[4]<65536))throw Error('Enter the MotionModule’s address, such as motionmodule.local.');
  if(testRun()&&!loopback(m[1]))throw Error('Test runs never reach a real MotionModule.');
  return h;}
const testRun=()=>process.env.DECK_HEADLESS==='1'||process.env.DECK_NO_MOTIONMODULE==='1';
function loopback(name){const n=name.replace(/^\[|\]$/g,'');return n==='localhost'||n==='::1'||net.isIPv4(n)&&n.startsWith('127.');}

// ---- one MotionModule's HTTP API
// fetch: injectable for tests. timeout: ms a request may take before it counts as failed.
// A .local name is looked up once (mDNS can take seconds on some systems, longer than a command may) and its address used
// until a request fails; lookup: injectable for tests.
function client(host,{fetch=globalThis.fetch,timeout=1500,lookup=name=>dns.promises.lookup(name,{family:4}).then(r=>r.address)}={}){host=checkHost(host);let token=null,tokenAsk=null,ip=null,ipAsk=null;
  const local=/\.local(:\d+)?$/i.test(host),port=/:(\d+)$/.exec(host)?.[1];
  async function base(){if(!local)return `http://${host}`;if(!ip)ip=await (ipAsk||=Promise.race([lookup(host.replace(/:\d+$/,'')),delay(5000).then(()=>null)]).catch(()=>null).finally(()=>{ipAsk=null;}));
    return ip?`http://${ip}${port?':'+port:''}`:`http://${host}`;}
  async function call(method,route,{body,form,auth=false,ms=timeout,text=false}={},again=true){
    const headers={};if(body!==undefined)headers['Content-Type']='application/json';if(auth)headers['X-MotionModule-Token']=await readToken();
    let r;try{r=await fetch(await base()+route,{method,headers,body:form||(body!==undefined?JSON.stringify(body):undefined),signal:AbortSignal.timeout(ms)});}
    catch(e){if(e?.name!=='TimeoutError')ip=null;const err=Error(e?.name==='TimeoutError'||e?.name==='AbortError'?`MotionModule did not answer ${route} in time.`:`Could not reach MotionModule (${e?.cause?.code||e?.message||e}).`);err.code='UNREACHABLE';throw err;}
    // A 403 on a command is an old token (the service restarted): read it once more and try again.
    if(r.status===403&&auth&&again){token=null;return call(method,route,{body,form,auth,ms,text},false);}
    const raw=await r.text();if(text&&r.ok)return raw;let data=null;try{data=JSON.parse(raw);}catch{}
    if(!r.ok||data?.ok===false){const err=Error(data?.error||`MotionModule answered ${r.status} to ${route}.`);err.status=r.status;err.code=r.status===423?'LOADING':r.status===503?'UNAVAILABLE':'REFUSED';throw err;}
    return data;}
  function readToken(){if(token)return Promise.resolve(token);return tokenAsk||=(async()=>{try{const page=await call('GET','/',{text:true});const m=/dashboardToken\s*=\s*"([^"]+)"/.exec(page);
      if(!m)throw Error('MotionModule’s page did not give Torque a session. Update MotionModule.');return token=m[1];}finally{tokenAsk=null;}})();}
  return {host,
    get:(route,o)=>call('GET',route,o),post:(route,body,o={})=>call('POST',route,{body,auth:true,...o}),
    // POST /api/stop needs no token, so it works even when the token is stale.
    stop:(ms=1000)=>call('POST','/api/stop',{body:{},ms}),
    deploy:(form,o={})=>call('POST','/api/projects/deploy',{form,auth:true,ms:30000,...o}),
    token:()=>readToken(),forget(){token=null;}};}

// ---- finding it
// The saved address first, then motionmodule.local, then the address it has on its own hotspot. Answers with the first that
// says it is a MotionModule: {host, name, project, version}, or null.
async function find({saved='',fetch=globalThis.fetch,timeout=1200}={}){
  for(const host of [...new Set([saved,...DEFAULT_HOSTS].filter(Boolean))]){
    try{const c=client(host,{fetch,timeout});const h=await c.get('/healthz');if(h?.ok!==true)continue;const s=await c.get('/api/status');if(!s?.robot)continue;
      return {host,name:s.system?.hostname||'MotionModule',project:s.system?.active_project||'',version:s.system?.version||''};}catch{}}
  return null;}

// ---- /api/status as Torque Debug's manifest and frames
// motors by channel, servos by board and channel, and the built-in IMU as an I2C device (k imu).
function manifestOf(robot,{imuName='imu'}={}){const r=robot||{};
  const motors=Object.entries(r.motor_names||{}).map(([ch,n])=>[+ch,String(n)]).filter(([ch])=>Number.isInteger(ch)).sort((a,b)=>a[0]-b[0]);
  const servos=Object.entries(r.servo_names||{}).map(([key,n])=>{const [b,c]=String(key).split(':').map(Number);return [b,c,String(n),key];}).filter(([b,c])=>Number.isInteger(b)&&Number.isInteger(c)).sort((x,y)=>x[0]-y[0]||x[1]-y[1]);
  return {deck:'debug',version:1,controller:'motionmodule',railKept:0,servoHubs:0,
    motors:motors.map(x=>x[1]),servos:servos.map(x=>x[2]),crservos:[],digital:[],touch:[],cameras:[],lights:[],analog:[],
    i2c:r.imu?[{n:imuName,k:'imu'}]:[],hubs:[],
    mm:{motors:Object.fromEntries(motors.map(([ch,n])=>[n,ch])),servos:Object.fromEntries(servos.map(([b,c,n])=>[n,[b,c]]))}};}
// t: ms since the run began, as Torque Debug counts it.
function frameOf(robot,manifest,t){const r=robot||{},imu=r.imu,g=Array.isArray(imu?.gyro_dps)?imu.gyro_dps:[],num=v=>finite(v)?v:null;
  const m=manifest.motors.map(n=>{const p=r.motors?.[manifest.mm.motors[n]];return [null,null,finite(p)?p:0,null,0,0];});
  const s=manifest.servos.map(n=>{const [b,c]=manifest.mm.servos[n],cmd=r.servo_commands?.[`${b}:${c}`],v=cmd&&finite(cmd.value)?cmd.unit==='°'||cmd.unit==='deg'||cmd.unit==='degrees'?cmd.value/180:null:null;return [v,cmd?1:0,0];});
  const i=manifest.i2c.length?[{age:0,v:imu?.connected===false?null:{yaw:num(imu?.yaw),pitch:num(imu?.pitch),roll:num(imu?.roll),wx:num(g[0]),wy:num(g[1]),wz:num(imu?.rate)??num(g[2])}}]:[];
  return {t,loop:null,v:null,m,s,c:[],d:[],touch:[],l:[],a:[],i,on:manifest.i2c.length?[imu?.connected===false?0:1]:[]};}

// ---- a Torque Debug line, read
// M name power, S name position (0 to 1), E name 0|1, X, P. Torque Debug splits on tabs; spaces are taken too for names without them.
function parseLine(line){if(typeof line!=='string'||!line||line.length>400||/[\r\n]/.test(line))return null;const f=line.includes('\t')?line.split('\t'):line.trim().split(/\s+/);
  const k=f[0];if(k==='X'||k==='P')return {k};
  if(k==='M'||k==='S'){const v=Number(f[2]);if(f.length<3||!f[1]||!Number.isFinite(v))return null;return {k,name:f[1],value:v};}
  if(k==='E'&&f[1])return {k,name:f[1],value:f[2]==='1'?1:0};
  return {k,unsupported:true};}

// ---- the live link
// mode: 'own' (Torque's program is selected: each motor through /api/drive/control, 85 %) or 'test' (MotionModule's bench
// test, /api/motors/test, 50 %). Same answer as robot-link.cjs runDebug: {ended, send, camera, stop, abandon}, ended
// resolving with stopped | lost | time | ended, or rejecting when it could not start.
function runDebug(host,{onManifest=()=>{},onFrame=()=>{},mode='own',imuName='imu',fetch=globalThis.fetch,pollMs=40,holdMs=100,servoHoldMs=1000,lostMs=1000,commandMs=400,limit=60*60e3,now=()=>Date.now(),c=null}={}){
  c||=client(host,{fetch});const cap=mode==='own'?MAX_POWER:TEST_POWER;
  let finish=()=>{},over=false,manifest=null,manifestKey='',wake=null;const held=new Map(),sent=new Map(),servos=new Map();let lastFeed=0,servoFed=0,failures=0,restop=false,busy=false;
  const done=new Promise(r=>{finish=why=>{if(over)return;over=true;held.clear();servos.clear();wake?.();r(why);};});
  // The pump sleeps until its next beat, a new command (wake) or the end; the poll until its next beat or the end.
  const nap=ms=>Promise.race([delay(ms),done,new Promise(r=>{wake=r;})]),rest=ms=>Promise.race([delay(ms),done]);
  const motor=n=>manifest?.mm.motors[n],servo=n=>manifest?.mm.servos[n];
  async function setMotor(name,power){const ch=motor(name);if(ch===undefined)return;const p=Math.max(-cap,Math.min(cap,power));
    if(mode==='own')await c.post('/api/drive/control',{name:`m${ch}`,value:p},{ms:commandMs});
    else await c.post('/api/motors/test',{channel:ch,power:p,confirmed:true},{ms:commandMs});}
  async function setServo(name,pos){const at=servo(name);if(!at)return;await c.post('/api/servos/set',{board:at[0],channel:at[1],angle:Math.max(0,Math.min(1,pos))*180,confirmed:true},{ms:commandMs});}
  // The motors: what changed goes at once; while any is held off zero, all of them again every holdMs (MotionModule's
  // watchdog stops every motor after 500 ms with nothing new). One batch at a time, so nothing overtakes a newer command.
  async function pump(){
    while(!over){
      const t=now(),changed=[...held].filter(([n,p])=>sent.get(n)!==p),moving=[...held].filter(([,p])=>p!==0),feed=moving.length&&t-lastFeed>=holdMs;
      const batch=changed.length?changed:feed?moving:[];
      const servoBatch=servos.size&&t-servoFed>=servoHoldMs?[...servos]:[];
      // X while a command was on its way: that command may land after X's stop, so the stop goes again once it has, before
      // anything sent after X.
      if(restop){restop=false;await c.stop().catch(()=>{});sent.clear();continue;}
      if(!batch.length&&!servoBatch.length){await nap(Math.min(holdMs,25));continue;}
      try{busy=true;await Promise.all([...batch.map(([n,p])=>setMotor(n,p).then(()=>sent.set(n,p))),...servoBatch.map(([n,p])=>setServo(n,p))]);
        if(batch.length)lastFeed=now();if(servoBatch.length)servoFed=now();failures=0;}
      // A command that failed stops everything: nothing is left half done. Three in a row, and the link is lost.
      catch(e){busy=false;if(over)break;held.clear();servos.clear();sent.clear();await c.stop().catch(()=>{});if(++failures>=3){finish('lost');break;}await nap(holdMs);}
      finally{busy=false;}}}
  async function poll(){let lastOk=now();const start=now();
    while(!over){const at=now();
      try{const s=await c.get('/api/status',{ms:Math.max(lostMs,300)});if(over)break;lastOk=now();const robot=s?.robot||{};
        const next=manifestOf(robot,{imuName}),key=JSON.stringify([next.motors,next.servos,next.i2c]);
        if(key!==manifestKey){manifestKey=key;manifest=next;onManifest(next);}
        onFrame(frameOf(robot,manifest,now()-start));}
      catch{if(over)break;if(now()-lastOk>=lostMs){finish('lost');break;}}
      if(now()-start>=limit){finish('time');break;}
      await rest(Math.max(0,pollMs-(now()-at)));}}
  const ended=(async()=>{
    // First answer, or it did not start.
    let first;try{first=await c.get('/api/status',{ms:3000});}catch(e){over=true;throw Error(`MotionModule did not answer (${e.message})`);}
    manifest=manifestOf(first?.robot,{imuName});manifestKey=JSON.stringify([manifest.motors,manifest.servos,manifest.i2c]);onManifest(manifest);
    const loops=[poll(),pump()];const why=await done;await Promise.allSettled(loops);return why;})()
    // However it ends, the robot is told to stop (POST /api/stop needs no token), and once more if the first did not answer.
    .finally(async()=>{held.clear();servos.clear();for(let i=0;i<2;i++){try{await c.stop(1000);break;}catch{}}});
  ended.catch(()=>{});
  return {ended,mode,
    send(line){const cmd=parseLine(line);if(!cmd||over||!manifest)return false;
      if(cmd.k==='P')return true;
      if(cmd.k==='X'){held.clear();servos.clear();sent.clear();if(busy)restop=true;void c.stop().catch(()=>{});wake?.();return true;}
      if(cmd.k==='M'){if(motor(cmd.name)===undefined)return false;held.set(cmd.name,Math.max(-cap,Math.min(cap,cmd.value)));wake?.();return true;}
      if(cmd.k==='S'){if(!servo(cmd.name))return false;servos.set(cmd.name,cmd.value);servoFed=0;wake?.();return true;}
      if(cmd.k==='E'){const at=servo(cmd.name);if(!at)return false;if(!cmd.value){servos.delete(cmd.name);void c.post('/api/servos/release',{board:at[0],channel:at[1]},{ms:commandMs}).catch(()=>{});}return true;}
      return false;},
    camera(){return false;},
    stop(why='stopped'){finish(why);},
    abandon(){finish('stopped');},
    held:()=>Object.fromEntries(held)};}

// ---- Torque's own program (src/onmm/torque/robot.py) on the robot
// Its stamp: the program and the hardware.py beside it. A copy whose stamp differs is put on again.
const OWN_SOURCE=path.join(__dirname,'onmm','torque','robot.py');
const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex').slice(0,12);
const ownTemplate=()=>fs.readFileSync(OWN_SOURCE,'utf8').replace(/\r\n/g,'\n');
function ownStamp(hardware,template=ownTemplate()){return `${hash(template)}-${hash(hardware||'')}`;}
function ownFiles(hardware,template=ownTemplate()){const stamp=ownStamp(hardware,template);
  const files={[`${OWN_NAME}/robot.py`]:template.replace('__TORQUE_STAMP__',stamp)};if(hardware)files[`${OWN_NAME}/hardware.py`]=hardware;
  files[`${OWN_NAME}/README.md`]=`# Torque\n\nTorque puts this program on the robot and selects it only while its Calibrate or Setup pages drive the motors. It selects your own program again 30 seconds after nothing needs it. hardware.py is a copy of your program's, so every motor keeps its name and direction. You can delete this folder; Torque puts it back when it needs it.\n`;
  return {files,stamp};}
// The deployed program's stamp, read from its controls (only while it is the selected program).
async function activeStamp(c){const r=await c.get('/api/drive/controls');const d=(r?.controls||[]).map(x=>/^torque:(\S+)/.exec(x.detail||'')?.[1]).find(Boolean);return d||null;}
async function programs(c){const [t,a]=await Promise.all([c.get('/api/programs?mode=teleop'),c.get('/api/programs?mode=autonomous')]);
  return {active:t?.active||'',available:t?.available===true,loading:!!t?.loading,list:[...(t?.programs||[]),...(a?.programs||[])].map(p=>p.id)};}
const modeOf=id=>String(id).split('/')[0]==='autonomous'?'autonomous':'teleop';
// Whether the copy on the robot is this one. record: what Torque last put there ({stamp}).
async function ownCurrent(c,record={}){const p=await programs(c);const deployed=p.list.includes(OWN_ID);if(!deployed)return {current:false,deployed,active:p.active,available:p.available};
  const template=ownTemplate();
  if(p.active===OWN_ID){const stamp=await activeStamp(c).catch(()=>null);return {current:!!stamp&&stamp.split('-')[0]===hash(template),deployed,active:p.active,available:p.available};}
  const hardware=await c.get('/api/hardware-file',{text:true}).catch(()=>'');return {current:record.stamp===ownStamp(hardware,template),deployed,active:p.active,available:p.available};}
// Waits for the service to come back after a deploy (a new token) or a program to finish loading.
// was: the token before the restart; a new one means the service has restarted. /healthz first, then the token, then the
// programs, every pause ms on a real timer, and a plain error once ms is over.
async function untilBack(c,{was='',ms=60000,pause=500}={}){const end=Date.now()+ms;
  while(Date.now()<end){await delay(pause);
    try{if((await c.get('/healthz',{ms:2000}))?.ok!==true)continue;c.forget();const t=await c.token();if(was&&t===was)continue;const p=await programs(c);if(!p.loading)return p;}catch{}}
  throw Error(`MotionModule did not come back within ${Math.round(ms/1000)} s after the restart. Check that it is switched on, then try again.`);}
// multipart form for /api/projects/deploy: files, paths, project_name.
function deployForm(name,files){const form=new FormData();for(const [p,text] of Object.entries(files)){form.append('files',new Blob([text],{type:'text/plain'}),p.split('/').pop());form.append('paths',p);}form.append('project_name',name);return form;}
// Puts teleop/Torque on the robot (MotionModule activates it and restarts its service), keeping what was selected before.
// remember(previous): called first with the team's program, so it is never lost.
// remember runs before anything is sent, so the team's program is kept even if the wait after fails. wait: ms for the restart.
async function deployOwn(c,{remember=()=>{},wait=60000}={}){const p=await programs(c);if(!p.available)throw Error('This MotionModule cannot switch programs. Update MotionModule, then try again.');
  if(p.active&&p.active!==OWN_ID)await remember({program:p.active,mode:modeOf(p.active)});
  const hardware=await c.get('/api/hardware-file',{text:true});const {files,stamp}=ownFiles(hardware);const was=await c.token();
  await c.deploy(deployForm(OWN_NAME,files));const after=await untilBack(c,{was,ms:wait});
  if(after.active!==OWN_ID)throw Error('MotionModule did not select Torque’s program after putting it on.');return {built:true,opMode:OWN_NAME,stamp,previous:p.active!==OWN_ID?p.active:''};}
// Selects a program (no restart on the installed runtime) and waits until it has loaded.
async function select(c,id,{ms=20000}={}){if(!id)return false;const p=await programs(c);if(p.active===id&&!p.loading)return false;
  try{await c.post('/api/programs/select',{program:id,mode:modeOf(id)},{ms});}catch(e){if(e.code!=='LOADING')throw e;}
  const end=Date.now()+ms;let q=null;while(Date.now()<end){q=await programs(c).catch(()=>null);if(q&&!q.loading)break;await delay(300);}
  if(q?.active!==id)throw Error(`MotionModule did not select ${id}.`);return true;}
// Torque's program, selected; remember(previous) first.
async function selectOwn(c,{remember=()=>{}}={}){const p=await programs(c);if(p.active===OWN_ID)return false;if(p.active)await remember({program:p.active,mode:modeOf(p.active)});return select(c,OWN_ID);}
// The team's program back, but only if Torque's is still the one selected (they may have picked another since).
async function selectBack(c,previous){const p=await programs(c);if(p.active!==OWN_ID||!previous?.program||previous.program===OWN_ID)return {changed:false};await select(c,previous.program);return {changed:true};}

// ---- Export → Autonomous → Send to robot
// The folder MotionModule's own Driver Station runs: autonomous/<name> with the exported autonomous.py, robot_actions.py,
// a robot.py that says it is an autonomous, and the team's hardware.py so every motor keeps its name and direction.
function autoName(route){const s=String(route||'').normalize('NFKD').replace(/[^\w.-]+/g,'_').replace(/^[^A-Za-z0-9]+/,'').replace(/_+/g,'_').slice(0,64).replace(/[._-]+$/,'');
  const n=s||'Torque_route';return /^(active|Autonomous Driver|Torque)$/i.test(n)?`${n}_route`:n;}
function autoWrapper(name){return `"""${name.replace(/"""/g,'')}: an autonomous route made in Torque.

MotionModule loads this file from robots/autonomous/${name}. The route itself is
autonomous.py, with robot_actions.py beside it; hardware.py is a copy of the
team's own, so every motor keeps its name and direction.
"""

PROGRAM_MODE = "autonomous"
`;}
// files: {'autonomous.py': text, 'robot_actions.py': text}. mine: names Torque put there before (it replaces only those).
async function deployAutonomous(c,{route,files,mine=[],wait=60000}={}){const name=autoName(route);const p=await programs(c);if(!p.available)throw Error('This MotionModule cannot take programs from Torque. Update MotionModule, then try again.');
  const id=`autonomous/${name}`;if(p.list.includes(id)&&!mine.includes(name))throw Error(`MotionModule already has an autonomous called “${name}” that Torque did not put there. Rename this route in Simulate, then send it again.`);
  if(!files?.['autonomous.py'])throw Error('There is no autonomous.py to send.');
  const hardware=await c.get('/api/hardware-file',{text:true});const all={[`${name}/robot.py`]:autoWrapper(name),[`${name}/hardware.py`]:hardware};
  for(const [f,text] of Object.entries(files))if(/^[\w.-]+\.(py|md|txt)$/.test(f)&&typeof text==='string')all[`${name}/${f}`]=text;
  const was=await c.token();await c.deploy(deployForm(name,all));const after=await untilBack(c,{was,ms:wait});return {name,id,active:after.active===id};}

module.exports={MAX_POWER,TEST_POWER,OWN_NAME,OWN_ID,DEFAULT_HOSTS,checkHost,loopback,client,find,manifestOf,frameOf,parseLine,runDebug,ownStamp,ownFiles,ownCurrent,activeStamp,programs,deployOwn,select,selectOwn,selectBack,untilBack,deployForm,autoName,autoWrapper,deployAutonomous};
