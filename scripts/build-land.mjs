// 航空写真（.cache/gsi-photo/near.rgba）と地図データ（src/data/mapvec.js）から、地面の「種類」と田畑の「区画」を読み取って
// public/terrain/land.png（2 m ごと。R = 種類、G・B = 区画の番号）と public/terrain/parcels.png（区画ごとの向き・作物・明るさ）を作る
// ゲームは写真そのものは使わず、この 2 枚から地面を作りものとして描く
// 使い方：node scripts/fetch-photo.mjs → node scripts/fetch-vector.mjs → node scripts/build-land.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { NEAR, SITES, SUMMIT_PAD, SOLAR, heightAt, slopeAt, forestAt, builtAt, polyOutside } from '../src/terrain.js';
import { MAPVEC } from '../src/data/mapvec.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RES = 2, W = Math.round(NEAR.w / RES), H = Math.round(NEAR.d / RES);
const PW = 3952, PH = 3120; // near.rgba の大きさ（scripts/fetch-photo.mjs の PHOTOS.near）
const photo = fs.readFileSync(path.join(ROOT, '.cache', 'gsi-photo', 'near.rgba'));
if (photo.length !== PW * PH * 4) throw new Error('near.rgba の大きさが違う。先に node scripts/fetch-photo.mjs');

// 種類の番号（src/scenery.js のシェーダーと同じ）
export const C = { FOREST: 0, GRASS: 1, FIELD: 2, BARE: 3, YARD: 4, ROAD: 5, WATER: 6, MOWN: 7, DIRT: 8 };
const wx = (i) => NEAR.x0 + (i + 0.5) * RES, wz = (j) => NEAR.z0 + (j + 0.5) * RES;

// --- 1. 写真を 2 m ごとの色にする（まわり 3×3 をならす） ---
console.log(`地面の地図 ${W} × ${H}（${RES} m ごと）`);
const col = new Uint8Array(W * H * 3);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const px = Math.min(PW - 2, Math.max(1, Math.floor((i + 0.5) / W * PW))), py = Math.min(PH - 2, Math.max(1, Math.floor((j + 0.5) / H * PH)));
  let r = 0, g = 0, b = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const o = ((py + dy) * PW + px + dx) * 4; r += photo[o]; g += photo[o + 1]; b += photo[o + 2]; }
  const o = (j * W + i) * 3;
  col[o] = r / 9; col[o + 1] = g / 9; col[o + 2] = b / 9;
}

// --- 2. 森・建物・傾き ---
const cls = new Uint8Array(W * H).fill(255), id = new Uint16Array(W * H);
const forest = new Uint8Array(W * H), built = new Uint8Array(W * H), steep = new Uint8Array(W * H);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const x = wx(i), z = wz(j), k = j * W + i;
  forest[k] = forestAt(x, z) * 255; built[k] = builtAt(x, z) * 255; steep[k] = Math.min(255, slopeAt(x, z) * 400);
}

// --- 3. 道・川・水面を先に塗る（区画の境い目になる） ---
function stamp(ax, az, bx, bz, r, c) {
  const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - NEAR.x0) / RES)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + r - NEAR.x0) / RES));
  const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r - NEAR.z0) / RES)), j1 = Math.min(H - 1, Math.ceil((Math.max(az, bz) + r - NEAR.z0) / RES));
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = wx(i), z = wz(j), t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= r) cls[j * W + i] = c;
  }
}
function fill(poly, c, keep) { // poly = [[x, z], …]
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const i0 = Math.max(0, Math.floor((x0 - NEAR.x0) / RES)), i1 = Math.min(W - 1, Math.ceil((x1 - NEAR.x0) / RES));
  const j0 = Math.max(0, Math.floor((z0 - NEAR.z0) / RES)), j1 = Math.min(H - 1, Math.ceil((z1 - NEAR.z0) / RES));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = j * W + i;
    if (keep && keep.includes(cls[k])) continue;
    if (polyOutside(poly, wx(i), wz(j)) < 0) { cls[k] = c; id[k] = 0; }
  }
}
const pairs = (a, from = 0) => { const p = []; for (let i = from; i < a.length; i += 2) p.push([a[i], a[i + 1]]); return p; };
for (const r of MAPVEC.rivers) { const p = pairs(r); for (let i = 1; i < p.length; i++) stamp(...p[i - 1], ...p[i], 1.0, C.WATER); }
for (const w of MAPVEC.waters) fill(pairs(w), C.WATER);
for (const r of MAPVEC.roads) {
  if (r[1] !== 0) continue; // 徒歩道・トンネルは塗らない
  const p = pairs(r, 2);
  for (let i = 1; i < p.length; i++) stamp(...p[i - 1], ...p[i], r[0] / 2 + 0.4, C.ROAD);
}

// 家のまわり（庭・敷地）：地図の建物から 9 m 以内
const yard = new Uint8Array(W * H);
for (const [bx, bz, bw, bd, deg] of MAPVEC.builds) {
  const a = deg * Math.PI / 180, ux = Math.cos(a), uz = Math.sin(a), R = 9, ext = Math.hypot(bw, bd) / 2 + R;
  const i0 = Math.max(0, Math.floor((bx - ext - NEAR.x0) / RES)), i1 = Math.min(W - 1, Math.ceil((bx + ext - NEAR.x0) / RES));
  const j0 = Math.max(0, Math.floor((bz - ext - NEAR.z0) / RES)), j1 = Math.min(H - 1, Math.ceil((bz + ext - NEAR.z0) / RES));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = wx(i) - bx, dz = wz(j) - bz, u = Math.abs(dx * ux + dz * uz) - bw / 2, v = Math.abs(-dx * uz + dz * ux) - bd / 2;
    if (Math.hypot(Math.max(u, 0), Math.max(v, 0)) < R) yard[j * W + i] = 1;
  }
}

// --- 4. 田畑の区画：平らで森でない所を、写真の色が似た所どうしでまとめる ---
const veg = (k) => { const r = col[k * 3], g = col[k * 3 + 1], b = col[k * 3 + 2]; return g - Math.max(r, b); }; // 緑っぽさ
const cand = (k) => cls[k] === 255 && forest[k] < 100 && steep[k] < 56 && !yard[k];
const MAXPX = 5200, MINPX = 55, T_MEAN = 34, T_STEP = 20;
const stack = new Int32Array(W * H);
const parcels = [null]; // 1 から
const mark = new Uint8Array(W * H); // 1 = 調べた（小さすぎて区画にしなかった所も含む）
for (let k0 = 0; k0 < W * H; k0++) {
  if (mark[k0] || !cand(k0)) continue;
  let n = 0, top = 0, sr = 0, sg = 0, sb = 0;
  const mine = [];
  stack[top++] = k0; mark[k0] = 1;
  while (top) {
    const k = stack[--top];
    mine.push(k);
    const r = col[k * 3], g = col[k * 3 + 1], b = col[k * 3 + 2];
    sr += r; sg += g; sb += b; n++;
    if (n >= MAXPX) continue; // 大きくなりすぎたら、広げるのをやめる（残りは別の区画になる）
    const mr = sr / n, mg = sg / n, mb = sb / n, i = k % W, j = (k - i) / W;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
      const q = jj * W + ii;
      if (mark[q] || !cand(q)) continue;
      const qr = col[q * 3], qg = col[q * 3 + 1], qb = col[q * 3 + 2];
      if (Math.abs(qr - r) + Math.abs(qg - g) + Math.abs(qb - b) > T_STEP) continue; // となりと色が急に変わる所（あぜ・道）は越えない
      if (Math.abs(qr - mr) + Math.abs(qg - mg) + Math.abs(qb - mb) > T_MEAN) continue; // 区画の平均から離れすぎた色は入れない
      mark[q] = 1; stack[top++] = q;
    }
  }
  if (n < MINPX || parcels.length > 65534) continue;
  const pid = parcels.length;
  let sx = 0, sz = 0;
  for (const k of mine) { id[k] = pid; cls[k] = C.FIELD; sx += k % W; sz += (k - k % W) / W; }
  const cx = sx / n, cz = sz / n;
  let xx = 0, zz = 0, xz = 0;
  for (const k of mine) { const dx = k % W - cx, dz = (k - k % W) / W - cz; xx += dx * dx; zz += dz * dz; xz += dx * dz; }
  parcels.push({ n, x: wx(cx - 0.5), z: wz(cz - 0.5), ang: 0.5 * Math.atan2(2 * xz, xx - zz), r: sr / n, g: sg / n, b: sb / n });
}
console.log(`区画 ${parcels.length - 1}（平均 ${(parcels.slice(1).reduce((s, p) => s + p.n, 0) / (parcels.length - 1) * RES * RES).toFixed(0)} m²）`);

// 区画にならなかった小さな所（あぜ・色むら）を、となりの区画に入れる。そのあと、でこぼこのへりをならす
for (let pass = 0; pass < 10; pass++) {
  const add = [];
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i;
    if (id[k] || !cand(k)) continue;
    const n = id[k - 1] || id[k + 1] || id[k - W] || id[k + W];
    if (n) add.push(k, n);
  }
  for (let a = 0; a < add.length; a += 2) { id[add[a]] = add[a + 1]; cls[add[a]] = C.FIELD; }
  if (!add.length) break;
}
for (let pass = 0; pass < 3; pass++) {
  const next = id.slice();
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i;
    if (!id[k]) continue;
    // まわり 8 つのうち、同じ番号がいちばん多いものに合わせる
    const nb = [id[k - W - 1], id[k - W], id[k - W + 1], id[k - 1], id[k + 1], id[k + W - 1], id[k + W], id[k + W + 1]];
    let best = id[k], bc = 0;
    for (const v of nb) { if (!v) continue; let c = 0; for (const w of nb) if (w === v) c++; if (c > bc) { bc = c; best = v; } }
    if (bc >= 5) next[k] = best;
  }
  id.set(next);
}

// 区画どうしの境い目に、あぜ（草）を 1 画素入れる
for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
  const k = j * W + i;
  if (!id[k]) continue;
  const a = id[k + 1], b = id[k + W];
  if ((a && a !== id[k]) || (b && b !== id[k])) { id[k] = 0; cls[k] = C.GRASS; }
}

// --- 5. 残り：森・家のまわり・草・土 ---
for (let k = 0; k < W * H; k++) {
  if (cls[k] !== 255) continue;
  if (forest[k] > 128) cls[k] = C.FOREST;
  else if (yard[k]) cls[k] = C.YARD;
  else cls[k] = veg(k) > -6 || forest[k] > 70 ? C.GRASS : C.BARE;
}

// --- 6. 離陸場・着陸場：芝・土・舗装を決めた形で塗る ---
for (const st of Object.values(SITES)) {
  fill(st.clearing, st.launch.guess ? C.GRASS : C.MOWN, [C.ROAD]);
  const F = st.field, B = st.base;
  fill([[F.x - F.hw, F.z - F.hl], [F.x + F.hw, F.z - F.hl], [F.x + F.hw, F.z + F.hl], [F.x - F.hw, F.z + F.hl]], C.MOWN, [C.ROAD, C.WATER]);
  fill([[B.x - B.hw, B.z - B.hl], [B.x + B.hw, B.z - B.hl], [B.x + B.hw, B.z + B.hl], [B.x - B.hw, B.z + B.hl]], C.DIRT, [C.ROAD]);
}
fill(SUMMIT_PAD, C.ROAD);
// 太陽光発電所：パネルの下は砂利と土（写真は建つ前の草地・森なので、塗り直す）
for (const p of SOLAR) fill(p, C.BARE, [C.ROAD, C.WATER]);

// --- 7. 区画ごとの作物：いちばん近い地図記号（田・畑・果樹園・荒地）から ---
const KIND = { 6311: 0, 6312: 1, 6313: 1, 6314: 3, 6327: 2 }; // 0 田・1 畑・2 草地（休んでいる畑・荒地）・3 果樹園
const cell = 150, grid = new Map();
for (const [c, x, z] of MAPVEC.symbols) {
  if (!(c in KIND)) continue;
  const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  if (!grid.has(key)) grid.set(key, []);
  grid.get(key).push([KIND[c], x, z]);
}
const kinds = [0, 0, 0, 0];
const hash = (n) => { let h = Math.imul(n, 374761393) ^ 0x9e3779b9; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
for (let p = 1; p < parcels.length; p++) {
  const P = parcels[p], gx = Math.floor(P.x / cell), gz = Math.floor(P.z / cell);
  let best = 200, kind = -1;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const [k, x, z] of grid.get(`${gx + a},${gz + b}`) || []) {
    const d = Math.hypot(x - P.x, z - P.z);
    if (d < best) { best = d; kind = k; }
  }
  if (kind < 0) kind = heightAt(P.x, P.z) < 90 ? 0 : 1; // 記号が近くに無ければ、低い所は田、高い所は畑
  // 田の 1 割・畑の 2 割は、草の生えた休んでいる畑にする（写真でも緑の区画がまじる）
  const u = hash(p);
  if ((kind === 0 && u < 0.1) || (kind === 1 && u < 0.2)) kind = 2;
  P.kind = kind; kinds[kind]++;
}
console.log(`田 ${kinds[0]}・畑 ${kinds[1]}・草地 ${kinds[2]}・果樹園 ${kinds[3]}`);

// --- 8. 書き出す ---
function png(file, w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let j = 0; j < h; j++) rgb.copy ? rgb.copy(raw, j * (w * 3 + 1) + 1, j * w * 3, (j + 1) * w * 3) : raw.set(rgb.subarray(j * w * 3, (j + 1) * w * 3), j * (w * 3 + 1) + 1);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]), crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
  return fs.statSync(file).size;
}
const OUT = path.join(ROOT, 'public', 'terrain');
fs.mkdirSync(OUT, { recursive: true });
const land = new Uint8Array(W * H * 3);
for (let k = 0; k < W * H; k++) { land[k * 3] = cls[k]; land[k * 3 + 1] = id[k] >> 8; land[k * 3 + 2] = id[k] & 255; }
const s1 = png(path.join(OUT, 'land.png'), W, H, land);
// 区画の表（256 × 256。番号 = 横 + 縦 × 256）：R = うねの向き（0〜255 → 0〜π）、G = 作物、B = 区画ごとの乱数（色のばらつき・作付けの違いに使う）
const tab = new Uint8Array(256 * 256 * 3);
for (let p = 1; p < parcels.length; p++) {
  const P = parcels[p], a = ((P.ang % Math.PI) + Math.PI) % Math.PI;
  tab[p * 3] = Math.round(a / Math.PI * 255); tab[p * 3 + 1] = P.kind; tab[p * 3 + 2] = Math.floor(hash(p * 3 + 1) * 256);
}
const s2 = png(path.join(OUT, 'parcels.png'), 256, 256, tab);
console.log(`land.png ${(s1 / 1024).toFixed(0)} KB、parcels.png ${(s2 / 1024).toFixed(0)} KB`);

// 確かめ用の絵（1/4 の大きさ。種類ごとの色。区画は番号で色を少し変える）→ .cache/land-preview.png
const PAL = [[40, 84, 44], [120, 160, 80], [0, 0, 0], [170, 150, 120], [190, 185, 175], [90, 90, 96], [60, 110, 180], [150, 200, 90], [160, 130, 100]];
const KCOL = [[110, 170, 90], [190, 160, 110], [140, 180, 100], [90, 140, 70]];
const q = 4, pw = W / q | 0, ph = H / q | 0, prev = new Uint8Array(pw * ph * 3);
for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
  const k = (j * q) * W + i * q, c = cls[k];
  let rgb = PAL[c];
  if (c === C.FIELD) { const t = 0.8 + 0.4 * hash(id[k] * 7); rgb = KCOL[parcels[id[k]].kind].map((v) => v * t); }
  prev.set(rgb, (j * pw + i) * 3);
}
png(path.join(ROOT, '.cache', 'land-preview.png'), pw, ph, prev);
// 着陸場・離陸場のまわりは等倍で
for (const [name, cx, cz] of [['launch', 0, 0], ['east', 1878, 2090], ['west', -2734, -867]]) {
  const n = 400, out = new Uint8Array(n * n * 3), i0 = Math.round((cx - NEAR.x0) / RES - n / 2), j0 = Math.round((cz - NEAR.z0) / RES - n / 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = (j0 + j) * W + i0 + i, c = cls[k];
    let rgb = PAL[c];
    if (c === C.FIELD) { const t = 0.8 + 0.4 * hash(id[k] * 7); rgb = KCOL[parcels[id[k]].kind].map((v) => v * t); }
    out.set(rgb, (j * n + i) * 3);
  }
  png(path.join(ROOT, '.cache', `land-${name}.png`), n, n, out);
}
