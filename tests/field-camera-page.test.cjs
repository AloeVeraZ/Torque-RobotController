'use strict';
// Calibrate → Field camera's page logic (ui/sim-field-camera.js): what is saved, the recording kept small, the simulated
// robot's loop, when a recording starts and stops, and the two simulated cameras end to end through the real
// synth → detect → calibrate → robot pose.
const test=require('node:test'),assert=require('node:assert/strict');
globalThis.DeckFieldTags=require('../ui/field-camera-tags.js');globalThis.DeckFieldSolve=require('../ui/field-camera-solve.js');globalThis.DeckFieldTrack=require('../ui/field-camera-track.js');
const F=require('../ui/sim-field-camera.js'),S=globalThis.DeckFieldSolve,TG=globalThis.DeckFieldTags,Tune=require('../ui/sim-tune.js');

test('settings: defaults, older saves, and what cannot be used is put right',()=>{
  const d=F.settings(null);
  assert.equal(d.source.kind,'sim');assert.equal(d.source.placement,'middle');assert.equal(d.source.quality,'good');assert.equal(d.source.mirrored,false);
  assert.equal(d.tags.sizeMm,64);assert.equal(d.tags.fit,'walls');assert.deepEqual(d.tags.corners,{ids:null,turns:null});assert.equal(d.tags.robot.id,0);
  assert.deepEqual(d.make.corners,[1,2,3,4]);assert.equal(d.camera,null);
  const odd=F.settings({source:{kind:'usb',placement:'up',quality:'8k'},tags:{sizeMm:5000,fit:'ceiling',corners:{ids:[1,1,2,3],turns:[0,0,0,0]},robot:{id:'7',dx:99,yaw:270}},make:{corners:[600,'2',2,'x']},cameraHeight:-4});
  assert.equal(odd.source.kind,'sim');assert.equal(odd.source.placement,'middle');assert.equal(odd.source.quality,'good');
  assert.deepEqual([odd.tags.sizeMm,odd.tags.fit,odd.tags.corners.ids],[300,'walls',null],'repeated corner ids are dropped');
  assert.deepEqual([odd.tags.robot.id,odd.tags.robot.dx,odd.tags.robot.yaw],[7,30,-90]);assert.deepEqual(odd.make.corners,[2]);assert.equal(odd.cameraHeight,null);
  // A corner numbering that uses the robot's id is dropped; a good one keeps its turns.
  assert.equal(F.settings({tags:{corners:{ids:[0,1,2,3]}}}).tags.corners.ids,null);
  assert.deepEqual(F.settings({tags:{corners:{ids:[3,1,4,2],turns:[1,3,0,2]}}}).tags.corners,{ids:[3,1,4,2],turns:[1,3,0,2]});
  // The older layout (tags 30–33 in inches) starts again, its camera with it.
  const older=F.settings({tags:{corners:[{id:30,size:6},{id:31,size:6},{id:32,size:6},{id:33,size:6}],robot:{id:34,size:6}},camera:{cam:{R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0],f:600}}});
  assert.equal(older.tags.robot.id,0);assert.equal(older.camera,null);
  // The robot tag's height is the robot's: Setup's, or typed here when Setup has none.
  const L=F.layoutOf(d,17);assert.equal(L.robot.height,17);assert.ok(Math.abs(L.robot.size-51.2/25.4)<1e-9);
  assert.deepEqual(F.robotSize(d,{length:18,width:17,heightIn:15}),{length:18,width:17,height:15,missing:[]});
  const typed=F.settings({robotSize:{height:11}});assert.deepEqual(F.robotSize(typed,{length:18}),{length:18,width:18,height:11,missing:['width','height']});
});

test('the words: corners as the drivers see them, and tags too small',()=>{
  assert.equal(F.numberWords([3,1,4,2]),'Tag 3 is at red’s left, 1 at red’s right, 4 at blue’s left and 2 at blue’s right.');
  assert.equal(F.sizeWords([{id:3,px:10}],64,14),'Tag 3 is only 10 pixels across in the picture. Torque needs about 14 to read it reliably. Hang the camera lower, use a higher resolution, or print bigger tags: at this camera’s resolution, tags of at least 90 mm will read.');
  assert.match(F.sizeWords([{id:3,px:12},{id:0,px:13,robot:true}],64,14),/^Tags 3 and 0 are only 12 to 13 pixels across/);
  assert.match(F.noTagWords(1280,720),/^Torque cannot read any tags in this picture\. .*at 1280 × 720.*at least 95 mm\./);
  for(const t of [F.numberWords([1,2,3,4]),F.sizeWords([{id:1,px:5}],64,24),F.noTagWords(640,480)])assert.doesNotMatch(t,/—/,'no em dashes');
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

// The simulated cameras through the real reader and solver, with the walls and arms drawn, the corner ids not known until
// red's left is pressed.
function frame(cam,st,pose,seed=1){const lay=F.simLayout(st,12),tags=[...lay.corners.map(c=>({id:c.id,corners:S.tagCorners(c)})),{id:lay.robot.id,corners:S.tagCorners(S.tagFromRobot(pose,lay.robot))}];
  const g=TG.synth({width:cam.width,height:cam.height,project:(x,y,z)=>S.project(cam,[x,y,z]),tags,shapes:F.simShapes(lay),background:'field',noise:2,blur:.6,gradient:.12,seed});
  return TG.detect(g,cam.width,cam.height,{decimate:'auto'});}
const simCam=(placement,quality)=>{const p=F.SIM[placement],q=F.QUALITY[quality];return S.lookAt({position:p.position,target:p.target,f:p.f*q.width/1280,width:q.width,height:q.height,k1:p.k1});};
for(const [placement,quality] of [['middle','good'],['side','good'],['middle','ordinary']])test(`simulated camera ${placement}, ${quality}: finds the field after red's left is pressed and tracks the robot within 1 in`,t=>{
  const cam=simCam(placement,quality),st=F.settings({source:{placement,quality}}),truth=F.simLayout(st,12);
  const still={x:40,y:30,heading:90},frames=[1,2,3].map(s=>frame(cam,st,still,s));
  assert.ok(frames.every(f=>f.length===5),`all 5 tags seen: ${frames.map(f=>f.map(d=>d.id))}`);
  const first=S.calibrate(frames,F.layoutOf(st,12),{width:cam.width,height:cam.height});assert.ok(first.ok,first.problems.join(' '));assert.equal(first.corners.known,false);
  const lab=S.relabel(first.corners,truth.corners[0].id);assert.deepEqual(lab.ids,truth.corners.map(c=>c.id));
  st.tags.corners={ids:lab.ids,turns:lab.turns};const lay=F.layoutOf(st,12),c=S.calibrate(frames,lay,{width:cam.width,height:cam.height});assert.ok(c.ok,c.problems.join(' '));
  const q=F.quality(c.camera,lay,c.fieldErrIn);assert.ok(q.within<1,q.text);assert.match(q.text,/^Torque places the robot to within about [\d.]+ in\.$/);
  assert.match(F.cameraWords(c.camera),/^The camera is \d+ in above the floor/);
  for(const pose of [{x:72,y:72,heading:0},{x:110,y:100,heading:-135},{x:30,y:115,heading:45}]){
    const d=frame(cam,st,pose,9).find(x=>x.id===lay.robot.id);assert.ok(d,`robot tag seen at ${JSON.stringify(pose)}`);
    const got=S.robotPose(d,c.camera,lay);assert.ok(Math.hypot(got.x-pose.x,got.y-pose.y)<1,`${JSON.stringify(pose)} → ${got.x},${got.y}`);}
  const small=F.sizesAfterFind(c.camera,lay);t.diagnostic(`tags too small: ${small.map(s=>`${s.id} ${s.px.toFixed(1)} px`).join(', ')||'none'}`);
  if(quality==='ordinary')assert.ok(small.length&&F.sizeWords(small,64,S.minPx(cam.width,cam.height)).includes('pixels across'),'an ordinary camera is told its tags are small');
});
test('simulated camera, poor: no tags read, and the plain warning instead of an answer',()=>{
  const cam=simCam('middle','poor'),st=F.settings({source:{quality:'poor'}}),frames=[1,2].map(s=>frame(cam,st,{x:40,y:30,heading:90},s));
  const c=S.calibrate(frames,F.layoutOf(st,12),{width:cam.width,height:cam.height});
  assert.equal(c.ok,false);assert.equal(c.camera,null);
  assert.ok(frames.every(f=>f.length<4),'it cannot read the corner tags');
  assert.match(F.noTagWords(cam.width,cam.height),/tags need to be at least \d+ mm/);
});
