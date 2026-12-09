// 画面なしで飛び方を確かめる：離陸 → 着陸場の風下へ → 回って高さを落とす → 風に向かって降りてフレア
// 使い方：node scripts/sim.mjs [east|west] [フレアを始める速度 km/h] [細かく出す 0/1/2（2 は着地の前を 0.2 秒ごと）]
import { heightAt, normalAt, canopyAt, setSite, TARGET, FIELD, LAUNCH, SITES } from '../src/terrain.js';
import { Flight } from '../src/physics.js';
import { Wind } from '../src/wind.js';

const site = SITES[process.argv[2]] ? process.argv[2] : 'east';
const flareAt = +(process.argv[3] ?? 33), verbose = +(process.argv[4] ?? 0);
setSite(site);
const wind = new Wind();
const f = new Flight(heightAt, normalAt, canopyAt);
f.startRun();
const dt = 1 / 120;
let t = 0, log = 0, tookOff = null, minAgl = 1e9, phase = 'go', flaring = false, sTurn = 1, flareP = 0.35;
const RAMP = +(process.env.RAMP ?? 1.8);
const input = { roll: 0, pitch: 0 };
const clamp = (v) => Math.max(-1, Math.min(1, v));
const groundF = heightAt(TARGET.x, TARGET.z), AIM = 15;
while (t < 1200 && f.state !== 'landed' && f.state !== 'crashed') {
  wind.update(dt);
  if (f.state === 'flying') {
    // 風上の向き u。着陸場の風下 300 m の「待つ場所」へ行き、回って高さを落としてから、風に向かって降りる
    const ws = Math.hypot(wind.cur.x, wind.cur.z) || 1, ux = -wind.cur.x / ws, uz = -wind.cur.z / ws;
    const hold = { x: TARGET.x - ux * 300, z: TARGET.z - uz * 300 };
    const above = f.pos.y - f.contact - groundF; // 着陸場の地面からの高さ
    const steer = (ax, az) => {
      const dx = ax - f.pos.x, dz = az - f.pos.z, h = f.heading;
      return Math.atan2(dx * -h.z + dz * h.x, dx * h.x + dz * h.z);
    };
    const level = () => clamp(-f.bank * 3 + f.omega.z);
    const bankTo = (b) => clamp((b - f.bank) * 3 + f.omega.z * 1.2);
    const toTarget = steer(TARGET.x + ux * 200, TARGET.z + uz * 200);
    if (phase === 'go' && Math.hypot(hold.x - f.pos.x, hold.z - f.pos.z) < 120) phase = 'circle';
    const dT = Math.hypot(TARGET.x - f.pos.x, TARGET.z - f.pos.z), dH = Math.hypot(hold.x - f.pos.x, hold.z - f.pos.z);
    // 向かい風の中でターゲットまで届く高さ（少し余らせる）まで落ちたら、降りはじめる
    if (phase === 'circle' && above < Math.max(30, (dT + AIM) * 0.2) && Math.abs(toTarget) < 0.5) phase = 'final';
    if (phase === 'go') {
      // 行く手（200 m 先）の地面が近いときは、左右 45° を見比べて低いほうへよける
      let want = steer(hold.x, hold.z);
      const ahead = (a) => { const c = Math.cos(a), s = Math.sin(a), h = f.heading; return heightAt(f.pos.x + (h.x * c - h.z * s) * 200, f.pos.z + (h.z * c + h.x * s) * 200); };
      const room = (a) => f.pos.y - 200 / 7 - ahead(a); // 200 m 進む間に下がるぶんを引いた、地面までの余裕
      if (room(clamp(want) * 0.5) < 45) want = room(0.8) > room(-0.8) ? 0.8 : -0.8;
      input.roll = bankTo(clamp(want * 1.5) * 0.45); input.pitch = Math.abs(f.bank) > 0.15 ? 0.15 : 0;
    }
    else if (phase === 'circle') {
      // 風に流されて離れたら、待つ場所へ戻る
      input.roll = dH > 170 ? bankTo(clamp(steer(hold.x, hold.z) * 1.5) * 0.5) : bankTo(0.5);
      input.pitch = 0.2;
    }
    else {
      // ねらいはターゲットの少し先（田んぼの段で手前に落ちやすいぶん）。高さが余っていれば、左右に蛇行して落とす
      const slope = above / Math.max(dT + AIM, 1), high = slope > 0.185 && f.agl > 20;
      if (toTarget > 0.8) sTurn = 1; else if (toTarget < -0.8) sTurn = -1;
      input.roll = high ? bankTo(0.5 * sTurn) : f.agl > 4 ? bankTo(clamp(toTarget * 1.5) * 0.3) : level();
      input.pitch = f.agl < 8 ? -0.1 : slope > 0.175 ? -0.45 : slope > 0.155 ? -0.2 : 0;
      // 地面のそば：高さに合わせた沈下（1 m で 0.6 m/s）に保って、地面すれすれまで降ろす
      // 速さが余っているときは押し出しを控えめに（引き起こしすぎて浮き上がらないように）
      const v = f.airspeed * 3.6;
      if (f.agl < 2.5) input.pitch = Math.max(-0.35, Math.min(v > 38 ? 0.28 : 0.5, (-(f.agl - 0.7) * 0.85 - f.vario) * 0.7 - 0.1));
      // 地面すれすれで速さが落ちたらフレア。高いまま失速しそうなときも（落ちる前に）フレア
      if ((f.agl < 1.3 && v < flareAt) || (f.agl < 2.5 && v < flareAt - 5)) flaring = true;
      // フレアは一気に押し切らず、少しずつ押し出す（地面効果で浮き上がりすぎないように）
      if (flaring) input.pitch = flareP = Math.min(1, flareP + dt / RAMP);
    }
    if (f.airT < 20) { input.roll = level(); input.pitch = 0; } // 離陸したら、まずまっすぐ斜面から離れる
    if (f.airT > 5) minAgl = Math.min(minAgl, f.agl);
  }
  f.step(dt, input, wind);
  if (f.state === 'flying' && tookOff === null) tookOff = t;
  t += dt;
  if ((log += dt) >= (verbose > 1 && f.agl < 6 && phase === 'final' ? 0.2 : verbose ? 5 : 30)) {
    log = 0;
    console.log(`t=${t.toFixed(0)} ${f.state}/${phase} pos=(${f.pos.x.toFixed(0)},${f.pos.y.toFixed(0)},${f.pos.z.toFixed(0)}) 対地=${f.agl.toFixed(verbose > 1 ? 1 : 0)}m V=${(f.airspeed * 3.6).toFixed(0)}km/h 昇降=${f.vario.toFixed(1)} バンク=${(f.bank * 57.3).toFixed(0)}°`);
  }
}
const r = f.result;
console.log(`${SITES[site].name}：離陸まで ${tookOff?.toFixed(2)} 秒、飛行中の地面からの最低 ${minAgl.toFixed(0)} m`);
console.log(r ? `結果 ${r.kind}（下向き ${r.into.toFixed(1)} m/s・前向き ${(r.vt * 3.6).toFixed(0)} km/h）着陸場の中=${r.inField} ターゲットから ${r.dTarget.toFixed(0)} m、飛行 ${Math.floor(r.time / 60)}分${Math.floor(r.time % 60)}秒` : '終わらず');
