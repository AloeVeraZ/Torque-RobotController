'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Torque Debug starts by itself, in the real app on a stubbed robot: with the Control Hub plugged in it runs in Setup, Calibrate
// and Simulate with nothing pressed, opening Drive stops it, coming back starts it again, and a failed install says what went
// wrong and tries again by itself (a build that failed waits for Try again).
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright node tests/debug-auto-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms)),SERIAL='24677c4269e7e709';
const soon=async(what,fn,ms=10000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn().catch(()=>false))return;await wait(60);}throw Error(`Not within ${ms/1000} s: ${what}`);};
const XML=`<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<Robot type="FirstInspires-FTC">
    <LynxUsbDevice name="Control Hub Portal" serialNumber="(embedded)" parentModuleAddress="173">
        <LynxModule name="Control Hub" port="173">
            <goBILDA5202SeriesMotor name="arm" port="0" />
            <ControlHubImuBHI260AP name="imu" port="0" bus="0" />
        </LynxModule>
    </LynxUsbDevice>
</Robot>
`;
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-debug-auto-')),env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:data,ADB:NO_ROBOT_ADB};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    await app.evaluate(({BrowserWindow})=>{for(const w of BrowserWindow.getAllWindows())w.webContents.setBackgroundThrottling(false);});
    // The robot: g.current says whether its Torque Debug is this one; g.install, what the next installs answer, in turn.
    await app.evaluate(({ipcMain,BrowserWindow},{xml,SERIAL})=>{const g=global;Object.assign(g,{__starts:0,__stops:0,__installs:0,current:true,install:[],hiddenFails:false,visible:false,startedWith:[]});ipcMain.removeHandler('robot-link');ipcMain.handle('robot-link',async(e,action,d)=>{const ok=value=>({ok:true,value}),usb={serial:SERIAL,devices:[],addresses:[],at:1};
      if(action==='detect')return ok({usb:{found:true,serial:SERIAL},wifi:{robot:false}});if(action==='usb-status')return ok({found:true,serial:SERIAL});if(action==='usb-recover')return ok(null);
      if(action==='usb-watch')return ok({seq:1,at:Date.now(),usb:true,devices:[],hub:{serial:SERIAL,state:'device',model:null,vid:'2207',pid:'0011',usb:true},adb:{running:true,devices:[]},status:{found:true,serial:SERIAL},why:'+',drop:null,hubUsb:usb});
      if(action==='hub-usb')return ok(usb);if(action==='hub-usb-drops')return ok([]);if(action==='limelight')return ok({status:null});if(action==='hub-rc-up')return ok(true);
      if(action==='read-usb')return ok({serial:SERIAL,active:{name:'robot'},configurations:['robot'],files:{robot:xml}});if(action==='check')return ok([{name:'Robot Controller app',ok:true,detail:'FTC SDK 12.0'}]);
      if(action==='scan')return ok({portals:[{serial:'(embedded)',modules:[{address:173,parent:true,imu:'BHI260'}],servoHubs:[]}],others:[]});
      // hiddenFails: this robot will not run the hidden copy; main then wants the visible one (visible) and says so in note.
      const NOTE="The robot's software couldn't run Torque Debug hidden, so it shows in the Driver Station's TeleOp list for now.";
      if(action==='debug-current')return ok({current:g.current,opMode:g.current?(g.visible?'TorqueDebug-x':'$Torque$Debug$x$'):null,hidden:!g.visible,...(g.visible?{note:NOTE}:{})});
      if(action==='debug-install'){g.__installs++;const next=g.install.shift();if(next?.error)return {ok:false,error:next.error};if(next?.problem)return ok({built:false,problem:next.problem});g.current=true;return ok({opMode:g.visible?'TorqueDebug-x':'$Torque$Debug$x$',hidden:!g.visible,...(g.visible?{note:NOTE}:{})});}
      if(action==='debug-start'){g.__starts++;g.startedWith.push(d.opMode);if(g.hiddenFails&&/^\$Torque\$/.test(d.opMode||'')){g.visible=true;g.current=false;setTimeout(()=>{for(const w of BrowserWindow.getAllWindows())w.webContents.send('robot-link-debug',{error:"The robot's software couldn't run Torque Debug hidden, so Torque is putting on the copy that shows in the Driver Station's TeleOp list."});},300);}return ok(true);}if(action==='debug-stop'){g.__stops++;return ok(true);}
      if(['debug-send','debug-claim','debug-release','net-log'].includes(action))return ok(true);return {ok:false,error:'not in this test: '+action};});},{xml:XML,SERIAL});
    const G=k=>app.evaluate((_,k)=>global[k],k),set=v=>app.evaluate((_,v)=>Object.assign(global,v),v),run=()=>page.getAttribute('#cal-debug','data-debug-run'),status=()=>page.textContent('#cal-debug [data-debug-status]');
    const to=p=>page.evaluate(p=>window.deck.page(p),p).then(()=>page.waitForFunction(p=>state.page===p,p));
    // Setup, with the hub plugged in: it starts with nothing pressed.
    await to('setup');await soon('it starts in Setup',async()=>await G('__starts')===1&&await run()==='running',20000);
    // Calibrate keeps it: no second start, and no Start live debug anywhere.
    await to('calibrate');await wait(2500);assert.equal(await G('__starts'),1,'still the same run');assert.equal(await run(),'running');
    await page.click('#calibrate-view [data-flow=debug]');assert.equal(await page.locator('[data-debug-start]').count(),0);assert.equal(await page.locator('[data-debug-retry]').isVisible(),false);
    // Drive stops it; coming back to Calibrate starts it again.
    await to('drive');await soon('Drive stops it',async()=>await G('__stops')>=1&&await run()!=='running');await wait(2500);assert.equal(await G('__starts'),1,'nothing starts it in Drive');
    await to('calibrate');await soon('back in Calibrate it starts again',async()=>await G('__starts')===2&&await run()==='running');
    // Simulate runs it too.
    await to('drive');await soon('stopped again',async()=>await run()!=='running');await to('simulation');await soon('it starts in Simulate',async()=>await G('__starts')===3&&await run()==='running');
    // A robot with an older copy whose install fails: it says what went wrong, tries again by itself, and then runs.
    await to('drive');await soon('stopped for the install test',async()=>await run()!=='running');await set({current:false,install:[{error:'The robot did not answer in time.'}]});
    await to('calibrate');await page.click('#calibrate-view [data-flow=debug]');
    await soon('it says what went wrong',async()=>/did not start: The robot did not answer in time\. Torque tries again by itself/.test(await status()));assert.equal(await page.locator('[data-debug-retry]').isVisible(),true,'Try again shows while it waits');
    await soon('it tries again by itself and runs',async()=>await G('__installs')===2&&await run()==='running',15000);assert.equal(await page.locator('[data-debug-retry]').isVisible(),false,'Try again goes once it runs');
    // A build that failed would only fail again: it waits for Try again, which builds and starts it.
    await to('drive');await soon('stopped for the build test',async()=>await run()!=='running');await set({current:false,install:[{problem:'TeamAuto.java does not compile: a semicolon is missing on line 12.'}]});
    await to('calibrate');await page.click('#calibrate-view [data-flow=debug]');
    await soon('it says the build failed',async()=>/semicolon is missing/.test(await status())&&await page.locator('[data-debug-retry]').isVisible());const installs=await G('__installs');
    await wait(7000);assert.equal(await G('__installs'),installs,'no build again by itself');assert.notEqual(await run(),'running');
    await page.click('[data-debug-retry]');await soon('Try again builds and starts it',async()=>await G('__installs')===installs+1&&await run()==='running');
    // Hidden by default: it is started by its system op mode's name.
    assert.match((await G('startedWith')).at(-1),/^\$Torque\$Debug\$/,'started hidden');
    // A robot that will not run it hidden: at once the visible copy goes on and starts, and Calibrate → Debug says why it shows in the Driver Station.
    await to('drive');await soon('stopped for the hidden test',async()=>await run()!=='running');await set({hiddenFails:true});const before=await G('__installs');
    await to('calibrate');await page.click('#calibrate-view [data-flow=debug]');
    await soon('the visible copy goes on and runs',async()=>await G('__installs')===before+1&&(await G('startedWith')).at(-1)==='TorqueDebug-x'&&await run()==='running',8000);
    assert.equal((await page.textContent('#cal-debug [data-debug-fixed]')).trim(),"The robot's software couldn't run Torque Debug hidden, so it shows in the Driver Station's TeleOp list for now.");assert.equal(await page.locator('#cal-debug [data-debug-fixed]').isVisible(),true);
    assert.equal(await page.locator('[data-debug-retry]').isVisible(),false,'nothing to press');
    // Next time it is the visible copy straight away, and the note still says why.
    await to('drive');await soon('stopped again',async()=>await run()!=='running');await to('calibrate');await soon('it starts again',async()=>(await G('startedWith')).at(-1)==='TorqueDebug-x'&&await run()==='running');assert.equal(await G('__installs'),before+1,'not built again');
    assert.match(await page.textContent('#cal-debug [data-debug-fixed]'),/couldn't run Torque Debug hidden/);
    assert.deepEqual(errors,[]);console.log('Debug auto-start: all passed');
  }finally{await app.close();fs.rmSync(data,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
