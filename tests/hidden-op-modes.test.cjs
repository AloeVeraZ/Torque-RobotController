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
  const server=net.createServer(s=>{s.on('error',()=>{});s.resume();s.write('{"cameras":[]}\n{"t":1}\n');});await new Promise(r=>server.listen(port,address,r));t.after(()=>new Promise(r=>server.close(r)));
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
  const why=await hidden.ended.then(()=>'',e=>e.message);assert.match(why,/did not INIT Torque Debug/);assert.match(why,L.HIDDEN_FAILED,'main takes this as: put on the visible copy');
  assert.match(L.VISIBLE_NOTE,/^The robot's software couldn't run Torque Debug hidden, so it shows in the Driver Station's TeleOp list for now\.$/);
  const {d,frame}=await frames(address,port,STAMP);
  try{assert.deepEqual(frame,{t:1},'the visible copy answers');assert.equal(robot.sim.opMode,STAMP);assert.equal(Own.kind(robot.sim.opMode),'debug','and Drive still does not list it');}
  finally{d.stop();await d.ended.catch(()=>{});}
});

test('the Driver Station side keeps only Torque\'s own system op modes',()=>{
  const Robocol=require('../ui/ftc/robocol.js'),src=require('node:fs').readFileSync(require.resolve('../ui/ftc/robocol.js'),'utf8');
  assert.match(src,/m\.flavor!=='SYSTEM'\|\|\/\^\\\$Torque\\\$\/\.test\(m\.name\)/,'SYSTEM entries but Torque\'s are dropped');assert.ok(Robocol);
});
