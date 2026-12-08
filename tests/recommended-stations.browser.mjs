import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { chromium } from "playwright-core";

// Read-only acceptance: no uploads, cookies, screenshots or local user projects.
test("public S2: shared gates, independent media clocks and telemetry, candidate switch and debrief", async () => {
  const base=process.env.REVIEW_BASE_URL??"http://127.0.0.1:3178";
  const {analysis}=JSON.parse(readFileSync(new URL("../public/demo/reviewed-real-session.json",import.meta.url)));
  const browser=await chromium.launch({channel:"chrome"});
  try {
    const page=await browser.newPage(),errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(new URL("/demo",base).href,{waitUntil:"domcontentloaded"});
    const guide=page.getByTestId("published-guided-review"),steps=guide.locator("header + nav button");
    await steps.nth(2).click();
    assert.match(await guide.getByTestId("published-anchor-boundary").innerText(),/159\.55s ±0\.5s/);
    await steps.nth(3).click();
    await guide.getByRole("button",{name:/Sector 2/}).click();
    const area=guide.getByTestId("published-coach-explorer"),controls=area.getByTestId("review-stations");
    const media=area.getByTestId("review-media-grid").locator("video");
    const frames=()=>media.evaluateAll(vs=>vs.map(v=>({t:v.currentTime,paused:v.paused,seeking:v.seeking,rate:v.playbackRate})));
    assert.equal(await controls.locator('[data-gate="nextExit"]').isDisabled(),true);
    async function checkReadings(){
      const readings=area.locator('[data-testid^="corner-live-L"]');
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-testid="review-media-grid"] video')).every(v=>!v.seeking&&v.readyState>=2));
      for(let i=0;i<2;i++){
        const node=readings.nth(i),lap=+(await node.getAttribute("data-testid")).split("-L")[1],p="lap_"+lap+"_";
        const clip=analysis.video_review.clips.find(c=>c.lap===lap&&c.url.includes("sector-2-"));
        const clock=clip.telemetry_start_s+(await frames())[i].t;
        await page.waitForFunction(({selector,clock})=>{const n=document.querySelector(selector),t=n?.getAttribute("data-session-time");return t&&Math.abs(Number(t)-clock)<.035;},{selector:'[data-testid="corner-live-L'+lap+'"]',clock});
        const {t,text}=await node.evaluate(el=>({t:Number(el.dataset.sessionTime),text:el.innerText}));
        const grid=analysis.top_laps_comparison.aligned;
        const j=grid.findIndex(v=>v[p+"session_time_s"]>=t),a=grid[j-1],b=grid[j];
        const f=(t-a[p+"session_time_s"])/(b[p+"session_time_s"]-a[p+"session_time_s"]);
        const values=text.match(/[\d.]+/g).map(Number);
        for(const [k,ch] of ["speed","rpm"].entries()){
          const expected=a[p+ch]+f*(b[p+ch]-a[p+ch]);
          assert.ok(Math.abs(values[k]-expected)<(k?1:.11),`L${lap} ${ch} at ${t}: shown ${values[k]}, expected ${expected}`);
        }
      }
    }
    for(const k of ["entry","middle","exit","after","nextEntry"]){
      await controls.locator('[data-gate="'+k+'"]').click();
      await checkReadings();assert.ok((await frames()).every(v=>v.paused));
    }
    const slider=controls.getByRole("slider");await slider.focus();await slider.press("Home");await slider.press("ArrowRight");
    await checkReadings();
    await controls.locator("button").first().click();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-testid="review-media-grid"] video')).every(v=>!v.paused&&v.playbackRate===1));
    const toggle=controls.getByTestId("review-pause-resume");
    await toggle.click();const paused=await frames();assert.ok(paused.every(v=>v.paused));
    await toggle.click();
    await page.waitForFunction(times=>Array.from(document.querySelectorAll('[data-testid="review-media-grid"] video')).every((v,i)=>v.currentTime>times[i]+.08),paused.map(f=>f.t));
    await toggle.click();await checkReadings();
    const summary=await area.locator('[data-testid^="published-recommendation-"]').innerText();
    await guide.getByRole("button",{name:/Sector 1/}).click();
    await area.getByRole("combobox").selectOption("6");
    assert.equal(await area.getByTestId("review-stations").count(),0);
    assert.match(await area.innerText(),/GPS 异常候选|GPS-inconsistent candidate/);
    await steps.nth(5).click();
    assert.ok((await guide.getByTestId("published-debrief").innerText()).includes(summary));
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});
