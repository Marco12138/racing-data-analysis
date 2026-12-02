"use client";

import { useState, type RefObject } from "react";
import { Flag, FolderOpen, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { GateWheelLoupe } from "./GateWheelLoupe";
import { useI18n } from "../lib/i18n";
import { leadChange } from "../lib/wheelStudy";
import { compareSection, cumulativeReading, evidenceOptions, gateName, manualMark, maxGates, notebookKey, restoreNotebook,
  type Driver, type Evidence, type Gate, type Mark } from "../lib/driverGateNotebook";

const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded border border-slate-600 px-3 py-2 text-sm text-slate-200 disabled:opacity-40";
const input = "mt-1 min-h-10 w-full min-w-0 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-white";
const drivers = [0, 1] as const;
const fields: (keyof Evidence)[] = ["wheel", "orientation", "lighting", "occlusion"];
const words = {
  wheel: ["轮胎相对赛道边缘", "Tyre relative to track edge"], orientation: ["画面中车头相对边缘的朝向", "Apparent nose direction relative to edge"],
  lighting: ["光照", "Lighting"], occlusion: ["轮胎遮挡", "Tyre occlusion"], unknown: ["未判定", "Undetermined"],
  gap: ["可见间隙", "Visible gap"], edge: ["与边缘重叠", "Overlaps edge"], beyond: ["越过边缘", "Beyond edge"],
  toward: ["朝向边缘", "Toward edge"], along: ["大致沿边缘", "Roughly along edge"], away: ["背离边缘", "Away from edge"],
  clear: ["光照清晰", "Well lit"], dark: ["暗光", "Low light"], glare: ["眩光", "Glare"],
  none: ["未见遮挡", "No visible obstruction"], partial: ["部分遮挡", "Partly obscured"], hidden: ["完全遮挡", "Fully obscured"],
};
type Player = RefObject<HTMLVideoElement | null>;
type Props = {
  pairKey: string; players: [Player, Player]; durations: [number, number]; labels: string[];
  onSeek: (side: Driver, time: number) => void;
};

function GateSide({ player, duration, label, mark, onMark, onSeek, zh }: {
  player: Player; duration: number; label: string; mark: Mark | null; onMark: (mark: Mark | null) => void;
  onSeek: (time: number) => void; zh: boolean;
}) {
  const [error, setError] = useState<"frame" | "return" | null>(null);
  const ix = zh ? 0 : 1;
  function pausedMark() {
    const v = player.current;
    return v && !v.error && v.paused && !v.seeking && v.readyState >= 2 && v.videoWidth > 0 ? manualMark(v.currentTime, duration) : null;
  }
  function capture() {
    const next = pausedMark();
    if (!next) { setError("frame"); return; }
    setError(null);
    if (mark?.time !== next.time) onMark(next);
  }
  function annotate(field: keyof Evidence, value: string) {
    const frame = pausedMark();
    if (!frame || !mark || Math.abs(frame.time - mark.time) > .001) { setError("return"); return; }
    const evidence = { ...mark.evidence, [field]: value };
    if (evidence.occlusion === "hidden") evidence.wheel = "unknown";
    setError(null); onMark({ ...mark, evidence });
  }
  return <fieldset className="min-w-0 space-y-2">
    <legend className="max-w-full break-words text-sm font-semibold text-white">{label}</legend>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={duration <= 0} onClick={capture}><Flag size={15}/>{mark
        ? (zh ? "重标当前帧" : "Replace with current frame") : (zh ? "标记当前帧过门" : "Mark crossing at current frame")}</button>
      {mark && <>
        <button type="button" className={button} disabled={duration <= 0} title={zh ? "回到过门帧" : "Return to crossing frame"}
          onClick={() => { setError(null); onSeek(mark.time); }}><RotateCcw size={14}/><span className="tabular-nums">{mark.time.toFixed(2)} s ±0.5 s</span></button>
        <button type="button" className={button} title={zh ? "清除此侧标记" : "Clear this mark"} aria-label={zh ? "清除此侧标记" : "Clear this mark"}
          onClick={() => { setError(null); onMark(null); }}><Trash2 size={14}/></button>
      </>}
    </div>
    {error && <p role="alert" className="text-xs text-amber-200">{error === "frame"
      ? (zh ? "请暂停此侧视频，等过门画面显示后再标记。" : "Pause this player and wait for its crossing frame before marking.")
      : (zh ? "请先回到此侧过门帧，再记录观察。" : "Return to this driver's paused crossing frame before editing observations.")}</p>}
    {mark && <div className="grid gap-2 sm:grid-cols-2">{fields.map(field => <label key={field} className="min-w-0 text-xs text-slate-400">{words[field][ix]}
      <select className={input} value={mark.evidence[field]} disabled={duration <= 0 || (field === "wheel" && mark.evidence.occlusion === "hidden")}
        onChange={e => annotate(field, e.target.value)}>{evidenceOptions[field].map(v => <option key={v} value={v}>{words[v][ix]}</option>)}</select>
    </label>)}</div>}
    {mark && <GateWheelLoupe key={mark.time} player={player} time={mark.time} zh={zh}/>}
  </fieldset>;
}

type Timing = ReturnType<typeof compareSection>;
function TimingTable({ caption, rows, labels, zh }: {
  caption: string; rows: { from: Gate; to: Gate; reading: Timing }[]; labels: string[]; zh: boolean;
}) {
  const sectionTime = (r: Timing["a"]) => r.status === "ok" ? r.seconds.toFixed(2) + " ±" + r.uncertainty.toFixed(1) + " s"
    : r.status === "order" ? (zh ? "过门顺序有误" : "Check crossing order") : (zh ? "缺少标记" : "Missing mark");
  return <div className="overflow-x-auto"><table className="w-full text-left text-sm">
    <caption className="pb-1 text-left text-xs text-slate-400">{caption}</caption>
    <thead className="text-slate-400"><tr>{[zh ? "路段" : "Section", ...labels, zh ? "用时差 B − A" : "Time difference B − A"].map((s, i) =>
      <th key={i} scope="col" className="break-words py-2 pr-3">{s}</th>)}</tr></thead>
    <tbody>{rows.map(({ from, to, reading: { a, b, difference } }) =>
      <tr key={to.name} className="border-t border-slate-800 align-top"><th scope="row" className="break-words py-2 pr-3 font-normal">{from.name} → {to.name}</th>
        {[a, b].map((r, j) => <td key={j} className="py-2 pr-3 tabular-nums">{sectionTime(r)}</td>)}
        <td className="py-2 tabular-nums">{difference ? <>
          {difference.seconds > 0 ? "+" : ""}{difference.seconds.toFixed(2)} ±{difference.uncertainty.toFixed(1)} s
          <span className="block text-xs text-slate-400">{difference.unresolved ? (zh ? "误差内无法区分" : "Unresolved within uncertainty")
            : difference.shorter + (zh ? " 此段用时较短" : " shorter on this section")}</span>
        </> : (zh ? "不可比" : "Not comparable")}</td></tr>)}</tbody>
  </table></div>;
}

function CumulativeReview({ gates, labels, zh }: { gates: Gate[]; labels: string[]; zh: boolean }) {
  const [choice, setChoice] = useState("");
  const options = gates.slice(1, -1), start = gates[0], finish = gates[gates.length - 1];
  const middle = options.find(g => g.name === choice) ?? options[0];
  const { atMiddle, atFinish, comparable } = cumulativeReading(start, middle, finish);
  const first = atMiddle.difference?.shorter ?? null, last = atFinish.difference?.shorter ?? null;
  const change = comparable ? leadChange(first, last) : "incomplete";
  const verdict = {
    incomplete: ["缺少标记或通过顺序有误，不能判断优势是否仍在。", "Marks are missing or out of order; retention cannot be assessed."],
    unclear: ["两道门的累计用时差都在误差内，无法分出先后。", "Neither gate resolves a cumulative advantage."],
    onlyAtNext: ["中间门无法区分；到末门才分出 " + last + " 累计用时较短。", "Unresolved at the middle gate; only at the final gate is " + last + " measurably shorter."],
    lostEvidence: [first + " 在中间门累计用时较短；末门误差内无法确认优势仍在。", first + " was shorter at the middle gate; the final gate cannot confirm that advantage."],
    retained: [first + " 在中间门和末门的累计用时都较短。", first + " had the shorter cumulative time at both gates."],
    reversed: ["中间门是 " + first + " 累计用时较短，到末门变为 " + last + "。", "The shorter cumulative time changed from " + first + " at the middle gate to " + last + " at the final gate."],
  }[change];
  return <div className="space-y-2 border-t border-slate-800 pt-3">
    {options.length > 1 && <label className="block max-w-sm text-xs text-slate-400">{zh ? "累计比较的中间门" : "Middle gate for cumulative comparison"}
      <select className={input} value={middle.name} onChange={e => setChoice(e.target.value)}>{options.map(g => <option key={g.name}>{g.name}</option>)}</select></label>}
    <TimingTable caption={zh ? "累计用时：同一起门直接计至中间门、末门" : "Cumulative time: same start to middle and final gates"} labels={labels} zh={zh}
      rows={[{ from: start, to: middle, reading: atMiddle }, { from: start, to: finish, reading: atFinish }]}/>
    <p className="text-sm text-cyan-200">{verdict[zh ? 0 : 1]}</p>
  </div>;
}

export function DriverGateNotebook({ pairKey, players, durations, labels, onSeek }: Props) {
  const zh = useI18n().locale === "zh";
  const [gates, setGates] = useState<Gate[]>([]), [selected, select] = useState(0), [name, setName] = useState("");
  const [invalidName, setInvalidName] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState<"saved" | "restored" | "empty" | "invalid" | "storage" | null>(null);
  const gate = gates[selected];
  function change(next: Gate[]) { setGates(next); setDirty(true); setNotice(null); }
  function add() {
    const clean = gateName(name, gates);
    if (!clean) { setInvalidName(true); return; }
    change([...gates, { name: clean, marks: [null, null] }]); select(gates.length); setName(""); setInvalidName(false);
  }
  function setMark(side: Driver, mark: Mark | null) {
    const marks: Gate["marks"] = [...gate.marks]; marks[side] = mark;
    change(gates.map((g, i) => i === selected ? { ...g, marks } : g));
  }
  function persist(restore: boolean) {
    if (!pairKey) return;
    try {
      const key = notebookKey(pairKey);
      if (!restore) {
        localStorage.setItem(key, JSON.stringify({ version: 1, pair: pairKey, gates })); setDirty(false); setNotice("saved"); return;
      }
      const raw = localStorage.getItem(key);
      if (raw === null) { setNotice("empty"); return; }
      const restored = restoreNotebook(raw, pairKey, durations);
      if (!restored) { setNotice("invalid"); return; }
      setGates(restored); setDirty(false); select(0); setName(""); setInvalidName(false); setNotice("restored");
    } catch { setNotice("storage"); }
  }
  const messages = {
    saved: ["本视频对的记录已保存到此浏览器。", "Notebook saved in this browser for this file pair."],
    restored: ["已恢复本视频对的记录。", "Saved notebook restored for this file pair."],
    empty: ["此顺序的视频对还没有已保存的记录。", "No notebook saved for these files in this order."],
    invalid: ["保存内容与此视频对不符或已损坏。当前记录未改动。", "Saved notebook is invalid for these clips. Current marks are unchanged."],
    storage: ["浏览器存储不可用，当前记录仍可使用。", "Browser storage unavailable. Current marks are still available."],
  };
  return <section className="min-w-0 space-y-3 border-t border-slate-700 pt-4" aria-label={zh ? "自有视频过门记录" : "Own-footage gate notebook"}>
    <h3 className="flex items-center gap-2 font-semibold text-white"><Flag size={16}/>{zh ? "自有视频过门记录" : "Own-footage gate notebook"}</h3>
    <p className="text-xs leading-5 text-slate-400">{zh
      ? "按行驶顺序给固定地面参照线命名，例如路肩的第一条接缝。两位车手须同路段、同方向，各取一次连续通过；分别暂停在相同车辆部位经过该线的画面。这里的标记不改变五秒片段起点。"
      : "Name fixed ground lines in driving order, e.g. the first kerb seam. Use one pass per driver on the same stretch and direction. Pause each clip where the same part of the vehicle crosses the named line. These marks do not change the five-second starts."}</p>
    <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); add(); }}>
      <label className="min-w-0 flex-1 basis-44 text-xs text-slate-400">{zh ? "地面参照线名称" : "Ground gate name"}
        <input className={input} maxLength={80} value={name} onChange={e => { setName(e.target.value); setInvalidName(false); }}/></label>
      <button className={button} disabled={!name.trim() || gates.length >= maxGates}><Plus size={15}/>{zh ? "添加门" : "Add gate"}</button>
    </form>
    {invalidName && <p role="alert" className="text-xs text-amber-200">{zh ? "请使用不重复的名称。" : "Use a distinct gate name."}</p>}
    {gates.length === maxGates && <p className="text-xs text-slate-400">{zh ? "已达 24 道门上限。" : "Limit of 24 gates reached."}</p>}
    {gate && <>
      <div className="flex items-end gap-2"><label className="min-w-0 flex-1 text-xs text-slate-400">{zh ? "当前门" : "Selected gate"}
        <select className={input} value={selected} onChange={e => select(Number(e.target.value))}>{gates.map((g, i) =>
          <option key={g.name} value={i}>{i + 1}. {g.name}</option>)}</select></label>
        <button type="button" className={button} aria-label={zh ? "删除当前门" : "Delete selected gate"} title={zh ? "删除当前门" : "Delete selected gate"}
          onClick={() => { change(gates.filter((_, i) => i !== selected)); select(Math.max(0, selected - 1)); }}><Trash2 size={15}/></button>
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">{drivers.map(i =>
        <GateSide key={gate.name + ":" + i} player={players[i]} duration={durations[i]} label={labels[i]} mark={gate.marks[i]}
          onMark={m => setMark(i, m)} onSeek={time => onSeek(i, time)} zh={zh}/>)}</div>
      {gate.marks.some(Boolean) && <p className="break-words border-l-2 border-cyan-600 pl-3 text-sm">
        {zh ? "轮胎与边缘（人工观察）" : "Tyre relative to edge (manual observation)"} · {drivers.map(i => {
          const e = gate.marks[i]?.evidence, ix = zh ? 0 : 1;
          const description = !e ? (zh ? "缺少标记" : "Missing mark") : e.occlusion === "hidden" ? words.hidden[ix]
            : words[e.wheel][ix] + (e.occlusion === "partial" ? " (" + words.partial[ix] + ")" : "");
          return labels[i] + ": " + description;
        }).join(" · ")}
      </p>}
    </>}
    {gates.length >= 2 && <TimingTable caption={zh ? "相邻地面门之间的用时（非圈速）" : "Elapsed time between consecutive ground gates (not lap times)"} labels={labels} zh={zh}
      rows={gates.slice(1).map((g, i) => ({ from: gates[i], to: g, reading: compareSection(gates[i], g) }))}/>}
    {gates.length >= 3 && <CumulativeReview gates={gates} labels={labels} zh={zh}/>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={!pairKey || !dirty} onClick={() => persist(false)}><Save size={15}/>{zh ? "保存过门记录" : "Save gate notebook"}</button>
      <button type="button" className={button} disabled={!pairKey || durations.some(d => d <= 0)} onClick={() => persist(true)}><FolderOpen size={15}/>{zh ? "恢复已存记录" : "Restore saved notebook"}</button>
    </div>
    {!pairKey && <p className="text-xs text-slate-400">{zh ? "尚无文件对标识；当前标记暂不能保存。" : "File pair not identified; current marks cannot yet be saved."}</p>}
    {notice && <p role="status" className="text-sm text-cyan-200">{messages[notice][zh ? 0 : 1]}</p>}
  </section>;
}
