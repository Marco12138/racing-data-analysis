"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {Flag, RotateCcw} from "lucide-react";
import {timeline,pointAt,type Point,type Span,type Frame} from "../lib/ghostLap";
import {observeVideoClock} from "../lib/videoFrameClock";

export type Pair={url:string;traces:[Point[],Point[]];spans:[Span,Span];labels:[string,string];source:string;poster?:string};
export function GhostPlayer({pair,zh}:{pair:Pair;zh:boolean}){
  const video=useRef<HTMLVideoElement>(null),canvas=useRef<HTMLCanvasElement>(null);
  const [t,setT]=useState(pair.spans[0].start),[error,setError]=useState(false),[decode,setDecode]=useState(false);
  const frames=useMemo(()=>timeline(pair.traces[0],pair.spans[0],pair.traces[1],pair.spans[1]),[pair]);
  const {start,end}=pair.spans[0],elapsed=t-start, length=end-start;
  const idx=Math.round(elapsed*30),frame=elapsed>=0&&t<=end?frames[idx]:undefined;
  const latest=useRef<Frame|undefined>(undefined);
  const renderer=useRef<{draw:(frame:Frame|undefined,w:number,h:number)=>void;dispose:()=>void}|null>(null);
  useEffect(()=>{latest.current=frame;const c=canvas.current;if(c)renderer.current?.draw(frame,c.clientWidth,c.clientHeight);},[frame]);
  useEffect(()=>{
    const c=canvas.current!,v=video.current!,ctl=new AbortController();
    const draw=()=>renderer.current?.draw(latest.current,c.clientWidth,c.clientHeight);
    const ro=new ResizeObserver(draw);ro.observe(c);
    import("../lib/ghostRenderer").then(m=>m.openGhostRenderer(c,ctl.signal)).then(r=>{
      if(ctl.signal.aborted){r.dispose();return;}renderer.current=r;draw();
    }).catch(()=>{if(!ctl.signal.aborted)setError(true);});
    const stop=observeVideoClock(v,({time_s})=>{setT(time_s);if(!v.paused&&time_s>=end){v.pause();v.currentTime=end;}});
    return ()=>{ctl.abort();ro.disconnect();stop();renderer.current?.dispose();renderer.current=null;};
  },[end]);
  const state=frame?.status??"gap", statuses=zh?{gap:"GPS 缺口或无配对样本",behind:"幽灵车在后方",near:"位置接近，暂不显示车身",outside:"不在前方视野",ahead:"幽灵车在前方"}:{gap:"GPS gap or no paired sample",behind:"Ghost behind",near:"Too close to place",outside:"Outside front view",ahead:"Ghost ahead"};
  return <section className="ghost-play">
    <div className="ghost-film">
      <video ref={video} src={pair.url} poster={pair.poster} playsInline controls preload="auto"
        onLoadedMetadata={e=>{e.currentTarget.currentTime=start;}}
        onPlay={e=>{if(e.currentTarget.currentTime<start||e.currentTarget.currentTime>=end-.02)e.currentTarget.currentTime=start;}}
        onError={()=>setDecode(true)} />
      <canvas ref={canvas} aria-hidden="true"/><span className="ghost-badge">{error?(zh?"3D 不可用":"3D unavailable"):statuses[state]}</span>
    </div>
    {decode&&<p role="alert">{zh?"视频无法解码，请使用可在本机播放的 MP4。":"Cannot decode video. Use a locally playable MP4."}</p>}
    <div className="ghost-tools"><button onClick={()=>{const v=video.current!;v.currentTime=start;void v.play().catch(()=>setDecode(true));}}><RotateCcw size={16}/>{zh?"从参照门重播":"Replay from gate"}</button>
      <label><Flag size={16}/><input aria-label={zh?"圈内进度":"Lap position"} type="range" min="0" max={length} step=".033" value={Math.max(0,Math.min(length,elapsed))} onChange={e=>{video.current!.currentTime=start+Number(e.target.value);}}/></label>
      <output>{Math.max(0,Math.min(length,elapsed)).toFixed(2)} / {length.toFixed(2)} s</output></div>
    <div className="ghost-readings">{pair.traces.map((tr,i)=>{
      const clock=pair.spans[i].start+elapsed;
      const p=elapsed>=0&&clock<=pair.spans[i].end?pointAt(tr,clock):null;
      return <div key={i}><b>{pair.labels[i]}</b><strong>{p?.speed?.toFixed(1)??"—"} <small>km/h</small></strong><span>{p?.rpm?.toFixed(0)??"—"} RPM</span></div>;})}</div>
    <p className="ghost-note">{pair.source} · {zh?"车模 50% · 镜头未标定，车距和车身姿态仅示意。":"50% ghost · Uncalibrated mount; placement and orientation are illustrative."}</p>
  </section>;
}
