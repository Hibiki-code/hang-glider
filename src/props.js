// 離陸場・着陸場まわりの小物：離陸台、機体を運ぶ車、機体の袋、山頂の石と仮設トイレ、ガードレール・金網の柵、電柱と電線、太陽光発電所
// 置き場所は SITES（東・西それぞれの離陸場・着陸場）と、地図データの道の形、Google ストリートビューで見た様子から決めている
import * as THREE from 'three';
import { MODELS } from './models.js';
import { heightAt, normalAt, SITES, SUMMIT_PAD, ROADS, SOLAR, DECK_BACK, deckProfile, polyOutside, fbm, rng } from './terrain.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const lambert = (color) => new THREE.MeshLambertMaterial({ color });

// 地面に置く：位置を地面の高さに、傾きを地面の向きに合わせる
function place(obj, x, z, yaw = 0, lift = 0) {
  const n = normalAt(x, z);
  obj.position.set(x, heightAt(x, z) + lift, z);
  obj.quaternion.setFromUnitVectors(UP, n).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
  return obj;
}

// 機体の袋（たたんだ機体。長さ 5.5 m ほどの筒）
function gliderBag(len = 5.6, color = '#8a8d6e') {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, len, 10), lambert(color));
  body.rotation.x = Math.PI / 2;
  body.castShadow = true;
  g.add(body);
  for (const z of [-len / 2 + 0.25, 0.4, len / 2 - 0.25]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, z === 0.4 ? 0.5 : 0.5, 10), lambert('#b1352c'));
    band.rotation.x = Math.PI / 2;
    band.position.z = z;
    g.add(band);
  }
  return g;
}

// 機体を運ぶワンボックス車（キャラバン）。屋根のキャリアに機体の袋を積んでいる。前 = -Z
// 機体を運ぶ車（Blender で作った models/van.glb。前 = -Z。塗装の色だけ塗り替える）。屋根に機体の袋を載せる
function van(color, bags = 2) {
  const g = new THREE.Group(), car = MODELS.van.clone(true);
  car.traverse((o) => {
    if (o.isMesh && o.material.name === 'van_paint') { o.material = o.material.clone(); o.material.color.set(color); }
  });
  g.add(car);
  for (let i = 0; i < bags; i++) {
    const b = gliderBag(5.4 + 0.3 * i, i % 2 ? '#3d5a86' : '#8a8d6e');
    b.position.set((i - (bags - 1) / 2) * 0.48, 2.28, 0.15);
    g.add(b);
  }
  return g;
}

// 離陸台の上の面の絵。コンクリート：暗めの灰色に、しみ・雨だれ・細かいざらつき・打ち継ぎの線、斜めの部分の真ん中に白い線
// 木の台：板を横に並べた模様。絵の上 = 台の後ろ（立つ側）、下 = 台の先。戻り値は { map, bumpMap }
function deckTextures(wood, len, flat) {
  const W = 256, H = 1024, cv = document.createElement('canvas'), bm = document.createElement('canvas');
  cv.width = bm.width = W; cv.height = bm.height = H;
  const g = cv.getContext('2d'), b = bm.getContext('2d'), r = rng(wood ? 21 : 11), pxm = H / len; // 1 m が何点か
  if (wood) {
    b.fillStyle = '#808080'; b.fillRect(0, 0, W, H);
    const ph = 0.2 * pxm;
    for (let y = 0; y < H; y += ph) {
      const k = 0.78 + r() * 0.3;
      g.fillStyle = `rgb(${150 * k | 0},${122 * k | 0},${88 * k | 0})`;
      g.fillRect(0, y, W, ph);
      g.fillStyle = 'rgba(40,28,16,0.75)'; g.fillRect(0, y, W, 1.5);
      b.fillStyle = '#202020'; b.fillRect(0, y, W, 2);
    }
    for (let i = 0; i < 900; i++) { // 木目
      const x = r() * W, y = r() * H, l = 10 + r() * 50;
      g.fillStyle = `rgba(${r() < 0.5 ? '60,42,24' : '205,180,140'},${0.05 + r() * 0.1})`; g.fillRect(x, y, l, 1);
    }
  } else {
    const img = g.createImageData(W, H), bi = b.createImageData(W, H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = i / W * 3, y = j / pxm; // m
      // 大きなむら（雨で黒ずんだ所・白っぽく乾いた所）＋ 細かいざらつき
      const big = fbm(x * 0.7 + 3, y * 0.7, 4), mid = fbm(x * 3.1, y * 3.1 + 9, 3), fine = r();
      const streak = Math.max(0, fbm(x * 5 + 20, y * 0.35, 3)) * 0.5; // 流れた跡（前後にのびる）
      const edge = Math.max(0, 1 - Math.min(i, W - 1 - i) / 14) * 0.22; // へりは苔で暗い
      const v = 0.56 + big * 0.2 + mid * 0.08 + (fine - 0.5) * 0.09 - streak * 0.16 - edge;
      const o = (j * W + i) * 4;
      img.data[o] = 255 * v * 1.0; img.data[o + 1] = 255 * v * (0.995 - edge * 0.05); img.data[o + 2] = 255 * v * (0.965 - edge * 0.25); img.data[o + 3] = 255;
      const h = 128 + (fine - 0.5) * 150 + mid * 90;
      bi.data[o] = bi.data[o + 1] = bi.data[o + 2] = h; bi.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0); b.putImageData(bi, 0, 0);
    // 打ち継ぎの線（3 m ほどごと）と、細いひび
    for (let y = 2.6; y < len; y += 3.1) {
      g.fillStyle = 'rgba(30,30,28,0.55)'; g.fillRect(0, y * pxm, W, 2);
      b.fillStyle = '#101010'; b.fillRect(0, y * pxm, W, 3);
    }
    g.strokeStyle = 'rgba(25,25,24,0.5)'; g.lineWidth = 1;
    for (let k = 0; k < 7; k++) {
      let x = r() * W, y = r() * H;
      g.beginPath(); g.moveTo(x, y);
      for (let n = 0; n < 14; n++) { x += (r() - 0.5) * 26; y += (r() - 0.3) * 30; g.lineTo(x, y); }
      g.stroke();
    }
    // 斜めの部分の真ん中の白い線（かすれている）
    const y0 = (DECK_BACK + flat + 1.2) * pxm;
    for (let y = y0; y < H - 0.4 * pxm; y += 2) {
      if (r() < 0.12) continue;
      g.fillStyle = `rgba(232,232,226,${0.45 + r() * 0.4})`;
      g.fillRect(W / 2 - 5 + (r() - 0.5) * 1.5, y, 10, 2);
    }
  }
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: tex(cv, true), bumpMap: tex(bm, false) };
}

// 離陸台（ランチャー台）：上は水平に張り出し、その先は斜めに下る。厚みのある板を、柱で斜面から持ち上げている
// 面の高さは src/terrain.js の deckProfile（飛ぶ計算・歩くときの足もとと同じ）。H = 地面の網の高さ
// 東は地図データに載っている台（13 m × 3 m のコンクリート。形は本人の動画から）、西は道ばたの木の台（ストリートビューで見た位置。大きさは見当）
function deck(L, H) {
  const D = L.deck, wood = !!L.guess, W = D.w, T = wood ? 0.16 : 0.3, g = new THREE.Group();
  const at = (v, u) => [L.x + L.dir.x * v - L.dir.z * u, L.z + L.dir.z * v + L.dir.x * u];
  const N = Math.ceil((D.len + DECK_BACK) / 0.4), pos = [], uv = [], idx = [], sp = [], si = [];
  for (let i = 0; i <= N; i++) {
    const v = -DECK_BACK + (D.len + DECK_BACK) * i / N, y = deckProfile(D, v), t = i / N;
    const [ax, az] = at(v, -W / 2), [bx, bz] = at(v, W / 2);
    pos.push(ax, y, az, bx, y, bz); uv.push(0, 1 - t, 1, 1 - t);
    // 横と下の面（厚み）
    sp.push(ax, y, az, ax, y - T, az, bx, y, bz, bx, y - T, bz);
    if (i) {
      const o = i * 2; idx.push(o - 2, o - 1, o, o, o - 1, o + 1);
      const q = i * 4; si.push(q - 4, q, q - 3, q - 3, q, q + 1, q - 2, q - 1, q + 2, q + 2, q - 1, q + 3, q - 3, q + 1, q - 1, q - 1, q + 1, q + 3);
    }
  }
  const e = N * 4; si.push(e, e + 2, e + 1, e + 1, e + 2, e + 3); // 先の小口
  const topG = new THREE.BufferGeometry();
  topG.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  topG.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  topG.setIndex(idx); topG.computeVertexNormals();
  const tx = deckTextures(wood, D.len + DECK_BACK, D.flat);
  const top = new THREE.Mesh(topG, new THREE.MeshStandardMaterial({ ...tx, bumpScale: wood ? 1.5 : 2.5, roughness: 0.95, metalness: 0, side: THREE.DoubleSide }));
  top.receiveShadow = true; top.castShadow = true;
  const sideG = new THREE.BufferGeometry();
  sideG.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  sideG.setIndex(si);
  const sideGeo = sideG.toNonIndexed(); sideGeo.computeVertexNormals();
  const body = new THREE.MeshStandardMaterial({ color: wood ? '#7b6244' : '#7d7c77', roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const side = new THREE.Mesh(sideGeo, body);
  side.castShadow = true;
  g.add(top, side);
  // 柱：2 本ずつ、横につなぐ梁。台の下が地面より 0.5 m 以上高い所に
  const postW = wood ? 0.16 : 0.36;
  const rows = [];
  for (let v = Math.max(0.6, D.flat * 0.5); v < D.len - 1.8; v += 2.9) rows.push(v);
  rows.push(D.len - 0.4);
  for (const v of rows) {
    const yTop = deckProfile(D, v) - T;
    let any = false;
    for (const u of [-W / 2 + postW / 2 + 0.12, W / 2 - postW / 2 - 0.12]) {
      const [x, z] = at(v, u), y0 = H(x, z) - 0.5;
      if (yTop - y0 < 1.0) continue;
      const m = new THREE.Mesh(new THREE.BoxGeometry(postW, yTop - y0, postW), body);
      m.position.set(x, (yTop + y0) / 2, z);
      m.rotation.y = Math.atan2(L.dir.x, L.dir.z);
      m.castShadow = true;
      g.add(m); any = true;
    }
    if (any) {
      const [x, z] = at(v, 0), beam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, postW * 0.8, postW), body);
      beam.position.set(x, yTop - postW * 0.4, z);
      beam.rotation.y = Math.atan2(L.dir.x, L.dir.z);
      g.add(beam);
    }
  }
  return g;
}

// 折れ線を step m ごとの点にする。pts = [[x, z], …]
function resample(pts, step) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
// 道ぞいの柵：道の折れ線 pts から横へ off m ずらした所に、柱と帯を立てる
// 白いガードレール（rail）か、さびた金網（mesh）
function fence(group, H, pts, off, { step = 2, h = 0.75, band = [0.45, 0.75], post = '#e9e9e6', color = '#f1f1ee', opacity = 1 } = {}) {
  const P = resample(pts, step).map(([x, z], i, all) => {
    const [px, pz] = all[Math.max(0, i - 1)], [qx, qz] = all[Math.min(all.length - 1, i + 1)], l = Math.hypot(qx - px, qz - pz) || 1;
    const fx = x - (qz - pz) / l * off, fz = z + (qx - px) / l * off;
    return [fx, H(fx, fz), fz];
  });
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.045, h, 6).translate(0, h / 2, 0), lambert(post), P.length);
  const m = new THREE.Matrix4(), pos = [], idx = [];
  P.forEach(([x, y, z], i) => {
    posts.setMatrixAt(i, m.makeTranslation(x, y - 0.05, z));
    pos.push(x, y + band[0], z, x, y + band[1], z);
    if (i) { const o = i * 2; idx.push(o - 2, o, o - 1, o - 1, o, o + 1); }
  });
  posts.castShadow = true;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  group.add(posts, new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, transparent: opacity < 1, opacity })));
}

// 太陽光発電所：東西にのびるパネルの列（南向きに 15° かたむく）。SOLAR の範囲の中に、3.8 m おきに並べる
function solarFarm(H) {
  const PITCH = 3.8, TW = 6, GAP = 0.25, DEPTH = 2.5, TILT = 15 * Math.PI / 180, LOW = 0.7;
  const dz = DEPTH * Math.cos(TILT) / 2, dy = DEPTH * Math.sin(TILT);
  const pos = [], uv = [], idx = [], legs = [];
  for (const poly of SOLAR) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let z = Math.ceil(z0 / PITCH) * PITCH; z < z1; z += PITCH) for (let x = Math.ceil(x0 / (TW + GAP)) * (TW + GAP); x < x1; x += TW + GAP) {
      const xa = x, xb = x + TW;
      if (xa < -2367 + 1.6 && xb > -2367 - 1.6) continue; // まん中を南北に通る通路
      if (![[xa, z - dz], [xb, z - dz], [xa, z + dz], [xb, z + dz]].every(([px, pz]) => polyOutside(poly, px, pz) < -1.5)) continue;
      const ya = H(xa, z) + LOW, yb = H(xb, z) + LOW, o = pos.length / 3;
      pos.push(xa, ya, z + dz, xb, yb, z + dz, xa, ya + dy, z - dz, xb, yb + dy, z - dz);
      uv.push(0, 0, 4, 0, 0, 2, 4, 2);
      idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
      legs.push([xa + 0.5, ya, z + dz * 0.7, LOW + 0.3], [xb - 0.5, yb, z + dz * 0.7, LOW + 0.3], [xa + 0.5, ya + dy * 0.85, z - dz * 0.7, LOW + dy], [xb - 0.5, yb + dy * 0.85, z - dz * 0.7, LOW + dy]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  // パネル 1 枚の絵：紺色のセルと、銀色の枠
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d');
  c.fillStyle = '#9aa3ad'; c.fillRect(0, 0, 64, 64);
  c.fillStyle = '#18243c'; c.fillRect(2, 2, 60, 60);
  c.strokeStyle = 'rgba(120,140,170,0.35)'; c.lineWidth = 1;
  for (let k = 1; k < 6; k++) { c.beginPath(); c.moveTo(2, 2 + k * 10); c.lineTo(62, 2 + k * 10); c.moveTo(2 + k * 10, 2); c.lineTo(2 + k * 10, 62); c.stroke(); }
  const map = new THREE.CanvasTexture(cv);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const out = new THREE.Group();
  const panels = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, roughness: 0.3, metalness: 0, side: THREE.DoubleSide }));
  panels.castShadow = true;
  const leg = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1, 0.07).translate(0, -0.5, 0), lambert('#8d9197'), legs.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = V(0, 0, 0), sc = V(1, 1, 1);
  legs.forEach(([x, y, z, h], i) => leg.setMatrixAt(i, m.compose(v.set(x, y, z), q, sc.set(1, h + 0.4, 1))));
  out.add(panels, leg);
  out.userData.tables = idx.length / 6;
  return out;
}

// 青い仮設トイレ
function toilet() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 1.2).translate(0, 1.1, 0), lambert('#3f77b8'));
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 1.3).translate(0, 2.27, 0), lambert('#dfe6ea'));
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 0.03).translate(0, 1.0, 0.61), lambert('#356aa6'));
  body.castShadow = true;
  g.add(body, top, door);
  return g;
}

// 道ぞいの電柱と電線。road = [x1, z1, x2, z2]
function powerLines(group, H, [x1, z1, x2, z2], off = 3.4) {
  const len = Math.hypot(x2 - x1, z2 - z1), n = Math.floor(len / 46), ux = (x2 - x1) / len, uz = (z2 - z1) / len;
  const at = [];
  for (let i = 0; i <= n; i++) at.push([x1 + ux * i * 46 - uz * off, z1 + uz * i * 46 + ux * off]);
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.15, 9.5, 8).translate(0, 4.75, 0), lambert('#8f8f8a'), at.length);
  const armGeo = new THREE.BoxGeometry(1.7, 0.09, 0.09).translate(0, 8.9, 0);
  const arm = new THREE.InstancedMesh(armGeo, lambert('#6f716f'), at.length);
  pole.castShadow = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(-uz, ux) + Math.PI / 2), one = V(1, 1, 1);
  const tops = [];
  at.forEach(([x, z], i) => {
    const y = H(x, z) - 0.2;
    m.compose(V(x, y, z), q, one);
    pole.setMatrixAt(i, m);
    arm.setMatrixAt(i, m);
    tops.push(V(x, y + 8.95, z));
  });
  group.add(pole, arm);
  // 電線：電柱の間でたるむ（3 本）
  const pts = [];
  for (let i = 0; i + 1 < tops.length; i++) {
    const a = tops[i], b = tops[i + 1];
    for (const off of [-0.75, 0, 0.75]) {
      const N = 8;
      for (let k = 0; k < N; k++) {
        for (const t of [k / N, (k + 1) / N]) {
          pts.push(a.x + (b.x - a.x) * t - uz * off, a.y + (b.y - a.y) * t - 1.1 * 4 * t * (1 - t), a.z + (b.z - a.z) * t + ux * off);
        }
      }
    }
  }
  group.add(new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)),
    new THREE.LineBasicMaterial({ color: '#22262a', transparent: true, opacity: 0.8 })));
}

// land = 景色（src/scenery.js）。描いている地面の網の高さ（meshH）に合わせて置く
export function buildProps(scene, land) {
  const g = new THREE.Group(), H = land ? land.meshH : heightAt;
  for (const st of Object.values(SITES)) {
    const L = st.launch, B = st.base;
    g.add(deck(L, H));
    // 着陸場のそばの道ばた：水色と白のキャラバン、片づけた機体の袋。車は道に沿って一列に並ぶ
    const c = Math.cos(B.yaw), s = Math.sin(B.yaw), by = (along, side) => [B.x - s * along + c * side, B.z - c * along - s * side];
    g.add(place(van('#8fc4de', 2), ...by(8, 0), B.yaw + 0.04));
    g.add(place(van('#f1f1ee', 2), ...by(1.5, 0.2), B.yaw - 0.03));
    g.add(place(van('#e9e7e1', 0), ...by(-5, -0.1), B.yaw + 0.02));
    g.add(place(gliderBag(), ...by(-11, 1), B.yaw + 0.1, 0.2));
    g.add(place(gliderBag(5.3, '#3d5a86'), ...by(-11.5, 2.2), B.yaw - 0.05, 0.2));
  }
  // --- 山頂（ストリートビューで見た様子）：道の西側の舗装した広場に、機体を上げてきた車。広場の西のふちに低い石。東の芝の北のはしに仮設トイレ ---
  const along = Math.atan2(-2.5, -8.9); // 道の向き（南南東）へ車の前を向ける角度
  g.add(place(van('#f1f1ee', 1), -9.3, 10.5, along + 0.05, 0.09));
  g.add(place(van('#8fc4de', 2), -7.8, 20.5, along + Math.PI - 0.06, 0.09));
  {
    const edge = resample(SUMMIT_PAD.slice(1, 5), 2.3).filter(([, z]) => z < -4.2 || z > 2.4); // 西の離陸台へ出る所はあける
    const stones = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.42, 0.95).translate(0, 0.17, 0), lambert('#9b9890'), edge.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = V(1, 1, 1);
    edge.forEach(([x, z], i) => {
      const [px, pz] = edge[Math.max(0, i - 1)], [qx, qz] = edge[Math.min(edge.length - 1, i + 1)];
      stones.setMatrixAt(i, m.compose(V(x, H(x, z), z), q.setFromAxisAngle(UP, Math.atan2(qx - px, qz - pz)), one));
    });
    stones.castShadow = true;
    g.add(stones);
  }
  g.add(place(toilet(), 28, -34, 2.0));
  // --- 東ランディングの道：北側に白いガードレール、電柱と電線 ---
  fence(g, H, [[1965.2, 2007.5], [1899.8, 2014], [1896.9, 2014.3], [1836.4, 2019.3], [1784.1, 2022.7]], 2.6);
  // --- 西 LD の北の細い道：さびた金網の柵（どちら側かは見当） ---
  fence(g, H, [[-2832.5, -746.8], [-2806.6, -732.7], [-2785.7, -719.7], [-2774.8, -711.8]], -2.0, { step: 2.5, h: 1.25, band: [0.1, 1.2], post: '#6b4a36', color: '#7a5a44', opacity: 0.32 });
  for (const road of ROADS) powerLines(g, H, road);
  g.add(solarFarm(H));
  scene.add(g);
  return g;
}
