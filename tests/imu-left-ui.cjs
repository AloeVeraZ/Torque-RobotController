'use strict';
// Calibrate → Electronics' left turn by hand, in the real app, on a stubbed robot with three heading sensors: the Control Hub's
// IMU, an Expansion Hub's IMU and a Pinpoint. Each has its own step: the robot from behind turning to its left, one sentence,
// and the button that opens the pop-up. The pop-up turns the same picture (a still one, turned partway, under reduced motion),
// reads the turn live, and keeps it on Done. Tiles are picked by data-elec-pick only.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright node tests/imu-left-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms)),SERIAL='24677c4269e7e709';
const soon=async(what,fn,ms=10000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn().catch(()=>false))return;await wait(60);}throw Error(`Not within ${ms/1000} s: ${what}`);};
const XML=`<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<Robot type="FirstInspires-FTC">
    <LynxUsbDevice name="Control Hub Portal" serialNumber="(embedded)" parentModuleAddress="173">
        <LynxModule name="Expansion Hub 2" port="2">
            <LynxEmbeddedIMU name="imu2" port="0" bus="0" />
        </LynxModule>
        <LynxModule name="Control Hub" port="173">
            <goBILDA5202SeriesMotor name="leftFront" port="0" />
            <goBILDA5202SeriesMotor name="leftBack" port="1" />
            <goBILDA5202SeriesMotor name="rightFront" port="2" />
            <goBILDA5202SeriesMotor name="rightBack" port="3" />
            <ControlHubImuBHI260AP name="imu" port="0" bus="0" />
            <goBILDAPinpoint name="pinpoint" port="0" bus="1" />
        </LynxModule>
    </LynxUsbDevice>
</Robot>
`;
const MOTORS=['leftFront','leftBack','rightFront','rightBack'],I2C=[{n:'imu',k:'imu',h:173,b:0,a:40},{n:'imu2',k:'imu',h:2,b:0,a:40},{n:'pinpoint',k:'pinpoint',h:173,b:1,a:49}];
const MAN={deck:'debug',version:1,motors:MOTORS,servos:[],crservos:[],digital:[],touch:[],cameras:[],lights:[],analog:[],i2c:I2C,hubs:[{n:'Control Hub',address:173,parent:true},{n:'Expansion Hub 2',address:2}]};
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-imu-left-')),env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:data,ADB:'C:\\Windows\\System32\\where.exe'};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});let run=true;
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    await app.evaluate(({BrowserWindow})=>{for(const w of BrowserWindow.getAllWindows())w.webContents.setBackgroundThrottling(false);});
    await app.evaluate(({ipcMain},{xml,SERIAL})=>{const g=global;g.__sent=[];ipcMain.removeHandler('robot-link');ipcMain.handle('robot-link',async(e,action,d)=>{const ok=value=>({ok:true,value}),usb={serial:SERIAL,devices:[],addresses:[],at:1};
      if(action==='detect')return ok({usb:{found:true,serial:SERIAL},wifi:{robot:false}});if(action==='usb-status')return ok({found:true,serial:SERIAL});if(action==='usb-recover')return ok(null);
      if(action==='usb-watch')return ok({seq:1,at:Date.now(),usb:true,devices:[],hub:{serial:SERIAL,state:'device',model:null,vid:'2207',pid:'0011',usb:true},adb:{running:true,devices:[]},status:{found:true,serial:SERIAL},why:'+',drop:null,hubUsb:usb});
      if(action==='hub-usb')return ok(usb);if(action==='hub-usb-drops')return ok([]);if(action==='limelight')return ok({status:null});if(action==='hub-rc-up')return ok(true);
      if(action==='read-usb')return ok({serial:SERIAL,active:{name:'robot'},configurations:['robot'],files:{robot:xml}});if(action==='check')return ok([{name:'Robot Controller app',ok:true,detail:'FTC SDK 12.0'}]);
      if(action==='scan')return ok({portals:[{serial:'(embedded)',modules:[{address:173,parent:true,imu:'BHI260'},{address:2,parent:false,imu:'BNO055'}],servoHubs:[]}],others:[]});
      if(action==='send')return ok({built:true,seconds:9,log:'',errors:[]});if(action==='onbot-read')return ok(null);
      if(action==='debug-send'){g.__sent.push(d.line);return ok(true);}if(action==='debug-install')return ok({opMode:'TorqueDebug-x'});if(action==='debug-current')return ok({current:true,opMode:'TorqueDebug-x'});
      if(action==='debug-start'){g.__starts=(g.__starts||0)+1;return ok(true);}if(action==='debug-stop'||action==='debug-claim')return ok(true);return {ok:false,error:'not in this test: '+action};});},{xml:XML,SERIAL});
    await page.evaluate(()=>window.deck.page('setup'));await page.waitForFunction(()=>state.page==='setup');await page.waitForFunction(()=>document.querySelectorAll('#rs-configs .rs-config:has([data-cfg=edit])').length===1);await wait(800);
    await page.evaluate(()=>window.deck.page('calibrate'));await page.waitForFunction(()=>state.page==='calibrate');await page.click('#calibrate-view [data-flow=electronics]');
    await soon('Calibrate opens',async()=>await page.locator('#cal-gate').isHidden());await soon('Torque Debug started by Calibrate',async()=>(await app.evaluate(()=>global.__starts||0))>0,20000);
    await page.click('#calibrate-view [data-flow=debug]');await soon('the gate opens',()=>page.locator('#cal-gate').isHidden());
    const send=m=>app.evaluate(({BrowserWindow},x)=>{for(const w of BrowserWindow.getAllWindows())w.webContents.send('robot-link-debug',x);},m);
    await soon('live debug starts by itself over the cable',async()=>/Stop live debug/.test(await page.textContent('[data-debug-start]')));
    await send({manifest:MAN});await page.waitForSelector('#cal-debug [data-port="motor:leftFront"]');
    // The robot stands still until a test turns it: rate (°/s, a turn to the left positive) turns every heading sensor at once,
    // each reading it its own way (the IMUs a yaw and a rate about Z, the Pinpoint a heading).
    let t=0,heading=0,rate=0,pods=0;
    (async()=>{while(run){await app.evaluate(()=>global.__sent.splice(0)).catch(()=>[]);heading+=rate*.04;
      const imu={yaw:heading,pitch:0,roll:0,wx:0,wy:0,wz:rate},pin={x:0,y:0,h:heading,ex:pods,ey:pods};
      await send({frame:{t:t+=40,loop:6,v:13,m:MOTORS.map(()=>[0,0,0,0,0]),s:[],c:[],d:[],touch:[],l:[],a:[],i:[{age:10,v:imu},{age:10,v:{...imu}},{age:10,v:pin}],on:[1,1,1],b:[]}}).catch(()=>{});await wait(40);}})();
    await soon('frames drawn',async()=>/robot clock/.test(await page.textContent('[data-debug-stats]')));
    await page.click('#cal-tab-electronics');await page.waitForSelector('#cal-links [data-elec-pick]');
    const pick=name=>page.click(`[data-elec-pick="${name}"]`);
    for(const name of ['imu','imu2','pinpoint'])assert.equal(await page.locator(`[data-elec-pick="${name}"]`).count(),1,`a tile for ${name}`);
    // Under IMUs, in order: the Control Hub's, the Expansion Hub's, then the Pinpoint, each by where it is. The one the robot turns by
    // says so on its tile, and every other one's step names it.
    const imus=await page.$$eval('#cal-links .cal-elec-list>h3',hs=>{const h=hs.find(x=>x.textContent==='IMUs');return [...h.nextElementSibling.querySelectorAll('[data-elec-pick]')].map(b=>[b.dataset.elecPick,b.querySelector('b').textContent.replace('✓','').trim(),b.querySelector('small').textContent]);});
    assert.deepEqual(imus.map(x=>x.slice(0,2)),[['imu','Control Hub IMU'],['imu2','Expansion Hub IMU'],['pinpoint','Pinpoint']]);
    const by=imus.filter(x=>/ · the robot’s heading/.test(x[2]));assert.equal(by.length,1,'one heading the robot turns by: '+JSON.stringify(imus));
    for(const [name,title] of imus){await pick(name);const said=(await page.textContent(`[data-elec-device="${name}"] [data-elec-left-by]`)).trim(),what=name==='pinpoint'?'Pinpoint':'IMU';
      assert.equal(said,name===by[0][0]?`The robot turns by this ${what}.`:`The robot turns by the ${by[0][1]}, not this ${what}.`);
      if(name!=='pinpoint')assert.equal((await page.textContent(`[data-elec-device="${name}"] .cal-hub-head h3`)).trim(),title,'its title heads its step');}
    const animations=sel=>page.evaluate(s=>{const e=document.querySelector(s);return e?e.getAnimations().map(a=>({name:a.animationName,state:a.playState,iterations:a.effect?.getComputedTiming().iterations})):null;},sel);
    const transform=sel=>page.evaluate(s=>getComputedStyle(document.querySelector(s)).transform,sel);
    const kept=()=>page.evaluate(()=>(JSON.parse(localStorage.getItem('deck-simulation-project-v2')).calibration?.electronics?.left||[]).map(x=>x.name).sort());
    // The Pinpoint the robot turns by has pods: rolling them is not enough, it is done once it is turned left too.
    const ticked=name=>page.textContent(`[data-elec-pick="${name}"] b`).then(t=>t.includes('✓'));
    await pick('pinpoint');await page.click('[data-elec-device="pinpoint"] [data-elec-hand]');await page.waitForSelector('[data-elec-ready="1"]');
    pods=400;await soon('the pods are seen rolling',async()=>await page.locator('[data-elec-device="pinpoint"] [data-hand-row]').count()>0,15000);
    assert.equal(await ticked('pinpoint'),false,'pods rolled, not turned left: the Pinpoint the robot turns by is not done');
    for(const [i,name] of ['imu','imu2','pinpoint'].entries()){
      const reduced=i===1;await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
      await pick(name);const pane=`[data-elec-device="${name}"]`;await page.waitForSelector(`${pane} [data-elec-left]`);
      // The step: the picture turning to its left with the way drawn on the floor, one sentence, the button. Nothing that explains IMU tuning.
      assert.equal(await page.locator(`${pane} .robot-photo[data-turn=left] img[src$="robot-back.avif"]`).count(),1,`${name}: the robot from behind`);
      assert.equal(await page.locator(`${pane} .robot-photo .robot-photo-floor`).count(),1,`${name}: the way it turns, on the floor`);
      assert.equal((await page.textContent(`${pane} [data-elec-left-hint]`)).trim(),'Stand behind the robot and turn it to its left by hand, about a quarter turn.');
      assert.equal((await page.textContent(`${pane} [data-elec-left]`)).trim(),'Turn it left');
      assert.doesNotMatch(await page.textContent(pane),/IMU tuning uses it|Nothing turns the IMU/,`${name}: no explaining`);
      if(name==='pinpoint')assert.match(await page.textContent(pane),/Which way is left/,'a Pinpoint with pods: only its left turn is this part');
      const paneAnim=await animations(`${pane} .robot-photo-body`);
      if(reduced){assert.deepEqual(paneAnim,[],'reduced motion: a still picture');assert.notEqual(await transform(`${pane} .robot-photo-body`),'none','turned partway');}
      else assert.ok(paneAnim.some(a=>a.name==='robot-turn-left'&&a.state==='running'&&a.iterations===Infinity),`${name}: the picture turns, again and again (${JSON.stringify(paneAnim)})`);
      // The pop-up: title, the sentence, the picture, the live turn, Done and Cancel.
      await page.click(`${pane} [data-elec-left]`);await page.waitForSelector('dialog.cal-left-dialog[open]');const dlg='dialog.cal-left-dialog';
      assert.equal((await page.textContent('#cal-left-title')).trim(),'Turn the robot to its left');
      assert.equal((await page.textContent(`${dlg} p`)).trim(),'Stand behind the robot and turn it to its left by hand, about a quarter turn, then press Done.');
      assert.equal(await page.locator(`${dlg} .robot-photo[data-turn=left]`).count(),1,'the turning picture in the pop-up');
      assert.match(await page.getAttribute(`${dlg} [data-left-turned]`,'class'),/\breading\b/,'the turn in the display face');
      assert.deepEqual(await page.$$eval(`${dlg} [data-left-buttons] button`,l=>l.map(b=>b.textContent.trim())),['Done','Cancel']);
      const dlgAnim=await animations(`${dlg} .robot-photo-body`);
      if(reduced){assert.deepEqual(dlgAnim,[],'reduced motion: still in the pop-up too');assert.notEqual(await transform(`${dlg} .robot-photo-body`),'none');}
      else assert.ok(dlgAnim.some(a=>a.name==='robot-turn-left'&&a.state==='running'),`${name}: the pop-up's picture turns`);
      const box=await page.locator(`${dlg} .robot-photo`).boundingBox(),win=await page.locator(dlg).boundingBox();
      assert.ok(box.width<=win.width&&box.height<win.height*.6,`the picture does not take over the pop-up (${JSON.stringify(box)} in ${JSON.stringify(win)})`);
      assert.equal(await page.$eval(dlg,d=>d.scrollHeight<=d.clientHeight+1),true,'the pop-up does not scroll');
      // Done before turning keeps it open; a turn to the left is read live and kept.
      await page.click(`${dlg} [data-left=done]`);assert.match(await page.textContent(`${dlg} [data-left-said]`),/hardly changed|No reading/);
      rate=60;await soon(`${name} turned`,async()=>+(await page.textContent(`${dlg} [data-left-turned]`))>=45,15000);rate=0;await wait(300);
      await page.click(`${dlg} [data-left=done]`);await soon('the pop-up closes',async()=>await page.locator(dlg).count()===0);
      await soon(`${name} kept`,async()=>(await kept()).includes(name));
      await page.waitForSelector(`${pane} [data-elec-left-said]`);
      assert.match(await page.textContent(`${pane} [data-elec-left-said]`),/^Torque knows which way is left on this (IMU|Pinpoint)\.$/,`${name}: one short line of what it found`);
      assert.equal((await page.textContent(`${pane} [data-elec-left]`)).trim(),'Turn it left again');
      // Cancel and Esc keep nothing new and close it.
      await page.click(`${pane} [data-elec-left]`);await page.waitForSelector(`${dlg}[open]`);await page.keyboard.press('Escape');await soon('Esc closes it',async()=>await page.locator(dlg).count()===0);
    }
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.deepEqual(await kept(),['imu','imu2','pinpoint'],'each heading sensor keeps its own turn');
    assert.equal(await ticked('pinpoint'),true,'pods rolled and turned left: done');
    assert.deepEqual(errors,[]);console.log('imu-left-ui: ok');
  }finally{run=false;await app.close().catch(()=>{});}
})().catch(e=>{console.error(e);process.exit(1);});
