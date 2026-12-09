// 国土地理院のベクトルタイル（最適化ベクトルタイル）から、道・川・水面・建物・土地利用の記号を取って
// src/data/mapvec.js を作る。取ったタイルは .cache/gsi-vector/ に残す
// 使い方：node scripts/fetch-vector.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VectorTile } from '@mapbox/vector-tile';
import * as PbfMod from 'pbf';
const Pbf = PbfMod.default ?? PbfMod.PbfReader;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'gsi-vector');
fs.mkdirSync(CACHE, { recursive: true });

const LAT0 = 36.2765303, LON0 = 140.1455541, M_LAT = 110964, M_LON = 89847;
const AREA = { x0: -4200, z0: -2400, w: 7600, d: 6000 }; // src/terrain.js の NEAR と同じ
const Z = 16, N = 2 ** Z;
const lonOf = (x) => LON0 + x / M_LON, latOf = (z) => LAT0 - z / M_LAT;
const tx = (lon) => Math.floor((lon + 180) / 360 * N);
const ty = (lat) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * N); };

async function tile(x, y) {
  const file = path.join(CACHE, `${Z}_${x}_${y}.pbf`);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const res = await fetch(`https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1/${Z}/${x}/${y}.pbf`, { headers: { 'User-Agent': 'terrain-fetch/1.0' } });
  if (res.status === 404) { fs.writeFileSync(file, Buffer.alloc(0)); return Buffer.alloc(0); }
  if (!res.ok) throw new Error(`${res.status} ${x}/${y}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(file, buf);
  return buf;
}

// 折れ線を間引く（Douglas–Peucker）
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, az] = pts[a], [bx, bz] = pts[b], dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
    let worst = 0, wi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / len; if (d > worst) { worst = d; wi = i; } }
    if (worst > tol) { keep[wi] = 1; stack.push([a, wi], [wi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// 多角形を囲むいちばん小さい長方形（辺の向きを順に試す）→ [中心 x, 中心 z, 幅, 奥行, 角度]
function box(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], l = Math.hypot(bx - ax, bz - az);
    if (l < 0.5) continue;
    const ux = (bx - ax) / l, uz = (bz - az) / l;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, z] of pts) { const u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      best = { area, cx: cu * ux - cv * uz, cz: cu * uz + cv * ux, w: u1 - u0, d: v1 - v0, ang: Math.atan2(uz, ux) };
    }
  }
  return best;
}
const ringArea = (pts) => { let s = 0; for (let i = 0; i < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length]; s += ax * bz - bx * az; } return s / 2; };

const WIDTH = { '3m未満': 2.6, '3m-5.5m未満': 4.2, '5.5m-13m未満': 7, '13m-19.5m未満': 14, '19.5m以上': 20 };
const roads = [], rivers = [], waters = [], builds = [], symbols = [];
const x0 = tx(lonOf(AREA.x0 - 60)), x1 = tx(lonOf(AREA.x0 + AREA.w + 60)), y0 = ty(latOf(AREA.z0 - 60)), y1 = ty(latOf(AREA.z0 + AREA.d + 60));
const jobs = [];
for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push([x, y]);
console.log(`タイル ${jobs.length} 枚（z${Z}、x ${x0}〜${x1}、y ${y0}〜${y1}）`);
let bytes = 0, done = 0;
const seenB = new Set();
async function work() {
  for (;;) {
    const job = jobs.pop();
    if (!job) return;
    const [x, y] = job, buf = await tile(x, y);
    bytes += buf.length; done++;
    if (!buf.length) continue;
    const vt = new VectorTile(new Pbf(buf));
    const local = (layer, p) => {
      const lon = (x + p.x / layer.extent) / N * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + p.y / layer.extent) / N))) * 180 / Math.PI;
      return [(lon - LON0) * M_LON, (LAT0 - lat) * M_LAT];
    };
    const each = (name, fn) => { const L = vt.layers[name]; if (!L) return; for (let i = 0; i < L.length; i++) { const f = L.feature(i); fn(f, f.loadGeometry().map((ring) => ring.map((p) => local(L, p))), L); } };
    // タイルの外にはみ出した分（のりしろ）は捨てる：タイルの中の点が 1 つも無い線は使わない
    const inside = (L, f) => f.loadGeometry().some((ring) => ring.some((p) => p.x >= 0 && p.x <= L.extent && p.y >= 0 && p.y <= L.extent));
    each('RdCL', (f, lines, L) => {
      if (!inside(L, f)) return;
      const p = f.properties, code = p.vt_code;
      // 2701〜2704 道路（通常・橋・トンネルなど）、272x 徒歩道、273x 庭園路
      const foot = code >= 2720 && code < 2740, tunnel = code === 2704 || code === 2714 || code === 2724;
      const w = foot ? 1.4 : WIDTH[p.vt_rnkwidth] ?? 3.2;
      for (const line of lines) roads.push({ w, foot, tunnel, pts: simplify(line, 0.4) });
    });
    each('RvrCL', (f, lines, L) => { if (inside(L, f)) for (const line of lines) rivers.push({ pts: simplify(line, 0.5) }); });
    each('WA', (f, rings) => { for (const ring of rings) if (Math.abs(ringArea(ring)) > 20) waters.push({ pts: simplify(ring, 0.6) }); });
    each('BldA', (f, rings) => {
      const ring = rings[0];
      if (!ring || Math.abs(ringArea(ring)) < 12) return;
      const b = box(ring);
      if (!b) return;
      const key = `${Math.round(b.cx / 3)},${Math.round(b.cz / 3)}`; // タイルの境い目で二重になる分をはぶく
      if (seenB.has(key)) return;
      seenB.add(key);
      builds.push({ ...b, code: f.properties.vt_code });
    });
    each('Anno', (f, pts) => { const c = f.properties.vt_code; if (c >= 6300 && c < 6400) symbols.push({ c, p: pts[0][0] }); });
  }
}
await Promise.all([work(), work(), work(), work()]);

const inArea = ([x, z], m = 0) => x >= AREA.x0 - m && x <= AREA.x0 + AREA.w + m && z >= AREA.z0 - m && z <= AREA.z0 + AREA.d + m;
const r1 = (v) => Math.round(v * 10) / 10;
const flat = (pts) => pts.flatMap(([x, z]) => [r1(x), r1(z)]);
const out = {
  // [幅 m, 種類（0 道・1 徒歩道・2 トンネル）, x, z, x, z, …]
  roads: roads.filter((r) => r.pts.length > 1 && r.pts.some((p) => inArea(p, 30))).map((r) => [r.w, r.tunnel ? 2 : r.foot ? 1 : 0, ...flat(r.pts)]),
  rivers: rivers.filter((r) => r.pts.length > 1 && r.pts.some((p) => inArea(p, 30))).map((r) => flat(r.pts)),
  waters: waters.filter((r) => r.pts.length > 2 && r.pts.some((p) => inArea(p))).map((r) => flat(r.pts)),
  // [中心 x, 中心 z, 幅, 奥行, 角度（度）, 種類]
  builds: builds.filter((b) => inArea([b.cx, b.cz])).map((b) => [r1(b.cx), r1(b.cz), r1(b.w), r1(b.d), Math.round(b.ang * 180 / Math.PI), b.code]),
  // [記号の番号（6311 田・6312 畑・6313 茶畑・6314 果樹園・6321 広葉樹林・6322 針葉樹林・6323 竹林・6324 荒地 など）, x, z]
  symbols: symbols.filter((s) => inArea(s.p)).map((s) => [s.c, Math.round(s.p[0]), Math.round(s.p[1])]),
};
const js = `// 国土地理院の最適化ベクトルタイルを加工して作成（node scripts/fetch-vector.mjs。手で直さない）\nexport const MAPVEC = ${JSON.stringify(out)};\n`;
fs.writeFileSync(path.join(ROOT, 'src', 'data', 'mapvec.js'), js);
const count = (a) => a.reduce((s, v) => s + v.length, 0);
console.log(`取ったタイル ${done} 枚・${(bytes / 1e6).toFixed(1)} MB`);
console.log(`道 ${out.roads.length} 本（点 ${count(out.roads) / 2 | 0}）、川 ${out.rivers.length} 本、水面 ${out.waters.length}、建物 ${out.builds.length}、記号 ${out.symbols.length} → mapvec.js ${(js.length / 1024).toFixed(0)} KB`);
const kinds = {}; for (const s of out.symbols) kinds[s[0]] = (kinds[s[0]] || 0) + 1;
const bk = {}; for (const b of out.builds) bk[b[5]] = (bk[b[5]] || 0) + 1;
console.log('記号', kinds, '建物', bk);
