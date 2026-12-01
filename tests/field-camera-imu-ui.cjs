'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Calibrate → Field camera → Automatic calibration, IMU only (ui/imu-drive-cal.js), in the real app with no robot: the
// simulated mecanum robot has its front right and back left motors reversed and an IMU that drifts and is noisy. The run
// reads the IMU still, pulses the 16 patterns, finds the clockwise one, drives forward, asks whether it went toward its front
// (the test answers from where the simulated robot really went), and writes each motor's way round, Drive forward and
// backward, and the IMU's left turn where Electronics and Mechanisms read them. Slide left and right are left for a person.
// A second run with the IMU upside down from Setup's facing: the first answer is No, every motor flips, and the result is the
// same. Undo puts everything back. Nothing is ever sent to a robot.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright node tests/field-camera-imu-ui.cjs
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
    await page.click('[data-cal-top=fieldcam]');await page.waitForSelector('#cal-panel-fieldcam:not([hidden]) .fc-rail');
    // Setup: printed tags, the simulated camera above the middle, the field found and checked, the robot's tag measured.
    await page.click('[data-fc-view=setup]');await page.click('[data-fc-printed=yes]');
    await page.click('[data-fc-view=camera]');await page.click('[data-fc-place=middle]');await page.click('[data-fc-quality=good]');
    await page.waitForFunction(()=>/^Torque sees all 5 tags\./.test(document.querySelector('[data-fc-camsay]')?.textContent||''),null,{timeout:30000});
    await page.click('[data-fc-view=field]');await page.click('[data-fc=find]');
    await page.waitForFunction(()=>!!document.querySelector('.fc-result .fc-quality')||!!document.querySelector('[data-fc-red]'),null,{timeout:30000});
    if(await page.locator('[data-fc=field-yes]').count())await page.click('[data-fc=field-yes]');
    await page.waitForSelector('[data-fc-checked]');
    await page.click('[data-fc-view=robot]');await page.click('[data-fc=robot-done]');
    const pane=()=>page.textContent('[data-fc-auto]');
    // One IMU-only run, answering the front question from where the simulated robot went since Drive forward began.
    async function run(){await page.waitForFunction(()=>!document.querySelector('[data-fca=start]')?.disabled,null,{timeout:20000}).catch(async()=>{throw Error('Start stays disabled: '+await pane());});
      await page.click('[data-fca=start]');let from=null,answers=[];
      for(const end=Date.now()+240000;Date.now()<end;){if(await page.locator('[data-fca-results], [data-fca-said]').count())break;
        const st=await page.locator('[data-fca-status]').textContent().catch(()=>'');if(/^Drive forward/.test(st||'')&&!from)from=await page.evaluate(()=>window.DeckFieldAuto.simPose());
        if(await page.locator('[data-fca-answer=yes]').count()){const to=await page.evaluate(()=>window.DeckFieldAuto.simPose()),h=from.heading*Math.PI/180,dx=Math.cos(h)*(to.x-from.x)+Math.sin(h)*(to.y-from.y);
          const a=dx>0?'yes':'no';answers.push(a);await page.click(`[data-fca-answer=${a}]`);from=null;}
        await wait(100);}
      return answers;}
    for(const imuSign of [1,-1]){
      await page.evaluate(s=>window.DeckFieldAuto.simFaults({reverse:['frontRight','backLeft'],swap:null,imuReads:.97,imuSign:s,imuDrift:.3,imuNoise:.05}),imuSign);
      // Away and back, so the simulated robot is made again with these mistakes.
      await page.click('[data-fc-view=robot]');await page.click('[data-fc-view=auto]');await page.waitForSelector('[data-fc-auto] [data-fca-mode=imu]');
      await page.click('[data-fca-mode=imu]');assert.match(await pane(),/The IMU cannot see a slide, or which motor is on which wheel/);assert.equal(await page.locator('[data-fca-sim]').count(),1);
      const before=await page.evaluate(()=>window.DeckFieldAuto.records()),t0=Date.now(),answers=await run(),said=await pane();
      console.log(`IMU only, IMU sign ${imuSign}: ${((Date.now()-t0)/1000).toFixed(0)} s, answers ${answers}:\n${said}`);
      assert.equal(await page.locator('[data-fca-results]').count(),1,'it finished: '+said);
      assert.deepEqual(answers,imuSign>0?['yes']:['no','yes'],'asked once, or twice when the first forward went backward');
      const el=(await page.evaluate(()=>window.DeckFieldAuto.records())).electronics,names=Object.fromEntries(Object.entries(el.chassis.slots).map(([k,v])=>[k,v.motor]));
      const after=await page.evaluate(()=>window.DeckFieldAuto.records());
      for(const k of ['frontLeft','frontRight','backLeft','backRight'])assert.equal(el.dir[names[k]].by,'IMU');
      // The reversed ones are flipped against what was kept; the others are left as they were.
      for(const k of ['frontRight','backLeft'])assert.match(said,new RegExp(`\\(${names[k]}\\) was (reversed when it should not be|not reversed when it should be)\\. Torque flipped it\\.`),`${k} flipped`);
      for(const k of ['frontLeft','backRight'])assert.match(said,new RegExp(`\\(${names[k]}\\) already turned the right way\\.`),`${k} kept`);
      assert.match(said,/Slide left and slide right are worked out from the mecanum layout/);assert.match(said,/kept the names in Setup → Configure/);
      assert.match(said,imuSign>0?/The IMU counts turns the right way round\./:/The IMU counts turns the other way from the hub’s facing in Setup → Mechanisms\. Torque turned it round\./);
      assert.equal(after.chassis.moves.forward,true);assert.equal(after.chassis.moves.back,true);assert.ok(after.chassis.byImu?.at);
      const left=(el.left||[]).find(x=>x.by==='IMU');assert.ok(left,'the IMU’s left turn is kept');assert.equal(left.sign,imuSign);assert.equal(left.axis,'Z');assert.equal(left.scale,undefined,'IMU only measures no scale');
      // The simulated robot really runs those directions: its hidden truth, against what was found.
      await page.click('[data-fca=undo]');await page.waitForSelector('[data-fca=start]');
      const undone=await page.evaluate(()=>window.DeckFieldAuto.records());assert.deepEqual(undone.electronics,before.electronics,'Undo puts Electronics back');assert.deepEqual(undone.chassis,before.chassis);}
    assert.deepEqual(await app.evaluate(()=>global.__sent),[],'nothing was sent to a robot');
    assert.deepEqual(errors,[]);console.log('field-camera-imu-ui: ok');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exit(1);});
