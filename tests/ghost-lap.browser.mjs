import assert from "node:assert/strict";
import {test,before,after} from "node:test";
import {chromium} from "playwright-core";
import {readFileSync} from "node:fs";
const demo=JSON.parse(readFileSync(new URL("../public/demo/reviewed-real-session.json",import.meta.url))).analysis;
async function readings(page,t){
  const divs=page.locator(".ghost-readings > div");
  for(const [index,key] of ["target","reference"].entries()){
    const lap=demo.track[key+"_lap"],clip=demo.video_review.clips.find(c=>c.sector_id==="sector_1"&&c.lap===lap);
    const instant=clip.telemetry_start_s+t,raw=demo.track[key];
    const j=raw.findIndex(p=>p.session_time_s>=instant),lo=raw[j-1],hi=raw[j];
    const u=(instant-lo.session_time_s)/(hi.session_time_s-lo.session_time_s);
    const at=k=>lo[k]+u*(hi[k]-lo[k]);
    assert.equal(await divs.nth(index).locator("strong").innerText(),at("speed").toFixed(1)+" km/h");
    assert.equal(await divs.nth(index).locator("span").innerText(),at("rpm").toFixed(0)+" RPM");
  }
}
const origin=new URL(process.env.QA_ORIGIN??"http://127.0.0.1:3179").origin;
const local=new URL(origin).hostname==="127.0.0.1";
assert.ok(local||origin==="https://ai-racing-telemetry-platform.vercel.app");
let browser;
before(async()=>{browser=await chromium.launch({channel:"chrome",args:["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});});
after(async()=>browser?.close());
async function fixture(t,width) {
  const ctx=await browser.newContext({viewport:{width,height:900},locale:"zh-CN",serviceWorkers:"block"});t.after(()=>ctx.close());
  await ctx.route("**/*",route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.protocol==="blob:"||url.protocol==="data:")return route.continue();
    return url.origin===origin&&["GET","HEAD"].includes(req.method())?route.continue():route.abort();
  });
  const page=await ctx.newPage();await page.goto(origin+"/ghost-lap");
  return page;
}
for(const width of [1280,390])test("sample playback, telemetry and visible mesh / "+width,async t=>{
  const p=await fixture(t,width),v=p.locator(".ghost-film video"),c=p.locator(".ghost-film canvas");
  await p.getByRole("button",{name:"从参照门重播"}).click();
  await p.waitForFunction(()=>document.querySelector("video")?.currentTime>.12);
  await v.evaluate(el=>{el.pause();el.currentTime=2;});
  await p.waitForFunction(()=>Number(document.querySelector(".ghost-film canvas")?.style.opacity)===.5);
  assert.equal(await p.locator(".ghost-film video").count(),1);
  await p.waitForFunction(()=>document.querySelector(".ghost-tools output")?.textContent?.startsWith("2.00"));
  await readings(p,2);
  const box=await c.boundingBox();assert.ok(box.width<=width&&box.height>100);
  const a=await c.screenshot();await c.evaluate(el=>el.style.visibility="hidden");
  const b=await p.screenshot({clip:box});
  const difference=await p.evaluate(async ([a,b])=>{
    async function pixels(s){const im=new Image();im.src="data:image/png;base64,"+s;await im.decode();
      const c=document.createElement("canvas");c.width=im.width;c.height=im.height;const ctx=c.getContext("2d");ctx.drawImage(im,0,0);return ctx.getImageData(0,0,c.width,c.height).data;}
    const A=await pixels(a),B=await pixels(b);let n=0;for(let i=0;i<Math.min(A.length,B.length);i+=4)if(Math.abs(A[i]-B[i])+Math.abs(A[i+1]-B[i+1])+Math.abs(A[i+2]-B[i+2])>24)n++;
    return n;
  },[a.toString("base64"),b.toString("base64")]);
  assert.ok(difference>100,"nonblank ghost pixels");await c.evaluate(el=>el.style.visibility="");
  await v.evaluate(el=>{el.currentTime=.2;});await p.waitForFunction(()=>document.querySelector(".ghost-tools output")?.textContent?.startsWith("0.20"));
  await readings(p,.2);
  assert.equal(await p.getByRole("button",{name:"不同节 · 同赛道"}).count(),0);
  await p.getByRole("button",{name:"同一节 · 两圈"}).click();assert.equal(await p.locator('input[type=file]').count(),1);
});
test("locally selected real original: mark a gate, verify both boundaries and play", {skip:!local||!process.env.LOCAL_GHOST_VIDEO,timeout:180000},async t=>{
  const p=await fixture(t,1280);await p.getByRole("button",{name:"同一节 · 两圈"}).click();
  await p.locator("input[type=file]").setInputFiles(process.env.LOCAL_GHOST_VIDEO);
  const v=p.locator(".ghost-source");await v.waitFor({timeout:120000});
  await v.evaluate(async el=>{if(el.readyState<1)await new Promise(r=>el.addEventListener("loadedmetadata",r,{once:true}));await new Promise(r=>{el.addEventListener("seeked",r,{once:true});el.currentTime=159.55;});});
  await p.getByRole("button",{name:"用当前帧设置起终点参照物"}).click();
  assert.ok(await p.locator("select").first().locator("option").count()>=2);
  await p.getByRole("button",{name:"核对起点和终点画面"}).click();
  const confirm=p.getByRole("button",{name:"我已核对，两圈经过同一起终点"});await confirm.waitFor({timeout:60000});
  assert.equal(await p.locator(".ghost-stills figure").count(),4);
  // Exercise the confirmation UI; this is not human validation of the landmark.
  await confirm.click();await p.getByRole("button",{name:"从参照门重播"}).click();
  await p.waitForFunction(()=>{const v=document.querySelector(".ghost-play video");return v&&!v.paused;});
  assert.match(await p.locator(".ghost-readings").innerText(),/— RPM/);
});
