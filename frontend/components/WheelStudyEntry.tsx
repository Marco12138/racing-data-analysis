"use client";

import Link from "next/link";
import { Film, Play } from "lucide-react";
import { useI18n } from "../lib/i18n";

export function WheelStudyEntry({ ownFootage = false }: { ownFootage?: boolean }) {
  const zh = useI18n().locale === "zh";
  return <aside data-testid="published-wheel-entry" className="flex flex-wrap items-center gap-x-5 gap-y-3 border-y border-slate-700 py-4">
    <picture className="shrink-0"><img src="/demo/wheel-v1/preview.jpg" width={144} height={81} alt="" className="aspect-video w-28 rounded object-cover sm:w-36" /></picture>
    <div className="min-w-0 flex-1">
      <p className="text-xs text-cyan-300">{zh ? "公开实拍 · 武汉末弯" : "Public onboards · Wuhan final corner"}</p>
      <h2 className="mt-1 font-semibold">{zh ? "三位车手，同一道路缘" : "Three drivers, one kerb"}</h2>
      <p className="mt-1 text-sm text-slate-400">{zh ? "对照前轮压过的位置，以及到下一道门的用时。" : "Compare where the front wheel passes and the time to the next gate."}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <Link href="/compare/sample" className="inline-flex min-h-11 items-center gap-2 rounded border border-cyan-400 px-3 text-sm text-cyan-200"><Play size={16} />{zh ? "播放公开样例" : "Play sample"}</Link>
      {ownFootage && <Link href="/video-coach#video-panel-comparison" className="inline-flex min-h-11 items-center gap-2 rounded border border-slate-600 px-3 text-sm"><Film size={16}/>{zh ? "只用两段车载开始" : "Start with two videos"}</Link>}
    </div>
  </aside>;
}
