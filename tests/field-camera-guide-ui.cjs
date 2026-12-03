'use strict';
const {env}=require('./no-robot.cjs');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');

(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'torque-field-guide-')),root=path.join(__dirname,'..');
  const app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[root],env:env({DECK_HEADLESS:'1',DECK_DATA_DIR:dir})});
  try{
    const page=await app.firstWindow(),errors=[];
    page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
    const guide=page.locator('[data-fc-guide]'),pane=page.locator('#cal-fieldcam');
    const ready=async(reload=false)=>{
      if(reload)await page.reload();
      await page.waitForFunction(()=>typeof state==='object'&&!!hardware.model);
      await page.evaluate(()=>window.deck.page('calibrate'));
      await page.locator('[data-cal-top=fieldcam]').click();
    };
    const step=async(number,label)=>{
      await guide.filter({hasText:`Step ${number} of 4 · ${label}`}).waitFor();
      assert.equal(await page.getByRole('heading',{name:'Field motion check'}).isVisible(),false);
    };
    await ready();
    await step(1,'Choose a camera');
    const demo=pane.locator('[data-fc-src=sim]');
    assert.equal(await demo.getAttribute('aria-pressed'),'false');
    await demo.click();await step(2,'Check the field corners');
    await pane.locator('[data-fc=find]').click();
    const chooseRed=pane.locator('[data-fc-red="3"]');
    await Promise.race([pane.locator('[data-fc=field-yes]').waitFor(),chooseRed.waitFor()]);
    if(await chooseRed.isVisible())await chooseRed.click();
    await pane.locator('[data-fc=field-yes]').click();await step(3,'Check the roof tag');
    await pane.locator('[data-fc=robot-done]').click();await step(4,'Use the demo reference');
    await pane.locator('[data-fc=demo-reference]').click();
    await page.getByRole('heading',{name:'Field motion check'}).waitFor();
    assert.equal(await guide.isVisible(),false);
    assert.match(await page.locator('#cal-line-panel').innerText(),/simulated field/i);
    const start=page.locator('[data-lane-act=start]');
    assert.ok(!await start.isVisible()||await start.isDisabled(),'demo does not enable motion');

    await page.locator('[data-line-view=setup]').click();
    await pane.locator('[data-fc-view=watch]').click();
    assert.equal(await guide.isVisible(),false,'completed setup can be opened manually');
    await ready(true);
    await page.getByRole('heading',{name:'Field motion check'}).waitFor();
    assert.equal(await guide.isVisible(),false,'completed setup survives a reload');
    assert.deepEqual(errors,[]);
    console.log('Field guided demo setup required camera opt-in and all confirmations, then opened and remembered motion preview.');
  }finally{await app.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
