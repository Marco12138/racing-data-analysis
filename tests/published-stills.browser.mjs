import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chromium } from "playwright-core";

const publicDir = new URL("../public/", import.meta.url);
const evidence = JSON.parse(readFileSync(new URL("demo/coach-evidence.json", publicDir)));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

test("each sector, candidate and position shows the two correct JPEGs, speeds and RPM values", async () => {
  const browser = await chromium.launch({channel:"chrome"});
  try {
    const page = await browser.newPage(), seen = new Set(), errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(new URL("/demo", process.env.REVIEW_BASE_URL ?? "http://127.0.0.1:3398").href, {waitUntil:"domcontentloaded"});
    const guide = page.getByTestId("published-guided-review"), steps = guide.locator("header + nav button");
    await steps.nth(3).click();
    const area = guide.getByTestId("published-coach-explorer"), select = area.getByRole("combobox"), panel = area.getByTestId("corner-stills");
    let pairs = 0, flagged = 0;
    for (const [i, section] of evidence.sections.entries()) {
      await guide.getByRole("button", {name:new RegExp("Sector "+(i+1))}).click();
      const candidates = await select.locator("option").evaluateAll(os => os.map(o => Number(o.value)));
      const [left] = section.result.laps.map(r => r.lap).filter(n => !candidates.includes(n));
      assert.equal(candidates.length,2);
      for (const right of candidates) {
        await select.selectOption(String(right));
        if ([left,right].some(n=>section.gps_flagged_laps.includes(n))) {
          await panel.getByText(/GPS/).waitFor();
          assert.equal(await panel.locator("figure").count(),0);
          assert.equal(await panel.getByRole("button").count(),0);
          flagged++; continue;
        }
        for (const [phase,name] of [["entry",/Section entry|区段入口/],["middle",/Mid-section|段中/],["exit",/Section exit|区段出口/]]) {
          await panel.getByRole("button",{name}).click();
          for (const [j,lap] of [left,right].entries()) {
            const fig = panel.locator("figure").nth(j), image = fig.locator("img");
            const src = `/demo/stills/sector-${i+1}-lap-${lap}-${phase}.jpg`;
            assert.equal(await image.getAttribute("src"),src);
            await image.evaluate(el=>el.decode());
            if (!seen.has(src)) {
              const response = await page.request.get(new URL(src,page.url()).href);
              assert.equal(response.status(),200);
              assert.equal(hash(await response.body()),hash(readFileSync(new URL(src.slice(1),publicDir))));
              seen.add(src);
            }
            const points = section.result.laps.find(r=>r.lap===lap).spatial_profile.points;
            const point = phase==="entry" ? points[0] : phase==="exit" ? points.at(-1) : points[Math.floor(points.length/2)];
            assert.deepEqual(await fig.locator("figcaption > *").allTextContents(),
              [`L${lap}`,`${point.speed.toFixed(1)} km/h`,`${point.rpm.toFixed(0)} RPM`]);
          }
          pairs++;
        }
      }
    }
    assert.equal(pairs,15); assert.equal(flagged,1); assert.equal(seen.size,24);
    await steps.nth(2).click();
    assert.match(await guide.getByTestId("published-anchor-boundary").innerText(),/159\.55s ±0\.5s/);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});

test("public demo pairs decoded photos and telemetry on desktop and small screens without editing anchors", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      await page.goto(new URL("/demo", process.env.REVIEW_BASE_URL ?? "http://127.0.0.1:3398").href, {waitUntil:"domcontentloaded"});
      const guide = page.getByTestId("published-guided-review"), steps = guide.locator("header + nav button");
      await steps.nth(3).click();
      await guide.getByRole("button", {name:/Sector 2/}).click();
      const stills = guide.getByTestId("corner-stills"), images = stills.locator("img");
      async function expectPhotos(phase, laps) {
        await images.first().waitFor();
        assert.deepEqual(await images.evaluateAll(async els => Promise.all(els.map(async el => {
          await el.decode();
          if (el.naturalWidth !== 960 || el.naturalHeight !== 540) throw Error("Missing full-resolution still");
          return el.getAttribute("src");
        }))), laps.map(l => `/demo/stills/sector-2-lap-${l}-${phase}.jpg`));
        const a = await images.first().locator("..").boundingBox(), b = await images.last().locator("..").boundingBox();
        assert.ok(a && b && Math.abs(a.y-b.y)<1 && a.x+a.width<=b.x+1 && b.x+b.width<=width+1);
      }
      await expectPhotos("exit",[4,5]);
      assert.match(await stills.locator("figcaption").nth(0).innerText(),/63\.5 km\/h/);
      assert.match(await stills.locator("figcaption").nth(1).innerText(),/61\.5 km\/h/);
      assert.match(await stills.innerText(), /0\.055/);
      await stills.getByRole("button", {name:/看全景|Show full frame/}).click();
      assert.equal(await images.first().evaluate(el=>getComputedStyle(el).transform), "none");
      await stills.getByRole("button", {name:/区段入口|Section entry/}).click();
      await expectPhotos("entry",[4,5]);
      await guide.getByTestId("published-coach-explorer").getByRole("combobox").selectOption("6");
      await expectPhotos("exit",[4,6]);
      assert.match(await stills.locator("figcaption").nth(1).innerText(),/61\.2 km\/h/);
      assert.doesNotMatch(await stills.innerText(), /L5/);
      await guide.getByRole("button", {name:/Sector 1/}).click();
      await guide.getByTestId("published-coach-explorer").getByRole("combobox").selectOption("6");
      await stills.getByText(/GPS/).waitFor();
      assert.equal(await images.count(), 0);
      await steps.nth(2).click();
      assert.match(await guide.getByTestId("published-anchor-boundary").innerText(), /159\.55s ±0\.5s/);
      await page.close();
    }
  } finally { await browser.close(); }
});
