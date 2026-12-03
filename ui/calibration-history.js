(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckCalibrationHistory=api;
})(globalThis,()=>{
  'use strict';
  // Keep bounded evidence separately from the constants the robot accepts.
  function evidence(v,depth=0){
    if(typeof v==='number')return Number.isFinite(v)?v:null;
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='string')return v.slice(0,400);
    if(depth>9||typeof v!=='object')return undefined;
    if(Array.isArray(v))return v.slice(0,1500).map(x=>evidence(x,depth+1));
    return Object.fromEntries(Object.entries(v).filter(([k])=>/^[\w.:-]{1,90}$/.test(k)&&!['__proto__','constructor','prototype'].includes(k))
      .slice(0,80).map(([k,x])=>[k,evidence(x,depth+1)]));
  }
  const valid=r=>r&&typeof r.id==='string'&&r.id.length<=64&&['control-hub','simulation','recording'].includes(r.source)&&Number.isFinite(Date.parse(r.at));
  function sanitize(rows){
    if(!Array.isArray(rows))return [];
    const seen=new Set(),kept=[];let size=0;
    for(const raw of rows.slice(-120).reverse()){
      if(!valid(raw))continue;
      const key=raw.id+'/'+raw.source;
      if(seen.has(key)&&(kept.length>=30||size>600000))continue;
      const rec=evidence(raw);
      seen.add(key);kept.push(rec);size+=JSON.stringify(rec).length;
    }
    return kept.reverse();
  }
  function append(project,id,result,source){
    const rec={...result,id,source,version:1,at:new Date().toISOString()};
    if(!valid(rec))throw Error('This run needs a robot, recording or simulation source.');
    const cal=project.calibration??={};
    cal.runs=sanitize([...(cal.runs||[]),rec]);return cal.runs.at(-1);
  }
  return {append,sanitize};
});
