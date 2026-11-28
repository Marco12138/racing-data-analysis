"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {Check,Flag,Layers,ScanLine,Film} from "lucide-react";
import {useI18n} from "../lib/i18n";
import {SiteNavigation} from "./SiteNavigation";
import {GhostPlayer,type Pair} from "./GhostPlayer";
import {extractGoproTelemetry,type GnssPositionPoint} from "../lib/gpmfTelemetry";
import {metric,poseAt,gateLaps,sameCourse,type Point} from "../lib/ghostLap";
import {checkReviewBoundaries} from "../lib/reviewBoundaryVisual";

function useMovie(file:File|null){
  const [movie,setMovie]=useState<{file:File;url:string;points:GnssPositionPoint[];status:"reading"|"ready"|"nogps";duration:number}|null>(null);
  useEffect(()=>{
    if(!file)return;
    const url=URL.createObjectURL(file),ctl=new AbortController();
    extractGoproTelemetry(file,{signal:ctl.signal,includeGpsPositions:true}).then(r=>{
      const points=r.video_positions??[];
      if(!ctl.signal.aborted)setMovie({file,url,points,status:points.some(p=>p.fix>=3)?"ready":"nogps",duration:r.summary.duration_s});
    }).catch(()=>{if(!ctl.signal.aborted)setMovie({file,url,points:[],status:"nogps",duration:0});});
    return ()=>{ctl.abort();URL.revokeObjectURL(url);};
  },[file]);
  return movie?.file===file?movie:null;
}
type Boundary=Awaited<ReturnType<typeof checkReviewBoundaries>>;
function LocalPair({zh}:{zh:boolean}){
  const [file,setFile]=useState<File|null>(null);
  const a=useMovie(file);
  const preview=useRef<HTMLVideoElement>(null);
  const [anchor,setAnchor]=useState<number|null>(null),[ia,setIa]=useState(0),[ib,setIb]=useState(1);
  const [check,setCheck]=useState<Boundary|null>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[confirmed,setConfirmed]=useState(false);
  const task=useRef<AbortController|null>(null);
  function clear(){task.current?.abort();setCheck(null);setBusy(false);setFailed(false);setConfirmed(false);}
  useEffect(()=>()=>task.current?.abort(),[]);
  const track=useMemo(()=>{const origin=a?.points.find(p=>p.fix>=3);return a&&origin?metric(a.points,origin):null;},[a]);
  const gate=useMemo(()=>track&&anchor!==null?poseAt(track,anchor):null,[track,anchor]);
  const passes=useMemo(()=>gate&&track?gateLaps(track,gate):[],[track,gate]);
  const sa=passes[ia],sb=passes[ib],duplicate=!!sa&&!!sb&&ia===ib;
  const consistent=useMemo(()=>!!(track&&sa&&sb&&!duplicate&&sameCourse(track,sa,track,sb)),[track,sa,sb,duplicate]);
  const pair=useMemo(():Pair|null=>!confirmed||!consistent||!track||!a?null:{
    url:a.url,traces:[track,track],spans:[sa,sb],labels:zh?["A · 水箱视角","B · 幽灵车"]:["A · Onboard","B · Ghost"],
    source:zh?"GoPro GPS · 无 AiM RPM · 人工标记 ±0.5 秒，未验证整段同步":"GoPro GPS · No AiM RPM · Manual mark ±0.5 s, full sync unverified"
  },[a,consistent,confirmed,sa,sb,track,zh]);
  const tr=(cn:string,en:string)=>zh?cn:en;
  async function verify(){
    if(!a||!sa||!sb||!consistent)return;
    clear();const ctl=new AbortController();task.current=ctl;setBusy(true);
    try{const result=await checkReviewBoundaries({url:a.url,start:sa.start,end:sa.end},
      {url:a.url,start:sb.start,end:sb.end,duration:a.duration},ctl.signal);
      if(!ctl.signal.aborted)setCheck(result);
    }catch{if(!ctl.signal.aborted)setFailed(true);}finally{if(!ctl.signal.aborted)setBusy(false);}
  }
  const pick=(f:File|null)=>{clear();setAnchor(null);setIa(0);setIb(1);setFile(f);};
  function markGate(){
    if(!track||!preview.current)return;
    clear();const t=preview.current.currentTime;setAnchor(t);
    const g=poseAt(track,t);if(!g)return;
    const opts=gateLaps(track,g),idx=Math.max(0,opts.findIndex(s=>Math.abs(s.start-t)<=.5));
    setIa(idx);
    const order=opts.map((_,j)=>(idx+j+1)%opts.length);
    setIb(order.find(j=>j!==idx&&sameCourse(track,opts[idx],track,opts[j]))??order[0]??0);
  }
  return <section className="ghost-local">
    <div className="ghost-files"><label>{tr("同一节车载录像","Session recording")}
      <input type="file" accept="video/*,.mov,.mp4" onChange={e=>pick(e.target.files?.[0]??null)}/></label></div>
    {a&&<><video key={a.url} className="ghost-source" ref={preview} src={a.url} playsInline controls preload="metadata"/>
      <button disabled={!track||a.status!=="ready"} onClick={markGate}><Flag size={16}/>{tr("用当前帧设置起终点参照物","Mark start/finish at this frame")}</button></>}
    {(file&&!a)&&<p role="status">{tr("正在本机读取 GPS…","Reading GPS on device…")}</p>}
    {(a?.status==="nogps")&&<p role="status">{tr("未读到可用的 GoPro GPS，无法定位车影。请选带 GPS 的原片；仅画面相似不能确定车距。","No usable GoPro GPS. Choose an original with GPS; appearance alone cannot establish position.")}</p>}
    {anchor!==null&&<><h2>{tr("同向经过这处参照物的完整圈","Complete laps through this gate")}</h2>
      <p>{tr("人工参照帧","Manual reference")} {anchor.toFixed(2)} s ±0.5 s</p>
      <div className="ghost-files">{[passes,passes].map((list,i)=><label key={i}>{i?tr("B · 幽灵圈","B · Ghost lap"):tr("A · 画面圈","A · Onboard lap")}
        <select disabled={!list.length} value={i?ib:ia} onChange={e=>{clear();(i?setIb:setIa)(Number(e.target.value));}}>
          {!list.length&&<option>{tr("未找到完整圈","No complete lap")}</option>}
          {list.map((s,j)=><option key={s.start} value={j}>#{j+1} · {s.start.toFixed(2)} → {s.end.toFixed(2)} s · {(s.end-s.start).toFixed(3)} s</option>)}</select></label>)}</div>
      {!consistent&&<p role="status">{duplicate?tr("请选择两次不同的经过。","Select two different passes."):tr("无法核对同赛道、同方向或 GPS 覆盖。不会投影车影。","Course, direction or GPS coverage not established. Ghost disabled.")}</p>}
      <button disabled={!consistent||busy} onClick={verify}><ScanLine size={16}/>{busy?tr("核对中…","Checking…"):tr("核对起点和终点画面","Check start and finish frames")}</button>
    </>}
    {failed&&<p role="alert">{tr("无法读取参照帧。本次未建立配对。","Cannot decode gate frames; pair not established.")}</p>}
    {check&&<><div className="ghost-stills">{[0,1].map(i=><div key={i}><b>{i?tr("终点","Finish"):tr("起点","Start")}</b>
      {[check.reference[i],check.target[i]].map((f,j)=><figure key={j}>
        {/* Local-only decoded data URL. It must never be proxied to an image optimizer. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt={tr("门线核对帧","Gate frame")} src={f.url}/><figcaption>{j?"B":"A"} · {f.time.toFixed(2)} s</figcaption></figure>)}</div>)}</div>
      <p>{tr("起点序列","Start sequence")}: {check.start.status==="candidate"?tr("候选吻合","Candidate match"):tr("待人工核对","Check visually")} · {tr("终点","Finish")}: {check.endpoint.every(n=>n!==null&&n>=.72)?tr("画面相似","Similar frames"):tr("待人工核对","Check visually")}</p>
      <button aria-pressed={confirmed} onClick={()=>setConfirmed(v=>!v)}><Check size={16}/>{confirmed?tr("撤销本次配对","Undo pairing"):tr("我已核对，两圈经过同一起终点","I verified the same gate in both laps")}</button></>}
    {pair&&<GhostPlayer key={pair.url+sa.start+":"+sb.start} pair={pair} zh={zh}/>}
  </section>;
}
function Sample({zh}:{zh:boolean}){
  const [data,setData]=useState<{traces:[Point[],Point[]];url:string;duration:number;manualUncertainty:number}|null>(null),[err,setErr]=useState(false);
  useEffect(()=>{const c=new AbortController();fetch("/ghost/s1.json",{signal:c.signal}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(setData).catch(()=>{if(!c.signal.aborted)setErr(true);});return ()=>c.abort();},[]);
  const pair=useMemo(():Pair|null=>!data?null:{url:data.url,poster:"/demo/video/sector-1-lap-4.jpg",traces:data.traces,spans:[{start:0,end:data.duration},{start:0,end:data.duration}],
    labels:zh?["L4 · 水箱视角","L5 · 幽灵车"]:["L4 · Onboard","L5 · Ghost"],source:zh?"AiM · 已公开的 S1 五秒节选 · 原人工锚点 ±0.5 秒":"AiM · Published five-second S1 excerpt · Manual anchor ±0.5 s"},[data,zh]);
  return pair?<GhostPlayer pair={pair} zh={zh}/>:<p>{err?(zh?"样例加载失败":"Sample unavailable"):(zh?"载入 S1…":"Loading S1…")}</p>;
}
export function GhostLapWorkspace(){
  const zh=useI18n().locale==="zh",[mode,setMode]=useState(0);
  return <><SiteNavigation/><main className="ghost-page"><header><p>VIDEO LAB / GHOST LAP</p><h1><Layers size={26}/>{zh?"幽灵车单圈分析":"Ghost lap analysis"}</h1></header>
    <div className="ghost-modes" role="group" aria-label={zh?"素材来源":"Source mode"}>{(zh?["武汉 S1 样例","同一节 · 两圈"]:["Wuhan S1 sample","Same session"]).map((s,i)=><button aria-pressed={mode===i} key={s} onClick={()=>setMode(i)}>{i===0?<Film size={16}/>:<Flag size={16}/>} {s}</button>)}</div>
    {mode===0?<Sample zh={zh}/>:<LocalPair zh={zh}/>}</main></>;
}
