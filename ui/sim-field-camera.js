(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.DeckFieldCamera=value;})(typeof globalThis==='object'?globalThis:this,()=>{
  'use strict';
  // Calibrate → Field camera: a camera high over the field finds the field from four tags near its corners and tracks the
  // robot from a fifth tag on top of it. A list on the left (Camera, Tags, Find the field, Watch) with one pane showing, and
  // beside them the two pictures every entry shows: the field from above with the tags, the robot and the camera, and
  // under it the camera's own picture. Neither covers the other.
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
  const FIELD=144,W=1280,H=720,ID_MAX=586,MM=1/25.4,CORNERS=['Bottom-left','Bottom-right','Top-right','Top-left'];
  // Where each corner is to the drivers: red's alliance is along the bottom, blue's along the top.
  const SEATS=['red’s left','red’s right','blue’s left','blue’s right'];
  // The simulated camera: high over the field, nearly straight down, or high off to one side, tilted, with a wider lens. f is
  // for a 1280 wide picture; a sharper one keeps the same view (f grows with the width).
  const SIM={middle:{position:[72,56,160],target:[72,66,0],f:640,k1:0},side:{position:[72,-16,180],target:[72,66,0],f:930,k1:-.1}};
  const QUALITY={good:{width:3840,height:2160,name:'Good (3840 × 2160)'},ordinary:{width:1920,height:1080,name:'Ordinary (1920 × 1080)'},poor:{width:1280,height:720,name:'Poor (1280 × 720)'}};
  // The simulated field's corner pieces: the made corner tags in this order from red's left, each turned in its piece, so
  // Find the field has to work out both.
  const SIM_ORDER=[2,0,3,1],SIM_TURNS=[1,3,0,2];
  const PI_RES={'3840x2160':{width:3840,height:2160,fps:10},'1920x1080':{width:1920,height:1080,fps:15},'1280x720':{width:1280,height:720,fps:30}};
  const MOVING_IN_S=2,TURNING_DEG_S=5,STILL_S=2,FIND_MS=2000,MAX_FPS=15;
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),num=(v,d)=>finite(Number(v))&&v!==''&&v!==null?Number(v):d;
  const wrap=a=>((a%360)+540)%360-180;
  const r1=v=>(Math.round(v*10)/10).toFixed(1),r0=v=>String(Math.round(v));
  const mmIn=mm=>`${String(Math.round(mm*10)/10)} mm (${(mm*MM).toFixed(2)} in)`;
  const listWords=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a.at(-1);
  const tagId=v=>{const n=Number(v);return Number.isInteger(n)&&n>=0&&n<=ID_MAX?n:null;};

  // ---------------------------------------------------------------- what is saved (project.calibration.fieldCamera)
  // {source: {kind: 'sim'|'local'|'pi', deviceId, label, pi, placement: 'middle'|'side', quality: 'good'|'ordinary'|'poor',
  //   mirrored},
  //  tags: {sizeMm (the white border's outside), fit: 'walls'|'floor', corners: {ids: [bottom-left, bottom-right, top-right,
  //   top-left] | null, turns: [quarter turns ×4] | null}, robot: {id, dx, dy, yaw}},
  //  robotSize: {length, width, height} (only used where Setup has no size), make: {corners: [ids]},
  //  camera: {cam: {width, height, f, cx, cy, k1, k2, R, t, mirrored}, source, at, fieldErrIn, rmsPx, within} | null,
  //  cameraHeight, recording: {at, route, seconds, samples: [[[t, x, y, heading]…≤64]…]} | null}
  // Older saves (corner tags 30–33 laid 6 in from the walls, sizes in inches) start the tags again, and their camera with them.
  function settings(raw){
    const r=raw&&typeof raw==='object'?raw:{},src=r.source||{},old=Array.isArray(r.tags?.corners),tg=old?{}:r.tags||{},rb=tg.robot||{},cn=tg.corners||{};
    const four=(a,f)=>Array.isArray(a)&&a.length===4&&a.every(x=>f(x)!==null)?a.map(f):null;
    let ids=four(cn.ids,tagId);if(ids&&new Set(ids).size<4)ids=null;
    const turns=ids?four(cn.turns,x=>Number.isInteger(x)&&x>=0&&x<4?x:null):null,robotId=tagId(rb.id)??0;
    if(ids?.includes(robotId))ids=null;
    const size=v=>{const n=Number(v);return finite(n)&&n>0?clamp(n,1,48):null;},rs=r.robotSize||{};
    const makeIds=Array.isArray(r.make?.corners)?[...new Set(r.make.corners.map(tagId).filter(x=>x!==null))].slice(0,12):[];
    const out={source:{kind:['sim','local','pi'].includes(src.kind)?src.kind:'sim',deviceId:typeof src.deviceId==='string'?src.deviceId.slice(0,200):'',label:typeof src.label==='string'?src.label.slice(0,120):'',pi:typeof src.pi==='string'?src.pi.slice(0,120):'',
        placement:src.placement==='side'?'side':'middle',quality:QUALITY[src.quality]?src.quality:'good',mirrored:src.mirrored===true},
      tags:{sizeMm:clamp(num(tg.sizeMm,64),20,300),fit:tg.fit==='floor'?'floor':'walls',corners:{ids,turns:ids?turns:null},robot:{id:robotId,dx:clamp(num(rb.dx,0),-30,30),dy:clamp(num(rb.dy,0),-30,30),yaw:wrap(num(rb.yaw,0))}},
      robotSize:{length:size(rs.length),width:size(rs.width),height:size(rs.height)},make:{corners:makeIds.length?makeIds:[1,2,3,4]},
      camera:null,cameraHeight:finite(r.cameraHeight)&&r.cameraHeight>0?clamp(r.cameraHeight,1,600):null,recording:null};
    const c=r.camera;if(!old&&c&&c.cam&&Array.isArray(c.cam.R)&&c.cam.R.length===3&&Array.isArray(c.cam.t)&&finite(c.cam.f))out.camera={cam:{...c.cam,mirrored:c.cam.mirrored===true},source:String(c.source||''),at:String(c.at||''),fieldErrIn:num(c.fieldErrIn,null),rmsPx:num(c.rmsPx,null),within:num(c.within,null)};
    const rec=r.recording;if(rec&&Array.isArray(rec.samples))out.recording={at:String(rec.at||''),route:String(rec.route||''),seconds:num(rec.seconds,0),samples:rec.samples};
    return out;}
  // The robot's size: Setup's (project.robot), or what the Tags entry asked for where Setup has none. missing: what Setup lacks.
  function robotSize(st,setup){
    const ok=v=>finite(v)&&v>0,s=setup||{},a=st.robotSize||{};
    const pick=(k,sk,d)=>ok(s[sk])?s[sk]:ok(a[k])?a[k]:d;
    return {length:pick('length','length',18),width:pick('width','width',18),height:pick('height','heightIn',12),missing:[['length','length'],['width','width'],['height','heightIn']].filter(([,sk])=>!ok(s[sk])).map(([k])=>k)};}
  const sourceKey=st=>st.source.kind==='sim'?`sim:${st.source.placement}:${st.source.quality}`:st.source.kind==='local'?'local:'+st.source.deviceId:'pi:'+st.source.pi;
  // The layout Find the field and Watch use: the corner pieces as Tags sets them, the ids once the team has numbered them,
  // and the robot's tag at the robot's height (Setup's, or typed in Tags where Setup has none).
  function layoutOf(st,robotHeight){
    const t=st.tags,h=finite(robotHeight)&&robotHeight>0?robotHeight:st.robotSize?.height||12;
    return S().layout({fit:t.fit,tagMm:t.sizeMm,corners:t.corners.ids,turns:t.corners.turns,robot:{id:t.robot.id,size:t.sizeMm*S().BLACK*MM,height:h,dx:t.robot.dx,dy:t.robot.dy,yaw:t.robot.yaw}});}
  // The simulated field's truth: the made corner tags placed and turned their own way, whatever Tags says about ids.
  function simLayout(st,robotHeight){
    const L=layoutOf(st,robotHeight),made=st.make.corners.filter(id=>id!==st.tags.robot.id),base=made.length>=4?made.slice(0,4):[1,2,3,4].map(i=>i===st.tags.robot.id?5:i);
    return S().layout({fit:st.tags.fit,tagMm:st.tags.sizeMm,corners:SIM_ORDER.map(i=>base[i]),turns:SIM_TURNS,robot:L.robot});}
  // A tag's size in the picture: the side of a square with its area, in pixels.
  function tagPx(q){let a=0;for(let i=0;i<4;i++){const p=q[i],n=q[(i+1)&3];a+=p[0]*n[1]-n[0]*p[1];}return Math.sqrt(Math.abs(a)/2);}
  // Tags read but too small to read every time (need: the pixels across a tag needs in this picture, DeckFieldSolve.minPx),
  // smallest first: [{id, px}].
  function smallTags(dets,need){return (dets||[]).map(d=>({id:d.id,px:tagPx(d.corners)})).filter(t=>t.px<need).sort((a,b)=>a.px-b.px);}
  // The sentence for tags too small in the picture. list: [{id, px, robot?}] smallest first; tagMm: the size printed now.
  function sizeWords(list,tagMm,need){
    if(!list.length)return '';const n=S().sizeFor(list[0].px,tagMm,need),name=t=>t.robot?`The robot’s tag (tag ${t.id})`:`Tag ${t.id}`;
    const what=list.length===1?`${name(list[0])} is only ${r0(list[0].px)} pixels across in the picture`
      :`Tags ${listWords(list.map(t=>String(t.id)))} are only ${r0(list[0].px)===r0(list.at(-1).px)?`about ${r0(list[0].px)}`:`${r0(list[0].px)} to ${r0(list.at(-1).px)}`} pixels across in the picture`;
    return `${what}. Torque needs about ${need} to read ${list.length===1?'it':'them'} reliably. Hang the camera lower, use a higher resolution, or print bigger tags: at this camera’s resolution, tags of at least ${n} mm will read.`;}
  // With no tag read at all: a guess from the picture's size.
  function noTagWords(width,height){return `Torque cannot read any tags in this picture. If they are in view, they are too small: at ${width} × ${height}, with the whole field in the picture, tags need to be at least ${S().sizeForPicture(width,height)} mm. Hang the camera lower, use a higher resolution, or print bigger tags.`;}
  // After Find the field: the tags that will show too small anywhere, the robot's at its farthest from the camera.
  function sizesAfterFind(cam,lay){const need=S().minPx(cam.width,cam.height),s=S().tagSizes(cam,lay),out=s.corners.filter(c=>c.px<need).map(c=>({id:c.id,px:c.px}));
    if(s.robot<need)out.push({id:lay.robot.id,px:s.robot,robot:true});return out.sort((a,b)=>a.px-b.px);}
  // Which tag sits on which corner, as the drivers see it.
  const numberWords=ids=>`Tag ${ids[0]} is at red’s left, ${ids[1]} at red’s right, ${ids[2]} at blue’s left and ${ids[3]} at blue’s right.`;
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

  // The simulated camera's walls and corner arms, as flat shapes for DeckFieldTags.synth: each wall's top and its face to the
  // field, and each piece's two arms (its tag the reader draws itself).
  function simShapes(lay){
    const F=FIELD,T=S().WALL_T,h=S().WALL_H,top=72,face=96,arm=214,out=[];
    const quad=(pts,shade)=>out.push({points:pts,shade});
    quad([[-T,-T,h],[F+T,-T,h],[F+T,0,h],[-T,0,h]],top);quad([[-T,F,h],[F+T,F,h],[F+T,F+T,h],[-T,F+T,h]],top);
    quad([[-T,0,h],[0,0,h],[0,F,h],[-T,F,h]],top);quad([[F,0,h],[F+T,0,h],[F+T,F,h],[F,F,h]],top);
    quad([[0,0,0],[F,0,0],[F,0,h],[0,0,h]],face);quad([[0,F,0],[F,F,0],[F,F,h],[0,F,h]],face);
    quad([[0,0,0],[0,F,0],[0,F,h],[0,0,h]],face);quad([[F,0,0],[F,F,0],[F,F,h],[F,0,h]],face);
    for(let i=0;i<4;i++){const p=S().cornerPiece(lay.field,lay.fit,lay.tagMm,i);for(const a of [p.armA,p.armB])quad(a.map(([x,y])=>[x,y,p.z]),arm);}
    return out;}

  // ---------------------------------------------------------------- the page
  function create(o){
    const box=o.box;let st=settings(o.store.get()),view='camera',shown=false;
    let worker=null,busy=false,seq=0,sent=0,timer=0,lastDets=[],lastAt=0,size={w:0,h:0},fpsTimes=[],note='',firstAt=0,readAt=0;
    let stream=null,video=null,devices=[],camErr='',camStarting=false,piState={on:false,busy:false,said:'',error:'',width:0,height:0},piOff=null;
    let finding=null,found=null,asking=null,simClock=0,simLast=0,track={pose:null,seenAt:0,trail:[]},rec=recorder(),compare=null,recSaid='',makeSaid='',piSaid='';
    // A mirrored camera: frames with no tags try the picture turned back, and whichever reads tags is kept.
    let flipTry=false,blank=0;const flips=new Map();
    const dims=()=>robotSize(st,o.robot?.());
    const lay=()=>layoutOf(st,dims().height);
    const known=()=>!!st.tags.corners.ids;
    const cameraNow=()=>st.camera&&st.camera.source===sourceKey(st)?Object.assign({...st.camera.cam},S().describe(st.camera.cam)):null;
    const save=()=>{o.store.set(JSON.parse(JSON.stringify(st)));};
    const time=()=>performance.now()/1000;

    // The skeleton: rail, pane, and the stage with the field above the camera's picture. Only the rail and the pane are drawn again; the stage is updated in place.
    box.innerHTML=`<div class="cal-elec2 fc"><aside class="sim-garage cal-elec-list fc-rail" aria-label="Field camera steps"></aside><section class="cal-card fc-pane" data-fc-pane></section>
      <div class="fc-stage" data-fc-stage><figure class="fc-view fc-field" data-fc-field><svg class="fc-top" viewBox="0 0 144 144" role="img" aria-label="The field from above"></svg></figure>
      <figure class="fc-view fc-cam" data-fc-cam><canvas class="fc-pic" width="${W}" height="${H}" hidden></canvas><video class="fc-pic" muted playsinline hidden></video><svg class="fc-over" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"></svg>
        <p class="fc-nopic hint" data-fc-nopic>The camera’s picture shows here once it starts.</p><figcaption class="fc-fps" data-fc-fps></figcaption></figure></div></div>`;
    const $=s=>box.querySelector(s),rail=$('.fc-rail'),pane=$('[data-fc-pane]'),stage=$('[data-fc-stage]'),top=$('.fc-top'),canvas=$('canvas.fc-pic'),over=$('.fc-over');video=$('video.fc-pic');
    const ctx=canvas.getContext('2d');

    // ---- the field from above
    function drawField(){
      const cam=asking?null:cameraNow(),L=lay(),rb=dims(),art=o.fieldArt?.(),ids=asking?asking.corners.ids:L.corners.map(c=>c.id);
      let x0=-10,x1=FIELD+10,y0=-10,y1=FIELD+10;
      if(cam){const [cx,cy]=cam.position;x0=Math.min(x0,cx-10);x1=Math.max(x1,cx+10);y0=Math.min(y0,cy-10);y1=Math.max(y1,cy+10);}
      const side=Math.max(x1-x0,y1-y0),mx=(x0+x1)/2,my=(y0+y1)/2;top.setAttribute('viewBox',`${mx-side/2} ${FIELD-my-side/2} ${side} ${side}`);
      const Y=y=>FIELD-y,P=p=>`${p[0].toFixed(2)},${Y(p[1]).toFixed(2)}`,T=S().WALL_T;
      const tiles=art?`<image href="${esc(art.url)}" x="${-art.pad}" y="${-art.pad}" width="${FIELD+2*art.pad}" height="${FIELD+2*art.pad}" preserveAspectRatio="none"/>`
        :Array.from({length:36},(_,i)=>`<rect class="fc-tile" x="${(i%6)*24}" y="${Math.floor(i/6)*24}" width="24" height="24"/>`).join('');
      const walls=`<rect class="fc-wall" x="0" y="0" width="${FIELD}" height="${FIELD}"/><rect class="fc-wall" x="${-T}" y="${-T}" width="${FIELD+2*T}" height="${FIELD+2*T}"/>`;
      // Each corner piece over its corner, the tag's black square in it, and the tag's number out past the corner.
      const corner=i=>{const p=S().cornerPiece(L.field,L.fit,L.tagMm,i),id=ids[i],out=L.fit==='floor'?-1:1,d=[[-1,-1],[1,-1],[1,1],[-1,1]][i],C=[[0,0],[FIELD,0],[FIELD,FIELD],[0,FIELD]][i];
        const lx=C[0]+d[0]*(out>0?6.5:-8),ly=C[1]+d[1]*(out>0?6.5:-8);
        return `<g class="fc-piece${asking?' pick':''}"${id!==null?` data-fc-tag="${id}"${asking?` role="button" tabindex="0" aria-label="Tag ${id}"`:''}`:''}><polygon class="fc-arms" points="${p.outline.map(P).join(' ')}"/><polygon class="fc-mark" points="${p.black.map(P).join(' ')}"/><text x="${lx.toFixed(2)}" y="${(Y(ly)+1.8).toFixed(2)}">${id===null?'?':id}</text></g>`;};
      let camera='';
      if(cam){const fp=cam.footprint.every(Boolean)?`<polygon class="fc-foot" points="${cam.footprint.map(p=>P([clamp(p[0],-400,544),clamp(p[1],-400,544)])).join(' ')}"/>`:'';
        const [cx,cy]=cam.position,aim=cam.aim;camera=`${fp}<g class="fc-camera">${aim?`<line x1="${cx}" y1="${Y(cy)}" x2="${aim[0]}" y2="${Y(aim[1])}"/>`:''}<circle cx="${cx}" cy="${Y(cy)}" r="3.2"/><text x="${cx}" y="${Y(cy)+(cy<0?8:-5)}">Camera</text></g>`;}
      const len=rb.length,wid=rb.width,t=L.robot;
      const robot=`<g class="fc-robot" data-fc-robot hidden><rect x="${-len/2}" y="${-wid/2}" width="${len}" height="${wid}" rx="1.5"/><path class="fc-front" d="M${len/2-4} -3 L${len/2-.8} 0 L${len/2-4} 3"/>
        <g transform="translate(${t.dx} ${-t.dy}) rotate(${-t.yaw})" class="fc-tag" data-fc-tag="${t.id}"><rect x="${-t.size/2}" y="${-t.size/2}" width="${t.size}" height="${t.size}"/><path class="fc-tagup" d="M0 ${t.size/2} V${-t.size/2-1.2}"/></g></g>`;
      top.innerHTML=`<g class="fc-ground">${tiles}${walls}</g>${camera}${[0,1,2,3].map(corner).join('')}
        <polyline class="fc-plan" data-fc-plan points=""/><polyline class="fc-trail" data-fc-trail points=""/>${robot}`;
      paintSeen();paintTrack();paintCompare();}
    function paintSeen(){const now=time(),seen=new Set(now-lastAt<.6?lastDets.map(d=>d.id):[]);for(const g of top.querySelectorAll('[data-fc-tag]'))g.classList.toggle('seen',seen.has(Number(g.dataset.fcTag)));}
    // The robot where the camera sees it; on Tags, with nothing tracked, standing in the middle so its tag's place shows.
    function paintTrack(){const g=top.querySelector('[data-fc-robot]'),preview=!track.pose&&view==='tags',p=track.pose||(preview?{x:72,y:72,heading:90}:null);if(!g)return;g.toggleAttribute('hidden',!p);
      if(p){g.setAttribute('transform',`translate(${p.x.toFixed(2)} ${(FIELD-p.y).toFixed(2)}) rotate(${(-p.heading).toFixed(1)})`);g.classList.toggle('lost',!preview&&time()-track.seenAt>.6);g.classList.toggle('preview',preview);}
      const tr=top.querySelector('[data-fc-trail]');if(tr)tr.setAttribute('points',(compare?compare.actual:track.trail).map(s=>`${s.x.toFixed(1)},${(FIELD-s.y).toFixed(1)}`).join(' '));}
    function paintCompare(){const pl=top.querySelector('[data-fc-plan]');if(pl)pl.setAttribute('points',compare?compare.planned.map(s=>`${s.x.toFixed(1)},${(FIELD-s.y).toFixed(1)}`).join(' '):'');}

    // ---- the camera's picture
    function paintPicture(res){
      const w=res.width,h=res.height;if(size.w!==w||size.h!==h){size={w,h};over.setAttribute('viewBox',`0 0 ${w} ${h}`);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}}
      const k=w/1280,robotId=lay().robot.id;
      over.classList.toggle('picking',!!asking);
      over.innerHTML=res.dets.map(d=>{const pick=asking&&d.id!==robotId&&asking.corners.ids.includes(d.id);
        return `<g class="fc-out${pick?' pick':''}"${pick?` data-fc-pick="${d.id}"`:''}><polygon points="${d.corners.map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ')}"/><text x="${d.center[0].toFixed(1)}" y="${(d.center[1]+Math.max(14*k,tagPx(d.corners)*.75+10*k)).toFixed(1)}" style="font-size:${(22*k).toFixed(1)}px;stroke-width:${(4*k).toFixed(1)}px">${d.id}</text></g>`;}).join('');}
    function paintFps(){const now=performance.now();fpsTimes=fpsTimes.filter(t=>t>now-1000);const f=$('[data-fc-fps]');const live=now-lastAt*1000<1500;
      const text=live?`${size.w} × ${size.h}, ${fpsTimes.length} frames a second`:'';if(f&&f.textContent!==text)f.textContent=text;
      const say=$('[data-fc-camsay]');if(say){const t=cameraSays();if(say.textContent!==t)say.textContent=t;}
      const big=pane.querySelector('[data-fc-sizesay]');if(big){const t=sizeSays();if(big.textContent!==t)big.textContent=t;big.hidden=!t;}
      const mir=pane.querySelector('[data-fc-mirrorsay]');if(mir){const t=st.source.kind!=='sim'&&st.source.mirrored?'The camera’s picture is mirrored, as a mirror shows it, so Torque turns it back before reading the tags.':'';if(mir.textContent!==t)mir.textContent=t;mir.hidden=!t;}}
    function cameraSays(){const now=time();if(now-lastAt>1.5)return '';const L=lay(),rid=L.robot.id,seen=new Set(lastDets.map(d=>d.id));
      if(known()){const want=[...L.corners.map(c=>c.id),rid],missing=want.filter(id=>!seen.has(id));
        return missing.length?`Torque sees ${want.length-missing.length} of the 5 tags. Not in view: ${listWords(missing.map(String))}.`:'Torque sees all 5 tags.';}
      const others=[...seen].filter(id=>id!==rid).sort((a,b)=>a-b),robot=seen.has(rid);
      if(robot&&others.length===4)return 'Torque sees all 5 tags.';
      const o2=others.length?`${others.length===1?'one other tag':`${others.length} other tags`} (${listWords(others.map(String))})`:'no other tags';
      const gone=missingWords(seen);
      return (robot?`Torque sees the robot’s tag and ${o2}.`:`Torque does not see the robot’s tag (tag ${rid}). It sees ${o2}.`)+(gone?' '+gone:others.length<4?' It needs the four corner tags.':'');}
    // The made corner tags not in view, in a sentence ('' when none is missing or the corners are already numbered).
    function missingWords(seen){const rid=lay().robot.id,made=st.make.corners.filter(id=>id!==rid).slice(0,4),gone=made.filter(id=>!seen.has(id));
      if(!gone.length||[...seen].filter(id=>id!==rid).length>=4)return '';
      return `Torque cannot see corner tag${gone.length>1?'s':''} ${listWords(gone.map(String))}. Check that ${gone.length>1?'they are':'it is'} in the picture. A tag that stays unread may be misprinted: print it again from Tags → Make the tags.`;}
    // Tags too small, as soon as the picture shows them; with none read for 3 s of a live picture, a guess from its size.
    function sizeSays(){const now=time();if(now-lastAt>1.5)return '';const need=S().minPx(size.w,size.h),small=smallTags(lastDets,need).map(t=>({...t,robot:t.id===lay().robot.id}));
      if(small.length)return sizeWords(small,st.tags.sizeMm,need);
      if(!lastDets.length&&firstAt&&now-firstAt>3&&now-readAt>3)return noTagWords(size.w,size.h);return '';}

    // ---- frames
    function ensureWorker(){if(worker)return worker;try{worker=new Worker('field-camera-worker.js');worker.onmessage=e=>result(e.data);worker.onerror=()=>{busy=false;};}catch{worker=null;}return worker;}
    // Which ids the reader returns: all of them until the corners are numbered, since any tag might be a corner's.
    const ids=()=>{if(!known())return null;const L=lay();return [...L.corners.map(c=>c.id),L.robot.id];};
    // One frame at a time: the next is asked for when the last one's tags are back, at most MAX_FPS a second. A Pi pushes its
    // own frames, so for it this only keeps the frame rate and the robot's mark up to date.
    function loop(){timer=0;if(!active())return;paintFps();if(track.pose)paintTrack();const now=performance.now(),k=st.source.kind;
      if(k==='pi'||busy){timer=setTimeout(loop,250);return;}const wait=1000/MAX_FPS-(now-sent);if(wait>1){timer=setTimeout(loop,wait);return;}
      if(k==='sim')simFrame(now);else if(k==='local')localFrame(now);timer=setTimeout(loop,busy?250:30);}
    function simCamera(){const p=SIM[st.source.placement],q=QUALITY[st.source.quality];return S().lookAt({position:p.position,target:p.target,f:p.f*q.width/1280,width:q.width,height:q.height,k1:p.k1});}
    function simFrame(now){if(!ensureWorker())return;const dt=simLast?Math.min(.2,(now-simLast)/1000):0;simLast=now;if(!finding)simClock+=dt;
      const plan=o.plan?.()||{},pose=simPose(plan.samples,plan.start,simClock),L=simLayout(st,dims().height),cam=simCamera();
      const tags=[...L.corners.map(c=>({id:c.id,corners:S().tagCorners(c)})),{id:L.robot.id,corners:S().tagCorners(S().tagFromRobot(pose,L.robot))}];
      busy=true;sent=now;flips.set(seq+1,false);worker.postMessage({seq:++seq,kind:'sim',camera:{...cam},tags,shapes:simShapes(L),seed:1+seq%97,ids:ids(),truth:pose,at:time()});}
    // The picture turned back, for a mirrored camera.
    function unmirror(bmp){if(typeof OffscreenCanvas!=='function')return bmp;const c=new OffscreenCanvas(bmp.width,bmp.height),x=c.getContext('2d');x.setTransform(-1,0,0,1,bmp.width,0);x.drawImage(bmp,0,0);bmp.close?.();return c.transferToImageBitmap();}
    const flipNow=()=>st.source.mirrored!==flipTry;
    function post(bmp,at){const flip=flipNow();if(flip)bmp=unmirror(bmp);flips.set(seq+1,flip);worker.postMessage({seq:++seq,kind:'bitmap',bitmap:bmp,ids:ids(),at},[bmp]);}
    async function localFrame(now){if(!video||!stream||video.readyState<2||!ensureWorker())return;busy=true;sent=now;const at=time();
      try{const bmp=await createImageBitmap(video);if(!active()){bmp.close();busy=false;return;}post(bmp,at);}catch{busy=false;}}
    // Whether this frame was read turned back, and what that says about the camera.
    function mirrorCheck(r){const flip=flips.get(r.seq);flips.delete(r.seq);if(flips.size>50)flips.clear();if(st.source.kind==='sim'||flip===undefined)return;
      if(r.dets.length){blank=0;flipTry=false;if(flip!==st.source.mirrored){st.source.mirrored=flip;save();render();}}
      else if(++blank>=8){blank=0;flipTry=!flipTry;}}
    function result(r){busy=false;if(active()&&st.source.kind!=='pi'){clearTimeout(timer);timer=setTimeout(loop,Math.max(0,1000/MAX_FPS-(performance.now()-sent)));}if(r.error||!shown)return;const at=finite(r.at)?r.at:time();
      if(r.bitmap){if(canvas.width!==r.bitmap.width||canvas.height!==r.bitmap.height){canvas.width=r.bitmap.width;canvas.height=r.bitmap.height;}ctx.drawImage(r.bitmap,0,0);r.bitmap.close?.();canvas.hidden=false;$('[data-fc-nopic]').hidden=true;}
      mirrorCheck(r);
      if(!firstAt)firstAt=at;if(r.dets.length)readAt=at;
      lastDets=r.dets;lastAt=at;fpsTimes.push(performance.now());paintPicture(r);paintSeen();
      if(finding){finding.frames.push(r.dets);finding.size={width:r.width,height:r.height};if(performance.now()>=finding.until&&finding.frames.length>=5)finishFind();}
      const cam=cameraNow();if(!cam||asking)return;
      if(cam.width!==r.width||cam.height!==r.height){if(note!=='size'){note='size';renderSoon();}return;}if(note){note='';renderSoon();}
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

    // ---- the camera on this computer, at the most it offers (4K where it can)
    async function startLocal(){if(stream||camStarting)return;camStarting=true;camErr='';
      try{if(!navigator.mediaDevices?.getUserMedia)throw Object.assign(Error(''),{name:'NotSupportedError'});
        const ok=await o.native?.cameraAccess?.().catch(()=>'granted');if(ok&&ok!=='granted')throw Object.assign(Error(''),{name:'NotAllowedError'});
        const id=st.source.deviceId,s=await navigator.mediaDevices.getUserMedia({audio:false,video:{...(id?{deviceId:{exact:id}}:{}),width:{ideal:3840},height:{ideal:2160}}});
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
        piState={on:true,busy:false,width:s.width||0,height:s.height||0,said:s.ok?`Connected to ${s.camera||'the Pi’s camera'}, sending ${s.width} × ${s.height}.`:`Connected, but the Pi’s camera has a problem: ${s.error||'it is not sending pictures'}.`,error:''};}
      catch(e){piState={on:false,busy:false,said:'',error:String(e?.message||e)};}
      render();}
    function piStop(){if(piState.on||piState.busy||st.source.kind==='pi')void o.native?.piStop?.().catch(()=>{});piState={...piState,on:false,busy:false};}
    async function piResolution(key){const r=PI_RES[key],n=o.native;if(!r||!n?.piSettings||!st.source.pi)return;piSaid='';piState={...piState,busy:true};render();
      try{await n.piSettings(st.source.pi,r);piStop();resetPicture();await piConnect();}catch(e){piState={...piState,busy:false};piSaid=`The Pi did not change: ${e?.message||e}`;render();}}
    async function piFrame(f){if(!f)return;const at=time();if(f.ended){piState={on:false,busy:false,said:'',error:f.error||'The Pi stopped sending pictures.'};return render();}
      if(!active()||st.source.kind!=='pi'){void o.native?.piAck?.();return;}
      try{let bmp=await createImageBitmap(new Blob([f.bytes],{type:'image/jpeg'}));if(flipNow())bmp=unmirror(bmp);
        if(canvas.width!==bmp.width||canvas.height!==bmp.height){canvas.width=bmp.width;canvas.height=bmp.height;}ctx.drawImage(bmp,0,0);canvas.hidden=false;$('[data-fc-nopic]').hidden=true;
        if(!busy&&ensureWorker()&&performance.now()-sent>=1000/MAX_FPS){busy=true;sent=performance.now();flips.set(seq+1,flipNow());worker.postMessage({seq:++seq,kind:'bitmap',bitmap:bmp,ids:ids(),at},[bmp]);}else bmp.close();}
      catch{}finally{void o.native?.piAck?.().catch(()=>{});}
      paintFps();if(track.pose)paintTrack();}

    // ---- Find the field
    function startFind(){if(finding)return;finding={until:performance.now()+FIND_MS,frames:[],size:null};found=null;asking=null;render();drawField();kick();}
    function finishFind(){const f=finding;finding=null;const L=lay(),img=f.size||{width:W,height:H};
      const c=solve(f.frames,L,img);
      if(c.ok&&c.camera&&c.corners&&!c.corners.known){asking={frames:f.frames,img,corners:c.corners};found={...c,asking:true};drawField();return render();}
      settle(c,f.frames,L);}
    function solve(frames,L,img){try{return S().calibrate(frames,L,img,{cameraHeight:st.cameraHeight||undefined});}catch(e){return {ok:false,problems:[`Torque could not work it out: ${e.message}`],notes:[]};}}
    // A finished find: the camera saved, the corners' ids and turns remembered, and what to say about the tags' sizes.
    function settle(c,frames,L){
      found={...c,small:[]};
      if(c.ok&&c.camera){const cam=c.camera,q=quality(cam,L,c.fieldErrIn);
        if(c.corners)st.tags.corners={ids:c.corners.ids,turns:c.corners.turns};
        st.camera={cam:{width:cam.width,height:cam.height,f:cam.f,cx:cam.cx,cy:cam.cy,k1:cam.k1,k2:cam.k2,R:cam.R,t:cam.t,mirrored:!!cam.mirrored},source:sourceKey(st),at:new Date().toISOString(),fieldErrIn:c.fieldErrIn,rmsPx:c.rmsPx,within:q.within};
        found.quality=q.text;found.small=sizesAfterFind(cam,lay());found.need=S().minPx(cam.width,cam.height);save();track={pose:null,seenAt:0,trail:[]};}
      else if(c.tooSmall){found.small=c.tooSmall.tags.map(t=>({...t,robot:t.id===L.robot.id}));found.need=c.tooSmall.needPx;}
      else if(!frames.some(d=>d.length))found.none=true;
      if(!c.ok&&!known())found.missing=missingWords(new Set(frames.flat().map(d=>d.id)));
      drawField();render();}
    // The team pressed the tag at red's left: number the corners from it and find the field again with that.
    function redLeft(id){if(!asking)return;const lab=S().relabel(asking.corners,id);if(!lab)return;const a=asking;asking=null;
      st.tags.corners={ids:lab.ids,turns:lab.turns};save();settle(solve(a.frames,lay(),a.img),a.frames,lay());}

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
    const sourceName=()=>st.source.kind==='sim'?`Simulated camera, ${QUALITY[st.source.quality].name.split(' ')[0].toLowerCase()}`:st.source.kind==='pi'?(st.source.pi?`Raspberry Pi at ${st.source.pi}`:'Raspberry Pi'):(st.source.label||'This computer');
    function railHtml(){const cam=cameraNow(),L=lay();
      return `<div class="cal-elec-listhead"><b>Field camera</b></div><div class="sim-garage-rail">${tile('camera','CAM','Camera',sourceName())}${tile('tags','TAG','Tags',known()?`Corners ${L.corners.map(c=>c.id).join(', ')} · robot ${L.robot.id}`:`Corners not numbered yet · robot ${L.robot.id}`)}${tile('find','FIND','Find the field',asking?'Which tag is at red’s left?':cam?'Found':'Not found yet',!!cam&&!asking)}${tile('watch','LIVE','Watch',!cam?'Find the field first':rec.on?'Recording':'Tracks the robot')}</div>`;}
    const seg=(attr,list,cur,label,dis='')=>`<div class="segmented" role="group" aria-label="${esc(label)}">${Object.entries(list).map(([k,v])=>`<button type="button" data-${attr}="${k}" aria-pressed="${k===cur}"${dis}>${esc(v)}</button>`).join('')}</div>`;
    const field=(id,label,input)=>`<div class="cal-field"><label for="${id}">${label}</label>${input}</div>`;
    const numIn=(id,attr,v,{min,max,step=.25,ph=''}={})=>`<input id="${id}" type="number" ${attr} value="${v??''}"${min!==undefined?` min="${min}"`:''}${max!==undefined?` max="${max}"`:''} step="${step}"${ph?` placeholder="${esc(ph)}"`:''}>`;
    const live=()=>`<p class="hint" role="status" data-fc-camsay>${esc(cameraSays())}</p><p class="notice warn" data-fc-sizesay hidden></p><p class="hint" data-fc-mirrorsay hidden></p>`;
    function cameraPane(){const k=st.source.kind;let body='';
      if(k==='sim')body=`<p class="hint">A drawn field with tags, for trying Field camera before you have a camera or tags. The robot drives the route from Simulate.</p>${field('fc-place','Where it hangs',seg('fc-place',{middle:'Above the middle',side:'Off to one side'},st.source.placement,'Where the camera hangs'))}
        ${field('fc-quality','Camera',seg('fc-quality',Object.fromEntries(Object.entries(QUALITY).map(([q,v])=>[q,v.name.split(' ')[0]])),st.source.quality,'How good the simulated camera is'))}<p class="hint">A good camera sends 3840 × 2160, an ordinary one 1920 × 1080 and a poor one 1280 × 720. A poorer camera shows how small the tags get in its picture.</p>`;
      else if(k==='local'){const opts=devices.length?devices.map(d=>`<option value="${esc(d.id)}"${d.id===st.source.deviceId?' selected':''}>${esc(d.label)}</option>`).join(''):`<option value="">${esc(st.source.label||'Looking for cameras…')}</option>`;
        body=`${field('fc-device','Camera',`<select id="fc-device" data-fc-device${devices.length?'':' disabled'}>${opts}</select>`)}<p class="hint">Torque asks the camera for its sharpest picture, up to 3840 × 2160.</p>${camErr?`<p class="notice bad">${esc(camErr)}</p><div class="button-row"><button type="button" class="secondary" data-fc="retry">Try again</button></div>`:''}`;}
      else{const cur=piState.width?`${piState.width}x${piState.height}`:'',can=!!o.native?.piSettings&&piState.on&&!piState.busy;
        body=`<p class="hint">Type the Pi’s address, then press Connect.</p><form class="fc-pi" data-fc-piform>${field('fc-pi','Address',`<input id="fc-pi" type="text" data-fc-pi value="${esc(st.source.pi)}" placeholder="raspberrypi.local" maxlength="120" autocomplete="off" spellcheck="false">`)}<div class="button-row"><button type="submit" class="primary"${piState.busy?' disabled':''}>${piState.busy?'Connecting…':piState.on?'Connect again':'Connect'}</button>${piState.on?'<button type="button" class="secondary" data-fc="pi-stop">Disconnect</button>':''}</div></form>
        ${piState.error?`<p class="notice bad">${esc(piState.error)}</p>`:piState.said?`<p class="hint">${esc(piState.said)}</p>`:''}
        ${field('fc-pires','Picture the Pi sends',seg('fc-pires',Object.fromEntries(Object.entries(PI_RES).map(([key,v])=>[key,`${v.width} × ${v.height}`])),cur,'Picture the Pi sends',can?'':' disabled'))}${piSaid?`<p class="hint" role="status">${esc(piSaid)}</p>`:''}
        <details class="fc-how"><summary>How to set up a Raspberry Pi</summary><p class="hint">A Raspberry Pi 4 or 5 with a USB webcam sends its picture to Torque over the network. Save the Pi files, copy the folder to the Pi, and run <code>sudo ./install.sh</code> in it. The installer prints the Pi’s address; type it above. The folder’s README says more.</p><div class="button-row"><button type="button" class="secondary" data-fc="pi-files"${o.native?'':' disabled'}>Save the Pi files…</button></div></details>`;}
      return `<h2>Camera</h2>${seg('fc-src',{local:'This computer',pi:'Raspberry Pi',sim:'Simulated camera'},k,'Camera')}${body}${live()}`;}
    function tagsPane(){const L=lay(),t=st.tags.robot,rb=dims(),fit=st.tags.fit,ids=st.tags.corners.ids,black=st.tags.sizeMm*S().BLACK,can=!!o.native?.makeFiles;
      const asked=rb.missing.length?`<p class="notice warn">Setup has no ${listWords(rb.missing)} for the robot yet. Type ${rb.missing.length>1?'them':'it'} here, or set ${rb.missing.length>1?'them':'it'} in Setup → Robot.</p><div class="cal-fields fc-robot-fields">${rb.missing.map(k=>field(`fc-rs-${k}`,`Robot ${k} (in)`,numIn(`fc-rs-${k}`,`data-fc-rs="${k}"`,st.robotSize[k],{min:1,max:48}))).join('')}</div>`:'';
      return `<h2>Tags</h2><p class="hint">Torque finds the field from a tag on each corner and the robot from a tag on top of it.</p>
        ${field('fc-size','Tag size (mm)',`<div class="fc-sizefield">${numIn('fc-size','data-fc-size data-slider="off"',st.tags.sizeMm,{min:20,max:300,step:1})}<span class="fc-unit">${esc(`(${(st.tags.sizeMm*MM).toFixed(2)} in)`)}</span></div>`)}
        <p class="hint">The outside of the white border. The black square is 80% of it: ${esc(mmIn(black))}.</p>
        <h3 class="cal-group-title">Corners</h3>${seg('fc-fit',{walls:'On top of the walls',floor:'Flat on the floor'},fit,'Where the corner pieces sit')}
        <p class="hint">${fit==='walls'?'Rest each corner piece’s arms on the two wall tops at a corner, so its tag sits over the corner just outside the field.':'Lay each corner piece flat in a corner of the field, its tag touching both walls.'} Any piece can go on any corner.</p>
        ${ids?`<p class="hint">${esc(numberWords(ids))}</p><div class="button-row"><button type="button" class="text-button" data-fc="renumber">Number the corners again</button></div>`:'<p class="hint">Find the field works out which tag is on which corner, then asks which one is at red’s left.</p>'}
        <h3 class="cal-group-title">On the robot</h3>
        <div class="cal-fields fc-robot-fields">${field('fc-r-id','Tag',numIn('fc-r-id','data-fc-r="id"',t.id,{min:0,max:ID_MAX,step:1}))}${field('fc-r-yaw','Turned (degrees)',numIn('fc-r-yaw','data-fc-r="yaw"',t.yaw||0,{min:-180,max:180,step:1}))}${field('fc-r-dx','Forward of the centre (in)',numIn('fc-r-dx','data-fc-r="dx"',t.dx||0,{min:-30,max:30}))}${field('fc-r-dy','Left of the centre (in)',numIn('fc-r-dy','data-fc-r="dy"',t.dy||0,{min:-30,max:30}))}</div>
        <p class="hint">Fix the tag flat at the middle of the robot’s top with its printed top towards the robot’s front, or type where its middle is and how far it is turned, counter-clockwise. Torque takes its height from the robot’s: ${esc(r1(rb.height).replace(/\.0$/,''))} in${rb.missing.includes('height')?'':', from Setup → Robot'}.</p>${asked}
        <h3 class="cal-group-title">Make the tags</h3>
        ${field('fc-make','Corner tags to make',`<input id="fc-make" type="text" data-fc-make value="${esc(st.make.corners.join(', '))}" autocomplete="off" spellcheck="false">`)}
        <p class="hint">Torque makes the robot’s tag ${t.id} and these, at ${esc(mmIn(st.tags.sizeMm))}.</p>
        <div class="fc-make"><b>3D print in two colours</b><p class="hint">The best choice: STEP files for any CAD program, and a Bambu Studio project with the white and black already set.</p>
          <div class="button-row"><button type="button" class="primary" data-fc="make-two"${can?'':' disabled'}>Save the print files…</button></div></div>
        <div class="fc-make"><b>3D print in one colour and tape the tags on</b><p class="hint">The pictures print at true size, but paper curls and shines, so Torque reads it less reliably.</p>
          <div class="button-row"><button type="button" class="secondary" data-fc="make-one"${can?'':' disabled'}>Save the print files and pictures…</button></div></div>
        ${makeSaid?`<p class="hint" role="status" data-fc-madesay>${esc(makeSaid)}</p>`:''}`;}
    function findPane(){const cam=cameraNow(),old=st.camera&&!cam,f=found,straight=(f?.problems||[]).some(p=>/straight down/.test(p))||!!st.cameraHeight;
      const ask=asking?`<h3 class="cal-group-title">Which tag is at red’s left?</h3><p class="hint">Red’s left is the bottom-left corner of Torque’s field, as red’s drivers see it. Press that tag on the camera’s picture or on the field, or press its number here.</p>
        <div class="button-row fc-red">${[...asking.corners.ids].sort((a,b)=>a-b).map(id=>`<button type="button" class="secondary" data-fc-red="${id}">Tag ${id}</button>`).join('')}</div>`:'';
      const res=finding||asking?'':f?(f.ok?`<p class="fc-quality">${esc(f.quality||'')}</p>`:'')+(f.problems||[]).map(p=>`<p class="notice ${f.ok?'warn':'bad'}">${esc(p)}</p>`).join('')
        :cam?`<p class="fc-quality">${esc(quality(cam,lay(),st.camera.fieldErrIn).text)}</p>`:'';
      const sizes=finding||asking?'':f?.small?.length?`<p class="notice warn">${esc(sizeWords(f.small,st.tags.sizeMm,f.need))}</p>`:f?.none&&size.w?`<p class="notice warn">${esc(noTagWords(size.w,size.h))}</p>`:'';
      const said=!finding&&!asking&&f?.missing?`<p class="hint">${esc(f.missing)}</p>`:!finding&&!asking&&f?.ok&&f.corners?`<p class="hint">${esc(numberWords(f.corners.ids))}</p>`:'';
      const mirrored=!finding&&(f?.mirrored||st.camera?.cam?.mirrored)?'<p class="hint">The camera’s picture is mirrored, as a mirror shows it, so Torque turned it back.</p>':'';
      const notes=!finding&&f?.ok?(f.notes||[]).map(n=>`<p class="hint">${esc(n)}</p>`).join(''):'';
      return `<h2>Find the field</h2><p class="hint">Put the robot on the field with its tag in view, keep everything still, then press Find the field. It takes about 2 seconds.</p>
        <div class="button-row"><button type="button" class="${asking?'secondary':'primary'}" data-fc="find"${finding?' disabled':''}>${finding?'Looking…':cam?'Find the field again':'Find the field'}</button></div>
        ${straight?field('fc-height','Camera height above the floor (in)',numIn('fc-height','data-fc-height data-slider="off"',st.cameraHeight,{min:1,max:600,step:1})):''}
        ${old&&!f?'<p class="notice warn">Torque found the field with another camera. Press Find the field for this one.</p>':''}${ask}
        <div class="fc-result" data-fc-result>${res}${said}${sizes}${mirrored}${notes}${cam&&!finding&&!asking?`<p class="hint">${esc(cameraWords(cam))}</p>`:''}</div>${live()}`;}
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
      // A mirrored camera's own picture is shown turned back, as its tags are read.
      video.classList.toggle('fc-flip',st.source.kind==='local'&&st.source.mirrored);
      if(view==='watch')readings();paintFps();paintTrack();}

    // ---- what the person does
    function makeFiles(kind){makeSaid='';const L=lay(),corners=st.make.corners.filter(id=>id!==L.robot.id);
      const tags=[{id:L.robot.id,role:'robot'},...corners.map(id=>({id,role:'corner'}))];
      void Promise.resolve(o.native?.makeFiles?.({kind,sizeMm:st.tags.sizeMm,tags})).then(r=>{makeSaid=r?.folder?`Saved ${r.files?.length||'the'} files to ${r.folder}.`:'';render();},x=>{makeSaid=`They were not saved: ${x?.message||x}`;render();});}
    box.addEventListener('click',e=>{const t=e.target.closest?.('[data-fc-view],[data-fc-src],[data-fc-place],[data-fc-quality],[data-fc-fit],[data-fc-pires],[data-fc-red],[data-fc-pick],.fc-piece.pick[data-fc-tag],[data-fc],[data-fc-go]');if(!t)return;
      if(t.dataset.fcView||t.dataset.fcGo){const v=t.dataset.fcView||t.dataset.fcGo;if(v==='run')return void o.toRun?.();view=v;return render();}
      if(t.dataset.fcSrc){if(t.dataset.fcSrc===st.source.kind)return;switchSource(t.dataset.fcSrc);return;}
      if(t.dataset.fcPlace){if(t.dataset.fcPlace===st.source.placement)return;st.source.placement=t.dataset.fcPlace;save();resetPicture();drawField();return render();}
      if(t.dataset.fcQuality){if(t.dataset.fcQuality===st.source.quality)return;st.source.quality=t.dataset.fcQuality;save();resetPicture();drawField();return render();}
      if(t.dataset.fcFit){if(t.dataset.fcFit===st.tags.fit)return;st.tags.fit=t.dataset.fcFit;return tagsChanged();}
      if(t.dataset.fcPires)return void piResolution(t.dataset.fcPires);
      const red=t.dataset.fcRed??t.dataset.fcPick??(t.matches('.fc-piece.pick')?t.dataset.fcTag:undefined);if(red!==undefined)return redLeft(Number(red));
      const a=t.dataset.fc;
      if(a==='find')return startFind();
      if(a==='renumber'){st.tags.corners={ids:null,turns:null};return tagsChanged();}
      if(a==='retry'){camErr='';stopLocal();void startLocal();return render();}
      if(a==='pi-stop'){piStop();piState={on:false,busy:false,said:'',error:''};resetPicture();return render();}
      if(a==='record'){if(rec.on){rec.stop();recorded();}else{rec.start(time());compare=null;recSaid='';paintCompare();}return readings();}
      if(a==='pi-files'){piSaid='';void Promise.resolve(o.native?.savePiFiles()).then(p=>{piSaid=p?`Saved to ${p}. Copy that folder to the Pi.`:'';render();},x=>{piSaid=`They were not saved: ${x?.message||x}`;render();});return;}
      if(a==='make-two')return makeFiles('two-colour');
      if(a==='make-one')return makeFiles('one-colour');});
    // A tag in the camera's picture is pressed on pointer down: the picture is drawn again with every frame.
    over.addEventListener('pointerdown',e=>{const t=e.target.closest?.('[data-fc-pick]');if(t){e.preventDefault();redLeft(Number(t.dataset.fcPick));}});
    box.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('.fc-piece.pick[data-fc-tag]')){e.preventDefault();redLeft(Number(e.target.dataset.fcTag));}});
    box.addEventListener('change',e=>{const t=e.target;
      if(t.matches('[data-fc-device]')){const d=devices.find(x=>x.id===t.value);st.source.deviceId=t.value;st.source.label=d?.label||'';save();stopLocal();resetPicture();void startLocal();return render();}
      if(t.matches('[data-fc-size]')){const v=t.valueAsNumber;if(finite(v)&&v>=20&&v<=300)st.tags.sizeMm=v;return tagsChanged();}
      if(t.matches('[data-fc-make]')){const list=[...new Set(String(t.value).split(/[^0-9]+/).filter(Boolean).map(tagId).filter(x=>x!==null))].slice(0,12);if(list.length)st.make.corners=list;save();return render();}
      if(t.matches('[data-fc-rs]')){const v=t.valueAsNumber;st.robotSize[t.dataset.fcRs]=finite(v)&&v>0?clamp(v,1,48):null;return tagsChanged();}
      if(t.matches('[data-fc-r]')){const k=t.dataset.fcR,v=t.valueAsNumber;
        if(k==='id'){const id=tagId(v);if(id===null)return render();st.tags.robot.id=id;if(st.tags.corners.ids?.includes(id))st.tags.corners={ids:null,turns:null};}
        else if(k==='yaw')st.tags.robot.yaw=finite(v)?wrap(v):0;else st.tags.robot[k]=finite(v)?clamp(v,-30,30):0;return tagsChanged();}
      if(t.matches('[data-fc-height]')){const v=t.valueAsNumber;st.cameraHeight=finite(v)&&v>0?clamp(v,1,600):null;save();return;}});
    pane.addEventListener('focusout',()=>setTimeout(()=>{if(shown&&!pane.contains(document.activeElement))render();},0));
    box.addEventListener('submit',e=>{if(!e.target.matches('[data-fc-piform]'))return;e.preventDefault();const v=box.querySelector('[data-fc-pi]')?.value||'';st.source.pi=v.trim();save();piStop();resetPicture();void piConnect();});
    function tagsChanged(){save();asking=null;drawField();render();}
    function resetPicture(){lastDets=[];lastAt=0;firstAt=0;readAt=0;blank=0;flipTry=false;over.innerHTML='';canvas.hidden=true;video.hidden=true;$('[data-fc-nopic]').hidden=false;track={pose:null,seenAt:0,trail:[]};found=null;asking=null;note='';delete stage.dataset.pose;paintSeen();paintTrack();}
    function switchSource(k){stopSources();st.source.kind=k;save();resetPicture();camErr='';piState={on:false,busy:false,said:'',error:''};drawField();sync();render();}

    // ---- on and off: nothing runs while the page is hidden or Calibrate is left
    const active=()=>shown&&!(typeof document!=='undefined'&&document.hidden);
    function stopSources(){stopLocal();piStop();}
    function kick(){if(active()&&!timer)timer=setTimeout(loop,0);}
    function sync(){if(!active()){if(timer){clearTimeout(timer);timer=0;}stopSources();simLast=0;if(finding){finding=null;}if(rec.on&&rec.stop())recorded();busy=false;return;}
      if(st.source.kind==='local')void startLocal();if(st.source.kind==='pi'&&st.source.pi&&!piState.on&&!piState.busy&&!piState.error)void piConnect();kick();}
    if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(!shown)return;sync();render();});
    function shownFn(on){on=!!on;if(on===shown)return;shown=on;if(on){st=settings(o.store.get());if(st.recording&&!compare){const run=unpack(st.recording.samples);if(run.length)compareNow(run);}piState={on:false,busy:false,said:'',error:''};drawField();render();}sync();}
    return {shown:shownFn,refresh(){if(!shown)return;drawField();render();},state:()=>({st,view,found,asking,track,compare,recording:rec.on})};}

  return {create,settings,robotSize,layoutOf,simLayout,simShapes,tagPx,smallTags,sizeWords,noTagWords,sizesAfterFind,numberWords,quality,cameraWords,decimate,pack,unpack,simPose,recorder,sourceKey,SIM,QUALITY,SIM_ORDER,SIM_TURNS};
});
