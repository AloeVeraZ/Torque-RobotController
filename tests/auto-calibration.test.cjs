'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../ui/auto-calibration.js'),C=require('../ui/sim-config.js'),W=require('../ui/sim-wiring.js');
const F=require('../ui/sim-ftc.js'),T=require('../ui/sim-tune.js');
const slots=['frontLeft','frontRight','backLeft','backRight'];
function project(loc='encoders'){
  return {setupId:'one',controller:'ftc',robot:C.robot({},'ftc'),sensors:{localization:loc},calibration:{chassis:{}}};
}
function general(p,source='control-hub'){
  const rows=W.state(p).rows,wheels={},encoders={};
  for(const [i,k] of slots.entries()){
    const n=rows.find(r=>r.key==='robot.'+k).name;
    wheels[k]={name:n,driveSign:i%2?-1:1};encoders[n]={role:'drive',status:'observed',sign:1};
  }
  p.calibration.chassis.byGeneral={source,hardware:A.dependency(p,'drive'),evidence:{wheels,encoders}};
}
function live(p){
  const rows=W.state(p).rows,motors=rows.filter(r=>r.role==='drive'||r.role==='pod').map(r=>r.via||r.name);
  const i2c=rows.filter(r=>['imu','pinpoint','otos'].includes(r.role)).map(r=>({n:r.name,k:r.role}));
  const values=Object.fromEntries(motors.map(n=>['m:'+n+':pos',0]));
  return {source:'control-hub',manifest:{motors,i2c},frame:{on:i2c.map(()=>1),i:i2c.map(()=>({v:{yaw:0,h:0,ex:0,ey:0,x:0,y:0}}))},values};
}
function measure(p,axis,direction,scale=1,source='control-hub'){
  const signs=axis==='strafe'?[-1,-1,1,1]:[1,-1,1,-1];
  const samples=[0,60,140].map((t,i)=>({t,heading:0,counts:signs.map(v=>v*direction*i*80)}));
  const input={axis,source,hardware:A.dependency(p,'drive'),samples,method:'powered',reference:{kind:'marks',inches:(axis==='strafe'?6:12)*direction*scale}};
  return {input,trial:A.driveTrial(p,input)};
}
const trials=(p,scale=1,source='control-hub')=>['forward','strafe'].flatMap(axis=>[1,-1].map(direction=>measure(p,axis,direction,scale,source).trial));

test('separate powered reference scales, one-step Undo and dependency invalidation',()=>{
  const p=project();general(p);const ch=p.calibration.chassis,first=A.acceptDrive(p,trials(p));
  assert.equal(first.forwardInchesPerTick,.075);assert.equal(first.strafeInchesPerTick,.0375);
  assert.equal(first.motors.frontRight.sign,-1);assert.equal(A.driveCalibration(p),first);
  A.acceptDrive(p,trials(p,1.1));assert.equal(A.undoDrive(p),true);assert.equal(ch.driveReference,first);assert.equal(A.undoDrive(p),false);
  const dep=A.dependency(p,'foresight');p.robot.massLb+=4;assert.notEqual(A.dependency(p,'foresight'),dep);assert.equal(A.driveCalibration(p),first);
  p.calibration=T.sanitize(p.calibration);assert.equal(A.driveCalibration(p).strafeInchesPerTick,.0375);
  p.sensors.localization='odometry';assert.equal(A.driveCalibration(p),null);
  assert.equal(A.encoderRoles(p).front_left,'pod');assert.equal(p.calibration.chassis.driveReference.at,first.at);
});
test('manual strafe, drift, incomplete channels and interrupted or inconsistent sets cannot replace an accepted record',()=>{
  const p=project();general(p);const good=trials(p),prev=A.acceptDrive(p,good),{input}=measure(p,'strafe',1);
  assert.throws(()=>A.driveTrial(p,{...input,method:'hand-push'}),/powered/);
  assert.throws(()=>A.driveTrial(p,{...input,reference:{inches:12,kind:'imu'}}),/marks/);
  assert.throws(()=>A.driveTrial(p,{...input,samples:[...input.samples.slice(0,2),{...input.samples.at(-1),heading:14}]}),/turned/);
  assert.throws(()=>A.driveTrial(p,{...input,samples:[...input.samples.slice(0,2),{...input.samples.at(-1),t:1023}]}),/stopped/);
  assert.throws(()=>A.acceptDrive(p,good.slice(1)),/both directions/);
  assert.throws(()=>A.acceptDrive(p,[...good.slice(0,-1),{...good.at(-1),inches:good.at(-1).inches*2}]),/disagree/);
  assert.equal(A.driveCalibration(p),prev);
  p.calibration.chassis.byGeneral.evidence.encoders.front_left={role:'drive',status:'unavailable'};
  assert.equal(A.driveCalibration(p),null);assert.throws(()=>A.driveTrial(p,input),/four drive/);
});
test('simulated trials can be inspected separately from a measured profile',()=>{
  const p=project();general(p,'simulation');A.acceptDrive(p,trials(p,1,'simulation'));
  assert.equal(p.calibration.chassis.simDriveReference.source,'simulation');
  assert.equal(A.driveCalibration(p),null);assert.equal(p.calibration.chassis.driveReference,undefined);
});
test('plan follows live roles and distinguishes a silent configured counter from an optional drive encoder',()=>{
  const p=project('odometry');general(p);const l=live(p);
  assert.ok(A.plan(p,l).steps.find(s=>s.id==='odometry').detail.includes('front_left'));
  delete l.values['m:front_left:pos'];const missing=A.plan(p,l);
  assert.ok(missing.faults.some(t=>t.includes('configured odometry pod on front_left')));assert.ok(!missing.steps.some(s=>s.id==='odometry'||s.id==='drive-reference'));
  const pin=project('fused');general(pin);const pl=live(pin);pl.frame.i[1].v.status='FAULT_X_POD_NOT_DETECTED';
  assert.ok(A.plan(pin,pl).faults.some(t=>t.includes('FAULT_X_POD')));assert.ok(!A.plan(pin,pl).steps.some(s=>s.id==='foresight'));
  const g=project('gyro');assert.deepEqual(A.plan(g,live(g)).steps.map(s=>s.id),['general']);
  const ot=project('optical');general(ot);assert.ok(A.plan(ot,live(ot)).steps.some(s=>s.id==='optical'));
});
test('separate endpoint evidence, explicit readiness and route changes',()=>{
  const p=project(),goal={x:10,y:20,heading:179},
    input={source:'control-hub',routeId:'red',routeVersion:'v1',leg:2,goal,estimate:goal,outcome:'settled',mechanismReady:true,scored:true,positionToleranceIn:1,headingToleranceDeg:3};
  assert.equal(A.recordEndpoint(p,input).scoring,'unknown');
  const withMarks={...input,reference:{kind:'marks'},actual:{x:10,y:20.5,heading:-179}};
  const hit=A.recordEndpoint(p,withMarks);assert.equal(hit.errorDeg,2);assert.equal(hit.scoring,'verified');
  assert.equal(A.recordEndpoint(p,{...withMarks,actual:{...goal,x:15}}).scoring,'missed');
  assert.equal(A.recordEndpoint(p,{...withMarks,source:'simulation'}).scoring,'simulated');
  assert.equal(A.recordEndpoint(p,{...withMarks,mechanismReady:undefined}).scoring,'unknown');
  assert.throws(()=>A.recordEndpoint(p,{...withMarks,reference:{kind:'field-camera'}}),/independent/);
  assert.equal(A.endpoints(p,'red','v1').length,5);assert.equal(A.endpoints(p,'red','v2').length,0);
});
test('custom Pinpoint resolution survives project reload and overrides the stock pod ticks/mm',()=>{
  const r=C.robot({odometry:{pinpoint:{ticksPerMm:11.125}}},'ftc');
  const h=F.hardware(r,'fused');assert.equal(h.pinpointMount.ticksPerMm,11.125);assert.equal(h.pinpointMount.customResolution,true);
  assert.equal(C.robot({odometry:{pinpoint:{ticksPerMm:-2}}},'ftc').odometry,undefined);
});

test('a virtual Debug pulse measures powered strafe, and a broken link invalidates a completed draft',async()=>{
  const p=project();general(p);
  const listeners=new Set(),ends=new Set(),lines=[],names=slots.map(k=>p.calibration.chassis.byGeneral.evidence.wheels[k].name);
  const values={'i:imu:yaw':0},start=performance.now();let command,connected=true;
  for(const n of names)values['m:'+n+':pos']=0;
  const manifest={chassisPulse:true};
  const debug={running:()=>connected,latest:()=>({manifest}),values:()=>values,
    listen(fn){listeners.add(fn);return ()=>listeners.delete(fn);},onEnd(fn){ends.add(fn);return ()=>ends.delete(fn);},
    send(line){lines.push(line);const f=line.split('\t');if(f[0]==='A')command={id:Number(f[1]),until:performance.now()+Number(f[2]),powers:[5,7,9,11].map(i=>Number(f[i]))};return true;}};
  const timer=setInterval(()=>{
    const t=performance.now(),f={t:t-start};
    if(command){
      const done=t>=command.until;
      if(!done)names.forEach((n,i)=>values['m:'+n+':pos']+=Math.sign(command.powers[i])*7);
      f.cp={id:command.id,done,problem:'',samples:done?[[0,0,0,0,0],[.5,...names.map(n=>values['m:'+n+':pos'])]]:[]};
    }
    for(const fn of listeners)fn(f,values);
  },25);
  try{
    const cap=A.captureDrive(p,{debug,axis:'strafe',direction:1,source:'control-hub'});await cap.done;
    const trial=cap.finish({inches:5,kind:'marks'});assert.ok(trial.ticks>0);assert.equal(trial.method,'powered');
    assert.equal(lines.filter(l=>l.startsWith('A\t')).length,1);assert.equal(lines.at(-1),'X');
    command=null;
    const stopped=A.captureDrive(p,{debug,axis:'forward',direction:1,source:'control-hub'});
    connected=false;for(const end of [...ends])end();
    await assert.rejects(stopped.done,/stopped/);assert.throws(()=>stopped.finish({kind:'marks',inches:5}),/did not finish/);
    assert.equal(p.calibration.chassis.driveReference,undefined);assert.equal(listeners.size,0);
  }finally{clearInterval(timer);}
});
