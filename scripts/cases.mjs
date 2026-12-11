// 着陸・墜落の種類と、強風での構えを確かめる：node scripts/cases.mjs
import { Flight, GP, setHarness } from '../src/physics.js';
import { heightAt, normalAt, canopyAt, LAUNCH, FIELD } from '../src/terrain.js';
import { Wind, windAngle } from '../src/wind.js';

const DT = 1 / 120;
// 着陸場の風下 back m、地面から up m の位置（風に向かって進入する）
const above = (back, up) => { const x = FIELD.x - LAUNCH.dir.x * back, z = FIELD.z - LAUNCH.dir.z * back; return [x, heightAt(x, z) + up, z]; };
function run(f, wind, ctl, maxT = 600) {
  for (let t = 0; t < maxT; t += DT) {
    wind.update(DT);
    f.step(DT, ctl(f, t), wind);
    if (f.state === 'landed' || f.state === 'crashed') return f.result;
  }
  return null;
}
// want = 来るはずの結果（1 つか、どれかでよいものの配列）。違えば最後に失敗で終わる（公開の前に CI で回す）
const check = (name, got, want) => {
  if ([want].flat().includes(got)) return;
  console.log(`  ✗ ${name}：${[want].flat().join(' か ')} のはずが ${got}`);
  process.exitCode = 1;
};
const show = (name, r, want) => (check(name, r?.kind ?? 'none', want), console.log(name.padEnd(34), r ? `${r.kind.padEnd(8)} grade=${r.grade} 下${r.into.toFixed(1)} 前${(r.vt * 3.6).toFixed(0)}km/h ${r.inTree ? '木の上' : ''} 離陸場から${r.dist.toFixed(0)}m` : '終わらず'));

// 1. 構え：風速ごとに、何もしないで 30 秒立っていられるか（stand = 立っていられる）
const FALL = ['tipped', 'blown'];
for (const [ws, want] of [[2.5, 'stand'], [5, 'stand'], [7, 'stand'], [8, FALL], [9, FALL], [10, FALL], [12, FALL]]) {
  const wind = new Wind(); wind.baseSpeed = ws; wind.baseAngle = windAngle(0);
  const f = new Flight(heightAt, normalAt, canopyAt);
  let maxB = 0;
  const r = run(f, wind, (f) => { maxB = Math.max(maxB, Math.abs(f.gbank)); return { roll: 0, pitch: 0 }; }, 30);
  check(`構え 正面 ${ws} m/s`, r ? r.kind : 'stand', want);
  console.log(`構え 正面 ${String(ws).padStart(4)} m/s`.padEnd(34), r ? `${r.kind}（${f.gt.toFixed(1)} 秒）` : `立っていられた（傾きの最大 ${(maxB * 57.3).toFixed(0)}°）`);
}
for (const [ws, want] of [[4, 'stand'], [6, FALL], [8, FALL]]) {
  const wind = new Wind(); wind.baseSpeed = ws; wind.baseAngle = windAngle(90);
  const f = new Flight(heightAt, normalAt, canopyAt);
  let maxB = 0;
  const r = run(f, wind, (f) => { maxB = Math.max(maxB, Math.abs(f.gbank)); return { roll: 0, pitch: 0 }; }, 30);
  check(`構え 右から ${ws} m/s`, r ? r.kind : 'stand', want);
  console.log(`構え 右から ${String(ws).padStart(4)} m/s`.padEnd(34), r ? `${r.kind}（${f.gt.toFixed(1)} 秒）` : `立っていられた（傾きの最大 ${(maxB * 57.3).toFixed(0)}°）`);
}

// 2. スタ沈：離陸してすぐ、押し出しっぱなしで失速させる
{
  const wind = new Wind();
  const f = new Flight(heightAt, normalAt, canopyAt);
  f.startRun();
  show('離陸直後に押し出しっぱなし', run(f, wind, () => ({ roll: 0, pitch: 1 })), 'stachin');
}
// 3. ツリーラン：山の森の上を低く飛んで、木の高さまで下がる
{
  const wind = new Wind();
  const f = new Flight(heightAt, normalAt, canopyAt);
  // 東の斜面で、進む先（東）がずっと森になっている所を探す
  let fx = 0, fz = 0;
  search: for (let z = 400; z < 1600; z += 40) for (let x = 300; x <= 1200; x += 40) {
    if ([0, 40, 80, 120].every((d) => canopyAt(x + LAUNCH.dir.x * d, z + LAUNCH.dir.z * d))) { fx = x; fz = z; break search; }
  }
  f.startAir(fx, heightAt(fx, fz) + 14, fz, 10.5);
  show(`森の上 14 m から（${fx}, ${fz}）`, run(f, wind, () => ({ roll: 0, pitch: 0 })), 'tree');
}
// 4. ボディーランディング：着陸場の上から、体を起こさないまま（フレアなし）で降りる
for (const [name, pitch] of [['着陸場へフレアなし', 0], ['着陸場へ引き込んだまま', -0.5]]) {
  const wind = new Wind();
  const f = new Flight(heightAt, normalAt, canopyAt);
  f.startAir(...above(120, 25), 10.5);
  show(name, run(f, wind, () => ({ roll: 0, pitch })), 'body');
}
// 5. 足から着陸：地面すれすれを保って速さを落とし、33 km/h でいっぱいに押し出す（フレア）
{
  const wind = new Wind();
  const f = new Flight(heightAt, normalAt, canopyAt);
  f.startAir(...above(260, 40), 10.5);
  let flaring = false;
  show('着陸場へ、引き起こしてフレア', run(f, wind, (f) => {
    const roll = Math.max(-1, Math.min(1, -f.bank * 3 + f.omega.z));
    if (flaring) return { roll, pitch: 1 };
    if (f.agl > 2.5) return { roll, pitch: 0 };
    if (f.airspeed * 3.6 < 33) flaring = true;
    return { roll, pitch: Math.max(0, Math.min(0.5, (0.35 - f.agl) * 0.5 - f.vario * 0.6)) };
  }), 'foot');
}
// 6. 墜落：急旋回のまま地面へ
{
  const wind = new Wind();
  const f = new Flight(heightAt, normalAt, canopyAt);
  f.startAir(...above(0, 30), 10.5);
  show('傾けたまま地面へ', run(f, wind, () => ({ roll: 1, pitch: -0.3 })), 'crash');
}
