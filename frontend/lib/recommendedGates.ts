import { registeredReplayTrace, trajectoryAt, type GPSWindow } from "./cornerTrajectory";
import type { CornerLap } from "./selectedCorner";
import type { XrkAnalysis } from "./xrkAnalysisApi";

type XY = { x: number; y: number };
type Path = ReturnType<typeof registeredReplayTrace>[number];
type Span = { a:number; b:number; sign:number };
export type GateSide = { row:CornerLap; offset:number; min:number; max:number };
export type GateKind = "entry"|"middle"|"exit"|"after"|"nextEntry"|"nextExit";
export type ReviewStation = { metres:number; times:[number,number]; kind?:GateKind };
export type GatePlan = { type:"corner"|"complex"|"section"; stations:ReviewStation[]; readings?:CornerLap[] };
const kinds:GateKind[]=["entry","middle","exit","after","nextEntry","nextExit"];

// One-metre arc-length grid. Local cubic fit (15 points), as in the offline review.
function meterGrid(path:Path) {
  const xy:XY[]=[];let length=0;
  for(let i=1;i<path.length;i++){
    const p=path[i-1],q=path[i],dx=q.local_x_m-p.local_x_m,dy=q.local_y_m-p.local_y_m,step=Math.hypot(dx,dy);
    if(step>20||length+step>15000)return [];
    while(step>0 && xy.length<length+step){
      const f=(xy.length-length)/step;xy.push({x:p.local_x_m+f*dx,y:p.local_y_m+f*dy});
    }
    length+=step;
  }
  return xy;
}
const js=Array.from({length:15},(_,i)=>i-7);
const moment=(n:number)=>js.reduce((s,j)=>s+j**n,0);
const s2=moment(2),s4=moment(4),s6=moment(6);
const d1=js.map(j=>(s6*j-s4*j**3)/(s2*s6-s4*s4));
const d2=js.map(j=>2*(j*j-s2/15)/(s4-s2*s2/15));
export function cornerRegions(xy:XY[]) {
  const curvature=xy.map((_,i)=>{
    if(i<7||i+7>=xy.length)return 0;
    let dx=0,dy=0,ddx=0,ddy=0;
    for(let j=0;j<15;j++){const p=xy[i+j-7];dx+=p.x*d1[j];dy+=p.y*d1[j];ddx+=p.x*d2[j];ddy+=p.y*d2[j];}
    return (dx*ddy-dy*ddx)/Math.max(Math.hypot(dx,dy)**3,1e-7);
  });
  const spans:Span[]=[];
  for(const sign of [1,-1]){
    for(let i=0;i<curvature.length;){
      if(sign*curvature[i]<.014){i++;continue;}
      const a=i;let count=0,retained=false;
      while(i<curvature.length&&sign*curvature[i]>=.014){
        count=sign*curvature[i]>=.025?count+1:0;retained ||=count>=8;i++;
      }
      if(retained)spans.push({a,b:i-1,sign});
    }
  }
  const groups:Span[][]=[];
  for(const span of spans.sort((a,b)=>a.a-b.a)){const prev=groups.at(-1)?.at(-1);
    if(prev&&prev.sign===span.sign&&span.a-prev.b<9)prev.b=span.b;
    else if(prev&&prev.sign!==span.sign&&span.a-prev.b<14)groups.at(-1)!.push(span);
    else groups.push([span]);
  }
  return groups.filter(g=>g[0].a>10&&xy.length-1-g.at(-1)!.b>10);
}
function crossing(xy:XY[],s:number,path:Path){
  const p=xy[s],u=xy[s-4],v=xy[s+4];if(!p||!u||!v)return null;
  const dx=v.x-u.x,dy=v.y-u.y,n=Math.hypot(dx,dy);if(n<.5)return null;
  const fx=dx/n,fy=dy/n;let hit:null|{time:number;side:number}=null;
  let prev=(path[0].local_x_m-p.x)*fx+(path[0].local_y_m-p.y)*fy;
  for(let i=1;i<path.length;i++){
    const q=path[i],l=path[i-1],along=(q.local_x_m-p.x)*fx+(q.local_y_m-p.y)*fy;
    if(prev<0&&along>=0){
      const f=-prev/(along-prev),sx=q.local_x_m-l.local_x_m,sy=q.local_y_m-l.local_y_m;
      const side=Math.abs((l.local_x_m+sx*f-p.x)*fy-(l.local_y_m+sy*f-p.y)*fx);
      if(side<=8){if(hit||q.time-l.time>.25||Math.hypot(sx,sy)>20)return null;
        hit={time:l.time+f*(q.time-l.time),side};}
    }
    prev=along;
  }
  return hit;
}
function inClip(side:GateSide,time:number){const t=time+side.offset;return Number.isFinite(t)&&t>=side.min&&t<=side.max;}
function warned(flags:GPSWindow[],n:number,start:number,end:number){return flags.some(f=>f.lap===n&&f.start<=end&&f.end>=start);}

function sectionPlan(sides:[GateSide,GateSide],flags:GPSWindow[]):GatePlan|null {
  const [a,b]=sides.map(({row})=>row.spatial_profile);
  if(a?.status!=="available"||b?.status!=="available"||a.method!=="shared_directed_spatial_gates"||b.method!==a.method||a.points.length!==b.points.length)return null;
  const stations:ReviewStation[]=[];
  for(let i=0;i<a.points.length;i++){const p=a.points[i],q=b.points[i];
    if(Math.abs(p.distance_m-q.distance_m)>1e-4||!Number.isFinite(p.distance_m)||!Number.isFinite(q.distance_m)
      ||(i>0&&(p.distance_m<=a.points[i-1].distance_m||p.session_time_s<=a.points[i-1].session_time_s||q.session_time_s<=b.points[i-1].session_time_s)))return null;
    const ts=[p.session_time_s,q.session_time_s];
    if(!sides.every((side,j)=>inClip(side,ts[j])&&!warned(flags,side.row.lap,[a,b][j].points[0].session_time_s,ts[j])))return null;
    stations.push({metres:p.distance_m,times:[ts[0]+sides[0].offset,ts[1]+sides[1].offset]});
  }
  if(stations.length<3)return null;
  stations[0].kind="entry";stations.at(-1)!.kind="exit";
  const mid=stations.at(-1)!.metres/2;stations.slice(1,-1).reduce((a,b)=>Math.abs(a.metres-mid)<Math.abs(b.metres-mid)?a:b).kind="middle";
  return {type:"section",stations};
}

/** Geometry is fixed to the source lap, never selected by comparing lap speeds. */
export function recommendedGates(analysis:XrkAnalysis,source:CornerLap|undefined,focus:number,sides:[GateSide,GateSide],flags:GPSWindow[]=[]):GatePlan|null {
  if(!source||source.status!=="candidate"||!source.quality.analysis_eligible||source.registration?.status!=="accepted"||!Number.isFinite(focus)||!analysis.capabilities.gps||analysis.channel_provenance?.speed?.source!=="gps_receiver"
    ||sides[0].row.lap===sides[1].row.lap||sides.some(s=>s.row.status!=="candidate"||!s.row.quality.analysis_eligible||s.row.registration?.status!=="accepted")) return null;
  const fallback=()=>sectionPlan(sides,flags);
  const segments=registeredReplayTrace(analysis,source);
  const ref=segments.find(ps=>ps[0].time<=focus-.5&&ps.at(-1)!.time>=focus+.5);
  if(warned(flags,source.lap,focus-.5,focus+.5))return null;
  if(!ref)return fallback();
  const xy=meterGrid(ref),regions=cornerRegions(xy);
  const containsFocus=(g:Span[])=>{const a=crossing(xy,g[0].a,ref),b=crossing(xy,g.at(-1)!.b,ref);
    return a&&b&&a.time<=focus-.5&&focus+.5<=b.time;};
  const index=regions.findIndex(containsFocus);
  if(index<0)return fallback();
  const group=regions[index],single=group.filter(s=>containsFocus([s]));
  const region=single.length===1?single:group,following=group[group.indexOf(region.at(-1)!)+1];
  const a=region[0].a,b=region.at(-1)!.b,next=following?[following]:regions[index+1],mid=Math.round((a+b)/2);
  const special=[a,mid,b,Math.min(b+25,(next?.[0].a??Infinity)-4),next?.[0].a,next?.at(-1)?.b];
  const paths=sides.map(side=>registeredReplayTrace(analysis,side.row).find(ps=>ps[0].time<=side.row.start_session_s!&&ps.at(-1)!.time>=side.row.end_session_s!));
  if(!paths[0]||!paths[1])return fallback();
  const range=(lo:number,hi:number,extra:number[]=[])=>Array.from(new Set([...Array.from({length:Math.floor((hi-lo)/2)+1},(_,i)=>lo+2*i),hi,...extra])).sort((x,y)=>x-y);
  const stations:ReviewStation[]=[],last=[-Infinity,-Infinity],initial:number[]=[];
  function collect(ss:number[],core:boolean){
    const batch:ReviewStation[]=[],residuals:number[][]=[[],[]];
    for(const s of ss){const times:number[]=[];
      const reference=crossing(xy,s,ref!);
      if(!reference||warned(flags,source!.lap,Math.min(focus,reference.time),Math.max(focus,reference.time)))return false;
      for(let i=0;i<2;i++){const side=sides[i],hit=crossing(xy,s,paths[i]!);
        if(!hit||hit.time<=last[i]||warned(flags,side.row.lap,initial[i]??hit.time,hit.time))return false;
        initial[i]??=hit.time;last[i]=hit.time;times.push(hit.time);residuals[i].push(hit.side);}
      if(sides.every((side,i)=>inClip(side,times[i])))batch.push({metres:s-a,times:[times[0]+sides[0].offset,times[1]+sides[1].offset],kind:kinds[special.indexOf(s)]});
    }
    if(core&&residuals.some(v=>{v.sort((a,b)=>a-b);return v[Math.floor(v.length/2)]>=1||v[Math.floor(.95*(v.length-1))]>=2.5;}))return false;
    stations.push(...batch);return true;
  }
  if(!collect(range(a,b,[mid]),true))return fallback();
  const post=special[3]!;
  if(post+4<xy.length&&(post<=b||collect(range(b+1,post),true))&&next){
    const n=next[0].a,from=Math.max(b,post);
    if(n>from&&collect(range(from+1,n),true))collect(range(n+1,next.at(-1)!.b),true);
  }
  if(stations.length<2||stations.every(g=>g.metres>b-a))return fallback();
  const readings=sides.map((side,i)=>{
    const ps=paths[i]!,start=stations[0].times[i]-side.offset,end=stations.at(-1)!.times[i]-side.offset;
    const samples=[trajectoryAt(ps,start),...ps.filter(p=>p.time>start&&p.time<end),trajectoryAt(ps,end)];
    return {...side.row,profile:undefined,start_session_s:start,end_session_s:end,elapsed_s:end-start,
      telemetry:samples.flatMap(p=>p?[{session_time_s:p.time,elapsed_s:p.time-start,speed:p.speed??null,rpm:p.rpm??null}]:[])};
  });
  return {type:region.length>1?"complex":"corner",stations,readings};
}
