(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckMotorCheck=api;})(typeof globalThis==='object'?globalThis:this,()=>{
  'use strict';
  // Is each motor plugged in? Torque gives one motor a short, low-power pulse through Torque Debug and reads the current it
  // draws. A motor on its port draws some current even at low power, more when it is held still; a port with no motor on it
  // reads about 0 A. Setup → Configure's Check and Check motors use it, and anything that is about to move the robot can
  // ask first: motorsOn(names) → [{name, result: 'on' | 'off' | 'unknown', amps, why, text}].
  // Torque Debug reads one motor's current a loop, in turn, so a frame can carry a reading from an earlier loop. Each motor's
  // row in a frame ends with how many times its current has been read (src/onbot/TorqueDebug.java motorReads), and only a
  // reading whose count has gone up is taken.
  // decide() only decides; create() runs it on the robot.
  const POWER=.2,MAX_POWER=.25;// the pulse, and the most it may ever be
  const MIN_MS=400,MAX_MS=1200;// the pulse lasts at least this, and longer until the motor's current has been read twice, up to MAX_MS
  const RESEND_MS=100;// Torque Debug's watchdog stops a motor 300 ms after it was last told
  const IDLE_MS=1500;// how long the readings before the pulse may take
  // Amps. A port with nothing on it reads 0 to a few hundredths; a motor turning freely at 20 % draws a tenth of an amp or more
  // (goBILDA's no-load current is 0.25 A at 12 V, REV's HD Hex about 0.4 A). Between the two Torque does not guess.
  const ON_AMPS=.1,OFF_AMPS=.04;
  const WORDS={on:'Plugged in',off:'Draws no current: check its cable and port',unknown:'Couldn’t tell'};
  const finite=Number.isFinite;
  const median=list=>{const s=[...list].sort((a,b)=>a-b),n=s.length;return n?n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2:NaN;};
  const textOf=(result,why)=>result==='unknown'&&why?`${WORDS.unknown}: ${why.charAt(0).toLowerCase()}${why.slice(1)}`:WORDS[result];
  // idle: the motor's fresh current readings (A) just before the pulse, at 0 power. during: those during it, the first one
  // after the power came on left out.
  function decide({idle=[],during=[]}={}){
    const out=(result,amps,why='')=>({result,amps,why,text:textOf(result,why)});
    const on=during.filter(finite),still=idle.filter(finite);
    if(on.length<2)return out('unknown',NaN,'Too few current readings came back from the robot.');
    const base=still.length?median(still):0,noise=still.length?Math.max(...still.map(x=>Math.abs(x-base))):0,level=median(on)-base,top=Math.max(...on)-base;
    if(base>OFF_AMPS||noise>OFF_AMPS)return out('unknown',median(on),'It drew current before Torque turned it on. Stop anything else that runs it, then check again.');
    if(level>=Math.max(ON_AMPS,4*noise))return out('on',median(on));
    if(top<=Math.max(OFF_AMPS,2*noise))return out('off',median(on));
    return out('unknown',median(on),'It drew a little current, too little to be sure. Check again.');}
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  // debug: Torque Debug as ui/sim-debug.js gives it: running(), send(line) → Promise<bool>, listen(fn(frame)) → off,
  // latest() → {manifest, frame}, onEnd(fn) → off. One check at a time, one motor at a time, never above MAX_POWER, and every
  // pulse ends with the motor at 0 and then X (every output off), whatever happened. The one-at-a-time holds across every
  // create(): a second caller is told a check is already running, and stop() on any of them stops the one that is.
  let busy=false,stopNow=false;
  function create({debug}){
    async function checkOne(name,power,live){
      const m=debug.latest()?.manifest,i=(m?.motors||[]).indexOf(name);
      if(i<0)return decideWhy(`The robot’s configuration has no motor named “${name}”. Save the configuration, then check again.`);
      const now=debug.latest()?.frame;if(!now?.m?.[i])return decideWhy('No readings are coming from the robot yet.');
      if(now.m[i].length<6)return decideWhy('The robot’s Torque Debug is older than this Torque. Press Put Torque Debug on again in Setup → Debug.');
      if(now.tt||now.m.some(r=>finite(r?.[2])&&Math.abs(r[2])>.01))return decideWhy('Another motor is running on the robot. Stop it, then check again.');
      let last=now.m[i][5],powered=false,skipped=false;const idle=[],during=[];
      const off=debug.listen(f=>{const r=f?.m?.[i];if(!r)return;if(finite(r[2])&&Math.abs(r[2])>.01)powered=true;
        if(!(r[5]>last))return;last=r[5];if(!powered)idle.push(r[3]);else if(!skipped)skipped=true;else during.push(r[3]);});
      let keep=0;
      try{
        const t0=Date.now();while(idle.length<2&&Date.now()-t0<IDLE_MS){if(!live())return null;await wait(20);}
        if(!idle.length)return decideWhy('No current readings came back from the robot.');
        if(!live())return null;
        const line=`M\t${name}\t${power.toFixed(3)}`;if(!await debug.send(line))return null;keep=setInterval(()=>void debug.send(line),RESEND_MS);
        const t1=Date.now();while(Date.now()-t1<MAX_MS&&!(Date.now()-t1>=MIN_MS&&during.length>=2)){if(!live())return null;await wait(20);}
      }finally{clearInterval(keep);off();await debug.send(`M\t${name}\t0`);await debug.send('X');
        // Until the robot says the motor is at 0, so whatever runs next starts from still.
        const t2=Date.now();while(debug.running()&&Date.now()-t2<600){const r=debug.latest()?.frame?.m?.[i];if(r&&!(Math.abs(r[2])>.01))break;await wait(20);}}
      return decide({idle,during});}
    function decideWhy(why){return {result:'unknown',amps:NaN,why,text:textOf('unknown',why)};}
    // names: the motors, by their names in the robot's configuration. still(): false once the page that asked is left.
    // onStart(name) and onEach(result) as it goes. Every name comes back; those not reached have stopped: true.
    async function motorsOn(names,{still=()=>true,onStart=()=>{},onEach=()=>{},power=POWER}={}){
      const list=[...names],skip=why=>list.map(name=>({name,stopped:true,...decideWhy(why)}));
      if(busy)return skip('A check is already running.');if(!debug.running())return skip('Torque Debug is not running on the robot.');
      busy=true;stopNow=false;let ended=false;const offEnd=debug.onEnd?.(()=>{ended=true;})||(()=>{});
      const live=()=>!stopNow&&!ended&&debug.running()&&!!still(),p=Math.min(MAX_POWER,Math.max(.05,finite(+power)?+power:POWER)),out=[];
      try{for(const name of list){if(!live())break;onStart(name);const r=await checkOne(name,p,live);if(!r)break;const done={name,...r};out.push(done);onEach(done);}}
      finally{offEnd();busy=false;}
      for(const name of list.slice(out.length))out.push({name,stopped:true,...decideWhy('The check stopped before this motor.')});
      return out;}
    return {motorsOn,stop(){stopNow=true;},busy:()=>busy};}
  return {create,decide,WORDS,POWER,MAX_POWER,ON_AMPS,OFF_AMPS};
});
