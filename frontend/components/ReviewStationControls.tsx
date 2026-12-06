"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Crosshair, Play, RotateCcw } from "lucide-react";
import type { GateKind, GatePlan } from "../lib/recommendedGates";
import type { ReviewPlaybackTarget } from "../lib/reviewPlayback";
import { useI18n } from "../lib/i18n";
import { ReviewPauseButton } from "./ReviewPauseButton";

export type StopOverride = RefObject<[number,number] | null>;
const btn="inline-flex min-h-10 items-center gap-2 rounded border border-slate-600 px-3 text-sm disabled:opacity-40";
const names:Record<GateKind,[string,string]>={
  entry:["本弯入口","Corner entry"],middle:["弯中","Mid-corner"],exit:["本弯出口","Corner exit"],
  after:["出口后","After exit"],nextEntry:["下一弯入口","Next entry"],nextExit:["下一弯出口","Next exit"],
};
const sectionNames={entry:["区段起点","Section start"],middle:["区段中部","Mid-section"],exit:["区段终点","Section end"]};

async function atFrame(v:HTMLVideoElement,t:number,signal:AbortSignal){
  const ready=(event:string,ok:()=>boolean)=>new Promise<void>((res,rej)=>{
    if(signal.aborted)return rej();if(ok())return res();
    const clean=()=>{clearTimeout(timer);v.removeEventListener(event,check);v.removeEventListener("error",fail);signal.removeEventListener("abort",fail);};
    const check=()=>{if(ok()){clean();res();}},fail=()=>{clean();rej();},timer=setTimeout(fail,8000);
    v.addEventListener(event,check);v.addEventListener("error",fail);signal.addEventListener("abort",fail,{once:true});
  });
  await ready("loadedmetadata",()=>v.readyState>=1);signal.throwIfAborted();
  if(t<0||!Number.isFinite(t)||!Number.isFinite(v.duration)||t>v.duration)throw Error("outside");
  if(Math.abs(v.currentTime-t)>.001)v.currentTime=t;
  await ready("seeked",()=>!v.seeking&&Math.abs(v.currentTime-t)<.045);
  await ready("loadeddata",()=>v.readyState>=2);
}

export function ReviewStationControls({plan,getTargets,stop:stopRef,onError,onScope}:{
  plan:GatePlan;getTargets:()=>ReviewPlaybackTarget[];stop:StopOverride;onError:()=>void;onScope:(active:boolean)=>void;
}){
  const zh=useI18n().locale==="zh",lang=zh?0:1;
  const [selection,setSelection]=useState<{plan:GatePlan;index:number|null}|null>(null);
  const [pending,setPending]=useState<GatePlan|null>(null);
  const index=selection?.plan===plan?selection.index:null,busy=pending===plan;
  const lastPlayers=useRef<(HTMLVideoElement|null)[]>([]);
  const job=useRef<AbortController|null>(null),{stations}=plan;
  useEffect(()=>()=>{job.current?.abort();lastPlayers.current.forEach(v=>v?.pause());stopRef.current=null;onScope(false);},[stopRef,plan,onScope]);
  const gate=index===null?null:stations[index],last=stations.at(-1)!;
  const label=(kind:GateKind)=>plan.type==="section"&&kind in sectionNames?sectionNames[kind as keyof typeof sectionNames][lang]:
    plan.type==="complex"&&["entry","middle","exit"].includes(kind)?({entry:["弯组入口","Group entry"],middle:["弯组中部","Mid-group"],exit:["弯组出口","Group exit"]} as const)[kind as "entry"|"middle"|"exit"][lang]:names[kind][lang];
  const targets=()=>getTargets().map((t,i)=>gate?{...t,start:gate.times[i],end:last.times[i]}:t);
  async function position(selected:number|null,play:boolean){
    job.current?.abort();const tx=new AbortController();job.current=tx;setPending(plan);setSelection({plan,index:selected});
    const pair=getTargets(),g=selected===null?null:stations[selected];stopRef.current=g?last.times:null;onScope(!!g);
    const v=pair.map(t=>t.video);lastPlayers.current=v;v.forEach(el=>el?.pause());
    try{
      if(!v[0]||!v[1])throw Error("missing video");
      await Promise.all(pair.map((t,i)=>atFrame(v[i]!,g?g.times[i]:t.start,tx.signal)));tx.signal.throwIfAborted();
      if(play){v.forEach(el=>{el!.playbackRate=1;});await Promise.all(v.map(el=>el!.play()));}
    }catch{if(!tx.signal.aborted){v.forEach(el=>el?.pause());onError();}}
    finally{if(!tx.signal.aborted)setPending(null);}
  }
  return <div className="w-full space-y-2" data-testid="review-stations" data-model={plan.type}>
    <div className="flex flex-wrap items-center gap-2"><button className={btn} disabled={busy||gate===last} onClick={()=>void position(index,true)}>
      <Play size={16}/>{gate?(zh?"从此位置原速回放":"Replay from here at 1×"):(zh?"共同入口并排重播":"Replay from common entry")}</button>
      <ReviewPauseButton className={btn} getTargets={()=>busy?[]:targets()} onError={onError}/>
      {gate&&<button className={btn} title={zh?"返回原推荐区段":"Return to original section"} onClick={()=>void position(null,false)}><RotateCcw size={16}/>{zh?"原区段":"Original section"}</button>}</div>
    <div role="group" aria-label={zh?"同位置定格":"Freeze at shared position"} className="flex flex-wrap gap-2">
      {(Object.keys(names) as GateKind[]).map(kind=>{const i=stations.findIndex(s=>s.kind===kind);
        return <button key={kind} className={btn+" aria-pressed:border-cyan-400 aria-pressed:text-cyan-200"} data-gate={kind} disabled={i<0}
          aria-pressed={i>=0&&index===i} title={i<0?(zh?"两圈没有共同可播放的可靠位置":"No verified position in both videos"):undefined}
          onClick={()=>void position(i,false)}>{label(kind)}</button>;})}</div>
    <label className="flex flex-wrap items-center gap-2 text-sm"><Crosshair size={16}/>{zh?"同一位置定格":"Freeze at shared position"}
      <input className="min-w-24 flex-1 accent-cyan-400" type="range" min="0" max={stations.length-1} value={index??0}
        onChange={e=>void position(Number(e.target.value),false)} onPointerUp={e=>{if(index===null)void position(Number(e.currentTarget.value),false);}}/>
      <output className="w-20 text-end font-mono">{gate?"+"+gate.metres.toFixed(1)+" m":"—"}</output></label>
    <p className="text-xs text-slate-400">{plan.type==="section"?(zh?"本段只有共同区段门，不能把区段首尾当成弯道首尾。":"Only section gates are verified, not the corner boundaries."):
      (zh?"按 GPS 轨迹划分；灰色位置未被两圈画面共同覆盖或未通过位置核对。":"Based on GPS geometry. Disabled gates lack shared footage or a reliable crossing.")}
      {zh?" 两侧按各自过门时刻定格；原速播放不逐帧拉齐。":" Each side freezes at its own crossing; playback is not time-warped."}</p>
  </div>;
}
