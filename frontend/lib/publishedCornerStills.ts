import index from "./publishedStillIndex.json";
import type { PublishedCoachData, PublishedCoachSection } from "./publishedCoach";

export type StillPhase = "entry" | "middle" | "exit";

export function publishedStillPair(data: PublishedCoachData, section: PublishedCoachSection,
  laps: readonly (number | undefined)[], phase: StillPhase) {
  if (data.evidence.source_sha256 !== index.source || laps.length !== 2 || laps[0] === laps[1]) return null;
  const pair = laps.map(lap => {
    const row = section.result.laps.find(r => r.lap === lap);
    const clip = data.review.clips.find(c => c.lap === lap && c.sector_id === section.id);
    const profile = row?.spatial_profile;
    if (!row || !clip || !row.quality.analysis_eligible || row.registration?.status !== "accepted" ||
        row.status !== "candidate" || clip.gps_warning || section.gps_flagged_laps.includes(row.lap) ||
        profile?.status !== "available" || profile.method !== "shared_directed_spatial_gates") return null;
    const frame = index.frames.find(f => f.sector === section.id && f.lap === lap && f.phase === phase && f.clip === clip.url);
    const point = frame && profile.points[frame.index];
    if (!frame || !point || !Number.isFinite(point.distance_m) || Math.abs(point.distance_m - frame.metres) > .0001 ||
        !Number.isFinite(point.session_time_s) || Math.abs(point.session_time_s - clip.telemetry_start_s - frame.pts) > 1/60 + .00001) return null;
    return { frame, point, row, exit: profile.points[profile.points.length - 1] };
  });
  const [a, b] = pair;
  return a && b && Math.abs(a.point.distance_m - b.point.distance_m) < .0001 ? [a, b] as const : null;
}

// Editorial observations refer only to the published excerpts, not a detector or driver labels.
export function stillObservation(sector: string, phase: StillPhase, laps: number[], zh: boolean) {
  const pair45 = laps.includes(4) && laps.includes(5);
  if (sector === "sector_2" && phase === "exit")
    return pair45 ? (zh ? "看左前轮和草边白线之间的沥青：L5 画面里这条缝更窄；L4 留出的空隙更大。" : "Look at the strip of asphalt between the left front tyre and the white line. It looks narrower in L5 than in L4.")
      : (zh ? "沿草边的白线看向左前轮，比较两张画面里轮边露出的沥青。" : "Follow the white line beside the grass and compare the asphalt visible beside each left front tyre.");
  if (sector === "sector_1" && phase === "middle" && pair45)
    return zh ? "红白路肩转向左侧。在这两帧里，L4 的左前轮看起来比 L5 更贴近路肩外沿。" : "The red-and-white kerb bends left. In these frames L4’s left front tyre appears closer to its edge than L5’s.";
  if ((sector === "sector_3" && phase === "entry") || (sector === "sector_2" && phase === "middle"))
    return zh ? "两圈都能看到左前轮和红白路肩。先看轮胎旁还露出多少沥青，再对照此处的速度。" : "Both views show the left front tyre beside the red-and-white kerb. Compare the visible strip of asphalt, then the speed at this gate.";
  if (sector === "sector_3" && phase === "middle")
    return zh ? "看左前轮外侧的白线，再切到出口：这一处带出的速度，到下一处还在吗？" : "Look at the white line beside the left front tyre, then switch to the exit: does the speed difference persist?";
  return zh ? "这两帧里缺少清晰可比的轮边标记。保留全景作位置参考，不判断哪一圈更贴边或入弯角更大。" : "There is no clear wheel-side marker to compare in these frames. Use the wide view for context; neither track usage nor entry angle can be ranked here.";
}
