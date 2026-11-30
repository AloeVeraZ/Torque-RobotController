'use strict';
// Torque's own op modes go on hidden: registered as system op modes, which no Driver Station lists, and started by name. On a
// virtual robot: one that runs a system op mode (straight from INIT to running) runs the hidden copy; one that will not
// (systemRuns false: its INIT does nothing) fails in the words src/main.cjs takes as "put the visible copy on", and the visible
// copy then runs. Needs a second loopback address (127.0.0.N), as the other virtual-robot tests do.
const {test}=require('node:test'),assert=require('node:assert/strict'),net=require('node:net');
const L=require('../src/robot-link.cjs'),{startUdpRobot,opModesIn}=require('../tools/ftc-sim.cjs'),Own=require('../ui/ftc/torque-own.js');
const STAMP='TorqueDebug-18.30-10-30-26',HIDDEN=L.hiddenName(STAMP);

async function robotWith(t,address,port,files){let robot;try{robot=await startUdpRobot({address});}catch(e){t.skip('loopback unavailable: '+e.message);return null;}t.after(()=>robot.close());
  robot.sim.opModes=[...robot.sim.opModes,...opModesIn(files)];
  // Its port answers only while an op mode runs, as Torque Debug's does.
  const server=net.createServer(s=>{s.on('error',()=>{});if(robot.sim.opState!=='running'){s.destroy();return;}s.resume();s.write('{"cameras":[]}\n{"t":1}\n');});await new Promise(r=>server.listen(port,address,r));t.after(()=>new Promise(r=>server.close(r)));
  return robot;}
async function frames(address,port,opMode){let frame=null,list=null;const d=L.runDebug(address,{opMode,onFrame:f=>{frame=f;},connect:{host:address,port}});
  for(const end=Date.now()+15000;Date.now()<end&&!frame;)await new Promise(r=>setTimeout(r,50));return {d,frame,list};}

test('the hidden copy is listed to Torque as a system op mode, never to a person, and runs straight from INIT',async t=>{
  const address='127.0.0.58',port=20888,robot=await robotWith(t,address,port,{a:L.debugSource(STAMP)});if(!robot)return;
  assert.deepEqual(robot.sim.opModes.filter(m=>m.flavor==='SYSTEM'&&/^\$Torque/.test(m.name)).map(m=>m.name),[HIDDEN],'the robot names it, as a system op mode');
  assert.deepEqual(Own.listed(robot.sim.opModes).filter(m=>/Torque/.test(m.name)),[],'Drive lists none of Torque\'s own');
  const {d,frame}=await frames(address,port,HIDDEN);
  try{assert.deepEqual(frame,{t:1},'it answers on its port');assert.equal(robot.sim.opMode,HIDDEN);assert.equal(robot.sim.opState,'running');}
  finally{d.stop();await d.ended.catch(()=>{});}
  assert.equal(robot.sim.opState,'stopped','stopped as any op mode is');
});

test('a robot that will not run it hidden fails in words that bring on the visible copy, which then runs',async t=>{
  const address='127.0.0.59',port=20889,robot=await robotWith(t,address,port,{a:L.debugSource(STAMP),b:L.debugSource(STAMP,{hidden:false})});if(!robot)return;
  robot.sim.systemRuns=false;
  const hidden=L.runDebug(address,{opMode:HIDDEN,connect:{host:address,port}});
  const why=await hidden.ended.then(()=>'',e=>e.message);assert.match(why,/did not open its port.*after Torque asked for it hidden: the Robot Controller reported “\$Stop\$Robot\$” as stopped/,'its reason says what the robot reported');assert.match(why,L.HIDDEN_FAILED,'main takes this as: put on the visible copy');
  assert.match(L.VISIBLE_NOTE,/^The robot's software couldn't run Torque Debug hidden, so it shows in the Driver Station's TeleOp list for now\.$/);
  const {d,frame}=await frames(address,port,STAMP);
  try{assert.deepEqual(frame,{t:1},'the visible copy answers');assert.equal(robot.sim.opMode,STAMP);assert.equal(Own.kind(robot.sim.opMode),'debug','and Drive still does not list it');}
  finally{d.stop();await d.ended.catch(()=>{});}
});

test('the Driver Station side keeps only Torque\'s own system op modes',()=>{
  const Robocol=require('../ui/ftc/robocol.js'),src=require('node:fs').readFileSync(require.resolve('../ui/ftc/robocol.js'),'utf8');
  assert.match(src,/m\.flavor!=='SYSTEM'\|\|\/\^\\\$Torque\\\$\/\.test\(m\.name\)/,'SYSTEM entries but Torque\'s are dropped');assert.ok(Robocol);
});

// A robot's OnBot Java as send() uses it. hiddenBuilds false: a hidden copy does not build there (as if its SDK lacked
// OpModeMeta); a team file holding BROKEN does not build either. reachable false: the robot's web server never answers.
function onBot(files={},{hiddenBuilds=true,reachable=true}={}){const now={...files};
  const failing=()=>Object.keys(now).filter(f=>!hiddenBuilds&&/@OpModeRegistrar/.test(now[f])||/BROKEN/.test(now[f]));
  const client={host:'192.168.43.1',read:async f=>Object.hasOwn(now,f)?now[f]:null,remove:async f=>{delete now[f];},save:async(f,t)=>{now[f]=t;},
    available:async()=>{if(!reachable)throw Object.assign(Error('connect ECONNREFUSED 192.168.43.1:8080'),{code:'ECONNREFUSED'});return {completed:true,successful:true,startTimestamp:1};},
    build:async()=>{const bad=failing();return {built:!bad.length,log:'',errors:bad.map(f=>({file:f,line:3,message:/BROKEN/.test(now[f])?"';' expected":'package org.firstinspires.ftc.robotcore.internal.opmode does not exist'}))};}};
  return {now,client};}
const both=stamp=>({file:L.DEBUG_FILE,hidden:L.debugSource(stamp),visible:L.debugSource(stamp,{hidden:false})});

test('a hidden copy that builds stays hidden',async()=>{
  const r=onBot(),out=await L.sendOwn('h',both(STAMP),{client:r.client});
  assert.equal(out.built,true);assert.equal(out.visible,false);assert.ok(!out.fellBack);assert.match(r.now[L.DEBUG_FILE],/@OpModeRegistrar/);
});

test('a hidden copy the robot cannot build is replaced at once by the visible one, which builds',async()=>{
  const r=onBot({'TeamAuto.java':'public class TeamAuto {}'},{hiddenBuilds:false}),out=await L.sendOwn('h',both(STAMP),{client:r.client});
  assert.equal(out.built,true,'the robot builds again, the team\'s programs with it');assert.equal(out.visible,true);assert.equal(out.fellBack,true);
  assert.doesNotMatch(r.now[L.DEBUG_FILE],/@OpModeRegistrar/,'no hidden copy is left on the robot');assert.match(r.now[L.DEBUG_FILE],/@TeleOp\(name = "TorqueDebug-18\.30-10-30-26"/);
  // The same for the Servo Test.
  const s=onBot({},{hiddenBuilds:false}),srv=await L.sendOwn('h',{file:L.SERVO_TEST_FILE,hidden:L.servoTestSource(),visible:L.servoTestSource({hidden:false})},{client:s.client,fix:false});
  assert.equal(srv.built,true);assert.equal(srv.fellBack,true);assert.match(s.now[L.SERVO_TEST_FILE],/@TeleOp\(name = "TorqueServoTest"/);
});

test('a build stopped only by the team\'s own file keeps the hidden copy, and says whose file it is',async()=>{
  const r=onBot({'TeamAuto.java':'BROKEN'}),out=await L.sendOwn('h',both(STAMP),{client:r.client,fix:false});
  assert.equal(out.built,false);assert.equal(out.visible,false);assert.ok(!out.fellBack,'the hidden copy is not the trouble');assert.match(L.buildProblem(out.errors),/Your file TeamAuto\.java/);
  // Both at fault: the visible copy goes on, and what still stops the build is the team's file.
  const b=onBot({'TeamAuto.java':'BROKEN'},{hiddenBuilds:false}),out2=await L.sendOwn('h',both(STAMP),{client:b.client,fix:false});
  assert.equal(out2.fellBack,true);assert.equal(out2.built,false);assert.doesNotMatch(b.now[L.DEBUG_FILE],/@OpModeRegistrar/);assert.match(L.buildProblem(out2.errors),/Your file TeamAuto\.java/);
});

test('after a crash, the visible copy replaces the hidden one, or the robot is said to be out of reach',async()=>{
  const r=onBot({[L.DEBUG_FILE]:L.debugSource(STAMP)}),ok=await L.replaceCrashed('h',STAMP,{client:r.client});assert.equal(ok.built,true);assert.match(r.now[L.DEBUG_FILE],/@TeleOp\(name = "TorqueDebug-18\.30-10-30-26"/);
  const gone=onBot({},{reachable:false}),no=await L.replaceCrashed('h',STAMP,{client:gone.client});assert.equal(no.built,false);assert.match(no.error,/ECONNREFUSED/);
});

test('over Wi-Fi, a hidden copy followed by the robot going quiet is replaced on the next contact',()=>{
  const w=new L.HiddenWatch(),k='debug wifi:192.168.43.1';
  w.installed(k);assert.equal(w.answered(k),false,'answering all along: nothing to do');
  w.installed(k);w.unanswered(k);assert.equal(w.answered(k),true,'quiet, then back: the visible copy');assert.equal(w.answered(k),false,'once');
  w.installed(k);w.ran(k);w.unanswered(k);assert.equal(w.answered(k),false,'it ran first: a dropped link is not its doing');
  w.unanswered('debug wifi:other');assert.equal(w.answered('debug wifi:other'),false,'nothing went on there');
  for(const m of ['connect ECONNREFUSED 192.168.43.1:8080','The robot did not list its op modes.','connect ETIMEDOUT'])assert.match(m,L.NOT_ANSWERING);
});

test('a hidden copy the robot does not list is asked for by name all the same, and runs',async t=>{
  const address='127.0.0.60',port=20890,robot=await robotWith(t,address,port,{a:L.debugSource(STAMP)});if(!robot)return;
  // A Robot Controller that never names its system op modes to a Driver Station.
  robot.sim.opModes=robot.sim.opModes.filter(m=>m.name!==HIDDEN);
  const {d,frame}=await frames(address,port,HIDDEN);
  try{assert.deepEqual(frame,{t:1},'it answers on its port');assert.equal(robot.sim.opMode,HIDDEN);}
  finally{d.stop();await d.ended.catch(()=>{});}
});
