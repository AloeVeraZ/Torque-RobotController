'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Calibrate → Field camera in the real app with no robot, on the Simulated camera: Off to one side and Above the middle on a
// good camera, then an ordinary one, then a poor one. Tag setup asks whether the tags are printed and, for one colour, shows
// the pieces and the steps. Each time: all 5 tags are seen and their roles named, Find the field works out which tag is
// where and tells red from blue by the simulated field's colours with no press, succeeds with a quality line, and on Watch
// the tracked robot (its tag 3 in left and 2 in behind its centre) is within 1 in of where the simulated camera drew it.
// The poor camera says it reads no tags. On every entry, at 1280 × 800, 1920 × 1080 and 1024 × 600, the whole field shows,
// square, and the camera's picture in its own place, never over it, both bigger than before. Pictures of each entry in
// both themes go to DECK_SHOTS (or a field-camera folder in the temp folder).
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright [DECK_SHOTS=dir] node tests/field-camera-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-field-camera-')),env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:data,ADB:NO_ROBOT_ADB};delete env.ELECTRON_RUN_AS_NODE;
  const shots=process.env.DECK_SHOTS||path.join(os.tmpdir(),'field-camera');fs.mkdirSync(shots,{recursive:true});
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
    assert.deepEqual(await page.$$eval('.fc-rail [data-fc-view] b',l=>l.map(b=>b.textContent.replace('✓','').trim())),['Camera','Tag setup','Tag calibration','Find the field','Watch']);
    assert.equal(await page.getAttribute('[data-fc-src=sim]','aria-pressed'),'true','the simulated camera is the default');
    // Tag setup: the question first; No offers the two ways and the print files; One colour shows the five pieces with their
    // tags and the steps; Yes goes on to Tag calibration and is remembered.
    await page.click('[data-fc-view=setup]');
    assert.match(await page.textContent('[data-fc-view=setup]'),/Are your tags printed\?/);
    assert.deepEqual(await page.$$eval('[data-fc-printed]',l=>l.map(b=>[b.textContent,b.getAttribute('aria-pressed')])),[['Yes','false'],['No','false']]);
    assert.equal(await page.locator('[data-fc=make]').count(),0,'nothing to print before the question is answered');
    await page.click('[data-fc-printed=no]');
    assert.deepEqual(await page.$$eval('[data-fc-kind]',l=>l.map(b=>[b.textContent,b.getAttribute('aria-pressed')])),[['Two colours (recommended)','true'],['One colour','false']]);
    assert.equal(await page.textContent('[data-fc=make]'),'Save the print files…');assert.equal(await page.locator('.fc-arts').count(),0);
    await shoot('setup-two');
    await page.click('[data-fc-kind=one]');
    assert.equal(await page.$$eval('.fc-arts figure svg.fc-art',l=>l.length),5,'the five pieces with their tags');
    assert.ok(await page.$$eval('.fc-arts .fc-art-ink rect',l=>l.length)>100,'the tags are drawn cell by cell');
    assert.equal(await page.$$eval('.fc-guide li',l=>l.length),6);assert.match(await page.textContent('.fc-guide'),/100 %.*51\.2 mm across.*grey line.*triangle.*back edge/s);
    assert.match(await page.textContent('[data-fc-pane]'),/One colour is not recommended: paper curls and shines/);
    assert.match(await page.textContent('[data-fc-view=setup]'),/Printing in one colour/);
    await shoot('setup-one');
    await page.click('[data-fc-printed=yes]');
    assert.equal(await page.getAttribute('[data-fc-view=calib]','aria-pressed'),'true','Yes goes straight on to Tag calibration');
    assert.match(await page.textContent('[data-fc-view=setup]'),/Printed/);
    // Tag calibration: the roles as the camera sees them, the robot tag's Left and Forward with its picture, the constants closed.
    await page.waitForFunction(()=>/^Torque sees tag 0 on the robot and tags 1, 2, 3 and 4 round the field\.$/.test(document.querySelector('[data-fc-roles]')?.textContent||''),null,{timeout:30000});
    assert.deepEqual(await page.$$eval('[data-fc-r]',l=>l.map(i=>[i.dataset.fcR,i.value,i.labels[0].textContent])),[['dy','0','Left of the centre (in)'],['dx','0','Forward of the centre (in)']]);
    assert.equal(await page.locator('.fc-fixed[open]').count(),0,'the constants are closed');assert.equal(await page.locator('[data-fc-size]').count(),0,'and locked');
    const markAt=()=>page.$eval('[data-fc-rtmark]',r=>[Number(r.getAttribute('x')),Number(r.getAttribute('y'))]);const mark0=await markAt();
    await page.fill('[data-fc-r=dy]','3');await page.press('[data-fc-r=dy]','Tab');await page.fill('[data-fc-r=dx]','-2');await page.press('[data-fc-r=dx]','Tab');await wait(200);
    const mark1=await markAt();assert.ok(mark1[0]<mark0[0]-5&&mark1[1]>mark0[1]+3,`the tag's mark moves left and back: ${mark0} → ${mark1}`);
    await page.click('.fc-fixed > summary');await page.click('[data-fc=unlock]');assert.equal(await page.locator('[data-fc-size]').count(),1,'Change opens them');
    await page.click('[data-fc=lock]');assert.equal(await page.locator('[data-fc-size]').count(),0);
    await shoot('calib');await page.$eval('.fc-rtagrow',e=>e.scrollIntoView());await shoot('calib-robot-tag');
    // The simulated field's corner tags from red's left are 3, 1, 4 and 2, each turned in its piece; Torque does not know that.
    // Red's left is told by colour; it can also be chosen by hand afterwards (pressed on the field, then on the camera's
    // picture), and the third time Torque keeps what it was told.
    const RED_LEFT=3;
    for(const [placement,quality,again,press] of [['side','good',false,'field'],['middle','good',true,'picture'],['middle','ordinary',false,null]]){
      const label=`${placement}, ${quality}`;
      await page.click('[data-fc-view=camera]');await page.click(`[data-fc-place=${placement}]`);await page.click(`[data-fc-quality=${quality}]`);
      assert.equal(await page.getAttribute(`[data-fc-place=${placement}]`,'aria-pressed'),'true');assert.equal(await page.getAttribute(`[data-fc-quality=${quality}]`,'aria-pressed'),'true');
      // All 5 tags seen, outlined in the picture, with the picture's size beside the frame rate.
      await page.waitForFunction(()=>/^Torque sees all 5 tags\./.test(document.querySelector('[data-fc-camsay]')?.textContent||''),null,{timeout:30000});
      assert.equal(await page.$$eval('.fc-over .fc-out',l=>l.length),5);
      await page.waitForFunction(()=>/frames a second/.test(document.querySelector('[data-fc-fps]')?.textContent||''));
      await wait(2000);const fpsText=await page.textContent('[data-fc-fps]'),fps=Number(fpsText.match(/(\d+) frames a second/)[1]);console.log(`${label}: ${fpsText}`);
      assert.match(fpsText,quality==='good'?/^3840 × 2160, /:/^1920 × 1080, /);
      assert.ok(fps>=(quality==='good'?2:4),`reads enough frames a second (${fps})`);
      if(quality!=='ordinary')await shoot(`camera-${placement}-${quality}`);
      if(quality==='ordinary'){assert.match(await page.textContent('[data-fc-sizesay]'),/pixels across in the picture\. Torque needs about 14 to read/,'an ordinary camera is told its tags are small');await shoot('camera-ordinary');}
      if(again){await page.click('[data-fc-view=calib]');await page.click('[data-fc=renumber]');assert.match(await page.textContent('[data-fc-view=calib]'),/Found with the field/);}
      // Find the field: which tag is where is worked out, and red from blue by the colours along the sides, with no press.
      await page.click('[data-fc-view=find]');await page.click('[data-fc=find]');
      await page.waitForFunction(()=>!!document.querySelector('.fc-result .fc-quality')||!!document.querySelector('[data-fc-red]'),null,{timeout:30000});
      assert.equal(await page.locator('[data-fc-red]').count(),0,'red’s left is told by colour, not asked for');
      const quality_=await page.textContent('.fc-result .fc-quality');console.log(`${label}: ${quality_}`);
      assert.match(quality_,/^Torque places the robot to within about [\d.]+ in\.$/);
      assert.equal(await page.$$eval('.fc-result .notice.bad',l=>l.length),0,'no problem stopped it');
      const told=press?'Torque told red from blue by the colours along the field’s sides.':'You pressed the tag at red’s left.';
      assert.ok((await page.textContent('.fc-result')).includes(`Tag 3 is at red’s left, 1 at red’s right, 4 at blue’s left and 2 at blue’s right. Tag 0 is on the robot. ${told}`),await page.textContent('.fc-result'));
      assert.equal(await page.locator('.fc-top .fc-camera').count(),1);
      if(placement==='side'||quality==='ordinary')assert.ok(await page.locator('.fc-result .notice.warn').count()>=1,'the small tags are said to be small');
      await shoot(`find-${placement}-${quality}`);
      if(press){await page.click('[data-fc=choose-red]');await page.waitForSelector('[data-fc-red]');
        assert.deepEqual(await page.$$eval('[data-fc-red]',l=>l.map(b=>b.textContent)),['Tag 1','Tag 2','Tag 3','Tag 4']);
        if(placement==='side')await shoot('find-choose-red');
        if(press==='field')await page.click(`.fc-top .fc-piece.pick[data-fc-tag="${RED_LEFT}"]`);
        else{await page.waitForSelector(`.fc-over [data-fc-pick="${RED_LEFT}"]`);await page.click(`.fc-over [data-fc-pick="${RED_LEFT}"] polygon`,{force:true});}
        await page.waitForFunction(()=>/You pressed the tag at red’s left\./.test(document.querySelector('.fc-result')?.textContent||''),null,{timeout:30000});
        assert.ok((await page.textContent('.fc-result')).includes('Tag 3 is at red’s left, 1 at red’s right'));}
      if(placement==='side'){await page.click('[data-fc-view=calib]');assert.match(await page.textContent('[data-fc-pane]'),/Tag 3 is at red’s left.*Tag 0 is on the robot\./s);assert.match(await page.textContent('[data-fc-view=calib]'),/Robot tag 0 · corners 3, 1, 4, 2/);await shoot('calib-found');}
      // Watch: the tracked pose against the simulated one, from the same frame.
      await page.click('[data-fc-view=watch]');await page.waitForSelector('.fc-readings .reading');
      await page.waitForFunction(()=>!!document.querySelector('[data-fc-stage]')?.dataset.pose,null,{timeout:20000});
      for(let i=0;i<5;i++){const p=JSON.parse(await page.getAttribute('[data-fc-stage]','data-pose'));assert.ok(p.truth,'the simulated pose comes with it');
        const off=Math.hypot(p.x-p.truth.x,p.y-p.truth.y);assert.ok(off<1,`tracked ${p.x},${p.y} vs simulated ${p.truth.x},${p.truth.y}: ${off.toFixed(2)} in`);
        assert.ok(Math.abs(((p.heading-p.truth.heading)%360+540)%360-180)<3,`heading ${p.heading} vs ${p.truth.heading}`);await wait(400);}
      assert.match(await page.textContent('[data-fc-read=x]'),/^\d+\.\d$/);assert.equal(await page.locator('.fc-top [data-fc-robot]:not([hidden])').count(),1);
      await shoot(`watch-${placement}-${quality}`);
    }
    // A poor camera reads no tags, and says so in a plain sentence.
    await page.click('[data-fc-view=camera]');await page.click('[data-fc-quality=poor]');
    await page.waitForFunction(()=>/^Torque cannot read any tags in this picture\..*at 1280 × 720.*at least \d+ mm/.test(document.querySelector('[data-fc-sizesay]')?.textContent||''),null,{timeout:20000});
    await shoot('camera-poor');
    await page.click('[data-fc-quality=ordinary]');
    // Every entry shows the whole field, square and on screen, and the camera's picture (with its frame rate) in its own
    // place, not over the field or the pane, with no sideways scrolling, both bigger than before this layout (the field was
    // 327 px and 188 px across at 1280 × 800 and 1024 × 600, the picture as wide).
    assert.equal(await page.locator('[data-fc-swap]').count(),0,'nothing swaps the pictures');
    const BEFORE={'1280x800':327,'1024x600':188,'1920x1080':506};
    for(const [width,height] of [[1280,800],[1920,1080],[1024,600]]){await page.setViewportSize({width,height});
      for(const v of ['camera','setup','calib','find','watch']){await page.click(`[data-fc-view=${v}]`);await wait(150);
        const g=await page.evaluate(()=>{const r=s=>{const b=document.querySelector(s).getBoundingClientRect();return {l:b.left,t:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height};};
          return {field:r('[data-fc-field]'),cam:r('[data-fc-cam]'),pane:r('[data-fc-pane]'),fps:r('[data-fc-fps]'),vw:innerWidth,vh:innerHeight,sw:document.scrollingElement.scrollWidth,mode:document.querySelector('.fc').dataset.fcLayout};});
        const at=`${v} at ${width} × ${height}: ${JSON.stringify(g)}`,f=g.field,c=g.cam,p=g.pane,apart=(a,b)=>a.r<=b.l+.5||b.r<=a.l+.5||a.b<=b.t+.5||b.b<=a.t+.5;
        assert.ok(Math.abs(f.w-f.h)<1.5,`the field is square, ${at}`);
        for(const b of [f,c])assert.ok(b.l>=0&&b.t>=0&&b.r<=g.vw+.5&&b.b<=g.vh+.5,`fully on screen, ${at}`);
        assert.ok(apart(f,c),`the camera's picture does not cover the field, ${at}`);assert.ok(apart(p,c)&&apart(p,f),`nor the pane, ${at}`);
        const was=BEFORE[`${width}x${height}`];assert.ok(f.w>was*1.15&&c.w>was*1.15,`both are bigger than before (${was} px), ${at}`);
        if(g.fps.w)assert.ok(g.fps.l>=c.l&&g.fps.r<=c.r&&g.fps.t>=c.t&&g.fps.b<=c.b,`the frame rate sits on the camera's picture, ${at}`);
        assert.ok(g.sw<=g.vw,`no sideways scrolling, ${at}`);
        if(v==='camera')console.log(`${width} × ${height}: ${g.mode}, field ${Math.round(f.w)} px, picture ${Math.round(c.w)} × ${Math.round(c.h)} px, pane ${Math.round(p.w)} × ${Math.round(p.h)} px`);
        if(width===1920)await page.screenshot({path:path.join(shots,`${v}-1920x1080.png`)});}
      if(width===1024)await shoot('watch-1024x600');}
    await page.setViewportSize({width:1280,height:800});
    // Saved: the camera, its source and the layout.
    const saved=await page.evaluate(()=>{const p=JSON.parse(localStorage.getItem('deck-simulation-project-v2'));const s=p.setups.find(x=>x.id===p.setupId);return (s?.data||p).calibration?.fieldCamera||p.calibration?.fieldCamera;});
    assert.equal(saved?.camera?.source,'sim:middle:ordinary');assert.equal(saved.source.placement,'middle');assert.deepEqual(saved.tags.corners.ids,[3,1,4,2]);
    assert.equal(saved.tags.corners.how,'press');assert.equal(saved.tags.robot.id,0);assert.deepEqual([saved.tags.robot.dy,saved.tags.robot.dx],[3,-2]);assert.equal(saved.setup.printed,true);
    // The app's page keeps Copy, may ask for a camera, and gets nothing else (src/main.cjs's permission handlers).
    const perms=await page.evaluate(async()=>{const q=async n=>{try{return (await navigator.permissions.query({name:n})).state;}catch(e){return 'error: '+e.message;}};
      return {clipboard:await q('clipboard-write'),camera:await q('camera'),microphone:await q('microphone'),geolocation:await q('geolocation'),notifications:await q('notifications')};});
    console.log('Permissions:',JSON.stringify(perms));
    assert.equal(perms.clipboard,'granted');assert.notEqual(perms.camera,'denied');for(const k of ['microphone','geolocation','notifications'])assert.equal(perms[k],'denied',k);
    // After a restart (a reload goes through the saved project's clean-up) the field is still found and Watch tracks at once.
    await page.reload();await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');
    await page.click('[data-cal-top=fieldcam]');await page.waitForSelector('#cal-panel-fieldcam:not([hidden]) .fc-rail');
    assert.match(await page.textContent('[data-fc-view=find]'),/Found/);assert.equal(await page.getAttribute('[data-fc-place=middle]','aria-pressed'),'true');
    assert.match(await page.textContent('[data-fc-view=setup]'),/Printed/);assert.match(await page.textContent('[data-fc-view=calib]'),/Robot tag 0 · corners 3, 1, 4, 2/);
    {const back=await page.evaluate(()=>{const p=JSON.parse(localStorage.getItem('deck-simulation-project-v2'));const s=p.setups.find(x=>x.id===p.setupId);return (s?.data||p).calibration?.fieldCamera||p.calibration?.fieldCamera;});
      assert.deepEqual([back.setup.printed,back.tags.corners.how,back.tags.robot.id,back.tags.robot.dy,back.tags.robot.dx,back.make.robot],[true,'press',0,3,-2,0],'kept through the restart');}
    await page.click('[data-fc-view=calib]');assert.deepEqual(await page.$$eval('[data-fc-r]',l=>l.map(i=>i.value)),['3','-2']);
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
