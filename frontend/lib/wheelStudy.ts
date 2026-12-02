export type Band = [number, number];
export type TextPair = [string, string];
export type FrameLine = [number, number, number, number]; // Original 960 x 540 view.
export type Station = {name:TextPair; kind:"wheel"|"sight"; role:"entry"|"inner"|"exit"|"downstream"};
export type StationRead = {band:Band|null; view:number; note:TextPair; crop?:DriverRun["crop"]; focus?:[number,number,number];
  drawing?:{shoulder:FrameLine; paint:FrameLine; pickRadius:number}};
export type PositionCheck = {start:number;end:number;peak:{time:number;chord_m:number;upper_m:number;width_s:number}};
export type SensorLag = {status:"candidate"|"checked";range_s:Band;blocks:number};
export type WheelCamera = {clockSpread_s:number;checks?:PositionCheck[];gpsLag?:SensorLag;gyroLag?:SensorLag;
  gps:{time_s:number;speed_kmh:number|null;fix:number;dop:number;coordinate_kmh:number|null}[];
  gyro:[number,number][]};
export type DriverRun = {
  id: string; label: string; start: number; step: number; times: [Band, Band, Band]; wheel: number;
  crop: [number, number, number, number]; quality: "clear" | "dark" | "occluded" | "unknown";
  contact: "on" | "edge" | "clear" | "unknown"; media: string;
  readings?:StationRead[]; camera?:WheelCamera|null; apron?:{enter:Band;leave:Band}|null;
};
export type WheelStudy = { version: 1; corner: TextPair; landmark: TextPair; gates: [TextPair, TextPair]; drivers: DriverRun[]; stations?:Station[] };
export const maxPackBytes = 60 * 1024 * 1024;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const pair = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(s => typeof s === "string" && s.trim() && s.length <= 80);
const cropOk = (a:unknown) => Array.isArray(a) && a.length===4 && a.every(finite) && a[0]>=0 && a[1]>=0 && a[2]>=.05 && a[3]>=.05 && a[0]+a[2]<=1.00001 && a[1]+a[3]<=1.00001;
function goodLine(l:FrameLine){return Array.isArray(l)&&l.length===4&&l.every((v,i)=>finite(v)&&v>=0&&v<=(i%2?540:960))&&Math.hypot(l[2]-l[0],l[3]-l[1])>=20;}
function checkExtensions(stations:Station[]|undefined,d:DriverRun) {
  if(stations!==undefined){
    if(!Array.isArray(stations)||stations.length<3||stations.length>12||!Array.isArray(d.readings)||d.readings.length!==stations.length||
      !stations.every((s,j)=>s&&pair(s.name)&&["wheel","sight"].includes(s.kind)&&s.role===(j===0?"entry":j===stations.length-1?"downstream":j===stations.length-2?"exit":"inner")))throw Error("stations");
    let prev=d.start-.00001, prevView=prev;
    for (const [j,r] of d.readings.entries()){
      if(!r || !pair(r.note) || !finite(r.view) || r.view<=prevView || r.view>d.times[2][1]+.00001 ||
        (r.crop!==undefined&&!cropOk(r.crop))) throw Error("station_view");
      prevView=r.view;
      if(r.band!==null){
        if(!Array.isArray(r.band)||r.band.length!==2||!r.band.every(finite)||r.band[0]<=prev||r.band[1]<r.band[0]||
          r.view<r.band[0]-.00001||r.view>r.band[1]+.00001||r.band[1]>d.times[2][1]+.00001)throw Error("station_band");
        prev=r.band[1];
      }
      if((j===0||j===stations.length-1)&&(!r.band||r.band.some((x,i)=>Math.abs(x-d.times[j===0?1:2][i])>.00001)))throw Error("station_anchor");
      if(r.drawing && (!r.band||stations[j].kind!=="wheel"||!goodLine(r.drawing.shoulder)||!goodLine(r.drawing.paint)||
        !finite(r.drawing.pickRadius)||r.drawing.pickRadius<=0||r.drawing.pickRadius>8))throw Error("station_drawing");
      if(r.focus!==undefined&&(!Array.isArray(r.focus)||r.focus.length!==3||!r.focus.every(finite)||
        r.focus[0]<0||r.focus[0]>960||r.focus[1]<0||r.focus[1]>540||r.focus[2]<4||r.focus[2]>60))throw Error("station_focus");
    }
  }else if(d.readings!==undefined)throw Error("stations");
  if(d.apron!=null){
    const {enter,leave}=d.apron;
    if(d.quality!=="clear"||![enter,leave].every(x=>Array.isArray(x)&&x.length===2&&x.every(finite)&&x[0]<=x[1])||
       enter[0]<d.times[1][0]||leave[1]>d.times[2][1]||enter[1]>=leave[0]||enter[1]>d.wheel||d.wheel>leave[1])throw Error("apron");
  }
  const c=d.camera;
  if(c==null)return;
  if(!finite(c.clockSpread_s)||c.clockSpread_s<0||c.clockSpread_s>.25||!Array.isArray(c.gps)||c.gps.length>20000||
     !Array.isArray(c.gyro)||c.gyro.length>20000)throw Error("camera");
  const inside=(t:number)=>finite(t)&&t>=Math.max(0,d.start-.35)&&t<=d.times[2][1]+.35;
  for(const lag of [c.gpsLag,c.gyroLag])if(lag!==undefined&&(!lag||!["candidate","checked"].includes(lag.status)||
    !Array.isArray(lag.range_s)||lag.range_s.length!==2||!lag.range_s.every(n=>finite(n)&&Math.abs(n)<=5)||
    lag.range_s[1]<lag.range_s[0]||!Number.isSafeInteger(lag.blocks)||lag.blocks<1||
    (lag.status==="checked"&&lag.blocks<2)))throw Error("sensor_lag");
  const speed=(v:number|null)=>v===null||(finite(v)&&v>=0&&v<=600);
  if(c.checks!==undefined&&(!Array.isArray(c.checks)||c.checks.length>200||!c.checks.every((p,i)=>
    p&&inside(p.start)&&inside(p.end)&&p.start<=p.end&&(!i||c.checks![i-1].end<p.start)&&p.peak&&
    finite(p.peak.time)&&p.peak.time>=p.start&&p.peak.time<=p.end&&finite(p.peak.chord_m)&&finite(p.peak.upper_m)&&
    p.peak.chord_m>=p.peak.upper_m&&p.peak.upper_m>=0&&finite(p.peak.width_s)&&p.peak.width_s>0)))throw Error("position_check");
  if(!c.gps.every((p,i)=>p&&inside(p.time_s)&&(!i||p.time_s>c.gps[i-1].time_s)&&speed(p.speed_kmh)&&speed(p.coordinate_kmh)&&
    [0,1,2,3].includes(p.fix)&&finite(p.dop)&&p.dop>=0&&p.dop<=655.35)||
    !c.gyro.every((p,i)=>Array.isArray(p)&&p.length===2&&inside(p[0])&&(!i||p[0]>c.gyro[i-1][0])&&finite(p[1])&&p[1]>=0))throw Error("camera_samples");
}
export function parseStudy(raw: string, mode:"embedded"|"published"="embedded"): WheelStudy {
  if (raw.length > (mode==="published"?65536:maxPackBytes)) throw Error("pack_size");
  const v = JSON.parse(raw);
  if (v?.version !== 1 || !pair(v.corner) || !pair(v.landmark) || !Array.isArray(v.gates) ||
      v.gates.length !== 2 || !v.gates.every(pair) || !Array.isArray(v.drivers) || v.drivers.length < 2 || v.drivers.length > 12) throw Error("study");
  const ids = new Set<string>();
  for (const d of v.drivers) {
    if(mode==="published"&&(!d||!["A","B","C"].includes(d.id)||d.label!==d.id||
      ["media","url","camera","file","filename"].some(k=>k in d)))throw Error("published_driver");
    if (!d || typeof d.id !== "string" || !/^[\w-]{1,12}$/.test(d.id) || ids.has(d.id) ||
        typeof d.label !== "string" || !d.label.trim() || d.label.length > 60 ||
        !finite(d.start) || d.start < 0 || !finite(d.step) || d.step <= 0 || d.step > .2 ||
        !Array.isArray(d.times) || d.times.length !== 3 || !d.times.every((b: Band) =>
          Array.isArray(b) && b.length === 2 && b.every(finite) && b[0] >= 0 && b[0] <= b[1]) ||
        d.times[0][1] >= d.times[1][0] || d.times[1][1] >= d.times[2][0] ||
        d.start > d.times[1][0] || !finite(d.wheel) || d.wheel < d.times[1][1] || d.wheel > d.times[2][0] ||
        !Array.isArray(d.crop) || d.crop.length !== 4 || !d.crop.every(finite) ||
        d.crop[0] < 0 || d.crop[1] < 0 || d.crop[2] < .05 || d.crop[3] < .05 ||
        d.crop[0]+d.crop[2] > 1.00001 || d.crop[1]+d.crop[3] > 1.00001 ||
        !["clear","dark","occluded","unknown"].includes(d.quality) || !["on","edge","clear","unknown"].includes(d.contact) ||
        (mode==="embedded"&&(typeof d.media !== "string" || d.media.length < 32 || d.media.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(d.media)))) throw Error("driver");
    if(mode==="published")d.media="";
    checkExtensions(v.stations,d); ids.add(d.id);
  }
  if(mode==="published"&&(ids.size!==3||!v.stations?.length))throw Error("published_study");
  return v;
}
export const publishedWheelManifest="/demo/wheel-v1/study.json";
export function publishedWheelClip(id:string) {
  if(!["A","B","C"].includes(id))throw Error("unpublished_clip");
  return "/demo/video/wheel-"+id.toLowerCase()+"-v1.mp4";
}
export function elapsed(d: DriverRun, from: number, to: number): Band {
  return [d.times[to][0]-d.times[from][1], d.times[to][1]-d.times[from][0]];
}
/** Positive means the left driver arrived earlier. Enlarge each gate by one native frame
 * before naming a leader. Compare cumulative times directly: never add correlated split bounds. */
export function advantage(a: DriverRun, b: DriverRun, from: number, to: number) {
  const left = elapsed(a, from, to), right = elapsed(b, from, to);
  const pad = 2*(a.step+b.step);
  const robust: Band = [right[0]-left[1]-pad, right[1]-left[0]+pad];
  return { left, right, robust, leader: robust[0] > 1e-6 ? a.id : robust[1] < -1e-6 ? b.id : null };
}
export function leadChange(first: string | null, next: string | null) {
  if (!first) return next ? "onlyAtNext" : "unclear";
  if (!next) return "lostEvidence";
  return first === next ? "retained" : "reversed";
}

/** Always subtract the actual start and end bands, including for cumulative comparisons. */
export function stationDifference(a:DriverRun,b:DriverRun,stations:Station[],from:number,to:number){
  if(from<0||to<=from||to>=stations.length)return null;
  const left=stationElapsed(a,from,to),right=stationElapsed(b,from,to);
  if(!left||!right)return null;
  const pad=2*(a.step+b.step);
  const diff:Band=[right[0]-left[1]-pad,right[1]-left[0]+pad];
  const sight=stations[from].kind==="sight"||stations[to].kind==="sight";
  const leader=sight?null:diff[0]>1e-6?a.id:diff[1]<-1e-6?b.id:null;
  return {left,right,diff,leader,sight};
}
export function stationElapsed(r:DriverRun,from:number,to:number):Band|null{
  const x=r.readings?.[from]?.band,y=r.readings?.[to]?.band;
  return x&&y&&from<to?[y[0]-x[1],y[1]-x[0]]:null;
}

/** Image-plane acute angle only; endpoint uncertainty is a picking sensitivity, not a CI. */
export function apparentAngle(d:NonNullable<StationRead["drawing"]>):Band|null {
  const vector=([x,y,X,Y]:FrameLine)=>[X-x,Y-y];
  const [a,b]=[vector(d.shoulder),vector(d.paint)];
  const radius=2*d.pickRadius;
  const lengths=[Math.hypot(...a),Math.hypot(...b)];
  if(lengths.some(v=>v<=radius))return null;
  const deg=180/Math.PI;
  const centre=Math.atan2(Math.abs(a[0]*b[1]-a[1]*b[0]),Math.abs(a[0]*b[0]+a[1]*b[1]))*deg;
  const margin=lengths.reduce((n,L)=>n+Math.asin(radius/L)*deg,0);
  return [Math.max(0,centre-margin),Math.min(90,centre+margin)];
}
