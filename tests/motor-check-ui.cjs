'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
// Setup → Configure's motor check on a Control Hub that is only this test's: the robot-link answers and Torque Debug's lines
// are played here, with each motor's current following the power Torque sends it.
//  A. With no robot, Check motors is off and says to connect first.
//  B. With a robot, Check motors says the robot turns and asks once; each motor gets one pulse of at most 25 %, one at a time,
//     each ended with X; "left" (plugged in) reads Plugged in, "right" (nothing on the port) Draws no current.
//     Afterwards Torque Debug gives way again to what Setup asks of the robot (debug-release).
//  C. The results stay while the configuration is the same; an unsaved change turns the check off until Save.
// DECK_ELECTRON=path/to/electron DECK_PLAYWRIGHT=path/to/playwright node tests/motor-check-ui.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms));
const soon=async(what,fn,ms=15000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn().catch(()=>false))return;await wait(100);}throw Error(`Not within ${ms/1000} s: ${what}`);};
const XML=`<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>\n<Robot type="FirstInspires-FTC">\n    <LynxUsbDevice name="Control Hub Portal" serialNumber="(embedded)" parentModuleAddress="173">\n        <LynxModule name="Control Hub" port="173">\n            <goBILDA5202SeriesMotor name="left" port="0" />\n            <goBILDA5202SeriesMotor name="right" port="1" />\n        </LynxModule>\n    </LynxUsbDevice>\n</Robot>\n`;
(async()=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'deck-motor-check-')),env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:data,ADB:NO_ROBOT_ADB};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env});
  try{
    const page=await app.firstWindow(),errors=[],dialogs=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.stack||e.message));
    page.on('dialog',d=>{dialogs.push(d.message());void d.accept();});
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    await app.evaluate(({BrowserWindow})=>{for(const w of BrowserWindow.getAllWindows())w.webContents.setBackgroundThrottling(false);});
    // The robot: unplugged until __plugged. Torque Debug's lines are recorded, and once it starts it sends its manifest and a frame
    // every 20 ms, reading one motor's current each 10 ms loop. Only "left" has a motor on its port.
    await app.evaluate(({ipcMain,BrowserWindow},{SERIAL,xml})=>{const g=global,usb={serial:SERIAL,devices:[],addresses:[],at:1};g.__sent=[];g.__power={left:0,right:0};g.__at=0;
      const toAll=m=>{for(const w of BrowserWindow.getAllWindows())w.webContents.send('robot-link-debug',m);};
      const startDebug=()=>{if(g.__debug)return;const names=['left','right'],amps=[NaN,NaN],reads=[0,0];let turn=0,t=0;
        setTimeout(()=>{toAll({manifest:{deck:'debug',version:1,motors:names,servos:[],crservos:[],digital:[],touch:[],cameras:[],analog:[],i2c:[],hubs:[{n:'Control Hub',address:173,parent:true}]}});
          g.__debug=setInterval(()=>{for(let k=0;k<2;k++){if(Date.now()-g.__at>300)for(const n of names)g.__power[n]=0;const m=turn++%2;amps[m]=names[m]==='left'?Math.abs(g.__power.left)*1.2+.003:.002;reads[m]++;}
            toAll({frame:{t:t+=20,loop:10,v:12.6,m:names.map((n,i)=>[0,0,g.__power[n],amps[i],0,reads[i]]),s:[],c:[],d:[],touch:[],a:[],i:[],on:[],b:[]}});},20);},300);};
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
    assert.match(await page.textContent(`${cfg} .ce-check-bar .hint`),/wheels off the ground/);
    await page.click(`${cfg} [data-ce-motors-check]`);
    await soon('both motors checked',async()=>{const t=await page.$$eval(`${cfg} .ce-check-result`,l=>l.map(x=>x.textContent));return t[0]==='Plugged in'&&t[1]==='Draws no current: check its cable and port';},60000);
    assert.equal(dialogs.length,1);assert.match(dialogs[0],/turns a little.*wheels off the ground/);
    const {sent,two}=await app.evaluate(()=>({sent:global.__sent,two:!!global.__twoAtOnce}));const pulses=sent.filter(l=>/^M\t/.test(l));
    assert.equal(two,false,'one motor at a time');assert.ok(pulses.length>2&&pulses.every(l=>+l.split('\t')[2]<=.25),`at most 25 %: ${pulses.slice(0,3)}`);
    for(const n of ['left','right']){const i=sent.lastIndexOf(`M\t${n}\t0`);assert.ok(i>=0,`${n} is stopped`);assert.equal(sent[i+1],'X',`X after ${n}`);}
    assert.deepEqual(await page.$$eval(`${cfg} .ce-check-result`,l=>l.map(x=>x.dataset.state)),['on','off']);
    await soon('Torque Debug given back to Setup',async()=>await app.evaluate(()=>global.__claim)===false,3000);
    // C. Away and back: still there. A new name is a change to save: the check is off until Save, and that motor's result goes.
    await motors();assert.equal(await page.textContent(`${cfg} .ce-check-result`),'Plugged in');
    await page.fill(`${cfg} #ce-name-0`,'lift');await page.press(`${cfg} #ce-name-0`,'Tab');await soon('the check waits for Save',()=>page.isDisabled(`${cfg} [data-ce-motors-check]`));
    assert.match(await page.textContent(`${cfg} .ce-check-bar .hint`),/^Save first/);assert.equal(await page.textContent(`${cfg} .ce-check-result`),'','lift has not been checked');
    await page.screenshot({path:path.join(root,'test-results','motor-check.png')}).catch(()=>{});
    assert.deepEqual(errors,[]);console.log('Configure, motor check: all passed');
  }finally{await app.close().catch(()=>{});fs.rmSync(data,{recursive:true,force:true});}
})().catch(e=>{console.error(String(e.stack||e).slice(0,2400));process.exit(1);});
