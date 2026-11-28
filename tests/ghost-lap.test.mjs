import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gateLaps,poseAt,pointAt,sameCourse,timeline} from "../frontend/lib/ghostLap.ts";

const path=(offset=0,dir=1,shift=0)=>Array.from({length:2401},(_,i)=>{
  const t=i/20,phi=dir*(t-offset)*Math.PI/20;
  return {t,x:100*Math.cos(phi)+shift,y:100*Math.sin(phi),speed:56,rpm:null,valid:true};
});
const a=path(),gate=poseAt(a,20);
function straight(offset){
  return Array.from({length:211},(_,i)=>({t:i/30,x:i/3+offset(i),y:0,speed:36,rpm:null,valid:true}));
}
test("directed gates find complete same-session laps, not opposite or remote gates",()=>{
  const laps=gateLaps(a,gate);assert.equal(laps.length,2);assert.ok(Math.abs(laps[0].start-20)<.001);
  assert.deepEqual(gateLaps(path(0,-1),gate),[]);assert.deepEqual(gateLaps(path(0,1,250),gate),[]);
});
test("independent clocks align at one gate, disjoint routes, reverse runs and double laps rejected",()=>{
  const b=path(5),sa=gateLaps(a,gate)[0],sb=gateLaps(b,gate)[0];assert.ok(sameCourse(a,sa,b,sb));
  assert.notEqual(sa.start,sb.start);assert.ok(timeline(a,sa,b,sb).every(f=>f.alpha===0));
  assert.equal(sameCourse(a,sa,path(5,-1),sb),false);assert.equal(sameCourse(a,sa,path(5,1,75),sb),false);
  assert.equal(sameCourse(a,sa,b,{start:sb.start,end:sb.end+40}),false);
});
test("rear jitter never creates one-frame flashes; a sustained lead fades in to 50%",()=>{
  const base=straight(()=>0),other=straight(i=>i<75?(i%3===0?.72:-.15):i<125?2:-1);
  const span={start:.5,end:6};
  const f=timeline(base,span,other,span);assert.ok(f.slice(0,52).every(x=>x.alpha===0));
  assert.ok(f.some(x=>x.alpha===.5));assert.ok(f.filter(x=>x.fw<-.35).every(x=>x.alpha===0));
  assert.deepEqual(f,timeline(base,span,other,span));assert.ok(f.every((v,i)=>!i||v.alpha-f[i-1].alpha<=1/12+1e-6));
});
test("bad GPS, a datum gap and the earlier finish immediately remove projection",()=>{
  const base=straight(()=>0),b=straight(()=>2).filter(p=>p.t<2||p.t>3);
  assert.equal(pointAt(b,2.5),null);b.find(p=>p.t===4).valid=false;assert.equal(pointAt(b,4),null);
  const f=timeline(base,{start:.5,end:6},b,{start:.5,end:5});
  for(const t of [2,3.5,5]){const p=f[Math.round(t*30)];assert.equal(p.status,"gap");assert.equal(p.alpha,0);}
});
test("public excerpt has measured speed/RPM, visible moving 3D data and a single public clip",()=>{
  const demo=JSON.parse(readFileSync(new URL("../public/ghost/s1.json",import.meta.url)));
  assert.equal(demo.manualUncertainty,.5);assert.equal(demo.url,"/demo/video/sector-1-lap-4.mp4");
  const s={start:0,end:demo.duration},f=timeline(demo.traces[0],s,demo.traces[1],s);
  assert.ok(f.some(k=>k.alpha===.5));assert.ok(f.some(k=>k.alpha===0));
  const episodes=f.map(v=>v.alpha>0?"1":"0").join("").match(/1+/g)??[];
  assert.equal(episodes.length,1);assert.ok(episodes[0].length>=6);
  assert.notEqual(pointAt(demo.traces[0],2).rpm,pointAt(demo.traces[1],2).rpm);
  assert.ok(readFileSync(new URL("../public/ghost/kr2-mesh.bin",import.meta.url)).length/21>60000);
});
