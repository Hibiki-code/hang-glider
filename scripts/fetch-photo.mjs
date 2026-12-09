// 足尾山のまわりの航空写真を国土地理院のタイルから取ってきて、地面の種類を読み取るもとにする
// （.cache/gsi-photo/near.rgba → scripts/build-land.mjs が区画と地面の種類を読む）
// 写真そのものは public/terrain/photo-*.jpg に書き出す。見た目を「航空写真」に切り替えたときだけ、地面に貼って使う（src/scenery.js の setLook）
// 使い方：node scripts/fetch-photo.mjs   （取ったタイルは .cache/gsi-photo/ に置き、2 回目からはそれを使う）
// 出典：地理院タイル（全国最新写真（シームレス））https://maps.gsi.go.jp/development/ichiran.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'gsi-photo');
const OUT = path.join(ROOT, 'public', 'terrain'); // 写真（photo-*.jpg）の置き場
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const LAT0 = 36.2765303, LON0 = 140.1455541, M_LAT = 110964, M_LON = 89847;
// 写真を貼る範囲（x = 東、z = 南、m）。near は地形の「近く」と同じ範囲。あとの 3 つは離陸場と着陸場の細かい写真
export const PHOTOS = {
  near: { zoom: 16, x0: -4200, z0: -2400, w: 7600, d: 6000, px: 3952, py: 3120, q: 80 },
  launch: { zoom: 18, x0: -300, z0: -300, w: 600, d: 600, px: 1248, py: 1248, q: 84 },
  east: { zoom: 18, x0: 1878 - 300, z0: 2090 - 300, w: 600, d: 600, px: 1248, py: 1248, q: 84 },
  west: { zoom: 18, x0: -2734 - 300, z0: -867 - 300, w: 600, d: 600, px: 1248, py: 1248, q: 84 },
};

const tiles = new Map();
let fetched = 0, bytes = 0;
async function tile(zm, tx, ty) {
  const key = `${zm}_${tx}_${ty}`;
  if (tiles.has(key)) return tiles.get(key);
  const file = path.join(CACHE, key + '.jpg');
  let buf;
  if (fs.existsSync(file)) buf = fs.readFileSync(file);
  else {
    const res = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${zm}/${tx}/${ty}.jpg`, { headers: { 'User-Agent': 'terrain-fetch/1.0' } });
    if (res.status === 404) buf = Buffer.alloc(0);
    else if (!res.ok) throw new Error(`${key}: ${res.status}`);
    else buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(file, buf);
    fetched++; bytes += buf.length;
    await new Promise((r) => setTimeout(r, 150));
  }
  const img = buf.length ? jpeg.decode(buf, { useTArray: true, formatAsRGBA: true }).data : null;
  tiles.set(key, img);
  return img;
}

async function mosaic({ zoom, x0, z0, w, d, px, py }) {
  const n = 256 * 2 ** zoom, out = Buffer.alloc(px * py * 4, 255);
  for (let j = 0; j < py; j++) {
    const lat = LAT0 - (z0 + (j + 0.5) * d / py) / M_LAT;
    const my = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n - 0.5;
    const iy = Math.floor(my), fy = my - iy;
    for (let i = 0; i < px; i++) {
      const lon = LON0 + (x0 + (i + 0.5) * w / px) / M_LON;
      const mx = (lon + 180) / 360 * n - 0.5, ix = Math.floor(mx), fx = mx - ix;
      let r = 0, g = 0, b = 0;
      for (const [dx, dy, k] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
        const X = ix + dx, Y = iy + dy, key = `${zoom}_${X >> 8}_${Y >> 8}`;
        const t = tiles.get(key) ?? await tile(zoom, X >> 8, Y >> 8);
        if (!t) continue;
        const o = ((Y & 255) * 256 + (X & 255)) * 4;
        r += t[o] * k; g += t[o + 1] * k; b += t[o + 2] * k;
      }
      const o = (j * px + i) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = b;
    }
  }
  return out;
}

// ---- 1. 写真をつなぐ ----
const raw = {};
for (const [name, spec] of Object.entries(PHOTOS)) raw[name] = await mosaic(spec);
console.log(`新しく取ったタイル ${fetched} 枚・${(bytes / 1048576).toFixed(1)} MB（全部で ${tiles.size} 枚）`);

// ---- 2. 色をそろえる ----
// 「シームレス」でも、撮った年や季節のちがう写真が四角くつながっていて、森の色が場所でちがう（東側は青緑で明るい）。
// 山の森の色を 92 m ごとに調べ、全体の真ん中の色にそろえる。直すのは緑の所だけ（土・屋根・道は動かさない）
const { ASHIO } = await import('../src/data/ashio.js');
const NG = ASHIO.near, NH = new Int16Array(Buffer.from(NG.b64, 'base64').buffer.slice(0));
const hAt = (i, j) => NH[Math.max(0, Math.min(NG.nz - 1, j)) * NG.nx + Math.max(0, Math.min(NG.nx - 1, i))] * 0.1;
const cell = (x, z) => [Math.round((x - NG.x0) / NG.step), Math.round((z - NG.z0) / NG.step)];
const slope = (i, j) => Math.hypot(hAt(i + 1, j) - hAt(i - 1, j), hAt(i, j + 1) - hAt(i, j - 1)) / (2 * NG.step);
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const vegW = (r, g, b) => sm(-2, 10, g - r) * sm(-12, 4, g - b);
const luma = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

const N = PHOTOS.near, BS = 48, bx = Math.ceil(N.px / BS), bz = Math.ceil(N.py / BS);
const st = Array.from({ length: bx * bz }, () => ({ n: 0, r: 0, g: 0, b: 0, l: 0, l2: 0 }));
for (let j = 0; j < N.py; j++) for (let i = 0; i < N.px; i++) {
  const x = N.x0 + (i + 0.5) * N.w / N.px, z = N.z0 + (j + 0.5) * N.d / N.py, [ci, cj] = cell(x, z);
  if (!(slope(ci, cj) > 0.15 || hAt(ci, cj) > 150)) continue; // 山の森だけで調べる
  const o = (j * N.px + i) * 4, r = raw.near[o], g = raw.near[o + 1], b = raw.near[o + 2];
  if (vegW(r, g, b) < 0.5) continue;
  const s = st[Math.floor(j / BS) * bx + Math.floor(i / BS)], l = luma(r, g, b);
  s.n++; s.r += r; s.g += g; s.b += b; s.l += l; s.l2 += l * l;
}
const P = st.map((s) => (s.n > 0.3 * BS * BS ? { r: s.r / s.n, g: s.g / s.n, b: s.b / s.n, sd: Math.sqrt(Math.max(1, s.l2 / s.n - (s.l / s.n) ** 2)) } : null));
const med = (k) => { const a = P.filter(Boolean).map((p) => p[k]).sort((u, v) => u - v); return a[a.length >> 1]; };
const T = { r: med('r'), g: med('g'), b: med('b'), sd: med('sd') };
console.log(`森の色の目標 (${T.r.toFixed(0)}, ${T.g.toFixed(0)}, ${T.b.toFixed(0)})、明るさのばらつき ${T.sd.toFixed(1)}、調べられた区画 ${P.filter(Boolean).length}/${P.length}`);
// 森の無い区画は、となりの区画の値を広げて埋める
for (let pass = 0; pass < bx + bz && P.some((p) => !p); pass++) {
  const next = P.slice();
  for (let j = 0; j < bz; j++) for (let i = 0; i < bx; i++) {
    if (P[j * bx + i]) continue;
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([a, b]) => (i + a >= 0 && i + a < bx && j + b >= 0 && j + b < bz ? P[(j + b) * bx + i + a] : null)).filter(Boolean);
    if (nb.length) next[j * bx + i] = { r: 0, g: 0, b: 0, sd: 0, ...Object.fromEntries(['r', 'g', 'b', 'sd'].map((k) => [k, nb.reduce((u, p) => u + p[k], 0) / nb.length])) };
  }
  for (let k = 0; k < P.length; k++) P[k] = next[k];
}
const F = { r: new Float32Array(bx * bz), g: new Float32Array(bx * bz), b: new Float32Array(bx * bz), k: new Float32Array(bx * bz) };
P.forEach((p, k) => { F.r[k] = p.r; F.g[k] = p.g; F.b[k] = p.b; F.k[k] = Math.max(0.6, Math.min(1.5, T.sd / p.sd)); });
function field(a, x, z) { // 区画の真ん中の値を、なめらかにつなぐ
  const fx = Math.max(0, Math.min(bx - 1.001, (x - N.x0) / N.w * N.px / BS - 0.5)), fz = Math.max(0, Math.min(bz - 1.001, (z - N.z0) / N.d * N.py / BS - 0.5));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, o = j * bx + i;
  return (a[o] * (1 - u) + a[o + 1] * u) * (1 - v) + (a[o + bx] * (1 - u) + a[o + bx + 1] * u) * v;
}
function correct(name) {
  const S = PHOTOS[name], d = raw[name];
  for (let j = 0; j < S.py; j++) {
    const z = S.z0 + (j + 0.5) * S.d / S.py;
    for (let i = 0; i < S.px; i++) {
      const o = (j * S.px + i) * 4, r = d[o], g = d[o + 1], b = d[o + 2], w = vegW(r, g, b);
      if (w <= 0) continue;
      const x = S.x0 + (i + 0.5) * S.w / S.px, k = field(F.k, x, z);
      d[o] = Math.max(0, Math.min(255, r + w * (T.r + (r - field(F.r, x, z)) * k - r)));
      d[o + 1] = Math.max(0, Math.min(255, g + w * (T.g + (g - field(F.g, x, z)) * k - g)));
      d[o + 2] = Math.max(0, Math.min(255, b + w * (T.b + (b - field(F.b, x, z)) * k - b)));
    }
  }
}
for (const [name, S] of Object.entries(PHOTOS)) {
  correct(name);
  const enc = jpeg.encode({ data: raw[name], width: S.px, height: S.py }, S.q).data;
  fs.writeFileSync(path.join(OUT, 'photo-' + name + '.jpg'), enc);
  console.log(`photo-${name}.jpg ${S.px}×${S.py}（1 点 = ${(S.w / S.px).toFixed(2)} m）${(enc.length / 1024).toFixed(0)} KB`);
}
fs.writeFileSync(path.join(CACHE, 'near.rgba'), raw.near); // scripts/build-land.mjs と、確かめ用の scripts/crop-photo.mjs が読む

// ---- 3. 森・建物の場所を写真から読む（10 m ごと。標高の「近く」と同じ格子） ----
// 森 = 暗い緑（と、その影）。建物・道 = 明るい灰色、青や赤の屋根。それぞれ「その 10 m 四方のうち何割か」を 0〜15 で持つ
// 山（急な所・高い所）は、明るい草地や裸地でなければ森。平地は、暗くてざらついた緑だけを森（屋敷林・平地林）とし、なめらかな緑は畑とみなす
const lc = new Uint8Array(NG.nx * NG.nz);
for (let cj = 0; cj < NG.nz; cj++) for (let ci = 0; ci < NG.nx; ci++) {
  const pi = (NG.x0 + ci * NG.step - N.x0) / N.w * N.px, pj = (NG.z0 + cj * NG.step - N.z0) / N.d * N.py;
  const mount = slope(ci, cj) > 0.15 || hAt(ci, cj) > 150;
  const px = [];
  let l1 = 0, l2 = 0;
  for (let j = Math.floor(pj - 2.5); j <= pj + 2.5; j++) for (let i = Math.floor(pi - 2.5); i <= pi + 2.5; i++) {
    if (i < 0 || j < 0 || i >= N.px || j >= N.py) continue;
    const o = (j * N.px + i) * 4, r = raw.near[o], g = raw.near[o + 1], b = raw.near[o + 2], l = luma(r, g, b);
    px.push([r, g, b, l]); l1 += l; l2 += l * l;
  }
  const n = px.length, rough = n ? Math.sqrt(Math.max(0, l2 / n - (l1 / n) ** 2)) : 0;
  let fo = 0, bu = 0;
  for (const [r, g, b, l] of px) {
    const veg = vegW(r, g, b) > 0.5;
    const built = (l > 108 && Math.abs(r - b) < 24 && Math.abs(r - g) < 18) || (b > r + 14 && b > g && l > 60) || (r > g + 40 && r > b + 40 && l > 70);
    if (mount ? (veg ? l < 116 : l < 100 && !built) : (veg && l < 100 && rough > 8) || l < 42) fo++;
    else if (built) bu++;
  }
  lc[cj * NG.nx + ci] = n ? (Math.round(fo / n * 15) << 4) | Math.round(bu / n * 15) : 0;
}
// 同じ値が続く所をまとめて小さくする（値, 個数 の組）
const rle = [];
for (let k = 0; k < lc.length;) { let n = 1; while (k + n < lc.length && lc[k + n] === lc[k] && n < 255) n++; rle.push(lc[k], n); k += n; }
const src = `// 写真から読んだ森・建物の場所（scripts/fetch-photo.mjs が作る。手で直さない）
// 出典：地理院タイル（全国最新写真（シームレス））を加工して作成
// 標高の「近く」と同じ 10 m の格子。1 点 = 上 4 ビットが森の割合、下 4 ビットが建物・道の割合（0〜15）。「値, 個数」の組で詰めてある
export const LANDCOVER = ${JSON.stringify({ nx: NG.nx, nz: NG.nz, rle: Buffer.from(rle).toString('base64') })};
`;
fs.writeFileSync(path.join(ROOT, 'src', 'data', 'landcover.js'), src);
console.log(`src/data/landcover.js ${(src.length / 1024).toFixed(0)} KB（森 ${(lc.filter((v) => v >> 4 >= 8).length / lc.length * 100).toFixed(0)}%、建物・道 ${(lc.filter((v) => (v & 15) >= 8).length / lc.length * 100).toFixed(1)}%）`);
// 確かめ用の絵：森 = 緑、建物・道 = 赤
const dbg = Buffer.alloc(NG.nx * NG.nz * 4, 255);
lc.forEach((v, k) => { dbg[k * 4] = 60 + (v & 15) * 13; dbg[k * 4 + 1] = 60 + (v >> 4) * 11; dbg[k * 4 + 2] = 60; });
fs.writeFileSync(path.join(CACHE, 'landcover.jpg'), jpeg.encode({ data: dbg, width: NG.nx, height: NG.nz }, 85).data);
