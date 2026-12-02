import { goproSpeedAt } from "./goproVideoSpeed";
import type { Band, WheelCamera } from "./wheelStudy";

type Fix = WheelCamera["gps"][number];
export const weakFix = (p:Fix) => p.dop <= 0 || p.dop >= 5;
export function recordQuality(c:WheelCamera,p:Fix) {
  if(c.checks?.some(b=>b.start<=p.time_s&&p.time_s<=b.end))return "conflict";
  if(p.fix!==3||p.speed_kmh===null)return "missing";
  return weakFix(p)?"weak":"usable";
}

// A clock range is an empirically tested set of offsets, not a confidence interval.
// Evaluate every intervening sample, not just the two endpoints of the time window.
export function cameraWindow(c:WheelCamera,time:number) {
  const lag=c.gpsLag;
  if(!lag||!Number.isFinite(time))return null;
  const t0=time+lag.range_s[0],t1=time+lag.range_s[1],first=goproSpeedAt(c.gps,t0),last=goproSpeedAt(c.gps,t1);
  if(first.speed_kmh===null||last.speed_kmh===null)return null;
  const ii=c.gps.findIndex(p=>p.time_s>=t0),jj=c.gps.findIndex(p=>p.time_s>=t1);
  if(ii<0||jj<0)return null;
  const rows=c.gps.slice(ii,jj+1),support=ii>0&&c.gps[ii].time_s!==t0?[c.gps[ii-1],...rows]:rows;
  if(support.some((p,i)=>p.fix!==3||p.speed_kmh===null||(i>0&&p.time_s-support[i-1].time_s>.25)))return null;
  const values=[first.speed_kmh,last.speed_kmh,...rows.filter(p=>p.time_s<=t1).map(p=>p.speed_kmh!)];
  return {checked:lag.status==="checked",clock:[t0,t1] as Band,speeds:[Math.min(...values),Math.max(...values)] as Band,
    weak:support.some(weakFix),conflict:!!c.checks?.some(p=>t0<=p.end&&p.start<=t1)};
}

export function cameraRotation(c:WheelCamera,time:number):Band|null {
  const lag=c.gyroLag;
  if(!lag||lag.status!=="checked"||!c.gyro.length||!Number.isFinite(time))return null;
  const lo=time+lag.range_s[0],hi=time+lag.range_s[1];
  if(lo<c.gyro[0][0]||hi>c.gyro.at(-1)![0])return null;
  const nearby=c.gyro.filter(([t])=>t>=lo-.06&&t<=hi+.06);
  if(!nearby.length||Math.abs(nearby[0][0]-lo)>.075||Math.abs(nearby.at(-1)![0]-hi)>.075||
     nearby.some((p,i)=>i>0&&p[0]-nearby[i-1][0]>.15))return null;
  return [Math.min(...nearby.map(p=>p[1])),Math.max(...nearby.map(p=>p[1]))];
}
