(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.DeckAutoTab=value;})(typeof globalThis==='object'?globalThis:this,()=>{
  'use strict';
  // Calibrate → Autonomous: what Simulate planned and ran, sent to the real robot as its autonomous. The route, its
  // actions and the mechanisms' moves all come from Simulate (Run & review is where it is tried first); this step shows
  // what would be sent, opens Run & review to change it, and sends it. Send to robot asks for the name it shows under on
  // the Driver Station, in a pop-up, and remembers it with the route.
  //   o: {box, route() -> {name, paths, actions, seconds|null, problem ('' when it can be sent), report: {title, level}|null},
  //       supported() -> '' or why no autonomous is written for this robot, name: {get() -> text ('' = not named), set(text)},
  //       code() -> Promise<{files, name (the file), source, opMode (as the Driver Station shows it)}>,
  //       send(out) -> Promise<text>, sent: {get() -> text, set(text)}, connected(), busy() -> why not now or '', visible(),
  //       toRun() (opens Simulate → Run & review), saveFile(name, text) -> Promise<path|null>, copy(text),
  //       turnTest() -> null (no turn test for this robot) or {error, pinpoint, live, busy, running: {state, rows, h}|null, ask: {rows}|null,
  //       said, last: {rows}|null, checked}, turnRun(), turnStop(), turnAnswer(yes), turnLive() (starts the live readings)}
  const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const sig=t=>{let h=5381;for(let i=0;i<t.length;i++)h=(h*33^t.charCodeAt(i))>>>0;return h.toString(36)+':'+t.length;};
  // A name the Driver Station can show: one line, no quotes or backslashes, 60 characters at most.
  const cleanName=t=>String(t??'').replace(/[\r\n\t"\\]+/g,' ').replace(/\s+/g,' ').trim().slice(0,60);
  const defaultName=route=>cleanName(`${route?.name||'Planned route'} (Torque)`);
  const nameOf=(o,route)=>cleanName(o.name.get())||defaultName(route);
  // What the route is, in a line.
  function facts(r){const n=(k,one,many)=>`${k} ${k===1?one:many}`,out=[n(r.paths,'path','paths')];if(r.actions)out.push(n(r.actions,'action','actions'));if(Number.isFinite(r.seconds))out.push(`about ${r.seconds.toFixed(1)} s`);return out.join(' · ');}
  function create(o){const box=o.box;let turnDrawn='',sending=false,said='',savedNote='',drawn='',code=null,codeKey='',codeErr='',making=false;
    const lastSent=()=>{try{return JSON.parse(o.sent.get()||'null')||{};}catch{return {};}};
    // The code as it would be sent, made again whenever the route or its name changes.
    function make(route,name){const key=JSON.stringify([route.name,route.paths,route.actions,route.seconds,route.stamp,name]);if(key===codeKey||making)return;making=true;
      Promise.resolve().then(()=>o.code()).then(out=>{code=out;codeErr='';},e=>{code=null;codeErr=String(e?.message||e);}).finally(()=>{making=false;codeKey=key;render();});}
    const status=(route,name)=>{const last=lastSent();if(sending)return 'Sending it to the robot and building it there…';if(said)return said;
      if(code&&last.sig===sig(code.source))return `On the robot as “${last.name||name}”${last.at?`, sent ${last.at}`:''}. Pick it on the Driver Station under Autonomous.`;
      if(!o.connected())return 'No robot is connected. Plug in the Control Hub by USB-C, or join its Wi-Fi.';const why=o.busy();if(why)return why;
      return last.sig?'The route has changed since you last sent it.':'Not on the robot yet.';};
    function render(){const route=o.route(),why=o.supported(),name=nameOf(o,route),ok=!why&&!route.problem;if(ok)make(route,name);
      const sim=!o.connected(),can=ok&&!!code&&!sending,run=route.report?`Run &amp; review: ${esc(route.report.title)}`:'Not run in Run &amp; review yet. Run it there first to check that it finishes before the real robot tries it.';
      // Which of this robot's routes runs here: the same choice as Simulate's (o.routes, o.activeRoute, o.pickRoute).
      const routes=o.routes?.()||[],active=o.activeRoute?.(),pickHtml=routes.length>1?`<div class="cal-field at-pick"><label for="at-route-pick">Route</label><select id="at-route-pick" data-at-route>${routes.map(r=>`<option value="${esc(r.id)}"${r.id===active?' selected':''}>${esc(r.name||'Route')}</option>`).join('')}</select></div>`:'';
      const html=`<section class="cal-card rt-card at-card"><h2>Autonomous</h2>${pickHtml}<p class="hint">Send to robot turns the route you planned in Simulate, with its actions and mechanism moves, into an autonomous on the robot.${routes.length>1?' Pick which route above: it is the one Simulate shows too.':' To change it, change the route in Simulate.'} The first time you run it, put the robot on a stand so its wheels are off the ground.</p>
        <div class="at-route"><div class="at-facts"><b>${esc(route.name||'Route')}</b><span>${esc(route.paths?facts(route):'No paths yet')}</span><span class="at-run${route.report?.level?` ${esc(route.report.level)}`:''}">${run}</span></div><div class="button-row"><button type="button" class="secondary" data-at="run">Open Run &amp; review</button></div></div>
        ${why?`<p class="cal-sense-note bad">${esc(why)}</p>`:route.problem?`<p class="cal-sense-note bad">${esc(route.problem)}</p>`:codeErr?`<p class="cal-sense-note bad">${esc(codeErr)}</p>`:''}
        <div class="button-row rt-send"><button type="button" class="primary" data-at="send"${can&&!sim?'':' disabled'}>${sending?'Sending…':'Send to robot'}</button><span class="hint at-named">Shows on the Driver Station as “${esc(name)}”. <button type="button" class="text-button" data-at="rename"${ok?'':' disabled'}>Rename…</button></span></div>
        ${sim?'<p class="hint at-sim" data-sim-robot><span class="rs-pill sample">Simulated</span> No Control Hub is connected, so there is no robot to send to. Turn the robot on, then plug in the Control Hub by USB-C or join its Wi-Fi.</p>':`<p class="hint" role="status" data-at-status>${esc(ok?status(route,name):'')}</p>`}
        <div class="button-row"><button type="button" class="secondary" data-at="save"${can?'':' disabled'}>Save as a file…</button><button type="button" class="secondary" data-at="copy"${can?'':' disabled'}>Copy</button><span class="hint" role="status" data-at-saved>${esc(savedNote)}</span></div>
        ${code&&ok?`<details class="usb-facts"><summary>See the code</summary><pre class="cal-cam-code cal-chassis-code" data-at-code>${esc(code.source)}</pre></details>`:''}</section>
        <section class="cal-card rt-card at-card" data-at-turn-card hidden></section>
        <dialog class="at-name" aria-labelledby="at-name-title"><form method="dialog"><h2 id="at-name-title">Name the autonomous</h2><p class="hint">This is the name the Driver Station shows in its Autonomous list.</p><div class="cal-field"><label for="at-name-input">Name</label><input id="at-name-input" type="text" maxlength="60" autocomplete="off" spellcheck="false"></div><div class="button-row"><button type="submit" value="go" class="primary" data-at-go>Send to robot</button><button type="submit" value="no" class="secondary">Cancel</button></div></form></dialog>`;
      // The same page again changes nothing: an open pop-up or the code being read is left alone.
      if(html!==drawn&&!box.querySelector?.('dialog[open]')){drawn=html;box.innerHTML=html;turnDrawn='';}drawTurn();}
    // The IMU turn test (o.turnTest): Torque Debug turns the robot to a row of angles, slowing into each, by the numbers IMU tuning
    // found, and the team says whether it faced each way. It shows whether the robot turns by the right heading before a whole route
    // depends on it. Nothing is sent to the robot. Its card is drawn by itself, so a frame from the robot never redraws the route's card,
    // and the heading is written in place, so a button is never swapped under the pointer.
    const deg=v=>Number.isFinite(v)?(Math.abs(v)<.05?0:v).toFixed(1).replace('-','−'):'—';
    function turnHtml(t,sim){const src=t.pinpoint?'the Pinpoint':'the Control Hub’s IMU',run=t.running,list=rows=>rows?.length?`<ul class="cal-sense-rows">${rows.map(y=>`<li>${esc(y)}</li>`).join('')}</ul>`:'';
      const body=t.error?`<p class="cal-sense-note bad">${esc(t.error)}</p>`
        :sim?'<p class="hint" data-sim-robot>No Control Hub is connected. Turn the robot on, then plug in the Control Hub by USB-C or join its Wi-Fi.</p>'
        :run?`<p class="cal-sense-result">Heading: <b class="reading" data-at-turn-heading>—</b>°</p><div class="button-row"><span class="hint" role="status">${esc(run.state||'Starting…')}</span><button type="button" class="secondary" data-at="turn-stop">Stop</button></div>${list(run.rows)}`
        :t.ask?`${list(t.ask.rows)}<p><b>Did it stop facing each way in turn: left, ahead, right, ahead, backwards and ahead again?</b></p><div class="button-row"><button type="button" class="primary" data-at="turn-yes">Yes, it faced each way</button><button type="button" class="secondary" data-at="turn-no">No, it missed one</button></div>`
        :!t.live?'<p class="hint">The test runs in Torque Debug, the live readings Calibrate uses. It can run once they are on.</p>'
        :`<div class="button-row"><button type="button" class="${t.checked?'secondary':'primary'}" data-at="turn-run"${t.busy?' disabled':''}>${t.checked||t.last?'Run it again':'Run the turn test'}</button>${t.busy?'<span class="hint">A check or a tune is running in Mechanisms.</span>':''}</div>${t.checked?'<p class="cal-sense-result"><span class="rs-pill ok">Checked</span> It faced each way.</p>':''}${t.last?.rows?.length?list(t.last.rows):''}`;
      return `<h2>IMU turn test</h2><p class="hint">This checks that the robot turns to the right heading, using only ${src}. Put the robot on the floor with room to turn. Torque turns it to 90°, 0°, −90°, 0°, 180° and back to 0°, slowing as it nears each one, by the turning numbers IMU tuning found. 0° is the way the robot faces as the test starts, and turning left is positive. Nothing is sent to the robot. The Starter Mecanum also has this test as a route in Simulate, called “IMU turn test”.</p>
        ${body}${t.said&&!run?`<p class="cal-sense-note" role="status">${esc(t.said)}</p>`:''}`;}
    function drawTurn(){const card=box.querySelector?.('[data-at-turn-card]');if(!card)return;const t=o.turnTest?.();
      if(!t){if(!card.hidden){card.hidden=true;card.innerHTML='';turnDrawn='';}return;}
      const html=turnHtml(t,!o.connected());card.hidden=false;if(html!==turnDrawn){turnDrawn=html;card.innerHTML=html;}
      const h=card.querySelector('[data-at-turn-heading]');if(h&&t.running){const v=deg(t.running.h);if(h.textContent!==v)h.textContent=v;}}
    // The pop-up: the name, then what to do with it (send it, or only keep it).
    function ask(sendAfter){const d=box.querySelector('dialog.at-name');if(!d)return;const route=o.route(),input=d.querySelector('input'),go=d.querySelector('[data-at-go]');input.value=nameOf(o,route);go.textContent=sendAfter?'Send to robot':'Save the name';d.returnValue='';
      d.onclose=()=>{if(d.returnValue!=='go')return render();const next=cleanName(input.value);o.name.set(next===defaultName(route)?'':next);said='';codeKey='';code=null;drawn='';
        if(!sendAfter)return render();sending=true;render();
        Promise.resolve().then(()=>o.code()).then(out=>{code=out;codeKey='';return Promise.resolve(o.send(out)).then(t=>{o.sent.set(JSON.stringify({sig:sig(out.source),name:nameOf(o,o.route()),at:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}));said=t||'';});})
          .catch(e=>{said=`It was not sent: ${e?.message||e}`;}).finally(()=>{sending=false;drawn='';render();});};
      if(typeof d.showModal==='function')d.showModal();else d.setAttribute('open','');input.focus();input.select?.();}
    box.addEventListener('change',e=>{const s=e.target.closest?.('[data-at-route]');if(!s||s.value===o.activeRoute?.())return;said='';void Promise.resolve(o.pickRoute?.(s.value)).then(()=>{drawn='';render();});});
    box.addEventListener('click',e=>{const a=e.target.closest?.('[data-at]')?.dataset.at;if(!a)return;const note=t=>{savedNote=t;const n=box.querySelector('[data-at-saved]');if(n)n.textContent=t;drawn='';};
      if(a==='run')return void o.toRun?.();
      if(a==='turn-run'||a==='turn-stop'||a==='turn-yes'||a==='turn-no'||a==='turn-live'){({'turn-run':()=>o.turnRun?.(),'turn-stop':()=>o.turnStop?.(),'turn-yes':()=>o.turnAnswer?.(true),'turn-no':()=>o.turnAnswer?.(false),'turn-live':()=>o.turnLive?.()})[a]();return drawTurn();}if(a==='send')return o.connected()?ask(true):render();if(a==='rename')return ask(false);if(!code)return;
      if(a==='save')return void Promise.resolve(o.saveFile(code.name,code.source)).then(f=>note(f?`Saved to ${f}`:''),x=>note(`It was not saved: ${x?.message||x}`));
      if(a==='copy')return void Promise.resolve(o.copy(code.source)).then(()=>note('Copied.'),()=>note('It could not be copied. Open See the code and copy it from there.'));});
    return {refresh:render,turn:drawTurn,name:()=>nameOf(o,o.route())};}
  return {create,cleanName,defaultName,facts};});
