'use strict';
require('./no-robot.cjs');// no test copy of Torque reaches a real Control Hub
// The Wi-Fi icon: its parts light up to the signal level, the joining animation runs while a join is pending, and the
// bars fill to the real level when it resolves. Pictures of the chip go to DECK_WIFI_OUT when it is set.
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright');
const root=path.join(__dirname,'..'),out=process.env.DECK_WIFI_OUT;if(out)fs.mkdirSync(out,{recursive:true});
(async()=>{
 const env={...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:fs.mkdtempSync(path.join(os.tmpdir(),'deck-wifi-'))};delete env.ELECTRON_RUN_AS_NODE;let app;
 try{
  app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root,...(env.DECK_ELECTRON_TEST_NO_SANDBOX==='1'?['--no-sandbox']:[])],env});
  const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.waitForFunction(()=>typeof state==='object'&&typeof network==='function');
  await app.evaluate(({app})=>{const req=process.getBuiltinModule('node:module').createRequire(app.getAppPath()+'/package.json'),{Network}=req('./src/network.cjs');Network.prototype.status=async()=>({connected:true,available:true,native:true,ssid:'Robotics Lab',bars:3});Network.prototype.join=()=>new Promise((ok,no)=>{globalThis.joinOk=ok;globalThis.joinNo=no;});});
  const chip=page.locator('#network-chip'),lit=()=>page.evaluate(()=>[1,2,3,4].map(n=>document.querySelector('#network-chip .bar-'+n).hasAttribute('data-on')));
  const shot=async name=>{if(!out)return;await page.waitForTimeout(450);await chip.screenshot({path:path.join(out,name+'.png'),scale:'device'});};
  // Even a long SSID leaves each adjacent icon its own full click target.
  await page.evaluate(()=>network({connected:true,ssid:'Robotics Lab with a long access point name',bars:3}));
  for(const advanced of [false,true]){
   await page.click('#more');if(advanced)await page.click('#menu-advanced');await page.keyboard.press('Escape');
   for(const width of [360,811,850,1121,1280]){
    await page.setViewportSize({width,height:800});
    const wifi=await chip.boundingBox(),icon=await chip.locator('svg').boundingBox(),pad=await page.locator('#controller-1').boundingBox();
    assert.ok(wifi.width>=44&&icon.x>=wifi.x&&icon.x+icon.width<=wifi.x+wifi.width&&wifi.x+wifi.width<=pad.x,'separate Wi-Fi and controller at '+width+'px in '+(advanced?'Advanced':'Simple'));
   }
  }
  assert.deepEqual(await page.evaluate(()=>[0,1,2,3,4].map(wifiParts)),[[false,false,false,false],[true,false,false,false],[true,true,false,false],[true,true,true,false],[true,true,true,true]]);
  for(const scheme of ['light','dark']){
   await page.emulateMedia({colorScheme:scheme,reducedMotion:'no-preference'});
   for(const bars of [1,2,3,4]){await page.evaluate(b=>network({connected:true,ssid:'Robotics Lab',bars:b}),bars);assert.deepEqual(await lit(),[1,2,3,4].map(n=>n<=bars));await shot(`${scheme}-bars-${bars}`);}
   await page.evaluate(()=>network({connected:false}));assert.deepEqual(await lit(),[false,false,false,false]);await shot(`${scheme}-not-connected`);
   // A pending join: the chip says so and the parts animate (their colours change over time).
   await page.evaluate(()=>{window.__p=joinWifi('Robotics Lab','x').catch(()=>{});});
   await page.waitForFunction(()=>document.querySelector('#network-chip').hasAttribute('data-joining'));
   assert.match(await page.locator('#network-chip span').textContent(),/Connecting to Robotics Lab/);
   const colours=new Set();for(let i=0;i<12;i++){colours.add(await page.evaluate(()=>[2,3,4].map(n=>getComputedStyle(document.querySelector('#network-chip .bar-'+n)).color).join('|')));await page.waitForTimeout(150);}
   assert.ok(colours.size>2,'the joining animation changes the parts');
   if(out){await page.waitForTimeout(700);await chip.screenshot({path:path.join(out,`${scheme}-connecting.png`),scale:'device'});}
   // Success fills to the real level.
   await app.evaluate(()=>globalThis.joinOk({connected:true,ssid:'Robotics Lab',bars:3}));await page.evaluate(()=>window.__p);await page.evaluate(()=>network({connected:true,ssid:'Robotics Lab',bars:3}));
   assert.equal(await chip.getAttribute('data-joining'),null);assert.deepEqual(await lit(),[true,true,true,false]);
   // Failure leaves the previous state and the chip text returns.
   await page.evaluate(()=>{window.__p=joinWifi('Other','x').catch(()=>{});});await page.waitForFunction(()=>document.querySelector('#network-chip').hasAttribute('data-joining'));
   await app.evaluate(()=>globalThis.joinNo(Object.assign(Error('bad'))));await page.evaluate(()=>window.__p);await page.evaluate(()=>network(wifi));
   assert.equal(await chip.getAttribute('data-joining'),null);assert.deepEqual(await lit(),[true,true,true,false]);
  }
  // Reduced motion: a still connecting icon, the dot and first arc lit.
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{joinWifi('Robotics Lab','x');});await page.waitForFunction(()=>document.querySelector('#network-chip').hasAttribute('data-joining'));
  const still=()=>page.evaluate(()=>[1,2,3,4].map(n=>getComputedStyle(document.querySelector('#network-chip .bar-'+n)).color).join('|'));const a=await still();await page.waitForTimeout(500);assert.equal(await still(),a);
  if(out)await chip.screenshot({path:path.join(out,'reduced-motion-connecting.png'),scale:'device'});
  assert.deepEqual(errors,[]);console.log('Wi-Fi icon checks passed');
 }finally{await app?.close();}
})().catch(e=>{console.error(e);process.exit(1);});
