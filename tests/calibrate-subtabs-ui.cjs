'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Calibrate → Camera's two sub-tabs and Export → Autonomous' route picker, in the real app with no robot (the sample).
// Camera: the camera and its settings first, Measure this lens in its own sub-tab, and the one picked stays picked as the page
// repaints. Autonomous: a drop-down of this robot's routes; picking one is the route Simulate uses too.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright [DECK_SHOTS=dir] node tests/calibrate-subtabs-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-cal-subtabs-')),env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:data,ADB:NO_ROBOT_ADB};delete env.ELECTRON_RUN_AS_NODE;
  const shots=path.join(process.env.DECK_SHOTS||os.tmpdir(),'shots-c2');fs.mkdirSync(shots,{recursive:true});
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.stack||e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    const shoot=async name=>{for(const theme of ['light','dark']){await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);await wait(200);await page.screenshot({path:path.join(shots,`${name}-${theme}.png`)});}await page.evaluate(()=>{delete document.documentElement.dataset.theme;});};
    await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');
    // Calibrate's steps: Electronics, Mechanisms and Camera. What goes to the robot is Export's: Autonomous and TeleOp, each with a Save to a file sub-tab.
    const general=page.locator('[data-cal-top=imucal]'),field=page.locator('[data-cal-top=fieldcam]');
    async function noPhysicalProcedure(){
      assert.equal(await page.locator('#cal-imucal [data-fca-procedure=fused]').count(),0);
      // A stale button from an earlier live render cannot open its physical procedure on this target.
      await page.locator('#cal-imucal').evaluate(p=>{const b=document.createElement('button');b.dataset.fcaProcedure='fused';p.append(b);b.click();b.remove();});
      assert.equal(await page.locator('dialog.cal-procedure-dialog[open]').count(),0);
    }
    assert.equal(await general.getAttribute('data-here'),'','Calibrate opens on Robot hardware');
    await page.click('[data-hardware-general]');
    assert.ok(await page.locator('#cal-gate-sim').isVisible(),'disconnected FTC offers explicit simulation');
    assert.equal(await page.locator('#cal-imucal [data-fca-sim]').count(),0);
    assert.ok(await page.locator('#cal-imucal [data-fca=start]').isDisabled());
    await noPhysicalProcedure();
    await general.focus();await page.keyboard.press('ArrowRight');assert.equal(await field.getAttribute('data-here'),'');
    await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#cal-tab-electronics').getAttribute('data-here'),'');
    await page.keyboard.press('ArrowLeft');await page.keyboard.press('ArrowLeft');assert.equal(await general.getAttribute('data-here'),'');
    // The physical setup has a Pi camera. Trying the simulated camera must preserve its source and tag settings.
    await field.click();await page.click('[data-line-view=setup]');await page.click('[data-fc-view=camera]');await page.click('[data-fc-src=pi]');
    const cameraSettings=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).calibration.fieldCamera);
    const originalCamera=await cameraSettings();assert.equal(originalCamera.source.kind,'pi');
    await page.click('#cal-gate-sim');assert.equal(await page.getAttribute('[data-fc-src=sim]','aria-pressed'),'true');
    await page.click('[data-fc-extra=sim] summary');await page.click('[data-fc-place=side]');await page.click('[data-fc-quality=poor]');
    await page.click('[data-cal-exit-sim]');assert.equal(await page.getAttribute('[data-fc-src=pi]','aria-pressed'),'true');
    assert.deepEqual(await cameraSettings(),originalCamera);
    await general.click();await page.click('[data-hardware-general]');
    await page.click('#cal-gate-sim');await page.locator('#cal-imucal [data-fca-sim]').waitFor();
    await noPhysicalProcedure();
    await page.locator('#cal-imucal [data-fca=start]').click();
    await page.locator('#cal-imucal [data-fca=stop]').waitFor();
    const savedCal=()=>page.evaluate(()=>({chassis:{},electronics:{},...JSON.parse(localStorage.getItem('deck-simulation-project-v2')).calibration}));
    const before=await savedCal();await page.click('[data-cal-exit-sim]');
    await page.locator('#cal-imucal [data-fca=stop]').waitFor({state:'hidden'});
    assert.ok(await page.locator('#cal-imucal [data-fca=start]').isDisabled());
    assert.equal(await page.locator('#cal-imucal [data-fca=undo]').count(),0);
    assert.deepEqual(await savedCal(),before,'leaving a simulated run cannot write its result into the physical robot');
    await page.click('#cal-gate-sim');
    assert.deepEqual(await page.$$eval('#calibrate-view nav.cal-flow [data-flow]',l=>l.filter(b=>b.querySelector('.flow-num')).map(b=>b.textContent)),['1Electronics','2Mechanisms','3Camera']);
    // Automatic calibration (General chassis tuning, then Field camera) on the left, Manual calibration on the right, each under its own small label. No Debug, and no line under the bar.
    {const bar=await page.evaluate(()=>{const nav=document.querySelector('#calibrate-view nav.cal-flow'),r=k=>nav.querySelector(`[data-flow=${k}]`).getBoundingClientRect(),n=nav.getBoundingClientRect(),labels=[...nav.querySelectorAll('.flow-label')].map(l=>{const b=l.getBoundingClientRect(),c=getComputedStyle(l);return {text:l.textContent,left:b.left,bottom:b.bottom,size:parseFloat(c.fontSize),caps:c.textTransform,track:c.letterSpacing,height:b.height};});
      return {flows:[...nav.querySelectorAll('[data-flow]')].map(b=>b.dataset.flow),imu:r('imucal'),field:r('fieldcam'),elec:r('electronics'),camera:r('camera'),edge:n.right,labels,line:!!document.querySelector('#calibrate-view .cal-kinds')};});
      assert.deepEqual(bar.flows,['imucal','fieldcam','electronics','tune','camera'],'General chassis tuning and Field camera first, then the manual steps; nothing of Setup\'s tools, Debug among them');
      assert.deepEqual(bar.labels.map(l=>l.text),['Automatic calibration','Manual calibration']);
      assert.ok(bar.elec.left-bar.field.right>=39.5,`the manual steps stand apart from Field camera: ${bar.elec.left-bar.field.right}px`);assert.ok(Math.abs(bar.edge-bar.camera.right)<=2,`the manual steps end at the right: ${bar.edge-bar.camera.right}px in`);
      assert.ok(Math.abs(bar.labels[0].left-bar.imu.left)<=3&&bar.labels[0].bottom<=bar.imu.top+1,'Automatic calibration sits over General chassis tuning');assert.ok(bar.field.left>bar.imu.right&&Math.abs(bar.field.top-bar.imu.top)<=1,'Field camera follows IMU calibration on the same row');assert.ok(Math.abs(bar.labels[1].left-bar.elec.left)<=3&&bar.labels[1].bottom<=bar.elec.top+1,'Manual calibration sits over Electronics');
      for(const l of bar.labels){assert.ok(l.size>=12,`${l.text} is readable: ${l.size}px`);assert.equal(l.caps,'none');assert.ok(l.track==='normal'||parseFloat(l.track)===0,`${l.text} is not tracked`);assert.ok(l.height<30,`${l.text} is one line`);}
      assert.equal(bar.line,false,'the labels say it: no line under the bar');}
    // The servo tools and Debug are Setup's: they open there.
    assert.deepEqual(await page.evaluate(()=>['axon','swyft','servotest','debug','imucal','fieldcam'].map(k=>simulation.pageOf(k))),['setup','setup','setup','setup','calibrate','calibrate']);
    // Setup → Debug: last of Setup's tools, after Servo Test. With no robot it shows the Simulated robot's boxes, and Calibrate has no Debug panel left.
    assert.deepEqual(await page.$$eval('#setup-view .setup-flow .flow-tool',l=>l.map(b=>b.textContent.replace(/^New/,''))),['Axon Programmer','SWYFT Programmer','Servo Test']);assert.deepEqual(await page.$$eval('#setup-view .setup-flow .flow-group:not(.flow-tools) [data-flow]:not([hidden])',l=>l.map(b=>b.textContent.trim())),['1Robot','2Mechanisms','3Hubs','4Configure','5Debug (optional)']);
    assert.equal(await page.locator('#cal-panel-debug').count(),0);
    await page.evaluate(()=>document.querySelector('#rs-tool-debug').click());await page.waitForFunction(()=>state.page==='setup');await page.waitForSelector('#cal-debug',{state:'visible'});
    assert.equal(await page.getAttribute('#rs-tool-debug','data-here'),'','Debug is where you are');assert.equal(await page.locator('#rs-step-debug [data-sample-banner]').isVisible(),true,'the Simulated robot line says what it shows');
    await page.waitForSelector('#cal-debug [data-port^="motor:"]');assert.equal(await page.locator('#rs-step-servotest').isVisible(),false);
    await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');
    assert.deepEqual(await page.$$eval('#export-view nav.export-flow [data-flow]',l=>l.map(b=>b.textContent)),['1Autonomous','2TeleOp']);
    // Camera: the camera and its settings first; Measure this lens is its own sub-tab.
    await page.evaluate(()=>document.querySelector('#cal-tab-camera').click());await page.waitForSelector('[data-cam-tabs]:not([hidden])');
    assert.deepEqual(await page.$$eval('[data-cam-tab]',l=>l.map(b=>[b.textContent,b.getAttribute('aria-selected')])),[['Camera and settings','true'],['Measure this lens','false']]);
    assert.equal(await page.locator('[data-cam-pane=view]').isVisible(),true);assert.equal(await page.locator('[data-cam-lens]').isVisible(),false);await shoot('camera-settings');
    await page.click('[data-cam-tab=lens]');assert.equal(await page.locator('[data-cam-lens]').isVisible(),true);assert.equal(await page.locator('[data-cam-pane=view]').isVisible(),false);
    await wait(2500);assert.equal(await page.getAttribute('[data-cam-tab=lens]','aria-selected'),'true','kept across repaints');assert.equal(await page.locator('#cam-lens-distance').isVisible(),true);await shoot('camera-lens');
    await page.focus('[data-cam-tab=lens]');await page.keyboard.press('ArrowLeft');assert.equal(await page.getAttribute('[data-cam-tab=view]','aria-selected'),'true','arrow keys move between them');
    // Export → Autonomous: the routes of this robot, and the one picked is the one Simulate uses. It is where Export opens.
    await page.click('#export-tab');await page.waitForFunction(()=>state.page==='export');assert.equal(await page.getAttribute('#export-tab','aria-current'),'page');
    assert.equal(await page.getAttribute('#export-tab-auto','aria-selected'),'true');await page.waitForSelector('#at-route-pick');
    const opts=await page.$$eval('#at-route-pick option',l=>l.map(o=>[o.value,o.textContent,o.selected]));assert.ok(opts.length>=2,'two routes or more to pick from');
    const other=opts.find(o=>!o[2]);await page.selectOption('#at-route-pick',other[0]);
    await page.waitForFunction(n=>document.querySelector('.at-facts b')?.textContent===n,other[1]);assert.equal(await page.inputValue('#at-route-pick'),other[0]);
    await page.waitForFunction(id=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')||'{}').active===id,other[0]);await shoot('autonomous-route');
    await page.evaluate(()=>window.deck.page('simulation'));await page.waitForFunction(()=>state.page==='simulation');await page.evaluate(()=>window.deck.page('export'));await page.waitForFunction(()=>state.page==='export');
    await page.click('#export-tab-auto');assert.equal(await page.inputValue('#at-route-pick'),other[0],'still picked after Simulate');
    // The other steps: TeleOp's list and the files, each one at a time; Simulate has no Export left. Send to robot is no step of its own: one line above
    // every step says which robot the sends reach, found by itself, and with none here it says so.
    await page.click('#export-tab-teleop');await page.waitForSelector('#export-teleop .cal-elec-list');assert.equal(await page.locator('#export-panel-auto').isVisible(),false);
    assert.equal(await page.locator('#export-tab-send, #export-panel-send, #sim-send, [data-link]').count(),0,'no Send to robot step and no connection to pick');
    assert.match(await page.textContent('#export-link'),/^No robot is connected, so Send to robot is off\. Plug in the Control Hub by USB-C, or join its Wi-Fi/);assert.ok(await page.locator('#export-link').isVisible(),'the line shows on TeleOp');
    // TeleOp's sub-tabs: Controls and sending (the list) first, then Save to a file with the TeleOp, the calibration class and the robot configuration.
    assert.deepEqual(await page.$$eval('[data-export-sub^="teleop:"]',l=>l.map(b=>[b.textContent,b.getAttribute('aria-selected')])),[['Controls and sending','true'],['Save to a file','false']]);await shoot('export-teleop-controls');
    await page.click('#export-teleop-tab-files');await page.waitForSelector('#export-teleop-files [data-rt="save"]');assert.equal(await page.locator('#export-teleop .cal-elec-list').isVisible(),false);
    assert.equal(await page.locator('#export-teleop-files [data-rt="config"]').count(),1,'the robot configuration is here too');assert.equal(await page.locator('#export-teleop [data-rt="save"], #export-teleop [data-rt="values-java"]').count(),0,'no save left in the list');await shoot('export-teleop-files');
    await page.focus('#export-teleop-tab-files');await page.keyboard.press('ArrowRight');assert.equal(await page.getAttribute('#export-teleop-tab-controls','aria-selected'),'true','arrow keys move between them');
    // Autonomous' sub-tabs: Send to robot first, then Save to a file with the autonomous' own code and every file format, the notes, options and on-robot checklist.
    await page.click('#export-tab-auto');assert.deepEqual(await page.$$eval('[data-export-sub^="auto:"]',l=>l.map(b=>[b.textContent,b.getAttribute('aria-selected')])),[['Send to robot','true'],['Save to a file','false']]);
    assert.ok(await page.locator('[data-at-fieldcam]').isVisible(),'the Field camera tick box is on Send to robot');assert.equal(await page.locator('#export-auto [data-at="save"]').count(),0,'no save on Send to robot');await shoot('export-auto-send');
    await page.click('#export-auto-tab-files');await page.waitForSelector('#sim-export-files .sim-export-buttons');assert.equal(await page.locator('#sim-export-files #sim-export-ready').count(),1,'the on-robot checklist is with the files');
    assert.ok(await page.locator('#export-auto-files [data-at="save"]').isVisible(),'the autonomous saves from here (off until the IMU is tuned)');assert.ok(await page.locator('#sim-export-config').isVisible());await shoot('export-auto-files');
    assert.ok(await page.locator('#export-link').isVisible(),'and on Save to a file');
    // The sub-tab picked stays picked: on TeleOp and back, and on leaving Export and coming back.
    await page.click('#export-tab-teleop');await page.click('#export-tab-auto');assert.equal(await page.getAttribute('#export-auto-tab-files','aria-selected'),'true');
    await page.evaluate(()=>window.deck.page('simulation'));await page.waitForFunction(()=>state.page==='simulation');await page.evaluate(()=>window.deck.page('export'));await page.waitForFunction(()=>state.page==='export');
    assert.ok(await page.locator('#sim-export-files .sim-export-buttons').isVisible(),'still on Save to a file after Simulate');assert.equal(await page.locator('#simulation-view #sim-export-files').count(),0,'Simulate keeps none of it');
    assert.deepEqual(await page.$$eval('#simulation-view .sim-settings-tabs button',l=>l.map(b=>b.textContent).filter(t=>/Export/.test(t))),[],'no place in Simulate is called Export');
    assert.deepEqual(errors,[]);console.log('Calibrate sub-tabs, Export and its route picker: all passed');
  }finally{await app.close();fs.rmSync(data,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
