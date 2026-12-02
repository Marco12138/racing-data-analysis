export const maxGates = 24;
export const markUncertainty = 0.5;
export type Driver = 0 | 1;
export const evidenceOptions = {
  wheel: ["unknown", "gap", "edge", "beyond"],
  orientation: ["unknown", "toward", "along", "away"],
  lighting: ["unknown", "clear", "dark", "glare"],
  occlusion: ["unknown", "none", "partial", "hidden"],
} as const;
export type Evidence = { [K in keyof typeof evidenceOptions]: (typeof evidenceOptions)[K][number] };
export type Mark = { time: number; uncertainty: typeof markUncertainty; evidence: Evidence };
export type Gate = { name: string; marks: [Mark | null, Mark | null] };

export function gateName(input: string, gates: Gate[]) {
  const name = input.trim();
  return name && name.length <= 80 && gates.length < maxGates &&
    !gates.some(g => g.name.toLowerCase() === name.toLowerCase()) ? name : null;
}

export function manualMark(time: number, duration: number): Mark | null {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(time) || time < 0 || time > duration) return null;
  return { time, uncertainty: markUncertainty, evidence: { wheel: "unknown", orientation: "unknown", lighting: "unknown", occlusion: "unknown" } };
}

export function sectionReading(from: Gate, to: Gate, side: Driver) {
  const start = from.marks[side], end = to.marks[side];
  if (!start || !end) return { status: "missing" } as const;
  if (end.time <= start.time) return { status: "order" } as const;
  return { status: "ok", seconds: end.time - start.time, uncertainty: start.uncertainty + end.uncertainty } as const;
}

export function compareSection(from: Gate, to: Gate) {
  const a = sectionReading(from, to, 0), b = sectionReading(from, to, 1);
  if (a.status !== "ok" || b.status !== "ok") return { a, b, difference: null };
  // Conservative endpoint bounds: no independence or frame-precision assumption.
  const seconds = b.seconds - a.seconds, uncertainty = a.uncertainty + b.uncertainty;
  // A displayed bound touching zero is unresolved, including floating-point roundoff.
  const unresolved = Number(Math.abs(seconds).toFixed(2)) <= uncertainty;
  return { a, b, difference: { seconds, uncertainty, unresolved, shorter: unresolved ? null : seconds > 0 ? "A" : "B" } };
}

export function cumulativeReading(start: Gate, middle: Gate, finish: Gate) {
  const atMiddle = compareSection(start, middle), atFinish = compareSection(start, finish);
  const ordered = ([0, 1] as const).every(side => sectionReading(middle, finish, side).status === "ok");
  return { atMiddle, atFinish, comparable: !!atMiddle.difference && !!atFinish.difference && ordered };
}

export const notebookKey = (pair: string) => `racing-driver-gates:v1:${pair}`;

/** Reject the whole saved sequence rather than silently joining gates across a damaged row. */
export function restoreNotebook(raw: string, pair: string, durations: [number, number]): Gate[] | null {
  if (!pair || raw.length > 65536 || !durations.every(d => Number.isFinite(d) && d > 0)) return null;
  try {
    const saved = JSON.parse(raw);
    if (saved?.version !== 1 || saved.pair !== pair || !Array.isArray(saved.gates) || saved.gates.length > maxGates) return null;
    const gates: Gate[] = [];
    for (const g of saved.gates) {
      if (typeof g?.name !== "string" || gateName(g.name, gates) !== g.name || !Array.isArray(g.marks) || g.marks.length !== 2) return null;
      const marks: Gate["marks"] = [null, null];
      for (const side of [0, 1] as const) {
        const m = g.marks[side];
        if (m === null) continue;
        const mark = manualMark(m?.time, durations[side]);
        if (!mark || m.uncertainty !== markUncertainty) return null;
        for (const key of Object.keys(evidenceOptions) as (keyof Evidence)[]) {
          const v = m.evidence?.[key];
          if (!(evidenceOptions[key] as readonly string[]).includes(v)) return null;
          Object.assign(mark.evidence, { [key]: v });
        }
        if (mark.evidence.occlusion === "hidden" && mark.evidence.wheel !== "unknown") return null;
        marks[side] = mark;
      }
      gates.push({ name: g.name, marks });
    }
    return gates;
  } catch { return null; }
}
