'use strict';
// Setup in the real app, on the first run's Test setup (a generated robot attached like a CAD import): where the IMU and
// odometry sit and which way they face (ui/sim-sensor-place.js).
//  A. Mechanisms → Chassis → Control Hub: which IMU, typed inches, a part clicked on the model, the logo/USB pickers (the
//     same setting as the hub's mounting, and either pair turns the hub the same way), and the marker on the model;
//  B. a Pinpoint: its sticker side and the warning when it is down; an OTOS: its Y arrow is its odometry heading;
//  C. Configure: an IMU on an I2C bus marked as the robot's IMU names it in Setup.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright node tests/sensor-place-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-results/sensor-place');fs.mkdirSync(out,{recursive:true});
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-sense-')),env={...process.env,DECK_HEADLESS:'1',DECK_TEST_SETUP:'1',DECK_DATA_DIR:data};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    await page.evaluate(()=>window.deck.page('simulation'));await page.waitForFunction(()=>state.page==='simulation');
    await page.waitForFunction(()=>/Deck test robot: [0-9.]+ × /.test(document.querySelector('#sim-mesh-size').textContent),null,{timeout:90000});
    const project=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')));
    await page.evaluate(()=>window.deck.page('setup'));await page.waitForFunction(()=>state.page==='setup');
    await page.click('#sim-setup-step-robot');await page.click('#rs-control-card [data-controller="ftc"]');await page.waitForTimeout(250);
    await page.click('#sim-setup-step-mechanisms');await page.click('[data-garage="chassis:controller"]');await page.waitForTimeout(400);
    // A. The IMU's card.
    const imu='#mech-controller-imu';await page.waitForSelector(`${imu} [data-sense-board="imu"]`);
    assert.equal(await page.inputValue('#sense-imu-kind'),'controlHub');
    await page.selectOption('#sense-face-imu-a','left');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.hubLogo==='left');
    assert.equal(await page.inputValue('#sim-hub-logo'),'left','the hub mounting picker shows the same');
    assert.equal(await page.locator('#sense-face-imu-b option[value="right"]').isDisabled(),true,'the USB end cannot face along the logo');
    await page.fill(`${imu} [data-sense-pos="imu:x"]`,'3.5');await page.press(`${imu} [data-sense-pos="imu:x"]`,'Tab');await page.waitForFunction(()=>Number.isFinite(JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.sensorPlace?.imu?.x));
    // The box is the hub's middle; what is kept is its IMU chip, the middle plus the chip's place in the hub as it faces.
    {const P=require('../ui/sim-sensor-place.js'),C=require('../ui/sim-config.js'),r=(await project()).robot,p=P.of(r,C).imu;assert.ok(Math.abs(P.middle(p).x-3.5)<.002,`the hub's middle is 3.5 in forward: ${JSON.stringify(P.middle(p))}`);assert.ok(Math.abs(p.x-3.5-P.chipOffset(p)[0])<.002);assert.equal(await page.inputValue(`${imu} [data-sense-pos="imu:x"]`),'3.5');assert.equal(await page.locator(`${imu} [data-sense-pos="imu:z"]`).count(),0,'it cannot be moved up or down');}
    assert.equal((await project()).robot.sensorPlace.imu.from,'typed');
    await page.selectOption('#sense-imu-kind','navx');await page.waitForSelector(`${imu} .cal-sense-note.bad`);assert.match(await page.textContent(`${imu} .cal-sense-note.bad`),/gyroscope, not as an IMU/);
    await page.selectOption('#sense-imu-kind','controlHub');await page.waitForTimeout(250);
    // On a robot's own CAD a sensor board is typed or clicked on the model: Click it on the model waits for the click, and a second press lets go.
    {assert.equal(await page.locator(`${imu} [data-sense-place]`).count(),1,'Click it on the model for the hub');await page.click(`${imu} [data-sense-place]`);await page.waitForSelector(`${imu} [data-sense-place][aria-pressed=true]`);assert.match(await page.textContent('#mech-model-help'),/on the model/);
      await page.click(`${imu} [data-sense-place]`);await page.waitForSelector(`${imu} [data-sense-place][aria-pressed=false]`);}
    // Or found by itself: the Control Hub and the Pinpoint by their parts' names, the IMU at the hub's chip; which way it faces stays as picked.
    await page.click(`${imu} [data-sensors-find]`);await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.sensorPlace?.imu?.part==='Control Hub');
    {const r=(await project()).robot;assert.equal(r.sensorPlace.imu.from,'cad');assert.equal(r.hubLogo,'left','found, not turned');assert.match(await page.textContent(`${imu} .sim-chassis-find [role=status]`),/^Found the IMU in “Control Hub”/);
      // The Test robot's hub stands on edge at the back left: its chip is inside that box.
      const p=r.sensorPlace.imu;assert.ok(p.x<-2&&p.x>-8.2&&p.y>5&&p.y<6.8,JSON.stringify(p));assert.equal(r.sensorPlace.pinpoint?.part,'Pinpoint');}
    // Either pair of pickers turns the hub the same way: the hub's mounting (Control Hub logo faces, Its USB ports face) and the
    // IMU card's (Logo faces, USB ports face) both keep it over the same spot, resting on what it sat on, its chip going round it.
    {const P=require('../ui/sim-sensor-place.js'),C=require('../ui/sim-config.js'),chip=r=>['x','y','z'].map(k=>r.sensorPlace.imu[k]),near=(p,q)=>p.every((v,i)=>Math.abs(v-q[i])<.003);
      const box=r=>{const m=P.marker(P.of(r,C).imu);return [m.origin[0],m.origin[1],m.origin[2]-m.size[2]/2];};
      const turn=async(sel,v,key)=>{await page.selectOption(sel,v);await page.waitForFunction(([k,v])=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot[k]===v,[key,v]);await page.waitForTimeout(150);return (await project()).robot;};
      const was=(await project()).robot;assert.deepEqual([was.hubLogo,was.hubUsb],['left','forward']);
      for(const [top,low,key,to,from] of [['#sim-hub-logo','#sense-face-imu-a','hubLogo','up','left'],['#sim-hub-usb','#sense-face-imu-b','hubUsb','up','forward']]){
        const byTop=await turn(top,to,key);assert.equal(await page.inputValue(low),to,'the IMU card shows the same');
        assert.ok(near(box(byTop),box(was)),`turned by ${top}, it stays over the same spot on the same plate: ${JSON.stringify([box(was),box(byTop)])}`);
        const back=await turn(low,from,key);assert.equal(await page.inputValue(top),from,'the mounting shows the same');assert.ok(near(chip(back),chip(was)),`turned back by ${low}, it is where it was: ${JSON.stringify([chip(was),chip(back)])}`);
        const byLow=await turn(low,to,key);assert.ok(near(chip(byLow),chip(byTop)),`${top} and ${low} turn it the same way: ${JSON.stringify([chip(byTop),chip(byLow)])}`);
        await turn(top,from,key);}
      assert.ok(near(chip((await project()).robot),chip(was)),'and it is back where it was');}
    // B. A Pinpoint and an OTOS on the chassis.
    await page.evaluate(()=>{const s=document.querySelector('#sim-localization');s.value='fused';s.dispatchEvent(new Event('change'));});await page.waitForTimeout(400);
    await page.click('[data-garage="chassis:pinpoint"]');await page.waitForSelector('#mech-drive-ports [data-sense-board="pinpoint"]');
    await page.selectOption('#sense-face-pinpoint-a','down');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.sensorPlace?.pinpoint?.a==='down');
    assert.match(await page.textContent('#mech-drive-ports [data-sense-board="pinpoint"]'),/sticker side up/);assert.equal(await page.locator('#sense-face-pinpoint-b').count(),0,'no arrow to pick on a Pinpoint');assert.equal(await page.locator('#mech-drive-ports [data-wheel-place="pinpoint:x"],#mech-drive-ports [data-wheel-place="pinpoint:y"]').count(),2,'each Pinpoint pod can be clicked on the CAD');
    await page.screenshot({path:path.join(out,'pinpoint.png')});
    await page.evaluate(()=>{const s=document.querySelector('#sim-localization');s.value='optical';s.dispatchEvent(new Event('change'));});await page.waitForTimeout(400);
    await page.click('[data-garage="chassis:otos"]');await page.waitForSelector('#mech-drive-ports [data-sense-board="otos"]');
    await page.selectOption('#sense-face-otos-b','left');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.odometry?.otos?.heading===0);
    await page.fill('#mech-drive-ports [data-sense-pos="otos:y"]','-2');await page.press('#mech-drive-ports [data-sense-pos="otos:y"]','Tab');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.odometry?.otos?.y===-2);
    await page.screenshot({path:path.join(out,'otos.png')});
    // C. Configure: the hub's IMU on I2C bus 0 is marked as the robot's IMU; marking it names it in Setup.
    await page.click('#setup-view .flow-steps [data-flow=configure]');await page.waitForSelector('#rs-step-configure [data-ce-hub]');
    await page.click('#rs-step-configure [data-ce-hub="0"]');await page.click('#rs-step-configure [data-ce-family="i2c"][data-ce-bus="0"]');await page.waitForSelector('#rs-step-configure [data-ce-role]');
    const role=page.locator('#rs-step-configure [data-ce-role]').first();assert.equal(await role.inputValue(),'imu','the IMU Setup uses is shown as the robot’s IMU');
    await role.selectOption('');await page.waitForFunction(()=>/no longer uses/.test(document.querySelector('#rs-step-configure .ce-note')?.textContent||''));
    await page.locator('#rs-step-configure [data-ce-role]').first().selectOption('imu');await page.waitForFunction(()=>/is the robot’s IMU/.test(document.querySelector('#rs-step-configure .ce-note')?.textContent||''));
    assert.equal((await project()).robot.sensorPlace?.imu?.kind,'controlHub');await page.screenshot({path:path.join(out,'configure-role.png')});
    assert.deepEqual(errors,[]);console.log('sensor place UI: ok');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exit(1);});
