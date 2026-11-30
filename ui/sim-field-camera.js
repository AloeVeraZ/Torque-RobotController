(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.DeckFieldCamera=value;})(typeof globalThis==='object'?globalThis:this,()=>{
  'use strict';
  // Calibrate → Field camera: a camera high over the field finds the field from four tags near its corners and tracks the
  // robot from a fifth tag on top of it. A list on the left (Camera, Tags, Find the field, Watch) with one pane showing, and
  // beside them the one picture every entry uses: the field from above with the tags, the robot and the camera, and the
  // camera's own picture as a smaller inset (press it to swap them).
  //
  // The geometry is ui/field-camera-solve.js (DeckFieldSolve), the tags ui/field-camera-tags.js (DeckFieldTags), the runs
  // ui/field-camera-track.js (DeckFieldTrack). Pictures are read in ui/field-camera-worker.js, one frame at a time, so the
  // page never waits on them; frames that arrive while one is being read are dropped.
  //
  // Field frame: Simulate's (ui/sim-export.js): inches, origin at the field's bottom-left, +X right, +Y up, heading in
  // degrees counter-clockwise from +X. Nothing here talks to the robot.
  //
  //   o: {box, native (window.deck.fieldCamera, or null in a browser), store: {get() -> saved object|null, set(saved)},
  //       robot() -> {length, width, heightIn}, plan() -> {id, name, ticked, active, start: {x, y, heading}|null,
  //       samples: [{t, x, y, heading}]|null}, fieldArt() -> {url, pad}|null, toRun() (Simulate → Run & review),
  //       toAuto() (Export → Autonomous)}
  //   → {shown(on), refresh()}
  const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const finite=Number.isFinite,S=()=>globalThis.DeckFieldSolve,TG=()=>globalThis.DeckFieldTags,TR=()=>globalThis.DeckFieldTrack;
  const FIELD=144,W=1280,H=720,IDS=Array.from({length:16},(_,i)=>30+i),CORNERS=['Bottom-left','Bottom-right','Top-right','Top-left'];
  // The simulated camera: above the middle looking straight down, or outside the bottom wall, tilted, with a wide lens.
  const SIM={middle:{position:[72,72,120],target:[72,72.001,0],f:620,k1:0},side:{position:[72,-22,96],target:[72,54,0],f:900,k1:-.2}};
  const SMALL_PX=28,MOVING_IN_S=2,TURNING_DEG_S=5,STILL_S=2,FIND_MS=2000,MAX_FPS=15;
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),num=(v,d)=>finite(Number(v))&&v!==''&&v!==null?Number(v):d;
  const wrap=a=>((a%360)+540)%360-180;
  const r1=v=>(Math.round(v*10)/10).toFixed(1),r0=v=>String(Math.round(v));

  // ---------------------------------------------------------------- what is saved (project.calibration.fieldCamera)
  // {source: {kind: 'sim'|'local'|'pi', deviceId, label, pi, placement: 'middle'|'side'},
  //  tags: {corners: [{id, size}×4], robot: {id, size, height (null: Setup's robot height), dx, dy, yaw}},
  //  camera: {cam: {width, height, f, cx, cy, k1, k2, R, t}, source, at, fieldErrIn, rmsPx, within} | null, cameraHeight,
  //  recording: {at, route, seconds, samples: [[[t, x, y, heading]…≤64]…]} | null}
  function settings(raw){
    const r=raw&&typeof raw==='object'?raw:{},src=r.source||{},tg=r.tags||{},rb=tg.robot||{};
    const id=(v,d)=>IDS.includes(Number(v))?Number(v):d,size=(v,d)=>clamp(num(v,d),1,30);
    const corners=[30,31,32,33].map((d,i)=>{const c=Array.isArray(tg.corners)?tg.corners[i]||{}:{};return {id:id(c.id,d),size:size(c.size,6)};});
    const out={source:{kind:['sim','local','pi'].includes(src.kind)?src.kind:'sim',deviceId:typeof src.deviceId==='string'?src.deviceId.slice(0,200):'',label:typeof src.label==='string'?src.label.slice(0,120):'',pi:typeof src.pi==='string'?src.pi.slice(0,120):'',placement:src.placement==='side'?'side':'middle'},
      tags:{corners,robot:{id:id(rb.id,34),size:size(rb.size,6),height:finite(rb.height)?clamp(rb.height,0,60):null,dx:clamp(num(rb.dx,0),-30,30),dy:clamp(num(rb.dy,0),-30,30),yaw:wrap(num(rb.yaw,0))}},
      camera:null,cameraHeight:finite(r.cameraHeight)&&r.cameraHeight>0?clamp(r.cameraHeight,1,600):null,recording:null};
    const c=r.camera;if(c&&c.cam&&Array.isArray(c.cam.R)&&c.cam.R.length===3&&Array.isArray(c.cam.t)&&finite(c.cam.f))out.camera={cam:c.cam,source:String(c.source||''),at:String(c.at||''),fieldErrIn:num(c.fieldErrIn,null),rmsPx:num(c.rmsPx,null),within:num(c.within,null)};
    const rec=r.recording;if(rec&&Array.isArray(rec.samples))out.recording={at:String(rec.at||''),route:String(rec.route||''),seconds:num(rec.seconds,0),samples:rec.samples};
    return out;}
  const sourceKey=st=>st.source.kind==='sim'?'sim:'+st.source.placement:st.source.kind==='local'?'local:'+st.source.deviceId:'pi:'+st.source.pi;
  function layoutOf(st,robotHeight){
    const t=st.tags.robot,h=t.height??(finite(robotHeight)&&robotHeight>0?robotHeight:12);
    return S().layout({corners:st.tags.corners.map(c=>({id:c.id,size:c.size})),robot:{id:t.id,size:t.size,height:h,dx:t.dx,dy:t.dy,yaw:t.yaw}});}
  // A tag's size in the picture: the side of a square with its area, in pixels.
  function tagPx(q){let a=0;for(let i=0;i<4;i++){const p=q[i],n=q[(i+1)&3];a+=p[0]*n[1]-n[0]*p[1];}return Math.sqrt(Math.abs(a)/2);}
  // The corner tags that look too small, from the frames Find the field collected.
  function smallTags(frames,lay){const best=new Map();for(const list of frames)for(const d of list)best.set(d.id,Math.max(best.get(d.id)||0,tagPx(d.corners)));
    return lay.corners.map((c,i)=>({id:c.id,index:i,px:best.get(c.id)})).filter(c=>finite(c.px)&&c.px<SMALL_PX);}
  // How closely the robot is placed: the floor tags' fit, and half a pixel's worth of floor at the worst place on the field.
  function quality(cam,lay,fieldErrIn){
    let worst=0;for(const x of [12,72,132])for(const y of [12,72,132]){const p=S().precision(cam,lay,[x,y]);if(finite(p))worst=Math.max(worst,p);}
    const within=Math.max(.1,Math.hypot(finite(fieldErrIn)?fieldErrIn:0,.5*worst));
    return {within,text:`Torque places the robot to within about ${within<1?within.toFixed(1):r1(within)} in.`};}
  // Where the camera is, in a sentence.
  function cameraWords(cam){
    const d=S().describe(cam),[x,y,z]=d.position,inside=x>=0&&x<=FIELD&&y>=0&&y<=FIELD,out=Math.max(-x,x-FIELD,-y,y-FIELD,0);
    const where=inside?`over the field at (${r0(x)}, ${r0(y)}) in`:`${r0(out)} in outside the field`;
    const tilt=d.tiltDeg<4?'looking straight down':`tilted ${r0(d.tiltDeg)}° from straight down`;
    return `The camera is ${r0(z)} in above the floor, ${where}, ${tilt}, and sees ${r0(d.hfovDeg)}° across.`;}
  // A finished recording, kept small: about 5 samples a second, 600 at most, in rows of 64 (the saved project's limit).
  function decimate(samples,hz=5,max=600){const out=[];let next=-Infinity;for(const s of samples){if(s.t>=next){out.push(s);next=s.t+1/hz;}}
    if(out.length>max){const k=out.length/max;return Array.from({length:max},(_,i)=>out[Math.floor(i*k)]);}return out;}
  const round=(v,d)=>Math.round(v*10**d)/10**d;
  function pack(samples){const rows=samples.map(s=>[round(s.t,2),round(s.x,2),round(s.y,2),round(s.heading,1)]),out=[];for(let i=0;i<rows.length;i+=64)out.push(rows.slice(i,i+64));return out;}
  function unpack(chunks){return (Array.isArray(chunks)?chunks:[]).flat().filter(r=>Array.isArray(r)&&r.length===4&&r.every(finite)).map(([t,x,y,heading])=>({t,x,y,heading}));}
  // Where the simulated robot is at time u: still at the start for 2 s, the route's run, then still at the end for 3 s.
  function simPose(trace,start,u){
    const home=start&&[start.x,start.y,start.heading].every(finite)?start:{x:72,y:72,heading:90};
    if(!Array.isArray(trace)||trace.length<2)return {...home};
    const t0=trace[0].t,D=trace.at(-1).t-t0,cycle=2+D+3,w=((u%cycle)+cycle)%cycle;
    if(w<2)return pick(trace[0]);if(w>=2+D)return pick(trace.at(-1));
    const t=t0+w-2;let lo=0,hi=trace.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(trace[m].t<=t)lo=m;else hi=m;}
    const a=trace[lo],b=trace[hi],k=b.t>a.t?(t-a.t)/(b.t-a.t):0;
    return {x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k,heading:a.heading+wrap(b.heading-a.heading)*k};}
  const pick=s=>({x:s.x,y:s.y,heading:s.heading});
  // Recording: starts when the robot moves (keeping the half second before), stops once it has been still for 2 s or
  // gone from view for 2 s. Start and Stop take over until Stop is pressed.
  function recorder(){
    const r={on:false,manual:false,samples:[],recent:[],lastMove:-Infinity,lastSeen:-Infinity,speed:0};
    r.rates=()=>{const n=r.recent,last=n.at(-1);if(!last)return {speed:0,turn:0};const first=n.find(s=>s.t>=last.t-.4)||n[0],dt=last.t-first.t;
      return dt>.1?{speed:Math.hypot(last.x-first.x,last.y-first.y)/dt,turn:Math.abs(wrap(last.heading-first.heading))/dt}:{speed:0,turn:0};};
    // A sample: {t, x, y, heading}. Returns 'started', 'stopped' or ''.
    r.push=s=>{r.recent.push(s);while(r.recent.length&&r.recent[0].t<s.t-1)r.recent.shift();r.lastSeen=s.t;const {speed,turn}=r.rates();r.speed=speed;
      const moving=speed>MOVING_IN_S||turn>TURNING_DEG_S;if(moving)r.lastMove=s.t;
      if(!r.on){if(!moving)return '';r.on=true;r.manual=false;r.samples=r.recent.filter(q=>q.t>=s.t-.5);return 'started';}
      r.samples.push(s);if(r.samples.length>20000)r.samples.shift();
      if(!r.manual&&s.t-r.lastMove>=STILL_S){r.on=false;return 'stopped';}return '';};
    // No robot in this frame.
    r.miss=t=>{if(r.on&&!r.manual&&t-r.lastSeen>=STILL_S){r.on=false;return 'stopped';}return '';};
    r.start=t=>{r.on=true;r.manual=true;r.samples=r.recent.slice(-1);r.lastMove=t;};
    r.stop=()=>{const was=r.on;r.on=false;r.manual=false;return was;};
    // The finished run, from a little before it moved to a little after it stopped.
    r.take=()=>{const end=r.manual?Infinity:r.lastMove+.3;return r.samples.filter(s=>s.t<=end);};
    return r;}

  // ---------------------------------------------------------------- the page
  function create(o){
    const box=o.box;let st=settings(o.store.get()),view='camera',shown=false,big=null,clicked=false;
    let worker=null,busy=false,seq=0,sent=0,timer=0,lastDets=[],lastAt=0,size={w:0,h:0},fpsTimes=[],note='';
    let stream=null,video=null,devices=[],camErr='',camStarting=false,piState={on:false,busy:false,said:'',error:''},piOff=null;
    let finding=null,found=null,simClock=0,simLast=0,track={pose:null,seenAt:0,trail:[]},rec=recorder(),compare=null,recSaid='',printSaid='',piSaid='';
    const lay=()=>layoutOf(st,o.robot()?.heightIn);
    const cameraNow=()=>st.camera&&st.camera.source===sourceKey(st)?Object.assign({...st.camera.cam},S().describe(st.camera.cam)):null;
    const save=()=>{o.store.set(JSON.parse(JSON.stringify(st)));};
    const time=()=>performance.now()/1000;

    // The skeleton: rail, pane, stage. Only the rail and the pane are drawn again; the stage is updated in place.
    box.innerHTML=`<div class="cal-elec2 fc"><aside class="sim-garage cal-elec-list fc-rail" aria-label="Field camera steps"></aside><section class="cal-card fc-pane" data-fc-pane></section>
      <div class="fc-stage" data-fc-stage><figure class="fc-view fc-field" data-fc-field><svg class="fc-top" viewBox="0 0 144 144" role="img" aria-label="The field from above"></svg><button type="button" class="fc-swap" data-fc-swap aria-label="Show the field large"></button></figure>
      <figure class="fc-view fc-cam" data-fc-cam><canvas class="fc-pic" width="${W}" height="${H}" hidden></canvas><video class="fc-pic" muted playsinline hidden></video><svg class="fc-over" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg>
        <p class="fc-nopic hint" data-fc-nopic>No picture yet.</p><figcaption class="fc-fps" data-fc-fps></figcaption><button type="button" class="fc-swap" data-fc-swap aria-label="Show the camera’s picture large"></button></figure></div></div>`;
    const $=s=>box.querySelector(s),rail=$('.fc-rail'),pane=$('[data-fc-pane]'),stage=$('[data-fc-stage]'),top=$('.fc-top'),canvas=$('canvas.fc-pic'),over=$('.fc-over');video=$('video.fc-pic');
    const ctx=canvas.getContext('2d');

    // ---- the field from above
    function drawField(){
      const cam=cameraNow(),L=lay(),rb=o.robot()||{},art=o.fieldArt?.();
      let x0=-10,x1=FIELD+10,y0=-10,y1=FIELD+10;
      if(cam){const [cx,cy]=cam.position;x0=Math.min(x0,cx-10);x1=Math.max(x1,cx+10);y0=Math.min(y0,cy-10);y1=Math.max(y1,cy+10);}
      const side=Math.max(x1-x0,y1-y0),mx=(x0+x1)/2,my=(y0+y1)/2;top.setAttribute('viewBox',`${mx-side/2} ${FIELD-my-side/2} ${side} ${side}`);
      const Y=y=>FIELD-y,P=p=>`${p[0].toFixed(2)},${Y(p[1]).toFixed(2)}`;
      const tiles=art?`<image href="${esc(art.url)}" x="${-art.pad}" y="${-art.pad}" width="${FIELD+2*art.pad}" height="${FIELD+2*art.pad}" preserveAspectRatio="none"/>`
        :Array.from({length:36},(_,i)=>`<rect class="fc-tile" x="${(i%6)*24}" y="${Math.floor(i/6)*24}" width="24" height="24"/>`).join('');
      const corner=(c,i)=>{const q=S().tagCorners(c).map(P).join(' ');return `<g class="fc-tag" data-fc-tag="${c.id}"><polygon points="${q}"/><text x="${c.x}" y="${Y(c.y)+(i<2?-c.size/2-2:c.size/2+5.5)}">${c.id}</text></g>`;};
      let camera='';
      if(cam){const fp=cam.footprint.every(Boolean)?`<polygon class="fc-foot" points="${cam.footprint.map(p=>P([clamp(p[0],-400,544),clamp(p[1],-400,544)])).join(' ')}"/>`:'';
        const [cx,cy]=cam.position,aim=cam.aim;camera=`${fp}<g class="fc-camera">${aim?`<line x1="${cx}" y1="${Y(cy)}" x2="${aim[0]}" y2="${Y(aim[1])}"/>`:''}<circle cx="${cx}" cy="${Y(cy)}" r="3.2"/><text x="${cx}" y="${Y(cy)+(cy<0?8:-5)}">Camera</text></g>`;}
      const len=finite(rb.length)&&rb.length>0?rb.length:18,wid=finite(rb.width)&&rb.width>0?rb.width:18,t=L.robot;
      const robot=`<g class="fc-robot" data-fc-robot hidden><rect x="${-len/2}" y="${-wid/2}" width="${len}" height="${wid}" rx="1.5"/><path class="fc-front" d="M${len/2-4} -3 L${len/2-.8} 0 L${len/2-4} 3"/>
        <g transform="translate(${t.dx} ${-t.dy}) rotate(${-t.yaw})" class="fc-tag" data-fc-tag="${t.id}"><rect x="${-t.size/2}" y="${-t.size/2}" width="${t.size}" height="${t.size}"/><text x="0" y="${2}">${t.id}</text></g></g>`;
      top.innerHTML=`<g class="fc-ground">${tiles}<rect class="fc-wall" x="0" y="0" width="${FIELD}" height="${FIELD}"/></g>${camera}${L.corners.map(corner).join('')}
        <polyline class="fc-plan" data-fc-plan points=""/><polyline class="fc-trail" data-fc-trail points=""/>${robot}`;
      paintSeen();paintTrack();paintCompare();}
    function paintSeen(){const now=time(),seen=new Set(now-lastAt<.6?lastDets.map(d=>d.id):[]);for(const g of top.querySelectorAll('[data-fc-tag]'))g.classList.toggle('seen',seen.has(Number(g.dataset.fcTag)));}
    function paintTrack(){const g=top.querySelector('[data-fc-robot]'),p=track.pose;if(!g)return;g.toggleAttribute('hidden',!p);
      if(p){g.setAttribute('transform',`translate(${p.x.toFixed(2)} ${(FIELD-p.y).toFixed(2)}) rotate(${(-p.heading).toFixed(1)})`);g.classList.toggle('lost',time()-track.seenAt>.6);}
      const tr=top.querySelector('[data-fc-trail]');if(tr)tr.setAttribute('points',(compare?compare.actual:track.trail).map(s=>`${s.x.toFixed(1)},${(FIELD-s.y).toFixed(1)}`).join(' '));}
    function paintCompare(){const pl=top.querySelector('[data-fc-plan]');if(pl)pl.setAttribute('points',compare?compare.planned.map(s=>`${s.x.toFixed(1)},${(FIELD-s.y).toFixed(1)}`).join(' '):'');}

    // ---- the camera's picture
    function paintPicture(res){
      const w=res.width,h=res.height;if(size.w!==w||size.h!==h){size={w,h};over.setAttribute('viewBox',`0 0 ${w} ${h}`);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}}
      over.innerHTML=res.dets.map(d=>`<g class="fc-out"><polygon points="${d.corners.map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ')}"/><text x="${d.center[0].toFixed(1)}" y="${(d.center[1]+Math.max(14,tagPx(d.corners)*.75)).toFixed(1)}">${d.id}</text></g>`).join('');}
    function paintFps(){const now=performance.now();fpsTimes=fpsTimes.filter(t=>t>now-1000);const f=$('[data-fc-fps]');const live=now-lastAt*1000<1500;
      const text=live?`${fpsTimes.length} frames a second`:'';if(f&&f.textContent!==text)f.textContent=text;
      const say=$('[data-fc-camsay]');if(say){const t=cameraSays();if(say.textContent!==t)say.textContent=t;}}
    function cameraSays(){const now=time();if(now-lastAt>1.5)return '';const L=lay(),want=[...L.corners.map(c=>c.id),L.robot.id],seen=new Set(lastDets.map(d=>d.id)),missing=want.filter(id=>!seen.has(id));
      return missing.length?`Torque sees ${seen.size} of the 5 tags. Not in view: ${missing.join(', ')}.`:'Torque sees all 5 tags.';}

    // ---- frames
    function ensureWorker(){if(worker)return worker;try{worker=new Worker('field-camera-worker.js');worker.onmessage=e=>result(e.data);worker.onerror=()=>{busy=false;};}catch{worker=null;}return worker;}
    const ids=()=>{const L=lay();return [...L.corners.map(c=>c.id),L.robot.id];};
    // One frame at a time: the next is asked for when the last one's tags are back, at most MAX_FPS a second. A Pi pushes its
    // own frames, so for it this only keeps the frame rate and the robot's mark up to date.
    function loop(){timer=0;if(!active())return;paintFps();if(track.pose)paintTrack();const now=performance.now(),k=st.source.kind;
      if(k==='pi'||busy){timer=setTimeout(loop,250);return;}const wait=1000/MAX_FPS-(now-sent);if(wait>1){timer=setTimeout(loop,wait);return;}
      if(k==='sim')simFrame(now);else if(k==='local')localFrame(now);timer=setTimeout(loop,busy?250:30);}
    function simCamera(){const p=SIM[st.source.placement];return S().lookAt({position:p.position,target:p.target,f:p.f,width:W,height:H,k1:p.k1});}
    function simFrame(now){if(!ensureWorker())return;const dt=simLast?Math.min(.2,(now-simLast)/1000):0;simLast=now;if(!finding)simClock+=dt;
      const plan=o.plan?.()||{},pose=simPose(plan.samples,plan.start,simClock),L=lay(),cam=simCamera();
      const tags=[...L.corners.map(c=>({id:c.id,corners:S().tagCorners(c)})),{id:L.robot.id,corners:S().tagCorners(S().tagFromRobot(pose,L.robot))}];
      busy=true;sent=now;worker.postMessage({seq:++seq,kind:'sim',camera:{...cam},tags,seed:1+seq%97,ids:ids(),truth:pose,at:time()});}
    async function localFrame(now){if(!video||!stream||video.readyState<2||!ensureWorker())return;busy=true;sent=now;const at=time();
      try{const bmp=await createImageBitmap(video);if(!active()){bmp.close();busy=false;return;}worker.postMessage({seq:++seq,kind:'bitmap',bitmap:bmp,ids:ids(),at},[bmp]);}catch{busy=false;}}
    function result(r){busy=false;if(active()&&st.source.kind!=='pi'){clearTimeout(timer);timer=setTimeout(loop,Math.max(0,1000/MAX_FPS-(performance.now()-sent)));}if(r.error||!shown)return;const at=finite(r.at)?r.at:time();
      if(r.bitmap){ctx.drawImage(r.bitmap,0,0);r.bitmap.close?.();canvas.hidden=false;$('[data-fc-nopic]').hidden=true;}
      lastDets=r.dets;lastAt=at;fpsTimes.push(performance.now());paintPicture(r);paintSeen();
      if(finding){finding.frames.push(r.dets);finding.size={width:r.width,height:r.height};if(performance.now()>=finding.until&&finding.frames.length>=5)finishFind();}
      const cam=cameraNow();if(!cam)return;
      if(cam.width!==r.width||cam.height!==r.height){note='size';return;}note='';
      const L=lay(),d=r.dets.find(x=>x.id===L.robot.id);
      if(!d){if(rec.miss(at)==='stopped')recorded();return;}
      const p=S().robotPose(d,cam,L);if(!p)return;const pose={x:p.x,y:p.y,heading:wrap(p.heading)};
      track.pose=pose;track.seenAt=at;track.trail.push({t:at,...pose});while(track.trail.length>600)track.trail.shift();
      stage.dataset.pose=JSON.stringify({x:+pose.x.toFixed(3),y:+pose.y.toFixed(3),heading:+pose.heading.toFixed(2),truth:r.truth||null});
      const ev=rec.push({t:at,...pose});if(ev==='started'){compare=null;recSaid='';paintCompare();renderSoon();}if(ev==='stopped')recorded();
      if(view==='watch')readings();}
    function readings(){const p=track.pose,lost=!p||time()-track.seenAt>.6,set=(k,v)=>{const el=pane.querySelector(`[data-fc-read="${k}"]`);if(el&&el.textContent!==v)el.textContent=v;};
      set('x',lost?'–':r1(p.x));set('y',lost?'–':r1(p.y));set('heading',lost?'–':r0(p.heading));set('speed',lost?'–':r1(rec.speed));
      const s=pane.querySelector('[data-fc-rec]');if(s){const t=rec.on?(rec.manual?'Recording. Press Stop when the run is over.':'Recording. It stops once the robot has been still for 2 seconds.'):recSaid;if(s.textContent!==t)s.textContent=t;}
      const b=pane.querySelector('[data-fc=record]');if(b){const t=rec.on?'Stop':'Start recording';if(b.textContent!==t)b.textContent=t;}}

    // ---- the camera on this computer
    async function startLocal(){if(stream||camStarting)return;camStarting=true;camErr='';
      try{if(!navigator.mediaDevices?.getUserMedia)throw Object.assign(Error(''),{name:'NotSupportedError'});
        const ok=await o.native?.cameraAccess?.().catch(()=>'granted');if(ok&&ok!=='granted')throw Object.assign(Error(''),{name:'NotAllowedError'});
        const id=st.source.deviceId,s=await navigator.mediaDevices.getUserMedia({audio:false,video:{...(id?{deviceId:{exact:id}}:{}),width:{ideal:W},height:{ideal:H}}});
        if(!active()||st.source.kind!=='local'){s.getTracks().forEach(t=>t.stop());return;}
        stream=s;video.srcObject=s;video.hidden=false;canvas.hidden=true;$('[data-fc-nopic]').hidden=true;await video.play().catch(()=>{});
        const track_=s.getVideoTracks()[0],set=track_?.getSettings?.()||{};if(set.deviceId&&set.deviceId!==st.source.deviceId){st.source.deviceId=set.deviceId;st.source.label=track_.label||'';save();}
        await listDevices();kick();}
      catch(e){camErr=e?.name==='NotAllowedError'||e?.name==='SecurityError'?'Torque is not allowed to use the camera. On a Mac, turn on Torque in System Settings → Privacy & Security → Camera, then press Try again.'
        :e?.name==='NotFoundError'||e?.name==='OverconstrainedError'?(st.source.deviceId?'That camera is not plugged in. Plug it in or pick another, then press Try again.':'Torque cannot find a camera on this computer. Plug one in, then press Try again.')
        :e?.name==='NotReadableError'?'Another app is using this camera. Close it, then press Try again.':e?.name==='NotSupportedError'?'This window cannot use cameras.':`The camera did not start: ${e?.message||e}`;
        await listDevices();}
      finally{camStarting=false;render();}}
    function stopLocal(){if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}if(video){video.pause?.();video.srcObject=null;video.hidden=true;}}
    async function listDevices(){try{devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput').map((d,i)=>({id:d.deviceId,label:d.label||`Camera ${i+1}`}));}catch{devices=[];}}

    // ---- a Raspberry Pi
    async function piConnect(){const n=o.native;if(!n){piState={on:false,busy:false,said:'',error:'The Raspberry Pi camera works in the Torque app only.'};return render();}
      piState={on:false,busy:true,said:'',error:''};render();
      const idle={on:false,busy:false,said:'',error:''};
      try{const s=await n.piStatus(st.source.pi);st.source.pi=s.address;save();if(!active()||st.source.kind!=='pi'){piState=idle;return;}
        if(!piOff)piOff=n.onPiFrame(piFrame);await n.piStart(s.address);if(!active()||st.source.kind!=='pi'){piState=idle;void n.piStop().catch(()=>{});return;}
        piState={on:true,busy:false,said:s.ok?`Connected to ${s.camera||'the Pi’s camera'}, ${s.width} × ${s.height}.`:`Connected, but the Pi’s camera has a problem: ${s.error||'it is not sending pictures'}.`,error:''};}
      catch(e){piState={on:false,busy:false,said:'',error:String(e?.message||e)};}
      render();}
    function piStop(){if(piState.on||piState.busy||st.source.kind==='pi')void o.native?.piStop?.().catch(()=>{});piState={...piState,on:false,busy:false};}
    async function piFrame(f){if(!f)return;const at=time();if(f.ended){piState={on:false,busy:false,said:'',error:f.error||'The Pi stopped sending pictures.'};return render();}
      if(!active()||st.source.kind!=='pi'){void o.native?.piAck?.();return;}
      try{const bmp=await createImageBitmap(new Blob([f.bytes],{type:'image/jpeg'}));
        if(canvas.width!==bmp.width||canvas.height!==bmp.height){canvas.width=bmp.width;canvas.height=bmp.height;}ctx.drawImage(bmp,0,0);canvas.hidden=false;$('[data-fc-nopic]').hidden=true;
        if(!busy&&ensureWorker()&&performance.now()-sent>=1000/MAX_FPS){busy=true;sent=performance.now();worker.postMessage({seq:++seq,kind:'bitmap',bitmap:bmp,ids:ids(),at},[bmp]);}else bmp.close();}
      catch{}finally{void o.native?.piAck?.().catch(()=>{});}
      paintFps();if(track.pose)paintTrack();}

    // ---- Find the field
    function startFind(){if(finding)return;finding={until:performance.now()+FIND_MS,frames:[],size:null};found=null;render();kick();}
    function finishFind(){const f=finding;finding=null;const L=lay(),img=f.size||{width:W,height:H};
      let c;try{c=S().calibrate(f.frames,L,img,{cameraHeight:st.cameraHeight||undefined});}catch(e){c={ok:false,problems:[`Torque could not work it out: ${e.message}`],notes:[]};}
      const small=smallTags(f.frames,L);found={...c,small};
      if(c.ok&&c.camera){const cam=c.camera,q=quality(cam,L,c.fieldErrIn);
        st.camera={cam:{width:cam.width,height:cam.height,f:cam.f,cx:cam.cx,cy:cam.cy,k1:cam.k1,k2:cam.k2,R:cam.R,t:cam.t},source:sourceKey(st),at:new Date().toISOString(),fieldErrIn:c.fieldErrIn,rmsPx:c.rmsPx,within:q.within};
        found.quality=q.text;save();track={pose:null,seenAt:0,trail:[]};}
      drawField();render();}

    // ---- a finished recording, and the plan it is compared with
    function recorded(){const samples=rec.take();if(samples.length<5){recSaid='';return render();}
      const t0=samples[0].t,run=samples.map(s=>({...s,t:s.t-t0})),plan=o.plan?.()||{};
      st.recording={at:new Date().toISOString(),route:plan.id||'',seconds:run.at(-1).t,samples:pack(decimate(run))};save();
      recSaid=`Recorded ${r1(run.at(-1).t)} s of driving.`;compareNow(run);render();}
    function compareNow(run){compare=null;const plan=o.plan?.()||{};if(!run?.length||!plan.samples||plan.samples.length<3)return;
      try{const t0=plan.samples[0].t,planned=plan.samples.map(s=>({...s,t:s.t-t0})),res=TR().routeCompare(planned,run);compare={planned,actual:run,findings:res.findings||[],problems:res.problems||[]};}catch(e){compare={planned:[],actual:run,findings:[],problems:[String(e?.message||e)]};}
      paintCompare();paintTrack();}

    // ---- the list and the pane
    const tile=(key,badge,title,sub,done)=>`<button type="button" class="sim-tile cal-elec-tile${done?' done':''}" data-fc-view="${key}" aria-pressed="${view===key}"><span class="cal-elec-badge" aria-hidden="true">${badge}</span><span class="sim-tile-text"><b>${done?'<i class="cal-elec-tick" aria-label="done">✓</i> ':''}${esc(title)}</b><small>${esc(sub)}</small></span></button>`;
    const sourceName=()=>st.source.kind==='sim'?'Simulated camera':st.source.kind==='pi'?(st.source.pi?`Raspberry Pi at ${st.source.pi}`:'Raspberry Pi'):(st.source.label||'This computer');
    function railHtml(){const cam=cameraNow(),L=lay();
      return `<div class="cal-elec-listhead"><b>Field camera</b></div><div class="sim-garage-rail">${tile('camera','CAM','Camera',sourceName())}${tile('tags','TAG','Tags',`Corners ${L.corners.map(c=>c.id).join(', ')} · robot ${L.robot.id}`)}${tile('find','FIND','Find the field',cam?'Found':'Not found yet',!!cam)}${tile('watch','LIVE','Watch',!cam?'Find the field first':rec.on?'Recording':'Tracks the robot')}</div>`;}
    const seg=(attr,list,cur,label)=>`<div class="segmented" role="group" aria-label="${esc(label)}">${Object.entries(list).map(([k,v])=>`<button type="button" data-${attr}="${k}" aria-pressed="${k===cur}">${esc(v)}</button>`).join('')}</div>`;
    const field=(id,label,input)=>`<div class="cal-field"><label for="${id}">${label}</label>${input}</div>`;
    const numIn=(id,attr,v,{min,max,step=.25,ph=''}={})=>`<input id="${id}" type="number" ${attr} value="${v??''}"${min!==undefined?` min="${min}"`:''}${max!==undefined?` max="${max}"`:''} step="${step}"${ph?` placeholder="${esc(ph)}"`:''}>`;
    const idSel=(id,attr,v)=>`<select id="${id}" ${attr}>${IDS.map(i=>`<option value="${i}"${i===v?' selected':''}>${i}</option>`).join('')}</select>`;
    function cameraPane(){const k=st.source.kind;let body='';
      if(k==='sim')body=`<p class="hint">A drawn field with tags, for trying Field camera before you have a camera or tags. The robot drives the route from Simulate.</p>${field('fc-place','Where it hangs',seg('fc-place',{middle:'Above the middle',side:'Off to one side'},st.source.placement,'Where the camera hangs'))}`;
      else if(k==='local'){const opts=devices.length?devices.map(d=>`<option value="${esc(d.id)}"${d.id===st.source.deviceId?' selected':''}>${esc(d.label)}</option>`).join(''):`<option value="">${esc(st.source.label||'Looking for cameras…')}</option>`;
        body=`${field('fc-device','Camera',`<select id="fc-device" data-fc-device${devices.length?'':' disabled'}>${opts}</select>`)}${camErr?`<p class="notice bad">${esc(camErr)}</p><div class="button-row"><button type="button" class="secondary" data-fc="retry">Try again</button></div>`:''}`;}
      else body=`<p class="hint">Type the Pi’s address, then press Connect.</p><form class="fc-pi" data-fc-piform>${field('fc-pi','Address',`<input id="fc-pi" type="text" data-fc-pi value="${esc(st.source.pi)}" placeholder="raspberrypi.local" maxlength="120" autocomplete="off" spellcheck="false">`)}<div class="button-row"><button type="submit" class="primary"${piState.busy?' disabled':''}>${piState.busy?'Connecting…':piState.on?'Connect again':'Connect'}</button>${piState.on?'<button type="button" class="secondary" data-fc="pi-stop">Disconnect</button>':''}</div></form>
        ${piState.error?`<p class="notice bad">${esc(piState.error)}</p>`:piState.said?`<p class="hint">${esc(piState.said)}</p>`:''}
        <details class="fc-how"><summary>How to set up a Raspberry Pi</summary><p class="hint">A Raspberry Pi 4 or 5 with a USB webcam sends its picture to Torque over the network. Save the Pi files, copy the folder to the Pi, and run <code>sudo ./install.sh</code> in it. The installer prints the Pi’s address; type it above. The folder’s README says more.</p><div class="button-row"><button type="button" class="secondary" data-fc="pi-files"${o.native?'':' disabled'}>Save the Pi files…</button></div>${piSaid?`<p class="hint" role="status">${esc(piSaid)}</p>`:''}</details>`;
      return `<h2>Camera</h2>${seg('fc-src',{local:'This computer',pi:'Raspberry Pi',sim:'Simulated camera'},k,'Camera')}${body}<p class="hint" role="status" data-fc-camsay>${esc(cameraSays())}</p>`;}
    function tagsPane(){const L=lay(),t=st.tags.robot,rb=o.robot()||{},setupH=finite(rb.heightIn)&&rb.heightIn>0?rb.heightIn:null;
      const corner=(c,i)=>`<div class="fc-tagrow"><span>${CORNERS[i]} corner</span>${idSel(`fc-c${i}-id`,`data-fc-cid="${i}" aria-label="${CORNERS[i]} corner tag"`,c.id)}${numIn(`fc-c${i}-size`,`data-fc-csize="${i}" data-slider="off" aria-label="${CORNERS[i]} corner tag size in inches"`,c.size,{min:1,max:30})}<span class="fc-unit">in</span></div>`;
      return `<h2>Tags</h2><p class="hint">Lay a tag flat near each corner of the field, ${L.corners[0].x} in from both walls, and fix one flat on top of the robot, facing up. Sizes are the black square’s side.</p>
        <h3 class="cal-group-title">Corners</h3><div class="fc-tags">${st.tags.corners.map(corner).join('')}</div>
        <h3 class="cal-group-title">On the robot</h3><div class="fc-tags"><div class="fc-tagrow"><span>Robot</span>${idSel('fc-r-id','data-fc-rid aria-label="Robot tag"',t.id)}${numIn('fc-r-size','data-fc-r="size" data-slider="off" aria-label="Robot tag size in inches"',t.size,{min:1,max:30})}<span class="fc-unit">in</span></div></div>
        <div class="cal-fields fc-robot-fields">${field('fc-r-height','Height above the floor (in)',numIn('fc-r-height','data-fc-r="height"',t.height,{min:0,max:60,ph:setupH?`${setupH}, from Setup`:'12'}))}${field('fc-r-dx','Forward of the centre (in)',numIn('fc-r-dx','data-fc-r="dx"',t.dx||0,{min:-30,max:30}))}${field('fc-r-dy','Left of the centre (in)',numIn('fc-r-dy','data-fc-r="dy"',t.dy||0,{min:-30,max:30}))}${field('fc-r-yaw','Turned (degrees)',numIn('fc-r-yaw','data-fc-r="yaw"',t.yaw||0,{min:-180,max:180,step:1}))}</div>
        <p class="hint">Print the robot’s tag with its printed top towards the robot’s front, or type how far it is turned, counter-clockwise. Tags 30 to 45 are also this season’s game tags: cover any game tag with the same id as one of yours.</p>
        <div class="button-row"><button type="button" class="secondary" data-fc="print"${o.native?'':' disabled'}>Print the tags…</button></div>${printSaid?`<p class="hint" role="status">${esc(printSaid)}</p>`:''}`;}
    function findPane(){const cam=cameraNow(),old=st.camera&&!cam,f=found,straight=(f?.problems||[]).some(p=>/straight down/.test(p))||!!st.cameraHeight;
      const res=finding?'':f?(f.ok?`<p class="fc-quality">${esc(f.quality||'')}</p>`:'')+(f.problems||[]).map(p=>`<p class="notice ${f.ok?'warn':'bad'}">${esc(p)}</p>`).join('')
        :cam?`<p class="fc-quality">${esc(quality(cam,lay(),st.camera.fieldErrIn).text)}</p>`:'';
      const small=(!finding&&f?.small||[]).map(c=>`<p class="notice warn">The tag in the ${CORNERS[c.index].toLowerCase()} corner (tag ${c.id}) is only about ${r0(c.px)} pixels across in the picture. Move the camera higher or nearer to it, or print that tag bigger.</p>`).join('');
      const notes=!finding&&f?.ok?(f.notes||[]).map(n=>`<p class="hint">${esc(n)}</p>`).join(''):'';
      return `<h2>Find the field</h2><p class="hint">Put the robot on the field with its tag in view, keep everything still, then press Find the field. It takes about 2 seconds.</p>
        <div class="button-row"><button type="button" class="primary" data-fc="find"${finding?' disabled':''}>${finding?'Looking…':cam?'Find the field again':'Find the field'}</button></div>
        ${straight?field('fc-height','Camera height above the floor (in)',numIn('fc-height','data-fc-height data-slider="off"',st.cameraHeight,{min:1,max:600,step:1})):''}
        ${old&&!f?'<p class="notice warn">Torque found the field with another camera. Press Find the field for this one.</p>':''}
        <div class="fc-result" data-fc-result>${res}${small}${notes}${cam&&!finding?`<p class="hint">${esc(cameraWords(cam))}</p>`:''}</div>`;}
    function watchPane(){const cam=cameraNow(),plan=o.plan?.()||{};
      if(!cam)return `<h2>Watch</h2><p class="hint">Find the field first, so Torque knows where the field is.</p><div class="button-row"><button type="button" class="primary" data-fc-go="find">Open Find the field</button></div>`;
      const r=(k,label,unit)=>`<div class="fc-reading"><dt>${label}</dt><dd><span class="reading" data-fc-read="${k}">–</span> <small>${unit}</small></dd></div>`;
      const what=plan.samples?`The run is compared with “${esc(plan.name||'the route')}” from Simulate.`:plan.ticked&&!plan.active?`“${esc(plan.name)}” is the Field camera run. Open it in Simulate → Run &amp; review and run it there, so Torque has its plan to compare with.`
        :`Run “${esc(plan.name||'the route')}” in Simulate → Run &amp; review first, so Torque has its plan to compare with.`;
      const list=compare?(compare.findings.length?`<ul class="fc-findings">${compare.findings.map(x=>`<li>${esc(x.text)}</li>`).join('')}</ul>`:compare.problems.length?compare.problems.map(p=>`<p class="notice warn">${esc(p)}</p>`).join(''):'<p class="hint">The robot drove the route as Simulate planned it.</p>'):'';
      return `<h2>Watch</h2><dl class="fc-readings">${r('x','X','in')}${r('y','Y','in')}${r('heading','Heading','°')}${r('speed','Speed','in/s')}</dl>
        ${note==='size'?'<p class="notice warn">The picture is a different size from when Torque found the field. Press Find the field again.</p>':''}
        <div class="button-row"><button type="button" class="secondary" data-fc="record">${rec.on?'Stop':'Start recording'}</button></div><p class="hint" role="status" data-fc-rec>${esc(recSaid)}</p>
        <p class="hint">Recording starts when the robot moves and stops once it has been still for 2 seconds.</p>
        <h3 class="cal-group-title">Compared with the plan</h3><p class="hint">${what}</p>${plan.samples?'':'<div class="button-row"><button type="button" class="secondary" data-fc-go="run">Open Run &amp; review</button></div>'}
        ${list}${compare?'<p class="hint fc-legend"><i class="fc-key-plan"></i> Planned <i class="fc-key-run"></i> Driven</p>':''}`;}
    let renderQueued=false,paneHtml='';const renderSoon=()=>{if(renderQueued)return;renderQueued=true;queueMicrotask(()=>{renderQueued=false;render();});};
    function render(){if(!shown)return;rail.innerHTML=railHtml();
      const html=view==='camera'?cameraPane():view==='tags'?tagsPane():view==='find'?findPane():watchPane();
      // Typing is not interrupted: while a box in the pane has focus it is left as it is, and drawn again once focus leaves it.
      const typing=pane.contains(document.activeElement)&&document.activeElement.matches?.('input');
      if(paneHtml!==html&&!typing){paneHtml=html;pane.innerHTML=html;}
      if(view==='watch')readings();paintFps();
      const want=clicked?big:(view==='camera'?'cam':'field');stage.dataset.big=want;}

    // ---- what the person does
    box.addEventListener('click',e=>{const t=e.target.closest?.('[data-fc-view],[data-fc-src],[data-fc-place],[data-fc],[data-fc-go],[data-fc-swap]');if(!t)return;
      if(t.dataset.fcView||t.dataset.fcGo){const v=t.dataset.fcView||t.dataset.fcGo;if(v==='run')return void o.toRun?.();view=v;clicked=false;return render();}
      if(t.hasAttribute('data-fc-swap')){clicked=true;big=stage.dataset.big==='cam'?'field':'cam';return render();}
      if(t.dataset.fcSrc){if(t.dataset.fcSrc===st.source.kind)return;switchSource(t.dataset.fcSrc);return;}
      if(t.dataset.fcPlace){if(t.dataset.fcPlace===st.source.placement)return;st.source.placement=t.dataset.fcPlace;save();resetPicture();drawField();return render();}
      const a=t.dataset.fc;
      if(a==='find')return startFind();
      if(a==='retry'){camErr='';stopLocal();void startLocal();return render();}
      if(a==='pi-stop'){piStop();piState={on:false,busy:false,said:'',error:''};resetPicture();return render();}
      if(a==='record'){if(rec.on){rec.stop();recorded();}else{rec.start(time());compare=null;recSaid='';paintCompare();}return readings();}
      if(a==='pi-files'){piSaid='';void Promise.resolve(o.native?.savePiFiles()).then(p=>{piSaid=p?`Saved to ${p}. Copy that folder to the Pi.`:'';render();},x=>{piSaid=`They were not saved: ${x?.message||x}`;render();});return;}
      if(a==='print'){printSaid='';const L=lay(),list=[...L.corners.map((c,i)=>({id:c.id,size:c.size,name:`${CORNERS[i]} corner`})),{id:L.robot.id,size:L.robot.size,name:'On top of the robot'}];
        void Promise.resolve(o.native?.printTags(list)).then(p=>{printSaid=p?`Saved to ${p}. Print it at actual size, one tag on each page.`:'';render();},x=>{printSaid=`It was not saved: ${x?.message||x}`;render();});}});
    box.addEventListener('change',e=>{const t=e.target;
      if(t.matches('[data-fc-device]')){const d=devices.find(x=>x.id===t.value);st.source.deviceId=t.value;st.source.label=d?.label||'';save();stopLocal();resetPicture();void startLocal();return render();}
      if(t.matches('[data-fc-cid]')){st.tags.corners[+t.dataset.fcCid].id=Number(t.value);return tagsChanged();}
      if(t.matches('[data-fc-csize]')){const v=t.valueAsNumber;if(finite(v)&&v>=1&&v<=30)st.tags.corners[+t.dataset.fcCsize].size=v;return tagsChanged();}
      if(t.matches('[data-fc-rid]')){st.tags.robot.id=Number(t.value);return tagsChanged();}
      if(t.matches('[data-fc-r]')){const k=t.dataset.fcR,v=t.valueAsNumber;
        if(k==='height')st.tags.robot.height=finite(v)?clamp(v,0,60):null;else if(k==='size'){if(finite(v)&&v>=1&&v<=30)st.tags.robot.size=v;}
        else if(k==='yaw')st.tags.robot.yaw=finite(v)?wrap(v):0;else st.tags.robot[k]=finite(v)?clamp(v,-30,30):0;return tagsChanged();}
      if(t.matches('[data-fc-height]')){const v=t.valueAsNumber;st.cameraHeight=finite(v)&&v>0?clamp(v,1,600):null;save();return;}});
    pane.addEventListener('focusout',()=>setTimeout(()=>{if(shown&&!pane.contains(document.activeElement))render();},0));
    box.addEventListener('submit',e=>{if(!e.target.matches('[data-fc-piform]'))return;e.preventDefault();const v=box.querySelector('[data-fc-pi]')?.value||'';st.source.pi=v.trim();save();piStop();resetPicture();void piConnect();});
    function tagsChanged(){save();drawField();render();}
    function resetPicture(){lastDets=[];lastAt=0;over.innerHTML='';canvas.hidden=true;video.hidden=true;$('[data-fc-nopic]').hidden=false;track={pose:null,seenAt:0,trail:[]};found=null;note='';delete stage.dataset.pose;paintSeen();paintTrack();}
    function switchSource(k){stopSources();st.source.kind=k;save();resetPicture();camErr='';piState={on:false,busy:false,said:'',error:''};drawField();sync();render();}

    // ---- on and off: nothing runs while the page is hidden or Calibrate is left
    const active=()=>shown&&!(typeof document!=='undefined'&&document.hidden);
    function stopSources(){stopLocal();piStop();}
    function kick(){if(active()&&!timer)timer=setTimeout(loop,0);}
    function sync(){if(!active()){if(timer){clearTimeout(timer);timer=0;}stopSources();simLast=0;if(finding){finding=null;}if(rec.on&&rec.stop())recorded();busy=false;return;}
      if(st.source.kind==='local')void startLocal();if(st.source.kind==='pi'&&st.source.pi&&!piState.on&&!piState.busy&&!piState.error)void piConnect();kick();}
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(!shown)return;sync();render();});
    function shownFn(on){on=!!on;if(on===shown)return;shown=on;if(on){st=settings(o.store.get());if(st.recording&&!compare){const run=unpack(st.recording.samples);if(run.length)compareNow(run);}piState={on:false,busy:false,said:'',error:''};drawField();render();}sync();}
    return {shown:shownFn,refresh(){if(!shown)return;drawField();render();},state:()=>({st,view,found,track,compare,recording:rec.on})};}

  return {create,settings,layoutOf,tagPx,smallTags,quality,cameraWords,decimate,pack,unpack,simPose,recorder,sourceKey,SIM};
});
