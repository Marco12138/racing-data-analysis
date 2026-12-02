import assert from "node:assert/strict";
import test from "node:test";
import {parseStudy, publishedWheelClip, elapsed, advantage, leadChange, stationDifference, apparentAngle} from "../frontend/lib/wheelStudy.ts";
const run=(id,offset=0)=>({id,label:id,start:30,times:[[1,1.02],[32+offset,32.02+offset],[40,40.02]],step:1/60,
  wheel:36,crop:[.1,.4,.4,.4],quality:"clear",contact:"edge",media:"a".repeat(32)});
const pack=()=>({version:1,corner:["末弯","Final bend"],landmark:["路缘","Kerb"],gates:[["横线","Stripe"],["终点","Finish"]],drivers:[run("A"),run("B")]});
test("pack requires distinct runs, ordered common gates, local media and a valid wheel crop",()=>{
  assert.equal(parseStudy(JSON.stringify(pack())).drivers.length,2);
  for(const patch of [{id:"A"},{wheel:42},{start:33},{crop:[.9,0,.4,.4]},{media:"https://example.com/private.mp4"},{times:[[1,2],[4,3],[39,40]]}]){
    const p=pack();Object.assign(p.drivers[1],patch);assert.throws(()=>parseStudy(JSON.stringify(p)));
  }
});
test("advantage is signed, cumulative, and checked with a frame at each gate per source",()=>{
  const a=run("A"),b=run("B",.14);assert.equal(advantage(a,b,0,1).leader,"A");assert.equal(advantage(b,a,0,1).leader,"A");
  assert.equal(advantage(a,b,0,2).leader,null);assert.equal(advantage(a,b,1,2).leader,"B");
  assert.equal(advantage(a,run("C",.06),0,1).leader,null);
  assert.ok(Math.abs(elapsed(a,1,2)[1]-8.02)<1e-9);
});
test("all four outcomes distinguish an unobserved entry advantage from a retained advantage",()=>{
  assert.equal(leadChange(null,null),"unclear");assert.equal(leadChange(null,"A"),"onlyAtNext");
  assert.equal(leadChange("A",null),"lostEvidence");assert.equal(leadChange("A","A"),"retained");assert.equal(leadChange("A","B"),"reversed");
});
function extended(){
  const p=pack();p.stations=["entry","inner","exit","downstream"].map((role,i)=>({name:["线","Stripe"],role,kind:i===1?"sight":"wheel"}));
  p.drivers.forEach((d,i)=>{d.readings=[d.times[1],[33+i*.4,33.02+i*.4],[35+i*.4,35.03+i*.4],d.times[2]].map(band=>({band,view:band[1],note:["轮边","Wheel"]}));});
  return p;
}
test("published and local studies cannot be substituted and only three same-origin media are selectable",()=>{
  const p=extended();
  p.drivers.push({...p.drivers[1],id:"C",label:"C"});
  for(const d of p.drivers)delete d.media;
  const read=()=>parseStudy(JSON.stringify(p),"published");
  assert.deepEqual(read().drivers.map(d=>publishedWheelClip(d.id)),["a","b","c"].map(s=>"/demo/video/wheel-"+s+"-v1.mp4"));
  assert.throws(()=>parseStudy(JSON.stringify(p)));
  for(const id of ["D","a","../A","https://example.com/video"])assert.throws(()=>publishedWheelClip(id));
  for(const key of ["url","file","filename","media","camera"]){p.drivers[0][key]="unapproved";assert.throws(read);delete p.drivers[0][key];}
  p.drivers.pop();assert.throws(read);
});
test("a camera-origin gate cannot rank drivers; a missing internal gate need not invalidate direct elapsed time",()=>{
  const p=extended(),[a,b]=p.drivers;
  assert.equal(stationDifference(a,b,p.stations,0,1).leader,null);
  assert.equal(stationDifference(a,b,p.stations,0,2).leader,"A");
  assert.equal(stationDifference(b,a,p.stations,0,2).leader,"A");
  b.readings[1].band=null;
  assert.equal(stationDifference(a,b,p.stations,1,2),null);
  assert.equal(stationDifference(a,b,p.stations,0,2).leader,"A");
  assert.equal(stationDifference(a,b,p.stations,0,3).leader,null);
});
test("unchanged original anchors, ordered source views, bounded crops and native camera clock",()=>{
  const p=extended(),d=p.drivers[0];const read=()=>parseStudy(JSON.stringify(p));
  d.camera={clockSpread_s:.112,gps:[{time_s:32,speed_kmh:null,fix:0,coordinate_kmh:null,dop:7}],gyro:[[32,14]]};
  assert.doesNotThrow(read);d.camera.gps.push({...d.camera.gps[0]});assert.throws(read);d.camera=null;
  d.readings[0].band=[32,32.01];assert.throws(read);d.readings[0].band=d.times[1];
  d.readings[1].crop=[.8,.2,.5,.5];assert.throws(read);delete d.readings[1].crop;
  d.readings[1].view=40;assert.throws(read);
});
test("image angle is undirected and uncertainty grows for short shoulder edges",()=>{
  const d={shoulder:[0,0,0,40],paint:[0,10,100,10],pickRadius:2};
  const b=apparentAngle(d);assert.ok(b[0]>80&&b[1]===90);
  assert.deepEqual(apparentAngle({...d,shoulder:[0,40,0,0]}),b);
  assert.ok(apparentAngle({...d,shoulder:[0,0,0,20]})[0]<b[0]);
  assert.equal(apparentAngle({...d,pickRadius:30}),null);
});
