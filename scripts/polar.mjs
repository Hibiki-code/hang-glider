// 画面なしで機体の性能を測る：体の前後の位置ごとの速度・沈下・滑空比（無風）、横の操作への反応
import { Flight, GP } from '../src/physics.js';
const still = { at: (p, a, out) => (out ?? { x: 0, y: 0, z: 0, copy() { return this; } }) };
import * as THREE from 'three';
const W0 = new THREE.Vector3();
const wind = { at: () => W0 };
const flat = () => -5000, nrm = (x, z, o) => o.set(0, 1, 0);
const dt = 1 / 120;

function glide(pitchIn, secs = 70) {
  const f = new Flight(flat, nrm);
  f.startAir(0, 0, 0, 10);
  const inp = { roll: 0, pitch: pitchIn };
  let n = 0, V = 0, s = 0, th = 0, a = 0, st = 0, vmin = 99, vmax = 0;
  for (let t = 0; t < secs; t += dt) {
    f.step(dt, inp, wind);
    if (t > secs - 20) { n++; V += f.airspeed; s += -f.vario; th += f.pitch; a += f.aoa; st += f.stallFrac; vmin = Math.min(vmin, f.airspeed); vmax = Math.max(vmax, f.airspeed); }
  }
  return { V: V / n, sink: s / n, th: th / n, aoa: a / n, st: st / n, osc: vmax - vmin, fa: f.fa };
}
console.log('押し引き  fa(m)   速度km/h  沈下m/s  滑空比  キール角°  付け根迎角°  失速率  ゆれ');
for (const p of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
  const r = glide(p);
  console.log(`${p.toFixed(2).padStart(6)}  ${r.fa.toFixed(2).padStart(5)}  ${(r.V * 3.6).toFixed(1).padStart(7)}  ${r.sink.toFixed(2).padStart(6)}  ${(Math.sqrt(Math.max(0, r.V * r.V - r.sink * r.sink)) / r.sink).toFixed(1).padStart(6)}  ${(r.th * 57.3).toFixed(1).padStart(7)}  ${(r.aoa * 57.3).toFixed(1).padStart(8)}  ${r.st.toFixed(2).padStart(6)}  ${r.osc.toFixed(2)}`);
}
const r0 = glide(0);
console.log(`トリム：体が真下になるキール角 = ${(r0.th + Math.atan2(r0.sink, r0.V) * 0).toFixed(3)} rad（GP.thetaT = ${GP.thetaT}）`);

// 横の操作：右いっぱいに寄せて 30° 傾くまでの時間、45°→-45° の切り返し
{
  const f = new Flight(flat, nrm);
  f.startAir(0, 0, 0, 9.5);
  const inp = { roll: 0, pitch: 0 };
  for (let t = 0; t < 30; t += dt) f.step(dt, inp, wind);
  let t30 = null, t45 = null, yaw0 = Math.atan2(f.heading.x, -f.heading.z), minYaw = 0;
  inp.roll = 1;
  let t = 0;
  for (; t < 12 && t45 === null; t += dt) {
    f.step(dt, inp, wind);
    const dy = Math.atan2(f.heading.x, -f.heading.z) - yaw0;
    minYaw = Math.min(minYaw, dy);
    if (t30 === null && f.bank > 30 / 57.3) t30 = t;
    if (f.bank > 45 / 57.3) t45 = t;
  }
  console.log(`右へ寄せる → 30° まで ${t30?.toFixed(2)} 秒、45° まで ${t45?.toFixed(2)} 秒、逆ヨーの最大 ${(minYaw * 57.3).toFixed(1)}°`);
  inp.roll = -1; let tr = null; const t0 = t;
  for (; t < t0 + 12 && tr === null; t += dt) { f.step(dt, inp, wind); if (f.bank < -45 / 57.3) tr = t - t0; }
  console.log(`45° → -45° の切り返し ${tr?.toFixed(2)} 秒　速度 ${(f.airspeed * 3.6).toFixed(0)} km/h`);
}
// 手放しで 20° 傾けたあとの様子（らせん安定）
{
  const f = new Flight(flat, nrm);
  f.startAir(0, 0, 0, 9.5);
  const inp = { roll: 0, pitch: 0 };
  for (let t = 0; t < 30; t += dt) f.step(dt, inp, wind);
  inp.roll = 1;
  for (let t = 0; t < 6 && f.bank < 20 / 57.3; t += dt) f.step(dt, inp, wind);
  inp.roll = 0;
  const out = [];
  for (let t = 0; t < 30; t += dt) { f.step(dt, inp, wind); if (Math.abs(t % 5) < dt) out.push(`${(f.bank * 57.3).toFixed(0)}°/${(f.airspeed * 3.6).toFixed(0)}`); }
  console.log('手放し（5 秒ごとの バンク/速度）:', out.join('  '));
}
// 旋回：30° で保つのに必要な押し出しと旋回半径
{
  const f = new Flight(flat, nrm);
  f.startAir(0, 0, 0, 9.5);
  const inp = { roll: 0, pitch: 0 };
  for (let t = 0; t < 20; t += dt) f.step(dt, inp, wind);
  let y0 = null, t0 = 0, turns = [];
  for (let t = 0; t < 60; t += dt) {
    inp.roll = Math.max(-1, Math.min(1, (30 / 57.3 - f.bank) * 4));
    inp.pitch = 0.3;
    f.step(dt, inp, wind);
  }
  console.log(`30° 旋回：速度 ${(f.airspeed * 3.6).toFixed(0)} km/h 沈下 ${(-f.vario).toFixed(2)} m/s 横の入力 ${inp.roll.toFixed(2)} G ${f.gload.toFixed(2)}`);
}
