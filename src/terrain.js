// 地形の計算：足尾山（茨城県）の実際の標高と、航空写真から読んだ森の場所。画面なしの試験（scripts/）からも使う
// 座標：原点 = NASA 足尾山ハンググライダーテイクオフ（Google マップの地点）、x = 東へ、z = 南へ、y = 標高（m）
// 出典：地理院タイル（標高タイル・全国最新写真（シームレス））を加工して作成（scripts/fetch-terrain.mjs・fetch-photo.mjs）
// 見た目（地面の絵・木・家・草）は src/scenery.js と src/grass.js
import * as THREE from 'three';
import { ASHIO } from './data/ashio.js';
import { LANDCOVER } from './data/landcover.js';

function decode(g) {
  const bin = atob(g.b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Int16Array(u8.buffer);
}
const NG = ASHIO.near, FG = ASHIO.far;
const NH = decode(NG), FH = decode(FG);
// 離陸場・着陸場のまわりの細かい標高（5 m ごと）
const FINE = ASHIO.fine.map((g) => ({ ...g, H: decode(g), x1: g.x0 + (g.nx - 1) * g.step, z1: g.z0 + (g.nz - 1) * g.step }));
export const NEAR = { x0: NG.x0, z0: NG.z0, w: (NG.nx - 1) * NG.step, d: (NG.nz - 1) * NG.step, step: NG.step, nx: NG.nx, nz: NG.nz };
NEAR.cx = NEAR.x0 + NEAR.w / 2; NEAR.cz = NEAR.z0 + NEAR.d / 2;
// --- 場所 ---
// 位置は国土地理院の地図データ（道・建物）と航空写真、Google ストリートビューで見た様子から決めた。bearing = 走り出す方位（北 0°・東 90°）
// field = 着陸場とみなす四角（結果の「着陸場の中」の判定に使う）、target = ターゲット（Google マップの地点）
// base = 車を停める場所、road = 電柱が並ぶ道 [x1, z1, x2, z2]
// 山頂は、尾根の上を南北に通る道をはさんで、東に広い芝の斜面（東の離陸場）、西に道のすぐ脇の台（西の離陸場）がある
export const SITES = {
  east: {
    name: '東ランディング',
    // 地図データに載っている離陸台（13 m × 3 m、方位 113°）の上の端。deck = 台の長さ・幅、flat = 立つ所から先の水平な部分の長さ、
    // over = 台の先が斜面から浮いている高さ（本人の動画から：上は水平に張り出し、その先の斜めの部分も地面より高い。数字は見当）
    launch: { x: 24.1, z: -17.6, bearing: 113, deck: { len: 13.1, w: 3, flat: 2, over: 1.5 } },
    // 離陸台の前の、木を払ってある芝の斜面（写真から輪郭をなぞった。道の東のへりから始まる）
    clearing: [[25.5, -41.8], [51.4, -38.5], [80.3, -26.4], [104.3, -11.1], [128.4, 8.2], [132.2, 20.2], [121.6, 33.7], [104.3, 37], [80.3, 32.2], [52.9, 33.7], [8.2, 42.3], [1.4, 26.9], [-2, 2.9], [12, -24]],
    target: { x: 1878, z: 2090 },
    field: { x: 1898, z: 2070, hw: 78, hl: 50 }, // 北の道と南の水路にはさまれた田んぼの区画
    base: { x: 1863, z: 2022, hw: 14, hl: 4, yaw: Math.PI / 2 },
    road: [2178, 1997, 1708, 2026.3],
  },
  west: {
    name: '西 LD',
    // ストリートビューで見た、道の西のへり（石の車止めの先）にある台。位置と向きは目で見た見当（guess）
    launch: { x: -12, z: -1, bearing: 268, deck: { len: 8, w: 3, flat: 1.5, over: 1.6 }, guess: true },
    // 台の前の、木を払ってある斜面（低い草とススキ）。範囲は見当
    clearing: [[-8, -13], [-30, -22], [-90, -30], [-170, -34], [-170, 26], [-90, 22], [-30, 16], [-8, 11]],
    target: { x: -2734, z: -867 },
    field: { x: -2779, z: -865, hw: 80, hl: 42 }, // 北の農道の南側の畑
    base: { x: -2759, z: -897.2, hw: 14, hl: 3, yaw: Math.PI / 2 },
    road: [-2974, -1107, -2977, -907],
  },
};
// 西 LD の東 350 m、山すその太陽光発電所（西 LD へ飛ぶ途中に見える）。国土地理院の写真は建つ前のもので、草地だった所。
// 範囲はおおよその見当（パネルの列は東西、南向き）。森・木はここには生やさない
export const SOLAR = [
  [[-2420, -698], [-2287, -660], [-2263, -624], [-2321, -534], [-2367, -551], [-2468, -591]],
  [[-2446, -746], [-2410, -746], [-2358, -712], [-2287, -710], [-2263, -700], [-2248, -632], [-2260, -630], [-2285, -665], [-2364, -691], [-2437, -715], [-2453, -730]],
  [[-2260, -611], [-2238, -568], [-2220, -481], [-2250, -473], [-2316, -520], [-2281, -586]],
];
// 山頂の、道の西側の舗装した広場（車を停める所。石の車止めが並ぶ）。範囲は見当
export const SUMMIT_PAD = [[-6.5, -7], [-11.5, -5], [-12.5, 4], [-11.5, 16], [-8.5, 27], [-4, 29], [-6.8, 10]];
for (const s of Object.values(SITES)) {
  const b = s.launch.bearing * Math.PI / 180;
  s.launch.dir = { x: Math.sin(b), z: -Math.cos(b) };
}
// いま選んでいる離陸場・着陸場（setSite で中身を入れ替える。ほかのファイルはこれを見る）
export const LAUNCH = { x: 0, z: 0, dir: { x: 1, z: 0 } };
export const FIELD = { x: 0, z: 0, hw: 0, hl: 0 };
export const TARGET = { x: 0, z: 0 };
export const BASE = { x: 0, z: 0, hw: 0, hl: 0 };
export const SITE = { key: 'east' };
export function setSite(key) {
  const s = SITES[key] || SITES.east;
  SITE.key = SITES[key] ? key : 'east';
  Object.assign(LAUNCH, { x: s.launch.x, z: s.launch.z, dir: s.launch.dir });
  Object.assign(FIELD, s.field); Object.assign(TARGET, s.target); Object.assign(BASE, s.base);
}
setSite('east');
export const ROADS = Object.values(SITES).map((s) => s.road);
const ALL_SITES = Object.values(SITES);

// --- 雑音（ノイズ） ---
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
export function hash(ix, iy) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
export function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
export function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * (vnoise(x * f, y * f) * 2 - 1);
    f *= 2.03; a *= 0.5;
  }
  return s;
}
export function rng(seed) { // mulberry32
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- 高さ ---
const cub = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
// 格子の標高をなめらかにつなぐ（fx, fz は格子の座標。まわり 1 点ぶんの余裕が要る）
function gridH(H, nx, fx, fz) {
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  let o = (j - 1) * nx + i - 1;
  const r0 = cub(H[o], H[o + 1], H[o + 2], H[o + 3], u); o += nx;
  const r1 = cub(H[o], H[o + 1], H[o + 2], H[o + 3], u); o += nx;
  const r2 = cub(H[o], H[o + 1], H[o + 2], H[o + 3], u); o += nx;
  const r3 = cub(H[o], H[o + 1], H[o + 2], H[o + 3], u);
  return cub(r0, r1, r2, r3, v) * 0.1;
}
// 遠く：160 m ごとの標高
function farH(x, z) {
  const fx = clamp((x - FG.x0) / FG.step, 0, FG.nx - 1.001), fz = clamp((z - FG.z0) / FG.step, 0, FG.nz - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, o = j * FG.nx + i;
  return ((FH[o] * (1 - u) + FH[o + 1] * u) * (1 - v) + (FH[o + FG.nx] * (1 - u) + FH[o + FG.nx + 1] * u) * v) * 0.1;
}
const EDGE = 300; // 近く（10 m）と遠く（160 m）をなめらかにつなぐ幅
const FEDGE = 60; // 細かい所（5 m）と近く（10 m）をつなぐ幅
function baseH(x, z) {
  const fx = (x - NG.x0) / NG.step, fz = (z - NG.z0) / NG.step;
  const m = Math.min(fx - 1, NG.nx - 2 - fx, fz - 1, NG.nz - 2 - fz) * NG.step; // 近くの範囲の内側へどれだけ入っているか
  if (m <= 0.01) return farH(x, z);
  const hn = gridH(NH, NG.nx, fx, fz);
  if (m >= EDGE) return hn;
  const w = smoothstep(0, EDGE, m);
  return farH(x, z) * (1 - w) + hn * w;
}
function rawH(x, z) {
  for (const p of FINE) {
    const m = Math.min(x - p.x0, p.x1 - x, z - p.z0, p.z1 - z) - p.step;
    if (m <= 0) continue;
    const hf = gridH(p.H, p.nx, (x - p.x0) / p.step, (z - p.z0) / p.step);
    if (m >= FEDGE) return hf;
    const hb = baseH(x, z);
    return hb + (hf - hb) * smoothstep(0, FEDGE, m);
  }
  return baseH(x, z);
}
// 山頂の、道の西の広場（車を停める所）は平らにならす：道ぎわの高さに合わせ、へりの 1.5 m で元の斜面へ戻す
// （高さのデータは 5 m ごとなので、平らな広場と土手がなだらかな斜面になってしまっている）
const padEdgeX = (z) => (z < 10 ? -6.5 - 0.3 * (z + 7) / 17 : -6.8 + 2.8 * (z - 10) / 19);
// 地面の高さ（離陸台をふくまない）。景色の網・木・風はこれを使う
export function groundAt(x, z) {
  const h = rawH(x, z);
  if (x > -14 && x < -3 && z > -8 && z < 30) {
    const d = -outside(SUMMIT_PAD, x, z);
    if (d > 0) return h + (rawH(padEdgeX(z), z) - h) * smoothstep(0, 1.5, d);
  }
  return h;
}

// --- 離陸台（ランチャー台）：上は水平に張り出し、その先は斜めに下る。どちらも地面より高い ---
// 台の上の面：立つ所の 1.5 m 後ろ（DECK_BACK）で地面と同じ高さ → flat まで水平 → 丸くつないで → 一定の傾きで先まで
export const DECK_BACK = 1.5, DECK_ROUND = 1.5;
for (const s of Object.values(SITES)) {
  const L = s.launch, D = L.deck;
  D.y0 = groundAt(L.x - L.dir.x * DECK_BACK, L.z - L.dir.z * DECK_BACK);
  D.slope = (D.y0 - (groundAt(L.x + L.dir.x * D.len, L.z + L.dir.z * D.len) + D.over)) / (D.len - D.flat);
}
// 台の面の高さ（v = 立つ所から前への距離）と、その傾き（out に入れる）
export function deckProfile(D, v, out = null) {
  const a = D.flat - DECK_ROUND, t = v - a;
  const q = t <= 0 ? 0 : t < 2 * DECK_ROUND ? t * t / (4 * DECK_ROUND) : v - D.flat;
  if (out) out.slope = -D.slope * (t <= 0 ? 0 : t < 2 * DECK_ROUND ? t / (2 * DECK_ROUND) : 1);
  return D.y0 - D.slope * q;
}
const _dk = { slope: 0, L: null };
// (x, z) が台の上なら面の高さ、外なら -Infinity。info に傾きと台を入れる
export function deckAt(x, z, info = null) {
  for (const s of ALL_SITES) {
    const L = s.launch, D = L.deck, dx = x - L.x, dz = z - L.z;
    if (Math.abs(dx) > 16 || Math.abs(dz) > 16) continue;
    const v = dx * L.dir.x + dz * L.dir.z, u = -dx * L.dir.z + dz * L.dir.x;
    if (v < -DECK_BACK || v > D.len || Math.abs(u) > D.w / 2) continue;
    if (info) info.L = L;
    return deckProfile(D, v, info);
  }
  return -Infinity;
}
// 立てる面の高さ：地面か、離陸台の上。飛ぶ計算（physics.js）と歩くときはこれを使う
export function heightAt(x, z) {
  const g = groundAt(x, z);
  if (Math.abs(x) > 50 || Math.abs(z) > 50) return g;
  return Math.max(g, deckAt(x, z));
}

export function normalAt(x, z, out = new THREE.Vector3()) {
  if (Math.abs(x) < 50 && Math.abs(z) < 50) {
    const d = deckAt(x, z, _dk);
    if (d > -1e9 && d >= groundAt(x, z)) return out.set(-_dk.slope * _dk.L.dir.x, 1, -_dk.slope * _dk.L.dir.z).normalize(); // 台の上は、台の面の向き
  }
  const e = 1.5;
  const hl = groundAt(x - e, z), hr = groundAt(x + e, z);
  const hd = groundAt(x, z - e), hu = groundAt(x, z + e);
  return out.set(hl - hr, 2 * e, hd - hu).normalize();
}

// 傾き（高さ ÷ 水平の距離）。近くは 10 m の格子で一度だけ計算しておく
let SL = null;
function slopeGrid() {
  SL = new Float32Array(NG.nx * NG.nz);
  for (let j = 0; j < NG.nz; j++) for (let i = 0; i < NG.nx; i++) {
    const x = NG.x0 + i * NG.step, z = NG.z0 + j * NG.step, e = 10;
    SL[j * NG.nx + i] = Math.hypot(baseH(x + e, z) - baseH(x - e, z), baseH(x, z + e) - baseH(x, z - e)) / (2 * e);
  }
}
const inNear = (fx, fz) => fx >= 0 && fz >= 0 && fx <= NG.nx - 1.001 && fz <= NG.nz - 1.001;
const bil = (A, fx, fz) => {
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, o = j * NG.nx + i;
  return (A[o] * (1 - u) + A[o + 1] * u) * (1 - v) + (A[o + NG.nx] * (1 - u) + A[o + NG.nx + 1] * u) * v;
};
export function slopeAt(x, z) {
  const fx = (x - NG.x0) / NG.step, fz = (z - NG.z0) / NG.step;
  if (!inNear(fx, fz)) {
    const e = 160;
    return Math.hypot(farH(x + e, z) - farH(x - e, z), farH(x, z + e) - farH(x, z - e)) / (2 * e) * 1.6; // 粗い格子は傾きがなまるぶんを戻す
  }
  if (!SL) slopeGrid();
  return bil(SL, fx, fz);
}

// --- 森・建物（航空写真から読んだもの。10 m ごと） ---
const LCF = new Float32Array(NG.nx * NG.nz), LCB = new Float32Array(NG.nx * NG.nz);
{
  const bin = atob(LANDCOVER.rle);
  for (let i = 0, k = 0; i < bin.length; i += 2) {
    const v = bin.charCodeAt(i), n = bin.charCodeAt(i + 1);
    LCF.fill((v >> 4) / 15, k, k + n); LCB.fill((v & 15) / 15, k, k + n); k += n;
  }
}
// 写真に写っている森の割合（0〜1）。写真の無い遠くは、傾きと高さから決める
export function forestAt(x, z) {
  const fx = (x - NG.x0) / NG.step, fz = (z - NG.z0) / NG.step;
  if (inNear(fx, fz)) return bil(LCF, fx, fz);
  return Math.max(smoothstep(0.07, 0.16, slopeAt(x, z)), smoothstep(140, 200, groundAt(x, z)));
}
// 写真に写っている建物・道・舗装の割合（0〜1）
export function builtAt(x, z) {
  const fx = (x - NG.x0) / NG.step, fz = (z - NG.z0) / NG.step;
  return inNear(fx, fz) ? bil(LCB, fx, fz) : 0;
}

const inRect = (x, z, r, pad = 0) => Math.abs(x - r.x) < r.hw + pad && Math.abs(z - r.z) < r.hl + pad;
export function inField(x, z) { return inRect(x, z, FIELD); }
const ALL = Object.values(SITES);
// 多角形の外へどれだけ出ているか（m。内側は負の値）
function outside(poly, x, z) {
  let best = 1e9, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, z1] = poly[j], [x2, z2] = poly[i], dx = x2 - x1, dz = z2 - z1;
    const t = clamp(((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - x1 - dx * t, z - z1 - dz * t));
    if ((z1 > z) !== (z2 > z) && x < x1 + (z - z1) / dz * dx) inside = !inside;
  }
  return inside ? -best : best;
}
// 多角形の中か（へりから pad m 外まで含める）
export function inPoly(poly, x, z, pad = 0) { return outside(poly, x, z) < pad; }
export function polyOutside(poly, x, z) { return outside(poly, x, z); }

// ソーラーパネルの範囲の中か（へりから pad m 外まで含める）
export function inSolar(x, z, pad = 0) {
  if (x < -2480 - pad || x > -2210 + pad || z < -750 - pad || z > -465 + pad) return false;
  return SOLAR.some((p) => outside(p, x, z) < pad);
}

// 森の濃さ（0〜1）。写真の森から、離陸場の前の斜面・着陸場・車を停める場所を除く
export function forestMask(x, z) {
  let f = forestAt(x, z);
  if (f <= 0) return 0;
  if (inSolar(x, z, 6)) return 0;
  for (const st of ALL) {
    if (Math.abs(x - st.launch.x) < 260 && Math.abs(z - st.launch.z) < 260) {
      f *= smoothstep(-2, 7, outside(st.clearing, x, z));
    }
    if (inRect(x, z, st.field, 15) || inRect(x, z, st.base, 10)) return 0;
  }
  return f;
}

// そこが森か（1 = 森、0 = 森でない）。木への衝突の判定に使う
export function canopyAt(x, z) { return forestMask(x, z) > 0.5 ? 1 : 0; }

// 落葉樹の多さ（0〜1）。秋に色づき、冬に葉を落とす場所。地面の絵と木の色の両方がこれを使う
export function decidAt(x, z) { return smoothstep(0.5, 0.78, fbm(x / 220 - 4, z / 220, 3) * 0.5 + 0.5); }
