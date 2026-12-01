(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.DeckImuDriveCal=value;})(typeof globalThis==='object'?globalThis:this,()=>{
  'use strict';
  // IMU drivetrain calibration, after the team's brief "IMU-based drivetrain auto-calibration" (FTC, 3 pages): which way each of
  // a four-wheel drivetrain's motors has to turn, found from the IMU alone.
  //   1. Still: the IMU's drift (bias) and noise with the robot at rest. Every threshold below is set from them.
  //   2. Measure: all 16 sign patterns of one small power P on front left, front right, back left, back right, as short pulses
  //      from rest, each pattern straight after its inverse (the brief's 8 pairs), so most of what one drives the other undoes.
  //      Each pulse's signed yaw change is kept. (Or the faster way: the 8 single-motor pulses.)
  //   3. Select: R, the pattern that turns the robot clockwise (seen from above: negative yaw) the most. Its inverse has to
  //      turn it counter-clockwise about as much, it has to lead the next pattern clearly, and a straight-line fit of yaw on
  //      the four powers has to agree motor by motor. Anything weak or unclear is turned down with a sentence.
  //   4. Derive: forward F = (R_FL, −R_FR, R_BL, −R_BR), backward −F, left turn −R. On a mecanum, slide right is F times
  //      (+, −, −, +), the standard roller layout: assumed, never measured here.
  //   5. Validate: the turns again, then forward, backward and (mecanum) the slides, each of which should hardly turn it.
  //   6. The result: each motor's direction, a confidence and plain sentences.
  //
  // What yaw cannot say: forward from backward, a slide from no motion at all, or which motor is on which wheel. The motors'
  // names give the wheels; whether the robot really drove toward its front is a person's answer (or the field camera's).
  // Yaw here is degrees counter-clockwise from above, as the IMU reads it with the facing Setup (or Electronics' left turn)
  // gives it. If that facing is upside down every motor comes out the wrong way round together, which is why the run asks.
  //
  // The only functions that send anything to the robot are sendPowers and sendStop in createRun, and sendPowers and sendStop in
  // leftTurnRun, all through link.send with Torque Debug's `M name power` and `X` lines.

  const finite=Number.isFinite;
  const wrap=d=>((d+180)%360+360)%360-180;
  const SLOTS=[{key:'frontLeft',label:'Front left',side:1},{key:'frontRight',label:'Front right',side:-1},{key:'backLeft',label:'Back left',side:1},{key:'backRight',label:'Back right',side:-1}];

  const LIMITS={
    power:.25,        // each test pulse
    maxPower:.3,      // no power above this is ever sent
    pulseS:.3,        // a test pulse
    settleS:.45,      // still after each pulse before its yaw is read
    stillS:1.2,       // the still reading at the start
    tickMs:100,       // powers sent again this often (Torque Debug lets go after 300 ms)
    floorDeg:2,       // a pulse that turned it less than this says nothing, however quiet the IMU
    noiseK:6,         // ... or less than this many times the IMU's still noise
    noisyDeg:1,       // an IMU that wanders more than this at rest is too noisy to use
    lead:1.5,         // the clockwise pattern turns it at least this many times as much as the next one
    pairRatio:.5,     // its inverse turns it back at least half as much
    repeatRatio:.6,   // repeated turns agree within this (smaller over larger)
    driftFrac:.35,    // a straight move may turn it at most this share of a test turn
    rateCap:200,      // degrees a second: faster than this the robot is spinning away
    awayDeg:150,      // turned this far from the start: stop
    trimDeg:5,trimTries:4, // the heading brought back within this between pulses
    runS:180,         // the whole run
    capS:.3           // a pulse runs at most its time plus this
  };

  // ---------------------------------------------------------------- patterns
  // The brief's 8 pairs: pattern A has front left +, and B is its inverse. Order FL, FR, BL, BR.
  const PAIRS=Array.from({length:8},(_,i)=>{const a=[1,i&4?-1:1,i&2?-1:1,i&1?-1:1];return [a,a.map(x=>-x)];});
  const PATTERNS=PAIRS.flat();
  // The fast way: each motor alone, forward then back.
  const SINGLES=[0,1,2,3].map(i=>{const a=[0,0,0,0];a[i]=1;return [a,a.map(x=>-x||0)];});
  const keyOf=p=>p.map(x=>x>0?'+':x<0?'-':'0').join('');
  const neg=p=>p.map(x=>-x||0);

  // ---------------------------------------------------------------- the still reading
  // samples [{t seconds, yaw degrees}] with the robot at rest -> {rate (deg/s drift), sd (deg, scatter about that line), n}
  function stillOf(samples){const s=(samples||[]).filter(x=>finite(x?.t)&&finite(x?.yaw));if(s.length<3)return {rate:0,sd:Infinity,n:s.length};
    const mt=s.reduce((a,x)=>a+x.t,0)/s.length,my=s.reduce((a,x)=>a+x.yaw,0)/s.length;let sxx=0,sxy=0;for(const x of s){sxx+=(x.t-mt)**2;sxy+=(x.t-mt)*(x.yaw-my);}
    const rate=sxx>0?sxy/sxx:0,sd=Math.sqrt(s.reduce((a,x)=>a+(x.yaw-my-rate*(x.t-mt))**2,0)/Math.max(1,s.length-2));return {rate,sd,n:s.length};}
  // The least yaw change that counts as a turn: above the floor and well above the IMU's noise.
  const threshold=still=>Math.max(LIMITS.floorDeg,LIMITS.noiseK*(finite(still?.sd)?still.sd:0));
  // A pulse's yaw change, the drift over its time taken out.
  const corrected=(dYaw,seconds,still)=>dYaw-(finite(still?.rate)?still.rate:0)*seconds;

  // ---------------------------------------------------------------- the fit
  // yaw ≈ b + k1·P1 + k2·P2 + k3·P3 + k4·P4 by least squares over rows [{pattern, dYaw}] (16 patterns or 8 singles).
  // -> {k: [4], b} | null
  function fitK(rows){const X=rows.map(r=>[1,...r.pattern]),y=rows.map(r=>r.dYaw),n=5;if(rows.length<n)return null;
    const A=Array.from({length:n},(_,i)=>[...Array.from({length:n},(_,j)=>X.reduce((t,x)=>t+x[i]*x[j],0)),X.reduce((t,x,k)=>t+x[i]*y[k],0)]);
    for(let c=0;c<n;c++){let p=c;for(let r=c+1;r<n;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r;[A[c],A[p]]=[A[p],A[c]];if(Math.abs(A[c][c])<1e-9)return null;
      for(let r=0;r<n;r++){if(r===c)continue;const f=A[r][c]/A[c][c];for(let j=c;j<=n;j++)A[r][j]-=f*A[c][j];}}
    const s=A.map((r,i)=>r[n]/r[i]);return {b:s[0],k:s.slice(1)};}

  // ---------------------------------------------------------------- select
  // rows: [{pattern, dYaw (corrected)}], every pattern at least once; still: stillOf. method: 'full' (the 16) or 'fast' (singles).
  // -> {ok, R, k, margin, pair, text?}
  function select(rows,still,method='full'){const thr=threshold(still),fit=fitK(rows);
    if(!fit)return {ok:false,text:'Not every pulse was measured, so Torque cannot tell which way the motors turn.'};
    const k=fit.k,top=Math.max(...k.map(Math.abs));
    // Each motor has to turn the robot by itself in the fit, or its direction is a guess.
    const per=method==='fast'?thr/2:thr/4,weak=SLOTS.filter((s,i)=>Math.abs(k[i])<Math.max(per,.15*top));
    if(method==='fast'){
      if(weak.length)return {ok:false,k,text:`${weak.map(s=>`The ${s.label.toLowerCase()} motor`).join(' and ')} hardly turned the robot by ${weak.length>1?'themselves':'itself'}. A wheel alone may not move it on this floor: use the full test.`};
      const R=k.map(x=>x>0?-1:1);return {ok:true,R,k,margin:NaN,pair:NaN,thr};}
    const by=new Map();for(const r of rows){const key=keyOf(r.pattern);if(!by.has(key))by.set(key,{pattern:r.pattern,list:[]});by.get(key).list.push(r.dYaw);}
    const mean=l=>l.reduce((a,b)=>a+b,0)/l.length;
    const ranked=[...by.values()].map(g=>({...g,mean:mean(g.list)})).sort((a,b)=>a.mean-b.mean),best=ranked[0],next=ranked[1];
    if(!best||-best.mean<thr)return {ok:false,k,text:`No pattern turned the robot more than ${(-(best?.mean||0)).toFixed(1)}° clockwise, and Torque needs ${thr.toFixed(1)}°. Check that the robot is on the floor, its battery is charged, and every motor gets power.`};
    const inv=by.get(keyOf(neg(best.pattern))),invMean=inv?mean(inv.list):NaN;
    if(!(invMean>=LIMITS.pairRatio*-best.mean))return {ok:false,k,text:`The clockwise pattern turned the robot ${(-best.mean).toFixed(1)}°, but its inverse turned it ${finite(invMean)?`${invMean.toFixed(1)}°`:'nothing'} the other way. They should match, so Torque cannot trust it. A wheel may be slipping or stuck.`};
    const margin=next.mean<0?-best.mean/-next.mean:Infinity;
    if(margin<LIMITS.lead)return {ok:false,k,text:`Two patterns turned the robot clockwise almost as much (${(-best.mean).toFixed(1)}° and ${(-next.mean).toFixed(1)}°), so Torque cannot tell which is right. Check that every wheel touches the floor and turns freely.`};
    for(const g of [best,inv])if(g.list.length>1){const m=g.list.map(Math.abs);if(g.list.some(x=>Math.sign(x)!==Math.sign(g.mean))||Math.min(...m)/Math.max(...m)<LIMITS.repeatRatio)return {ok:false,k,text:'The same pattern turned the robot by different amounts each time, so Torque cannot trust it.'};}
    if(weak.length)return {ok:false,k,text:`${weak.map(s=>`The ${s.label.toLowerCase()} motor`).join(' and ')} hardly ${weak.length>1?'add':'adds'} to the turn. ${weak.length>1?'They':'It'} may be unplugged, or ${weak.length>1?'their wheels':'its wheel'} off the floor.`};
    const R=best.pattern.slice();
    if(R.some((x,i)=>x!==(k[i]>0?-1:1)))return {ok:false,k,text:'The strongest clockwise pattern and the fit over all the pulses disagree about a motor, so Torque cannot trust either.'};
    return {ok:true,R,k,margin,pair:invMean/-best.mean,thr};}

  // ---------------------------------------------------------------- derive
  // R: the clockwise pattern. kind: 'mecanum' or 'tank'.
  // -> {cw, ccw, forward, reverse, right?, left? (mecanum slides, assumed from the layout), signs: [4] (1: positive power rolls
  //    that wheel forward, -1: it runs reversed)}
  function derive(R,kind='mecanum'){const F=[R[0],-R[1],R[2],-R[3]],out={cw:R.slice(),ccw:neg(R),forward:F,reverse:neg(F),signs:F.slice()};
    if(kind==='mecanum'){out.right=F.map((f,i)=>f*[1,-1,-1,1][i]);out.left=neg(out.right);}
    return out;}
  // Every motor the other way round: what to use when the robot drove backward on "forward" (the IMU's facing is upside down).
  function flipped(d){const o={};for(const [k,v] of Object.entries(d))o[k]=neg(v);return o;}

  // ---------------------------------------------------------------- validate
  // v: {cw: [dYaw], ccw: [dYaw], straight: [{id, label, dYaw}]} (corrected), still, select's result.
  // -> {ok, confidence (0..1), level ('high'|'medium'|'low'), reasons: [sentence], problems: [sentence]}
  function validate(v,still,sel){const thr=threshold(still),reasons=[],problems=[];
    const cw=v.cw||[],ccw=v.ccw||[],mags=[...cw.map(x=>-x),...ccw];
    if(!cw.length||!ccw.length)problems.push('The turns were not repeated, so nothing is checked.');
    if(cw.some(x=>x>-thr))problems.push('A repeated clockwise turn did not turn the robot clockwise.');
    if(ccw.some(x=>x<thr))problems.push('A repeated counter-clockwise turn did not turn the robot counter-clockwise.');
    const turnRatio=mags.length&&Math.max(...mags)>0?Math.min(...mags)/Math.max(...mags):0;
    if(!problems.length){if(turnRatio<LIMITS.repeatRatio)problems.push('The repeated turns were very different sizes, so a wheel may be slipping.');else reasons.push('The clockwise and counter-clockwise turns repeated, about the same size each way.');}
    const turn=mags.length?mags.reduce((a,b)=>a+b,0)/mags.length:0,most=Math.max(thr,LIMITS.driftFrac*turn);
    for(const s of v.straight||[]){if(!finite(s.dYaw))continue;if(Math.abs(s.dYaw)>most)problems.push(`${s.label} turned the robot ${Math.abs(s.dYaw).toFixed(1)}° ${s.dYaw>0?'counter-clockwise':'clockwise'}. A motor may be on another wheel than Setup → Configure says, or a wheel is slipping.`);}
    if(v.straight?.length&&!problems.some(p=>/turned the robot \d/.test(p)))reasons.push(`${v.straight.map(s=>s.label).join(', ').replace(/, ([^,]*)$/,' and $1')} hardly turned it, as straight moves should.`);
    const lead=finite(sel?.margin)?Math.min(1,(Math.min(sel.margin,4)-1)/2):.6,pair=finite(sel?.pair)?Math.min(1,sel.pair):.8;
    const confidence=problems.length?0:+Math.max(0,Math.min(1,.35*lead+.25*pair+.4*turnRatio)).toFixed(2);
    return {ok:!problems.length&&confidence>=.5,confidence,level:confidence>=.8?'high':confidence>=.5?'medium':'low',reasons,problems:problems.length||confidence>=.5?problems:['The results were too close to call, so Torque changed nothing.']};}

  // ---------------------------------------------------------------- reading the IMU
  // The robot's yaw, counter-clockwise positive as far as Torque knows (degrees, added up so it never wraps), from Torque
  // Debug's live readings. kind 'hub': up {axis 'X'|'Y'|'Z', sign} is the hub axis pointing up and which way (Electronics'
  // left turn, else Setup's facing); Z reads the yaw, X and Y add up their turn rates. kind 'pinpoint': its heading h.
  // -> read(values, tSeconds) -> yaw | null
  function yawReader(kind,name,up={axis:'Z',sign:1}){const sign=up?.sign===-1?-1:1;let total=0,last=null,lastT=null,seen=false;
    const rateKey=up?.axis==='X'?'wx':up?.axis==='Y'?'wy':null,key=kind==='pinpoint'?'h':'yaw';
    return (values,t)=>{const v=values||{};
      if(rateKey&&kind!=='pinpoint'){const r=v[`i:${name}:${rateKey}`];if(!finite(r))return seen?total:null;if(lastT!==null&&finite(t)&&t>lastT)total+=sign*r*(t-lastT);lastT=t;seen=true;return total;}
      const y=v[`i:${name}:${key}`];if(!finite(y))return seen?total:null;if(last!==null)total+=sign*wrap(y-last);last=y;seen=true;return total;};}

  // ---------------------------------------------------------------- the motor current check
  // The four drive motors drawing current before anything else moves: host.motorsOn(names), which the app gives as
  // DeckMotorCheck.create({debug}).motorsOn (ui/motor-check.js, a short low pulse a motor). Its answer is
  // [{name, result: 'on'|'off'|'unknown', stopped?}] (or {ok, off: [names], text}). A motor that is off stops everything; one
  // Torque could not tell about does not. With no check given (the simulated robot) it is skipped.
  // -> Promise<{ok, text?, skipped?}>
  async function motorsOn(names,labels,host){const fn=host?.motorsOn;if(typeof fn!=='function')return {ok:true,skipped:true};
    let r;try{r=await fn(names);}catch(e){return {ok:false,text:`Torque could not check the motors’ current (${e?.message||e}), so nothing moved.`};}
    if(Array.isArray(r)){if(r.some(x=>x?.stopped))return {ok:false,text:'Stopped.'};const off=r.filter(x=>x?.result==='off').map(x=>x.name);r={ok:!off.length,off};}
    if(r&&r.ok===false){const off=(r.off||[]).map(n=>labels?.[n]?`The ${labels[n].toLowerCase()} motor`:`The motor named ${n}`);
      return {ok:false,text:r.text||(off.length?`${off.join(' and ')} ${off.length>1?'draw':'draws'} no current: check ${off.length>1?'their cables and ports':'its cable and port'}.`:'A drive motor draws no current: check its cable and port.')};}
    return {ok:true};}

  // ---------------------------------------------------------------- the run
  // o: {link: {send(line), running(), values()}, clock: {now() s, wait(ms)}, names: [FL, FR, BL, BR motor names],
  //     yaw: read(values, t) (yawReader), kind ('mecanum'|'tank'), method ('full'|'fast'), askFront (true: ask the person
  //     whether forward went toward the front), away() -> bool, say(text), ask(question) -> Promise<'yes'|'no'|'stop'>,
  //     motorsOn(names) (optional), host}
  // -> {go() -> Promise<result>, stop(), state()}
  function createRun(o){const {link,clock}=o,names=o.names.slice(0,4),kind=o.kind||'mecanum',P=Math.min(LIMITS.maxPower,o.power||LIMITS.power),log=[];
    let armed=false,stopPressed=false,trace=[],yawNow=null,start=null,startT=0,t0=null,phase='';
    const now=()=>clock.now(),say=t=>{phase=t;o.say?.(t);};
    const end=text=>Object.assign(Error(text),{end:true});

    // ---- the only two functions that send to the robot
    // Each motor's power (pattern × P, clamped to LIMITS.maxPower), only while a pulse's stop checks are armed.
    function sendPowers(pattern,power){if(!armed||stopPressed)return false;names.forEach((n,i)=>link.send(`M\t${n}\t${Math.max(-LIMITS.maxPower,Math.min(LIMITS.maxPower,(pattern[i]||0)*power)).toFixed(3)}`));return true;}
    // Everything stops (Torque Debug's X).
    function sendStop(){armed=false;link.send('X');}
    function stop(){stopPressed=true;sendStop();}

    function look(){const t=now(),y=o.yaw(link.values?.()||{},t);if(finite(y)){trace.push({t,yaw:y});if(trace.length>400)trace.shift();yawNow=y;}return finite(y)?y:null;}
    // The robot's turn rate over at least the last quarter second (a reading repeated, then a jump, would read fast over less).
    function rate(){const b=trace.at(-1);if(!b)return 0;const a=[...trace].reverse().find(x=>b.t-x.t>=.25);return a?(b.yaw-a.yaw)/(b.t-a.t):0;}
    // Every stop, the first that fires: -> sentence | null
    function why(pulseStart,seconds){
      if(stopPressed)return 'Stopped.';
      if(o.away?.())return 'Stopped: Torque was hidden or Calibrate was left.';
      if(!link.running())return 'Stopped: the link to Torque Debug dropped.';
      if(now()-t0>LIMITS.runS)return 'Stopped: the run took too long.';
      if(finite(pulseStart)&&now()-pulseStart>seconds+LIMITS.capS)return 'Stopped: a pulse ran past its time.';
      if(yawNow===null)return 'Stopped: the IMU stopped giving readings.';
      if(Math.abs(rate())>LIMITS.rateCap)return `Stopped: the robot turned faster than ${LIMITS.rateCap}° a second, far more than a test pulse should.`;
      if(start!==null&&Math.abs(yawNow-start)>LIMITS.awayDeg)return 'Stopped: the robot turned too far from where it started.';
      return null;}
    // One pulse: the pattern every tick for `seconds`, every check before each send, then everything off and LIMITS.settleS
    // still. -> {dYaw (drift taken out), seconds}
    async function pulse(pattern,seconds=LIMITS.pulseS,power=P){const y0=look();if(y0===null)throw end('The IMU gives no reading.');const s0=now();let stopped=null;
      armed=true;
      // Sent every tick, the last wait cut to what is left, so a pulse lasts its time and no longer.
      const ticks=Math.max(1,Math.ceil(seconds*1000/LIMITS.tickMs-1e-6));
      try{for(let k=0;k<ticks;k++){look();stopped=why(s0,seconds);if(stopped)break;if(!sendPowers(pattern,power)){stopped='Stopped.';break;}await clock.wait(Math.min(LIMITS.tickMs,seconds*1000-k*LIMITS.tickMs));}}
      finally{sendStop();}
      if(stopped)throw end(stopped);
      await settle();const y1=look(),took=now()-s0;if(y1===null)throw end('The IMU stopped giving readings.');
      const r={dYaw:corrected(y1-y0,took,o.still||still),seconds:took};log.push({pattern:keyOf(pattern),power,dYaw:+r.dYaw.toFixed(2)});return r;}
    async function settle(){const until=now()+LIMITS.settleS;while(now()<until){look();const w=why(null,0);if(w)throw end(w);await clock.wait(50);}}
    let still=null;
    // Back to the start heading: short pulses of whichever measured pattern turns the other way, sized by how much it turned.
    // turners: [{pattern, dYaw}] seen so far.
    async function trim(turners){for(let i=0;i<LIMITS.trimTries;i++){const y=look();if(y===null)throw end('The IMU gives no reading.');const off=y-start-(still?.rate||0)*(now()-startT);if(Math.abs(off)<=LIMITS.trimDeg)return;
        const pick=turners.filter(t=>Math.sign(t.dYaw)===-Math.sign(off)&&Math.abs(t.dYaw)>=threshold(still)).sort((a,b)=>Math.abs(b.dYaw)-Math.abs(a.dYaw))[0];if(!pick)return;
        await pulse(pick.pattern,Math.max(.08,Math.min(LIMITS.pulseS,LIMITS.pulseS*Math.abs(off)/Math.abs(pick.dYaw))));}}

    async function go(){t0=now();const labels=Object.fromEntries(names.map((n,i)=>[n,SLOTS[i].label]));
      try{
        // Every drive motor draws current before anything moves.
        say('Checking that every drive motor is on.');const on=await (o.motorsOn?o.motorsOn(names):motorsOn(names,labels,o.host));
        if(!on.ok)return {ok:false,text:`${on.text} Nothing was changed.`,log};
        // The check pulses each motor: still again before the IMU is read at rest.
        if(!on.skipped)await clock.wait(LIMITS.settleS*2000);
        // 1. still
        say('Reading the IMU with the robot still.');const samples=[];const until=now()+LIMITS.stillS;
        while(now()<until){const y=look();if(y!==null)samples.push({t:now(),yaw:y});const w=why(null,0);if(w&&!/IMU/.test(w))throw end(w);await clock.wait(50);}
        if(samples.length<5)return {ok:false,text:'The IMU gives no reading. Check its name in Setup → Configure. Nothing was changed.',log};
        still=stillOf(samples);start=look();startT=now();if(still.sd>LIMITS.noisyDeg)return {ok:false,text:`The IMU wanders ${still.sd.toFixed(1)}° with the robot still. Check that the hub is screwed down and nothing touches the robot. Nothing was changed.`,log};
        // 2. measure
        const method=o.method==='fast'?'fast':'full',pairs=method==='fast'?SINGLES:PAIRS,rows=[];let n=0;
        for(const [a,b] of pairs){for(const p of [a,b]){n++;say(`Test pulse ${n} of ${pairs.length*2}.`);const r=await pulse(p);rows.push({pattern:p,dYaw:r.dYaw});}await trim(rows);}
        // 3. select, 4. derive
        const sel=select(rows,still,method);if(!sel.ok)return {ok:false,text:`${sel.text} Nothing was changed.`,log,rows,still};
        let d=derive(sel.R,kind),flip=false,front=null;
        // 5. validate: the turns twice each way, then the straight moves.
        const cw=[],ccw=[],straight=[],enc={};
        for(let i=0;i<2;i++){say('Turning clockwise to check.');cw.push((await pulse(d.cw)).dYaw);say('Turning counter-clockwise to check.');ccw.push((await pulse(d.ccw)).dYaw);await trim([{pattern:d.cw,dYaw:cw.at(-1)},{pattern:d.ccw,dYaw:ccw.at(-1)}]);}
        const turners=[{pattern:d.cw,dYaw:cw[0]},{pattern:d.ccw,dYaw:ccw[0]}];
        const drive=async(id,label,pattern)=>{say(`${label}.`);const e0=link.values?.()||{},r=await pulse(pattern),e1=link.values?.()||{};straight.push({id,label,dYaw:r.dYaw});
          if(id==='forward')names.forEach(nm=>{const k=`m:${nm}:pos`;if(finite(e0[k])&&finite(e1[k]))enc[nm]=e1[k]-e0[k];});return r;};
        await drive('forward','Drive forward',d.forward);
        if(o.askFront){const a=await o.ask?.('Did the robot just drive toward its front?');
          if(a==='stop'||a===undefined)throw end('Stopped.');
          if(a==='no'){// The IMU's facing is the other way up from what Torque took: every motor flips together.
            flip=true;d=flipped(d);straight.length=0;await drive('forward','Drive forward',d.forward);
            const b=await o.ask?.('Did it drive toward its front this time?');if(b!=='yes')throw end(b==='no'?'The robot did not drive toward its front either way. Check that the motors’ names in Setup → Configure are on the right wheels.':'Stopped.');}
          front=true;}
        await drive('reverse','Drive backward',d.reverse);
        if(kind==='mecanum'){await drive('right','Slide right',d.right);await drive('left','Slide left',d.left);}
        await trim(turners);
        const val=validate({cw:flip?ccw.map(x=>-x):cw,ccw:flip?cw.map(x=>-x):ccw,straight},still,sel);
        say('');
        return {ok:val.ok,text:val.ok?'':`${val.problems.join(' ')} Nothing was changed.`,method,R:d.cw,F:d.forward,signs:Object.fromEntries(names.map((nm,i)=>[nm,d.signs[i]])),
          imuFlipped:flip,front,confidence:val.confidence,level:val.level,reasons:val.reasons,problems:val.problems,still,rows,enc,select:sel,log,
          slidesAssumed:kind==='mecanum'};
      }catch(e){sendStop();if(e?.end)return {ok:false,stopped:/^Stopped/.test(e.message),text:`${e.message} Nothing was changed.`,log};throw e;}
      finally{sendStop();}}
    return {go,stop,state:()=>({phase,armed,log,yaw:yawNow,start})};}

  // ---------------------------------------------------------------- the automatic left turn (Calibrate → Mechanisms)
  // The robot turns itself to its left, with each motor's direction as Electronics checked it, while Torque Debug's readings
  // are kept; measure(samples) (DeckLinks.leftTurn for this sensor) says which axis turned and which way, exactly as the
  // turn by hand would. It stops once measure says turnDeg, or at capS.
  // o: {link: {send, running}, listen(fn) -> off, clock, powers: {name: power} (a left turn, before scaling), power,
  //     measure(samples) -> {ok, turned, ...}, away(), motorsOn(names) optional, host, labels}
  // samples are {t (ms), v} as leftTurn reads them. -> Promise<{ok, rec?: measure's answer, text?}>
  async function leftTurnRun(o){const {link,clock}=o,names=Object.keys(o.powers),samples=[],P=Math.min(LIMITS.maxPower,o.power||LIMITS.power),turnDeg=o.turnDeg||45,capS=o.capS||2;
    let armed=false,stopPressed=false;
    // ---- the only two functions that send to the robot here
    const sendPowers=()=>{if(!armed||stopPressed)return false;for(const n of names)link.send(`M\t${n}\t${Math.max(-LIMITS.maxPower,Math.min(LIMITS.maxPower,o.powers[n]*P)).toFixed(3)}`);return true;};
    const sendStop=()=>{armed=false;link.send('X');};
    const ctl={stop(){stopPressed=true;sendStop();}};o.control?.(ctl);
    const on=await (o.motorsOn?o.motorsOn(names):motorsOn(names,o.labels,o.host));if(!on.ok)return {ok:false,text:on.text};
    const off=o.listen((f,v)=>samples.push({t:finite(f?.t)?f.t:clock.now()*1000,v:v||{}}));
    try{await clock.wait(400);// still first, so the turn is measured from rest
      if(!samples.length)return {ok:false,text:'Torque Debug sends no readings, so Torque cannot watch the turn.'};
      const s0=clock.now();armed=true;let stopped=null;
      try{while(clock.now()-s0<capS){if(stopPressed){stopped='Stopped.';break;}if(o.away?.()){stopped='Stopped: Torque was hidden or Calibrate was left.';break;}if(!link.running()){stopped='Stopped: the link to Torque Debug dropped.';break;}
          const m=o.measure(samples);if(m.turned>=turnDeg)break;if(m.turned>LIMITS.awayDeg){stopped='Stopped: the robot turned too far.';break;}
          if(!sendPowers()){stopped='Stopped.';break;}await clock.wait(LIMITS.tickMs);}}
      finally{sendStop();}
      if(stopped)return {ok:false,stopped:true,text:stopped};
      await clock.wait(700);
      return {ok:true,rec:o.measure(samples)};}
    finally{off?.();sendStop();}}

  return {LIMITS,SLOTS,PAIRS,PATTERNS,SINGLES,keyOf,stillOf,threshold,corrected,fitK,select,derive,flipped,validate,yawReader,motorsOn,createRun,leftTurnRun};
});
