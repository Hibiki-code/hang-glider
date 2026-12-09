// Wills Wing Falcon 3 170 とパイロット。セイルはここで寸法（falcon3.js）から作り、骨組みとパイロットの体は Blender のモデル（models.js）。体の位置は physics.js から受け取る
// 原点 = 吊り下げ点、前 = -Z、上 = +Y。キールは Z 軸に沿う
import * as THREE from 'three';
import { framePoints, sailPoint, BATTENS } from './falcon3.js';
import { GP } from './physics.js';
import { HumanRig } from './models.js';

// 本人の機体（青いセイルの Falcon 3 170）と、本人の装備に合わせた色
export const DEFAULT_COLORS = {
  sail: '#2B6FD3',   // セイルの青
  accent: '#F2F0EA', // キールの上の白い帯
  tube: '#b7bbc0',   // アルミのパイプ
  wire: '#30343a',
  helmet: '#2D4F8F',
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// アップライトを握る高さ（ベースバーの端 0 → フレームの頂点 1）
const GRIP = { up: 0.42, floaterProne: 0.3 };

// 布の織り目（リップストップの格子）。近くで見たときだけ分かるくらいの細かさ
function weaveTexture() {
  const n = 64, cv = document.createElement('canvas'), c = cv.getContext('2d');
  cv.width = cv.height = n;
  c.fillStyle = 'rgb(128,128,255)'; c.fillRect(0, 0, n, n);
  // 太い糸の線：左右のふちで法線を少し傾ける
  for (const [x, col] of [[0, 'rgb(96,128,255)'], [2, 'rgb(160,128,255)'], [32, 'rgb(104,128,255)'], [33, 'rgb(152,128,255)']]) { c.fillStyle = col; c.fillRect(x, 0, 1, n); }
  for (const [y, col] of [[0, 'rgb(128,96,255)'], [2, 'rgb(128,160,255)'], [32, 'rgb(128,104,255)'], [33, 'rgb(128,152,255)']]) { c.fillStyle = col; c.fillRect(0, y, n, 1); }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 40); // 絵 1 枚 = 2.5 cm
  t.anisotropy = 8;
  return t;
}

// セイル：形は Blender のモデル（models.sail。面・バテンの袋・後縁の折り返し）。体を横へ寄せたときのねじれの片寄りは、モデルの 2 つの姿（右・左）を混ぜて出す
function buildSail(model, colors, sunDir) {
  const weave = weaveTexture();
  // 布は光を通す：太陽と反対側の面にも、透けた光のぶんを足す（逆光で白く光るセイル）
  const cloth = (color, k = 1) => {
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide, roughness: 0.55, normalMap: weave, normalScale: new THREE.Vector2(0.35, 0.35) });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSunDir = { value: sunDir };
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uSunDir;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          totalEmissiveRadiance += diffuseColor.rgb * 3.0 * max(dot(-normal, sunV), 0.0);`);
    };
    return mat;
  };
  // sail_batten = 下から見たとき、布ごしに透けるバテンの影（布より暗い帯）。sail_trim = 上の面のバテンの袋の縫い目
  const MATS = { sail_main: cloth(colors.sail), sail_accent: cloth(colors.accent), sail_hem: cloth(colors.sail, 0.72), sail_batten: cloth(colors.sail, 0.5),
    sail_trim: new THREE.MeshStandardMaterial({ color: '#cfd3d8', roughness: 0.6, side: THREE.DoubleSide }) };
  const parts = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = MATS[o.material.name] || o.material;
    o.frustumCulled = false; o.castShadow = true; o.receiveShadow = false;
    parts.push(o);
  });
  let last = 99;
  const shape = (latN) => {
    if (Math.abs(latN - last) < 0.005) return;
    last = latN;
    for (const m of parts) { m.morphTargetInfluences[0] = Math.max(0, latN); m.morphTargetInfluences[1] = Math.max(0, -latN); }
  };
  shape(0);
  return { mesh: model, shape };
}

export function createGlider(models, colors = DEFAULT_COLORS, sunDir = new THREE.Vector3(0, 1, 0), harness = 'floater') {
  const g = new THREE.Group();
  const sail = buildSail(models.sail, colors, sunDir);
  g.add(sail.mesh);

  // --- 骨組み（Blender のモデル。つなぎ目の位置は falcon3.js の framePoints() で、モデルと同じ）---
  const FP = framePoints(), v3 = (p) => V(p[0], p[1], p[2]);
  const N = v3(FP.N), R = v3(FP.R), K = v3(FP.K), A = v3(FP.A), J = FP.J.map(v3), B = FP.B.map(v3);
  const frame = models.frame;
  frame.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.name === 'alu') o.material.color.set(colors.tube);
    if (o.material.name === 'sail_le') { o.material.color.set(colors.sail); o.material.emissive.set(colors.sail).multiplyScalar(0.3); } // 布なので、影の側も少し明るい
    if (o.material.name === 'wire') o.material.color.set(colors.wire);
  });
  g.add(frame);

  // ワイヤー：モデルのワイヤーは実物の細さ（3 mm）なので、遠くでも消えないように同じ所へ線も引く
  const wp = [];
  const seg = (a, b) => wp.push(a.x, a.y, a.z, b.x, b.y, b.z);
  const Rw = V(0, 0, R.z - 0.12), Nw = V(0, 0, N.z + 0.06), dn = (p, d) => V(p.x, p.y + d, p.z);
  for (const i of [0, 1]) { seg(B[i], dn(Nw, -0.03)); seg(B[i], dn(Rw, -0.022)); seg(B[i], dn(J[i], -0.04)); seg(K, dn(J[i], 0.03)); }
  seg(K, dn(Nw, 0.03)); seg(K, dn(Rw, 0.022));
  const wires = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)),
    new THREE.LineBasicMaterial({ color: colors.wire, transparent: true, opacity: 0.6 }));
  g.add(wires);
  const lp = [], te = V(0, 0, 0);
  for (const side of [-1, 1]) for (const b of [1, 2, 3]) { te.fromArray(sailPoint(side, BATTENS[b], 1)); lp.push(K.x, K.y, K.z, te.x, te.y, te.z); } // ラフライン：キングポスト → 後縁のバテンの端
  g.add(new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)),
    new THREE.LineBasicMaterial({ color: '#c9ccd0', transparent: true, opacity: 0.7 })));

  // --- パイロット（原点 = 重心。うつぶせのとき 頭 = -Z、背中 = +Y）---
  // 体は Blender で作ったモデル（models.pilot_floater / pilot_pod）。関節の位置をここで決めて、骨を合わせる
  const pilot = new THREE.Group();
  g.add(pilot);
  const rigs = { floater: new HumanRig(models.pilot_floater), pod: new HumanRig(models.pilot_pod) };
  for (const r of Object.values(rigs)) pilot.add(r.root);
  let rig = rigs.floater;
  // 主観視点では頭を消す（main.js から head.visible で）
  const head = { get visible() { return rig.head.visible; }, set visible(v) { for (const r of Object.values(rigs)) r.head.visible = v; } };
  const { UA, FA, HAND, TH, SH, FOOT } = rig;
  const arms = [-1, 1].map((sd) => ({ sd, S: V(sd * 0.21, -0.02, -0.42) }));
  const legs = [-1, 1].map((sd) => ({ sd, H: V(sd * 0.1, -0.02, 0.17) }));
  const KNEE_AXIS = V(-1, 0, 0);

  // 吊り下げのベルト（平たい帯）：吊り下げ点 → カラビナ → 肩・腰
  const strapMat = new THREE.MeshStandardMaterial({ color: '#1a1d20', roughness: 0.9 });
  const strapGeo = new THREE.BoxGeometry(1, 1, 1);
  const rigging = new THREE.Group(); // ベルトとカラビナ（機体を置いて歩くときは、体と一緒に消す）
  g.add(rigging);
  const straps = [0, 1, 2, 3, 4].map(() => {
    const m = new THREE.Mesh(strapGeo, strapMat);
    m.frustumCulled = false; m.castShadow = true;
    m.scale.setScalar(0.001);
    rigging.add(m);
    return m;
  });
  const biner = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0045, 8, 20), new THREE.MeshStandardMaterial({ color: '#9a9ea4', roughness: 0.3, metalness: 0.9, envMap: models.env || null }));
  biner.scale.set(0.62, 1, 1); biner.frustumCulled = false; biner.castShadow = true;
  rigging.add(biner);
  const HOOK = V(0, -0.028, 0), _d = V(0, 0, 0);
  const setStrap = (m, a, b, w, th) => {
    const len = _d.copy(b).sub(a).length();
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, _d.multiplyScalar(1 / len));
    m.scale.set(w, len, th);
  };
  // 体の側の付け根（パイロットの座標）：カラビナ、左右の肩、左右の腰
  const strapPts = { floater: [V(0, 0.42, -0.06), V(-0.11, 0.2, -0.33), V(0.11, 0.2, -0.33), V(-0.12, 0.2, 0.12), V(0.12, 0.2, 0.12)],
    pod: [V(0, 0.38, -0.06), V(-0.11, 0.15, -0.3), V(0.11, 0.15, -0.3), V(-0.12, 0.15, 0.14), V(0.12, 0.15, 0.14)] };

  const _inv = new THREE.Matrix4(), _t = V(0, 0, 0), _e = V(0, 0, 0), _p = V(0, 0, 0), _k = V(0, 0, 0), _a = V(0, 0, 0), _f = V(0, 0, 0);
  const _g = V(0, 0, 0), _n = V(0, 0, 0), _s = V(0, 0, 0), _toe = V(0, 0, 0), _knee = V(0, 0, 0);
  let runPhase = 0;

  // ハーネスを替える（体のモデルごと入れ替える）
  let kind = 'floater';
  const setHarness = (type) => {
    kind = rigs[type] ? type : 'floater';
    rig = rigs[kind];
    for (const [k, r] of Object.entries(rigs)) r.root.visible = k === kind;
  };
  setHarness(harness);

  // 物理の状態（f = Flight）に合わせて体と腕と脚を動かす
  const pose = (f, dt) => {
    const u = smooth(f.upright);
    sail.shape(clamp(f.lat / GP.latMax, -1, 1));

    // 体：吊り下げ点から振り子のように。地上では翼が肩に乗る（ベルトがたるむ）ぶん持ち上げる
    const slack = Math.max(0, GP.contactUp - f.contact) * u;
    pilot.position.copy(f.P);
    pilot.position.y += slack;
    const swing = Math.asin(clamp(f.fa / GP.L, -1, 1));
    const side = Math.asin(clamp(f.lat / GP.L, -1, 1));
    const fl = kind === 'floater';
    // フローターは、うつぶせでも少し頭が上がる
    pilot.rotation.set(-GP.thetaT + 0.25 * swing + u * 1.15 + (fl ? 0.2 * (1 - u) : 0), -0.25 * side, 0.6 * side);
    pilot.updateMatrix();
    _inv.copy(pilot.matrix).invert();
    if (rig.boot) rig.boot.visible = u < 0.35;
    rig.head.rotation.x = -lerp(0.55, -0.25, u); // うつぶせでは頭を起こして前を見る（モデルの x 軸はパイロットと逆向き）

    // 腕：ハングハーネスは、うつぶせではベースバー、立ったときはアップライト（ダウンチューブ）を握る。
    // フローターハーネスは、いつもアップライトを握る（うつぶせでは低い所、立つと肩の高さ）。
    // 握る所 G と、筒の向き（親指の側）を決め、手首 W をその手前に置いて、肩 → ひじ → 手首の 2 本の骨で届かせる
    for (const arm of arms) {
      const i = arm.sd < 0 ? 0 : 1;
      _s.copy(A).sub(B[i]).normalize();                 // アップライトに沿って上向き
      if (fl) _g.copy(B[i]).lerp(A, lerp(GRIP.floaterProne, GRIP.up, u));
      else {
        _g.set(arm.sd * 0.34, B[i].y, B[i].z).lerp(_e.copy(B[i]).lerp(A, GRIP.up), u);
        _s.lerp(_e.set(-arm.sd, 0, 0), 1 - u).normalize(); // ベースバーでは親指が内側
      }
      _g.applyMatrix4(_inv);
      _s.transformDirection(_inv);
      _e.copy(_g).sub(arm.S).normalize();
      _t.copy(_g).addScaledVector(_e, -HAND);            // 手首のねらい
      _e.copy(_t).sub(arm.S);
      const dist = _e.length();
      const d = clamp(dist, 0.08, UA + FA - 0.004);
      _e.multiplyScalar(1 / dist);
      const wrist = _p.copy(arm.S).addScaledVector(_e, d);
      const ca = (UA * UA + d * d - FA * FA) / (2 * UA * d);
      const sa = Math.sqrt(Math.max(0, 1 - ca * ca));
      // ひじは外・下へ出す
      _k.set(arm.sd * 0.8, -0.35, 0.5);
      _k.addScaledVector(_e, -_k.dot(_e)).normalize();
      const elbow = _a.copy(arm.S).addScaledVector(_e, UA * ca).addScaledVector(_k, UA * sa);
      _n.crossVectors(_k, _e);                           // ひじの曲がる軸
      // 手は、手首から握る所へ向ける（腕が届かないときも、手の向きだけは合わせる）
      _f.copy(_g).sub(wrist).normalize();
      _g.copy(wrist).addScaledVector(_f, HAND);
      rig.arm(i, arm.S, elbow, wrist, _g, _n, _s);
    }

    // 脚：うつぶせでは後ろへまっすぐ。立つと下へ垂らし、地面では走る
    const onGround = f.state === 'run' || f.state === 'landed' || f.state === 'ready' || f.state === 'crashed';
    const gs = Math.hypot(f.vel.x, f.vel.z);
    if (onGround) runPhase += gs * dt * 3.6;
    for (const leg of legs) {
      const ph = runPhase + (leg.sd > 0 ? Math.PI : 0);
      const run = onGround ? clamp(gs / 3, 0, 1) : 0;
      const hang = onGround ? 0 : 1;
      // フローターは脚が外に出ている：うつぶせでは太ももを少し下げ、ひざを曲げて足を上げる
      const pr = fl ? 1 - u : 0;
      const a = u * (0.42 + run * 0.6 * Math.sin(ph) - hang * (0.12 + 0.05 * leg.sd)) + pr * (0.16 + 0.03 * leg.sd);
      const k = u * (0.08 + run * 0.9 * Math.max(0, -Math.cos(ph)) + hang * (0.3 + 0.1 * leg.sd)) + pr * (0.5 - 0.06 * leg.sd);
      const knee = _knee.set(leg.H.x, leg.H.y - Math.sin(a) * TH, leg.H.z + Math.cos(a) * TH);
      const sy = -Math.sin(a - k), sz = Math.cos(a - k);  // すねの向き
      const ank = _p.set(knee.x, knee.y + sy * SH, knee.z + sz * SH);
      // 足先：うつぶせではすねの先へ伸ばし、立つと前へ向ける（くつ底が地面と平らになる角度）
      const along = lerp(0.94, 0.204, u), fwd = lerp(0.34, 0.979, u);
      _f.set(0, sy * along - sz * fwd, sz * along + sy * fwd).normalize();
      _toe.copy(ank).addScaledVector(_f, FOOT);
      rig.leg(leg.sd < 0 ? 0 : 1, leg.H, knee, ank, _toe, KNEE_AXIS);
    }

    // ベルト：吊り下げ点 → カラビナ → 肩・腰
    const sp = strapPts[kind], at = _t.copy(sp[0]).applyMatrix4(pilot.matrix);
    setStrap(straps[0], HOOK, at, 0.026, 0.006);
    biner.position.copy(at);
    biner.quaternion.copy(straps[0].quaternion);
    for (let i = 1; i < 5; i++) setStrap(straps[i], at, _p.copy(sp[i]).applyMatrix4(pilot.matrix), 0.022, 0.005);
  };

  g.userData = { pilot, rigging, head, pose, setHarness, sail: sail.mesh, rigs };
  return g;
}

// 主観視点の目の位置（パイロットの体の座標）
export const EYE = new THREE.Vector3(0, 0.03, -0.7);
