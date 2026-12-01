'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Calibrate → IMU calibration, its own page (ui/imu-drive-cal.js through ui/field-camera-auto.js), in the real app with no robot: the
// simulated mecanum robot has its front right and back left motors reversed and an IMU that drifts and is noisy. The run
// reads the IMU still, pulses the 16 patterns, finds the clockwise one, drives forward, asks whether it went toward its front
// (the test answers from where the simulated robot really went), and writes each motor's way round, Drive forward and
// backward, and the IMU's left turn where Electronics and Mechanisms read them. Slide left and right are left for a person.
// A second run with the IMU upside down from Setup's facing: the first answer is No, every motor flips, and the result is the
// same. Undo puts everything back. Nothing is ever sent to a robot.
// No camera and no Field camera setup: the page needs neither, and names no camera.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright [DECK_SHOTS=dir] node tests/field-camera-imu-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-field-imu-')),env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:data,ADB:NO_ROBOT_ADB};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    await app.evaluate(({BrowserWindow})=>{for(const w of BrowserWindow.getAllWindows())w.webContents.setBackgroundThrottling(false);});
    // No robot anywhere: every robot-link call says so, and any line sent to a robot is counted.
    await app.evaluate(({ipcMain})=>{const g=global;g.__sent=[];ipcMain.removeHandler('robot-link');ipcMain.handle('robot-link',async(e,action,d)=>{
      if(action==='debug-send'){g.__sent.push(d?.line);return {ok:true,value:true};}
      if(action==='detect')return {ok:true,value:{usb:{found:false},wifi:{robot:false}}};if(action==='usb-status')return {ok:true,value:{found:false}};
      return {ok:false,error:'no robot in this test: '+action};});});
    // The robot turns by the Control Hub's IMU (plain drive encoders), so its scale is the one measured.
    await page.evaluate(()=>{const s=document.querySelector('#sim-localization');s.value='encoders';s.dispatchEvent(new Event('change'));});
    await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');
    // IMU calibration is first in Calibrate's Automatic calibration group, and opens on its own page.
    await page.click('[data-cal-top=imucal]');await page.waitForSelector('#cal-panel-imucal:not([hidden]) [data-fca=start]');
    assert.equal(await page.getAttribute('[data-cal-top=imucal]','data-here'),'');
    const shots=process.env.DECK_SHOTS;if(shots){fs.mkdirSync(shots,{recursive:true});await page.locator('#calibrate-view nav.cal-flow').screenshot({path:path.join(shots,'calibrate-bar.png')});await page.screenshot({path:path.join(shots,'imu-calibration-page.png')});}
    {const lead=await page.textContent('#cal-panel-imucal [data-fca-lead]');assert.match(lead,/about 3 ft clear all round it/);assert.match(lead,/on the floor/);assert.match(lead,/raises its power a step at a time until it turns, up to 85 %/);}
    assert.equal(await page.locator('#cal-panel-imucal [data-fca-mode]').count(),0,'no camera choice');assert.doesNotMatch(await page.textContent('#cal-panel-imucal'),/camera/i,'no camera words');
    const pane=()=>page.textContent('#cal-imucal'),P='#cal-panel-imucal ';
    // One IMU-only run, answering the front question from where the simulated robot went since Drive forward began.
    async function run(){await page.waitForFunction(()=>!document.querySelector('#cal-panel-imucal [data-fca=start]')?.disabled,null,{timeout:20000}).catch(async()=>{throw Error('Start stays disabled: '+await pane());});
      await page.click(P+'[data-fca=start]');let from=null,answers=[];
      for(const end=Date.now()+240000;Date.now()<end;){if(await page.locator(P+'[data-fca-results], '+P+'[data-fca-said]').count())break;
        const st=await page.locator(P+'[data-fca-status]').textContent().catch(()=>'');if(/^Drive forward/.test(st||'')&&!from)from=await page.evaluate(()=>window.DeckFieldAuto.simPose());
        if(await page.locator(P+'[data-fca-answer=yes]').count()){const to=await page.evaluate(()=>window.DeckFieldAuto.simPose()),h=from.heading*Math.PI/180,dx=Math.cos(h)*(to.x-from.x)+Math.sin(h)*(to.y-from.y);
          const a=dx>0?'yes':'no';answers.push(a);await page.click(P+`[data-fca-answer=${a}]`);from=null;}
        await wait(100);}
      return answers;}
    for(const imuSign of [1,-1]){
      // A stiff chassis: the back left wheel turns only at 75 %, the others at 30 %.
      await page.evaluate(s=>window.DeckFieldAuto.simFaults({reverse:['frontRight','backLeft'],swap:null,imuReads:.97,imuSign:s,imuDrift:.3,imuNoise:.05,friction:{frontLeft:.3,frontRight:.3,backLeft:.75,backRight:.3}}),imuSign);
      // Away and back, so the simulated robot is made again with these mistakes.
      await page.click('[data-cal-top=fieldcam]');await page.click('[data-cal-top=imucal]');await page.waitForSelector(P+'[data-fca=start]');
      assert.match(await pane(),/The IMU cannot see a slide, or which motor is on which wheel/);assert.equal(await page.locator(P+'[data-fca-sim]').count(),1);
      const before=await page.evaluate(()=>window.DeckFieldAuto.records()),t0=Date.now(),answers=await run(),said=await pane();
      console.log(`IMU only, IMU sign ${imuSign}: ${((Date.now()-t0)/1000).toFixed(0)} s, answers ${answers}:\n${said}`);
      assert.equal(await page.locator(P+'[data-fca-results]').count(),1,'it finished: '+said);
      assert.deepEqual(answers,imuSign>0?['yes']:['no','yes'],'asked once, or twice when the first forward went backward');
      const el=(await page.evaluate(()=>window.DeckFieldAuto.records())).electronics,names=Object.fromEntries(Object.entries(el.chassis.slots).map(([k,v])=>[k,v.motor]));
      const after=await page.evaluate(()=>window.DeckFieldAuto.records());
      for(const k of ['frontLeft','frontRight','backLeft','backRight'])assert.equal(el.dir[names[k]].by,'IMU');
      // The reversed ones are flipped against what was kept; the others are left as they were.
      for(const k of ['frontRight','backLeft'])assert.match(said,new RegExp(`\\(${names[k]}\\) was (reversed when it should not be|not reversed when it should be)\\. Torque flipped it\\.`),`${k} flipped`);
      for(const k of ['frontLeft','backRight'])assert.match(said,new RegExp(`\\(${names[k]}\\) already turned the right way\\.`),`${k} kept`);
      assert.match(said,/Slide left and slide right are worked out from the mecanum layout/);
      assert.match(said,/The back left wheel needs 8\d % to turn while the others turn at 40 %\. Check it for rubbing, a tight bevel gear or a bent shaft\./);assert.match(said,/The least power that moved each motor, as measured \(not a setting\): front left 40 %, front right 40 %, back left 8\d %, back right 40 %\./);
      assert.equal(after.electronics.breakaway[names.backLeft].stiff,true);assert.equal(after.electronics.breakaway[names.backLeft].by,'IMU');assert.match(said,/kept the names in Setup → Configure/);
      assert.match(said,imuSign>0?/The IMU counts turns the right way round\./:/The IMU counts turns the other way from the hub’s facing in Setup → Mechanisms\. Torque turned it round\./);
      assert.equal(after.chassis.moves.forward,true);assert.equal(after.chassis.moves.back,true);assert.ok(after.chassis.byImu?.at);
      const left=(el.left||[]).find(x=>x.by==='IMU');assert.ok(left,'the IMU’s left turn is kept');assert.equal(left.sign,imuSign);assert.equal(left.axis,'Z');assert.equal(left.scale,undefined,'IMU only measures no scale');
      // The simulated robot really runs those directions: its hidden truth, against what was found.
      await page.click(P+'[data-fca=undo]');await page.waitForSelector(P+'[data-fca=start]');
      const undone=await page.evaluate(()=>window.DeckFieldAuto.records());assert.deepEqual(undone.electronics,before.electronics,'Undo puts Electronics back');assert.deepEqual(undone.chassis,before.chassis);}
    assert.deepEqual(await app.evaluate(()=>global.__sent),[],'nothing was sent to a robot');
    assert.deepEqual(errors,[]);console.log('field-camera-imu-ui: ok');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exit(1);});
