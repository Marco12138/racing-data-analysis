import * as THREE from "three";

// MATLAB coordinates are +forward, +left, +up; the perspective camera looks down -Z.
export async function openGhostRenderer(canvas, signal) {
  const response = await fetch("/ghost/kr2-mesh.bin", {signal});
  if (!response.ok) throw Error("mesh");
  const bytes = new DataView(await response.arrayBuffer());
  signal.throwIfAborted();
  if (!bytes.byteLength || bytes.byteLength % 21 || bytes.byteLength > 4000000) throw Error("mesh");
  const n = bytes.byteLength/21, pos = new Float32Array(n*9), rgb = new Float32Array(n*9);
  const tint = new THREE.Color();
  for (let i=0;i<n;i++) {
    const b=i*21;
    tint.setRGB(...[0,1,2].map((c)=>(.60*bytes.getUint8(b+18+c)+.40*[238,166,73][c])/255),THREE.SRGBColorSpace);
    for(let j=0;j<3;j++){
      const p=b+6*j, offset=i*9+j*3;
      pos.set([-bytes.getInt16(p+2,true)/1000,bytes.getInt16(p+4,true)/1000,-bytes.getInt16(p,true)/1000],offset);
      tint.toArray(rgb,offset);
    }
  }
  const gl=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});
  gl.setClearColor(0,0);
  const geo=new THREE.BufferGeometry();geo.setAttribute("position",new THREE.BufferAttribute(pos,3));
  geo.setAttribute("color",new THREE.BufferAttribute(rgb,3));geo.computeVertexNormals();
  const mat=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  const car=new THREE.Mesh(geo,mat), scene=new THREE.Scene();scene.add(car,new THREE.AmbientLight(0xffffff,1.4));
  const sun=new THREE.DirectionalLight(0xfff1d7,2.1);sun.position.set(-3,6,4);scene.add(sun);
  const cam=new THREE.PerspectiveCamera(65,16/9,.19,180);
  cam.position.set(-.263,.55,.29);cam.rotation.x=-5*Math.PI/180;
  let width=0,height=0;
  return {
    draw(frame,w,h){
      if(!w||!h)return;
      if(w!==width||h!==height){width=w;height=h;gl.setSize(w,h,false);
        cam.aspect=w/h;cam.fov=2*Math.atan(Math.tan(52*Math.PI/180)/cam.aspect)*180/Math.PI;cam.updateProjectionMatrix();}
      canvas.style.opacity=String(frame?.alpha||0);
      if(!frame?.alpha)return;
      car.position.set(-frame.side,0,-frame.fw);car.rotation.y=frame.yaw;
      gl.render(scene,cam);
    },
    dispose(){geo.dispose();mat.dispose();gl.dispose();}
  };
}
