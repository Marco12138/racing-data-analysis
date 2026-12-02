"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Focus } from "lucide-react";

// Read a paused, local frame only. The two cameras need independent crops.
export function GateWheelLoupe({ player, time, zh }: {
  player: RefObject<HTMLVideoElement | null>; time: number; zh: boolean;
}) {
  const frame = useRef<HTMLCanvasElement>(null), detail = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false), [loaded, setLoaded] = useState(false);
  const [point, setPoint] = useState<[number, number]>([.5, .5]);
  useEffect(() => {
    const v = player.current, c = frame.current;
    if (!open || !v || !c) return;
    function capture() {
      if (!v || !c || v.error || !v.paused || v.seeking || !v.videoWidth || v.readyState < 2 || Math.abs(v.currentTime-time) > .022) return;
      c.width = Math.min(960, v.videoWidth);
      c.height = Math.max(1, Math.round(c.width * v.videoHeight / v.videoWidth));
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, c.width, c.height);
      setLoaded(true);
    }
    capture();
    const events = ["loadeddata", "seeked", "pause", "timeupdate"];
    events.forEach(e => v.addEventListener(e, capture));
    return () => events.forEach(e => v.removeEventListener(e, capture));
  }, [open, player, time]);
  useEffect(() => {
    const c = frame.current, crop = detail.current;
    if (!open || !loaded || !c || !crop) return;
    const w = c.width/3, h = c.height/3;
    const x = Math.max(0, Math.min(c.width-w, point[0]*c.width-w/2));
    const y = Math.max(0, Math.min(c.height-h, point[1]*c.height-h/2));
    crop.width = c.width; crop.height = c.height;
    crop.getContext("2d")?.drawImage(c, x, y, w, h, 0, 0, crop.width, crop.height);
  }, [loaded, open, point]);
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  return <details className="text-sm" onToggle={e => {setOpen(e.currentTarget.open); if (!e.currentTarget.open) setLoaded(false);}}>
    <summary className="w-fit cursor-pointer py-2 text-cyan-200">{zh ? "查看轮边近景" : "Inspect the wheel close-up"}</summary>
    {open && <div className="space-y-2" data-testid="gate-loupe">
      {!loaded && <p role="status" className="text-xs text-amber-200">{zh ? "请回到这侧已标记的过门帧并暂停。" : "Return to this driver's marked crossing and pause."}</p>}
      <div hidden={!loaded}>
        <button type="button" className="relative block w-full cursor-crosshair overflow-hidden border border-slate-700"
          aria-label={zh ? "点选轮胎或路缘；可用方向键调整" : "Select tyre or kerb; adjust with the arrow keys"}
          onClick={e => {if (!e.detail) return; const r=e.currentTarget.getBoundingClientRect(); setPoint([clamp((e.clientX-r.left)/r.width),clamp((e.clientY-r.top)/r.height)]);}}
          onKeyDown={e => {const delta:Record<string,[number,number]>={ArrowUp:[0,-.02],ArrowDown:[0,.02],ArrowLeft:[-.02,0],ArrowRight:[.02,0]};
            const d=delta[e.key]; if(!d)return; e.preventDefault();setPoint(p=>[clamp(p[0]+d[0]),clamp(p[1]+d[1])]);}}>
          <canvas ref={frame} className="block h-auto w-full" aria-hidden="true" />
          <Focus size={22} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-yellow-300" style={{left:point[0]*100+"%",top:point[1]*100+"%"}}/>
        </button>
        <p className="my-1 text-xs text-slate-400">{zh ? "点选上图中的轮边 · 3 倍近景" : "Pick the wheel in the frame above · 3× crop"}</p>
        <canvas ref={detail} className="block h-auto w-full border border-slate-700" role="img" aria-label={zh ? "过门帧轮边放大画面" : "Magnified wheel at the gate"} />
      </div>
    </div>}
  </details>;
}
