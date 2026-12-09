import { heightAt, normalAt, FIELD, LAUNCH } from '../src/terrain.js';
import { Flight, GP } from '../src/physics.js';
import { Wind } from '../src/wind.js';
for (const [k, v] of Object.entries(JSON.parse(process.argv[2] || '{}'))) GP[k] = v;
const dt = 1 / 120;
function run(hold, flareV, push) {
  const wind = new Wind();
  const f = new Flight(heightAt, normalAt);
  const x0 = FIELD.x - LAUNCH.dir.x * 260, z0 = FIELD.z - LAUNCH.dir.z * 260;
  f.startAir(x0, heightAt(x0, z0) + 40, z0, 10.5);
  const input = { roll: 0, pitch: 0 };
  let flaring = false, hmax = 0;
  for (let t = 0; t < 120 && f.state === 'flying'; t += dt) {
    wind.update(dt);
    input.roll = Math.max(-1, Math.min(1, -f.bank * 3 + f.omega.z));
    if (flaring) { input.pitch = push; hmax = Math.max(hmax, f.agl); }
    else if (f.agl > 2.5) input.pitch = -0.35;
    else {
      input.pitch = Math.max(-0.35, Math.min(0.5, (hold - f.agl) * 0.4 - f.vario * 0.7 - 0.1));
      if (f.airspeed * 3.6 < flareV) flaring = true;
    }
    f.step(dt, input, wind);
  }
  const r = f.result;
  return `${r.into.toFixed(1)}/${(r.vt * 3.6).toFixed(0)}/${hmax.toFixed(1)}`;
}
console.log('行＝保つ高さ、列＝フレアを始める速度。値＝下向き m/s / 前向き km/h / フレア後の最高の高さ m');
for (const push of [1, 0.7]) {
  console.log(`押し出し ${push}    ` + [36, 35, 34, 33, 32, 31, 30].map((v) => String(v).padEnd(12)).join(''));
  for (const hold of [0.2, 0.4, 0.7, 1.0]) console.log(`  ${hold.toFixed(1)} m   ` + [36, 35, 34, 33, 32, 31, 30].map((v) => run(hold, v, push).padEnd(12)).join(''));
}
