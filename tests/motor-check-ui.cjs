'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Setup → Configure's and Setup → Debug's motor check on a Control Hub that is only this test's: the robot-link answers and
// Torque Debug's lines are played here, with each motor's current and encoder following the power Torque sends it.
// The robot: left (port 0) and right (port 1) have their encoder cables crossed, arm (port 2) is wired right but stiff (it
// turns only above 60 %), and lift (port 3) has no power cable, its encoder cable still in.
//  A. With no robot, Check motors is off and says to connect first.
//  B. With a robot, Configure's Check motors is the quiet presence check: each motor gets 5 % for a moment, one at a time,
//     each ended with X, with no warning and no encoder list. left, right and arm are Plugged in, lift has nothing on its port.
//     Afterwards Torque Debug gives way again to what Setup asks of the robot (debug-release).
//  C. The results stay while the configuration is the same; an unsaved change turns the check off until Save.
//  D. Setup → Debug: Check cables at the power the person sets (50 % at first, at most 85 %), warned once; the stiff arm is
//     offered Try again at 80 %, and only that press sends 80 %. Check motors at 30 % finds the crossed encoders. Nothing in
//     Setup changes.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright node tests/motor-check-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms));
const soon=async(what,fn,ms=15000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn().catch(()=>false))return;await wait(100);}throw Error(`Not within ${ms/1000} s: ${what}`);};
const XML=`<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>\n<Robot type="FirstInspires-FTC">\n    <LynxUsbDevice name="Control Hub Portal" serialNumber="(embedded)" parentModuleAddress="173">\n        <LynxModule name="Control Hub" port="173">\n            <goBILDA5202SeriesMotor name="left" port="0" />\n            <goBILDA5202SeriesMotor name="right" port="1" />\n            <goBILDA5202SeriesMotor name="arm" port="2" />\n            <goBILDA5202SeriesMotor name="lift" port="3" />\n        </LynxModule>\n    </LynxUsbDevice>\n</Robot>\n`;
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-motor-check-')),env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:data,ADB:NO_ROBOT_ADB};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[],dialogs=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.stack||e.message));
    page.on('dialog',d=>{dialogs.push(d.message());void d.accept();});
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    await app.evaluate(({BrowserWindow})=>{for(const w of BrowserWindow.getAllWindows())w.webContents.setBackgroundThrottling(false);});
    // The robot: unplugged until __plugged. Torque Debug's lines are recorded, and once it starts it sends its manifest and a frame
    // every 20 ms, reading one motor's current each 10 ms loop. A powered motor's encoder counts about 600 ticks a second at 20 %
    // into the port its encoder cable is in, and coasts to a stop.
    await app.evaluate(({ipcMain,BrowserWindow},{SERIAL,xml})=>{const g=global,usb={serial:SERIAL,devices:[],addresses:[],at:1};g.__sent=[];g.__power={left:0,right:0,arm:0,lift:0};g.__at=0;
      const toAll=m=>{for(const w of BrowserWindow.getAllWindows())w.webContents.send('robot-link-debug',m);};
      const startDebug=()=>{if(g.__debug)return;const names=['left','right','arm','lift'],powered={left:1,right:1,arm:1,lift:0},encIn={left:'right',right:'left',arm:'arm',lift:'lift'},amps=names.map(()=>NaN),reads=names.map(()=>0),speed=names.map(()=>0),pos=names.map(()=>0);let turn=0,t=0;
        setTimeout(()=>{toAll({manifest:{deck:'debug',version:1,motors:names,servos:[],crservos:[],digital:[],touch:[],cameras:[],analog:[],i2c:[],hubs:[{n:'Control Hub',address:173,parent:true}]}});
          g.__debug=setInterval(()=>{for(let k=0;k<2;k++){if(Date.now()-g.__at>300)for(const n of names)g.__power[n]=0;const m=turn++%names.length;amps[m]=powered[names[m]]?Math.abs(g.__power[names[m]])*1.2+.003:.002;reads[m]++;}
            const stiff={arm:.6};names.forEach((n,i)=>{const p=g.__power[n],b=stiff[n]||0;speed[i]+=((powered[n]?Math.sign(p)*Math.max(0,Math.abs(p)-b)*3000:0)-speed[i])*.25;pos[names.indexOf(encIn[n])]+=speed[i]*.02;});
            toAll({frame:{t:t+=20,loop:10,v:12.6,m:names.map((n,i)=>[Math.round(pos[i]),0,g.__power[n],amps[i],0,reads[i]]),s:[],c:[],d:[],touch:[],a:[],i:[],on:[],b:[]}});},20);},300);};
      ipcMain.removeHandler('robot-link');ipcMain.handle('robot-link',async(e,action,arg)=>{const ok=value=>({ok:true,value});if(!g.__plugged&&['detect','usb-status'].includes(action))return ok(action==='detect'?{usb:{found:false,message:'Not plugged in.'},wifi:{robot:false}}:{found:false});if(!g.__plugged)return {ok:false,error:'not plugged in'};
        if(action==='detect')return ok({usb:{found:true,serial:SERIAL},wifi:{robot:false}});if(action==='usb-status')return ok({found:true,serial:SERIAL});if(action==='usb-recover')return ok(null);
        if(action==='usb-watch')return ok({seq:1,at:Date.now(),usb:true,devices:[],hub:{serial:SERIAL,state:'device',model:null,vid:'2207',pid:'0011',usb:true},adb:{running:true,devices:[]},status:{found:true,serial:SERIAL},why:'+',drop:null,hubUsb:usb});
        if(action==='hub-usb')return ok(usb);if(action==='hub-usb-drops')return ok([]);if(action==='limelight')return ok({status:null});if(action==='hub-rc-up')return ok(true);
        if(action==='read-usb')return ok({serial:SERIAL,active:{name:'robot'},configurations:['robot'],files:{robot:xml}});if(action==='check')return ok([{name:'Robot Controller app',ok:true,detail:'FTC SDK 12.0'}]);
        if(action==='scan')return ok({portals:[{serial:'(embedded)',modules:[{address:173,parent:true}],servoHubs:[]}],others:[]});
        if(action==='debug-current')return ok({current:true,opMode:'TorqueDebug-x'});
        if(action==='debug-start'){startDebug();return ok(true);}
        if(action==='debug-send'){const line=arg?.line||'';g.__sent.push(line);const [c,n,v]=line.split('\t');if(c==='M'&&n in g.__power){g.__power[n]=+v;g.__at=Date.now();}if(c==='X')for(const k of Object.keys(g.__power))g.__power[k]=0;
          if(Object.values(g.__power).filter(Boolean).length>1)g.__twoAtOnce=true;return ok(true);}
        if(['debug-stop','debug-claim','debug-release'].includes(action)){g.__claim=action==='debug-claim'?true:action==='debug-release'?false:g.__claim;return ok(true);}return {ok:false,error:'not in this test: '+action};});},{SERIAL:'24677c4269e7e709',xml:XML});
    const cfg='#rs-step-configure',flow=step=>page.click(`#setup-view .setup-flow [data-flow="${step}"]`);
    const motors=async()=>{if(await page.locator(`${cfg} [data-ce-back]`).count())await page.click(`${cfg} [data-ce-back]`);await page.click(`${cfg} [data-ce-hub="0"]`);await page.click(`${cfg} [data-ce-family="motor"]`);};
    // A. No robot: the sample configuration, and Check motors is off with the words to connect first.
    await page.evaluate(()=>window.deck.page('setup'));await page.waitForFunction(()=>state.page==='setup');await flow('configure');await page.waitForSelector(`${cfg} [data-ce-family="motor"]`);await motors();
    await page.waitForSelector(`${cfg} [data-ce-motors-check]`);assert.equal(await page.isDisabled(`${cfg} [data-ce-motors-check]`),true,'off with no robot');
    assert.match(await page.textContent(`${cfg} .ce-check-bar .hint`),/^Connect to the robot first/);
    // B. The robot answers. Its own configuration opens, with left and right.
    await app.evaluate(()=>{global.__plugged=true;});
    await soon('the robot’s configuration in Configure',async()=>(await page.textContent(`${cfg} .ce-bar`)).includes('robot')&&await page.locator(`${cfg} [data-ce-hub]`).count()>0);
    await motors();await soon('Check motors on',async()=>!(await page.isDisabled(`${cfg} [data-ce-motors-check]`)));
    // Configure only asks whether a motor is there: 5 % for a moment, current only, no warning, no encoder list.
    assert.equal(await page.textContent(`${cfg} .ce-check-bar .hint`),'Check motors gives each motor a tiny bit of power, one at a time, to see that it is connected.');
    await page.click(`${cfg} [data-ce-motors-check]`);
    await soon('every motor checked',async()=>{const t=await page.$$eval(`${cfg} .ce-check-result`,l=>l.map(x=>x.textContent));return t.length===4&&t.every(x=>x&&x!=='Checking…');},60000);
    const said=await page.$$eval(`${cfg} .ce-check-result`,l=>l.map(x=>x.textContent));
    assert.deepEqual(said,['Plugged in','Plugged in','Plugged in','Nothing on this port. Check its power cable.']);
    assert.equal(await page.locator(`${cfg} [data-ce-pairs]`).count(),0,'no encoder list in Configure');assert.equal(dialogs.length,0,'nothing to warn about');
    const {sent,two}=await app.evaluate(()=>({sent:global.__sent,two:!!global.__twoAtOnce}));const pulses=sent.filter(l=>/^M\t/.test(l));
    assert.equal(two,false,'one motor at a time');assert.ok(pulses.length>=8&&pulses.every(l=>[0,.05].includes(+l.split('\t')[2])),`5 % only: ${pulses.slice(0,3)}`);
    for(const n of ['left','right','arm','lift']){const i=sent.lastIndexOf(`M\t${n}\t0`);assert.ok(i>=0,`${n} is stopped`);assert.equal(sent[i+1],'X',`X after ${n}`);}
    assert.deepEqual(await page.$$eval(`${cfg} .ce-check-result`,l=>l.map(x=>x.dataset.state)),['ok','ok','ok','fix']);
    await page.screenshot({path:path.join(root,'test-results','motor-check.png')}).catch(()=>{});
    await soon('Torque Debug given back to Setup',async()=>await app.evaluate(()=>global.__claim)===false,3000);
    const fault=page.locator('dialog[open][data-debug-prompt="lift"]');
    assert.match(await fault.innerText(),/Check the motor lift/);await fault.getByRole('button',{name:'Close',exact:true}).click();
    // C. Away and back: still there. A new name is a change to save: the check is off until Save, and that motor's result goes.
    await motors();assert.equal(await page.textContent(`${cfg} .ce-check-result`),'Plugged in');
    await page.fill(`${cfg} #ce-name-0`,'drive');await page.press(`${cfg} #ce-name-0`,'Tab');await soon('the check waits for Save',()=>page.isDisabled(`${cfg} [data-ce-motors-check]`));
    assert.match(await page.textContent(`${cfg} .ce-check-bar .hint`),/^Save first/);assert.equal(await page.textContent(`${cfg} .ce-check-result`),'','drive has not been checked');
    // D. Setup → Debug: Check cables, at the power the person sets. It warns once, never raises the power by itself, and offers
    // Try again at 80 % for the stiff arm; only that press sends 80 %. Nothing in Setup changes.
    // What Torque keeps, less Debug's own note of which encoders it has seen count (the motors turn here first, since Configure's
    // check no longer turns them).
    const kept=()=>JSON.stringify(Object.entries(localStorage).filter(([k])=>k!=='torque-debug-sensing').sort()),before=await page.evaluate(kept);await app.evaluate(()=>{global.__sent=[];});
    if(!await page.locator('#rs-tool-debug').isVisible())await page.click('#setup-tools-toggle');await flow('debug');const box=n=>page.locator(`#cal-debug [data-port="motor:${n}"]`);await soon('Debug shows the motors',()=>box('arm').isVisible());
    await soon('Check cables on',async()=>!(await box('arm').locator('[data-cable-one]').isDisabled()));
    assert.equal(await page.inputValue('#cal-debug [data-cable-power]'),'50','50 % at first');
    await box('arm').locator('[data-cable-one]').click();await soon('arm checked',async()=>/^Runs, but no encoder moved/.test(await box('arm').locator('[data-cable-text]').textContent()),20000);
    assert.equal(dialogs.length,1,'Debug asks once');const retry=box('arm').locator('[data-cable-retry]');assert.equal(await retry.isVisible(),true,'Try again at 80 % is offered');
    assert.equal(await retry.textContent(),'Try again at 80 %');
    {const s=await app.evaluate(()=>global.__sent);assert.ok(s.filter(l=>/^M\t/.test(l)).every(l=>+l.split('\t')[2]<=.5),'50 % until the press');}
    const STIFF='Working at 80 %, but it did not turn at 50 %. Encoder on its own port. Check its wheel for rubbing, a tight bevel gear or a bent shaft.';
    await retry.click();await soon('arm checked at 80 %',async()=>(await box('arm').locator('[data-cable-text]').textContent())===STIFF,20000);
    assert.equal(await box('arm').locator('[data-cable-text]').getAttribute('data-state'),'fix');assert.equal(await retry.isVisible(),false,'not offered again');assert.equal(dialogs.length,1);
    {const s=await app.evaluate(()=>global.__sent);assert.ok(s.includes('M\tarm\t0.800'));const i=s.lastIndexOf('M\tarm\t0');assert.equal(s[i+1],'X');}
    // The person's own power: 30 % for every motor on the hub.
    await app.evaluate(()=>{global.__sent=[];});await page.fill('#cal-debug [data-cable-power]','30');await page.press('#cal-debug [data-cable-power]','Tab');
    await page.click('#cal-debug [data-cable-all]');await soon('every motor checked in Debug',async()=>(await page.$$eval('#cal-debug [data-cable-text]',l=>l.map(x=>x.textContent))).every(x=>x&&x!=='Checking…'),60000);
    const dsaid=Object.fromEntries(await page.$$eval('#cal-debug [data-cable-text]',l=>l.map(x=>[x.dataset.cableText,x.textContent])));
    assert.match(dsaid.left,/plugged into port 1 \(right\)/);assert.match(dsaid.right,/plugged into port 0 \(left\)/);assert.equal(dsaid.lift,'Draws no current: check its power cable and port');
    assert.match(dsaid.arm,/^Runs, but no encoder moved/,'the stiff arm does not turn at 30 %');assert.equal(await retry.isVisible(),true);
    assert.match(await page.textContent('#cal-debug [data-cable-pairs]'),/Swap the encoder cables in port 0 and port 1/);
    {const sent=await app.evaluate(()=>global.__sent),pulses=sent.filter(l=>/^M\t/.test(l));assert.ok(pulses.length&&pulses.every(l=>[0,.3].includes(Math.abs(+l.split('\t')[2]))),`30 % only: ${pulses.slice(0,4)}`);assert.equal(await app.evaluate(()=>!!global.__twoAtOnce),false);
      for(const n of ['left','right','arm','lift']){const i=sent.lastIndexOf(`M\t${n}\t0`);assert.ok(i>=0);assert.equal(sent[i+1],'X',`X after ${n} in Debug`);}}
    // Never above 85 %, whatever is typed.
    await page.fill('#cal-debug [data-cable-power]','100');await page.press('#cal-debug [data-cable-power]','Tab');assert.equal(await page.inputValue('#cal-debug [data-cable-power]'),'85');
    assert.equal(await page.evaluate(kept),before,'Debug changed nothing that Torque keeps');
    await page.screenshot({path:path.join(root,'test-results','motor-check-debug.png')}).catch(()=>{});
    assert.deepEqual(errors,[]);console.log('Configure and Debug, motor check: all passed');
  }finally{await app.close().catch(()=>{});fs.rmSync(data,{recursive:true,force:true});}
})().catch(e=>{console.error(String(e.stack||e).slice(0,2400));process.exit(1);});
