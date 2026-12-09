// 足尾山のまわりの標高を国土地理院の標高タイルから取ってきて、ゲーム用の地形データ（src/data/ashio.js）にまとめる
// 使い方：node scripts/fetch-terrain.mjs   （取ったタイルは .cache/gsi/ に置き、2 回目からはそれを使う）
// 出典：国土地理院 標高タイル（基盤地図情報数値標高モデル）https://maps.gsi.go.jp/development/ichiran.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'gsi');
fs.mkdirSync(CACHE, { recursive: true });

// 原点 = NASA 足尾山ハンググライダーテイクオフ。x = 東へ (m)、z = 南へ (m)
export const LAT0 = 36.2765303, LON0 = 140.1455541;
const M_LAT = 110964, M_LON = 89847; // この緯度での 1 度あたりのメートル
const toLatLon = (x, z) => [LAT0 - z / M_LAT, LON0 + x / M_LON];

const tiles = new Map();
async function tile(zm, tx, ty, kind = 'dem') {
  const key = `${kind === 'dem' ? '' : kind + '_'}${zm}_${tx}_${ty}`;
  if (tiles.has(key)) return tiles.get(key);
  const file = path.join(CACHE, key + '.txt');
  let text;
  if (fs.existsSync(file)) text = fs.readFileSync(file, 'utf8');
  else {
    const res = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/${kind}/${zm}/${tx}/${ty}.txt`, { headers: { 'User-Agent': 'terrain-fetch/1.0' } });
    if (res.status === 404) text = ''; // データの無いタイル（海など）
    else if (!res.ok) throw new Error(`${key}: ${res.status}`);
    else text = await res.text();
    fs.writeFileSync(file, text);
    await new Promise((r) => setTimeout(r, 120));
  }
  const a = new Float32Array(256 * 256).fill(NaN);
  if (text) text.trim().split('\n').forEach((row, j) => row.split(',').forEach((v, i) => { if (j < 256 && i < 256 && v !== 'e') a[j * 256 + i] = +v; }));
  tiles.set(key, a);
  return a;
}

async function elev(zm, lat, lon, kind = 'dem') {
  const n = 256 * 2 ** zm;
  const px = (lon + 180) / 360 * n - 0.5;
  const py = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n - 0.5;
  const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
  let s = 0, w = 0;
  for (const [dx, dy, k] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    const X = ix + dx, Y = iy + dy;
    const v = (await tile(zm, X >> 8, Y >> 8, kind))[(Y & 255) * 256 + (X & 255)];
    if (!Number.isNaN(v)) { s += v * k; w += k; }
  }
  return w > (kind === 'dem' ? 0.5 : 0.999) ? s / w : NaN; // 半分以上が「データなし」なら水面（細かい標高は、1 点でも欠けたら使わない）
}

async function grid(zm, x0, z0, step, nx, nz) {
  const a = new Int16Array(nx * nz);
  let water = 0, lo = 1e9, hi = -1e9;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const [lat, lon] = toLatLon(x0 + i * step, z0 + j * step);
    const h = await elev(zm, lat, lon);
    if (Number.isNaN(h)) { a[j * nx + i] = -32768; water++; }
    else { a[j * nx + i] = Math.round(h * 10); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  }
  console.log(`  ${nx}×${nz} 点、標高 ${lo.toFixed(1)}〜${hi.toFixed(1)} m、水面 ${(water / a.length * 100).toFixed(1)}%`);
  return { x0, z0, step, nx, nz, b64: Buffer.from(a.buffer).toString('base64') };
}

console.log('近く（10 m ごと）');
const near = await grid(14, -4200, -2400, 10, 761, 601);
console.log('遠く（160 m ごと）');
const far = await grid(11, -20000, -20000, 160, 251, 251);

// 離陸場と着陸場のまわりは 5 m ごと（航空レーザ測量の DEM5A、無い所は DEM5B、それも無ければ 10 m の標高）
async function fine(name, cx, cz, half) {
  const step = 5, n = 2 * half / step + 1, x0 = cx - half, z0 = cz - half, a = new Int16Array(n * n), from = { dem5a: 0, dem5b: 0, dem: 0 };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [lat, lon] = toLatLon(x0 + i * step, z0 + j * step);
    let h = NaN;
    for (const [kind, zm] of [['dem5a', 15], ['dem5b', 15], ['dem', 14]]) { h = await elev(zm, lat, lon, kind); if (!Number.isNaN(h)) { from[kind]++; break; } }
    a[j * n + i] = Number.isNaN(h) ? -32768 : Math.round(h * 10);
  }
  console.log(`  ${name}: ${n}×${n} 点（DEM5A ${from.dem5a}・DEM5B ${from.dem5b}・10 m ${from.dem}）`);
  return { name, x0, z0, step, nx: n, nz: n, b64: Buffer.from(a.buffer).toString('base64') };
}
console.log('細かい所（5 m ごと）');
const patches = [await fine('launch', 0, 0, 600), await fine('east', 1878, 2090, 400), await fine('west', -2734, -867, 400)];
console.log(`使ったタイル ${tiles.size} 枚`);

const out = `// 足尾山のまわりの標高（scripts/fetch-terrain.mjs が作る。手で直さない）
// 出典：国土地理院 標高タイル（基盤地図情報数値標高モデル）を加工して作成
// 原点 = テイクオフ（北緯 ${LAT0}・東経 ${LON0}）。x = 東へ、z = 南へ（m）。高さは 0.1 m 単位の 16 ビット整数、-32768 = 水面
export const ASHIO = ${JSON.stringify({ lat0: LAT0, lon0: LON0, mLat: M_LAT, mLon: M_LON, near, far, fine: patches })};
`;
fs.writeFileSync(path.join(ROOT, 'src', 'data', 'ashio.js'), out);
console.log(`src/data/ashio.js ${(out.length / 1024).toFixed(0)} KB`);
