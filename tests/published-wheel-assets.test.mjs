import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const dir = new URL("../public/demo/", import.meta.url);
const read = name => readFileSync(new URL(name, dir));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

test("public wheel v1 contains only the reviewed manifest and preview", () => {
  assert.deepEqual(readdirSync(new URL("wheel-v1/", dir)).sort(), ["preview.jpg", "study.json"]);
  const raw = read("wheel-v1/study.json");
  const study = JSON.parse(raw);
  assert.equal(study.version, 1);
  assert.deepEqual(study.drivers.map(d => d.id), ["A", "B", "C"]);
  for (const d of study.drivers) {
    assert.equal(d.label, d.id);
    assert.ok(!Object.hasOwn(d, "camera") && !Object.hasOwn(d, "media"));
    assert.equal(d.readings.length, study.stations.length);
  }
  // Bind all nested numeric readings and vetted free text, not just key names.
  assert.equal(digest(raw), "057ebbbe8c5f6fdc53507572083807f70b46e007b5968eb25ed282385e7cded5");
});

test("preview is the approved A landmark JPEG without extra metadata", () => {
  const image = read("wheel-v1/preview.jpg");
  assert.equal(image.readUInt16BE(0), 0xffd8);
  assert.equal(image.readUInt16BE(image.length - 2), 0xffd9);
  assert.ok(image.length < 100_000);
  assert.equal(digest(image), "8f3aebadf82fbeb0aab56c93c4fb70e647f24628eb147cc85e070b26e28c6587");
});

// A replacement encode must pass the offline source comparison and visual privacy review.
for (const [id, signature] of Object.entries({
  a: "b3a2960e7fbaef11b4cb066e9caa5a18b78695618d17759e7b14669bb7dc362f",
  b: "90dfddebc7866bab04f87234fdc6dd41c830a635b35b43c35733cb603bbfc38c",
  c: "d7e65e561f22a9a2de51a22ed35ccb168420c99f1d3c96d2feb2f1d9b96235e4",
})) {
  test(`video ${id.toUpperCase()} matches the verified video-only, native-cadence release`, () => {
    const clip = read(`video/wheel-${id}-v1.mp4`);
    assert.ok(clip.length <= 3_000_000);
    assert.equal(digest(clip), signature);
  });
}
