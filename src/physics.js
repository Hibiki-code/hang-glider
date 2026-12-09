// 飛び方の計算：機体（翼）＋ぶら下がったパイロットを 1 つの剛体として 6 自由度で動かす。
// ・翼は左右 6 枚ずつに分け、1 枚ごとに「そこでの風の当たり方」から揚力・抗力を出す（ねじり下げ・後退角つき）
// ・パイロットは吊り下げ点から L だけ下にぶら下がる重り。体を動かすと全体の重心がずれ、それで機体が傾く（体重移動）
// ・体を横に動かすとセイルのふくらみが片寄る（ビローシフト）ぶんも入れてある
import * as THREE from 'three';
import { FIELD, TARGET, LAUNCH, inField } from './terrain.js';
import { HARNESS, SEASONS } from './settings.js';
import { F3, HS, QC_SWEEP, station, DEG } from './falcon3.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// 機体の性能（機体の種類を増やすときは falcon3.js とここを差し替える）
export const GP = {
  mPilot: 78,            // パイロット + ハーネス (kg)
  mWing: F3.wingMass,
  g: 9.81, rho: 1.15,
  L: 1.25,               // 吊り下げ点 → パイロットの重心
  thetaT: 0.16,         // トリムで飛んでいるときのキールの上向き角（このとき体は真下にぶら下がる）
  wingCG: [0, 0.03, 0.12],
  Iw: [30, 150, 135],    // 翼の慣性：ピッチ(x)・ヨー(y)・ロール(z)。まわりの空気のぶんも含む
  IpilotPitch: 10,
  // 翼の断面
  a: 4.4, alpha0: -4 * DEG, clMax: 2.2, stallW: 5 * DEG, alphaNeg: -12 * DEG,
  cd0: 0.022, k: 0.052, cm0: -0.015,
  cpStall: 0.18,         // 失速したとき、風の当たる中心が 1/4 翼弦からどれだけ後ろへ下がるか（翼弦の割合）
  luffAt: -2 * DEG,
  cmLuff: 0.1,           // 迎角が小さくなりすぎたとき、ラフラインが後縁を持ち上げて頭を上げる
  billow: 5.0 * DEG,     // 体を横いっぱいに寄せたときの、翼端のねじれの片寄り
  cdaPilot: 0.24, cdaPilotUp: 0.42, cdaFrame: 0.42,
  dampPitch: 0.5, dampYaw: 0.012, dampRoll: 0.0,
  rollFlex: 0.55, cnBeta: 0.10,
  // 地面効果：翼が地面に近いと、翼端の渦が地面にじゃまされて、吹き下ろしが減る（揚力が増え、誘導抗力が減る）
  // 効き σ = exp(−2.48·(2h/b)^0.768)（Wieselsberger の式。h = 翼の高さ、b = 翼幅）。h = 翼幅の 1/4 で 23%、翼幅と同じ高さでほぼ 0
  groundEffect: 1,       // 0 にすると地面効果なし（くらべる用）
  geK: 0.34,             // 断面の揚力傾斜 ÷ (π × 縦横比)：吹き下ろしで揚力傾斜が減っているぶん
  geInd: 0.85,           // 揚力による抗力 k のうち、翼端の渦のぶん（地面効果で減るぶん）の割合
  // 体の動く範囲 (m)：横、前（引き込み）、後ろ（押し出し）
  latMax: 0.40, latMaxUp: 0.30,
  fwdMax: 0.56, aftMax: 0.26,
  fwdMaxUp: 0.30, aftMaxUp: 0.60,
  shiftW: 9, shiftZ: 1,  // 体を動かす速さ（ばね）
  runAcc: 3.5, runMax: 7.0, runAoA: 0.30,
  contactRun: 1.95,      // 立っているとき：吊り下げ点 → 足
  contactUp: 2.25,       // 空中で体を起こしたとき：吊り下げ点 → 足
  contactProne: 1.65,    // うつぶせのとき：吊り下げ点 → ベースバー
  uprightBelow: 9, proneAbove: 13,
  // 地上で構えているときの風
  standHold: 7.0,        // 翼を水平に保つ力が、風にあおられる力と並ぶ風速（翼の高さでの m/s）
  blowAway: 9.5,         // これを超える風が続くと、構えたまま吹き飛ばされる
  tipDown: 0.5,          // 地上でこれ以上傾くと翼端が地面に付く (rad)
  // 着陸の種類
  footInto: 3.3, footVt: 6.0,   // 足で受けられる：下向き（約 55 cm の段から飛び降りる速さ）・前向き（走って止まれる速さ）
  bodyInto: 4.2, bodyVt: 14,    // 車輪と腹で滑って止まれる
  stachinT: 15,          // 離陸してからこの秒数のうちに地面に付いたらスタ沈
  treeTop: 15, treeSkim: 3, // 森の木の高さと、木の上をかすめても引っかからない深さ
  harness: 'floater',
};

// ハーネスと季節を選ぶ（空気の抵抗と、空気の密度が変わる）
export function setHarness(type) {
  const h = HARNESS[type] || HARNESS.floater;
  GP.harness = HARNESS[type] ? type : 'floater';
  GP.cdaPilot = h.cdaPilot; GP.cdaPilotUp = h.cdaPilotUp;
}
export function setSeason(name) { GP.rho = (SEASONS[name] || SEASONS.winter).rho; }
setHarness(GP.harness);
const M = GP.mPilot + GP.mWing;

// --- 翼を分けたパネル ---
const NP = 6;
const PANELS = [];
for (const side of [-1, 1]) {
  for (let i = 0; i < NP; i++) {
    const s = (i + 0.5) / NP;
    const st = station(s);
    const cd = Math.cos(F3.dihedralEff), sd = Math.sin(F3.dihedralEff);
    const n0 = new THREE.Vector3(-side * sd, cd, 0);
    // 1/4 翼弦の線に垂直で前を向く向き（後退角による横すべりの効きのため）
    const fn = new THREE.Vector3(side * Math.sin(QC_SWEEP), 0, -Math.cos(QC_SWEEP));
    fn.addScaledVector(n0, -fn.dot(n0)).normalize();
    const fs = new THREE.Vector3(0, 0, -1);
    fs.addScaledVector(n0, -fs.dot(n0)).normalize();
    PANELS.push({
      side, s, chord: st.chord, area: st.chord * HS / NP, twist: st.twist,
      r: new THREE.Vector3(side * st.x, st.y, st.zLE + 0.25 * st.chord),
      n0, fn, fs,
    });
  }
}
const COS_QC = Math.cos(QC_SWEEP);
const TIP = station(1);
const STRIKE = [
  new THREE.Vector3(HS, TIP.y, TIP.zLE + 0.3), new THREE.Vector3(-HS, TIP.y, TIP.zLE + 0.3),
  new THREE.Vector3(0, 0, -F3.hang),
];
const FRAME_POS = new THREE.Vector3(0, -0.7, -0.25);

// 断面の揚力・抗力・モーメント係数（失速の前後をなめらかにつなぐ）
// sig = 地面効果の効き（0 = 地面から遠い、1 = 地面すれすれ）
const _sec = { cl: 0, cd: 0, cm: 0, w: 0 };
function section(alpha, inboard, sig = 0) {
  const a = sig > 0 ? GP.a * (1 + GP.geK) / (1 + (1 - sig) * GP.geK) : GP.a;
  const lin = a * (alpha - GP.alpha0);
  const aS = GP.alpha0 + GP.clMax / a;
  const W = GP.stallW;
  const wp = smooth((alpha - (aS - W)) / (2 * W));
  const wn = smooth(((GP.alphaNeg + W) - alpha) / (2 * W));
  const w = Math.max(wp, wn);
  const sa = Math.sin(alpha);
  const plate = 1.05 * Math.sin(2 * alpha);
  const cdP = 0.06 + 1.9 * sa * sa;
  _sec.cl = lin * (1 - w) + plate * w;
  _sec.cd = (GP.cd0 + GP.k * (1 - GP.geInd * sig) * lin * lin) * (1 - w) + cdP * w;
  // 失速すると風の当たる中心が後ろへ下がり、頭を下げる向きに回る
  let cm = GP.cm0 * (1 - w) - GP.cpStall * w * (plate * Math.cos(alpha) + cdP * sa);
  if (inboard) cm += GP.cmLuff * smooth((GP.luffAt - alpha) / (12 * DEG));
  _sec.cm = cm;
  _sec.w = wp;
  return _sec;
}

const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _n = new THREE.Vector3(), _fs = new THREE.Vector3();
const _r = new THREE.Vector3(), _F = new THREE.Vector3(), _T = new THREE.Vector3(), _c = new THREE.Vector3();
const _vb = new THREE.Vector3(), _qi = new THREE.Quaternion(), _dq = new THREE.Quaternion();
const _I = new THREE.Matrix3(), _Li = new THREE.Vector3(), _nrm = new THREE.Vector3(), _t = new THREE.Vector3();
const _qy = new THREE.Quaternion(), _qp = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export class Flight {
  // canopyAt(x, z)：そこが森なら 1、森でなければ 0 を返す関数（無ければ木には当たらない）
  constructor(heightAt, normalAt, canopyAt = null) {
    this.heightAt = heightAt;
    this.normalAt = normalAt;
    this.canopyAt = canopyAt;
    this.pos = new THREE.Vector3();    // 吊り下げ点（世界座標）
    this.cg = new THREE.Vector3();     // 全体の重心（世界座標）
    this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion();   // 機体 → 世界
    this.omega = new THREE.Vector3();  // 角速度（機体座標）
    this.P = new THREE.Vector3();      // パイロットの重心（機体座標）
    this.rcg = new THREE.Vector3();    // 全体の重心（機体座標）
    this.va = new THREE.Vector3();
    this.wind = new THREE.Vector3();
    this.fdir = new THREE.Vector3(0, 0, -1);
    this.heading = new THREE.Vector3(0, 0, -1);
    this.Fb = new THREE.Vector3();
    this.Tb = new THREE.Vector3();
    this.upB = new THREE.Vector3(0, 1, 0); // 世界の上向き（機体座標）
    this.wingH = 1e3;                      // 吊り下げ点の地面からの高さ（地面効果用）
    this.ge = 0;                           // 地面効果の効き（翼の平均。計器・試験用）
    this.reset();
  }

  reset() {
    const { x, z } = LAUNCH;
    this.pos.set(x, this.heightAt(x, z) + GP.contactRun, z);
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.heading.set(LAUNCH.dir.x, 0, LAUNCH.dir.z); // 離陸場の向き（東の斜面か西の斜面か）
    this.fdir.copy(this.heading);
    this.lat = 0; this.fa = 0; this.vlat = 0; this.vfa = 0;
    this.upright = 1; this.wantUp = 1;
    this.runPitch = GP.runAoA;
    this.setAttitude(this.runPitch);
    this.plumb();
    this.updateP();
    this.cg.copy(this.rcg).applyQuaternion(this.q).add(this.pos);
    this.bank = 0; this.pitch = this.runPitch; this.stall = false; this.stallFrac = 0;
    this.state = 'ready'; // ready → run → flying → landed / crashed
    this.time = 0; this.airT = 0; this.carry = 0;
    this.airspeed = 0; this.vario = 0; this.gload = 1; this.aoa = 0;
    this.contact = GP.contactRun;
    this.result = null;
    this.justTouched = 0;
    this.gbank = 0; this.grate = 0; this.gt = 0; this.blowT = 0;
    this.assist = false;
  }

  startRun() { if (this.state === 'ready') this.state = 'run'; }

  get agl() { return this.pos.y - this.contact - this.heightAt(this.pos.x, this.pos.z); }

  // 向き（heading）とキールの上向き角から姿勢を作る（地上で使う）
  setAttitude(pitch, roll = 0) {
    const yaw = Math.atan2(-this.heading.x, -this.heading.z);
    this.q.setFromAxisAngle(Y, yaw).multiply(_qp.setFromAxisAngle(X, pitch));
    if (roll) this.q.multiply(_qp.setFromAxisAngle(Z, -roll));
  }

  // 体を世界の真下にぶら下げる（地上で立っているとき）
  plumb() {
    this.lat = 0; this.vlat = 0; this.vfa = 0;
    this.fa = GP.L * Math.sin(clamp(this.pitchNow() - GP.thetaT, -1, 1));
  }

  pitchNow() { return Math.asin(clamp(_v.set(0, 0, -1).applyQuaternion(this.q).y, -1, 1)); }

  updateP() {
    const st = Math.sin(GP.thetaT), ct = Math.cos(GP.thetaT);
    const d = Math.sqrt(Math.max(0.01, GP.L * GP.L - this.lat * this.lat - this.fa * this.fa));
    // 真下の向き d0 = (0, -ct, st)、前後にずらす向き e = (0, st, ct)
    this.P.set(this.lat, -ct * d + st * this.fa, st * d + ct * this.fa);
    const [wx, wy, wz] = GP.wingCG;
    this.rcg.set(
      (GP.mWing * wx + GP.mPilot * this.P.x) / M,
      (GP.mWing * wy + GP.mPilot * this.P.y) / M,
      (GP.mWing * wz + GP.mPilot * this.P.z) / M,
    );
  }

  // 操作 → 体の位置（ばねで追いかける）
  moveBody(dt, input) {
    const u = this.upright;
    const latMax = lerp(GP.latMax, GP.latMaxUp, u);
    const tl = input.roll * latMax;
    const tf = input.pitch >= 0 ? input.pitch * lerp(GP.aftMax, GP.aftMaxUp, u) : input.pitch * lerp(GP.fwdMax, GP.fwdMaxUp, u);
    const w = GP.shiftW, z = GP.shiftZ;
    this.vlat += (w * w * (tl - this.lat) - 2 * z * w * this.vlat) * dt;
    this.vfa += (w * w * (tf - this.fa) - 2 * z * w * this.vfa) * dt;
    this.lat += this.vlat * dt;
    this.fa += this.vfa * dt;
  }

  // 空気の力とモーメント（機体座標、重心まわり）。vb = 重心が空気の中を進む速度（機体座標）
  aero(vb, om) {
    const F = this.Fb.set(0, 0, 0), T = this.Tb.set(0, 0, 0);
    const latN = clamp(this.lat / GP.latMax, -1, 1);
    let stalled = 0, aRoot = 0, geSum = 0;
    // 地面効果：パネルごとの地面からの高さ（傾いていると、低い側の翼のほうが強く効く）
    const geOn = GP.groundEffect > 0 && this.wingH < 3 * F3.span;
    for (const p of PANELS) {
      const r = _r.copy(p.r).sub(this.rcg);
      const v = _v.crossVectors(om, r).add(vb);
      // セイルはやわらかいので、横に転がる動きに対しては翼がしなって逃げる（そのぶん当たりが弱まる）
      v.y -= (1 - GP.rollFlex) * om.z * r.x;
      // ねじり（ねじり下げ + ビローシフト）
      const eps = p.twist - p.side * GP.billow * latN * p.s;
      const ce = Math.cos(eps), se = Math.sin(eps);
      const n = _n.copy(p.n0).multiplyScalar(ce).addScaledVector(p.fn, -se);
      const f = _f.copy(p.fn).multiplyScalar(ce).addScaledVector(p.n0, se);
      const fs = _fs.copy(p.fs).multiplyScalar(ce).addScaledVector(p.n0, se);
      const vn = v.dot(n);
      const vf = v.dot(f) / COS_QC;
      const V2 = vf * vf + vn * vn;
      if (V2 < 0.01) continue;
      const V = Math.sqrt(V2);
      const alpha = Math.atan2(-vn, vf);
      let sig = 0;
      if (geOn) {
        const h = Math.max(0.25, this.wingH + p.r.dot(this.upB));
        sig = GP.groundEffect * Math.exp(-2.48 * Math.pow(2 * h / F3.span, 0.768));
        geSum += sig * p.area;
      }
      const c = section(alpha, p.s < 0.7, sig);
      const qS = 0.5 * GP.rho * V2 * p.area;
      // 揚力：流れに垂直、抗力：流れの向き
      const vlen = v.length();
      _c.copy(fs).multiplyScalar(-vn / V).addScaledVector(n, vf / V).multiplyScalar(qS * c.cl);
      _c.addScaledVector(v, -qS * c.cd / vlen);
      F.add(_c);
      T.add(_t.crossVectors(r, _c));
      T.x += qS * p.chord * c.cm;
      stalled += c.w * p.area;
      if (p.s < 0.2) aRoot += alpha * 0.5;
    }
    this.stallFrac = stalled / F3.area;
    this.ge = geSum / F3.area;
    this.aoa = aRoot;
    // パイロットとフレーム・ワイヤーの抗力
    const cdaP = lerp(GP.cdaPilot, GP.cdaPilotUp, this.upright);
    for (const [pt, cda] of [[this.P, cdaP], [FRAME_POS, GP.cdaFrame]]) {
      const r = _r.copy(pt).sub(this.rcg);
      const v = _v.crossVectors(om, r).add(vb);
      _c.copy(v).multiplyScalar(-0.5 * GP.rho * cda * v.length());
      F.add(_c);
      T.add(_t.crossVectors(r, _c));
    }
    // 分けた計算では拾いきれない回転の抑え
    const Vc = vb.length();
    const k = 0.5 * GP.rho * Vc * F3.area;
    const cbar = F3.area / F3.span;
    T.x -= k * cbar * cbar * GP.dampPitch * om.x;
    T.y -= k * F3.span * F3.span * GP.dampYaw * om.y;
    T.z -= k * F3.span * F3.span * GP.dampRoll * om.z;
    // 風見の効き（キールポケット・翼端・後退したセイル）：横すべりすると、すべっている側へ頭を向ける
    T.y -= k * F3.span * GP.cnBeta * vb.x;
  }

  step(dt, input, wind) {
    if (this.state === 'flying') { this.fly(dt * 0.5, input, wind); if (this.state === 'flying') this.fly(dt * 0.5, input, wind); }
    else this.ground(dt, input, wind);
    this.derive();
  }

  derive() {
    const f = _v.set(0, 0, -1).applyQuaternion(this.q);
    this.pitch = Math.asin(clamp(f.y, -1, 1));
    if (this.state === 'flying' || this.state === 'crashed') {
      const h = Math.hypot(f.x, f.z);
      if (h > 0.2) this.heading.set(f.x / h, 0, f.z / h);
    }
    const r = _v.set(1, 0, 0).applyQuaternion(this.q);
    this.bank = Math.atan2(-r.y, Math.hypot(r.x, r.z));
    this.vario = this.vel.y;
    this.stall = this.state === 'flying' && this.stallFrac > 0.08;
  }

  fly(dt, input, wind) {
    this.time += dt; this.airT += dt;
    // 低くなったら体を起こす
    const aglFeet = this.pos.y - GP.contactUp - this.heightAt(this.pos.x, this.pos.z);
    if (aglFeet < GP.uprightBelow) this.wantUp = 1; else if (aglFeet > GP.proneAbove) this.wantUp = 0;
    this.upright = clamp(this.upright + (this.wantUp ? 1 : -1) * dt / 1.2, 0, 1);
    this.contact = Math.min(lerp(GP.contactProne, GP.contactUp, this.upright), GP.contactRun + 0.6 * this.airT);

    this.moveBody(dt, input);
    this.updateP();
    // 体を動かしても全体の重心は動かない（翼のほうが逆へ動く）
    this.wind.copy(wind.at(this.pos, Math.max(0, aglFeet) + 2));
    const va = this.va.copy(this.vel).sub(this.wind);
    this.airspeed = va.length();
    if (this.airspeed > 0.3) this.fdir.copy(va).multiplyScalar(1 / this.airspeed);
    const vb = _vb.copy(va).applyQuaternion(_qi.copy(this.q).invert());
    this.upB.set(0, 1, 0).applyQuaternion(_qi);
    this.wingH = aglFeet + GP.contactUp;
    this.aero(vb, this.omega);

    // 並進
    const Fw = _F.copy(this.Fb).applyQuaternion(this.q);
    this.gload = this.Fb.length() / (M * GP.g);
    Fw.y -= M * GP.g;
    this.vel.addScaledVector(Fw, dt / M);
    this.cg.addScaledVector(this.vel, dt);

    // 回転：I·ω' = T − ω × (I·ω)
    const [wx, wy, wz] = GP.wingCG;
    const dx = wx - this.rcg.x, dy = wy - this.rcg.y, dz = wz - this.rcg.z;
    const ex = this.P.x - this.rcg.x, ey = this.P.y - this.rcg.y, ez = this.P.z - this.rcg.z;
    const mw = GP.mWing, mp = GP.mPilot;
    const Ixx = GP.Iw[0] + GP.IpilotPitch + mw * (dy * dy + dz * dz) + mp * (ey * ey + ez * ez);
    const Iyy = GP.Iw[1] + mw * (dx * dx + dz * dz) + mp * (ex * ex + ez * ez);
    const Izz = GP.Iw[2] + mw * (dx * dx + dy * dy) + mp * (ex * ex + ey * ey);
    const Ixy = -(mw * dx * dy + mp * ex * ey), Ixz = -(mw * dx * dz + mp * ex * ez), Iyz = -(mw * dy * dz + mp * ey * ez);
    const o = this.omega;
    const Lx = Ixx * o.x + Ixy * o.y + Ixz * o.z, Ly = Ixy * o.x + Iyy * o.y + Iyz * o.z, Lz = Ixz * o.x + Iyz * o.y + Izz * o.z;
    const T = this.Tb;
    _t.set(T.x - (o.y * Lz - o.z * Ly), T.y - (o.z * Lx - o.x * Lz), T.z - (o.x * Ly - o.y * Lx));
    _I.set(Ixx, Ixy, Ixz, Ixy, Iyy, Iyz, Ixz, Iyz, Izz).invert();
    _t.applyMatrix3(_I);
    o.addScaledVector(_t, dt);
    const ol = o.length();
    if (ol > 6) o.multiplyScalar(6 / ol);
    _dq.set(o.x, o.y, o.z, 0).premultiply(this.q);
    this.q.x += 0.5 * dt * _dq.x; this.q.y += 0.5 * dt * _dq.y; this.q.z += 0.5 * dt * _dq.z; this.q.w += 0.5 * dt * _dq.w;
    this.q.normalize();

    this.pos.copy(this.rcg).applyQuaternion(this.q).negate().add(this.cg);

    // 地面
    const gh = this.heightAt(this.pos.x, this.pos.z);
    // 森：体が木の高さより深く入ったら、木に引っかかる（ツリーラン）
    const low = this.pos.y - this.contact - gh;
    if (this.canopyAt && low < GP.treeTop - GP.treeSkim && low > 0.5 && this.canopyAt(this.pos.x, this.pos.z) > 0.5) {
      const n = this.normalAt(this.pos.x, this.pos.z, _nrm);
      this.touchdown(n, this.vel.dot(n), 'tree');
      return;
    }
    if (this.pos.y - this.contact < gh) {
      const n = this.normalAt(this.pos.x, this.pos.z, _nrm);
      this.touchdown(n, this.vel.dot(n), null);
      this.pos.y = gh + this.contact;
      return;
    }
    for (const sp of STRIKE) {
      const w = _v.copy(sp).applyQuaternion(this.q).add(this.pos);
      if (w.y < this.heightAt(w.x, w.z) - 0.05) {
        const n = this.normalAt(this.pos.x, this.pos.z, _nrm);
        this.touchdown(n, this.vel.dot(n), sp === STRIKE[2] ? 'nose' : 'tip');
        return;
      }
    }
  }

  ground(dt, input, wind) {
    this.wind.copy(wind.at(this.pos, 2));
    const va = this.va.copy(this.vel).sub(this.wind);
    this.airspeed = va.length();
    this.gload = 1;

    if (this.state === 'landed' || this.state === 'crashed') {
      const g = this.result.grade, kind = this.result.kind;
      const e = Math.min(1, dt * 4);
      if (this.result.inTree) {
        // 木に引っかかって、その高さで止まる
        this.vel.multiplyScalar(Math.max(0, 1 - dt * 6));
        this.pos.addScaledVector(this.vel, dt);
        this.pos.y = Math.max(this.pos.y, this.heightAt(this.pos.x, this.pos.z) + 1.2);
      } else {
        const dec = (g === 'good' ? 4 : g === 'hard' ? 3.5 : 14) * dt;
        const sp = Math.hypot(this.vel.x, this.vel.z);
        const k = sp > dec ? (sp - dec) / sp : 0;
        this.vel.set(this.vel.x * k, 0, this.vel.z * k);
        this.pos.addScaledVector(this.vel, dt);
        // ボディーランディングは、車輪と腹で滑ってうつぶせのまま止まる
        const stand = g === 'crash' ? 1.0 : kind === 'body' ? GP.contactProne : GP.contactRun;
        this.contact = lerp(this.contact, stand, e);
        this.pos.y = this.heightAt(this.pos.x, this.pos.z) + this.contact;
      }
      this.upright = clamp(this.upright + (kind === 'body' ? -1 : 1) * dt / 0.6, 0, 1);
      // 姿勢を落ち着かせる
      this.endPitch = lerp(this.endPitch, g === 'crash' ? -0.55 : kind === 'body' ? 0.02 : 0.12, e);
      this.endRoll = lerp(this.endRoll, g === 'crash' ? this.crashRoll : 0, e);
      this.setAttitude(this.endPitch, this.endRoll);
      this.lat = lerp(this.lat, 0, e);
      this.fa = lerp(this.fa, GP.L * Math.sin(clamp(this.endPitch - GP.thetaT, -1, 1)), e);
      this.updateP();
      return;
    }

    // --- 構え・助走 ---
    this.upright = 1;
    this.contact = GP.contactRun;
    this.stance(dt, input);
    if (this.state === 'crashed') return;
    if (this.state === 'ready') { this.setAttitude(this.runPitch, this.gbank); return; }
    this.time += dt;
    // 翼の迎角を保つ：空気の流れる向き + 一定の迎角（↑↓ で少し変えられる）
    const hs = Math.hypot(va.x, va.z);
    const gamma = this.airspeed > 1 ? Math.atan2(va.y, hs) : 0;
    const want = gamma + GP.runAoA + input.pitch * 0.1;
    this.runPitch += (want - this.runPitch) * Math.min(1, dt * 5);
    this.setAttitude(this.runPitch, this.gbank);
    // 翼が体重を支えはじめると、体は真下ではなく「翼に引かれる向き」（飛んでいるときの位置）へ寄っていく
    this.plumb();
    this.fa *= 1 - this.carry;
    this.updateP();
    const vb = _vb.copy(va).applyQuaternion(_qi.copy(this.q).invert());
    this.upB.set(0, 1, 0).applyQuaternion(_qi);
    this.wingH = this.pos.y - this.heightAt(this.pos.x, this.pos.z);
    this.omega.set(0, 0, 0);
    this.aero(vb, this.omega);
    const Fw = _F.copy(this.Fb).applyQuaternion(this.q);
    this.carry += (clamp(Fw.y / (M * GP.g), 0, 1) - this.carry) * Math.min(1, dt * 8);
    this.gload = this.carry;
    Fw.y -= M * GP.g;
    // 足で蹴る力：斜面に沿って前へ
    const n = this.normalAt(this.pos.x, this.pos.z, _nrm);
    const tang = _t.copy(this.heading).addScaledVector(n, -this.heading.dot(n)).normalize();
    if (this.vel.dot(tang) < GP.runMax) Fw.addScaledVector(tang, M * GP.runAcc);
    this.vel.addScaledVector(Fw, dt / M);
    this.pos.addScaledVector(this.vel, dt);
    const gh = this.heightAt(this.pos.x, this.pos.z) + GP.contactRun;
    if (this.pos.y <= gh) {
      this.pos.y = gh;
      const vn = this.vel.dot(n);
      if (vn < 0) this.vel.addScaledVector(n, -vn);
      // 浮かないまま森まで走ってしまった
      if (this.canopyAt && this.canopyAt(this.pos.x, this.pos.z) > 0.5) {
        this.bank = this.gbank; this.pitch = this.runPitch;
        this.finish('crash', 'stachin', 0, Math.hypot(this.vel.x, this.vel.z), 'tree');
        return;
      }
    } else if (this.pos.y > gh + 0.3) {
      this.state = 'flying';
      this.airT = 0;
      this.wantUp = 1;
      this.cg.copy(this.rcg).applyQuaternion(this.q).add(this.pos);
    }
  }

  // 地上で翼を構えているとき：風にあおられて翼が傾く。← → で押さえる。強すぎる風では吹き飛ばされる
  stance(dt, input) {
    if (this.assist) return; // 補助の人がワイヤーを持っていてくれる間は、あおられない
    this.gt += dt;
    const w = this.wind, W = Math.hypot(w.x, w.z);
    // 右から来る横風の割合（右 = 向き × 上）
    const cross = W > 0.1 ? (w.x * this.heading.z - w.z * this.heading.x) / W : 0;
    const t = this.gt;
    const gust = 0.6 * Math.sin(t * 1.7 + 0.5) + 0.3 * Math.sin(t * 3.9 + 2) + 0.25 * Math.sin(t * 0.63);
    const q = (W / GP.standHold) ** 2 * (1 - 0.8 * this.carry) * smooth(t / 2);
    // 風上の翼が持ち上げられる（右からの風なら左へ傾く）
    const push = q * (1.2 * gust - 1.5 * cross);
    const hold = -clamp(6 * this.gbank + 2.5 * this.grate, -1, 1); // 体で水平に戻す力には限りがある
    this.grate += (push + hold + input.roll * 0.8) * dt;
    this.gbank += this.grate * dt;
    this.blowT = this.state === 'ready' && W > GP.blowAway ? this.blowT + dt : 0;
    if (Math.abs(this.gbank) > GP.tipDown || this.blowT > 0.5) {
      const blown = this.blowT > 0.5;
      this.bank = this.gbank; this.pitch = this.runPitch;
      this.finish('crash', blown ? 'blown' : 'tipped', 0, Math.hypot(this.vel.x, this.vel.z), 'tip');
      if (blown) this.vel.copy(w).multiplyScalar(0.7);
    }
  }

  touchdown(n, vn, strike) {
    const into = Math.max(0, -vn);
    const vt = _t.copy(this.vel).addScaledVector(n, -vn).length();
    const bank = Math.abs(this.bank);
    let grade = 'crash', kind = 'crash';
    if (strike === 'tree') kind = 'tree';
    else if (!strike) {
      if (into <= GP.footInto && vt <= GP.footVt && bank < 0.35 && this.upright > 0.5) { grade = 'good'; kind = 'foot'; }
      else if (into <= GP.bodyInto && vt <= GP.bodyVt && bank < 0.5 && this.pitch > -0.35) { grade = 'hard'; kind = 'body'; }
    }
    // 離陸してすぐ地面（や木）に付いたら、降り方がどうでもスタ沈
    if (this.airT < GP.stachinT) { grade = 'crash'; kind = 'stachin'; }
    this.finish(grade, kind, into, vt, strike);
    if (vn < 0 && strike !== 'tree') this.vel.addScaledVector(n, -vn);
  }

  // 飛行の終わり。kind：foot 足から着陸／body ボディーランディング／tree ツリーラン／stachin スタ沈／crash 墜落／tipped・blown 離陸前に風で
  finish(grade, kind, into, vt, strike) {
    const { x, z } = this.pos;
    this.result = {
      grade, kind, into, vt, strike, bank: this.bank,
      inField: inField(x, z),
      dTarget: Math.hypot(x - TARGET.x, z - TARGET.z),
      dField: Math.hypot(x - FIELD.x, z - FIELD.z),
      time: this.time,
      dist: Math.hypot(x - LAUNCH.x, z - LAUNCH.z),
      inTree: strike === 'tree',
    };
    this.state = grade === 'crash' ? 'crashed' : 'landed';
    this.justTouched = into + vt * 0.2;
    this.endPitch = this.pitch; this.endRoll = this.bank;
    this.crashRoll = (this.bank >= 0 ? 1 : -1) * 0.5;
    const h = Math.hypot(this.vel.x, this.vel.z);
    if (h > 1 && kind !== 'blown') this.heading.set(this.vel.x / h, 0, this.vel.z / h);
    this.omega.set(0, 0, 0);
  }

  // 試験用：空中の決まった状態から始める
  startAir(x, y, z, speed, heading = Math.atan2(LAUNCH.dir.x, LAUNCH.dir.z)) {
    this.reset();
    this.state = 'flying';
    this.upright = 0; this.wantUp = 0; this.airT = 10;
    this.heading.set(Math.sin(heading), 0, Math.cos(heading));
    this.setAttitude(GP.thetaT - 0.12);
    this.lat = 0; this.fa = 0;
    this.updateP();
    this.pos.set(x, y, z);
    this.cg.copy(this.rcg).applyQuaternion(this.q).add(this.pos);
    this.vel.copy(this.heading).multiplyScalar(speed);
    this.vel.y = -speed * 0.12;
  }
}
