'use strict';
const {env}=require('./no-robot.cjs');
const {_electron}=require(process.env.DECK_PLAYWRIGHT||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'torque-line-')),app=await _electron.launch({executablePath:process.env.DECK_ELECTRON,args:[path.join(__dirname,'..')],env:env({DECK_HEADLESS:'1',DECK_DATA_DIR:dir})});
  try{
    const p=await app.firstWindow(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8000);
    await p.waitForFunction(()=>window.deck&&typeof state==='object');await p.evaluate(()=>deck.page('calibrate'));
    await p.getByRole('tab',{name:'Robot',exact:true}).click();
    assert.ok(await p.locator('[data-hardware-general]').isDisabled(),'offline Run is blocked');
    const diagnostics=p.locator('[data-hardware-diagnostics]');
    assert.equal(await diagnostics.getAttribute('open'),null,'individual checks are folded');
    const hub=p.locator('[data-hardware-group=hub]'),odo=p.locator('[data-hardware-group=odo]');
    assert.ok(await hub.isChecked());
    assert.equal(await p.locator('[data-hardware-group]').count(),2);
    await p.locator('[data-hardware-choices=hub] > summary').click();
    assert.ok(await p.locator('[data-hardware-check=turn]').isChecked());
    await p.locator('[data-hardware-check=turn]').uncheck();
    assert.ok(await hub.evaluate(el=>el.indeterminate));
    assert.ok(await p.locator('[data-hardware-check=sample-moves]').isChecked());
    assert.equal(await p.locator('[data-hardware-advanced] [data-hardware-procedure]:visible').count(),0);
    await diagnostics.locator('summary').click();
    assert.ok(await p.locator('[data-hardware-run="imu-still"]').isDisabled());
    await p.selectOption('[data-hardware-select]','motor-encoder');
    assert.equal(await p.locator('[data-hardware-run]').count(),1);
    assert.ok(await p.locator('[data-hardware-run="motor-encoder"]').isDisabled());
    await p.getByRole('heading',{name:'Used in autonomous'}).waitFor();
    await p.click('#cal-gate-sim');
    for(const section of ['electronics','mechanisms','camera','chassis']){
      const button=p.locator('[data-robot-section='+section+']');
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.equal(await p.getByRole('tab',{name:'Robot',exact:true}).getAttribute('aria-selected'),'true');
    }
    if(await odo.isEnabled()){
      assert.ok(await odo.isChecked());
      await p.locator('[data-hardware-choices=odo] > summary').click();
      const heading=p.locator('[data-hardware-check=odo-heading]');await heading.uncheck();
      if(await p.locator('[data-hardware-check=odo-travel]').count())assert.ok(await odo.evaluate(el=>el.indeterminate));
      await heading.check();
    }
    await p.click('[data-hardware-general]');
    await p.locator('#cal-imucal [data-fca=stop]').waitFor();
    assert.equal(await p.locator('#cal-imucal [data-fca=start]').count(),0,'one Run starts the guided checks');
    await p.click('#cal-imucal [data-fca=stop]');await p.click('[data-hardware-back]');
    // Run the passive hub check and selected Pinpoint travel as one uninterrupted demo.
    await hub.check();await hub.uncheck();
    await p.locator('[data-hardware-choices=hub]').evaluate(d=>{d.open=true;});
    await p.locator('[data-hardware-check=imu-still]').check();
    await p.locator('[data-hardware-choices=odo]').evaluate(d=>{d.open=true;});
    await p.locator('[data-hardware-check=odo-heading]').uncheck();
    assert.ok(await p.locator('[data-hardware-check=odo-travel]').isChecked());
    await p.click('[data-hardware-general]');
    const result=p.locator('#cal-imucal [data-fca-results]');
    await result.waitFor({timeout:12000}).catch(async error=>{throw Error(error.message+' '+await p.locator('#cal-imucal').innerText()+' '+errors.join(', '));});
    assert.match(await result.textContent(),/simulat/i);
    const run=await p.evaluate(()=>JSON.parse(localStorage.getItem('deck-simulation-project-v2')).calibration.runs.at(-1));
    assert.equal(run.outcome,'completed');assert.equal(run.source,'simulation');
    assert.deepEqual(run.checks,['imu-still']);
    assert.deepEqual(run.odometry.checks.map(x=>[x.axis,x.direction]),[['forward',1],['forward',-1],['strafe',1],['strafe',-1]]);
    await p.click('[data-hardware-back]');
    await p.locator('[data-cal-exit-sim]').click();
    await p.getByRole('tab',{name:'Field',exact:true}).click();await p.locator('[data-fc-guide]').waitFor();
    await p.click('[data-line-view=tags]');await p.locator('#cal-line-panel h2').waitFor();
    assert.equal(await p.locator('#cal-line-panel h2').textContent(),'Field motion check');assert.ok(await p.locator('[data-lane-act=start]').isDisabled());
    assert.equal(await p.locator('#cal-line-panel input:visible').count(),0);await p.click('[data-lane-options]>summary');await p.selectOption('[data-line-val=course]','custom');
    await p.fill('[data-line-val=length]','16');await p.locator('[data-line-val=length]').blur();await p.selectOption('[data-line-val=motion]','left');
    await p.selectOption('[data-line-val=target]','tape');await p.getByText('Register the tape on a frame from this field setup.',{exact:true}).waitFor();await p.click('[data-lane-act=freeze]');
    assert.match(await p.locator('[data-lane-status]').textContent(),/fresh registered/i);
    await p.click('[data-line-view=setup]');await p.locator('[data-fc-guide]').waitFor();
    await p.click('[data-line-view=tags]');await p.selectOption('[data-line-val=mode]','recording');assert.equal(await p.locator('[data-lane-act=start]').count(),0);
    await p.reload();await p.waitForFunction(()=>window.deck&&typeof state==='object');await p.evaluate(()=>deck.page('calibrate'));
    await p.getByRole('tab',{name:'Field',exact:true}).click();
    await p.click('[data-line-view=tags]');
    assert.equal(await p.inputValue('[data-line-val=length]'),'16');assert.equal(await p.inputValue('[data-line-val=motion]'),'left');
    await p.getByRole('tab',{name:'Robot',exact:true}).click();
    assert.equal(await p.locator('[data-hardware-check=turn]').isChecked(),false,'saved selection survives reload');
    assert.deepEqual(errors,[]);console.log('No-robot hardware, camera setup, tape, replay and saved lane settings passed.');
  }finally{await app.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
