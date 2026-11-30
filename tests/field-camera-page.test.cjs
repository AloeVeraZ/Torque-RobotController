'use strict';
// Calibrate → Field camera's page logic (ui/sim-field-camera.js): what is saved, the recording kept small, the simulated
// robot's loop, when a recording starts and stops, and the two simulated cameras end to end through the real
// synth → detect → calibrate → robot pose.
const test=require('node:test'),assert=require('node:assert/strict');
globalThis.DeckFieldTags=require('../ui/field-camera-tags.js');globalThis.DeckFieldSolve=require('../ui/field-camera-solve.js');globalThis.DeckFieldTrack=require('../ui/field-camera-track.js');
const F=require('../ui/sim-field-camera.js'),S=globalThis.DeckFieldSolve,TG=globalThis.DeckFieldTags,Tune=require('../ui/sim-tune.js');

test('settings: defaults, and what cannot be used is put right',()=>{
  const d=F.settings(null);
  assert.equal(d.source.kind,'sim');assert.equal(d.source.placement,'middle');
  assert.deepEqual(d.tags.corners.map(c=>c.id),[30,31,32,33]);assert.equal(d.tags.robot.id,34);assert.equal(d.tags.robot.height,null);
  assert.ok(d.tags.corners.every(c=>c.size===6));assert.equal(d.camera,null);
  const odd=F.settings({source:{kind:'usb',placement:'up'},tags:{corners:[{id:99,size:-1},{id:40,size:80}],robot:{id:'35',size:'7',height:200,dx:99,yaw:270}},camera:{cam:{R:[1]}},cameraHeight:-4});
  assert.equal(odd.source.kind,'sim');assert.equal(odd.source.placement,'middle');
  assert.deepEqual(odd.tags.corners.map(c=>[c.id,c.size]),[[30,1],[40,30],[32,6],[33,6]]);
  assert.deepEqual([odd.tags.robot.id,odd.tags.robot.size,odd.tags.robot.height,odd.tags.robot.dx,odd.tags.robot.yaw],[35,7,60,30,-90]);
  assert.equal(odd.camera,null);assert.equal(odd.cameraHeight,null);
  // The robot tag's height follows Setup's robot until it is typed.
  assert.equal(F.layoutOf(d,17).robot.height,17);assert.equal(F.layoutOf({...d,tags:{...d.tags,robot:{...d.tags.robot,height:9}}},17).robot.height,9);assert.equal(F.layoutOf(d,undefined).robot.height,12);
});

test('a recording is kept small and survives the saved project’s clean-up',()=>{
  const run=Array.from({length:30*60},(_,i)=>({t:i/60,x:10+i*.05,y:20,heading:i*.1}));
  const kept=F.decimate(run);assert.ok(kept.length<=151&&kept.length>=140,`${kept.length} samples`);
  const packed=F.pack(kept);assert.ok(packed.every(c=>c.length<=64));
  const saved=Tune.sanitize({mechs:{},fieldCamera:{recording:{at:'now',route:'r1',seconds:30,samples:packed}}});
  const back=F.unpack(saved.fieldCamera.recording.samples);assert.equal(back.length,kept.length);
  assert.ok(Math.abs(back.at(-1).x-kept.at(-1).x)<.01);
  assert.ok(F.decimate(Array.from({length:10000},(_,i)=>({t:i,x:0,y:0,heading:0}))).length<=600);
});

test('the simulated robot: still at the start, the run, still at the end, again',()=>{
  const trace=[{t:5,x:0,y:0,heading:0},{t:7,x:20,y:0,heading:90}],start={x:1,y:2,heading:3};
  assert.deepEqual(F.simPose(null,start,10),start);
  assert.deepEqual(F.simPose(trace,start,1),{x:0,y:0,heading:0});
  const mid=F.simPose(trace,start,3);assert.ok(Math.abs(mid.x-10)<1e-9&&Math.abs(mid.heading-45)<1e-9);
  assert.deepEqual(F.simPose(trace,start,5),{x:20,y:0,heading:90});
  assert.deepEqual(F.simPose(trace,start,7+1),{x:0,y:0,heading:0},'the loop is 2 + 2 + 3 s');
});

test('recording starts when the robot moves and stops 2 s after it is still',()=>{
  const r=F.recorder(),ev=[];let t=0;const at=(x,h=0)=>{ev.push([t,r.push({t,x,y:0,heading:h})]);t+=1/15;};
  for(let i=0;i<15;i++)at(10);assert.ok(!r.on);
  for(let i=0;i<30;i++)at(10+i*.8);assert.ok(r.on);
  while(t<6)at(34);assert.ok(!r.on);
  const started=ev.find(e=>e[1]==='started')[0],stopped=ev.find(e=>e[1]==='stopped')[0];
  assert.ok(started>1&&started<1.5,`started at ${started}`);assert.ok(stopped>4.9&&stopped<5.5,`stopped at ${stopped}`);
  const run=r.take();assert.ok(run[0].t<started&&run.at(-1).t<stopped-1.5);
  // Turning on the spot counts as moving; Start and Stop take over.
  const q=F.recorder();t=0;for(let i=0;i<20;i++){q.push({t,x:0,y:0,heading:i*3});t+=1/15;}assert.ok(q.on);
  const m=F.recorder();m.start(0);for(let i=0;i<100;i++)m.push({t:i/15,x:0,y:0,heading:0});assert.ok(m.on,'manual keeps going');assert.ok(m.stop());assert.ok(!m.on);
});

// The simulated cameras through the real reader and solver.
function frame(cam,lay,pose,seed=1){const tags=[...lay.corners.map(c=>({id:c.id,corners:S.tagCorners(c)})),{id:lay.robot.id,corners:S.tagCorners(S.tagFromRobot(pose,lay.robot))}];
  const g=TG.synth({width:cam.width,height:cam.height,project:(x,y,z)=>S.project(cam,[x,y,z]),tags,background:'field',noise:2,blur:.6,gradient:.12,seed});
  return TG.detect(g,cam.width,cam.height,{ids:[...lay.corners.map(c=>c.id),lay.robot.id]});}
for(const placement of ['middle','side'])test(`simulated camera ${placement}: finds the field and tracks the robot within 1 in`,()=>{
  const p=F.SIM[placement],cam=S.lookAt({position:p.position,target:p.target,f:p.f,width:1280,height:720,k1:p.k1}),st=F.settings({source:{placement}}),lay=F.layoutOf(st,14);
  const still={x:40,y:30,heading:90},frames=[1,2,3,4,5,6].map(s=>frame(cam,lay,still,s));
  assert.ok(frames.every(f=>f.length===5),`all 5 tags seen: ${frames.map(f=>f.length)}`);
  const c=S.calibrate(frames,lay,{width:1280,height:720});assert.ok(c.ok,c.problems.join(' '));
  const q=F.quality(c.camera,lay,c.fieldErrIn);assert.ok(q.within<1,q.text);assert.match(q.text,/^Torque places the robot to within about [\d.]+ in\.$/);
  assert.match(F.cameraWords(c.camera),/^The camera is \d+ in above the floor/);
  for(const pose of [{x:72,y:72,heading:0},{x:110,y:100,heading:-135},{x:30,y:115,heading:45}]){
    const d=frame(cam,lay,pose,9).find(x=>x.id===lay.robot.id);assert.ok(d,`robot tag seen at ${JSON.stringify(pose)}`);
    const got=S.robotPose(d,c.camera,lay);assert.ok(Math.hypot(got.x-pose.x,got.y-pose.y)<1,`${JSON.stringify(pose)} → ${got.x},${got.y}`);}
  const small=F.smallTags(frames,lay);
  if(placement==='side')assert.deepEqual(small.map(s=>s.id),[32,33],'the far corners look small from the side');else assert.deepEqual(small,[]);
});
