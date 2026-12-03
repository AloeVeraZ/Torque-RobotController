'use strict';
const {env}=require('./no-robot.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright');
const xml=require('../tools/ftc-sim.cjs').CONFIG_XML.replace(/^.*name="pinpoint".*\n/m,'');
const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'torque-measured-send-'));
(async()=>{
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env:env({DECK_HEADLESS:'1',DECK_DATA_DIR:data})});
  try{
    const page=await app.firstWindow();
    await page.waitForFunction(()=>typeof state==='object'&&!!window.DeckHubMount&&!!window.DeckAutoCalibration);
    await app.evaluate(async({app,ipcMain},xml)=>{
      const req=process.getBuiltinModule('node:module').createRequire(app.getAppPath()+'/package.json'),host='127.0.0.1';
      const {startOnBotJava}=req('./tools/ftc-sim.cjs'),{send,OnBotJava}=req('./src/robot-link.cjs');
      const onbot=await startOnBotJava({address:host,port:0});
      global.measuredSend={onbot,invocations:[]};
      ipcMain.removeHandler('robot-link');
      const mock = async(action,input)=>{
        if(action==='detect')return {usb:{found:false},wifi:{robot:true,reachable:true,host}};
        if(action==='read-all')return {configurations:['Mock setup'],active:{name:'Mock setup'},files:{'Mock setup':xml}};
        if(action==='send'){
          global.measuredSend.invocations.push(input);
          if(input.host!==host)throw Error('Unexpected robot destination.');
          return send(host,input.files,{client:new OnBotJava(host,{port:onbot.port}),backupDir:app.getPath('userData')});
        }
        return true;
      };
      ipcMain.handle('robot-link',async(_event,action,input)=>{
        try{return {ok:true,value:await mock(action,input)};}catch(e){return {ok:false,error:e.message};}
      });
    },xml);
    const fixture=await page.evaluate(xml=>{
      const A=window.DeckAutoCalibration,C=window.DeckSimConfig,F=window.DeckSimFtc;
      const p={version:2,controller:'ftc',setupDone:true,setupId:'measured-send',setupName:'Measured send',robot:C.robot({drivetrain:'mecanum'},'ftc'),
        sensors:{localization:'encoders'},active:'blue',layouts:[{id:'blue',field:'empty',name:'Test route',start:{x:40,y:40,heading:90},
          zones:[],pins:[{x:40,y:64},{x:64,y:64}]}],export:{className:'MeasuredRoute',packageName:'org.firstinspires.ftc.teamcode'}};
      const HS=window.DeckHubSetup,config=window.DeckRobotConfig.parse(xml);
      Object.assign(p,HS.apply(p,HS.plan(p,config)));
      const motors=F.hardware(p.robot,'encoders').drive.motors;
      const hardware=A.dependency(p,'drive'),at='2026-12-02T10:00:00.000Z';
      p.calibration={chassis:{turnTune:{v2:true,standard:{at,top:.45,least:.15,slowFrom:30,brake:.04,done:2}},byGeneral:{source:'control-hub',at,hardware,evidence:{
        wheels:Object.fromEntries(Object.entries(motors).map(([k,m])=>[k,{name:m.name,driveSign:m.mount}])),
        encoders:Object.fromEntries(Object.values(motors).map(m=>[m.name,{role:'drive',status:'observed',sign:1}])),
        heading:{name:'imu',kind:'hub'}
      }}}};
      A.acceptDrive(p,['forward','strafe'].flatMap((axis,i)=>[-1,1].map(sign=>({axis,ticks:sign*200,
        inches:sign*[4.25,7.125][i],hardware,source:'control-hub',kind:'marks',method:'powered'}))));
      p.setups=[{id:p.setupId,name:p.setupName,data:structuredClone(p)}];
      return JSON.stringify(p);
    },xml);
    await page.addInitScript(project=>localStorage.setItem('deck-simulation-project-v2',project),fixture);
    await page.reload();
    await page.waitForFunction(()=>!!window.deck&&typeof state==='object');
    await page.evaluate(()=>window.deck.page('simulation'));
    await page.waitForFunction(()=>/Route ready:/.test(document.querySelector('#sim-plan-status')?.textContent),null,{timeout:12000});
    await page.evaluate(()=>window.deck.page('export'));
    await page.waitForSelector('#export-auto [data-at="send"]:not([disabled])',{timeout:8000}).catch(async err=>{
      const screen=await page.evaluate(()=>[state.page,document.querySelector('#export-link')?.textContent,document.querySelector('#export-auto')?.textContent,document.querySelector('#sim-run-status')?.textContent]);
      throw Error(screen.join('\n'),{cause:err});
    });
    await page.locator('#export-auto [data-at="send"]').click();
    await page.locator('#export-auto dialog[open] [data-at-go]').click();
    await page.waitForFunction(()=>/Built on the robot/.test(document.querySelector('[data-at-status]')?.textContent));
    const observed=await app.evaluate(()=>{
      const g=global.measuredSend;
      return {invocations:g.invocations,files:[...g.onbot.files.entries()],builds:g.onbot.counts.builds};
    });
    assert.equal(observed.builds,1);assert.equal(observed.invocations.length,1);
    const [rel,source]=Object.entries(observed.invocations[0].files).find(([key])=>key.endsWith('Auto.java'));
    assert.equal(observed.files.find(([key])=>key==='/src/'+rel)[1],source);
    const math=source.split('\n').filter(line=>/double (forward|left)=|DRIVE_ENCODER_SIGN/.test(line)).join('\n');
    assert.match(math,/\/4\*0\.02125/);
    assert.match(math,/\/4\*0\.035625/);
    assert.match(math,/DRIVE_ENCODER_SIGN/);
    console.log('Measured autonomous reached and built on the mock OnBot Java server.');
  }finally{await app.evaluate(async()=>{await global.measuredSend?.onbot.close();}).catch(()=>{});await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(data,{recursive:true,force:true}));
