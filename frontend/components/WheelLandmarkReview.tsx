"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Flag, Focus, Gauge, Maximize, Pause, Play, RotateCcw, Upload } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { advantage, leadChange, maxPackBytes, parseStudy, publishedWheelClip, publishedWheelManifest, type Band, type DriverRun, type WheelStudy } from "../lib/wheelStudy";
import { observeVideoClock } from "../lib/videoFrameClock";
import { seekComparisonVideo } from "../lib/videoComparison";
import { CornerTiming, FrameSensors, FrameStrokes, PoseNote } from "./CornerGateEvidence";

const btn = "inline-flex min-h-10 items-center justify-center gap-2 rounded border border-slate-600 px-3 py-2 text-sm disabled:opacity-40";
const active = " !border-cyan-400 bg-cyan-950 text-cyan-100";
type Run = DriverRun & { url: string };
type Pack = Omit<WheelStudy,"drivers"> & { drivers: Run[] };
type Mark = "wheel" | "gate" | "finish" | "moving" | number;
function stamp(r:Run,m:Mark) {
  if(typeof m==="number")return r.readings![m].view;
  if(m==="wheel")return r.wheel;
  if(m==="finish")return r.readings?.at(-1)?.view??r.times[2][1];
  return r.readings?.[0].view??(r.times[1][0]+r.times[1][1])/2;
}
const fmt = (b: Band) => b.map(n => n.toFixed(3)).join(" – ")+" s";

function unpack(raw: string): Pack {
  const study = parseStudy(raw), drivers: Run[] = [];
  try {
    for (const d of study.drivers) {
      const binary=atob(d.media), bytes=new Uint8Array(binary.length);
      for(let i=0;i<bytes.length;i++) bytes[i]=binary.charCodeAt(i);
      if (String.fromCharCode(...bytes.subarray(4,8)) !== "ftyp") throw Error("media_type");
      drivers.push({ ...d, media: "", url: URL.createObjectURL(new Blob([bytes], {type:"video/mp4"})) });
    }
    return {...study, drivers};
  } catch (e) { drivers.forEach(d => URL.revokeObjectURL(d.url)); throw e; }
}
function release(pack:Pack|null){pack?.drivers.forEach(d=>{if(d.url.startsWith("blob:"))URL.revokeObjectURL(d.url);});}
export function WheelLandmarkReview({focused=false,published=false}:{focused?:boolean;published?:boolean}={}) {
  const zh = useI18n().locale === "zh";
  const [pack, setPack] = useState<Pack | null>(null), [error,setError] = useState(false), [busy,setBusy] = useState(focused);
  const [attempt,retry]=useState(0),[playerAttempt,retryPlayers]=useState(0);
  const [pair,setPair] = useState<[number,number]>([0,1]);
  const request = useRef(0), current = useRef<Pack | null>(null);
  function install(raw:string, token:number, sample=false) {
    if (token !== request.current) return;
    let next:Pack;
    if(sample){
      const study=parseStudy(raw,"published");
      next={...study,drivers:study.drivers.map(d=>({...d,url:publishedWheelClip(d.id)}))};
    }else next=unpack(raw);
    release(current.current);
    current.current=next; setPair([0,1]);setPack(next);
  }
  useEffect(() => {
    const c = new AbortController(), token=++request.current;
    if (published || ["127.0.0.1","localhost","[::1]"].includes(location.hostname)) {
      queueMicrotask(() => { if (!c.signal.aborted) setBusy(true); });
      void fetch(published?publishedWheelManifest:"/__wheel_local/study.json",{signal:c.signal,cache:published?"default":"no-store",credentials:"omit",redirect:"error"})
        .then(async r => {
          if (!r.ok || !r.headers.get("content-type")?.includes("application/json")) {
            if(focused)throw Error("missing_pack");
            return;
          }
          if (Number(r.headers.get("content-length"))>(published?65536:maxPackBytes)) throw Error("size");
          install(await r.text(),token,published);
        }).catch(() => { if (token===request.current) setError(true); })
        .finally(() => { if (token===request.current) setBusy(false); });
    } else if(focused)queueMicrotask(()=>{if(!c.signal.aborted){setError(true);setBusy(false);}});
    function dispose() { ++request.current;c.abort();release(current.current);current.current=null; }
    return dispose;
  }, [focused,attempt,published]);
  async function open(file?:File) {
    if (!file) return;
    const token=++request.current;setBusy(true);setError(false);
    try { if(file.size>maxPackBytes) throw Error("size");install(await file.text(),token); }
    catch { if(token===request.current)setError(true); } finally { if(token===request.current)setBusy(false); }
  }
  function select(side:number,n:number) {
    setPair(([a,b]) => side===0 ? [n,n===b?a:b] : [n===a?b:a,n]);
  }
  return <section className={"min-w-0 space-y-3 "+(focused?"":"border-t border-slate-700 pt-5")} aria-label={zh?"轮边地标复盘":"Wheel landmark review"}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>{published?<Link href="/compare" className="text-xs text-cyan-300">{zh?"‹ 双车手复盘 · 公开实拍样例":"‹ Driver comparison · Published onboards"}</Link>:focused?<Link href="/video-coach" className="text-xs text-cyan-300">{zh?"‹ 视频分析":"‹ Video review"}</Link>:<p className="text-xs font-semibold text-cyan-300">{zh?"已核对地标 · 本地视频":"Reviewed landmarks · Local video"}</p>}
      <h2 className="mt-1 text-xl font-semibold">{pack?.corner[zh?0:1] ?? (published?(zh?"武汉末弯 · 三位车手":"Wuhan final corner · Three drivers"):(zh?"轮边地标复盘":"Wheel landmark review"))}</h2></div>
      {published?<Link className={btn} href="/video-coach"><Upload size={16}/>{zh?"用自己的车载对照":"Compare your onboards"}</Link>:<label className={btn+" cursor-pointer"}><Upload size={16}/>{zh?"打开本地复盘包":"Open local review pack"}
        <input type="file" className="sr-only" accept=".json" onChange={e=>{void open(e.target.files?.[0]);e.target.value="";}}/></label>}
    </div>
    {busy && <p role="status">{published?(zh?"正在读取公开样例…":"Loading published study…"):(zh?"正在读取本地片段…":"Loading local excerpts…")}</p>}
    {error && <div role="alert" className="flex flex-wrap items-center gap-3 text-amber-300">{zh?"没有读到车载片段。":"Onboard clips could not be loaded."}{!pack&&<button className={btn} disabled={busy} onClick={()=>{setError(false);retry(n=>n+1);}}><RotateCcw size={16}/>{zh?"重新读取":"Retry"}</button>}</div>}
    {pack ? <PairReview key={pack.drivers[pair[0]].url+":"+pack.drivers[pair[1]].url+":"+playerAttempt} pack={pack} pair={pair} select={select} zh={zh} initialZoom={!focused} published={published} retry={()=>retryPlayers(n=>n+1)}/>
      : !busy && !error && <p className="text-sm text-slate-400">{zh?"暂无已核对的共同门。可打开本地复盘包，或返回五秒片段配对。":"No reviewed common gates. Open a local review pack or return to five-second pairing."}</p>}
  </section>;
}

function PairReview({pack,pair,select,zh,initialZoom,published,retry}:{pack:Pack;pair:[number,number];select:(s:number,n:number)=>void;zh:boolean;initialZoom:boolean;published:boolean;retry:()=>void}) {
  const ix=zh?0:1, drivers=pair.map(n=>pack.drivers[n]), [a,b]=drivers;
  const one=useRef<HTMLVideoElement>(null), two=useRef<HTMLVideoElement>(null);
  const refs=[one,two], ctl=useRef<AbortController|null>(null), live=useRef(false);
  const target=useRef<Mark>("finish"),ended=useRef([false,false]);
  const [mark,setMark]=useState<Mark>("wheel"), [zoom,setZoom]=useState(initialZoom);
  const [phase,setPhase]=useState<"still"|"seeking"|"playing"|"paused"|"done">("still");
  const [offset,setOffset]=useState(0);
  const [ready,setReady]=useState([false,false]), [err,setErr]=useState(false);
  const primed=useRef([false,false]),initialSeek=useRef([false,false]);
  const [failed,setFailed]=useState([false,false]);
  const [clock,setClock]=useState([a.wheel,b.wheel]);
  useEffect(()=>{
    const videos=[one.current!,two.current!], runs=[a,b];
    const clean=videos.map((v,i)=>observeVideoClock(v,s=>{
      const r=runs[i], source=s.time_s+r.start;
      setClock(prev=>Math.abs(prev[i]-source)<.015?prev:prev.map((x,j)=>j===i?source:x));
      if(!live.current)return;
      const end=stamp(r,target.current);
      if(!ended.current[i] && (source>=end-.0005 || v.ended)){
        ended.current[i]=true;v.pause();v.currentTime=end-r.start+.0001;
        if(ended.current.every(Boolean)){live.current=false;setMark(target.current);setPhase("done");}
      }
    }));
    return ()=>{live.current=false;ctl.current?.abort();clean.forEach(f=>f());videos.forEach(v=>v.pause());};
  },[a,b]);
  function stop(){live.current=false;ctl.current?.abort();refs.forEach(r=>r.current?.pause());}
  function mediaFailure(i:number){
    stop();setPhase("still");setReady(old=>old.map((v,j)=>j===i?false:v));setFailed(old=>old.map((v,j)=>j===i?true:v));
  }
  function firstFrame(v:HTMLVideoElement,i:number){
    if(primed.current[i]||failed[i]||v.readyState<1)return;
    const r=drivers[i],t=r.wheel-r.start+.0001;
    if(!Number.isFinite(v.duration))return;
    if(v.duration<=r.times[2][1]-r.start){mediaFailure(i);return;}
    if(!initialSeek.current[i]){initialSeek.current[i]=true;v.currentTime=t;}
    if(!v.seeking&&v.readyState>=2&&v.videoWidth>0&&Math.abs(v.currentTime-t)<r.step*.55){
      primed.current[i]=true;setReady(old=>old.map((ok,j)=>j===i?true:ok));
    }
  }
  async function move(m:Mark,play=false,resume=false,to:Mark="finish"){
    stop();const c=new AbortController();ctl.current=c;setErr(false);setPhase("seeking");
    try {
      const videos=refs.map(r=>r.current!);
      if(!resume) {
        ended.current=[false,false];target.current=to;
        await Promise.all(videos.map((v,i)=>seekComparisonVideo(v,stamp(drivers[i],m)-drivers[i].start+.0001,c.signal)));
      }
      c.signal.throwIfAborted();setOffset(0);setMark(play?"moving":m);
      if(play){
        live.current=true;setPhase("playing");
        await Promise.all(videos.map((v,i)=>!ended.current[i] ? v.play():Promise.resolve()));
      } else setPhase("still");
    } catch {if(!c.signal.aborted){stop();setErr(true);setPhase("still");}}
  }
  async function inspectFrame(n:number){
    if(mark==="moving")return;
    stop();const c=new AbortController();ctl.current=c;setErr(false);setPhase("seeking");
    try{
      await Promise.all(refs.map((ref,i)=>{const r=drivers[i];return seekComparisonVideo(ref.current!,stamp(r,mark)-r.start+n*r.step+.0001,c.signal);}));
      c.signal.throwIfAborted();setOffset(n);setPhase("still");
    }catch{if(!c.signal.aborted){stop();setErr(true);setPhase("still");}}
  }
  const gate=advantage(a,b,0,1), sector=advantage(a,b,1,2), finish=advantage(a,b,0,2);
  const change=leadChange(gate.leader,finish.leader);
  const conclusion = {
    onlyAtNext: zh?`${pack.gates[0][ix]}处分不出先后；到${pack.gates[1][ix]}，${finish.leader} 的累计用时更短。不能据此把差距归给这一个弯。`:
      `No clear leader at ${pack.gates[0][ix]}; ${finish.leader} has the shorter cumulative time at ${pack.gates[1][ix]}. This does not isolate the corner as the cause.`,
    retained: zh?`${gate.leader} 在第一道门领先，到下一道门仍然领先。`:`${gate.leader} leads at both gates.`,
    reversed: zh?`到下一道门时，领先方从 ${gate.leader} 变成了 ${finish.leader}。`:`The lead changes from ${gate.leader} to ${finish.leader} at the next gate.`,
    lostEvidence: zh?`${gate.leader} 在第一道门领先；下一道门的读帧不足以确认优势仍在。`:`${gate.leader} leads at the first gate; the lead is unresolved at the next.`,
    unclear: zh?"两道门的累计用时都不足以分出先后，不能说其中一方保住了优势。":"Neither gate establishes a clear cumulative lead."
  }[change];
  const readable=(r:Run)=>r.quality==="clear"&&r.contact!=="unknown";
  const info=(r:Run)=>r.quality==="dark"?(zh?"暗光拖影 · 看不清具体接缝":"Low light / blur · seam unreadable"):
    r.quality==="occluded"?(zh?"轮边受遮挡 · 不判位置":"Occlusion · position unreadable"):
    !readable(r)?(zh?"轮边证据不足":"Wheel position unresolved"):
    r.contact==="on"?(zh?"胎面压到铺板":"Tread on the panel"):r.contact==="edge"?(zh?"胎面更靠铺板的沥青侧":"Tread nearer the asphalt side"):(zh?"轮胎与路缘间留有沥青":"Visible asphalt between tyre and kerb");
  const order={on:0,edge:1,clear:2,unknown:3}, closer=order[a.contact]<order[b.contact]?a:b;
  const stations=pack.stations;
  const stationMark=(j:number):Mark=>j===0?"gate":j===stations!.length-1?"finish":j;
  const selected=typeof mark==="number"?mark:mark==="gate"?0:mark==="finish"&&stations?stations.length-1:-1;
  const next=stations&&mark!=="moving"?stations.findIndex((_,j)=>drivers.every(r=>r.readings![j].band&&r.readings![j].view>stamp(r,mark)+r.step)): -1;
  const stops:{m:Mark;label:string}[]=stations?stations.flatMap((s,j)=>{
    const step={m:stationMark(j),label:s.name[ix]};
    return j>0&&drivers.every(r=>r.readings![j-1].view<r.wheel&&r.wheel<r.readings![j].view)?[{m:"wheel" as Mark,label:pack.landmark[ix]},step]:[step];
  }):[{m:"gate",label:pack.gates[0][ix]},{m:"wheel",label:pack.landmark[ix]},{m:"finish",label:pack.gates[1][ix]}];
  const canInspect=(n:number)=>n>=-30&&n<=30&&ready.every(Boolean)&&mark!=="moving"&&phase!=="seeking"&&
    drivers.every(r=>stamp(r,mark)+n*r.step>=r.start&&stamp(r,mark)+n*r.step<=r.times[2][1]+.00001);
  return <div className="space-y-3" data-testid="wheel-pair">
    <div className="flex flex-wrap items-center gap-2">
      <button className={btn+" border-yellow-500 text-yellow-200"} disabled={!ready.every(Boolean)||phase==="seeking"} onClick={()=>{
        if(phase==="playing"){stop();setPhase("paused");} else void move("gate",true,phase==="paused");
      }}>{phase==="playing"?<Pause size={16}/>:<Play size={16}/>}
        {phase==="playing"?(zh?"暂停":"Pause"):phase==="paused"?(zh?"继续播放":"Resume"):(zh?`从${pack.gates[0][ix]}播到${pack.gates[1][ix]}`:"Play gate to gate")}</button>
      <button className={btn} aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>{zoom?<Maximize size={15}/>:<Focus size={15}/>}
        {zoom?(zh?"看完整车载":"Show full frame"):stations&&selected>=0&&stations[selected].kind==="sight"?(zh?"放大地标":"Zoom landmark"):(zh?"看轮边近景":"Show wheel crop")}</button>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">{drivers.map((r,i)=>{
      const observation=selected>=0?r.readings?.[selected]:null;
      const exact=observation && offset===0 && (phase==="still"||phase==="done") && Math.abs(clock[i]-observation.view)<r.step*.55;
      const crop=observation?.crop??r.crop;
      const style=zoom?{width:100/crop[2]+"%",height:100/crop[3]+"%",left:-100*crop[0]/crop[2]+"%",top:-100*crop[1]/crop[3]+"%"}:{inset:0,width:"100%",height:"100%"};
      return <div key={r.id} className="contents" data-testid="wheel-side">
      <div className={"min-w-0 "+(i?"order-3 sm:order-2":"order-1")}>
      <label className="mb-2 flex items-center gap-2 text-sm"><span className={i?"text-yellow-300":"text-cyan-300"}>{zh?(i?"右侧车手":"左侧车手"):(i?"Right driver":"Left driver")}</span>
        <select className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-950 p-2" value={pair[i]} onChange={e=>select(i,Number(e.target.value))}>
          {pack.drivers.map((d,j)=><option value={j} key={d.id}>{published?(zh?"车手 ":"Driver ")+d.id:d.id+" · "+d.label}</option>)}</select></label>
      <div className="relative aspect-video overflow-hidden rounded border border-slate-800 bg-black" style={{aspectRatio:"16 / 9"}}>
        <video ref={refs[i]} src={r.url} muted playsInline preload="auto" aria-label={r.id+" onboard"}
          className="absolute max-w-none" style={style}
          onLoadedMetadata={e=>firstFrame(e.currentTarget,i)} onLoadedData={e=>firstFrame(e.currentTarget,i)}
          onCanPlay={e=>firstFrame(e.currentTarget,i)} onSeeked={e=>firstFrame(e.currentTarget,i)}
          onError={()=>mediaFailure(i)}/>
        {!ready[i]&&<div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950 text-sm text-slate-200">
          <span role={failed[i]?"alert":"status"}>{r.id} · {failed[i]?(zh?"无法播放这段车载":"Clip unavailable"):(zh?"正在载入车载画面…":"Loading onboard footage…")}</span>
          <button className={btn} onClick={retry}><RotateCcw size={16}/>{zh?"重新加载画面":"Reload players"}</button>
        </div>}
        {exact&&<FrameStrokes observation={observation} style={style}/>}
      </div></div>
      <div className={"min-w-0 space-y-2 "+(i?"order-4":"order-2 sm:order-3")}>
      <p className="mt-2 flex flex-wrap justify-between gap-1 text-sm"><span className={r.quality==="dark"?"text-amber-300":"text-slate-200"}>{offset!==0?(zh?"地标相邻帧 · 未单独标注轮姿":"Adjacent frame · no independent pose annotation"):observation?observation.note[ix]:mark==="wheel"?info(r):(zh?"过门回放":"Gate playback")}</span>
        <output className="font-mono text-xs text-slate-400">{zh?"原片":"Source"} {clock[i].toFixed(3)} s</output></p>
      {exact&&<PoseNote r={observation} zh={zh}/>}
      {mark==="wheel"&&offset===0&&r.apron!==undefined&&<p className="text-xs text-slate-400" data-testid="apron-time">{zh?"可见轮胎经过铺装路缘：":"Visible tyre passage on the apron: "}{r.apron?
        `${(r.apron.leave[0]-r.apron.enter[1]).toFixed(3)}–${(r.apron.leave[1]-r.apron.enter[0]).toFixed(3)} s`:(zh?"轮边模糊，不计时":"Blurred tyre edge; not timed")}</p>}
      {published ? (r.id==="B"?<p data-testid="position-warning" className="text-xs text-amber-200">{zh?"GPS 位置与地速不符：40.04–40.84 秒是传感器时钟，不是视频播放时间。本段按轮胎过线计时，不报逐帧车速。":"GPS position and speed disagree at 40.04–40.84 s on the sensor clock, not the video clock. Timing uses visible tyre crossings; frame speed is withheld."}</p>:<p className="text-xs text-slate-400">{zh?"公开节选只含画面和读帧记录，没有逐帧车速或 RPM。":"The published clip contains visual gate readings, not frame speed or RPM."}</p>):stations&&<FrameSensors run={r} time={clock[i]} zh={zh}/>}
    </div></div>;})}</div>
    <div className="flex flex-wrap gap-2">{stops.map(({m,label})=>
      <button key={m} aria-pressed={mark===m} className={btn+(mark===m?active:"")} disabled={!ready.every(Boolean)} onClick={()=>void move(m)}>
        {m==="wheel"?<Focus size={15}/>:<Flag size={15}/>} {label}</button>)}</div>
    <div className="flex flex-wrap gap-2">
      {stations && mark!=="moving"&&<div className="inline-flex items-center gap-1">
        {([-1,1] as const).map(s=><button key={s} className={btn} disabled={!canInspect(offset+s)} aria-label={s<0?(zh?"前一帧":"Previous frame"):(zh?"后一帧":"Next frame")} title={s<0?(zh?"前一帧":"Previous frame"):(zh?"后一帧":"Next frame")} onClick={()=>void inspectFrame(offset+s)}>
          {s<0?<ChevronLeft size={16}/>:<ChevronRight size={16}/>}</button>)}
        {offset!==0&&<button className={btn} disabled={phase==="seeking"} onClick={()=>void inspectFrame(0)}><RotateCcw size={15}/>{zh?"回地标帧":"Return to landmark"} ({offset>0?"+":""}{offset})</button>}
      </div>}
      {stations&&next>=0&&phase!=="seeking"&&<button className={btn} disabled={!ready.every(Boolean)} onClick={()=>void move(mark,true,false,stationMark(next))}><Play size={16}/>{zh?"播至下一门":"Play to next gate"}</button>}
      {(mark==="moving"||phase==="paused")&&<button className={btn} onClick={()=>void move("gate",true)}><RotateCcw size={16}/>{zh?"重播":"Replay"}</button>}
      <span className="self-center text-xs text-slate-400">{zh?"静音 · 原速，各自到门停止":"Silent · real time, each stops at its gate"}</span>
    </div>
    {err&&<p role="alert" className="text-amber-300">{zh?"片段无法完整播放，请重新加载画面。":"Clip playback was interrupted. Reload the players to try again."} <button type="button" className={btn} onClick={retry}><RotateCcw size={15}/>{zh?"重试":"Retry"}</button></p>}
    {mark==="wheel"&&offset===0&&<p className="border-l-2 border-cyan-400 pl-3 text-sm">{pack.landmark[ix]} · {!readable(a)||!readable(b)?
      (zh?"至少一侧轮边看不清，不比较谁更贴路缘。":"At least one tyre is unreadable; kerb proximity unresolved."):
      order[a.contact]===order[b.contact]?(zh?"两侧属于同一可见类别，不判距离。":"Same visible category; no distance ranking."):
      (zh?`${closer.id} 的前轮更靠路缘外侧。没有实测板宽，不能换算成距边缘多少厘米。`:`${closer.id}'s front tyre is nearer the outside edge of the kerb. Without a surveyed panel width this is not a clearance in centimetres.`)}</p>}
    {stations&&<CornerTiming a={a} b={b} stations={stations} zh={zh} ready={ready.every(Boolean)} jump={j=>void move(stationMark(j))}/>}
    <section className="space-y-2 border-t border-slate-700 pt-4"><h3 className="flex items-center gap-2 font-semibold"><Gauge size={18}/>{stations?(zh?"整圈背景 · 从起终点线起算":"Lap context · from the start line"):(zh?"优势到下一道门还在吗？":"Does the lead survive the next gate?")}</h3>
      <p data-testid="wheel-verdict" className="text-sm text-cyan-200">{conclusion}</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="text-slate-400"><tr>
        {[zh?"用时区间":"Elapsed time",a.id,b.id,zh?"多留一帧后":"One-frame check"].map((s,i)=><th key={i} className="py-2 pr-3">{s}</th>)}</tr></thead><tbody>
        {[[`${zh?"起线":"Start"} → ${pack.gates[0][ix]}`,gate],[`${pack.gates[0][ix]} → ${pack.gates[1][ix]}`,sector],[zh?"起线至下一道门（累计）":"Start to next gate (cumulative)",finish]].map(([name,result])=>{
          const r=result as typeof gate;return <tr key={String(name)} className="border-t border-slate-800"><th className="py-2 pr-3 font-normal">{String(name)}</th>
            <td className="pr-3 tabular-nums">{fmt(r.left)}</td><td className="pr-3 tabular-nums">{fmt(r.right)}</td>
            <td className="py-2">{r.leader?(zh?`${r.leader} 用时更短`:`${r.leader} shorter`):(zh?"分不出":"Unresolved")}</td></tr>;
        })}</tbody></table></div>
      <p className="text-xs text-slate-400">{zh?"范围来自人工读帧；判断领先时每道门再多留一帧。一次过弯不能证明某种开法更快。":"Ranges bracket the observed video frames. Each gate gets one extra frame before calling a lead. A single pass does not establish cause."}</p>
    </section>
  </div>;
}
