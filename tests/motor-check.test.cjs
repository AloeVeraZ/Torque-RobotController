'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),M=require('../ui/motor-check.js');

test('a motor that draws current is plugged in; one that reads about 0 A is not',()=>{
  assert.equal(M.decide({idle:[0,0],during:[.18,.22,.2]}).result,'on');
  assert.equal(M.decide({idle:[0,.01],during:[.9,1.4]}).result,'on','held still it draws more');
  const off=M.decide({idle:[0,0],during:[0,.01,0]});assert.equal(off.result,'off');assert.equal(off.text,'Draws no current: check its cable and port');
  assert.equal(M.decide({idle:[],during:[0,0]}).result,'off','no idle reading counts as 0 A');
  assert.equal(M.decide({idle:[0,0],during:[.2,.2]}).text,'Plugged in');
});

test('too few or unclear readings say Couldn’t tell, never a guess',()=>{
  assert.equal(M.decide({idle:[0],during:[.3]}).result,'unknown','one reading is not enough');
  assert.equal(M.decide({idle:[0],during:[NaN,null,.3]}).result,'unknown','readings that are not numbers do not count');
  const mid=M.decide({idle:[0,0],during:[.06,.07,.05]});assert.equal(mid.result,'unknown','between the two bands');assert.match(mid.text,/^Couldn’t tell: /);
  assert.equal(M.decide({idle:[.3,.35],during:[.5,.5]}).result,'unknown','already drawing current at 0 power');
  assert.equal(M.decide({idle:[0,.03],during:[.13,.14]}).result,'on','noise under the band still lets a clear rise through');
  assert.equal(M.decide({idle:[0,.03],during:[0,.08,.02]}).result,'unknown','a single spike is neither');
});

// A robot running Torque Debug: a 10 ms loop reading one of three motors' current a loop, a frame every 20 ms. plugged: names on ports.
function robot(plugged){const names=['left','right','arm'],power=[0,0,0],amps=[NaN,NaN,NaN],reads=[0,0,0],sent=[],ends=new Set(),fns=new Set();let at=0,turn=0,on=true,t=0,frame=null;
  const timer=setInterval(()=>{for(let k=0;k<2;k++){if(Date.now()-at>300)power.fill(0);const m=turn++%3;amps[m]=plugged.includes(names[m])?Math.abs(power[m])*1.1+.002:0;reads[m]++;}
    frame={t:t+=20,m:names.map((_,i)=>[0,0,power[i],amps[i],0,reads[i]])};for(const fn of fns)fn(frame);},20);
  const debug={running:()=>on,latest:()=>({manifest:{motors:names},frame}),listen(fn){fns.add(fn);return ()=>fns.delete(fn);},onEnd(fn){ends.add(fn);return ()=>ends.delete(fn);},
    async send(line){if(!on)return false;sent.push(line);const [c,n,v]=line.split('\t');if(c==='M'){power[names.indexOf(n)]=+v;at=Date.now();}if(c==='X')power.fill(0);
      if(power.filter(Boolean).length>1)throw Error('two motors at once');return true;}};
  return {debug,sent,stop(){clearInterval(timer);},end(){on=false;for(const fn of ends)fn();}};}

test('motorsOn checks one motor at a time at no more than 25 %, and stops each with X',async()=>{
  const r=robot(['left','arm']);try{await new Promise(d=>setTimeout(d,100));
    const seen=[],out=await M.create({debug:r.debug}).motorsOn(['left','right','arm'],{power:.9,onEach:x=>seen.push(x.name)});
    assert.deepEqual(out.map(x=>[x.name,x.result]),[['left','on'],['right','off'],['arm','on']]);assert.deepEqual(seen,['left','right','arm']);
    const powers=r.sent.filter(l=>l.startsWith('M\t')).map(l=>+l.split('\t')[2]);assert.ok(Math.max(...powers)<=.25,'never above 25 %, whatever was asked');
    for(const n of ['left','right','arm']){const last=r.sent.map((l,i)=>[l,i]).filter(([l])=>l.startsWith(`M\t${n}\t`)).at(-1)[1];assert.equal(r.sent[last],`M\t${n}\t0`);assert.equal(r.sent[last+1],'X','X after each pulse');}
  }finally{r.stop();}
});

test('motorsOn stops at once when the page is left or Torque Debug drops, and says which motors it did not reach',async()=>{
  const r=robot(['left']);try{await new Promise(d=>setTimeout(d,100));let left=false;setTimeout(()=>{left=true;},300);
    const out=await M.create({debug:r.debug}).motorsOn(['left','right'],{still:()=>!left});assert.deepEqual(out.map(x=>x.stopped),[true,true]);assert.equal(r.sent.at(-1),'X');
    const c=M.create({debug:r.debug});setTimeout(()=>r.end(),300);const gone=await c.motorsOn(['left']);assert.equal(gone[0].stopped,true);assert.equal(c.busy(),false);
    assert.equal((await c.motorsOn(['left']))[0].why,'Torque Debug is not running on the robot.');
  }finally{r.stop();}
});

test('a motor the robot does not have, or an older Torque Debug, is never pulsed',async()=>{
  const r=robot(['left']);try{await new Promise(d=>setTimeout(d,100));const c=M.create({debug:r.debug});
    assert.match((await c.motorsOn(['lift']))[0].why,/no motor named “lift”/);
    const old={...r.debug,latest:()=>{const l=r.debug.latest();return {...l,frame:{...l.frame,m:l.frame.m.map(x=>x.slice(0,5))}};}};
    assert.match((await M.create({debug:old}).motorsOn(['left']))[0].why,/older than this Torque/);assert.equal(r.sent.length,0);
  }finally{r.stop();}
});

test('two callers never run at once: the second is told a check is already running',async()=>{
  const r=robot(['left','right']);try{await new Promise(d=>setTimeout(d,100));const a=M.create({debug:r.debug}),b=M.create({debug:r.debug});
    const [x,y]=await Promise.all([a.motorsOn(['left']),b.motorsOn(['right'])]);assert.equal(x[0].result,'on');assert.equal(y[0].why,'A check is already running.');assert.equal(y[0].stopped,true);
    assert.ok(!r.sent.some(l=>l.startsWith('M\tright\t')),'right was never pulsed');
  }finally{r.stop();}
});
