// 吹き流し：風下を向き、風が強いほど水平に。輪ごとに少しずつ揺れる
import * as THREE from 'three';

const BANDS = ['#F4F1EA', '#F4F1EA', '#F4F1EA', '#D9483B', '#D9483B'];
const LEN = 0.55, R0 = 0.36, R1 = 0.17;

export class Windsock {
  constructor(scene, x, y, z) {
    this.root = new THREE.Group();
    this.root.position.set(x, y, z);
    const poleH = 6.5;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, poleH, 8), new THREE.MeshStandardMaterial({ color: '#9a9a96', metalness: 0.5, roughness: 0.5 }));
    pole.position.y = poleH / 2;
    pole.castShadow = true;
    this.root.add(pole);

    this.yaw = new THREE.Group();
    this.yaw.position.y = poleH;
    this.droop = new THREE.Group();
    this.yaw.add(this.droop);
    this.root.add(this.yaw);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R0, 0.015, 6, 20), pole.material);
    ring.rotation.y = Math.PI / 2;
    this.droop.add(ring);

    this.segs = [];
    let parent = this.droop;
    BANDS.forEach((color, i) => {
      const ra = R0 + (R1 - R0) * (i / BANDS.length);
      const rb = R0 + (R1 - R0) * ((i + 1) / BANDS.length);
      const geo = new THREE.CylinderGeometry(rb, ra, LEN, 14, 1, true);
      geo.rotateZ(-Math.PI / 2);
      geo.translate(LEN / 2, 0, 0);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.9 }));
      mesh.castShadow = true;
      const seg = new THREE.Group();
      seg.position.x = i === 0 ? 0 : LEN;
      seg.add(mesh);
      parent.add(seg);
      this.segs.push(seg);
      parent = seg;
    });
    scene.add(this.root);
    this.ang = null;
    this.dro = Math.PI / 2;
    this.t = Math.random() * 100;
  }

  update(dt, w) {
    this.t += dt;
    const sp = Math.hypot(w.x, w.z);
    const target = Math.atan2(-w.z, w.x);
    if (this.ang === null) this.ang = target;
    let d = target - this.ang;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.ang += d * Math.min(1, dt * 2.5);
    this.yaw.rotation.y = this.ang;
    // 0 m/s でだらんと下がり、約 7 m/s で水平（弱い風でも読めるよう平方根で）
    const droopT = (1 - Math.sqrt(Math.min(1, sp / 7))) * 1.35;
    this.dro += (droopT - this.dro) * Math.min(1, dt * 2);
    this.droop.rotation.z = -this.dro;
    const amp = 0.05 + 0.04 * Math.min(1, sp / 5);
    this.segs.forEach((s, i) => {
      if (i === 0) return;
      s.rotation.y = Math.sin(this.t * (5 + i) + i * 1.7) * amp * (i / 2);
      s.rotation.z = Math.sin(this.t * (3.3 + i * 0.7) + i) * amp * 0.7 - (1 - Math.min(1, sp / 7)) * 0.12;
    });
  }
}
