(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.DeckFieldSolve=value;})(typeof globalThis==='object'?globalThis:this,()=>{
  'use strict';
  // Calibrate → Field camera: the geometry. A webcam over the field sees four AprilTags flat on the floor
  // near the corners (where the field is) and one on top of the robot (where the robot is).
  //
  // Field frame (shared with Simulate, see ui/sim-export.js): inches, origin at the field's bottom-left,
  // +X right, +Y up, +Z up from the floor; headings in degrees counter-clockwise from +X. A flat tag with
  // yaw 0 has its printed "up" (tag +y) along field +Y.
  //
  // Detections are {id, corners:[[u,v]×4], center:[u,v]} in pixels, u right, v down, from ui/field-camera-tags.js.
  // Integer (u,v) is the centre of a pixel (OpenCV style), so the default principal point is ((W−1)/2, (H−1)/2).
  // Corner order is the tag's own frame printed upright: 0 (−s/2,−s/2) lower-left, 1 (+s/2,−s/2)
  // lower-right, 2 (+s/2,+s/2) upper-right, 3 (−s/2,+s/2) upper-left. Seen from above, 0→1→2→3 runs
  // counter-clockwise in field (x,y) and clockwise on the image (v down); corner 0 sits lower on the
  // image (larger v) than corner 3 when the tag's up points away from the bottom of the picture.
  //
  // Camera: pinhole, fx = fy = f, principal point (cx,cy), Brown radial k1,k2; Xc = R·Xw + t with OpenCV
  // axes (x right, y down, z forward). The camera centre is −Rᵀt.
  //
  // No DOM and no dependencies: pure math.
  const D2R=Math.PI/180,R2D=180/Math.PI,finite=Number.isFinite;
  const FIELD=144; // the field size Simulate uses (ui/field-model.js and ui/sim-planner.js: SIZE=144)
  const SIGMA_PX=.5; // assumed corner noise for weighting and conditioning, per averaged frame
  const CORNER_NAMES=['bottom-left','bottom-right','top-right','top-left'];

  // ---------- small linear algebra ----------
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const norm=a=>Math.sqrt(dot(a,a));
  const scale=(a,k)=>a.map(x=>x*k);
  const sub=(a,b)=>a.map((x,i)=>x-b[i]);
  const add=(a,b)=>a.map((x,i)=>x+b[i]);
  const mulMV=(M,v)=>M.map(r=>dot(r,v));
  const mulMM=(A,B)=>A.map(r=>B[0].map((_,j)=>r.reduce((s,x,k)=>s+x*B[k][j],0)));
  const T=M=>M[0].map((_,j)=>M.map(r=>r[j]));
  // Solve A x = b by Gaussian elimination with partial pivoting; null when singular.
  function solve(A,b){
    const n=A.length,M=A.map((r,i)=>[...r,b[i]]);
    for(let c=0;c<n;c++){
      let p=c;for(let r=c+1;r<n;r++)if(Math.abs(M[r][c])>Math.abs(M[p][c]))p=r;
      if(!(Math.abs(M[p][c])>1e-300))return null;
      [M[c],M[p]]=[M[p],M[c]];
      for(let r=0;r<n;r++){if(r===c)continue;const k=M[r][c]/M[c][c];if(k)for(let j=c;j<=n;j++)M[r][j]-=k*M[c][j];}
    }
    return M.map((r,i)=>r[n]/r[i]);
  }
  // Inverse of a symmetric positive (semi)definite matrix through scaling to unit diagonal; a near-null
  // direction comes back as a huge variance, which is what the conditioning check wants.
  function invSym(A){
    const n=A.length,d=A.map((r,i)=>Math.sqrt(Math.max(r[i],1e-300)));
    const S=A.map((r,i)=>r.map((x,j)=>x/(d[i]*d[j])));
    for(let i=0;i<n;i++)S[i][i]+=1e-12;
    const out=[...Array(n)].map(()=>Array(n).fill(0));
    for(let j=0;j<n;j++){const e=Array(n).fill(0);e[j]=1;const x=solve(S,e);if(!x)return null;for(let i=0;i<n;i++)out[i][j]=x[i]/(d[i]*d[j]);}
    return out;
  }
  // Jacobi eigen-decomposition of a symmetric matrix: {values, vectors (columns)}.
  function eigSym(A){
    const n=A.length,a=A.map(r=>[...r]),v=[...Array(n)].map((_,i)=>[...Array(n)].map((_,j)=>i===j?1:0));
    for(let sweep=0;sweep<100;sweep++){
      let off=0;for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)off+=a[i][j]*a[i][j];
      if(off<1e-30)break;
      for(let p=0;p<n;p++)for(let q=p+1;q<n;q++){
        if(Math.abs(a[p][q])<1e-300)continue;
        const th=(a[q][q]-a[p][p])/(2*a[p][q]),t=Math.sign(th||1)/(Math.abs(th)+Math.sqrt(th*th+1)),c=1/Math.sqrt(t*t+1),s=t*c;
        for(let k=0;k<n;k++){const akp=a[k][p],akq=a[k][q];a[k][p]=c*akp-s*akq;a[k][q]=s*akp+c*akq;}
        for(let k=0;k<n;k++){const apk=a[p][k],aqk=a[q][k];a[p][k]=c*apk-s*aqk;a[q][k]=s*apk+c*aqk;}
        for(let k=0;k<n;k++){const vkp=v[k][p],vkq=v[k][q];v[k][p]=c*vkp-s*vkq;v[k][q]=s*vkp+c*vkq;}
      }
    }
    return {values:a.map((r,i)=>r[i]),vectors:v};
  }
  // Rotation exp([w]×) (Rodrigues).
  function expRot(w){
    const th=norm(w);if(th<1e-12)return [[1,-w[2],w[1]],[w[2],1,-w[0]],[-w[1],w[0],1]];
    const k=scale(w,1/th),c=Math.cos(th),s=Math.sin(th),C=1-c,[x,y,z]=k;
    return [[c+x*x*C,x*y*C-z*s,x*z*C+y*s],[y*x*C+z*s,c+y*y*C,y*z*C-x*s],[z*x*C-y*s,z*y*C+x*s,c+z*z*C]];
  }
  // Nearest rotation to M (polar decomposition through the eigenvectors of MᵀM).
  function orthonormalize(M){
    const {values,vectors}=eigSym(mulMM(T(M),M));
    const inv=vectors.map(r=>r.map((x,j)=>x/Math.sqrt(Math.max(values[j],1e-300))));
    const S=mulMM(inv,T(vectors)); // (MᵀM)^(-1/2)
    let R=mulMM(M,S);
    if(det3(R)<0)R=R.map(r=>r.map(x=>-x));
    return R;
  }
  const det3=M=>dot(M[0],cross(M[1],M[2]));

  // Generic Levenberg–Marquardt on a state object. fn(state) → residual array; step(state, dx) → new state.
  function lm(state,n,fn,step,{iterations=200,h=1e-6}={}){
    let r=fn(state),cost=dot(r,r),lambda=1e-3;
    const jac=s=>{const r0=fn(s),J=r0.map(()=>Array(n).fill(0));
      for(let j=0;j<n;j++){const e=Array(n).fill(0);e[j]=h;const rp=fn(step(s,e));e[j]=-h;const rm=fn(step(s,e));for(let i=0;i<r0.length;i++)J[i][j]=(rp[i]-rm[i])/(2*h);}
      return J;};
    let J=jac(state);
    for(let it=0;it<iterations;it++){
      const A=[...Array(n)].map((_,i)=>[...Array(n)].map((_,j)=>J.reduce((s,row)=>s+row[i]*row[j],0)));
      const g=[...Array(n)].map((_,i)=>J.reduce((s,row,k)=>s+row[i]*r[k],0));
      let accepted=false;
      for(let tries=0;tries<12&&!accepted;tries++){
        const M=A.map((row,i)=>row.map((x,j)=>i===j?x+lambda*Math.max(x,1e-12):x));
        const dx=solve(M,g.map(x=>-x));
        if(!dx||dx.some(x=>!finite(x))){lambda*=10;continue;}
        const s2=step(state,dx),r2=fn(s2),c2=dot(r2,r2);
        if(finite(c2)&&c2<cost){
          const gain=cost-c2;state=s2;r=r2;const done=gain<1e-12*(1+cost)||norm(dx)<1e-12;cost=c2;lambda=Math.max(lambda/3,1e-12);accepted=true;
          if(done)return {state,r,cost,J:jac(state)};
        }else lambda*=4;
      }
      if(!accepted)break;
      J=jac(state);
    }
    return {state,r,cost,J};
  }
  const normalMatrix=J=>{const n=J[0]?.length||0;return [...Array(n)].map((_,i)=>[...Array(n)].map((_,j)=>J.reduce((s,row)=>s+row[i]*row[j],0)));};

  // ---------- layout ----------
  // Where the tags are. ids 30–33 (floor, bottom-left, bottom-right, top-right, top-left) and 34 (robot) are
  // placeholders: any ids work, and this season's game tags (30–45) also sit on the field, so a team may pick
  // others. `over.corners` replaces the floor list in that corner order; `over.robot` merges into the robot tag.
  function layout(over={}){
    const field={w:FIELD,h:FIELD,...(over.field||{})};
    const s=6,m=6,ids=[30,31,32,33],at=[[m,m],[field.w-m,m],[field.w-m,field.h-m],[m,field.h-m]];
    const corners=Array.isArray(over.corners)?over.corners.map((c,i)=>({id:ids[i],x:at[i]?.[0],y:at[i]?.[1],z:0,yaw:0,size:s,...c}))
      :ids.map((id,i)=>({id,x:at[i][0],y:at[i][1],z:0,yaw:0,size:s}));
    const robot={id:34,size:6,height:12,dx:0,dy:0,yaw:0,...(over.robot||{})};
    return {field,corners,robot};
  }
  // Four 3D corners of a flat tag {x,y,z,yaw (deg),size} in the detector's corner order.
  function tagCorners(p){
    const h=p.size/2,c=Math.cos((p.yaw||0)*D2R),s=Math.sin((p.yaw||0)*D2R),z=p.z||0;
    return [[-h,-h],[h,-h],[h,h],[-h,h]].map(([a,b])=>[p.x+c*a-s*b,p.y+s*a+c*b,z]);
  }

  // ---------- camera model ----------
  function project(cam,X){
    const Xc=add(mulMV(cam.R,X),cam.t);
    if(!(Xc[2]>1e-6))return null;
    const x=Xc[0]/Xc[2],y=Xc[1]/Xc[2],r2=x*x+y*y,d=1+(cam.k1||0)*r2+(cam.k2||0)*r2*r2;
    return [cam.f*x*d+cam.cx,cam.f*y*d+cam.cy];
  }
  // Pixel → undistorted normalized image coordinates (Newton on the radial polynomial).
  function undistort(cam,[u,v]){
    const xd=(u-cam.cx)/cam.f,yd=(v-cam.cy)/cam.f,rd=Math.hypot(xd,yd),k1=cam.k1||0,k2=cam.k2||0;
    if(rd<1e-12||(!k1&&!k2))return [xd,yd];
    let r=rd;
    for(let i=0;i<30;i++){const r2=r*r,f=r*(1+k1*r2+k2*r2*r2)-rd,df=1+3*k1*r2+5*k2*r2*r2;if(Math.abs(df)<1e-9)break;const nr=r-f/df;if(!finite(nr)||nr<0)break;if(Math.abs(nr-r)<1e-14){r=nr;break;}r=nr;}
    return [xd*r/rd,yd*r/rd];
  }
  const centre=cam=>scale(mulMV(T(cam.R),cam.t),-1);
  // Ray through a pixel: {origin, dir} in the field frame (dir unit length).
  function ray(cam,uv){
    const [x,y]=undistort(cam,uv),d=mulMV(T(cam.R),[x,y,1]);
    return {origin:centre(cam),dir:scale(d,1/norm(d))};
  }
  // Where a pixel's ray meets the horizontal plane at height z: [x,y], or null when it never does.
  function onPlane(cam,uv,z=0){
    const {origin:o,dir:d}=ray(cam,uv);
    if(Math.abs(d[2])<1e-12)return null;
    const s=(z-o[2])/d[2];
    return s>0?[o[0]+s*d[0],o[1]+s*d[1]]:null;
  }
  // A camera placed at `position` looking at `target` (both field inches), rolled about its axis. For tests and previews.
  function lookAt({position,target,f,width,height,cx,cy,k1=0,k2=0,roll=0}){
    const z=sub(target,position),zn=scale(z,1/norm(z));
    let up=[0,0,1];if(Math.abs(dot(up,zn))>.999)up=[0,1,0];
    let x=cross(zn,up);x=scale(x,1/norm(x)); // image right
    let y=cross(zn,x); // image down
    if(roll){const c=Math.cos(roll*D2R),s=Math.sin(roll*D2R),x2=add(scale(x,c),scale(y,s)),y2=add(scale(x,-s),scale(y,c));x=x2;y=y2;}
    const R=[x,y,zn];
    return finishCamera({R,t:scale(mulMV(R,position),-1),f,cx:cx??(width-1)/2,cy:cy??(height-1)/2,k1,k2,width,height});
  }
  // Where the camera is and where it points, for drawing it over a top-down field.
  function describe(cam){
    const C=centre(cam),fwd=cam.R[2];
    const tilt=Math.acos(Math.max(-1,Math.min(1,-fwd[2])))*R2D;
    const heading=Math.hypot(fwd[0],fwd[1])>1e-9?Math.atan2(fwd[1],fwd[0])*R2D:null;
    const W=cam.width||2*cam.cx+1,H=cam.height||2*cam.cy+1;
    return {
      position:C,aim:onPlane(cam,[cam.cx,cam.cy],0),tiltDeg:tilt,headingDeg:heading,
      hfovDeg:2*Math.atan(W/2/cam.f)*R2D,vfovDeg:2*Math.atan(H/2/cam.f)*R2D,
      footprint:[[-.5,-.5],[W-.5,-.5],[W-.5,H-.5],[-.5,H-.5]].map(p=>onPlane(cam,p,0)),
    };
  }
  function finishCamera(c){
    const cam={width:c.width,height:c.height,f:c.f,cx:c.cx,cy:c.cy,k1:c.k1||0,k2:c.k2||0,R:c.R.map(r=>[...r]),t:[...c.t]};
    return Object.assign(cam,describe(cam));
  }

  // ---------- homography ----------
  function normalizer(pts){
    const m=[0,1].map(k=>pts.reduce((s,p)=>s+p[k],0)/pts.length);
    const d=pts.reduce((s,p)=>s+Math.hypot(p[0]-m[0],p[1]-m[1]),0)/pts.length||1,k=Math.SQRT2/d;
    return [[k,0,-k*m[0]],[0,k,-k*m[1]],[0,0,1]];
  }
  // H maps floor (x,y,1) to pixels; null with fewer than 4 points.
  function homography(world,image){
    if(world.length<4)return null;
    const Nw=normalizer(world),Ni=normalizer(image),rows=[];
    world.forEach((w,i)=>{
      const [X,Y]=mulMV(Nw,[w[0],w[1],1]),[u,v]=mulMV(Ni,[image[i][0],image[i][1],1]);
      rows.push([-X,-Y,-1,0,0,0,u*X,u*Y,u],[0,0,0,-X,-Y,-1,v*X,v*Y,v]);
    });
    const {values,vectors}=eigSym(normalMatrix(rows));
    const k=values.indexOf(Math.min(...values)),h=vectors.map(r=>r[k]);
    const Hn=[h.slice(0,3),h.slice(3,6),h.slice(6,9)];
    // H = Ni⁻¹ Hn Nw
    const NiInv=[[1/Ni[0][0],0,-Ni[0][2]/Ni[0][0]],[0,1/Ni[1][1],-Ni[1][2]/Ni[1][1]],[0,0,1]];
    return mulMM(mulMM(NiInv,Hn),Nw);
  }
  // Camera from a homography for a given focal length (principal point at cx,cy, no distortion).
  function fromHomography(H,f,cx,cy,width,height){
    const Kinv=[[1/f,0,-cx/f],[0,1/f,-cy/f],[0,0,1]],B=mulMM(Kinv,H),b=[0,1,2].map(j=>B.map(r=>r[j]));
    let l=2/(norm(b[0])+norm(b[1]));if(b[2][2]*l<0)l=-l;
    const r1=scale(b[0],l),r2=scale(b[1],l),R=orthonormalize(T([r1,r2,cross(r1,r2)]));
    return {R,t:scale(b[2],l),f,cx,cy,k1:0,k2:0,width,height};
  }

  // ---------- robot tag on a plane ----------
  // Fit a square of the tag's size to four points on the plane: tag centre and yaw (deg).
  function procrustes(points,size){
    const h=size/2,model=[[-h,-h],[h,-h],[h,h],[-h,h]];
    const c=[0,1].map(k=>points.reduce((s,p)=>s+p[k],0)/4);
    let sc=0,ss=0;points.forEach((p,i)=>{const a=model[i],b=[p[0]-c[0],p[1]-c[1]];sc+=a[0]*b[0]+a[1]*b[1];ss+=a[0]*b[1]-a[1]*b[0];});
    return {x:c[0],y:c[1],yaw:Math.atan2(ss,sc)*R2D};
  }
  const wrap=d=>((d%360)+540)%360-180;
  // Robot centre and heading from the robot tag's pose (centre x,y and yaw ψ in deg).
  function robotFromTag(tag,robot){
    const heading=wrap(tag.yaw+90-(robot.yaw||0)),c=Math.cos(heading*D2R),s=Math.sin(heading*D2R),dx=robot.dx||0,dy=robot.dy||0;
    return {x:tag.x-(c*dx-s*dy),y:tag.y-(s*dx+c*dy),heading};
  }
  // And back: where the robot tag is for a robot at (x,y,heading). Used by tests and previews.
  function tagFromRobot(pose,robot){
    const c=Math.cos(pose.heading*D2R),s=Math.sin(pose.heading*D2R),dx=robot.dx||0,dy=robot.dy||0;
    return {x:pose.x+c*dx-s*dy,y:pose.y+s*dx+c*dy,z:robot.height,yaw:pose.heading+(robot.yaw||0)-90,size:robot.size};
  }

  // Robot pose from one detection of its tag.
  function robotPose(det,cam,lay){
    lay=lay&&lay.robot?lay:layout(lay);
    const rb=lay.robot;
    if(!det||!Array.isArray(det.corners)||det.corners.length!==4)return null;
    const pts=det.corners.map(uv=>onPlane(cam,uv,rb.height));
    if(pts.some(p=>!p))return null;
    const p0=procrustes(pts,rb.size);
    const fn=s=>{const out=[];tagCorners({...s,z:rb.height,size:rb.size}).forEach((X,i)=>{const q=project(cam,X);if(!q){out.push(1e6,1e6);return;}out.push(q[0]-det.corners[i][0],q[1]-det.corners[i][1]);});return out;};
    const step=(s,d)=>({x:s.x+d[0],y:s.y+d[1],yaw:s.yaw+d[2]*R2D});
    const fit=lm(p0,3,fn,step,{iterations:30,h:1e-5});
    const tag=fit.state,pose=robotFromTag(tag,rb);
    return {x:pose.x,y:pose.y,heading:pose.heading,tagX:tag.x,tagY:tag.y,errPx:Math.sqrt(fit.cost/8)};
  }

  // Inches per pixel at a floor point, in the worst direction: 1/σmin of d(pixel)/d(x,y). The robot tag's
  // plane is used (z = robot height) since that is what the camera tracks; pass z to override.
  function precision(cam,lay,[x,y],z){
    lay=lay&&lay.robot?lay:layout(lay);
    const zz=finite(z)?z:lay.robot.height,h=.05,p=project(cam,[x,y,zz]),px=project(cam,[x+h,y,zz]),py=project(cam,[x,y+h,zz]);
    if(!p||!px||!py)return null;
    const a=(px[0]-p[0])/h,c=(px[1]-p[1])/h,b=(py[0]-p[0])/h,d=(py[1]-p[1])/h;
    // singular values of [[a,b],[c,d]]
    const s1=a*a+b*b+c*c+d*d,s2=Math.sqrt(Math.max(0,s1*s1-4*(a*d-b*c)**2)),smin=Math.sqrt(Math.max(0,(s1-s2)/2));
    return smin>1e-12?1/smin:Infinity;
  }

  // ---------- calibration ----------
  // Average each tag's corners over the frames it was seen in. Also the spread, to notice movement.
  function average(frames){
    const acc=new Map();
    (frames||[]).forEach(list=>(list||[]).forEach(d=>{
      if(!d||!Array.isArray(d.corners)||d.corners.length!==4||d.corners.some(p=>!p||!finite(p[0])||!finite(p[1])))return;
      if(!acc.has(d.id))acc.set(d.id,[]);acc.get(d.id).push(d.corners);
    }));
    const out=new Map();
    acc.forEach((list,id)=>{
      const n=list.length,mean=[0,1,2,3].map(i=>[0,1].map(k=>list.reduce((s,c)=>s+c[i][k],0)/n));
      const spread=n>1?Math.sqrt(list.reduce((s,c)=>s+c.reduce((t,p,i)=>t+(p[0]-mean[i][0])**2+(p[1]-mean[i][1])**2,0),0)/(n*4)):0;
      out.set(id,{corners:mean,n,spread});
    });
    return out;
  }

  const where=c=>`the tag in the ${CORNER_NAMES[c.index]} corner (tag ${c.id})`;
  const listWords=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a.at(-1);

  function calibrate(frames,lay,image,opts={}){
    lay=lay&&lay.robot&&lay.corners?lay:layout(lay);
    const width=image?.width||1280,height=image?.height||720,problems=[];
    const seen={};lay.corners.forEach(c=>{seen[c.id]=false;});seen[lay.robot.id]=false;
    const avg=average(frames);
    const floor=lay.corners.map((c,index)=>({...c,index,obs:avg.get(c.id)})).filter(c=>c.obs);
    floor.forEach(c=>{seen[c.id]=true;});
    let rob=avg.get(lay.robot.id)||null;
    if(rob)seen[lay.robot.id]=true;
    const missing=lay.corners.map((c,index)=>({...c,index})).filter(c=>!seen[c.id]);
    if(missing.length)problems.push(`Torque cannot see ${listWords(missing.map(where))}. Check that ${missing.length>1?'they are':'it is'} on the floor, flat, and inside the camera's picture.`);
    const fail=extra=>({ok:false,camera:null,rmsPx:null,fieldErrIn:null,seen,problems:extra?[...problems,extra]:problems,notes:[]});
    if(floor.length<3)return fail('Torque needs at least three of the four corner tags in view to find the field. Move or tilt the camera until it sees them.');
    if(rob&&rob.n>1&&rob.spread>2){problems.push('The robot moved while the camera was measuring, so Torque left its tag out. Keep the robot still and measure again if the camera needs it.');rob=null;}

    const cx0=(width-1)/2,cy0=(height-1)/2,H0=finite(opts.cameraHeight)&&opts.cameraHeight>0?opts.cameraHeight:null;
    const world=[],img=[];floor.forEach(c=>{tagCorners(c).forEach((X,i)=>{world.push(X);img.push(c.obs.corners[i]);});});
    const H=homography(world,img);
    if(!H)return fail('Torque could not work out the field from the tags it sees.');

    const rb=lay.robot,robotTag=rob?{x:0,y:0,yaw:0}:null;
    const floorErr=cam=>{let s=0,n=0;floor.forEach(c=>{const w=Math.sqrt(c.obs.n)/SIGMA_PX;tagCorners(c).forEach((X,i)=>{const q=project(cam,X);if(!q){s+=1e12;n++;return;}s+=w*w*((q[0]-c.obs.corners[i][0])**2+(q[1]-c.obs.corners[i][1])**2);n++;});});return s;};
    const robotInit=cam=>{const pts=rob.corners.map(uv=>onPlane(cam,uv,rb.height));if(pts.some(p=>!p))return null;return procrustes(pts,rb.size);};
    const robotErr=(cam,pose)=>{if(!pose)return 1e12;const w=Math.sqrt(rob.n)/SIGMA_PX;let s=0;tagCorners({...pose,z:rb.height,size:rb.size}).forEach((X,i)=>{const q=project(cam,X);s+=q?w*w*((q[0]-rob.corners[i][0])**2+(q[1]-rob.corners[i][1])**2):1e12;});return s;};

    // Initial guess: decompose H across 40°–130° horizontal field of view, keep the best.
    let best=null;
    for(let fov=40;fov<=130;fov+=.5){
      const f=width/2/Math.tan(fov/2*D2R),cam=fromHomography(H,f,cx0,cy0,width,height);
      let score=floorErr(cam);
      if(rob)score+=robotErr(cam,robotInit(cam));
      if(H0)score+=((centre(cam)[2]-H0)/1)**2;
      if(!best||score<best.score)best={score,cam};
    }

    // Bundle: f, k1, k2, R, t (and cx, cy when well conditioned), plus the robot tag's pose when seen.
    // lens: which distortion terms are free ('k12', 'k1' or 'none'; fixed ones stay where start has them).
    const run=(start,fitCentre,lens='k12')=>{
      const names=['f',...(lens==='none'?[]:lens==='k1'?['k1']:['k1','k2']),'w0','w1','w2','t0','t1','t2'];
      if(fitCentre)names.push('cx','cy');
      if(rob)names.push('rx','ry','ryaw');
      const fn=s=>{
        const out=[];
        floor.forEach(c=>{const w=Math.sqrt(c.obs.n)/SIGMA_PX;tagCorners(c).forEach((X,i)=>{const q=project(s,X);if(!q){out.push(1e4,1e4);return;}out.push(w*(q[0]-c.obs.corners[i][0]),w*(q[1]-c.obs.corners[i][1]));});});
        if(rob){const w=Math.sqrt(rob.n)/SIGMA_PX;tagCorners({...s.robot,z:rb.height,size:rb.size}).forEach((X,i)=>{const q=project(s,X);if(!q){out.push(1e4,1e4);return;}out.push(w*(q[0]-rob.corners[i][0]),w*(q[1]-rob.corners[i][1]));});}
        if(lens!=='none')out.push(s.k1/.5);if(lens==='k12')out.push(s.k2/.5); // weak prior: lenses are rarely far from k = 0
        if(H0)out.push((centre(s)[2]-H0)/1);
        return out;
      };
      // Step in scaled units so f (hundreds of px) and rotation (radians) move comparably.
      const step=(s,d)=>{
        const o={...s,t:[...s.t],robot:s.robot&&{...s.robot}};
        names.forEach((k,i)=>{const x=d[i];if(!x)return;
          if(k==='f')o.f=s.f*(1+x*.01);
          else if(k==='k1')o.k1=s.k1+x*.01;else if(k==='k2')o.k2=s.k2+x*.01;
          else if(k==='cx')o.cx=s.cx+x;else if(k==='cy')o.cy=s.cy+x;
          else if(k[0]==='t')o.t[+k[1]]=s.t[+k[1]]+x;
          else if(k==='rx')o.robot.x=s.robot.x+x;else if(k==='ry')o.robot.y=s.robot.y+x;else if(k==='ryaw')o.robot.yaw=s.robot.yaw+x;
        });
        const w=[d[names.indexOf('w0')]||0,d[names.indexOf('w1')]||0,d[names.indexOf('w2')]||0].map(x=>x*.001);
        if(w.some(Boolean))o.R=mulMM(expRot(w),s.R);
        return o;
      };
      const fit=lm(start,names.length,fn,step,{iterations:300,h:1e-4});
      return {...fit,names,step,lens};
    };
    const start={...best.cam,robot:rob?robotInit(best.cam)||{x:lay.field.w/2,y:lay.field.h/2,yaw:0}:null};
    // Covariance in the step's scaled units (σ of each corner taken as SIGMA_PX per averaged frame).
    const covOf=f=>invSym(normalMatrix(f.J));
    const sd=(f,C,name,unit)=>{const i=f.names.indexOf(name);return i<0?0:C?Math.sqrt(Math.max(0,C[i][i]))*unit:Infinity;};
    // Distortion is only measurable when the tags sit at different distances from the middle of the
    // picture. A camera straight over the middle sees all four at the same distance, where a bend in the
    // lens and the focal length look the same; then k2, and if need be k1, are held at 0 and a note says so.
    let fit=run(start,false,'k12'),cov=covOf(fit),notes=[];
    if(sd(fit,cov,'k1',.01)>.03||sd(fit,cov,'k2',.01)>.1){
      fit=run({...fit.state,k2:0},false,'k1');cov=covOf(fit);
      if(sd(fit,cov,'k1',.01)>.03){fit=run({...fit.state,k1:0,k2:0},false,'none');cov=covOf(fit);
        notes.push('The corner tags all sit about the same distance from the middle of the picture, so Torque could not measure how much the lens bends straight lines and assumed it does not. With a wide-angle lens the robot may read up to an inch off between the corners.');}
    }
    const fc=opts.fitCentre===undefined?'auto':opts.fitCentre;
    if(fc===true||fc==='auto'){
      const free=run(fit.state,true,fit.lens),C=covOf(free),ix=free.names.indexOf('cx'),iy=free.names.indexOf('cy');
      const sx=C?Math.sqrt(Math.max(0,C[ix][ix])):Infinity,sy=C?Math.sqrt(Math.max(0,C[iy][iy])):Infinity;
      if(fc===true||(sx<10&&sy<10&&fit.cost-free.cost>9)){fit=free;cov=C;}
    }
    const s=fit.state,cam=finishCamera(s);

    // Conditioning: how sure is the fit of the camera's height, its focal length, and where a robot tag
    // at the robot's height would land? A near-null direction (straight down, floor only) shows up here.
    const grad=g=>{const n=fit.names.length,h=1e-4,out=[];for(let j=0;j<n;j++){const e=Array(n).fill(0);e[j]=h;const a=g(fit.step(s,e));e[j]=-h;const b=g(fit.step(s,e));out.push(a===null||b===null?NaN:(a-b)/(2*h));}return out;};
    const sigma=g=>{if(!cov)return Infinity;const v=grad(g);if(v.some(x=>!finite(x)))return Infinity;let q=0;for(let i=0;i<v.length;i++)for(let j=0;j<v.length;j++)q+=v[i]*cov[i][j]*v[j];return Math.sqrt(Math.max(0,q));};
    const sigmaHeight=sigma(c=>centre(c)[2]),sigmaF=sigma(c=>c.f)/s.f;
    const zr=Math.max(rb.height||0,6),W=lay.field.w,Hh=lay.field.h;
    let sigmaPose=0;
    [[.5,.5],[.15,.15],[.85,.15],[.85,.85],[.15,.85],[.5,.15],[.5,.85],[.15,.5],[.85,.5],[.33,.33],[.67,.67]].map(([a,b])=>[W*a,Hh*b]).forEach(([x,y])=>{
      const uv=project(s,[x,y,zr]);if(!uv)return;
      const sx=sigma(c=>{const p=onPlane(c,uv,zr);return p?p[0]:null;}),sy=sigma(c=>{const p=onPlane(c,uv,zr);return p?p[1]:null;});
      sigmaPose=Math.max(sigmaPose,Math.hypot(sx,sy));
    });
    // Relative checks too: far along a null direction (a camera "miles" up with a huge focal length) the
    // linearised pose error looks small while the answer is wrong.
    const conditioned=finite(sigmaPose)&&sigmaPose<.75&&sigmaF<.15&&sigmaHeight<.15*Math.max(1,centre(s)[2]);

    // Errors: pixel RMS over the averaged corners, and the same mapped onto the floor in inches.
    let se=0,n=0,fe=0,fn=0;
    floor.forEach(c=>tagCorners(c).forEach((X,i)=>{const q=project(cam,X);if(q){se+=(q[0]-c.obs.corners[i][0])**2+(q[1]-c.obs.corners[i][1])**2;n++;}const p=onPlane(cam,c.obs.corners[i],0);if(p){fe+=(p[0]-X[0])**2+(p[1]-X[1])**2;fn++;}}));
    if(rob)tagCorners({...s.robot,z:rb.height,size:rb.size}).forEach((X,i)=>{const q=project(cam,X);if(q){se+=(q[0]-rob.corners[i][0])**2+(q[1]-rob.corners[i][1])**2;n++;}});
    const rmsPx=Math.sqrt(se/Math.max(1,n)),fieldErrIn=Math.sqrt(fe/Math.max(1,fn));
    cam.sigma={heightIn:sigmaHeight,focal:sigmaF,poseIn:sigmaPose};
    cam.usedRobotTag=!!rob;cam.usedHeight=!!H0;cam.lensFit=fit.lens;
    if(rob)cam.robot=robotFromTag(s.robot,rb);

    if(!conditioned){
      const down=cam.tiltDeg<25;
      let text;
      if(!rob&&!H0)text=down
        ?'The camera is looking almost straight down, so Torque cannot tell from the floor tags alone how high it is. Stand the robot on the field with its tag in view and measure again, or type the camera\'s height above the floor.'
        :'Torque cannot tell from the floor tags alone how high the camera is or how wide its lens is. Stand the robot on the field with its tag in view and measure again, or type the camera\'s height above the floor.';
      else text='Torque still cannot tell how high the camera is. Measure the camera\'s height above the floor and type it in, or tilt the camera so it looks at the field from the side.';
      return {...fail(text),camera:null,rmsPx,fieldErrIn,conditioning:cam.sigma,notes};
    }
    if(rmsPx>3)problems.push(`The tags do not line up with the camera's picture as well as they should (off by ${rmsPx.toFixed(1)} pixels). Check that the tags are flat and at the places set for them, and that the camera did not move.`);
    return {ok:rmsPx<=3,camera:cam,rmsPx,fieldErrIn,seen,problems,notes};
  }

  return {layout,tagCorners,project,ray,onPlane,undistort,describe,lookAt,calibrate,robotPose,precision,homography,robotFromTag,tagFromRobot,FIELD};
});
