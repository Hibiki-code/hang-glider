// 離陸の様子を細かく見る：node scripts/launch.mjs [押し引き] [横の自動修正 0/1]
import { heightAt, normalAt } from '../src/terrain.js';
import { Flight, GP } from '../src/physics.js';
import { Wind } from '../src/wind.js';
for (const [k, v] of Object.entries(JSON.parse(process.argv[4] || '{}'))) GP[k] = v;
const pitchIn = +(process.argv[2] ?? 0), auto = +(process.argv[3] ?? 0);
const wind = new Wind();
const f = new Flight(heightAt, normalAt);
f.startRun();
const dt = 1 / 120, input = { roll: 0, pitch: 0 };
let tp = -1;
for (let t = 0; t < 14 && f.state !== 'crashed' && f.state !== 'landed'; t += dt) {
  wind.update(dt);
  input.pitch = f.state === 'flying' ? pitchIn : 0;
  input.roll = auto && f.state === 'flying' ? Math.max(-1, Math.min(1, -f.bank * 3 + f.omega.z)) : 0;
  f.step(dt, input, wind);
  if (t - tp >= 0.333) { tp = t; console.log(`t=${t.toFixed(1)} ${f.state} agl=${f.agl.toFixed(1)} V=${(f.airspeed * 3.6).toFixed(0)} vario=${f.vario.toFixed(1)} bank=${(f.bank * 57.3).toFixed(0)} pitch=${(f.pitch * 57.3).toFixed(0)} aoa=${(f.aoa * 57.3).toFixed(0)} stall=${f.stallFrac.toFixed(2)} fa=${f.fa.toFixed(2)} up=${f.upright.toFixed(1)} g=${f.gload.toFixed(2)}`); }
}
console.log(f.state, f.result);
