// Wills Wing Falcon 3 170 の寸法。物理（physics.js）と見た目（glider.js）の両方がここを使う
// 出典：willswing.com の Falcon 3 / Falcon 4 の諸元（面積 15.8 m²・翼幅 9.3 m・機体 22 kg・吊り下げ 63〜100 kg）
// 機体の座標：原点 = 吊り下げ点（キール上）、前 = -Z、上 = +Y、右 = +X。キールは Z 軸に沿う
export const DEG = Math.PI / 180;

export const F3 = {
  name: 'Wills Wing Falcon 3 170',
  area: 15.8,          // m²
  span: 9.3,           // m
  noseAngle: 120 * DEG,
  rootChord: 2.6,      // キール上のセイルの長さ
  tipChord: 0.8,
  wingMass: 22.2,      // kg
  hookInMin: 63, hookInMax: 100,
  vne: 85, va: 74,     // km/h（Falcon 3：53 mph / 46 mph）
  hang: 1.49,          // ノーズ → 吊り下げ点（トリム速度が合うように scripts/polar.mjs で決めた）
  keelLen: 3.2,
  dihedral: 4.5 * DEG, // 前縁の上がり（見た目）
  dihedralEff: 8 * DEG, // 飛んでいるときの効き（荷重で翼がしなって上がるぶんを含む。手放しで傾きが保たれるように合わせた）
  washout: 15 * DEG,   // 翼端のねじり下げ
  kingpost: 1.15,
  frameH: 1.5,         // コントロールフレームの高さ（キールに垂直に）
  frameRake: 0.50,     // ベースバーが頂点より前に出る量
  frameApex: -0.1,     // 頂点の位置（吊り下げ点より少し前）
  baseBar: 1.37,       // ベースバーの長さ
  xbarAt: 0.58,        // クロスバーが前縁に付く位置（前縁の長さに対する割合）
};

export const HS = F3.span / 2;
export const LE_SWEEP = Math.PI / 2 - F3.noseAngle / 2; // 前縁の後退角（30°）

// 翼の付け根 (s=0) から翼端 (s=1) までの断面。x は片側の距離（符号なし）
export function station(s) {
  const x = s * HS;
  const chord = F3.rootChord + (F3.tipChord - F3.rootChord) * s;
  return {
    x,
    y: x * Math.tan(F3.dihedral),
    zLE: x * Math.tan(LE_SWEEP) - F3.hang,
    chord,
    twist: -F3.washout * Math.pow(s, 1.25),
  };
}

// 1/4 翼弦の線の後退角
const r0 = station(0), r1 = station(1);
export const QC_SWEEP = Math.atan2((r1.zLE + 0.25 * r1.chord) - (r0.zLE + 0.25 * r0.chord), HS);

// --- セイルの形 ---
export const NB = 7; // バテン（セイルの中の骨）の本数（片側）
// バテンの位置（付け根 0 → 翼端 1）と、バテンで区切った「間」の端
export const BATTENS = Array.from({ length: NB }, (_, i) => (i + 1 - 0.02) / NB * 0.97);
const BAYS = [0, ...BATTENS, 1];
const smooth01 = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
// バテンとバテンの間で 0 → 1 → 0 と変わる山（布はバテンの間でふくらみ、後縁はえぐれる）
function bay(s) {
  let i = 0;
  while (i < BAYS.length - 2 && s > BAYS[i + 1]) i++;
  return Math.sin(Math.PI * Math.min(1, Math.max(0, (s - BAYS[i]) / (BAYS[i + 1] - BAYS[i]))));
}
// セイルの上の 1 点（機体の座標）。side = ±1、s = 付け根→翼端、t = 前縁→後縁、
// shift = ビローシフト（体を横へ寄せたときの翼端のねじれの片寄り。rad。physics.js の GP.billow × 体の横の位置）
export function sailPoint(side, s, t, shift = 0, out = [0, 0, 0]) {
  const st = station(s);
  const round = smooth01((s - 0.9) / 0.1), b = bay(s) * (1 - round);
  const c = st.chord * (1 - 0.3 * round) * (1 - 0.045 * b * t * t * t);   // 後縁はバテンの間でえぐれる
  const eps = st.twist - side * shift * s;
  const camber = (0.085 * Math.sin(Math.PI * Math.pow(t, 0.7)) * (1 - 0.35 * s) + 0.013 * b * Math.pow(t, 0.8) * (1 - 0.4 * t)) * c; // 反り＋バテンの間のふくらみ
  const d = c * t, ce = Math.cos(eps), se = Math.sin(eps);
  out[0] = side * st.x; out[1] = st.y + 0.035 - d * se + camber * ce; out[2] = st.zLE + d * ce + camber * se;
  return out;
}

// 骨組みのつなぎ目の位置（機体の座標）。見た目（glider.js）と Blender のモデル（scripts/blender/）の両方がここを使う
export function framePoints() {
  const tip = station(0.985);
  const N = [0, 0, -F3.hang];                    // ノーズ
  const R = [0, 0, F3.keelLen - F3.hang];        // キールの後ろの端
  const T = [-1, 1].map((sd) => [sd * tip.x, tip.y, tip.zLE + 0.03]); // 前縁の端
  const J = T.map((t) => N.map((n, i) => n + (t[i] - n) * F3.xbarAt)); // クロスバーが前縁に付く所
  const XC = [0, -0.05, -0.28];                  // クロスバーの中央（キールの下）
  const K = [0, F3.kingpost, -0.14];             // キングポストの上
  const A = [0, -0.03, F3.frameApex];            // コントロールフレームの頂点
  const B = [-1, 1].map((sd) => [sd * F3.baseBar / 2, -F3.frameH, F3.frameApex - F3.frameRake]); // ベースバーの両端
  return { N, R, T, J, XC, K, A, B, wheelX: F3.baseBar / 2 - 0.12, wheelR: 0.1 };
}
