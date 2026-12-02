import type { GnssPositionPoint } from "./gpmfTelemetry";

export type Point = { t:number; x:number; y:number; speed:number|null; rpm:number|null; valid:boolean };
export type Span = {start:number; end:number};
type Pose = {p:Point; fx:number; fy:number};
export function metric(points:GnssPositionPoint[], origin:GnssPositionPoint):Point[] {
  const m=6371000*Math.PI/180;
  return points.map(p=>({t:p.time_s,x:(p.lon-origin.lon)*m*Math.cos(origin.lat*Math.PI/180),
    y:(p.lat-origin.lat)*m,speed:p.speed_kmh,rpm:null,valid:p.fix>=3}));
}
export function pointAt(rows:Point[], t:number):Point|null {
  let l=0,h=rows.length;
  while(l<h){const m=(l+h)>>>1;if(rows[m].t<t) l=m+1;else h=m;}
  const a=rows[l-1],b=rows[l];
  if(b?.t===t)return b.valid?b:null;
  if(!a?.valid||!b?.valid||b.t-a.t>.25||b.t<=a.t)return null;
  const u=(t-a.t)/(b.t-a.t);
  const mix=(x:number|null,y:number|null)=>x===null||y===null?null:x+(y-x)*u;
  return {t,x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,speed:mix(a.speed,b.speed),rpm:mix(a.rpm,b.rpm),valid:true};
}
export function poseAt(rows:Point[],t:number):Pose|null {
  const p=pointAt(rows,t),a=pointAt(rows,t-.12),b=pointAt(rows,t+.12);
  if(!p||!a||!b)return null;
  const x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y);
  return d<.4||d>16?null:{p,fx:x/d,fy:y/d};
}
export function gateLaps(rows:Point[],gate:Pose):Span[]{
  const cross:number[]=[];
  const along=(p:Point)=>(p.x-gate.p.x)*gate.fx+(p.y-gate.p.y)*gate.fy;
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i],da=along(a),db=along(b);
    if(!a.valid||!b.valid||b.t<=a.t||b.t-a.t>.25||da>0||db<=0)continue;
    const t=a.t+(b.t-a.t)*-da/(db-da),p=poseAt(rows,t);
    if(!p||Math.hypot(p.p.x-gate.p.x,p.p.y-gate.p.y)>12||p.fx*gate.fx+p.fy*gate.fy<.85)continue;
    if(!cross.length||t-cross[cross.length-1]>3)cross.push(t);
  }
  return cross.slice(1).flatMap((end,i)=>end-cross[i]>=12&&end-cross[i]<=300?[{start:cross[i],end}]:[]);
}
function sampled(rows:Point[],s:Span){
  return Array.from({length:96},(_,i)=>poseAt(rows,s.start+(s.end-s.start)*i/96));
}
/** Bidirectional coverage and same-direction witnesses reject alternate layouts.
 * No cross-session recentering: a large GNSS translation requires independent registration.
 */
export function sameCourse(a:Point[],sa:Span,b:Point[],sb:Span){
  const left=sampled(a,sa),right=sampled(b,sb);
  function length(rows:typeof left){
    return rows.reduce((d,p,i)=>{const q=rows[(i+1)%rows.length];return d+(p&&q?Math.hypot(q.p.x-p.p.x,q.p.y-p.p.y):0);},0);
  }
  const la=length(left),lb=length(right);
  if(!la||!lb||Math.abs(la-lb)>.12*Math.max(la,lb))return false;
  function cover(x:typeof left,y:typeof right){
    return x.filter((p,i)=>p && y.some((q,j)=>Math.abs(i-j)<=16&&q&&p.fx*q.fx+p.fy*q.fy>.82&&Math.hypot(p.p.x-q.p.x,p.p.y-q.p.y)<9)).length/x.length;
  }
  return Math.min(cover(left,right),cover(right,left))>=.9;
}
export type Frame = {time:number; fw:number; side:number; yaw:number; alpha:number; status:"gap"|"ahead"|"near"|"behind"|"outside"};
/** A deterministic timeline, not state driven by DOM tick counts: pause and backward seek are reproducible. */
export function timeline(a:Point[],sa:Span,b:Point[],sb:Span):Frame[]{
  const out:Frame[]=[];let run=0,active=false,alpha=0;
  for(let i=0;i<=Math.ceil((sa.end-sa.start)*30);i++){
    const t=i/30,A=poseAt(a,sa.start+t),B=t<=sb.end-sb.start?poseAt(b,sb.start+t):null;
    const f:Frame={time:t,fw:0,side:0,yaw:0,alpha:0,status:"gap"};
    if(!A||!B||t>sa.end-sa.start){run=0;active=false;alpha=0;out.push(f);continue;}
    const dx=B.p.x-A.p.x,dy=B.p.y-A.p.y;
    f.fw=dx*A.fx+dy*A.fy;f.side=dy*A.fx-dx*A.fy;
    f.yaw=Math.atan2(A.fx*B.fy-A.fy*B.fx,A.fx*B.fx+A.fy*B.fy);
    // A lens inside a virtual kart produces a flash of near-clipped bodywork.
    // Suppress that volume entirely; only fade in on sustained forward evidence.
    if(f.fw<=.2){active=false;run=0;alpha=0;}
    else if(!active){run=f.fw>.65?run+1:0;active=run>=6;}
    alpha=active?Math.min(.5,alpha+1/12,.5*Math.min(1,(f.fw-.2)/.65)):0;
    f.alpha=alpha;f.status=f.fw<-.35?"behind":alpha===0?"near":
      Math.abs(f.side)>f.fw*1.4+1?"outside":"ahead";
    if(f.status==="outside")f.alpha=0;
    out.push(f);
  }
  // A brief glimpse at the edge of the camera view is not a useful visible pass.
  // Work on complete visible runs so seeking and live playback agree.
  for(let i=0;i<out.length;){
    if(!out[i].alpha){i++;continue;}
    const first=i;while(i<out.length&&out[i].alpha>0)i++;
    for(let j=first;j<i;j++){
      out[j].alpha=i-first<6?0:Math.min(out[j].alpha,(1+j-first)/12,(i-j)/12);
      if(out[j].alpha===0)out[j].status="near";
    }
  }
  return out;
}
