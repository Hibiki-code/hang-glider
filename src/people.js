// 離陸場・着陸場にいる人：ランチャー台の左脇の「離陸場スタッフ」、着陸場のまん中の「着陸場スタッフ」
// 身長 1.7 m ほど。機体（歩いているときは自分）のほうを向く。近づくと頭の上に札が出る
// 形と服の色は scripts/blender/human.py（見た目は見当で作ったもの）
import * as THREE from 'three';
import { SITES, heightAt } from './terrain.js';
import { MODELS } from './models.js';


// 人のモデル（Blender で作った models/launch_staff.glb・field_staff.glb。前 = +Z、足の裏が y = 0）。首から上（Head）は、胴とは別に回せる
function person(key) {
  const g = new THREE.Group(), body = MODELS[key];
  body.scale.setScalar(0.92); // モデルはパイロットと同じ体格（身長 1.88 m）なので、少し小さくする
  g.add(body);
  g.userData = { body, head: body.getObjectByName('Head') };
  return g;
}

// 名前の札（いつもこちらを向く）
function nameTag(text) {
  const cv = document.createElement('canvas'), c = cv.getContext('2d'), font = '600 44px "Noto Sans JP", system-ui, "Yu Gothic UI", sans-serif';
  c.font = font;
  const w = Math.ceil(c.measureText(text).width) + 44;
  cv.width = w; cv.height = 72;
  c.font = font;
  c.fillStyle = 'rgba(30,43,36,0.82)';
  c.beginPath(); c.roundRect(0, 0, w, 72, 18); c.fill();
  c.fillStyle = '#F4F1EA'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, w / 2, 38);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  sp.userData.aspect = w / 72;
  sp.center.set(0.5, 0);
  return sp;
}

export class People {
  // H(x, z) = 立つ所の高さ（着陸場は地面の網の高さ）
  constructor(scene, H) {
    this.H = H;
    this.list = [
      { key: 'launch', name: '離陸場スタッフ', obj: person('launch_staff'), tag: nameTag('離陸場スタッフ'), yaw: 0, home: 0 },
      { key: 'field', name: '着陸場スタッフ', obj: person('field_staff'), tag: nameTag('着陸場スタッフ'), yaw: 0, home: 0 },
    ];
    for (const p of this.list) { p.tag.position.y = 1.95; p.obj.add(p.tag); scene.add(p.obj); }
    this._v = new THREE.Vector3();
  }

  // 選んだ離陸場・着陸場に立たせる
  setSite(key) {
    const st = SITES[key] || SITES.east, L = st.launch, F = st.field, [staffL, staffF] = this.list;
    // 離陸場スタッフ：台の左脇（走り出す向きに立って左）、立つ所の少し後ろ。体は台のほうを向く
    const v = -0.9, u = -(L.deck.w / 2 + 0.6), ax = L.x + L.dir.x * v - L.dir.z * u, az = L.z + L.dir.z * v + L.dir.x * u;
    staffL.obj.position.set(ax, heightAt(ax, az), az);
    staffL.home = staffL.yaw = Math.atan2(L.x - ax + L.dir.x * 2, L.z - az + L.dir.z * 2);
    // 着陸場スタッフ：着陸場のまん中。山（離陸場）のほうを向いて待っている
    staffF.obj.position.set(F.x, this.H(F.x, F.z), F.z);
    staffF.home = staffF.yaw = Math.atan2(L.x - F.x, L.z - F.z);
    for (const p of this.list) p.obj.rotation.y = p.yaw;
  }

  // focus = 機体（歩いているときは自分）の位置。そちらへ体と頭を向ける。名前は 45 m より近いときだけ
  update(dt, focus, camera, t) {
    for (const p of this.list) {
      const o = p.obj.position, dx = focus.x - o.x, dz = focus.z - o.z, d = Math.hypot(dx, dz);
      const want = d > 0.8 && d < 600 ? Math.atan2(dx, dz) : p.home;
      let diff = want - p.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      p.yaw += diff * Math.min(1, dt * 2.2);
      p.obj.rotation.y = p.yaw;
      const { body, head } = p.obj.userData;
      // 頭は体より先に向く。上を飛んでいれば見上げる
      head.rotation.y = Math.max(-0.9, Math.min(0.9, diff * 0.8));
      const up = Math.atan2(focus.y - (o.y + 1.6), Math.max(1, d));
      head.rotation.x = -Math.max(-0.3, Math.min(0.75, up)) * 0.85;
      body.rotation.z = 0.012 * Math.sin(t * 0.9 + o.x); // 立っているときの小さなゆれ
      // 名前の札：画面の上でほぼ同じ大きさ（近すぎるときは大きくしすぎない）
      const cd = camera.position.distanceTo(this._v.set(o.x, o.y + 1.95, o.z));
      p.tag.visible = camera.isPerspectiveCamera && cd < 45;
      if (p.tag.visible) {
        const h = Math.min(0.34, cd * 0.026);
        p.tag.scale.set(h * p.tag.userData.aspect, h, 1);
      }
    }
  }
}
