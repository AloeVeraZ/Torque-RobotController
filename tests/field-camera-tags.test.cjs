'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const tags=require('../ui/field-camera-tags.js');

// A pinhole camera at `eye` looking at `at`, image top toward `up`, focal length f in pixels, Brown k1/k2.
// Integer (u,v) is a pixel centre. Points past the radius where r(1+k1r²+k2r⁴) stops growing return null, so a
// strong barrel lens never folds the far floor back over the frame.
function camera({eye,at,up=[0,1,0],f,width=1280,height=720,k1=0,k2=0}){
  const sub=(a,b)=>a.map((v,i)=>v-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit=a=>{const l=Math.hypot(...a);return a.map(v=>v/l);},dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const fw=unit(sub(at,eye)),right=unit(cross(fw,up)),down=cross(fw,right),cx=(width-1)/2,cy=(height-1)/2;
  let rmax2=Infinity;
  for(let r2=0;r2<50;r2+=.001)if(1+3*k1*r2+5*k2*r2*r2<=0){rmax2=r2*.92;break;}
  return (x,y,z)=>{
    const p=sub([x,y,z],eye),zc=dot(p,fw);if(zc<1e-6)return null;
    const xn=dot(p,right)/zc,yn=dot(p,down)/zc,r2=xn*xn+yn*yn;if(r2>rmax2)return null;
    const g=1+k1*r2+k2*r2*r2;return [cx+f*xn*g,cy+f*yn*g];
  };
}
// A tag lying flat (or on the robot's top) at (x,y,z), side s inches, turned `deg` counter-clockwise.
function flatTag(id,x,y,s,deg=0,z=0){
  const c=Math.cos(deg*Math.PI/180),n=Math.sin(deg*Math.PI/180),a=s/2;
  const at=(i,j)=>[x+a*(i*c-j*n),y+a*(i*n+j*c),z];
  return {id,corners:[at(-1,-1),at(1,-1),at(1,1),at(-1,1)]};
}
const W=1280,H=720;
function layout(size=8,robot=6,turns=[0,0,0,0,0]){
  return [flatTag(30,12,12,size,turns[0]),flatTag(31,132,12,size,turns[1]),flatTag(32,132,132,size,turns[2]),flatTag(33,12,132,size,turns[3]),flatTag(34,72,72,robot,turns[4],14)];
}
const overhead=(o={})=>camera({eye:[72,72,120],at:[72,72,0],f:600,...o});
const side=(o={})=>camera({eye:[72,-10,92],at:[72,66,0],f:560,...o});
const truth=(project,list)=>new Map(list.map(t=>[t.id,t.corners.map(p=>project(...p))]));

function roundTrip(project,list,frame={},opts={}){
  const img=tags.synth({width:W,height:H,project,tags:list,background:'field',seed:7,...frame});
  const found=tags.detect(img,W,H,opts),want=truth(project,list);
  for(const [id,cs] of want)for(const p of cs){assert.ok(p,`tag ${id} is in front of the camera`);assert.ok(p[0]>4&&p[1]>4&&p[0]<W-5&&p[1]<H-5,`tag ${id} is inside the frame: ${p}`);}
  const errs=[];
  for(const [id,cs] of want){
    const d=found.find(t=>t.id===id);assert.ok(d,`tag ${id} found (found ${found.map(t=>t.id)})`);
    const side=Math.hypot(cs[1][0]-cs[0][0],cs[1][1]-cs[0][1]);
    const e=Math.sqrt(cs.reduce((s,p,i)=>s+(p[0]-d.corners[i][0])**2+(p[1]-d.corners[i][1])**2,0)/4);
    errs.push({id,side:+side.toFixed(1),rms:+e.toFixed(3),hamming:d.hamming,margin:d.margin});
  }
  assert.equal(found.length,want.size,'no extra detections');
  return errs;
}
const report=(name,errs)=>{const worst=Math.max(...errs.map(e=>e.rms));console.log(`# ${name}: worst corner RMS ${worst.toFixed(3)} px`,JSON.stringify(errs));return worst;};

test('cells() draws exactly what three-view draws for ids 30–45',()=>{
  const src=fs.readFileSync(path.join(__dirname,'../ui/vendor/three-view.js'),'utf8');
  const m=src.match(/var sX=\[[^\]]*\],aX=\[[^\]]*\],rX=\{[^}]*\};function wY\(g\)\{.*?return I\}/);
  assert.ok(m,'three-view still has its tag drawing code');
  const wY=new Function(m[0]+';return wY;')();
  for(let id=30;id<=45;id++)assert.deepEqual(Array.from(tags.cells(id)),Array.from(wY(id)),`tag ${id}`);
  assert.throws(()=>tags.cells(7),/no 36h11 code/);
});

test('the copied codes keep 36h11 distances: at least 11 apart in every quarter turn',()=>{
  const rot=g=>{const o=new Uint8Array(100);for(let r=0;r<10;r++)for(let c=0;c<10;c++)o[r*10+c]=g[(9-c)*10+r];return o;};
  const grids=[];for(let id=30;id<=45;id++){let g=tags.cells(id);for(let k=0;k<4;k++){grids.push({id,k,g});g=rot(g);}}
  let min=99;
  for(let i=0;i<grids.length;i++)for(let j=i+1;j<grids.length;j++){
    const a=grids[i],b=grids[j];if(a.id===b.id&&a.k!==0&&b.k!==0)continue;// a code against its own turns once
    let d=0;for(let k=0;k<100;k++)d+=a.g[k]!==b.g[k];min=Math.min(min,d);
  }
  assert.ok(min>=11,`minimum distance ${min}`);
});

test('overhead camera, straight down from 120 in',()=>{
  const p=overhead(),w=report('overhead',roundTrip(p,layout()));assert.ok(w<.5);
});
test('camera off the side, 92 in up, tilted about 40°',()=>{
  const p=side(),w=report('side tilted',roundTrip(p,layout(9,7)));assert.ok(w<.5);
});
test('the same with barrel distortion k1 = −0.25',()=>{
  const p=side({k1:-.25,f:640}),w=report('side tilted, k1 −0.25',roundTrip(p,layout(9,7)));assert.ok(w<.5);
});
test('small tags about 24 px across',()=>{
  const p=overhead(),w=report('small tags',roundTrip(p,layout(4.8,4.2)));assert.ok(w<.5);
});
test('large tags, about 300 px across, with and without barrel distortion',()=>{
  for(const k1 of [0,-.25]){
    const p=camera({eye:[72,72,40],at:[72,72,0],f:600,k1}),w=report(`large, k1 ${k1}`,roundTrip(p,[flatTag(40,72,72,20,23)]));assert.ok(w<.5);
  }
});
test('tags turned in their own plane',()=>{
  const p=overhead(),w=report('turned',roundTrip(p,layout(8,6,[15,37,128,251,300])));assert.ok(w<.5);
});
test('noise, blur and a light gradient',()=>{
  const p=side();
  const w=report('noise 4 + blur 1 + gradient 0.3',roundTrip(p,layout(9,7,[0,20,200,90,45]),{noise:4,blur:1,gradient:.3}));
  assert.ok(w<1.5);
  const p2=overhead(),w2=report('overhead noise 6 + blur 1.2 + gradient 0.4',roundTrip(p2,layout(),{noise:6,blur:1.2,gradient:.4}));
  assert.ok(w2<1.5);
});
test('the field with no tags gives no detections',()=>{
  for(const [name,p] of [['overhead',overhead()],['side',side()],['barrel',side({k1:-.25,f:640})]])for(const noise of [0,5]){
    const img=tags.synth({width:W,height:H,project:p,background:'field',noise,blur:noise?1:0,gradient:noise?.3:0,seed:3});
    assert.deepEqual(tags.detect(img,W,H),[],`${name}, noise ${noise}`);
  }
});
test('ids not asked for are ignored, and a tag still resolves to its true id',()=>{
  const p=overhead(),img=tags.synth({width:W,height:H,project:p,tags:layout(),background:'field'});
  assert.deepEqual(tags.detect(img,W,H,{ids:[30,32]}).map(t=>t.id).sort(),[30,32]);
  assert.deepEqual(tags.detect(img,W,H,{ids:new Set([45])}),[]);
  const only=Object.fromEntries([31,33].map(id=>[id,tags.CODES[id]]));
  assert.deepEqual(tags.detect(img,W,H,{codes:only}).map(t=>t.id).sort(),[31,33]);
});
test('decimate 2 still finds normal-size tags',()=>{
  const p=overhead(),img=tags.synth({width:W,height:H,project:p,tags:layout(),background:'field',noise:3,blur:.8});
  const found=tags.detect(img,W,H,{decimate:2});assert.deepEqual(found.map(t=>t.id).sort(),[30,31,32,33,34]);
});
test('timing on a 1280×720 frame',()=>{
  const p=side({k1:-.25,f:640}),frame={width:W,height:H,project:p,tags:layout(9,7),background:'field',noise:4,blur:1,gradient:.3};
  const median=fn=>{fn();const t=[];for(let i=0;i<10;i++){const s=process.hrtime.bigint();fn();t.push(Number(process.hrtime.bigint()-s)/1e6);}t.sort((a,b)=>a-b);return t[5];};
  const img=tags.synth(frame);
  const ts=median(()=>tags.synth(frame)),td=median(()=>tags.detect(img,W,H)),td2=median(()=>tags.detect(img,W,H,{decimate:2}));
  console.log(`# timing: synth ${ts.toFixed(1)} ms, detect ${td.toFixed(1)} ms, detect decimate 2 ${td2.toFixed(1)} ms`);
  assert.ok(ts<500&&td<500);
});
test('print sheet is in real inches and names the tag',()=>{
  const svg=tags.printSheet(32,6);
  assert.match(svg,/^<svg [^>]*width="8in" height="8\.6in"/);
  assert.match(svg,/Tag 32 · 6 in<\/text>/);
  // black area: 28 border cells plus the zero bits, each (6/8)² square inches
  const cells=tags.cells(32);let black=0;for(const v of cells)black+=v?0:1;
  const rects=[...svg.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="([\d.]+)" height="([\d.]+)"\/>/g)].reduce((s,m)=>s+(+m[1])*(+m[2]),0);
  assert.ok(Math.abs(rects-black*(6/8)**2)<1e-6);
  assert.throws(()=>tags.printSheet(32,0));
});
