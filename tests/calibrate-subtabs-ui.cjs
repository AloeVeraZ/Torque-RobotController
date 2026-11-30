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
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    const shoot=async name=>{for(const theme of ['light','dark']){await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);await wait(200);await page.screenshot({path:path.join(shots,`${name}-${theme}.png`)});}await page.evaluate(()=>{delete document.documentElement.dataset.theme;});};
    await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');
    // Calibrate's steps: Electronics, Mechanisms and Camera. What goes to the robot is Export's: Autonomous and TeleOp, each with a Save to a file sub-tab.
    assert.deepEqual(await page.$$eval('#calibrate-view nav.cal-flow [data-flow]',l=>l.filter(b=>b.querySelector('.flow-num')).map(b=>b.textContent)),['1Electronics','2Mechanisms','3Camera']);
    // Manual on the left, automatic (Field camera) on the right, Debug alone in the far corner; a line under them says which is which.
    {const bar=await page.evaluate(()=>{const nav=document.querySelector('#calibrate-view nav.cal-flow'),r=k=>nav.querySelector(`[data-flow=${k}]`).getBoundingClientRect(),n=nav.getBoundingClientRect(),line=document.querySelector('#calibrate-view .cal-kinds');return {flows:[...nav.querySelectorAll('[data-flow]')].map(b=>b.dataset.flow),camera:r('camera').right,field:r('fieldcam'),debug:r('debug'),edge:n.right,line:line&&!line.hidden?line.textContent:'',lineBelow:line?line.getBoundingClientRect().top>=n.bottom-1:false};});
      assert.deepEqual(bar.flows,['electronics','tune','camera','fieldcam','debug'],'nothing of Setup\'s servo tools left in Calibrate');
      assert.ok(bar.field.left-bar.camera>=39.5,`Field camera stands apart from the manual steps: ${bar.field.left-bar.camera}px`);assert.ok(bar.debug.left-bar.field.right>=24,`Debug stands apart from Field camera: ${bar.debug.left-bar.field.right}px`);assert.ok(Math.abs(bar.edge-bar.debug.right)<=2,`Debug sits in the far corner: ${bar.edge-bar.debug.right}px in`);
      assert.match(bar.line,/^Electronics, Mechanisms and Camera are manual.*Field camera is automatic/);assert.ok(bar.lineBelow,'the line sits under the steps');}
    // The servo tools that moved to Setup open there.
    assert.deepEqual(await page.evaluate(()=>['axon','swyft','servotest','fieldcam','debug'].map(k=>simulation.pageOf(k))),['setup','setup','setup','calibrate','calibrate']);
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
