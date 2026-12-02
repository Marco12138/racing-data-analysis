import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";

const origin = new URL(process.env.QA_ORIGIN ?? "http://127.0.0.1:3158").origin;
assert.ok(new URL(origin).hostname === "127.0.0.1" || origin === "https://ai-racing-telemetry-platform.vercel.app");
let browser;
before(async () => { browser = await chromium.launch({ channel: "chrome" }); });
after(async () => { await browser?.close(); });

for (const width of [1280, 390]) test("anonymous onboards, switching, gate playback and crop at " + width, async t => {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, locale: "zh-CN", serviceWorkers: "block" });
  t.after(() => ctx.close());
  const unexpected = [], errors = [];
  await ctx.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin || !["GET", "HEAD"].includes(req.method()) || url.pathname.includes("__wheel_local")) {
      unexpected.push(req.method() + " " + url.pathname);
      return route.abort();
    }
    return route.continue();
  });
  const p = await ctx.newPage();
  p.on("pageerror", error => errors.push(error.message));
  await p.goto(origin + "/compare");
  await p.getByRole("link", { name: "播放公开样例" }).click();
  const review = p.getByTestId("wheel-pair"), videos = review.locator("video");
  const primed = () => p.waitForFunction(() => {
    const vs = [...document.querySelectorAll('[data-testid="wheel-pair"] video')];
    return vs.length === 2 && vs.every(v => !v.seeking && v.readyState >= 2 && v.currentTime > 0 && v.videoWidth > 0) &&
      !document.querySelector('[data-testid="wheel-pair"] button')?.disabled;
  });
  await primed();
  async function pixels() {
    return videos.evaluateAll(vs => vs.map(v => {
      const c = document.createElement("canvas");
      c.width = 48; c.height = 27;
      const g = c.getContext("2d");
      g.drawImage(v, 0, 0, 48, 27);
      const data = g.getImageData(0, 0, 48, 27).data;
      return Array.from(data).filter((_, i) => i % 4 === 0);
    }));
  }
  const first = await pixels();
  assert.ok(first.every(pixels => Math.max(...pixels) - Math.min(...pixels) > 40), "both onboards have a decoded image");
  await review.getByRole("button", { name: "看轮边近景" }).click();
  assert.equal(await review.getByRole("button", { name: "看完整车载" }).getAttribute("aria-pressed"), "true");
  assert.ok(await review.getByTestId("position-warning").isVisible());
  await review.getByRole("button", { name: /^从.+播到/ }).click();
  await p.waitForFunction(() => [...document.querySelectorAll("video")].every(v => !v.paused && v.currentTime > 1));
  await review.getByRole("button", { name: "暂停", exact: true }).click();
  assert.ok((await pixels()).every((row, i) => row.some((v, j) => Math.abs(v - first[i][j]) > 20)));
  await review.getByRole("button", { name: "继续播放" }).click();
  await p.waitForFunction(() => [...document.querySelectorAll("video")].every(v => v.paused && v.currentTime > 3));
  assert.ok(await review.getByTestId("wheel-verdict").isVisible());
  await review.getByRole("combobox").nth(1).selectOption("2");
  await primed();
  assert.match(await videos.nth(1).getAttribute("src"), /wheel-c-v1\.mp4$/);
  assert.match(await review.innerText(), /轮边看不清，不比较|暗光拖影/);
  assert.ok((await pixels())[1].some(v => v > 28), "C is dark footage, not a blank player");
  await review.getByRole("button", { name: "后一帧" }).click();
  await review.getByRole("button", { name: /回地标帧/ }).click();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await p.getByRole("link", { name: "用自己的车载对照" }).click();
  await p.getByTestId("driver-video-comparison").waitFor();
  assert.equal(await p.locator('input[type="file"][accept*="video"]').count(), 2);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
});
