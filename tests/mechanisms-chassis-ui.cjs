'use strict';
// Setup → Mechanisms → Chassis, rebuilt as the user asked (2026-11-27), on the Starter Mecanum demo in the real app:
//  A. Chassis itself: under Wheel RPM, a real button, Find all the wheels in the CAD, and one sentence on how Torque names
//     the wheels from behind the robot. It finds every wheel.
//  B. Nothing on the chassis stays lit while its item is open: a wheel's item, with Click it on the model pressed, lights
//     nothing until the pointer is over the wheel, which lights up in the ink (white), not the accent.
//  C. The Control Hub's item: Click it on the model first, then Find the Control Hub in the CAD, then one sentence, then
//     Forward, Left and Height above the floor, then its facings. Find, and a click on the hub, both put it where the kit has it.
//  D. The Pinpoint is an item with odometry pod 1 and pod 2 under it; each pod says which way it measures (X or Y), with a
//     picture, and picking Y for pod 1 makes pod 2 the X pod, each keeping its own place.
//  Screenshots in both themes go to test-results/mechanisms-rebuild/.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright node tests/mechanisms-chassis-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-results/mechanisms-rebuild');fs.mkdirSync(out,{recursive:true});
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-mech-chassis-')),env={...process.env,DECK_HEADLESS:'1',DECK_TEST_SETUP:'1',DECK_DATA_DIR:data};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    const project=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')));
    const preview=fn=>page.evaluate(fn);
    const lit=()=>preview(()=>{const p=document.querySelector('#mech-model-preview').deckPreview,parts=p.kitParts(),g=p.glowing(),name=u=>{const x=parts.find(q=>q.uuid===u);return x&&(x.key||x.kind);};return {seen:g.seen.map(name),hover:g.hover.map(name),leaves:g.leaves.length,colors:g.colors};});
    const shoot=async name=>{for(const theme of ['light','dark']){await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);await page.waitForTimeout(350);await page.screenshot({path:path.join(out,`${name}-${theme}.png`)});}await page.evaluate(()=>{delete document.documentElement.dataset.theme;});await page.waitForTimeout(200);};
    // B on a team's own CAD (the Test setup is one): what the pointer is over while placing a wheel is washed in the lighter of
    // the ink and the colour on it, with a rim of the darker, in both themes, as on the kit, and never in the accent.
    await page.evaluate(()=>window.deck.page('simulation'));await page.waitForFunction(()=>state.page==='simulation');
    await page.waitForFunction(()=>/Deck test robot: [0-9.]+ × /.test(document.querySelector('#sim-mesh-size').textContent),null,{timeout:90000});
    await page.evaluate(()=>window.deck.page('setup'));await page.waitForFunction(()=>state.page==='setup');
    await page.click('#sim-setup-step-robot');await page.click('#rs-control-card [data-controller="ftc"]');await page.waitForTimeout(250);await page.click('#sim-setup-step-mechanisms');
    await page.click('[data-garage="chassis:frontLeft"]');await page.click('#mech-drive-ports [data-wheel-place="frontLeft"]');await page.waitForTimeout(800);
    {const c=await page.locator('#mech-model-preview canvas').boundingBox();let over=false;
      // The pointer on any part of a wheel (its roller, hub, bore or spacer) lights that whole wheel: the Test robot's wheels are
      // assemblies of four parts each ("Mecanum wheel FL" and so on), and the line names the wheel, not the part.
      const lit=()=>page.evaluate(()=>document.querySelector('#mech-model-preview').deckPreview.hoverMark.lit||[]);
      for(let i=0;i<120&&!over;i++){await page.mouse.move(c.x+c.width*(.15+(i%12)*.06),c.y+c.height*(.3+Math.floor(i/12)*.06));await page.waitForTimeout(100);over=/click to take “Mecanum wheel (FL|FR|BL|BR)”/.test(await page.textContent('#mech-model-help'));}
      assert.ok(over,'the pointer finds a wheel of the Test robot');assert.equal((await lit()).length,4,'all four parts of that wheel are lit, its roller among them');
      for(const theme of ['light','dark']){await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);await page.waitForTimeout(400);
        const h=await page.evaluate(()=>{const p=document.querySelector('#mech-model-preview').deckPreview,g=p.glowing().colors,tone=v=>{const [r,gg,b]=[16,8,0].map(k=>((v>>k)&255)/255);return .2126*r+.7152*gg+.0722*b;};return {fill:p.hoverMark.colors?.fill,rim:p.hoverMark.colors?.rim,light:[g.ink,g.onInk].sort((a,b)=>tone(b)-tone(a))[0],dark:[g.ink,g.onInk].sort((a,b)=>tone(a)-tone(b))[0],accent:g.accent};});
        assert.equal(h.fill,h.light,`${theme}: washed in the light one`);assert.equal(h.rim,h.dark,`${theme}: with a rim of the dark one`);assert.notEqual(h.fill,h.accent);
        await page.screenshot({path:path.join(out,`team-cad-hover-${theme}.png`)});}
      await page.evaluate(()=>{delete document.documentElement.dataset.theme;});
      // A click takes the whole wheel's centre, not the roller's.
      await page.mouse.down();await page.mouse.up();await page.waitForFunction(()=>!!JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.wheelPos?.frontLeft);
      {const w=(await project()).robot.wheelPos.frontLeft;assert.ok(Math.abs(Math.abs(w.x)-5.6)<.4&&Math.abs(Math.abs(w.y)-7.74)<.6,`the wheel's centre: ${JSON.stringify(w)}`);}
      await page.keyboard.press('Escape');}
    await page.click('#sim-setup');await page.locator('.sim-setup-option[data-setup-id="preset:startermecanum"]').click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).setupId==='preset:startermecanum');await page.waitForTimeout(1500);
    await page.click('#sim-setup-step-mechanisms');await page.click('[data-garage="chassis"]');
    await page.waitForFunction(()=>document.querySelector('#mech-model-preview')?.deckPreview?.kitParts().length>0,null,{timeout:60000});await page.waitForTimeout(1000);
    // A. Chassis: the button under Wheel RPM, a real one, and the naming sentence under it.
    const find='#mech-wheels-find [data-wheels-find]';await page.waitForSelector(find);
    assert.equal((await page.textContent(find)).trim(),'Find all the wheels in the CAD');
    assert.ok(await page.$eval(find,b=>b.matches('.secondary,.primary')&&!b.matches('.text-button')),'a proper button, not an underlined one');
    assert.ok(await page.evaluate(()=>!!(document.querySelector('#sim-rpm').compareDocumentPosition(document.querySelector('#mech-wheels-find'))&Node.DOCUMENT_POSITION_FOLLOWING)),'it comes after Wheel RPM');
    assert.equal(await page.textContent('#mech-wheels-find [data-wheels-naming]'),'Torque names the wheels as you see them standing behind the robot. The back left wheel is the nearest one on your left, and the front left wheel is the farthest one on your left.');
    assert.ok(await page.isVisible(find),'it shows on Chassis');
    assert.equal(await page.locator('#setup-view :is(.text-button)').filter({hasText:/Find every wheel/}).count(),0,'the old underlined Find every wheel is gone');
    await page.click(find);await page.waitForFunction(()=>/^Found \d+ wheels? for/.test(document.querySelector('#mech-wheels-find [data-wheels-said]')?.textContent||''));
    assert.match(await page.textContent('#mech-wheels-find [data-wheels-said]'),/^Found 4 wheels for 4 of the 4 places\.$/);
    {const w=(await project()).robot.wheelPos;assert.ok(w.frontLeft.x>0&&w.frontLeft.y>0&&w.backLeft.x<0&&w.backLeft.y>0,`front left is ahead and left, back left behind and left: ${JSON.stringify(w)}`);}
    await shoot('chassis');
    // B. A wheel's item: nothing stays lit; in click mode the wheel under the pointer lights up in the ink.
    await page.click('[data-garage="chassis:frontLeft"]');await page.waitForTimeout(800);
    {const l=await lit();assert.deepEqual(l.seen,[],'the wheel being set up is not lit');assert.equal(l.leaves,0,'and nothing is lit see-through');}
    assert.equal(await page.locator('#mech-drive-ports [data-module="frontLeft"] .sim-item-actions button').first().getAttribute('data-wheel-place'),'frontLeft','Click it on the model is at the top of the wheel');
    await page.click('#mech-drive-ports [data-wheel-place="frontLeft"]');await page.waitForTimeout(300);
    {const l=await lit();assert.deepEqual(l.seen,[],'pressing Click it on the model lights nothing by itself');}
    await page.evaluate(()=>new Promise(done=>{const p=document.querySelector('#mech-model-preview').deckPreview,u=p.update;let last=performance.now();p.update=function(...a){last=performance.now();return u.apply(this,a);};
      const end=performance.now()+20000,look=()=>{if(performance.now()-last>1000||performance.now()>end){p.update=u;done();}else setTimeout(look,100);};look();}));
    const at=await preview(()=>{const p=document.querySelector('#mech-model-preview').deckPreview,w=p.kitParts().filter(x=>x.kind==='wheel').sort((a,b)=>(b.lo[0]+b.hi[0])+(b.lo[1]+b.hi[1])-(a.lo[0]+a.hi[0])-(a.lo[1]+a.hi[1]))[0],c=[0,1,2].map(i=>(w.lo[i]+w.hi[i])/2);return p.screenAt([c[0],w.hi[1],c[2]]);});
    await page.mouse.move(at.x,at.y);await page.waitForTimeout(400);
    {const l=await lit();assert.deepEqual(l.hover,['wheel'],'the wheel under the pointer lights up');assert.deepEqual(l.seen,[],'and only the hover');const got=[l.colors.hover.dark,l.colors.hover.light].sort((a,b)=>a-b);assert.deepEqual(got,[l.colors.ink,l.colors.onInk].sort((a,b)=>a-b),'in the ink');assert.ok(!got.includes(l.colors.accent),'never the accent');}
    await page.mouse.move(5,5);await page.keyboard.press('Escape');await page.waitForTimeout(300);
    // C. The Control Hub's item.
    await page.click('[data-garage="chassis:controller"]');const hub='#mech-controller-imu [data-sense-board="imu"]';await page.waitForSelector(hub);
    {const buttons=await page.$$eval(`${hub} .sim-item-actions button`,l=>l.map(b=>({text:b.textContent.trim(),cls:b.className,place:b.dataset.sensePlace||null,find:b.dataset.sensorsFind||null})));
      assert.equal(buttons[0].text,'Click it on the model');assert.equal(buttons[0].place,'imu');assert.match(buttons[0].cls,/\bprimary\b/);
      assert.equal(buttons[1].text,'Find the Control Hub in the CAD');assert.equal(buttons[1].find,'imu');assert.match(buttons[1].cls,/\bsecondary\b/);}
    // Top to bottom: the buttons, what they found, Forward, Left, Height above the floor, then the facings.
    {const order=await page.$$eval(`${hub} :is(.sim-item-actions,[data-item-said],[data-sense-pos],select)`,l=>l.map(e=>e.matches('.sim-item-actions')?'buttons':e.dataset.itemSaid?'said':e.dataset.sensePos||e.id));
      assert.deepEqual(order,['buttons','said','imu:x','imu:y','imu:z','sense-face-imu-a','sense-face-imu-b']);}
    assert.deepEqual(await page.$$eval(`${hub} .sim-chassis-pos label`,l=>l.map(x=>x.firstChild.textContent.trim())),['Forward · in','Left · in','Height above the floor · in']);
    assert.equal(await page.locator('#setup-view [data-frame]:visible').count(),1,'where the numbers are measured from is said once');
    assert.equal(await page.textContent('#mech-stats [data-frame]'),'Everything here is as you see the robot standing behind it. Forward and left are measured from the centre of the robot, where its wheels’ diagonals cross, and height from the floor.');
    await page.fill(`${hub} [data-sense-pos="imu:x"]`,'1');await page.press(`${hub} [data-sense-pos="imu:x"]`,'Tab');await page.waitForTimeout(300);
    await page.click(`${hub} [data-sensors-find="imu"]`);await page.waitForFunction(()=>/kit’s CAD/.test(document.querySelector('#mech-controller-imu [data-item-said="imu"]')?.textContent||''));
    const kitSaid='Placed where the kit’s CAD has it, with its logo facing Top and its USB ports facing Back.';
    const placed=async how=>{const r=(await project()).robot;assert.equal(await page.textContent('#mech-controller-imu [data-item-said="imu"]'),kitSaid,how);assert.deepEqual([r.hubLogo,r.hubUsb],['up','backward'],how);
      assert.equal(await page.inputValue(`${hub} [data-sense-pos="imu:x"]`),'4.25',how);assert.equal(await page.inputValue(`${hub} [data-sense-pos="imu:y"]`),'4.75',how);};
    await placed('Find puts it where the kit has it');
    {const l=await lit();assert.deepEqual(l.seen,[],'the hub is not lit while its item is open');assert.equal(l.leaves,0);}
    await shoot('control-hub');
    // A click on the hub on the model does the same.
    await page.fill(`${hub} [data-sense-pos="imu:y"]`,'0');await page.press(`${hub} [data-sense-pos="imu:y"]`,'Tab');await page.waitForTimeout(300);await page.evaluate(()=>{const p=JSON.parse(localStorage.getItem('deck-simulation-project-v2'));return p;});
    await page.click(`${hub} [data-sense-place="imu"]`);await page.waitForSelector(`${hub} [data-sense-place][aria-pressed=true]`);
    await page.evaluate(()=>new Promise(done=>{const p=document.querySelector('#mech-model-preview').deckPreview,u=p.update;let last=performance.now();p.update=function(...a){last=performance.now();return u.apply(this,a);};
      const end=performance.now()+20000,look=()=>{if(performance.now()-last>1000||performance.now()>end){p.update=u;done();}else setTimeout(look,100);};look();}));
    {const pts=await preview(()=>{const p=document.querySelector('#mech-model-preview').deckPreview,h=p.kitParts().find(x=>x.key==='hub'),c=[0,1,2].map(i=>(h.lo[i]+h.hi[i])/2);return [[c[0],c[1],h.hi[2]],c,[h.lo[0]+.4,c[1],h.hi[2]],[h.hi[0]-.4,c[1],h.hi[2]]].map(q=>p.screenAt(q));});let on=null;
      for(const q of pts){await page.mouse.move(q.x,q.y);await page.waitForTimeout(250);if((await lit()).hover.includes('hub')){on=q;break;}}
      assert.ok(on,'the pointer finds the hub on the model, and it lights up');await page.mouse.down();await page.mouse.up();}
    await page.waitForFunction(()=>/kit’s CAD/.test(document.querySelector('#mech-controller-imu [data-item-said="imu"]')?.textContent||'')&&document.querySelector('#mech-controller-imu [data-sense-pos="imu:y"]').value==='4.75');
    await placed('a click on the hub puts it where the kit has it');
    // A facing picked by hand afterwards: the sentence about which way Find saw it facing goes, rather than saying Top still.
    await page.selectOption('#sense-face-imu-a','left');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.hubLogo==='left');
    await page.waitForFunction(()=>document.querySelector('#mech-controller-imu [data-item-said="imu"]').textContent==='');
    // D. The Pinpoint and its two pods.
    await page.evaluate(()=>{const s=document.querySelector('#sim-localization');s.value='fused';s.dispatchEvent(new Event('change'));});await page.waitForTimeout(500);
    {const tiles=await page.$$eval('#mech-rail [data-garage^="chassis:pinpoint"]',l=>l.map(b=>({key:b.dataset.garage,deep:b.classList.contains('sim-tile-sub2'),line:b.querySelector('small')?.textContent})));
      assert.deepEqual(tiles.map(t=>t.key),['chassis:pinpoint','chassis:pinpoint:pod1','chassis:pinpoint:pod2'],'the Pinpoint, then pod 1 and pod 2 under it');
      assert.deepEqual(tiles.map(t=>t.deep),[false,true,true],'the pods sit one step further in');
      assert.deepEqual(tiles.slice(1).map(t=>t.line),['Measures forward and back (X)','Measures sideways (Y)']);}
    await page.click('[data-garage="chassis:pinpoint"]');const pin='#mech-drive-ports [data-sense-board="pinpoint"]';await page.waitForSelector(pin);
    assert.deepEqual(await page.$$eval(`${pin} .sim-item-actions button`,l=>l.map(b=>[b.textContent.trim(),b.className])),[['Click it on the model','primary'],['Find the Pinpoint in the CAD','secondary'],['Reset','secondary']],'Reset is a button on the same row');
    assert.equal(await page.locator(`${pin} [data-sense-chip]`).count(),0,'no chip line for a board whose chip is at its centre');
    assert.equal(await page.locator('#mech-drive-ports [data-module="pinpoint"] [data-pinpoint-pos]').count(),0,'the pods’ numbers are on their own items');
    await page.click(`${pin} [data-sensors-find="pinpoint"]`);await page.waitForFunction(()=>/^Placed where the kit’s CAD has it, with its sticker facing Top\.$/.test(document.querySelector('[data-item-said="pinpoint"]')?.textContent||''));
    await shoot('pinpoint');
    const pod1='#mech-drive-ports [data-module="pinpoint:pod1"]';await page.click('[data-garage="chassis:pinpoint:pod1"]');await page.waitForSelector(`${pod1} [data-pod-measures]`);
    assert.deepEqual(await page.$$eval(`${pod1} .sim-item-actions button`,l=>l.map(b=>b.textContent.trim())),['Click it on the model','Find it in the CAD','Reset']);
    assert.deepEqual(await page.$$eval(`${pod1} [data-pod-measures]`,l=>l.map(b=>[b.textContent,b.getAttribute('aria-pressed')])),[['Measures forward and back (X)','true'],['Measures sideways (Y)','false']]);
    assert.equal(await page.locator(`${pod1} svg.sim-pod-fig`).count(),1,'a picture of which way each pod rolls');
    assert.equal(await page.textContent(`${pod1} .sim-pod-how .hint`),'Look at the pod’s wheel. If it rolls when the robot drives forward, it is the X pod, and it plugs into the Pinpoint’s X port. If it rolls when the robot drives sideways, it is the Y pod, and it plugs into the Y port.');
    assert.deepEqual(await page.$$eval(`${pod1} .sim-chassis-pos label`,l=>l.map(x=>x.firstChild.textContent.trim())),['Forward · in','Left · in','Height above the floor · in']);
    // Find on the demo: pod 1 is the kit's X pod.
    await page.click(`${pod1} [data-sensors-find="pinpoint:pod1"]`);await page.waitForFunction(()=>/^Pod 1 is the kit’s X pod/.test(document.querySelector('[data-item-said="pinpoint:pod1"]')?.textContent||''));
    const kit=await page.evaluate(()=>window.DeckMechanisms.PRESETS.startermecanum.robot.odometry.pinpoint);
    {const o=(await project()).robot.odometry.pinpoint;assert.equal(o.xOffset,kit.xOffset);assert.equal(o.yOffset,kit.yOffset);}
    const before=await page.evaluate(()=>[...document.querySelectorAll('#mech-drive-ports [data-module="pinpoint:pod1"] [data-pinpoint-pos]')].map(i=>i.value));
    await shoot('pod');
    // Pod 1 measures sideways: it becomes the Y pod and pod 2 the X pod, each where it was.
    await page.click(`${pod1} [data-pod-measures="1:y"]`);await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.sensorPlace?.pinpoint?.pod1==='y');
    assert.deepEqual(await page.$$eval(`${pod1} [data-pod-measures]`,l=>l.map(b=>b.getAttribute('aria-pressed'))),['false','true']);
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#mech-drive-ports [data-module="pinpoint:pod1"] [data-pinpoint-pos]')].map(i=>i.value)),before,'pod 1 keeps its own place');
    assert.deepEqual(await page.$$eval('#mech-drive-ports [data-module="pinpoint:pod1"] [data-pinpoint-pos]',l=>l.map(i=>i.dataset.pinpointPos)),['yOffset','yLeft'],'and is the Y pod’s numbers now');
    assert.deepEqual(await page.$$eval('#mech-rail [data-garage^="chassis:pinpoint:"] small',l=>l.map(x=>x.textContent)),['Measures sideways (Y)','Measures forward and back (X)']);
    {const o=(await project()).robot.odometry.pinpoint;assert.ok(Number.isFinite(o.xOffset)&&Number.isFinite(o.yOffset),'still one X pod and one Y pod for the exports');}
    // And back.
    await page.click(`${pod1} [data-pod-measures="1:x"]`);await page.waitForFunction(()=>!JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.sensorPlace?.pinpoint?.pod1);
    {const o=(await project()).robot.odometry.pinpoint;assert.equal(o.xOffset,kit.xOffset);assert.equal(o.yOffset,kit.yOffset);}
    // Reset on a pod resets that pod alone: its place and its height. The other pod, and which pod is pod 1, stay.
    await page.click(`${pod1} [data-pod-measures="1:y"]`);await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.sensorPlace?.pinpoint?.pod1==='y');
    for(const n of [1,2]){await page.click(`[data-garage="chassis:pinpoint:pod${n}"]`);const z=`#mech-drive-ports [data-module="pinpoint:pod${n}"] [data-pod-z]`;await page.fill(z,String(n+1));await page.press(z,'Tab');await page.waitForTimeout(250);}
    await page.click('[data-garage="chassis:pinpoint:pod1"]');await page.fill(`${pod1} [data-pinpoint-pos="yLeft"]`,'-2');await page.press(`${pod1} [data-pinpoint-pos="yLeft"]`,'Tab');await page.waitForTimeout(250);
    const pod2Before=(await project()).robot.odometry.pinpoint.xOffset;
    await page.click(`${pod1} [data-sense-reset="pod:pinpoint:pod1"]`);await page.waitForFunction(()=>!JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.sensorPlace?.pods?.y);
    {const r=(await project()).robot;assert.equal(r.sensorPlace.pinpoint.pod1,'y','pod 1 is still the Y pod');assert.equal(r.sensorPlace.pods.x.z,3,'pod 2 keeps its height');assert.equal(r.odometry.pinpoint.xOffset,pod2Before,'and its place');assert.notEqual(r.odometry.pinpoint.yLeft,-2,'pod 1 is back where it started');}
    assert.deepEqual(errors,[]);console.log('mechanisms chassis UI: ok');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exit(1);});
