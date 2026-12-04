'use strict';
const {ADB:NO_ROBOT_ADB}=require('./no-robot.cjs');// a stand-in ADB, so no real Control Hub on this computer is reached
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright'),root=path.join(__dirname,'..'),out=path.join(root,'test-results/discovery');fs.mkdirSync(out,{recursive:true});
(async()=>{
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root,...(process.env.DECK_ELECTRON_TEST_NO_SANDBOX==='1'?['--no-sandbox']:[])],env:{...process.env,DECK_HEADLESS:'1',DECK_DATA_DIR:fs.mkdtempSync(path.join(os.tmpdir(),'deck-discovery-ui-'))}});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
    await app.evaluate(({app})=>{const req=process.getBuiltinModule('node:module').createRequire(app.getAppPath()+'/package.json'),{Network}=req('./src/network.cjs'),discovery=req('./src/discovery.cjs'),original=discovery.discover;globalThis.hotspot={connected:true,native:true,ssid:'Home (simulated)',device:'wlan0',address:'192.168.4.2',gateway:'192.168.4.1',prefix:24,internet:'full'};globalThis.probes=[];globalThis.mode='single';Network.prototype.status=async()=>({...globalThis.hotspot});Network.prototype.context=async()=>({...globalThis.hotspot});Network.prototype.scan=async()=>[];discovery.discover=options=>original({...options,ftcProbe:async()=>({ftc:false}),httpProbe:async url=>{globalThis.probes.push(url);if(globalThis.mode==='switch'){globalThis.hotspot.ssid='Home (simulated)';return {url,name:'Stale result'};}return globalThis.mode==='multiple'||url.includes(':5000')?{url,name:'Robot website (simulated)'}:null;}});});
    await page.waitForFunction(()=>typeof window.deck==='object'&&typeof state==='object');await page.evaluate(()=>window.deck.network());await page.locator('#more').click();await page.locator('#menu-library').click();
    // Add a robot starts on FTC Control Hub; finding a robot by its hotspot is for Other robot.
    assert.equal(await page.locator('[data-robot-kind=ftc]').getAttribute('aria-pressed'),'true','Add a robot starts on FTC Control Hub');
    assert.equal(await page.locator('#open-robot').isVisible(),true);
    assert.equal(await page.locator('#open-usb').isVisible(),true);
    assert.equal(await page.locator('#robot-url').isVisible(),false);
    assert.equal(await page.locator('#library-empty-art').isVisible(),true);
    assert.equal(await page.locator('#library-empty-title').getAttribute('class'),null);
    assert.equal(await page.locator('#library-empty-text').innerText(),'Robots you open appear here.');
    assert.match(await page.locator('#library-empty').ariaSnapshot(),/No saved robots yet/);
    await page.setViewportSize({width:1280,height:800});
    await page.locator('.connect-grid').screenshot({path:path.join(out,'drive-empty.png'),animations:'disabled'});
    await page.locator('#robot-options summary').press('Enter');
    await page.locator('[data-robot-kind=other]').click();
    assert.equal(await page.locator('.robot-discovery').evaluate(element=>element.tagName),'SECTION');assert.equal(await page.locator('.robot-discovery summary').count(),0);assert.equal(await page.locator('#discovery-allowed').isVisible(),true);
    assert.equal(await page.locator('#discover-robot').isDisabled(),true);await page.locator('#discovery-allowed').check();await page.waitForFunction(()=>document.querySelector('#discovery-status').textContent.includes('internet-connected'));assert.equal(await page.locator('#discover-robot').isDisabled(),true);assert.equal(await app.evaluate(()=>globalThis.probes.length),0);
    await app.evaluate(()=>{globalThis.hotspot.ssid='Robot hotspot (simulated)';globalThis.hotspot.internet='limited';});await page.evaluate(()=>window.deck.network());await page.waitForFunction(()=>!document.querySelector('#discovery-allowed').checked);
    await page.locator('#discovery-allowed').check();await page.waitForFunction(()=>!document.querySelector('#discover-robot').disabled);await page.locator('#discover-robot').click();await page.waitForFunction(()=>document.querySelector('#robot-url').value==='http://192.168.4.1:5000/');assert.equal(await page.evaluate(()=>state.robots.length),0);assert.equal(await page.evaluate(()=>!!state.url),false);
    await page.screenshot({timeout:60000,path:path.join(out,'hotspot-lcd.png'),scale:'css'}).catch(e=>console.log('Screenshot not taken (it is only kept to look at): '+String(e.message).split('\n')[0]));
    await app.evaluate(()=>globalThis.mode='multiple');await page.locator('#robot-url').fill('');await page.locator('#discover-robot').click();await page.waitForFunction(()=>document.querySelectorAll('#discovery-results button').length===3);assert.equal(await page.locator('#robot-url').inputValue(),'');await page.locator('#discovery-results button').first().click();assert.equal(await page.locator('#robot-url').inputValue(),'http://192.168.4.1/');
    await app.evaluate(()=>globalThis.mode='switch');await page.locator('#robot-url').fill('');await page.locator('#discover-robot').click();await page.waitForFunction(()=>document.querySelector('#discovery-status').textContent.includes('changed'));assert.equal(await page.locator('#robot-url').inputValue(),'');
    await page.evaluate(()=>window.deck.network());await page.waitForFunction(()=>!document.querySelector('#discovery-allowed').checked);assert.equal(await page.locator('#discover-robot').isDisabled(),true);
    await page.evaluate(()=>{
      state.robots=Array.from({length:6},(_,i)=>({id:String(i),name:'Saved robot '+i,url:'http://127.0.0.1/',kind:'auto'}));
      document.querySelector('#robot-options').open=false;
      renderLibrary(true);
    });
    await page.locator('#library-search').fill('no matching robot');
    assert.equal(await page.locator('#library-empty-art').isVisible(),false);
    assert.equal(await page.locator('#library-empty-title').textContent(),'No robots match your search');
    await page.locator('#library-search').fill('');
    const saved=await page.evaluate(()=>window.deck.save({url:'http://127.0.0.1:8080/',name:'Saved robot',kind:'auto'}));
    const row=page.locator('.saved-row').filter({hasText:'Saved robot'}).filter({hasText:'127.0.0.1:8080'});
    await row.locator('.edit').click();
    assert.equal(await page.locator('#robot-url').isVisible(),true);
    assert.equal(await page.locator('#add-title').innerText(),'Edit saved robot');
    await page.locator('#robot-url').fill('http://127.0.0.1:8081/');
    await page.locator('#save-robot').click();
    await page.waitForFunction(id=>state.robots.some(robot=>robot.id===id&&robot.url.endsWith(':8081/')),saved.id);
    assert.equal(await page.locator('#add-title').innerText(),'Add a robot');
    assert.equal(await page.locator('#robot-id').inputValue(),'');
    await page.locator('.saved-row .edit').first().click();
    await page.locator('#robot-url').fill('http://127.0.0.1:8082/');
    await page.locator('#cancel-robot-edit').click();
    assert.equal(await page.locator('#robot-options').evaluate(details=>details.open),false);
    assert.equal(await page.locator('#robot-id').inputValue(),'');
    assert.equal(await page.locator('#robot-url').inputValue(),'');
    assert.match(await page.locator('.saved-row').innerText(),/127\.0\.0\.1:8081/);
    assert.deepEqual(errors,[]);
    console.log('PASS: home/internet network blocked with zero probes; opt-in reset on Wi-Fi change; unique gateway URL autofill; multiple-result selection; stale-result rejection; no robot auto-open or saved profile mutation.');
  }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
