'use strict';
// Setup → Mechanisms on every drivetrain, in the real app, on a probe CAD with three swerve modules and two odometry pods
// (tests/fixtures/probe_swerve.urdf: at each module a housing and a steering servo over a 3 in wheel):
//  A. one Drivetrain choice per family (Mecanum, Tank, Swerve, Differential swerve, X-drive, Kiwi, Butterfly), with Swerve's
//     Modules (2, 3, 4) and Steering (Servo, Motor), Differential swerve's Modules and Tank's Motors under it;
//  B. each layout's items named from behind the robot, and Find all the wheels in the CAD on each;
//  C. a swerve module is its WHEEL: a selected module card lights only the wheel, and a click stores the wheel's tread
//     centre (DeckCadLocate.wheel), never the housing's;
//  D. the odometry seen from below on a swerve, with the axes outside the outline and the centre ring.
// Screenshots go to test-results/mechanisms-rebuild/.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright node tests/mechanisms-drivetrains-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-results/mechanisms-rebuild');fs.mkdirSync(out,{recursive:true});
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-drivetrains-')),env={...process.env,DECK_HEADLESS:'1',DECK_TEST_SETUP:'1',DECK_DATA_DIR:data};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    const project=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')));
    const preview=(fn,arg)=>page.evaluate(fn,arg);
    const shoot=async name=>{for(const theme of ['light','dark']){await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);await page.waitForTimeout(350);await page.screenshot({path:path.join(out,`${name}-${theme}.png`)});}await page.evaluate(()=>{delete document.documentElement.dataset.theme;});await page.waitForTimeout(200);};
    // The probe CAD, imported through Setup → Robot's Import CAD (its file picked for it).
    await page.evaluate(()=>window.deck.page('setup'));await page.waitForFunction(()=>state.page==='setup');
    await page.click('#sim-setup-step-robot');await page.click('#rs-control-card [data-controller="ftc"]').catch(()=>{});await page.waitForTimeout(300);
    await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},path.join(__dirname,'fixtures/probe_swerve.urdf'));
    await page.click('#sim-model-open');await page.waitForTimeout(1500);
    for(let n=0;n<6;n++){const open=await page.evaluate(()=>[...document.querySelectorAll('dialog[open]')].map(d=>d.id));if(!open.length)break;if(open.includes('sim-start-confirm'))await page.click('#sim-start-yes');else if(!await page.evaluate(()=>{const b=document.querySelector('dialog[open] button.primary');b?.click();return !!b;}))break;await page.waitForTimeout(1500);}
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).model?.name==='probe_swerve.urdf',null,{timeout:60000});await page.waitForTimeout(2000);
    if((await project()).controller!=='ftc'){await page.click('#sim-setup-step-robot');await page.click('#rs-control-card [data-controller="ftc"]');await page.waitForTimeout(300);}
    await page.click('#sim-setup-step-mechanisms');await page.waitForTimeout(800);await page.click('[data-garage="chassis"]');
    const pick=async(sel,v)=>{await page.selectOption(sel,v);await page.waitForTimeout(600);};
    const items=()=>page.evaluate(()=>[...document.querySelectorAll('#mech-rail [data-garage^="chassis:"]')].map(b=>b.dataset.garage).filter(k=>!/^chassis:(controller|pinpoint|pod:|otos)/.test(k)).map(k=>[k.slice(8),document.querySelector(`#mech-rail [data-garage="${k}"] b`).textContent]));
    const findAll=async()=>{await page.click('[data-garage="chassis"]');await page.click('#mech-wheels-find [data-wheels-find]');await page.waitForFunction(()=>/^(Found \d+ wheels?|No drive wheels)/.test(document.querySelector('#mech-wheels-find [data-wheels-said]')?.textContent||''));return page.textContent('#mech-wheels-find [data-wheels-said]');};
    // A. The picker.
    assert.deepEqual(await page.$$eval('#sim-drive-family option',l=>l.map(o=>o.textContent)),['Mecanum','Tank','Swerve','Differential swerve','X-drive','Kiwi','Butterfly'],'one choice per family; Kiwi swerve is Swerve with 3 modules');
    await pick('#sim-drive-family','swerve');
    assert.equal(await page.isVisible('#sim-drive-count-box'),true);assert.equal(await page.textContent('#sim-drive-count-label'),'Modules');assert.deepEqual(await page.$$eval('#sim-drive-count option',l=>l.map(o=>o.value)),['2','3','4']);
    assert.equal(await page.isVisible('#sim-drive-steer-box'),true);assert.deepEqual(await page.$$eval('#sim-drive-steer option',l=>l.map(o=>o.textContent)),['Servo','Motor']);
    await pick('#sim-drive-count','3');await pick('#sim-drive-steer','servo');assert.equal((await project()).robot.drivetrain,'kiwiSwerve','Swerve · 3 · Servo is the kiwi swerve');
    assert.equal(await page.inputValue('#sim-drive-family'),'swerve');assert.equal(await page.inputValue('#sim-drive-count'),'3');assert.equal(await page.inputValue('#sim-drive-steer'),'servo');
    await shoot('swerve-picker');
    // B, C on Swerve 3: front, back left, back right modules; Find; the front module is its wheel.
    assert.deepEqual(await items(),[['front','Front module'],['backLeft','Back left module'],['backRight','Back right module']]);
    assert.match(await findAll(),/^Found 3 wheels for 3 of the 3 places\.$/);
    await page.click('[data-garage="chassis:front"]');await page.waitForTimeout(400);
    {const lit=await preview(()=>document.querySelector('#mech-model-preview').deckPreview.glowing().leaves);assert.deepEqual(lit,[1],'the selected front module lights its wheel alone, not the housing or servo');}
    await shoot('swerve-front-module');
    // Click it on the model, from below (the plate covers the wheels from above): the wheel alone lights, and its tread's centre is stored.
    await page.click('#mech-drive-ports [data-wheel-place="front"]');await page.waitForTimeout(400);await preview(()=>document.querySelector('#mech-model-preview').deckPreview.look('bottom'));await page.waitForTimeout(600);
    {const at=(await project()).robot.wheelPos.front,pt=await preview(([x,y])=>document.querySelector('#mech-model-preview').deckPreview.screenAt([x,y,0]),[at.x,at.y]);let lit=[];
      for(const [dx,dy] of [[0,0],[0,3],[0,-3],[3,0],[-3,0]]){await page.mouse.move(pt.x+dx,pt.y+dy);await page.waitForTimeout(300);lit=await preview(()=>document.querySelector('#mech-model-preview').deckPreview.hoverMark.lit||[]);if(lit.length&&/click to take/.test(await page.textContent('#mech-model-help')))break;}
      assert.equal(lit.length,1,`the pointer on the module lights its wheel alone: ${lit}`);
      const want=await preview(l=>{const p=document.querySelector('#mech-model-preview').deckPreview;return window.DeckCadLocate.wheel(p.partPoints(l));},lit);
      await shoot('swerve-module-wheel-lit');
      await page.mouse.down();await page.mouse.up();await page.waitForTimeout(500);const got=(await project()).robot.wheelPos.front;
      assert.ok(Math.hypot(got.x-want.x,got.y-want.y)<.05,`the wheel’s tread centre is stored: ${[got.x,got.y]} / ${[want.x,want.y]}`);}
    await page.keyboard.press('Escape');await preview(()=>document.querySelector('#mech-model-preview').deckPreview.look());
    // Swerve 2, Differential swerve 3, Tank 4: their items, and Find runs on each.
    await page.click('[data-garage="chassis"]');await pick('#sim-drive-count','2');assert.equal((await project()).robot.drivetrain,'coaxSwerve2');
    assert.deepEqual((await items()).map(x=>x[1]),['Left module','Right module']);assert.match(await findAll(),/^Found \d+ wheels? for 2 of the 2 places/);
    await pick('#sim-drive-family','diffSwerve');assert.deepEqual(await page.$$eval('#sim-drive-count option',l=>l.map(o=>o.value)),['2','3','4']);assert.equal(await page.isVisible('#sim-drive-steer-box'),false,'a differential swerve steers with its own two motors');
    await pick('#sim-drive-count','3');assert.equal((await project()).robot.drivetrain,'diffSwerve3');assert.deepEqual((await items()).map(x=>x[1]),['Front module','Back left module','Back right module']);assert.match(await findAll(),/^Found 3 wheels for 3 of the 3 places\.$/);
    await pick('#sim-drive-family','tank');assert.equal(await page.textContent('#sim-drive-count-label'),'Motors');await pick('#sim-drive-count','4');assert.equal((await project()).robot.drivetrain,'tank');
    assert.deepEqual((await items()).map(x=>x[1]),['Front left wheel','Front right wheel','Back left wheel','Back right wheel']);assert.match(await findAll(),/^Found \d+ wheels? for \d of the 4 places/);
    // D. The odometry seen from below, on a swerve: axes outside the outline, the centre ring.
    await pick('#sim-drive-family','swerve');await pick('#sim-drive-count','3');
    await page.evaluate(()=>{const s=document.querySelector('#sim-localization');s.value='fused';s.dispatchEvent(new Event('change'));});await page.waitForTimeout(500);
    await page.click('[data-garage="chassis:pinpoint:x"]');await page.waitForFunction(()=>!document.querySelector('#mech-model-preview').deckPreview.turned());await page.waitForTimeout(400);
    {const cam=await preview(()=>document.querySelector('#mech-model-preview').deckPreview.camera());assert.ok(cam[2]<0,'seen from below');
      const g=await preview(()=>{const p=document.querySelector('#mech-model-preview').deckPreview,robot=JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot,hl=robot.length/2,hw=robot.width/2,c=[[hl,hw],[hl,-hw],[-hl,hw],[-hl,-hw]].map(([x,y])=>p.screenAt([x,y,0])),o={l:Math.min(...c.map(q=>q.x)),r:Math.max(...c.map(q=>q.x)),t:Math.min(...c.map(q=>q.y)),b:Math.max(...c.map(q=>q.y))},inside=r=>r.left<o.r-1&&o.l+1<r.right&&r.top<o.b-1&&o.t+1<r.bottom;
        return {ring:!!document.querySelector('.sim-pod-arrows [data-ring]'),axes:[...document.querySelectorAll('.sim-pod-arrows [data-axis]')].map(a=>inside(a.getBoundingClientRect())),signs:[...document.querySelectorAll('.sim-pod-label')].filter(l=>/^[+−][XY]$/.test(l.textContent)).map(l=>inside(l.getBoundingClientRect()))};});
      assert.equal(g.ring,true);assert.deepEqual(g.axes,[false,false],'no axis on the robot');assert.deepEqual(g.signs,[false,false,false,false],'the marks off the robot');}
    await shoot('swerve-pods-below');
    assert.deepEqual(errors,[]);console.log('mechanisms drivetrains UI: ok');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exit(1);});
