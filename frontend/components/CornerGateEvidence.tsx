"use client";

import { Flag, Gauge } from "lucide-react";
import { useMemo, useState } from "react";
import { cameraRotation, cameraWindow, recordQuality, weakFix } from "../lib/wheelCameraReadings";
import { apparentAngle, stationDifference, stationElapsed, type Band, type DriverRun, type Station, type StationRead } from "../lib/wheelStudy";

type Compared = ReturnType<typeof stationDifference>;
const interval=(b:Band)=>[(Math.floor(b[0]*100+.000001)/100).toFixed(2),(Math.ceil(b[1]*100-.000001)/100).toFixed(2)].join("–")+" s";
function lead(r:Compared,zh:boolean){
  if(!r)return zh?"缺少过门记录":"Missing crossing";
  if(r.sight)return zh?"机位不同，不判先后":"Camera gate; no ranking";
  if(!r.leader)return zh?"分不出先后":"Unresolved";
  const bounds=r.diff[0]>0?r.diff:[-r.diff[1],-r.diff[0]] as Band;
  return r.leader+" "+(zh?"快 ":"by ")+interval(bounds);
}

export function CornerTiming({a,b,stations,zh,jump,ready}:{a:DriverRun;b:DriverRun;stations:Station[];zh:boolean;jump:(j:number)=>void;ready:boolean}) {
  const ix=zh?0:1, x=stations.length-2;
  const atExit=stationDifference(a,b,stations,0,x), downstream=stationDifference(a,b,stations,0,x+1);
  return <section className="space-y-3 border-t border-slate-700 pt-4" data-testid="corner-timing">
    <h3 className="flex items-center gap-2 font-semibold"><Flag size={17}/>{zh?"从入弯到出弯":"From entry to exit"}</h3>
    <p className="text-sm text-cyan-200" data-testid="corner-verdict">{zh?"从入口起算，出弯：":"From corner entry, at exit: "}{lead(atExit,zh)}{zh?"；到下游：":"; downstream: "}{lead(downstream,zh)}{zh?"。":"."}</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead className="text-xs text-slate-400">
      <tr>{[zh?"到达地标":"At landmark",a.id+" · Δt",b.id+" · Δt",zh?"自上一门":"Since previous gate",zh?"自入口累计":"Since entry"].map(t=><th key={t} className="pb-2 pr-3">{t}</th>)}</tr></thead>
      <tbody>{stations.slice(1).map((s,i)=>{
        const j=i+1,split=stationDifference(a,b,stations,i,j),total=stationDifference(a,b,stations,0,j);
        const left=stationElapsed(a,i,j),right=stationElapsed(b,i,j);
        return <tr key={j} className="border-t border-slate-800" data-testid="corner-split"><th className="pr-3 font-normal">
          <button disabled={!ready} aria-label={(zh?"定位到":"Seek to ")+s.name[ix]} onClick={()=>jump(j)} className="py-2 text-left text-cyan-200 underline decoration-slate-600 underline-offset-4">{s.name[ix]}</button></th>
          <td className="pr-2 tabular-nums">{left?interval(left):"—"}</td><td className="pr-2 tabular-nums">{right?interval(right):"—"}</td>
          <td className="pr-3">{lead(split,zh)}</td><td>{lead(total,zh)}</td></tr>;
      })}</tbody></table></div>
    <p className="text-xs text-slate-400">{zh?"地面门按左前轮过线读帧，每道门另留一帧。斜线不是等距离切片；视线门按相机过门，两车机位不同，不评该门的胜负。":"Ground gates use the left front tyre with one extra frame per gate. Diagonal stripes are not equal-distance splits. A sightline uses the camera, so no ranking at that gate."}</p>
    {atExit&&!atExit.leader&&<p className="text-sm text-slate-300">{zh?`从入口到出弯，读帧允许的结果从 ${b.id} 快 ${Math.max(0,-atExit.diff[0]).toFixed(2)} 秒，到 ${a.id} 快 ${Math.max(0,atExit.diff[1]).toFixed(2)} 秒。即使两人压路缘的位置不同，这次也分不出哪种走法更快。`:
      `The exit bracket permits anything from ${b.id} ahead by ${Math.max(0,-atExit.diff[0]).toFixed(2)} s to ${a.id} ahead by ${Math.max(0,atExit.diff[1]).toFixed(2)} s. These passes do not establish a faster line.`}</p>}
  </section>;
}

export function FrameStrokes({observation,style}:{observation:StationRead;style:React.CSSProperties}) {
  const d=observation.drawing;
  const f=observation.focus;
  if(!d&&!f)return null;
  return <svg data-testid={d?"wheel-strokes":"landmark-focus"} aria-hidden="true" viewBox="0 0 960 540" preserveAspectRatio="none" style={style} className="pointer-events-none absolute max-w-none">
    {f&&<circle cx={f[0]} cy={f[1]} r={f[2]} fill="none" stroke="#ffcd62" strokeWidth={1.5} strokeDasharray="5 3" vectorEffect="non-scaling-stroke"/>}
    {d&&([d.shoulder,d.paint] as const).map(([x1,y1,x2,y2],i)=><g key={i} stroke={i?"#ffcd62":"#32e4ed"} strokeLinecap="round">
      <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="2" vectorEffect="non-scaling-stroke"/><circle cx={x1} cy={y1} r="2"/><circle cx={x2} cy={y2} r="2"/>
    </g>)}</svg>;
}
export function PoseNote({r,zh}:{r:StationRead;zh:boolean}){
  const d=r.drawing,range=d&&apparentAngle(d);
  if(!range)return null;
  return <p className="text-xs text-slate-300">{zh?"青线：胎肩可见边；黄线：地面漆线。画面夹角 ":"Cyan: visible shoulder; yellow: painted edge. Image angle "}
    {Math.floor(range[0])}–{Math.ceil(range[1])}°{zh?"（含标点误差）。机位不同，不能用两边夹角之差当作转向差。":" (includes picking sensitivity). Do not compare image angles as steering angles across mounts."}</p>;
}

function SpeedStrip({run,window,zh}:{run:DriverRun;window:Band|null;zh:boolean}){
  const lo=run.times[1][0],hi=run.times[2][1];
  const [inspect,setInspect]=useState(false),[index,setIndex]=useState(0);
  const chart=useMemo(()=>{
    const samples=run.camera!.gps.filter(p=>p.time_s>=lo&&p.time_s<=hi), valid=samples.filter(p=>p.fix===3&&p.speed_kmh!==null);
    if(valid.length<2)return null;
    const floor=Math.floor(Math.min(...valid.map(p=>p.speed_kmh!))/10)*10;
    const ceiling=Math.max(floor+10,Math.ceil(Math.max(...valid.map(p=>p.speed_kmh!))/10)*10);
    const x=(t:number)=>(t-lo)/(hi-lo)*300,y=(v:number)=>42-38*(v-floor)/(ceiling-floor);
    let strong="",weak="";
    for(let i=1;i<samples.length;i++){
      const a=samples[i-1],b=samples[i];
      if(a.fix!==3||b.fix!==3||a.speed_kmh===null||b.speed_kmh===null||b.time_s-a.time_s>.25)continue;
      const s=`M${x(a.time_s).toFixed(2)},${y(a.speed_kmh).toFixed(2)}L${x(b.time_s).toFixed(2)},${y(b.speed_kmh).toFixed(2)} `;
      if(weakFix(a)||weakFix(b))weak+=s;else strong+=s;
    }
    return {strong,weak,floor,ceiling,x,samples};
  },[run,lo,hi]);
  if(!chart)return null;
  const p=chart.samples[Math.min(index,chart.samples.length-1)],quality=recordQuality(run.camera!,p);
  const stamp=p.time_s.toFixed(3)+" s";
  return <div className="space-y-1"><div className="flex items-center gap-2 text-[11px] text-slate-400">
    <div className="flex h-11 shrink-0 flex-col justify-between font-mono"><span>{chart.ceiling}</span><span>{chart.floor}</span></div>
    <svg data-testid="camera-speed-trace" className="h-11 min-w-0 flex-1 bg-slate-950" viewBox="0 0 300 46" preserveAspectRatio="none" role="img"
      aria-label={zh?"本车 GPS 原始地速；黄线为弱定位，红底为位移核对未通过":"Recorded ground speed. Amber: weak GPS; red: failed displacement check."}>
      {run.camera?.checks?.map(c=><rect key={c.start} x={chart.x(c.start)} y={0} width={Math.max(.8,chart.x(c.end)-chart.x(c.start))} height={46} fill="#873b4a" opacity=".55"/>)}
      <path d={chart.strong} fill="none" stroke="#2dd4bf" strokeWidth={2} vectorEffect="non-scaling-stroke"/>
      <path d={chart.weak} fill="none" stroke="#fbbf24" strokeWidth={2} strokeDasharray="4 2" vectorEffect="non-scaling-stroke"/>
      {window&&<rect data-testid="camera-cursor" x={chart.x(window[0])} y={0} width={Math.max(1,chart.x(window[1])-chart.x(window[0]))} height={46} fill="white" opacity=".45"/>}
      {inspect&&<line data-testid="record-cursor" x1={chart.x(p.time_s)} x2={chart.x(p.time_s)} y1={0} y2={46} stroke="white" strokeDasharray="3 2" vectorEffect="non-scaling-stroke"/>}
    </svg></div>
    <p className="flex justify-between text-[11px] text-slate-400"><span>{zh?"GPS 记录时间":"GPS record time"} · {lo.toFixed(1)} s</span><span>{hi.toFixed(1)} s</span></p>
    <details onToggle={e=>setInspect(e.currentTarget.open)}><summary className="w-fit cursor-pointer py-1 text-cyan-200">{zh?"逐笔查看 GPS 记录":"Inspect GPS samples"}</summary>
      <div className="grid gap-1 py-1"><input type="range" min={0} max={chart.samples.length-1} step={1} value={index} onChange={e=>setIndex(e.currentTarget.valueAsNumber)}
        aria-label={zh?"选择 GPS 记录（不移动视频）":"GPS sample (independent of video)"} aria-valuetext={stamp} className="w-full accent-teal-400"/>
        <p data-testid="gps-record-readout" className="tabular-nums">{stamp} · {quality==="conflict"?(zh?"定位与地速矛盾，不判速度":"Position and speed conflict; speed withheld"):
          quality==="missing"?(zh?"无有效地速":"No valid speed"):p.speed_kmh!.toFixed(1)+" km/h"+(quality==="weak"?(zh?" · 定位偏弱，仅供参考":" · weak fix, provisional"):"")}</p>
        <p className="text-slate-400">{zh?"按相机记录时刻读数，不移动两侧视频。":"Sensor clock only; neither video moves."}</p>
      </div></details></div>;
}

export function FrameSensors({run,time,zh}:{run:DriverRun;time:number;zh:boolean}) {
  const c=run.camera;
  if(!c)return <p className="text-xs text-slate-400" data-testid="frame-sensors">{zh?"本片没有可用的相机地速读数":"No camera speed available in this recording"}</p>;
  const s=cameraWindow(c,time), rotation=cameraRotation(c,time), lag=c.gpsLag;
  const verified=s?.checked&&!s.conflict&&!s.weak?s:null;
  const range=(v:Band)=>Math.floor(v[0])===Math.ceil(v[1])?String(Math.round(v[0])):Math.floor(v[0])+"–"+Math.ceil(v[1]);
  return <div className="space-y-1 border-t border-slate-800 pt-2 text-xs text-slate-300" data-testid="frame-sensors">
    <div className="flex flex-wrap items-baseline gap-x-2"><Gauge size={14}/><span>{zh?"相机 GPS 地速 · km/h":"Camera ground speed · km/h"}</span>
      {verified?<output className="text-base font-semibold tabular-nums" data-testid="camera-speed">{range(verified.speeds)} km/h</output>:
        <span data-testid="gps-clock-limit" className="text-amber-300">{lag?.status==="checked"?(zh?"此帧没有通过核对的地速":"No checked speed at this frame"):(zh?"可读曲线，未核准逐帧速度":"Recorded trace; frame speed unverified")}</span>}</div>
    <SpeedStrip run={run} window={verified?.clock??null} zh={zh}/>
    {c.checks?.map(p=><p key={p.start} className="text-rose-200" data-testid="position-warning">{zh?"GPS 记录":"GPS record"} {p.start.toFixed(2)}–{p.end.toFixed(2)} s · {zh?"坐标与地速未对上；仍可按画面计时。":"Position and speed disagree; visual timing remains available."}</p>)}
    <details><summary className="w-fit cursor-pointer py-1 text-cyan-200">{zh?"读数核对":"Check this reading"}</summary>
      {lag&&<p>{zh?`GPS 对画面的候选偏移为 ${lag.range_s[0].toFixed(2)} 至 ${lag.range_s[1].toFixed(2)} 秒，可用区段 ${lag.blocks} 个。`:
        `GPS-to-image offset candidates: ${lag.range_s[0].toFixed(2)} to ${lag.range_s[1].toFixed(2)} s; ${lag.blocks} usable block(s).`}{zh?"这里的偏移只用于核对读数，不改画面过门帧。":"This check never changes video gates."}</p>}
      {lag?.status==="candidate"&&<p data-testid="gps-exploration">{s?.conflict?(zh?"这帧的候选时间范围碰到 GPS 异常，不给速度。":"Possible sensor times overlap flagged GPS; speed withheld."):
        s?(zh?`仅作试算：按这些候选时间取到 ${range(s.speeds)} km/h，不是这帧的实测车速。`:`Exploratory candidate readings: ${range(s.speeds)} km/h, not a verified frame speed.`):
        (zh?"候选时窗没有完整的 GPS 覆盖。":"Candidate window lacks complete GPS coverage.")}{s?.weak&&!s.conflict&&(zh?" 候选范围内有弱定位记录。":" Includes weak positioning.")}</p>}
      <p>{zh?"相机转动强度（约 0.1 秒均方根）：":"Camera rotation (about 0.1 s RMS): "}{rotation?range(rotation)+" °/s":"—"}{zh?"，含支架振动，不是车身横摆或前轮转角。":"; includes mount vibration, not chassis yaw or steering."}
      {c.gyroLag?.status==="checked"&&(zh?` 独立画面核对：取画面时间后 ${c.gyroLag.range_s[0].toFixed(2)}–${c.gyroLag.range_s[1].toFixed(2)} 秒的陀螺仪记录。`:
        ` Image check: gyro records ${c.gyroLag.range_s[0].toFixed(2)}–${c.gyroLag.range_s[1].toFixed(2)} s after video time.`)}</p>
      <p>{zh?"剪辑时间表与按整包解码的时间差 ":"Edit-list vs packet-decoder clock difference "}{c.clockSpread_s.toFixed(3)} s{zh?"，不是传感器与画面的实测延迟。地速不用于定过门帧或轮胎位置。":", not a physical sensor-delay measurement. Speed never determines the gate or tyre position."}</p>
      {c.checks?.map(p=><p key={p.start}>{zh?`在 ${p.peak.time.toFixed(2)} s 附近，${p.peak.width_s.toFixed(2)} 秒内两点直距 ${p.peak.chord_m.toFixed(1)} 米。即使按附近最高读数、两端都多留时间，也只有 ${p.peak.upper_m.toFixed(1)} 米。这不是实际路程的测量。`:
        `Near ${p.peak.time.toFixed(2)} s the coordinates move ${p.peak.chord_m.toFixed(1)} m in ${p.peak.width_s.toFixed(2)} s; even the local peak speed with extra time allows only ${p.peak.upper_m.toFixed(1)} m. Not a measured driving distance.`}</p>)}
    </details></div>;
}
