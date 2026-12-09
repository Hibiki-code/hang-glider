// 着陸の試験：着陸場の手前の空中から、風に向かって進入 → 引き起こし → フレア
// 使い方：node scripts/land.mjs [細かく出す 0/1]
import { heightAt, normalAt, FIELD, LAUNCH } from '../src/terrain.js';
import { Flight } from '../src/physics.js';
import { Wind } from '../src/wind.js';
const verbose = +(process.argv[2] ?? 0);
const dt = 1 / 120;
const HOLD = +(process.argv[3] ?? 0.45);
function run(approachPull, roundAt, flareV, flarePush, log) {
  const wind = new Wind();
  const f = new Flight(heightAt, normalAt);
  const x0 = FIELD.x - LAUNCH.dir.x * 260, z0 = FIELD.z - LAUNCH.dir.z * 260;
  f.startAir(x0, heightAt(x0, z0) + 40, z0, 10.5);
  const input = { roll: 0, pitch: 0 };
  let flaring = false, tp = -1, t = 0;
  for (; t < 120 && f.state === 'flying'; t += dt) {
    wind.update(dt);
    input.roll = Math.max(-1, Math.min(1, -f.bank * 3 + f.omega.z));
    if (flaring) input.pitch = flarePush;
    else if (f.agl > roundAt) input.pitch = approachPull;
    else {
      // 引き起こし：地面すれすれを保つように少しずつ戻す
      input.pitch = Math.max(approachPull, Math.min(0.5, (HOLD - f.agl) * 0.5 - f.vario * 0.6 + approachPull * 0.3));
      if (f.airspeed * 3.6 < flareV) flaring = true;
    }
    f.step(dt, input, wind);
    if (log && t - tp >= 0.25 && f.agl < 6) { tp = t; console.log(`  t=${t.toFixed(1)} agl=${f.agl.toFixed(2)} V=${(f.airspeed * 3.6).toFixed(0)} gs=${Math.hypot(f.vel.x, f.vel.z).toFixed(1)} vario=${f.vario.toFixed(2)} pitch=${(f.pitch * 57.3).toFixed(0)} aoa=${(f.aoa * 57.3).toFixed(0)} in=${input.pitch.toFixed(2)} fa=${f.fa.toFixed(2)} stall=${f.stallFrac.toFixed(2)}${flaring ? ' FLARE' : ''}`); }
  }
  return f.result;
}
if (verbose) console.log(run(-0.35, 2.5, 34, 1, true));
else {
  console.log('進入の引き込み  フレア開始 km/h  押し出し  → 結果（下向き m/s・前向き km/h）');
  for (const pull of [-0.35, 0]) for (const fv of [36, 33, 30, 27]) for (const push of [1, 0.6]) {
    const r = run(pull, 2.5, fv, push, false);
    console.log(`${String(pull).padStart(6)}  ${String(fv).padStart(4)}  ${String(push).padStart(4)}  → ${r ? `${r.grade.padEnd(5)} ${r.into.toFixed(1)}  ${(r.vt * 3.6).toFixed(0)}` : 'なし'}`);
  }
}
