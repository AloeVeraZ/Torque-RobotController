'use strict';
// The left turn by hand, for each heading sensor the robot has (a hub's IMU, a Pinpoint): Calibrate → Electronics' step for it,
// and the pop-up that measures the turn, which IMU tuning in Calibrate → Mechanisms opens too. Nothing moves by itself: the
// person stands behind the robot and turns it to its left. What a turn found is kept by DeckLinks (ui/sim-links.js:
// keepLeft, leftOf, leftWords), where every part of Calibrate reads which way is left.
//  photo({wheel, turn}): the robot seen from behind (ui/assets/calibrate/robot-back.avif, a team's own robot cut out of its
//    photo), with one wheel marked (frontLeft, frontRight, backLeft, backRight) or turning to its left (turn:'left').
//  pane(o): the Electronics step for one heading sensor. o: {name, kind:'imu'|'pinpoint', where (the hub, in words, for a hub's
//    IMU), alone (a Pinpoint with no pods: the robot's IMU), section (a Pinpoint with pods: only its left turn), turnsBy (the
//    robot turns by this one, as IMU tuning reads it), left (DeckLinks.leftOf), words (DeckLinks.leftWords), old (taken from an
//    earlier IMU tuning), disabled}. Its button is [data-elec-left], which Electronics answers by opening leftDialog.
(function(root){
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const L=()=>root.DeckLinks;
  function photo({wheel='',turn=''}={}){return `<figure class="robot-photo"${wheel?` data-wheel="${esc(wheel)}"`:''}${turn?` data-turn="${esc(turn)}"`:''}><img src="assets/calibrate/robot-back.avif" alt="The robot seen from behind" draggable="false"></figure>`;}
  function pane(o){const l=o.left,w=o.words||{said:'',note:'',stale:false},old=o.old&&!w.stale?' Torque took this from an earlier IMU tuning. Turn it left by hand to confirm it.':'';
    const how=o.kind==='imu'?'Nothing turns the IMU by itself, so you turn the robot once by hand. That tells Torque which way is left, and IMU tuning uses it.'
      :o.alone?'This Pinpoint has no pods, so it is the robot’s IMU. Turn the robot once by hand to tell Torque which way is left. IMU tuning uses it.'
      :'The robot turns by this Pinpoint’s heading. Turn the robot once by hand to tell Torque which way is left. IMU tuning uses it.';
    return `${o.section?'<h4 class="cal-group-title">Which way is left</h4>':''}<p class="hint">${how}</p><div class="cal-elec-controls"><button type="button" class="${l||o.section?'secondary':'primary'}" data-elec-left${o.disabled?' disabled':''}>${l?'Turn it left again':'Turn it left by hand'}</button></div>${l?`<p class="${w.stale?'cal-sense-note bad':'cal-sense-result'}" data-elec-left-said>${esc(w.said+old)}</p>${w.note?`<p class="cal-sense-note bad" data-elec-left-note>${esc(w.note)}</p>`:''}`:''}`;}
  // The left turn's pop-up, for Electronics and for IMU tuning. Nothing moves by itself: the person turns the robot and presses
  // Done, and Torque measures the turn from the live readings (leftTurn). o: {listen(fn) -> stop, kind:'hub'|'pinpoint', name,
  // where (the hub, in words), mount (Setup's facing of the hub, DeckSimConfig.hubMounting), alone, flips(record) (true when it
  // says the heading counts the other way from the turn IMU tuning ran with: the pop-up asks before keeping it), done(record,
  // {flipped}), cancel()}.
  // Enter is Done, Esc is Cancel. -> {close}
  function leftDialog(o){const dlg=document.createElement('dialog'),samples=[];let off=null,shut=false;
    dlg.className='cal-hand-dialog cal-left-dialog';dlg.setAttribute('aria-labelledby','cal-left-title');
    dlg.innerHTML=`<h2 id="cal-left-title">Turn the robot to its left</h2><p>Stand behind the robot, facing the way it faces. Keep it flat on the floor. Turn it about a quarter turn to your left, then press Done.</p><p class="cal-sense-result">Turned: <b class="reading" data-left-turned>0.0</b>°</p><p class="hint" role="status" data-left-said></p><div class="button-row" data-left-buttons><button type="button" class="primary" data-left="done">Done</button><button type="button" class="secondary" data-left="cancel">Cancel</button></div>`;
    const say=t=>{const x=dlg.querySelector('[data-left-said]');if(x)x.textContent=t;};
    // A turn that flips a tuned robot is not kept until the person says it was a turn to the left.
    let pending=null;const BUTTONS='<button type="button" class="primary" data-left="done">Done</button><button type="button" class="secondary" data-left="cancel">Cancel</button>';
    // Redrawn buttons take the focus with them: it goes to the safe one (Turn it again on the question, Done after it), never to Keep it.
    const buttons=(html,focus)=>{const x=dlg.querySelector('[data-left-buttons]');if(x){x.innerHTML=html;x.querySelector(`[data-left="${focus}"]`)?.focus();}};
    const close=()=>{if(shut)return;shut=true;off?.();if(dlg.open)dlg.close();dlg.remove();};
    off=o.listen((f,v)=>{if(shut||pending)return;samples.push({t:Number.isFinite(f?.t)?f.t:performance.now(),v:v||{}});if(samples.length>3000)samples.shift();const r=L().leftTurn(o.kind,o.name,samples),x=dlg.querySelector('[data-left-turned]');if(x)x.textContent=r.turned.toFixed(1);if(r.ok)say('');});
    const done=()=>{const r=L().leftTurn(o.kind,o.name,samples);
      if(!samples.length)return say('No reading from the robot yet. Wait a moment, then turn it.');
      if(r.unread)return say(o.kind==='pinpoint'?`Torque Debug gets no reading from ${o.name}. Check that it is in the active configuration and plugged into an I2C port.`:`Torque Debug gets no reading from ${o.name}. Check that it is in the robot’s active configuration.`);
      // Tipped, or a rate and a yaw that disagree: nothing is kept, and the next turn is measured from where it is now.
      if(r.tilted){samples.length=0;return say('The robot tipped while it turned. Keep it flat on the floor and turn it to your left again.');}
      if(r.disagree){samples.length=0;return say('The IMU’s turn rate and its heading disagreed about which way the robot turned, so Torque did not keep it. Turn it to your left again.');}
      if(r.turned<3)return say(`It has hardly changed (${r.turned.toFixed(1)}°). Keep turning the robot to your left, about a quarter turn in all.`);
      if(!r.ok)return say(`It has turned ${r.turned.toFixed(1)}° so far. Keep turning it to your left, about a quarter turn in all, then press Done.`);
      const rec={name:o.name,kind:o.kind,axis:r.axis,sign:r.sign,turned:+r.turned.toFixed(1),...(o.where?{where:o.where}:{}),...(o.mount&&(!o.where||o.where==='Control Hub')?{mount:L().mountOf(o.mount)}:{}),...(o.alone?{alone:true}:{}),at:new Date().toISOString()};
      if(o.flips?.(rec)){pending=rec;say('This turn says left is the other way from the turn Torque tuned with. If you turned it to your left, press Keep it, then press Run test again in Calibrate → Mechanisms → IMU tuning. If not, press Turn it again.');
        buttons('<button type="button" class="primary" data-left="again">Turn it again</button><button type="button" class="secondary" data-left="keep">Keep it</button><button type="button" class="secondary" data-left="cancel">Cancel</button>','again');return;}
      close();o.done?.(rec,{flipped:false});};
    const keep=()=>{const rec=pending;if(!rec)return;close();o.done?.(rec,{flipped:true});};
    const again=()=>{pending=null;samples.length=0;say('');buttons(BUTTONS,'done');const x=dlg.querySelector('[data-left-turned]');if(x)x.textContent='0.0';};
    const cancel=()=>{close();o.cancel?.();};
    dlg.addEventListener('cancel',e=>{e.preventDefault();cancel();});
    dlg.addEventListener('click',e=>{const b=e.target.closest('[data-left]');if(!b)return;const a=b.dataset.left;if(a==='done')done();else if(a==='keep')keep();else if(a==='again')again();else cancel();});
    dlg.addEventListener('keydown',e=>{if(e.key==='Enter'&&!pending&&!e.target?.closest?.('button')){e.preventDefault();done();}});
    document.body.append(dlg);dlg.showModal();return {close,done};}
  root.DeckImuLeft={photo,pane,leftDialog};
})(typeof globalThis==='object'?globalThis:this);
