'use strict';
const {env}=require('./no-robot.cjs');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');

(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'torque-setup-measurements-'));
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[path.join(__dirname,'..')],
    env:env({DECK_HEADLESS:'1',DECK_TEST_SETUP:'1',DECK_DATA_DIR:dir})});
  try{
    const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
    await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);await page.setViewportSize({width:1280,height:800});
    await page.evaluate(()=>deck.page('setup'));await page.waitForFunction(()=>state.page==='setup');
    await page.click('#sim-setup');await page.click('.sim-setup-option[data-setup-id="preset:startermecanum"]');
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).setupId==='preset:startermecanum');
    await page.click('#sim-setup-step-robot');
    const measurements=page.locator('#sim-measurements-summary'),edit=page.locator('#sim-edit-measurements > summary'),width=page.locator('#sim-width');
    const next=page.locator('[data-setup-page="robot"] [data-setup-go="mechanisms"]');
    const r=await page.evaluate(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot);
    assert.equal(await measurements.innerText(),`${r.length} in long, ${r.width} in wide, ${r.heightIn} in high · ${r.massLb} lb`);
    assert.equal(await width.isVisible(),false);
    assert.equal(await next.isEnabled(),true);
    await edit.click();await width.waitFor();
    await width.fill('0');await width.blur();
    await page.waitForFunction(()=>!document.querySelector('#sim-width').validity.valid);
    await edit.click();await width.waitFor();
    assert.equal(await next.isDisabled(),true);
    await width.fill('20.125');await width.blur();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robot.width===20.125);
    assert.match(await measurements.innerText(),/20\.125 in wide/);
    await edit.click();await width.waitFor({state:'hidden'});
    await next.click();await page.locator('[data-setup-page="mechanisms"]').waitFor();
    await page.click('#sim-setup-step-robot');
    assert.equal(await width.isVisible(),false);

    await page.evaluate(()=>document.querySelector('#sim-setup-new').click());
    await page.waitForFunction(()=>!JSON.parse(localStorage.getItem('deck-simulation-project-v2')).robotPreset);
    await page.getByRole('textbox',{name:'Setup name'}).waitFor();await page.keyboard.press('Escape');
    await page.click('#sim-setup-step-robot');
    for(const name of ['length','width','height','mass'])assert.equal(await page.locator(`#sim-${name}`).isVisible(),true);
    assert.equal(await edit.isVisible(),false);
    assert.equal(await measurements.isVisible(),false);
    const useMeasurements=page.locator('#sim-use-measurements');
    await width.fill('0');await width.blur();
    assert.equal(await useMeasurements.isDisabled(),true);
    await width.fill('20');await width.blur();
    await useMeasurements.click();
    assert.equal(await useMeasurements.isVisible(),false);
    await page.waitForFunction(()=>{const p=JSON.parse(localStorage.getItem('deck-simulation-project-v2'));return !p.needsCad&&p.robot.width===20&&!p.model;});
    await page.click('#simulate-tab');
    const planning=page.locator('.sim-tabs [data-tab="plan"]');
    await planning.waitFor();
    assert.equal(await planning.isEnabled(),true);
    assert.deepEqual(errors,[]);
    console.log('Starter kit summary, edit validation and planning with a manually measured robot passed.');
  }finally{await app.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
