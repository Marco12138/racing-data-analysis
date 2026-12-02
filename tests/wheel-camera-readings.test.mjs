import test,{after} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
const root=fileURLToPath(new URL("..",import.meta.url)),tmp=mkdtempSync(root+"/tmp/wheel-window-");
execFileSync(root+"/node_modules/.bin/esbuild",[root+"/frontend/lib/wheelCameraReadings.ts","--bundle","--platform=node","--format=esm","--external:mp4box","--external:gopro-telemetry","--outfile="+tmp+"/check.mjs"],{stdio:"pipe"});
const {cameraWindow,cameraRotation,recordQuality}=await import(pathToFileURL(tmp+"/check.mjs").href);
after(()=>rmSync(tmp,{recursive:true,force:true}));
const sample=(time_s,speed_kmh,fix=3)=>({time_s,speed_kmh,fix,dop:2,coordinate_kmh:null});
const camera=()=>({clockSpread_s:.112,gpsLag:{status:"candidate",range_s:[1,1.4],blocks:1},gyroLag:{status:"checked",range_s:[.94,.98],blocks:3},
 gps:[sample(6,50),sample(6.2,71),sample(6.4,51)],gyro:[[5.9,23],[6,67],[6.1,18]]});
test("candidate clocks stay candidates, include internal extrema, and never borrow the gyro offset",()=>{
  const c=camera(),v=cameraWindow(c,5);assert.equal(v.checked,false);assert.deepEqual(v.speeds,[50,71]);assert.deepEqual(v.clock,[6,6.4]);
  assert.deepEqual(cameraRotation(c,5),[23,67]);delete c.gpsLag;assert.equal(cameraWindow(c,5),null);
});
test("invalid middle fixes, temporal gaps and missing late coverage block a frame lookup",()=>{
  const c=camera();c.gps[1].fix=0;assert.equal(cameraWindow(c,5),null);
  c.gps.splice(1,1);assert.equal(cameraWindow(c,5),null);assert.equal(cameraWindow(camera(),5.02),null);
  assert.equal(cameraRotation(c,20),null);c.gyroLag.status="candidate";assert.equal(cameraRotation(c,5),null);
});
test("weak geometry and any overlapping position contradiction accompany, not certify, a speed window",()=>{
  const c=camera();c.gps[1].dop=7.6;c.checks=[{start:6.1,end:6.15}];const v=cameraWindow(c,5);assert.ok(v.weak&&v.conflict);
  c.checks[0]={start:7,end:8};assert.equal(cameraWindow(c,5).conflict,false);
});
test("raw record inspector uses the sensor clock, retains weak fixes and rejects anomalies at both endpoints",()=>{
  const c=camera(),p=sample(6.2,71);
  assert.equal(recordQuality(c,p),"usable");
  for(const dop of [0,5,7.6])assert.equal(recordQuality(c,{...p,dop}),"weak");
  assert.equal(recordQuality(c,{...p,fix:2}),"missing");
  assert.equal(recordQuality(c,{...p,speed_kmh:null}),"missing");
  c.checks=[{start:6.2,end:6.4}];
  for(const time_s of [6.2,6.3,6.4])assert.equal(recordQuality(c,{...p,time_s}),"conflict");
  assert.equal(recordQuality(c,{...p,time_s:6.401}),"usable");
});
