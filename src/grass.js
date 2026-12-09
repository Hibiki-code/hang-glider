// 足元の草・稲・作物：カメラのまわり 50 m ほどにだけ生やす（12 m ごとの区画で作ったり消したりする）。風でゆれる
// 何が生えるかは地面の種類と区画で決まる（芝・草むら・田の稲・畑の作物。src/scenery.js の coverAt）
import * as THREE from 'three';
import { heightAt, hash, SITES } from './terrain.js';

const TILE = 12, RANGE = 4, PER = 430; // 区画の大きさ (m)、カメラから何区画ぶん、1 区画の株の数
const ALL = Object.values(SITES);

// 草 1 株：4 枚の葉が外へ開いている。高さ 1 で作り、置くときに高さを掛ける。色は根もとを暗く
function tuftGeometry() {
  const pos = [], col = [], nrm = [];
  for (let b = 0; b < 4; b++) {
    const a = b * 1.71 + 0.4, ca = Math.cos(a), sa = Math.sin(a), w = 0.05 + 0.012 * b, lean = 0.1 + 0.07 * b, off = 0.05;
    // 葉の中心線に沿った点（根もと・中ほど・先）。外へ倒れる
    const P = (side, t, k) => { const out = off + lean * t * t, x = out * ca - side * w * k * sa, z = out * sa + side * w * k * ca; return [x, t, z]; };
    const bl = P(-1, 0, 1), br = P(1, 0, 1), ml = P(-1, 0.55, 0.7), mr = P(1, 0.55, 0.7), tip = P(0, 1, 0);
    for (const v of [bl, br, mr, bl, mr, ml, ml, mr, tip]) {
      pos.push(...v); nrm.push(0, 1, 0);
      const s = 0.5 + 0.6 * v[1];
      col.push(s, s, s);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); // 地面と同じ明るさになるよう、すべて上向き
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export class Grass {
  // land = 景色（src/scenery.js の buildScenery が返すもの）。足元に何が生えているか（coverAt）と、地面の網の高さ（meshH）を聞く
  constructor(scene, land, season) {
    this.scene = scene; this.land = land; this.season = season;
    this.tiles = new Map();
    this.geo = tuftGeometry();
    this.uni = { uTime: { value: 0 }, uWind: { value: new THREE.Vector3() }, uFade: { value: new THREE.Vector2(TILE * (RANGE - 1.2), TILE * (RANGE - 0.2)) } };
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uni);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uWind; uniform vec2 uFade;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 ip = instanceMatrix[3].xyz;
          float ph = ip.x * 0.31 + ip.z * 0.23;
          // 風下へ倒れ、強いほど大きくゆれる。先のほうほど動く
          float sway = uWind.z * (0.55 + 0.5 * sin(uTime * 2.1 + ph) + 0.25 * sin(uTime * 3.9 + ph * 1.7));
          transformed.xz += uWind.xy * sway * transformed.y * transformed.y * 0.45 * instanceMatrix[1].y / instanceMatrix[0].x;
          // 遠くの株は低くして、生えぎわを目立たなくする
          transformed.y *= 1.0 - smoothstep(uFade.x, uFade.y, distance(ip.xz, cameraPosition.xz));`);
      // 葉の裏も表と同じ明るさにする（裏返った面を暗くしない）
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    this._c = new THREE.Color(); this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._cov = { kind: 'none', col: [0, 0, 0], ang: 0, sp: 0, h: 0 };
  }

  makeTile(tx, tz) {
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, PER), cov = this._cov;
    let n = 0;
    for (let k = 0; k < PER; k++) {
      let x = (tx + hash(tx * 131 + k, tz * 17 + 5)) * TILE, z = (tz + hash(tz * 113 + k, tx * 29 + 11)) * TILE;
      this.land.coverAt(x, z, cov);
      if (cov.kind === 'none') continue; // 道・水・土・森の中・耕しただけの畑
      if (cov.sp) {
        // 稲・作物は、区画の向きに沿った列に寄せる（地面のうねの模様と同じ並び）
        const nx = -Math.sin(cov.ang), nz = Math.cos(cov.ang), r = (x * nx + z * nz) / cov.sp, d = (Math.round(r) - r) * cov.sp;
        x += nx * d; z += nz * d;
      }
      let skip = false;
      for (const st of ALL) {
        const L = st.launch, dx = x - L.x, dz = z - L.z, t = dx * L.dir.x + dz * L.dir.z, lat = Math.abs(dx * L.dir.z - dz * L.dir.x);
        if (t > -1.5 && t < L.deck.len + 0.5 && lat < L.deck.w / 2 + 0.3) skip = true; // 離陸台の上
        if (Math.hypot(x - st.target.x, z - st.target.z) < 3) skip = true;
      }
      if (skip) continue;
      const u = hash(k + 7, tx * 3 + tz), rows = cov.sp > 0, c = cov.col;
      const tone = (rows ? 0.98 : 0.92) + (rows ? 0.14 : 0.25) * hash(k, tz - tx);
      const h = cov.h * (rows ? 0.85 + 0.3 * u : 0.6 + 0.8 * u), s = (rows ? 1.1 : 0.8) + 0.6 * hash(k + 3, tx);
      this._m.compose(this._v.set(x, this.land.meshH(x, z) - 0.02, z), this._q, this._s.set(s, h, s));
      mesh.setMatrixAt(n, this._m);
      mesh.setColorAt(n, this._c.setRGB(Math.min(1, c[0] * tone), Math.min(1, c[1] * tone), Math.min(1, c[2] * tone * 0.92), THREE.SRGBColorSpace));
      n++;
    }
    mesh.count = n;
    mesh.frustumCulled = false; // シェーダーで動かすので、見えるかどうかの判定は任せない（区画は近くにしか無い）
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  drop(key) {
    const m = this.tiles.get(key);
    this.scene.remove(m); m.dispose();
    this.tiles.delete(key);
  }

  // time：秒。wind：いまの風（m/s）
  update(camera, wind, time) {
    const p = camera.position, agl = p.y - heightAt(p.x, p.z);
    this.uni.uTime.value = time;
    const sp = Math.hypot(wind.x, wind.z);
    this.uni.uWind.value.set(sp > 0.01 ? wind.x / sp : 0, sp > 0.01 ? wind.z / sp : 0, Math.min(1.3, sp / 7));
    if (agl > 90) { // 高い所からは見えない
      if (agl > 140) for (const key of [...this.tiles.keys()]) this.drop(key);
      return;
    }
    const cx = Math.floor(p.x / TILE), cz = Math.floor(p.z / TILE), want = [];
    for (let j = cz - RANGE; j <= cz + RANGE; j++) for (let i = cx - RANGE; i <= cx + RANGE; i++) {
      if (!this.tiles.has(`${i},${j}`)) want.push([Math.hypot(i - cx, j - cz), i, j]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, i, j] of want.slice(0, 3)) this.tiles.set(`${i},${j}`, this.makeTile(i, j));
    for (const key of this.tiles.keys()) {
      const [i, j] = key.split(',').map(Number);
      if (Math.abs(i - cx) > RANGE + 1 || Math.abs(j - cz) > RANGE + 1) this.drop(key);
    }
  }

  setSeason(name) {
    this.season = name;
    for (const key of [...this.tiles.keys()]) this.drop(key);
  }
}
