'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Calibrate → Field camera in the real app with no robot, on the Simulated camera: Off to one side, then Above the middle.
// Each time: all 5 tags are seen, Find the field succeeds with a quality line, and on Watch the tracked robot is within 1 in
// of where the simulated camera drew it. On every entry, at 1280 × 800 and 1024 × 600, the whole field shows, square, with
// the camera's picture beside it and never over it. Pictures of each entry in both themes go to DECK_SHOTS (or the temp folder).
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright [DECK_SHOTS=dir] node tests/field-camera-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-field-camera-')),env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:data,ADB:NO_ROBOT_ADB};delete env.ELECTRON_RUN_AS_NODE;
  const shots=path.join(process.env.DECK_SHOTS||os.tmpdir(),'field-camera');fs.mkdirSync(shots,{recursive:true});
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    const shoot=async name=>{for(const theme of ['light','dark']){await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);await wait(250);await page.screenshot({path:path.join(shots,`${name}-${theme}.png`)});}await page.evaluate(()=>{delete document.documentElement.dataset.theme;});};
    await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');
    // The tool sits before Debug.
    assert.deepEqual(await page.$$eval('#calibrate-view .flow-tools [data-flow]',l=>l.map(b=>b.textContent.replace(/^New/,''))).then(l=>l.slice(0,2)),['Field camera','Debug']);
    await page.click('[data-cal-top=fieldcam]');await page.waitForSelector('#cal-panel-fieldcam:not([hidden]) .fc-rail');
    assert.equal(await page.getAttribute('[data-cal-top=fieldcam]','data-here'),'');
    assert.deepEqual(await page.$$eval('.fc-rail [data-fc-view] b',l=>l.map(b=>b.textContent.replace('✓','').trim())),['Camera','Tags','Find the field','Watch']);
    assert.equal(await page.getAttribute('[data-fc-src=sim]','aria-pressed'),'true','the simulated camera is the default');
    for(const [placement,label] of [['side','Off to one side'],['middle','Above the middle']]){
      await page.click('[data-fc-view=camera]');await page.click(`[data-fc-place=${placement}]`);assert.equal(await page.getAttribute(`[data-fc-place=${placement}]`,'aria-pressed'),'true');
      // All 5 tags seen, outlined in the picture.
      await page.waitForFunction(()=>document.querySelector('[data-fc-camsay]')?.textContent==='Torque sees all 5 tags.',null,{timeout:20000});
      assert.equal(await page.$$eval('.fc-over .fc-out',l=>l.length),5);
      await page.waitForFunction(()=>/frames a second/.test(document.querySelector('[data-fc-fps]')?.textContent||''));
      await wait(2000);const fps=Number((await page.textContent('[data-fc-fps]')).match(/\d+/)[0]);console.log(`${label}: ${fps} frames a second`);
      assert.ok(fps>=4,`reads at least 4 frames a second (${fps})`);
      await shoot(`camera-${placement}`);
      await page.click('[data-fc-view=tags]');
      if(placement==='side')await shoot('tags');
      // Find the field: success, a quality line, the camera drawn over the field.
      await page.click('[data-fc-view=find]');await page.click('[data-fc=find]');
      await page.waitForFunction(()=>!!document.querySelector('.fc-result .fc-quality'),null,{timeout:20000});
      const quality=await page.textContent('.fc-result .fc-quality');console.log(`${label}: ${quality}`);
      assert.match(quality,/^Torque places the robot to within about [\d.]+ in\.$/);
      assert.equal(await page.$$eval('.fc-result .notice.bad',l=>l.length),0,'no problem stopped it');
      assert.equal(await page.locator('.fc-top .fc-camera').count(),1);
      if(placement==='side')assert.ok(await page.locator('.fc-result .notice.warn').count()>=1,'the far corner tags are said to be small');
      await shoot(`find-${placement}`);
      // Watch: the tracked pose against the simulated one, from the same frame.
      await page.click('[data-fc-view=watch]');await page.waitForSelector('.fc-readings .reading');
      await page.waitForFunction(()=>!!document.querySelector('[data-fc-stage]')?.dataset.pose);
      for(let i=0;i<5;i++){const p=JSON.parse(await page.getAttribute('[data-fc-stage]','data-pose'));assert.ok(p.truth,'the simulated pose comes with it');
        const off=Math.hypot(p.x-p.truth.x,p.y-p.truth.y);assert.ok(off<1,`tracked ${p.x},${p.y} vs simulated ${p.truth.x},${p.truth.y}: ${off.toFixed(2)} in`);
        assert.ok(Math.abs(((p.heading-p.truth.heading)%360+540)%360-180)<3,`heading ${p.heading} vs ${p.truth.heading}`);await wait(300);}
      assert.match(await page.textContent('[data-fc-read=x]'),/^\d+\.\d$/);assert.equal(await page.locator('.fc-top [data-fc-robot]:not([hidden])').count(),1);
      await shoot(`watch-${placement}`);
    }
    // Every entry shows the whole field, square and on screen, and the camera's picture (with its frame rate) in its own
    // place, not over the field, with no sideways scrolling.
    assert.equal(await page.locator('[data-fc-swap]').count(),0,'nothing swaps the pictures');
    for(const [width,height] of [[1280,800],[1024,600]]){await page.setViewportSize({width,height});
      for(const v of ['camera','tags','find','watch']){await page.click(`[data-fc-view=${v}]`);await wait(150);
        const g=await page.evaluate(()=>{const r=s=>{const b=document.querySelector(s).getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height};};
          return {field:r('[data-fc-field]'),cam:r('[data-fc-cam]'),fps:r('[data-fc-fps]'),vw:innerWidth,vh:innerHeight,sw:document.scrollingElement.scrollWidth};});
        const at=`${v} at ${width} × ${height}: ${JSON.stringify(g)}`,f=g.field,c=g.cam;
        assert.ok(f.w>=200&&Math.abs(f.w-f.h)<1.5,`the field is square and a fair size, ${at}`);
        for(const b of [f,c])assert.ok(b.l>=0&&b.t>=0&&b.r<=g.vw+.5&&b.b<=g.vh+.5,`fully on screen, ${at}`);
        assert.ok(f.r<=c.l+.5||c.r<=f.l+.5||f.b<=c.t+.5||c.b<=f.t+.5,`the camera's picture does not cover the field, ${at}`);
        assert.ok(c.w>=120,`the camera's picture is big enough to see, ${at}`);
        if(g.fps.w)assert.ok(g.fps.l>=c.l&&g.fps.r<=c.r&&g.fps.t>=c.t&&g.fps.b<=c.b,`the frame rate sits on the camera's picture, ${at}`);
        assert.ok(g.sw<=g.vw,`no sideways scrolling, ${at}`);}
      if(width===1024)await shoot('watch-1024x600');}
    await page.setViewportSize({width:1280,height:800});
    // Saved: the camera, its source and the layout.
    const saved=await page.evaluate(()=>{const p=JSON.parse(localStorage.getItem('deck-simulation-project-v2'));const s=p.setups.find(x=>x.id===p.setupId);return (s?.data||p).calibration?.fieldCamera||p.calibration?.fieldCamera;});
    assert.equal(saved?.camera?.source,'sim:middle');assert.equal(saved.source.placement,'middle');assert.deepEqual(saved.tags.corners.map(c=>c.id),[30,31,32,33]);
    // The app's page keeps Copy, may ask for a camera, and gets nothing else (src/main.cjs's permission handlers).
    const perms=await page.evaluate(async()=>{const q=async n=>{try{return (await navigator.permissions.query({name:n})).state;}catch(e){return 'error: '+e.message;}};
      return {clipboard:await q('clipboard-write'),camera:await q('camera'),microphone:await q('microphone'),geolocation:await q('geolocation'),notifications:await q('notifications')};});
    console.log('Permissions:',JSON.stringify(perms));
    assert.equal(perms.clipboard,'granted');assert.notEqual(perms.camera,'denied');for(const k of ['microphone','geolocation','notifications'])assert.equal(perms[k],'denied',k);
    // After a restart (a reload goes through the saved project's clean-up) the field is still found and Watch tracks at once.
    await page.reload();await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');
    await page.click('[data-cal-top=fieldcam]');await page.waitForSelector('#cal-panel-fieldcam:not([hidden]) .fc-rail');
    assert.match(await page.textContent('[data-fc-view=find]'),/Found/);assert.equal(await page.getAttribute('[data-fc-place=middle]','aria-pressed'),'true');
    await page.click('[data-fc-view=watch]');await page.waitForFunction(()=>!!document.querySelector('[data-fc-stage]')?.dataset.pose,null,{timeout:20000});
    {const p=JSON.parse(await page.getAttribute('[data-fc-stage]','data-pose'));assert.ok(Math.hypot(p.x-p.truth.x,p.y-p.truth.y)<1,'tracks after a restart');}
    // Leaving Calibrate stops it: no more frames are read.
    await page.click('#export-tab');await page.waitForFunction(()=>state.page==='export');
    const before=await page.getAttribute('[data-fc-stage]','data-pose');await wait(800);assert.equal(await page.getAttribute('[data-fc-stage]','data-pose'),before,'nothing runs once Calibrate is left');
    // Export → Autonomous: the tick box is saved with the route.
    await page.click('#export-tab-auto');await page.waitForSelector('[data-at-fieldcam]');await page.check('[data-at-fieldcam]');
    await page.waitForFunction(()=>{const p=JSON.parse(localStorage.getItem('deck-simulation-project-v2'));return p.layouts.find(l=>l.id===p.active)?.fieldCamera===true;});
    await shoot('autonomous-tick');
    assert.deepEqual(errors,[]);console.log('Calibrate → Field camera: all passed');
  }finally{await app.close();fs.rmSync(data,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
