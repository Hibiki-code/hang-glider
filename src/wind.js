// 風：基本は谷から山へ（離陸場で正面から）。強さと向きが少しずつ変わり、地面に近いほど弱い
import * as THREE from 'three';
import { LAUNCH, groundAt as heightAt } from './terrain.js';

// 離陸場で谷を向いて立ったとき、正面から時計回りに deg の向きから来る風の角度（0 で南へ吹く）
export function windAngle(deg = 0) {
  return Math.atan2(-LAUNCH.dir.x, -LAUNCH.dir.z) - deg * Math.PI / 180;
}

const LIFT_H = 120; // 斜面上昇風が届く高さの目安 (m)
const LIFT_K = 0.6; // 地面に沿って流れる割合

export class Wind {
  constructor() {
    this.baseSpeed = 2.5;    // m/s
    this.baseAngle = windAngle(0);
    this.t = 0;
    this.speed = this.baseSpeed;
    this.angle = this.baseAngle;
    this.cur = new THREE.Vector3();
    this.update(0);
  }
  update(dt) {
    const t = (this.t += dt);
    const g = 1 + 0.22 * Math.sin(t * 0.21) + 0.12 * Math.sin(t * 0.73 + 1) + 0.08 * Math.sin(t * 1.9 + 2);
    this.angle = this.baseAngle + 0.14 * Math.sin(t * 0.13) + 0.05 * Math.sin(t * 0.57 + 0.4);
    this.speed = this.baseSpeed * g;
    this.cur.set(Math.sin(this.angle), 0, Math.cos(this.angle)).multiplyScalar(this.speed);
  }
  // agl: 地面からの高さ (m)
  at(pos, agl, out = new THREE.Vector3()) {
    const f = Math.min(1.15, Math.max(0.55, Math.pow(Math.max(agl, 0.5) / 10, 0.16)));
    out.copy(this.cur).multiplyScalar(f);
    // 風は地面に沿って流れる：斜面を吹き上がる所は上向き（斜面上昇風）、吹き下ろす所は下向き。地面から離れるほど弱まる
    const e = 60, x = pos.x, z = pos.z;
    const gx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), gz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
    // 空気は地面にぴったりは沿わないので、沿った場合の 6 割にする
    out.y = LIFT_K * (out.x * gx + out.z * gz) / Math.sqrt(1 + gx * gx + gz * gz) * Math.exp(-Math.max(0, agl) / LIFT_H);
    return out;
  }
}
