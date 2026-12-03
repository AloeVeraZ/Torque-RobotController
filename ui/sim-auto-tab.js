(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.DeckAutoTab=value;})(typeof globalThis==='object'?globalThis:this,()=>{
  'use strict';
  // Export → Autonomous: what Simulate planned and ran, sent to the real robot as its autonomous. The route, its
  // actions and the mechanisms' moves all come from Simulate (Run & review is where it is tried first); this step shows
  // what would be sent, opens Run & review to change it, and sends it. Send to robot asks for the name it shows under on
  // the Driver Station, in a pop-up, and remembers it with the route. The same code saved as a file or copied, with the code
  // itself, is drawn in filesBox (Export → Autonomous → Save to a file), when there is one.
  //   o: {box, filesBox, route() -> {name, paths, actions, seconds|null, problem ('' when it can be sent), report: {title, level}|null},
  //       supported() -> '' or why no autonomous is written for this robot, name: {get() -> text ('' = not named), set(text)},
  //       code() -> Promise<{files (the autonomous and its check TeleOp), name (the file), source, opMode (as the Driver Station shows it),
  //         checkOpMode (the check TeleOp's)}>,
  //       send(out) -> Promise<text>, sent: {get() -> text, set(text)}, connected(), busy() -> why not now or '', visible(),
  //       names() -> '' or which device names the connected robot's active configuration lacks (said above Send to robot),
  //       toRun() (opens Simulate → Run & review), saveFile(name, text) -> Promise<path|null>, copy(text),
  //       fieldCamera: {get() -> bool, set(bool)} (Make this a Field camera run: Calibrate → Field camera compares this route's
  //       run with its plan; it changes nothing that is sent)}
  const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const sig=t=>{let h=5381;for(let i=0;i<t.length;i++)h=(h*33^t.charCodeAt(i))>>>0;return h.toString(36)+':'+t.length;};
  // A name the Driver Station can show: one line, no quotes or backslashes, 60 characters at most.
  const cleanName=t=>String(t??'').replace(/[\r\n\t"\\]+/g,' ').replace(/\s+/g,' ').trim().slice(0,60);
  const defaultName=route=>cleanName(`${route?.name||'Planned route'} (Torque)`);
  const nameOf=(o,route)=>cleanName(o.name.get())||defaultName(route);
  // What the route is, in a line.
  function facts(r){const n=(k,one,many)=>`${k} ${k===1?one:many}`,out=[n(r.paths,'path','paths')];if(r.actions)out.push(n(r.actions,'action','actions'));if(Number.isFinite(r.seconds))out.push(`about ${r.seconds.toFixed(1)} s`);return out.join(' · ');}
  function create(o){const box=o.box;let sending=false,said='',savedNote='',drawn='',filesDrawn='',code=null,codeKey='',codeErr='';
    const sendLabel=()=>o.motionModule?.()?'Send to MotionModule':'Send to robot';
    const station=()=>o.motionModule?.()?'MotionModule’s Driver Station':'the Driver Station';
    const lastSent=()=>{try{return JSON.parse(o.sent.get()||'null')||{};}catch{return {};}};
    // The code as it would be sent, made again whenever the route or its name changes.
    function make(route,name){const key=JSON.stringify([route.name,route.paths,route.actions,route.seconds,route.stamp,name,!!o.motionModule?.(),o.calibrationKey?.()]);
      if(key===codeKey)return;codeKey=key;code=null;codeErr='';
      Promise.resolve().then(()=>o.code()).then(out=>{if(codeKey===key)code=out;},e=>{if(codeKey===key)codeErr=String(e?.message||e);}).finally(()=>{if(codeKey===key)render();});}
    const status=(route,name)=>{const last=lastSent();if(sending)return 'Sending it to the robot and building it there…';if(said)return said;
      if(code&&last.sig===sig(code.source))return `On the robot as “${last.name||name}”${last.at?`, sent ${last.at}`:''}. Pick it on ${station()} under Autonomous.`;
      // With no robot, the line at the top of Export says so and why Send to robot is off.
      if(!o.connected())return '';const why=o.busy();if(why)return why;
      return last.sig?'The route has changed since you last sent it.':'Not on the robot yet.';};
    function render(){const route=o.route(),why=o.supported(),name=nameOf(o,route),ok=!why&&!route.problem;if(ok)make(route,name);
      const sim=!o.connected(),names=!sim&&o.names?.()||'',can=ok&&!!code&&!sending,run=route.report?`Run &amp; review: ${esc(route.report.title)}`:'Not run in Run &amp; review yet. Run it there first to check that it finishes before the real robot tries it.';
      // Which of this robot's routes runs here: the same choice as Simulate's (o.routes, o.activeRoute, o.pickRoute).
      const routes=o.routes?.()||[],active=o.activeRoute?.(),pickHtml=routes.length>1?`<div class="cal-field at-pick"><label for="at-route-pick">Route</label><select id="at-route-pick" data-at-route>${routes.map(r=>`<option value="${esc(r.id)}"${r.id===active?' selected':''}>${esc(r.name||'Route')}</option>`).join('')}</select></div>`:'';
      const html=`<section class="cal-card rt-card at-card"><h2>Autonomous</h2>${pickHtml}<p class="hint">${sendLabel()} turns the route you planned in Simulate, with its actions and mechanism moves, into an autonomous on the robot.${routes.length>1?' Pick which route above: it is the one Simulate shows too.':' To change it, change the route in Simulate.'} The first time you run it, put the robot on a stand so its wheels are off the ground.</p>
        <div class="at-route"><div class="at-facts"><b>${esc(route.name||'Route')}</b><span>${esc(route.paths?facts(route):'No paths yet')}</span><span class="at-run${route.report?.level?` ${esc(route.report.level)}`:''}">${run}</span></div><div class="button-row"><button type="button" class="secondary" data-at="run">Open Run &amp; review</button></div></div>
        ${o.fieldCamera?`<label class="check-row at-fieldcam"><input type="checkbox" data-at-fieldcam${o.fieldCamera.get()?' checked':''}><span><b>Make this a Field camera run</b>Calibrate → Field camera watches this route when it runs and compares it with the plan from Simulate.</span></label>`:''}
        ${why?`<p class="cal-sense-note bad">${esc(why)}</p>`:route.problem?`<p class="cal-sense-note bad">${esc(route.problem)}</p>`:codeErr?`<p class="cal-sense-note bad">${esc(codeErr)}</p>`:names?`<p class="cal-sense-note bad" data-at-names>${esc(names)}</p>`:''}
        <div class="button-row rt-send"><button type="button" class="primary" data-at="send"${can&&!sim?'':' disabled'}${sending?' aria-busy="true"':''}>${sending?'Sending…':sendLabel()}</button><span class="hint at-named">Shows on ${station()} as “${esc(name)}”. <button type="button" class="text-button" data-at="rename"${ok?'':' disabled'}>Rename…</button></span></div>
        <p class="hint" role="status" data-at-status>${esc(ok?status(route,name):'')}</p></section>
        <dialog class="at-name" aria-labelledby="at-name-title"><form method="dialog"><h2 id="at-name-title">Name the autonomous</h2><p class="hint">This is the name ${station()} shows in its Autonomous list.</p><div class="cal-field"><label for="at-name-input">Name</label><input id="at-name-input" type="text" maxlength="60" autocomplete="off" spellcheck="false"></div><div class="button-row"><button type="submit" value="go" class="primary" data-at-go>${sendLabel()}</button><button type="submit" value="no" class="secondary">Cancel</button></div></form></dialog>`;
      // The same page again changes nothing: an open pop-up or the code being read is left alone.
      if(html!==drawn&&!box.querySelector?.('dialog[open]')){drawn=html;box.innerHTML=html;}
      // Save to a file: this autonomous as the code Send to robot puts on the robot, or why there is none yet (the formats under
      // it, Every file format, are Simulate's and still save).
      if(!o.filesBox)return;const files=`<h3 class="cal-group-title">This autonomous</h3><p class="hint">This is the code ${sendLabel()} puts on the robot as “${esc(name)}”. Save it as a file or copy it to use in your team’s own code.</p>
        ${why?`<p class="cal-sense-note bad">${esc(why)}</p>`:route.problem?`<p class="cal-sense-note bad">${esc(route.problem)}</p>`:codeErr?`<p class="cal-sense-note bad">${esc(codeErr)}</p>`:''}
        <div class="button-row"><button type="button" class="secondary" data-at="save"${can?'':' disabled'}>Save as a file…</button><button type="button" class="secondary" data-at="copy"${can?'':' disabled'}>Copy</button><span class="hint" role="status" data-at-saved>${esc(savedNote)}</span></div>
        ${code&&ok?`<details class="usb-facts"><summary>See the code</summary><pre class="cal-cam-code cal-chassis-code" data-at-code>${esc(code.source)}</pre></details>`:''}`;
      if(files!==filesDrawn){filesDrawn=files;o.filesBox.innerHTML=files;}}
    // The pop-up: the name, then what to do with it (send it, or only keep it).
    function ask(sendAfter){const d=box.querySelector('dialog.at-name');if(!d)return;const target=o.connected(),route=o.route(),input=d.querySelector('input'),go=d.querySelector('[data-at-go]');input.value=nameOf(o,route);go.textContent=sendAfter?sendLabel():'Save the name';d.returnValue='';
      d.onclose=()=>{if(d.returnValue!=='go')return render();const next=cleanName(input.value);o.name.set(next===defaultName(route)?'':next);said='';codeKey='';code=null;drawn='';
        if(!sendAfter)return render();sending=true;render();
        Promise.resolve().then(()=>o.code()).then(out=>{code=out;codeKey='';return Promise.resolve(o.send(out,target)).then(t=>{o.sent.set(JSON.stringify({sig:sig(out.source),name:nameOf(o,o.route()),at:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}));said=t||'';});})
          .catch(e=>{said=`It was not sent: ${e?.message||e}`;}).finally(()=>{sending=false;drawn='';render();});};
      if(typeof d.showModal==='function')d.showModal();else d.setAttribute('open','');input.focus();input.select?.();}
    box.addEventListener('change',e=>{const f=e.target.closest?.('[data-at-fieldcam]');if(f){o.fieldCamera?.set(!!f.checked);drawn='';return render();}const s=e.target.closest?.('[data-at-route]');if(!s||s.value===o.activeRoute?.())return;said='';void Promise.resolve(o.pickRoute?.(s.value)).then(()=>{drawn='';render();});});
    const click=e=>{const a=e.target.closest?.('[data-at]')?.dataset.at;if(!a)return;const note=t=>{savedNote=t;const n=o.filesBox?.querySelector?.('[data-at-saved]');if(n)n.textContent=t;filesDrawn='';};
      if(a==='run')return void o.toRun?.();
      if(a==='send')return o.connected()?ask(true):render();if(a==='rename')return ask(false);if(!code)return;
      if(a==='save')return void Promise.resolve(o.saveFile(code.name,code.source)).then(f=>note(f?`Saved to ${f}`:''),x=>note(`It was not saved: ${x?.message||x}`));
      if(a==='copy')return void Promise.resolve(o.copy(code.source)).then(()=>note('Copied.'),()=>note('It could not be copied. Open See the code and copy it from there.'));};
    box.addEventListener('click',click);o.filesBox?.addEventListener?.('click',click);
    return {refresh:render,name:()=>nameOf(o,o.route())};}
  return {create,cleanName,defaultName,facts};});
