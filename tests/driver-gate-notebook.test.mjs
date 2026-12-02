import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compareSection, cumulativeReading, gateName, manualMark, maxGates, notebookKey, restoreNotebook } from "../frontend/lib/driverGateNotebook.ts";

const gate = (name, a, b) => ({ name, marks: [manualMark(a, 300), manualMark(b, 300)] });
const save = (gates, pair = "a|b") => JSON.stringify({ version: 1, pair, gates });
const restore = raw => restoreNotebook(raw, "a|b", [300, 300]);

test("marks use independent source clocks, include clip boundaries, and start with no visual claims", () => {
  for (const [t, d] of [[-1, 5], [5.01, 5], [NaN, 5], [0, 0], [0, Infinity]]) assert.equal(manualMark(t, d), null);
  for (const t of [0, 0.1234567, 5]) assert.deepEqual(manualMark(t, 5), {
    time: t, uncertainty: 0.5, evidence: { wheel: "unknown", orientation: "unknown", lighting: "unknown", occlusion: "unknown" },
  });
});
test("a section needs ordered marks on each side; a missing or reversed side never erases a valid side", () => {
  const from = gate("First seam", 210, 1.5);
  for (const [end, status] of [[null, "missing"], [1.5, "order"], [0, "order"]]) {
    const section = compareSection(from, gate("End of kerb", 218.25, end));
    assert.deepEqual(section.a, { status: "ok", seconds: 8.25, uncertainty: 1 });
    assert.deepEqual(section.b, { status }); assert.equal(section.difference, null);
  }
});
test("B minus A uses four endpoint allowances; touching uncertainty bounds do not resolve a difference", () => {
  for (const [endB, delta, unresolved] of [[13, 0, true], [15, 2, true], [11, -2, true], [15.5, 2.5, false], [10.5, -2.5, false]]) {
    const { difference } = compareSection(gate("Seam", 210, 5), gate("Stripe", 218, endB));
    assert.deepEqual(difference, { seconds: delta, uncertainty: 2, unresolved, shorter: unresolved ? null : delta > 0 ? "A" : "B" });
  }
});
test("cumulative readings subtract the same start directly, including retained, lost, reversed and unresolved leads", () => {
  const start = gate("Start", 90, 4);
  for (const [midB, endB, midLeader, finalLeader] of [[18, 28, "A", "A"], [18, 24, "A", null],
    [18, 21, "A", "B"], [14, 28, null, "A"], [14, 24, null, null]]) {
    const result = cumulativeReading(start, gate("Seam", 100, midB), gate("Stripe", 110, endB));
    assert.equal(result.comparable, true);
    assert.equal(result.atMiddle.difference.shorter, midLeader); assert.equal(result.atFinish.difference.shorter, finalLeader);
    assert.equal(result.atFinish.b.seconds, endB - 4); assert.equal(result.atFinish.b.uncertainty, 1);
    assert.equal(result.atFinish.difference.uncertainty, 2);
  }
  for (const midB of [null, 26, 25]) {
    const r = cumulativeReading(start, gate("Seam", 100, midB), gate("Stripe", 110, 25));
    assert.equal(r.comparable, false); assert.equal(r.atFinish.difference.seconds, 1);
  }
});
test("distinct bounded names preserve gate order; stored marks belong only to their ordered file pair", () => {
  const gates = [gate("接缝", 0, 45), gate("Stripe", 14, null)];
  gates[0].marks[1].evidence = { wheel: "gap", orientation: "toward", lighting: "dark", occlusion: "partial" };
  assert.equal(gateName("  End  ", gates), "End");
  for (const s of [" ", " stripe ", "x".repeat(81)]) assert.equal(gateName(s, gates), null);
  assert.equal(gateName("Next", Array(maxGates).fill(gates[0])), null);
  assert.deepEqual(restore(save(gates)), gates);
  assert.notEqual(notebookKey("a|b"), notebookKey("b|a"));
  for (const pair of ["b|a", "a|c", ""]) assert.equal(restoreNotebook(save(gates), pair, [300, 300]), null);
  assert.equal(restoreNotebook(save(gates), "a|b", [300, 40]), null);
});
test("restore rejects forged precision, bad evidence and malformed rows atomically", () => {
  for (const mutate of [g => g.marks.pop(), g => g.marks[0].time = -1, g => g.marks[0].uncertainty = 0.01,
    g => g.marks[0].evidence.orientation = 3, g => delete g.marks[0].evidence, g => g.name = " Start ",
    g => g.name = "start", g => Object.assign(g.marks[0].evidence, { wheel: "gap", occlusion: "hidden" })]) {
    const gates = [gate("Start", 2, 5), gate("Middle", 5, 9), gate("End", 10, 15)];
    mutate(gates[1]); assert.equal(restore(save(gates)), null);
  }
  for (const raw of ["bad", "null", save("oops"), save(Array(25).fill(null))]) assert.equal(restore(raw), null);
});

// Opt in on machines with Chrome. The page and bundle are fulfilled in memory; no app server or uploads.
test("two real local clips: independently mark, annotate, compare, reselect and restore without moving anchors",
  { skip: !process.env.GATE_BROWSER, timeout: 90000 }, async t => {
    const { chromium } = await import("playwright-core"), { build } = await import("esbuild");
    const root = fileURLToPath(new URL("..", import.meta.url));
    const { outputFiles } = await build({ stdin: { contents: `
      import {createElement as h} from "react"; import {createRoot} from "react-dom/client";
      import {I18nProvider} from "./frontend/lib/i18n";
      import {DriverVideoComparison} from "./frontend/components/DriverVideoComparison";
      createRoot(document.getElementById("root")).render(h(I18nProvider,{initialLocale:"en"},h(DriverVideoComparison)));
    `, resolveDir: root }, bundle: true, write: false, jsx: "automatic", platform: "browser",
      define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" } });
    const browser = await chromium.launch({ channel: "chrome" }); t.after(() => browser.close());
    const page = await browser.newPage({ locale: "en-GB" }); page.setDefaultTimeout(6000);
    const external = [], errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => {
      const url = route.request().url();
      if (route.request().method() !== "GET") { external.push(route.request().method() + " " + url); return route.abort(); }
      if (url === "https://notebook.test/") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/app.js"></script>' });
      if (url === "https://notebook.test/app.js") return route.fulfill({ contentType: "application/javascript", body: outputFiles[0].text });
      if (url.startsWith("blob:") || url.startsWith("data:")) return route.continue();
      external.push(url); return route.abort();
    });
    await page.goto("https://notebook.test/");
    assert.deepEqual(errors, []);
    const side = i => page.getByTestId("video-side-" + i);
    const file = (i, lap) => side(i).locator("input[type=file]").setInputFiles(root + "/public/demo/video/sector-1-lap-" + lap + ".mp4");
    await file(0, 4); await file(1, 5);
    const book = page.getByRole("region", { name: "Own-footage gate notebook" });
    const driver = i => book.getByRole("group", { name: i === 0 ? "Driver A" : "Driver B", exact: true });
    async function seek(i, time) {
      await side(i).getByRole("spinbutton", { name: /seek seconds/ }).fill(String(time));
      await side(i).getByRole("button", { name: "Seek", exact: true }).click();
      await page.waitForFunction(([i, t]) => {
        const v = document.querySelector('[data-testid="video-side-' + i + '"] video');
        return v && v.paused && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - t) < .001;
      }, [i, time]);
    }
    async function add(name) {
      await book.getByLabel("Ground gate name").fill(name);
      await book.getByRole("button", { name: "Add gate" }).click();
    }
    async function mark(i, time) {
      await seek(i, time); await driver(i).getByRole("button", { name: "Mark crossing at current frame" }).click();
    }
    const anchors = page.getByTitle("Return to confirmed start");
    // These published excerpts are only five seconds long, so their two independent starts are at zero.
    for (const i of [0, 1]) await side(i).getByRole("button", { name: "Confirm current frame as start" }).click();
    const checked = page.getByRole("checkbox", { name: /same track and direction/ });
    await checked.check();
    const original = await anchors.allInnerTexts();
    assert.deepEqual(original, ["0.00–5.00s", "0.00–5.00s"]);
    await page.getByLabel("Corner / landmark name").fill("Test starts");
    await page.getByRole("button", { name: "Save comparison", exact: true }).click();
    // Test entries exercise the controls; they are not human-validated readings of these clips.
    await add("Seam"); await mark(0, .5); await mark(1, .25);
    const loupe = i => driver(i).getByTestId("gate-loupe");
    const detail = i => loupe(i).getByRole("img", { name: "Magnified wheel at the gate" });
    for (const i of [0, 1]) {
      await driver(i).getByText("Inspect the wheel close-up", { exact: true }).click();
      await detail(i).waitFor({ state: "visible" });
    }
    const picker = loupe(0).getByRole("button", { name: /Select tyre or kerb/ });
    const cropHash = i => detail(i).evaluate(async c => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
      c.getContext("2d").getImageData(0, 0, c.width, c.height).data))).join(","));
    const beforeA = await cropHash(0), beforeB = await cropHash(1);
    const box = await picker.boundingBox();
    await picker.click({ position: { x: Math.floor(box.width * .72), y: Math.floor(box.height * .65) } });
    const point = await picker.locator("svg").evaluate(s => [parseFloat(s.style.left) / 100, parseFloat(s.style.top) / 100]);
    assert.ok(Math.abs(point[0] - .72) < .02 && Math.abs(point[1] - .65) < .02);
    assert.notEqual(await cropHash(0), beforeA);
    assert.equal(await cropHash(1), beforeB);
    // Independently render a 3x crop from the paused source video and compare distributed RGB samples.
    const pixels = await detail(0).evaluate((actual, [x, y]) => {
      const video = document.querySelector('[data-testid="video-side-0"] video'), w = actual.width, h = actual.height;
      const frame = document.createElement("canvas"), reference = document.createElement("canvas");
      for (const c of [frame, reference]) { c.width = w; c.height = h; }
      frame.getContext("2d").drawImage(video, 0, 0, w, h);
      reference.getContext("2d").drawImage(frame, (x - 1/6)*w, (y - 1/6)*h, w/3, h/3, 0, 0, w, h);
      const read = c => c.getContext("2d").getImageData(0, 0, w, h).data;
      const a = read(actual), b = read(reference); let error = 0, count = 0, lo = 255, hi = 0;
      for (let i = 0; i < a.length; i += 388) for (let ch = 0; ch < 3; ch++) {
        error += Math.abs(a[i + ch] - b[i + ch]); count++; lo = Math.min(lo, a[i + ch]); hi = Math.max(hi, a[i + ch]);
      }
      return { meanError: error/count, range: hi-lo, time: video.currentTime };
    }, point);
    assert.ok(pixels.range > 30 && pixels.meanError < 2, JSON.stringify(pixels));
    assert.equal(pixels.time, .5);
    await driver(0).getByLabel("Tyre relative to track edge").selectOption("gap");
    await driver(0).getByLabel("Apparent nose direction relative to edge").selectOption("along");
    await driver(0).getByLabel("Lighting").selectOption("dark");
    await driver(0).getByLabel("Tyre occlusion").selectOption("partial");
    await driver(1).getByLabel("Tyre relative to track edge").selectOption("edge");
    await driver(1).getByLabel("Tyre occlusion").selectOption("hidden");
    assert.equal(await driver(1).getByLabel("Tyre relative to track edge").isDisabled(), true);
    assert.equal(await driver(1).getByLabel("Tyre relative to track edge").inputValue(), "unknown");
    const wheelText = "Driver A: Visible gap (Partly obscured) · Driver B: Fully obscured";
    assert.ok((await book.innerText()).includes(wheelText));
    await seek(0, 2);
    await driver(0).getByLabel("Lighting").selectOption("glare");
    assert.match(await driver(0).getByRole("alert").innerText(), /Return to this driver's paused crossing frame/);
    assert.equal(await driver(0).getByLabel("Lighting").inputValue(), "dark");
    await add("Stripe"); await mark(0, 1.5);
    assert.match(await book.getByRole("table").innerText(), /Missing mark/);
    await mark(1, 3.75);
    const table = await book.getByRole("table").innerText();
    for (const s of ["1.00 ±1.0 s", "3.50 ±1.0 s", "+2.50 ±2.0 s", "A shorter on this section"]) assert.ok(table.includes(s));
    await add("Exit"); await mark(0, 4.5); await mark(1, 4.75);
    const cumulative = book.getByRole("table", { name: /Cumulative time/ });
    const cumulativeText = await cumulative.innerText();
    for (const s of ["Seam → Exit", "4.00 ±1.0 s", "4.50 ±1.0 s", "+0.50 ±2.0 s"]) assert.ok(cumulativeText.includes(s));
    assert.ok((await book.innerText()).includes("the final gate cannot confirm that advantage"));
    assert.deepEqual(await anchors.allInnerTexts(), original); assert.equal(await checked.isChecked(), true);
    await book.getByRole("button", { name: "Save gate notebook" }).click();
    await page.reload(); await file(0, 4); await file(1, 5);
    await page.getByRole("button", { name: "Test starts", exact: true }).click();
    await book.getByRole("button", { name: "Restore saved notebook" }).click();
    assert.deepEqual(await anchors.allInnerTexts(), original); assert.equal(await checked.isChecked(), true);
    assert.equal(await cumulative.innerText(), cumulativeText); assert.ok((await book.innerText()).includes(wheelText));
    assert.equal(await driver(0).getByLabel("Lighting").inputValue(), "dark");
    await seek(0, 2); await driver(0).getByRole("button", { name: "Replace with current frame" }).click();
    assert.equal(await driver(0).getByLabel("Lighting").inputValue(), "unknown");
    assert.match(await driver(1).getByTitle("Return to crossing frame").innerText(), /0.25/);
    await file(0, 5); await file(1, 4); await book.getByRole("button", { name: "Restore saved notebook" }).click();
    assert.match(await book.getByRole("status").innerText(), /No notebook saved/);
    assert.equal(await book.getByRole("table").count(), 0);
    await page.evaluate(() => localStorage.setItem("racing-ui-language", "zh"));
    await page.reload(); await file(0, 4); await file(1, 5);
    const zhBook = page.getByRole("region", { name: "自有视频过门记录" });
    await zhBook.getByRole("button", { name: "恢复已存记录" }).click();
    assert.ok((await zhBook.innerText()).includes("车手 A: 可见间隙 (部分遮挡) · 车手 B: 完全遮挡"));
    assert.ok((await zhBook.innerText()).includes("末门误差内无法确认优势仍在"));
    // Damaged or inaccessible storage must leave the currently displayed evidence intact.
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith("racing-driver-gates:"));
      localStorage.setItem(key, "bad");
    });
    await zhBook.getByRole("button", { name: "恢复已存记录" }).click();
    assert.match(await zhBook.getByRole("status").innerText(), /当前记录未改动/);
    await zhBook.getByLabel("地面参照线名称").fill("新接缝");
    await zhBook.getByRole("button", { name: "添加门" }).click();
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); }; });
    await zhBook.getByRole("button", { name: "保存过门记录" }).click();
    assert.match(await zhBook.getByRole("status").innerText(), /浏览器存储不可用/);
    assert.equal(await zhBook.getByRole("combobox", { name: /^当前门/ }).getByRole("option").count(), 4);
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
  });
