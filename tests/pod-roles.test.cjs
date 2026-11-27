'use strict';
// Odometry pods have fixed roles: the Pinpoint's parallel wheel is its X pod and its perpendicular wheel its Y pod, always.
// A setup saved while Mechanisms still let pod 1 be the Y pod (sensorPlace.pinpoint.pod1 'y') opens with every pod where it
// was: the X and Y pods' places were kept by their roles all along, so only that choice goes, and nothing the exports or
// Calibrate read changes.
const test=require('node:test'),assert=require('node:assert/strict');
globalThis.DeckSimConfig=require('../ui/sim-config.js');globalThis.DeckSensorPlace=require('../ui/sim-sensor-place.js');globalThis.DeckHubMount=require('../ui/sim-hub-mount.js');
const C=globalThis.DeckSimConfig,SP=globalThis.DeckSensorPlace,F=require('../ui/sim-ftc.js'),W=require('../ui/sim-wiring.js');
test('a setup saved with pod 1 as the Y pod loads with each pod in the same place, as the parallel and perpendicular wheel',()=>{
  const saved={length:16,width:16,odometry:{pinpoint:{xOffset:-6,xForward:7,yOffset:-7,yLeft:0,xReversed:true}},sensorPlace:{pinpoint:{x:1,y:2,z:3,from:'typed',pod1:'y'},pods:{x:{z:1.5,rolls:'forward'},y:{z:1.25,rolls:'sideways'}}}};
  const r=C.robot(JSON.parse(JSON.stringify(saved)),'ftc');
  assert.equal(r.sensorPlace.pinpoint.pod1,undefined,'the old choice is gone');
  assert.deepEqual(r.odometry.pinpoint,saved.odometry.pinpoint,'every odometry number is as it was saved');
  assert.deepEqual(SP.podZ(r),{x:1.5,y:1.25},'and each pod’s height stays with it');
  assert.deepEqual(SP.podRolls(r),{x:'forward',y:'sideways'});
  // The exports read the same Pinpoint offsets as before the change.
  const was=F.hardware({...C.robot({},'ftc'),length:16,width:16,odometry:saved.odometry},'fused').pinpointMount,now=F.hardware(r,'fused').pinpointMount;
  for(const k of ['xOffset','yOffset','xReversed','yReversed'])assert.equal(now[k],was[k],k);
  // Mechanisms draws the parallel wheel at the X pod's place and the perpendicular wheel at the Y pod's.
  const pods=W.podsOf({project:{robot:r,sensors:{localization:'fused'}}});
  assert.deepEqual(pods.map(p=>[p.title,p.x,p.y]),[['Parallel wheel',7,-6],['Perpendicular wheel',-7,0]]);
});
test('three pods on motor ports are a left and a right parallel wheel and a perpendicular wheel',()=>{
  const pods=W.podsOf({project:{robot:C.robot({},'ftc'),sensors:{localization:'odometry3'}}});assert.deepEqual(pods.map(p=>[p.key,p.role,p.title]),[['pod:par_left','x','Left parallel wheel'],['pod:par_right','x','Right parallel wheel'],['pod:perp','y','Perpendicular wheel']]);
  assert.deepEqual(W.podsOf({project:{robot:C.robot({},'ftc'),sensors:{localization:'odometry'}}}).map(p=>p.title),['Parallel wheel','Perpendicular wheel']);});
