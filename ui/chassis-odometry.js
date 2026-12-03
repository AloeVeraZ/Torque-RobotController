(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckChassisOdometry=api;})(globalThis,()=>{
  'use strict';
  const C=()=>globalThis.DeckSimConfig||require('./sim-config.js');
  const K=()=>globalThis.DeckChassisCal||require('./sim-chassis-cal.js');
  const W=()=>globalThis.DeckWiring||require('./sim-wiring.js');
  const L=()=>globalThis.DeckLinks||require('./sim-links.js');
  const I=()=>globalThis.DeckImuDriveCal||require('./imu-drive-cal.js');
  const A=()=>globalThis.DeckAutoCalibration||require('./auto-calibration.js');
  const P=()=>globalThis.DeckPedroHardwareCalibration||require('./pedro-hardware-calibration.js');
  const T=()=>globalThis.DeckTune||require('./sim-tune.js');
  const finite=Number.isFinite, mm=25.4, staleMs=450;
  const round=(x,n=3)=>+x.toFixed(n);
  const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
  const podLoc=loc=>loc==='odometry'||loc==='odometry3';
  const frameTime=f=>f?.t;
  const rad=d=>d*Math.PI/180;
  const wrap=d=>((d+180)%360+360)%360-180;
  const counterName=row=>row?.planned?row.name:row?.via||row?.name;

  function setup(project){
    const ch=K().chassisOf(project,C()),rows=W().state(project).rows;
    const name=(role,fallback)=>rows.find(r=>r.role===role)?.name||fallback;
    const pinReadout=project.calibration?.hub?.readout?.find(row=>row.kind==='pinpoint');
    const auxPin=['gyro','encoders'].includes(ch.loc)?project.robot?.devices?.pinpoint?.name||pinReadout?.name:null;
    const pin=name('pinpoint',auxPin||ch.pinpoint),solo=ch.pinpointImu||project.robot?.pinpointImu===true||!!auxPin;
    const kind=ch.loc==='fused'||solo?'pinpoint':ch.loc==='optical'?'otos':podLoc(ch.loc)?'imu':null;
    const pods=ch.pods.map(p=>{
      const row=rows.find(r=>r.role==='pod'&&r.key===`robot.${p.key}`);
      return {...p,name:counterName(row)||p.name};
    });
    const imu=name('imu',ch.imu),otos=name('otos',ch.otos);
    const xy=kind==='pinpoint'?!solo:kind==='otos'||pods.length>0;
    const hubScale=ch.odo.imu.scale*(ch.imuSign??(ch.odo.imu.reversed?-1:1));
    return {...ch,kind,name:kind==='pinpoint'?pin:kind==='otos'?otos:imu,xy,pods,pinpoint:pin,otos,imu,
      up:L().setupUp(ch.mount),hubScale,title:kind==='pinpoint'?'Pinpoint':kind==='otos'?'OTOS':'Tracking wheels and hub IMU'};
  }

  function dependency(project,ch=setup(project)){
    const imuRow=W().state(project).rows.find(r=>r.role==='imu');
    const mount=ch.kind==='imu'?[ch.mount,imuRow?.hub,imuRow?.bus,project.robot?.sensorPlace?.imu]:null;
    return T().hash([A().dependency(project,'localizer'),ch.kind,ch.name,ch.xy,mount]);
  }

  function health(ch,manifest,frame,values,travel){
    const index=manifest?.i2c?.findIndex(d=>d.n===ch.name&&d.k===ch.kind);
    const key=q=>`i:${ch.name}:${q}`,age=values[key('age')],status=frame?.i?.[index]?.v?.status;
    if(!(index>=0)||frame?.on?.[index]===0||frame?.on?.[index]===-1||finite(age)&&age>staleMs)
      return `No fresh readings from ${ch.name}. Check its configuration and connection.`;
    if(ch.kind==='pinpoint'&&status&&status.toUpperCase()!=='READY'){
      const usableHeading=/^FAULT_(NO_PODS_DETECTED|X_POD_NOT_DETECTED|Y_POD_NOT_DETECTED)$/.test(status);
      if(travel||!usableHeading)return `Pinpoint reports ${status}. Check the configured pods and wait for the sensor to be ready.`;
    }
    const headingKey=ch.kind==='imu'?(ch.up.axis==='Z'?'yaw':'w'+ch.up.axis.toLowerCase()):'h';
    if(!finite(values[key(headingKey)]))return `No heading reading from ${ch.name}.`;
    if(!travel)return '';
    if(podLoc(ch.loc)){
      if(ch.pods.length!==(ch.loc==='odometry3'?3:2)||new Set(ch.pods.map(p=>p.name)).size!==ch.pods.length)
        return 'Assign each tracking wheel to a different encoder port in Setup.';
      const missing=ch.pods.find(p=>!manifest.motors?.includes(p.name)||!finite(values[`m:${p.name}:pos`]));
      if(missing)return `The configured tracking wheel on ${missing.name} has no live counter. Check its encoder port.`;
    }else if(!(ch.kind==='pinpoint'?['x','y','ex','ey']:['x','y']).every(q=>finite(values[key(q)]))){
      return `${ch.title} has no complete position reading. Check the sensor and its configured tracking wheels.`;
    }
    return '';
  }

  function steps(project,{manifest,frame,values={},source}={}){
    if(project?.controller!=='ftc')return [];
    const ch=setup(project);
    if(!ch.kind)return [];
    const blocked=travel=>!manifest||!frame?source==='simulation'?'':'Start Torque Debug to check the configured odometry.':health(ch,manifest,frame,values,travel);
    return [{id:'odo-heading',title:'Odometry heading',detail:`Watch ${ch.title} at rest and check a marked turn.`,blocked:blocked(false)},
      ...(ch.xy?[{id:'odo-travel',title:'Odometry travel',detail:`Compare ${ch.title} with forward and sideways floor marks.`,blocked:blocked(true)}]:[])];
  }

  function observer(ch,travel){
    const absolute=ch.kind!=='imu',tr=travel?K().tracker(absolute?ch:{...ch,imuLive:1,odo:{...ch.odo,imu:{scale:1}}}):null;
    const readHeading=I().yawReader(absolute?'pinpoint':'hub',ch.name,absolute?undefined:ch.up);
    const readHub=ch.kind==='pinpoint'?I().yawReader('hub',ch.imu,ch.up):null;
    const countKeys=ch.kind==='pinpoint'?{x:`i:${ch.name}:ex`,y:`i:${ch.name}:ey`}:
      Object.fromEntries(ch.pods.map(p=>[p.key,`m:${p.name}:pos`]));
    let origin=null,hubContinuous=true;
    return (v,t)=>{
      const h=readHeading(v,t/1000)*(absolute?1:ch.hubScale);
      const parsed=absolute?v:{...v,[`i:${ch.imu}:yaw`]:h};
      if(tr&&!tr.zeroed&&!tr.zero(parsed))return null;
      const pose=tr?tr.update(parsed):null;
      if(tr&&!pose)return null;
      const counts=Object.fromEntries(Object.entries(countKeys).map(([k,key])=>[k,v[key]]));
      origin??=counts;
      const hubAge=v[`i:${ch.imu}:age`];
      const hubYaw=readHub&&(!finite(hubAge)||hubAge<=staleMs)?readHub(v,t/1000):null;
      if(!finite(hubYaw))hubContinuous=false;
      return {...pose,h,...(hubContinuous?{hubYaw}:{}),
        counts:Object.fromEntries(Object.entries(origin).filter(([,x])=>finite(x)).map(([k,x])=>[k,counts[k]-x]))};
    };
  }

  function demoAdapter(ctx,ch){
    const {demo,debug}=ctx,manifest={i2c:[{n:ch.name,k:ch.kind}],motors:ch.pods.map(p=>p.name)};
    const counts=Object.fromEntries(ch.pods.map(p=>[p.name,0]));
    let before=demo.pose(),stamp=performance.now(),values,ex=0,ey=0;
    const i=q=>`i:${ch.name}:${q}`;
    function sample(t){
      const p=demo.pose(),angle=rad(before.heading),dx=p.x-before.x,dy=p.y-before.y;
      const forward=dx*Math.cos(angle)+dy*Math.sin(angle),left=dy*Math.cos(angle)-dx*Math.sin(angle);
      const turn=wrap(p.heading-before.heading),dt=(t-stamp)/1000;
      for(const pod of ch.pods){
        const inches=pod.key==='perp'?left+pod.x*rad(turn):forward-pod.y*rad(turn);
        counts[pod.name]+=inches*ch.podTicksPerIn;
      }
      const d=ch.kind==='pinpoint'?mm:1,nominal=C().POD_TYPES[ch.odo.pinpoint.pods].ticksPerMm;
      ex+=(forward-ch.odo.pinpoint.xOffset*rad(turn))*mm*nominal;
      ey+=(left+ch.odo.pinpoint.yOffset*rad(turn))*mm*nominal;
      const wx=ch.up.axis==='X'?ch.up.sign*turn/(dt||1):0,wy=ch.up.axis==='Y'?ch.up.sign*turn/(dt||1):0;
      values={[i('x')]:p.x*d,[i('y')]:p.y*d,[i('h')]:p.heading,
        [i('ex')]:Math.round(ex),[i('ey')]:Math.round(ey),[i('yaw')]:p.heading*ch.up.sign,[i('wx')]:wx,[i('wy')]:wy,
        ...Object.fromEntries(Object.entries(counts).map(([n,x])=>[`m:${n}:pos`,Math.round(x)]))};
      stamp=t;before=p;
    }
    sample(stamp);
    const frame=()=>({t:stamp,i:[{v:{status:'READY'}}]});
    return {...ctx,debug:{latest:()=>({manifest,frame:frame()}),values:()=>values,listen(fn){
      return debug.listen(f=>{sample(f.t);fn(frame(),values);});
    }},async simulate({axis,direction,guard}){
      if(!guard())return null;
      const p=demo.pose(),n=axis==='heading'?90:12,angle=rad(p.heading+(axis==='strafe'?90:0));
      demo.place(axis==='heading'?{...p,heading:wrap(p.heading+direction*n)}:
        {...p,x:p.x+Math.cos(angle)*direction*n,y:p.y+Math.sin(angle)*direction*n});
      await ctx.clock.wait(100);
      return direction*n;
    }};
  }

  async function capture(ctx,ch,travel,perform){
    const {debug}=ctx,{manifest,frame}=debug.latest();
    const data=debug.values(),read=observer(ch,travel);
    const now=()=>Date.now();
    let t=frameTime(frame), seen=now(), fresh=false, failure=health(ch,manifest,frame,data,travel);
    let p=finite(t)&&!failure?read(data,t):null,low=0,high=0;
    if(!p)throw Error(failure||'No valid odometry sample. Restart Torque Debug and try again.');
    let failed;
    const fault=new Promise(resolve=>{failed=resolve;});
    function fail(text){
      if(failure)return;
      failure=text;
      ctx.stop?.();
      failed(null);
    }
    const active=()=>ctx.current?.()!==false;
    const guard=()=>{
      if(!active())fail('Odometry check stopped.');
      if(now()-seen>staleMs)fail('Odometry telemetry stopped updating. Repeat the check with Torque Debug running.');
      return !failure;
    };
    const off=debug.listen((f,v)=>{
      const stamp=frameTime(f);
      if(!finite(stamp)||stamp<t||stamp-t>staleMs){fail('Odometry telemetry restarted or has a gap. Repeat the check.');return;}
      if(stamp===t||failure)return;
      const latest=debug.latest();
      const problem=health(ch,latest.manifest,f,v,travel);
      if(problem){fail(problem);return;}
      const next=read(v,stamp);
      if(!next){fail('The odometry sample could not be read.');return;}
      t=stamp;seen=now();fresh=true;p=next;low=Math.min(low,p.h);high=Math.max(high,p.h);
    });
    const timer=setInterval(guard,100);
    try{
      const reference=await Promise.race([perform(guard),fault]);
      if(!guard()||!active())throw Error(failure||'Odometry check stopped.');
      if(reference===null||reference==='stop'||reference===false)throw Error('Odometry check stopped.');
      if(!fresh)throw Error('No new odometry samples arrived during the check.');
      return {reference,pose:p,stillRange:high-low};
    }finally{
      clearInterval(timer);off?.();
    }
  }

  const titleOf=(axis,sign)=>axis==='heading'?'Turn left about the center':axis==='forward'?
    (sign>0?'Push the robot straight forward':'Pull the robot straight back'):
    (sign>0?'Slide the robot straight left':'Slide the robot straight right');
  const validReference=(axis,value,sign)=>finite(value)&&Math.sign(value)===sign&&
    (axis==='heading'?Math.abs(value)>=30&&Math.abs(value)<=1080:Math.abs(value)>=6&&Math.abs(value)<=144);

  function moveCheck(ch,id,axis,direction,run,source){
    const {reference,pose}=run,heading=axis==='heading',observed=heading?pose.h:axis==='forward'?pose.x:pose.y;
    if(!validReference(axis,reference,direction)||!finite(observed))
      throw Error(heading?'Enter the marked angle turned.':'Measure at least 6 inches between the marks and enter that distance.');
    const cross=heading?null:axis==='forward'?pose.y:pose.x;
    const straight=heading||Math.abs(pose.h)<=5&&Math.abs(cross)<=Math.max(1,Math.abs(reference)*.12);
    const channels=heading||ch.kind==='otos'?[]:ch.kind==='pinpoint'?
      [{key:axis==='forward'?'x':'y',name:`Pinpoint ${axis==='forward'?'X':'Y'} pod`}]:
      ch.pods.filter(p=>axis==='strafe'?p.key==='perp':p.key!=='perp').map(p=>({key:p.key,name:p.name}));
    const quiet=channels.filter(p=>!finite(pose.counts[p.key])||Math.abs(pose.counts[p.key])<6);
    const agrees=!quiet.length&&straight&&Math.sign(observed)===direction&&Math.abs(observed-reference)<=Math.max(heading?5:1,Math.abs(reference)*.08);
    return {id,axis,direction,grade:source==='simulation'?'simulated':agrees?'verified':'mismatch',agrees,straight,
      observed:round(observed),reference:round(reference),unit:heading?'degrees':'inches',counts:pose.counts,
      ...(heading?{}:{cross:round(cross),heading:round(pose.h)}),
      ...(heading&&finite(pose.hubYaw)?{hubYaw:round(pose.hubYaw),detail:`The hub IMU read ${round(pose.hubYaw,1)} degrees during the same turn.`}:
        quiet.length?{detail:`${quiet.map(p=>p.name).join(' and ')} did not count during the marked move. Check the pod and cable.`}:{})};
  }

  function repeat(values){
    if(values.length!==2||values[0]*values[1]<=0)return null;
    const mean=avg(values);
    return values.every(x=>Math.abs(x/mean-1)<=.04)?mean:null;
  }

  function proposal(ch,checks){
    const travel=checks.filter(c=>c.id==='odo-travel');
    if(travel.length!==4||!travel.every(c=>c.straight))return null;
    const ratios=(axis,key)=>repeat(travel.filter(c=>c.axis===axis).map(c=>c.counts[key]/c.reference));
    if(ch.kind==='pinpoint'){
      if(!travel.every(c=>Math.sign(c.observed)===c.direction))return null;
      const x=ratios('forward','x'),y=ratios('strafe','y');
      if(!x||!y||Math.abs(Math.abs(x/y)-1)>.06)return null;
      const ticksPerMm=round(avg([Math.abs(x),Math.abs(y)])/mm,5);
      const current=ch.odo.pinpoint.ticksPerMm??C().POD_TYPES[ch.odo.pinpoint.pods].ticksPerMm;
      if(ticksPerMm/current<.5||ticksPerMm/current>2||Math.abs(ticksPerMm/current-1)<.015)return null;
      return {kind:'pinpoint',settings:{ticksPerMm},text:`Use ${ticksPerMm} ticks/mm for the Pinpoint. Both pods agreed in both directions.`};
    }
    if(ch.kind!=='imu')return null;
    const settings={};
    for(const p of ch.pods){
      const axis=p.key==='perp'?'strafe':'forward',rate=ratios(axis,p.key);
      if(!rate)return null;
      const scale=round(ch.podTicksPerIn/Math.abs(rate),5),reversed=rate<0;
      if(scale<.8||scale>1.25)return null;
      if(reversed!==p.reversed||Math.abs(scale/(p.scale||1)-1)>=.015)settings[p.key]={reversed,scale};
    }
    return Object.keys(settings).length?{kind:'pods',settings,text:'Use the measured scale and direction of each tracking wheel.'}:null;
  }

  async function runSelected(ids,ctx){
    const {project,source,ask}=ctx;
    const ch=setup(project),configuration=dependency(project,ch),checks=[];
    const result=(ok,text,more)=>({ok,text,source,checks:ok?checks:[],configuration,...more});
    if(!ids.length)return result(true,'');
    if(!['control-hub','simulation'].includes(source)||!ch.kind||typeof ask!=='function')return result(false,'Odometry checks could not start.');
    const current=()=>ctx.current?.()!==false&&configuration===dependency(project);
    const context={...(source==='simulation'&&ctx.demo?demoAdapter(ctx,ch):ctx),current};
    const cancel=value=>value===null||value===false||value==='stop'||!current();
    try{
      for(const id of [...new Set(ids)]){
        const travel=id==='odo-travel';
        if(!travel&&id!=='odo-heading'||travel&&!ch.xy)throw Error('This odometry check is unavailable for the configured sensors.');
        const heading=id==='odo-heading',unit=heading?'degrees':'inches';
        if(heading){
          ctx.say?.(`Keep the robot still while Torque watches ${ch.title}.`);
          const stationary=await capture(context,ch,false,async()=>{
            if(ctx.clock?.wait)await ctx.clock.wait(850);else await new Promise(resolve=>setTimeout(resolve,850));
            return true;
          });
          const agrees=stationary.stillRange<=1.5;
          checks.push({id,axis:'stationary',observed:round(stationary.stillRange),unit,limit:1.5,agrees,
            grade:source==='simulation'?'simulated':agrees?'verified':'mismatch'});
        }
        for(const [axis,direction] of heading?[['heading',1]]:[['forward',1],['forward',-1],['strafe',1],['strafe',-1]]){
          const mark=heading?'Square the robot to a starting line. Mark a left turn of about 90° around the center of the chassis.':
            `Mark a straight path of at least 6 inches for this move. ${titleOf(axis,direction)} during the next step.`;
          const existing=ctx.captures?.find(r=>r.axis===axis&&r.direction===direction&&r.source===source&&r.configuration===configuration&&r.independent);
          if(existing){checks.push(moveCheck(ch,id,axis,direction,existing,source));continue;}
          const simulated=source==='simulation'&&typeof context.simulate==='function';
          const plan=!heading&&source==='control-hub'&&ctx.stop&&ctx.pulse?ctx.poweredReference?.[axis]:null;
          const powerPrompt=`${mark} Put the robot on its starting mark with 3 feet clear on all sides and keep everyone clear before running the powered move.`;
          const accepted=simulated||await ask({id,phase:'start',axis,direction,
            text:plan?powerPrompt:`${mark} Press Continue when the robot is on its starting mark.`,
            ...(plan?{choices:[['powered','Run short move'],['manual','Move by hand']]}:{})});
          if(cancel(accepted))throw Error('Odometry check stopped.');
          const motion=await capture(context,ch,travel,async guard=>{
            if(simulated)return context.simulate({axis,direction,guard});
            const p=accepted==='powered'&&plan&&await ctx.pulse({axis,direction,guard,...plan});
            if(p&&!p.ok&&!p.unavailable)throw Error(p.text||'The bounded move stopped.');
            const sign=heading?'Use positive degrees for a left turn.':`Use a ${direction>0?'positive':'negative'} distance when the robot moved as asked.`;
            const text=p?.ok?`Measure the actual travel from the marks. ${sign}`:
              `${titleOf(axis,direction)}. Stop at the marked endpoint, then enter the actual ${heading?'angle':'travel'}. ${sign}`;
            return ask({id,phase:'finish',axis,direction,unit:heading?'deg':'in',text});
          });
          checks.push(moveCheck(ch,id,axis,direction,motion,source));
        }
      }
      if(!current())throw Error('The odometry setup changed. Repeat the check.');
      const stock=source==='control-hub'&&P().measured(project).localizer;
      const candidate=source==='control-hub'&&!stock?proposal(ch,checks):null;
      const disagreements=checks.filter(c=>!c.agrees);
      let text=source==='simulation'?'Odometry checked in simulation.':disagreements.length?
        'Odometry disagreed with one or more marks. Check the signed readings before changing the setup.':'Odometry agreed with the marked checks.';
      if(stock)text+=' The accepted Quickstart settings are still in use.';
      else if(ch.kind==='otos'&&disagreements.length)text+=' Run the OTOS calibration procedure to check its scalars and mount.';
      else if(ch.kind==='pinpoint'&&disagreements.some(c=>c.id==='odo-travel')&&!candidate)text+=' Run the Pinpoint procedure to check pod type, directions and offsets.';
      return result(true,text,{candidate});
    }catch(e){return result(false,e.message);}
  }

  const recordKey=source=>source==='simulation'?'simOdometryChecks':'odometryChecks';
  function applied(project){
    const rec=project.calibration?.chassis?.odometryChecks;
    if(rec?.source!=='control-hub'||!rec.applied)return null;
    const ch=setup(project),{kind,settings}=rec.applied;
    if(rec.hardware!==dependency(project,ch)||!settings)return null;
    if(kind==='pinpoint'&&ch.kind==='pinpoint'&&ch.xy){
      const resolution=settings.ticksPerMm,current=ch.odo.pinpoint.ticksPerMm??C().POD_TYPES[ch.odo.pinpoint.pods].ticksPerMm;
      if(finite(resolution)&&resolution/current>=.5&&resolution/current<=2)return {kind,settings:{ticksPerMm:resolution}};
    }
    if(kind==='pods'&&podLoc(ch.loc)){
      const roles=new Set(ch.pods.map(p=>p.key)),pairs=Object.entries(settings);
      if(pairs.length&&pairs.every(([role,p])=>roles.has(role)&&typeof p?.reversed==='boolean'&&finite(p.scale)&&p.scale>=.8&&p.scale<=1.25))
        return {kind,settings};
    }
    return null;
  }

  function accept(project,result,{apply=false}={}){
    const {source,checks,configuration}=result;
    const ch=setup(project);
    if(!result.ok||!Array.isArray(checks)||!checks.length||!['control-hub','simulation'].includes(source)||configuration!==dependency(project,ch))return false;
    const record=(project.calibration??={}).chassis??={},key=recordKey(source);
    const candidate=apply&&source==='control-hub'&&!P().measured(project).localizer?proposal(ch,checks):null;
    const previous=record[key],valid=previous?.hardware===configuration&&Array.isArray(previous.checks);
    const ids=new Set(checks.map(c=>c.id));
    record[key+'Before']=previous||false;
    record[key]={source,checks:[...(valid?previous.checks.filter(c=>!ids.has(c.id)):[]),...checks],configuration,
      at:new Date().toISOString(),applied:candidate||(valid?previous.applied:null),hardware:configuration};
    return record[key];
  }

  function undo(project,source='control-hub'){
    const record=project.calibration?.chassis,key=recordKey(source),before=record?.[key+'Before'];
    if(before===undefined||record[key]?.hardware!==dependency(project))return false;
    if(before)record[key]=before;else delete record[key];
    delete record[key+'Before'];return true;
  }
  return {steps,runSelected,accept,undo,dependency,applied,counterName};
});
