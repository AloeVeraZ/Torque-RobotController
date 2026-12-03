'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Calibrate → General chassis tuning, its own page (ui/chassis-tune.js and ui/imu-drive-cal.js through ui/field-camera-auto.js),
// in the real app with no robot. The simulated mecanum robot has its front left and back left motors swapped, its front right
// motor reversed, its Control Hub upside down against Setup → Mechanisms (logo down, Setup says up), and a stiff back left
// wheel. The run goes through every phase in order, the test answering both questions from where the simulated robot really
// went, and must find and fix all four: the motors put on the right wheels, the reversed one flipped, the hub warning shown
// and the IMU turned round, and the stiff wheel in the health score and the compensation. Undo puts everything back.
// A second run with a motor that never turns stops with the Debug pop-up, whose Open Setup → Debug opens Debug with that
// motor outlined. Nothing is ever sent to a robot. No camera and no Field camera setup: the page needs neither.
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
    // The robot turns by the Control Hub's IMU (plain drive encoders).
    await page.evaluate(()=>{const s=document.querySelector('#sim-localization');s.value='encoders';s.dispatchEvent(new Event('change'));});
    await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');
    await page.click('#cal-gate-sim');
    // General chassis tuning is first in Calibrate's Automatic calibration group, and opens on its own page.
    await page.click('[data-cal-top=imucal]');await page.waitForSelector('#cal-panel-imucal:not([hidden]) [data-fca=start]');
    assert.equal(await page.getAttribute('[data-cal-top=imucal]','data-here'),'');assert.equal((await page.textContent('[data-cal-top=imucal]')).trim(),'General chassis tuning');
    assert.equal(await page.textContent('#cal-imucal h2'),'General chassis tuning');
    const shots=process.env.DECK_SHOTS;if(shots){fs.mkdirSync(shots,{recursive:true});await page.locator('#calibrate-view nav.cal-flow').screenshot({path:path.join(shots,'calibrate-bar.png')});await page.screenshot({path:path.join(shots,'general-chassis-tuning-page.png')});}
    assert.match(await page.textContent('#cal-panel-imucal [data-fca-lead]'),/four mecanum motors.*Control Hub IMU/);
    assert.match(await page.textContent('#cal-panel-imucal [data-fca-clearance]'),/on the floor.*3 ft.*suddenly.*85 %.*Stop/);
    assert.match(await page.textContent('#cal-panel-imucal [data-fca-encoders]'),/encoder/i);
    const pane=()=>page.textContent('#cal-imucal'),P='#cal-panel-imucal ';
    // One run, answering both questions from where the simulated robot went since the move it is asked about began.
    async function run(){await page.waitForFunction(()=>!document.querySelector('#cal-panel-imucal [data-fca=start]')?.disabled,null,{timeout:20000}).catch(async()=>{throw Error('Start stays disabled: '+await pane());});
      // Where the simulated robot was each time the status changed, kept in the page every 10 ms, so a short move is never missed.
      await page.evaluate(()=>{clearInterval(window.__trailTimer);window.__trail=[];window.__trailTimer=setInterval(()=>{const s=(document.querySelector('#cal-panel-imucal [data-fca-status]')?.textContent||'')+(document.querySelector('#cal-panel-imucal [data-fca-answer]')?' (asking)':''),l=window.__trail.at(-1);if(!l||l.s!==s)window.__trail.push({s,p:window.DeckFieldAuto.simPose()});if(window.__trail.length>400)window.__trail.shift();},10);});
      await page.click(P+'[data-fca=start]');let from=null,answers=[],phases=new Set();
      for(const end=Date.now()+480000;Date.now()<end;){if(await page.locator(P+'[data-fca-results], '+P+'[data-fca-said]').count())break;
        const now=await page.getAttribute(P+'[data-fca-phases] [data-state=now]','data-phase').catch(()=>null);if(now)phases.add(now);
        if(await page.locator(P+'[data-fca-answer]').count()){from=await page.evaluate(()=>[...window.__trail].reverse().find(x=>/^(Drive forward|Slide right)\.$/.test(x.s))?.p||null);const to=await page.evaluate(()=>window.DeckFieldAuto.simPose()),h=from.heading*Math.PI/180,dx=Math.cos(h)*(to.x-from.x)+Math.sin(h)*(to.y-from.y),dy=-Math.sin(h)*(to.x-from.x)+Math.cos(h)*(to.y-from.y);
          const a=await page.locator(P+'[data-fca-answer=yes]').count()?(dx>0?'yes':'no'):dy<-1?'right':dy>1?'left':'none';answers.push(a);await page.click(P+`[data-fca-answer=${a}]`);from=null;}
        await wait(100);}
      return {answers,phases:[...phases]};}
    const remake=async faults=>{await page.evaluate(f=>window.DeckFieldAuto.simFaults(f),faults);
      // Away and back, so the simulated robot is made again with these mistakes.
      await page.click('[data-cal-top=fieldcam]');await page.click('[data-cal-top=imucal]');await page.waitForSelector(P+'[data-fca=start]');};
    // ---- the robot with four things wrong
    await remake({reverse:['frontRight'],swap:['frontLeft','backLeft'],imuReads:.97,imuSign:-1,imuDrift:.3,imuNoise:.05,friction:{frontLeft:.75,frontRight:.3,backLeft:.3,backRight:.3}});
    assert.equal(await page.locator(P+'[data-fca-sim]').count(),1);
    const before=await page.evaluate(()=>window.DeckFieldAuto.records()),guess=await page.evaluate(()=>window.DeckFieldAuto.chassisNow().guess);
    const t0=Date.now(),{answers,phases}=await run(),said=await pane();
    console.log(`General chassis tuning: ${((Date.now()-t0)/1000).toFixed(0)} s, answers ${answers}, phases seen ${phases}:\n${said}`);
    assert.equal(await page.locator(P+'[data-fca-results]').count(),1,'it finished: '+said);
    assert.deepEqual(phases,['checks','wheels','hub','moves','turn','xy','results'].filter(p=>phases.includes(p)),'phases in order');assert.ok(phases.length>=4,`${phases}`);
    assert.deepEqual(await page.$$eval(P+'[data-fca-phases] li',l=>l.map(x=>x.dataset.state)),Array(7).fill('done'),'every phase ticked');
    assert.deepEqual(answers,['no','yes','none','right'],'front: no (the hub is upside down), then yes; slide: hardly moved, then right after the swap');
    // 1. The swap: each motor on the wheel it really drives.
    assert.match(said,new RegExp(`The motor named ${guess.backLeft} drives the front left wheel\\. Torque put it there\\.`));
    assert.match(said,new RegExp(`The motor named ${guess.frontLeft} drives the back left wheel\\. Torque put it there\\.`));
    assert.match(said,/The front and back motors on the left side were swapped: a slide made the wheels fight each other instead\. Torque swapped them\./);
    // 2. The reversed motor flipped, the others kept.
    assert.match(said,new RegExp(`\\(${guess.frontRight}\\) was (reversed when it should not be|not reversed when it should be)\\. Torque flipped it\\.`));
    // 3. The hub: the warning, and the IMU turned round.
    assert.match(said,/logo facing up.*robot’s turns say its logo faces down/);assert.match(said,/Change the hub’s facing in Setup → Mechanisms/);
    assert.match(said,/The IMU counts turns the other way from the hub’s facing in Setup → Mechanisms\. Torque turned it round\./);
    // 4. The stiff wheel: in the health score, and made up for.
    const health=+await page.textContent(P+'[data-fca-health] .reading');assert.ok(health<85,`health ${health}`);
    assert.match(await page.textContent(P+'[data-fca-health-reasons]'),/The back left wheel needs 8\d % to start turning/);
    assert.match(said,new RegExp(`Torque gives the back left motor \\d+ % more power to start`));assert.match(said,/Turn tuning: the robot turns at up to 60 %/);
    const after=await page.evaluate(()=>window.DeckFieldAuto.records()),el=after.electronics,slots=Object.fromEntries(Object.entries(el.chassis.slots).map(([k,v])=>[k,v.motor]));
    assert.equal(slots.frontLeft,guess.backLeft);assert.equal(slots.backLeft,guess.frontLeft);assert.equal(slots.frontRight,guess.frontRight);assert.equal(slots.backRight,guess.backRight);
    for(const n of Object.values(guess))assert.equal(el.dir[n].by,'General chassis tuning');
    assert.ok(after.chassis.comp.kS[guess.frontLeft]>=.3,JSON.stringify(after.chassis.comp));assert.equal(after.chassis.comp.by,'General chassis tuning');
    assert.ok(after.chassis.motion.forward.some(x=>x.speed>0));assert.equal(after.chassis.health.score,health);assert.equal(after.chassis.turnTune.standard.by,'General chassis tuning');
    const rec=after.chassis.byGeneral;assert.ok(rec?.at);assert.equal(rec.source,'simulation');
    assert.deepEqual(rec.evidence.translation,{forward:'confirmed',right:'confirmed',wheelCorners:'configured',endpoint:null});
    assert.equal(rec.evidence.scoring,'unknown');assert.equal(rec.evidence.heading.tuned,true);
    assert.deepEqual(after.chassis.moves,{forward:true,right:true},'only the two visually confirmed moves are credited');
    const left=(el.left||[]).find(x=>x.by==='General chassis tuning');assert.ok(left,'the IMU’s left turn is kept');assert.equal(left.sign,-1);assert.equal(left.axis,'Z');
    if(shots)await page.screenshot({path:path.join(shots,'general-chassis-tuning-results.png'),fullPage:true});
    // Undo puts everything back.
    await page.click(P+'[data-fca=undo]');await page.waitForSelector(P+'[data-fca=start]');
    const undone=await page.evaluate(()=>window.DeckFieldAuto.records());assert.deepEqual(undone.electronics,before.electronics,'Undo puts Electronics back');assert.deepEqual(undone.chassis,before.chassis,'and Mechanisms');
    // ---- a motor that never turns: the Debug pop-up, then Setup → Debug with that motor outlined
    await remake({reverse:[],swap:null,imuReads:1,imuSign:1,imuDrift:.1,imuNoise:.02,friction:{backRight:.95}});
    await run();const stopped=await page.textContent(P+'[data-fca-said]');assert.match(stopped,new RegExp(`The back right motor \\(${guess.backRight}\\) did not turn even at 85 %\\.`));
    await page.waitForSelector('dialog.debug-prompt[open]');
    assert.equal(await page.textContent('#debug-prompt-title'),`Check the motor ${guess.backRight}`);
    assert.match(await page.textContent('dialog.debug-prompt'),/Then run it by itself in Setup → Debug to see that it works\./);
    if(shots)await page.screenshot({path:path.join(shots,'debug-prompt.png')});
    // Close dismisses it; the page's own button brings it back.
    await page.click('[data-debug-prompt=close]');assert.equal(await page.locator('dialog.debug-prompt').count(),0);
    await page.click(P+'[data-fca=debug]');await page.waitForSelector('dialog.debug-prompt[open]');
    await page.click('[data-debug-prompt=open]');
    await page.waitForSelector(`#cal-debug [data-device="${guess.backRight}"].debug-flash`,{timeout:15000});
    if(shots)await page.screenshot({path:path.join(shots,'debug-flash.png')});
    assert.equal(await page.locator('#cal-debug .debug-flash').count(),1,'only that motor');
    assert.deepEqual(await app.evaluate(()=>global.__sent),[],'nothing was sent to a robot');
    assert.deepEqual(errors,[]);console.log('field-camera-imu-ui: ok');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exit(1);});
