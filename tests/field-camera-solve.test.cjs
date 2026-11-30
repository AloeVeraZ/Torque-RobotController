'use strict';
// Calibrate → Field camera geometry (ui/field-camera-solve.js): the camera found from the four floor tags,
// and the robot found from its tag, on synthetic pictures made with the same camera model plus 0.3 px noise.
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../ui/field-camera-solve.js');

function rng(seed){let a=seed>>>0;const u=()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};
  return ()=>{const a1=Math.max(u(),1e-12),a2=u();return Math.sqrt(-2*Math.log(a1))*Math.cos(2*Math.PI*a2);};}
const W=1280,H=720,NOISE=.3;
// A detection the way a real detector would give it: dropped when any corner falls outside the picture.
function detect(cam,pose,id,g){
  const c=S.tagCorners(pose).map(X=>S.project(cam,X));
  if(c.some(p=>!p||p[0]<0||p[1]<0||p[0]>W||p[1]>H))return null;
  const corners=c.map(p=>[p[0]+NOISE*g(),p[1]+NOISE*g()]);
  return {id,corners,center:[corners.reduce((s,p)=>s+p[0],0)/4,corners.reduce((s,p)=>s+p[1],0)/4]};
}
function frames(cam,lay,robot,g,n=12,skip=[]){
  return [...Array(n)].map(()=>{
    const out=lay.corners.filter(c=>!skip.includes(c.id)).map(c=>detect(cam,c,c.id,g));
    if(robot)out.push(detect(cam,S.tagFromRobot(robot,lay.robot),lay.robot.id,g));
    return out.filter(Boolean);
  });
}
const LAY=S.layout({robot:{height:14,dx:-2,dy:1.5,yaw:90}});
const CAMS={
  a:S.lookAt({position:[72,72,120],target:[72,72,0],f:600,width:W,height:H}),
  b:S.lookAt({position:[72,-60,90],target:[72,50,0],f:850,width:W,height:H}),
  c:S.lookAt({position:[72,-60,90],target:[72,50,0],f:1000,width:W,height:H,k1:-.25,k2:.05}),
};
const allInFrame=cam=>LAY.corners.every(c=>S.tagCorners(c).every(X=>{const p=S.project(cam,X);return p&&p[0]>=0&&p[1]>=0&&p[0]<=W&&p[1]<=H;}));
const wrap=d=>((d%360)+540)%360-180;

// Robot poses at many points over the field; returns the worst errors. One frame's heading on a 6 in tag
// 20–30 px across has about 0.4° of noise, so the 1° check averages five frames (a sixth of a second
// of a still robot); the one-frame worst is printed alongside.
function sweep(truth,found,g,{perPoint=1}={}){
  let worst={xy:0,heading:0,n:0};
  for(let x=12;x<=132;x+=15)for(let y=12;y<=132;y+=15)for(const heading of [0,37,-120]){
    const pose={x,y,heading},tag=S.tagFromRobot(pose,LAY.robot);
    const dets=[...Array(perPoint)].map(()=>detect(truth,tag,34,g)).filter(Boolean);
    if(dets.length<perPoint)continue;
    const det={id:34,corners:[0,1,2,3].map(i=>[0,1].map(k=>dets.reduce((s,d)=>s+d.corners[i][k],0)/dets.length))};
    const r=S.robotPose(det,found,LAY);
    worst.xy=Math.max(worst.xy,Math.hypot(r.x-x,r.y-y));worst.heading=Math.max(worst.heading,Math.abs(wrap(r.heading-heading)));worst.n++;
  }
  return worst;
}

test('layout defaults: a 144 in field, tags 30–33 6 in from both walls, robot tag 34',()=>{
  const L=S.layout();
  assert.deepEqual(L.field,{w:144,h:144});
  assert.deepEqual(L.corners.map(c=>[c.id,c.x,c.y,c.size]),[[30,6,6,6],[31,138,6,6],[32,138,138,6],[33,6,138,6]]);
  assert.equal(L.robot.id,34);
  const M=S.layout({field:{w:120,h:120}});assert.equal(M.corners[2].x,114);
});

test('corner order follows the printed tag: counter-clockwise on the floor, clockwise on the picture',()=>{
  const c=S.tagCorners({x:10,y:20,z:0,yaw:0,size:6});
  assert.deepEqual(c[0],[7,17,0]);assert.deepEqual(c[2],[13,23,0]);
  const area=p=>p.reduce((s,a,i)=>{const b=p[(i+1)%4];return s+a[0]*b[1]-b[0]*a[1];},0)/2;
  assert.ok(area(c)>0,'counter-clockwise in field x,y');
  const uv=c.map(X=>S.project(CAMS.a,X));
  assert.ok(area(uv)<0,'clockwise in u,v with v down');
  assert.ok(uv[0][1]>uv[3][1],'corner 0 lower on the picture than corner 3');
});

test('robot tag yaw: heading 0 with yaw 0 puts the tag\'s printed up along +X',()=>{
  const r={size:6,height:10,dx:0,dy:0,yaw:0},tag=S.tagFromRobot({x:50,y:50,heading:0},r),c=S.tagCorners(tag);
  const up=[c[3][0]-c[0][0],c[3][1]-c[0][1]];
  assert.ok(up[0]>5.9&&Math.abs(up[1])<1e-9);
  const back=S.robotFromTag(tag,r);assert.ok(Math.abs(back.heading)<1e-9);
  const r2={size:6,height:10,dx:3,dy:-2,yaw:90},p={x:40,y:70,heading:30},b2=S.robotFromTag(S.tagFromRobot(p,r2),r2);
  assert.ok(Math.abs(b2.x-40)<1e-9&&Math.abs(b2.y-70)<1e-9&&Math.abs(b2.heading-30)<1e-9);
});

test('project, ray and onPlane agree, distortion included',()=>{
  for(const cam of Object.values(CAMS))for(const X of [[10,10,0],[100,40,12],[70,130,0]]){
    const uv=S.project(cam,X),p=S.onPlane(cam,uv,X[2]);
    assert.ok(Math.hypot(p[0]-X[0],p[1]-X[1])<1e-6);
  }
  assert.equal(S.project(CAMS.a,[72,72,130]),null,'behind the camera');
  const d=S.describe(CAMS.b);
  assert.ok(Math.abs(d.position[1]+60)<1e-9&&Math.abs(d.position[2]-90)<1e-9);
  assert.ok(Math.abs(d.headingDeg-90)<1e-6,'points along +Y');
  assert.ok(Math.abs(d.aim[1]-50)<1e-6);
  assert.ok(S.describe(CAMS.a).tiltDeg<1e-6);
});

test('every test camera sees all four floor tags',()=>{for(const [k,cam] of Object.entries(CAMS))assert.ok(allInFrame(cam),k);});

for(const key of ['b','c']){
  test(`camera (${key}): floor tags alone find the camera and the robot within 0.5 in and 1°`,t=>{
    const g=rng(key==='b'?11:12),truth=CAMS[key];
    const r=S.calibrate(frames(truth,LAY,null,g),LAY,{width:W,height:H});
    assert.ok(r.ok,r.problems.join(' '));
    const C=r.camera;
    t.diagnostic(`f ${C.f.toFixed(1)} (true ${truth.f}), k1 ${C.k1.toFixed(3)}, k2 ${C.k2.toFixed(3)}, position ${C.position.map(x=>x.toFixed(2)).join(', ')}, rms ${r.rmsPx.toFixed(3)} px, floor ${r.fieldErrIn.toFixed(3)} in, σ pose ${C.sigma.poseIn.toFixed(3)} in`);
    assert.ok(Math.abs(C.f/truth.f-1)<.03);
    assert.ok(Math.hypot(...C.position.map((x,i)=>x-truth.position[i]))<3);
    const one=sweep(truth,C,g),w=sweep(truth,C,g,{perPoint:5});
    t.diagnostic(`robot over ${w.n} poses: worst ${w.xy.toFixed(3)} in, ${w.heading.toFixed(3)}° (5 frames); one frame ${one.xy.toFixed(3)} in, ${one.heading.toFixed(3)}°`);
    assert.ok(w.n>100);
    assert.ok(w.xy<.5,`position ${w.xy}`);
    assert.ok(w.heading<1,`heading ${w.heading}`);
  });
}

test('camera (a), straight down: floor tags alone give ok:false and say what to do',()=>{
  const g=rng(21),r=S.calibrate(frames(CAMS.a,LAY,null,g),LAY,{width:W,height:H});
  assert.equal(r.ok,false);
  assert.ok(r.problems.some(p=>/straight down/.test(p)&&/robot/.test(p)&&/height/.test(p)),r.problems.join(' '));
});

test('camera (a), straight down: the robot tag in view pins the height',t=>{
  const g=rng(22),truth=CAMS.a;
  const r=S.calibrate(frames(truth,LAY,{x:50,y:80,heading:20},g,40),LAY,{width:W,height:H});
  assert.ok(r.ok,r.problems.join(' '));
  t.diagnostic(`height ${r.camera.position[2].toFixed(2)} in (true 120), f ${r.camera.f.toFixed(1)} (true 600), σ height ${r.camera.sigma.heightIn.toFixed(2)} in, σ pose ${r.camera.sigma.poseIn.toFixed(3)} in`);
  const one=sweep(truth,r.camera,g),w=sweep(truth,r.camera,g,{perPoint:5});
  t.diagnostic(`robot over ${w.n} poses: worst ${w.xy.toFixed(3)} in, ${w.heading.toFixed(3)}° (5 frames); one frame ${one.xy.toFixed(3)} in, ${one.heading.toFixed(3)}°`);
  assert.ok(w.n>100);
  assert.ok(w.xy<.5,`position ${w.xy}`);
  assert.ok(w.heading<1,`heading ${w.heading}`);
  assert.ok(Math.abs(r.camera.robot.x-50)<.5&&Math.abs(r.camera.robot.y-80)<.5,'the robot pose found in the bundle');
});

test('camera (a), straight down: a typed camera height pins it too',t=>{
  const g=rng(23),truth=CAMS.a;
  const r=S.calibrate(frames(truth,LAY,null,g),LAY,{width:W,height:H},{cameraHeight:120});
  assert.ok(r.ok,r.problems.join(' '));
  t.diagnostic(`f ${r.camera.f.toFixed(1)} (true 600)`);
  const one=sweep(truth,r.camera,g),w=sweep(truth,r.camera,g,{perPoint:5});
  t.diagnostic(`robot over ${w.n} poses: worst ${w.xy.toFixed(3)} in, ${w.heading.toFixed(3)}° (5 frames); one frame ${one.xy.toFixed(3)} in, ${one.heading.toFixed(3)}°`);
  assert.ok(w.xy<.5&&w.heading<1);
});

test('a missing corner tag is named by its corner',()=>{
  const g=rng(31),r=S.calibrate(frames(CAMS.b,LAY,null,g,12,[32]),LAY,{width:W,height:H});
  assert.equal(r.seen[32],false);assert.equal(r.seen[30],true);
  assert.ok(r.problems.some(p=>/top-right corner \(tag 32\)/.test(p)),r.problems.join(' '));
  const two=S.calibrate(frames(CAMS.b,LAY,null,g,12,[31,32]),LAY,{width:W,height:H});
  assert.equal(two.ok,false);
  assert.ok(two.problems.some(p=>/bottom-right corner \(tag 31\) and the tag in the top-right corner \(tag 32\)/.test(p)),two.problems.join(' '));
});

test('a robot that moves while measuring is left out',()=>{
  const g=rng(41),fr=frames(CAMS.b,LAY,null,g);
  fr.forEach((f,i)=>f.push(detect(CAMS.b,S.tagFromRobot({x:40+i*2,y:60,heading:0},LAY.robot),34,g)));
  const r=S.calibrate(fr,LAY,{width:W,height:H});
  assert.ok(r.ok);assert.ok(r.problems.some(p=>/robot moved/.test(p)));
});

test('precision: inches per pixel grows with distance from the camera',()=>{
  const near=S.precision(CAMS.b,LAY,[72,10]),far=S.precision(CAMS.b,LAY,[72,134]);
  assert.ok(near>0&&far>near*2,`${near} ${far}`);
  const down=S.precision(CAMS.a,LAY,[72,72]);assert.ok(Math.abs(down-(120-14)/600)<.01);
});

test('end to end: rendered pictures → tag detector → calibrate → robotPose, tilted barrel-lens camera',t=>{
  // 8 in floor tags: from this camera a 6 in tag at the far wall is about 26×13 px, 1.6 px per code cell,
  // which is below what the detector can read (it finds only the two near tags).
  const Tags=require('../ui/field-camera-tags.js'),cam=CAMS.c,project=(x,y,z)=>S.project(cam,[x,y,z]);
  const L8=S.layout({corners:[{size:8},{size:8},{size:8},{size:8}],robot:LAY.robot});
  const floor=L8.corners.map(c=>({id:c.id,corners:S.tagCorners(c)}));
  const picture=(extra,seed)=>Tags.detect(Tags.synth({width:W,height:H,project,tags:[...floor,...extra],background:'field',noise:2,blur:.7,seed}),W,H);
  const cal=[1,2,3].map(seed=>picture([],seed));
  cal.forEach(f=>assert.deepEqual(f.map(d=>d.id).sort(),[30,31,32,33]));
  const r=S.calibrate(cal,L8,{width:W,height:H});
  assert.ok(r.ok,r.problems.join(' '));
  t.diagnostic(`f ${r.camera.f.toFixed(1)} (true 1000), k1 ${r.camera.k1.toFixed(3)}, rms ${r.camera&&r.rmsPx.toFixed(3)} px`);
  let worst=0,worstH=0;
  [{x:30,y:30,heading:0},{x:72,y:72,heading:45},{x:115,y:40,heading:-90},{x:40,y:110,heading:160},{x:110,y:115,heading:30}].forEach((pose,i)=>{
    const tag=S.tagFromRobot(pose,LAY.robot),det=picture([{id:34,corners:S.tagCorners(tag)}],10+i).find(d=>d.id===34);
    assert.ok(det,`robot tag seen at ${pose.x}, ${pose.y}`);
    const p=S.robotPose(det,r.camera,L8);
    worst=Math.max(worst,Math.hypot(p.x-pose.x,p.y-pose.y));worstH=Math.max(worstH,Math.abs(wrap(p.heading-pose.heading)));
  });
  t.diagnostic(`robot: worst ${worst.toFixed(3)} in, ${worstH.toFixed(2)}°`);
  assert.ok(worst<1,`position ${worst}`);
});
