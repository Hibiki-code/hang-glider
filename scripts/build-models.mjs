// Blender を画面なしで動かして、モデル（public/models/*.glb）を作る
// 使い方：node scripts/build-models.mjs [作るものの名前…]（省くと全部。名前は scripts/blender/build.py の BUILDERS）
// Blender の場所：環境変数 BLENDER、なければ Microsoft Store 版の blender-launcher.exe、なければ PATH の blender
// 機体の寸法（src/falcon3.js）をここから Blender に渡すので、寸法を変えたら回し直す
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { F3, HS, LE_SWEEP, station, framePoints, sailPoint, BATTENS } from '../src/falcon3.js';
import { GP } from '../src/physics.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'models'), WORK = path.join(ROOT, '.cache', 'blender');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(WORK, { recursive: true });
const store = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'blender-launcher.exe');
// Store 版の別名は中身のない特別なファイルなので、existsSync では見つからない。フォルダの一覧で探す
const hasStore = (() => { try { return fs.readdirSync(path.dirname(store)).includes('blender-launcher.exe'); } catch { return false; } })();
const exe = process.env.BLENDER || (hasStore ? store : 'blender');

const log = path.join(WORK, 'build.log'), params = path.join(WORK, 'params.json');
fs.rmSync(log, { force: true });
const stations = Array.from({ length: 41 }, (_, i) => ({ s: i / 40, ...station(i / 40) }));
// セイル：形の式は src/falcon3.js の sailPoint() だけに置き、ここで点の並びにして Blender に渡す
// 3 つの姿 = まっすぐ（base）・体を右いっぱいに寄せたとき（R）・左いっぱい（L）。ゲームではこの間を混ぜる
function sailData() {
  const edges = [0, ...BATTENS, 1], sList = [];
  for (let i = 0; i < edges.length - 1; i++) for (let k = 0; k < 6; k++) sList.push(edges[i] + (edges[i + 1] - edges[i]) * k / 6);
  sList.push(1);
  const tList = [0, 0.02, 0.05, 0.09, 0.14, 0.2, 0.27, 0.34, 0.42, 0.5, 0.58, 0.66, 0.74, 0.81, 0.87, 0.92, 0.96, 0.985, 1];
  const SHIFT = { base: 0, R: GP.billow, L: -GP.billow }, r = (v) => +v.toFixed(5);
  const pt = (sd, s, t, sh) => sailPoint(sd, s, t, sh, [0, 0, 0]).map(r);
  const sides = [-1, 1].map((sd) => ({
    side: sd,
    grid: Object.fromEntries(Object.entries(SHIFT).map(([k, sh]) => [k, sList.map((s) => tList.map((t) => pt(sd, s, t, sh)))])),
    battens: BATTENS.map((sb) => Object.fromEntries(Object.entries(SHIFT).map(([k, sh]) => [k, tList.map((t) => [-0.0035, 0, 0.0035].map((ds) => pt(sd, sb + ds, t, sh)))]))),
  }));
  return { sList, tList, sides, accentCols: 2, HS };
}
fs.writeFileSync(params, JSON.stringify({ out: OUT, work: WORK, log, only: process.argv.slice(2), F3, HS, LE_SWEEP, stations, frame: framePoints(), sail: sailData() }));

// Store 版の起動役はすぐ終わってしまうので、Blender が書くログの最後の行（DONE / ERROR）を待つ
spawn(exe, ['--background', '--factory-startup', '--python', path.join(ROOT, 'scripts', 'blender', 'build.py'), '--', params], { stdio: 'ignore', detached: true }).unref();
const t0 = Date.now();
let shown = 0;
const timer = setInterval(() => {
  const txt = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  if (txt.length > shown) { process.stdout.write(txt.slice(shown)); shown = txt.length; }
  const end = /^(DONE|ERROR)\b.*$/m.exec(txt);
  if (end || Date.now() - t0 > 15 * 60e3) {
    clearInterval(timer);
    if (!end) console.error('15 分たっても終わりません');
    process.exit(end && end[1] === 'DONE' ? 0 : 1);
  }
}, 500);
