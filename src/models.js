// Blender で作ったモデル（public/models/*.glb。作り方は scripts/blender/、作り直しは node scripts/build-models.mjs）を読みこむ
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const MODELS = {};
const NAMES = ['pilot_floater', 'pilot_pod', 'launch_staff', 'field_staff', 'frame', 'sail', 'van'];
export async function loadModels(env = null, names = NAMES) {
  const loader = new GLTFLoader();
  MODELS.env = env;
  await Promise.all(names.map(async (n) => {
    const scene = (await loader.loadAsync(`models/${n}.glb`)).scene;
    scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    if (env) applyEnv(scene, env);
    MODELS[n] = scene;
  }));
  return MODELS;
}

// 金属やガラスに映る空（上は青、地平線は明るく、下は地面の色）。光る材質にだけつける
export function makeEnv(renderer) {
  const geo = new THREE.SphereGeometry(10, 32, 16), pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const sky = new THREE.Color(0.45, 0.68, 1.1), hor = new THREE.Color(1.5, 1.55, 1.6), gnd = new THREE.Color(0.2, 0.25, 0.16), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) / 10;
    if (h >= 0) c.copy(hor).lerp(sky, Math.pow(h, 0.45)); else c.copy(hor).multiplyScalar(0.5).lerp(gnd, Math.min(1, -h * 5));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, toneMapped: false })));
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(sc, 0.03).texture;
  pm.dispose(); geo.dispose();
  return env;
}
export function applyEnv(root, env, k = 1) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (m.metalness > 0.25 || m.roughness < 0.4) { m.envMap = env; m.envMapIntensity = k; }
  });
}

// 人のモデルは立った姿（glTF：Y が上、+Z が前、足の裏が y = 0）。パイロットの座標（重心が原点・うつぶせで頭が -Z・背中が +Y）へは、
// 軸 (0, 1, -1) のまわりに半回転して、Z0 だけずらす：(x, y, z)パイロット = (-x, -z, Z0 - y)モデル
export const Z0 = 1.15;
const TO_PILOT = new THREE.Quaternion(0, Math.SQRT1_2, -Math.SQRT1_2, 0);

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _q = new THREE.Quaternion();
// 向き y と、それにほぼ直角な目印 r から、回転を作る（骨の「伸びる向き」と「ひねり」を決める）
function basisQuat(y, r, out) {
  _y.copy(y).normalize();
  _x.copy(r).addScaledVector(_y, -r.dot(_y)).normalize();
  _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

// パイロットの体：皮（Body）を骨で動かす。骨は親子になっていないので、関節の位置から 1 本ずつ置く
// 使い方：arm() / leg() に、パイロットの座標での関節の位置を渡す
export class HumanRig {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.quaternion.copy(TO_PILOT);
    this.root.position.set(0, 0, Z0);
    this.root.add(scene);
    this.root.updateMatrixWorld(true);
    const get = (n) => scene.getObjectByName(n);
    const rigNode = get('upperarmL').parent;
    this.inv = rigNode.matrixWorld.clone().invert();           // パイロットの座標 → 骨の座標
    this.invQ = new THREE.Quaternion().setFromRotationMatrix(this.inv);
    this.head = get('Head');
    this.boot = get('Boot') || null;
    // 皮は骨と一緒に大きく動くので、画面の外かどうかの判定はしない
    scene.traverse((o) => { if (o.isSkinnedMesh) o.frustumCulled = false; });
    const mk = (bone, to, ref) => {
      // 置いたままの姿での「伸びる向き」と目印から、あとで使う下ごしらえ（今の向き × pre = 骨の回転）
      const y0 = to.clone().sub(bone.position);
      return { bone, len: y0.length(), pre: basisQuat(y0, ref, new THREE.Quaternion()).invert().multiply(bone.quaternion) };
    };
    this.sides = ['L', 'R'].map((s) => {
      const P = (n) => get(n + s).position;
      const S = P('upperarm'), E = P('forearm'), W = P('hand'), G = P('hand_end'), H = P('thigh'), K = P('shin'), A = P('foot'), T = P('foot_end');
      const nArm = E.clone().sub(S).cross(W.clone().sub(E)).normalize();   // ひじの曲がる軸
      const nLeg = K.clone().sub(H).cross(A.clone().sub(K)).normalize();   // ひざの曲がる軸
      const thumb = P('hand_ax').clone().sub(G).normalize();               // にぎった筒の向き（小指 → 親指）
      return {
        upperarm: mk(get('upperarm' + s), E, nArm), forearm: mk(get('forearm' + s), W, nArm), hand: mk(get('hand' + s), G, thumb),
        thigh: mk(get('thigh' + s), K, nLeg), shin: mk(get('shin' + s), A, nLeg), foot: mk(get('foot' + s), T, nLeg),
      };
    });
    const s = this.sides[0];
    this.UA = s.upperarm.len; this.FA = s.forearm.len; this.HAND = s.hand.len;
    this.TH = s.thigh.len; this.SH = s.shin.len; this.FOOT = s.foot.len;
  }

  // 骨 1 本：根もと a から b へ向け、ひねりは ref に合わせる（どれもパイロットの座標）
  _set(b, a, to, ref) {
    b.bone.position.copy(_p.copy(a).applyMatrix4(this.inv));
    _d.copy(to).sub(a).applyQuaternion(this.invQ);
    _r.copy(ref).applyQuaternion(this.invQ);
    b.bone.quaternion.copy(basisQuat(_d, _r, _q)).multiply(b.pre);
  }

  // 腕：i = 0 左・1 右。肩 S → ひじ E → 手首 W → にぎる筒の中心 G。n = ひじの曲がる軸、thumb = 筒の向き（親指の側）
  arm(i, S, E, W, G, n, thumb) {
    const s = this.sides[i];
    this._set(s.upperarm, S, E, n);
    this._set(s.forearm, E, W, n);
    this._set(s.hand, W, G, thumb);
  }

  // 脚：股 H → ひざ K → 足首 A → つま先 T。n = ひざの曲がる軸
  leg(i, H, K, A, T, n) {
    const s = this.sides[i];
    this._set(s.thigh, H, K, n);
    this._set(s.shin, K, A, n);
    this._set(s.foot, A, T, n);
  }
}
