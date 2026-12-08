"use client";

import { useState } from "react";
import { Crop, Maximize } from "lucide-react";
import { publishedStillPair, stillObservation, type StillPhase } from "../lib/publishedCornerStills";
import type { PublishedCoachData, PublishedCoachSection } from "../lib/publishedCoach";

const phases = [["entry", "区段入口", "Section entry"], ["middle", "段中", "Mid-section"], ["exit", "区段出口", "Section exit"]] as const;
const button = (active: boolean) => `min-h-10 rounded border px-3 text-sm ${active ? "border-cyan-400 text-cyan-200" : "border-slate-600 text-slate-300"}`;
const reading = (v: number | null | undefined, digits: number) => typeof v === "number" && Number.isFinite(v) ? v.toFixed(digits) : "—";

export function PublishedCornerStills({ data, section, laps, zh }: {
  data: PublishedCoachData; section: PublishedCoachSection; laps: (number | undefined)[]; zh: boolean;
}) {
  const [phase, setPhase] = useState<StillPhase>(section.id === "sector_2" ? "exit" : section.id === "sector_1" ? "middle" : "entry");
  const [zoom, setZoom] = useState(true), [failed, setFailed] = useState<string[]>([]);
  const pair = publishedStillPair(data, section, laps, phase);
  const hasImages = pair && !pair.some(p => failed.includes(p.frame.src));
  const lap4 = pair?.find(p => p.row.lap === 4)?.row, lap5 = pair?.find(p => p.row.lap === 5)?.row;
  const combined = (row: typeof lap4) => row && Number.isFinite(row.elapsed_s) && typeof row.downstream_s === "number" && Number.isFinite(row.downstream_s)
    ? row.elapsed_s! + row.downstream_s : null;
  const t4 = combined(lap4), t5 = combined(lap5);
  const labels = phases.find(([p]) => p === phase)!;
  const useZh = zh ? 1 : 2;
  return <section className="space-y-3 border-y border-slate-700 py-5" aria-label={zh ? "轮边特写" : "Wheel-side stills"} data-testid="corner-stills">
    <header className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-semibold text-white">{zh ? "看轮边：两圈怎样用赛道？" : "Track use at the front wheel"}</h3>
      <span className="text-xs text-slate-400">{zh ? "公开车载原帧 · 人工配对 ±0.5 秒" : "Public onboard frames · manual pairing ±0.5 s"}</span>
    </header>
    {!pair ? <p className="text-sm text-amber-200">{zh ? "所选圈存在 GPS 提示或没有可比的同位置画面，不作走线判断。" : "GPS is flagged or matching frames are unavailable for this pair. No line comparison."}</p> : <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label={zh ? "截图位置" : "Frame position"}>
          {phases.map(p => <button key={p[0]} className={button(phase === p[0])} aria-pressed={phase === p[0]} onClick={() => setPhase(p[0])}>{p[useZh]}</button>)}
        </div>
        <button className={button(zoom) + " inline-flex items-center gap-2"} aria-pressed={zoom} onClick={() => setZoom(!zoom)}>{zoom ? <Maximize size={15}/> : <Crop size={15}/>} {zoom ? (zh ? "看全景" : "Show full frame") : (zh ? "看轮边特写" : "Zoom to wheel")}</button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-4">{pair.map(({ row, point, frame }) =>
        <figure key={frame.src} className="min-w-0">
          <div className="relative aspect-video overflow-hidden rounded bg-slate-900">
            {failed.includes(frame.src) ? <span className="absolute inset-0 grid place-items-center text-xs">{zh ? "截图不可用" : "Still unavailable"}</span> :
              /* Original JPEG: identical sensor crop on both sides; no independent reframing. */
              // eslint-disable-next-line @next/next/no-img-element
              <img src={frame.src} width={960} height={540} alt={`L${row.lap} · ${labels[useZh]} · ${zh ? "车载原帧" : "onboard frame"}`} onError={() => setFailed(old => [...old, frame.src])}
                className="h-full w-full origin-top-left" style={{ transform: zoom ? "scale(1.85) translate(-5%, -39%)" : undefined }} />}
          </div>
          <figcaption className="mt-2 flex flex-wrap items-baseline gap-x-3 text-xs text-slate-300 sm:text-sm"><strong className="text-white">L{row.lap}</strong>
            <span title={zh ? "共同门处的 AiM 速度" : "AiM speed at the gate"}>{reading(point.speed, 1)} km/h</span><span>{reading(point.rpm, 0)} RPM</span>
          </figcaption>
        </figure>)}</div>
      {hasImages && <p className="text-sm leading-6 text-cyan-100">{stillObservation(section.id, phase, pair.map(p => p.row.lap), zh)}</p>}
      <p className="text-sm leading-6"><strong>{zh ? "再看结果：" : "At the section exit: "}</strong>
        {pair.map(p => `L${p.row.lap} ${reading(p.exit.speed, 1)} km/h`).join(" / ")}{zh ? "；同一区段用时 " : "; section times "}{pair.map(p => `L${p.row.lap} ${reading(p.row.elapsed_s, 3)} s`).join(" / ")}{zh ? "。" : "."}</p>
      {hasImages && lap4 && lap5 && section.id === "sector_1" && phase === "middle" &&
        <p className="text-sm text-slate-200">{zh ? "L4 在路肩旁速度较高，到区段出口却是 L5 速度较高。并排回看这两处之间：两圈分别在哪里开始把车往外放？" : "L4 carries more speed beside the kerb, but L5 is faster at the section exit. Replay the stretch between: where does each kart begin to track out?"}</p>}
      {hasImages && lap4 && lap5 && section.id === "sector_2" && phase === "exit" &&
        <p className="text-sm text-slate-200">{zh ? "L5 看起来更贴线，却不是出口速度更高的那圈。切回入口：L4 在看到这条白线之前就已经更快。" : "L5 looks closer to the line but is not faster at the exit. Switch back to entry: L4 was already faster before reaching this white line."}
          {t4 !== null && t5 !== null && t5 > t4 && (zh ? ` 从共同入口计时，到下游门 L4 仍少用 ${(t5-t4).toFixed(3)} 秒（仅遥测）。` : ` From the common entry to the downstream gate, L4 still takes ${(t5-t4).toFixed(3)} s less (telemetry only).`)}</p>}
      <p className="text-xs leading-5 text-slate-400">{zh ? "按同一道空间门分别取两圈的帧；摘录入口不一定是转向起点。速度和 RPM 来自该门的 AiM 遥测。镜头未经几何标定，不能据此量出离路肩几厘米、转向角或转向比。" : "Each frame is selected at its own lap’s crossing of the same gate. Section entry need not be turn-in. Speed and RPM are AiM readings at the gate. The camera is uncalibrated: these frames do not measure clearance, steering angle or steering ratio."}</p>
    </>}
  </section>;
}
